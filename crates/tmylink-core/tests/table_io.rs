//! Nhập/xuất sổ văn bản qua kho thật: chống trùng với văn bản đã có, bỏ bia mộ, khứ hồi xuất → nhập.
#![cfg(feature = "tabular")]
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

mod common;

use tmylink_core::tabular::{DuplicateKeys, IssueKind, export_xlsx, guess_mapping, plan_import, read_table};
use tmylink_core::{Direction, Document, DocumentFilter, DocumentSort, Page};

const CSV: &str = "\"Số, ký hiệu\",Ngày ban hành,Trích yếu\n1/UBND,01/12/2026,Một\n2/UBND,,Hai\n,,Không số\n";

#[test]
fn nhap_hai_lan_lan_sau_bo_dong_trung() {
    let mut f = common::open();
    let t = read_table(CSV.as_bytes()).unwrap();
    let m = guess_mapping(&t.headers);
    let plan = plan_import(&t, &m, Direction::Incoming, &f.store.document_keys().unwrap()).unwrap();
    assert_eq!(plan.documents.len(), 3);
    let docs: Vec<Document> = plan.documents.into_iter().map(|(_, d)| d).collect();
    let ids = f.store.insert_many(&docs).unwrap();

    let again = plan_import(&t, &m, Direction::Incoming, &f.store.document_keys().unwrap()).unwrap();
    assert_eq!(again.documents.len(), 1, "chỉ dòng không số được nhập lại");
    assert!(again.issues.iter().all(|i| i.kind == IssueKind::Duplicate));
    // Cùng số nhưng hướng khác không trùng.
    let out = plan_import(&t, &m, Direction::Outgoing, &f.store.document_keys().unwrap()).unwrap();
    assert_eq!(out.documents.len(), 3);

    // Xoá (bia mộ) ⇒ nhập lại được.
    f.store.delete::<Document>(&ids[0]).unwrap();
    let after = plan_import(&t, &m, Direction::Incoming, &f.store.document_keys().unwrap()).unwrap();
    assert_eq!(after.documents.len(), 2);
}

#[test]
fn xuat_tu_kho_roi_nhap_lai() {
    let mut f = common::open();
    let t = read_table(CSV.as_bytes()).unwrap();
    let plan = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Outgoing,
        &DuplicateKeys::new(),
    )
    .unwrap();
    let docs: Vec<Document> = plan.documents.into_iter().map(|(_, d)| d).collect();
    f.store.insert_many(&docs).unwrap();
    let all = f
        .store
        .query_documents(
            &DocumentFilter::default(),
            DocumentSort::Number,
            false,
            Page::default(),
        )
        .unwrap();
    let stored: Vec<Document> = all.items.into_iter().map(|s| s.data).collect();
    let bytes = export_xlsx(&stored).unwrap();
    let back = read_table(&bytes).unwrap();
    let again = plan_import(
        &back,
        &guess_mapping(&back.headers),
        Direction::Incoming,
        &f.store.document_keys().unwrap(),
    )
    .unwrap();
    assert_eq!(
        again.documents.len(),
        1,
        "hướng lấy từ cột Hướng của tệp (Đi), trùng trừ dòng không số"
    );
    assert_eq!(again.documents[0].1.direction, Direction::Outgoing);
}

/// Sinh hạt giống fuzz `table_read` (tệp xuất của chính app): `cargo test -p tmylink-core --test table_io -- --ignored`.
#[test]
#[ignore = "chỉ chạy khi cần sinh lại fuzz/seeds/table_read"]
fn sinh_hat_giong_fuzz() {
    let t = read_table(CSV.as_bytes()).unwrap();
    let plan = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Incoming,
        &DuplicateKeys::new(),
    )
    .unwrap();
    let docs: Vec<Document> = plan.documents.into_iter().map(|(_, d)| d).collect();
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fuzz/seeds/table_read");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("mau.csv"),
        tmylink_core::tabular::export_csv(&docs).unwrap(),
    )
    .unwrap();
    std::fs::write(dir.join("mau.xlsx"), export_xlsx(&docs).unwrap()).unwrap();
    std::fs::write(dir.join("chen.csv"), CSV).unwrap();
}

#[test]
fn dau_hieu_mat_cung_luat_may_chu() {
    use tmylink_core::tabular::text_looks_confidential as mat;
    for t in [
        "Độ mật: A",
        "TỐI  MẬT",
        "v/v tài liệu\nmật",
        "số 1/MẬT",
        "dấu Mật",
        // NFD: dấu tách rời.
        "da\u{302}\u{301}u Ma\u{323}\u{302}t",
    ] {
        assert!(mat(t), "{t}");
    }
    for t in ["", "đổi mật khẩu", "giữ bí mật đời tư", "mặt bằng"] {
        assert!(!mat(t), "{t}");
    }
}
