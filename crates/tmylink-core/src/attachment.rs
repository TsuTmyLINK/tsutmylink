//! Tệp đính kèm của văn bản (ADR-0016, THREAT_MODEL T37): nội dung nằm TRONG kho SQLCipher (bảng `attachment_blobs`),
//! không có bản rõ trên đĩa. DK1: chỉ trên máy này - không đồng bộ TsuLink, không vào `.tsubak`, không ghi nhật ký thao
//! tác (nhật ký đi sang máy khác).
//!
//! Lõi tự kiểm mọi thứ, không tin giao diện (ADR-0017): danh sách trắng 7 loại tệp với trần cỡ riêng, nội dung khớp đuôi
//! (chữ ký + cấu trúc ZIP/OLE, không giải nén), từ chối macro/ActiveX/JavaScript PDF, số tệp và tổng dung lượng, tên tệp,
//! dấu hiệu văn bản mật ở tên.

use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};
use unicode_normalization::UnicodeNormalization;

use crate::error::{Error, Result};
use crate::model::Entity;
use crate::store::{Store, not_found};

/// Cỡ tối đa một tệp của loại lớn nhất (PDF) - trần riêng từng loại ở [`kinds`] (ADR-0017).
pub const MAX_FILE_BYTES: usize = 30 * MIB;
/// Số tệp tối đa của một văn bản.
pub const MAX_PER_DOCUMENT: usize = 20;
/// Tổng dung lượng tệp đính kèm tối đa của một văn bản.
pub const MAX_DOCUMENT_BYTES: u64 = 100 * MIB as u64;
/// Tổng dung lượng tệp đính kèm tối đa của một kho.
pub const MAX_TOTAL_BYTES: u64 = 2 * 1024 * MIB as u64;
/// Độ dài tên tệp tối đa (ký tự Unicode, kể cả đuôi).
pub const MAX_NAME_CHARS: usize = 120;
/// Độ dài tên tệp tối đa theo byte UTF-8: hệ tệp Android (ext4/f2fs) giới hạn 255 byte, chữ Việt có dấu tốn tới 3 byte.
pub const MAX_NAME_BYTES: usize = 200;
/// Số mục tối đa trong một tệp Office Open XML (tệp Word/Excel thật có vài chục tới vài trăm mục).
pub const MAX_ZIP_ENTRIES: usize = 2_000;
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
    /// Vượt [`MAX_TOTAL_BYTES`].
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

/// Siêu dữ liệu một tệp đính kèm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attachment {
    /// Mã tệp (UUID v7).
    pub id: String,
    /// Văn bản sở hữu.
    pub document_id: String,
    /// Tên đã làm sạch.
    pub name: String,
    /// Kiểu MIME suy từ loại đã kiểm.
    pub mime: &'static str,
    /// Cỡ (byte).
    pub size: u64,
    /// SHA-256 (hex thường) của nội dung.
    pub sha256: String,
    /// Thời điểm thêm (ms Unix).
    pub created_ms: i64,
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

/// Số mục khai trong bản ghi cuối thư mục trung tâm (EOCD) ≤ [`MAX_ZIP_ENTRIES`] - đọc TRƯỚC khi `ZipArchive` phân tích cả
/// thư mục (tệp 20 MiB có thể khai hàng trăm nghìn mục). ZIP64 (`0xFFFF` hoặc có bộ định vị EOCD64 ngay trước) ⇒ không
/// nhận (tệp Office cỡ này không cần).
fn eocd_entries_ok(b: &[u8]) -> bool {
    let start = b.len().saturating_sub(22 + 65_535);
    let Some(pos) = b[start..].windows(4).rposition(|w| w == b"PK\x05\x06") else {
        return false;
    };
    let at = start + pos;
    if at >= 20 && b[at - 20..].starts_with(b"PK\x06\x07") {
        return false;
    }
    let e = &b[at..];
    match (e.get(8..10), e.get(10..12)) {
        (Some(disk), Some(total)) => {
            let (disk, total) = (
                u16::from_le_bytes([disk[0], disk[1]]),
                u16::from_le_bytes([total[0], total[1]]),
            );
            disk == total && total != u16::MAX && usize::from(total) <= MAX_ZIP_ENTRIES
        }
        _ => false,
    }
}

/// Office Open XML: thư mục trung tâm ZIP hợp lệ, có `[Content_Types].xml` + phần chính đúng loại; không có macro VBA,
/// ActiveX, mục mã hoá; số mục và tổng cỡ giải nén khai báo có trần. Không giải nén byte nào.
fn check_ooxml(b: &[u8], part: &str) -> Result<(), AttachmentError> {
    if !b.starts_with(b"PK\x03\x04") || !eocd_entries_ok(b) {
        return Err(AttachmentError::BadType);
    }
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(b)).map_err(|_| AttachmentError::BadType)?;
    if zip.len() > MAX_ZIP_ENTRIES {
        return Err(AttachmentError::BadType);
    }
    let (mut types, mut main, mut active, mut unpacked) = (false, false, false, 0_u64);
    for i in 0..zip.len() {
        let f = zip.by_index_raw(i).map_err(|_| AttachmentError::BadType)?;
        if f.encrypted() {
            return Err(AttachmentError::BadType);
        }
        unpacked = unpacked.saturating_add(f.size());
        let name = f
            .name()
            .map_err(|_| AttachmentError::BadType)?
            .to_ascii_lowercase()
            .replace('\\', "/");
        types |= name == "[content_types].xml";
        main |= name.starts_with(part);
        active |= name.ends_with("vbaproject.bin")
            || name.ends_with("vbadata.xml")
            || name.contains("activex/")
            || name.contains("macrosheets/");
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

/// Kiểm tên + nội dung; trả về tên đã làm sạch và loại tệp.
fn classify(name: &str, data: &[u8]) -> Result<(String, &'static Kind), AttachmentError> {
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

/// Kiểm một tệp sắp đính kèm như [`Store::add_attachment`] (trừ hạn mức của kho): tên đã làm sạch + loại tệp. Dùng cho
/// fuzz và cho đường nhận tệp sau này (DK2: khôi phục/đồng bộ đi lại qua cùng bộ kiểm - ADR-0017).
pub fn validate(name: &str, data: &[u8]) -> Result<(String, &'static Kind), AttachmentError> {
    classify(name, data)
}

/// Hạn mức khi thêm một tệp cỡ `size` vào văn bản đang có `count` tệp / `doc_bytes` byte, kho đang có `total` byte.
fn check_quota(count: u64, doc_bytes: u64, total: u64, size: u64) -> Result<(), AttachmentError> {
    if count >= MAX_PER_DOCUMENT as u64 {
        return Err(AttachmentError::TooMany);
    }
    if doc_bytes.saturating_add(size) > MAX_DOCUMENT_BYTES {
        return Err(AttachmentError::DocumentFull);
    }
    if total.saturating_add(size) > MAX_TOTAL_BYTES {
        return Err(AttachmentError::QuotaExceeded);
    }
    Ok(())
}

/// SHA-256 dạng hex thường.
fn sha256_hex(data: &[u8]) -> String {
    use std::fmt::Write as _;
    Sha256::digest(data)
        .iter()
        .fold(String::with_capacity(64), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        })
}

fn mime_of(s: &str) -> &'static str {
    KINDS
        .iter()
        .find(|k| k.mime == s)
        .map_or("application/octet-stream", |k| k.mime)
}

fn read_meta(r: &rusqlite::Row<'_>) -> rusqlite::Result<Attachment> {
    let mime: String = r.get(3)?;
    Ok(Attachment {
        id: r.get(0)?,
        document_id: r.get(1)?,
        name: r.get(2)?,
        mime: mime_of(&mime),
        size: u64::try_from(r.get::<_, i64>(4)?).unwrap_or(0),
        sha256: r.get(5)?,
        created_ms: r.get(6)?,
    })
}

const META_COLS: &str = "id, document_id, name, mime, size, sha256, created_ms";

impl Store {
    /// Đính kèm tệp vào văn bản còn sống. Kiểm loại/tên/cỡ/hạn mức rồi ghi siêu dữ liệu + nội dung trong MỘT giao dịch.
    pub fn add_attachment(&mut self, document_id: &str, name: &str, data: &[u8]) -> Result<Attachment> {
        let (name, kind) = classify(name, data).map_err(Error::Attachment)?;
        if !self.exists(Entity::Document, document_id)? {
            return Err(not_found(Entity::Document, document_id));
        }
        let size = data.len() as u64;
        let id = uuid::Uuid::now_v7().to_string();
        let sha256 = sha256_hex(data);
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        let (count, doc_bytes, total): (i64, i64, i64) = tx.query_row(
            "SELECT (SELECT count(*) FROM attachments WHERE document_id = ?1), \
                    (SELECT coalesce(sum(size), 0) FROM attachments WHERE document_id = ?1), \
                    (SELECT coalesce(sum(size), 0) FROM attachments)",
            [document_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        check_quota(
            u64::try_from(count).unwrap_or(u64::MAX),
            u64::try_from(doc_bytes).unwrap_or(u64::MAX),
            u64::try_from(total).unwrap_or(u64::MAX),
            size,
        )
        .map_err(Error::Attachment)?;
        tx.execute(
            "INSERT INTO attachments (id, document_id, name, mime, size, sha256, created_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, document_id, name, kind.mime, i64::try_from(size).unwrap_or(i64::MAX), sha256, now],
        )?;
        tx.execute(
            "INSERT INTO attachment_blobs (id, data) VALUES (?1, ?2)",
            params![id, data],
        )?;
        tx.commit()?;
        Ok(Attachment {
            id,
            document_id: document_id.to_owned(),
            name,
            mime: kind.mime,
            size,
            sha256,
            created_ms: now,
        })
    }

    /// Tệp đính kèm của một văn bản, cũ trước.
    pub fn attachments(&self, document_id: &str) -> Result<Vec<Attachment>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {META_COLS} FROM attachments WHERE document_id = ?1 ORDER BY created_ms, id"
        ))?;
        let rows = st.query_map([document_id], read_meta)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Số tệp đính kèm theo văn bản (cho cột/biểu tượng ở danh sách) - chỉ văn bản có tệp.
    pub fn attachment_counts(&self, document_ids: &[String]) -> Result<Vec<(String, u32)>> {
        let mut st = self
            .conn
            .prepare("SELECT count(*) FROM attachments WHERE document_id = ?1")?;
        let mut out = Vec::new();
        for id in document_ids {
            let n: i64 = st.query_row([id], |r| r.get(0))?;
            if n > 0 {
                out.push((id.clone(), u32::try_from(n).unwrap_or(u32::MAX)));
            }
        }
        Ok(out)
    }

    /// Siêu dữ liệu + nội dung một tệp; kiểm lại SHA-256 (hỏng ⇒ `Corrupt`).
    pub fn attachment_data(&self, id: &str) -> Result<(Attachment, Vec<u8>)> {
        let meta = self
            .conn
            .query_row(
                &format!("SELECT {META_COLS} FROM attachments WHERE id = ?1"),
                [id],
                read_meta,
            )
            .optional()?
            .ok_or(Error::AttachmentNotFound)?;
        let data: Vec<u8> = self
            .conn
            .query_row("SELECT data FROM attachment_blobs WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?
            .ok_or(Error::AttachmentNotFound)?;
        let sha = sha256_hex(&data);
        if sha != meta.sha256 || data.len() as u64 != meta.size {
            return Err(Error::AttachmentCorrupt);
        }
        Ok((meta, data))
    }

    /// Xoá một tệp đính kèm (siêu dữ liệu + nội dung, một giao dịch; `secure_delete` ghi đè trang).
    pub fn delete_attachment(&mut self, id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let n = tx.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        tx.execute("DELETE FROM attachment_blobs WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(Error::AttachmentNotFound);
        }
        tx.commit()?;
        Ok(())
    }

    /// Tổng số tệp và byte đang dùng.
    pub fn attachment_usage(&self) -> Result<(u64, u64)> {
        let (n, b): (i64, i64) = self.conn.query_row(
            "SELECT count(*), coalesce(sum(size), 0) FROM attachments",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok((u64::try_from(n).unwrap_or(0), u64::try_from(b).unwrap_or(0)))
    }
}

#[cfg(test)]
mod tests;
