//! Mã hoá khi lưu (THREAT_MODEL T1, ADR-0004 mục 2): tệp không lộ bản rõ, sai/thiếu khoá bị từ chối.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

use std::fs;

use tmylink_core::store::{CIPHER, SCHEMA_VERSION};
use tmylink_core::{DbKey, Document, Error, MemoryKeyProvider, Store};

const MARKER: &str = "MAUGIA-BI-MAT-7f3a";

fn doc() -> Document {
    Document {
        summary: format!("Trích yếu {MARKER} Nguyễn Văn Giả"),
        number: "99/GIA".into(),
        ..Document::default()
    }
}

fn all_bytes(dir: &std::path::Path) -> Vec<u8> {
    let mut out = Vec::new();
    for e in fs::read_dir(dir).unwrap() {
        out.extend(fs::read(e.unwrap().path()).unwrap());
    }
    out
}

fn contains(hay: &[u8], needle: &[u8]) -> bool {
    hay.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn file_has_no_plaintext_and_needs_the_key() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::new(DbKey::from_bytes([0x42; 32]));
    {
        let mut s = Store::open(&path, &keys, true).unwrap();
        assert_eq!(s.schema_version().unwrap(), SCHEMA_VERSION);
        s.insert(&doc()).unwrap();
        // Còn mở: dữ liệu nằm trong WAL - WAL cũng phải mã hoá.
        let bytes = all_bytes(dir.path());
        assert!(!contains(&bytes, MARKER.as_bytes()), "WAL/tệp lộ bản rõ");
        assert!(!contains(&bytes, b"SQLite format 3"));
    }
    let bytes = all_bytes(dir.path());
    assert!(!contains(&bytes, MARKER.as_bytes()));
    assert!(!contains(&bytes, "Nguyễn".as_bytes()));
    assert!(
        !contains(&bytes, b"documents"),
        "tên bảng (lược đồ) cũng phải được mã hoá"
    );

    // Đúng khoá: đọc lại được.
    let s = Store::open(&path, &keys, false).unwrap();
    let page = s.list::<Document>(tmylink_core::Page::default()).unwrap();
    assert_eq!(page.total, 1);
    assert!(page.items[0].data.summary.contains(MARKER));
    drop(s);

    // Sai khoá: từ chối, không tạo đè.
    let wrong = MemoryKeyProvider::new(DbKey::from_bytes([0x43; 32]));
    let before = fs::read(&path).unwrap();
    for create in [false, true] {
        let err = Store::open(&path, &wrong, create).unwrap_err();
        assert!(matches!(err, Error::WrongKeyOrNotDatabase), "{err:?}");
        assert_eq!(err.code(), "db.wrong_key");
    }
    assert_eq!(fs::read(&path).unwrap(), before, "mở sai khoá không được sửa tệp");
}

#[test]
fn plain_sqlite_and_garbage_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let junk = dir.path().join("rac.tmydb");
    fs::write(&junk, vec![0x5a; 8192]).unwrap();
    assert!(matches!(
        Store::open(&junk, &keys, false),
        Err(Error::WrongKeyOrNotDatabase)
    ));

    // Tệp SQLite không mã hoá (vd. người dùng thay tệp) - mở bằng SQLite thường qua header giả lập.
    let plain = dir.path().join("tron.tmydb");
    let mut header = b"SQLite format 3\0".to_vec();
    header.resize(4096, 0);
    fs::write(&plain, header).unwrap();
    assert!(matches!(
        Store::open(&plain, &keys, false),
        Err(Error::WrongKeyOrNotDatabase)
    ));
}

#[test]
fn missing_file_without_create() {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let err = Store::open(&dir.path().join("khong-co.tmydb"), &keys, false).unwrap_err();
    assert!(matches!(err, Error::DatabaseMissing));
    assert_eq!(err.code(), "db.missing");
    assert_eq!(CIPHER, "sqlcipher");
}

/// Khoá không lấy được từ kho khoá nền tảng ⇒ lỗi có kiểu, không tạo tệp không mã hoá.
#[test]
fn key_provider_failure_creates_nothing_readable() {
    struct NoKey;
    impl tmylink_core::KeyProvider for NoKey {
        fn load_or_create(&self) -> tmylink_core::Result<DbKey> {
            Err(Error::KeyUnavailable)
        }
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("k.tmydb");
    let err = Store::open(&path, &NoKey, true).unwrap_err();
    assert!(matches!(err, Error::KeyUnavailable));
    assert_eq!(err.code(), "db.key_unavailable");
}

#[test]
fn reopen_keeps_node_and_monotonic_hlc() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::random().unwrap();
    let (node, hlc) = {
        let mut s = Store::open(&path, &keys, true).unwrap();
        let d = s.insert(&doc()).unwrap();
        (s.node(), d.hlc)
    };
    let mut s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.node(), node);
    let d2 = s.insert(&doc()).unwrap();
    assert!(d2.hlc > hlc);
}

#[test]
fn real_plaintext_sqlite_is_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tron.db");
    {
        let c = rusqlite::Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE t(x); INSERT INTO t VALUES (1);")
            .unwrap();
    }
    let keys = MemoryKeyProvider::random().unwrap();
    assert!(matches!(
        Store::open(&path, &keys, false),
        Err(Error::WrongKeyOrNotDatabase)
    ));
}

/// Khoá thô theo cú pháp SQLCipher `x'<hex>'` mở được bằng kết nối SQLite3MC độc lập; lược đồ mới hơn ⇒ từ chối.
#[test]
fn raw_key_interop_and_schema_too_new() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::new(DbKey::from_bytes([0x42; 32]));
    Store::open(&path, &keys, true).unwrap().insert(&doc()).unwrap();
    {
        let c = rusqlite::Connection::open(&path).unwrap();
        let hex = "42".repeat(32);
        c.execute_batch(&format!(
            "PRAGMA cipher = 'sqlcipher'; PRAGMA legacy = 4; PRAGMA key = 'x''{hex}''';"
        ))
        .unwrap();
        let n: i64 = c
            .query_row("SELECT count(*) FROM documents", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
        let cipher: String = c.query_row("PRAGMA cipher", [], |r| r.get(0)).unwrap();
        assert_eq!(cipher, "sqlcipher");
        c.execute_batch("PRAGMA user_version = 99;").unwrap();
    }
    let err = Store::open(&path, &keys, false).unwrap_err();
    assert!(
        matches!(
            err,
            Error::SchemaTooNew {
                found: 99,
                supported: SCHEMA_VERSION
            }
        ),
        "{err:?}"
    );
    assert_eq!(err.code(), "db.schema_too_new");
}

/// Kiểm chéo định dạng với SQLCipher độc lập (P11 M6, THREAT_MODEL mục 4): ghi kho mẫu khoá `[0x42; 32]` ra
/// `$TMYLINK_SQLCIPHER_OUT` để `scripts/kiem-cheo-sqlcipher.py` mở bằng SQLCipher của Zetetic. Chạy tay:
/// `TMYLINK_SQLCIPHER_OUT=/tmp/x.tmydb cargo test -p tmylink-core --test store_encryption -- --ignored`.
#[test]
#[ignore = "chỉ chạy khi kiểm chéo bằng scripts/kiem-cheo-sqlcipher.py"]
fn write_sample_for_external_sqlcipher() {
    let out =
        std::path::PathBuf::from(std::env::var("TMYLINK_SQLCIPHER_OUT").expect("đặt TMYLINK_SQLCIPHER_OUT"));
    let keys = MemoryKeyProvider::new(DbKey::from_bytes([0x42; 32]));
    let mut s = Store::open(&out, &keys, true).unwrap();
    s.insert(&doc()).unwrap();
    drop(s);
    // Đóng xong: WAL đã gộp vào tệp chính (kiểm chéo chỉ đọc tệp chính).
    assert!(
        !out.with_extension("tmydb-wal").exists()
            || fs::metadata(out.with_extension("tmydb-wal")).unwrap().len() == 0
    );
}

/// Bindings FFI dựng sẵn của bản vá phải khớp thư viện C thật (sqlite3mc-src), không phải bản SQLite gói kèm libsqlite3-sys gốc
/// (`third_party/libsqlite3-sys/TMYLINK.md` điểm 4).
#[test]
fn ffi_bindings_match_linked_sqlite() {
    assert_eq!(rusqlite::version_number(), rusqlite::ffi::SQLITE_VERSION_NUMBER);
}

/// Bản dựng chỉ có lược đồ SQLCipher v4 (`third_party/libsqlite3-sys/TMYLINK.md` điểm 2): mọi lược đồ khác của SQLite3MC,
/// kể cả `aes256gcm` thêm ở 2.8.0 với mặc định bật, phải không chọn được. Workspace `forbid(unsafe_code)` nên không gọi được
/// `sqlite3mc_cipher_count()`: lược đồ TÊN MỚI ở bản sau được bắt bằng bước so `#ifndef HAVE_CIPHER_*` khi nâng (TMYLINK.md) rồi
/// thêm tên vào danh sách này.
#[test]
fn only_sqlcipher_scheme_is_compiled_in() {
    let dir = tempfile::tempdir().unwrap();
    let conn = rusqlite::Connection::open(dir.path().join("thu.db")).unwrap();
    for ten in [
        "aes128cbc",
        "aes256cbc",
        "chacha20",
        "rc4",
        "ascon128",
        "aegis",
        "aes256gcm",
    ] {
        let r: Result<String, _> = conn.query_row(&format!("PRAGMA cipher = '{ten}'"), [], |r| r.get(0));
        let hien_tai: String = conn.query_row("PRAGMA cipher", [], |r| r.get(0)).unwrap();
        assert_eq!(hien_tai, CIPHER, "{ten}: chọn được ({r:?})");
    }
}
