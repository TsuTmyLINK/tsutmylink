# Đối chiếu pháp lý - Tsu Tmy LINK

> Lập 09/12/2026 (P11 M8) theo bộ quy ước `LEGAL_COMPLIANCE.md` v1.0.0 (ngày tra văn bản 28/11/2026, mức nguồn A/B/C ở đó).
> **Không thay tư vấn pháp lý.** Câu chữ trang `privacy`/`terms` chờ chủ dự án duyệt (PLAN O5) trước v1.0.0; điểm "cần xác minh"
> của bộ quy ước giữ nguyên trạng thái, không coi là chắc chắn. Trang công khai: `site/src/pages/privacy.astro`, `terms.astro`.

> Tài liệu này nói về chế độ **Trên máy**. Chế độ Đơn vị (có máy chủ): `docs/phap-ly/CAN-CU-DON-VI.md`.

## 1. Văn bản áp dụng

| Văn bản | Áp dụng cho app | Ghi chú |
| --- | --- | --- |
| Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (V1, hiệu lực 01/01/2026) | Có - gián tiếp | App không gửi dữ liệu về TsuMIND ⇒ TsuMIND không là bên kiểm soát/xử lý dữ liệu trong app. Người dùng/đơn vị nhập dữ liệu người khác (họ tên công dân trong trích yếu) là bên kiểm soát |
| Nghị định 356/2025/NĐ-CP (V2) | Có - gián tiếp | **Thay hoàn toàn NĐ 13/2023** (PLAN P11 ghi NĐ 13 - đã sửa căn cứ). Không dẫn NĐ 13 trong tài liệu mới |
| Luật An ninh mạng 116/2025/QH15 (V6, hiệu lực 01/07/2026) | Có - điều khoản sử dụng | Điều 25 (nghĩa vụ doanh nghiệp cung cấp dịch vụ trên mạng: tài khoản, lưu nhật ký, cung cấp thông tin) **không phát sinh**: không tài khoản, không máy chủ nhận dữ liệu. Điều 7 (hành vi bị cấm): `terms` mục 5 dẫn chung, nội dung chi tiết "cần xác minh" ở bộ quy ước |
| Luật TMĐT 122/2025/QH15 + NĐ 248/2026 (V4, V5) | Không | App miễn phí, không bán, không đặt hàng trực tuyến |
| NĐ 330/2026 (V3, xử phạt) | - | Mức C; không dẫn mức phạt |
| Luật Bảo vệ bí mật nhà nước 2018 | Có - giới hạn phạm vi | App và `terms` mục 2 cấm nhập văn bản mật; nhập tệp loại dòng có dấu hiệu mật (THREAT_MODEL T12) |

## 2. Nghĩa vụ ⇒ bằng chứng

| Nghĩa vụ (LEGAL_COMPLIANCE mục 4) | Áp dụng | Bằng chứng trong repo |
| --- | --- | --- |
| Thông báo xử lý + chính sách DLCN (V1 Đ9, V2 Đ6) | Thông báo minh bạch: app không xử lý DLCN trên máy chủ; liệt kê mọi kết nối mạng | `privacy.astro` (bảng kết nối khớp `network-egress.json`, cổng `check-network-egress.sh`); không có nút đồng ý vì không thu thập |
| Đồng ý không mặc định (V2 Đ6 k3) | Không có thu thập ⇒ không xin đồng ý. Quyền hệ điều hành xin tại chỗ, có giải thích trước | Hộp giải thích trước khi xin thông báo, camera, tường lửa (THREAT_MODEL T20, T23) |
| Quyền chủ thể + thời hạn DSR (V1 Đ4, V2 Đ5) | Với dữ liệu trong app: người dùng tự xem/sửa/xoá/xuất ngay trên máy. Với dữ liệu TsuMIND giữ (không có từ app): chính sách chung `tsumind.com/privacy` | Xuất CSV/XLSX, `.tsubak`, xoá văn bản (bia mộ xoá trắng - T16), gỡ app |
| Trẻ em (V1 Đ24) | Không hướng tới trẻ em | `privacy.astro` mục căn cứ pháp lý |
| Chuyển dữ liệu ra nước ngoài (V1 Đ20, Mẫu 09) | Không: không gửi dữ liệu cá nhân. Yêu cầu bản kê/tải bản cập nhật chỉ kèm tên app/phiên bản/kênh/nền tảng | `crates/tmylink-core` (integrity, update), `docs/security/masvs-l2.md` PRIVACY-2 |
| Hồ sơ đánh giá tác động (V1 Đ21) | Không phát sinh cho app (không xử lý DLCN). Hồ sơ chung của TsuMIND (website, cổng) thuộc repo website chính | - |
| Thông báo vi phạm 72 giờ (V1 Đ23) | TsuMIND không giữ dữ liệu ⇒ sự cố phía máy chủ không làm lộ dữ liệu app. Lỗ hổng trong app: bản sửa + ghi chú phát hành + cổng phiên bản khoá bản lỗi (`APP_INTEGRITY.md` 2.2). Thiết bị bị mất: đơn vị là bên kiểm soát thực hiện | `privacy.astro` mục sự cố, `SECURITY.md`, `site/src/pages/bao-mat.astro` |
| Biện pháp bảo vệ kỹ thuật | Có | SQLCipher, khoá app PIN Argon2id, `.tsubak` mã hoá mặc định, `FLAG_SECURE` mặc định (P11), không telemetry - `docs/THREAT_MODEL.md` |

## 3. Chính sách cửa hàng

| Cửa hàng | Điểm đối chiếu | Trạng thái |
| --- | --- | --- |
| Google Play - Data safety | "Không thu thập, không chia sẻ"; dữ liệu mã hoá khi lưu; người dùng xoá được (gỡ app) | Hồ sơ `docs/store/google-play.md`; nộp ở Phase `⏰ Play Console` (sau 25/12/2026) |
| Google Play - Chính sách quyền riêng tư bắt buộc | URL `https://tmylink.tsumind.com/privacy/` | Có |
| Google Play - `REQUEST_INSTALL_PACKAGES` | Không có ở bản `play` (chỉ `src/github`) | Đạt (ADR-0012) |
| Google Play - ứng dụng chính phủ / mạo danh | App không đại diện cơ quan nhà nước; `terms` mục 3 nói rõ không liên kết | Khai đúng ở mô tả cửa hàng (`google-play.md`) |
| Microsoft Store - 10.5 Privacy | Cần URL chính sách quyền riêng tư khi app truy cập mạng | Có; hồ sơ `docs/certification/microsoft-store.md` (tài khoản chung đã có, chưa nộp) |
| Apple App Store | Không áp dụng - iOS DỪNG (ADR-0009) | - |

## 4. Việc còn mở

- 👤 O5: chủ dự án duyệt câu chữ `privacy`/`terms` (bản 09/12/2026) trước v1.0.0 (P12).
- Điểm "cần xác minh" của bộ quy ước (V3, V6 Điều 7 chi tiết) - theo lịch rà `LEGAL_COMPLIANCE.md` mục 8; khi bộ quy ước nâng mức
  nguồn thì rà lại bảng mục 1.
