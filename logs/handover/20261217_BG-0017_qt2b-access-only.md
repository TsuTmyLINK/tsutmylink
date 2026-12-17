# PHIẾU BÀN GIAO - QT2b: xác thực quản trị chỉ bằng Cloudflare Access (mã xong, chờ 👤 Access + spike)

- **Mã phiếu**: BG-0017
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: ĐÓNG 17/12/2026 (việc còn lại chuyển sang BG-0019)

## 1. Đã xong (nhánh `qt2b/access-only`)

- Bộ quy ước sync `v13.105.0` (ADR-0037 mục 2.3.1 L3-A/L6-A, phiếu `XD-0077` HOÀN THÀNH). ADR-0020 ĐÃ CHẤP NHẬN; THREAT_MODEL bản 13; ADR-0019 L3/L6 trỏ ADR-0020.
- Worker: `worker/danh-tinh.ts` (email JWT ⇒ tài khoản mỗi request, `thay_luc`), `access-jwt.ts` (`nhayConHan`: aud nhạy riêng + iat ≤ 900 s, cấu hình
  lẫn ⇒ đóng), `api.ts` viết lại (bảng định tuyến có cờ `'nhay'`, `kiemHanhDong`, `canDuyet` tăng/giảm người phát hành, chống trùng email Gmail),
  `index.ts` (`/nhay/api/`, `/nhay/xac-nhan` + `veAnToan`). Gỡ `passkey.ts`, `phien.ts`, `web/webauthn.ts`, phụ thuộc WebAuthn.
- Giao diện: thêm người = email + vai trò; `goiNhay` + `hoiLyDoNhay` (kiểm `/nhay/api/con-han` trước khi hỏi lý do, hết hạn ⇒ chuyển `/nhay/xac-nhan`).
- Migration `0005` chỉ thêm cột (CI áp migration TRƯỚC deploy); `0006` gỡ bảng để PR sau (runbook mục 6). `tao-chu-dau-tien.mjs` không còn liên kết.
- `kiem-cau-hinh.mjs --deploy` chặn khi `ACCESS_AUD_NHAY` trống/giao/trùng. Runbook `QUAN-TRI-HA-TANG.md` mục 3a (danh sách Access), 4, 5, 6.
- Test: 213 đạt (`npm run check`). Rà opus tài liệu: ĐẠT CÓ GÓP Ý, đã sửa. Rà opus diff mã: xem mục 4.

## 2. Việc kế

1. 👤 runbook mục 3a cho staging rồi production; nhận hai `aud` nhạy ⇒ điền `ACCESS_AUD_NHAY` (PR, làn C).
2. Spike ADR-0020 mục 2.6 trên staging (iat thật sự là lúc đăng nhập lại? amr/auth_time? cookie hai ứng dụng). Không đạt tiêu chí ⇒ ghi rủi ro chấp nhận 2.4.
3. Gộp PR QT2b (chỉ sau bước 1; CI deploy sẽ đỏ nếu `ACCESS_AUD_NHAY` trống). Nghiệm thu Phase QT2b (PLAN). Sau ≥ 7 ngày: sao lưu D1 + migration 0006.

## 3. Bài học rút ra

- Khi email trở thành danh tính, mọi thứ "đã duyệt" phải gắn với email (vân tay đích), không chỉ id - id ổn định nhưng người đứng sau id đổi được.

- Bỏ một yếu tố xác thực làm thay đổi ngữ nghĩa của các luật khác: "người phát hành" trước cần ≥ 2 passkey (tự có độ trễ), nay tính ngay ⇒ thao tác
  TĂNG tập người phát hành cũng phải qua luật hai người. Khi gỡ một cổng, rà lại mọi bất biến đang dựa vào nó.
- CI áp migration trước khi deploy mã: migration phá huỷ phải tách sang bản phát sau, khi mã mới đã chạy ổn.
- Gom đường nhạy dưới một tiền tố giúp cấu hình Access (theo đường dẫn) và bảng định tuyến không lệch nhau; test duyệt cả bảng định tuyến để bắt đặt nhầm.

## 4. Kết quả xử lý

- Rà opus diff mã lượt 1: CHƯA ĐẠT - C1 (CHẶN): đề nghị chỉ gắn `id` đích, đổi email đích sau khi duyệt chuyển được suất phát hành. Sửa: cột
  `de_nghi.van_tay_dich` (migration 0005), người duyệt ký lên nó, rào chắn lúc duyệt/thực hiện, mã `dich-da-doi`/`de-nghi-cu`; test hồi quy (gỡ bản
  sửa ⇒ 2 test đỏ). N1/N2 vào runbook mục 6; G1/G2 đã sửa. Lượt 2: ĐẠT CÓ GÓP Ý, góp ý (mã riêng `dich-da-doi`) đã làm. 215 test.
- PR: xem STATE. KHÔNG gộp trước khi có `ACCESS_AUD_NHAY` (👤 runbook 3a) - CI deploy sẽ dừng ở cổng cấu hình.

## 5. Kết quả phiên tiếp (17/12, chủ dự án ủy quyền làm theo runbook mục 3a + 6)

- Agent tạo token con tạm (token gốc `cloudflare-tsumind-tao-token`, hạn 6 giờ, đã thu hồi ngay sau mỗi lần) và dựng Access cho CẢ HAI môi trường:
  - Ứng dụng nhạy `…/nhay` (staging `c69fdbcc-…`, production `ed40c603-…`): phiên **15 phút**, policy allow đúng hai email như ứng dụng thường,
    chỉ IdP Google, cookie HttpOnly + SameSite Lax, không Service Auth. `ACCESS_AUD_NHAY` đã điền vào `admin/wrangler.jsonc`; `kiem-cau-hinh --deploy` đạt cả hai.
  - Ứng dụng thường: `allowed_idps` đổi từ "mọi IdP" sang chỉ Google ⇒ **One-time PIN đã tắt** ở cả hai ứng dụng, tự chuyển thẳng tới Google.
  - Kiểm: không JWT `/` và `/nhay/api/con-han` ⇒ 302 cả hai môi trường; Service Token giám sát `/healthz` ⇒ 200, nhưng gọi `/nhay/*` ⇒ 302 (không qua được).
  - Production: bảng `tai_khoan` TRỐNG ⇒ không ai trở thành người phát hành khi deploy (mục 6 bước 1 thoả).
- **Chưa làm được / 👤**: (a) MFA độc lập của Access (khoá bảo mật/TOTP) CHƯA bật: cần người dùng đăng ký bộ xác thực trước, bật bừa sẽ khoá chính họ ⇒ ghi
  rủi ro chấp nhận ADR-0020 mục 2.4 cho tới khi chủ dự án chọn; (b) xác nhận hai chủ hộp thư Gmail đã bật xác minh 2 bước (mục 3a dòng cuối);
  (c) spike ADR-0020 mục 2.6 cần đăng nhập thật bằng trình duyệt trên staging (đã có chủ đầu tiên chưa: runbook mục 4, chủ dự án chạy).
