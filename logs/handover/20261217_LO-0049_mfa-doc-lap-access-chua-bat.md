# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - MFA độc lập của Access chưa bật, và cách bật không khoá người dùng

- **Mã phiếu**: LO-0049
- **Từ**: tsumind-standards (phiên `XD-0077`) - **Đến**: tsutmylink
- **Thời điểm**: 17/12/2026
- **Trạng thái**: MỞ
- **Ưu tiên / hạn**: cao - trước khi gộp PR #114 và deploy production QT2b
- **AKB**: không

## 1. Bối cảnh

BG-0017 mục 5 (a) ghi MFA độc lập của Cloudflare Access CHƯA bật vì "bật bừa sẽ khoá chính họ" và coi là rủi ro chấp nhận. ADR-0037 mục 2.3.1
L3-A ghi `MUST` bật nếu tài khoản Cloudflare có tính năng này: đây là điều kiện chủ dự án duyệt ngày 17/12/2026, nên phiên agent không tự
chuyển thành rủi ro chấp nhận. Không có nó thì yếu tố thứ hai chỉ còn dựa vào lời xác nhận hai hộp thư Gmail đã bật xác minh 2 bước.

## 2. Việc / đề xuất cụ thể

- [ ] Xác định tài khoản có tính năng không (tài liệu không nói giới hạn theo gói): Zero Trust > Access controls > Access settings, mục
      "Allow multi-factor authentication (MFA)".
- [ ] Có ⇒ bật theo thứ tự, staging trước:
  1. Cấp tổ chức: cho phép MFA, chọn loại bộ xác thực. KHÔNG bật "Apply global MFA settings by default", vì sẽ áp cho mọi ứng dụng Access khác.
     Qua API: `PUT` thay cả thân cấu hình tổ chức, phải `GET` trước và gửi lại đủ trường.
  2. 👤 Từng người trong danh sách đăng ký bộ xác thực ở App Launcher của team: Account > MFA devices > Add an MFA device. App Launcher phải vào
     được mà không đòi MFA. Nên đăng ký ≥ 2 (khoá bảo mật/sinh trắc học và TOTP).
  3. Mọi người đăng ký xong mới đặt "Custom MFA settings" cho ứng dụng nhạy, rồi ứng dụng thường. Thử trên staging trước khi làm production.
  4. Thời hạn MFA của ứng dụng nhạy ≤ 15 phút. Tài liệu không nêu mức tối thiểu; nếu 15 phút bị từ chối thì dùng `0m` (đòi mỗi lần đăng nhập).
- [ ] Không có ⇒ ghi bằng chứng (thông báo hoặc ảnh chụp bảng điều khiển) vào ADR-0020 mục 2.4 và runbook, rồi báo chủ dự án.
- [ ] Gộp vào spike mục 2.6: giải mã JWT staging xem MFA độc lập có hiện trong `amr` không. Tài liệu không trả lời; Worker đừng dựa vào `amr` khi chưa đo.

## 3. Bằng chứng

- Tài liệu Cloudflare (đọc 17/12/2026): `developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/` và
  `.../access-controls/policies/mfa-requirements/`. Trích: "After you turn on independent MFA, users can enroll authenticators through the App
  Launcher." và "Users must be able to access the App Launcher without MFA to enroll their authenticators."
- Tài liệu KHÔNG nói rõ người chưa đăng ký bị chặn hay được dẫn tới trang đăng ký ⇒ vì vậy đăng ký trước, áp sau.
- Mất bộ xác thực: quản trị xoá ở Zero Trust > Team & Resources > Users > MFA devices, người dùng đăng ký lại.
- Đã kiểm từ bên ngoài 17/12: cả hai môi trường `/` và `/nhay/api/con-han` trả 302 với hai `aud` khác nhau; trang đăng nhập chỉ còn Google, không One-time PIN.

## 4. Bài học rút ra

- Điều kiện chủ dự án đã duyệt mà chưa làm được thì là việc đang chờ, không phải rủi ro chấp nhận; chỉ chủ dự án đổi được.
- Lớp xác thực mới: cho phép đăng ký trước, bắt buộc sau, để không tự khoá mình.

## 6. Tiêu chí xong

- MFA độc lập bật cho cả hai ứng dụng ở hai môi trường và đã thử đăng nhập thật; hoặc có bằng chứng tài khoản không có tính năng và chủ dự án biết.

## 7. Kết quả (phiên nhận điền)

- **Đã làm** (17/12, agent-tsutmylink): tài khoản CÓ tính năng (API nhận `mfa_config`). Bước 1 xong: cấp tổ chức cho phép `totp`, `biometrics`,
  `security_key`, KHÔNG bật áp toàn cục, phiên MFA giữ 24h; hai môi trường vẫn 302 không JWT. Chưa làm: 👤 hai người dùng đăng ký bộ xác thực ở App Launcher
  (≥ 2 loại mỗi người), sau đó agent đặt Custom MFA settings cho ứng dụng nhạy (≤ 15 phút) rồi ứng dụng thường, staging trước. PR #114 để NHÁP, chưa gộp.
- **Ngày**: 17/12/2026
- **Ghi chú cho phiên gửi**: bước 2-3 phụ thuộc người; PUT cấu hình tổ chức chỉ nhận các trường ghi được (gửi cả thân GET bị 400 `invalid_org_config`).

- 17/12 (tiếp): App Launcher của team chưa bật (trang NoAuth) ⇒ agent tạo ứng dụng `app_launcher` id `cf0a1a51-…` (domain team, 24h, chỉ Google, policy allow hai email, KHÔNG MFA) để đăng ký bộ xác thực được.
- 17/12 (tiếp, chủ dự án duyệt): sửa email `devnguyen…` → `dev.nguyen…` (gõ thiếu dấu chấm) và THÊM `nguyentrangtinhsu@…` ở policy allow của 5 ứng dụng (launcher + /nhay + thường × 2 môi trường); từ 2 lên 3 email. Gmail bỏ qua dấu chấm nhưng Access so khớp chuỗi nên phải đúng như Google trả về.
- Lưu ý: luật hai người cần HAI NGƯỜI khác nhau; hai email của cùng một chủ không tính là hai người (runbook 3a).
- 17/12 (cuối): Custom MFA đã áp cho CẢ BỐN ứng dụng (thường 8 h, nhạy 15 phút) ở staging và production; staging chủ dự án đã thử đăng nhập qua MFA. Chủ dự án chốt chỉ một email, các email khác gỡ khỏi policy nên lỗ hổng email thứ ba đã đóng. Còn: spike 2.6 (BG-0018 mục 3), rồi ĐÓNG phiếu.
