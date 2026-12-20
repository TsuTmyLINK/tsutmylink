//! Nhật ký số thứ tự cho TsuLink (lược đồ v4, ADR-0008 mục 2.3): `seq` tăng nghiêm ngặt, một dòng mỗi bản ghi,
//! bắt mọi đường ghi, bền qua mở lại kho; con trỏ, mã nhật ký, dọn bia mộ.
#![allow(missing_docs, clippy::unwrap_used, clippy::expect_used)]

mod common;

use tmylink_core::hlc::WallClock;
use tmylink_core::{
    AUDIT_TABLE, DbKey, Document, Entity, LogRow, MemoryKeyProvider, Note, Store, SyncCursor,
};

fn doc(summary: &str) -> Document {
    Document {
        summary: summary.into(),
        ..Document::default()
    }
}

fn all(s: &Store) -> Vec<(u64, LogRow)> {
    s.log_after(0, 5000).unwrap()
}

fn seqs(s: &Store) -> Vec<u64> {
    all(s).into_iter().map(|x| x.0).collect()
}

#[test]
fn moi_lan_ghi_cap_seq_moi_va_mot_dong_moi_ban_ghi() {
    let mut f = common::open();
    let d = f.store.insert(&doc("Công văn giả 1")).unwrap();
    let s1 = f.store.row_seq("documents", &d.id).unwrap().unwrap();
    f.clock.set(common::T0 + 1000);
    f.store.update(&d.id, &doc("Công văn giả 1 (sửa)")).unwrap();
    let s2 = f.store.row_seq("documents", &d.id).unwrap().unwrap();
    assert!(s2 > s1, "sửa phải nhận seq mới lớn hơn");
    f.store.delete::<Document>(&d.id).unwrap();
    let s3 = f.store.row_seq("documents", &d.id).unwrap().unwrap();
    assert!(s3 > s2, "xoá (bia mộ) cũng nhận seq mới");

    let rows = all(&f.store);
    let docs: Vec<_> = rows
        .iter()
        .filter(|(_, r)| matches!(r, LogRow::Record(c) if c.entity == Entity::Document))
        .collect();
    assert_eq!(docs.len(), 1, "một dòng nhật ký cho mỗi bản ghi");
    assert!(matches!(&docs[0].1, LogRow::Record(c) if c.deleted && c.fields.is_empty()));
    // 3 dòng nhật ký thao tác (create, update, delete) + 1 bản ghi.
    let audits = rows.iter().filter(|(_, r)| matches!(r, LogRow::Audit(_))).count();
    assert_eq!(audits, 3);
    let s = seqs(&f.store);
    assert!(s.windows(2).all(|w| w[0] < w[1]), "seq tăng nghiêm ngặt: {s:?}");
}

#[test]
fn ghi_nhan_ve_qua_apply_cung_cap_seq() {
    let mut a = common::open();
    let mut b = common::open();
    let d = a.store.insert(&doc("Tờ trình giả")).unwrap();
    let before = b.store.log_after(0, 5000).unwrap().len();
    b.store
        .apply_changes(&a.store.changes_since(None, 5000).unwrap())
        .unwrap();
    b.store
        .apply_audit(&a.store.audit_since(None, 5000).unwrap())
        .unwrap();
    assert!(b.store.row_seq("documents", &d.id).unwrap().is_some());
    assert_eq!(b.store.log_after(0, 5000).unwrap().len(), before + 2);
    // Áp lại (bản cũ/trùng) không cấp seq mới.
    let s = seqs(&b.store);
    b.store
        .apply_changes(&a.store.changes_since(None, 5000).unwrap())
        .unwrap();
    b.store
        .apply_audit(&a.store.audit_since(None, 5000).unwrap())
        .unwrap();
    assert_eq!(seqs(&b.store), s);
}

#[test]
fn log_after_phan_trang_va_log_get() {
    let mut f = common::open();
    for i in 0..5 {
        f.store
            .insert(&Note {
                body: format!("Ghi chú giả {i}"),
                ..Note::default()
            })
            .unwrap();
    }
    let first = f.store.log_after(0, 3).unwrap();
    assert_eq!(first.len(), 3);
    let rest = f.store.log_after(first[2].0, 5000).unwrap();
    assert_eq!(rest.len(), 10 - 3);
    assert!(rest[0].0 > first[2].0);
    let a = all(&f.store)
        .into_iter()
        .find_map(|(_, r)| match r {
            LogRow::Audit(a) => Some(a),
            LogRow::Record(_) => None,
        })
        .unwrap();
    assert!(matches!(
        f.store.log_get(AUDIT_TABLE, &a.hlc).unwrap(),
        Some(LogRow::Audit(_))
    ));
    assert!(
        f.store.log_get("packs", "x").is_err(),
        "bảng riêng thiết bị không lộ qua nhật ký"
    );
    assert!(f.store.log_get("documents", "khong-co").unwrap().is_none());
}

#[test]
fn seq_log_id_con_tro_ben_qua_mo_lai_va_seq_theo_gio() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::random().unwrap();
    let (log, last) = {
        let mut s = Store::open(&path, &keys, true).unwrap();
        s.insert(&doc("Giả A")).unwrap();
        s.set_sync_cursor(
            "ab".repeat(32).as_str(),
            &SyncCursor {
                log: "c".repeat(32),
                seq: 7,
            },
        )
        .unwrap();
        (s.log_id().unwrap(), *seqs(&s).last().unwrap())
    };
    // seq theo micro giây hiện tại (phòng mất điện làm rơi giao dịch cuối).
    let now_us = tmylink_core::hlc::SystemClock.now_ms() * 1000;
    assert!(
        last + 60_000_000 > now_us && last <= now_us + 1000,
        "seq ~ giờ µs: {last} vs {now_us}"
    );
    let mut s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.log_id().unwrap(), log, "mã nhật ký cố định suốt đời kho");
    assert_eq!(
        s.sync_cursor(&"ab".repeat(32)).unwrap(),
        Some(SyncCursor {
            log: "c".repeat(32),
            seq: 7
        })
    );
    s.insert(&doc("Giả B")).unwrap();
    assert!(*seqs(&s).last().unwrap() > last, "seq vẫn tăng sau khi mở lại");
}

#[test]
fn max_hlc_va_don_bia_mo() {
    let mut f = common::open();
    assert!(f.store.max_hlc().unwrap().is_none());
    let d = f.store.insert(&doc("Giả cũ")).unwrap();
    f.store.delete::<Document>(&d.id).unwrap();
    let keep = f.store.insert(&doc("Giả giữ")).unwrap();
    let max = f.store.max_hlc().unwrap().unwrap();
    assert_eq!(
        max.to_string(),
        f.store.audit_since(None, 5000).unwrap().last().unwrap().hlc
    );
    assert_eq!(f.store.purge_tombstones(common::T0).unwrap(), 0, "chưa tới hạn");
    assert_eq!(f.store.purge_tombstones(common::T0 + 1).unwrap(), 1);
    assert!(f.store.row_seq("documents", &d.id).unwrap().is_none());
    assert!(f.store.row_seq("documents", &keep.id).unwrap().is_some());
}

#[test]
fn nang_cap_tu_v3_cap_seq_theo_hlc() {
    use rusqlite::Connection;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::new(DbKey::from_bytes([0x42; 32]));
    {
        let mut s = Store::open(&path, &keys, true).unwrap();
        s.insert(&doc("Giả 1")).unwrap();
        s.insert(&doc("Giả 2")).unwrap();
    }
    // Hạ về v3: bỏ bảng/trigger v4, cột v5, bảng v6 và v7, như kho của bản P6 - mở lại phải chạy lần lượt migration v4 tới v7.
    {
        let c = Connection::open(&path).unwrap();
        let hex = "42".repeat(32);
        c.execute_batch(&format!(
            "PRAGMA cipher = 'sqlcipher'; PRAGMA legacy = 4; PRAGMA key = 'x''{hex}''';"
        ))
        .unwrap();
        let triggers: Vec<String> = c
            .prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger'")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        for t in triggers {
            c.execute_batch(&format!("DROP TRIGGER {t};")).unwrap();
        }
        c.execute_batch(
            "DROP VIEW directory_systems; DROP VIEW danhba_hidden; DROP TABLE danhba_merged; DROP TABLE danhba_seen; DROP TABLE danhba_fts;
             DROP TABLE danhba_systems; DROP TABLE danhba_groups;
             DROP TABLE sync_log; DROP TABLE sync_seq; DROP TABLE sync_cursors;
             DROP TABLE attachments; DROP TABLE attachment_blobs;
             ALTER TABLE documents DROP COLUMN leader; ALTER TABLE documents DROP COLUMN co_departments;
             ALTER TABLE documents DROP COLUMN expected_output; ALTER TABLE documents DROP COLUMN remark;
             PRAGMA user_version = 3;",
        )
        .unwrap();
    }
    let s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.schema_version().unwrap(), tmylink_core::store::SCHEMA_VERSION);
    let rows = all(&s);
    assert_eq!(rows.len(), 4, "2 bản ghi + 2 dòng nhật ký");
    let hlcs: Vec<&str> = rows.iter().map(|(_, r)| r.hlc()).collect();
    assert!(hlcs.windows(2).all(|w| w[0] <= w[1]), "backfill theo thứ tự HLC");
    assert_eq!(rows.iter().map(|x| x.0).collect::<Vec<_>>(), vec![1, 2, 3, 4]);
}
