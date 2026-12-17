-- Staging only. Worker membership is provisioned independently, never granted by this script.
begin;
create schema if not exists studio_private;
revoke all on schema studio_private from public,anon,authenticated;
create extension if not exists pg_cron;
alter function public.set_updated_at() set search_path='';
-- admin_users is RLS protected by user_id = auth.uid(). No bypass needed.
alter function public.is_admin() security invoker;
alter function public.is_admin() set search_path='';
create table studio_private.workers(user_id uuid primary key references auth.users on delete cascade);
create table public.cms_commands(
 message_id text primary key, digest text not null,
 module text not null, resource text not null, action text not null, target uuid,
 expected_at timestamptz, payload jsonb not null, original_hash text not null,
 state text not null check(state in ('pending','proposed','approved','scheduled','done','failed','cancelled')),
 due_at timestamptz, prior jsonb, result jsonb, reference text, error_code text,
 created_at timestamptz not null default clock_timestamp());
create index cms_jobs_due on public.cms_commands(due_at) where state='scheduled';
alter table public.cms_commands enable row level security;
revoke all on public.cms_commands from public,anon,authenticated;
grant select on public.cms_commands to authenticated;
create policy studio_owner_log on public.cms_commands for select to authenticated using(public.is_admin());

create function studio_private.snapshot(tab text, pk uuid, lockrow boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare r jsonb;
begin
 if tab is null or tab not in ('branches','promotions','tournaments','hall_of_fame_members','site_images','gallery_items','pc_tiers','faq_items','leaderboard_entries','gear_items','hub_qr_codes','studio_items') then raise exception 'resource-denied';end if;
 if pk is null then return null;end if;
 execute format('select to_jsonb(t) from public.%I t where id=$1%s',tab,case when lockrow then ' for update' else '' end) into r using pk;
 if r is null then raise exception 'not-found';end if;
 if tab='promotions' then
 r:=r||jsonb_build_object('_tiers',coalesce((select jsonb_agg(to_jsonb(t) order by sort_order,id) from public.promotion_tiers t where promotion_id=pk),'[]'),
 '_dates',coalesce((select jsonb_agg(to_jsonb(b) order by branch_id) from public.promotion_branches b where promotion_id=pk),'[]'));
 end if;
 return r;
end $$;
-- The same atomic implementation is called from the Admin RPC and the restricted worker.
create or replace function studio_private.save_promotion(
 target_id uuid, expected_at timestamptz, changes jsonb, tiers jsonb default null, dates jsonb default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.promotions;begin
 if current_user in ('anon','authenticated') and not public.is_admin() then raise exception 'permission'; end if;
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
 && daterange(p.valid_from,greatest(p.valid_until,(select max((value->>'valid_until')::date) from jsonb_array_elements(coalesce(dates,(select jsonb_agg(to_jsonb(d)) from public.promotion_branches d where d.promotion_id=target_id))))),'[]'))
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

revoke all on function studio_private.save_promotion(uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
create or replace function public.studio_save_promotion(target_id uuid,expected_at timestamptz,changes jsonb,tiers jsonb default null,dates jsonb default null)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'permission';end if;
 return studio_private.save_promotion(target_id,expected_at,changes,tiers,dates);
end $$;
grant usage on schema studio_private to authenticated;
grant execute on function studio_private.save_promotion(uuid,timestamptz,jsonb,jsonb,jsonb) to authenticated;
create function studio_private.perform_command(msg text) returns jsonb language plpgsql set search_path='' as $$
declare
 c public.cms_commands; before_row jsonb; after_row jsonb; data jsonb; cols text; pk uuid; tiers jsonb; dates jsonb;
begin
 select * into strict c from public.cms_commands where message_id=msg for update;
 if c.state not in ('pending','scheduled') then raise exception 'bad-state';end if;
 pk:=c.target;
 before_row:=studio_private.snapshot(c.resource,pk,true);
 if (before_row->>'updated_at')::timestamptz is distinct from c.expected_at then raise exception 'studio-conflict';end if;
 data:=c.payload->'data';
 if jsonb_typeof(data) is distinct from 'object' or data='{}'::jsonb then raise exception 'empty-change';end if;
 if c.resource='studio_items' and (coalesce(data->>'kind',c.module)<>c.module or coalesce(before_row->>'kind',c.module)<>c.module) then raise exception 'wrong-module';end if;
 data:=data-'id'-'updated_at'-'created_at'-'_tiers'-'_dates';
 if c.resource='promotions' then
 tiers:=c.payload->'tiers';dates:=c.payload->'dates';
 pk:=studio_private.save_promotion(pk,c.expected_at,data,tiers,dates);
 else
 select string_agg(format('%I',a.attname),',' order by a.attnum) into cols
 from pg_catalog.pg_attribute a where a.attrelid=format('public.%I',c.resource)::regclass and a.attnum>0 and not a.attisdropped and data?a.attname::text;
 if cols is null then raise exception 'empty-change';end if;
 if pk is null then
 execute format('insert into public.%1$I(%2$s) select %2$s from jsonb_populate_record(null::public.%1$I,$1) returning id',c.resource,cols) into pk using data;
 else
 execute format('update public.%1$I set (%2$s)=(select %2$s from jsonb_populate_record(null::public.%1$I,$1)) where id=$2',c.resource,cols) using data,pk;
 end if;
 end if;
 after_row:=studio_private.snapshot(c.resource,pk);
 if not (after_row @> data) and exists(
 select 1 from jsonb_each(data) d where d.key not in ('starts_at','ends_at','registration_closes_at','branch_scope','branch_ids') and d.value is distinct from after_row->d.key
 ) then raise exception 'verification-failed';end if;
 update public.cms_commands set state='done',target=pk,prior=before_row,result=after_row where message_id=msg;
 if c.action='schedule' and c.payload->>'until' is not null then
 insert into public.cms_commands(message_id,digest,module,resource,action,target,expected_at,payload,original_hash,state,due_at,reference)
 values('off:'||msg,c.digest,c.module,c.resource,'schedule',pk,(after_row->>'updated_at')::timestamptz,'{"data":{"published":false}}',c.original_hash,'scheduled',(c.payload->>'until')::timestamptz,msg);
 end if;
 return after_row;
end $$;

create function studio_private.tick() returns integer language plpgsql set search_path='' as $$
declare c record; n int:=0;
begin
 for c in select message_id from public.cms_commands where state='scheduled' and due_at<=now() order by due_at limit 50 for update skip locked loop
 begin
 perform studio_private.perform_command(c.message_id); n:=n+1;
 exception when others then update public.cms_commands set state='failed',error_code=case when sqlerrm='studio-conflict' then sqlerrm else sqlstate end where message_id=c.message_id;
 end;
 end loop;
 return n;
end $$;
revoke all on function studio_private.tick(),studio_private.perform_command(text),studio_private.snapshot(text,uuid,boolean) from public,anon,authenticated;

create function studio_private.gateway(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 msg text:=req->>'message'; act text:=req->>'action'; tab text:=req->>'resource'; modkey text:=req->>'module';
 pk uuid:=(req->>'target')::uuid; expected timestamptz:=(req->>'version')::timestamptz;
 body jsonb:=req->'payload'; c public.cms_commands; src public.cms_commands; snap jsonb;
 due timestamptz:=(req->>'due')::timestamptz;
begin
 if not exists(select from studio_private.workers where user_id=auth.uid()) then raise exception 'denied';end if;
 if coalesce(req->>'op','') not in ('inspect','execute') then raise exception 'invalid-operation';end if;
 if msg is null or msg!~'^[a-zA-Z0-9_-]{1,100}$' or req->>'digest' is null then raise exception 'invalid-envelope';end if;
 perform pg_advisory_xact_lock(56,hashtext(msg));
 select * into c from public.cms_commands where message_id=msg;
 if found then
 if c.digest is distinct from req->>'digest' then raise exception 'replay';end if;
 else
 if act not in ('apply','propose','approve','restore','schedule','cancel') then raise exception 'action-denied';end if;
 if act in ('approve','restore','cancel') then
 select * into src from public.cms_commands where message_id=req->>'reference' for update;
 if not found or src.module<>modkey or src.resource<>tab or src.digest is distinct from req->>'revision' then raise exception 'wrong-revision';end if;
 pk:=src.target; expected:=src.expected_at;
 if act='approve' and src.state='proposed' then
 body:=src.payload;
 if req->>'op'='execute' then update public.cms_commands set state='approved' where message_id=src.message_id;end if;
 elsif act='restore' and src.state='done' and src.action<>'cancel' then
 expected:=(src.result->>'updated_at')::timestamptz;
 body:=jsonb_build_object('data',coalesce(src.prior-'id'-'created_at'-'updated_at'-'_tiers'-'_dates','{"published":false}'::jsonb));
 if tab='promotions' and src.prior is not null then body:=body||jsonb_build_object('tiers',src.prior->'_tiers','dates',src.prior->'_dates');end if;
 elsif act='cancel' and src.state='scheduled' then
 if req->>'op'='execute' then update public.cms_commands set state='cancelled' where message_id=src.message_id;end if;
 body:='{}';
 else raise exception 'wrong-revision'; end if;
 elsif (pk is null)<>(expected is null) then raise exception 'missing-version';
 end if;
 snap:=studio_private.snapshot(tab,pk);
 if tab='studio_items' and pk is not null and snap->>'kind' is distinct from modkey then raise exception 'wrong-module';end if;
 if req->>'op'='inspect' then return jsonb_build_object('snapshot',snap);end if;
 if act='schedule' and (pk is null or due is null or due<=now() or (body->>'until')::timestamptz<=due) then raise exception 'invalid-date-range';end if;
 if act in ('propose','schedule') and expected is distinct from (snap->>'updated_at')::timestamptz then raise exception 'studio-conflict';end if;
 insert into public.cms_commands(message_id,digest,module,resource,action,target,expected_at,payload,original_hash,state,due_at,reference)
 values(msg,req->>'digest',modkey,tab,act,pk,expected,body,req->>'original_hash',
 case act when 'schedule' then 'scheduled' when 'propose' then 'proposed' when 'cancel' then 'done' else 'pending' end,due,req->>'reference');
 if act in ('apply','approve','restore') then perform studio_private.perform_command(msg);end if;
 select * into strict c from public.cms_commands where message_id=msg;
 end if;
 return jsonb_build_object('state',c.state,'target',c.target,'revision',c.digest,'message',msg,'version',c.result->>'updated_at','due',c.due_at,'error',c.error_code);
end $$;
create function public.studio_command(req jsonb) returns jsonb language sql security invoker set search_path='' as $$ select studio_private.gateway(req) $$;
revoke all on function studio_private.gateway(jsonb),public.studio_command(jsonb) from public,anon;
grant execute on function studio_private.gateway(jsonb),public.studio_command(jsonb) to authenticated;
select cron.schedule('tiger_studio_staging','* * * * *','select studio_private.tick()');
commit;

