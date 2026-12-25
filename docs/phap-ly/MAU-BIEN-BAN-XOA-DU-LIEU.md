# Mẫu: Biên bản trao và xoá dữ liệu của đơn vị

Dùng khi đơn vị ngừng sử dụng Tsu Tmy LINK (thoả thuận xử lý dữ liệu, Điều 5). Chỗ trong [ ] điền theo thực tế; các mốc lấy ở trang quản trị và nhật ký,
không ghi theo trí nhớ. Quy trình kỹ thuật: `docs/runbooks/API-HA-TANG.md` mục 5a.

---

**BIÊN BẢN TRAO VÀ XOÁ DỮ LIỆU**

- Bên xử lý dữ liệu: TsuMIND, đại diện: [...]
- Đơn vị: [tên đơn vị], đại diện: [...]
- Căn cứ: thoả thuận xử lý dữ liệu số [...] ngày [...], văn bản chấm dứt ngày [...]

## 1. Ngừng sử dụng

Lúc ngừng: [giờ, ngày]. Từ lúc này không máy nào của Đơn vị truy cập được hệ thống. Dữ liệu trên từng máy tự xoá khi máy đó kết nối lại; máy không kết nối lại
thì Đơn vị tự gỡ ứng dụng.

## 2. Trao bản xuất

- Tên gói: [...]; SHA-256 của gói: [...]
- Nội dung: [...] văn bản, [...] tệp đính kèm, dữ liệu tính đến [giờ, ngày].
- Cách trao gói: [...]; cách trao mật khẩu (đường khác): [...]
- Chọn một dòng, bỏ dòng kia:
  - Đơn vị xác nhận đã mở được gói, xem được trang chính và mở thử tệp đính kèm: ngày [...]
  - Đơn vị không nhận bản xuất; đã báo bằng văn bản ngày [...] và ngày [...] (thoả thuận Điều 5 khoản 4).

## 3. Xoá dữ liệu

| Nơi lưu | Cách xoá | Xong lúc |
| --- | --- | --- |
| Cơ sở dữ liệu của Đơn vị | Tự xoá khi đủ 90 ngày kể từ lúc ngừng và đã trao bản xuất | [ngày] |
| Tệp đính kèm | Xoá cùng lượt trên | [ngày] |
| Tên Đơn vị, phiên, mã kích hoạt ở cơ sở dữ liệu chung | Xoá cùng lượt trên | [ngày] |
| Bản sao lưu mã hoá; bản khôi phục theo thời điểm của Cloudflare | Tự hết hạn sau tối đa 30 ngày kể từ lúc xoá | [ngày] |
| Gói xuất và mật khẩu trên máy Bên xử lý | Xoá tay sau khi Đơn vị xác nhận ở mục 2 | [ngày] |

## 4. Phần còn giữ lại

- Mã số ngẫu nhiên của Đơn vị, tài khoản và thiết bị, mã băm cuối của nhật ký Đơn vị (đều không kèm tên), cùng các mốc ngừng, trao, xoá: để từ chối máy cũ và
  làm bằng chứng đã xoá.
- Nhật ký thao tác của người vận hành trên trang quản trị, không xoá được: ai làm gì, lúc nào, lý do; có tên Đơn vị và tên bộ phận lúc tạo hoặc đổi. Họ tên,
  chức vụ cán bộ không được ghi vào nhật ký này.
- Phần pháp luật buộc giữ lâu hơn: [không có, hoặc nêu rõ loại, căn cứ, thời hạn].

Lập thành [2] bản, mỗi bên giữ một bản. [Địa điểm], ngày [...]

Đại diện Bên xử lý dữ liệu · Đại diện Đơn vị

---

**Kiểm trước khi ký** (không thuộc biên bản): mục 3 chỉ điền khi trang quản trị ghi đơn vị "đã xoá ngày ..."; bản sao lưu chưa hết hạn thì ghi ngày hết hạn dự
kiến, không ghi là đã xoá. Đọc lại các ô lý do đã gõ ở trang quản trị: lỡ có họ tên cán bộ thì sửa mục 4 cho đúng.
