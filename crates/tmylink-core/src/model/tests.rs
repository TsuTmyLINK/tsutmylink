use serde_json::Value;

use super::*;

fn keys<T: Serialize>(v: &T) -> Vec<String> {
    match serde_json::to_value(v).unwrap() {
        Value::Object(m) => m.keys().cloned().collect(),
        _ => unreachable!(),
    }
}

fn cols(e: Entity) -> Vec<String> {
    let mut c: Vec<String> = e.columns().iter().map(|c| c.name.to_owned()).collect();
    c.sort();
    c
}

#[test]
fn serde_fields_match_columns() {
    let sorted = |mut v: Vec<String>| {
        v.sort();
        v
    };
    assert_eq!(sorted(keys(&Unit::default())), cols(Entity::Unit));
    assert_eq!(sorted(keys(&Group::default())), cols(Entity::Group));
    assert_eq!(sorted(keys(&System::default())), cols(Entity::System));
    assert_eq!(sorted(keys(&Document::default())), cols(Entity::Document));
    assert_eq!(sorted(keys(&Reminder::default())), cols(Entity::Reminder));
    assert_eq!(sorted(keys(&Note::default())), cols(Entity::Note));
    for e in Entity::ALL {
        assert_eq!(Entity::from_name(e.table()).unwrap(), e);
        for f in e.fts_columns() {
            assert!(e.columns().iter().any(|c| c.name == *f));
        }
    }
    assert!(Entity::from_name("sqlite_schema").is_err());
}

#[test]
fn civil_date() {
    assert_eq!(
        "2026-02-28".parse::<CivilDate>().unwrap().to_string(),
        "2026-02-28"
    );
    assert!("2024-02-29".parse::<CivilDate>().is_ok());
    assert!("1900-02-29".parse::<CivilDate>().is_err());
    assert!("2000-02-29".parse::<CivilDate>().is_ok());
    for bad in [
        "2026-2-28",
        "2026-13-01",
        "2026-04-31",
        "2026-00-10",
        "1899-12-31",
        "2026/01/01",
        "+026-01-01",
    ] {
        assert!(bad.parse::<CivilDate>().is_err(), "{bad}");
    }
    let d = CivilDate::new(2026, 12, 2).unwrap();
    assert_eq!(serde_json::to_string(&d).unwrap(), "\"2026-12-02\"");
    assert_eq!(serde_json::from_str::<CivilDate>("\"2026-12-02\"").unwrap(), d);
    assert!(serde_json::from_str::<CivilDate>("\"2026-12-32\"").is_err());
    assert!(CivilDate::new(2026, 1, 1).unwrap() < d);
}

#[test]
fn luu_lien_ket_chat_hon_dong_bo() {
    for ok in [
        "https://dvc.angiang.gov.vn",
        "https://a.b:8443/x?y#z",
        "https://a.vn/tra-cứu",
    ] {
        check_openable_url(ok).unwrap();
    }
    for bad in [
        "https://a..vn",
        "https://xn--80ak6aa92e.com/",
        "https://XN--80ak6aa92e.com/",
        "https://a.vn:0/",
        "https://a.vn:99999/",
        "https://a.vn/\\x",
        "https://a.vn/\u{202e}x",
    ] {
        assert!(check_openable_url(bad).is_err(), "{bad}");
        // Luật đồng bộ giữ nguyên.
        check_https_url(bad).unwrap();
    }
    let s = System {
        url: "https://a..vn".into(),
        ..System::default()
    };
    assert!(s.check().is_ok() && s.check_on_save(None).is_err());
    let pinned = System {
        pinned: true,
        ..s.clone()
    };
    assert!(
        pinned.check_on_save(Some(&s)).is_ok(),
        "URL không đổi thì không kiểm lại"
    );
    let doi = System {
        url: "https://b..vn".into(),
        ..s.clone()
    };
    assert!(doi.check_on_save(Some(&s)).is_err());
}

#[test]
fn https_only() {
    for ok in [
        "https://dvc.angiang.gov.vn",
        "https://a.b:8443/x?y#z",
        "https://sso.example.vn/",
    ] {
        check_https_url(ok).unwrap();
    }
    for bad in [
        "http://a.vn",
        "javascript:alert(1)",
        "https://",
        "https://u:p@a.vn",
        "https://a .vn",
        "https://a.vn/\n",
        "intent://x",
        "file:///c",
        "https://-a.vn",
        "https://a.vn.",
        "https://a_b.vn",
    ] {
        assert!(check_https_url(bad).is_err(), "{bad}");
    }
    assert!(
        System {
            url: "http://x.vn".into(),
            ..System::default()
        }
        .check()
        .is_err()
    );
    assert!(
        Document {
            priority: 3,
            ..Document::default()
        }
        .check()
        .is_err()
    );
    let d = |s: &str| Some(s.parse::<CivilDate>().unwrap());
    let doc = Document {
        issued_on: d("2026-12-02"),
        received_on: d("2026-12-02"),
        due_on: d("2026-12-10"),
        done_on: d("2026-12-03"),
        ..Document::default()
    };
    doc.check().unwrap();
    for (field, bad) in [
        (
            "received_on",
            Document {
                received_on: d("2026-12-01"),
                ..doc.clone()
            },
        ),
        (
            "due_on",
            Document {
                due_on: d("2026-11-30"),
                ..doc.clone()
            },
        ),
        (
            "done_on",
            Document {
                done_on: d("2026-01-01"),
                ..doc.clone()
            },
        ),
    ] {
        match bad.check() {
            Err(Error::Invalid {
                field: f,
                reason: Invalid::OutOfRange,
            }) => assert_eq!(f, field),
            other => panic!("{field}: {other:?}"),
        }
    }
    Document {
        issued_on: None,
        ..doc.clone()
    }
    .check()
    .unwrap();
    assert_eq!(Status::InProgress.as_str(), "in_progress");
    assert_eq!(Direction::Outgoing.as_str(), "outgoing");
}
