//! Nháp biểu mẫu sửa dở trước khi tự cập nhật (APP_INTEGRITY 2.7 bước 4, DP-0003 M3b).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use common::open;
use tmylink_core::draft::DRAFT_MAX_BYTES;
use tmylink_core::{Error, Invalid};

#[test]
fn put_take_once() {
    let mut f = open();
    assert_eq!(f.store.take_draft("document_form").unwrap(), None);
    f.store
        .put_draft("document_form", r#"{"v":1,"number":"12/UBND"}"#)
        .unwrap();
    f.store
        .put_draft("document_form", r#"{"v":1,"number":"13/UBND"}"#)
        .unwrap();
    assert_eq!(
        f.store.take_draft("document_form").unwrap().as_deref(),
        Some(r#"{"v":1,"number":"13/UBND"}"#)
    );
    // Đọc một lần: lần mở sau không hiện lại.
    assert_eq!(f.store.take_draft("document_form").unwrap(), None);
}

#[test]
fn clear_and_slots_are_separate() {
    let mut f = open();
    f.store.put_draft("a", "1").unwrap();
    f.store.put_draft("b", "2").unwrap();
    f.store.clear_draft("a").unwrap();
    assert_eq!(f.store.take_draft("a").unwrap(), None);
    assert_eq!(f.store.take_draft("b").unwrap().as_deref(), Some("2"));
}

#[test]
fn limits() {
    let mut f = open();
    let big = "x".repeat(DRAFT_MAX_BYTES + 1);
    assert!(matches!(
        f.store.put_draft("a", &big),
        Err(Error::Invalid {
            field: "draft",
            reason: Invalid::TooLong { .. }
        })
    ));
    f.store.put_draft("a", &big[1..]).unwrap();
    // Tên ô không được chạm khoá `meta` khác (hlc, node, migration...).
    assert!(f.store.put_draft("", "x").is_err());
    assert!(f.store.take_draft("HLC").is_err());
}

#[test]
fn drafts_do_not_touch_hlc_or_records() {
    let mut f = open();
    let hlc = f.store.max_hlc().unwrap();
    let changes = f.store.changes_since(None, 100).unwrap().len();
    let audit = f.store.all_audit().unwrap().len();
    f.store.put_draft("document_form", "{}").unwrap();
    // Không ghi nhật ký đồng bộ/kiểm toán ⇒ không sang máy khác, không vào `.tsubak`.
    assert_eq!(f.store.max_hlc().unwrap(), hlc);
    assert_eq!(f.store.changes_since(None, 100).unwrap().len(), changes);
    assert_eq!(f.store.all_audit().unwrap().len(), audit);
}
