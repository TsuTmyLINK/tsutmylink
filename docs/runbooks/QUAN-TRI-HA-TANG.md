# Runbook - dựng hạ tầng trang quản trị (QT1, cập nhật QT2b - ADR-0020)

Phạm vi: Worker `tsutmylink-quantri` (+ bản thử `tsutmylink-quantri-thu`), D1, Cloudflare Access. Mã ở `admin/`; quyết định ở
`docs/adr/ADR-0019-*` (L1-L7) và ADR-0037 bộ quy ước. Việc dưới đây ghi trạng thái **hạ tầng thật** nên do chủ dự án hoặc phiên điều
phối làm bằng token đúng nhóm quyền (ADR-0003/0031); mã trong repo từ chối deploy khi còn thiếu bước (`admin/scripts/kiem-cau-hinh.mjs --deploy`).

## 0. Quyền cần có

Token CI tầng 0 hiện chỉ có `Account · Cloudflare Pages · Edit` (dùng cho website). Deploy Worker + D1 cần thêm `Workers Scripts · Edit`,
`D1 · Edit` (và `Workers Routes`/`DNS` cho tên miền riêng) - nhóm quyền riêng, KHÔNG nới token Pages. Chưa có ⇒ ghi việc 👤 vào STATE, không
dùng token rộng hơn cần.

## 1. Thứ tự dựng (mỗi môi trường: `production` rồi `staging`)

1. **D1**: `wrangler d1 create tsutmylink-quantri` (và `tsutmylink-quantri-thu`); điền `database_id` vào `admin/wrangler.jsonc` (PR, làn C). Hai CSDL
   riêng nhau và riêng với mọi hệ thống khác (L5).
2. **Tên miền**: `quantri-tmylink.tsumind.com` (production), `quantri-tmylink-thu.tsumind.com` (thử) - bản ghi do `custom_domain` của route tạo
   khi deploy lần đầu. KHÔNG bật `workers.dev`, URL xem trước (`workers_dev`/`preview_urls` = `false`, cổng cấu hình ép).
3. **Cloudflare Access** (team `purple-cake-8f2a`): HAI ứng dụng mỗi môi trường - làm đủ danh sách ở mục 3a. Điền AUD ứng dụng thường vào
   `ACCESS_AUD`, AUD ứng dụng nhạy vào `ACCESS_AUD_NHAY` của đúng môi trường (bốn AUD khác nhau; cổng cấu hình ép).
4. **Service Token giám sát**: policy riêng chỉ cho token này; Worker tự giới hạn token chỉ `GET /healthz` (test `worker.test.ts`).
5. **D1 migration**: `npx wrangler d1 migrations apply DB --remote` (production) / `--env staging` (thử).
6. **Deploy thử trước**: `npx wrangler deploy --env staging`; kiểm bằng trình duyệt qua Access + `GET /healthz` bằng Service Token.
7. **Bật CI**: đặt biến repo `ADMIN_DEPLOY_ENABLED=true`; từ đó gộp `main` tạo lượt deploy production ở Environment `production-may-chu`, chạy sau khi chủ dự án duyệt (`API-HA-TANG.md` mục 2a).

### 3a. Danh sách việc Access (ADR-0020, ADR-0037 mục 2.3.1 L3-A/L6-A) - kiểm lại mỗi lần đổi cấu hình, chụp ảnh lưu kèm phiếu

Đăng nhập bảng điều khiển Cloudflare bằng tài khoản có khoá bảo mật riêng. Với MỖI môi trường:

- [ ] **Ứng dụng thường** phủ cả tên miền (`quantri-tmylink[-thu].tsumind.com`, mọi đường), phiên ≤ 24 giờ.
- [ ] **Ứng dụng nhạy** phủ đúng đường `quantri-tmylink[-thu].tsumind.com/nhay/*`, **phiên ứng dụng 15 phút**.
- [ ] Cả hai ứng dụng: policy **Allow theo danh sách email cụ thể** (không theo miền, không "everyone"), không Service Auth (trừ policy riêng của
      Service Token giám sát ở ứng dụng thường, chỉ `/healthz`).
- [ ] Cả hai ứng dụng: **tắt One-time PIN**; chỉ bật IdP có MFA bắt buộc (Google bật xác minh 2 bước / GitHub bật 2FA).
- [ ] **MFA độc lập của Cloudflare Access** (khoá bảo mật/TOTP do Access kiểm): bật cho cả hai ứng dụng nếu tài khoản có tính năng này, với thời hạn
      MFA của ứng dụng nhạy ≤ 15 phút. Không có ⇒ ghi rõ trong phiếu (rủi ro chấp nhận ADR-0020 mục 2.4).
- [ ] Cookie hai ứng dụng: SameSite Lax hoặc Strict, HttpOnly; bật "binding cookie" nếu có.
- [ ] Phiên chung của team (global session): ngắn nhất có thể; xem kết quả spike ADR-0020 mục 2.6 về `iat`.
- [ ] Mỗi email trong danh sách: chủ hộp thư đã bật xác minh 2 bước (hỏi và ghi ngày kiểm). **Chủ dự án chốt 17/12/2026: chỉ MỘT email quản trị**
      (`dev.nguyentrangtinhsu@gmail.com`; rủi ro chấp nhận ADR-0020 mục 2.4). Luật hai người không thể thoả với một tài khoản (cờ `che_do_hai_nguoi`
      giữ `false`, KHÔNG tự bật); mất hộp thư ⇒ cửa khẩn cấp mục 5 bằng token Cloudflare. Thêm người thứ hai là quyết định riêng của chủ dự án.

Thêm người: (1) thêm email vào policy CẢ HAI ứng dụng; (2) Quản trị viên/Chủ thêm email + vai trò ở màn Tài khoản (hiệu lực ngay; khi luật hai
người bật mà vai trò là phát hành ⇒ cần người phát hành khác duyệt mở khoá). Bớt người: khoá tài khoản ở màn Tài khoản (hiệu lực request kế) VÀ
xoá email khỏi hai policy + thu hồi phiên Access của họ (Zero Trust > Users > Revoke session).

## 2. Kiểm nghiệm sau khi dựng (đủ trước khi coi QT1 xong)

- Không JWT: `curl -sI https://quantri-tmylink.tsumind.com/` ⇒ Access chuyển hướng đăng nhập (302), KHÔNG 200.
- Đi thẳng vào Worker (bỏ qua Access) không có đường nào: `tsutmylink-quantri.<tài khoản>.workers.dev` không phục vụ; URL xem trước không tồn tại.
- `/healthz` bằng Service Token ⇒ `200 {"ok":true,...}`; Service Token gọi `/` hoặc `/api/x` ⇒ 403.
- Header: `curl -sI` bằng Service Token tới `/healthz` có `strict-transport-security`, `x-robots-tag: noindex`, CSP `default-src 'none'`.
- QT2b: `curl -sI https://quantri-tmylink.tsumind.com/nhay/api/con-han` không JWT ⇒ Access chuyển hướng (302). Trong trình duyệt: vào trang thường
  rồi mở `/nhay/api/con-han` ⇒ Access đòi đăng nhập lại ứng dụng nhạy, sau đó `{"ok":true}`; chờ > 15 phút gọi lại ⇒ đòi đăng nhập lại (hoặc 403
  `can-xac-thuc-lai`). Email có trong Access mà chưa có tài khoản ⇒ trang báo "chưa được cấp vai trò" (403).

## 3. Việc chủ dự án (👤) còn lại khi chưa có token đủ quyền

Cấp token nhóm Workers/D1 (hạn ≤ 30 ngày cho ghi production) hoặc chạy các bước 1-3 trên, rồi báo để điền `database_id`/`ACCESS_AUD`.

## 4. Tài khoản Chủ hệ thống đầu tiên (chỉ chủ dự án, chạy MỘT lần mỗi môi trường)

Không có route HTTP tạo chủ (ADR-0019 mục 2.3 "Phân cấp"). Sau khi migration đã áp:

```sh
cd admin
node scripts/tao-chu-dau-tien.mjs --env staging --email <email trong danh sách Access> --ten "<tên hiển thị>"
```

- Lệnh đọc đuôi chuỗi kiểm toán, ghi tài khoản `chu` (trạng thái hoạt động) + dòng kiểm toán trong MỘT lô `wrangler d1 execute`. Có `chu` rồi ⇒
  lệnh từ chối. Từ QT2b không còn liên kết kích hoạt hay passkey: email đó có trong policy CẢ HAI ứng dụng Access là vào được.
- Lặp lại với `--env production` khi ra mắt (QT7).

### 4b. Nhập danh bạ từ gói cấu hình vào nháp (một lần, QT3)

Sau khi migration `0003_danh_ba.sql` đã áp ở môi trường đó, từ thư mục `admin/`:

```sh
npm run build:wasm
node scripts/nhap-tu-goi.mjs --env staging --goi ../packs/an-giang-nui-cam.json
```

- Chỉ chạy khi nháp đang trống; một liên kết trượt bộ kiểm ⇒ không ghi gì. Giữ `key` của gói, bỏ giám sát và tên đơn vị.
- Lệnh ghi dòng kiểm toán `danh_ba.nhap_tu_goi` nối vào chuỗi băm. Kết quả là NHÁP: chưa ai thấy cho tới khi phát hành.

## 5. Cửa khẩn cấp: Chủ hệ thống bị khoá/xoá hoặc mất hộp thư (CONTROL_PLANE.md mục 3)

Chỉ chủ dự án; không có tài khoản cửa sau nào trong mã. Mất hộp thư: trước hết thêm email MỚI vào policy hai ứng dụng Access (bằng tài khoản
Cloudflare, khoá bảo mật riêng), rồi:

```sh
node scripts/tao-chu-dau-tien.mjs --env production --email <email chủ mới> --ten "<tên>" --khan-cap --email-cu <email chủ cũ>
```

Không đổi email thì bỏ `--email-cu` (lệnh chỉ mở lại tài khoản `chu` bị khoá/xoá). Lệnh ghi dòng `cua_khan_cap.mo_lai` vào chuỗi kiểm toán. Không
còn ai duyệt được đề nghị mà chế độ hai người đang bật ⇒ thêm `--tat-hai-nguoi`: tắt cờ, ghi trong cùng dòng kiểm toán. Bật lại ở màn Đề nghị khi
đã đủ hai người phát hành. Đang đóng băng mà chỉ có một người phát hành ⇒ thêm `--go-dong-bang` sau khi xử lý xong sự cố (`SU-CO-QUAN-TRI.md` mục 2). Xoá email cũ khỏi hai policy Access và thu hồi mọi phiên Access của nó.

Sau khi vào lại: xem nhật ký kiểm toán (chuỗi phải "toàn vẹn"), thu hồi phiên Access lạ ở Cloudflare, rà các thao tác gần nhất.

## 6. Nâng production lên QT2b (một lần)

1. Làm đủ mục 3a cho production (ứng dụng nhạy, tắt One-time PIN...), điền `ACCESS_AUD_NHAY` vào `admin/wrangler.jsonc` (PR). Cổng
   `kiem-cau-hinh.mjs --deploy production` từ chối khi biến này trống, nên PR QT2b chỉ gộp sau bước này.
   Trước khi gộp, liệt kê người sẽ THÀNH người phát hành ngay khi deploy (trước đây cần ≥ 2 passkey, nay chỉ cần vai trò + hoạt động - rà opus N2):
   `npx wrangler d1 execute tsutmylink-quantri --remote --command "SELECT email, vai_tro FROM tai_khoan WHERE vai_tro IN ('chu','quan_tri') AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL"`
   - chủ dự án xác nhận từng email, khoá những tài khoản không còn dùng trước khi gộp.
2. Gộp PR: CI áp `0005` (chỉ thêm cột, không phá huỷ) rồi deploy Worker mới. Kiểm theo mục 2 (dòng QT2b). Worker ký (`admin/ky/`, binding `KY`,
   deploy từ PR3c) dùng chung `SQL_NGUOI_PHAT_HANH`: bản ký đang chạy PHẢI là bản từ QT2b trở lên, nếu không người phát hành mới bị Worker ký từ chối
   (đóng, an toàn) và `0006` sẽ làm Worker ký cũ hỏng hẳn (rà opus N1). Đề nghị tạo trước QT2b (không có `van_tay_dich`) phải huỷ và tạo lại.
3. Tài khoản đang `cho_kich_hoat` từ thời passkey: không tự kích hoạt - Quản trị viên mở khoá từng tài khoản nếu vẫn cần.
4. Sau ≥ 7 ngày chạy ổn: sao lưu D1 (`SU-CO-QUAN-TRI.md` mục 6), rồi PR migration
   `0006` gỡ bảng `passkey`, `loi_moi`, `phien`, `thu_thach` - CHỈ khi Worker ký đang chạy là bản QT2b trở lên. Khôi phục D1 về trước QT2b (T49) ⇒ đối chiếu `tai_khoan` với kiểm toán trước khi mở lại.
