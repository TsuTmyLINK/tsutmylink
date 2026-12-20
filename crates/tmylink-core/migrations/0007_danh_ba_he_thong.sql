-- Lược đồ v7 (ADR-0019 mục 2.4). KHÔNG sửa sau khi phát hành.
--
-- Danh bạ hệ thống: nội dung bản phát là dữ liệu dẫn xuất CHỈ trên máy này (mỗi máy tự tải và kiểm chữ ký). Không phải bảng đồng bộ, không
-- trigger `sync_log`, không vào `.tsubak`: máy giữ bản cũ không đè được máy giữ bản mới. Lựa chọn của người dùng nằm ở `settings` (đồng bộ):
--   danhba.ghim.<mã mục>      '1' ghim, '0' bỏ ghim
--   danhba.giamsat.<mã mục>   liên kết LÚC BẬT giám sát, '' tắt. Chỉ có hiệu lực khi trùng liên kết hiện tại ⇒ liên kết đổi là tắt.
-- Hai khoá này chỉ ghi khi người dùng bấm (hoặc đánh dấu lúc cài gói, hoặc giữ ghim lúc gỡ gói). Chưa có thì suy từ mục gói đang ẩn (view bên dưới).
-- Giám sát tường minh còn phải qua một chốt: mục gói ẩn cùng liên kết bị TẮT sau lần ghi đó (ở máy khác lệch bản phát) thì coi là tắt. Dòng gói chỉ TẮT được, không bao giờ BẬT được.
CREATE TABLE danhba_groups (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL,
  sort_order INTEGER NOT NULL
) STRICT;

CREATE TABLE danhba_systems (
  seq         INTEGER PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  group_id    TEXT,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL,
  description TEXT NOT NULL,
  keywords    TEXT NOT NULL,
  sso         INTEGER NOT NULL CHECK (sso IN (0, 1)),
  sort_order  INTEGER NOT NULL
) STRICT;

CREATE VIRTUAL TABLE danhba_fts USING fts5(
  body, content = '', contentless_delete = 1, tokenize = 'unicode61 remove_diacritics 0', prefix = '1 2 3'
);

-- Mục gói trùng một mục của bản phát: ẩn đi (không xoá) chừng nào mục gói giữ liên kết `url` và mục bản phát còn. `same_url` = liên kết hai
-- bên đang trùng: chỉ khi đó mục bản phát mới thừa hưởng máy chủ phụ và quyền địa chỉ nội bộ mà người dùng đã cho gói với đúng liên kết ấy.
CREATE TABLE danhba_merged (
  system_id TEXT PRIMARY KEY,
  url       TEXT NOT NULL,
  entry_id  TEXT NOT NULL,
  same_url  INTEGER NOT NULL CHECK (same_url IN (0, 1))
) STRICT;
CREATE INDEX danhba_merged_entry ON danhba_merged (entry_id);

-- Tên miền của từng mục mà người dùng máy này đã thấy (lần đầu nhận mục, hoặc lần xác nhận gần nhất). Khác tên miền hiện tại ⇒ dấu báo.
-- Bản phát bỏ mục thì dòng vẫn ở lại: mục quay về với tên miền khác vẫn phải báo.
CREATE TABLE danhba_seen (
  entry_id TEXT PRIMARY KEY,
  host     TEXT NOT NULL
) STRICT;

CREATE VIEW danhba_hidden AS
  SELECT m.system_id, m.entry_id, m.same_url, s.pack_id, s.monitor_hosts, s.pinned, s.monitor, s.hlc
  FROM danhba_merged m
  JOIN systems s ON s.id = m.system_id AND s.deleted = 0 AND s.url = m.url
  JOIN danhba_systems d ON d.id = m.entry_id;

-- Danh bạ người dùng thấy: mục riêng/của gói (trừ mục ẩn) + mục bản phát kèm lựa chọn trên máy. `grant_pack` = gói cho quyền địa chỉ nội bộ.
CREATE VIEW directory_systems AS
  SELECT s.id, s.hlc, s.created_ms, s.updated_ms, s.group_id, s.name, s.url, s.description, s.sso, s.pack_id, s.sort_order,
         s.pinned, s.monitor, s.monitor_hosts, s.seq, s.pack_id AS grant_pack
  FROM systems s
  WHERE s.deleted = 0 AND s.id NOT IN (SELECT system_id FROM danhba_hidden)
  UNION ALL
  SELECT d.id, '', 0, 0, d.group_id, d.name, d.url, d.description, d.sso, '@danhba', d.sort_order,
         coalesce((SELECT t.value = '1' FROM settings t WHERE t.id = 'danhba.ghim.' || d.id AND t.deleted = 0),
                  (SELECT max(h.pinned) FROM danhba_hidden h WHERE h.entry_id = d.id), 0),
         coalesce((SELECT t.value = d.url AND NOT EXISTS (SELECT 1 FROM danhba_hidden h WHERE h.entry_id = d.id AND h.same_url = 1
                                                  AND h.monitor = 0 AND h.hlc > t.hlc)
                   FROM settings t WHERE t.id = 'danhba.giamsat.' || d.id AND t.deleted = 0),
                  (SELECT max(h.monitor) FROM danhba_hidden h WHERE h.entry_id = d.id AND h.same_url = 1), 0),
         coalesce((SELECT h.monitor_hosts FROM danhba_hidden h LEFT JOIN packs p ON p.pack_id = h.pack_id
                   WHERE h.entry_id = d.id AND h.same_url = 1 ORDER BY h.monitor DESC, coalesce(p.private_ok, 0) DESC, h.system_id LIMIT 1), ''),
         d.seq,
         (SELECT h.pack_id FROM danhba_hidden h LEFT JOIN packs p ON p.pack_id = h.pack_id
          WHERE h.entry_id = d.id AND h.same_url = 1 ORDER BY h.monitor DESC, coalesce(p.private_ok, 0) DESC, h.system_id LIMIT 1)
  FROM danhba_systems d;
