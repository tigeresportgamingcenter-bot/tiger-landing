-- Test fixtures only, disposable database.
insert into auth.users(id) values('11111111-1111-1111-1111-111111111111');
insert into public.admin_users(user_id) values('11111111-1111-1111-1111-111111111111');
select set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
set role authenticated;
insert into storage.objects(bucket_id,name) values('studio-drafts','11111111-1111-1111-1111-111111111111/file');
insert into public.branches(id,slug,name,area,address) values('22222222-2222-2222-2222-222222222222','tiger-2','Tiger 2','TH','Mock');
insert into public.tournaments(slug,name,game,placements,recap_album) values('cup','Tiger cup','Valorant','[{"position":1,"displayName":"A","imageUrl":"a.webp"},{"position":2,"displayName":"B"},{"position":3,"displayName":"C"}]','["album.webp"]');
do $$ declare k uuid;v timestamptz;begin
 assert (select count(*)=3 from public.tournament_placements);
 assert (select image_url='a.webp' from public.tournament_placements where position=1);
 assert (select count(*)=1 from public.tournament_media);
 k:=public.studio_save_promotion(null,null,'{"name":"Test","slug":"test","promotion_type":"topup_bonus","display_group":"month","highlights":[],"note":"","valid_until":"2026-12-31","featured":false,"verified":true,"published":true}', '[{"pay_amount":100,"receive_amount":150,"bonus_amount":50,"sort_order":0}]');
 select updated_at into v from public.promotions where id=k;
 begin
 perform public.studio_save_promotion(k,v,'{"name":"Lost"}','[{"pay_amount":100,"receive_amount":1,"bonus_amount":0,"sort_order":0}]');
 raise exception 'should have failed';
 exception when check_violation then null;end;
 assert (select name='Test' from public.promotions where id=k);
 assert (select count(*)=1 from public.promotion_tiers where promotion_id=k);
 perform public.studio_save_promotion(k,v,'{"image_url":"poster"}',null,'[{"branch_id":"22222222-2222-2222-2222-222222222222","valid_until":"2027-01-05"}]');
 begin
 perform public.studio_save_promotion(null,null,'{"name":"Test","slug":"second","published":true,"valid_from":"2027-01-04","valid_until":"2027-01-05"}');
 raise exception 'missing overlap';
 exception when others then if sqlerrm<>'promotion-overlap' then raise; end if;end;
 assert (select count(*)=1 from public.promotion_branches where promotion_id=k);
 assert (select receive_amount=150 from public.promotion_tiers where promotion_id=k);
 begin perform public.studio_save_promotion(k,v-interval '1 second','{}'); raise exception 'missing conflict';
 exception when others then if sqlerrm<>'studio-conflict' then raise;end if;end;
end $$;
insert into public.cms_drafts(resource,content) values('promotions','{}');
select set_config('test.uid','33333333-3333-3333-3333-333333333333',false);
set role authenticated;
do $$begin
 assert not exists(select from storage.objects);assert not exists(select from public.cms_drafts);
 assert not exists(select from public.cms_revisions);
 begin perform public.studio_save_promotion(null,null,'{}'); raise exception 'unprotected';
 exception when others then if sqlerrm<>'permission' then raise;end if;end;
end$$;
reset role;
