# ADR-0019 - Tách hoàn toàn khỏi hệ thống UBND; trang quản trị riêng + Danh bạ hệ thống quản lý tập trung

- **Trạng thái**: Chủ dự án chốt hướng 16/12/2026. Phần **tách khỏi UBND** (mục 2.1) có hiệu lực ngay. Phần **máy chủ, trang quản trị,
  danh bạ tải qua mạng** (mục 2.2-2.6) chỉ viết mã sản phẩm sau khi qua cổng Phase QT0 (mục 2.7).
- **Nguồn yêu cầu**: chủ dự án 16/12/2026: tsutmylink tách biệt hoàn toàn khỏi dự án UBND; có website quản trị chuyên nghiệp để quản lý,
  giám sát, tạo/sửa/xoá tài khoản (mật khẩu, thông tin đăng nhập) và dữ liệu của hệ thống tsutmylink, bảo mật ngang mức dự án `ubnd`; "Danh bạ
  hệ thống" không cần nhập gói cấu hình, quản trị viên sửa trên website và mọi người dùng app thấy cùng một danh bạ.
- **Thay thế**: ADR-0015 mục 2.2-2.6 (đăng nhập, phân quyền, đồng bộ với UBND). ADR-0015 mục 2.1 (sổ văn bản theo mẫu, trên thiết bị) giữ nguyên.
- **Liên quan**: ADR-0005 (gói cấu hình), ADR-0007 (giám sát, E5), ADR-0014 (liên kết danh bạ); bộ quy ước ADR-0008 (dữ liệu ở thiết bị),
  ADR-0035 (ngoại lệ gắn với UBND - hết lý do tồn tại).

## 1. Bối cảnh

- Hôm nay danh bạ đến từ tệp `.tmypack` ký số, từng người tự nhập. Sửa một link nghĩa là phát hành gói mới và nhờ mọi người nhập lại; các máy
  lệch nhau mà không ai biết.
- App chưa có dòng mã nào nối với UBND (kiểm 16/12/2026: GV3-GV5 chưa bắt đầu, `network-egress.json` không có miền đơn vị). Việc tách chỉ
  chạm kế hoạch và tài liệu.
- ADR-0008 của bộ quy ước cấm tài khoản và máy chủ dữ liệu trong sản phẩm. Ngoại lệ hiện có (ADR-0035) chỉ cho đăng nhập bằng định danh của
  UBND và nói rõ không tạo tiền lệ cho máy chủ riêng. Hướng mới **cần một ngoại lệ mới** ghi ở bộ quy ước; repo không tự xếp mình vào.

## 2. Quyết định

### 2.1. Tách khỏi UBND

1. Không dùng `id.xanuicam.vn`, API, tài khoản, RBAC, CSDL, miền hay hạ tầng của `ubnd`. Không chia sẻ mã chạy, khoá, token, CSDL.
2. Huỷ Phase GV3, GV4, GV5 bản cũ. Rút `HD-0216`, `HD-0218` bằng phiếu gửi `ubnd`. THREAT_MODEL T33-T36 hết áp dụng (thay ở QT0).
3. "Giống `ubnd`" là **mức bảo mật tham chiếu** (MFA, phân quyền, kiểm toán, giới hạn tần suất), tự hiện thực trong repo này.

### 2.2. Ba thành phần

| Thành phần | Công nghệ dự kiến | Việc |
| --- | --- | --- |
| Trang quản trị (miền dự kiến `quantri-tmylink.tsumind.com`) | TypeScript `strict`, SPA tĩnh, `noindex` | Giao diện cho quản trị viên |
| API quản trị | Cloudflare Workers + D1, cùng nguồn gốc với trang quản trị | Tài khoản, phiên, quyền, danh bạ, kiểm toán |
| Bản phát danh bạ | Tệp JSON bất biến theo phiên bản + chữ ký Ed25519, phục vụ tĩnh qua CDN | Thứ DUY NHẤT app tải về |

Tách "nơi sửa" khỏi "nơi đọc": app không bao giờ gọi API quản trị để xem danh bạ. API hỏng thì app vẫn đọc bản đã phát; app đông người
không tạo tải lên CSDL. Lựa chọn nền tảng nhắm chi phí 0; QT0 phải đo trước khi chốt (mục 4).

### 2.3. Tài khoản và phân quyền trên trang quản trị

| Vai trò | Được làm |
| --- | --- |
| Chủ hệ thống | Mọi quyền; tạo/khoá/xoá tài khoản, đặt lại mật khẩu, gán vai trò; xoay khoá phát danh bạ |
| Quản trị viên | Quản lý tài khoản cấp dưới; duyệt và phát hành danh bạ; khôi phục phiên bản cũ |
| Biên tập viên | Soạn, sửa nháp danh bạ; không phát hành |
| Giám sát | Chỉ đọc: trạng thái, nhật ký kiểm toán, lịch sử phát hành |

Yêu cầu bảo mật tối thiểu:

- Mật khẩu chỉ lưu dạng băm chậm có muối (Argon2id; tham số chốt ở QT0 sau khi đo trên Workers). Không ai, kể cả chủ hệ thống, xem lại được
  mật khẩu; "quản lý mật khẩu" là tạo, đặt lại, buộc đổi, thu hồi phiên.
- MFA bắt buộc cho mọi tài khoản quản trị (passkey/WebAuthn ưu tiên, TOTP + mã dự phòng). Không tự đăng ký: tài khoản do cấp trên tạo, kích
  hoạt bằng liên kết một lần có hạn. Tài khoản chủ đầu tiên tạo bằng lệnh một lần, không có mật khẩu mặc định.
- Phiên phía máy chủ, cookie `__Host-` + `HttpOnly` + `Secure` + `SameSite=Strict`, chống CSRF, hết hạn khi nhàn rỗi, xem và thu hồi từng phiên.
- Quyền kiểm ở máy chủ cho từng API, mặc định từ chối; test `403` cho từng cặp vai trò × hành động. Thao tác nhạy (đổi vai trò, xoá tài khoản,
  phát hành, xoay khoá) đòi xác thực lại.
- Giới hạn tần suất + khoá tạm khi sai nhiều lần; thông báo lỗi không lộ tài khoản có tồn tại hay không; CSP chặt, HSTS.
- Nhật ký kiểm toán chỉ-thêm (ai, làm gì, trước/sau, lúc nào), không chứa mật khẩu, mã MFA, token.
- Xoá tài khoản và mục danh bạ là xoá mềm có khôi phục. CSDL có sao lưu mã hoá và đã diễn tập khôi phục trước khi ra mắt.

### 2.4. Danh bạ tập trung

1. Luồng: biên tập viên soạn nháp ⇒ xem trước + bảng khác biệt ⇒ quản trị viên phát hành ⇒ máy chủ sinh bản phát có số phiên bản tăng dần,
   ký Ed25519 ⇒ app tải, kiểm chữ ký bằng khoá ghim, thay nguyên khối.
2. Khoá ký danh bạ là khoá **riêng**, không dùng chung khoá updater hay khoá bản kê. Vì nằm trên máy chủ nên coi là khoá trực tuyến: phạm vi
   chỉ danh bạ, có quy trình xoay; app từ chối bản phát có số phiên bản nhỏ hơn bản đang giữ.
3. App: kiểm khi mở và định kỳ bằng `GET` có `ETag`, không gửi định danh người dùng hay máy, không cookie. Mất mạng hoặc bản phát hỏng ⇒ giữ
   bản tốt cuối. Bộ cài mang sẵn một bản danh bạ để lần mở đầu không trống.
4. Dữ liệu riêng của người dùng (ghim, liên kết tự thêm, cờ giám sát) ở trên máy, không bị bản phát ghi đè và không gửi lên máy chủ. Bản phát
   **không bật được giám sát** và không khai được dải IP riêng (giữ luật E5, ADR-0007).
5. Bản phát là **công khai** (ai có URL cũng đọc được). Trang quản trị chặn IP riêng, tên miền nội bộ và URL có thông tin đăng nhập hay token
   trong tham số; liên kết nội bộ của cơ quan không đưa vào danh bạ chung, người dùng tự thêm trên máy.
6. Máy đã cài từ gói `.tmypack`: mục trùng với bản phát được ghép (giữ ghim, giữ cờ giám sát khi URL không đổi), mục không trùng chuyển thành
   mục riêng trên máy. Không mục nào biến mất khi nâng cấp.
7. Nút "Nhập gói cấu hình" rời màn Danh bạ. Nhập tệp còn ở Cài đặt > Nâng cao cho máy không có mạng; gỡ hẳn là quyết định sau.
8. Tên đơn vị ở đầu bảng theo dõi xuất Excel (GV2) hiện lấy từ gói cấu hình: chuyển thành trường "Tên đơn vị" trong Cài đặt trên máy, điền sẵn
   từ gói đã cài. Phải xong cùng Phase bỏ luồng nhập gói.

### 2.5. Tài khoản của người dùng app

Xem danh bạ **không cần đăng nhập**. Trang quản trị chuẩn bị sẵn loại tài khoản "người dùng app" (tạo/sửa/khoá/xoá, đặt lại mật khẩu), nhưng
việc bắt app hiện màn đăng nhập là Phase riêng (QT6) và **chờ chủ dự án chốt**, vì nó kéo theo: dữ liệu cá nhân của cán bộ nằm trên máy chủ,
nghĩa vụ theo Luật Bảo vệ dữ liệu cá nhân, khai lại An toàn dữ liệu trên cửa hàng, và hành vi khi mất mạng. Mặc định đề xuất: chưa bắt đăng nhập.

### 2.6. Ngoài phạm vi

- Không lưu, không quản lý mật khẩu của các hệ thống bên ngoài mà danh bạ trỏ tới (Một cửa, VNPT iOffice...). Quyết định Q3 giữ nguyên.
- Không đưa sổ văn bản, nhắc việc, tệp đính kèm lên máy chủ. Các dữ liệu này vẫn chỉ ở thiết bị, đồng bộ TsuLink như cũ.
- Đôn đốc qua thông báo sang máy người khác (ghi 16/12 ở GV4 cũ) cần tài khoản người dùng app + máy chủ giữ việc giao: chỉ xét lại sau QT6.

### 2.7. Cổng trước khi viết mã sản phẩm (Phase QT0)

1. Bộ quy ước ghi ngoại lệ ADR-0008 cho tsutmylink: trang quản trị + máy chủ riêng + app tải danh bạ đã ký (phiếu `XD` gửi kèm ADR này).
2. THREAT_MODEL cập nhật cho bề mặt mới.
3. Spike đo được: Argon2id trong hạn CPU của gói Workers miễn phí, hoặc phương án thay có số liệu.
4. Rà độc lập (opus) kiến trúc bảo mật ĐẠT.

## 3. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Giữ đăng nhập qua `ubnd` (ADR-0015) | Trái yêu cầu tách hoàn toàn |
| Sửa một tệp JSON trong repo rồi deploy | Không có trang quản trị, tài khoản, phân quyền, kiểm toán như yêu cầu |
| App gọi thẳng API quản trị để lấy danh bạ | Mở API có ghi cho mọi máy; API hỏng thì danh bạ hỏng; app phải mang thông tin xác thực |
| Bản phát không ký, chỉ dựa vào HTTPS | Ai chiếm được hosting/CDN đổi được link "Một cửa" thành trang lừa đảo trên mọi máy |
| Máy chủ tự vận hành (VPS + Postgres như `ubnd`) | Có chi phí và việc vận hành thường xuyên; xét lại nếu spike Workers không đạt |

## 4. Rủi ro còn mở

- **Argon2id trên Workers miễn phí** có thể vượt hạn CPU. QT0 đo trước; phương án dự phòng: passkey làm đường đăng nhập chính, hoặc gói trả phí
  (cần chủ dự án duyệt chi phí).
- **Chiếm tài khoản quản trị = đổi link trên mọi máy.** Giảm bằng MFA, xác thực lại khi phát hành, kiểm toán, khôi phục phiên bản; QT0 xét thêm
  luật hai người (người soạn khác người phát hành).
- **Điều khoản và Quyền riêng tư** hiện ghi app chỉ dùng mạng để kiểm cập nhật và giám sát: phải cập nhật trước bản phát hành có danh bạ tải về.

## 5. Hệ quả

- App thêm một loại kết nối mạng (GET danh bạ); khai trong `network-egress.json`.
- Repo thêm một thành phần có máy chủ, có CSDL, có bí mật vận hành: thêm việc sao lưu, xoay khoá, ứng phó sự cố.
- Lịch phát triển không còn phụ thuộc repo `ubnd`.
