# PHIẾU HD-0038 - tsulink bản kế (0.13.0): `RowStore::put_many` ghi bản ghi theo lô

- **Mã phiếu**: HD-0038 (`HD` hợp đồng dùng chung) - **Từ**: tsulink (Phase N4, phiếu DP-0007) - **Đến**: tsutmylink
- **Thời điểm**: 05/12/2026 - **Trạng thái**: MỞ
- **Ưu tiên / hạn**: trung bình - làm khi nâng ghim lên bản tsulink có `put_many` (0.13.0, chưa phát hành; nhánh
  `perf/n4-do-hieu-nang`)
- **AKB**: không

## 1. Bối cảnh

Số đo N4 của tsulink (`bench/KET_QUA.md`): khi máy nhận gộp bản ghi từng cái một, mỗi bản ghi một lần `RowStore::put` có
`fsync`/commit, đồng bộ chỉ đạt khoảng 20-70 bản ghi/giây. Trên ổ chậm, 20 000 bản ghi còn làm hỏng cả lượt đồng bộ
(`BrokenPipe`: máy nghe chờ quá `MSG_TIMEOUT` 60 giây trong lúc máy gọi đang ghi một lô 512 bản ghi).

Bản kế thêm `RowStore::put_many(&self, rows: Vec<Row>) -> Result<Vec<u64>, Error>`, và `Replica::merge_many` gọi nó MỘT
lần cho mỗi lô nhận về. Cài đặt mặc định gọi `put` lần lượt, nên `CoreRowStore` vẫn biên dịch và chạy đúng mà không sửa gì,
nhưng không nhanh hơn. Kho trên đĩa của tsulink ghi cả lô rồi mới `fsync` một lần: đồng bộ tăng từ 20 lên 3 727 bản ghi/giây.

## 2. Việc cho tsutmylink

- [ ] Khi nâng ghim tsulink lên bản có `put_many`: cài đè `put_many` ở `CoreRowStore` (`crates/tmylink-link/src/lib.rs`), ghi
      cả lô trong MỘT giao dịch SQLCipher. Hợp đồng (doc của `RowStore::put_many`):
  - Kết quả phải giống gọi `put` lần lượt theo đúng thứ tự: cấp `seq` tăng dần từng bản ghi và trả về đủ `seq` theo thứ tự lô.
    Cùng một `(bảng, khoá)` có thể xuất hiện hai lần trong lô; bản sau đè bản trước.
  - Phải bền vững TRƯỚC khi trả về (commit xong).
  - Lỗi ⇒ không bản nào của lô được ghi nhận (rollback cả giao dịch). tsulink không tiến con trỏ và sẽ nhận lại cả lô, nên
    ghi lại phiên bản đã có là vô hại.
  - Bảng `AUDIT_TABLE` và bảng thực thể đi chung một lô: tách theo bảng ở trong giao dịch, nhưng `seq` vẫn phải theo thứ tự lô.
- [ ] Test: lô có khoá trùng, lô lỗi giữa chừng (không bản nào được ghi), `seq` trả về khớp `changes_after`.
- [ ] Ghi chú khác của bản kế, tsutmylink chỉ cần biết:
  - `Replica::write`/`Node::write` từ chối nội dung lồng quá 123 tầng mảng/đối tượng (`Error::InvalidInput`, mã 21). Trước đây
    nội dung như vậy ghi được nhưng máy kia không đọc được khung đồng bộ.
  - `serde_json` bật `float_roundtrip` (tính năng hợp nhất trong cây phụ thuộc): số thực đọc lại đúng từng bit.

## 3. Bằng chứng

- tsulink nhánh `perf/n4-do-hieu-nang`: commit `952e8df` (mốc 1: `put_many` + `merge_many`), `bench/KET_QUA.md` mốc 1,
  `CHANGELOG.md` mục "Hiệu năng". Cài đặt mẫu: `FileRowStore::put_many` trong `crates/tsulink/src/store.rs`.

## 4. Bài học rút ra

- Hàm mặc định trong trait giữ được tương thích cho kho bên ngoài, nhưng tốc độ chỉ có khi kho cài đè. Vì vậy mọi thay đổi
  như thế cần một phiếu gửi tới từng app tự cấp kho.

## 7. Kết quả (phiên nhận điền)

-
