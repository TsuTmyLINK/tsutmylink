-- Khôi phục đơn vị lớn chia nhiều ngày (ADR-0026): bản sao lưu này nạp vào Durable Object nào, giữ tới khi chuyển đơn vị xong.
CREATE TABLE nap_do (
  don_vi TEXT NOT NULL,
  bam TEXT NOT NULL,
  do_ten TEXT NOT NULL,
  luc INTEGER NOT NULL,
  PRIMARY KEY (don_vi, bam)
);
