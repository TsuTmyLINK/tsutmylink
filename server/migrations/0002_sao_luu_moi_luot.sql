-- Mỗi lượt sao lưu một dòng (khoá chính don_vi + luc): lượt lỗi chạy tay không ghi đè lượt đạt cùng ngày; khôi phục tra băm
-- của lượt ĐẠT để kiểm nguồn gốc bản nạp (T63).
CREATE TABLE sao_luu_moi (
  don_vi TEXT NOT NULL,
  ngay TEXT NOT NULL,
  khoa_r2 TEXT,
  seq INTEGER,
  bam TEXT,
  ket_qua TEXT NOT NULL,
  luc INTEGER NOT NULL,
  PRIMARY KEY (don_vi, luc)
);
INSERT INTO sao_luu_moi (don_vi, ngay, khoa_r2, seq, bam, ket_qua, luc) SELECT don_vi, ngay, khoa_r2, seq, bam, ket_qua, luc FROM sao_luu;
DROP TABLE sao_luu;
ALTER TABLE sao_luu_moi RENAME TO sao_luu;
CREATE INDEX sao_luu_bam ON sao_luu (don_vi, bam);
