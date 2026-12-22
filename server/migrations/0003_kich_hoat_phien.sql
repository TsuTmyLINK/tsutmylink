-- 0003 (TT2): kích hoạt thiết bị, thách thức, phiên, bộ đếm cửa sổ dài, neo chuỗi kiểm toán hằng ngày. Mã bí mật (mã kích hoạt, thách thức,
-- phiên) CHỈ lưu băm SHA-256 hex. Không có họ tên, chức vụ hay dữ liệu cá nhân nào ở D1 (ADR-0022 mục 2.2).

-- Băm mã kích hoạt ⇒ đơn vị (để định tuyến tới DO khi app chỉ gửi mã). Bản ghi gốc (tài khoản, số lần sai, đã dùng) nằm trong DO.
CREATE TABLE ma_kich_hoat (
  bam TEXT PRIMARY KEY,
  don_vi TEXT NOT NULL REFERENCES don_vi(id),
  het_han INTEGER NOT NULL
);
CREATE INDEX ma_kich_hoat_het_han ON ma_kich_hoat (het_han);

-- Thách thức đăng nhập: dùng một lần (xoá khi dùng), hạn 60 giây, ràng buộc thiết bị.
CREATE TABLE thach_thuc (
  bam TEXT PRIMARY KEY,
  thiet_bi TEXT NOT NULL,
  het_han INTEGER NOT NULL
);
CREATE INDEX thach_thuc_het_han ON thach_thuc (het_han);

-- Phiên 10 phút, ràng buộc thiết bị. Thu hồi thiết bị/khoá tài khoản ⇒ xoá mọi phiên của thiết bị đó.
CREATE TABLE phien (
  bam TEXT PRIMARY KEY,
  thiet_bi TEXT NOT NULL,
  het_han INTEGER NOT NULL,
  tao_luc INTEGER NOT NULL
);
CREATE INDEX phien_thiet_bi ON phien (thiet_bi);
CREATE INDEX phien_het_han ON phien (het_han);

-- Bộ đếm cửa sổ cố định cho giới hạn dài hơn 60 giây (kích hoạt theo IP 15 phút, thách thức + phiên theo thiết bị 10 phút).
-- `khoa` là băm (không chứa IP rõ).
CREATE TABLE dem_tan_suat (
  khoa TEXT NOT NULL,
  cua_so INTEGER NOT NULL,
  dem INTEGER NOT NULL,
  PRIMARY KEY (khoa, cua_so)
);

-- Neo băm chuỗi kiểm toán mỗi ngày (bản ngoài DO): sửa ngược lịch sử trong DO sẽ lệch neo đã ghi.
CREATE TABLE neo_kiem_toan (
  don_vi TEXT NOT NULL,
  ngay TEXT NOT NULL,
  seq INTEGER NOT NULL,
  bam_chuoi TEXT NOT NULL,
  luc INTEGER NOT NULL,
  PRIMARY KEY (don_vi, ngay)
);
