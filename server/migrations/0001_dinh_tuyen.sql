-- D1 của API đơn vị (ADR-0022 mục 2.2): CHỈ bảng định tuyến nhỏ. Dữ liệu văn bản nằm trong Durable Object của từng đơn vị.
-- `do_ten`: tên Durable Object đang giữ dữ liệu của đơn vị. Khôi phục từ bản sao lưu = nạp vào DO mới rồi đổi `do_ten` (không ghi đè DO cũ).
CREATE TABLE don_vi (
  id TEXT PRIMARY KEY,
  ten TEXT NOT NULL,
  do_ten TEXT NOT NULL UNIQUE,
  thu INTEGER NOT NULL DEFAULT 0 CHECK (thu IN (0, 1)),
  tao_luc INTEGER NOT NULL
);

-- Thiết bị ⇒ đơn vị + tài khoản (mã mờ, để giới hạn tần suất theo tài khoản trước khi chạm DO; kích hoạt ở TT2 ghi bảng này).
-- `thu_hoi` = 1 ⇒ từ chối trước khi chạm DO. Không có họ tên, chức vụ hay dữ liệu cá nhân nào ở D1.
CREATE TABLE thiet_bi (
  id TEXT PRIMARY KEY,
  don_vi TEXT NOT NULL REFERENCES don_vi(id),
  tai_khoan TEXT NOT NULL,
  thu_hoi INTEGER NOT NULL DEFAULT 0 CHECK (thu_hoi IN (0, 1)),
  tao_luc INTEGER NOT NULL
);
CREATE INDEX thiet_bi_don_vi ON thiet_bi(don_vi);

-- Nhật ký các lượt sao lưu hằng ngày (không chứa dữ liệu, chỉ siêu dữ liệu để cảnh báo khi lượt sao lưu hỏng).
CREATE TABLE sao_luu (
  don_vi TEXT NOT NULL,
  ngay TEXT NOT NULL,
  khoa_r2 TEXT,
  seq INTEGER,
  bam TEXT,
  ket_qua TEXT NOT NULL,
  luc INTEGER NOT NULL,
  PRIMARY KEY (don_vi, ngay)
);
