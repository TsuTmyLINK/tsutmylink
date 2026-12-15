#![allow(clippy::unwrap_used)]

use super::*;
use crate::key::MemoryKeyProvider;
use crate::model::Document;

const PDF: &[u8] = b"%PDF-1.7\n%\xe2\xe3\n1 0 obj\n";
const DOCX: &[u8] = b"PK\x03\x04\x14\x00\x06\x00rest";

fn store() -> (Store, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let keys = MemoryKeyProvider::random().unwrap();
    let s = Store::open(&dir.path().join("kho.tmydb"), &keys, true).unwrap();
    (s, dir)
}

fn doc(s: &mut Store) -> String {
    s.insert(&Document {
        summary: "Về việc thử tệp đính kèm".into(),
        ..Document::default()
    })
    .unwrap()
    .id
}

#[test]
fn sanitize_name_cases() {
    assert_eq!(
        sanitize_name("C:\\Users\\a\\Công văn 12.pdf").unwrap(),
        "Công văn 12.pdf"
    );
    assert_eq!(sanitize_name("../../etc/passwd.txt").unwrap(), "passwd.txt");
    assert_eq!(
        sanitize_name("  a\u{0}b<>:\"|?*\t  c  .docx. ").unwrap(),
        "ab c.docx"
    );
    // NFD (macOS) ⇒ NFC.
    assert_eq!(
        sanitize_name("Co\u{0302}ng va\u{0306}n.pdf").unwrap(),
        "Công văn.pdf"
    );
    for bad in [
        "",
        "...",
        ".pdf",
        "noext",
        "CON.pdf",
        "nul.txt",
        "com1.tar.pdf",
        "a.p d f",
        "a.",
        "CONIN$.txt",
        "com0.pdf",
        "LPT¹.pdf",
        "\u{202E}\u{200B}.pdf",
    ] {
        assert_eq!(sanitize_name(bad), Err(AttachmentError::BadName), "{bad:?}");
    }
    // Ký tự định dạng vô hình (giả mạo hiển thị) bị bỏ.
    assert_eq!(
        sanitize_name("hoso\u{202E}xcod\u{200B}.pdf").unwrap(),
        "hosoxcod.pdf"
    );
    let long = format!("{}.pdf", "a".repeat(500));
    let n = sanitize_name(&long).unwrap();
    assert_eq!(n.chars().count(), MAX_NAME_CHARS);
    assert_eq!(split_ext(&n).map(|x| x.1), Some("pdf"));
    // Chữ có dấu 3 byte: trần byte cắt trước trần ký tự, không cắt giữa ký tự.
    let n = sanitize_name(&format!("{}.pdf", "ắ".repeat(500))).unwrap();
    assert!(n.len() <= MAX_NAME_BYTES, "{}", n.len());
    assert_eq!(n.chars().count(), 65 + 4);
    assert_eq!(split_ext(&n).map(|x| x.1), Some("pdf"));
}

#[test]
fn confidential_names() {
    for n in [
        "QD TỐI MẬT.pdf",
        "tài-liệu-mật.docx",
        "Bi_mat_nha_nuoc.pdf x bí mật nhà nước.pdf",
        "CV MẬT 12.pdf",
    ] {
        assert!(looks_confidential(n), "{n}");
    }
    for n in ["mặt bằng.pdf", "mất điện.pdf", "Mật khẩu wifi.txt", "Báo cáo.pdf"] {
        assert!(!looks_confidential(n), "{n}");
    }
}

#[test]
fn classify_by_magic_and_extension() {
    assert_eq!(classify("a.pdf", PDF).unwrap().1.mime, "application/pdf");
    assert_eq!(classify("a.DOCX", DOCX).unwrap().1.ext, "docx");
    assert!(classify("a.jpg", &[0xFF, 0xD8, 0xFF, 0xE0, 1]).is_ok());
    assert!(classify("ghi chu.txt", "Nội dung".as_bytes()).is_ok());
    // Đuôi không khớp nội dung, đuôi thực thi, tệp nhị phân giả .txt, tệp rỗng, quá cỡ.
    assert_eq!(classify("a.pdf", DOCX).err(), Some(AttachmentError::BadType));
    assert_eq!(
        classify("a.exe", b"MZ\x90\x00").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(classify("a.docx.exe", DOCX).err(), Some(AttachmentError::BadType));
    assert_eq!(
        classify("a.js", b"alert(1)").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(
        classify("a.txt", b"MZ\x00\x00").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(classify("a.pdf", b"").err(), Some(AttachmentError::Empty));
    let big = vec![b'%'; MAX_FILE_BYTES + 1];
    assert_eq!(classify("a.pdf", &big).err(), Some(AttachmentError::TooLarge));
    assert_eq!(
        classify("Văn bản TỐI MẬT.pdf", PDF).err(),
        Some(AttachmentError::Confidential)
    );
}

#[test]
fn add_list_read_delete() {
    let (mut s, _d) = store();
    let id = doc(&mut s);
    let a = s.add_attachment(&id, "Công văn.pdf", PDF).unwrap();
    assert_eq!(a.size, PDF.len() as u64);
    assert_eq!(a.sha256.len(), 64);
    let b = s.add_attachment(&id, "Phụ lục.docx", DOCX).unwrap();
    assert_eq!(s.attachments(&id).unwrap(), vec![a.clone(), b.clone()]);
    assert_eq!(
        s.attachment_counts(&[id.clone(), "khac".into()]).unwrap(),
        vec![(id.clone(), 2)]
    );
    let (meta, data) = s.attachment_data(&a.id).unwrap();
    assert_eq!((meta, data.as_slice()), (a.clone(), PDF));
    assert_eq!(
        s.attachment_usage().unwrap(),
        (2, (PDF.len() + DOCX.len()) as u64)
    );
    s.delete_attachment(&a.id).unwrap();
    assert!(matches!(s.attachment_data(&a.id), Err(Error::AttachmentNotFound)));
    assert!(matches!(
        s.delete_attachment(&a.id),
        Err(Error::AttachmentNotFound)
    ));
    assert_eq!(s.attachments(&id).unwrap(), vec![b]);
}

#[test]
fn rejects_missing_document_and_limits() {
    let (mut s, _d) = store();
    assert!(matches!(
        s.add_attachment("khong-co", "a.pdf", PDF),
        Err(Error::NotFound { .. })
    ));
    let id = doc(&mut s);
    for i in 0..MAX_PER_DOCUMENT {
        s.add_attachment(&id, &format!("{i}.pdf"), PDF).unwrap();
    }
    assert!(matches!(
        s.add_attachment(&id, "x.pdf", PDF),
        Err(Error::Attachment(AttachmentError::TooMany))
    ));
    assert_eq!(s.attachments(&id).unwrap().len(), MAX_PER_DOCUMENT);
}

#[test]
fn deleting_document_removes_its_attachments() {
    let (mut s, _d) = store();
    let keep = doc(&mut s);
    let gone = doc(&mut s);
    s.add_attachment(&keep, "a.pdf", PDF).unwrap();
    let x = s.add_attachment(&gone, "b.pdf", PDF).unwrap();
    s.delete::<Document>(&gone).unwrap();
    assert_eq!(s.attachments(&gone).unwrap(), Vec::new());
    let blobs: i64 = s
        .conn
        .query_row(
            "SELECT count(*) FROM attachment_blobs WHERE id = ?1",
            [&x.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(blobs, 0);
    assert_eq!(s.attachments(&keep).unwrap().len(), 1);
    // Văn bản đã xoá không nhận tệp mới.
    assert!(matches!(
        s.add_attachment(&gone, "c.pdf", PDF),
        Err(Error::NotFound { .. })
    ));
}

#[test]
fn corrupt_blob_is_detected() {
    let (mut s, _d) = store();
    let id = doc(&mut s);
    let a = s.add_attachment(&id, "a.pdf", PDF).unwrap();
    s.conn
        .execute(
            "UPDATE attachment_blobs SET data = ?1 WHERE id = ?2",
            rusqlite::params![b"%PDF-x".to_vec(), a.id],
        )
        .unwrap();
    assert!(matches!(s.attachment_data(&a.id), Err(Error::AttachmentCorrupt)));
}

/// Kho v5 nâng lên v6: Cao (1) và Khẩn (2) cũ đều thành Khẩn (1); không văn bản nào thành Hoả tốc.
#[test]
fn migration_v6_maps_priority_by_label() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::random().unwrap();
    let ids: Vec<String> = {
        let mut s = Store::open(&path, &keys, true).unwrap();
        let ids = (0..3)
            .map(|p| {
                s.insert(&Document {
                    summary: format!("độ {p}"),
                    priority: p,
                    ..Document::default()
                })
                .unwrap()
                .id
            })
            .collect();
        // Đưa kho về khuôn v5 (bỏ phần 0006 thêm) - giá trị priority 0/1/2 khi đó mang nghĩa Thường/Cao/Khẩn.
        s.conn
            .execute_batch(
                "DROP TRIGGER documents_attachments_ad; DROP TABLE attachments; DROP TABLE attachment_blobs;
                 PRAGMA user_version = 5;",
            )
            .unwrap();
        ids
    };
    let s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.schema_version().unwrap(), 6);
    let got: Vec<i64> = ids
        .iter()
        .map(|id| s.get::<Document>(id).unwrap().unwrap().data.priority)
        .collect();
    assert_eq!(got, vec![0, 1, 1]);
}
