-- Lược đồ v1 - Tsu Tmy LINK (ADR-0004). KHÔNG sửa tệp này sau khi phát hành: thay đổi = migration mới.
-- Quy ước bảng đồng bộ: seq (rowid ổn định cho FTS5), id UUIDv7, hlc (LWW), deleted (bia mộ: nội dung đã xoá trắng),
-- created_ms/updated_ms. Không khoá ngoại SQL: bản ghi con có thể tới trước bản ghi cha khi đồng bộ; lõi kiểm tham
-- chiếu khi ghi cục bộ, giao diện coi tham chiếu gãy là "không nhóm".

-- Siêu dữ liệu riêng của thiết bị - KHÔNG đồng bộ (mã nút, HLC cuối).
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE units (
  seq        INTEGER PRIMARY KEY,
  id         TEXT NOT NULL UNIQUE,
  hlc        TEXT NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  name       TEXT NOT NULL,
  code       TEXT NOT NULL DEFAULT '',
  province   TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE groups (
  seq        INTEGER PRIMARY KEY,
  id         TEXT NOT NULL UNIQUE,
  hlc        TEXT NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  unit_id    TEXT,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE systems (
  seq         INTEGER PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  hlc         TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms  INTEGER NOT NULL,
  updated_ms  INTEGER NOT NULL,
  group_id    TEXT,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sso         INTEGER NOT NULL DEFAULT 0 CHECK (sso IN (0, 1)),
  pack_id     TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  monitor     INTEGER NOT NULL DEFAULT 0 CHECK (monitor IN (0, 1))
) STRICT;
CREATE INDEX systems_group ON systems (deleted, group_id, sort_order);

CREATE TABLE documents (
  seq         INTEGER PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  hlc         TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms  INTEGER NOT NULL,
  updated_ms  INTEGER NOT NULL,
  direction   TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing', '')),
  number      TEXT NOT NULL DEFAULT '',
  issued_on   TEXT,
  received_on TEXT,
  issuer      TEXT NOT NULL DEFAULT '',
  summary     TEXT NOT NULL,
  assignee    TEXT NOT NULL DEFAULT '',
  department  TEXT NOT NULL DEFAULT '',
  due_on      TEXT,
  status      TEXT NOT NULL CHECK (status IN ('new', 'in_progress', 'done', 'cancelled', '')),
  priority    INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 2),
  done_on     TEXT
) STRICT;
CREATE INDEX documents_due ON documents (deleted, due_on);
CREATE INDEX documents_issued ON documents (deleted, direction, issued_on);
CREATE INDEX documents_status ON documents (deleted, status, due_on);
CREATE INDEX documents_updated ON documents (deleted, updated_ms);

CREATE TABLE reminders (
  seq          INTEGER PRIMARY KEY,
  id           TEXT NOT NULL UNIQUE,
  hlc          TEXT NOT NULL,
  deleted      INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms   INTEGER NOT NULL,
  updated_ms   INTEGER NOT NULL,
  document_id  TEXT,
  title        TEXT NOT NULL,
  remind_at_ms INTEGER NOT NULL DEFAULT 0,
  done         INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1))
) STRICT;
CREATE INDEX reminders_due ON reminders (deleted, done, remind_at_ms);

CREATE TABLE notes (
  seq         INTEGER PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  hlc         TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms  INTEGER NOT NULL,
  updated_ms  INTEGER NOT NULL,
  document_id TEXT,
  system_id   TEXT,
  body        TEXT NOT NULL
) STRICT;
CREATE INDEX notes_document ON notes (deleted, document_id);

-- Cài đặt đồng bộ: id là khoá cài đặt (vd. 'ui.theme').
CREATE TABLE settings (
  seq        INTEGER PRIMARY KEY,
  id         TEXT NOT NULL UNIQUE,
  hlc        TEXT NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  value      TEXT NOT NULL DEFAULT ''
) STRICT;

-- Nhật ký thao tác (THREAT_MODEL T9/T14): ai (thiết bị), lúc nào (HLC), làm gì với bản ghi nào - KHÔNG nội dung.
-- Chỉ thêm, đồng bộ bằng hợp (INSERT OR IGNORE theo hlc).
CREATE TABLE audit_log (
  hlc     TEXT PRIMARY KEY,
  device  TEXT NOT NULL,
  entity  TEXT NOT NULL,
  row_id  TEXT NOT NULL,
  action  TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  at_ms   INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_row ON audit_log (entity, row_id);

-- Chỉ mục HLC cho "thay đổi kể từ" khi đồng bộ.
CREATE INDEX units_hlc ON units (hlc);
CREATE INDEX groups_hlc ON groups (hlc);
CREATE INDEX systems_hlc ON systems (hlc);
CREATE INDEX documents_hlc ON documents (hlc);
CREATE INDEX reminders_hlc ON reminders (hlc);
CREATE INDEX notes_hlc ON notes (hlc);
CREATE INDEX settings_hlc ON settings (hlc);

-- Tìm kiếm: FTS5 không lưu nội dung (content=''), rowid = seq của bảng gốc; chuỗi đưa vào đã chuẩn hoá bởi
-- text::index_text (có dấu + không dấu). Tiền tố 2-3 ký tự lập chỉ mục sẵn để gõ tới đâu ra tới đó.
CREATE VIRTUAL TABLE documents_fts USING fts5(
  body, content = '', contentless_delete = 1, tokenize = 'unicode61 remove_diacritics 0', prefix = '1 2 3'
);
CREATE VIRTUAL TABLE systems_fts USING fts5(
  body, content = '', contentless_delete = 1, tokenize = 'unicode61 remove_diacritics 0', prefix = '1 2 3'
);
