#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use super::*;

fn run_ok(cmd: PackCmd) -> serde_json::Value {
    let mut buf = Vec::new();
    match run(cmd, &mut buf) {
        Ok(()) => serde_json::from_slice(&buf).unwrap(),
        Err(Fail::Pack(e)) => panic!("gói: {e}"),
        Err(Fail::Usage(m)) => panic!("lệnh: {m}"),
    }
}

fn run_err(cmd: PackCmd) -> Fail {
    match run(cmd, &mut Vec::new()) {
        Ok(()) => panic!("phải lỗi"),
        Err(e) => e,
    }
}

fn payload_json(signer: &str) -> String {
    json!({
        "pack_id": "vn.demo.xa-mau",
        "serial": 1,
        "issued_ms": 1,
        "expires_ms": 2,
        "publisher": "Văn phòng UBND xã Mẫu (dữ liệu giả)",
        "signers": [signer],
        "unit": { "name": "UBND xã Mẫu", "code": "00000", "province": "Tỉnh Mẫu" },
        "groups": [{ "key": "chung", "name": "Dùng chung", "icon": "" }],
        "systems": [{
            "key": "vpdt", "group": "chung", "name": "Văn phòng điện tử", "url": "https://vpdt.example.gov.vn/",
            "description": "", "sso": true, "monitor": true, "monitor_hosts": ["sso.example.gov.vn"]
        }]
    })
    .to_string()
}

#[test]
fn keygen_sign_verify_inspect_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let key = dir.path().join("khoa.pem");
    let k = run_ok(PackCmd::Keygen { out: key.clone() });
    let pubkey = k["public_key"].as_str().unwrap().to_owned();
    let fp = k["fingerprint"].as_str().unwrap().to_owned();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&key).unwrap().permissions().mode() & 0o777, 0o600);
    }
    // Không ghi đè khoá đã có.
    assert!(matches!(
        run_err(PackCmd::Keygen { out: key.clone() }),
        Fail::Usage(_)
    ));
    let p = run_ok(PackCmd::Pubkey {
        key: key.display().to_string(),
    });
    assert_eq!(p["public_key"], pubkey);
    assert_eq!(p["fingerprint"], fp);

    let input = dir.path().join("goi.json");
    fs::write(&input, payload_json(&pubkey)).unwrap();
    let out = dir.path().join("goi.tmypack");
    // Hạn trong tệp (1 -> 2 ms) đã qua: ký được, nhưng kiểm thì hết hạn.
    run_ok(PackCmd::Sign {
        key: key.display().to_string(),
        input: input.clone(),
        out: out.clone(),
        valid_days: None,
    });
    assert!(matches!(
        run_err(PackCmd::Verify {
            file: out.clone(),
            fingerprint: None
        }),
        Fail::Pack(PackError::Expired)
    ));
    let s = run_ok(PackCmd::Sign {
        key: key.display().to_string(),
        input,
        out: out.clone(),
        valid_days: Some(365),
    });
    assert_eq!(s["signed_by"]["fingerprint"], fp);
    assert_eq!(s["systems"], 1);
    let v = run_ok(PackCmd::Verify {
        file: out.clone(),
        fingerprint: Some(fp.to_lowercase()),
    });
    assert_eq!(v["pack_id"], "vn.demo.xa-mau");
    assert!(matches!(
        run_err(PackCmd::Verify {
            file: out.clone(),
            fingerprint: Some("0000-0000".into())
        }),
        Fail::Pack(PackError::FingerprintMismatch)
    ));
    let i = run_ok(PackCmd::Inspect {
        file: out.clone(),
        payload: true,
    });
    assert_eq!(
        i["payload"]["systems"][0]["monitor_hosts"][0],
        "sso.example.gov.vn"
    );
    assert_eq!(i["signers"][0]["fingerprint"], fp);

    // Sửa một byte của tệp ⇒ từ chối.
    let mut bytes = fs::read(&out).unwrap();
    let pos = bytes.iter().rposition(|b| *b == b'A' || *b == b'B').unwrap();
    bytes[pos] = if bytes[pos] == b'A' { b'B' } else { b'A' };
    fs::write(&out, &bytes).unwrap();
    assert!(matches!(
        run_err(PackCmd::Inspect {
            file: out,
            payload: false
        }),
        Fail::Pack(_)
    ));
}

#[test]
fn usage_errors() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("khong-co");
    assert!(matches!(
        run_err(PackCmd::Pubkey {
            key: missing.display().to_string()
        }),
        Fail::Usage(_)
    ));
    let junk = dir.path().join("rac.pem");
    fs::write(&junk, "khong phai khoa").unwrap();
    assert!(matches!(
        run_err(PackCmd::Pubkey {
            key: junk.display().to_string()
        }),
        Fail::Pack(PackError::BadKey)
    ));
    let key = dir.path().join("k.pem");
    let pubkey = run_ok(PackCmd::Keygen { out: key.clone() })["public_key"]
        .as_str()
        .unwrap()
        .to_owned();
    let input = dir.path().join("goi.json");
    fs::write(&input, payload_json(&pubkey)).unwrap();
    assert!(matches!(
        run_err(PackCmd::Sign {
            key: key.display().to_string(),
            input: input.clone(),
            out: dir.path().join("x"),
            valid_days: Some(401),
        }),
        Fail::Usage(_)
    ));
    fs::write(&input, "{\"pack_id\": 1}").unwrap();
    assert!(matches!(
        run_err(PackCmd::Sign {
            key: key.display().to_string(),
            input,
            out: dir.path().join("x"),
            valid_days: None,
        }),
        Fail::Usage(_)
    ));
    let big = dir.path().join("lon.tmypack");
    fs::write(&big, vec![b' '; pack::MAX_FILE_BYTES + 1]).unwrap();
    assert!(matches!(
        run_err(PackCmd::Verify {
            file: big,
            fingerprint: None
        }),
        Fail::Pack(PackError::TooLarge)
    ));
}
