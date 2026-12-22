//! Tương thích ngược động cơ kho SQLite3MC (phiếu KN-0047, ADR-0004 mục 2): kho do bản CŨ ghi phải mở được bằng bản đang
//! dựng. Mỗi tệp mẫu trong `tests/mau/sqlite3mc/` sinh bằng bản cũ TRƯỚC khi nâng (khoá GIẢ công khai `[0x42; 32]`) và
//! KHÔNG BAO GIỜ xoá - lần nâng sau thêm tệp mới, giữ tệp cũ.
//!
//! Sinh tệp mẫu (chạy TRƯỚC khi đổi bản `sqlite3mc-src`):
//! `TMYLINK_MAU_SQLITE3MC=$PWD/crates/tmylink-core/tests/mau/sqlite3mc/kho-sqlite3mc-<bản>.tmydb \
//!  cargo test -p tmylink-core --test sqlite3mc_compat -- --ignored`.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::path::{Path, PathBuf};

use tmylink_core::{DbKey, Document, DocumentFilter, DocumentSort, Error, MemoryKeyProvider, Page, Store};

/// Khoá GIẢ công khai - chỉ dùng cho tệp mẫu test.
const KHOA_GIA: [u8; 32] = [0x42; 32];
const MARKER: &str = "MAUGIA-SQLITE3MC-5c1e";
const SO_VAN_BAN: u64 = 200;
/// Văn bản có cụm "hỗ trợ kinh phí": mỗi 10 văn bản một văn bản.
const SO_HO_TRO: u64 = SO_VAN_BAN / 10;

/// Tệp mẫu do các bản SQLite3MC cũ ghi.
const MAU: &[&str] = &["kho-sqlite3mc-2.6.1.tmydb", "kho-sqlite3mc-2.7.1.tmydb"];

fn keys() -> MemoryKeyProvider {
    MemoryKeyProvider::new(DbKey::from_bytes(KHOA_GIA))
}

fn van_ban(i: u64) -> Document {
    let chu_de = if i.is_multiple_of(10) {
        "hỗ trợ kinh phí"
    } else {
        "báo cáo định kỳ"
    };
    Document {
        summary: format!("Trích yếu {MARKER} số {i}: {chu_de} Nguyễn Văn Giả"),
        number: format!("{i}/GIA"),
        ..Document::default()
    }
}

fn mau_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau/sqlite3mc")
}

fn contains(hay: &[u8], needle: &[u8]) -> bool {
    hay.windows(needle.len()).any(|w| w == needle)
}

fn tim(s: &Store, q: &str) -> u64 {
    let f = DocumentFilter {
        text: Some(q.into()),
        ..DocumentFilter::default()
    };
    s.query_documents(&f, DocumentSort::Relevance, false, Page::new(1, 200).unwrap())
        .unwrap()
        .total
}

/// Sinh tệp mẫu bằng bản SQLite3MC đang dựng (chỉ chạy tay, xem đầu tệp).
#[test]
#[ignore = "chỉ chạy tay để sinh tệp mẫu trước khi nâng sqlite3mc-src"]
fn sinh_tep_mau() {
    let out = PathBuf::from(std::env::var("TMYLINK_MAU_SQLITE3MC").expect("đặt TMYLINK_MAU_SQLITE3MC"));
    assert!(!out.exists(), "không ghi đè tệp mẫu đã có");
    {
        let mut s = Store::open(&out, &keys(), true).unwrap();
        let docs: Vec<Document> = (0..SO_VAN_BAN).map(van_ban).collect();
        s.insert_many(&docs).unwrap();
        s.set_setting("mau.sqlite3mc", "co").unwrap();
    }
    // Đóng xong: WAL đã gộp vào tệp chính; tệp mẫu chỉ gồm một tệp.
    for duoi in ["tmydb-wal", "tmydb-shm"] {
        let p = out.with_extension(duoi);
        if p.exists() {
            assert_eq!(fs::metadata(&p).unwrap().len(), 0, "{duoi} còn dữ liệu");
            fs::remove_file(p).unwrap();
        }
    }
}

#[test]
fn kho_cu_mo_duoc_bang_ban_moi() {
    for ten in MAU {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("kho.tmydb");
        fs::copy(mau_dir().join(ten), &path).unwrap_or_else(|e| panic!("thiếu tệp mẫu {ten}: {e}"));

        let goc = fs::read(&path).unwrap();
        assert!(!contains(&goc, b"SQLite format 3"), "{ten}: tệp mẫu không mã hoá");
        assert!(!contains(&goc, MARKER.as_bytes()), "{ten}: tệp mẫu lộ bản rõ");

        // Sai khoá: từ chối, không tạo đè.
        let sai = MemoryKeyProvider::new(DbKey::from_bytes([0x24; 32]));
        assert!(
            matches!(Store::open(&path, &sai, false), Err(Error::WrongKeyOrNotDatabase)),
            "{ten}: sai khoá phải bị từ chối"
        );

        // Kiểm toàn vẹn từng trang bằng kết nối độc lập (bắt trang giải mã sai mà không báo lỗi).
        {
            let c = rusqlite::Connection::open(&path).unwrap();
            let hex = "42".repeat(32);
            c.execute_batch(&format!(
                "PRAGMA cipher = 'sqlcipher'; PRAGMA legacy = 4; PRAGMA key = 'x''{hex}''';"
            ))
            .unwrap();
            let ok: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).unwrap();
            assert_eq!(ok, "ok", "{ten}: integrity_check");
            let cipher: String = c.query_row("PRAGMA cipher", [], |r| r.get(0)).unwrap();
            assert_eq!(cipher, "sqlcipher", "{ten}");
        }

        // Đọc bằng lõi: đủ dữ liệu, tìm kiếm (FTS) được, cài đặt còn.
        {
            let mut s = Store::open(&path, &keys(), false).unwrap();
            let page = s.list::<Document>(Page::new(1, 200).unwrap()).unwrap();
            assert_eq!(page.total, SO_VAN_BAN, "{ten}: số văn bản");
            assert!(page.items.iter().all(|d| d.data.summary.contains(MARKER)));
            assert_eq!(tim(&s, "ho tro kinh phi"), SO_HO_TRO, "{ten}: tìm không dấu");
            assert_eq!(tim(&s, "hỗ trợ"), SO_HO_TRO, "{ten}: tìm có dấu");
            assert_eq!(s.setting("mau.sqlite3mc").unwrap().as_deref(), Some("co"));

            // Ghi tiếp bằng bản mới.
            s.insert(&van_ban(SO_VAN_BAN)).unwrap();
        }
        let s = Store::open(&path, &keys(), false).unwrap();
        let page = s.list::<Document>(Page::new(1, 10).unwrap()).unwrap();
        assert_eq!(page.total, SO_VAN_BAN + 1, "{ten}: ghi tiếp rồi đọc lại");
        assert_eq!(
            tim(&s, "ho tro"),
            SO_HO_TRO + 1,
            "{ten}: chỉ mục cập nhật khi ghi tiếp"
        );
        drop(s);

        let sau = fs::read(&path).unwrap();
        assert!(
            !contains(&sau, MARKER.as_bytes()),
            "{ten}: lộ bản rõ sau khi ghi tiếp"
        );
    }
}
