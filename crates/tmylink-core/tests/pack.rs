//! Gói cấu hình `.tmypack` v1: định dạng, chữ ký, ghim khoá, chống nhảy lùi, áp vào kho (ADR-0005).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use common::{T0, open};
use serde_json::Value;
use tmylink_core::pack::{self, PackError, PackGroup, PackSystem, PackUnit, Payload, SigningKey};
use tmylink_core::pack_store::{PackCheck, PackChoice, PackReport, record_id};
use tmylink_core::{Error, Group, Page, System, Unit};

const DAY: i64 = 24 * 3600 * 1000;

fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}

fn payload(serial: u64, signers: &[&SigningKey]) -> Payload {
    let t0 = i64::try_from(T0).unwrap();
    Payload {
        pack_id: "vn.demo.xa-mau".into(),
        serial,
        issued_ms: t0 - DAY,
        expires_ms: t0 + 300 * DAY,
        publisher: "Văn phòng UBND xã Mẫu (dữ liệu giả)".into(),
        signers: signers.iter().map(|k| pack::public_key_b64(k)).collect(),
        unit: PackUnit {
            name: "UBND xã Mẫu".into(),
            code: "00000".into(),
            province: "Tỉnh Mẫu".into(),
        },
        groups: vec![
            PackGroup {
                key: "bo-nganh".into(),
                name: "Bộ, ngành".into(),
                icon: "account_balance".into(),
            },
            PackGroup {
                key: "tinh".into(),
                name: "Hệ thống của tỉnh".into(),
                icon: String::new(),
            },
        ],
        systems: vec![
            PackSystem {
                key: "motcua".into(),
                group: Some("bo-nganh".into()),
                name: "Một cửa điện tử".into(),
                url: "https://motcua.example.gov.vn/".into(),
                description: "Giải quyết thủ tục hành chính".into(),
                sso: false,
                monitor: true,
                monitor_hosts: vec![],
            },
            PackSystem {
                key: "vpdt".into(),
                group: Some("tinh".into()),
                name: "Văn phòng điện tử".into(),
                url: "https://vpdt.example.gov.vn/".into(),
                description: String::new(),
                sso: true,
                monitor: false,
                monitor_hosts: vec!["sso.example.gov.vn".into()],
            },
        ],
        private_targets: vec![],
    }
}

fn signed(p: &Payload, k: &SigningKey) -> Vec<u8> {
    pack::sign(p, k).unwrap()
}

fn envelope(bytes: &[u8]) -> serde_json::Map<String, Value> {
    serde_json::from_slice::<Value>(bytes)
        .unwrap()
        .as_object()
        .unwrap()
        .clone()
}

fn reencode(env: &serde_json::Map<String, Value>) -> Vec<u8> {
    serde_json::to_vec(&Value::Object(env.clone())).unwrap()
}

/// Ký lại payload thô tuỳ ý (để thử bộ đọc với nội dung không chuẩn hoá nhưng chữ ký đúng).
fn sign_raw(raw: &[u8], k: &SigningKey) -> Vec<u8> {
    use ed25519_dalek::Signer;
    let mut msg = pack::DOMAIN.to_vec();
    msg.extend_from_slice(raw);
    let sig = k.sign(&msg);
    serde_json::to_vec(&serde_json::json!({
        "format": "tmypack", "version": 1, "alg": "Ed25519",
        "key": pack::public_key_b64(k), "payload": B64.encode(raw), "sig": B64.encode(sig.to_bytes()),
    }))
    .unwrap()
}

fn read_err(bytes: &[u8]) -> PackError {
    pack::read(bytes).unwrap_err()
}

fn install_err(f: &mut common::Fixture, bytes: &[u8], fp: Option<&str>) -> PackError {
    let p = pack::read(bytes).unwrap();
    match f.store.install_pack(&p, fp) {
        Err(Error::Pack(e)) => e,
        other => panic!("{other:?}"),
    }
}

// ---------- Định dạng + chữ ký ----------

#[test]
fn sign_then_read_round_trip() {
    let k = key(1);
    let p = payload(1, &[&k]);
    let bytes = signed(&p, &k);
    assert!(bytes.ends_with(b"\n"));
    let v = pack::read(&bytes).unwrap();
    assert_eq!(v.payload(), &p);
    assert_eq!(v.signer(), pack::public_key_b64(&k));
    assert_eq!(v.digest().len(), 64);
    assert_eq!(v.fingerprint(), pack::fingerprint_of(&v.signer()).unwrap());
    // Ký lại cùng nội dung ra đúng cùng tệp (Ed25519 tất định + JSON chuẩn hoá).
    assert_eq!(signed(&p, &k), bytes);
}

#[test]
fn every_single_byte_change_in_payload_or_sig_is_rejected() {
    let k = key(1);
    let bytes = signed(&payload(1, &[&k]), &k);
    let env = envelope(&bytes);
    for field in ["payload", "sig", "key"] {
        let s = env[field].as_str().unwrap();
        for i in (0..s.len()).step_by(7) {
            let mut e = env.clone();
            let mut b = s.as_bytes().to_vec();
            b[i] = if b[i] == b'A' { b'B' } else { b'A' };
            e[field] = Value::String(String::from_utf8(b).unwrap());
            let err = read_err(&reencode(&e));
            assert!(
                matches!(
                    err,
                    PackError::BadSignature | PackError::BadKey | PackError::Malformed
                ),
                "{field}[{i}]: {err:?}"
            );
        }
    }
}

#[test]
fn signature_from_other_key_is_rejected() {
    let (a, b) = (key(1), key(2));
    let mut env = envelope(&signed(&payload(1, &[&a]), &a));
    env["key"] = Value::String(pack::public_key_b64(&b));
    assert_eq!(read_err(&reencode(&env)), PackError::BadSignature);
}

#[test]
fn envelope_must_be_exact() {
    let k = key(1);
    let env = envelope(&signed(&payload(1, &[&k]), &k));
    for (f, v, want) in [
        ("format", Value::from("tmypack2"), PackError::Unsupported),
        ("version", Value::from(0), PackError::Unsupported),
        ("version", Value::from(3), PackError::Unsupported),
        ("alg", Value::from("ed25519"), PackError::Unsupported),
        ("alg", Value::from("none"), PackError::Unsupported),
        ("version", Value::from("1"), PackError::Malformed),
        ("key", Value::from("AAAA"), PackError::BadKey),
        ("sig", Value::from("AAAA"), PackError::BadKey),
        ("payload", Value::from("***"), PackError::Malformed),
    ] {
        let mut e = env.clone();
        e[f] = v;
        assert_eq!(read_err(&reencode(&e)), want, "{f}");
    }
    let mut extra = env.clone();
    extra.insert("note".into(), Value::from("x"));
    assert_eq!(read_err(&reencode(&extra)), PackError::Malformed);
    let mut missing = env.clone();
    missing.remove("sig");
    assert_eq!(read_err(&reencode(&missing)), PackError::Malformed);
    // Khoá trùng trong JSON (bộ đọc lỏng lẻo có thể lấy giá trị sau) - từ chối.
    let text = String::from_utf8(reencode(&env)).unwrap();
    let dup = text.replacen('{', "{\"alg\":\"Ed25519\",", 1);
    assert_eq!(read_err(dup.as_bytes()), PackError::Malformed);
    assert_eq!(read_err(b""), PackError::Malformed);
    assert_eq!(read_err(b"[]"), PackError::Malformed);
    assert_eq!(
        read_err(&vec![b' '; pack::MAX_FILE_BYTES + 1]),
        PackError::TooLarge
    );
}

#[test]
fn weak_public_key_is_rejected() {
    // Điểm đơn vị (bậc nhỏ) - mọi chữ ký "đúng" với khoá này đều vô nghĩa.
    let mut identity = [0u8; 32];
    identity[0] = 1;
    let k = key(1);
    let mut env = envelope(&signed(&payload(1, &[&k]), &k));
    env["key"] = Value::String(B64.encode(identity));
    assert_eq!(read_err(&reencode(&env)), PackError::BadKey);
    let mut p = payload(1, &[&k]);
    p.signers.push(B64.encode(identity));
    assert_eq!(pack::sign(&p, &k).unwrap_err(), PackError::Invalid("signers"));
}

#[test]
fn non_canonical_payload_is_rejected_even_if_signed() {
    let k = key(1);
    let p = payload(1, &[&k]);
    let canonical = serde_json::to_vec(&p).unwrap();
    assert!(pack::read(&sign_raw(&canonical, &k)).is_ok());
    let pretty = serde_json::to_vec_pretty(&p).unwrap();
    assert_eq!(read_err(&sign_raw(&pretty, &k)), PackError::NotCanonical);
    // Đổi thứ tự trường.
    let mut v: serde_json::Map<String, Value> = serde_json::from_slice(&canonical).unwrap();
    let serial = v.remove("serial").unwrap();
    v.insert("serial".into(), serial);
    let reordered = serde_json::to_vec(&v).unwrap();
    assert_eq!(read_err(&sign_raw(&reordered, &k)), PackError::NotCanonical);
    // Thoát ký tự không cần thiết.
    let escaped = String::from_utf8(canonical.clone())
        .unwrap()
        .replacen("vn.demo", "\\u0076n.demo", 1);
    assert_eq!(
        read_err(&sign_raw(escaped.as_bytes(), &k)),
        PackError::NotCanonical
    );
    // Trường lạ trong payload.
    let mut extra: serde_json::Map<String, Value> = serde_json::from_slice(&canonical).unwrap();
    extra.insert("zalo".into(), Value::from("https://zalo.me/g/khong-co"));
    assert_eq!(
        read_err(&sign_raw(&serde_json::to_vec(&extra).unwrap(), &k)),
        PackError::Malformed
    );
}

#[test]
fn content_rules() {
    let k = key(1);
    let check = |f: &dyn Fn(&mut Payload), field: &str| {
        let mut p = payload(1, &[&k]);
        f(&mut p);
        let raw = serde_json::to_vec(&p).unwrap();
        match pack::read(&sign_raw(&raw, &k)) {
            Err(PackError::Invalid(got)) => assert_eq!(got, field),
            other => panic!("{field}: {other:?}"),
        }
        assert_eq!(pack::sign(&p, &k).unwrap_err(), PackError::Invalid(leak(field)));
    };
    check(&|p| p.pack_id = "Vn.Demo".into(), "pack_id");
    check(&|p| p.serial = 0, "serial");
    check(&|p| p.serial = pack::MAX_SERIAL + 1, "serial");
    check(&|p| p.expires_ms = p.issued_ms, "expires_ms");
    check(
        &|p| p.expires_ms = p.issued_ms + pack::MAX_VALIDITY_MS + 1,
        "expires_ms",
    );
    check(&|p| p.issued_ms = 0, "expires_ms");
    check(&|p| p.publisher = " ".into(), "publisher");
    check(&|p| p.publisher = "a\u{0}b".into(), "publisher");
    // Chuỗi chưa NFC (e + dấu sắc tổ hợp) - dạng ký phải trùng dạng lưu.
    check(&|p| p.publisher = "Ve\u{301}".into(), "publisher");
    check(&|p| p.signers.clear(), "signers");
    check(
        &|p| p.signers = vec![p.signers[0].clone(), p.signers[0].clone()],
        "signers",
    );
    check(
        &|p| p.signers = (1..=4).map(|i| pack::public_key_b64(&key(i))).collect(),
        "signers",
    );
    check(&|p| p.unit.name = String::new(), "unit.name");
    check(&|p| p.unit.code = "x".repeat(101), "unit.code");
    check(&|p| p.groups[1].key = "bo-nganh".into(), "groups.key");
    check(&|p| p.groups[0].key = "Bo Nganh".into(), "groups.key");
    check(&|p| p.groups[0].name = String::new(), "groups.name");
    check(&|p| p.systems[1].key = "motcua".into(), "systems.key");
    check(&|p| p.systems[0].group = Some("khong-co".into()), "systems.group");
    check(
        &|p| p.systems[0].url = "http://motcua.example.gov.vn/".into(),
        "systems.url",
    );
    check(
        &|p| p.systems[0].url = "javascript:alert(1)".into(),
        "systems.url",
    );
    check(
        &|p| p.systems[0].url = "https://a@b.example/".into(),
        "systems.url",
    );
    check(
        &|p| p.systems[0].monitor_hosts = vec!["localhost".into()],
        "systems.monitor_hosts",
    );
    check(
        &|p| p.systems[0].monitor_hosts = (0..9).map(|i| format!("h{i}.example.vn")).collect(),
        "systems.monitor_hosts",
    );
    check(
        &|p| p.systems[0].description = "x".repeat(4001),
        "systems.description",
    );
    check(
        &|p| {
            p.groups = (0..=pack::MAX_GROUPS)
                .map(|i| PackGroup {
                    key: format!("g{i}"),
                    name: "G".into(),
                    icon: String::new(),
                })
                .collect();
            p.systems.clear();
        },
        "groups",
    );
}

fn leak(s: &str) -> &'static str {
    Box::leak(s.to_owned().into_boxed_str())
}

#[test]
fn key_pem_round_trip() {
    let k = pack::generate_key().unwrap();
    let pem = pack::key_to_pem(&k).unwrap();
    assert!(pem.starts_with("-----BEGIN PRIVATE KEY-----"));
    let back = pack::key_from_pem(&pem).unwrap();
    assert_eq!(pack::public_key_b64(&back), pack::public_key_b64(&k));
    assert_eq!(pack::key_from_pem("rac").unwrap_err(), PackError::BadKey);
    assert_ne!(
        pack::public_key_b64(&pack::generate_key().unwrap()),
        pack::public_key_b64(&k)
    );
}

// ---------- Cài vào kho: ghim khoá, phiên bản, hạn ----------

#[test]
fn first_install_requires_matching_fingerprint() {
    let mut f = open();
    let k = key(1);
    let bytes = signed(&payload(1, &[&k]), &k);
    let p = pack::read(&bytes).unwrap();
    let fp = p.fingerprint().to_string();
    assert_eq!(
        f.store.check_pack(&p).unwrap(),
        PackCheck::New {
            fingerprint: fp.clone()
        }
    );
    assert_eq!(install_err(&mut f, &bytes, None), PackError::FingerprintMismatch);
    assert_eq!(
        install_err(&mut f, &bytes, Some("0000")),
        PackError::FingerprintMismatch
    );
    assert_eq!(f.store.installed_packs().unwrap().len(), 0);
    let r = f.store.install_pack(&p, Some(&fp.to_lowercase())).unwrap();
    assert_eq!(
        r,
        PackReport {
            created: 5,
            ..PackReport::default()
        }
    );
    let installed = f.store.installed_packs().unwrap();
    assert_eq!(installed.len(), 1);
    assert_eq!(installed[0].serial, 1);
    assert_eq!(installed[0].digest, p.digest());
    assert_eq!(installed[0].signers, vec![pack::public_key_b64(&k)]);
    assert_eq!(installed[0].installed_ms, i64::try_from(T0).unwrap());
    // Cài lại đúng bản: không làm gì.
    assert_eq!(f.store.check_pack(&p).unwrap(), PackCheck::Unchanged);
    assert_eq!(f.store.install_pack(&p, None).unwrap(), PackReport::default());
}

#[test]
fn records_are_created_with_deterministic_ids() {
    let mut f = open();
    let k = key(1);
    let p = pack::read(&signed(&payload(1, &[&k]), &k)).unwrap();
    f.store.install_pack(&p, Some(p.fingerprint().as_str())).unwrap();
    let unit_id = record_id("vn.demo.xa-mau", "unit", "");
    let unit = f.store.get::<Unit>(&unit_id).unwrap().unwrap();
    assert_eq!(unit.data.name, "UBND xã Mẫu");
    let groups = f.store.list::<Group>(Page::new(1, 50).unwrap()).unwrap();
    assert_eq!(groups.items.len(), 2);
    assert_eq!(
        groups.items[0].id,
        record_id("vn.demo.xa-mau", "group", "bo-nganh")
    );
    assert_eq!(groups.items[0].data.unit_id.as_deref(), Some(unit_id.as_str()));
    let systems = f.store.list::<System>(Page::new(1, 50).unwrap()).unwrap();
    let names: Vec<&str> = systems.items.iter().map(|s| s.data.name.as_str()).collect();
    assert_eq!(names, ["Một cửa điện tử", "Văn phòng điện tử"]);
    let vpdt = &systems.items[1];
    assert_eq!(vpdt.id, record_id("vn.demo.xa-mau", "system", "vpdt"));
    assert_eq!(vpdt.data.pack_id.as_deref(), Some("vn.demo.xa-mau"));
    assert_eq!(
        vpdt.data.group_id,
        Some(record_id("vn.demo.xa-mau", "group", "tinh"))
    );
    assert_eq!(vpdt.data.monitor_hosts, "sso.example.gov.vn");
    assert!(vpdt.data.sso);
    // Gói chỉ GỢI Ý `monitor` (ADR-0007 mục 2 điều 3): không chọn gì ở màn đối chiếu ⇒ hệ thống mới tạo không bật giám sát.
    assert!(!systems.items[0].data.monitor);
    assert!(!systems.items[1].data.monitor);
    // Nhật ký thao tác ghi đủ 5 lần tạo.
    let audit = f.store.audit_since(None, 100).unwrap();
    assert_eq!(audit.len(), 5);
}

#[test]
fn update_keeps_user_choices_and_removes_dropped_items() {
    let mut f = open();
    let k = key(1);
    let p1 = pack::read(&signed(&payload(1, &[&k]), &k)).unwrap();
    f.store
        .install_pack(&p1, Some(p1.fingerprint().as_str()))
        .unwrap();
    let motcua = record_id("vn.demo.xa-mau", "system", "motcua");
    let vpdt = record_id("vn.demo.xa-mau", "system", "vpdt");
    // Người dùng ghim "Một cửa", tắt giám sát, ẩn (xoá) "Văn phòng điện tử", ghi chú đơn vị.
    let mut s = f.store.get::<System>(&motcua).unwrap().unwrap().data;
    s.pinned = true;
    s.monitor = false;
    f.store.update(&motcua, &s).unwrap();
    f.store.delete::<System>(&vpdt).unwrap();
    let unit_id = record_id("vn.demo.xa-mau", "unit", "");
    let mut u = f.store.get::<Unit>(&unit_id).unwrap().unwrap().data;
    u.note = "Ghi chú riêng".into();
    f.store.update(&unit_id, &u).unwrap();

    // Bản 2: đổi URL "Một cửa", bỏ nhóm "tinh", thêm hệ thống mới, giữ vpdt (vẫn bị ẩn).
    let mut p2 = payload(2, &[&k]);
    p2.systems[0].url = "https://motcua2.example.gov.vn/".into();
    p2.systems[1].group = None;
    p2.groups.truncate(1);
    p2.systems.push(PackSystem {
        key: "hotich".into(),
        group: Some("bo-nganh".into()),
        name: "Hộ tịch điện tử".into(),
        url: "https://hotich.example.gov.vn/".into(),
        description: String::new(),
        sso: false,
        monitor: true,
        monitor_hosts: vec![],
    });
    let v2 = pack::read(&signed(&p2, &k)).unwrap();
    assert_eq!(
        f.store.check_pack(&v2).unwrap(),
        PackCheck::Update { installed_serial: 1 }
    );
    let r = f.store.install_pack(&v2, None).unwrap();
    assert_eq!(
        r,
        PackReport {
            created: 1,
            updated: 1,
            removed: 1,
            unchanged: 3
        }
    );
    let s = f.store.get::<System>(&motcua).unwrap().unwrap().data;
    assert_eq!(s.url, "https://motcua2.example.gov.vn/");
    assert!(s.pinned && !s.monitor, "giữ lựa chọn người dùng");
    assert!(
        f.store.get::<System>(&vpdt).unwrap().is_none(),
        "mục đã ẩn không hiện lại"
    );
    assert!(
        f.store
            .get::<Group>(&record_id("vn.demo.xa-mau", "group", "tinh"))
            .unwrap()
            .is_none()
    );
    assert_eq!(
        f.store.get::<Unit>(&unit_id).unwrap().unwrap().data.note,
        "Ghi chú riêng"
    );

    // Gỡ gói: xoá mọi mục còn sống, bỏ ghim khoá; cài lại thì vpdt hiện lại.
    let removed = f.store.remove_pack("vn.demo.xa-mau").unwrap();
    assert_eq!(removed, 4);
    assert_eq!(
        f.store
            .list::<System>(Page::new(1, 50).unwrap())
            .unwrap()
            .items
            .len(),
        0
    );
    assert!(f.store.installed_pack("vn.demo.xa-mau").unwrap().is_none());
    match f.store.remove_pack("vn.demo.xa-mau") {
        Err(Error::Pack(PackError::NotInstalled)) => {}
        other => panic!("{other:?}"),
    }
    let r = f
        .store
        .install_pack(&v2, Some(v2.fingerprint().as_str()))
        .unwrap();
    assert_eq!(r.created, 5);
    assert!(f.store.get::<System>(&vpdt).unwrap().is_some());
}

#[test]
fn rollback_equivocation_and_untrusted_key_are_rejected() {
    let mut f = open();
    let (a, b) = (key(1), key(2));
    let v3 = pack::read(&signed(&payload(3, &[&a]), &a)).unwrap();
    f.store
        .install_pack(&v3, Some(v3.fingerprint().as_str()))
        .unwrap();
    // Nhảy lùi.
    assert_eq!(
        install_err(&mut f, &signed(&payload(2, &[&a]), &a), None),
        PackError::Rollback {
            installed: 3,
            offered: 2
        }
    );
    // Cùng số thứ tự, khác nội dung.
    let mut other = payload(3, &[&a]);
    other.publisher = "Khác".into();
    assert_eq!(
        install_err(&mut f, &signed(&other, &a), None),
        PackError::Equivocation
    );
    // Khoá lạ ký bản mới hơn - kể cả khi người dùng "xác nhận" vân tay của khoá lạ.
    let evil = signed(&payload(9, &[&b]), &b);
    let fp_b = pack::read(&evil).unwrap().fingerprint().to_string();
    assert_eq!(install_err(&mut f, &evil, Some(&fp_b)), PackError::UntrustedKey);
    assert_eq!(
        f.store.installed_pack("vn.demo.xa-mau").unwrap().unwrap().serial,
        3
    );
}

#[test]
fn key_rotation_and_revocation() {
    let mut f = open();
    let (old, new) = (key(1), key(2));
    let v1 = pack::read(&signed(&payload(1, &[&old]), &old)).unwrap();
    f.store
        .install_pack(&v1, Some(v1.fingerprint().as_str()))
        .unwrap();
    // Bước 1: khoá cũ ký bản 2 uỷ quyền cả khoá mới.
    let v2 = pack::read(&signed(&payload(2, &[&old, &new]), &old)).unwrap();
    f.store.install_pack(&v2, None).unwrap();
    // Bước 2: khoá mới ký bản 3, thu hồi khoá cũ.
    let v3 = pack::read(&signed(&payload(3, &[&new]), &new)).unwrap();
    f.store.install_pack(&v3, None).unwrap();
    assert_eq!(
        f.store.installed_pack("vn.demo.xa-mau").unwrap().unwrap().signers,
        vec![pack::public_key_b64(&new)]
    );
    // Khoá cũ (đã thu hồi) ký bản 4 - từ chối.
    assert_eq!(
        install_err(&mut f, &signed(&payload(4, &[&old]), &old), None),
        PackError::UntrustedKey
    );
}

#[test]
fn validity_window() {
    let mut f = open();
    let k = key(1);
    let t0 = i64::try_from(T0).unwrap();
    let mut p = payload(1, &[&k]);
    p.issued_ms = t0 - 10 * DAY;
    p.expires_ms = t0;
    assert_eq!(install_err(&mut f, &signed(&p, &k), None), PackError::Expired);
    let mut p = payload(1, &[&k]);
    p.issued_ms = t0 + 2 * DAY;
    p.expires_ms = t0 + 10 * DAY;
    assert_eq!(install_err(&mut f, &signed(&p, &k), None), PackError::NotYetValid);
    // Lệch giờ trong dung sai 24 giờ vẫn nhận.
    p.issued_ms = t0 + DAY / 2;
    let v = pack::read(&signed(&p, &k)).unwrap();
    assert!(matches!(f.store.check_pack(&v).unwrap(), PackCheck::New { .. }));
    // Gói đã cài sau đó hết hạn: mục vẫn còn, nhưng bản hết hạn không cài được nữa.
    f.store.install_pack(&v, Some(v.fingerprint().as_str())).unwrap();
    f.clock.set(T0 + 11 * 24 * 3600 * 1000);
    assert_eq!(install_err(&mut f, &signed(&p, &k), None), PackError::Expired);
    assert_eq!(
        f.store
            .list::<System>(Page::new(1, 10).unwrap())
            .unwrap()
            .items
            .len(),
        2
    );
}

#[test]
fn two_devices_converge_without_duplicates() {
    let (mut a, mut b) = (open(), open());
    let k = key(1);
    let v = pack::read(&signed(&payload(1, &[&k]), &k)).unwrap();
    a.store.install_pack(&v, Some(v.fingerprint().as_str())).unwrap();
    b.store.install_pack(&v, Some(v.fingerprint().as_str())).unwrap();
    let changes = a.store.changes_since(None, 1000).unwrap();
    b.store.apply_changes(&changes).unwrap();
    assert_eq!(
        b.store
            .list::<System>(Page::new(1, 50).unwrap())
            .unwrap()
            .items
            .len(),
        2
    );
    assert_eq!(
        b.store
            .list::<Group>(Page::new(1, 50).unwrap())
            .unwrap()
            .items
            .len(),
        2
    );
}

#[test]
fn system_monitor_hosts_are_validated_on_local_writes() {
    let mut f = open();
    let mut s = System {
        name: "Thử".into(),
        url: "https://a.example.vn/".into(),
        monitor_hosts: "sso.example.vn  b.example.vn".into(),
        ..System::default()
    };
    let id = f.store.insert(&s).unwrap().id;
    assert_eq!(
        f.store
            .get::<System>(&id)
            .unwrap()
            .unwrap()
            .data
            .monitor_host_list()
            .collect::<Vec<_>>(),
        ["sso.example.vn", "b.example.vn"]
    );
    s.monitor_hosts = "127.0.0.1".into();
    assert_eq!(f.store.insert(&s).unwrap_err().code(), "record.invalid");
}

#[test]
fn shipped_sample_pack_is_valid_and_has_no_sensitive_links() {
    let bytes = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../packs/an-giang-nui-cam.tmypack"
    ))
    .unwrap();
    let text = String::from_utf8_lossy(&bytes).to_lowercase();
    let v = pack::read(&bytes).unwrap();
    let raw = serde_json::to_string(v.payload()).unwrap().to_lowercase();
    for bad in ["docs.google", "spreadsheets", "zalo"] {
        assert!(!raw.contains(bad) && !text.contains(bad), "{bad}");
    }
    assert_eq!(v.payload().pack_id, "vn.angiang.nuicam");
    assert_eq!(
        v.fingerprint().as_str(),
        "4BB6-77B9-8F22-5F27-F832-4069-D609-9DCC"
    );
    // Nguồn JSON trong repo khớp gói đã ký (trừ thời điểm do `--valid-days` đặt).
    let src = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../packs/an-giang-nui-cam.json"
    ))
    .unwrap();
    let mut src: Payload = serde_json::from_slice(&src).unwrap();
    src.issued_ms = v.payload().issued_ms;
    src.expires_ms = v.payload().expires_ms;
    assert_eq!(&src, v.payload());
    let mut f = open();
    f.clock.set(u64::try_from(v.payload().issued_ms).unwrap());
    let r = f.store.install_pack(&v, Some(v.fingerprint().as_str())).unwrap();
    assert_eq!(r.created, 1 + 5 + 10);
}

// ---------- v2: private_targets + lựa chọn của người dùng (ADR-0007) ----------

fn payload_v2(serial: u64, signers: &[&SigningKey], targets: &[&str]) -> Payload {
    let mut p = payload(serial, signers);
    p.private_targets = targets.iter().map(|t| (*t).to_owned()).collect();
    p
}

fn choice(monitor: &[&str], allow_private: bool) -> PackChoice {
    PackChoice {
        monitor: monitor.iter().map(|m| (*m).to_owned()).collect(),
        allow_private,
    }
}

#[test]
fn version_follows_private_targets() {
    let k = key(1);
    let v1 = envelope(&signed(&payload(1, &[&k]), &k));
    assert_eq!(v1["version"], Value::from(1));
    let p2 = payload_v2(1, &[&k], &["10.1.2.0/24", "noibo.example.gov.vn"]);
    let bytes = signed(&p2, &k);
    assert_eq!(envelope(&bytes)["version"], Value::from(2));
    assert_eq!(pack::read(&bytes).unwrap().payload(), &p2);
    // Hạ phong bì xuống v1 (không được ký) - app cũ phải từ chối gói dùng trường mới, bản này cũng vậy.
    let mut e = envelope(&bytes);
    e["version"] = Value::from(1);
    assert_eq!(read_err(&reencode(&e)), PackError::Unsupported);
    // Phong bì v2 bọc payload không dùng trường mới: đọc được.
    let mut e = v1;
    e["version"] = Value::from(2);
    assert!(pack::read(&reencode(&e)).is_ok());
}

#[test]
fn private_targets_are_validated() {
    let k = key(1);
    for (t, want) in [
        ("10.0.0.0/8", PackError::PrivateRangeTooWide),
        ("192.168.0.0/16", PackError::PrivateRangeTooWide),
        ("fd00::/48", PackError::PrivateRangeTooWide),
    ] {
        assert_eq!(
            pack::sign(&payload_v2(1, &[&k], &[t]), &k).unwrap_err(),
            want,
            "{t}"
        );
    }
    for t in [
        "127.0.0.1",
        "169.254.169.254",
        "8.8.8.0/24",
        "10.1.2.1/24",
        "10.1.2.0/33",
        "10.1.2.0/",
        "fe80::/64",
    ] {
        assert!(
            matches!(
                pack::sign(&payload_v2(1, &[&k], &[t]), &k),
                Err(PackError::Invalid(_))
            ),
            "{t}"
        );
    }
    assert!(matches!(
        pack::sign(&payload_v2(1, &[&k], &["10.1.2.0/24", "10.1.2.0/24"]), &k),
        Err(PackError::Invalid(_))
    ));
    assert!(
        pack::sign(
            &payload_v2(1, &[&k], &["10.1.2.0/24", "fd00:1::/64", "10.9.9.9"]),
            &k
        )
        .is_ok()
    );
}

#[test]
fn user_choice_decides_monitor_on_create_only() {
    let mut f = open();
    let k = key(1);
    let p = pack::read(&signed(&payload(1, &[&k]), &k)).unwrap();
    let fp = p.fingerprint();
    // Chọn bật "vpdt" (gói gợi ý tắt) - lựa chọn của người dùng thắng gợi ý.
    f.store
        .install_pack_with(&p, Some(fp.as_str()), &choice(&["vpdt"], false))
        .unwrap();
    let motcua = record_id("vn.demo.xa-mau", "system", "motcua");
    let vpdt = record_id("vn.demo.xa-mau", "system", "vpdt");
    assert!(!f.store.get::<System>(&motcua).unwrap().unwrap().data.monitor);
    assert!(f.store.get::<System>(&vpdt).unwrap().unwrap().data.monitor);
    // Bản kế: hệ thống đã có giữ cờ người dùng dù lựa chọn lần này khác.
    let p2 = pack::read(&signed(&payload(2, &[&k]), &k)).unwrap();
    f.store
        .install_pack_with(&p2, None, &choice(&["motcua"], false))
        .unwrap();
    assert!(!f.store.get::<System>(&motcua).unwrap().unwrap().data.monitor);
    assert!(f.store.get::<System>(&vpdt).unwrap().unwrap().data.monitor);
}

#[test]
fn private_permission_needs_confirmation_and_is_dropped_on_change() {
    let mut f = open();
    let k = key(1);
    let k2 = key(2);
    let id = "vn.demo.xa-mau";
    let ok = |f: &common::Fixture| f.store.installed_pack(id).unwrap().unwrap().private_ok;

    let p1 = pack::read(&signed(&payload_v2(1, &[&k], &["10.1.2.0/24", "10.1.3.4"]), &k)).unwrap();
    let fp = p1.fingerprint();
    f.store
        .install_pack_with(&p1, Some(fp.as_str()), &choice(&[], false))
        .unwrap();
    assert!(!ok(&f), "không đánh dấu ô ⇒ không có quyền");
    let inst = f.store.installed_pack(id).unwrap().unwrap();
    assert_eq!(inst.private_targets, ["10.1.2.0/24", "10.1.3.4"]);
    f.store.set_pack_private_ok(id, true).unwrap();
    assert!(ok(&f));

    // Bản kế thu hẹp danh sách, cùng khoá ký ⇒ giữ xác nhận.
    let p2 = pack::read(&signed(&payload_v2(2, &[&k], &["10.1.2.0/24"]), &k)).unwrap();
    f.store.install_pack_with(&p2, None, &choice(&[], false)).unwrap();
    assert!(ok(&f));
    // Gói xin thêm địa chỉ ⇒ mất quyền tới khi người dùng xác nhận lại.
    let p3 = pack::read(&signed(
        &payload_v2(3, &[&k], &["10.1.2.0/24", "10.1.4.0/24"]),
        &k,
    ))
    .unwrap();
    f.store.install_pack_with(&p3, None, &choice(&[], false)).unwrap();
    assert!(!ok(&f));
    let p4 = pack::read(&signed(
        &payload_v2(4, &[&k], &["10.1.2.0/24", "10.1.4.0/24"]),
        &k,
    ))
    .unwrap();
    f.store.install_pack_with(&p4, None, &choice(&[], true)).unwrap();
    assert!(ok(&f));
    // Đổi danh sách khoá ký (xoay khoá) ⇒ mất quyền.
    let p5 = pack::read(&signed(&payload_v2(5, &[&k, &k2], &["10.1.2.0/24"]), &k)).unwrap();
    f.store.install_pack_with(&p5, None, &choice(&[], false)).unwrap();
    assert!(!ok(&f));
    // Gói bỏ hết private_targets ⇒ quyền luôn tắt, bật thủ công cũng không có tác dụng.
    f.store.set_pack_private_ok(id, true).unwrap();
    let p6 = pack::read(&signed(&payload(6, &[&k, &k2]), &k)).unwrap();
    f.store.install_pack_with(&p6, None, &choice(&[], true)).unwrap();
    assert!(!ok(&f));
    f.store.set_pack_private_ok(id, true).unwrap();
    assert!(!ok(&f));
    assert!(matches!(
        f.store.set_pack_private_ok("khong.co", true),
        Err(Error::Pack(PackError::NotInstalled))
    ));
}
