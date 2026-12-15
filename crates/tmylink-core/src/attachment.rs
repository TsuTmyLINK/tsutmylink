//! Tệp đính kèm của văn bản (ADR-0016, THREAT_MODEL T37): nội dung nằm TRONG kho SQLCipher (bảng `attachment_blobs`),
//! không có bản rõ trên đĩa. DK1: chỉ trên máy này - không đồng bộ TsuLink, không vào `.tsubak`, không ghi nhật ký thao
//! tác (nhật ký đi sang máy khác).
//!
//! Lõi tự kiểm mọi thứ, không tin giao diện: cỡ, số tệp, tổng dung lượng, tên tệp, loại tệp theo CHỮ KÝ đầu tệp khớp đuôi,
//! dấu hiệu văn bản mật ở tên.

use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};
use unicode_normalization::UnicodeNormalization;

use crate::error::{Error, Result};
use crate::model::Entity;
use crate::store::{Store, not_found};

/// Cỡ tối đa một tệp.
pub const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;
/// Số tệp tối đa của một văn bản.
pub const MAX_PER_DOCUMENT: usize = 20;
/// Tổng dung lượng tệp đính kèm tối đa của một kho.
pub const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// Độ dài tên tệp tối đa (ký tự Unicode, kể cả đuôi).
pub const MAX_NAME_CHARS: usize = 120;
/// Độ dài tên tệp tối đa theo byte UTF-8: hệ tệp Android (ext4/f2fs) giới hạn 255 byte, chữ Việt có dấu tốn tới 3 byte.
pub const MAX_NAME_BYTES: usize = 200;

/// Lý do từ chối một tệp đính kèm. Mã ổn định ở [`AttachmentError::code`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum AttachmentError {
    /// Tệp rỗng.
    #[error("tệp rỗng")]
    Empty,
    /// Lớn hơn [`MAX_FILE_BYTES`].
    #[error("tệp quá lớn")]
    TooLarge,
    /// Văn bản đã có [`MAX_PER_DOCUMENT`] tệp.
    #[error("quá số tệp của một văn bản")]
    TooMany,
    /// Vượt [`MAX_TOTAL_BYTES`].
    #[error("hết dung lượng dành cho tệp đính kèm")]
    QuotaExceeded,
    /// Tên tệp rỗng/không hợp lệ sau khi làm sạch.
    #[error("tên tệp không hợp lệ")]
    BadName,
    /// Loại tệp không nằm trong danh sách cho phép, hoặc nội dung không khớp đuôi.
    #[error("loại tệp không được phép")]
    BadType,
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
            Self::QuotaExceeded => "attachment.quota",
            Self::BadName => "attachment.bad_name",
            Self::BadType => "attachment.bad_type",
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

/// Loại tệp được phép: đuôi, MIME, và cách kiểm nội dung.
struct Kind {
    ext: &'static str,
    mime: &'static str,
    magic: Magic,
}

#[derive(Clone, Copy)]
enum Magic {
    Pdf,
    Ole,
    Zip,
    Jpeg,
    Png,
    Text,
}

const KINDS: &[Kind] = &[
    Kind {
        ext: "pdf",
        mime: "application/pdf",
        magic: Magic::Pdf,
    },
    Kind {
        ext: "doc",
        mime: "application/msword",
        magic: Magic::Ole,
    },
    Kind {
        ext: "xls",
        mime: "application/vnd.ms-excel",
        magic: Magic::Ole,
    },
    Kind {
        ext: "ppt",
        mime: "application/vnd.ms-powerpoint",
        magic: Magic::Ole,
    },
    Kind {
        ext: "docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        magic: Magic::Zip,
    },
    Kind {
        ext: "xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        magic: Magic::Zip,
    },
    Kind {
        ext: "pptx",
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        magic: Magic::Zip,
    },
    Kind {
        ext: "odt",
        mime: "application/vnd.oasis.opendocument.text",
        magic: Magic::Zip,
    },
    Kind {
        ext: "ods",
        mime: "application/vnd.oasis.opendocument.spreadsheet",
        magic: Magic::Zip,
    },
    Kind {
        ext: "jpg",
        mime: "image/jpeg",
        magic: Magic::Jpeg,
    },
    Kind {
        ext: "jpeg",
        mime: "image/jpeg",
        magic: Magic::Jpeg,
    },
    Kind {
        ext: "png",
        mime: "image/png",
        magic: Magic::Png,
    },
    Kind {
        ext: "txt",
        mime: "text/plain",
        magic: Magic::Text,
    },
];

/// Đuôi tệp được phép (giao diện dùng cho hộp chọn tệp).
#[must_use]
pub fn allowed_extensions() -> Vec<&'static str> {
    KINDS.iter().map(|k| k.ext).collect()
}

impl Magic {
    fn matches(self, b: &[u8]) -> bool {
        match self {
            Self::Pdf => b.starts_with(b"%PDF-"),
            Self::Ole => b.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]),
            Self::Zip => b.starts_with(b"PK\x03\x04"),
            Self::Jpeg => b.starts_with(&[0xFF, 0xD8, 0xFF]),
            Self::Png => b.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
            // Văn bản: UTF-8 hợp lệ, không có NUL (tệp nhị phân đổi đuôi thành .txt bị loại).
            Self::Text => !b.contains(&0) && std::str::from_utf8(b).is_ok(),
        }
    }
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
    if !kind.magic.matches(data) {
        return Err(AttachmentError::BadType);
    }
    Ok((name, kind))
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
        let (count, total): (i64, i64) = tx.query_row(
            "SELECT (SELECT count(*) FROM attachments WHERE document_id = ?1), (SELECT coalesce(sum(size), 0) FROM attachments)",
            [document_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if usize::try_from(count).unwrap_or(usize::MAX) >= MAX_PER_DOCUMENT {
            return Err(Error::Attachment(AttachmentError::TooMany));
        }
        if u64::try_from(total).unwrap_or(u64::MAX).saturating_add(size) > MAX_TOTAL_BYTES {
            return Err(Error::Attachment(AttachmentError::QuotaExceeded));
        }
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
