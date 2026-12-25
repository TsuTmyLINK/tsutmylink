# Sơ đồ dữ liệu - hệ thống tập trung theo đơn vị (ADR-0022)

Đầu vào cho: hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (Luật 91/2025, Nghị định 356/2025), `/privacy`, `PRIVACY.md`, khai An toàn dữ liệu trên Play,
tài liệu kỹ thuật cho hồ sơ cấp độ an toàn hệ thống thông tin của đơn vị. Bên kiểm soát dữ liệu là **đơn vị sử dụng**; TsuMIND vận hành máy chủ
là **bên xử lý**. Sửa tệp này cùng lúc với mọi thay đổi lược đồ ở `docs/api/dong-bo.md`.
Căn cứ và tài liệu nháp: `docs/phap-ly/`. Dữ liệu đã xoá còn trong bản sao lưu và
bản khôi phục theo thời điểm của Cloudflare tối đa 30 ngày. Kho cũ sau một lần khôi phục (và nơi nạp thử) giữ 30 ngày để đối chiếu rồi tự xoá sạch, cộng tối đa 30 ngày ở bản khôi phục theo thời điểm: họ tên đã xoá ở kho mới có thể còn ở kho cũ tới khoảng 60 ngày, lâu hơn khi kho mới chưa sao lưu được. Chỗ ghi **chưa làm** là quy tắc đã chốt nhưng mã chưa có (đối chiếu 25/12/2026); phải xong trước dữ liệu thật
(PLAN TT8).

## 1. Dữ liệu trên máy chủ

| Dữ liệu | Trường | Dữ liệu cá nhân? | Nơi lưu | Ai thấy (`quyen.json`) | Mục đích | Thời hạn giữ | Xoá |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Đơn vị, bộ phận | tên, thứ tự, cấu hình nhắc | Không | DO đơn vị; tên đơn vị ở D1 | Mọi tài khoản của đơn vị | Cơ cấu, phân quyền | Khi đơn vị còn dùng | Đơn vị ngừng dùng ⇒ xoá DO + R2 + tên ở D1 sau 90 ngày kể từ lúc ngừng, khi người vận hành đã xác nhận trao bản xuất. D1 giữ mã đơn vị, mã thiết bị kèm cờ thu hồi, băm neo kiểm toán |
| Tài khoản | họ tên, chức vụ, bộ phận, vai trò, phụ trách, trạng thái | **Có** (cơ bản) | DO đơn vị | Mọi tài khoản của đơn vị (để giao việc); trạng thái khoá, thiết bị: chỉ quản trị | Danh tính, giao việc | Tới khi xoá tài khoản | Khoá ⇒ ẩn khỏi danh sách giao việc; xoá (chỉ sau khi khoá) ⇒ thay họ tên bằng "Tài khoản đã xoá", bỏ chức vụ và tên máy ngay. Mã tài khoản (ngẫu nhiên, không họ tên) giữ lại vì văn bản và nhật ký trỏ tới. Tên người đó gõ trong nội dung văn bản: đơn vị tự sửa |
| Thiết bị | tên do người dùng đặt, nền tảng, khoá công khai P-256, nơi giữ khoá theo lời khai của máy (chip bảo mật hoặc phần mềm), lần đăng nhập cuối | **Có** (định danh thiết bị) | DO đơn vị; mã thiết bị ⇒ đơn vị ở D1 | Chủ tài khoản, quản trị | Đăng nhập, thu hồi | Tới khi thu hồi + 90 ngày | Tự động sau 90 ngày kể từ thu hồi; D1 giữ mã thiết bị + cờ thu hồi để máy thất lạc nối lại vẫn bị bảo xoá bản đệm |
| Mã đánh thức FCM | mã do Google cấp cho cài đặt app | **Có** (định danh) | DO đơn vị, mã hoá AES-GCM | Không ai (chỉ máy chủ dùng) | Đánh thức app khi có nhắc/đôn đốc | Tới khi thu hồi thiết bị hoặc app báo mã mới | Thu hồi thiết bị ⇒ xoá ngay |
| Mã kích hoạt | băm SHA-256, hạn | Không (một lần) | DO đơn vị | Không ai | Gắn thiết bị | Dùng được 24 giờ | D1: dùng hoặc huỷ thì xoá ngay; không dùng thì cả D1 và DO xoá sau 30 ngày kể từ hết hạn (chỉ còn băm) |
| Phiên | băm, thiết bị, hạn | Không | DO đơn vị (bộ nhớ + lưu trữ) | Không ai | Xác thực yêu cầu | 10 phút | Hết hạn ⇒ xoá |
| Văn bản + giao việc + tiến độ | các trường `van_ban` (dong-bo.md mục 1) | **Có thể** - trích yếu, ý kiến chỉ đạo có thể chứa tên công dân | DO đơn vị | Theo `quyen.json` `xem.van_ban` | Theo dõi, đôn đốc xử lý văn bản | Do đơn vị quyết (mặc định: tới khi xoá) | Thùng rác 30 ngày ⇒ xoá hẳn (VB1) |
| Gia hạn, nhắc, đôn đốc, biên nhận | các trường tương ứng | Có (ai nhắc ai, lúc nào) | DO đơn vị | Theo `quyen.json` | Đôn đốc, chứng minh đã nhắc | Theo văn bản; nhắc: 60 ngày | Cùng văn bản; nhắc tự xoá sau 60 ngày; đôn đốc của văn bản đã xoá hẳn: bỏ chữ ngay, xoá dòng sau 60 ngày |
| Tệp đính kèm | tên, cỡ, SHA-256, người tải; nội dung | Có thể (nội dung tệp) | Siêu dữ liệu: DO; nội dung: R2, mã hoá AES-256-GCM khoá đơn vị | Theo văn bản | Hồ sơ văn bản | Theo văn bản | Xoá tệp ⇒ biến khỏi văn bản ngay, đối tượng R2 xoá sau 30 ngày (để khôi phục được từ bản sao lưu); xoá hẳn văn bản ⇒ xoá đối tượng R2 ở lượt bảo trì trong ngày |
| Nhật ký đồng bộ `thay_doi` | seq, bản ghi, người, lệnh | Có (ai đổi gì) | DO đơn vị | Không ai trực tiếp (máy chủ dùng để đồng bộ) | Đồng bộ, trộn xung đột | 30 ngày | Nén tự động |
| Nhật ký kiểm toán | lúc, người, thiết bị, hành động, đối tượng, kết quả, băm trước/sau | **Có** | DO đơn vị | Quản trị đơn vị, người vận hành (trang quản trị). Quyền đã định cho lãnh đạo (mọi dòng) và công chức (dòng của mình), app chưa có màn xem | An ninh, truy vết sự cố, chứng cứ | 12 tháng | Tự động sau 12 tháng |
| Nhật ký trang quản trị | lúc, email và tên hiển thị của người quản trị trang, hành động, mã đơn vị, mã tài khoản, tên đơn vị và tên bộ phận lúc tạo hoặc đổi, lý do gõ tay, vai trò và bộ phận đã đặt; họ tên và chức vụ chỉ ghi là đã đổi, KHÔNG ghi giá trị | **Có** (email, tên người quản trị trang; lý do gõ tay) | D1 của trang quản trị | Chủ hệ thống, giám sát: mọi dòng. Quản trị trang: dòng về đơn vị chỉ thấy của đơn vị mình được gắn; các dòng khác thấy hết | Truy vết | Suốt thời gian vận hành (chỉ thêm, có chuỗi băm) | Không xoá. Không gõ họ tên cán bộ vào ô lý do |
| Định tuyến | mã thiết bị ⇒ mã đơn vị + mã tài khoản (UUID mờ, không họ tên), cờ thu hồi; mã đơn vị ⇒ tên DO | Không trực tiếp | D1 | Không ai | Gửi yêu cầu tới đúng DO, giới hạn tần suất theo tài khoản trước khi chạm DO | Như thiết bị | Như thiết bị |
| Nhật ký lượt sao lưu | mã đơn vị, ngày, khoá đối tượng R2, `seq`, băm, đạt/lỗi | Không | D1 | Chủ hệ thống | Cảnh báo đơn vị không sao lưu được | 12 tháng | Tự động |
| Sao lưu | bản xuất DO (mọi bảng nghiệp vụ + `thay_doi` + `nhat_ky`), mã hoá `age`; mỗi DO tự sao lưu lúc 02:30 giờ VN bằng Alarm | Như nguồn | R2 riêng (khoá riêng giải mã KHÔNG nằm trên máy chủ) | Chỉ chủ hệ thống khi khôi phục | Khôi phục sau sự cố | 30 ngày xoay vòng (staging 14 ngày) | Quy tắc vòng đời R2 tự xoá |
| Bộ đếm chống dò mã | SHA-256 của địa chỉ IP (IPv6: dải /64) hoặc của mã thiết bị; mã tài khoản (đếm lượt tải lên); mốc cửa sổ, số lần | **Có** (IPv4 băm vẫn dò ngược được) | D1 | Không ai | Giới hạn tần suất kích hoạt, đăng nhập, tải lên | Tối đa khoảng một ngày | Bảo trì hằng ngày của mỗi đơn vị xoá cửa sổ cũ hơn một giờ (chưa có đơn vị nào thì chỉ dọn thưa theo lưu lượng) |
| Nhật ký hạ tầng Cloudflare | IP, thời điểm, đường dẫn | Có (IP) | Cloudflare | Chủ hệ thống | Vận hành | Theo Cloudflare; KHÔNG bật Logpush, không lưu thêm | - |

**Không thu**: email (tài khoản app), số điện thoại, CCCD, ngày sinh, địa chỉ, ảnh, vị trí, danh bạ điện thoại, định danh quảng cáo, nội
dung bàn phím, dữ liệu sử dụng/telemetry, báo lỗi tự động. Văn bản mật, tối mật, tuyệt mật: không nhận (ADR-0022 mục 2.7).

## 2. Dữ liệu trên thiết bị (chế độ Đơn vị)

| Dữ liệu | Nơi | Bảo vệ | Xoá |
| --- | --- | --- | --- |
| Khoá thiết bị P-256 | Android Keystore (StrongBox/TEE) / Windows CNG + TPM | Không xuất được; Android cần xác thực người dùng | Đăng xuất, thu hồi, gỡ app |
| Bản đệm dữ liệu đơn vị (bản ghi người dùng được thấy, tệp đã mở) | Kho SQLCipher riêng của chế độ Đơn vị | Khoá kho trong kho khoá hệ điều hành + khoá app | Sự kiện thu hồi (theo bản ghi), `xoa_ban_dem` (cả kho), đăng xuất |
| Hàng đợi lệnh chưa gửi | Cùng kho | Như trên | Gửi xong ⇒ xoá; đăng xuất ⇒ hỏi trước khi bỏ |
| Phiên hiện tại | Bộ nhớ | Không ghi đĩa | Hết 10 phút |

Chế độ Trên máy (không tài khoản) giữ nguyên như trước ADR-0022: dữ liệu chỉ ở máy, `.tsubak` do người dùng tự xuất. Văn bản chỉ lên máy chủ đơn vị khi văn thư/lãnh đạo tự chọn ở "Đưa văn bản lên đơn vị" (TT7, T69).

## 3. Bên thứ ba nhận dữ liệu

| Bên | Nhận gì | Vì sao | Ghi chú |
| --- | --- | --- | --- |
| Cloudflare (Workers, Durable Objects, R2, D1) | Mọi dữ liệu mục 1 (nội dung tệp đã mã hoá lớp ứng dụng) | Hạ tầng máy chủ | Ngoài Việt Nam - việc 👤 O6 trước khi ra mắt |
| Google (FCM) | Mã đánh thức FCM + thân `{"t": "<ngẫu nhiên>"}` | Đánh thức app Android đang đóng | Không tên, không nội dung, không mã bản ghi |
| GitHub | Không dữ liệu người dùng | Phát hành bộ cài | E1/E2 như cũ |
