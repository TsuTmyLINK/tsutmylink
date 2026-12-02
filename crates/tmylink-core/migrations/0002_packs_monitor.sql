-- Lược đồ v2 - gói cấu hình đơn vị + giám sát truy cập (ADR-0005). KHÔNG sửa sau khi phát hành.

-- Máy chủ phụ giám sát được phép theo khi chuyển hướng (vd. SSO), cách nhau bởi dấu cách. Đồng bộ cùng bản ghi.
ALTER TABLE systems ADD COLUMN monitor_hosts TEXT NOT NULL DEFAULT '';

-- Trạng thái tin cậy gói của RIÊNG thiết bị này - KHÔNG đồng bộ (mỗi thiết bị tự ghim khoá khi cài).
-- signers: mảng JSON khoá công khai base64url được phép ký bản kế; items: mảng JSON mã bản ghi gói đang quản lý.
CREATE TABLE packs (
  pack_id      TEXT PRIMARY KEY,
  publisher    TEXT NOT NULL,
  signers      TEXT NOT NULL,
  serial       INTEGER NOT NULL CHECK (serial > 0),
  digest       TEXT NOT NULL,
  issued_ms    INTEGER NOT NULL,
  expires_ms   INTEGER NOT NULL,
  installed_ms INTEGER NOT NULL,
  items        TEXT NOT NULL
) STRICT;

-- Lịch sử giám sát cục bộ, có giới hạn (7 ngày, tối đa 2.100 lượt/hệ thống) - KHÔNG đồng bộ, KHÔNG gửi đi đâu.
CREATE TABLE monitor_checks (
  system_id       TEXT NOT NULL,
  checked_ms      INTEGER NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('up', 'slow', 'down')),
  http_status     INTEGER,
  latency_ms      INTEGER NOT NULL,
  cert_expires_ms INTEGER,
  error           TEXT,
  PRIMARY KEY (system_id, checked_ms)
) STRICT, WITHOUT ROWID;
