//! Tìm kiếm tiếng Việt có/không dấu, lọc, sắp, phân trang; Ctrl+K hệ thống.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

mod common;

#[path = "../benches/support/fake.rs"]
mod fake;

use tmylink_core::{
    CivilDate, Direction, Document, DocumentFilter, DocumentSort, Page, Status, Store, System,
};

fn find(s: &Store, f: &DocumentFilter, sort: DocumentSort, desc: bool) -> Vec<Document> {
    s.query_documents(f, sort, desc, Page::new(1, 200).unwrap())
        .unwrap()
        .items
        .into_iter()
        .map(|d| d.data)
        .collect()
}

fn text(q: &str) -> DocumentFilter {
    DocumentFilter {
        text: Some(q.into()),
        ..DocumentFilter::default()
    }
}

#[test]
fn accent_insensitive_prefix_search() {
    let mut f = common::open();
    fake::fill(&mut f.store, 120);
    let s = &f.store;
    let n = |q: &str| find(s, &text(q), DocumentSort::Relevance, false).len();
    // "hỗ trợ kinh phí" có ở 10/120 (chủ đề thứ 10 trong 12).
    assert_eq!(n("ho tro"), 10);
    assert_eq!(n("hỗ trợ"), 10);
    assert_eq!(n("HỖ TRỢ"), 10);
    assert_eq!(n("hô tro"), 0, "gõ có dấu thì khớp đúng dấu");
    assert_eq!(n("ho tro ki"), 10, "khớp tiền tố khi đang gõ");
    assert!(n("ho tr") > n("ho tro"), "tiền tố ngắn khớp rộng hơn");
    assert_eq!(n("kinh ho"), 10, "thứ tự từ không quan trọng");
    assert_eq!(n("nguyen van a"), 24);
    assert_eq!(n("1/GIA"), n("1 gia"));
    assert_eq!(n("ubnd"), 40 + 20, "số ký hiệu (40) + cơ quan 'UBND tỉnh' (20)");
    assert_eq!(n("khong co tu nay"), 0);
    // Ô tìm chỉ có dấu câu ⇒ không lọc.
    assert_eq!(n("  ;; "), 120);
    assert_eq!(n("h"), 120, "dưới MIN_QUERY_LENGTH ⇒ không lọc theo chữ");
    // Ký tự đặc biệt FTS5 không phá truy vấn.
    assert_eq!(n("\"ho* OR tro\" NEAR("), 0);
    let nfd: String = "Đề nghị hỗ trợ".chars().collect();
    assert_eq!(n(&nfd), 10);
    let decomposed = "đe\u{302}\u{300} nghi\u{323}";
    assert_eq!(n(decomposed), 10, "truy vấn dạng tổ hợp (NFD)");
}

#[test]
fn filters_sort_and_pages() {
    let mut f = common::open();
    fake::fill(&mut f.store, 200);
    let s = &f.store;
    let today = CivilDate::new(2026, 7, 1).unwrap();
    let overdue = find(
        s,
        &DocumentFilter {
            overdue_on: Some(today),
            ..Default::default()
        },
        DocumentSort::DueOn,
        false,
    );
    assert_ne!(overdue.len(), 0);
    assert!(
        overdue
            .iter()
            .all(|d| d.due_on.unwrap() < today && matches!(d.status, Status::New | Status::InProgress))
    );
    assert!(overdue.windows(2).all(|w| w[0].due_on <= w[1].due_on));

    let out = DocumentFilter {
        direction: Some(Direction::Outgoing),
        statuses: vec![Status::Done],
        assignee: Some("Lê Văn C".into()),
        ..Default::default()
    };
    let r = find(s, &out, DocumentSort::IssuedOn, true);
    assert_ne!(r.len(), 0);
    assert!(
        r.iter().all(|d| d.direction == Direction::Outgoing
            && d.status == Status::Done
            && d.assignee == "Lê Văn C")
    );
    assert!(r.windows(2).all(|w| w[0].issued_on >= w[1].issued_on));

    let range = DocumentFilter {
        due_from: Some(CivilDate::new(2026, 3, 1).unwrap()),
        due_to: Some(CivilDate::new(2026, 3, 31).unwrap()),
        ..Default::default()
    };
    let r = find(s, &range, DocumentSort::DueOn, false);
    assert!(
        !r.is_empty()
            && r.iter()
                .all(|d| d.due_on.unwrap().to_string().starts_with("2026-03"))
    );

    // Không hạn xếp cuối khi sắp theo hạn.
    let all = find(s, &DocumentFilter::default(), DocumentSort::DueOn, false);
    let first_none = all.iter().position(|d| d.due_on.is_none()).unwrap();
    assert!(all[first_none..].iter().all(|d| d.due_on.is_none()));

    let p = s
        .query_documents(
            &DocumentFilter::default(),
            DocumentSort::Number,
            false,
            Page::new(2, 50).unwrap(),
        )
        .unwrap();
    assert_eq!((p.total, p.items.len(), p.pages()), (200, 50, 4));
    let upd = find(s, &text("tiem chung"), DocumentSort::Updated, true);
    assert!(upd.iter().all(|d| d.summary.contains("tiêm chủng")));
    let rel_without_text = find(s, &DocumentFilter::default(), DocumentSort::Relevance, false);
    assert_eq!(rel_without_text.len(), 200);
}

#[test]
fn deleted_and_updated_documents_leave_index() {
    let mut f = common::open();
    let d = f
        .store
        .insert(&Document {
            summary: "Quyết định khen thưởng (giả)".into(),
            ..Document::default()
        })
        .unwrap();
    assert_eq!(
        find(&f.store, &text("khen thuong"), DocumentSort::Relevance, false).len(),
        1
    );
    f.store
        .update(
            &d.id,
            &Document {
                summary: "Quyết định điều động (giả)".into(),
                ..Document::default()
            },
        )
        .unwrap();
    assert_eq!(
        find(&f.store, &text("khen"), DocumentSort::Relevance, false).len(),
        0
    );
    assert_eq!(
        find(&f.store, &text("dieu dong"), DocumentSort::Relevance, false).len(),
        1
    );
    f.store.delete::<Document>(&d.id).unwrap();
    assert_eq!(
        find(&f.store, &text("dieu dong"), DocumentSort::Relevance, false).len(),
        0
    );
}

#[test]
fn command_palette_systems() {
    let mut f = common::open();
    let mk = |name: &str, url: &str, pinned: bool, order: i64| System {
        name: name.into(),
        url: url.into(),
        pinned,
        sort_order: order,
        description: "Hệ thống giả để kiểm thử".into(),
        ..System::default()
    };
    for s in [
        mk(
            "Cổng dịch vụ công quốc gia",
            "https://dichvucong.gov.vn",
            false,
            1,
        ),
        mk("Hệ thống quản lý văn bản", "https://qlvb.example.vn", true, 2),
        mk("Phần mềm hộ tịch", "https://hotich.example.vn", false, 0),
    ] {
        f.store.insert(&s).unwrap();
    }
    let names = |q: &str| -> Vec<String> {
        f.store
            .search_systems(q, 10)
            .unwrap()
            .into_iter()
            .map(|s| s.data.name)
            .collect()
    };
    assert_eq!(names("dich vu cong"), ["Cổng dịch vụ công quốc gia"]);
    assert_eq!(names("hộ tịch"), ["Phần mềm hộ tịch"]);
    assert_eq!(names("hotich"), ["Phần mềm hộ tịch"], "khớp theo tên miền");
    assert_eq!(
        names("he thong")[0],
        "Hệ thống quản lý văn bản",
        "mục ghim lên đầu"
    );
    assert_eq!(
        names(""),
        [
            "Hệ thống quản lý văn bản",
            "Phần mềm hộ tịch",
            "Cổng dịch vụ công quốc gia"
        ]
    );
    assert_eq!(f.store.search_systems("", 1).unwrap().len(), 1);
}

/// Bảng đôn đốc (GV2): lọc theo lãnh đạo chỉ đạo / phòng chủ trì / chưa có hạn + giá trị cho ô lọc.
#[test]
fn loc_bang_don_doc_va_gia_tri_o_loc() {
    use tmylink_core::DocumentColumn;
    let mut f = common::open();
    fake::fill(&mut f.store, 30);
    let mut mk = |summary: &str, leader: &str, dept: &str, due: Option<CivilDate>| {
        let mut d = fake::document(0);
        d.summary = summary.into();
        d.leader = leader.into();
        d.department = dept.into();
        d.due_on = due;
        f.store.insert(&d).unwrap();
    };
    mk("Việc Ạ", "Phó Chủ tịch Ạ", "Phòng Kinh tế", None);
    mk(
        "Việc B",
        "Chủ tịch B",
        "Phòng Kinh tế",
        CivilDate::new(2027, 1, 5).ok(),
    );
    mk(
        "Việc C",
        "Phó Chủ tịch Ạ",
        "Văn phòng",
        CivilDate::new(2027, 1, 6).ok(),
    );
    let s = &f.store;
    let by = |f: DocumentFilter| find(s, &f, DocumentSort::DueOn, false);
    let r = by(DocumentFilter {
        leader: Some("Phó Chủ tịch Ạ".into()),
        ..Default::default()
    });
    assert_eq!(r.len(), 2);
    let r = by(DocumentFilter {
        department: Some("Phòng Kinh tế".into()),
        no_due: true,
        ..Default::default()
    });
    assert_eq!(
        r.iter().map(|d| d.summary.as_str()).collect::<Vec<_>>(),
        ["Việc Ạ"]
    );
    let none = by(DocumentFilter {
        no_due: true,
        ..Default::default()
    });
    assert!(!none.is_empty() && none.iter().all(|d| d.due_on.is_none()));
    assert_eq!(
        s.document_values(DocumentColumn::Leader).unwrap(),
        ["Chủ tịch B", "Phó Chủ tịch Ạ"],
        "không trùng, bỏ rỗng, sắp không dấu"
    );
    let depts = s.document_values(DocumentColumn::Department).unwrap();
    assert_eq!(depts, ["Phòng Kinh tế", "Văn phòng", "Văn phòng (giả)"]);
    assert_ne!(s.document_values(DocumentColumn::Assignee).unwrap().len(), 0);
}
