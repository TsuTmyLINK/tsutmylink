-- 0002: tài khoản, passkey, lời mời, phiên, thử thách WebAuthn, bộ đếm tần suất, cờ hệ thống, đề nghị chờ duyệt (QT2, ADR-0019 mục 2.3).
-- Không lưu mật khẩu (hệ thống không có mật khẩu). Mã bí mật (phiên, lời mời) chỉ lưu băm SHA-256 dạng hex.

-- Chuỗi kiểm toán: hai dòng không được cùng nối vào một băm trước (ghi đồng thời ⇒ một lô thua và chạy lại).
CREATE UNIQUE INDEX kiem_toan_bam_truoc ON kiem_toan (bam_truoc);

CREATE TABLE tai_khoan (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  ten TEXT NOT NULL,
  -- `chu` chỉ cấp bằng lệnh một lần ghi thẳng CSDL (scripts/tao-chu-dau-tien.mjs), không qua API.
  vai_tro TEXT NOT NULL CHECK (vai_tro IN ('chu', 'quan_tri', 'bien_tap', 'giam_sat')),
  trang_thai TEXT NOT NULL CHECK (trang_thai IN ('cho_kich_hoat', 'hoat_dong', 'khoa')),
  -- Định danh người dùng WebAuthn (16 byte ngẫu nhiên, base64url) - không chứa email.
  webauthn_id TEXT NOT NULL UNIQUE,
  xoa_luc TEXT,
  tao_luc TEXT NOT NULL,
  tao_boi TEXT NOT NULL,
  sua_luc TEXT NOT NULL
) STRICT;

CREATE TABLE passkey (
  id TEXT PRIMARY KEY NOT NULL,
  tai_khoan_id TEXT NOT NULL REFERENCES tai_khoan (id),
  khoa_cong BLOB NOT NULL,
  dem INTEGER NOT NULL,
  ten TEXT NOT NULL,
  transports TEXT NOT NULL,
  tao_luc TEXT NOT NULL,
  dung_luc TEXT,
  thu_hoi_luc TEXT
) STRICT;
CREATE INDEX passkey_tai_khoan ON passkey (tai_khoan_id);

-- Liên kết một lần: kích hoạt tài khoản mới hoặc cấp lại. Hạn 24 giờ, chỉ dùng được khi email Access trùng `email`.
CREATE TABLE loi_moi (
  bam TEXT PRIMARY KEY NOT NULL,
  tai_khoan_id TEXT NOT NULL REFERENCES tai_khoan (id),
  email TEXT NOT NULL,
  loai TEXT NOT NULL CHECK (loai IN ('kich_hoat', 'cap_lai')),
  het_han TEXT NOT NULL,
  dung_luc TEXT,
  huy_luc TEXT,
  tao_luc TEXT NOT NULL,
  tao_boi TEXT NOT NULL
) STRICT;
CREATE INDEX loi_moi_tai_khoan ON loi_moi (tai_khoan_id);

-- Phiên phía máy chủ: nhàn rỗi 30 phút, tuyệt đối 8 giờ. Mã chống CSRF suy từ mã phiên (không lưu), xem worker/phien.ts.
CREATE TABLE phien (
  bam TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL UNIQUE,
  tai_khoan_id TEXT NOT NULL REFERENCES tai_khoan (id),
  -- Passkey đã mở phiên: thu hồi passkey thì thu hồi luôn các phiên này.
  passkey_id TEXT NOT NULL,
  thiet_bi TEXT NOT NULL,
  tao_luc TEXT NOT NULL,
  hoat_dong_luc TEXT NOT NULL,
  het_han_luc TEXT NOT NULL,
  xac_thuc_lai_luc TEXT,
  thu_hoi_luc TEXT
) STRICT;
CREATE INDEX phien_tai_khoan ON phien (tai_khoan_id);

-- Thử thách WebAuthn dùng một lần (xoá khi dùng). `bam_hanh_dong` gắn thử thách với đúng một hành động nhạy (L6).
CREATE TABLE thu_thach (
  id TEXT PRIMARY KEY NOT NULL,
  loai TEXT NOT NULL CHECK (loai IN ('dang_ky', 'dang_nhap', 'xac_thuc_lai')),
  thu_thach TEXT NOT NULL,
  email TEXT NOT NULL,
  tai_khoan_id TEXT,
  loi_moi_bam TEXT,
  phien_id TEXT,
  bam_hanh_dong TEXT,
  het_han TEXT NOT NULL
) STRICT;

-- Bộ đếm cửa sổ cố định cho ba đường nhạy (passkey, liên kết; phát hành ở QT3). `khoa` là băm, không chứa email/IP rõ.
CREATE TABLE dem_tan_suat (
  khoa TEXT NOT NULL,
  cua_so INTEGER NOT NULL,
  dem INTEGER NOT NULL,
  PRIMARY KEY (khoa, cua_so)
) STRICT;

-- Cờ bền của hệ thống. `hai_nguoi` = '1' khi đã từng có hai người phát hành hoạt động (không tự tắt).
CREATE TABLE co_he_thong (
  khoa TEXT PRIMARY KEY NOT NULL,
  gia_tri TEXT NOT NULL,
  sua_luc TEXT NOT NULL
) STRICT;

-- Thao tác làm giảm số người phát hành khi chế độ hai người bật: chờ người phát hành khác duyệt + 24 giờ.
CREATE TABLE de_nghi (
  id TEXT PRIMARY KEY NOT NULL,
  hanh_dong TEXT NOT NULL,
  doi_tuong TEXT NOT NULL,
  noi_dung TEXT NOT NULL,
  ly_do TEXT NOT NULL,
  boi TEXT NOT NULL,
  tao_luc TEXT NOT NULL,
  duyet_boi TEXT,
  duyet_luc TEXT,
  trang_thai TEXT NOT NULL CHECK (trang_thai IN ('cho_duyet', 'da_duyet', 'da_lam', 'huy'))
) STRICT;

-- Rào chắn trong lô D1: `INSERT INTO rao_chan SELECT CASE WHEN <điều kiện> THEN 1 END` vi phạm NOT NULL khi điều kiện sai ⇒ CẢ lô bị huỷ.
-- Dùng để kiểm lại trạng thái đã đọc ngay trong giao dịch ghi (chống kiểm-rồi-dùng). Bảng luôn rỗng sau mỗi lô.
CREATE TABLE rao_chan (ok INTEGER NOT NULL) STRICT;
