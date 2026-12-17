begin;
alter table public.pc_tiers add column if not exists hourly_price integer check(hourly_price>=0);
-- Scheduling, announcements and Hub content remain admin-only until the delivery phase.
create table if not exists public.studio_items(
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('announcements','slides','air','jobs')),
 title text not null, body text, branch_id uuid references public.branches on delete restrict,
 image_url text, starts_at timestamptz, ends_at timestamptz, duration_seconds int check(duration_seconds>0),
 published boolean not null default false, verified boolean not null default false, sort_order integer default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(not published or verified), check(ends_at>=starts_at));
alter table public.studio_items enable row level security;
drop policy if exists studio_admin on public.studio_items;
create policy studio_admin on public.studio_items to authenticated using(public.is_admin()) with check(public.is_admin());
drop trigger if exists studio_timestamp on public.studio_items;
create trigger studio_timestamp before update on public.studio_items for each row execute function public.set_updated_at();
create table if not exists public.cms_drafts(
 id uuid primary key default gen_random_uuid(), author uuid not null default auth.uid(),
 resource text not null, record_id uuid, base_version timestamptz,
 content jsonb not null, created_at timestamptz not null default now());
alter table public.cms_drafts enable row level security;
drop policy if exists studio_drafts on public.cms_drafts;
create policy studio_drafts on public.cms_drafts to authenticated
 using(public.is_admin() and author=auth.uid()) with check(public.is_admin() and author=auth.uid());
create table if not exists public.cms_revisions(
 id uuid primary key default gen_random_uuid(), resource text not null, record_id uuid not null,
 actor uuid, operation text not null, previous jsonb, current_data jsonb,
 created_at timestamptz not null default clock_timestamp());
alter table public.cms_revisions enable row level security;
drop policy if exists studio_log on public.cms_revisions;
create policy studio_log on public.cms_revisions for select to authenticated using(public.is_admin());
create index if not exists studio_latest on public.cms_revisions(created_at desc);
create or replace function public.studio_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.cms_revisions(resource,record_id,actor,operation,previous,current_data)
 values(tg_table_name,coalesce(new.id,old.id),auth.uid(),tg_op,to_jsonb(old),to_jsonb(new));
 return null;
end $$;
revoke all on function public.studio_audit() from public,anon,authenticated;
do $$ declare t text;begin
 foreach t in array array['studio_items','branches','promotions','tournaments','promotion_tiers','hall_of_fame_members','site_images','gallery_items','pc_tiers','faq_items','gear_items','hub_qr_codes','leaderboard_entries'] loop
 execute format('drop trigger if exists studio_audit on public.%I',t);
 execute format('create trigger studio_audit after insert or update or delete on public.%I for each row execute function public.studio_audit()',t);
 end loop;
end $$;
grant select,insert,update,delete on public.studio_items,public.cms_drafts to authenticated;
grant select on public.cms_revisions to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('studio-drafts','studio-drafts',false,26214400,array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
on conflict(id) do nothing;
do $$begin if exists(select from storage.buckets where id='studio-drafts' and public) then raise exception 'studio-drafts must be private';end if;end$$;
drop policy if exists studio_private_media on storage.objects;
create policy studio_private_media on storage.objects to authenticated
 using(bucket_id='studio-drafts' and public.is_admin() and split_part(name,'/',1)=auth.uid()::text)
 with check(bucket_id='studio-drafts' and public.is_admin() and split_part(name,'/',1)=auth.uid()::text);
commit;
