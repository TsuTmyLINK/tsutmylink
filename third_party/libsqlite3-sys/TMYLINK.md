# libsqlite3-sys 0.41.0 - bản vá của Tsu Tmy LINK

Bản sao `libsqlite3-sys` 0.41.0 (MIT, rusqlite) nạp qua `[patch.crates-io]` ở `Cargo.toml` gốc. Lý do: ADR-0004 mục 2.
Bản vá lấy từ TsuScan (`tsuscan/third_party/libsqlite3-sys`, ADR-0009 của tsuscan), chỉ đổi thuật toán mã hoá.

Khác bản gốc (4 điểm, điểm 1-2 đánh dấu `tmylink` trong mã):

1. `Cargo.toml`: thêm build-dependency `sqlite3mc-src = "=208.0.0"` (SQLite3MultipleCiphers 2.8.0, SQLite 3.54.1).
2. `build.rs` nhánh `bundled`: biên dịch `sqlite3mc_amalgamation.c` thay cho `sqlite3/sqlite3.c` (đã xoá khỏi bản
   sao); **chỉ bật lược đồ SQLCipher v4** (AES-256-CBC + HMAC-SHA512), tắt mọi thuật toán khác (kể cả `HAVE_CIPHER_AES256GCM`
   mới ở 2.8.0, mặc định bật - mỗi lần nâng so danh sách `#ifndef HAVE_CIPHER_*` của amalgamation),
   `SQLITE_TEMP_STORE=3`, `SQLITE_SECURE_DELETE=1`, `SQLITE_DQS=0`, tắt nạp extension (XOÁ dòng
   `-DSQLITE_ENABLE_LOAD_EXTENSION=1` của bản gốc + thêm `SQLITE_OMIT_LOAD_EXTENSION`).
3. Xoá `sqlite3/sqlite3.c`, `sqlcipher/`, `Cargo.lock`, `Cargo.toml.orig`, `.cargo_vcs_info.json`, `.cargo-ok`.
4. (22/12/2026, từ 0.41.0) `sqlite3/bindgen_bundled_version*.rs` và `sqlite3/sqlite3.h` GIỮ bản SQLite **3.54.1** (lấy từ
   libsqlite3-sys 0.40.0; `sqlite3ext.h` của 0.41.0 trùng byte nên không phải giữ riêng) cho khớp thư viện C thật của sqlite3mc-src 207.1.0/208.0.0 (cùng SQLite 3.54.1); bản gốc 0.41.0 kèm bindings SQLite 3.55.0
   (thêm hằng `SQLITE_MOVED`, `SQLITE_LIMIT_CTES`, `SQLITE_DBCONFIG_VDBE_TRACE`...) - dùng lệch là sai khai báo FFI. Khi sqlite3mc-src
   lên SQLite 3.55 ⇒ chép bindings của gói gốc cùng bản SQLite và bỏ điểm này.

Nâng rusqlite (kéo libsqlite3-sys mới) - **Dependabot không làm được**: nó chỉ đổi Cargo.lock sang bản crates.io, `[patch]` lệch
phiên bản bị bỏ qua (chỉ cảnh báo) và kho dựng bằng SQLite gốc không mã hoá; `Store::open` từ chối mở (`WrongCipher`), bước CI
"Bản vá libsqlite3-sys ... được dùng" của `rust.yml` chặn. Cách làm: chép lại thư mục crate từ `~/.cargo/registry/src/*/libsqlite3-sys-<bản>`,
áp lại 4 điểm trên (`diff -u` build.rs bản gốc cũ ↔ bản vá rồi `patch`), `cargo update -p libsqlite3-sys` ở gốc VÀ `fuzz/`,
`cargo vet regenerate exemptions`, chạy `cargo test -p tmylink-core --test store_encryption` (khẳng định `PRAGMA cipher` =
`sqlcipher`, tệp không lộ bản rõ, sai khoá bị từ chối). Nâng `sqlite3mc-src`: TRƯỚC khi đổi bản sinh tệp mẫu bằng bản cũ (xem
đầu `crates/tmylink-core/tests/sqlite3mc_compat.rs`, giữ tệp cũ), đọc mục Compatibility của changelog. Bindings dựng sẵn khớp SQLite 3.54.x; nâng sqlite3mc-src lệch
bản SQLite lớn ⇒ so `SQLITE_VERSION` của hai bên.
