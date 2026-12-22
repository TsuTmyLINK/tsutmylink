-- 0006: gắn tài khoản trang quản trị vai trò `quan_tri` với tài khoản `quan_tri` của MỘT đơn vị (TT2 mốc B, ADR-0022, phiếu BG-0024).
-- Bước chỉ THÊM (Worker cũ không đọc bảng này). Việc gỡ bảng passkey/lời mời/phiên/thử thách ghi ở 0005 dời sang 0007.
-- Một tài khoản trang gắn được nhiều đơn vị (mỗi đơn vị một dòng); một tài khoản đơn vị chỉ gắn với MỘT tài khoản trang (nhật ký của đơn vị
-- ghi theo tài khoản đơn vị: hai người dùng chung một tài khoản đơn vị thì nhật ký không còn phân biệt được ai làm).
-- `chu` không cần dòng gắn (thao tác với tư cách hệ thống). Gắn/gỡ chỉ `chu`, qua đường nhạy, có kiểm toán.
CREATE TABLE gan_don_vi (
  tai_khoan TEXT NOT NULL REFERENCES tai_khoan (id),
  don_vi TEXT NOT NULL,
  tai_khoan_don_vi TEXT NOT NULL,
  tao_luc TEXT NOT NULL,
  tao_boi TEXT NOT NULL,
  PRIMARY KEY (tai_khoan, don_vi),
  UNIQUE (don_vi, tai_khoan_don_vi)
);
