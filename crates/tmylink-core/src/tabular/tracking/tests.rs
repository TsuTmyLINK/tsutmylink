use std::collections::HashSet;

use super::*;
use crate::model::Direction;
use crate::tabular::{guess_mapping, plan_import, read_table};

fn day(y: u16, m: u8, d: u8) -> CivilDate {
    CivilDate::new(y, m, d).unwrap()
}

fn doc(summary: &str, assignee: &str) -> Document {
    Document {
        direction: Direction::Incoming,
        number: String::new(),
        issued_on: None,
        received_on: None,
        issuer: String::new(),
        summary: summary.into(),
        assignee: assignee.into(),
        department: String::new(),
        due_on: None,
        status: Status::New,
        priority: 0,
        done_on: None,
        leader: String::new(),
        co_departments: String::new(),
        expected_output: String::new(),
        remark: String::new(),
    }
}

fn opts() -> TrackingOptions {
    TrackingOptions {
        parent_unit: "UBND xã Mẫu".into(),
        unit_name: "Văn phòng HĐND và UBND".into(),
        place: "Xã Mẫu".into(),
        approver_title: String::new(),
        period: Period::Month {
            year: 2026,
            month: 12,
        },
        today: day(2026, 12, 16),
        due_soon_days: 3,
    }
}

#[test]
fn ky_theo_doi_bien_va_nhan() {
    let b = |p: Period| p.bounds().unwrap();
    assert_eq!(
        b(Period::Month { year: 2028, month: 2 }),
        (day(2028, 2, 1), day(2028, 2, 29)),
        "năm nhuận"
    );
    assert_eq!(
        b(Period::Month { year: 2100, month: 2 }).1,
        day(2100, 2, 28),
        "2100 không nhuận"
    );
    assert_eq!(
        b(Period::Quarter {
            year: 2026,
            quarter: 4
        }),
        (day(2026, 10, 1), day(2026, 12, 31))
    );
    assert_eq!(
        b(Period::Year { year: 2026 }),
        (day(2026, 1, 1), day(2026, 12, 31))
    );
    assert!(
        Period::Month {
            year: 2026,
            month: 13
        }
        .bounds()
        .is_err()
    );
    assert!(
        Period::Quarter {
            year: 2026,
            quarter: 0
        }
        .bounds()
        .is_err()
    );
    assert_eq!(
        Period::Month {
            year: 2026,
            month: 12
        }
        .label(),
        "Tháng 12 năm 2026"
    );
    assert_eq!(
        Period::Quarter {
            year: 2026,
            quarter: 4
        }
        .label(),
        "Quý IV năm 2026"
    );
    assert_eq!(Period::Year { year: 2027 }.label(), "Năm 2027");
}

#[test]
fn khoang_cach_ngay_qua_thang_nam_nhuan() {
    assert_eq!(days_between(day(2026, 12, 30), day(2027, 1, 2)), 3);
    assert_eq!(days_between(day(2028, 2, 28), day(2028, 3, 1)), 2);
    assert_eq!(days_between(day(2026, 3, 1), day(2026, 2, 28)), -1);
    assert_eq!(days_between(day(1970, 1, 1), day(1970, 1, 1)), 0);
}

#[test]
fn muc_don_doc() {
    let today = day(2026, 12, 16);
    let with = |due: Option<CivilDate>, status| Document {
        due_on: due,
        status,
        ..doc("x", "")
    };
    let u = |d: &Document| urgency(d, today, 3);
    assert_eq!(u(&with(Some(day(2026, 12, 15)), Status::New)), Urgency::Overdue);
    assert_eq!(
        u(&with(Some(day(2026, 12, 16)), Status::InProgress)),
        Urgency::DueSoon,
        "hạn hôm nay"
    );
    assert_eq!(
        u(&with(Some(day(2026, 12, 19)), Status::New)),
        Urgency::DueSoon,
        "đúng 3 ngày"
    );
    assert_eq!(u(&with(Some(day(2026, 12, 20)), Status::New)), Urgency::OnTrack);
    assert_eq!(u(&with(None, Status::New)), Urgency::NoDue);
    assert_eq!(u(&with(Some(day(2026, 1, 1)), Status::Done)), Urgency::Closed);
    assert_eq!(u(&with(None, Status::Cancelled)), Urgency::Closed);
}

#[test]
fn thuoc_ky_theo_doi() {
    let (s, e) = (day(2026, 12, 1), day(2026, 12, 31));
    let mk = |recv: Option<CivilDate>, status, done: Option<CivilDate>| Document {
        received_on: recv,
        status,
        done_on: done,
        ..doc("x", "")
    };
    assert!(
        in_period(&mk(Some(day(2026, 12, 5)), Status::Done, None), s, e),
        "giao trong kỳ"
    );
    assert!(
        in_period(&mk(Some(day(2026, 11, 5)), Status::New, None), s, e),
        "giao trước, còn mở"
    );
    assert!(
        in_period(&mk(None, Status::InProgress, None), s, e),
        "không ngày, còn mở"
    );
    assert!(
        in_period(
            &mk(Some(day(2026, 11, 5)), Status::Done, Some(day(2026, 12, 2))),
            s,
            e
        ),
        "xong trong kỳ"
    );
    assert!(!in_period(
        &mk(Some(day(2026, 11, 5)), Status::Done, Some(day(2026, 11, 30))),
        s,
        e
    ));
    assert!(
        !in_period(&mk(Some(day(2027, 1, 2)), Status::New, None), s, e),
        "giao sau kỳ"
    );
    // Không ngày nhận ⇒ dùng ngày ban hành.
    let issued = Document {
        issued_on: Some(day(2027, 1, 1)),
        ..doc("x", "")
    };
    assert!(!in_period(&issued, s, e));
    // Rà độc lập GV2: giao trước kỳ, xong SAU kỳ ⇒ suốt kỳ còn mở ⇒ thuộc kỳ (xuất lại kỳ đã qua).
    assert!(in_period(
        &mk(Some(day(2026, 11, 5)), Status::Done, Some(day(2027, 1, 10))),
        s,
        e
    ));
    assert!(
        in_period(&mk(Some(day(2026, 11, 5)), Status::Done, None), s, e),
        "đã xong không ngày xong, giao trước kỳ"
    );
    assert!(
        !in_period(&mk(None, Status::Done, None), s, e),
        "không ngày nào ⇒ không lặp ở mọi kỳ"
    );
}

#[test]
fn ten_trang_tinh_hop_le_excel() {
    assert_eq!(sheet_base("  Nguyễn  Văn A "), "Nguyễn  Văn A");
    assert_eq!(sheet_base("a/b\\c[d]e:f*g?h"), "abcdefgh");
    assert_eq!(sheet_base("'Trần B'"), "Trần B");
    assert_eq!(sheet_base(""), UNASSIGNED_SHEET);
    assert_eq!(sheet_base("[]/?"), UNASSIGNED_SHEET);
    assert_eq!(sheet_base("History"), "History (1)");
    assert_eq!(
        sheet_base("\u{202e}Lê C\u{200b}"),
        "Lê C",
        "bỏ ký tự đảo chiều/vô hình"
    );
    let long = "Nguyễn Thị Phương Thảo Hoàng Minh Châu";
    assert_eq!(sheet_base(long).chars().count(), 31);
    let mut used = Vec::new();
    assert_eq!(unique_sheet("Lê C", &mut used), "Lê C");
    assert_eq!(
        unique_sheet("LÊ C", &mut used),
        "LÊ C (2)",
        "Excel không phân biệt hoa thường"
    );
    assert_eq!(unique_sheet("Lê C", &mut used), "Lê C (3)");
    let a = unique_sheet(&sheet_base(long), &mut used);
    let b = unique_sheet(&sheet_base(long), &mut used);
    assert_ne!(a, b);
    assert!(b.chars().count() <= 31 && b.ends_with(" (2)"));
}

fn sample() -> Vec<Document> {
    vec![
        Document {
            number: "13725/STC-NSX".into(),
            issued_on: Some(day(2026, 12, 4)),
            received_on: Some(day(2026, 12, 5)),
            leader: "Phó Chủ tịch Lê D".into(),
            department: "Phòng Kinh tế".into(),
            co_departments: "Văn phòng; Phòng Văn hoá".into(),
            due_on: Some(day(2026, 12, 10)),
            status: Status::InProgress,
            expected_output: "Báo cáo".into(),
            remark: "Gấp".into(),
            ..doc("Rà soát kinh phí năm 2026", "Trần B")
        },
        Document {
            number: "88/UBND".into(),
            issued_on: Some(day(2026, 12, 1)),
            due_on: Some(day(2026, 12, 18)),
            ..doc("=HYPERLINK(\"http://x.invalid\")", "Trần B")
        },
        Document {
            due_on: None,
            ..doc("Chưa giao ai", "")
        },
        Document {
            status: Status::Done,
            done_on: Some(day(2026, 12, 3)),
            ..doc("Đã xong trong kỳ", "An C")
        },
        // Giao sau kỳ ⇒ không vào bảng.
        Document {
            received_on: Some(day(2027, 1, 3)),
            ..doc("Kỳ sau", "An C")
        },
    ]
}

#[test]
fn xuat_dung_mau_moi_can_bo_mot_trang_va_nhap_lai_duoc() {
    let docs = sample();
    let bytes = export_tracking_xlsx(&docs, &opts()).unwrap();
    let t = read_table(&bytes).unwrap();
    assert_eq!(
        t.sheets,
        ["An C", "Trần B", UNASSIGNED_SHEET],
        "sắp theo tên, Chưa giao cuối"
    );
    assert_eq!(t.headers, HEADERS.map(str::to_owned).to_vec());
    let mapping = guess_mapping(&t.headers);
    let plan = plan_import(&t, &mapping, Direction::Incoming, &HashSet::new()).unwrap();
    assert!(
        plan.issues.is_empty(),
        "dòng chữ ký/ngày ký không thành lỗi: {:?}",
        plan.issues
    );
    assert_eq!(plan.skipped, 3 * 3, "3 dòng chữ ký mỗi trang");
    let got: Vec<&Document> = plan.documents.iter().map(|(_, d)| d).collect();
    assert_eq!(got.len(), 4, "văn bản giao sau kỳ bị bỏ");
    let first = got.iter().find(|d| d.number == "13725/STC-NSX").unwrap();
    assert_eq!(first.issued_on, Some(day(2026, 12, 4)));
    assert_eq!(first.summary, "Rà soát kinh phí năm 2026");
    assert_eq!(first.leader, "Phó Chủ tịch Lê D");
    assert_eq!(first.department, "Phòng Kinh tế");
    assert_eq!(first.assignee, "Trần B");
    assert_eq!(first.co_departments, "Văn phòng; Phòng Văn hoá");
    assert_eq!(first.due_on, Some(day(2026, 12, 10)));
    assert_eq!(first.expected_output, "Báo cáo");
    assert_eq!(
        first.status,
        Status::InProgress,
        "\"Quá hạn\" nhập lại là đang xử lý"
    );
    assert_eq!(first.remark, "Gấp");
    assert!(
        got.iter()
            .any(|d| d.summary == "=HYPERLINK(\"http://x.invalid\")"),
        "chuỗi giống công thức giữ nguyên là chuỗi"
    );
    let done = got.iter().find(|d| d.summary == "Đã xong trong kỳ").unwrap();
    assert_eq!(done.status, Status::Done);
}

#[test]
fn o_van_ban_khong_bao_gio_la_cong_thuc() {
    let bytes = export_tracking_xlsx(&sample(), &opts()).unwrap();
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).unwrap();
        let name = f.name().unwrap().to_string();
        if name.starts_with("xl/worksheets/") {
            let mut s = String::new();
            std::io::Read::read_to_string(&mut f, &mut s).unwrap();
            assert!(!s.contains("<f>"), "{name} có công thức");
        }
    }
}

#[test]
fn khong_co_van_ban_van_co_mot_trang_trong() {
    let bytes = export_tracking_xlsx(&[], &opts()).unwrap();
    let t = read_table(&bytes).unwrap();
    let plan = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Incoming,
        &HashSet::new(),
    )
    .unwrap();
    assert!(
        plan.documents.is_empty() && plan.issues.is_empty(),
        "trang mẫu trống không sinh văn bản"
    );
    assert_eq!(t.sheets, [UNASSIGNED_SHEET]);
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    assert!(zip.by_name("xl/worksheets/sheet1.xml").is_ok());
    assert!(zip.by_name("xl/worksheets/sheet2.xml").is_err());
}

#[test]
fn qua_nhieu_can_bo_gop_trang() {
    let docs: Vec<Document> = (0..MAX_SHEETS + 5)
        .map(|i| doc(&format!("Việc {i}"), &format!("Cán bộ {i:03}")))
        .chain([doc("Không người", "")])
        .collect();
    let bytes = export_tracking_xlsx(&docs, &opts()).unwrap();
    let t = read_table(&bytes).unwrap();
    assert_eq!(t.sheets.len(), MAX_SHEETS + 2);
    assert_eq!(t.sheets[MAX_SHEETS], OTHERS_SHEET);
    assert_eq!(t.sheets[MAX_SHEETS + 1], UNASSIGNED_SHEET);
    assert_eq!(
        t.rows.len() - 3 * t.sheets.len(),
        docs.len(),
        "không mất dòng nào"
    );
}

#[test]
fn tham_so_sai_bi_tu_choi() {
    let mut o = opts();
    o.due_soon_days = MAX_DUE_SOON_DAYS + 1;
    assert!(export_tracking_xlsx(&[], &o).is_err());
    let mut o = opts();
    o.period = Period::Month { year: 2026, month: 0 };
    assert!(export_tracking_xlsx(&[], &o).is_err());
}

#[test]
fn dau_trang_lam_sach() {
    assert_eq!(clean_heading(" UBND\n xã\tA "), "UBND xã A");
    assert_eq!(clean_heading(&"x".repeat(500)).len(), MAX_HEADING_CHARS);
}

/// Ghi tệp mẫu cho bước CI mở bằng `openpyxl` (`scripts/kiem-xlsx-openpyxl.py`, PLAN GV2). Không đặt
/// `TMY_XLSX_MAU_DIR` ⇒ bỏ qua (chạy cục bộ không ghi tệp).
#[test]
fn ghi_tep_mau_cho_openpyxl() {
    let Some(dir) = std::env::var_os("TMY_XLSX_MAU_DIR") else {
        return;
    };
    let dir = std::path::PathBuf::from(dir);
    std::fs::create_dir_all(&dir).unwrap();
    let docs = sample();
    std::fs::write(
        dir.join("bang-theo-doi.xlsx"),
        export_tracking_xlsx(&docs, &opts()).unwrap(),
    )
    .unwrap();
    std::fs::write(
        dir.join("so-van-ban.xlsx"),
        crate::tabular::export_xlsx(&docs).unwrap(),
    )
    .unwrap();
}
