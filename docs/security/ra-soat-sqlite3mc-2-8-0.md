# PHIẾU RÀ SOÁT BẢO MẬT - Nâng động cơ kho mã hoá SQLite3MC 2.7.1 → 2.8.0

> Bắt buộc vì đụng dữ liệu D3 (kho văn bản/danh bạ mã hoá trên máy, THREAT_MODEL T1, ADR-0004 mục 2). Mẫu:
> `.standards/docs/templates/SECURITY_REVIEW.md`. Nguồn việc: PR Dependabot #134 (chỉ đổi `fuzz/Cargo.lock` + dòng ghim - KHÔNG đủ,
> xem mục 3 dòng `aes256gcm`).

- **PR / nhánh**: `deps/sqlite3mc-2-8-0` (thay #134)
- **Người thực hiện**: agent-tsutmylink - **Người rà soát**: subagent opus rà độc lập (làn C, ADR-0024)
- **Ngày**: 22/12/2026

## 1. Thay đổi này đụng vào đâu

- [x] Xử lý dữ liệu cá nhân (D2) hoặc bí mật (D3)

`sqlite3mc-src` `=207.1.0` → `=208.0.0` (SQLite3MC 2.7.1 → 2.8.0, SQLite vẫn 3.54.1) trong bản vá `third_party/libsqlite3-sys`
(+ `Cargo.lock`, `fuzz/Cargo.lock`, miễn trừ `cargo vet`). Thêm cờ `-DHAVE_CIPHER_AES256GCM=0`. Bindings FFI giữ SQLite 3.54.1
(TMYLINK.md điểm 4). Mã `tmylink-core` không đổi; thêm test.

## 2. Phân loại dữ liệu

| Dữ liệu chạm tới | Mức | Đã mã hoá khi truyền | Đã mã hoá khi lưu | Thời hạn lưu |
| --- | --- | --- | --- | --- |
| Tệp kho `.tmydb` (+ WAL): văn bản, danh bạ, nhật ký đồng bộ, chỉ mục FTS | D3 | Không truyền | Có - SQLCipher v4 (AES-256-CBC + HMAC-SHA512 từng trang) | Tới khi người dùng xoá |

## 3. Đối chiếu changelog 2.8.0 (10/12/2026) với bản dựng và cách mở kho (`store.rs`)

| Điểm của SQLite3MC 2.8.0 | Kho tmylink | Ảnh hưởng |
| --- | --- | --- |
| **Thêm lược đồ `aes256gcm`, `HAVE_CIPHER_AES256GCM` mặc định 1** (so danh sách `#ifndef ... #define ... 1` của hai amalgamation: đây là mục mặc định-bật mới duy nhất) | Bản vá tắt từng lược đồ ⇒ thiếu cờ thì lược đồ mới được biên dịch vào | **Đã xử lý**: thêm `-DHAVE_CIPHER_AES256GCM=0`; test `only_sqlcipher_scheme_is_compiled_in` (thử ngược: bỏ cờ ⇒ test đỏ `aes256gcm: chọn được`) |
| GHSA-r3rv-3mw2-rv5c: ký hiệu ChaCha20/Poly1305 trùng libsodium (2.6.0-2.7.1) | Không liên kết libsodium (chỉ aws-lc-sys, ring - tiền tố khác) | Không áp dụng trực tiếp; 2.8.0 đặt internal linkage - có lợi |
| Kiểm kích thước vùng dự trữ (offset 20) cho sqlcipher khi byte 20 không mã hoá | `legacy=4`, `plaintext_header_size` = 0 ⇒ byte 20 được mã hoá | Không áp dụng |
| Đổi cú pháp khoá `raw:` | Dùng `x'<64 hex>'` của SQLCipher: đọc nguồn 2.8.0 `sqlite3mcExtractRawKey` - nhánh `x'...'` độ dài `keyLength*2+3` vẫn là khoá thô, bỏ KDF | Không ảnh hưởng |
| `hexkey` sai ⇒ kết nối bị đánh dấu không dùng được (trước: dùng được mà không mã hoá) | Không dùng `hexkey`; `Store::open` vẫn tự kiểm `PRAGMA cipher` | Có lợi |
| `fileio` không còn bật mặc định | Bản vá không dùng | Có lợi (bề mặt nhỏ hơn) |
| SQLCipher 5 (beta) | `SQLITE3MC_ENABLE_SQLCIPHER5` mặc định 0, không bật | Không áp dụng |
| `SQLITE3MC_USE_OS_RNG` (mới, mặc định 0) | Giữ mặc định (CSPRNG nội bộ gieo từ OS như 2.7.1) | Không đổi |
| Header 16 byte 0 / salt 0, kiểm salt trang 1 ChaCha20 | Lược đồ SQLCipher, salt ngẫu nhiên | Không áp dụng |
| Sửa: shared cache ATTACH không kiểm khoá, hot journal replay trước kiểm khoá, WAL page size legacy | Áp dụng chung | Có lợi |

## 4. Ca tấn công / sự cố đã cân nhắc

1. **Bản mới đọc sai/không đọc được kho do bản cũ ghi.**
   - **Test**: `tests/sqlite3mc_compat.rs` thêm tệp mẫu `kho-sqlite3mc-2.7.1.tmydb` sinh bằng 2.7.1 TRƯỚC khi nâng (khoá GIẢ
     `[0x42; 32]`, 200 văn bản; SHA-256 `09ee08748d96f8d9e22996eba107e1f5446476f01c63ebcbe8184513214e6a10`, 565 248 byte), giữ tệp
     2.6.1. Xanh trên 2.7.1 và 2.8.0.
2. **Bản mới lệch định dạng SQLCipher chuẩn.** `scripts/kiem-cheo-sqlcipher.py` (SQLCipher 4.12.0 community, Zetetic) mở kho do
   2.8.0 ghi: ĐẠT (35 bảng, `cipher_integrity_check` sạch, sai khoá bị từ chối).
3. **Lược đồ mã hoá yếu/khác bị biên dịch vào và chọn được qua `PRAGMA cipher`** (ca Dependabot #134 nếu gộp nguyên): chặn bằng cờ
   + test mục 3.

## 5. Kiểm tra bắt buộc

- [x] `cargo test --workspace --locked` 323 đạt; `cargo clippy -D warnings`, `cargo fmt --check` sạch; fuzz `cargo check` đạt.
- [x] `cargo deny check` sạch; `cargo vet --locked` đạt.
- [x] Không bí mật trong mã/test (khoá GIẢ công khai).
- [x] Không thêm phụ thuộc mới.

## 6. Rủi ro còn lại

- Ca `-wal` chưa checkpoint do bản cũ ghi vẫn chưa có tệp mẫu (như 2.7.1); 2.8.0 không đổi định dạng khung WAL thường ⇒ thấp.
- Chưa thử trên Android/Windows thật: CI dựng + cài thật Windows.

## 7. Kết luận của người rà soát

- [ ] Đạt - được merge
- [ ] Đạt có điều kiện
- [ ] Không đạt - lý do:
