-- 0003: nháp Danh bạ hệ thống + sổ bản phát (QT3, ADR-0019 mục 2.4).
-- Cố ý KHÔNG có cột giám sát, máy chủ giám sát hay dải IP riêng: bản phát chỉ là dữ liệu hiển thị (mục 2.4 điểm 5).
-- `khoa` là khoá ổn định app dùng để ghép mục qua các bản phát: không đổi, không tái dùng (dòng xoá mềm vẫn giữ khoá).
-- `phien_ban` tăng mỗi lần sửa dòng: bên gọi gửi lại số đã đọc, lệch ⇒ 409 (không ghi đè sửa của người khác).

CREATE TABLE dm_nhom (
  id TEXT PRIMARY KEY NOT NULL,
  khoa TEXT NOT NULL UNIQUE,
  ten TEXT NOT NULL,
  bieu_tuong TEXT NOT NULL,
  thu_tu INTEGER NOT NULL,
  phien_ban INTEGER NOT NULL DEFAULT 1,
  xoa_luc TEXT,
  sua_luc TEXT NOT NULL
) STRICT;

CREATE TABLE dm_muc (
  id TEXT PRIMARY KEY NOT NULL,
  khoa TEXT NOT NULL UNIQUE,
  nhom_id TEXT REFERENCES dm_nhom (id),
  ten TEXT NOT NULL,
  mo_ta TEXT NOT NULL,
  url TEXT NOT NULL,
  -- Mảng JSON các từ khoá tìm.
  tu_khoa TEXT NOT NULL CHECK (json_valid(tu_khoa)),
  sso INTEGER NOT NULL CHECK (sso IN (0, 1)),
  an INTEGER NOT NULL CHECK (an IN (0, 1)),
  thu_tu INTEGER NOT NULL,
  phien_ban INTEGER NOT NULL DEFAULT 1,
  xoa_luc TEXT,
  sua_luc TEXT NOT NULL
) STRICT;
CREATE INDEX dm_muc_nhom ON dm_muc (nhom_id);

-- Ai đã sửa nháp kể từ bản phát trước (luật hai người: người trong bảng này không tự phát hành được). Ghi cùng lô với mọi lượt sửa.
CREATE TABLE dm_nguoi_sua (
  tai_khoan_id TEXT PRIMARY KEY NOT NULL REFERENCES tai_khoan (id),
  sua_luc TEXT NOT NULL
) STRICT;

-- Sổ bản phát: `so` do Worker ký cấp; khoá chính giữ chỗ, hai lượt không lấy trùng số.
CREATE TABLE ban_phat (
  so INTEGER PRIMARY KEY NOT NULL CHECK (so > 0),
  loai TEXT NOT NULL CHECK (loai IN ('phat_hanh', 'khoi_phuc')),
  bam TEXT NOT NULL,
  trang_thai TEXT NOT NULL CHECK (trang_thai IN ('giu_cho', 'da_phat', 'huy')),
  phat_boi TEXT NOT NULL REFERENCES tai_khoan (id),
  duyet_boi TEXT REFERENCES tai_khoan (id),
  ly_do TEXT NOT NULL,
  phat_luc TEXT NOT NULL
) STRICT;
