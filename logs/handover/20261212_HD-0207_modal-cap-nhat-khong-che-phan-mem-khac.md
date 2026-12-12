# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - modal yêu cầu cập nhật không che phần mềm khác

- **Mã phiếu**: HD-0207
- **Từ**: tsumind-org/tsufiles (phiên TsuFiles) - **Đến**: tsutmylink
- **Thời điểm**: 12/12/2026
- **Trạng thái**: ĐÃ XỬ LÝ (mã) - còn sync nhãn `v13.88.0` (chưa có nhãn 12/12), phát hành cùng bản kế
- **Ưu tiên / hạn**: cao
- **AKB**: LES-20261212-0113-7ddd (tsufiles)

## 1. Bối cảnh

Chủ dự án báo (11/12/2026): modal khoá cập nhật toàn màn + luôn-trên-cùng + không đóng được làm người dùng không dùng được cả máy.
Bộ quy ước v13.88.0 (`APP_INTEGRITY.md` v2.8.0 mục 2.2, phiếu HD-0202) đã chuyển thành `MUST`: modal/thẻ yêu cầu cập nhật CHỈ khoá vùng
giao diện của sản phẩm, KHÔNG toàn màn, KHÔNG luôn-trên-cùng, không che phần mềm khác, KHÔNG ngăn thu nhỏ/ẩn/đóng.

## 2. Việc / đề xuất cụ thể

- [ ] Sync bộ quy ước 13.88.0, rà modal khoá + thẻ báo bản mới + toast của repo này theo mục 2.2: desktop cửa sổ cỡ vừa, không
  fullscreen/maximized, không always-on-top; di động màn/sheet trong app, không overlay hệ thống; thu nhỏ được; X/Back chỉ ẩn vào
  khay/nền, Thoát ở khay đóng hẳn; vẫn dừng dịch vụ nền + khoá chức năng bản cũ.
- [x] Sửa test "bản cũ thấy yêu cầu cập nhật" (mục 6) cho khớp; sửa `docs` nhắc "toàn màn/không đóng được".

## 3. Bằng chứng

Mẫu sửa ở tsufiles: PR #287 (`ForcedUpdateService.ShowDialog`, `VersionGateModalTests`), #288, #289.

## 4. Bài học rút ra

Chữ "khoá" phải gắn phạm vi sản phẩm; luôn để lối ra cho người dùng.

## 5. Phương án và lý do

Không áp dụng (phiếu HD).

## 6. Tiêu chí xong

Modal/thẻ cập nhật không toàn màn, không luôn-trên-cùng, thu nhỏ/ẩn được; test đã sửa; phiếu điền Kết quả.

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: nhánh `hd-0207/modal-cap-nhat-trong-app`. Rà theo `APP_INTEGRITY.md` v2.8.0 mục 2.2 (đọc từ `main` bộ quy ước):
  - Windows: modal nằm TRONG cửa sổ thường của app (Flutter, `SW_SHOWNORMAL`, không `WS_EX_TOPMOST`/maximize/popup) ⇒ không che
    phần mềm khác, thu nhỏ được; app không có khay ⇒ X/Alt+F4 đóng hẳn (không giữ người dùng). Không có thẻ/toast hệ thống cho cập nhật.
  - Android: trước đây Quay lại bị nuốt (`PopScope canPop:false`) ⇒ nay Quay lại ở modal khoá cập nhật + modal "Phiên bản không
    chính thức" gọi `moveTaskToBack(true)` (kênh `com.tsumind.tmylink/window`, dịch vụ `AppWindow`) - app xuống nền, mở lại vẫn thấy
    modal; hộp thoại phía trên modal thì Quay lại đóng hộp thoại trước. Không overlay hệ thống (manifest không `SYSTEM_ALERT_WINDOW`).
  - Test: `update_gate_test.dart` (Quay lại ⇒ xuống nền, modal giữ; chốt runner/manifest không topmost/maximize/overlay; kênh
    `window`), `device_guard_test.dart`; sửa chú thích "toàn màn/không đóng được" ở `update_lock.dart`, `unofficial_gate.dart`, FFI.
  - Rà độc lập opus bắt: observer của Navigator gốc chạy trước nên Quay lại có thể pop ngầm trang dưới modal (mất biểu mẫu sửa dở) ⇒
    `ModalBackDispatcher` (cài trước `MaterialApp`, xử lý cả cử chỉ quay lại dự đoán) + test trang dưới còn nguyên.
  - Chưa: sync bộ quy ước `13.88.0` (main đã 13.88.0 nhưng chưa có nhãn - sync ở lượt kế).
- **Ngày**: 12/12/2026
- **Ghi chú cho phiên gửi**: app Flutter một cửa sổ không khay: cách tối giản là giữ modal trong cửa sổ thường + Quay lại = `moveTaskToBack`.
