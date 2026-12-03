//! Bộ so sánh trước/sau nhập/xuất bảng (bộ quy ước `TESTING_QUALITY.md` mục 10): đọc tệp mẫu thật (dữ liệu giả) trong
//! `tests/mau/tabular/`, so kết quả đọc + ghép cột + lỗi dòng + văn bản dự kiến nhập + tệp xuất với bản kỳ vọng đã duyệt
//! trong `tests/mau/tabular/ky-vong/`, rồi kiểm khứ hồi xuất → nhập giữ nguyên từng trường.
//!
//! Kết quả đổi ⇒ KHÔNG gộp cho tới khi sửa, hoặc thay đổi là chủ ý: sinh lại bằng
//! `CAP_NHAT_MAU=1 cargo test -p tmylink-core --all-features --test tabular_golden`, rà diff `ky-vong/` và nêu lý do trong PR.
#![cfg(feature = "tabular")]
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use tmylink_core::tabular::{
    DuplicateKeys, Table, export_csv, export_xlsx, guess_mapping, plan_import, read_table,
};
use tmylink_core::{Direction, Document};

fn mau() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau/tabular")
}

/// So `actual` với tệp kỳ vọng; `CAP_NHAT_MAU=1` ⇒ ghi đè tệp kỳ vọng.
fn so_ky_vong(name: &str, actual: &[u8]) {
    let path = mau().join("ky-vong").join(name);
    if std::env::var_os("CAP_NHAT_MAU").is_some() {
        std::fs::write(&path, actual).unwrap();
        return;
    }
    let expected = std::fs::read(&path)
        .unwrap_or_else(|e| panic!("thiếu {}: {e} - chạy với CAP_NHAT_MAU=1", path.display()));
    assert!(
        expected == actual,
        "{name} khác bản kỳ vọng.\n--- kỳ vọng ---\n{}\n--- thực tế ---\n{}",
        String::from_utf8_lossy(&expected),
        String::from_utf8_lossy(actual)
    );
}

fn dump_table(out: &mut String, t: &Table) {
    writeln!(out, "Định dạng: {:?}", t.format).unwrap();
    writeln!(out, "Tiêu đề ({}):", t.headers.len()).unwrap();
    for (i, (h, f)) in t.headers.iter().zip(guess_mapping(&t.headers)).enumerate() {
        writeln!(out, "  [{i}] {h:?} -> {f:?}").unwrap();
    }
    writeln!(out, "Dòng ({}):", t.rows.len()).unwrap();
    for r in &t.rows {
        writeln!(out, "  dòng {}: {:?}", r.line, r.cells).unwrap();
    }
}

/// Đọc + lập kế hoạch nhập (hướng mặc định "Đến", kho trống) và ghi bản kết xuất văn bản tất định.
fn nhap(bytes: &[u8]) -> (String, Vec<Document>) {
    let t = read_table(bytes).unwrap();
    let mut out = String::new();
    dump_table(&mut out, &t);
    let plan = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Incoming,
        &DuplicateKeys::new(),
    )
    .unwrap();
    writeln!(out, "Lỗi dòng ({}):", plan.issues.len()).unwrap();
    for i in &plan.issues {
        writeln!(out, "  dòng {}: {:?}", i.line, i.kind).unwrap();
    }
    writeln!(out, "Văn bản nhập ({}):", plan.documents.len()).unwrap();
    for (line, d) in &plan.documents {
        writeln!(out, "  dòng {line}: {d:#?}").unwrap();
    }
    (out, plan.documents.into_iter().map(|(_, d)| d).collect())
}

/// Khứ hồi: tệp xuất đọc lại phải ra đúng các văn bản ban đầu (mọi trường, kể cả hướng lấy từ cột "Hướng").
fn khu_hoi(name: &str, bytes: &[u8], docs: &[Document]) {
    let t = read_table(bytes).unwrap();
    let plan = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Outgoing,
        &DuplicateKeys::new(),
    )
    .unwrap();
    assert!(
        plan.issues.is_empty(),
        "{name}: lỗi khi nhập lại {:?}",
        plan.issues
    );
    let back: Vec<Document> = plan.documents.into_iter().map(|(_, d)| d).collect();
    assert_eq!(back, docs, "{name}: khứ hồi làm đổi dữ liệu");
}

fn kiem_mau(input: &str) {
    let bytes = std::fs::read(mau().join(input)).unwrap();
    let (dump, docs) = nhap(&bytes);
    so_ky_vong(&format!("{input}.nhap.txt"), dump.as_bytes());

    let csv = export_csv(&docs).unwrap();
    so_ky_vong(&format!("{input}.xuat.csv"), &csv);
    khu_hoi("CSV", &csv, &docs);

    // XLSX của rust_xlsxwriter mang thời điểm tạo ⇒ so nội dung ô đọc lại, không so byte.
    let xlsx = export_xlsx(&docs).unwrap();
    let mut out = String::new();
    dump_table(&mut out, &read_table(&xlsx).unwrap());
    so_ky_vong(&format!("{input}.xuat-xlsx.txt"), out.as_bytes());
    khu_hoi("XLSX", &xlsx, &docs);
}

#[test]
fn mau_csv_cham_phay_nhieu_kieu_ngay() {
    kiem_mau("nhap.csv");
}

#[test]
fn mau_xlsx_cau_truc_excel() {
    kiem_mau("nhap.xlsx");
}
