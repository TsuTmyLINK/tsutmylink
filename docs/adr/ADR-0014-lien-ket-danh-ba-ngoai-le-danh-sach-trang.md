# ADR-0014 - Liên kết danh bạ: ngoại lệ danh sách trắng URL ghim, không modal xác nhận

- **Trạng thái**: Chấp nhận (10/12/2026, chủ dự án chốt trong phiên HD-0106: "Ngoại lệ, không modal")
- **Phiếu**: HD-0106 (bộ quy ước `13.73.0`); phiếu `XD` gửi bộ quy ước để ghi ngoại lệ vào `PRODUCT_POLICY.md` mục 3.9
- **Chuẩn**: `PRODUCT_POLICY.md` v7.0.0 mục 3.9, ADR-0030 bộ quy ước, mẫu `UNG_HO_VA_MO_NGOAI_APP.md` mục 3; ADR-0002 của repo

## 1. Bối cảnh

Bộ quy ước 13.73.0 (mục 3.9) yêu cầu MỌI lối ra ngoài app qua modal xác nhận + danh sách trắng URL ghim trong mã (`tsumind.com`,
`*.tsumind.com`, `github.com/tsumind-org/`, trang cửa hàng của chính app). Điểm 7 còn nói URL từ dữ liệu ngoài (tệp nhập, QR) cũng phải qua
danh sách trắng.

Chức năng chính của Tsu Tmy LINK là **danh bạ liên kết tới hệ thống của đơn vị** (cổng dịch vụ công, một cửa điện tử, SSO tỉnh... thường
`*.gov.vn`, có khi chạy cổng riêng như `:8443`). URL đến từ gói cấu hình đơn vị (ký Ed25519, ADR-0005) hoặc người dùng tự thêm. Ghim tên
miền trong mã là không thể - áp nguyên văn điểm 7 sẽ xoá chức năng chính của sản phẩm.

## 2. Quyết định

1. **Lối ra của chính app** (Cập nhật ngay/Tải thủ công, Tải bản chính thức; "Ủng hộ" đã gỡ theo ADR-0018): áp đúng mục 3.9 - `allowedAppLink`
   (`apps/tmylink/lib/src/services/link_policy.dart`) ghim danh sách trắng + modal `ExternalLinkDialog` (`features/external/open_external.dart`).
2. **Liên kết danh bạ**: KHÔNG qua danh sách trắng tên miền và KHÔNG có modal - bấm "Mở" trên thẻ hệ thống đã là ý định rõ, thẻ hiện tên
   hệ thống. Nhưng vẫn qua đúng bộ kiểm cú pháp của mẫu mục 3 điểm 5 (`allowedDirectoryLink`):
   - chuỗi gốc không khoảng trắng/ký tự điều khiển (kể cả C1, ký tự vô hình/đổi chiều)/`\`; authority chỉ ASCII và không có `%`;
     đường dẫn/tham số ĐƯỢC có chữ Việt (danh bạ cũ có URL kiểu `?q=hồ` - `Uri` mã hoá phần trăm khi tuần tự hoá lại; lệch mẫu mục 3
     điểm 5 có chủ đích, rà độc lập PR #69);
   - chỉ `https`, không thông tin đăng nhập (kể cả `@` rỗng), host không dấu chấm cuối, không nhãn rỗng, không nhãn `xn--` (chặn tên miền
     đồng hình; hệ thống nhà nước dùng tên miền ASCII);
   - cổng bất kỳ trong `1..65535` (khác lối ra của app - hệ thống nội bộ hay chạy cổng riêng);
   - mở **đối tượng đã phân tích** (chuỗi tuần tự hoá lại), không mở chuỗi gốc; trượt ⇒ không mở, log cục bộ chỉ scheme + host.
3. Lõi Rust vẫn chỉ nhận `https` khi ghi (THREAT_MODEL T8) - kiểm ở app là lớp thứ hai.

## 3. Hệ quả

- Rủi ro tồn đọng: gói cấu hình/người dùng có thể thêm liên kết lừa đảo `https` hợp lệ. Giảm thiểu: gói cấu hình phải ký bằng khoá đơn vị đã
  ghim vân tay (ADR-0005), thẻ hiện tên hệ thống, mở bằng trình duyệt hệ điều hành (cảnh báo lừa đảo của trình duyệt vẫn chạy), không WebView.
- Tên miền IDN hợp lệ không mở được trong danh bạ - chấp nhận; có ca thật thì xét lại bằng ADR mới.
- Lõi kiểm cùng luật khi người dùng lưu URL mới/đổi hoặc nhập tệp bảng (`check_openable_url`). CỐ Ý không áp cho đồng bộ, sao lưu
  và gói cấu hình đơn vị (giữ `check_https_url`): một bản ghi cũ không được làm trượt cả lô hay cả gói đã ký; app vẫn chặn lúc mở.
- Khi `tsumind_ui` có `TsuLinkPolicy`/`showTsuOpenExternal`, lối ra của app chuyển sang dùng thành phần chung; liên kết danh bạ vẫn giữ
  `allowedDirectoryLink`.

## 4. Phương án đã loại

- **Modal mỗi lần mở hệ thống trong danh bạ**: thêm một cú bấm cho thao tác chính, tạo thói quen bấm "Mở" không đọc - làm mòn giá trị của
  modal ở các lối ra thật sự rời app. Chủ dự án chọn không modal.
- **Ghim tên miền theo gói cấu hình** (danh sách trắng động): mục 3.9 cấm đọc danh sách trắng từ tệp/cấu hình; về bản chất tương đương
  ngoại lệ này nhưng phức tạp hơn.
