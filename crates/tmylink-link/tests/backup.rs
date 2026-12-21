//! Sao lưu `.tsubak` + khôi phục (P7 mục 3, ADR-0010): khứ hồi đủ mọi bảng, mã hoá mặc định, sai mật khẩu, LWW khi
//! khôi phục, lặp lại không tạo bản sao, tệp bị sửa / sai app / khác lược đồ / sai khuôn bị từ chối mà kho không đổi.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use tmylink_core::store::SCHEMA_VERSION;
use tmylink_core::{Document, Entity, MemoryKeyProvider, Note, Store, Unit};
use tmylink_link::APP_ID;
use tmylink_link::backup::{
    ATTACHMENT_DIR, AUDIT_PATH, BackupError, entity_path, export_backup, export_backup_file, inspect_backup,
    inspect_backup_file, parse_backup, restore_backup, restore_backup_file,
};
use tsulink::tsubak::{self, Entry, Fault};

/// Mật khẩu giả cho test (đủ 10 ký tự sau NFKC).
const PW: &str = "mat-khau-gia-test";
const NOW: u64 = 1_764_720_000;

struct Kho {
    store: Store,
    _dir: tempfile::TempDir,
}

fn kho() -> Kho {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let store = Store::open(&dir.path().join("kho.tmydb"), &keys, true).unwrap();
    Kho { store, _dir: dir }
}

fn doc(summary: &str) -> Document {
    Document {
        summary: summary.into(),
        ..Document::default()
    }
}

/// Kho mẫu: đủ loại bản ghi, có sửa (nhật ký `update`) và xoá (bia mộ).
fn kho_mau() -> (Kho, String, String) {
    let mut k = kho();
    let s = &mut k.store;
    s.insert(&Unit {
        name: "Đơn vị giả".into(),
        ..Unit::default()
    })
    .unwrap();
    let d = s.insert(&doc("Công văn giả số 1")).unwrap();
    s.update(&d.id, &doc("Công văn giả số 1 (đã sửa)")).unwrap();
    let gone = s.insert(&doc("Văn bản giả sẽ xoá")).unwrap();
    s.delete::<Document>(&gone.id).unwrap();
    s.insert(&Note {
        body: "Ghi chú giả".into(),
        ..Note::default()
    })
    .unwrap();
    s.set_setting("ui.theme", "dark").unwrap();
    (k, d.id, gone.id)
}

fn snapshot(s: &Store) -> Vec<Vec<tmylink_core::Change>> {
    Entity::ALL.iter().map(|e| s.all_changes(*e).unwrap()).collect()
}

fn summary(s: &Store, id: &str) -> Option<String> {
    s.get::<Document>(id).unwrap().map(|d| d.data.summary)
}

#[test]
fn khu_hoi_ma_hoa_du_moi_bang() {
    let (a, _, _) = kho_mau();
    let (bytes, sum) = export_backup(&a.store, Some(PW), NOW).unwrap();
    assert_eq!(sum.tombstones, 1);
    assert_eq!(sum.records, 4);
    assert!(sum.audit >= 6);

    // Phần công khai: có mã hoá, không lộ lược đồ.
    let info = inspect_backup(&bytes).unwrap();
    assert!(info.encrypted);
    assert_eq!(info.schema_version, None);
    // Bản rõ không lộ trong tệp mã hoá.
    let needle = "Công văn giả".as_bytes();
    assert!(!bytes.windows(needle.len()).any(|w| w == needle));

    let mut b = kho();
    let r = restore_backup(&mut b.store, &bytes, Some(PW)).unwrap();
    assert_eq!(r.applied, 5);
    assert_eq!(r.skipped, 0);
    assert_eq!(r.audit_added, sum.audit);
    assert_eq!(snapshot(&b.store), snapshot(&a.store));
    assert_eq!(b.store.all_audit().unwrap(), a.store.all_audit().unwrap());
    assert_eq!(b.store.setting("ui.theme").unwrap().as_deref(), Some("dark"));

    // Kho khôi phục giữ mã nút riêng: lần ghi kế mang nút của B, không trùng HLC với A (ADR-0004 mục 4.7).
    assert_ne!(a.store.node(), b.store.node());
    let n = b.store.insert(&doc("Ghi sau khôi phục")).unwrap();
    let hlc = b
        .store
        .all_changes(Entity::Document)
        .unwrap()
        .into_iter()
        .find(|c| c.id == n.id)
        .unwrap()
        .hlc;
    assert!(hlc.ends_with(&b.store.node().to_string()));

    // Lặp lại không tạo bản sao.
    let again = restore_backup(&mut b.store, &bytes, Some(PW)).unwrap();
    assert_eq!(again.applied, 0);
    assert_eq!(again.audit_added, 0);
}

#[test]
fn sai_mat_khau_va_mat_khau_yeu() {
    let (a, _, _) = kho_mau();
    assert!(matches!(
        export_backup(&a.store, Some("ngan"), NOW),
        Err(BackupError::Link(tsulink::Error::WeakPassword))
    ));
    let (bytes, _) = export_backup(&a.store, Some(PW), NOW).unwrap();
    let mut b = kho();
    for pw in [Some("mat-khau-sai-hoan-toan"), None] {
        assert!(matches!(
            restore_backup(&mut b.store, &bytes, pw),
            Err(BackupError::Link(tsulink::Error::WrongPassword))
        ));
    }
    assert!(snapshot(&b.store).iter().all(Vec::is_empty));
}

#[test]
fn khong_ma_hoa_doc_duoc_va_khoi_phuc_theo_lww() {
    let (mut a, id, gone) = kho_mau();
    let (bytes, _) = export_backup(&a.store, None, NOW).unwrap();
    let info = inspect_backup(&bytes).unwrap();
    assert!(!info.encrypted);
    assert_eq!(info.schema_version, Some(u32::try_from(SCHEMA_VERSION).unwrap()));

    // Sau khi sao lưu: sửa tiếp ở A ⇒ khôi phục bản cũ KHÔNG đè bản mới hơn.
    a.store.update(&id, &doc("Bản mới hơn bản sao lưu")).unwrap();
    let r = restore_backup(&mut a.store, &bytes, None).unwrap();
    assert_eq!(r.applied, 0);
    assert_eq!(summary(&a.store, &id).as_deref(), Some("Bản mới hơn bản sao lưu"));
    // Bia mộ không sống lại.
    assert_eq!(summary(&a.store, &gone), None);

    // Xoá ở A sau sao lưu ⇒ khôi phục bản cũ không làm sống lại.
    a.store.delete::<Document>(&id).unwrap();
    restore_backup(&mut a.store, &bytes, None).unwrap();
    assert_eq!(summary(&a.store, &id), None);
}

/// Bản sao lưu do test tự đóng (khuôn hợp lệ, nội dung tuỳ ý).
fn dong(schema: u32, entries: &[Entry]) -> Vec<u8> {
    tsubak::export(APP_ID, schema, entries, None, NOW).unwrap()
}

fn du_bang(a: &Store) -> Vec<Entry> {
    let mut v: Vec<Entry> = Entity::ALL
        .iter()
        .map(|e| Entry {
            path: entity_path(*e),
            data: serde_json::to_vec(&a.all_changes(*e).unwrap()).unwrap(),
        })
        .collect();
    v.push(Entry {
        path: AUDIT_PATH.into(),
        data: serde_json::to_vec(&a.all_audit().unwrap()).unwrap(),
    });
    v
}

#[test]
fn tu_choi_khac_luoc_do_sai_app_sai_khuon() {
    let (a, _, _) = kho_mau();
    let local = u32::try_from(SCHEMA_VERSION).unwrap();

    // Khác lược đồ: báo ngay ở bước xem trước (không mã hoá) và ở bước khôi phục.
    let newer = dong(local + 1, &du_bang(&a.store));
    assert!(matches!(
        inspect_backup(&newer),
        Err(BackupError::SchemaMismatch { backup, local: l }) if backup == local + 1 && l == local
    ));
    assert!(matches!(
        parse_backup(&newer, None),
        Err(BackupError::SchemaMismatch { .. })
    ));

    // Sai app.
    let other = tsubak::export("app-khac", local, &du_bang(&a.store), None, NOW).unwrap();
    assert!(matches!(
        inspect_backup(&other),
        Err(BackupError::Link(tsulink::Error::Backup(Fault::WrongApp)))
    ));

    // Tệp lạ, thiếu bảng, bản ghi nằm sai bảng, JSON hỏng.
    let mut la = du_bang(&a.store);
    la.push(Entry {
        path: "data/la.json".into(),
        data: b"[]".to_vec(),
    });
    let mut thieu = du_bang(&a.store);
    thieu.retain(|e| e.path != entity_path(Entity::Note));
    let mut sai_bang = du_bang(&a.store);
    let docs = sai_bang
        .iter()
        .find(|e| e.path == entity_path(Entity::Document))
        .unwrap()
        .data
        .clone();
    sai_bang
        .iter_mut()
        .find(|e| e.path == entity_path(Entity::Unit))
        .unwrap()
        .data = docs;
    let mut hong = du_bang(&a.store);
    hong[0].data = b"{khong phai json".to_vec();
    let mut b = kho();
    for entries in [la, thieu, sai_bang, hong] {
        assert!(matches!(
            restore_backup(&mut b.store, &dong(local, &entries), None),
            Err(BackupError::Format(_))
        ));
    }

    // Một bản ghi hỏng ⇒ cả bản sao lưu bị từ chối, kho không đổi (một giao dịch).
    let mut mot_hong = du_bang(&a.store);
    let mut rows: Vec<serde_json::Value> = serde_json::from_slice(&mot_hong[3].data).unwrap();
    rows.last_mut().unwrap()["id"] = "khong-phai-uuid".into();
    mot_hong[3].data = serde_json::to_vec(&rows).unwrap();
    assert!(matches!(
        restore_backup(&mut b.store, &dong(local, &mot_hong), None),
        Err(BackupError::Core(_))
    ));
    assert!(snapshot(&b.store).iter().all(Vec::is_empty));
    assert_eq!(b.store.all_audit().unwrap(), vec![]);
}

#[test]
fn tep_bi_sua_khong_bao_gio_doi_du_lieu_im_lang() {
    let (a, _, _) = kho_mau();
    let goc = snapshot(&a.store);

    // Không mã hoá: sửa từng byte (bước 7) ⇒ hoặc bị từ chối, hoặc (byte không mang dữ liệu, vd. giờ sửa tệp trong
    // tiêu đề zip) dữ liệu khôi phục khớp từng bản ghi với bản gốc. Không bao giờ ra dữ liệu khác mà không báo.
    let (bytes, _) = export_backup(&a.store, None, NOW).unwrap();
    let mut tu_choi = 0;
    for i in (0..bytes.len()).step_by(7) {
        let mut t = bytes.clone();
        t[i] ^= 0x55;
        match parse_backup(&t, None) {
            Err(BackupError::Link(_) | BackupError::Format(_) | BackupError::SchemaMismatch { .. }) => {
                tu_choi += 1;
            }
            Err(e) => panic!("byte {i}: lỗi lạ {e:?}"),
            Ok(p) => {
                let mut b = kho();
                b.store.restore(&p.changes, &p.audit).unwrap();
                assert_eq!(
                    snapshot(&b.store),
                    goc,
                    "byte {i} đổi dữ liệu mà không bị phát hiện"
                );
            }
        }
    }
    assert!(tu_choi > bytes.len() / 7 / 2);

    // Có mã hoá: byte giữa tệp thuộc bản mã (AEAD) ⇒ luôn bị từ chối, kho không đổi.
    let (mut enc, _) = export_backup(&a.store, Some(PW), NOW).unwrap();
    let mid = enc.len() / 2;
    enc[mid] ^= 0x55;
    let mut b = kho();
    assert!(matches!(
        restore_backup(&mut b.store, &enc, Some(PW)),
        Err(BackupError::Link(tsulink::Error::Backup(_)))
    ));
    assert!(snapshot(&b.store).iter().all(Vec::is_empty));
}

/// Hạt giống fuzz `backup_parse` (tệp rỗng hợp lệ, dữ liệu giả) phải được nhận - nếu không, fuzz chỉ chạm nhánh từ chối.
#[test]
fn hat_giong_fuzz_hop_le() {
    let seed = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../fuzz/seeds/backup_parse/rong-khong-du-lieu"
    ))
    .unwrap();
    let p = parse_backup(&seed, None).unwrap();
    assert_eq!((p.changes.len(), p.audit.len()), (0, 0));
}

/// Bộ bản ghi như bản sao lưu lược đồ 4-7: chưa có bảng tệp đính kèm (ADR-0021).
fn du_bang_cu(a: &Store) -> Vec<Entry> {
    let path = entity_path(Entity::Attachment);
    du_bang(a).into_iter().filter(|e| e.path != path).collect()
}

/// Bộ bản ghi như bản sao lưu lược đồ v4 thật: văn bản KHÔNG có 4 trường v5 (ADR-0015).
fn du_bang_v4(a: &Store) -> Vec<Entry> {
    let mut v = du_bang_cu(a);
    let path = entity_path(Entity::Document);
    let e = v.iter_mut().find(|e| e.path == path).unwrap();
    let mut rows: Vec<tmylink_core::Change> = serde_json::from_slice(&e.data).unwrap();
    for r in &mut rows {
        for f in ["leader", "co_departments", "expected_output", "remark"] {
            r.fields.remove(f);
        }
    }
    e.data = serde_json::to_vec(&rows).unwrap();
    v
}

#[test]
fn khoi_phuc_ban_sao_luu_v4_vao_v8() {
    assert_eq!(
        SCHEMA_VERSION, 8,
        "đường nâng chỉ viết cho v4-v7 ⇒ v8; lên v9 phải viết lại"
    );
    let (a, id, gone) = kho_mau();
    let v4 = dong(4, &du_bang_v4(&a.store));
    assert!(inspect_backup(&v4).is_ok());
    let mut b = kho();
    let r = restore_backup(&mut b.store, &v4, None).unwrap();
    assert!(r.applied > 0);
    let d = b.store.get::<Document>(&id).unwrap().unwrap().data;
    assert_eq!(d.summary, "Công văn giả số 1 (đã sửa)");
    assert_eq!((d.leader.as_str(), d.remark.as_str()), ("", ""));
    assert!(
        b.store.get::<Document>(&gone).unwrap().is_none(),
        "bia mộ giữ nguyên"
    );

    // Bản ghi đã mang trường v5 mà khai lược đồ v4 ⇒ không phải bản v4 thật ⇒ từ chối, kho không đổi.
    let gia = dong(4, &du_bang_cu(&a.store));
    let mut c = kho();
    let truoc = snapshot(&c.store);
    assert!(matches!(
        restore_backup(&mut c.store, &gia, None),
        Err(BackupError::Format(_))
    ));
    assert_eq!(snapshot(&c.store), truoc);

    // Lược đồ cũ hơn v4 vẫn bị từ chối.
    assert!(matches!(
        inspect_backup(&dong(3, &du_bang_v4(&a.store))),
        Err(BackupError::SchemaMismatch { .. })
    ));
}

/// Đặt độ ưu tiên của mọi văn bản còn sống trong bộ bản ghi.
fn dat_do_khan(v: &mut [Entry], p: i64) {
    let path = entity_path(Entity::Document);
    let e = v.iter_mut().find(|e| e.path == path).unwrap();
    let mut rows: Vec<tmylink_core::Change> = serde_json::from_slice(&e.data).unwrap();
    for r in rows.iter_mut().filter(|r| !r.deleted) {
        r.fields.insert("priority".into(), serde_json::Value::from(p));
    }
    e.data = serde_json::to_vec(&rows).unwrap();
}

/// ADR-0016 mục 2.1: bản v4/v5 mang "Khẩn" cũ (2) ⇒ khôi phục thành Khẩn (1), không thành Hoả tốc; bản v6/v7 giữ Hoả tốc (2).
#[test]
fn khoi_phuc_doi_do_uu_tien_cu_thanh_do_khan() {
    let (a, id, _) = kho_mau();
    for (schema, mut entries, want) in [
        (4, du_bang_v4(&a.store), 1),
        (5, du_bang_cu(&a.store), 1),
        (6, du_bang_cu(&a.store), 2),
        (7, du_bang_cu(&a.store), 2),
        (8, du_bang(&a.store), 2),
    ] {
        dat_do_khan(&mut entries, 2);
        let mut b = kho();
        restore_backup(&mut b.store, &dong(schema, &entries), None).unwrap();
        let d = b.store.get::<Document>(&id).unwrap().unwrap().data;
        assert_eq!(d.priority, want, "lược đồ {schema}");
    }
}

const PDF: &[u8] = b"%PDF-1.7\n%\xe2\xe3\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01";

/// Kho mẫu có hai văn bản cùng đính kèm một PDF (nội dung chỉ vào bản sao lưu MỘT lần) và một ảnh.
fn kho_co_tep() -> (Kho, String) {
    let (mut k, id, _) = kho_mau();
    let d2 = k.store.insert(&doc("Công văn giả số 2")).unwrap();
    k.store.add_attachment(&id, "Công văn.pdf", PDF).unwrap();
    k.store.add_attachment(&d2.id, "Bản sao.pdf", PDF).unwrap();
    k.store.add_attachment(&id, "anh.png", PNG).unwrap();
    (k, id)
}

fn noi_dung(s: &Store) -> Vec<(String, Vec<u8>)> {
    let mut v: Vec<_> = s
        .all_attachments()
        .unwrap()
        .into_iter()
        .map(|a| (a.name.clone(), s.attachment_data(&a.id).unwrap().1))
        .collect();
    v.sort();
    v
}

/// ADR-0021 mục 2.3: bản sao lưu mang nội dung tệp (không lặp), khôi phục vào kho trống giữ nguyên tệp - cả đường mảng byte
/// lẫn đường tệp theo luồng; khôi phục lặp lại vô hại.
#[test]
fn sao_luu_va_khoi_phuc_giu_tep_dinh_kem() {
    let (a, _) = kho_co_tep();
    let (bytes, sum) = export_backup(&a.store, Some(PW), NOW).unwrap();
    assert_eq!(sum.files, 2);
    let mut b = kho();
    let r = restore_backup(&mut b.store, &bytes, Some(PW)).unwrap();
    assert_eq!((r.files_stored, r.files_skipped), (2, 0));
    assert_eq!(noi_dung(&b.store), noi_dung(&a.store));

    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("sao-luu.tsubak");
    let sum = export_backup_file(&a.store, &out, Some(PW), NOW, &mut tsubak::Control::default()).unwrap();
    assert_eq!(sum.files, 2);
    assert!(inspect_backup_file(&out).unwrap().encrypted);
    let mut c = kho();
    let r = restore_backup_file(&mut c.store, &out, Some(PW), &mut tsubak::Control::default()).unwrap();
    assert_eq!((r.files_stored, r.files_skipped), (2, 0));
    assert_eq!(noi_dung(&c.store), noi_dung(&a.store));
    let again = restore_backup_file(&mut c.store, &out, Some(PW), &mut tsubak::Control::default()).unwrap();
    assert_eq!((again.applied, again.files_stored), (0, 0));
    assert!(matches!(
        restore_backup_file(
            &mut c.store,
            &out,
            Some("sai-mat-khau-gia"),
            &mut tsubak::Control::default()
        ),
        Err(BackupError::Link(_))
    ));
}

/// Mục nội dung không khớp bản ghi (tên mục sai mã băm, nội dung lạ, sai loại so với bản ghi) ⇒ bỏ qua và đếm, bản ghi vẫn
/// khôi phục; tệp thiếu nội dung hiện là "chưa có nội dung".
#[test]
fn noi_dung_la_trong_ban_sao_luu_bi_bo_qua() {
    let (a, id) = kho_co_tep();
    let mut v = du_bang(&a.store);
    let sha_png = a
        .store
        .all_attachments()
        .unwrap()
        .into_iter()
        .find(|f| f.name == "anh.png")
        .unwrap()
        .sha256;
    // PDF đặt dưới tên mục của ảnh (tên mục ≠ SHA-256 nội dung); một tệp lạ đúng khuôn tên.
    v.push(Entry {
        path: format!("{ATTACHMENT_DIR}{sha_png}"),
        data: PDF.to_vec(),
    });
    v.push(Entry {
        path: format!("{ATTACHMENT_DIR}{}", "0".repeat(64)),
        data: b"MZ khong phai tep".to_vec(),
    });
    let mut b = kho();
    let r = restore_backup(&mut b.store, &dong(8, &v), None).unwrap();
    assert_eq!((r.files_stored, r.files_skipped), (0, 2));
    let files = b.store.attachments(&id).unwrap();
    assert_eq!(files.len(), 2);
    assert!(files.iter().all(|f| !f.has_content));
    // Bản lược đồ 8 mà có mục lạ ngoài `data/` và `dinh-kem/` ⇒ từ chối cả bản.
    let mut w = du_bang(&a.store);
    w.push(Entry {
        path: "khac/x".into(),
        data: b"x".to_vec(),
    });
    assert!(matches!(
        restore_backup(&mut kho().store, &dong(8, &w), None),
        Err(BackupError::Format(_))
    ));
}

/// Bản lược đồ 7 (chưa có bảng tệp) vẫn khôi phục được; bản lược đồ 7 mang bảng tệp ⇒ không phải bản thật ⇒ từ chối.
#[test]
fn ban_sao_luu_v7_khong_co_tep() {
    let (a, id) = kho_co_tep();
    let mut b = kho();
    restore_backup(&mut b.store, &dong(7, &du_bang_cu(&a.store)), None).unwrap();
    assert!(b.store.get::<Document>(&id).unwrap().is_some());
    assert_eq!(b.store.all_attachments().unwrap().len(), 0);
    assert!(matches!(
        restore_backup(&mut kho().store, &dong(7, &du_bang(&a.store)), None),
        Err(BackupError::Format(_))
    ));
}
