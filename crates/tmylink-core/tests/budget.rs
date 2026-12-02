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
