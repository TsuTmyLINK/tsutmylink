-- Lược đồ v8 (ADR-0021). KHÔNG sửa sau khi phát hành.
--
-- Siêu dữ liệu tệp đính kèm thành bảng đồng bộ (đi TsuLink + `.tsubak` như mọi bảng); nội dung (`attachment_blobs`) vẫn ngoài nhật ký đồng
-- bộ - đi lớp tệp TsuLink và thư mục `dinh-kem/` của `.tsubak`.
-- Dòng có từ v6/v7 nhận `hlc = ''`, `blake3 = ''`: lõi Rust điền HLC mới + BLAKE3 từ nội dung ngay khi mở kho (Store::open), trước mọi
-- truy vấn khác. Bia mộ giữ cột nội dung trống (`size = 0`).
CREATE TABLE attachments_v8 (
  seq         INTEGER PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  hlc         TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms  INTEGER NOT NULL,
  updated_ms  INTEGER NOT NULL,
  document_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL CHECK (size >= 0),
  sha256      TEXT NOT NULL,
  blake3      TEXT NOT NULL
) STRICT;

INSERT INTO attachments_v8 (id, hlc, deleted, created_ms, updated_ms, document_id, name, mime, size, sha256, blake3)
SELECT id, '', 0, created_ms, created_ms, document_id, name, mime, size, sha256, '' FROM attachments ORDER BY created_ms, id;

DROP TRIGGER documents_attachments_ad;
DROP INDEX attachments_document;
DROP TABLE attachments;
ALTER TABLE attachments_v8 RENAME TO attachments;
CREATE INDEX attachments_document ON attachments (deleted, document_id, created_ms);

-- Bia mộ tệp ⇒ xoá nội dung ngay (`secure_delete` ghi đè trang).
CREATE TRIGGER attachments_blob_ad AFTER UPDATE OF deleted ON attachments WHEN NEW.deleted = 1 BEGIN
  DELETE FROM attachment_blobs WHERE id = NEW.id;
END;

-- Văn bản bị xoá (kể cả bia mộ đến từ máy khác hoặc từ khôi phục) ⇒ xoá HẲN tệp của nó trên máy này, cùng giao dịch. Không cần bia mộ
-- riêng cho từng tệp: máy nào nhận bia mộ văn bản cũng tự xoá như vậy, và bản ghi tệp đến sau cho văn bản đã là bia mộ bị bỏ khi gộp.
CREATE TRIGGER documents_attachments_ad AFTER UPDATE OF deleted ON documents WHEN NEW.deleted = 1 BEGIN
  DELETE FROM attachment_blobs WHERE id IN (SELECT id FROM attachments WHERE document_id = NEW.id);
  DELETE FROM sync_log WHERE tbl = 'attachments' AND key IN (SELECT id FROM attachments WHERE document_id = NEW.id);
  DELETE FROM attachments WHERE document_id = NEW.id;
END;

CREATE TRIGGER attachments_sync_ai AFTER INSERT ON attachments BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'attachments' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'attachments', NEW.id);
END;
CREATE TRIGGER attachments_sync_au AFTER UPDATE ON attachments BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'attachments' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'attachments', NEW.id);
END;
