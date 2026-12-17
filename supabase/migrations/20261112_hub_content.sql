-- Noi dung cho man hinh trong quan (Tiger Esports Gaming Hub). Chay lai nhieu lan van an toan.
-- Chi them cot va bang moi, khong sua hay xoa du lieu cu.
--
-- Quay lui (neu can):
--   alter table public.promotions drop column if exists display_group;
--   alter table public.gear_items drop column if exists video_url, drop column if exists youtube_url;
--   alter table public.branches drop column if exists hub_hide_hotline;
--   drop table if exists public.hub_qr_codes;

-- 1. Uu dai: "month" = Uu dai trong thang, "dodonew" = Goi qua ban tren app Dodonew.
alter table public.promotions add column if not exists display_group text not null default 'month';
alter table public.promotions drop constraint if exists promotions_display_group_check;
alter table public.promotions add constraint promotions_display_group_check check (display_group in ('month', 'dodonew'));
comment on column public.promotions.display_group is 'Hub trong quan: month = Uu dai trong thang, dodonew = Goi qua ban tren app Dodonew.';

-- 2. Gear: video tai len (kho videos) hoac link YouTube.
alter table public.gear_items add column if not exists video_url text;
alter table public.gear_items add column if not exists youtube_url text;
comment on column public.gear_items.video_url is 'Video MP4/WebM tai len Supabase Storage. Hub trong quan phat duoc ca khi mat internet.';
comment on column public.gear_items.youtube_url is 'Link YouTube. Hub chi phat khi may khach co internet; uu tien thap hon video_url.';

-- 3. Co so: an hotline tren man hinh trong quan (hotline lay tu cot phone).
alter table public.branches add column if not exists hub_hide_hotline boolean not null default false;
comment on column public.branches.hub_hide_hotline is 'True = an hotline tren man hinh Hub trong quan.';

-- 4. Ma QR bo sung o man Khieu nai (vi du Tri an ngay thanh vien). Chi hien khi published va verified.
create table if not exists public.hub_qr_codes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 80),
  subtitle text check (subtitle is null or char_length(subtitle) <= 120),
  image_url text not null,
  image_alt text,
  valid_from date,
  valid_until date,
  branch_scope text,
  sort_order integer not null default 0,
  published boolean not null default false,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hub_qr_codes_publish_requires_verification check (not published or verified),
  constraint hub_qr_codes_valid_range check (valid_from is null or valid_until is null or valid_until >= valid_from)
);

comment on column public.hub_qr_codes.branch_scope is 'De trong = moi co so. Giong cach nhap "Co so ap dung" cua uu dai.';

create index if not exists hub_qr_codes_public_sort_idx
  on public.hub_qr_codes (sort_order, created_at)
  where published and verified;

alter table public.hub_qr_codes enable row level security;

drop policy if exists "Public reads published hub qr codes" on public.hub_qr_codes;
create policy "Public reads published hub qr codes"
  on public.hub_qr_codes for select
  using (published = true and verified = true);

drop policy if exists "Admins manage hub qr codes" on public.hub_qr_codes;
create policy "Admins manage hub qr codes"
  on public.hub_qr_codes for all
  using (public.is_admin())
  with check (public.is_admin());

drop trigger if exists set_hub_qr_codes_updated_at on public.hub_qr_codes;
create trigger set_hub_qr_codes_updated_at
  before update on public.hub_qr_codes
  for each row execute function public.set_updated_at();
