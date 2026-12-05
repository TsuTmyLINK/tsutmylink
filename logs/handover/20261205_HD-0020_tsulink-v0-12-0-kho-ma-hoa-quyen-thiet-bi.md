# PHIẾU HD-0020 - tsulink `v0.12.0`: kho mã hoá trên đĩa, quyền theo thiết bị, chịu panic

- **Mã phiếu**: HD-0020 (`HD` hợp đồng dùng chung) - **Từ**: tsulink - **Đến**: tsutmylink
- **Thời điểm**: 05/12/2026 - **Trạng thái**: ĐÃ XỬ LÝ (06/12/2026) - **Ưu tiên**: trung bình (bảo mật D2 ở `data_dir`)

## 1. Bối cảnh

tsulink phát hành `v0.12.0` (commit `808c630`, thẻ có chú thích, Release
https://github.com/tsumind-org/tsulink/releases/tag/v0.12.0) - Phase N1a-N1c phiếu DP-0007. tsutmylink đang ghim `v0.10.0`.
Phiếu HD1R (03/12) ghi: `devices.json`, `docs/*.automerge`, `blobs/` VẪN rõ trong `data_dir` - bản này vá được chỗ đó.

## 2. Việc cho tsutmylink

- [ ] Nâng ghim lên `tag = "v0.12.0"` (`Cargo.lock` `#808c630`).
- [ ] Nên chuyển `Node::open_with_store` ⇒ `Node::open_with_store_encrypted(cfg, store, &storage_key, cert_der, key_pkcs8_der)` (`StorageKey`):
  khoá kho 32 byte lấy từ kho khoá hệ điều hành (KHÔNG lưu cạnh dữ liệu). Danh sách thiết bị, tài liệu Automerge, tệp được mã hoá có
  xác thực (XChaCha20-Poly1305, ADR-0007); `RowStore` của app (SQLCipher) giữ nguyên. Thư mục rõ cũ tự chuyển khi mở bằng khoá, không
  mất dữ liệu, tắt giữa chừng thì lần sau làm tiếp. Sai khoá ⇒ mã lỗi 24; mở kho đã mã hoá mà không khoá ⇒ 25.
- [ ] Ở kho mã hoá `file_path` luôn trả rỗng ⇒ đọc tệp qua `file_has` + `file_export`.
- [ ] (Tuỳ nhu cầu) Quyền theo thiết bị (ADR-0008): `Node::set_device_access` - đọc/ghi (mặc định, cả thiết bị cũ), chỉ đọc, giới hạn
  theo bảng + mã tài liệu; máy NHẬN tự kiểm theo vân tay mTLS, không đổi giao thức. Thay đổi API Rust: `SyncData` thêm trường `access`
  (khởi tạo theo trường ⇒ phải thêm).
- [ ] Mã lỗi mới 23 (lỗi nội bộ, panic đã chặn - bản phát hành không còn sập app), 24, 25: ánh xạ ở lớp FFI nếu có bảng mã.

## 3. Bằng chứng

- tsulink PR #43 (N1a), #44 (N1b), #45 (N1c), #46 (phát hành); `CHANGELOG.md` mục `[0.12.0]`; ADR-0007, ADR-0008, `THREAT_MODEL.md`.
- Fuzz dài 6 đích × 1800 giây sạch (~346 triệu lượt); CI 13/13 xanh.

## 4. Bài học rút ra

- Khoá kho do app cấp (từ kho khoá hệ điều hành), thư viện không tự sinh/lưu - giữ ranh giới "thư viện không biết nền tảng".

## 7. Kết quả (phiên nhận điền)

- 06/12/2026, nhánh `hd-0020/tsulink-0-12-kho-ma-hoa`: ghim `v0.12.0` (`Cargo.lock` `#808c630`); `open_node` ⇒
  `Node::open_with_store_encrypted`, khoá kho 32 byte sinh qua `link_generate_storage_key`, Dart lưu ở kho bí mật HĐH
  (`tmylink.link_storage_key.v1`), xoá khỏi bộ nhớ sau khi mở. Mã 23/24/25 ⇒ `link.internal`/`link.storage_key`/
  `link.storage_key_required` (+ thông điệp "ghép đôi lại"). App không dùng `file_path`. Quyền theo thiết bị: chưa dùng.
- Bắt được thêm: tsulink 0.11 đổi `tsubak::*` trả `tsubak::Error` ⇒ thêm `From<tsubak::Error> for BackupError` (giữ mã cũ).
- Test: ghép đôi bằng `Node` rõ kiểu cũ rồi mở lại bằng khoá ⇒ danh sách thiết bị chuyển sang kho mã hoá, đồng bộ hai chiều
  được, không tệp nào trong `data_dir` còn vân tay/tên máy rõ; sai khoá ⇒ 24; mở không khoá ⇒ 25. ADR-0008 mục 6. 
