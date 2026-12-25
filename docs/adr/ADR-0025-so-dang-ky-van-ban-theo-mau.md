# ADR-0025 - In và xuất sổ đăng ký văn bản đến, đi theo mẫu

- **Trạng thái**: Chấp nhận 25/12/2026 - chủ dự án ủy quyền agent chọn phương án (10/12/2026, nhắc lại 25/12/2026). Thi hành ở Phase **VB3**.
- **Liên quan**: ADR-0015 (bảng theo dõi giao việc), ADR-0022 mục 2.7 (không văn bản mật), ADR-0023 (chọn nhiều dòng); THREAT_MODEL T21 (chèn công thức).

## 1. Căn cứ

Nghị định 30/2020/NĐ-CP ngày 05/3/2020 của Chính phủ về công tác văn thư. Đã đọc bản ký số trên cổng Chính phủ ngày 25/12/2026:
`https://datafiles.chinhphu.vn/cpp/files/vbpq/2020/03/30.signed.pdf` (76 trang ảnh quét, SHA-256 `be2514460c953141923579e4a0ddd0249c611643a59514976790dc1d90589178`).

- **Điều 22 khoản 2**: "Số đến của văn bản được lấy liên tiếp theo thứ tự và trình tự thời gian tiếp nhận văn bản trong năm, thống nhất giữa văn bản giấy và văn bản điện tử."
- **Điều 22 khoản 3 điểm b**: "Văn bản đến được đăng ký vào Hệ thống phải được in ra giấy đầy đủ các trường thông tin theo mẫu Sổ đăng ký văn bản đến, ký nhận và đóng sổ để quản lý."
- **Điều 22 khoản 4**: văn bản mật đăng ký theo pháp luật về bảo vệ bí mật nhà nước, không thuộc sổ này.
- **Phụ lục IV mục I** (sổ đi) và **mục VI** (sổ đến): bìa và trang đầu; nội dung "tối thiểu gồm 10 nội dung".

Ngày 18/11/2026, Quyết định 2279/QĐ-TTg nêu nhiệm vụ sửa đổi, bổ sung Nghị định này. Tới 25/12/2026 chưa tìm thấy bản sửa đổi đã ban hành. Khi có thì đối chiếu lại mẫu.

## 2. Mẫu và nguồn của từng cột

| Cột | Sổ đến | Lấy từ | Sổ đi | Lấy từ |
|---|---|---|---|---|
| 1 | Ngày đến | ngày đến | Số, ký hiệu văn bản | số ký hiệu |
| 2 | Số đến | **để trống** | Ngày tháng văn bản | ngày ban hành |
| 3 | Tác giả | cơ quan ban hành | Tên loại và trích yếu nội dung văn bản | trích yếu |
| 4 | Số, ký hiệu văn bản | số ký hiệu | Người ký | **để trống** |
| 5 | Ngày tháng văn bản | ngày ban hành | Nơi nhận văn bản | nơi nhận |
| 6 | Tên loại và trích yếu nội dung văn bản | trích yếu | Đơn vị, người nhận bản lưu | **để trống** |
| 7 | Đơn vị hoặc người nhận | bộ phận chủ trì, người chủ trì | Số lượng bản | **để trống** |
| 8 | Ngày chuyển | **để trống** | Ngày chuyển | **để trống** |
| 9 | Ký nhận | **để trống** | Ký nhận | **để trống** |
| 10 | Ghi chú | ghi chú sổ | Ghi chú | ghi chú sổ |

Bìa: tên cơ quan chủ quản trực tiếp, tên cơ quan/đơn vị, tên sổ, "Năm", "Từ ngày ... đến ngày ...", "Từ số ... đến số ...", "Quyển số".

## 3. Quyết định

- Xuất một tệp `.xlsx` gồm trang "Bìa" và trang "Nội dung đăng ký", khổ A4 ngang, vừa bề rộng trang, lặp tiêu đề ở mỗi trang in; thêm `.pdf` cùng nội dung để in ngay trên máy
  không có phần mềm bảng tính. Dùng được ở cả hai chế độ (Trên máy, Đơn vị).
- **Cột app không giữ dữ liệu thì để trống cho người ghi tay, không tự điền.** App không cấp số đến: số đến phải thống nhất với cả văn bản giấy (Điều 22 khoản 2), mà app không biết
  văn bản nào nằm ngoài app. Đánh số tự động theo thứ tự trong app sẽ ra số sai trên một sổ có giá trị pháp lý.
- Chọn văn bản theo chiều và khoảng ngày (sổ đến: ngày đến; sổ đi: ngày ban hành), hoặc đúng các dòng đã chọn. Văn bản thiếu ngày đó không vào sổ theo khoảng ngày;
  app nói rõ có bao nhiêu văn bản như vậy trước khi xuất, không bỏ im lặng.
- Ở chế độ Đơn vị, ô "Cơ quan ban hành" của văn bản đi đổi nhãn thành "Nơi nhận", như chế độ Trên máy đã làm.
- Sắp theo ngày tăng dần; cùng ngày thì theo số rồi tới chữ của số ký hiệu (`9/BC` trước `100/BC`).
- Mọi ô chữ ghi dạng chuỗi, không bao giờ là công thức (T21). Dựng tệp ở lõi Rust, lưu qua hộp thoại của hệ điều hành, không gửi đi đâu.
- PDF dựng bằng `pdf-writer` + `subsetter` + `skrifa` (MIT/Apache-2.0, thuần Rust), nhúng đúng các chữ có dùng của phông Inter đã đóng gói trong app; không liên kết ngoài, không mã chạy,
  không ghi tên người hay tên máy vào siêu dữ liệu. Chữ tìm và chép được. Hàng dài hơn một trang cắt sang trang sau, không mất chữ. Ký tự phông không có (biểu tượng cảm xúc, chữ Hán, một số ký hiệu Word) in thành ô vuông
  và app liệt kê sau khi lưu; tệp Excel giữ đủ.
- Hộp thoại đọc lại dữ liệu và quyền khi có thay đổi; tệp mang dữ liệu lúc bấm nút, và quyền được kiểm lại ngay trước khi lưu: đã huỷ, bị thu hồi, đổi vai trò hoặc app khoá thì không ghi tệp.
- Văn bản chưa có trên máy chủ không vào sổ; chọn lẫn cả hai chiều thì mỗi lần xuất một sổ. Cả hai trường hợp app nói rõ số lượng.
- Ở chế độ Đơn vị, người dùng chỉ xuất được văn bản mình thấy; sổ của công chức vì vậy không phải sổ của cả đơn vị. App chỉ hiện mục này cho văn thư và
  lãnh đạo xem cả đơn vị (không có danh sách bộ phận phụ trách).

## 4. Phương án đã loại

- **Thêm trường số đến, người ký, số lượng bản vào dữ liệu**: đổi lược đồ, giao thức và mọi màn nhập; hệ thống của tỉnh đã giữ các trường này. Xem lại khi đơn vị thí điểm yêu cầu.
- **`ttf-parser` để đọc phông**: đã ngừng bảo trì (RUSTSEC-2026-0192).
- **In thẳng từ app**: mỗi nền tảng một đường in riêng; mở tệp PDF rồi in đủ dùng.
- **Thêm cột vào tệp "Sổ văn bản" sẵn có**: tệp đó dùng để nhập lại vào app, trộn hai mục đích thì hỏng cả hai.
