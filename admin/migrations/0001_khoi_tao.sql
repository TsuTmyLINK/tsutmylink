-- 0001: nền CSDL quản trị. Lược đồ tài khoản/phiên/passkey (QT2) và danh bạ (QT3) thêm bằng migration đánh số tiếp theo.
-- Không dùng chung CSDL với bất kỳ hệ thống nào khác (ADR-0019 L5).

CREATE TABLE schema_ghi_chu (
  khoa TEXT PRIMARY KEY NOT NULL,
  gia_tri TEXT NOT NULL
) STRICT;

INSERT INTO schema_ghi_chu (khoa, gia_tri) VALUES ('muc_dich', 'tsutmylink-quantri: trang quan tri + Danh ba he thong (ADR-0019)');

-- Nhật ký kiểm toán chỉ-thêm có chuỗi băm (L7): mỗi dòng mang băm của dòng trước. Ghi bằng mã ở QT2; lệnh kiểm chuỗi ở QT2.
-- Không chứa mật khẩu, mã MFA, token. `truoc`/`sau` là JSON đã lọc trường nhạy.
CREATE TABLE kiem_toan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  luc TEXT NOT NULL,
  ai TEXT NOT NULL,
  hanh_dong TEXT NOT NULL,
  doi_tuong TEXT NOT NULL,
  ly_do TEXT,
  truoc TEXT,
  sau TEXT,
  bam_truoc TEXT NOT NULL,
  bam TEXT NOT NULL UNIQUE
) STRICT;

-- Chỉ-thêm: chặn sửa/xoá ở tầng CSDL (kẻ có quyền SQL vẫn xoá được trigger - chuỗi băm là lớp phát hiện).
CREATE TRIGGER kiem_toan_khong_sua BEFORE UPDATE ON kiem_toan BEGIN SELECT RAISE(ABORT, 'kiem_toan chi-them'); END;
CREATE TRIGGER kiem_toan_khong_xoa BEFORE DELETE ON kiem_toan BEGIN SELECT RAISE(ABORT, 'kiem_toan chi-them'); END;
