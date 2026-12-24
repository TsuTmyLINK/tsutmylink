//! Tệp đính kèm của văn bản (ADR-0016, THREAT_MODEL T37): nội dung nằm TRONG kho SQLCipher (bảng `attachment_blobs`),
//! không có bản rõ trên đĩa. DK1: chỉ trên máy này - không đồng bộ TsuLink, không vào `.tsubak`, không ghi nhật ký thao
//! tác (nhật ký đi sang máy khác).
//!
//! Lõi tự kiểm mọi thứ, không tin giao diện (ADR-0017): danh sách trắng 7 loại tệp với trần cỡ riêng, nội dung khớp đuôi
//! (chữ ký + cấu trúc ZIP/OLE, không giải nén), từ chối macro/ActiveX/JavaScript PDF, số tệp và tổng dung lượng, tên tệp,
//! dấu hiệu văn bản mật ở tên.

use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};

pub use tmylink_attachment::{
    AttachmentError, Kind, MAX_DOCUMENT_BYTES, MAX_FILE_BYTES, MAX_NAME_BYTES, MAX_NAME_CHARS,
    MAX_PER_DOCUMENT, MAX_ZIP_ENTRIES, MAX_ZIP_UNPACKED, allowed_extensions, kinds, looks_confidential,
    sanitize_name, validate,
};

use crate::error::{Error, Result};
use crate::model::Entity;
use crate::store::{Store, not_found};

/// Tổng dung lượng tệp đính kèm tối đa của một kho.
pub const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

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
#[must_use]
pub fn sha256_hex(data: &[u8]) -> String {
    use std::fmt::Write as _;
    Sha256::digest(data)
        .iter()
        .fold(String::with_capacity(64), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        })
}

fn mime_of(s: &str) -> &'static str {
    kinds()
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
        let (name, kind) = validate(name, data).map_err(Error::Attachment)?;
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
