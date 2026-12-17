begin;
alter table public.promotions add column if not exists branch_ids uuid[];
create table if not exists public.promotion_branches(
 promotion_id uuid references public.promotions on delete cascade,
 branch_id uuid references public.branches on delete restrict,
 valid_until date not null, primary key(promotion_id,branch_id));
alter table public.promotion_branches enable row level security;
drop policy if exists studio_admin on public.promotion_branches;
create policy studio_admin on public.promotion_branches to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists visible_dates on public.promotion_branches;
create policy visible_dates on public.promotion_branches for select using(exists(
 select from public.promotions p where p.id=promotion_id and p.published and p.verified));
-- NULL collections mean unchanged. [] explicitly clears a collection.
create or replace function public.studio_save_promotion(
 target_id uuid, expected_at timestamptz, changes jsonb, tiers jsonb default null, dates jsonb default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.promotions;begin
 if not public.is_admin() then raise exception 'permission'; end if;
 if target_id is not null then
 select * into p from public.promotions where id=target_id for update;
 if not found or expected_at is distinct from p.updated_at then raise exception 'studio-conflict'; end if;
 end if;
 p:=jsonb_populate_record(p,changes-'id'-'created_at'-'updated_at');
 if p.valid_from>p.valid_until then raise exception 'invalid-date-range';end if;
 if cardinality(p.branch_ids)>0 then
 if cardinality(p.branch_ids)<>(select count(*) from public.branches b where b.id=any(p.branch_ids)) then raise exception 'invalid-branch';end if;
 select string_agg(b.name,', ' order by b.name) into p.branch_scope from public.branches b where b.id=any(p.branch_ids);
 end if;
 if p.published then
 perform pg_advisory_xact_lock(hashtext(lower(btrim(p.name))));
 if exists(select from public.promotions other where other.id is distinct from target_id and other.published
 and lower(btrim(other.name))=lower(btrim(p.name))
 and (coalesce(cardinality(other.branch_ids),0)=0 or coalesce(cardinality(p.branch_ids),0)=0 or other.branch_ids&&p.branch_ids)
 and daterange(other.valid_from,greatest(other.valid_until,(select max(valid_until) from public.promotion_branches where promotion_id=other.id)),'[]')
 && daterange(p.valid_from,greatest(p.valid_until,(select max((value->>'valid_until')::date) from jsonb_array_elements(dates))),'[]'))
 then raise exception 'promotion-overlap';end if;
 end if;
 if target_id is null then
 insert into public.promotions(branch_ids,slug,name,promotion_type,display_group,price,highlights,note,image_url,branch_scope,valid_from,valid_until,featured,published,verified)
 values(p.branch_ids,p.slug,p.name,p.promotion_type,p.display_group,p.price,p.highlights,p.note,p.image_url,p.branch_scope,p.valid_from,p.valid_until,p.featured,p.published,p.verified)
 returning id into target_id;
 else
 update public.promotions set branch_ids=p.branch_ids,slug=p.slug,name=p.name,promotion_type=p.promotion_type,display_group=p.display_group,price=p.price,
 highlights=p.highlights,note=p.note,image_url=p.image_url,branch_scope=p.branch_scope,valid_from=p.valid_from,valid_until=p.valid_until,
 featured=p.featured,published=p.published,verified=p.verified,updated_at=clock_timestamp() where id=target_id;
 end if;
 if tiers is not null then
 if exists(select 1 from jsonb_array_elements(tiers) a group by (a->>'pay_amount')::integer having count(*)>1) then raise exception 'duplicate-tier';end if;
 delete from public.promotion_tiers where promotion_id=target_id;
 insert into public.promotion_tiers(promotion_id,pay_amount,receive_amount,bonus_amount,note,sort_order)
 select target_id,x.pay_amount,x.receive_amount,x.bonus_amount,x.note,x.sort_order from jsonb_populate_recordset(null::public.promotion_tiers,tiers) x;
 end if;
 if dates is not null then
 delete from public.promotion_branches where promotion_id=target_id;
 insert into public.promotion_branches select target_id,x.branch_id,x.valid_until from jsonb_populate_recordset(null::public.promotion_branches,dates) x;
 end if;
 if exists(select from public.promotion_branches d where d.promotion_id=target_id and (p.valid_until is null or d.valid_until<p.valid_until or (cardinality(p.branch_ids)>0 and not d.branch_id=any(p.branch_ids)))) then raise exception 'invalid-extension';end if;
 return target_id;
end $$;
revoke all on function public.studio_save_promotion(uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.studio_save_promotion(uuid,timestamptz,jsonb,jsonb,jsonb) to authenticated;
grant select,insert,update,delete on public.promotion_branches to authenticated;
grant select on public.promotion_branches to anon;
commit;
