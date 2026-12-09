//! Hợp đồng `RowStore` của tsulink trên kho lõi (ADR-0008, phiếu HD1R) + hội tụ hai máy + đồng bộ thật hai `Node`.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::json;
use tmylink_core::hlc::Timestamp;
use tmylink_core::{Document, MemoryKeyProvider, Store};
use tmylink_link::{CoreRowStore, Error, StorageKey, from_link_hlc, open_node, to_link_hlc};
use tsulink::identity::DeviceIdentity;
use tsulink::node::{Node, NodeConfig, local_ips};
use tsulink::sync::hlc::Hlc;
use tsulink::sync::table::{Cursor, Replica, Row, RowStore};

struct Dev {
    store: Arc<Mutex<Store>>,
    rows: Arc<CoreRowStore>,
    dir: tempfile::TempDir,
    key: StorageKey,
    id: DeviceIdentity,
}

fn dev() -> Dev {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let store = Arc::new(Mutex::new(
        Store::open(&dir.path().join("kho.tmydb"), &keys, true).unwrap(),
    ));
    let rows = Arc::new(CoreRowStore::new(store.clone()).unwrap());
    Dev {
        store,
        rows,
        dir,
        key: StorageKey::generate().unwrap(),
        id: DeviceIdentity::generate().unwrap(),
    }
}

fn doc(summary: &str) -> Document {
    Document {
        summary: summary.into(),
        ..Document::default()
    }
}

fn now_ms() -> u64 {
    u64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis()).unwrap()
}

fn summary(d: &Dev, id: &str) -> Option<String> {
    d.store
        .lock()
        .unwrap()
        .get::<Document>(id)
        .unwrap()
        .map(|s| s.data.summary)
}

/// Đẩy mọi phiên bản của `from` sang `to` như phiên đồng bộ tsulink (Replica::merge so LWW rồi mới `put`).
fn push(from: &Dev, to: &Replica<Arc<CoreRowStore>>) -> usize {
    from.rows
        .changes_after(0, 5000)
        .into_iter()
        .filter(|(_, r)| to.merge(r.clone(), now_ms()).unwrap())
        .count()
}

#[test]
fn hlc_anh_xa_mot_mot_va_giu_thu_tu() {
    let a: Timestamp = "0001234abcde-000001-00000000000000b0".parse().unwrap();
    let h = to_link_hlc(&a);
    assert_eq!(
        (h.ms, h.c, h.node.as_str()),
        (0x0001_234a_bcde, 1, "00000000000000b0")
    );
    assert_eq!(from_link_hlc(&h).unwrap(), a);
    // Thứ tự chuỗi của lõi trùng thứ tự (ms, c, node) của tsulink.
    let mut ts: Vec<Timestamp> = [
        "0001234abcde-000002-0000000000000001",
        "0001234abcde-000001-ffffffffffffffff",
        "0001234abcdf-000000-0000000000000000",
        "0001234abcde-000001-00000000000000b0",
    ]
    .iter()
    .map(|s| s.parse().unwrap())
    .collect();
    let mut by_core = ts.clone();
    by_core.sort_by_key(ToString::to_string);
    ts.sort_by_key(to_link_hlc);
    assert_eq!(ts, by_core);
    // Nút không theo khuôn lõi (vd. vân tay do Node::write tạo) bị từ chối.
    for node in ["AB00000000000000", "ab", &"ab".repeat(32)] {
        let bad = Hlc {
            ms: 1,
            c: 0,
            node: node.into(),
        };
        assert!(matches!(from_link_hlc(&bad), Err(Error::Corrupt(_))), "{node}");
    }
    let big = Hlc {
        ms: 1 << 48,
        c: 0,
        node: "0000000000000001".into(),
    };
    assert!(from_link_hlc(&big).is_err());
}

#[test]
fn hop_dong_kho_get_put_changes_cursor() {
    let a = dev();
    let d = a.store.lock().unwrap().insert(&doc("Công văn giả")).unwrap();
    let row = a.rows.get("documents", &d.id).unwrap();
    assert_eq!(row.hlc, to_link_hlc(&d.hlc.parse().unwrap()));
    let v = row.value.clone().unwrap();
    assert_eq!(v["v"], 1);
    assert_eq!(v["fields"]["summary"], "Công văn giả");
    assert_eq!(a.rows.max_hlc().unwrap().ms, row.hlc.ms);
    assert!(
        a.rows.get("packs", "x").is_none(),
        "bảng riêng thiết bị không lộ ra"
    );

    // Máy B nhận qua put: seq mới, nội dung và HLC giữ nguyên.
    let b = dev();
    let changes = a.rows.changes_after(0, 5000);
    assert_eq!(changes.len(), 2, "bản ghi + dòng nhật ký thao tác");
    let mut last = 0;
    for (_, r) in changes {
        let seq = b.rows.put(r).unwrap();
        assert!(seq > last, "put trả seq tăng nghiêm ngặt");
        last = seq;
    }
    assert_eq!(b.rows.get("documents", &d.id).unwrap(), row);
    assert_eq!(summary(&b, &d.id).as_deref(), Some("Công văn giả"));
    assert_eq!(b.rows.changes_after(0, 1).len(), 1);
    assert_eq!(b.rows.changes_after(last, 10), vec![]);

    // Đồng hồ lõi B đã ghi nhận mốc nhận về: lần sửa kế tại B có mốc lớn hơn.
    let upd = b.store.lock().unwrap().update(&d.id, &doc("Sửa tại B")).unwrap();
    assert!(upd.hlc > d.hlc);

    // Bia mộ.
    let del = Hlc {
        ms: row.hlc.ms + 10_000,
        ..row.hlc.clone()
    };
    b.rows
        .put(Row {
            value: None,
            hlc: del.clone(),
            ..row.clone()
        })
        .unwrap();
    assert!(summary(&b, &d.id).is_none());
    assert_eq!(b.rows.get("documents", &d.id).unwrap().value, None);

    // Dữ liệu sai bị từ chối, không ghi gì.
    let before = b.rows.changes_after(0, 5000).len();
    let bad = |table: &str, value| Row {
        table: table.into(),
        key: d.id.clone(),
        hlc: Hlc {
            ms: del.ms + 1,
            ..del.clone()
        },
        value,
    };
    for r in [
        bad("packs", Some(json!({"v": 1}))),
        bad(
            "documents",
            Some(json!({"v": 2, "created_ms": 0, "updated_ms": 0, "fields": {}})),
        ),
        bad(
            "documents",
            Some(json!({"v": 1, "created_ms": 0, "updated_ms": 0, "fields": {"x": 1}})),
        ),
        bad("audit_log", None),
    ] {
        assert!(matches!(b.rows.put(r), Err(Error::Corrupt(_))));
    }
    assert_eq!(b.rows.changes_after(0, 5000).len(), before);

    // Con trỏ + mã nhật ký.
    assert_eq!(a.rows.log_id().len(), 32);
    assert_ne!(a.rows.log_id(), b.rows.log_id());
    let peer = "ab".repeat(32);
    assert!(a.rows.cursor(&peer).is_none());
    let c = Cursor {
        log: b.rows.log_id(),
        seq: 42,
    };
    a.rows.set_cursor(&peer, c.clone()).unwrap();
    assert_eq!(a.rows.cursor(&peer), Some(c));
    assert_eq!(b.rows.purge_tombstones(del.ms + 1).unwrap(), 1);
    assert!(b.rows.get("documents", &d.id).is_none());
}

#[test]
fn hai_may_sua_dong_thoi_hoi_tu_cung_mot_ban() {
    let (a, b) = (dev(), dev());
    let ra = Replica::new("may-a", a.rows.clone());
    let rb = Replica::new("may-b", b.rows.clone());
    let d = a.store.lock().unwrap().insert(&doc("Bản gốc (giả)")).unwrap();
    assert_eq!(push(&a, &rb), 2);
    // Sửa đồng thời cùng bản ghi ở hai máy.
    a.store.lock().unwrap().update(&d.id, &doc("Sửa ở A")).unwrap();
    b.store.lock().unwrap().update(&d.id, &doc("Sửa ở B")).unwrap();
    push(&a, &rb);
    push(&b, &ra);
    let (sa, sb) = (summary(&a, &d.id), summary(&b, &d.id));
    assert_eq!(sa, sb, "hai máy phải chọn cùng một bản (một thứ tự LWW)");
    assert_eq!(
        a.rows.get("documents", &d.id).unwrap(),
        b.rows.get("documents", &d.id).unwrap()
    );
    // Nhật ký thao tác hợp đủ ở hai máy.
    let audits = |x: &Dev| x.store.lock().unwrap().audit_since(None, 5000).unwrap();
    assert_eq!(audits(&a), audits(&b));
    assert_eq!(audits(&a).len(), 3);
    // Lặp lại không đổi gì.
    assert_eq!(push(&a, &rb) + push(&b, &ra), 0);
}

fn node(d: &Dev, alias: &str) -> Arc<Node> {
    open_node(
        d.dir.path().join("tsulink"),
        alias,
        d.rows.clone(),
        &d.key,
        d.id.cert_der(),
        d.id.key_pkcs8_der(),
    )
    .unwrap()
}

/// `Node` kiểu cũ (tsulink 0.10, `data_dir` rõ) - để kiểm lần mở đầu bằng khoá tự chuyển dữ liệu sang kho mã hoá.
fn plain_node(d: &Dev, alias: &str) -> Arc<Node> {
    Node::open_with_store(
        NodeConfig {
            data_dir: d.dir.path().join("tsulink"),
            app: tmylink_link::APP_ID.to_owned(),
            alias: alias.to_owned(),
            schema_version: u32::try_from(tmylink_core::store::SCHEMA_VERSION).unwrap(),
        },
        d.rows.clone(),
        d.id.cert_der(),
        d.id.key_pkcs8_der(),
    )
    .unwrap()
}

/// Mọi tệp dưới `dir` (đệ quy).
fn files(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        if p.is_dir() {
            out.extend(files(&p));
        } else {
            out.push(p);
        }
    }
    out
}

/// Không tệp nào trong `data_dir` chứa `needle` ở dạng rõ.
fn assert_no_plain(d: &Dev, needle: &str) {
    for f in files(&d.dir.path().join("tsulink")) {
        let bytes = std::fs::read(&f).unwrap();
        assert!(
            !bytes.windows(needle.len()).any(|w| w == needle.as_bytes()),
            "tệp {} còn chuỗi rõ",
            f.display()
        );
    }
}

#[test]
fn kho_dong_bo_ma_hoa_sai_khoa_bi_tu_choi() {
    let d = dev();
    let n = node(&d, "Máy tính (giả)");
    let fp = n.fingerprint().to_owned();
    drop(n);
    let data = d.dir.path().join("tsulink");
    assert!(data.join("vault.json").exists());
    assert!(
        !data.join("devices.json").exists(),
        "danh sách thiết bị không còn ở dạng rõ"
    );

    // Khoá khác ⇒ mã 24, không đụng dữ liệu.
    let other = StorageKey::generate().unwrap();
    let err = open_node(
        data.clone(),
        "x",
        d.rows.clone(),
        &other,
        d.id.cert_der(),
        d.id.key_pkcs8_der(),
    )
    .unwrap_err();
    assert_eq!(err, Error::StorageKey);
    assert_eq!(err.code(), 24);

    // Kho đã mã hoá mà mở không khoá ⇒ mã 25.
    let err = Node::open_with_store(
        NodeConfig {
            data_dir: data,
            app: tmylink_link::APP_ID.to_owned(),
            alias: "x".into(),
            schema_version: 1,
        },
        d.rows.clone(),
        d.id.cert_der(),
        d.id.key_pkcs8_der(),
    )
    .unwrap_err();
    assert_eq!(err, Error::StorageKeyRequired);
    assert_eq!(err.code(), 25);

    // Đúng khoá ⇒ mở lại được, cùng danh tính.
    assert_eq!(node(&d, "Máy tính (giả)").fingerprint(), fp);
}

#[tokio::test(flavor = "multi_thread")]
async fn hai_node_ghep_doi_dong_bo_hai_chieu_khong_ban_ro() {
    let Some(ip) = local_ips().into_iter().find(IpAddr::is_ipv4) else {
        eprintln!("bỏ qua: máy không có địa chỉ IPv4 mạng nội bộ");
        return;
    };
    let (da, db) = (dev(), dev());
    // Ghép đôi QR bằng `Node` kiểu cũ (thư mục rõ) như bản app trước HD-0020.
    {
        let (a, b) = (
            plain_node(&da, "Máy tính (giả)"),
            plain_node(&db, "Điện thoại (giả)"),
        );
        let host = a.pairing_host(0).await.unwrap();
        let uri = host.qr_uri(vec![ip]).await.unwrap();
        let h = host.clone();
        let acc = tokio::spawn(async move { h.accept_qr(None).await });
        b.join_qr(uri, None).await.unwrap();
        acc.await.unwrap().unwrap();
        for d in [&da, &db] {
            assert!(d.dir.path().join("tsulink").join("devices.json").exists());
        }
    }
    // Mở lại bằng khoá kho: danh sách thiết bị đã ghép chuyển sang kho mã hoá, không phải ghép lại.
    let (a, b) = (node(&da, "Máy tính (giả)"), node(&db, "Điện thoại (giả)"));
    assert_eq!(a.devices().len(), 1);
    assert_eq!(b.devices().len(), 1);

    let x = da
        .store
        .lock()
        .unwrap()
        .insert(&doc("Văn bản đến từ A (giả)"))
        .unwrap();
    let y = db
        .store
        .lock()
        .unwrap()
        .insert(&doc("Văn bản đi từ B (giả)"))
        .unwrap();

    let l = b.listen(0).await.unwrap();
    let port = l.port().await.unwrap();
    let srv = tokio::spawn(async move { Box::pin(l.serve_one(vec![], None, None)).await });
    Box::pin(a.sync_with(
        b.fingerprint().to_owned(),
        SocketAddr::new(ip, port),
        vec![],
        None,
        None,
    ))
    .await
    .unwrap();
    srv.await.unwrap().unwrap();

    assert_eq!(summary(&db, &x.id).as_deref(), Some("Văn bản đến từ A (giả)"));
    assert_eq!(summary(&da, &y.id).as_deref(), Some("Văn bản đi từ B (giả)"));
    for d in [&da, &db] {
        let data = d.dir.path().join("tsulink");
        assert!(!data.join("rows.jsonl").exists(), "không có bản rõ trên đĩa");
        assert!(
            !data.join("devices.json").exists(),
            "danh sách thiết bị rõ đã chuyển sang kho mã hoá"
        );
        assert!(data.join("vault.json").exists());
    }
    // Vân tay + tên máy đã ghép đôi không còn rõ trong `data_dir`.
    assert_no_plain(&da, b.fingerprint());
    assert_no_plain(&da, "Điện thoại (giả)");
    assert_no_plain(&db, a.fingerprint());
    assert_no_plain(&db, "Máy tính (giả)");
    // Đồng hồ lõi B vượt mốc nhận về.
    let z = db.store.lock().unwrap().update(&x.id, &doc("B sửa lại")).unwrap();
    assert!(z.hlc > x.hlc);
}

/// Phiên bản khác của cùng bản ghi `documents`: HLC lùi `back_ms`, tóm tắt mới.
fn version(r: &Row, back_ms: u64, summary: &str) -> Row {
    let mut v = r.value.clone().unwrap();
    v["fields"]["summary"] = json!(summary);
    Row {
        hlc: Hlc {
            ms: r.hlc.ms - back_ms,
            ..r.hlc.clone()
        },
        value: Some(v),
        ..r.clone()
    }
}

#[test]
fn put_many_ghi_ca_lo_dung_thu_tu_va_khoa_trung() {
    // HD-0038: kết quả như gọi `put` lần lượt; khoá lặp lại ⇒ bản sau đè bản trước; seq khớp `changes_after`.
    let a = dev();
    let d1 = a.store.lock().unwrap().insert(&doc("Công văn giả 1")).unwrap();
    let d2 = a.store.lock().unwrap().insert(&doc("Công văn giả 2")).unwrap();
    let src: Vec<Row> = a
        .rows
        .changes_after(0, 5000)
        .into_iter()
        .map(|(_, r)| r)
        .collect();
    assert_eq!(src.len(), 4, "2 bản ghi + 2 dòng nhật ký thao tác");
    let r1 = a.rows.get("documents", &d1.id).unwrap();
    // Lô xen kẽ: bản cũ của d1, các dòng nhật ký + d2, rồi bản mới của d1 (cùng khoá).
    let mut lot = vec![version(&r1, 1_000, "Bản trước giả")];
    lot.extend(src.iter().filter(|r| r.key != d1.id).cloned());
    lot.push(r1.clone());

    let b = dev();
    let seqs = b.rows.put_many(lot.clone()).unwrap();
    assert_eq!(seqs.len(), lot.len());
    assert!(
        seqs.windows(2).all(|w| w[0] < w[1]),
        "seq tăng nghiêm ngặt theo thứ tự lô: {seqs:?}"
    );
    assert_eq!(
        b.rows.get("documents", &d1.id).unwrap(),
        r1,
        "bản sau trong lô thắng"
    );
    assert_eq!(summary(&b, &d1.id).as_deref(), Some("Công văn giả 1"));
    assert_eq!(summary(&b, &d2.id).as_deref(), Some("Công văn giả 2"));

    // Mỗi khoá một dòng trong nhật ký, mang seq của lần ghi CUỐI trong lô.
    let log = b.rows.changes_after(0, 5000);
    assert_eq!(log.len(), 4);
    for (seq, row) in &log {
        let last = lot
            .iter()
            .rposition(|r| r.table == row.table && r.key == row.key)
            .unwrap();
        assert_eq!(*seq, seqs[last], "seq của {}/{}", row.table, row.key);
        assert_eq!(row, &lot[last]);
    }

    // Cùng lô ghi bằng `put` lần lượt cho cùng trạng thái.
    let c = dev();
    for r in lot.clone() {
        c.rows.put(r).unwrap();
    }
    let rows_of = |d: &Dev| {
        d.rows
            .changes_after(0, 5000)
            .into_iter()
            .map(|(_, r)| r)
            .collect::<Vec<_>>()
    };
    assert_eq!(rows_of(&b), rows_of(&c));

    // Ghi lại cả lô (tsulink nhận lại lô khi chưa tiến con trỏ): vô hại, bản cũ hơn bị bỏ qua, d1 giữ bản mới.
    let again = b.rows.put_many(lot.clone()).unwrap();
    assert_eq!(again.len(), 4 + 1);
    // Mục bị bỏ qua mang `seq` hiện có của khoá (như `put` lần lượt) - kể cả bản cũ của d1 ở đầu lô.
    for (r, seq) in lot.iter().zip(&again) {
        let cur = b
            .rows
            .changes_after(0, 5000)
            .into_iter()
            .find(|(_, x)| x.table == r.table && x.key == r.key);
        assert_eq!(cur.map(|(s, _)| s), Some(*seq), "seq của {}/{}", r.table, r.key);
    }
    assert_eq!(b.rows.get("documents", &d1.id).unwrap(), r1);
    assert_eq!(rows_of(&b), rows_of(&c));

    // Lô rỗng.
    assert_eq!(b.rows.put_many(Vec::new()).unwrap(), Vec::<u64>::new());
}

#[test]
fn put_many_loi_giua_lo_khong_ghi_gi() {
    let a = dev();
    let d = a.store.lock().unwrap().insert(&doc("Công văn giả")).unwrap();
    let good: Vec<Row> = a
        .rows
        .changes_after(0, 5000)
        .into_iter()
        .map(|(_, r)| r)
        .collect();
    let row = a.rows.get("documents", &d.id).unwrap();
    let b = dev();
    let hlc_before = b.rows.max_hlc();

    let bad_content = Row {
        key: "x".repeat(26),
        value: Some(json!({"v": 1, "created_ms": 0, "updated_ms": 0, "fields": {"x": 1}})),
        ..row.clone()
    };
    let bad_table = Row {
        table: "packs".into(),
        ..row.clone()
    };
    let far_future = Row {
        hlc: Hlc {
            ms: now_ms() + 2 * 60 * 60 * 1000,
            ..row.hlc.clone()
        },
        ..row.clone()
    };
    let audit = good.iter().find(|r| r.table == "audit_log").unwrap();
    let mut v = audit.value.clone().unwrap();
    v["action"] = json!("xoa-het");
    let bad_audit = Row {
        value: Some(v),
        ..audit.clone()
    };
    // Mục xấu chèn giữa lô (vị trí 1): lỗi ở bước đổi khuôn (bảng lạ), ở bước kiểm của lõi (nội dung sai, dòng nhật ký
    // hỏng), và lệch đồng hồ. Mọi kiểm tra chạy trước khi mở giao dịch; lỗi SQL trong giao dịch ⇒ rusqlite rollback khi drop.
    for (bad, what) in [
        (bad_table, "bảng lạ"),
        (bad_content, "nội dung sai"),
        (bad_audit, "dòng nhật ký hỏng"),
        (far_future, "lệch đồng hồ"),
    ] {
        let mut lot = good.clone();
        lot.insert(1, bad);
        assert!(matches!(b.rows.put_many(lot), Err(Error::Corrupt(_))), "{what}");
        assert_eq!(
            b.rows.changes_after(0, 5000),
            vec![],
            "{what}: không bản nào được ghi"
        );
        assert!(summary(&b, &d.id).is_none(), "{what}");
        assert_eq!(b.rows.max_hlc(), hlc_before, "{what}");
    }

    // Lô đúng sau đó vẫn ghi bình thường.
    assert_eq!(b.rows.put_many(good).unwrap().len(), 2);
    assert_eq!(summary(&b, &d.id).as_deref(), Some("Công văn giả"));
}

#[test]
fn merge_many_dong_bo_qua_put_many() {
    let a = dev();
    for i in 0..50 {
        a.store
            .lock()
            .unwrap()
            .insert(&doc(&format!("Công văn giả {i}")))
            .unwrap();
    }
    let b = dev();
    let rep = Replica::new("may-b", b.rows.clone());
    let rows: Vec<Row> = a
        .rows
        .changes_after(0, 5000)
        .into_iter()
        .map(|(_, r)| r)
        .collect();
    assert_eq!(rep.merge_many(rows.clone(), now_ms()).unwrap(), 100);
    assert_eq!(
        rep.merge_many(rows, now_ms()).unwrap(),
        0,
        "lần hai không có gì thắng"
    );
    let mut got: Vec<Row> = b
        .rows
        .changes_after(0, 5000)
        .into_iter()
        .map(|(_, r)| r)
        .collect();
    let mut want: Vec<Row> = a
        .rows
        .changes_after(0, 5000)
        .into_iter()
        .map(|(_, r)| r)
        .collect();
    got.sort_by(|x, y| (&x.table, &x.key).cmp(&(&y.table, &y.key)));
    want.sort_by(|x, y| (&x.table, &x.key).cmp(&(&y.table, &y.key)));
    assert_eq!(got, want);
}
