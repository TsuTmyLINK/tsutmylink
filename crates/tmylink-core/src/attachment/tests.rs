#![allow(clippy::unwrap_used)]

use super::*;

const MIB: usize = 1024 * 1024;
/// Chữ ký OLE2 (chép riêng: test không dựa vào hằng của bộ kiểm).
const OLE_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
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
    assert_eq!(n.rsplit_once('.').map(|x| x.1), Some("pdf"));
    // Chữ có dấu 3 byte: trần byte cắt trước trần ký tự, không cắt giữa ký tự.
    let n = sanitize_name(&format!("{}.pdf", "ắ".repeat(500))).unwrap();
    assert!(n.len() <= MAX_NAME_BYTES, "{}", n.len());
    assert_eq!(n.chars().count(), 65 + 4);
    assert_eq!(n.rsplit_once('.').map(|x| x.1), Some("pdf"));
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
    assert_eq!(validate("a.pdf", PDF).unwrap().1.mime, "application/pdf");
    assert_eq!(validate("a.DOCX", &docx()).unwrap().1.ext, "docx");
    assert_eq!(validate("a.xlsx", &xlsx()).unwrap().1.ext, "xlsx");
    assert_eq!(validate("a.doc", &doc_ole()).unwrap().1.ext, "doc");
    let xls = ole_of(&[("Root Entry", 5), ("Workbook", 2)]);
    assert_eq!(validate("a.xls", &xls).unwrap().1.ext, "xls");
    assert!(validate("a.xls", &ole_of(&[("Root Entry", 5), ("Book", 2)])).is_ok());
    assert!(validate("a.jpg", &[0xFF, 0xD8, 0xFF, 0xE0, 1]).is_ok());
    assert!(validate("a.JPEG", &[0xFF, 0xD8, 0xFF, 0xE0, 1]).is_ok());
    assert!(validate("a.png", PNG).is_ok());
    // Đuôi không khớp nội dung, đuôi thực thi, tệp rỗng.
    assert_eq!(validate("a.pdf", &docx()).err(), Some(AttachmentError::BadType));
    assert_eq!(validate("a.docx", &xlsx()).err(), Some(AttachmentError::BadType));
    assert_eq!(
        validate("a.xls", &doc_ole()).err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(validate("a.doc", &xls).err(), Some(AttachmentError::BadType));
    assert_eq!(
        validate("a.exe", b"MZ\x90\x00").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(
        validate("a.docx.exe", &docx()).err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(
        validate("a.js", b"alert(1)").err(),
        Some(AttachmentError::BadType)
    );
    assert_eq!(validate("a.pdf", b"").err(), Some(AttachmentError::Empty));
    assert_eq!(
        validate("Văn bản TỐI MẬT.pdf", PDF).err(),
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
        assert_eq!(validate(n, &docx()).err(), Some(AttachmentError::BadType), "{n}");
    }
    assert_eq!(
        validate("ghi chu.txt", "Nội dung".as_bytes()).err(),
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
    assert_eq!(validate("anh.jpg", &img).err(), Some(AttachmentError::TooLarge));
    img.truncate(10 * MIB);
    assert!(validate("anh.jpg", &img).is_ok());
    let mut ole = doc_ole();
    ole.resize(10 * MIB + 1, 0);
    assert_eq!(validate("a.doc", &ole).err(), Some(AttachmentError::TooLarge));
    let big = vec![b'%'; MAX_FILE_BYTES + 1];
    assert_eq!(validate("a.pdf", &big).err(), Some(AttachmentError::TooLarge));
}

#[test]
fn pdf_structure_and_active_content() {
    // Thiếu %%EOF ở cuối (cụt/ghép) ⇒ không nhận.
    assert_eq!(
        validate("a.pdf", b"%PDF-1.7\n1 0 obj\n").err(),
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
            validate("a.pdf", &pdf).err(),
            Some(AttachmentError::ActiveContent),
            "{}",
            String::from_utf8_lossy(bad)
        );
    }
    // Tên gần giống không bị tính.
    let ok = b"%PDF-1.7\n/JSON /Launcher /JavaScripts\n%%EOF";
    assert!(validate("a.pdf", ok).is_ok());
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
            validate("a.pdf", &pdf).err(),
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
    assert!(validate("a.pdf", &img).is_ok());
    let flate = pdf_with_stream(b"/Filter [/FlateDecode] /Length 30", noisy);
    assert!(validate("a.pdf", &flate).is_ok());
    // Dữ liệu luồng thường không bị quét; luồng đối tượng /ObjStm KHÔNG nén thì có; tên sau `endstream` vẫn bị quét.
    assert!(validate("a.pdf", &pdf_with_stream(b"/Length 14", b"/S /JavaScript")).is_ok());
    let objstm = pdf_with_stream(b"/Type /ObjStm /N 1 /First 4 /Length 20", b"3 0 << /S /Launch >>");
    assert_eq!(
        validate("a.pdf", &objstm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let packed = pdf_with_stream(
        b"/Type /ObjStm /Filter /FlateDecode /Length 6",
        b"/JS\x00\x01\x02",
    );
    assert!(validate("a.pdf", &packed).is_ok());
    let mut after = pdf_with_stream(b"/Filter /FlateDecode", b"\x00\x01");
    let at = after.len() - 6;
    after.splice(at..at, b"3 0 obj << /S /Launch >> endobj\n".iter().copied());
    assert_eq!(
        validate("a.pdf", &after).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Rà độc lập lượt 2: `/Filter stream` trong ghi chú hoặc chuỗi không được làm bỏ qua đối tượng thật ở sau.
    for evil in [
        &b"%PDF-1.7\n% /Filter stream\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n% endstream\n%%EOF"[..],
        b"%PDF-1.7\n9 0 obj (/Filter stream\n) endobj\n1 0 obj << /S /Launch >> endobj\n2 0 obj (endstream) endobj\n%%EOF",
        b"%PDF-1.7\n9 0 obj << /Filter /F >> (x) stream\n1 0 obj << /S /Launch >> endobj\nendstream\n%%EOF",
    ] {
        assert_eq!(validate("a.pdf", evil).err(), Some(AttachmentError::ActiveContent));
    }
    // Chuỗi (kể cả chuỗi đã mã hoá của PDF đặt mật khẩu, ngoặc lồng, ký tự thoát) không bị quét tên.
    let strings =
        b"%PDF-1.7\n1 0 obj << /Title (a /JS b \\) (c) /JS) /Author (x\xff/Launch\x00) >> endobj\n%%EOF";
    assert!(validate("a.pdf", strings).is_ok());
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
    assert!(validate("a.pdf", &pdf_with_stream(b"/Filter /DCTDecode", &random)).is_ok());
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
        assert_eq!(validate("a.docx", &bad).err(), Some(AttachmentError::BadType));
    }
    // Macro VBA (.docm/.xlsm đổi đuôi), ActiveX.
    let docm = zip_of(&["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]);
    assert_eq!(
        validate("a.docx", &docm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let xlsm = zip_of(&["[Content_Types].xml", "xl/workbook.xml", "xl/vbaProject.bin"]);
    assert_eq!(
        validate("a.xlsx", &xlsm).err(),
        Some(AttachmentError::ActiveContent)
    );
    let ax = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word/activeX/activeX1.xml",
    ]);
    assert_eq!(
        validate("a.docx", &ax).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Macro Excel 4.0 (XLM) ở OOXML, tên mục dùng `\\`.
    for m in ["xl/macrosheets/sheet1.xml", "xl/intlmacrosheets/sheet1.xml"] {
        let z = zip_of(&["[Content_Types].xml", "xl/workbook.xml", m]);
        assert_eq!(
            validate("a.xlsx", &z).err(),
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
        validate("a.docx", &bs).err(),
        Some(AttachmentError::ActiveContent)
    );
    // Bộ định vị ZIP64 ngay trước EOCD ⇒ không nhận.
    let mut z64 = docx();
    let n = z64.len();
    z64.splice(n - 22..n - 22, b"PK\x06\x07".iter().copied().chain([0_u8; 16]));
    assert_eq!(validate("a.docx", &z64).err(), Some(AttachmentError::BadType));
    // EOCD khai quá số mục ⇒ từ chối trước khi phân tích thư mục trung tâm.
    let mut lie = docx();
    let n = lie.len();
    lie[n - 12..n - 10].copy_from_slice(&u16::MAX.to_le_bytes());
    lie[n - 10..n - 8].copy_from_slice(&u16::MAX.to_le_bytes());
    assert_eq!(validate("a.docx", &lie).err(), Some(AttachmentError::BadType));
    // Đối tượng nhúng thường (bảng Excel trong Word) vẫn nhận.
    let emb = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word/embeddings/oleObject1.bin",
    ]);
    assert!(validate("a.docx", &emb).is_ok());
    // Quá số mục.
    let names: Vec<String> = (0..=MAX_ZIP_ENTRIES).map(|i| format!("word/m{i}.xml")).collect();
    let mut many: Vec<&str> = vec!["[Content_Types].xml"];
    many.extend(names.iter().map(String::as_str));
    assert_eq!(
        validate("a.docx", &zip_of(&many)).err(),
        Some(AttachmentError::BadType)
    );
}

#[test]
fn ole_macros_and_lookalike_text() {
    let with = |extra: &str| ole_of(&[("Root Entry", 5), ("WordDocument", 2), (extra, 1)]);
    for m in ["Macros", "_VBA_PROJECT_CUR", "VBA"] {
        assert_eq!(
            validate("a.doc", &with(m)).err(),
            Some(AttachmentError::ActiveContent),
            "{m}"
        );
    }
    assert_eq!(
        validate(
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
    assert!(validate("a.doc", &text).is_ok());
    // Mục `Macros` khai sai độ dài tên vẫn bị bắt.
    let mut lying = with("Macros");
    let last = lying.len() - 128;
    lying[last + 64] = 0x7E;
    assert_eq!(
        validate("a.doc", &lying).err(),
        Some(AttachmentError::ActiveContent)
    );
    // OLE phiên bản 4 (cung 4096 byte): thư mục ở 4096 + k*4096, vẫn căn 128.
    let mut v4 = ole_of(&[]);
    v4.resize(4096, 0);
    v4.extend_from_slice(&ole_of(&[("Root Entry", 5), ("WordDocument", 2), ("Macros", 1)])[512..]);
    assert_eq!(validate("a.doc", &v4).err(), Some(AttachmentError::ActiveContent));
    v4.truncate(4096 + 256);
    assert!(validate("a.doc", &v4).is_ok());
    // .docx có mật khẩu (vỏ OLE) ⇒ không nhận.
    let enc = ole_of(&[("Root Entry", 5), ("EncryptedPackage", 2)]);
    assert_eq!(validate("a.docx", &enc).err(), Some(AttachmentError::BadType));
    assert_eq!(validate("a.doc", &enc).err(), Some(AttachmentError::BadType));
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
                 DROP TRIGGER documents_attachments_ad; DROP TABLE attachments; DROP TABLE attachment_blobs;
                 PRAGMA user_version = 5;",
            )
            .unwrap();
        ids
    };
    let s = Store::open(&path, &keys, false).unwrap();
    assert_eq!(s.schema_version().unwrap(), 7);
    let got: Vec<i64> = ids
        .iter()
        .map(|id| s.get::<Document>(id).unwrap().unwrap().data.priority)
        .collect();
    assert_eq!(got, vec![0, 1, 1]);
}

/// Thư mục trung tâm quá lớn, hoặc khai cỡ nhỏ mà đầu thư mục nằm xa cuối tệp ⇒ từ chối trước khi phân tích.
#[test]
fn thu_muc_zip_qua_lon_bi_tu_choi() {
    let ok = docx();
    assert!(validate("a.docx", &ok).is_ok());
    let at = ok.windows(4).rposition(|w| w == b"PK\x05\x06").unwrap();

    let mut khai_lon = ok.clone();
    khai_lon.splice(at + 12..at + 16, 3_000_000_u32.to_le_bytes());
    assert_eq!(
        validate("a.docx", &khai_lon).unwrap_err(),
        AttachmentError::BadType
    );

    let mut khai_gian = ok[..at].to_vec();
    khai_gian.resize(at + 3 * MIB, 0);
    khai_gian.extend_from_slice(&ok[at..]);
    assert_eq!(
        validate("a.docx", &khai_gian).unwrap_err(),
        AttachmentError::BadType
    );
}

/// `zip` lùi về EOCD trước khi EOCD cuối không dùng được ⇒ bộ kiểm có thể nhìn thư mục sạch trong khi trình đọc khác thấy macro.
#[test]
fn eocd_cuoi_khong_nhat_quan_bi_tu_choi() {
    let sach = docx();
    let macro_ = zip_of(&["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]);
    // ZIP sạch, nối ZIP có macro (đã dời địa chỉ thư mục), EOCD cuối khai đĩa số `dia`.
    let noi = |dia: u16| {
        let mut b = [sach.as_slice(), macro_.as_slice()].concat();
        let at = b.len() - 22;
        let start = u32::from_le_bytes([b[at + 16], b[at + 17], b[at + 18], b[at + 19]]);
        let moi = start + u32::try_from(sach.len()).unwrap();
        b.splice(at + 16..at + 20, moi.to_le_bytes());
        b.splice(at + 4..at + 6, dia.to_le_bytes());
        b
    };
    assert!(validate("a.docx", &noi(0)).is_err());
    assert_eq!(validate("a.docx", &noi(1)).err(), Some(AttachmentError::BadType));

    // EOCD rỗng nối sau tệp sạch; byte thừa sau EOCD; ghi chú khai dài hơn tệp.
    let mut rong = sach.clone();
    rong.extend_from_slice(b"PK\x05\x06");
    rong.extend_from_slice(&[0; 18]);
    let mut thua = sach.clone();
    thua.push(0);
    let mut ghi_chu = sach.clone();
    let n = ghi_chu.len();
    ghi_chu[n - 2] = 9;
    for b in [&rong, &thua, &ghi_chu] {
        assert_eq!(validate("a.docx", b).err(), Some(AttachmentError::BadType));
    }

    // Ghi chú cuối tệp khai đúng độ dài vẫn nhận.
    ghi_chu.extend_from_slice(b"ghi chu 9");
    assert!(validate("a.docx", &ghi_chu).is_ok());
}

/// Cùng một thư mục nhưng hai trình đọc thấy hai danh sách mục: số mục khai thiếu, mục trùng tên, tên thay thế, EOCD lồng trong ghi chú.
#[test]
fn danh_sach_muc_zip_mo_ho_bi_tu_choi() {
    let u16_le = |n: usize| u16::try_from(n).unwrap().to_le_bytes();
    let macro_ = zip_of(&["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]);
    let at = macro_.len() - 22;

    let mut khai_thieu = macro_.clone();
    khai_thieu.splice(at + 8..at + 12, [2, 0, 2, 0]);
    assert_eq!(
        validate("a.docx", &khai_thieu).err(),
        Some(AttachmentError::BadType)
    );

    // Hai mục cùng tên: đổi tên mục thứ ba (cùng độ dài) thành tên mục thứ hai, ở cả đầu mục cục bộ lẫn thư mục.
    let trung = zip_of(&["[Content_Types].xml", "word/document.xml", "word/documenT.xml"]);
    let ten: Vec<usize> = (0..trung.len() - 17)
        .filter(|&i| &trung[i..i + 17] == b"word/documenT.xml")
        .collect();
    let mut trung_ten = trung.clone();
    for i in ten {
        trung_ten[i + 12] = b't';
    }
    // Tên phần của Office không phân biệt hoa thường: chỉ khác hoa thường cũng là trùng.
    assert_eq!(validate("a.docx", &trung).err(), Some(AttachmentError::BadType));

    // Hai tên không phải UTF-8 khác nhau (CP437) KHÔNG phải là trùng.
    let mut cp437 = zip_of(&[
        "[Content_Types].xml",
        "word/document.xml",
        "word/aQ.xml",
        "word/bQ.xml",
    ]);
    for (ten, byte) in [(b"word/aQ.xml", 0x82_u8), (b"word/bQ.xml", 0x8A)] {
        let vi_tri: Vec<usize> = (0..cp437.len() - ten.len())
            .filter(|&i| &cp437[i..i + ten.len()] == ten)
            .collect();
        assert_eq!(vi_tri.len(), 2);
        for i in vi_tri {
            cp437[i + 5] = b'a';
            cp437[i + 6] = byte;
        }
    }
    assert!(validate("a.docx", &cp437).is_ok());

    // Đầu mục cục bộ mang tên khác thư mục trung tâm.
    let mut lech = zip_of(&["[Content_Types].xml", "word/document.xml", "word/vbaProjecT.txt"]);
    let goc_ten = b"word/vbaProjecT.txt";
    let vi_tri = lech.windows(goc_ten.len()).position(|w| w == goc_ten).unwrap();
    assert!(validate("a.docx", &lech).is_ok());
    lech[vi_tri..vi_tri + goc_ten.len()].copy_from_slice(b"word/vbaProject.bin");
    assert_eq!(validate("a.docx", &lech).err(), Some(AttachmentError::BadType));

    assert_eq!(
        validate("a.docx", &trung_ten).err(),
        Some(AttachmentError::BadType)
    );

    // Tên gốc là macro, trường phụ 0x7075 khai tên khác. Mục cuối của thư mục kết thúc sát EOCD nên chèn ngay trước EOCD.
    let goc = b"word/vbaProject.bin";
    let muc = at - 46 - goc.len();
    assert_eq!(&macro_[muc..muc + 4], b"PK\x01\x02");
    let mut phu = vec![0x75, 0x70];
    phu.extend_from_slice(&u16_le(5 + 12));
    phu.push(1);
    phu.extend_from_slice(&crc32(goc).to_le_bytes());
    phu.extend_from_slice(b"word/anh.bin");
    let mut doi_ten = macro_.clone();
    doi_ten.splice(muc + 30..muc + 32, u16_le(phu.len()));
    let size = u32::from_le_bytes([macro_[at + 12], macro_[at + 13], macro_[at + 14], macro_[at + 15]]);
    doi_ten.splice(
        at + 12..at + 16,
        (size + u32::try_from(phu.len()).unwrap()).to_le_bytes(),
    );
    doi_ten.splice(at..at, phu);
    assert_eq!(
        validate("a.docx", &doi_ten).err(),
        Some(AttachmentError::ActiveContent)
    );

    // Ghi chú của ZIP có macro chứa một thư mục sạch kèm EOCD hợp lệ.
    let sach = docx();
    let e = sach.len() - 22;
    let start = u32::from_le_bytes([sach[e + 16], sach[e + 17], sach[e + 18], sach[e + 19]]) as usize;
    let mut ghi_chu = sach[start..].to_vec();
    let k = ghi_chu.len();
    ghi_chu.splice(k - 6..k - 2, u32::try_from(macro_.len()).unwrap().to_le_bytes());
    let mut long = macro_.clone();
    long.splice(at + 20..at + 22, u16_le(ghi_chu.len()));
    long.extend_from_slice(&ghi_chu);
    assert_eq!(validate("a.docx", &long).err(), Some(AttachmentError::BadType));
}

fn crc32(b: &[u8]) -> u32 {
    !b.iter().fold(!0_u32, |c, &x| {
        (0..8).fold(c ^ u32::from(x), |c, _| {
            if c & 1 == 1 {
                (c >> 1) ^ 0xEDB8_8320
            } else {
                c >> 1
            }
        })
    })
}
