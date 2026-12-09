# PHIẾU RÀ SOÁT BẢO MẬT - Nâng động cơ kho mã hoá SQLite3MC 2.6.1 → 2.7.1

> Bắt buộc vì đụng dữ liệu D3 (kho văn bản/danh bạ mã hoá trên máy, THREAT_MODEL T1, ADR-0004 mục 2). Mẫu:
> `.standards/docs/templates/SECURITY_REVIEW.md`. Nguồn việc: phiếu KN-0047 (tsuscan).

- **PR / nhánh**: `kn-0047/sqlite3mc-2-7-1`
- **Người thực hiện**: agent-tsutmylink - **Người rà soát**: subagent opus rà độc lập (làn C, ADR-0024)
- **Ngày**: 09/12/2026

## 1. Thay đổi này đụng vào đâu

- [x] Xử lý dữ liệu cá nhân (D2) hoặc bí mật (D3)

Chỉ đổi `sqlite3mc-src` `=206.1.0` → `=207.1.0` (SQLite3MC 2.6.1 → 2.7.1, SQLite 3.54.0 → 3.54.1) trong bản vá
`third_party/libsqlite3-sys`. Cờ biên dịch (`CODEC_TYPE_SQLCIPHER`, chỉ bật lược đồ SQLCipher, tắt ChaCha20/AES-CBC/RC4/Ascon/AEGIS,
`SQLITE_TEMP_STORE=3`, `SECURE_DELETE`, `DQS=0`, tắt nạp extension) và mã `tmylink-core` không đổi. Miễn trừ `cargo vet` chuyển
sang bản 207.1.0 (như bản trước).

## 2. Phân loại dữ liệu

| Dữ liệu chạm tới | Mức | Đã mã hoá khi truyền | Đã mã hoá khi lưu | Thời hạn lưu |
| --- | --- | --- | --- | --- |
| Tệp kho `.tmydb` (+ WAL): văn bản, danh bạ, nhật ký đồng bộ, chỉ mục FTS | D3 | Không truyền (đồng bộ đi qua TsuLink, ADR-0008) | Có - SQLCipher v4 (AES-256-CBC + HMAC-SHA512 từng trang) | Tới khi người dùng xoá |

## 3. Đối chiếu changelog 2.7.0/2.7.1 với cách mở kho (`store.rs`)

| Điểm của SQLite3MC | Kho tmylink | Ảnh hưởng |
| --- | --- | --- |
| Tràn bộ đếm ChaCha20 (lý do của KN-0047) | `HAVE_CIPHER_CHACHA20=0`, lược đồ SQLCipher (AES-CBC) | **Không áp dụng** |
| SQLCipher legacy phải đặt `legacy` khác 0 | Luôn `PRAGMA cipher='sqlcipher'; PRAGMA legacy=4;` trước khoá | Không ảnh hưởng (đặt tường minh) |
| `aes256cbc` tuân theo `kdf_iter` | Lược đồ `aes256cbc` bị tắt | Không áp dụng |
| Gỡ WAL legacy (`mc_legacy_wal`) | WAL thường, không bật | Không ảnh hưởng |
| Cú pháp `raw:` tách `raw:bin:`/`raw:hex:` | Dùng cú pháp SQLCipher `x'<hex>'` (giữ nguyên hành vi) | Không ảnh hưởng |
| Rekey giữ salt; #309 rekey cùng lược đồ | Lõi không rekey | Không áp dụng |
| Mã hoá tệp tạm phải bật trước | `SQLITE_TEMP_STORE=3` (bảng tạm chỉ trong RAM) | Không ảnh hưởng |
| Lỗi đặt khoá qua URI/`ATTACH` không còn lặng lẽ ra CSDL rõ | Không dùng URI/`ATTACH` để đặt khoá; `Store::open` vẫn tự kiểm `PRAGMA cipher` | Không đổi |
| Tắt `SQLITE_ENABLE_(BATCH_)ATOMIC_WRITE` | Bản vá không bật hai cờ này | Không ảnh hưởng |
| Sửa đọc trang dở, hot journal, journal rollback, deadlock sorter, mutex | Áp dụng chung | Có lợi |

## 4. Ca tấn công / sự cố đã cân nhắc

1. **Bản mới đọc sai/không đọc được kho do bản cũ ghi** ⇒ người dùng `v26.12.0401`/`v26.12.0803` (đã phát hành, kho do 2.6.1 ghi)
   mất dữ liệu sau khi cập nhật.
   - **Chặn ở**: định dạng trang SQLCipher v4 không đổi. - **Test**: `tests/sqlite3mc_compat.rs` mở tệp mẫu
     `tests/mau/sqlite3mc/kho-sqlite3mc-2.6.1.tmydb` (sinh bằng 2.6.1 TRƯỚC khi nâng, khoá GIẢ `[0x42; 32]`, 200 văn bản):
     `integrity_check` = ok, `PRAGMA cipher` = `sqlcipher`, đủ dòng, FTS có/không dấu, cài đặt còn, ghi tiếp rồi đọc lại, sai khoá
     bị từ chối, tệp không lộ bản rõ. Test chạy xanh trên CẢ 2.6.1 và 2.7.1.
2. **Bản mới lệch định dạng SQLCipher chuẩn** ⇒ kho không còn kiểm chéo được.
   - **Kiểm**: `scripts/kiem-cheo-sqlcipher.py` (SQLCipher 4.12.0 của Zetetic) mở kho do 2.7.1 ghi: ĐẠT (`cipher_integrity_check`
     sạch, sai khoá bị từ chối); cũng mở được tệp mẫu 2.6.1 (`integrity_check` = ok, 200 dòng).
3. **Kho thật đã có trang hỏng do bản cũ** (ca ChaCha20 của KN-0047). Không áp dụng vì không dùng ChaCha20 ⇒ không cần
   `integrity_check` lúc mở hay đường xử lý trang hỏng; không đổi THREAT_MODEL (T1 không đổi biện pháp).

## 5. Kiểm tra bắt buộc

- [x] `cargo test --workspace --locked` xanh; `cargo clippy -D warnings`, `cargo fmt --check` sạch.
- [x] `cargo deny check` sạch (advisories, bans, licenses, sources); `cargo vet --locked` đạt.
- [x] Không bí mật trong mã/test: khoá tệp mẫu là khoá GIẢ công khai, ghi rõ trong test.
- [x] Không thêm phụ thuộc mới (chỉ nâng bản).

## 6. Rủi ro còn lại

- Tệp mẫu chỉ là tệp chính sau khi gộp WAL. Ca app bị tắt ngang để lại `-wal` do 2.6.1 ghi rồi 2.7.1 đọc CHƯA có test; đọc nguồn
  cho thấy định dạng khung WAL thường không đổi (2.7 chỉ gỡ nhánh WAL legacy) ⇒ rủi ro thấp. Lần nâng sau thêm tệp mẫu có khung WAL
  chưa checkpoint.
- Tệp SQLCipher không mang dấu phiên bản ⇒ nguồn gốc tệp mẫu dựa vào việc sinh trước khi nâng; truy vết bằng SHA-256
  `bbe5d622c11a5eb78e09e0bbc082a52a1ce8e0d4c1b7276d2f16698cee57a1d5` (487 424 byte).
- Chưa thử trên Android/Windows thật: CI dựng hai nền tảng; cài thật nằm ở P12.

## 7. Kết luận của người rà soát

- [x] Đạt - được merge (rà độc lập opus 09/12/2026: đối chiếu nguồn 2.6.1/2.7.1 - `cipher_sqlcipher.c` chỉ đổi rekey giữ salt + mã
  lỗi, sha2/pbkdf2/rijndael giống hệt, mặc định `SQLCIPHER_VERSION_DEFAULT=4`, `KDF_ITER 256000` không đổi; khoá `x'<64 hex>'` vẫn đi
  nhánh chỉ-khoá; không thuật toán tắt nào bị bật lại; SHA256SUMS crate 207.1.0 khớp. Hai phát hiện thấp đã ghi ở mục 6)
- [ ] Đạt có điều kiện
- [ ] Không đạt - lý do:
