# ADR-0009 - Màn "Đồng bộ thiết bị" tự dựng + quét mã QR bằng camera và Rust thuần (không ML Kit)

- **Trạng thái**: Chấp nhận - 03/12/2026 (P7 mục 2). Không làm yếu bảo mật; chọn phương án ít mạng/ít quyền hơn.
- **Liên quan**: ADR-0008 (đồng bộ TsuLink trên kho mã hoá), bộ quy ước `LOCAL_SYNC.md` (L1-L7, mục 3, 6, 8),
  ADR-0008 bộ quy ước (dữ liệu tuyệt đối ở thiết bị - không SDK bên thứ ba có mạng), THREAT_MODEL T23.

## 1. Bối cảnh

1. `LOCAL_SYNC.md` mục 8 muốn màn "Đồng bộ thiết bị" dùng chung trong `tsumind_ui`, nhưng `tsumind_ui` v0.12.0 chưa có
   màn đó (ADR-0008 mục 4 đã lường trước). App phải tự dựng theo `LOCAL_SYNC.md`.
2. Ghép đôi mặc định là mã QR: máy tính hiện mã, điện thoại quét. Gói quét phổ biến `mobile_scanner` dùng Google ML Kit
   trên Android - SDK gửi số liệu sử dụng về Google (và bản "unbundled" tải mô hình qua Play Services). Trái nguyên tắc
   chỉ dùng mạng E1-E5, không SDK bên thứ ba có mạng.

## 2. Quyết định

1. **Màn tự dựng** `features/sync/` theo `LOCAL_SYNC.md`: lời nói rõ "dữ liệu đi thẳng giữa hai thiết bị trong cùng mạng,
   không qua internet"; mã QR (hạn 120 giây, tạo lại được) + địa chỉ `IP:cổng`; so mã số 6 chữ số (máy không camera);
   danh sách máy đã ghép đôi (đang ở gần / lần đồng bộ cuối / gỡ); đồng bộ do người dùng BẤM trên một máy, máy kia
   (cũng mở màn) tự phục vụ - tránh hai máy cùng khởi phiên chờ khoá nhau. Khi `tsumind_ui` có màn chung thì chuyển sang.
2. **L4 tất định**: cổng đồng bộ, cổng ghép đôi, khám phá và khoá multicast Android chỉ sống khi màn mở; rời màn, khoá
   app hoặc 10 phút không ai nối ⇒ huỷ vòng chờ, đợi thoát rồi `dispose` đối tượng Rust (không chờ bộ gom rác).
3. **Quét QR = `camera` + `rqrr`**: chỉ Android; lấy kênh Y của khung YUV420 trong bộ nhớ (~4 khung/giây), giải mã bằng
   crate Rust thuần `rqrr` (`default-features = false`, không kéo `image`), chỉ nhận chuỗi `tsulink:`. Không ghi âm
   (`enableAudio: false`, manifest gỡ `RECORD_AUDIO`, `WRITE_EXTERNAL_STORAGE`), không lưu ảnh; `camera.any` không bắt buộc.
   Vẽ QR bằng `qrcode` (Rust, không tính năng ảnh) + `CustomPainter` - không thêm gói vẽ QR.
4. **Giải thích trước khi xin**: Windows - hộp thoại trước lần đầu mở cổng (tường lửa: chỉ chọn "Mạng riêng"); Android -
   hộp thoại trước lần đầu mở camera. `CHANGE_WIFI_MULTICAST_STATE` là quyền thường (không hỏi).
5. Danh tính thiết bị (chứng thư + khoá P-256) trong kho bí mật hệ điều hành (`tmylink.link_cert.v1`, `tmylink.link_key.v1`).

## 3. Phương án đã cân nhắc

| Phương án | Ưu | Nhược |
| --- | --- | --- |
| `mobile_scanner` (ML Kit) | Ít mã, quét nhanh | SDK có mạng (số liệu sử dụng) - trái ADR-0008 bộ quy ước (loại) |
| `flutter_zxing` (C++ ZXing qua FFI) | Không mạng | Thêm mã C++ đọc dữ liệu không tin cậy - trái quy tắc mã mới an toàn bộ nhớ |
| **`camera` + `rqrr` Rust (chọn)** | Không mạng, an toàn bộ nhớ, dùng lại cầu sẵn có | Tự xử lý khung hình; tốc độ đủ cho mã QR trên màn hình |
| Chỉ so mã số, không quét | Không quyền camera | Trái "QR mặc định" của `LOCAL_SYNC.md` mục 3 |

## 4. Hệ quả

- Phụ thuộc mới: Dart `camera` (CameraX, không mạng); Rust `qrcode`, `rqrr` (MIT/Apache-2.0, `cargo deny` đạt).
- Máy tính không quét QR (thường không camera sau): máy tính ↔ máy tính dùng so mã số.
- Test: `tmylink-ffi/tests/link_api.rs` (ghép QR, so mã số khớp/không khớp, đồng bộ hai chiều, gỡ thiết bị, huỷ),
  test đơn vị mã hoá/quét QR (Rust + Dart qua cầu), bản dịch mọi mã lỗi `link.*`.
