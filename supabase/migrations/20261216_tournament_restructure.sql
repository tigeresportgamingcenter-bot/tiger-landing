-- Additive projection. Legacy clients still read tournaments. Idempotent backfill.
begin;
alter table public.tournaments add column if not exists recap_cover text,
 add column if not exists recap_album jsonb not null default '[]';
create table if not exists public.tournament_placements (
 tournament_id uuid references public.tournaments on delete cascade,
 position smallint check(position between 1 and 3), display_name text not null, image_url text,
 primary key(tournament_id, position));
create table if not exists public.tournament_recaps (
 tournament_id uuid primary key references public.tournaments on delete cascade,
 title text, body text, cover_url text);
create table if not exists public.tournament_media (
 tournament_id uuid references public.tournaments on delete cascade,
 sort_order integer, image_url text not null, primary key(tournament_id,sort_order));
do $$ declare t text;begin
 foreach t in array array['tournament_placements','tournament_recaps','tournament_media'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('drop policy if exists studio_admin on public.%I',t);
 execute format('create policy studio_admin on public.%I for all to authenticated using(public.is_admin()) with check(public.is_admin())',t);
 end loop;
end $$;
create or replace function public.studio_project_results(t public.tournaments)
returns void language plpgsql security invoker set search_path='' as $$
begin
 delete from public.tournament_placements where tournament_id=t.id;
 insert into public.tournament_placements
 select t.id,(p->>'position')::smallint,p->>'displayName',p->>'imageUrl'
 from jsonb_array_elements(t.placements) p where p->>'position' in ('1','2','3') and p->>'displayName' is not null;
 insert into public.tournament_recaps values(t.id,t.summary_title,t.summary_content,t.recap_cover)
 on conflict(tournament_id) do update set title=excluded.title,body=excluded.body,cover_url=excluded.cover_url;
 delete from public.tournament_media where tournament_id=t.id;
 insert into public.tournament_media select t.id,n,url from jsonb_array_elements_text(t.recap_album) with ordinality a(url,n);
end $$;
revoke all on function public.studio_project_results(public.tournaments) from public,anon;
grant execute on function public.studio_project_results(public.tournaments) to authenticated;
create or replace function public.studio_results_changed() returns trigger language plpgsql set search_path='' as $$
begin perform public.studio_project_results(new); return new; end $$;
drop trigger if exists studio_results on public.tournaments;
create trigger studio_results after insert or update of placements,summary_title,summary_content,recap_cover,recap_album
on public.tournaments for each row execute function public.studio_results_changed();
select public.studio_project_results(t) from public.tournaments t;
grant select,insert,update,delete on public.tournament_media,public.tournament_placements,public.tournament_recaps to authenticated;
commit;
