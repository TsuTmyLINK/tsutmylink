//! CRUD có kiểu, kiểm dữ liệu, tham chiếu, bia mộ, nhật ký thao tác, cài đặt.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

mod common;

use tmylink_core::{
    CivilDate, Direction, Document, Entity, Error, Group, Invalid, Note, Page, Reminder, Status, System, Unit,
};

fn system(group: Option<String>, name: &str) -> System {
    System {
        group_id: group,
        name: name.into(),
        url: "https://dichvucong.gov.vn".into(),
        ..System::default()
    }
}

#[test]
fn insert_get_update_delete_with_tombstone_and_audit() {
    let mut f = common::open();
    let s = &mut f.store;
    let unit = s
        .insert(&Unit {
            name: "UBND xã Mẫu (giả)".into(),
            ..Unit::default()
        })
        .unwrap();
    let group = s
        .insert(&Group {
            unit_id: Some(unit.id.clone()),
            name: "Bộ Y tế".into(),
            ..Group::default()
        })
        .unwrap();
    let sys = s
        .insert(&system(Some(group.id.clone()), "Hệ thống tiêm chủng"))
        .unwrap();
    assert_eq!(uuid_version(&sys.id), 7);
    assert_eq!(s.get::<System>(&sys.id).unwrap().unwrap(), sys);

    f.clock.set(common::T0 + 1000);
    let mut changed = sys.data.clone();
    changed.pinned = true;
    let sys2 = f.store.update(&sys.id, &changed).unwrap();
    assert!(sys2.hlc > sys.hlc);
    assert_eq!(sys2.created_ms, sys.created_ms);
    assert!(sys2.updated_ms > sys.updated_ms);
    assert!(sys2.data.pinned);

    f.store.delete::<System>(&sys.id).unwrap();
    assert!(f.store.get::<System>(&sys.id).unwrap().is_none());
    assert!(matches!(
        f.store.delete::<System>(&sys.id),
        Err(Error::NotFound {
            entity: Entity::System,
            ..
        })
    ));
    assert!(matches!(
        f.store.update(&sys.id, &changed),
        Err(Error::NotFound { .. })
    ));
    assert_eq!(f.store.list::<System>(Page::default()).unwrap().total, 0);

    // Bia mộ còn trong luồng đồng bộ, nội dung đã xoá trắng.
    let ch = f.store.changes_since(None, 100).unwrap();
    let tomb = ch.iter().find(|c| c.id == sys.id).unwrap();
    assert!(tomb.deleted && tomb.fields.is_empty());

    let log = f.store.audit_for(Entity::System, &sys.id).unwrap();
    let actions: Vec<&str> = log.iter().map(|a| a.action.as_str()).collect();
    assert_eq!(actions, ["delete", "update", "create"]);
    assert!(log.iter().all(|a| a.device == f.store.node().to_string()));
}

fn uuid_version(id: &str) -> u8 {
    u8::from_str_radix(&id[14..15], 16).unwrap()
}

#[test]
fn validation_and_references() {
    let mut f = common::open();
    let s = &mut f.store;
    let err = s.insert(&Unit::default()).unwrap_err();
    assert!(matches!(
        err,
        Error::Invalid {
            field: "name",
            reason: Invalid::Empty
        }
    ));
    assert_eq!(err.code(), "record.invalid");
    let err = s
        .insert(&Unit {
            name: "x".repeat(201),
            ..Unit::default()
        })
        .unwrap_err();
    assert!(matches!(
        err,
        Error::Invalid {
            field: "name",
            reason: Invalid::TooLong { max: 200 }
        }
    ));
    let err = s
        .insert(&System {
            url: "http://a.vn".into(),
            ..system(None, "A")
        })
        .unwrap_err();
    assert!(matches!(err, Error::Invalid { field: "url", .. }));
    let err = s
        .insert(&system(Some("0190e000-0000-7000-8000-000000000000".into()), "A"))
        .unwrap_err();
    assert!(matches!(err, Error::BrokenReference { field: "group_id" }));
    assert_eq!(err.code(), "record.broken_reference");
    let err = s
        .insert(&Document {
            summary: "x".into(),
            priority: 5,
            ..Document::default()
        })
        .unwrap_err();
    assert!(matches!(
        err,
        Error::Invalid {
            field: "priority",
            reason: Invalid::OutOfRange
        }
    ));
    let err = s.insert(&Reminder {
        title: "Nhắc".into(),
        document_id: Some("x".into()),
        ..Reminder::default()
    });
    assert!(matches!(
        err,
        Err(Error::BrokenReference { field: "document_id" })
    ));
    let doc = s
        .insert(&Document {
            summary: "Văn bản giả".into(),
            ..Document::default()
        })
        .unwrap();
    let sys = s.insert(&system(None, "B")).unwrap();
    let note = s
        .insert(&Note {
            document_id: Some(doc.id.clone()),
            system_id: Some(sys.id.clone()),
            body: "Ghi chú".into(),
        })
        .unwrap();
    assert_eq!(note.data.body, "Ghi chú");
    s.delete::<Document>(&doc.id).unwrap();
    let err = s.insert(&Note {
        document_id: Some(doc.id.clone()),
        system_id: None,
        body: "x".into(),
    });
    assert!(
        matches!(err, Err(Error::BrokenReference { field: "document_id" })),
        "tham chiếu bản ghi đã xoá"
    );
}

#[test]
fn text_is_stored_nfc() {
    let mut f = common::open();
    let nfd = "Ho\u{302}\u{323}i \u{111}o\u{302}\u{300}ng"; // "Hội đồng" dạng tổ hợp
    let u = f
        .store
        .insert(&Unit {
            name: nfd.into(),
            ..Unit::default()
        })
        .unwrap();
    assert_eq!(u.data.name, "Hội đồng");
}

#[test]
fn list_orders_and_pages() {
    let mut f = common::open();
    for (i, name) in ["Gamma", "Alpha", "Beta"].iter().enumerate() {
        f.store
            .insert(&Group {
                name: (*name).into(),
                sort_order: i64::try_from(i % 2).unwrap(),
                ..Group::default()
            })
            .unwrap();
    }
    let names: Vec<String> = f
        .store
        .list::<Group>(Page::default())
        .unwrap()
        .items
        .into_iter()
        .map(|g| g.data.name)
        .collect();
    assert_eq!(names, ["Beta", "Gamma", "Alpha"]);
    for i in 0..25 {
        f.clock.set(common::T0 + i);
        f.store
            .insert(&Reminder {
                title: format!("Nhắc {i}"),
                remind_at_ms: 100 - i64::try_from(i).unwrap(),
                ..Reminder::default()
            })
            .unwrap();
    }
    let p = f.store.list::<Reminder>(Page::new(3, 10).unwrap()).unwrap();
    assert_eq!((p.total, p.items.len(), p.pages()), (25, 5, 3));
    assert_eq!(p.items.last().unwrap().data.title, "Nhắc 0");
    let docs = f.store.list::<Document>(Page::default()).unwrap();
    assert_eq!(docs.total, 0);
}

#[test]
fn settings_roundtrip() {
    let mut f = common::open();
    assert_eq!(f.store.setting("ui.theme").unwrap(), None);
    f.store.set_setting("ui.theme", "toi").unwrap();
    f.store.set_setting("ui.theme", "sang").unwrap();
    assert_eq!(f.store.setting("ui.theme").unwrap().as_deref(), Some("sang"));
    f.store.delete_setting("ui.theme").unwrap();
    assert_eq!(f.store.setting("ui.theme").unwrap(), None);
    f.store.set_setting("ui.theme", "lai").unwrap();
    assert_eq!(f.store.setting("ui.theme").unwrap().as_deref(), Some("lai"));
    for bad in ["", "UI", "a b", &"x".repeat(65)] {
        assert!(f.store.set_setting(bad, "v").is_err(), "{bad}");
    }
    assert!(matches!(
        f.store.delete_setting("khong.co"),
        Err(Error::NotFound { .. })
    ));
    let log = f.store.audit_for(Entity::Setting, "ui.theme").unwrap();
    assert_eq!(
        log.iter().map(|a| a.action.as_str()).collect::<Vec<_>>(),
        ["create", "delete", "update", "create"]
    );
}

#[test]
fn document_fields_roundtrip() {
    let mut f = common::open();
    let d = Document {
        direction: Direction::Outgoing,
        number: "12/GIA-UBND".into(),
        issued_on: Some(CivilDate::new(2026, 12, 1).unwrap()),
        received_on: None,
        issuer: "UBND xã (giả)".into(),
        summary: "V/v báo cáo (giả)".into(),
        assignee: "Trần Thị B".into(),
        department: "Văn phòng".into(),
        due_on: Some(CivilDate::new(2026, 12, 15).unwrap()),
        status: Status::InProgress,
        priority: 2,
        done_on: None,
        ..Document::default()
    };
    let s = f.store.insert(&d).unwrap();
    assert_eq!(f.store.get::<Document>(&s.id).unwrap().unwrap().data, d);
}

#[test]
fn insert_many_is_atomic() {
    let mut f = common::open();
    let ok: Vec<Document> = (0..3)
        .map(|i| Document {
            summary: format!("Lô {i} (giả)"),
            ..Document::default()
        })
        .collect();
    let ids = f.store.insert_many(&ok).unwrap();
    assert_eq!(ids.len(), 3);
    assert_eq!(
        f.store.get::<Document>(&ids[2]).unwrap().unwrap().data.summary,
        "Lô 2 (giả)"
    );
    let mut bad = ok.clone();
    bad[1].summary = String::new();
    assert!(f.store.insert_many(&bad).is_err());
    assert_eq!(
        f.store.list::<Document>(Page::default()).unwrap().total,
        3,
        "lô lỗi không ghi bản nào"
    );
    assert_eq!(f.store.insert_many::<Document>(&[]).unwrap().len(), 0);
    let hlcs: Vec<String> = ids
        .iter()
        .map(|id| f.store.get::<Document>(id).unwrap().unwrap().hlc)
        .collect();
    assert!(hlcs.windows(2).all(|w| w[0] < w[1]));
}
