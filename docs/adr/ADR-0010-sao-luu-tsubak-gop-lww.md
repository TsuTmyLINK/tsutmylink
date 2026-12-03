# ADR-0010 - Sao lưu `.tsubak`: xuất mọi bản ghi đồng bộ, khôi phục bằng gộp LWW

- **Trạng thái**: Chấp nhận - 03/12/2026 (P7 mục 3). Không làm yếu bảo mật: mã hoá mặc định BẬT, dùng nguyên bộ mật mã
  `TS 01` của `tsulink::tsubak` (không tự viết mật mã).
- **Liên quan**: ADR-0004 (LWW theo HLC, mục 4.7 mã nút khi khôi phục), ADR-0006 (khoá CSDL không xuất được, mất kho
  khoá ⇒ khôi phục bằng `.tsubak`/đồng bộ), ADR-0008 (TsuLink trên kho mã hoá), bộ quy ước `LOCAL_SYNC.md` mục 9,
  THREAT_MODEL T5, T13, T24.

## 1. Bối cảnh

1. Khoá CSDL nằm trong kho khoá hệ điều hành và không xuất được (ADR-0006): cài lại máy/đổi máy mà không có thiết bị đã
   ghép đôi thì mất dữ liệu. `LOCAL_SYNC.md` mục 9 yêu cầu xuất dữ liệu định dạng mở trong MỘT tệp `.tsubak` do người
   dùng chọn nơi lưu, mã hoá mặc định bật cho dữ liệu D2+ (sổ văn bản là D2).
2. Chép nguyên tệp SQLCipher thì kèm khoá máy cũ và mã nút cũ (ADR-0004 mục 4.7: hai máy cùng mã nút có thể cấp trùng
   HLC ⇒ LWW sai), lại không phải định dạng mở.

## 2. Quyết định

1. **Nội dung** (`tmylink-link::backup`): `data/<bảng>.json` = mảng `Change` (đủ cột, có HLC, gồm bia mộ) của 7 bảng
   nội dung + `data/audit_log.json` = nhật ký thao tác. Đúng khuôn đã đi qua đồng bộ ⇒ không có định dạng thứ hai cần
   giữ. Bảng riêng thiết bị (`packs` - khoá ghim gói, `monitor_checks`, `meta`, `sync_*`) KHÔNG vào bản sao lưu, giống
   đồng bộ: gói đơn vị cài lại trên máy mới (ghim khoá lại có chủ đích), lịch sử giám sát là dữ liệu tạm.
2. **Đóng gói/mã hoá**: `tsulink::tsubak::export` (zip + bản kê SHA-256 từng tệp; có mật khẩu ⇒ `TS 01` XChaCha20-
   Poly1305 secretstream, Argon2id 64 MiB/3 lượt, NFKC, mật khẩu ≥ 10 ký tự). Giao diện: công tắc mã hoá BẬT sẵn, tắt
   phải chủ động và thấy cảnh báo; mật khẩu nhập hai lần; app KHÔNG lưu mật khẩu (quên = mất bản sao lưu, không cửa hậu).
3. **Khôi phục = gộp LWW**, không thay thế kho: `Store::restore` kiểm toàn bộ (cùng đường kiểm của `apply_changes`:
   HLC, mã, kiểu/enum/ngày/URL, lệch đồng hồ > 1 giờ) rồi ghi trong MỘT giao dịch, không giới hạn 5.000 của lô đồng bộ.
   Bản trên máy mới hơn được giữ, bia mộ không sống lại, lặp lại không tạo bản sao; một mục hỏng ⇒ không ghi gì. Kho
   giữ mã nút của chính nó ⇒ giải quyết ADR-0004 mục 4.7. Bản ghi được ghi lại đi vào `sync_log` qua trigger ⇒ thiết bị
   đã ghép đôi nhận ở lần đồng bộ kế. Không có chế độ "thay thế toàn bộ" ở v1 (xoá dữ liệu mới hơn trên máy là thao tác
   nguy hiểm, chưa có nhu cầu).
4. **Phiên bản**: khác `schema_version` ⇒ từ chối (`backup.schema_newer` / `backup.schema_older`), như luật L5 của đồng
   bộ. Khi nâng lược đồ: thêm bộ chuyển đổi cho bản sao lưu cũ trong cùng PR (mục kiểm của PR nâng lược đồ). Test
   `hat_giong_fuzz_hop_le` gãy khi lược đồ đổi - nhắc việc này.
5. **Đi qua cầu**: Dart nhận/gửi byte, lưu/mở qua hộp thoại hệ điều hành (Android `ACTION_CREATE_DOCUMENT` sẵn có, không
   quyền bộ nhớ). Trần nhận 256 MiB (kiểm trước khi đọc tệp). Giải mã + kiểm khuôn trước khi khoá kho (Argon2id vài giây
   không chặn màn khác). Mật khẩu `Zeroizing` phía Rust. Mã lỗi ổn định `backup.*`, chi tiết không kèm nội dung.
6. **Kiểm thử**: `crates/tmylink-link/tests/backup.rs` (khứ hồi đủ bảng, bản rõ không lộ trong tệp mã hoá, sai/thiếu
   mật khẩu, LWW + bia mộ, lặp lại, khác lược đồ, sai app, tệp lạ/thiếu bảng/sai bảng/JSON hỏng, một bản ghi hỏng ⇒ kho
   không đổi, sửa từng byte không bao giờ đổi dữ liệu im lặng); cầu Rust (`api/backup.rs`) + Dart thật
   (`rust_bridge_test.dart`) + luồng giao diện (`backup_test.dart`); fuzz `backup_parse` (nhánh không mã hoá; nhánh mã
   hoá đã fuzz ở tsulink). `[profile.dev.package.dryoc] opt-level = 3` để Argon2id trong test không mất ~6 giây/lần.

## 3. Hệ quả

- Người dùng có đường khôi phục khi mất kho khoá mà không cần máy chủ (đúng ADR-0008 bộ quy ước).
- Tệp `.tsubak` KHÔNG mã hoá (người dùng tự tắt) là bản rõ toàn bộ sổ văn bản - ghi ở THREAT_MODEL T24 + rủi ro tồn đọng.
- Bản giải mã nằm trong bộ nhớ tiến trình trong lúc khôi phục (không ghi ra đĩa); `Vec` nội dung chưa xoá về 0 - cùng
  mức rủi ro với trang đã giải mã của SQLCipher (THREAT_MODEL mục 4).
