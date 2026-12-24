//! Bộ kiểm tệp đính kèm (ADR-0017), thuần tính toán, không I/O: lõi app (`tmylink-core`) và máy chủ đơn vị (WebAssembly,
//! `tmylink-attachment-wasm`) dùng CHUNG nên app bị sửa cũng không đưa được tệp sai loại lên máy chủ.

use unicode_normalization::UnicodeNormalization;

/// Cỡ tối đa một tệp của loại lớn nhất (PDF) - trần riêng từng loại ở [`kinds`] (ADR-0017).
pub const MAX_FILE_BYTES: usize = 30 * MIB;
/// Số tệp tối đa của một văn bản.
pub const MAX_PER_DOCUMENT: usize = 20;
/// Tổng dung lượng tệp đính kèm tối đa của một văn bản.
pub const MAX_DOCUMENT_BYTES: u64 = 100 * MIB as u64;
/// Độ dài tên tệp tối đa (ký tự Unicode, kể cả đuôi).
pub const MAX_NAME_CHARS: usize = 120;
/// Độ dài tên tệp tối đa theo byte UTF-8: hệ tệp Android (ext4/f2fs) giới hạn 255 byte, chữ Việt có dấu tốn tới 3 byte.
pub const MAX_NAME_BYTES: usize = 200;
/// Số mục tối đa trong một tệp Office Open XML (tệp Word/Excel thật có vài chục tới vài trăm mục).
pub const MAX_ZIP_ENTRIES: usize = 2_000;
/// Cỡ tối đa của thư mục trung tâm trong một tệp Office Open XML (tệp thật: vài chục KB).
pub const MAX_ZIP_DIR: usize = 2 * MIB;
/// Tổng cỡ giải nén khai báo tối đa của một tệp Office Open XML (chặn bom zip trước khi app Office mở).
pub const MAX_ZIP_UNPACKED: u64 = 256 * MIB as u64;

const MIB: usize = 1024 * 1024;

/// Lý do từ chối một tệp đính kèm. Mã ổn định ở [`AttachmentError::code`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum AttachmentError {
    /// Tệp rỗng.
    #[error("tệp rỗng")]
    Empty,
    /// Lớn hơn trần của loại tệp (ADR-0017 mục 2.1).
    #[error("tệp quá lớn")]
    TooLarge,
    /// Văn bản đã có [`MAX_PER_DOCUMENT`] tệp.
    #[error("quá số tệp của một văn bản")]
    TooMany,
    /// Vượt [`MAX_DOCUMENT_BYTES`] của một văn bản.
    #[error("quá tổng dung lượng tệp của một văn bản")]
    DocumentFull,
    /// Vượt hạn mức tổng của nơi chứa.
    #[error("hết dung lượng dành cho tệp đính kèm")]
    QuotaExceeded,
    /// Tên tệp rỗng/không hợp lệ sau khi làm sạch.
    #[error("tên tệp không hợp lệ")]
    BadName,
    /// Loại tệp không nằm trong danh sách cho phép, hoặc nội dung không khớp đuôi.
    #[error("loại tệp không được phép")]
    BadType,
    /// Tệp có nội dung chạy được: macro VBA, ActiveX, JavaScript/lệnh mở chương trình/tệp nhúng trong PDF.
    #[error("tệp có nội dung chạy được")]
    ActiveContent,
    /// Tên tệp mang dấu hiệu văn bản mật (THREAT_MODEL T12).
    #[error("tên tệp có dấu hiệu văn bản mật")]
    Confidential,
}

impl AttachmentError {
    /// Mã lỗi ổn định cho giao diện.
    #[must_use]
    pub fn code(self) -> &'static str {
        match self {
            Self::Empty => "attachment.empty",
            Self::TooLarge => "attachment.too_large",
            Self::TooMany => "attachment.too_many",
            Self::DocumentFull => "attachment.document_full",
            Self::QuotaExceeded => "attachment.quota",
            Self::BadName => "attachment.bad_name",
            Self::BadType => "attachment.bad_type",
            Self::ActiveContent => "attachment.active_content",
            Self::Confidential => "attachment.confidential",
        }
    }
}

/// Một loại tệp được phép (ADR-0017 mục 2.1): đuôi, MIME, trần cỡ, cách kiểm nội dung.
#[derive(Debug)]
pub struct Kind {
    /// Đuôi (chữ thường, không dấu chấm).
    pub ext: &'static str,
    /// Kiểu MIME.
    pub mime: &'static str,
    /// Cỡ tối đa một tệp (byte).
    pub max_bytes: usize,
    magic: Magic,
}

#[derive(Debug, Clone, Copy)]
enum Magic {
    Pdf,
    /// OLE (Word/Excel 97-2003): tên luồng bắt buộc (một trong các tên).
    Ole(&'static [&'static str]),
    /// Office Open XML: thư mục phần chính bắt buộc.
    Ooxml(&'static str),
    Jpeg,
    Png,
}

const KINDS: &[Kind] = &[
    Kind {
        ext: "pdf",
        mime: "application/pdf",
        max_bytes: 30 * MIB,
        magic: Magic::Pdf,
    },
    Kind {
        ext: "docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        max_bytes: 20 * MIB,
        magic: Magic::Ooxml("word/"),
    },
    Kind {
        ext: "xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        max_bytes: 20 * MIB,
        magic: Magic::Ooxml("xl/"),
    },
    Kind {
        ext: "doc",
        mime: "application/msword",
        max_bytes: 10 * MIB,
        magic: Magic::Ole(&["WordDocument"]),
    },
    Kind {
        ext: "xls",
        mime: "application/vnd.ms-excel",
        max_bytes: 10 * MIB,
        magic: Magic::Ole(&["Workbook", "Book"]),
    },
    Kind {
        ext: "jpg",
        mime: "image/jpeg",
        max_bytes: 10 * MIB,
        magic: Magic::Jpeg,
    },
    Kind {
        ext: "jpeg",
        mime: "image/jpeg",
        max_bytes: 10 * MIB,
        magic: Magic::Jpeg,
    },
    Kind {
        ext: "png",
        mime: "image/png",
        max_bytes: 10 * MIB,
        magic: Magic::Png,
    },
];

/// Các loại tệp được phép, kèm trần cỡ (giao diện dùng cho hộp chọn tệp và kiểm trước khi đọc tệp).
#[must_use]
pub fn kinds() -> &'static [Kind] {
    KINDS
}

/// Đuôi tệp được phép (giao diện dùng cho hộp chọn tệp).
#[must_use]
pub fn allowed_extensions() -> Vec<&'static str> {
    KINDS.iter().map(|k| k.ext).collect()
}

const OLE_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

impl Magic {
    /// Kiểm nội dung khớp loại; `Err(ActiveContent)` khi khớp loại nhưng có nội dung chạy được.
    fn check(self, b: &[u8]) -> Result<(), AttachmentError> {
        let ok = match self {
            Self::Pdf => return check_pdf(b),
            Self::Ole(streams) => return check_ole(b, streams),
            Self::Ooxml(part) => return check_ooxml(b, part),
            Self::Jpeg => b.starts_with(&[0xFF, 0xD8, 0xFF]),
            Self::Png => {
                b.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
                    && b.get(12..16) == Some(b"IHDR")
            }
        };
        if ok { Ok(()) } else { Err(AttachmentError::BadType) }
    }
}

/// Tên PDF bị cấm (so sau khi giải mã `#xx`): chạy mã (JavaScript, biểu mẫu XFA chứa `<script>`), mở chương trình/tài
/// liệu ngoài, nhập dữ liệu, nhúng tệp/đa phương tiện. PDF/A-3 nhúng XML (hoá đơn điện tử) cũng bị từ chối - chủ ý (ADR-0017).
const PDF_ACTIVE_NAMES: [&[u8]; 9] = [
    b"JavaScript",
    b"JS",
    b"Launch",
    b"EmbeddedFile",
    b"EmbeddedFiles",
    b"RichMedia",
    b"XFA",
    b"GoToE",
    b"ImportData",
];

fn find(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    hay.get(from..)?
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|p| p + from)
}

/// Quét mọi tên PDF (`/Ten`) theo cách trình đọc PDF tách từ tố: bỏ qua ghi chú `%…` và chuỗi `(…)` (có lồng ngoặc, ký tự
/// thoát `\`); chỉ nhận `stream` ngay sau `>>`; dữ liệu luồng KHÔNG quét (byte nén/ảnh ngẫu nhiên trùng `/JS` làm từ chối
/// nhầm bản quét; trình đọc không phân tích dữ liệu luồng thành đối tượng) - trừ luồng đối tượng `/ObjStm` không nén. Tên
/// trong ObjStm nén không đọc được - tồn đọng ADR-0017 mục 3. Giải mã `#xx` (PDF 1.2+) để `/J#61vaScript` không lọt. Rà độc
/// lập PR #86 lượt 1-2.
fn check_pdf(b: &[u8]) -> Result<(), AttachmentError> {
    if !b.starts_with(b"%PDF-") {
        return Err(AttachmentError::BadType);
    }
    let tail = &b[b.len().saturating_sub(1024)..];
    if !tail.windows(5).any(|w| w == b"%%EOF") {
        return Err(AttachmentError::BadType);
    }
    let (mut i, mut filtered, mut objstm) = (0, false, false);
    let mut name = Vec::with_capacity(32);
    while i < b.len() {
        match b[i] {
            b'%' => {
                while i < b.len() && !matches!(b[i], b'\r' | b'\n') {
                    i += 1;
                }
            }
            b'(' => i = skip_pdf_string(b, i),
            b's' if b[i..].starts_with(b"stream")
                && matches!(b.get(i + 6), Some(b'\r' | b'\n'))
                && after_dict_end(b, i) =>
            {
                i += 6;
                if filtered || !objstm {
                    // Nhảy qua dữ liệu luồng; không thấy `endstream` ⇒ phần còn lại là dữ liệu luồng.
                    i = find(b, b"endstream", i).map_or(b.len(), |p| p + 9);
                }
                (filtered, objstm) = (false, false);
            }
            b'e' if b[i..].starts_with(b"endobj") => {
                (filtered, objstm) = (false, false);
                i += 6;
            }
            b'/' => {
                i += 1;
                name.clear();
                while i < b.len() && is_pdf_name_char(b[i]) && name.len() < 64 {
                    if b[i] == b'#'
                        && i + 2 < b.len()
                        && let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2]))
                    {
                        name.push(h << 4 | l);
                        i += 3;
                        continue;
                    }
                    name.push(b[i]);
                    i += 1;
                }
                if PDF_ACTIVE_NAMES.contains(&name.as_slice()) {
                    return Err(AttachmentError::ActiveContent);
                }
                filtered |= name == b"Filter";
                objstm |= name == b"ObjStm";
            }
            _ => i += 1,
        }
    }
    Ok(())
}

/// Vị trí ngay sau chuỗi literal PDF bắt đầu ở `start` (`(`): ngoặc lồng nhau cân bằng, `\` thoát ký tự kế.
fn skip_pdf_string(b: &[u8], start: usize) -> usize {
    let (mut i, mut depth) = (start + 1, 1_usize);
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            b'(' => depth += 1,
            b')' => {
                depth -= 1;
                if depth == 0 {
                    return i + 1;
                }
            }
            _ => {}
        }
        i += 1;
    }
    b.len()
}

/// Ngay trước `pos` (bỏ khoảng trắng) là `>>` - từ khoá `stream` chỉ hợp lệ sau từ điển luồng.
fn after_dict_end(b: &[u8], pos: usize) -> bool {
    let head = b[..pos].trim_ascii_end();
    head.ends_with(b">>")
}

/// Ký tự thường của tên PDF (khác khoảng trắng và ký tự phân cách `()<>[]{}/%`).
fn is_pdf_name_char(c: u8) -> bool {
    c > b' '
        && c < 0x7F
        && !matches!(
            c,
            b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%'
        )
}

fn hex(c: u8) -> Option<u8> {
    char::from(c).to_digit(16).and_then(|d| u8::try_from(d).ok())
}

/// Có mục thư mục CFB tên `name` (so không phân biệt hoa thường ASCII). Mục thư mục dài 128 byte và luôn bắt đầu ở vị trí
/// chia hết cho 128 (đầu tệp 512 byte, cung 512/4096 byte): tên UTF-16LE 64 byte, độ dài tên (byte, kể cả NUL) ở byte 64,
/// loại mục ở byte 66 (1 kho, 2 luồng). So tên + NUL kết thúc + loại mục ở đúng khuôn này (không tin trường độ dài - mục
/// `Macros` khai sai độ dài vẫn bị bắt) - chữ "Macros" trong NỘI DUNG văn bản không bị tính.
/// Không dựng cây CFB (không thêm bộ phân tích vào lõi; ADR-0017 mục 3).
fn ole_has_entry(b: &[u8], name: &str) -> bool {
    let want: Vec<u16> = name.encode_utf16().collect();
    let name_bytes = want.len() * 2;
    b.as_chunks::<128>().0.iter().skip(4).any(|e| {
        matches!(e[66], 1 | 2)
            && e.get(name_bytes..name_bytes + 2) == Some(&[0, 0][..])
            && e.as_chunks::<2>()
                .0
                .iter()
                .take(want.len())
                .map(|c| u16::from_le_bytes(*c))
                .zip(&want)
                .all(|(got, w)| same_ascii_ci(got, *w))
    })
}

fn same_ascii_ci(a: u16, b: u16) -> bool {
    match (u8::try_from(a), u8::try_from(b)) {
        (Ok(x), Ok(y)) => x.eq_ignore_ascii_case(&y),
        _ => a == b,
    }
}

/// OLE (CFB): chữ ký + có luồng chính của đúng loại + không có kho macro/dự án VBA.
fn check_ole(b: &[u8], streams: &[&str]) -> Result<(), AttachmentError> {
    if !b.starts_with(&OLE_MAGIC) || !streams.iter().any(|s| ole_has_entry(b, s)) {
        return Err(AttachmentError::BadType);
    }
    if ["_VBA_PROJECT", "_VBA_PROJECT_CUR", "Macros", "VBA"]
        .iter()
        .any(|s| ole_has_entry(b, s))
    {
        return Err(AttachmentError::ActiveContent);
    }
    Ok(())
}

/// Bản ghi cuối thư mục trung tâm (EOCD) cuối cùng của tệp phải tự nhất quán và trong trần - kiểm TRƯỚC khi `ZipArchive` phân tích cả
/// thư mục (chép tên, trường phụ, ghi chú của mọi mục ra heap; máy chủ chạy bộ kiểm trong WebAssembly có trần bộ nhớ).
/// - Một đĩa, số mục ≤ [`MAX_ZIP_ENTRIES`], thư mục ≤ [`MAX_ZIP_DIR`]; ZIP64 (`0xFFFF` hoặc có bộ định vị EOCD64 ngay trước) ⇒ không nhận.
/// - Thư mục bắt đầu bằng một mục, kết thúc SÁT EOCD; ghi chú kết thúc đúng cuối tệp. Thiếu các điều này, `zip` lặng lẽ lùi về một EOCD
///   trước đó: bộ kiểm nhìn một thư mục khác với thư mục vừa kiểm và khác với trình đọc khác (giấu được macro, vượt được trần).
/// - Đi hết thư mục ra ĐÚNG số mục khai (trình đọc theo cỡ và trình đọc theo số mục phải thấy cùng danh sách); không có EOCD khác phía
///   trước mà ghi chú của nó nuốt trọn EOCD này.
///
/// Trả tên GỐC của từng mục (`zip` thay cả `name_raw` bằng trường phụ "Unicode Path" 0x7075).
fn zip_raw_names(b: &[u8]) -> Option<Vec<&[u8]>> {
    const EOCD: &[u8] = b"PK\x05\x06";
    let u16_at = |i: usize| Some(usize::from(u16::from_le_bytes(*b.get(i..)?.first_chunk::<2>()?)));
    let u32_at = |i: usize| usize::try_from(u32::from_le_bytes(*b.get(i..)?.first_chunk::<4>()?)).ok();
    // Ghi chú của EOCD ở `i` kết thúc đúng cuối tệp.
    let ends_file = |i: usize| u16_at(i + 20).is_some_and(|c| i + 22 + c == b.len());

    let from = b.len().saturating_sub(22 + 65_535);
    let at = from + b[from..].windows(4).rposition(|w| w == EOCD)?;
    if at >= 20 && b[at - 20..].starts_with(b"PK\x06\x07") {
        return None;
    }
    let (total, size, start) = (u16_at(at + 10)?, u32_at(at + 12)?, u32_at(at + 16)?);
    let ok = u16_at(at + 4)? == 0
        && u16_at(at + 6)? == 0
        && u16_at(at + 8)? == total
        && (1..=MAX_ZIP_ENTRIES).contains(&total)
        && size <= MAX_ZIP_DIR
        && start.checked_add(size) == Some(at)
        && ends_file(at)
        && !(from..at).any(|i| b[i..].starts_with(EOCD) && ends_file(i));
    if !ok {
        return None;
    }
    let mut names = Vec::with_capacity(total);
    let mut p = start;
    for _ in 0..total {
        if p >= at || !b[p..].starts_with(b"PK\x01\x02") {
            return None;
        }
        let len = u16_at(p + 28)?;
        let name = b.get(p + 46..p + 46 + len)?;
        // Đầu mục cục bộ (trình đọc theo luồng dùng nó) phải mang cùng tên.
        let local = u32_at(p + 42).filter(|&o| o < start)?;
        if !b[local..].starts_with(b"PK\x03\x04")
            || u16_at(local + 26)? != len
            || b.get(local + 30..local + 30 + len)? != name
        {
            return None;
        }
        names.push(name);
        p += 46 + len + u16_at(p + 30)? + u16_at(p + 32)?;
    }
    (p == at).then_some(names)
}

/// Office Open XML: thư mục trung tâm ZIP hợp lệ, có `[Content_Types].xml` + phần chính đúng loại; không có macro VBA,
/// ActiveX, mục mã hoá; số mục và tổng cỡ giải nén khai báo có trần. Không giải nén byte nào.
fn check_ooxml(b: &[u8], part: &str) -> Result<(), AttachmentError> {
    let norm = |n: &str| n.to_ascii_lowercase().replace('\\', "/");
    let raw_names = b
        .starts_with(b"PK\x03\x04")
        .then(|| zip_raw_names(b))
        .flatten()
        .ok_or(AttachmentError::BadType)?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(b)).map_err(|_| AttachmentError::BadType)?;
    // Tên phần của Office không phân biệt hoa thường; mục trùng tên thì mỗi trình đọc lấy một mục ⇒ không nhận.
    // So trên byte gốc: tên không phải UTF-8 không bị gộp nhầm.
    let unique: std::collections::HashSet<Vec<u8>> = raw_names
        .iter()
        .map(|n| {
            n.iter()
                .map(|&c| if c == b'\\' { b'/' } else { c.to_ascii_lowercase() })
                .collect()
        })
        .collect();
    if unique.len() != raw_names.len() || zip.len() != raw_names.len() {
        return Err(AttachmentError::BadType);
    }
    let is_active = |n: &str| {
        n.ends_with("vbaproject.bin")
            || n.ends_with("vbadata.xml")
            || n.contains("activex/")
            || n.contains("macrosheets/")
    };
    // Xét cả tên gốc lẫn tên thay thế: trình đọc khác có thể dùng tên kia.
    let mut active = raw_names
        .iter()
        .any(|n| is_active(&norm(&String::from_utf8_lossy(n))));
    let (mut types, mut main, mut unpacked) = (false, false, 0_u64);
    for i in 0..zip.len() {
        let f = zip.by_index_raw(i).map_err(|_| AttachmentError::BadType)?;
        if f.encrypted() {
            return Err(AttachmentError::BadType);
        }
        unpacked = unpacked.saturating_add(f.size());
        let name = norm(&f.name().map_err(|_| AttachmentError::BadType)?);
        types |= name == "[content_types].xml";
        main |= name.starts_with(part);
        active |= is_active(&name);
    }
    if !types || !main || unpacked > MAX_ZIP_UNPACKED {
        return Err(AttachmentError::BadType);
    }
    if active {
        return Err(AttachmentError::ActiveContent);
    }
    Ok(())
}

/// Tên thiết bị dành riêng của Windows (không phân biệt hoa thường, kể cả khi có đuôi).
const WINDOWS_RESERVED: [&str; 32] = [
    "con", "prn", "aux", "nul", "conin$", "conout$", "com0", "com1", "com2", "com3", "com4", "com5", "com6",
    "com7", "com8", "com9", "com¹", "com²", "com³", "lpt0", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6",
    "lpt7", "lpt8", "lpt9", "lpt¹", "lpt²", "lpt³",
];

/// Ký tự định dạng vô hình (nhóm Cf hay gặp): đảo chiều RTL/LTR, độ rộng 0, gạch nối mềm, BOM - dùng để tên tệp hiển
/// thị đánh lừa (vd. "hoso\u{202E}xcod.pdf").
fn is_invisible_format(ch: char) -> bool {
    matches!(ch, '\u{00AD}' | '\u{061C}' | '\u{180E}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}'
        | '\u{2060}'..='\u{206F}' | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}')
}

/// Làm sạch tên tệp: chỉ lấy phần sau dấu `/` hoặc `\` cuối, NFC, bỏ ký tự điều khiển và `<>:"|?*`, gộp khoảng trắng,
/// bỏ ký tự định dạng vô hình, bỏ dấu chấm/khoảng trắng đầu-cuối, cắt phần tên (giữ đuôi) về [`MAX_NAME_CHARS`] ký tự
/// và [`MAX_NAME_BYTES`] byte. Rỗng / tên thiết bị Windows ⇒ lỗi.
pub fn sanitize_name(raw: &str) -> Result<String, AttachmentError> {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let mut out = String::new();
    let mut space = false;
    for ch in base.nfc() {
        if ch.is_control() || is_invisible_format(ch) || matches!(ch, '<' | '>' | ':' | '"' | '|' | '?' | '*')
        {
            continue;
        }
        if ch.is_whitespace() {
            space = true;
            continue;
        }
        if space && !out.is_empty() {
            out.push(' ');
        }
        space = false;
        out.push(ch);
    }
    let name = out.trim_matches(|c: char| c == '.' || c == ' ').to_owned();
    let (stem, ext) = split_ext(&name).ok_or(AttachmentError::BadName)?;
    let stem = stem.trim_end_matches(['.', ' ']);
    let stem_head = stem.split('.').next().unwrap_or("").to_lowercase();
    if stem.is_empty() || WINDOWS_RESERVED.contains(&stem_head.as_str()) {
        return Err(AttachmentError::BadName);
    }
    let room = MAX_NAME_CHARS.saturating_sub(ext.chars().count() + 1);
    let room_bytes = MAX_NAME_BYTES.saturating_sub(ext.len() + 1);
    let mut used = 0;
    let stem: String = stem
        .chars()
        .take(room)
        .take_while(|c| {
            used += c.len_utf8();
            used <= room_bytes
        })
        .collect();
    Ok(format!("{}.{ext}", stem.trim_end_matches(['.', ' '])))
}

fn split_ext(name: &str) -> Option<(&str, &str)> {
    let (stem, ext) = name.rsplit_once('.')?;
    (!ext.is_empty() && ext.chars().all(|c| c.is_ascii_alphanumeric())).then_some((stem, ext))
}

/// Tên tệp có dấu hiệu văn bản mật: cụm "tối mật/tuyệt mật/độ mật/văn bản mật/tài liệu mật/bí mật nhà nước", hoặc chữ
/// "MẬT" viết hoa đứng riêng. Cùng luật nhập bảng tính (THREAT_MODEL T12) - so khớp CÓ dấu.
#[must_use]
pub fn looks_confidential(name: &str) -> bool {
    const PHRASES: [&str; 6] = [
        "tối mật",
        "tuyệt mật",
        "độ mật",
        "văn bản mật",
        "tài liệu mật",
        "bí mật nhà nước",
    ];
    let spaced: String = name
        .nfc()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    let lower = spaced
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    PHRASES.iter().any(|p| lower.contains(p)) || spaced.split_whitespace().any(|w| w == "MẬT")
}

/// Kiểm một tệp sắp đính kèm (trừ hạn mức của nơi chứa): tên đã làm sạch + loại tệp. Một bộ kiểm cho app, fuzz và máy chủ
/// (ADR-0017, ADR-0022).
pub fn validate(name: &str, data: &[u8]) -> Result<(String, &'static Kind), AttachmentError> {
    if data.is_empty() {
        return Err(AttachmentError::Empty);
    }
    if data.len() > MAX_FILE_BYTES {
        return Err(AttachmentError::TooLarge);
    }
    let name = sanitize_name(name)?;
    if looks_confidential(&name) {
        return Err(AttachmentError::Confidential);
    }
    let ext = split_ext(&name)
        .map(|(_, e)| e.to_ascii_lowercase())
        .ok_or(AttachmentError::BadName)?;
    let kind = KINDS
        .iter()
        .find(|k| k.ext == ext)
        .ok_or(AttachmentError::BadType)?;
    if data.len() > kind.max_bytes {
        return Err(AttachmentError::TooLarge);
    }
    kind.magic.check(data)?;
    Ok((name, kind))
}
