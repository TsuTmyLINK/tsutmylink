-- Lược đồ v4 - nhật ký số thứ tự cho đồng bộ TsuLink (ADR-0008 mục 2.3 + mục Cài đặt). KHÔNG sửa sau khi phát hành.
--
-- Mỗi bản ghi đồng bộ (7 bảng nội dung + dòng nhật ký thao tác) có đúng MỘT dòng trong sync_log mang `seq` của lần ghi
-- mới nhất. `seq` tăng nghiêm ngặt: max(mốc cao + 1, giờ hiện tại theo micro giây). Phần giờ giữ tăng dần cả khi mất
-- điện làm rơi giao dịch cuối (synchronous = NORMAL): `seq` cấp sau khởi động vẫn lớn hơn `seq` có thể đã gửi đi.
-- Trigger bắt mọi đường ghi; thân trigger dùng DELETE + INSERT (không OR REPLACE: câu ngoài INSERT OR IGNORE sẽ ghi đè
-- chính sách xung đột của thân trigger).

CREATE TABLE sync_log (
  seq INTEGER PRIMARY KEY,
  tbl TEXT NOT NULL,
  key TEXT NOT NULL,
  UNIQUE (tbl, key)
) STRICT;

CREATE TABLE sync_seq (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hw INTEGER NOT NULL
) STRICT;

-- Vị trí đã đọc trong nhật ký của từng thiết bị đã ghép (vân tay). Riêng thiết bị - KHÔNG đồng bộ.
CREATE TABLE sync_cursors (
  peer TEXT PRIMARY KEY,
  log  TEXT NOT NULL,
  seq  INTEGER NOT NULL
) STRICT;

-- Bản ghi có sẵn: cấp seq 1..n theo thứ tự HLC.
INSERT INTO sync_log (tbl, key)
SELECT tbl, key FROM (
  SELECT 'units' AS tbl, id AS key, hlc FROM units
  UNION ALL
  SELECT 'groups' AS tbl, id AS key, hlc FROM groups
  UNION ALL
  SELECT 'systems' AS tbl, id AS key, hlc FROM systems
  UNION ALL
  SELECT 'documents' AS tbl, id AS key, hlc FROM documents
  UNION ALL
  SELECT 'reminders' AS tbl, id AS key, hlc FROM reminders
  UNION ALL
  SELECT 'notes' AS tbl, id AS key, hlc FROM notes
  UNION ALL
  SELECT 'settings' AS tbl, id AS key, hlc FROM settings
  UNION ALL
  SELECT 'audit_log', hlc, hlc FROM audit_log
) ORDER BY hlc, tbl, key;

INSERT INTO sync_seq (id, hw) SELECT 1, coalesce(max(seq), 0) FROM sync_log;

CREATE TRIGGER units_sync_ai AFTER INSERT ON units BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'units' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'units', NEW.id);
END;
CREATE TRIGGER units_sync_au AFTER UPDATE ON units BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'units' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'units', NEW.id);
END;
CREATE TRIGGER groups_sync_ai AFTER INSERT ON groups BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'groups' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'groups', NEW.id);
END;
CREATE TRIGGER groups_sync_au AFTER UPDATE ON groups BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'groups' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'groups', NEW.id);
END;
CREATE TRIGGER systems_sync_ai AFTER INSERT ON systems BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'systems' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'systems', NEW.id);
END;
CREATE TRIGGER systems_sync_au AFTER UPDATE ON systems BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'systems' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'systems', NEW.id);
END;
CREATE TRIGGER documents_sync_ai AFTER INSERT ON documents BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'documents' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'documents', NEW.id);
END;
CREATE TRIGGER documents_sync_au AFTER UPDATE ON documents BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'documents' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'documents', NEW.id);
END;
CREATE TRIGGER reminders_sync_ai AFTER INSERT ON reminders BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'reminders' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'reminders', NEW.id);
END;
CREATE TRIGGER reminders_sync_au AFTER UPDATE ON reminders BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'reminders' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'reminders', NEW.id);
END;
CREATE TRIGGER notes_sync_ai AFTER INSERT ON notes BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'notes' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'notes', NEW.id);
END;
CREATE TRIGGER notes_sync_au AFTER UPDATE ON notes BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'notes' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'notes', NEW.id);
END;
CREATE TRIGGER settings_sync_ai AFTER INSERT ON settings BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'settings' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'settings', NEW.id);
END;
CREATE TRIGGER settings_sync_au AFTER UPDATE ON settings BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'settings' AND key = NEW.id;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'settings', NEW.id);
END;
CREATE TRIGGER audit_log_sync_ai AFTER INSERT ON audit_log BEGIN
  UPDATE sync_seq SET hw = max(hw + 1, CAST((julianday('now') - 2440587.5) * 86400000000.0 AS INTEGER));
  DELETE FROM sync_log WHERE tbl = 'audit_log' AND key = NEW.hlc;
  INSERT INTO sync_log (seq, tbl, key) VALUES ((SELECT hw FROM sync_seq), 'audit_log', NEW.hlc);
END;
