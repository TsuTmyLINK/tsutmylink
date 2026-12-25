# ADR-0020 - Trang quản trị: Cloudflare Access là lớp xác thực duy nhất, bỏ đăng nhập passkey riêng

- **Trạng thái**: **ĐÃ CHẤP NHẬN** - chủ dự án duyệt 17/12/2026 (ủy quyền toàn phần cho agent chọn phương án tối ưu, gồm các điều kiện mục 2.3). Bộ quy ước
  ghi ngoại lệ ở ADR-0037 mục 2.3.1 L3-A/L6-A (`v13.105.0`, phiếu `XD-0077` HOÀN THÀNH 17/12). Phase QT2b đang làm; spike mục 2.6 chờ staging.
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
   hoặc GitHub bật 2FA); policy Allow theo **danh sách email cụ thể**, không Service Auth (trừ policy riêng của Service Token giám sát, chỉ
   `/healthz`); nếu IdP trả `amr` thì thêm luật `Require` xác thực đa yếu tố. Tắt One-time PIN cho **CẢ HAI** ứng dụng. 👤 Chủ dự án bật xác minh 2 bước cho MỌI email trong danh sách (kiểm khi thêm người; ghi vào runbook).
2. **Ứng dụng Access thứ hai, phiên ngắn, cho đường nhạy (L6-A).** Mọi đường nhạy gom dưới MỘT tiền tố `/nhay/` (API `/nhay/api/...` + trang
   quay về `GET /nhay/xac-nhan`); ứng dụng Access thứ hai phủ đúng đường `quantri-tmylink.tsumind.com/nhay/*`, phiên ≤ 15 phút, đòi đăng nhập lại
   IdP (có MFA). **Tiêu chí đạt của lớp này (spike 2.6)**: mở `/nhay/` sau 15 phút buộc qua một yếu tố người dùng thật sự thao tác - MFA độc lập của
   Access với thời hạn ≤ 15 phút cho ứng dụng nhạy, hoặc phiên chung của team ≤ 15 phút. Không đạt ⇒ lớp này chỉ là "phiên ngắn", ghi vào 2.4 là
   rủi ro chấp nhận, không gọi là "xác thực lại". Worker: (a) đường dưới `/nhay/` đòi JWT có `aud` ∈ `ACCESS_AUD_NHAY` **và** `iat` trong 15 phút, thiếu/sai/chưa cấu hình ⇒ `403`
   `can-xac-thuc-lai` (đóng khi lỗi; danh sách nhạy GIAO với danh sách thường cũng đóng); (b) thao tác nhạy CHỈ đăng ký dưới `/nhay/api/`, và mỗi hàm xử lý nhạy tự gọi lại kiểm (a) - lớp thứ hai nếu
   bảng định tuyến sai. Một tiền tố duy nhất nên danh sách ở Access không lệch được với danh sách trong mã. Web nhận `can-xac-thuc-lai` ⇒ mở
   `/nhay/xac-nhan?ve=<đường nội bộ>` ở cấp trang (Access chặn, đăng nhập lại IdP, Worker chuyển về trang nội bộ theo mẫu chặt - không `//`, `\`,
   scheme, ký tự điều khiển, `/api`, `/nhay`; chỉ hiện lại trang, không tự thi hành thao tác). *Cập nhật 26/12/2026 (CN1, `BG-0028`)*: trang
   xác nhận mở ở THẺ MỚI (`ve=/da-dang-nhap`), thẻ đang làm đứng nguyên nên không mất nội dung đã nhập; thẻ cũ kiểm lại `/nhay/api/con-han`, trong đó
   mã tài khoản phải trùng người đang hiện trên trang, và người dùng tự bấm gửi. Worker chỉ đọc header `Cf-Access-Jwt-Assertion`,
   không đọc cookie. **Tập đường nhạy**: mọi ghi `tai_khoan.*` trừ đổi tên; `he_thong.*`; `de_nghi.duyet/thuc_hien/huy`; `danh_ba.phat_hanh/
   khoi_phuc/duyet/huy_yeu_cau/ban_hong/dong_bang` và gỡ đóng băng. Soạn nháp (`danh_ba.sua`) ở đường thường. Dự phòng nếu hai ứng dụng cùng host
   ghi đè cookie `CF_Authorization` gây đăng nhập lặp: tách đường nhạy sang hostname riêng (thêm vào danh sách `Origin` hợp lệ). Đây là "xác thực lại"
   mới (thay L6 passkey 5 phút). Đánh đổi: lần xác nhận là đăng nhập IdP (thường một chạm nếu IdP còn phiên), không còn chạm passkey từng hành động.
   **MFA độc lập của Cloudflare Access** (khoá bảo mật/TOTP Access kiểm) `MUST` bật cho cả hai ứng dụng nếu tài khoản có tính năng này (ADR-0037 L3-A).
3. **Giữ ràng buộc ở máy chủ cho mọi thao tác nhạy**: lý do bằng chữ (ghi kiểm toán), băm hành động (loại + đối tượng + nội dung) gửi kèm và đối
   chiếu lại ở bước thi hành (hộp thoại xác nhận hiện đúng nội dung, nháp đổi sau khi xem ⇒ từ chối - đã có cho luật hai người).
4. **Giữ luật hai người, đóng băng khẩn cấp, trần tần suất, kiểm toán chuỗi băm, Worker ký riêng** (L4/L7 và mục luật hai người ADR-0019): đây là
   lớp chống chiếm MỘT tài khoản và không phụ thuộc cách đăng nhập. Khi chỉ có một người phát hành vẫn tự phát hành (`tu_duyet`), như cũ.
5. **Bỏ yêu cầu "≥ 2 passkey trước khi phát hành"** (không còn passkey). Thay: ban đầu đề xuất ≥ 2 email độc lập; **chủ dự án chốt 17/12/2026 chỉ MỘT
   email** (xem 2.4). Mất hộp thư ⇒ runbook cửa khẩn cấp (đổi policy Access bằng token gốc).

### 2.4. Rủi ro chấp nhận (đánh dấu rõ - đây là hạ cấp có chủ đích)

- **Một tài khoản quản trị duy nhất (chủ dự án chốt 17/12/2026)**: policy Access của cả 5 ứng dụng chỉ có `dev.nguyentrangtinhsu@gmail.com`. Hệ quả:
  luật hai người KHÔNG thể thoả (`che_do_hai_nguoi` = `false`, người phát hành vẫn tự duyệt `tu_duyet`, KHÔNG tự bật); mất hộp thư thì chỉ còn cửa
  khẩn cấp bằng token Cloudflare (runbook mục 5). Chỉ chủ dự án đổi được điều kiện này. Rút danh sách gọn cũng đóng lỗ hổng "email chưa có MFA".
- **MFA độc lập Access**: đã bật 17/12/2026 cho cả bốn ứng dụng (thường 8 h, nhạy 15 phút) ở hai môi trường, chủ dự án đã thử đăng nhập staging (LO-0049);
  còn nghiệm thu production + spike mục 2.6 (xem `amr`).

- **T38 mạnh hơn**: ai có phiên Access đang mở trên máy (trộm máy/cookie trong ≤ 15 phút cho đường nhạy, ≤ 24 giờ cho đường thường) làm được mọi
  thao tác đúng vai trò; trước đây cần thêm chạm passkey (UV) cho từng hành động nhạy. Giảm bằng phiên ngắn đường nhạy, luật hai người khi có từ hai
  người phát hành, đóng băng khẩn cấp, chuỗi kiểm toán.
- **Bảo mật dồn vào IdP**: hộp thư bị chiếm + MFA yếu = chiếm quản trị. Giảm bằng điều kiện 2.3.1 (MFA bắt buộc) và danh sách email ngắn.
- **Cấu hình Access sai** = hở cả hệ: kiểm bằng `kiem-cau-hinh.mjs`/runbook (tắt One-time PIN, danh sách email, hai ứng dụng, `aud` đúng) và nghiệm thu
  `curl` không JWT ⇒ 302 như QT1.
- **Luật hai người chỉ có nghĩa khi hai email thuộc hai NGƯỜI khác nhau**: email quản trị phụ của chính chủ dự án mang vai `quan_tri` chỉ là hình
  thức. Chiếm tài khoản chủ + thêm được email của kẻ tấn công vào policy Access (bảng điều khiển Cloudflare) thì sau 24 giờ chờ + duyệt vẫn có suất
  phát hành thứ hai - giảm bằng khoá bảo mật riêng cho tài khoản Cloudflare và kiểm toán.
- Không có mật mã ràng buộc hành động với một thiết bị cụ thể như passkey; ràng buộc băm hành động chỉ chống lỗi thao tác/thao túng giao diện, không chống kẻ
  đã có phiên hợp lệ.

### 2.5. Ánh xạ mã (QT2b)

- Danh tính: `worker/danh-tinh.ts` tra `tai_khoan` theo email JWT mỗi request (vai trò, trạng thái đọc từ CSDL - L4); không cookie riêng. Rào chắn đầu
  mọi lô ghi: tài khoản vẫn `hoat_dong`, chưa xoá, đúng vai trò + email đã dùng để xét quyền.
- Người phát hành = vai trò `chu`/`quan_tri` + `hoat_dong` + chưa xoá (bỏ điều kiện ≥ 2 passkey); luật hai người, đóng băng, trần tần suất giữ nguyên.
  Vì người mới mang vai trò phát hành tính NGAY (trước đây phải kích hoạt + 2 passkey), khi luật hai người có hiệu lực thì cả thao tác **làm tăng**
  tập người phát hành (thêm `quan_tri`, nâng vai trò, mở khoá/khôi phục một tài khoản vai trò phát hành) cũng phải qua đề nghị do người phát hành
  khác duyệt + chờ 24 giờ (`canDuyet`); đổi email người phát hành vẫn cần duyệt. Đề nghị lưu **vân tay đích** (vai trò|trạng thái|xoá|email)
  lúc tạo; người duyệt ký lên nó và lúc duyệt/thực hiện đích phải còn y nguyên - không "chuyển" được suất đã duyệt sang email khác (rà opus C1). Email trùng theo chuẩn hoá Gmail (bỏ `.`, bỏ `+nhãn`) bị từ chối.
- Migration tách hai bước: `0005` chỉ thêm cột `thay_luc` (không phá huỷ, vì CI áp migration trước khi deploy Worker mới); gỡ bảng passkey/phiên/
  lời mời/thử thách ở `0006` (PR sau, sau khi production chạy ổn + sao lưu D1). Tài khoản `cho_kich_hoat` cũ không tự kích hoạt.
- Đóng băng khẩn cấp không còn "thu hồi mọi phiên" của Worker (không còn phiên): bật cờ + huỷ yêu cầu phát đang chờ; runbook bổ sung bước thu hồi
  phiên Access ở bảng điều khiển khi nghi bị chiếm.
- Băm hành động: web gửi `bam_hanh_dong` của đúng nội dung đang hiện; máy chủ tính lại từ dữ liệu thật lúc thi hành, khác ⇒ `409`.

### 2.6. Spike trên staging (trước khi deploy production)

Đăng nhập thật bằng IdP đã chọn, đọc JWT ở Worker staging (chỉ tên claim + giá trị không bí mật, không ghi token): (1) `iat` là lúc đăng nhập IdP
hay lúc Access cấp lại token từ phiên chung của team - nếu là lúc cấp lại, phiên chung phải ngắn hoặc policy của ứng dụng thứ hai phải ép đăng nhập
lại; (2) có `amr`/`auth_time` không; (3) hai ứng dụng cùng tên miền (đường dẫn khác) có làm cookie `CF_Authorization` ghi đè nhau gây đăng nhập lặp
không. Không đạt (1) ⇒ quay lại chọn phương án, ghi kết quả vào mục này.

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
