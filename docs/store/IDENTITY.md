# Sổ định danh - Tmy LINK

> Một nguồn cho mọi biểu mẫu cửa hàng/kênh (`STORE_SUBMISSION.md` mục 1.1 bộ quy ước). Hồ sơ `docs/certification/*.md` và
> `docs/store/*.md` CHỈ lấy giá trị từ đây; mã (`packaging/package.json`, `AppxManifest.xml.in`, Gradle) phải khớp. Lệch ⇒ sửa nguồn
> rồi mới điền. Lập 04/12/2026 (P8 M7). Giá trị đánh dấu **TẠM** chưa được nộp ở đâu, còn đổi được.

| Khoá | Giá trị | Nguồn trong mã | Trạng thái |
| --- | --- | --- | --- |
| Tên hiển thị vi / en | `Tmy LINK` / `Tmy LINK` (8 ký tự; đổi 26/12/2026, ADR-0027) | `packaging/package.json` `msix.displayName`, NSIS `PRODUCT` | chốt (website P10) |
| Mô tả ngắn vi (≤ 80) | `Danh bạ, sổ văn bản, nhắc việc cho đơn vị - mã hoá, chỉ trên thiết bị` (69) | - | đề xuất |
| Mô tả ngắn en (≤ 80) | bỏ - sản phẩm chỉ tiếng Việt (ADR-0021) | - | bỏ 05/12 |
| Mô tả một dòng (winget/Scoop, ≤ 256) | `packaging/package.json` `description.vi` / `.en` | `packaging/package.json` | chốt |
| Nhà phát hành hiển thị | `TsuMIND` | `publisher`, FileVersion `CompanyName` | chốt |
| winget `PackageIdentifier` | `tsumind.TmyLINK` | `packaging/package.json` `winget` | **chốt - chủ dự án duyệt 04/12/2026** (đã vào winget-pkgs thì KHÔNG BAO GIỜ đổi, `PACKAGING.md` 2.2) |
| Scoop tên gói | `tsutmylink` (thương hiệu riêng, `PACKAGING.md` 2.1) | `packaging/package.json` `name` | chốt - chủ dự án duyệt 04/12/2026 |
| NSIS ProductCode (khoá gỡ cài HKCU) | `TsuTmyLINK` | `packaging/windows/tmylink.nsi` `UNINST_KEY` | chốt (đổi = winget mất dấu bản đã cài) |
| MSIX Identity Name / Publisher | `TsuMIND.TsuTmyLINK` / `CN=73A4CFD0-5AA5-4866-B790-5964A41C0691` | `packaging/package.json` `msix` | Publisher **chốt** (tài khoản chung, KN-0074); Identity Name chờ Partner Center cấp lúc giữ tên (C4) |
| Android `applicationId` | `com.tsumind.tmylink` (D-18) | `android/app/build.gradle.kts` | chốt khi tạo app trên Play (đổi = app mới) |
| Mã Microsoft Store (productid) | chưa có - app chưa lên Store | `apps/tmylink/lib/src/services/link_policy.dart` `msStoreProductId` (danh sách trắng lối ra, HD-0106) | 👤 có mã từ Partner Center ⇒ ghim vào hằng này, nếu không nút Cập nhật ngay kênh `msstore` trượt danh sách trắng |
| Trang chủ | `https://tmylink.tsumind.com/` | `homepage` | chốt |
| Chính sách quyền riêng tư | `https://tmylink.tsumind.com/privacy/` | `site/src/pages/privacy.astro` | chốt |
| Điều khoản | `https://tmylink.tsumind.com/terms/` | `site/src/pages/terms.astro` | chốt |
| Hỗ trợ | `https://github.com/TsuTmyLINK/tsutmylink/issues`; bảo mật: `security@tsumind.com` (`SECURITY.md`) | `SECURITY.md` | chốt |
| Giấy phép | `LicenseRef-TsuMIND-Proprietary` (winget/Scoop hiện "Proprietary"), tệp `LICENSE` | `packaging/package.json` `license` | chốt - chủ dự án chọn độc quyền 04/12/2026 (không OSI ⇒ C6 SignPath `không áp dụng`) |
| Danh mục cửa hàng | Năng suất (Productivity) | - | đề xuất |
| Xếp hạng nội dung (IARC) | Không bạo lực, không nội dung người lớn, không mua trong app, không chia sẻ vị trí; người dùng KHÔNG tương tác với nhau qua app ⇒ dự kiến 3+/Mọi lứa tuổi | hành vi app | đề xuất - 👤 trả lời bảng IARC |
| Tờ khai dữ liệu | Không thu thập, không chia sẻ dữ liệu; không tài khoản; mạng chỉ theo `network-egress.json` (bản kê phiên bản E1, đồng bộ LAN E4, giám sát HEAD do người dùng bật - ADR-0007) | `network-egress.json`, `docs/THREAT_MODEL.md` | chốt theo mã P8 |
| Tính năng AI tạo sinh | Không có | mã app | chốt |
| Thanh toán | Miễn phí, không mua trong app; không nhận tiền dưới mọi hình thức (ADR-0047 của bộ quy ước) | - | chốt |
