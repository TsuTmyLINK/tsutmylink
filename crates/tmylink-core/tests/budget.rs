//! Ngân sách PLAN mục 4 ở 10.000 văn bản. Chạy ở chế độ release (số đo debug không có ý nghĩa):
//! `cargo test -p tmylink-core --release --test budget -- --ignored --nocapture`.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

#[path = "../benches/support/fake.rs"]
mod fake;

use std::time::{Duration, Instant};

use tmylink_core::{CivilDate, DocumentFilter, DocumentSort, MemoryKeyProvider, Page, Status, Store};

/// Thời gian tệ nhất trong 20 lần (lần đầu là lúc bộ đệm trang còn lạnh) và trung vị.
fn measure<F: FnMut()>(mut f: F) -> (Duration, Duration) {
    let mut v: Vec<Duration> = (0..20)
        .map(|_| {
            let t = Instant::now();
            f();
            t.elapsed()
        })
        .collect();
    v.sort();
    (v[19], v[10])
}

fn worst<F: FnMut()>(f: F) -> Duration {
    measure(f).0
}

#[test]
#[ignore = "đo hiệu năng: chạy bằng --release --ignored"]
fn budget_10k_documents() {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let path = dir.path().join("kho.tmydb");
    let mut s = Store::open(&path, &keys, true).unwrap();
    let t = Instant::now();
    fake::fill(&mut s, 10_000);
    println!("nạp 10.000 văn bản (một lô): {:?}", t.elapsed());
    let page = Page::new(1, 50).unwrap();

    for q in [
        "h",
        "ho",
        "ho tro",
        "hỗ trợ kinh phí",
        "nguyen van",
        "giay phep xay dung",
        "1/gia",
    ] {
        let f = DocumentFilter {
            text: Some(q.into()),
            ..DocumentFilter::default()
        };
        let (w, med) = measure(|| {
            s.query_documents(&f, DocumentSort::Relevance, false, page)
                .unwrap();
        });
        println!("tìm {q:?}: tệ nhất {w:?}, trung vị {med:?}");
        assert!(
            w < Duration::from_millis(50),
            "tìm {q:?} mất {w:?} (ngân sách 50 ms)"
        );
    }
    let filters = [
        DocumentFilter::default(),
        DocumentFilter {
            overdue_on: Some(CivilDate::new(2026, 7, 1).unwrap()),
            statuses: vec![Status::New, Status::InProgress],
            ..DocumentFilter::default()
        },
        DocumentFilter {
            assignee: Some("Trần Thị B".into()),
            text: Some("bao cao".into()),
            ..DocumentFilter::default()
        },
    ];
    for (i, f) in filters.iter().enumerate() {
        for sort in [
            DocumentSort::DueOn,
            DocumentSort::IssuedOn,
            DocumentSort::Number,
            DocumentSort::Updated,
        ] {
            for p in [page, Page::new(50, 200).unwrap()] {
                let w = worst(|| {
                    s.query_documents(f, sort, true, p).unwrap();
                });
                assert!(
                    w < Duration::from_millis(100),
                    "lọc {i} {sort:?} mất {w:?} (ngân sách 100 ms)"
                );
            }
        }
    }
    let w = worst(|| {
        s.insert(&fake::document(99_999)).unwrap();
    });
    println!("ghi một văn bản: tệ nhất {w:?}");
    assert!(w < Duration::from_millis(100));
    drop(s);
    let w = worst(|| {
        Store::open(&path, &keys, false).unwrap();
    });
    println!("mở kho 10.000 văn bản: tệ nhất {w:?}");
    assert!(
        w < Duration::from_millis(300),
        "mở kho chiếm phần lớn ngân sách khởi động 1,5 s"
    );
}

/// Nhập/xuất 10.000 dòng: đọc + kiểm < 1 s, xuất < 1 s mỗi định dạng, ghi một lô < 5 s (≈ 0,25 ms/văn bản như
/// `fake::fill` ở P2: FTS5 có/không dấu + nhật ký thao tác + mã hoá trang). Chạy ở luồng Rust, giao diện hiện tiến
/// trình - không chặn khung hình. Sau khi nhập, lọc/tìm vẫn theo ngân sách ở `budget_10k_documents`.
#[cfg(feature = "tabular")]
#[test]
#[ignore = "đo hiệu năng: chạy bằng --release --ignored"]
fn budget_import_export_10k() {
    use tmylink_core::tabular::{export_csv, export_xlsx, guess_mapping, plan_import, read_table};
    let docs: Vec<_> = (0..10_000).map(fake::document).collect();
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let mut s = Store::open(&dir.path().join("kho.tmydb"), &keys, true).unwrap();
    for (name, bytes) in [
        ("CSV", export_csv(&docs).unwrap()),
        ("XLSX", export_xlsx(&docs).unwrap()),
    ] {
        let t = Instant::now();
        let again = if name == "CSV" {
            export_csv(&docs)
        } else {
            export_xlsx(&docs)
        };
        let w = t.elapsed();
        println!(
            "xuất {name} 10.000 dòng ({} KiB): {w:?}",
            again.unwrap().len() / 1024
        );
        assert!(w < Duration::from_secs(1));
        let t = Instant::now();
        let table = read_table(&bytes).unwrap();
        let plan = plan_import(
            &table,
            &guess_mapping(&table.headers),
            tmylink_core::Direction::Incoming,
            &s.document_keys().unwrap(),
        )
        .unwrap();
        let w = t.elapsed();
        println!(
            "đọc + kiểm {name} 10.000 dòng: {w:?} ({} hợp lệ)",
            plan.documents.len()
        );
        assert!(w < Duration::from_secs(1));
        if name == "CSV" {
            assert_eq!(plan.documents.len() + plan.issues.len(), 10_000);
            let batch: Vec<_> = plan.documents.into_iter().map(|(_, d)| d).collect();
            let t = Instant::now();
            s.insert_many(&batch).unwrap();
            let w = t.elapsed();
            println!("ghi {} văn bản một lô: {w:?}", batch.len());
            assert!(w < Duration::from_secs(5));
        }
    }
}
