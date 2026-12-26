# ADR-0028 - "Hệ thống của tôi": mỗi người chọn phần danh bạ mình phụ trách

- **Trạng thái**: Chấp nhận 26/12/2026. Chủ dự án yêu cầu (`BG-0028` mục 1 điểm 4). Thi hành ở Phase **CN5**.
- **Liên quan**: ADR-0007 (giám sát, kết quả chỉ ở máy), ADR-0008 (đồng bộ TsuLink), ADR-0010 (sao lưu `.tsubak`), ADR-0019 mục 2.4 (danh bạ có chữ ký), ADR-0022 (chế độ Đơn vị).

## 1. Bối cảnh

Danh bạ có hàng chục hệ thống, mỗi người chỉ phụ trách vài hệ thống. Chủ dự án muốn danh bạ giống nhau trên mọi máy và mọi tài khoản, mỗi người chọn phần của mình trong Cài đặt
và theo dõi được trạng thái phần đó.

Danh bạ đã thống nhất từ trước: hai chế độ đọc cùng một bản phát có chữ ký, qua cùng một màn. Phần thiếu là lựa chọn của từng người và chỗ xem trạng thái gộp.

## 2. Quyết định

1. **Lưu ở máy, đồng bộ bằng đường đã có, không gửi lên máy chủ đơn vị.** Mỗi hệ thống một bản ghi `settings`, khoá `danhba.cuatoi.<mã hệ thống>`, giá trị `1` (chọn) hoặc `0` (bỏ).
   Bản ghi đi theo TsuLink (máy tính ghép với điện thoại) và theo sao lưu `.tsubak`, như ghim.
2. **Một lựa chọn cho cả hai chế độ** trên cùng máy. Đây là lựa chọn của người dùng, không phải của tài khoản đơn vị.
3. **Chỉ ghi phần thay đổi.** Hai máy cùng sửa hai hệ thống khác nhau thì giữ cả hai; cùng sửa một hệ thống thì lần sau thắng.
4. **Danh bạ mở vào phần của tôi**, luôn có nút xem tất cả. Chưa chọn gì, hoặc mọi mục đã chọn đều không còn trong danh bạ, thì hiện tất cả. Mục đã ghim luôn hiện. Ô tìm (`Ctrl+K`)
   luôn tìm trong cả danh bạ.
5. **Trạng thái** (tổng số, đang mở được, chậm, lỗi, lần kiểm gần nhất) tính từ lịch sử kiểm trên chính máy đó. Lượt kiểm cũ hơn 24 giờ tính là chưa kiểm. Giữ nguyên ADR-0007: chỉ `HEAD`,
   tắt mặc định, kết quả không rời máy.
6. **Bật theo dõi cả nhóm bằng một lần đồng ý.** Nút này mở hộp nêu số hệ thống và cách kiểm; đồng ý rồi mới bật cờ giám sát của từng mục đã chọn và công tắc tổng. Chọn một hệ thống là "của
   tôi" KHÔNG tự bật giám sát. Mục vừa đổi tên miền bị bỏ qua cho tới khi người dùng xác nhận tên miền mới.
7. **Không ai xem được trạng thái hay lựa chọn của người khác** ở bản này. Chủ dự án đã quyết cho lãnh đạo xem trạng thái (26/12/2026): làm riêng theo ADR-0029.

## 3. Phương án bị loại

| Phương án | Vì sao loại |
| --- | --- |
| Lưu theo tài khoản trên máy chủ đơn vị | Tự đồng bộ không cần ghép máy, nhưng thêm một loại dữ liệu cá nhân lên máy chủ (ai dùng hệ thống nào), thêm lược đồ, lệnh và lượt ghi, chỉ để đỡ vài lần bấm. Còn thêm được sau này mà không phải bỏ cách hiện tại |
| Một bản ghi chứa cả danh sách | Hai máy cùng sửa khi chưa đồng bộ thì mất lựa chọn của một máy |
| Cột mới trong bảng hệ thống | Mục của bản phát không nằm trong bảng đồng bộ; phải đổi lược đồ |

## 4. Hệ quả

- Hai máy của cùng một tài khoản đơn vị **chưa ghép với nhau** thì mỗi máy chọn riêng. Danh bạ vẫn giống nhau.
- Mục gói đã chọn rồi bị ghép vào mục bản phát thì mục bản phát thừa hưởng lựa chọn; gỡ gói cũng không mất.
- Bản app cũ nhận bản ghi này qua đồng bộ thì giữ nguyên, không hiển thị.
- Không đổi lược đồ kho, không đổi `network-egress.json`, `/privacy`, `DATA_MAP.md`.
- Quản trị phát hành thêm hệ thống mới: người đã chọn phần của mình không tự thấy mục đó, chỉ thấy số ở nút "Tất cả" tăng lên.
- Chọn mục bản phát rồi mới cài gói có cùng liên kết, sau đó bản phát bỏ mục đó: mục gói hiện lại nhưng phải chọn lại. Hiếm, chấp nhận.
