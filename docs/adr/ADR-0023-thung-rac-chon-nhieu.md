# ADR-0023 - Thùng rác và thao tác nhiều văn bản ở chế độ Đơn vị

- **Trạng thái**: Chấp nhận 25/12/2026 - chủ dự án ủy quyền agent chọn phương án (10/12/2026, nhắc lại 25/12/2026). Thi hành ở Phase **VB1**.
- **Liên quan**: ADR-0022 mục 2.4 (quyền), 2.9 (kiểm toán); `docs/api/dong-bo.md` mục 3b; `docs/api/quyen.json`; THREAT_MODEL T70.

## 1. Bối cảnh

Lược đồ máy chủ có cột `van_ban.xoa_luc` và ma trận quyền có `xoa_van_ban`, `khoi_phuc_van_ban` từ TT1, nhưng máy chủ còn trả `lenh_la`. Văn thư nhập nhầm
chỉ có thể huỷ việc, văn bản nhầm vẫn nằm trong sổ của mọi người. Văn bản có nội dung mật lỡ nhập vào thì không có đường nào gỡ khỏi máy chủ.

Chế độ Trên máy giữ nguyên: xoá có hộp xác nhận, bia mộ đồng bộ qua TsuLink (ADR-0004). Đồng bộ đó sẽ bị gỡ ở TT7 mốc B, nên không đổi lược đồ của nó thêm lần nữa.

## 2. Quyết định

### 2.1. Ba lệnh

| Lệnh | Ai | Tác dụng |
| --- | --- | --- |
| `xoa_van_ban` | Văn thư (mọi văn bản), lãnh đạo (trong phạm vi) | Đặt `xoa_luc`, `nguoi_xoa`. Văn bản rời mọi máy ngay, thôi nhắc hạn |
| `khoi_phuc_van_ban` | Như trên | Bỏ `xoa_luc`. Văn bản về lại máy của mọi người đang có quyền xem |
| `xoa_han_van_ban` (mới) | CHỈ lãnh đạo trong phạm vi, chỉ văn bản đang ở thùng rác | Xoá nội dung, không khôi phục được |

- Xoá và khôi phục chỉ bật/tắt một dấu, không ghi trường nội dung. Vì vậy `base_version` cũ vẫn áp (không `xung_dot`): người khác vừa sửa thì bản sửa đó còn nguyên.
- "Trong phạm vi" ở đây là bộ phận CHỦ TRÌ thuộc phần phụ trách, như huỷ việc. Lãnh đạo chỉ phụ trách bộ phận phối hợp không xoá được văn bản của bộ phận khác.
- Văn thư không có quyền xoá hẳn: người nhập sổ không được tự làm mất dấu văn bản mình nhập. Lãnh đạo cần đường này để gỡ ngay văn bản mật lỡ nhập.
- Tự xoá hẳn sau 30 ngày, trong lượt bảo trì hằng ngày, trước khi sao lưu.

### 2.2. Xoá hẳn xoá những gì

- Dòng `van_ban`, `gia_han` và `nhac` của nó bị xoá. Đôn đốc giữ dòng nhưng bỏ lời nhắn và phản hồi, để máy người nhận nhận được bản đã trống. Xoá dòng thì máy
  chủ không còn biết ai là người nhận để báo. Dòng trống tự dọn sau 60 ngày.
- Tệp: đối tượng ở R2 xoá ngay (lỗi thì lượt dọn hằng ngày làm tiếp), rồi xoá dòng `tep`.
- Nhật ký kiểm toán giữ nguyên: chỉ có mã, tên hành động và băm, không có nội dung.
- **Không xoá được** ở: bản sao lưu (tự hết hạn theo vòng đời R2), lịch sử 30 ngày Cloudflare giữ cho Durable Object (chỉ người vận hành hạ tầng mở được), tệp người dùng đã lưu ra máy, máy chưa nối mạng lại.

### 2.3. Xem thùng rác

`GET /v1/thung-rac`, chỉ khi có mạng, không lưu vào bản đệm: văn bản đã xoá không được quay lại máy. Chỉ trả văn bản mà người hỏi khôi phục được, đúng các cột cần để
nhận ra văn bản, ai xoá, lúc nào.

### 2.4. Hoàn tác

Hoàn tác xếp lệnh `khoi_phuc_van_ban` sau lệnh xoá trong cùng hàng gửi. Chạy được cả khi mất mạng, và không phải đoán lệnh xoá đã tới máy chủ hay chưa.

### 2.5. Chọn nhiều

Mỗi văn bản một lệnh, xếp cả lô vào hàng gửi trong MỘT giao dịch ở lõi Rust: hoặc xếp đủ, hoặc không xếp gì. Tối đa 100 văn bản một lần (bằng trần lô của máy chủ).
Máy chủ vẫn xét quyền từng lệnh, lệnh nào bị từ chối thì hiện ở mục bị từ chối như thường. Nút chỉ hiện cho văn bản mà người dùng có quyền.

## 3. Phương án đã loại

- **Đồng bộ thùng rác xuống máy**: nội dung đã xoá còn nằm ở nhiều máy, trái với mục đích gỡ văn bản nhầm.
- **Lệnh lô riêng ở máy chủ** (một lệnh, nhiều văn bản): phải làm lại quyền, xung đột, chống trùng cho từng phần tử, trong khi lô 100 lệnh đã có đủ.
- **Xoá hẳn cần hai người**: nhiều xã chỉ có một lãnh đạo dùng app. Thay bằng: phải qua thùng rác trước, và ghi kiểm toán.

## 4. Rủi ro còn lại

- Khôi phục đơn vị từ bản sao lưu cũ làm văn bản đã xoá hẳn sau mốc đó sống lại. Sổ tay sự cố dặn xoá lại các văn bản đó. Tệp
  của chúng không sống lại vì đối tượng ở R2 đã mất.
- Lãnh đạo bị chiếm máy có thể xoá hẳn văn bản trong phạm vi: tối đa 20 văn bản mỗi 24 giờ, có kiểm toán, phần chữ khôi
  phục được từ bản sao lưu hằng ngày, tệp thì không. Chấp nhận: giữ tệp thêm thì không gỡ được ngay tệp mật lỡ đưa lên.
