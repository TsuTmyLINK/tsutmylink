//! Bench ngân sách PLAN mục 4 ở 10.000 văn bản: tìm < 50 ms, lọc/sắp/phân trang < 100 ms.
#![allow(missing_docs, clippy::expect_used, clippy::unwrap_used)]

#[path = "support/fake.rs"]
mod fake;

use std::hint::black_box;

use criterion::{Criterion, criterion_group, criterion_main};
use tmylink_core::{CivilDate, DocumentFilter, DocumentSort, MemoryKeyProvider, Page, Status, Store};

fn bench(c: &mut Criterion) {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let path = dir.path().join("bench.tmydb");
    let mut store = Store::open(&path, &keys, true).unwrap();
    fake::fill(&mut store, 10_000);
    let page = Page::new(1, 50).unwrap();

    let mut g = c.benchmark_group("10k_van_ban");
    for q in ["ho tro", "hỗ trợ kinh", "giay phep xay", "tu", "nguyen van"] {
        g.bench_function(format!("tim:{q}"), |b| {
            let f = DocumentFilter {
                text: Some(q.into()),
                ..DocumentFilter::default()
            };
            b.iter(|| {
                black_box(
                    store
                        .query_documents(&f, DocumentSort::Relevance, false, page)
                        .unwrap(),
                )
            });
        });
    }
    g.bench_function("loc_qua_han_sap_han", |b| {
        let f = DocumentFilter {
            overdue_on: Some(CivilDate::new(2026, 7, 1).unwrap()),
            statuses: vec![Status::New, Status::InProgress],
            ..DocumentFilter::default()
        };
        b.iter(|| {
            black_box(
                store
                    .query_documents(&f, DocumentSort::DueOn, false, page)
                    .unwrap(),
            )
        });
    });
    g.bench_function("trang_cuoi_sap_so", |b| {
        let last = Page::new(50, 200).unwrap();
        b.iter(|| {
            black_box(
                store
                    .query_documents(&DocumentFilter::default(), DocumentSort::Number, true, last)
                    .unwrap(),
            )
        });
    });
    g.bench_function("ghi_mot_van_ban", |b| {
        let mut i = 20_000;
        b.iter(|| {
            i += 1;
            black_box(store.insert(&fake::document(i)).unwrap());
        });
    });
    g.finish();
    drop(store);
    g = c.benchmark_group("mo_kho");
    g.sample_size(20);
    g.bench_function("mo_kho_10k", |b| {
        b.iter(|| black_box(Store::open(&path, &keys, false).unwrap()));
    });
    g.finish();
}

criterion_group!(benches, bench);
criterion_main!(benches);
