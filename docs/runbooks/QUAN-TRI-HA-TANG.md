# Runbook - dựng hạ tầng trang quản trị (QT1)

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
3. **Cloudflare Access** (team `purple-cake-8f2a`): một ứng dụng Access PHỦ CẢ tên miền (không chỉ `/`; gồm `/api`), policy allow theo danh sách
   email cụ thể, phiên ≤ 24 giờ. Mỗi môi trường một ứng dụng, AUD riêng. Điền AUD vào `ACCESS_AUD` của đúng môi trường.
4. **Service Token giám sát**: policy riêng chỉ cho token này; Worker tự giới hạn token chỉ `GET /healthz` (test `worker.test.ts`).
5. **D1 migration**: `npx wrangler d1 migrations apply DB --remote` (production) / `--env staging` (thử).
6. **Deploy thử trước**: `npx wrangler deploy --env staging`; kiểm bằng trình duyệt qua Access + `GET /healthz` bằng Service Token.
7. **Bật CI**: đặt biến repo `ADMIN_DEPLOY_ENABLED=true`; từ đó gộp `main` tự deploy production qua Environment `production`.

## 2. Kiểm nghiệm sau khi dựng (đủ trước khi coi QT1 xong)

- Không JWT: `curl -sI https://quantri-tmylink.tsumind.com/` ⇒ Access chuyển hướng đăng nhập (302), KHÔNG 200.
- Đi thẳng vào Worker (bỏ qua Access) không có đường nào: `tsutmylink-quantri.<tài khoản>.workers.dev` không phục vụ; URL xem trước không tồn tại.
- `/healthz` bằng Service Token ⇒ `200 {"ok":true,...}`; Service Token gọi `/` hoặc `/api/x` ⇒ 403.
- Header: `curl -sI` bằng Service Token tới `/healthz` có `strict-transport-security`, `x-robots-tag: noindex`, CSP `default-src 'none'`.

## 3. Việc chủ dự án (👤) còn lại khi chưa có token đủ quyền

Cấp token nhóm Workers/D1 (hạn ≤ 30 ngày cho ghi production) hoặc chạy các bước 1-3 trên, rồi báo để điền `database_id`/`ACCESS_AUD`.

## 4. Tài khoản Chủ hệ thống đầu tiên (QT2, chỉ chủ dự án, chạy MỘT lần mỗi môi trường)

Không có route HTTP tạo chủ (ADR-0019 mục 2.3 "Phân cấp"). Sau khi migration `0002` đã áp:

```sh
cd admin
node scripts/tao-chu-dau-tien.mjs --env staging --email <email trong danh sách Access> --ten "<tên hiển thị>" --ra ~/.config/tsumind/quantri-kich-hoat.txt
```

- Lệnh đọc đuôi chuỗi kiểm toán, ghi tài khoản `chu` + lời mời một lần (chỉ băm) + dòng kiểm toán trong MỘT lô `wrangler d1 execute`.
  Có `chu` rồi ⇒ lệnh từ chối.
- Liên kết KHÔNG in ra màn hình: nằm trong tệp `--ra` (quyền 600). Mở liên kết trong trình duyệt đã đăng nhập Access bằng ĐÚNG email trên,
  tạo passkey, rồi vào "Tài khoản của tôi" thêm passkey thứ hai trên thiết bị khác (cần ≥ 2 passkey để được phát hành). Xoá tệp `--ra`.
- Lặp lại với `--env production` khi ra mắt (QT7).

### 4b. Nhập danh bạ từ gói cấu hình vào nháp (một lần, QT3)

Sau khi migration `0003_danh_ba.sql` đã áp ở môi trường đó, từ thư mục `admin/`:

```sh
npm run build:wasm
node scripts/nhap-tu-goi.mjs --env staging --goi ../packs/an-giang-nui-cam.json
```

- Chỉ chạy khi nháp đang trống; một liên kết trượt bộ kiểm ⇒ không ghi gì. Giữ `key` của gói, bỏ giám sát và tên đơn vị.
- Lệnh ghi dòng kiểm toán `danh_ba.nhap_tu_goi` nối vào chuỗi băm. Kết quả là NHÁP: chưa ai thấy cho tới khi phát hành.

## 5. Cửa khẩn cấp: Chủ hệ thống mất hết passkey (CONTROL_PLANE.md mục 3)

Chỉ chủ dự án; không có tài khoản cửa sau nào trong mã. Cùng lệnh, thêm `--khan-cap` và email của tài khoản `chu` đang có:

```sh
node scripts/tao-chu-dau-tien.mjs --env production --email <email chủ> --ten "<tên>" --ra ~/.config/tsumind/quantri-kich-hoat.txt --khan-cap
```

Lệnh thu hồi mọi passkey + phiên + lời mời cũ của tài khoản đó, cấp liên kết `cap_lai` mới và ghi dòng `cua_khan_cap.cap_lai` vào chuỗi kiểm toán.
Không còn ai duyệt được đề nghị (chỉ còn một người phát hành) mà chế độ hai người đang bật ⇒ thêm `--tat-hai-nguoi`: tắt cờ, ghi trong cùng dòng
kiểm toán. Bật lại ở màn Đề nghị khi đã đủ hai người phát hành.

Sau khi vào lại: xem nhật ký kiểm toán (chuỗi phải "toàn vẹn"), thu hồi phiên lạ, rà các thao tác gần nhất.

## 6. Danh bạ ký số: R2, Worker ký, khoá (QT3 PR3c)

Thành phần: bucket R2 (chỉ Worker ký ghi), Worker ký `tsutmylink-danhba-ky[-thu]` (không route, chỉ đạt được qua service binding `KY` của Worker quản trị),
khoá ký Ed25519 là secret `KHOA_KY` của Worker ký, khoá công khai ở `vars.KHOA_CONG_KHAI` (1-2 khoá, base64url 32 byte).

### 6a. Môi trường thử (ĐÃ dựng 17/12/2026)

- Bucket `tsutmylink-danhba-thu` (APAC), tên miền chỉ đọc `danhba-tmylink-thu.tsumind.com` (TLS ≥ 1.2), `r2.dev` tắt.
- Thứ tự deploy: Worker ký TRƯỚC (`npx wrangler deploy --config ky/wrangler.jsonc --env staging`), rồi nạp khoá qua stdin
  (`npx wrangler secret put KHOA_KY --config ky/wrangler.jsonc --env staging < <tệp 600>`, xoá tệp ngay bằng `shred -u`), rồi Worker quản trị
  (`npx wrangler deploy --env staging`). Khoá thử KHÔNG dùng lại ở production.
- Khoá thử sinh bằng `crypto.generateKeyPairSync('ed25519')`: riêng ⇒ PKCS8 DER base64 (secret), công khai ⇒ 32 byte cuối của SPKI DER, base64url (vars).

### 6b. Production (👤 chủ dự án, QT7)

Chưa dựng: cần bucket `tsutmylink-danhba`, tên miền `danhba-tmylink.tsumind.com`, khoá THẬT sinh trên máy của chủ dự án (khoá riêng chỉ vào secret qua stdin,
không qua agent), khoá dự phòng sinh ngoại tuyến (KHÔNG đưa lên máy chủ; chỉ khoá công khai của nó vào `KHOA_CONG_KHAI`), rồi PR khai binding production
và job deploy Worker ký TRƯỚC Worker quản trị trong `admin.yml`. Tới lúc đó `KY` không có ở production ⇒ phát hành trả `ky-chua-bat` (đóng khi lỗi).

### 6c. Đóng băng và rút bản (sau khi bấm, PHẢI kiểm)

1. Đóng băng chặn lượt mới; lượt đang ghi R2 có thể không kịp chặn (D1 và R2 không chung giao dịch). Sau khi bấm: `curl -sI https://<tên miền danh bạ>/v1/danhba.bin`
   rồi tải về kiểm số phát hành, so với số lớn nhất trong tab Phát hành. Lệch ⇒ chờ 1 phút, kiểm lại; vẫn lệch ⇒ coi là sự cố.
2. Giám sát dòng kiểm toán `danh_ba.ky.khong_ro` (R2 chưa rõ) và `danh_ba.ky.doi_soat` (sổ được sửa theo R2): có dòng ⇒ xem lại bản đang phục vụ.
3. Rút bản bằng tay trên R2 (ghi đè `v1/danhba.bin` bằng một bản lịch sử): xong PHẢI đánh dấu hỏng bản bị rút qua `ban-phat/{so}/hong`; dấu đi theo băm nên
   theo nội dung sang cả số mới. Hệ hai người mà một người bị chiếm và đã đánh dấu hỏng bản tốt ⇒ người phát hành còn lại duyệt khôi phục, hoặc dùng cửa
   khẩn cấp (mục 5). Sau rút bản xoá đệm CDN của tên miền danh bạ (Purge Cache theo URL `v1/danhba.bin`).
4. Hệ hai người mà mọi người phát hành đều đã sửa nháp (`con_nguoi_phat_duoc=false`): thêm một người phát hành, hoặc tắt chế độ hai người qua đề nghị 24 giờ.

### 6d. Nghiệm thu QT3 trên môi trường thử (👤 + agent)

Cần chủ đầu tiên + 2 passkey (mục 4). Rồi: nhập nháp (4b) ⇒ phát hành ở tab Phát hành ⇒ `curl -o /tmp/d.bin https://danhba-tmylink-thu.tsumind.com/v1/danhba.bin`,
kiểm chữ ký bằng bộ kiểm Rust `tmylink-core::directory` với khoá công khai thử ⇒ khôi phục bản trước ⇒ kiểm lại số mới tăng.
