# PHIẾU - NB1R: dữ liệu tuyệt đối ở thiết bị - kiểm kê đường mạng, gỡ tài khoản/báo lỗi mạng, khai `network-egress.json`

- **Mã phiếu**: 20261202-NB1R - **Từ**: phiên điều phối `tsudev-standards` - **Đến**: phiên của repo `tsutmylink`
- **Trạng thái**: ĐÓNG 09/12/2026 (agent-tsutmylink) - **Mức**: CAO - **Chuẩn**: bộ quy ước `v12.0.0`, `docs/adr/0008-du-lieu-tuyet-doi-o-thiet-bi.md`,
  `PRODUCT_POLICY.md` v5.0.0 mục 7, `APP_INTEGRITY.md` v2.0.0, `SECURITY_BASELINE.md` 12.8
- **Hạn**: trước bản phát hành kế tiếp của repo (cổng `check-standards.sh` 5f đang LƯU Ý, sẽ TRƯỢT khi có `network-egress.json`)

## 1. Quyết định chủ dự án (02/12/2026, D-NB1)

"Tuyệt đối - chỉ kiểm phiên bản": KHÔNG có đường đưa dữ liệu/tài nguyên người dùng lên internet. Mạng chỉ dùng: E1 GET bản kê phiên bản
có chữ ký, E2 tải gói đã ký, E3 cơ chế cửa hàng, E4 mạng nội bộ (`LOCAL_SYNC.md`), E5 ngoại lệ chức năng chính có ADR repo + chủ dự án
duyệt. Bỏ tài khoản/đăng nhập, telemetry, báo lỗi qua mạng (thay bằng "Xuất báo lỗi ra tệp"), chứng thực gửi máy chủ, SDK bên thứ ba có
mạng, phông/CDN tải lúc chạy, cấu hình từ xa. Pro: cửa hàng hoặc mã kích hoạt ngoại tuyến `.tsulic`.

## 2. Đo trên máy (02/12/2026, cổng egress với tệp khai tạm chỉ có `tsumind.com`/`github.com`)

38 vị trí - `a.vn` ×3, `motcuabxd.moc.gov.vn` ×3, `x` ×2, `motcua.moj.gov.vn` ×2, `hotichdientu.moj.gov.vn` ×2, `motcua.moh.gov.vn` ×2, `dvcbtxh.moh.gov.vn` ×2, `nguoikhuyettat.moh.gov.vn` ×2

Số đo là điểm khởi đầu: có thể gồm liên kết tài liệu, không gian tên định dạng tệp (khai `neutral_hosts`), công cụ dựng (khai
`scan_exclude` + lý do). Mỗi vị trí còn lại là một đường mạng phải gỡ hoặc khai đúng E1-E5.

## 3. Việc phải làm

- [x] Kiểm kê (ghi bảng vào mục Kết quả): mọi đường mạng (URL, client HTTP/WebSocket, SDK), tài khoản/đăng nhập, báo lỗi/telemetry,
  chứng thực app, phông/CDN, vị trí dữ liệu, `allowBackup`, quyền mạng Android.
- [x] Lập Phase gỡ trong `docs/PLAN.md` (bản phát hành kế tiếp); sản phẩm đã có tài khoản trên máy chủ ⇒ thông báo trước + cho xuất + xoá
  theo Luật 91/2025/QH15, ghi nhật ký xoá (ADR-0008 mục 3); người đã mua Pro theo tài khoản ⇒ báo chủ dự án cấp `.tsulic`.
- [x] Chép `.standards/templates/network-egress.json` ra gốc repo, khai đúng; `.standards/scripts/check-network-egress.sh` đạt.
- [ ] Test chế độ máy bay (đủ tính năng trừ kiểm cập nhật) + đo proxy trước phát hành: 0 yêu cầu ngoài E1-E5.
- [x] Cần internet cho chức năng chính ⇒ ADR repo theo khuôn E5 (ADR-0008 mục 2.3) + chủ dự án duyệt, khai `exceptions`.
- [x] `/privacy`: "không thu thập, không gửi dữ liệu người dùng; mạng chỉ để kiểm phiên bản/tải cập nhật".
- [x] Điền mục Kết quả, nhắn phiên điều phối.

## Kết quả (phiên repo điền)

Kiểm kê 02/12/2026 (agent-tsutmylink, nhánh `phase-p6/bang-dieu-khien`):

| Hạng mục | Hiện trạng | Xử lý |
| --- | --- | --- |
| Client HTTP | Chỉ `reqwest` trong `tmylink-core` (tính năng `monitor`) - giám sát truy cập | E5: ADR-0007 (CHỜ DUYỆT), khai `exceptions` HEAD `user-provided` |
| Kiểm/tải cập nhật | Chưa có (P8/P9) | E1/E2 khai sẵn `update_hosts` |
| Đồng bộ TsuLink | Chưa có (P7) | E4, `local_network: true` (phiên điều phối đồng ý) |
| Tài khoản/đăng nhập, telemetry, báo lỗi qua mạng, SDK có mạng | Không có (`pubspec.yaml`: chỉ plugin cục bộ; `file_saver` đã tránh vì kéo `INTERNET`) | - |
| Phông/CDN lúc chạy | Không (phông đóng gói trong `tsumind_ui`) | - |
| Android | `allowBackup="false"` + `data_extraction_rules` loại trừ mọi miền; quyền: `USE_BIOMETRIC`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`; KHÔNG có `INTERNET` | Thêm `INTERNET` chỉ khi thi hành ADR-0007 / E1 |
| Chứng thực app | Không; P9 bỏ "Play Integrity" khỏi PLAN | - |
| Vị trí dữ liệu | Thư mục hỗ trợ ứng dụng (`path_provider`), CSDL mã hoá | Kiểm OneDrive KFM ở P8 |

- `network-egress.json` ở gốc repo; `check-network-egress.sh` (bộ quy ước v12.0.0) **ĐẠT**. `scan_exclude` có lý do: `legacy/*` (trang
  tĩnh cũ, liên kết người dùng tự bấm, ADR-0003); `apps/tmylink/rust_builder/cargokit/build_tool/*` (công cụ dựng, không vào app);
  `crates/*/tests.rs`, `crates/*/tests/*` (test Rust - cổng chưa nhận diện tên `tests.rs`, đã báo phiên điều phối). Test nội tuyến của
  `model.rs` tách ra `model/tests.rs`.
- Còn mở: ADR-0007 chờ chủ dự án duyệt; test chế độ máy bay + đo proxy (P12); `/privacy` (P10).

### Kết quả đóng phiếu (09/12/2026, agent-tsutmylink)

- Kiểm kê: không tài khoản, không telemetry/báo lỗi qua mạng, không SDK bên thứ ba có mạng; mạng chỉ E1 (bản kê `tsumind.com`), E2
  (gói ký trên GitHub Releases), E3 (Play/Microsoft Store), E4 (TsuLink nội bộ), E5 (giám sát HEAD - ADR-0007).
- `network-egress.json` ở gốc repo, `check-network-egress.sh` ĐẠT (kiểm lại 09/12); trang `privacy` liệt kê đúng các kết nối.
- Mục "test chế độ máy bay + đo proxy" chuyển sang P12 (nghiệm thu trên Windows + Android thật) - ghi vào checklist P12 của PLAN.
