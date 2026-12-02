//! LWW theo HLC + bia mộ giữa hai thiết bị (ADR-0004 mục 4).
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

mod common;

use serde_json::Value;
use tmylink_core::hlc::MAX_DRIFT_MS;
use tmylink_core::{Change, Document, DocumentFilter, DocumentSort, Entity, Error, Page, Store};

fn sync(from: &Store, to: &mut Store) -> tmylink_core::ApplyReport {
    let ch = from.changes_since(None, 5000).unwrap();
    let r = to.apply_changes(&ch).unwrap();
    to.apply_audit(&from.audit_since(None, 5000).unwrap()).unwrap();
    r
}

fn doc(summary: &str) -> Document {
    Document {
        summary: summary.into(),
        ..Document::default()
    }
}

fn search(s: &Store, q: &str) -> u64 {
    let f = DocumentFilter {
        text: Some(q.into()),
        ..DocumentFilter::default()
    };
    s.query_documents(&f, DocumentSort::Relevance, false, Page::default())
        .unwrap()
        .total
}

#[test]
fn converges_last_writer_wins() {
    let mut a = common::open();
    let mut b = common::open();
    let d = a.store.insert(&doc("Báo cáo đất đai (giả)")).unwrap();
    let r = sync(&a.store, &mut b.store);
    assert_eq!((r.applied, r.skipped), (1, 0));
    assert_eq!(
        search(&b.store, "dat dai"),
        1,
        "FTS phải cập nhật khi nhận thay đổi"
    );

    // Lặp lại: không tạo bản sao.
    let r = sync(&a.store, &mut b.store);
    assert_eq!((r.applied, r.skipped), (0, 1));

    // Hai bên cùng sửa; B sửa sau (giờ muộn hơn) ⇒ B thắng ở cả hai phía.
    a.clock.set(common::T0 + 1000);
    a.store.update(&d.id, &doc("Bản của A")).unwrap();
    b.clock.set(common::T0 + 2000);
    b.store.update(&d.id, &doc("Bản của B")).unwrap();
    sync(&a.store, &mut b.store);
    sync(&b.store, &mut a.store);
    for s in [&a.store, &b.store] {
        assert_eq!(
            s.get::<Document>(&d.id).unwrap().unwrap().data.summary,
            "Bản của B"
        );
        assert_eq!(search(s, "ban cua a"), 0);
        assert_eq!(search(s, "ban cua b"), 1);
    }
    // Nhật ký hợp đủ từ hai thiết bị, không trùng.
    let la = a.store.audit_for(Entity::Document, &d.id).unwrap();
    let lb = b.store.audit_for(Entity::Document, &d.id).unwrap();
    assert_eq!(la, lb);
    assert_eq!(la.len(), 3);
}

#[test]
fn tombstone_wins_when_newer_and_old_update_cannot_resurrect() {
    let mut a = common::open();
    let mut b = common::open();
    let d = a.store.insert(&doc("Sẽ bị xoá (giả)")).unwrap();
    sync(&a.store, &mut b.store);
    b.clock.set(common::T0 + 500);
    b.store.update(&d.id, &doc("B sửa trước")).unwrap();
    a.clock.set(common::T0 + 900);
    a.store.delete::<Document>(&d.id).unwrap();
    sync(&a.store, &mut b.store);
    sync(&b.store, &mut a.store);
    for s in [&a.store, &b.store] {
        assert!(s.get::<Document>(&d.id).unwrap().is_none());
        assert_eq!(search(s, "sua"), 0);
    }
    // Bia mộ ở B không còn nội dung.
    let tomb = b
        .store
        .changes_since(None, 10)
        .unwrap()
        .into_iter()
        .find(|c| c.id == d.id)
        .unwrap();
    assert!(tomb.deleted && tomb.fields.is_empty());
}

#[test]
fn changes_since_is_incremental() {
    let mut a = common::open();
    a.store.insert(&doc("Một")).unwrap();
    let first = a.store.changes_since(None, 10).unwrap();
    let mark = first.last().unwrap().hlc.clone();
    a.store.insert(&doc("Hai")).unwrap();
    a.store.set_setting("ui.lang", "vi").unwrap();
    let next = a.store.changes_since(Some(&mark), 10).unwrap();
    assert_eq!(next.len(), 2);
    assert!(next.windows(2).all(|w| w[0].hlc < w[1].hlc));
    assert_eq!(a.store.changes_since(Some(&mark), 1).unwrap().len(), 1);
    assert!(a.store.changes_since(Some("rac"), 10).is_err());
    let audit = a.store.audit_since(Some(&mark), 10).unwrap();
    assert_eq!(audit.len(), 2);
}

fn valid_change() -> Change {
    let mut s = common::open();
    let d = s.store.insert(&doc("Hợp lệ")).unwrap();
    s.store
        .changes_since(None, 10)
        .unwrap()
        .into_iter()
        .find(|c| c.id == d.id)
        .unwrap()
}

#[test]
fn invalid_batches_are_rejected_atomically() {
    let mut b = common::open();
    let good = valid_change();
    let mutate = |f: &dyn Fn(&mut Change)| {
        let mut c = good.clone();
        f(&mut c);
        vec![good.clone(), c]
    };
    let cases: Vec<Vec<Change>> = vec![
        mutate(&|c| c.hlc = "khong-phai-hlc".into()),
        mutate(&|c| c.id = "../../etc".into()),
        mutate(&|c| {
            c.fields.insert("status".into(), Value::String("bi_mat".into()));
        }),
        mutate(&|c| {
            c.fields.insert("summary".into(), Value::String(String::new()));
        }),
        mutate(&|c| {
            c.fields.insert("cot_la".into(), Value::Bool(true));
        }),
        mutate(&|c| {
            c.fields.remove("number");
        }),
        mutate(&|c| {
            c.fields
                .insert("due_on".into(), Value::String("2026-02-30".into()));
        }),
        mutate(&|c| {
            c.deleted = true;
        }),
        mutate(&|c| {
            c.entity = Entity::System;
        }),
        mutate(&|c| {
            c.entity = Entity::Setting;
            c.id = "Sai Khoa".into();
        }),
    ];
    for (i, batch) in cases.iter().enumerate() {
        assert!(
            b.store.apply_changes(batch).is_err(),
            "trường hợp {i} phải bị từ chối"
        );
        assert_eq!(
            b.store.list::<Document>(Page::default()).unwrap().total,
            0,
            "trường hợp {i} đã ghi một phần"
        );
    }
    // Một hệ thống nhận được với URL không phải https bị từ chối.
    let mut c = common::open();
    let sys = c
        .store
        .insert(&tmylink_core::System {
            name: "X".into(),
            url: "https://a.vn".into(),
            ..Default::default()
        })
        .unwrap();
    let mut ch = c
        .store
        .changes_since(None, 10)
        .unwrap()
        .into_iter()
        .find(|x| x.id == sys.id)
        .unwrap();
    ch.fields
        .insert("url".into(), Value::String("javascript:alert(1)".into()));
    assert!(matches!(
        b.store.apply_changes(&[ch]),
        Err(Error::Invalid { field: "url", .. })
    ));
    assert!(b.store.apply_changes(&vec![good.clone(); 5001]).is_err());
    assert_eq!(b.store.apply_changes(&[good]).unwrap().applied, 1);
}

#[test]
fn clock_drift_rejected() {
    let mut a = common::open();
    let mut b = common::open();
    a.clock.set(common::T0 + MAX_DRIFT_MS + 60_000);
    a.store.insert(&doc("Từ tương lai")).unwrap();
    let err = b
        .store
        .apply_changes(&a.store.changes_since(None, 10).unwrap())
        .unwrap_err();
    assert!(matches!(err, Error::ClockDrift { .. }));
    assert_eq!(err.code(), "sync.clock_drift");
    assert_eq!(b.store.list::<Document>(Page::default()).unwrap().total, 0);
    // Sau khi B chỉnh giờ đúng thì nhận được, và thay đổi cục bộ kế tiếp của B mới hơn.
    b.clock.set(common::T0 + MAX_DRIFT_MS + 60_000);
    b.store
        .apply_changes(&a.store.changes_since(None, 10).unwrap())
        .unwrap();
    b.clock.set(common::T0);
    let mine = b.store.insert(&doc("Sau")).unwrap();
    assert!(
        mine.hlc > a.store.changes_since(None, 10).unwrap()[0].hlc,
        "HLC không lùi khi giờ máy lùi"
    );
}

#[test]
fn bad_audit_rejected() {
    let mut a = common::open();
    let mut b = common::open();
    a.store.insert(&doc("Nhật ký")).unwrap();
    let mut log = a.store.audit_since(None, 10).unwrap();
    assert_eq!(b.store.apply_audit(&log).unwrap(), 1);
    assert_eq!(b.store.apply_audit(&log).unwrap(), 0);
    log[0].device = "0000000000000000".into();
    assert!(b.store.apply_audit(&log).is_err());
    let mut log2 = a.store.audit_since(None, 10).unwrap();
    log2[0].action = "drop".into();
    assert!(b.store.apply_audit(&log2).is_err());
    let mut log3 = a.store.audit_since(None, 10).unwrap();
    log3[0].entity = "sqlite_schema".into();
    assert!(b.store.apply_audit(&log3).is_err());
    let mut log4 = a.store.audit_since(None, 10).unwrap();
    log4[0].hlc = "x".into();
    assert!(b.store.apply_audit(&log4).is_err());
}
