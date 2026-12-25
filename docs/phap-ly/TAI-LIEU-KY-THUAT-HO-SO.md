# Tài liệu kỹ thuật cho hồ sơ cấp độ và hồ sơ đánh giá tác động

> **Bản nháp 25/12/2026.** Phần kỹ thuật để đơn vị lập *Hồ sơ đề xuất cấp độ* (Nghị định 331/2026, Điều 21-22) và các *hồ sơ đánh giá tác động*
> (Nghị định 356/2025, Mẫu 09 và Mẫu 10). Thông tin về cơ quan, người đại diện, đầu mối do đơn vị điền vào bản riêng, KHÔNG đưa vào repo công khai này.
> Production **chưa dựng**; nội dung là thiết kế trong mã và máy chủ thử.

## 1. Tổng quan (Điều 22 khoản 3)

| Mục | Nội dung |
| --- | --- |
| Tên hệ thống | Hệ thống theo dõi, đôn đốc xử lý văn bản - Tsu Tmy LINK, chế độ Đơn vị |
| Chủ quản, đơn vị vận hành | [đơn vị điền]; xem Điều 4 và Điều 5 của nghị định |
| Phục vụ | Lãnh đạo, văn thư, trưởng bộ phận, công chức của MỘT đơn vị. Không phục vụ người dân, không giải quyết thủ tục hành chính |
| Quy mô | Mỗi tài khoản tối đa 3 thiết bị; đã đo với 50 máy và 20.000 văn bản |
| Thông tin xử lý | Thông tin riêng, thông tin cá nhân. Không nhận bí mật nhà nước |
| Kết nối hệ thống khác | Không. Danh bạ liên kết là tệp công khai đã ký, tải một chiều |

**Mô hình lô-gic**

```text
App Windows/Android --HTTPS, WebSocket--> Worker API --> kho riêng của đơn vị (Durable Object, SQLite)
  khoá thiết bị, kho SQLCipher             kiểm phiên,     phân quyền, văn bản, nhật ký kiểm toán
                                           giới hạn          |--> R2 tệp đính kèm (đã mã hoá)
                                           tần suất          |--> R2 sao lưu (mã hoá age, 30 ngày)
                                              |--> D1 định tuyến (mã thiết bị, phiên dạng băm)

Trang quản trị --Cloudflare Access--> Worker quản trị --kết nối nội bộ--> Worker API
```

| Thành phần | Tên production | Mục đích | Vị trí |
| --- | --- | --- | --- |
| API | `api-tmylink.tsumind.com`, Worker `tsutmylink-api` | Tiếp nhận mọi yêu cầu của app | Cloudflare |
| Kho đơn vị | Durable Object `DonVi`, mỗi đơn vị một kho | Dữ liệu nghiệp vụ, phân quyền, nhật ký | Cloudflare, gợi ý khu vực Châu Á - Thái Bình Dương; không cam kết quốc gia |
| Định tuyến | D1 `tsutmylink-api` | Mã thiết bị trỏ tới đơn vị; không họ tên | Cloudflare |
| Tệp, sao lưu | R2 `tsutmylink-tep`, `tsutmylink-api-saoluu` | Tệp đính kèm, bản sao lưu; không có địa chỉ công khai | Cloudflare |

Hệ không có máy chủ, hệ điều hành hay vùng mạng do đơn vị quản lý. Ở bảng "danh mục thiết bị" và "quy hoạch IP" của hồ sơ, ghi: *dịch vụ đám mây không
máy chủ, nhà cung cấp quản lý lớp mạng và hệ điều hành*.

## 2. Đề xuất cấp độ (Điều 22 khoản 4)

- **Cấp độ 2**, theo Điều 12 khoản 1: phục vụ hoạt động nội bộ của cơ quan, có xử lý thông tin riêng và thông tin cá nhân, không xử lý bí mật nhà nước.
- Đã xét cấp độ 3 (Điều 13): không bí mật nhà nước; không phục vụ người dân; không giải quyết thủ tục hành chính. Điểm còn phải xác minh ở
  `CAN-CU-DON-VI.md` mục 1.

## 3. Dữ liệu cá nhân và luồng xử lý (Mẫu 09, Mẫu 10)

Danh mục đầy đủ (trường, nơi lưu, ai thấy, thời hạn, cách xoá): `docs/DATA_MAP.md`. Tóm tắt:

| Người có dữ liệu | Dữ liệu | Mục đích |
| --- | --- | --- |
| Cán bộ, công chức dùng hệ | Họ tên, chức vụ, bộ phận, vai trò; thiết bị; việc được giao, nhắc, đôn đốc; nhật ký thao tác | Giao việc, đôn đốc, truy vết |
| Công dân, tổ chức có tên trong văn bản | Tên hoặc nội dung ở trích yếu, ý kiến chỉ đạo, tệp đính kèm | Theo dõi hồ sơ văn bản |

Dữ liệu của nhóm thứ hai do người nhập quyết định, nên **có thể** gồm dữ liệu cá nhân nhạy cảm dù hệ không có trường riêng cho loại này. Đơn vị cần nêu
điều đó trong hồ sơ và nhắc người nhập.

Luồng: (1) văn thư nhập, (2) máy chủ kiểm quyền và ghi, (3) chỉ người có quyền nhận bản ghi về máy, (4) kho trên máy được mã hoá, (5) sao lưu hằng ngày 02:30.

Bên nhận ở nước ngoài: Cloudflare, Inc. Google LLC chỉ nhận mã đánh thức không nội dung, khi tính năng này được bật (hiện chưa bật).

## 4. Biện pháp bảo vệ (Điều 30; Mẫu 10 phần phương án bảo đảm an toàn)

| Nhóm | Biện pháp đang có | Bằng chứng |
| --- | --- | --- |
| Mạng | Chỉ HTTPS; không địa chỉ phụ ngoài tên miền; giới hạn tần suất theo IP, thiết bị, tài khoản, đơn vị | `server/wrangler.jsonc`, T59 |
| Xác thực | Không mật khẩu: khoá riêng từng thiết bị, không xuất được; phiên 10 phút gắn thiết bị; thu hồi có hiệu lực ngay; mã kích hoạt dùng một lần, 24 giờ | T53, T54 |
| Phân quyền | Máy chủ quyết từng bản ghi, từng trường, mặc định từ chối; test sinh mọi tổ hợp vai trò, hành động, phạm vi | `docs/api/quyen.json`, T52 |
| Tách đơn vị | Mỗi đơn vị một kho riêng, không truy vấn chéo | T55 |
| Dữ liệu khi lưu | Tệp mã hoá AES-256-GCM, khoá của từng đơn vị; sao lưu mã hoá `age`, khoá giải mã không ở máy chủ; kho trên máy SQLCipher | T55, T63, T68 |
| Ứng dụng | Kiểm kiểu và cỡ tệp, chặn macro; chặn dấu hiệu văn bản mật; lõi Rust, kiểm thử mờ trong CI | T60, T66, T68 |
| Nhật ký | Lệnh ghi, đăng nhập, kích hoạt, thu hồi, tải tệp; chỉ thêm, nối chuỗi băm; giữ 12 tháng. Nhật ký trang quản trị giữ suốt thời gian vận hành, không ghi họ tên, chức vụ cán bộ | T64, ADR-0022 mục 2.9 |
| Sao lưu, khôi phục | Hằng ngày, giữ 30 ngày; khôi phục vào kho mới, kiểm băm; đã diễn tập có biên bản trên máy và CI | `docs/runbooks/API-HA-TANG.md`, `docs/runbooks/DIEN-TAP-DON-VI.md` |
| Quản lý thay đổi | Mã qua PR, kiểm tự động, rà độc lập; chạy ở máy chủ thử trước | `.github/workflows/` |
| Ứng phó sự cố | Sổ tay sự cố, khôi phục từ sao lưu | `docs/runbooks/` |

Yêu cầu về **quản lý** (Điều 30 khoản 3 và khoản 7: chính sách, tổ chức, nhân sự, quy chế phải ban hành trước khi hồ sơ được duyệt) thuộc trách nhiệm đơn
vị; repo không thay được. Bảng này **chưa đối chiếu từng yêu cầu** với Tiêu chuẩn quốc gia "Hệ thống thông tin - Yêu cầu cơ bản" mà Điều 30 dẫn.

## 5. Nguy cơ chính và phần còn lại

| Nguy cơ | Ảnh hưởng | Đã giảm bằng | Còn lại |
| --- | --- | --- | --- |
| Nhà cung cấp đám mây hoặc người vận hành đọc dữ liệu | Lộ trích yếu, tên người | Mã hoá tệp, tối thiểu dữ liệu, thoả thuận | **Trường văn bản không mã hoá đầu cuối**: máy chủ cần đọc để kiểm quyền và tính hạn |
| Cán bộ xem văn bản ngoài phạm vi | Lộ nội bộ | Phân quyền từng bản ghi, nhật ký | Chụp màn hình, chép tay |
| Mất máy, cán bộ nghỉ việc | Lộ bản đệm | Khoá app, kho mã hoá, lệnh xoá bản đệm | Máy không bao giờ nối mạng lại vẫn giữ bản đệm đã mã hoá |
| Đưa nhầm văn bản mật | Vi phạm bí mật nhà nước | Chặn theo dấu hiệu ở app và máy chủ | Không đọc được nội dung bên trong tệp |
| Máy chủ ngừng hoặc chạm hạn mức miễn phí | Chậm việc | App xem và soạn được khi mất mạng; sao lưu hằng ngày | Mất sạch kho thì mất phần việc sau bản sao lưu gần nhất (tối đa khoảng một ngày) |
| Dữ liệu ngoài Việt Nam | Tuân thủ | Chưa đưa dữ liệu thật lên | Rủi ro đã biết, chủ dự án chọn cách A 25/12/2026 (`CAN-CU-DON-VI.md` mục 3) |

Chi tiết từng mối đe doạ: `docs/THREAT_MODEL.md` T52-T71. Cập nhật tài liệu này khi đổi lược đồ dữ liệu, bên thứ ba hoặc biện pháp ở mục 4.
