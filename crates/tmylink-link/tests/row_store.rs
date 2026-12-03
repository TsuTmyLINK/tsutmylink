//! Hợp đồng `RowStore` của tsulink trên kho lõi (ADR-0008, phiếu HD1R) + hội tụ hai máy + đồng bộ thật hai `Node`.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::json;
use tmylink_core::hlc::Timestamp;
use tmylink_core::{Document, MemoryKeyProvider, Store};
use tmylink_link::{CoreRowStore, Error, from_link_hlc, open_node, to_link_hlc};
use tsulink::identity::DeviceIdentity;
use tsulink::node::{Node, local_ips};
use tsulink::sync::hlc::Hlc;
use tsulink::sync::table::{Cursor, Replica, Row, RowStore};

struct Dev {
    store: Arc<Mutex<Store>>,
    rows: Arc<CoreRowStore>,
    dir: tempfile::TempDir,
}

fn dev() -> Dev {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let store = Arc::new(Mutex::new(
        Store::open(&dir.path().join("kho.tmydb"), &keys, true).unwrap(),
    ));
    let rows = Arc::new(CoreRowStore::new(store.clone()).unwrap());
    Dev { store, rows, dir }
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
    let id = DeviceIdentity::generate().unwrap();
    open_node(
        d.dir.path().join("tsulink"),
        alias,
        d.rows.clone(),
        id.cert_der(),
        id.key_pkcs8_der(),
    )
    .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn hai_node_ghep_doi_dong_bo_hai_chieu_khong_ban_ro() {
    let Some(ip) = local_ips().into_iter().find(IpAddr::is_ipv4) else {
        eprintln!("bỏ qua: máy không có địa chỉ IPv4 mạng nội bộ");
        return;
    };
    let (da, db) = (dev(), dev());
    let (a, b) = (node(&da, "Máy tính (giả)"), node(&db, "Điện thoại (giả)"));

    // Ghép đôi QR.
    let host = a.pairing_host(0).await.unwrap();
    let uri = host.qr_uri(vec![ip]).await.unwrap();
    let h = host.clone();
    let acc = tokio::spawn(async move { h.accept_qr(None).await });
    b.join_qr(uri, None).await.unwrap();
    acc.await.unwrap().unwrap();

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
    let srv = tokio::spawn(async move { l.serve_one(vec![], None, None).await });
    a.sync_with(
        b.fingerprint().to_owned(),
        SocketAddr::new(ip, port),
        vec![],
        None,
        None,
    )
    .await
    .unwrap();
    srv.await.unwrap().unwrap();

    assert_eq!(summary(&db, &x.id).as_deref(), Some("Văn bản đến từ A (giả)"));
    assert_eq!(summary(&da, &y.id).as_deref(), Some("Văn bản đi từ B (giả)"));
    for d in [&da, &db] {
        let data = d.dir.path().join("tsulink");
        assert!(!data.join("rows.jsonl").exists(), "không có bản rõ trên đĩa");
        assert!(data.join("devices.json").exists());
    }
    // Đồng hồ lõi B vượt mốc nhận về.
    let z = db.store.lock().unwrap().update(&x.id, &doc("B sửa lại")).unwrap();
    assert!(z.hlc > x.hlc);
}
