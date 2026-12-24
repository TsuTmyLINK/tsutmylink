# Sự cố và diễn tập hệ thống Đơn vị (TT8, W5)

Trang quản trị và danh bạ có sổ tay riêng: `SU-CO-QUAN-TRI.md`. Hạ tầng, sao lưu, xoay KEK: `API-HA-TANG.md`.

## 1. Làm gì khi có sự cố

| Sự cố | Việc làm theo thứ tự | Kết quả phải thấy |
| --- | --- | --- |
| Mất máy | Trang quản trị › đơn vị › thiết bị › Thu hồi. Cấp mã kích hoạt mới cho chủ máy | Máy mất bị chặn ở yêu cầu kế tiếp; khi có mạng, app trên máy đó xoá dữ liệu đơn vị. Máy tắt mạng vẫn giữ bản đệm mã hoá |
| Nghi tài khoản bị chiếm | Khoá tài khoản. Xem nhật ký đơn vị theo người đó. Đổi quyền hoặc sửa dữ liệu nếu cần rồi mới mở khoá | Mọi máy của người đó bị chặn ngay, mã đang treo vô hiệu |
| Dữ liệu đơn vị sai hoặc hỏng, máy chủ còn chạy | Khôi phục bản gần nhất, lần đầu KHÔNG chuyển, xem số liệu, rồi khôi phục lại có chuyển | Quyền, khoá, thu hồi hiện tại được giữ. Mọi máy tải lại ảnh chụp |
| Dữ liệu đơn vị mất sạch | Khôi phục bản gần nhất, có chuyển. Rà danh sách tài khoản: ai đã khoá hoặc hạ quyền sau ngày của bản sao lưu thì khoá, hạ lại. Cấp mã kích hoạt cho từng người | Trang báo mọi thiết bị đã bị thu hồi. Văn bản đủ tới giờ sao lưu |
| Không đọc được dữ liệu cũ (lỗi, không phải trống) | Khôi phục có chuyển bị từ chối (cố ý). Thử lại sau; vẫn lỗi thì xem Cloudflare có sự cố không trước khi làm gì thêm | Đơn vị không bị chuyển sang bản thiếu thông tin quyền |
| Tệp báo "tạm ngưng" sau khi xoay KEK hoặc khôi phục bản cũ | Đặt lại `KEK_TEP` = `<khoá mới>,<khoá cũ>` rồi triển khai | Tệp mở lại, tự bọc bằng khoá mới. Văn bản không bị ảnh hưởng trong lúc chờ |

Bản sao lưu chạy 02:30 mỗi ngày nên có thể mất tối đa một ngày làm việc gần nhất. Lệnh đã gửi sau mốc sao lưu không tự gửi lại.

## 2. Biên bản

### Lượt 1 - 25/12/2026, trên máy phát triển và CI

`server/test/dien-tap.test.ts` chạy mã thật của máy chủ (Durable Object, D1, R2 cục bộ) và chạy lại ở mỗi PR đụng `server/`.

| Kịch bản | Kết quả |
| --- | --- |
| Mất máy: thu hồi, kích hoạt máy mới, khôi phục bản sao lưu cũ hơn lúc thu hồi | Đạt. Máy mất bị chặn trước và sau khôi phục, mã đã dùng không dùng lại được |
| Mất sạch dữ liệu máy chủ, có người bị khoá sau mốc sao lưu | Đạt sau khi sửa (xem dưới) |
| Khoá tài khoản khẩn cấp với hai máy và một mã đang treo | Đạt. Không lệnh nào lọt vào sau khi khoá |
| Xoay KEK, bỏ khoá cũ, khôi phục bản trước khi xoay | Đạt. Thiếu khoá cũ thì tệp báo tạm ngưng, đặt lại khoá là mở đúng từng byte |

**Phát hiện và đã sửa**: nơi giữ dữ liệu cũ trống thì khôi phục coi như "không ai bị khoá", nên tài khoản bị khoá sau mốc sao lưu vào lại được bằng máy
cũ. Nay thu hồi mọi thiết bị trong trường hợp này và báo rõ trên trang quản trị.

### Staging

Sao lưu lên R2 thật, tải về, giải mã `age` bằng khoá thật, nạp vào DO mới, so băm: có trong `nghiem-thu-thu.mjs`, chạy sau mỗi lần gộp đụng `server/`.

### Còn phải diễn tập 👤

- [ ] Khôi phục một đơn vị giả của staging bằng nút trên trang quản trị (cần đăng nhập Access của chủ dự án).
- [ ] Thu hồi một máy Windows và một điện thoại thật: app xoá dữ liệu đơn vị khi có mạng.
- [ ] Trước khi ra mắt: khôi phục bản sao lưu production bằng khoá `age` production, không chuyển.
