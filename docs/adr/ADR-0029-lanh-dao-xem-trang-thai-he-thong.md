# ADR-0029 - Lãnh đạo xem trạng thái hệ thống của người trong phạm vi phụ trách

- **Trạng thái**: Chấp nhận 26/12/2026. Chủ dự án quyết: lãnh đạo là người quản lý có thẩm quyền nên được xem trạng thái hệ thống của người khác; ủy quyền chọn cách làm. Thi hành ở Phase **CN5B**.
- **Sửa**: ADR-0007 mục 2 điều 6 (kết quả chỉ ở máy) và ADR-0028 mục 2.7, CHỈ trong phạm vi dưới đây. Mọi phần khác của hai ADR giữ nguyên.
- **Liên quan**: ADR-0008 (dữ liệu ở thiết bị), ADR-0022 (chế độ Đơn vị, quyền theo vai trò).

## 1. Bối cảnh

Người phụ trách một hệ thống biết nó đang chậm hay lỗi nhờ thẻ trạng thái trên máy mình. Lãnh đạo cần thấy điều đó cho cả phạm vi mình phụ trách để chỉ đạo, không phải hỏi từng người.
Kết quả kiểm hiện không rời máy, nên muốn lãnh đạo xem được thì phải gửi một phần lên máy chủ đơn vị.

## 2. Quyết định

1. **Ai xem**: chỉ vai trò `lanh_dao`. Lãnh đạo không gán phụ trách xem toàn đơn vị; có danh sách phụ trách thì chỉ xem người thuộc các bộ phận đó. Người dùng luôn xem được bản của chính mình. Trưởng bộ
   phận, văn thư, công chức và quản trị đơn vị không xem được của người khác. Quyền ghi trong `quyen.json`, máy chủ thi hành.
2. **Gửi gì**: với mỗi hệ thống vừa thuộc "của tôi", vừa thuộc danh bạ có chữ ký, vừa đang bật giám sát: mã hệ thống, trạng thái (hoạt động, chậm, không truy cập được), thời điểm kiểm.
   **Không gửi**: liên kết, mục tự thêm, mục của gói cấu hình, thời gian phản hồi, lịch sử kiểm, địa chỉ mạng, việc ai mở hệ thống nào lúc nào.
3. **Khi nào gửi**: chỉ ở chế độ Đơn vị, khi người dùng đã tự bật giám sát (vẫn tắt mặc định) và đã thấy câu báo ở điểm 4. Gửi khi trạng thái đổi, và nhiều nhất một lần mỗi 6 giờ khi không đổi. Lượt kiểm
   của một máy gộp thành một yêu cầu. Tắt giám sát hoặc bỏ chọn một hệ thống thì máy chủ xoá dòng tương ứng.
4. **Công khai với người dùng**: hộp bật giám sát và thẻ trạng thái ở chế độ Đơn vị ghi rõ "Lãnh đạo phụ trách xem được trạng thái các hệ thống này". Máy đang bật giám sát từ bản cũ phải qua hộp này một
   lần trước khi gửi dòng đầu tiên.
5. **Giữ gì, bao lâu**: chỉ dòng mới nhất cho mỗi cặp (tài khoản, hệ thống), ghi đè. Quá 7 ngày không cập nhật thì tự xoá. Khoá hoặc xoá tài khoản thì xoá ngay. Không vào nhật ký đồng bộ `thay_doi`, không vào
   bản sao lưu và bản xuất.
6. **Lãnh đạo thấy gì**: gộp theo hệ thống trước (hệ thống nào đang lỗi, bao nhiêu người báo, lúc nào), rồi mới tới từng người. Người chưa bật giám sát hiện "Chưa theo dõi", không hiện như lỗi. Màn này ghi rõ
   đây là tình trạng của hệ thống nhìn từ máy người dùng, **không phải đánh giá công việc của người đó**.

## 3. Phương án bị loại

| Phương án | Vì sao loại |
| --- | --- |
| Máy chủ tự kiểm các hệ thống | Kiểm từ ngoài không thấy hệ thống trong mạng chuyên dùng; vẫn trái ADR-0007 mục 5 |
| Máy lãnh đạo tự kiểm mọi hệ thống của cấp dưới | Vẫn phải gửi danh sách của từng người, thêm tải lên hệ thống nhà nước, và chỉ cho thấy góc nhìn của máy lãnh đạo |
| Gửi cả lịch sử và thời gian phản hồi | Cho biết giờ mở máy của từng người, vượt nhu cầu chỉ đạo |
| Cho cả trưởng bộ phận xem | Chủ dự án chỉ quyết cho lãnh đạo; thêm sau được bằng một dòng quyền |

## 4. Hệ quả và điều kiện trước khi phát hành

- Đây là dữ liệu cá nhân mới trên máy chủ (ai phụ trách hệ thống nào). Phải sửa cùng lúc: `dong-bo.md`, `quyen.json`, `DATA_MAP.md`, `THREAT_MODEL.md`, `network-egress.json`, `/privacy`, `PRIVACY.md`, điều khoản và
  mẫu thoả thuận xử lý dữ liệu, khai An toàn dữ liệu trên Play. Câu "Kết quả chỉ lưu trên máy này" phải đổi ở chế độ Đơn vị.
- Máy chủ triển khai trước app. App gặp máy chủ cũ thì không gửi và không hiện màn của lãnh đạo.
- Lượt ghi tăng theo số người bật giám sát: phải tính theo hạn mức miễn phí trong CN5B trước khi viết mã.
- Chế độ Trên máy không đổi: không gửi gì.
