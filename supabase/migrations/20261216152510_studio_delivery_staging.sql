-- G7. Only for tiger-studio-staging. No credentials are provisioned here.
begin;
create schema delivery_private;
revoke all on schema delivery_private from public, anon, authenticated;
create table delivery_private.grants (
 token_hash bytea primary key check(octet_length(token_hash)=32),
 channel text not null check(channel in ('hub','cskh')),
 branch_id uuid not null references public.branches(id) on delete cascade,
 expires_at timestamptz not null
);
alter table delivery_private.grants enable row level security;
revoke all on delivery_private.grants from public,anon,authenticated;

-- Legacy text scopes accept exact names/slugs only. Never match Tiger 1 to Tiger 10.
create function delivery_private.matches(scope text, slug text, name text)
returns boolean language sql immutable set search_path='' as $$
 select nullif(trim(scope),'') is null or exists (
 select from regexp_split_to_table(scope,'[,;|]') as parts(part)
 where lower(trim(part)) in (lower(slug),lower(name)))
$$;
revoke all on function delivery_private.matches(text,text,text) from public,anon,authenticated;

create function delivery_private.snapshot(p_channel text,p_branch text,p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 b public.branches;
 today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
 data jsonb;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
 select r.* into b from public.branches r join delivery_private.grants g on g.branch_id=r.id
 where r.slug=p_branch and r.published and r.verified and g.channel=p_channel
 and g.token_hash=sha256(convert_to(p_token,'UTF8')) and g.expires_at>statement_timestamp();
 if not found then return null; end if;

 with promos as (
 select p.id,p.slug,p.name,p.promotion_type,p.display_group,p.price,p.highlights,p.note,p.image_url,
 p.valid_from,coalesce(d.valid_until,p.valid_until) valid_until,p.featured
 from public.promotions p left join public.promotion_branches d on d.promotion_id=p.id and d.branch_id=b.id
 where p.published and p.verified and (p.valid_from is null or p.valid_from<=today)
 and (coalesce(d.valid_until,p.valid_until) is null or coalesce(d.valid_until,p.valid_until)>=today)
 and case when cardinality(p.branch_ids)>0 then b.id=any(p.branch_ids)
 else delivery_private.matches(p.branch_scope,b.slug,b.name) end
 ), tiers as (
 select t.promotion_id,t.pay_amount,t.receive_amount,t.bonus_amount,t.note,t.sort_order
 from public.promotion_tiers t join promos p on p.id=t.promotion_id where p.promotion_type='topup_bonus'
 ), events as (
 select t.id,t.slug,t.name,t.game,t.held_on,t.branch_name,t.starts_at,t.ends_at,t.registration_closes_at,
 case when t.status='registration_open' and not reg.opened then 'upcoming' else t.status end status,
 reg.opened registration_open,case when reg.opened then t.registration_url end registration_url,
 t.entry_fee,t.format,t.prize_pool,t.image_url,t.image_alt,t.poster_url,t.video_provider,t.video_url,
 case when t.status='completed' then t.summary_content end summary_content,
 case when t.status='completed' then coalesce((
  select jsonb_agg(jsonb_build_object('position',el->'position','displayName',el->>'displayName',
  'image_url',coalesce(el->>'imageUrl',el->>'image_url')) order by el->>'position')
  from jsonb_array_elements(t.placements) el where el->>'position' in ('1','2','3')
 ),'[]'::jsonb) else '[]'::jsonb end placements
 from public.tournaments t cross join lateral (
 select coalesce(t.status='registration_open' and t.registration_open and nullif(t.registration_url,'') is not null
 and (t.registration_closes_at is null or statement_timestamp()<t.registration_closes_at)
 and (t.starts_at is null or statement_timestamp()<t.starts_at),false) opened) reg
 where t.published and t.verified and delivery_private.matches(t.branch_name,b.slug,b.name)
 ), equipment as (
 select id,name,category,description,specs,price,price_unit,note,image_url,image_alt,out_of_stock,sort_order,video_url,youtube_url
 from public.gear_items where published and verified and delivery_private.matches(branch_scope,b.slug,b.name)
 ), visible as (
 select id,kind,title,body,image_url,duration_seconds,sort_order from public.studio_items
 where published and verified and (branch_id is null or branch_id=b.id)
 and (starts_at is null or starts_at<=statement_timestamp()) and (ends_at is null or ends_at>statement_timestamp())
 and (kind='announcements' or (p_channel='hub' and kind='slides'))
 )
 select jsonb_build_object(
 'branches',jsonb_build_array(jsonb_build_object('id',b.id,'name',b.name,'slug',b.slug,'address',b.address,
 'opening_hours',b.opening_hours,'map_url',b.map_url,'phone',case when not b.hub_hide_hotline then b.phone end,'hub_hide_hotline',b.hub_hide_hotline)),
 'promotions',coalesce((select jsonb_agg(p order by p.featured desc,p.id) from promos p),'[]'),
 'promotionTiers',coalesce((select jsonb_agg(t order by promotion_id,sort_order,pay_amount) from tiers t),'[]'),
 'tournaments',coalesce((select jsonb_agg(t order by held_on desc,id) from events t),'[]'),
 'gear',coalesce((select jsonb_agg(e order by sort_order,id) from equipment e),'[]')
 ) || case when p_channel='hub' then jsonb_build_object(
 'studioItems',coalesce((select jsonb_agg(v order by sort_order,id) from visible v),'[]'),
 'members',coalesce((select jsonb_agg(m order by honor_month desc,sort_order,id) from
 (select id,display_name,tier,period_label,honor_month,image_url,member_points,sort_order,consent_confirmed
 from public.hall_of_fame_members where published and verified and consent_confirmed) m),'[]'),
 'leaderboard',coalesce((select jsonb_agg(l order by period_start desc,rank,id) from
 (select id,branch_slug,period_type,period_start,rank,display_name,points,consent_confirmed
 from public.leaderboard_entries where published and verified and consent_confirmed and branch_slug=b.slug) l),'[]'),
 'qrCodes',coalesce((select jsonb_agg(q order by sort_order,id) from
 (select id,title,subtitle,image_url,image_alt,valid_from,valid_until,sort_order from public.hub_qr_codes
 where published and verified and delivery_private.matches(branch_scope,b.slug,b.name)
 and (valid_from is null or valid_from<=today) and (valid_until is null or valid_until>=today)) q),'[]')
 ) else jsonb_build_object(
 'announcements',coalesce((select jsonb_agg(v order by sort_order,id) from visible v),'[]'),
 'faq',coalesce((select jsonb_agg(f order by sort_order,id) from
 (select id,question,answer,sort_order from public.faq_items where published and verified) f),'[]'),
 'pcTiers',coalesce((select jsonb_agg(pc order by sort_order,id) from
 (select id,slug,name,subtitle,cpu,gpu,ram,monitor,mainboard,storage,peripherals,hourly_price,sort_order
 from public.pc_tiers where published and verified and delivery_private.matches(branch_scope,b.slug,b.name)) pc),'[]')
 ) end into data;
 return jsonb_build_object('channel',p_channel,'branch',p_branch,'source',data);
end $$;
create function public.studio_delivery(p_channel text,p_branch text,p_token text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select delivery_private.snapshot(p_channel,p_branch,p_token)
$$;
revoke all on function public.studio_delivery(text,text,text),delivery_private.snapshot(text,text,text) from public,authenticated,anon;
grant usage on schema delivery_private to anon;
grant execute on function public.studio_delivery(text,text,text),delivery_private.snapshot(text,text,text) to anon;
commit;
