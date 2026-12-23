-- TT5 mốc B: bản đệm nhận thêm loại `nhac` và `don_doc`. Bản trước bỏ qua im lặng hai loại này nhưng vẫn dời con trỏ, nên
-- bản ghi đã tới trước khi nâng cấp không bao giờ về lại. Bỏ con trỏ ⇒ lần đồng bộ kế tải ảnh chụp đầy đủ (bản ghi cũ GIỮ
-- tới khi ảnh mới thay trọn, giống `BanDem::can_tai_lai`). Hàng đợi lệnh không đổi.
DELETE FROM meta WHERE khoa IN ('con_tro', 'anh_seq', 'anh_tiep');
DELETE FROM anh_tam;
