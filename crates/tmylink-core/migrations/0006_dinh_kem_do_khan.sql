-- Lược đồ v6 (ADR-0016). KHÔNG sửa sau khi phát hành.
--
-- 1. Độ khẩn thay độ ưu tiên: 0 Thường, 1 Khẩn, 2 Hoả tốc. Dữ liệu cũ đổi theo NHÃN: Cao (1) ⇒ Khẩn (1), Khẩn (2) ⇒ Khẩn (1) - không
--    tự nâng văn bản nào lên Hoả tốc. Không đổi HLC: mọi máy v6 tự đổi giống nhau, máy v5 bị bắt tay TsuLink từ chối.
UPDATE documents SET priority = 1 WHERE priority = 2;

-- 2. Tệp đính kèm - CHỈ trên máy này (DK1): không phải bảng đồng bộ, không trigger `sync_log`, không vào `.tsubak`.
--    Siêu dữ liệu tách khỏi nội dung để liệt kê không phải đọc BLOB.
CREATE TABLE attachments (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL CHECK (size > 0),
  sha256      TEXT NOT NULL,
  created_ms  INTEGER NOT NULL
) STRICT;
CREATE INDEX attachments_document ON attachments (document_id, created_ms);

CREATE TABLE attachment_blobs (
  id   TEXT PRIMARY KEY,
  data BLOB NOT NULL
) STRICT;

-- Văn bản thành bia mộ (xoá tại máy, qua đồng bộ hay khôi phục) ⇒ xoá tệp của nó trong CÙNG giao dịch.
CREATE TRIGGER documents_attachments_ad AFTER UPDATE OF deleted ON documents WHEN NEW.deleted = 1 BEGIN
  DELETE FROM attachment_blobs WHERE id IN (SELECT id FROM attachments WHERE document_id = NEW.id);
  DELETE FROM attachments WHERE document_id = NEW.id;
END;
