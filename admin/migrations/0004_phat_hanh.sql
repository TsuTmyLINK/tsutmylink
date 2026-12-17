-- 0004: phát hành + khôi phục Danh bạ, luật hai người, đóng băng (QT3 PR3b, ADR-0019 mục 2.3-2.4).
-- `yeu_cau_phat` là bản ghi duyệt mà Worker ký đối chiếu: Worker ký chỉ nhận MÃ yêu cầu, tự đọc mọi thứ khác từ D1 (không tin bên gọi).
--   cho_duyet: khôi phục cần người phát hành thứ hai.
--   san_sang : đã đủ điều kiện, chờ Worker ký nhận (hết hạn sau 5 phút).
--   dang_ky  : Worker ký đã nhận (một lần duy nhất, chuyển trạng thái bằng một câu UPDATE có điều kiện).
--   da_dung / huy: kết thúc.
-- `bam`: phát hành = SHA-256 của nội dung nháp người bấm đã xem; khôi phục = băm nội dung của bản gốc (`so_goc`).
CREATE TABLE yeu_cau_phat (
  id TEXT PRIMARY KEY NOT NULL,
  loai TEXT NOT NULL CHECK (loai IN ('phat_hanh', 'khoi_phuc')),
  bam TEXT NOT NULL,
  so_goc INTEGER,
  phat_boi TEXT NOT NULL REFERENCES tai_khoan (id),
  duyet_boi TEXT REFERENCES tai_khoan (id),
  tu_duyet INTEGER NOT NULL CHECK (tu_duyet IN (0, 1)),
  ly_do TEXT NOT NULL,
  tao_luc TEXT NOT NULL,
  san_luc TEXT,
  trang_thai TEXT NOT NULL CHECK (trang_thai IN ('cho_duyet', 'san_sang', 'dang_ky', 'da_dung', 'huy')),
  ket_qua TEXT,
  CHECK ((loai = 'khoi_phuc') = (so_goc IS NOT NULL)),
  CHECK (duyet_boi IS NULL OR duyet_boi <> phat_boi)
) STRICT;
CREATE INDEX yeu_cau_phat_san ON yeu_cau_phat (loai, san_luc);

-- Sổ bản phát (bảng có từ 0003): thêm nguồn khôi phục, cờ tự duyệt, mã yêu cầu. `bam` = băm nội dung {nhom, muc} (không gồm số/lúc phát)
-- để khôi phục đối chiếu được nội dung đọc lại từ R2.
ALTER TABLE ban_phat ADD COLUMN so_goc INTEGER;
ALTER TABLE ban_phat ADD COLUMN tu_duyet INTEGER NOT NULL DEFAULT 0 CHECK (tu_duyet IN (0, 1));
-- Người đã sửa nháp được phát (mảng JSON id): bản bị rút bằng khôi phục ⇒ nạp lại vào `dm_nguoi_sua`, họ không tự phát lại được.
ALTER TABLE ban_phat ADD COLUMN nguoi_sua TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(nguoi_sua));
-- Bản hỏng (bị rút bằng khôi phục, hoặc người phát hành đánh dấu): khôi phục về nó LUÔN cần hai người.
ALTER TABLE ban_phat ADD COLUMN hong INTEGER NOT NULL DEFAULT 0 CHECK (hong IN (0, 1));
ALTER TABLE ban_phat ADD COLUMN yeu_cau_id TEXT REFERENCES yeu_cau_phat (id);
CREATE UNIQUE INDEX ban_phat_yeu_cau ON ban_phat (yeu_cau_id);
-- Worker ký đối chiếu dòng kiểm toán của yêu cầu.
CREATE INDEX kiem_toan_doi_tuong ON kiem_toan (doi_tuong);

-- Cờ hệ thống mới (bảng `co_he_thong` có từ 0002):
--   `dong_bang` = '1': đóng băng khẩn cấp, chặn phát hành nội dung mới (vẫn khôi phục được). Gỡ cần người phát hành khác.
--   `nhap_chua_duyet` = '1': nháp vừa nhập bằng lệnh `nhap-tu-goi.mjs` (người chạy lệnh là chủ dự án qua quyền Cloudflare, ứng với tài
--     khoản vai trò `chu`) ⇒ khi luật hai người có hiệu lực, tài khoản `chu` không tự phát hành bản đầu. Xoá khi phát hành thành công.
