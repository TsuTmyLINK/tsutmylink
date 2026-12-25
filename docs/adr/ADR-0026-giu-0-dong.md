# ADR-0026 - Hệ thống tập trung chạy trọn trong gói miễn phí

- **Trạng thái**: Chấp nhận 25/12/2026. Chủ dự án chốt "mọi dự án xây dựng và phát triển với chi phí 0 đồng" và ủy quyền agent chọn phương án. Thi hành ở Phase **KP0**.
- **Liên quan**: PLAN Q5, O8; ADR-0022 mục 2.9 (chi phí); THREAT_MODEL T59; `docs/api/dong-bo.md` mục 8; `docs/runbooks/API-HA-TANG.md` mục 5.

## 1. Bối cảnh

Kế hoạch cũ coi gói trả phí của Cloudflare là điều kiện ra mắt, vì hai việc vượt hạn mức miễn phí: đưa sổ cũ lên, và khôi phục đơn vị lớn. Hạn mức chặt nhất là
**100.000 dòng ghi mỗi ngày cho mọi đơn vị trong tài khoản** (đặt lại 07:00 giờ Việt Nam). Vượt thì mọi đơn vị ngừng ghi tới hôm sau.

Đo bằng `rowsWritten` (con số Cloudflare dùng để tính, `server/test/do-ghi.test.ts`):

| Lệnh | Trước | Sau khi bỏ hai chỉ mục (lược đồ V10) |
| --- | --- | --- |
| Tạo văn bản | 10 dòng | 8 dòng |
| Giao việc | 9 dòng | 7 dòng |
| Sửa thông tin | 8 dòng | 7 dòng |

Trần cũ là 25.000 lệnh mỗi ngày mỗi máy, tức khoảng 250.000 dòng: một máy đủ làm cả hệ thống ngừng ghi.

## 2. Quyết định

1. **Không dùng gói trả phí.** Chạm trần thì việc chờ sang ngày sau, không mất dữ liệu.
2. **Trần lệnh mỗi ngày**: 3.000 mỗi máy, 5.000 mỗi đơn vị (khoảng 40.000 dòng ghi). Vượt thì máy chủ trả `429`; app giữ hàng đợi, vẫn nhận việc mới và tự gửi tiếp.
3. **Đưa sổ cũ lên** đi theo trần đó: 10.000 văn bản mất khoảng 4 ngày. Từ 2.500 văn bản một lần, app báo trước và khuyên chia phần.
4. **Khôi phục chia nhiều ngày**: mỗi ngày nạp tối đa khoảng 40.000 dòng rồi dừng. Hôm sau gửi lại đúng tệp đó thì máy chủ nạp tiếp, không ghi lại phần đã có. Đơn vị chỉ
   được chuyển khi đã nạp xong và khớp băm. Tệp đứt giữa chừng hay máy chủ lỗi thì phần đã nạp vẫn giữ. Nạp xong để xem trước rồi mới chuyển thì không phải nạp lại. Bản nạp dở
   bị xoá sau 3 ngày không ai gửi tiếp.
5. **Giới hạn theo địa chỉ mạng**: yêu cầu có phiên hợp lệ dùng ngăn đếm riêng 600 lần/phút; yêu cầu không có phiên, phiên sai hoặc hết hạn giữ 60 lần/phút; kích hoạt giữ
   10 lần/15 phút. Trước đây cả phòng chung một địa chỉ mạng dùng chung 60 lần/phút, 50 máy nối lại mất khoảng 2,5 phút.

## 3. Điểm 5 có làm yếu bảo vệ không

Có nới một phần. Người dò phiên từ một địa chỉ vẫn chỉ nhận được 60 câu trả lời "sai phiên" mỗi phút, nhưng máy chủ tra cơ sở dữ liệu tối đa 600 lần/phút cho địa chỉ đó thay vì 60.
Phiên là 256 bit ngẫu nhiên nên không dò được bằng số lần thử này. Số lần đọc thêm nằm trong hạn mức đọc 5 triệu dòng/ngày. Giới hạn theo máy (60 lần kéo, 120 lần gửi mỗi phút),
theo tài khoản và theo đơn vị giữ nguyên.

## 4. Phương án đã loại

- **Gói trả phí**: trái nguyên tắc 0 đồng.
- **Đếm đúng số dòng ghi thay vì số lệnh**: chính xác hơn nhưng phải tự ghi thêm bộ đếm; trần theo lệnh đủ gần và người dùng hiểu được.
- **Khôi phục trong một ngày bằng cách bỏ lịch sử, nhật ký**: mất dữ liệu kiểm toán.

## 5. Rủi ro còn lại

- Trần đặt cho **một** đơn vị. Trước khi nhận đơn vị thứ hai phải chia lại trần, vì hạn mức tính chung cả tài khoản (gồm cả staging và dự án khác dùng Durable Objects).
- Khôi phục lớn trùng ngày đơn vị làm việc nhiều có thể chạm hạn mức: khôi phục 40.000 dòng, đơn vị 40.000 dòng, lúc chuyển đơn vị còn ghi lại mỗi văn bản một dòng.
- 100.000 yêu cầu mỗi ngày vẫn có thể bị kẻ có nhiều địa chỉ mạng dùng hết mà không cần đăng nhập. Giới hạn của Worker không cứu được, vì yêu cầu đã vào Worker. Gói miễn phí có một
  luật tần suất ở tầng ngoài cho cả tên miền; đã gửi phiếu nhờ phiên điều phối đặt. Lúc bị tấn công, app vẫn đọc được dữ liệu đã tải và giữ việc chưa gửi.
- Trần trả lời `429` cho cả đơn vị khi một vài máy dùng hết 5.000 lệnh; nhật ký cho biết máy nào, quản trị thu hồi được.
