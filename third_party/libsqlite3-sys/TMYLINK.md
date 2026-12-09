# libsqlite3-sys 0.40.0 - bản vá của Tsu Tmy LINK

Bản sao `libsqlite3-sys` 0.40.0 (MIT, rusqlite) nạp qua `[patch.crates-io]` ở `Cargo.toml` gốc. Lý do: ADR-0004 mục 2.
Bản vá lấy từ TsuScan (`tsuscan/third_party/libsqlite3-sys`, ADR-0009 của tsuscan), chỉ đổi thuật toán mã hoá.

Khác bản gốc (chỉ 3 điểm, đánh dấu `tmylink` trong mã):

1. `Cargo.toml`: thêm build-dependency `sqlite3mc-src = "=207.1.0"` (SQLite3MultipleCiphers 2.7.1, SQLite 3.54.1).
2. `build.rs` nhánh `bundled`: biên dịch `sqlite3mc_amalgamation.c` thay cho `sqlite3/sqlite3.c` (đã xoá khỏi bản
   sao); **chỉ bật lược đồ SQLCipher v4** (AES-256-CBC + HMAC-SHA512), tắt mọi thuật toán khác,
   `SQLITE_TEMP_STORE=3`, `SQLITE_SECURE_DELETE=1`, `SQLITE_DQS=0`, tắt nạp extension.
3. Xoá `sqlite3/sqlite3.c`, `sqlcipher/`, `Cargo.lock`, `Cargo.toml.orig`.

Nâng rusqlite (kéo libsqlite3-sys mới): chép lại thư mục crate từ `~/.cargo/registry/src/*/libsqlite3-sys-<bản>`,
áp lại 3 điểm trên, chạy `cargo test -p tmylink-core --test store_encryption` (khẳng định `PRAGMA cipher` =
`sqlcipher`, tệp không lộ bản rõ, sai khoá bị từ chối). Nâng `sqlite3mc-src`: TRƯỚC khi đổi bản sinh tệp mẫu bằng bản cũ (xem
đầu `crates/tmylink-core/tests/sqlite3mc_compat.rs`, giữ tệp cũ), đọc mục Compatibility của changelog. Bindings dựng sẵn khớp SQLite 3.54.x; nâng sqlite3mc-src lệch
bản SQLite lớn ⇒ so `SQLITE_VERSION` của hai bên.
