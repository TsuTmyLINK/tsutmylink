//! Nháp biểu mẫu đang sửa dở khi app tự cập nhật (`APP_INTEGRITY.md` mục 2.7 bước 4, Phase DP-0003 M3b).
//!
//! Modal khoá cập nhật che biểu mẫu nên người dùng không bấm **Lưu** được: ngay TRƯỚC khi chạy bộ cài, giao diện ghi nội
//! dung biểu mẫu vào đây, rồi ở lần mở sau cập nhật lấy ra (một lần) và mở lại biểu mẫu với đúng nội dung đó.
//!
//! Nháp nằm trong bảng `meta` của kho SQLCipher (mã hoá như dữ liệu thật, riêng thiết bị, KHÔNG đồng bộ, KHÔNG vào
//! `.tsubak`) - không để ở SharedPreferences bản rõ. Lõi không hiểu nội dung (JSON do giao diện tự định nghĩa và tự kiểm
//! khi đọc lại); lõi chỉ giới hạn tên ô + cỡ. Biểu mẫu chứa bí mật (PIN, mật khẩu sao lưu, mã ghép thiết bị) KHÔNG
//! bao giờ ghi nháp.

use crate::error::{Error, Invalid, Result};
use crate::store::{Store, meta_get};

/// Trần cỡ một nháp (byte UTF-8). Biểu mẫu văn bản lớn nhất ~ 4000 ký tự trích yếu + vài trường ngắn.
pub const DRAFT_MAX_BYTES: usize = 64 * 1024;

/// Độ dài tối đa tên ô nháp.
pub const DRAFT_SLOT_MAX: usize = 32;

const PREFIX: &str = "draft.";

/// Tên ô: chữ thường ASCII, số, `_`, `.`; 1..=[`DRAFT_SLOT_MAX`] ký tự (giao diện dùng hằng số, không lấy từ người dùng).
fn key(slot: &str) -> Result<String> {
    let ok = !slot.is_empty()
        && slot.len() <= DRAFT_SLOT_MAX
        && slot
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'.');
    if !ok {
        return Err(Error::Invalid {
            field: "draft_slot",
            reason: Invalid::Format,
        });
    }
    Ok(format!("{PREFIX}{slot}"))
}

impl Store {
    /// Ghi (đè) nháp của ô `slot`. Quá [`DRAFT_MAX_BYTES`] ⇒ `Invalid { field: "draft", TooLong }`.
    pub fn put_draft(&mut self, slot: &str, content: &str) -> Result<()> {
        let k = key(slot)?;
        if content.len() > DRAFT_MAX_BYTES {
            return Err(Error::Invalid {
                field: "draft",
                reason: Invalid::TooLong { max: DRAFT_MAX_BYTES },
            });
        }
        crate::store::meta_set(&self.conn, &k, content)
    }

    /// Lấy nháp của ô `slot` rồi XOÁ (đọc một lần - mở lại app lần nữa không hiện lại nháp cũ).
    pub fn take_draft(&mut self, slot: &str) -> Result<Option<String>> {
        let k = key(slot)?;
        let tx = self.conn.unchecked_transaction()?;
        let v = meta_get(&tx, &k)?;
        tx.execute("DELETE FROM meta WHERE key = ?1", [&k])?;
        tx.commit()?;
        Ok(v)
    }

    /// Xoá nháp của ô `slot` (cài đặt lỗi ⇒ app chạy tiếp với biểu mẫu còn mở, nháp đã ghi thành cũ).
    pub fn clear_draft(&mut self, slot: &str) -> Result<()> {
        let k = key(slot)?;
        self.conn.execute("DELETE FROM meta WHERE key = ?1", [&k])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn slot_names() {
        assert_eq!(key("document_form").unwrap(), "draft.document_form");
        for bad in [
            "",
            "Document",
            "a b",
            "../x",
            "hlc;",
            &"a".repeat(DRAFT_SLOT_MAX + 1),
        ] {
            assert!(
                matches!(
                    key(bad),
                    Err(Error::Invalid {
                        field: "draft_slot",
                        ..
                    })
                ),
                "{bad}"
            );
        }
    }
}
