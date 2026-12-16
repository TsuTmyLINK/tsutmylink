//! Hai "máy" qua API cầu `api::link` (P7): ghép đôi QR và so mã số, đồng bộ hai chiều, gỡ thiết bị ⇒ không đồng bộ
//! được nữa. Chạy trên địa chỉ mạng nội bộ thật của máy CI (tsulink từ chối loopback/công cộng - L1); không có ⇒ bỏ qua.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, missing_docs)]

use std::net::SocketAddr;

use tmylink_ffi::api::directory::{DirectoryHandle, generate_db_key};
use tmylink_ffi::api::documents::{DocDirection, DocSort, DocStatus, DocumentInput, DocumentQuery};
use tmylink_ffi::api::link::{LinkCancel, LinkHandle, link_generate_identity, link_generate_storage_key};

struct Dev {
    _dir: tempfile::TempDir,
    db: DirectoryHandle,
    link: LinkHandle,
}

fn dev(alias: &str) -> Dev {
    let dir = tempfile::tempdir().unwrap();
    let db = DirectoryHandle::open(
        dir.path().join("kho.db").to_string_lossy().into_owned(),
        generate_db_key().unwrap(),
        true,
    )
    .unwrap();
    let id = link_generate_identity().unwrap();
    assert_eq!(id.fingerprint.len(), 64);
    let link = LinkHandle::open(
        &db,
        dir.path().join("tsulink").to_string_lossy().into_owned(),
        alias.to_owned(),
        link_generate_storage_key().unwrap(),
        id.cert_der,
        id.key_pkcs8_der,
    )
    .unwrap();
    assert_eq!(link.fingerprint(), id.fingerprint);
    Dev { _dir: dir, db, link }
}

fn input(summary: &str) -> DocumentInput {
    DocumentInput {
        direction: DocDirection::Incoming,
        number: "12/UBND".to_owned(),
        issued_on: None,
        received_on: None,
        issuer: String::new(),
        summary: summary.to_owned(),
        assignee: String::new(),
        department: String::new(),
        due_on: None,
        status: DocStatus::New,
        priority: 0,
        done_on: None,
        leader: String::new(),
        co_departments: String::new(),
        expected_output: String::new(),
        remark: String::new(),
    }
}

fn summaries(d: &Dev) -> Vec<String> {
    let mut v: Vec<String> =
        d.db.query_documents(DocumentQuery {
            text: None,
            direction: None,
            statuses: Vec::new(),
            assignee: None,
            leader: None,
            department: None,
            no_due: false,
            due_from: None,
            due_to: None,
            overdue_on: None,
            sort: DocSort::Number,
            descending: false,
            page: 1,
            page_size: 50,
        })
        .unwrap()
        .items
        .into_iter()
        .map(|x| x.summary)
        .collect();
    v.sort();
    v
}

fn has_lan() -> bool {
    !dev("thu").link.local_addresses().is_empty()
}

/// Ghép đôi `a` (hiện QR) ↔ `b` (quét).
async fn pair_qr(a: &Dev, b: &Dev) {
    let host = a.link.pairing_host().await.unwrap();
    let uri = host.qr_uri().await.unwrap();
    assert!(uri.starts_with("tsulink:1?app=tmylink&"));
    let (h, c) = (host.clone(), LinkCancel::new());
    let acc = tokio::spawn(async move { h.accept_qr(&c).await });
    let got = b.link.join_qr(uri, &LinkCancel::new()).await.unwrap();
    assert_eq!(got.fingerprint, a.link.fingerprint());
    let back = acc.await.unwrap().unwrap();
    assert_eq!(back.fingerprint, b.link.fingerprint());
    assert_eq!(back.alias, "Máy B");
}

/// `from` gọi đồng bộ tới cổng đang nghe của `to`.
async fn sync(from: &Dev, to: &Dev) -> (u32, u32) {
    let l = to.link.listen().await.unwrap();
    let ip = to.link.local_addresses().into_iter().next().unwrap();
    let addr = SocketAddr::new(ip.parse().unwrap(), l.port()).to_string();
    let lc = l.clone();
    let serve = tokio::spawn(async move { lc.serve_one(&LinkCancel::new()).await });
    let rep = from
        .link
        .sync_with(to.link.fingerprint(), addr, &LinkCancel::new())
        .await
        .unwrap();
    let served = serve.await.unwrap().unwrap();
    assert_eq!(served.peer, from.link.fingerprint());
    (rep.rows, served.rows)
}

#[tokio::test(flavor = "multi_thread")]
async fn hai_may_ghep_qr_dong_bo_hai_chieu_roi_go_thiet_bi() {
    if !has_lan() {
        eprintln!("bỏ qua: máy không có địa chỉ mạng nội bộ");
        return;
    }
    let (a, b) = (dev("Máy A"), dev("Máy B"));
    a.db.create_document(input("Công văn từ A")).unwrap();
    b.db.create_document(input("Công văn từ B")).unwrap();
    pair_qr(&a, &b).await;
    assert_eq!(a.link.devices().len(), 1);
    assert_eq!(b.link.devices()[0].alias, "Máy A");

    let (pulled, pushed) = sync(&a, &b).await;
    assert!(pulled >= 1 && pushed >= 1, "{pulled} {pushed}");
    let want = vec!["Công văn từ A".to_owned(), "Công văn từ B".to_owned()];
    assert_eq!(summaries(&a), want);
    assert_eq!(summaries(&b), want);
    // Lặp lại không tạo bản sao (delta rỗng).
    assert_eq!(sync(&b, &a).await, (0, 0));

    // Gỡ thiết bị ⇒ máy kia bị từ chối (ghim mTLS không còn).
    assert!(b.link.remove_device(a.link.fingerprint()).unwrap());
    let l = b.link.listen().await.unwrap();
    let ip = b.link.local_addresses().into_iter().next().unwrap();
    let addr = SocketAddr::new(ip.parse().unwrap(), l.port()).to_string();
    let cancel = LinkCancel::new();
    let lc = (l.clone(), cancel.clone());
    let serve = tokio::spawn(async move { lc.0.serve_one(&lc.1).await });
    let err = a
        .link
        .sync_with(b.link.fingerprint(), addr, &LinkCancel::new())
        .await
        .unwrap_err();
    assert!(err.code.starts_with("link."), "{err:?}");
    cancel.cancel();
    let _ = serve.await;
    // Bên đã gỡ không còn gọi được tới máy kia.
    assert_eq!(
        b.link
            .sync_with(
                a.link.fingerprint(),
                "192.168.0.1:1".to_owned(),
                &LinkCancel::new()
            )
            .await
            .unwrap_err()
            .code,
        "link.rejected"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn so_ma_so_khop_thi_ghep_khong_khop_thi_tu_choi() {
    if !has_lan() {
        return;
    }
    let (a, b) = (dev("Máy A"), dev("Máy B"));
    for confirm in [false, true] {
        let host = a.link.pairing_host().await.unwrap();
        let addr = host.addresses().into_iter().next().unwrap();
        let h = host.clone();
        let acc = tokio::spawn(async move { h.accept_sas(30, &LinkCancel::new()).await });
        let jb = b.link.join_sas(addr, &LinkCancel::new()).await.unwrap();
        let ja = acc.await.unwrap().unwrap();
        assert_eq!(ja.code(), jb.code());
        assert_eq!(ja.code().len(), 6);
        assert_eq!(ja.peer_alias(), "Máy B");
        let fa = tokio::spawn(async move { ja.finish(confirm).await });
        let rb = jb.finish(true).await;
        let ra = fa.await.unwrap();
        assert_eq!(ra.is_ok(), confirm);
        assert_eq!(rb.is_ok(), confirm);
        assert_eq!(b.link.devices().len(), usize::from(confirm));
    }
}

#[test]
fn huy_lam_dung_thao_tac_dang_cho() {
    if !has_lan() {
        return;
    }
    let a = dev("Máy A");
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let host = a.link.pairing_host().await.unwrap();
        host.qr_uri().await.unwrap();
        let cancel = LinkCancel::new();
        let (h, c) = (host.clone(), cancel.clone());
        let t = tokio::spawn(async move { h.accept_qr(&c).await });
        cancel.cancel();
        assert!(cancel.is_cancelled());
        assert_eq!(t.await.unwrap().unwrap_err().code, "link.cancelled");
        assert_eq!(
            a.link
                .join_sas("không-phải-địa-chỉ".to_owned(), &LinkCancel::new())
                .await
                .unwrap_err()
                .code,
            "link.bad_address"
        );
    });
}
