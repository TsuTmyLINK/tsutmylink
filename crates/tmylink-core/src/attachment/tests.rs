#![allow(clippy::unwrap_used)]

use super::*;
use crate::key::MemoryKeyProvider;
use crate::model::Document;

const PDF: &[u8] = b"%PDF-1.7\n%\xe2\xe3\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01";

/// Tệp ZIP (lưu không nén) gồm các mục `names`.
fn zip_of(names: &[&str]) -> Vec<u8> {
    use std::io::Write as _;
    let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for n in names {
        w.start_file(*n, opt).unwrap();
        w.write_all(b"<x/>").unwrap();
    }
    w.finish().unwrap().into_inner()
}

fn docx() -> Vec<u8> {
    zip_of(&["[Content_Types].xml", "_rels/.rels", "word/document.xml"])
}

fn xlsx() -> Vec<u8> {
    zip_of(&["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml"])
}

/// Tệp OLE tối giản: đầu tệp 512 byte + một cung thư mục, mỗi mục 128 byte (tên UTF-16LE, độ dài, loại).
fn ole_of(entries: &[(&str, u8)]) -> Vec<u8> {
    let mut b = vec![0_u8; 512];
    b[..8].copy_from_slice(&OLE_MAGIC);
    for (name, kind) in entries {
        let mut e = [0_u8; 128];
        let units: Vec<u8> = name.encode_utf16().flat_map(u16::to_le_bytes).collect();
        e[..units.len()].copy_from_slice(&units);
        let len = u16::try_from(units.len() + 2).unwrap();
        e[64..66].copy_from_slice(&len.to_le_bytes());
        e[66] = *kind;
        b.extend_from_slice(&e);
    }
    b
}

fn doc_ole() -> Vec<u8> {
    ole_of(&[("Root Entry", 5), ("WordDocument", 2), ("1Table", 2)])
}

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
    assert_eq!(classify("a.DOCX", &docx()).unwrap().1.ext, "docx");
    assert_eq!(classify("a.xlsx", &xlsx()).unwrap().1.ext, "xlsx");
    assert_eq!(classify("a.doc", &doc_ole()).unwrap().1.ext, "doc");
    let xls = ole_of(&[("Root Entry", 5), ("Workbook", 2)]);
    assert_eq!(classify("a.xls", &xls).unwrap().1.ext, "xls");
    assert!(classify("a.xls", &ole_of(&[("Root Entry", 5), ("Book", 2)])).is_ok());
    assert!(classify("a.jpg", &[0xFF, 0xD8, 0xFF, 0xE0, 1]).is_ok());
    assert!(classify("a.JPEG", &[0xFF, 0xD8, 0xFF, 0xE0, 1]).is_ok());
    assert!(classify("a.png", PNG).is_ok());
    // Đuôi không khớp nội dung, đuôi thực thi, tệp rỗng.
    assert_eq!(classify("a.pdf", &docx()).err(), Some(AttachmentError::BadType));
    assert_eq!(classify("a.docx", &xlsx()).err(), Some(AttachmentError::BadType));
    assert_eq!(
        classify("a.xls", &doc_ole()).err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(classify("a.doc", &xls).err(), Some(AttachmentError::BadType));
    assert_eq!(
        classify("a.exe", b"MZ\x90\x00").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(
        classify("a.docx.exe", &docx()).err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(
        classify("a.js", b"alert(1)").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(classify("a.pdf", b"").err(), Some(AttachmentError::Empty));
    assert_eq!(
        classify("Văn bản TỐI MẬT.pdf", PDF).err(),
        Some(AttachmentError::Confidential)
    );
}

#[test]
fn only_seven_everyday_kinds() {
    // ADR-0017 mục 2.1: danh sách trắng đóng.
    assert_eq!(
        allowed_extensions(),
        ["pdf", "docx", "xlsx", "doc", "xls", "jpg", "jpeg", "png"]
    );
    for n in [
        "a.txt", "a.pptx", "a.ppt", "a.odt", "a.ods", "a.docm", "a.xlsm", "a.zip", "a.rtf", "a.svg", "a.html",
    ] {
        assert_eq!(classify(n, &docx()).err(), Some(AttachmentError::BadType), "{n}");
    }
    assert_eq!(
        classify("ghi chu.txt", "Nội dung".as_bytes()).err(),
        Some(AttachmentError::BadType)
    );
}

#[test]
fn size_caps_per_kind() {
    let cap = |ext: &str| kinds().iter().find(|k| k.ext == ext).unwrap().max_bytes;
    assert_eq!(cap("pdf"), 30 * MIB);
    assert_eq!((cap("docx"), cap("xlsx")), (20 * MIB, 20 * MIB));
    assert_eq!((cap("doc"), cap("xls")), (10 * MIB, 10 * MIB));
    assert_eq!(
        (cap("jpg"), cap("jpeg"), cap("png")),
        (10 * MIB, 10 * MIB, 10 * MIB)
    );
    assert_eq!(MAX_FILE_BYTES, kinds().iter().map(|k| k.max_bytes).max().unwrap());
    // Ảnh 10 MiB + 1 byte bị từ chối dù dưới trần chung; PDF quá trần chung bị từ chối trước khi kiểm nội dung.
    let mut img = vec![0_u8; 10 * MIB + 1];
    img[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
    assert_eq!(classify("anh.jpg", &img).err(), Some(AttachmentError::TooLarge));
    img.truncate(10 * MIB);
    assert!(classify("anh.jpg", &img).is_ok());
    let mut ole = doc_ole();
    ole.resize(10 * MIB + 1, 0);
    assert_eq!(classify("a.doc", &ole).err(), Some(AttachmentError::TooLarge));
    let big = vec![b'%'; MAX_FILE_BYTES + 1];
    assert_eq!(classify("a.pdf", &big).err(), Some(AttachmentError::TooLarge));
}

#[test]
fn pdf_structure_and_active_content() {
    // Thiếu %%EOF ở cuối (cụt/ghép) ⇒ không nhận.
    assert_eq!(
        classify("a.pdf", b"%PDF-1.7\n1 0 obj\n").err(),
        Some(AttachmentError::BadType)
    );
    for bad in [
        &b"/OpenAction << /S /JavaScript /JS (app.alert(1)) >>"[..],
        b"/AA << /O << /JS 12 0 R >> >>",
        b"<< /S /Launch /F (cmd.exe) >>",
        b"/Names << /EmbeddedFiles 3 0 R >> /Type /EmbeddedFile",
        b"/Type /RichMedia",
        b"/S /J#61vaScript",
        b"/S/JavaScript",
    ] {
        let mut pdf = b"%PDF-1.7\n".to_vec();
        pdf.extend_from_slice(bad);
        pdf.extend_from_slice(b"\n%%EOF\n");
        assert_eq!(
            classify("a.pdf", &pdf).err(),
            Some(AttachmentError::ActiveContent),
            "{}",
            String::from_utf8_lossy(bad)
        );
    }
    // Tên gần giống không bị tính.
    let ok = b"%PDF-1.7\n/JSON /Launcher /JavaScripts\n%%EOF";
    assert!(classify("a.pdf", ok).is_ok());
    // Tệp nhúng không có /Type /EmbeddedFile (chỉ cây tên), biểu mẫu XFA, mở tài liệu nhúng, nhập dữ liệu.
    for bad in [
        &b"/Names << /EmbeddedFiles 3 0 R >>"[..],
        b"/AcroForm << /XFA 9 0 R >>",
        b"/S /GoToE",
        b"/S /ImportData",
    ] {
        let mut pdf = b"%PDF-1.7\n".to_vec();
        pdf.extend_from_slice(bad);
        pdf.extend_from_slice(b"\n%%EOF\n");
        assert_eq!(
            classify("a.pdf", &pdf).err(),
            Some(AttachmentError::ActiveContent)
        );
    }
}

/// PDF gồm một ảnh (luồng `/Filter /DCTDecode`) mang `data` làm dữ liệu luồng.
fn pdf_with_stream(dict: &[u8], data: &[u8]) -> Vec<u8> {
    let mut pdf = b"%PDF-1.7\n1 0 obj\n<< ".to_vec();
    pdf.extend_from_slice(dict);
    pdf.extend_from_slice(b" >>\nstream\r\n");
    pdf.extend_from_slice(data);
    pdf.extend_from_slice(b"\r\nendstream\nendobj\n2 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
    pdf
}

#[test]
fn pdf_binary_stream_is_not_scanned() {
    // Rà độc lập PR #86: byte ngẫu nhiên trong luồng nén trùng `/JS` làm bản quét bị từ chối nhầm.
    let noisy = b"\xff\xd8\xff\x00/JS\x00/Launch\x01/JavaScript\xfe stream\n";
    let img = pdf_with_stream(
        b"/Type /XObject /Subtype /Image /Filter /DCTDecode /Length 30",
        noisy,
    );
    assert!(classify("a.pdf", &img).is_ok());
    let flate = pdf_with_stream(b"/Filter [/FlateDecode] /Length 30", noisy);
    assert!(classify("a.pdf", &flate).is_ok());
    // Dữ liệu luồng thường không bị quét; luồng đối tượng /ObjStm KHÔNG nén thì có; tên sau `endstream` vẫn bị quét.
    assert!(classify("a.pdf", &pdf_with_stream(b"/Length 14", b"/S /JavaScript")).is_ok());
    let objstm = pdf_with_stream(b"/Type /ObjStm /N 1 /First 4 /Length 20", b"3 0 << /S /Launch >>");
    assert_eq!(
        classify("a.pdf", &objstm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let packed = pdf_with_stream(
        b"/Type /ObjStm /Filter /FlateDecode /Length 6",
        b"/JS\x00\x01\x02",
    );
    assert!(classify("a.pdf", &packed).is_ok());
    let mut after = pdf_with_stream(b"/Filter /FlateDecode", b"\x00\x01");
    let at = after.len() - 6;
    after.splice(at..at, b"3 0 obj << /S /Launch >> endobj\n".iter().copied());
    assert_eq!(
        classify("a.pdf", &after).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Rà độc lập lượt 2: `/Filter stream` trong ghi chú hoặc chuỗi không được làm bỏ qua đối tượng thật ở sau.
    for evil in [
        &b"%PDF-1.7\n% /Filter stream\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n% endstream\n%%EOF"[..],
        b"%PDF-1.7\n9 0 obj (/Filter stream\n) endobj\n1 0 obj << /S /Launch >> endobj\n2 0 obj (endstream) endobj\n%%EOF",
        b"%PDF-1.7\n9 0 obj << /Filter /F >> (x) stream\n1 0 obj << /S /Launch >> endobj\nendstream\n%%EOF",
    ] {
        assert_eq!(classify("a.pdf", evil).err(), Some(AttachmentError::ActiveContent));
    }
    // Chuỗi (kể cả chuỗi đã mã hoá của PDF đặt mật khẩu, ngoặc lồng, ký tự thoát) không bị quét tên.
    let strings =
        b"%PDF-1.7\n1 0 obj << /Title (a /JS b \\) (c) /JS) /Author (x\xff/Launch\x00) >> endobj\n%%EOF";
    assert!(classify("a.pdf", strings).is_ok());
    // 2 MiB byte giả ngẫu nhiên trong luồng nén: luôn nhận.
    let mut x: u32 = 0x1234_5678;
    let random: Vec<u8> = (0..2 * MIB)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            x.to_le_bytes()[0]
        })
        .collect();
    assert!(classify("a.pdf", &pdf_with_stream(b"/Filter /DCTDecode", &random)).is_ok());
}

#[test]
fn ooxml_structure_and_active_content() {
    // Thiếu [Content_Types].xml, không có phần chính, ZIP hỏng, .jar/.apk đổi đuôi.
    for bad in [
        zip_of(&["word/document.xml"]),
        zip_of(&["[Content_Types].xml", "xl/workbook.xml"]),
        zip_of(&["META-INF/MANIFEST.MF", "a.class"]),
        b"PK\x03\x04\x14\x00\x06\x00rest".to_vec(),
    ] {
        assert_eq!(classify("a.docx", &bad).err(), Some(AttachmentError::BadType));
    }
    // Macro VBA (.docm/.xlsm đổi đuôi), ActiveX.
    let docm = zip_of(&["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]);
    assert_eq!(
        classify("a.docx", &docm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let xlsm = zip_of(&["[Content_Types].xml", "xl/workbook.xml", "xl/vbaProject.bin"]);
    assert_eq!(
        classify("a.xlsx", &xlsm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let ax = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word/activeX/activeX1.xml",
    ]);
    assert_eq!(
        classify("a.docx", &ax).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Macro Excel 4.0 (XLM) ở OOXML, tên mục dùng `\\`.
    for m in ["xl/macrosheets/sheet1.xml", "xl/intlmacrosheets/sheet1.xml"] {
        let z = zip_of(&["[Content_Types].xml", "xl/workbook.xml", m]);
        assert_eq!(
            classify("a.xlsx", &z).err(),
            Some(AttachmentError::ActiveContent),
            "{m}"
        );
    }
    let bs = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word\\activeX\\activeX1.xml",
    ]);
    assert_eq!(
        classify("a.docx", &bs).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Bộ định vị ZIP64 ngay trước EOCD ⇒ không nhận.
    let mut z64 = docx();
    let n = z64.len();
    z64.splice(n - 22..n - 22, b"PK\x06\x07".iter().copied().chain([0_u8; 16]));
    assert_eq!(classify("a.docx", &z64).err(), Some(AttachmentError::BadType));
    // EOCD khai quá số mục ⇒ từ chối trước khi phân tích thư mục trung tâm.
    let mut lie = docx();
    let n = lie.len();
    lie[n - 12..n - 10].copy_from_slice(&u16::MAX.to_le_bytes());
    lie[n - 10..n - 8].copy_from_slice(&u16::MAX.to_le_bytes());
    assert_eq!(classify("a.docx", &lie).err(), Some(AttachmentError::BadType));
    // Đối tượng nhúng thường (bảng Excel trong Word) vẫn nhận.
    let emb = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word/embeddings/oleObject1.bin",
    ]);
    assert!(classify("a.docx", &emb).is_ok());
    // Quá số mục.
    let names: Vec<String> = (0..=MAX_ZIP_ENTRIES).map(|i| format!("word/m{i}.xml")).collect();
    let mut many: Vec<&str> = vec!["[Content_Types].xml"];
    many.extend(names.iter().map(String::as_str));
    assert_eq!(
        classify("a.docx", &zip_of(&many)).err(),
        Some(AttachmentError::BadType)
    );
}

#[test]
fn ole_macros_and_lookalike_text() {
    let with = |extra: &str| ole_of(&[("Root Entry", 5), ("WordDocument", 2), (extra, 1)]);
    for m in ["Macros", "_VBA_PROJECT_CUR", "VBA"] {
        assert_eq!(
            classify("a.doc", &with(m)).err(),
            Some(AttachmentError::ActiveContent),
            "{m}"
        );
    }
    assert_eq!(
        classify(
            "a.xls",
            &ole_of(&[("Root Entry", 5), ("Workbook", 2), ("_VBA_PROJECT_CUR", 1)])
        )
        .err(),
        Some(AttachmentError::ActiveContent)
    );
    // Chữ "Macros" trong NỘI DUNG (không phải mục thư mục 128 byte) không bị tính.
    let mut text = doc_ole();
    let units: Vec<u8> = "xem Macros".encode_utf16().flat_map(u16::to_le_bytes).collect();
    text.extend_from_slice(&[0; 7]);
    text.extend_from_slice(&units);
    assert!(classify("a.doc", &text).is_ok());
    // Mục `Macros` khai sai độ dài tên vẫn bị bắt.
    let mut lying = with("Macros");
    let last = lying.len() - 128;
    lying[last + 64] = 0x7E;
    assert_eq!(
        classify("a.doc", &lying).err(),
        Some(AttachmentError::ActiveContent)
    );
    // OLE phiên bản 4 (cung 4096 byte): thư mục ở 4096 + k*4096, vẫn căn 128.
    let mut v4 = ole_of(&[]);
    v4.resize(4096, 0);
    v4.extend_from_slice(&ole_of(&[("Root Entry", 5), ("WordDocument", 2), ("Macros", 1)])[512..]);
    assert_eq!(classify("a.doc", &v4).err(), Some(AttachmentError::ActiveContent));
    v4.truncate(4096 + 256);
    assert!(classify("a.doc", &v4).is_ok());
    // .docx có mật khẩu (vỏ OLE) ⇒ không nhận.
    let enc = ole_of(&[("Root Entry", 5), ("EncryptedPackage", 2)]);
    assert_eq!(classify("a.docx", &enc).err(), Some(AttachmentError::BadType));
    assert_eq!(classify("a.doc", &enc).err(), Some(AttachmentError::BadType));
}

#[test]
fn add_list_read_delete() {
    let (mut s, _d) = store();
    let id = doc(&mut s);
    let a = s.add_attachment(&id, "Công văn.pdf", PDF).unwrap();
    assert_eq!(a.size, PDF.len() as u64);
    assert_eq!(a.sha256.len(), 64);
    let docx = docx();
    let b = s.add_attachment(&id, "Phụ lục.docx", &docx).unwrap();
    assert_eq!(s.attachments(&id).unwrap(), vec![a.clone(), b.clone()]);
    assert_eq!(
        s.attachment_counts(&[id.clone(), "khac".into()]).unwrap(),
        vec![(id.clone(), 2)]
    );
    let (meta, data) = s.attachment_data(&a.id).unwrap();
    assert_eq!((meta, data.as_slice()), (a.clone(), PDF));
    assert_eq!(
        s.attachment_usage().unwrap(),
        (2, (PDF.len() + docx.len()) as u64)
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
fn quota_per_document_and_store() {
    let m = MIB as u64;
    assert_eq!(check_quota(0, 0, 0, 30 * m), Ok(()));
    assert_eq!(check_quota(19, 70 * m, 0, 30 * m), Ok(()));
    assert_eq!(check_quota(20, 0, 0, 1), Err(AttachmentError::TooMany));
    assert_eq!(
        check_quota(3, 90 * m, 0, 10 * m + 1),
        Err(AttachmentError::DocumentFull)
    );
    assert_eq!(check_quota(0, 0, MAX_TOTAL_BYTES - 5, 5), Ok(()));
    assert_eq!(
        check_quota(0, 0, MAX_TOTAL_BYTES - 5, 6),
        Err(AttachmentError::QuotaExceeded)
    );
    assert_eq!(check_quota(0, u64::MAX, 0, 1), Err(AttachmentError::DocumentFull));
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
                "DROP VIEW directory_systems; DROP VIEW danhba_hidden; DROP TABLE danhba_merged; DROP TABLE danhba_seen; DROP TABLE danhba_fts;
                 DROP TABLE danhba_systems; DROP TABLE danhba_groups;
                 DROP TRIGGER documents_attachments_ad; DROP TRIGGER attachments_blob_ad; DROP TRIGGER attachments_sync_ai;
                 DROP TRIGGER attachments_sync_au; DROP TABLE attachments; DROP TABLE attachment_blobs;
                 DELETE FROM sync_log WHERE tbl = 'attachments'; PRAGMA user_version = 5;",
            )
            .unwrap();
        ids
    };
    let s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.schema_version().unwrap(), 8);
    let got: Vec<i64> = ids
        .iter()
        .map(|id| s.get::<Document>(id).unwrap().unwrap().data.priority)
        .collect();
    assert_eq!(got, vec![0, 1, 1]);
}

/// Hai máy (ADR-0021): bản ghi tệp đi qua nhật ký đồng bộ, nội dung thì không; máy B xin nội dung theo BLAKE3 và nhận qua bộ
/// kiểm; xoá tệp ở A lan sang B và xoá nội dung ở B.
#[test]
fn ban_ghi_tep_dong_bo_noi_dung_nhan_qua_bo_kiem() {
    let (mut a, _da) = store();
    let (mut b, _db) = store();
    let d = doc(&mut a);
    let f = a.add_attachment(&d, "Công văn.pdf", PDF).unwrap();
    assert!(f.has_content);
    assert_eq!(f.blake3, blake3_hex(PDF));
    let changes = a.changes_since(None, 1000).unwrap();
    assert!(
        changes
            .iter()
            .any(|c| c.entity == Entity::Attachment && c.id == f.id)
    );
    b.apply_changes(&changes).unwrap();
    let got = b.attachments(&d).unwrap();
    assert_eq!(got.len(), 1);
    assert!(!got[0].has_content);
    assert_eq!(b.missing_attachment_content().unwrap(), vec![f.blake3.clone()]);
    assert!(matches!(b.attachment_data(&f.id), Err(Error::AttachmentNotFound)));
    // Máy khác gửi nội dung không khớp bản ghi nào ⇒ bỏ qua, không ghi.
    assert_eq!(b.receive_attachment_content(PNG).unwrap(), Received::Unknown);
    assert_eq!(a.attachment_by_blake3(&f.blake3).unwrap().as_deref(), Some(PDF));
    assert_eq!(b.receive_attachment_content(PDF).unwrap(), Received::Stored);
    assert_eq!(b.receive_attachment_content(PDF).unwrap(), Received::AlreadyHad);
    assert_eq!(b.missing_attachment_content().unwrap(), Vec::<String>::new());
    assert_eq!(b.attachment_data(&f.id).unwrap().1, PDF);
    let since = a.changes_since(None, 1000).unwrap().last().unwrap().hlc.clone();
    a.delete_attachment(&f.id).unwrap();
    b.apply_changes(&a.changes_since(Some(&since), 1000).unwrap())
        .unwrap();
    assert_eq!(b.attachments(&d).unwrap().len(), 0);
    let blobs: i64 = b
        .conn
        .query_row("SELECT count(*) FROM attachment_blobs", [], |r| r.get(0))
        .unwrap();
    assert_eq!(blobs, 0);
}

/// Bản ghi tệp mang nội dung sai loại so với tên (máy gửi gian lận): nội dung bị từ chối, không ghi.
#[test]
fn noi_dung_nhan_ve_sai_loai_bi_tu_choi() {
    let (mut a, _da) = store();
    let (mut b, _db) = store();
    let d = doc(&mut a);
    a.add_attachment(&d, "anh.png", PNG).unwrap();
    let mut changes = a.changes_since(None, 1000).unwrap();
    let rec = changes
        .iter_mut()
        .find(|c| c.entity == Entity::Attachment)
        .unwrap();
    // Đổi bản ghi thành mô tả một tệp PDF giả mạo: tên .pdf nhưng mã băm của nội dung khác loại.
    rec.fields.insert("name".into(), "gia.pdf".into());
    rec.fields.insert("mime".into(), "application/pdf".into());
    b.apply_changes(&changes).unwrap();
    assert!(matches!(
        b.receive_attachment_content(PNG),
        Err(Error::Attachment(_))
    ));
    let blobs: i64 = b
        .conn
        .query_row("SELECT count(*) FROM attachment_blobs", [], |r| r.get(0))
        .unwrap();
    assert_eq!(blobs, 0);
}

/// Bản ghi tệp có tên mang dấu hiệu mật hoặc mã băm sai khuôn bị từ chối ngay khi gộp.
#[test]
fn ban_ghi_tep_sai_khuon_bi_tu_choi_khi_gop() {
    let (mut a, _da) = store();
    let (mut b, _db) = store();
    let d = doc(&mut a);
    a.add_attachment(&d, "Công văn.pdf", PDF).unwrap();
    for (k, v) in [
        ("name", "Tài liệu MẬT.pdf"),
        ("blake3", "xyz"),
        ("mime", "text/html"),
    ] {
        let mut changes = a.changes_since(None, 1000).unwrap();
        let rec = changes
            .iter_mut()
            .find(|c| c.entity == Entity::Attachment)
            .unwrap();
        rec.fields.insert(k.into(), v.into());
        assert!(b.apply_changes(&changes).is_err(), "{k}");
    }
}

/// Văn bản bị xoá ở máy A: máy B nhận bia mộ văn bản thì xoá hẳn tệp của nó; bản ghi tệp đến sau cho văn bản đó bị bỏ.
#[test]
fn xoa_van_ban_xoa_tep_va_bo_ban_ghi_den_sau() {
    let (mut a, _da) = store();
    let (mut b, _db) = store();
    let d = doc(&mut a);
    a.add_attachment(&d, "Công văn.pdf", PDF).unwrap();
    let all = a.changes_since(None, 1000).unwrap();
    let (docs, files): (Vec<_>, Vec<_>) = all.into_iter().partition(|c| c.entity != Entity::Attachment);
    b.apply_changes(&docs).unwrap();
    b.delete::<Document>(&d).unwrap();
    let r = b.apply_changes(&files).unwrap();
    assert_eq!(r.applied, 0);
    let n: i64 = b
        .conn
        .query_row("SELECT count(*) FROM attachments", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 0);
    // Ngược lại: B có tệp, A xoá văn bản ⇒ B xoá hẳn tệp + nội dung.
    let (mut c, _dc) = store();
    c.apply_changes(&a.changes_since(None, 1000).unwrap()).unwrap();
    c.receive_attachment_content(PDF).unwrap();
    let since = a.changes_since(None, 1000).unwrap().last().unwrap().hlc.clone();
    a.delete::<Document>(&d).unwrap();
    c.apply_changes(&a.changes_since(Some(&since), 1000).unwrap())
        .unwrap();
    let (n, blobs): (i64, i64) = c
        .conn
        .query_row(
            "SELECT (SELECT count(*) FROM attachments), (SELECT count(*) FROM attachment_blobs)",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!((n, blobs), (0, 0));
}

/// Kho v7 (tệp chưa đồng bộ) nâng lên v8: tệp giữ nguyên, nhận HLC + BLAKE3, vào nhật ký đồng bộ.
#[test]
fn migration_v8_dien_hlc_va_blake3() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kho.tmydb");
    let keys = MemoryKeyProvider::random().unwrap();
    let (d, id) = {
        let mut s = Store::open(&path, &keys, true).unwrap();
        let d = doc(&mut s);
        let f = s.add_attachment(&d, "Công văn.pdf", PDF).unwrap();
        // Đưa về khuôn v7 (bảng không đồng bộ của 0006), giữ dữ liệu.
        s.conn
            .execute_batch(
                "DROP TRIGGER documents_attachments_ad; DROP TRIGGER attachments_blob_ad; DROP TRIGGER attachments_sync_ai;
                 DROP TRIGGER attachments_sync_au; DROP INDEX attachments_document;
                 CREATE TABLE att7 AS SELECT id, document_id, name, mime, size, sha256, created_ms FROM attachments;
                 DROP TABLE attachments; ALTER TABLE att7 RENAME TO attachments;
                 CREATE INDEX attachments_document ON attachments (document_id, created_ms);
                 CREATE TRIGGER documents_attachments_ad AFTER UPDATE OF deleted ON documents WHEN NEW.deleted = 1 BEGIN
                   DELETE FROM attachments WHERE document_id = NEW.id; END;
                 DELETE FROM sync_log WHERE tbl = 'attachments'; PRAGMA user_version = 7;",
            )
            .unwrap();
        (d, f.id)
    };
    let s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.schema_version().unwrap(), 8);
    let got = s.attachments(&d).unwrap();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].id, id);
    assert_eq!(got[0].blake3, blake3_hex(PDF));
    assert!(got[0].has_content);
    let ch = s.changes_since(None, 1000).unwrap();
    let rec = ch.iter().find(|c| c.entity == Entity::Attachment).unwrap();
    assert_ne!(rec.hlc, "");
    assert!(s.row_seq("attachments", &id).unwrap().is_some());
}
