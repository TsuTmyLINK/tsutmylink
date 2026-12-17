# ADR-0020 - Trang quản trị: Cloudflare Access là lớp xác thực duy nhất, bỏ đăng nhập passkey riêng

- **Trạng thái**: **Chủ dự án DUYỆT 17/12/2026** (ủy quyền toàn phần cho agent chọn phương án tối ưu, gồm các điều kiện mục 2.3). Còn **chờ** bộ
  quy ước ghi ngoại lệ ADR-0037 L3/L6 (phiếu `XD-0077`) và spike mục 2.3 điểm 2 (staging); chưa đổi dòng mã nào. Phase QT2b (PLAN) bắt đầu ở ngữ cảnh sau.
- **Nguồn yêu cầu**: chủ dự án 17/12/2026: vào trang quản trị bị bắt "Đăng nhập bằng passkey" SAU khi đã qua Access, tốn thời gian và khó
  khăn không cần thiết. Mong muốn: cấu hình Access hoàn chỉnh thì một tài khoản trong danh sách (vd. email quản trị phụ) vào là thao tác được
  mọi cấu hình đang có.
- **Sửa**: ADR-0019 mục 2.3, các dòng **L3** (passkey), **L6** (xác thực lại bằng passkey), "≥ 2 passkey trước khi được phát hành", bảng trần
  tần suất dòng passkey. Mọi phần khác của ADR-0019 (L1, L2, L4, L5, L7, luật hai người, danh bạ ký số) GIỮ NGUYÊN.
- **Liên quan**: ADR-0037 (bộ quy ước) L1/L3/L6, `CONTROL_PLANE.md` mục 3, `docs/THREAT_MODEL.md` (T38-T50), runbook `QUAN-TRI-HA-TANG.md`.

## 1. Bối cảnh

Hôm nay một người vào trang quản trị đi qua HAI cổng: Access (email) rồi passkey riêng (mời bằng liên kết một lần, đăng ký ≥ 2 passkey trên
2 thiết bị mới được phát hành, xác thực lại ≤ 5 phút cho mỗi thao tác nhạy). Cổng thứ hai là phần tốn thời gian: thêm người mới = tạo tài
khoản + gửi liên kết + người đó đăng ký passkey; mỗi phiên 8 giờ lại bấm passkey; thao tác nhạy lại bấm thêm.

## 2. Quyết định

### 2.1. Danh tính = email trong JWT của Access

- Mọi request vẫn phải mang JWT Access hợp lệ (L2, không đổi). Email trong JWT là danh tính duy nhất; hết đăng nhập passkey, hết cookie
  phiên của Worker, hết các bảng `passkey`, `loi_moi`, thử thách WebAuthn (gỡ bằng migration, sau khi đã sao lưu D1).
- **Tài khoản vẫn còn nhưng nhẹ**: bảng `tai_khoan` giữ (email, tên, vai trò, trạng thái) để phân quyền L4 và ghi kiểm toán. Thêm người =
  Quản trị viên/Chủ nhập email + vai trò trên màn Tài khoản, **có hiệu lực ngay, không liên kết mời, không đăng ký passkey**; đồng thời phải
  thêm email đó vào policy Access (bước ở bảng điều khiển Cloudflare, hướng dẫn ở runbook). Email có trong Access mà chưa có tài khoản ⇒ `403`
  kèm thông báo "chưa được cấp vai trò" (KHÔNG tự cấp vai trò).
- **Chủ hệ thống đầu tiên** vẫn chỉ tạo bằng lệnh `wrangler d1` một lần (ghi email, không còn băm lời mời).
- Mặc định vai trò của tài khoản quản trị phụ như `dev...@gmail.com`: **Quản trị viên** (đủ quyền cấu hình và phát hành, không đổi được
  Chủ hệ thống). Chủ dự án có thể chọn vai trò khác ở màn Tài khoản.
- Vẫn nhìn được "ai đang đăng nhập": màn Phiên chuyển thành "Phiên Access" (email, lần cuối, thiết bị) lấy từ kiểm toán; thu hồi truy cập một
  người = đặt tài khoản `khoa` (có hiệu lực ngay ở request kế) **và** xoá email khỏi Access / thu hồi phiên Access của họ ở bảng điều khiển.

### 2.2. CSRF thay cho cookie phiên

Access dùng cookie `CF_Authorization` của trình duyệt nên cookie tự đi theo mọi request. Thay mã CSRF suy từ phiên bằng: (a) mọi API ghi
đòi header tuỳ chỉnh `X-Tmy-Yeu-Cau` (trình duyệt không gửi chéo origin nếu không qua CORS, và Worker không bật CORS); (b) kiểm `Origin`/`Sec-Fetch-Site`
đúng `TEN_MIEN` (đã có); (c) `SameSite` do Access đặt (Lax). Test: chéo origin, thiếu header, form POST.

### 2.3. Bù đắp để không tụt bảo mật (điều kiện, `MUST`)

Bỏ passkey mất hai thứ: yếu tố thứ hai do sản phẩm kiểm, và thử thách WebAuthn **gắn băm hành động** (cookie bị trộm không làm được hành động
khác). Bù bằng:

1. **MFA ở IdP của Access, không dùng One-time PIN.** Access chỉ đăng nhập qua IdP có MFA bắt buộc (Google Workspace/Gmail bật xác minh 2 bước,
   hoặc GitHub bật 2FA); policy Allow theo **danh sách email cụ thể**; nếu IdP trả `amr` thì thêm luật `Require` xác thực đa yếu tố. Tắt One-time PIN
   cho ứng dụng này. 👤 Chủ dự án bật xác minh 2 bước cho MỌI email trong danh sách (kiểm khi thêm người; ghi vào runbook).
2. **Ứng dụng Access thứ hai, phiên ngắn, cho đường nhạy.** Một application Access riêng phủ các đường ghi nhạy (`/api/phat-hanh/*`, `/api/tai-khoan*`,
   khôi phục, đóng băng, xoay khoá) với **phiên ≤ 15 phút** và đòi đăng nhập lại IdP (có MFA). Worker nhận JWT của cả hai ứng dụng (`ACCESS_AUD`
   đã hỗ trợ nhiều `aud`) và với đường nhạy đòi `aud` của ứng dụng thứ hai + `iat` trong 15 phút. Đây là "xác thực lại" mới (thay L6 passkey 5 phút).
   Đánh đổi: lần gõ xác nhận là đăng nhập IdP (thường một chạm nếu IdP còn phiên), không còn chạm passkey cho từng hành động.
3. **Giữ ràng buộc ở máy chủ cho mọi thao tác nhạy**: lý do bằng chữ (ghi kiểm toán), băm hành động (loại + đối tượng + nội dung) gửi kèm và đối
   chiếu lại ở bước thi hành (hộp thoại xác nhận hiện đúng nội dung, nháp đổi sau khi xem ⇒ từ chối - đã có cho luật hai người).
4. **Giữ luật hai người, đóng băng khẩn cấp, trần tần suất, kiểm toán chuỗi băm, Worker ký riêng** (L4/L7 và mục luật hai người ADR-0019): đây là
   lớp chống chiếm MỘT tài khoản và không phụ thuộc cách đăng nhập. Khi chỉ có một người phát hành vẫn tự phát hành (`tu_duyet`), như cũ.
5. **Bỏ yêu cầu "≥ 2 passkey trước khi phát hành"** (không còn passkey). Thay: chủ dự án giữ ≥ 2 email quản trị độc lập (hai hộp thư, hai thiết
   bị) để mất một bên vẫn vào được; mất hết ⇒ runbook cửa khẩn cấp (đổi policy Access bằng token gốc).

### 2.4. Rủi ro chấp nhận (đánh dấu rõ - đây là hạ cấp có chủ đích)

- **T38 mạnh hơn**: ai có phiên Access đang mở trên máy (trộm máy/cookie trong ≤ 15 phút cho đường nhạy, ≤ 24 giờ cho đường thường) làm được mọi
  thao tác đúng vai trò; trước đây cần thêm chạm passkey (UV) cho từng hành động nhạy. Giảm bằng phiên ngắn đường nhạy, luật hai người khi có từ hai
  người phát hành, đóng băng khẩn cấp, chuỗi kiểm toán.
- **Bảo mật dồn vào IdP**: hộp thư bị chiếm + MFA yếu = chiếm quản trị. Giảm bằng điều kiện 2.3.1 (MFA bắt buộc) và danh sách email ngắn.
- **Cấu hình Access sai** = hở cả hệ: kiểm bằng `kiem-cau-hinh.mjs`/runbook (tắt One-time PIN, danh sách email, hai ứng dụng, `aud` đúng) và nghiệm thu
  `curl` không JWT ⇒ 302 như QT1.
- Không có mật mã ràng buộc hành động với một thiết bị cụ thể như passkey; ràng buộc băm hành động chỉ chống lỗi thao tác/thao túng giao diện, không chống kẻ
  đã có phiên hợp lệ.

## 3. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Giữ passkey nhưng cho nhớ lâu hơn / đăng ký một lần | Vẫn là thêm cổng thứ hai; không đạt ý chủ dự án "chỉ cần cấu hình Access" |
| Access-only với One-time PIN | Một yếu tố (hộp thư); yếu hơn L3/L6 rõ rệt |
| Tin header email của Access mà không kiểm JWT | Vi phạm L2 (đóng khi lỗi); loại hẳn |
| Tự cấp vai trò cho mọi email trong Access | Biên tập viên/giám sát/quản trị phải phân biệt được; mặc định từ chối (L4) |

## 4. Hệ quả

- Xoá khoảng 1/3 mã quản trị (passkey, mời, thử thách, phiên): `passkey.ts`, `phien.ts` rút còn đọc danh tính; `web/webauthn.ts` bỏ; màn Đăng nhập/Kích
  hoạt bỏ. Migration `0005` gỡ bảng (sau sao lưu), kiểm toán cũ giữ nguyên.
- Test cần viết lại: ma trận vai trò × hành động (giữ), CSRF mới, đường nhạy phải mang `aud` ứng dụng thứ hai + `iat` mới, email Access chưa có
  vai trò ⇒ 403, tài khoản `khoa` ⇒ 403, hết hiệu lực khi xoá/khoá.
- THREAT_MODEL bản 13: sửa T38-T41 (chiếm tài khoản, cookie) theo 2.4; đóng các mối đe doạ riêng của passkey.
- Việc 👤 (Cloudflare Zero Trust, không agent làm được nếu thiếu quyền Access): tạo ứng dụng Access thứ hai, tắt One-time PIN, bật 2 bước cho mọi
  email; agent làm phần mã, `kiem-cau-hinh.mjs` và runbook.
