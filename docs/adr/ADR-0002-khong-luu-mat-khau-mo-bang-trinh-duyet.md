# ADR-0002 - Không lưu mật khẩu; mở hệ thống bằng trình duyệt của hệ điều hành

- **Trạng thái**: Chấp nhận - 02/12/2026 (chủ dự án uỷ quyền agent chọn phương án an toàn nhất, PLAN Q3)

## 1. Bối cảnh

Cán bộ đăng nhập nhiều hệ thống: VPĐT tỉnh (SSO), Một cửa các Bộ, Hộ tịch điện tử, báo cáo... Chủ dự án muốn ưu tiên
đăng nhập trực tiếp qua trình duyệt/SSO tỉnh/VNeID **nếu làm được mà không phải xin quyền**. Nếu phải phát hành văn bản xin
quyền thì dùng phương án an toàn tuyệt đối.

Các hướng đã xét:

| Hướng | Đánh giá |
| --- | --- |
| Tích hợp SSO tỉnh / VNeID vào app (OIDC client) | Phải đăng ký client với đơn vị vận hành, tức là phải xin quyền. **Loại** ở v1. |
| WebView nhúng trong app + tự điền mật khẩu | Nhiều IdP chặn đăng nhập trong WebView nhúng (chuẩn RFC 8252 khuyên không dùng); app đọc được cookie/mật khẩu nên thành mục tiêu tấn công; dễ vi phạm quy chế ATTT của tỉnh. **Loại**. |
| Két mật khẩu mã hoá trong app | Thêm một kho bí mật cần bảo vệ, nhân rủi ro khi mất máy; trùng chức năng trình quản lý mật khẩu của trình duyệt/hệ điều hành. **Loại**. |
| **Mở bằng trình duyệt của hệ điều hành** | IdP thấy trình duyệt thật nên SSO, VNeID, passkey, chứng thư số đều chạy; mật khẩu do trình duyệt/hệ điều hành quản lý; app không chạm vào phiên đăng nhập. **Chọn**. |

## 2. Quyết định

- App **không bao giờ** lưu, nhận, hiển thị hay truyền mật khẩu, mã OTP, cookie hay token của hệ thống bên ngoài.
- Mở hệ thống: Windows/Linux/macOS dùng trình duyệt mặc định (tuỳ chọn trình duyệt + hồ sơ riêng do người dùng chọn,
  ví dụ hồ sơ "Công vụ" của Edge/Chrome); Android dùng Custom Tabs (Chrome/Edge), iOS dùng `SFSafariViewController`.
- Chỉ mở URL `https://` có trong danh bạ (gói cấu hình đã kiểm chữ ký hoặc mục người dùng tự thêm và đã xác nhận). Chặn
  `javascript:`, `data:`, `file:`, `intent:` và chuyển hướng tới miền ngoài danh sách cho phép của mục đó.
- Giám sát truy cập (PLAN P3/P6) chỉ gửi yêu cầu ẩn danh (không cookie, không thông tin đăng nhập) tới trang công khai.
- Có thể xem lại khi đơn vị vận hành SSO tỉnh/VNeID cấp client chính thức. Lúc đó cần ADR mới, và vẫn dùng trình duyệt
  hệ điều hành + PKCE theo RFC 8252.

## 3. Hệ quả

- Không có lỗ hổng lộ mật khẩu từ app, vì app không có mật khẩu để lộ.
- Trải nghiệm: cán bộ đăng nhập một lần trong trình duyệt, phiên được giữ theo chính sách của từng hệ thống.
- Không cần văn bản xin phép cơ quan vận hành các hệ thống.
