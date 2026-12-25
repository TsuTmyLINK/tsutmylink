# Sự cố và diễn tập hệ thống Đơn vị (TT8, W5)

Trang quản trị và danh bạ có sổ tay riêng: `SU-CO-QUAN-TRI.md`. Hạ tầng, sao lưu, xoay KEK: `API-HA-TANG.md`.

## 1. Làm gì khi có sự cố

| Sự cố | Việc làm theo thứ tự | Kết quả phải thấy |
| --- | --- | --- |
| Mất máy | Trang quản trị › đơn vị › thiết bị › Thu hồi. Cấp mã kích hoạt mới cho chủ máy | Máy mất bị chặn ở yêu cầu kế tiếp; khi có mạng, app trên máy đó xoá dữ liệu đơn vị. Máy tắt mạng vẫn giữ bản đệm mã hoá |
| Nghi tài khoản bị chiếm | 1. Khoá tài khoản. 2. Nhật ký đơn vị › chọn người đó › Xem dòng mới nhất. 3. Thu hồi thiết bị lạ VÀ mọi máy của người đó đã nối mạng trong lúc bị khoá (app đã tự xoá dữ liệu và khoá máy, dòng cũ chỉ chiếm chỗ trong trần 3 máy). 4. Sửa quyền, dữ liệu nếu cần. 5. Mở khoá, cấp mã kích hoạt mới | Khoá: mọi máy bị chặn ngay, mã đang treo vô hiệu. **Mở khoá mà chưa thu hồi máy lạ thì máy đó vào lại được**. Việc và tệp chưa gửi trên các máy của người đó bị xoá theo |
| Dữ liệu đơn vị sai hoặc hỏng, máy chủ còn chạy | Khôi phục bản gần nhất, lần đầu KHÔNG chuyển. Trang báo số văn bản, tài khoản, tệp và giờ dòng nhật ký cuối của bản đó: đúng bản cần thì khôi phục lại có chuyển | Quyền, khoá, thu hồi hiện tại được giữ. Mọi máy tải lại ảnh chụp. Máy kích hoạt SAU giờ sao lưu cần mã mới (trang báo số máy phải kích hoạt lại); app ở các máy đó tự xoá dữ liệu đơn vị, gồm cả việc chưa gửi, nên nhắc họ chép lại trước |
| Dữ liệu đơn vị mất sạch | 0. Lúc này app chỉ báo mất kết nối, dữ liệu trên máy còn nguyên. Báo mọi người tắt mạng trên máy đang dùng app, mở app và chép lại việc còn ở mục Chưa gửi: bước 1 thu hồi mọi máy, app nối mạng lại là xoá hết phần này. 1. Khôi phục bản gần nhất, có chuyển. 2. TRƯỚC khi cấp mã nào: lấy Nhật ký của trang quản trị (nằm ở nơi khác, không mất theo) từ ngày của bản sao lưu, hỏi thêm quản trị đơn vị; ai bị khoá hoặc hạ quyền sau ngày đó thì khoá, hạ lại; tài khoản tạo sau ngày đó thì tạo lại (trang KHÔNG tự đếm được). Nhật ký chỉ ghi mã tài khoản: đối chiếu với mã dưới tên ở bảng tài khoản của đơn vị. Khôi phục thêm lần nữa bằng bản khác thì rà lại từ đầu. 3. Cấp mã kích hoạt cho từng người | Trang báo mọi thiết bị đã bị thu hồi. Văn bản đủ tới giờ sao lưu |
| Không đọc được dữ liệu cũ (lỗi, không phải trống) | Khôi phục có chuyển bị từ chối (cố ý). Thử lại sau; vẫn lỗi thì xem Cloudflare có sự cố không trước khi làm gì thêm | Đơn vị không bị chuyển sang bản thiếu thông tin quyền |
| Khôi phục báo "CHƯA RÕ đơn vị đã chuyển" hoặc "Một lượt khôi phục khác" | KHÔNG bấm lại ngay. Đợi 5 phút, tải lại trang, mở Nhật ký đơn vị › Xem dòng mới nhất. Có dòng `khoi_phuc_the_he` trong khoảng 10 phút gần đây (của lượt mình hoặc lượt khác): đã chuyển xong, KHÔNG làm lại. Không có dòng nào mới: khôi phục lại từ đầu | Đơn vị nhận việc bình thường ở đúng một nơi |
| Tệp báo "tạm ngưng" sau khi xoay KEK hoặc khôi phục bản cũ | Đặt lại `KEK_TEP` = `<khoá mới>,<khoá cũ>` rồi triển khai | Tệp mở lại, tự bọc bằng khoá mới. Văn bản không bị ảnh hưởng trong lúc chờ |

Bản sao lưu chạy 02:30 mỗi ngày nên có thể mất tối đa một ngày làm việc gần nhất. Lệnh đã gửi sau mốc sao lưu không tự gửi lại.

Khôi phục bản cũ làm văn bản đã xoá hẳn SAU mốc sao lưu hiện lại trong thùng rác hoặc trong sổ (không còn tệp; số tệp và dung lượng hiện trên trang quản trị có thể cao hơn thực tế). Trước khi khôi phục, mở Nhật ký đơn vị, chép mã ở các
dòng `xoa_han_van_ban` sau mốc đó. Khôi phục xong nhờ lãnh đạo xoá hẳn lại.

Tài khoản đã xoá thì vẫn là đã xoá sau khi khôi phục. Riêng khi dữ liệu cũ mất sạch, máy chủ không còn biết ai đã bị xoá: họ tên của người bị xoá sau mốc sao lưu hiện lại,
quản trị đơn vị phải khoá rồi xoá lại trước khi cấp mã mới. Nên ghi mỗi lần xoá tài khoản vào sổ của đơn vị.

## 2. Biên bản

### Lượt 1 - 25/12/2026, trên máy phát triển và CI

`server/test/dien-tap.test.ts` chạy mã thật của máy chủ (Durable Object, D1, R2 cục bộ) và chạy lại ở mỗi PR đụng `server/`.

| Kịch bản | Kết quả |
| --- | --- |
| Mất máy: thu hồi, kích hoạt máy mới, khôi phục bản sao lưu cũ hơn lúc thu hồi | Đạt. Máy mất bị chặn trước và sau khôi phục, mã đã dùng không dùng lại được |
| Mất sạch dữ liệu máy chủ, có người bị hạ quyền sau mốc sao lưu | Đạt sau khi sửa (xem dưới) |
| Mất sạch, khôi phục nhầm bản cũ rồi khôi phục tiếp bản mới hơn | Đạt sau khi sửa (rà độc lập tìm ra) |
| Khoá tài khoản khẩn cấp với hai máy và một mã đang treo, thu hồi máy lạ, mở khoá | Đạt. Không lệnh nào lọt vào sau khi khoá, máy lạ không sống lại |
| Xoay KEK, bỏ khoá cũ, khôi phục bản trước khi xoay | Đạt. Thiếu khoá cũ thì tệp báo tạm ngưng, đặt lại khoá là mở đúng từng byte |

**Phát hiện và đã sửa**: khôi phục áp lại quyền hiện tại lấy từ nơi giữ dữ liệu cũ. Nơi đó trống (hoặc là một bản khôi phục cũ hơn) thì việc hạ quyền sau mốc
sao lưu mất dấu, và máy cũ vào lại được với quyền cũ. Tài khoản bị khoá thì máy vẫn bị chặn ở lớp khác, nhưng hiện lại là đang hoạt động nên có thể được cấp mã nhầm.
Nay mọi máy mà dữ liệu cũ không xác nhận là đang hoạt động đều bị thu hồi. Trang quản trị cũng thêm số liệu của bản vừa khôi phục và nhật ký mới nhất
theo người, vì sổ tay cần tới mà trước đó chưa có.

### Staging

Sao lưu lên R2 thật, tải về, giải mã `age` bằng khoá thật, nạp vào DO mới, so băm: có trong `nghiem-thu-thu.mjs`, chạy sau mỗi lần gộp đụng `server/`.

### Còn phải diễn tập 👤

- [ ] Khôi phục một đơn vị giả của staging bằng nút trên trang quản trị (cần đăng nhập Access của chủ dự án).
- [ ] Thu hồi một máy Windows và một điện thoại thật: app xoá dữ liệu đơn vị khi có mạng.
- [ ] Trước khi ra mắt: khôi phục bản sao lưu production bằng khoá `age` production, không chuyển.
