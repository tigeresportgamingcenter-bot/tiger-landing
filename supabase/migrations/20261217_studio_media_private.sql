-- G9. Only for tiger-studio-staging (kstvtiakoaljskbajmbt). Private storage for tournament result images.
-- Top 1-3 images, the recap poster and album images are read only through /api/studio-media, and only
-- while a published and verified tournament still references them. Hiding a tournament revokes read access.
begin;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('studio-media','studio-media',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
do $$begin if exists(select from storage.buckets where id='studio-media' and public) then raise exception 'studio-media must be private';end if;end$$;

create schema if not exists media_private;
revoke all on schema media_private from public;
grant usage on schema media_private to anon,authenticated;

-- True when the object is referenced by a tournament that the public site can currently read.
-- Runs as the owner so it does not depend on the caller's table rights; it repeats the public rule (published and verified).
create or replace function media_private.visible(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_name ~ '^tournaments/(top_[123]_image|recap_cover|album_image)/[0-9a-f-]{36}\.(jpg|png|webp)$'
 and exists (
  select from public.tournaments t,lateral (select '/api/studio-media/'||p_name ref) r
  where t.published and t.verified
  and (t.recap_cover=r.ref
   or t.recap_album @> jsonb_build_array(r.ref)
   or t.placements @> jsonb_build_array(jsonb_build_object('imageUrl',r.ref)))
 )
$$;
revoke all on function media_private.visible(text) from public;
grant execute on function media_private.visible(text) to anon,authenticated;

drop policy if exists studio_media_admin on storage.objects;
create policy studio_media_admin on storage.objects to authenticated
 using(bucket_id='studio-media' and public.is_admin())
 with check(bucket_id='studio-media' and public.is_admin());

drop policy if exists studio_media_visible on storage.objects;
create policy studio_media_visible on storage.objects for select to anon,authenticated
 using(bucket_id='studio-media' and media_private.visible(name));

commit;
