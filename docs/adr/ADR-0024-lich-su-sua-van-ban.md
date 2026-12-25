# ADR-0024 - Lịch sử sửa từng văn bản ở chế độ Đơn vị

- **Trạng thái**: Chấp nhận 25/12/2026 - chủ dự án ủy quyền agent chọn phương án (10/12/2026, nhắc lại 25/12/2026). Thi hành ở Phase **VB2**.
- **Liên quan**: ADR-0022 mục 2.9 (kiểm toán), ADR-0023 (thùng rác); `docs/api/dong-bo.md` mục 3c; `docs/api/quyen.json` `xem.lich_su`; THREAT_MODEL T71.

## 1. Bối cảnh

Nhiều người cùng sửa một văn bản: văn thư sửa sổ, lãnh đạo đổi hạn, trưởng bộ phận phân công lại. Khi có thắc mắc "ai đổi hạn, trước đó là ngày nào" thì chưa có chỗ xem.
Hai nhật ký sẵn có không trả lời được: `thay_doi` chỉ ghi tên trường và bị nén sau 30 ngày; `nhat_ky` (kiểm toán) chỉ ghi băm, chỉ quản trị xem, và không xoá được.

Kế hoạch cũ (10/12/2026) định ghi lịch sử trên từng máy. Từ khi có máy chủ, làm vậy thì mỗi máy có một lịch sử thiếu khác nhau.

## 2. Quyết định

- Bảng `lich_su` ở máy chủ (lược đồ V9): mỗi lần văn bản đổi, ghi một dòng gồm phiên bản, lúc nào, ai, lệnh gì, và cặp cũ/mới của đúng các trường đã đổi. Ghi trong cùng giao
  dịch với lần đổi, nên không có lần sửa nào thiếu lịch sử.
- Xem qua `GET /v1/lich-su`, chỉ khi có mạng, không lưu vào máy: máy bị mất thì không kéo theo toàn bộ nội dung cũ.
- **Ai xem được**: người thấy văn bản, trừ người chỉ được chia sẻ để xem (điều kiện `xu_ly` của `quyen.json`). Giá trị cũ có thể là chữ đã sửa bỏ trước khi chia sẻ.
- **Xoá hẳn văn bản thì xoá cả lịch sử** (ADR-0023). Kiểm toán vẫn giữ băm và tên hành động.
- Giữ ít nhất 500 lần sửa gần nhất của mỗi văn bản. Lịch sử nằm trong bản sao lưu.
- Chế độ Trên máy không có lịch sử: chỉ một người dùng, và đồng bộ TsuLink của chế độ đó sắp gỡ (TT7 mốc B).

## 3. Phương án đã loại

- **Thêm giá trị vào `nhat_ky`**: nhật ký kiểm toán không xoá được trong 12 tháng, nên chữ mật lỡ nhập sẽ không gỡ được.
- **Thêm giá trị vào `thay_doi`**: bảng này bị nén sau 30 ngày và được đọc ở mọi lượt đồng bộ; thêm nội dung làm mọi máy chậm đi.
- **Đồng bộ lịch sử xuống máy**: tăng dữ liệu nằm ở máy, ít khi dùng tới.

## 4. Rủi ro còn lại

- Chữ mật lỡ nhập rồi sửa lại vẫn còn trong lịch sử. Cách gỡ: lãnh đạo xoá hẳn văn bản rồi nhập lại.
- Người mới được giao việc đọc được chỉ đạo cũ dành cho người trước. Chấp nhận: đó là quá trình xử lý của văn bản họ đang giữ.
- Ai có quyền sửa có thể sửa hơn 500 lần để đẩy lần sửa cũ ra ngoài. Kiểm toán vẫn ghi đủ từng lần sửa trong 12 tháng.
- Mỗi lần sửa thêm một dòng ghi vào hạn mức Cloudflare (hiện 4-5 dòng mỗi lệnh).
