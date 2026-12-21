//! Tệp đính kèm của văn bản (ADR-0016, DK1): bọc `tmylink_core::attachment` cho Dart. Nội dung chỉ đi qua bộ nhớ - lõi
//! cất trong kho SQLCipher; Dart tự giải mã ra thư mục tạm riêng khi người dùng bấm "Mở" và dọn sau đó.

use tmylink_core::attachment::{self, Attachment};

use super::directory::DirectoryHandle;
use super::error::ApiResult;

/// Siêu dữ liệu một tệp đính kèm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentDto {
    /// Mã tệp.
    pub id: String,
    /// Văn bản sở hữu.
    pub document_id: String,
    /// Tên đã làm sạch (dùng làm tên gợi ý khi lưu/mở).
    pub name: String,
    /// Kiểu MIME.
    pub mime: String,
    /// Cỡ (byte).
    pub size: u64,
    /// SHA-256 hex.
    pub sha256: String,
    /// Thời điểm thêm (ms Unix).
    pub created_ms: i64,
    /// Máy này đã có nội dung - bản ghi đến từ máy khác có thể chưa (ADR-0021): giao diện khoá mở/lưu.
    pub has_content: bool,
}

/// Nội dung một tệp kèm siêu dữ liệu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentContent {
    /// Siêu dữ liệu.
    pub meta: AttachmentDto,
    /// Nội dung (đã kiểm SHA-256).
    pub data: Vec<u8>,
}

/// Hạn mức áp ở lõi (giao diện kiểm cỡ trước khi đọc tệp vào bộ nhớ).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentLimits {
    /// Cỡ tối đa một tệp (byte).
    pub max_file_bytes: u64,
    /// Số tệp tối đa của một văn bản.
    pub max_per_document: u32,
    /// Tổng dung lượng tệp tối đa của một văn bản (byte).
    pub max_document_bytes: u64,
    /// Đuôi tệp được phép (chữ thường, không dấu chấm).
    pub extensions: Vec<String>,
    /// Trần cỡ theo từng loại (ADR-0017 mục 2.1).
    pub kinds: Vec<AttachmentKindLimit>,
}

/// Trần cỡ của một loại tệp.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentKindLimit {
    /// Đuôi (chữ thường, không dấu chấm).
    pub ext: String,
    /// Kiểu MIME.
    pub mime: String,
    /// Cỡ tối đa một tệp (byte).
    pub max_bytes: u64,
}

/// Số tệp đính kèm của một văn bản.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentCount {
    /// Mã văn bản.
    pub document_id: String,
    /// Số tệp.
    pub count: u32,
}

/// Dung lượng tệp đính kèm của kho (Cài đặt, ADR-0021).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AttachmentUsage {
    /// Số tệp (kể cả tệp chưa nhận nội dung).
    pub count: u64,
    /// Tổng cỡ (byte).
    pub bytes: u64,
}

fn dto(a: Attachment) -> AttachmentDto {
    AttachmentDto {
        id: a.id,
        document_id: a.document_id,
        name: a.name,
        mime: a.mime.to_owned(),
        size: a.size,
        sha256: a.sha256,
        has_content: a.has_content,
        created_ms: a.created_ms,
    }
}

/// Hạn mức và loại tệp được phép.
#[must_use]
#[flutter_rust_bridge::frb(sync)]
pub fn attachment_limits() -> AttachmentLimits {
    AttachmentLimits {
        max_file_bytes: attachment::MAX_FILE_BYTES as u64,
        max_per_document: u32::try_from(attachment::MAX_PER_DOCUMENT).unwrap_or(u32::MAX),
        max_document_bytes: attachment::MAX_DOCUMENT_BYTES,
        extensions: attachment::allowed_extensions()
            .into_iter()
            .map(str::to_owned)
            .collect(),
        kinds: attachment::kinds()
            .iter()
            .map(|k| AttachmentKindLimit {
                ext: k.ext.to_owned(),
                mime: k.mime.to_owned(),
                max_bytes: k.max_bytes as u64,
            })
            .collect(),
    }
}

impl DirectoryHandle {
    /// Đính kèm tệp vào văn bản. Lỗi `attachment.*` (loại, tên, cỡ, số tệp, dung lượng, dấu hiệu mật) hoặc
    /// `record.not_found` khi văn bản không còn.
    pub fn add_attachment(
        &self,
        document_id: String,
        name: String,
        data: Vec<u8>,
    ) -> ApiResult<AttachmentDto> {
        Ok(dto(self.lock()?.add_attachment(&document_id, &name, &data)?))
    }

    /// Tệp đính kèm của một văn bản, cũ trước.
    pub fn list_attachments(&self, document_id: String) -> ApiResult<Vec<AttachmentDto>> {
        Ok(self
            .lock()?
            .attachments(&document_id)?
            .into_iter()
            .map(dto)
            .collect())
    }

    /// Số tệp của các văn bản (chỉ văn bản có tệp) - biểu tượng kẹp giấy ở bảng.
    pub fn attachment_counts(&self, document_ids: Vec<String>) -> ApiResult<Vec<AttachmentCount>> {
        Ok(self
            .lock()?
            .attachment_counts(&document_ids)?
            .into_iter()
            .map(|(document_id, count)| AttachmentCount { document_id, count })
            .collect())
    }

    /// Nội dung một tệp; hỏng ⇒ `attachment.corrupt`, không có ⇒ `attachment.not_found`.
    pub fn read_attachment(&self, id: String) -> ApiResult<AttachmentContent> {
        let (meta, data) = self.lock()?.attachment_data(&id)?;
        Ok(AttachmentContent {
            meta: dto(meta),
            data,
        })
    }

    /// Xoá một tệp đính kèm.
    pub fn delete_attachment(&self, id: String) -> ApiResult<()> {
        Ok(self.lock()?.delete_attachment(&id)?)
    }

    /// Số tệp và tổng dung lượng tệp đính kèm trong kho.
    pub fn attachment_usage(&self) -> ApiResult<AttachmentUsage> {
        let (count, bytes) = self.lock()?.attachment_usage()?;
        Ok(AttachmentUsage { count, bytes })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::directory::generate_db_key;
    use crate::api::documents::{DocDirection, DocStatus, DocumentInput};

    const PDF: &[u8] = b"%PDF-1.7 x\n%%EOF";

    fn input() -> DocumentInput {
        DocumentInput {
            direction: DocDirection::Incoming,
            number: String::new(),
            issued_on: None,
            received_on: None,
            issuer: String::new(),
            summary: "Thử đính kèm".into(),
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
    use crate::api::error::ApiError;

    #[test]
    fn them_doc_xoa_tep() -> ApiResult<()> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let path = dir.path().join("t.db").to_string_lossy().into_owned();
        let h = DirectoryHandle::open(path, generate_db_key()?, true)?;
        let d = h.create_document(input())?;
        let a = h.add_attachment(d.id.clone(), "Công văn.pdf".into(), PDF.to_vec())?;
        assert_eq!(a.mime, "application/pdf");
        assert_eq!(h.list_attachments(d.id.clone())?, vec![a.clone()]);
        assert_eq!(h.read_attachment(a.id.clone())?.data, PDF);
        let err = h
            .add_attachment(d.id.clone(), "virus.exe".into(), b"MZ".to_vec())
            .err()
            .map(|e| e.code);
        assert_eq!(err.as_deref(), Some("attachment.bad_type"));
        h.delete_attachment(a.id)?;
        assert_eq!(h.list_attachments(d.id)?, Vec::new());
        let l = attachment_limits();
        assert!(l.extensions.contains(&"pdf".to_owned()));
        assert_eq!(l.kinds.len(), l.extensions.len());
        assert!(l.kinds.iter().all(|k| k.max_bytes <= l.max_file_bytes));
        Ok(())
    }
}
