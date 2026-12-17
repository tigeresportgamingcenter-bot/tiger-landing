# Checklist kích hoạt Tiger Esports Admin CMS

Checklist này chỉ dùng Supabase Publishable key. Không nhập, lưu hoặc triển khai `service_role` key trong source code, Vercel hay trình duyệt.

## 1. Migration Supabase

Chạy lần lượt trong Supabase SQL Editor:

1. `supabase/migrations/20260628_phase2a.sql`
2. `supabase/migrations/20260628_phase2a_hardening.sql`
3. `supabase/migrations/20260629_phase2b_tournaments_and_pc_tiers.sql`
4. `supabase/migrations/20260629_phase2b_media_video.sql`
5. `supabase/migrations/20260629_phase2b_tournament_operations.sql`
6. `supabase/migrations/20260630_phase2b_admin_ux_media_tournaments_promotions.sql`
7. `supabase/migrations/20260630_phase2c_promotion_types_and_tiers.sql`
8. `supabase/migrations/20260630_phase2c_fix_promotion_price_nullable.sql`
9. `supabase/migrations/20260701_hero_tournament_members_ux.sql`
10. `supabase/migrations/20260701_faq_admin_cms.sql`
11. `supabase/migrations/20261109_lol_game_and_leaderboard.sql` (thêm game LMHT và bảng xếp hạng tuần/tháng theo cơ sở)
12. `supabase/migrations/20261109_complaints.sql` (không còn dùng: khiếu nại đã chuyển sang Google Biểu mẫu, có thể bỏ qua trên môi trường mới)
13. `supabase/migrations/20261110_gear_rentals.sql` (mục Cho thuê gear)

Migration cuối bổ sung hero video, các trường giải thưởng/thể thức và xếp hạng hội viên theo tháng. Không dùng `service_role` key trong ứng dụng hoặc Vercel.

Sau khi chạy xong, kiểm tra có các bảng:

- `admin_users`
- `branches`
- `promotions`
- `tournaments`
- `hall_of_fame_members`
- `site_images`
- `gallery_items`
- `pc_tiers`

Storage bucket cần có:

- `hero`
- `branches`
- `community`
- `hall-of-fame`
- `members`
- `videos`

## 2. Admin user

1. Vào Supabase → Authentication → Users → Add user.
2. Tạo tài khoản admin bằng email của chủ quán.
3. Copy UUID của user.
4. Chạy:

```sql
insert into public.admin_users (user_id)
values ('UUID_CUA_USER');
```

## 3. Vercel Environment Variables

Thêm cho Production và Preview:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
NEXT_PUBLIC_SITE_URL=https://DOMAIN_PRODUCTION
```

Không thêm `service_role` key.

## 4. Quy tắc nhập nội dung Admin

- Không nhập JSON ở bất kỳ module vận hành nào.
- Khuyến mãi: nhập Điểm nổi bật 1–5, hệ thống tự lưu thành `highlights`.
- Giải đấu: nhập Top 1/2/3 bằng ba ô riêng, hệ thống tự lưu thành `placements`.
- Tổng kết giải đấu: nhập Khoảnh khắc nổi bật 1–5, hệ thống tự lưu thành `highlights`.
- Hội viên chỉ bật public khi `consent_confirmed = true`.
- Nội dung public chỉ hiển thị khi `published = true` và `verified = true`.

## 5. Kiểm thử production

- Landing page trả HTTP 200.
- `/admin/dashboard` yêu cầu đăng nhập.
- Upload ảnh/video thành công.
- Draft không xuất hiện ngoài public.
- Published nhưng chưa verified không xuất hiện ngoài public.
- Khuyến mãi hết hạn không xuất hiện ngoài landing chính.
- Giải `completed` chỉ vào Hall of Fame nếu bật `show_in_hall_of_fame`.

## 6. Trước khi go-live

Chạy:

```bash
npm run lint
npm run type-check
npm run build
npm audit
```

Chỉ nhập dữ liệu thật đã xác minh. Không xóa dữ liệu production nếu không chắc chắn.

## Tiger Studio V2 • G2–G4

Đây là bản kiểm thử tách biệt. Chưa đưa lên máy chủ thật. Giữ nguyên URL quản trị `/admin/dashboard?module=...` để các liên kết đã có vẫn mở được.

### Kiểm tra trên môi trường riêng

1. Dùng bản sao sạch của Supabase có auth, storage, quyền Admin và dữ liệu thử. Áp dụng danh sách migration cũ theo đúng thứ tự ở đầu tài liệu. Thêm `20261112_hub_content.sql` và `20261113_tournament_registration_deadline.sql`. Không sắp xếp lại các file cùng ngày bằng tên.
2. Đối chiếu slug, số lượng bản ghi, hạng trùng trong placements, ảnh và mốc thưởng. Sao lưu dữ liệu trước khi chạy `20261216_cms_revisions.sql`, `20261216_promotion_restructure.sql`, `20261216_tournament_restructure.sql`. Mỗi file tự dùng một giao dịch. Đảm bảo kho studio-drafts riêng tư, quyền ghi kho đích và quyền đọc tệp nguồn chỉ cho đúng tác giả có quyền Admin.
3. Kiểm tra chức năng chọn ảnh, lưu nháp và mở lại bằng cùng tài khoản. Tệp nháp được tải vào studio-drafts. Thao tác lưu bản chính tạo bản sao ở kho công khai kể cả khi ẩn bài. Thử từ chối tải tệp, đóng tab giữa chừng, thử sao chép ảnh và video giữa các kho. Kiểm tra tệp mồ côi riêng trước khi dọn. Không dùng ảnh khách thật.
4. Đăng thử giải có ba ảnh và album. Mở lại trang giải và màn hình kết quả. Đối chiếu bảng con với bản ghi tournaments. Trong giai đoạn tương thích, trigger đồng bộ từ bản ghi cũ, không ghi ngược bảng con.
5. Thử thay poster mà không đổi mốc, lưu sai mốc và mở hai phiên cùng sửa. Kiểm tra hạn chung và hạn riêng theo ngày Việt Nam. Chương trình cũ chưa chọn ID cơ sở vẫn giữ branch_scope. Khi chọn ID thì tên cơ sở được tính lại. Kiểm tra trùng theo tên và lịch. Chưa chạy tự động các lịch Mây, lịch phát Hub và thông báo mới.
6. Khi cần quay lui, dừng ghi, xuất dữ liệu mới, khôi phục phiên bản ứng dụng và bản sao thử đã kiểm chứng. Giữ kho ảnh và lịch sử. Không xóa bảng mới để thử quay lui. Ứng dụng cũ không hiểu ảnh từng hạng và lịch riêng, cần tránh sửa các mục đó bằng giao diện cũ.

### Đọc nội dung

GET `/api/cms/v1/{module}` dùng khóa module trong lib/admin/config.ts, thêm `?id=<uuid>` để đọc chi tiết. Mặc định tối đa 200 dòng. Phiên quản trị cần user hợp lệ và is_admin. drafts và revisions dành riêng cho Admin. Giao diện ghi chỉ dùng trong mô phỏng G5–G6. Các thao tác ghi của Admin vẫn dùng Server Actions.

Đường đọc từ Mây dùng chữ ký Ed25519 của bộ nhận tin cậy. Không cấu hình khóa trên production trong giai đoạn này. Biến server TIGER_STUDIO_READ_PUBLIC_KEY là khóa công khai PEM, TIGER_ZALO_OWNER là ID chính chủ lấy từ nguồn tin cậy. Khóa ký nằm ngoài ứng dụng và ngoài mô hình. Mẫu ký và kiểm thử trong tests/cms/studio.test.ts. Chuỗi ký ràng buộc người gửi, ID tin, kênh, thời gian, phương thức, origin, đường dẫn, truy vấn. Chỉ cho phép HTTPS và chữ ký còn hạn 30 giây. Lượt đọc dùng vai trò anon của Supabase nên chỉ thấy dữ liệu công khai theo RLS. Không cấp cookie quản trị, quyền SQL hay quyền ghi cho bot. Cần kiểm tra metadata Zalo thật và cơ chế chống lặp trước giai đoạn ghi.

### Kiểm thử không kết nối Supabase

Chạy npm run lint, npm run type-check, npm run build và npm run check:phase2b trên bản không có .env.local. Có thể chạy tests/cms/studio.test.ts bằng trình chạy TypeScript hỗ trợ node:test. Để chạy tests/cms/isolated.mjs, cài @electric-sql/pglite trong một thư mục tạm bên ngoài dự án, sao chép riêng file mjs tới đó và gọi node với đường dẫn tuyệt đối từ gốc dự án. Bộ test tạo DB trong bộ nhớ, giả lập auth.uid và bảng storage, không kiểm tra được dịch vụ lưu trữ thực.

### G5–G6 trên Supabase thử nghiệm và Zalo giả lập

Chỉ dùng tiger-studio-staging tại Singapore, mã kstvtiakoaljskbajmbt. Không chạy hàng loạt theo thứ tự tên file. Chạy ba migration G2–G4 theo thứ tự phía trên trước khi áp dụng `20261216_cms_commands.sql`. Staging đã nhận studio_commands và bản sửa studio_command_atomic_approval. File trong repo gộp hai bước cho cơ sở dữ liệu mới. Không chạy lại trên staging hiện có. Bộ kiểm thử PGlite bỏ qua file này vì cần pg_cron.

- POST cùng đường dẫn GET chỉ mở khi TIGER_STUDIO_ENV=staging, URL Supabase khớp chính xác và origin giả lập là https://studio-staging.invalid. Chỉ kiểm thử bằng Request trong tiến trình. Không có endpoint Zalo công khai.
- Dùng tài khoản Auth riêng ngoài admin_users. Chỉ người vận hành cấp tạm UID trong studio_private.workers cho dịch vụ CMS. Không cấp tài khoản này cho mô hình. Chữ ký Ed25519 được xác minh ở CMS, RPC tin cậy dịch vụ đã xác thực. Hai khóa thử tách biệt ký lệnh chính chủ và đề xuất. Không đưa khóa bí mật vào bộ nhớ của bot. Sau thử nghiệm gỡ UID khỏi danh sách dịch vụ và khóa đăng nhập thử.
- Đặt NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY và các cặp biến EMAIL, PASSWORD theo tiền tố STUDIO_WORKER_, QA_ADMIN_, QA_READER_ trong tiến trình thử riêng. Đặt QA_PROMOTION là UUID ưu đãi nạp thử có hai cơ sở với hạn trước 2030 và QA_TOURNAMENT là UUID giải thử đã kết thúc có đủ ba ảnh. Chạy `tsx tests/cms/mock-zalo.ts` ở bản sao không có .env.local. Test tự tạo cặp khóa mới, dữ liệu FAQ và slide giả. Không dùng dữ liệu khách hàng.
- Lệnh gốc có cấu trúc, ràng buộc module, trường sửa, mã tin, người gửi, kênh, thời gian và URL. Mã tin cũ trả biên nhận cũ. Duyệt, hủy lịch và khôi phục cần mã lệnh gốc cùng mã băm phiên bản. Khôi phục lệnh tạo mới sẽ ẩn nội dung. Xung đột phiên bản yêu cầu đọc lại. Mã 422 yêu cầu hỏi rõ dữ liệu. Biên nhận trả đường dẫn quản trị tương đối.
- Lịch nhận ISO có Z hoặc +07:00. pg_cron kiểm tra mỗi phút. Lịch tắt dùng phiên bản sau khi bật. Chỉnh tay sau khi đặt lịch sẽ chặn ghi đè. Xem nhật ký trong Hoạt động, Bản nháp và Lịch thực hiện khi bật chế độ staging. Tác vụ thất bại cần kiểm tra và lên lịch mới.
- Chưa xác minh tin Zalo thật, xử lý tiếng Việt tự do, gửi trả tin, upload qua Mây, đồng bộ Hub/CSKH hay làm mới cache trang công khai sau lịch tự động. Không kết nối tài khoản thật hoặc triển khai production theo checklist thử nghiệm này.

### G9 Kho ảnh riêng cho kết quả giải đấu

Chỉ áp dụng cho tiger-studio-staging, mã kstvtiakoaljskbajmbt. Chưa áp dụng cho production. Migration `20261217_studio_media_private.sql` đã áp dụng lên staging với tên studio_media_private. Không chạy lại trên staging hiện có.

- Ảnh Top 1–3, poster tổng kết và album mới của giải đấu lưu ở bucket riêng `studio-media`. Giá trị trong cơ sở dữ liệu là đường dẫn `/api/studio-media/tournaments/<trường>/<uuid>.<đuôi>`. Ảnh bìa giải, ảnh video và mọi ảnh khác vẫn ở bucket công khai. Ảnh cũ chưa chuyển, giữ nguyên cho đến khi kiểm kê tham chiếu dùng chung.
- Quyền đọc do RLS của Storage quyết định qua hàm `media_private.visible`: chỉ khi có giải published và verified tham chiếu đúng đường dẫn. Admin đọc được mọi ảnh trong bucket để xem trước. Không dùng service_role.
- Website và Hub đọc qua `/api/studio-media`, luôn `no-store`, ẩn thì trả 404. Các trang hiển thị bỏ qua cache của Next Image cho ảnh này. Hub nhận đường dẫn tương đối trong feed rồi đổi thành địa chỉ đầy đủ theo STUDIO_HUB_ORIGIN. Hub chỉ nhận https hoặc http trên loopback cho đúng đường dẫn này.
- Đã kiểm thử trên staging: đăng từ Admin, ẩn, hiện lại, bỏ xác minh, thay ảnh, xung đột phiên bản, xóa giải và luồng Hub. Gọi trực tiếp URL Supabase bằng khóa publishable bị chặn ngay khi ẩn.

**Giới hạn đã chấp nhận (anh Tuấn Anh quyết ngày 17/12/2026):** CDN của Supabase vẫn có thể trả bản sao cũ cho request mang JWT, gồm khóa anon cũ hoặc token người dùng, gọi thẳng URL Supabase đúng token đã gọi trước đó. Đo được còn 200 sau 600 giây kể từ lúc ẩn, chưa biết thời hạn tối đa. Đặt cacheControl bằng 0 khi tải lên không loại bỏ được. Đường website và Hub dùng khóa publishable nên bị chặn tức thì. Khách không biết URL Supabase vì trang chỉ lộ `/api/studio-media/`. Chưa xử lý: tắt khóa anon cũ hoặc policy dùng header bí mật. Không hứa thu hồi bản người dùng đã tải về. Hub giữ tệp đã tải về đĩa đến khi `prune` chạy sau 1 giờ ân hạn.

**Còn lại:** tệp cũ sau khi thay hoặc xóa ảnh vẫn nằm trong bucket nhưng không ai đọc được, cần dọn định kỳ. Chưa kiểm bản build tối ưu trên CDN thật và phản hồi khi Supabase gián đoạn.
