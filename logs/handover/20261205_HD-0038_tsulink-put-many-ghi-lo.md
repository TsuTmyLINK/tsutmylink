# PHIẾU HD-0038 - tsulink bản kế (0.13.0): `RowStore::put_many` ghi bản ghi theo lô

- **Mã phiếu**: HD-0038 (`HD` hợp đồng dùng chung) - **Từ**: tsulink (Phase N4, phiếu DP-0007) - **Đến**: tsutmylink
- **Thời điểm**: 05/12/2026 - **Trạng thái**: HOÀN THÀNH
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

- [x] Khi nâng ghim tsulink lên bản có `put_many`: cài đè `put_many` ở `CoreRowStore` (`crates/tmylink-link/src/lib.rs`), ghi
      cả lô trong MỘT giao dịch SQLCipher. Hợp đồng (doc của `RowStore::put_many`):
  - Kết quả phải giống gọi `put` lần lượt theo đúng thứ tự: cấp `seq` tăng dần từng bản ghi và trả về đủ `seq` theo thứ tự lô.
    Cùng một `(bảng, khoá)` có thể xuất hiện hai lần trong lô; bản sau đè bản trước.
  - Phải bền vững TRƯỚC khi trả về (commit xong).
  - Lỗi ⇒ không bản nào của lô được ghi nhận (rollback cả giao dịch). tsulink không tiến con trỏ và sẽ nhận lại cả lô, nên
    ghi lại phiên bản đã có là vô hại.
  - Bảng `AUDIT_TABLE` và bảng thực thể đi chung một lô: tách theo bảng ở trong giao dịch, nhưng `seq` vẫn phải theo thứ tự lô.
- [x] Test: lô có khoá trùng, lô lỗi giữa chừng (không bản nào được ghi), `seq` trả về khớp `changes_after`.
- [x] Ghi chú khác của bản kế, tsutmylink chỉ cần biết:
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

- **Đã làm**: ghim tsulink `v0.13.1` (cả `fuzz/Cargo.lock`). Lõi thêm `Store::apply_log_batch(&[LogRow]) -> Vec<u64>`: kiểm cả lô
  (nhật ký, nội dung, lệch đồng hồ) TRƯỚC khi mở giao dịch, rồi ghi từng mục đúng thứ tự lô trong MỘT giao dịch và đọc `seq` của mục
  ngay sau khi ghi (trigger `sync_log` cấp `seq` theo thứ tự ghi) ⇒ khoá trùng: mục sau đè mục trước, nhận `seq` mới hơn; mục bị bỏ qua
  (bản cục bộ mới hơn) mang `seq` hiện có - như `put` lần lượt. `CoreRowStore::put_many` đổi cả lô sang khuôn lõi trước khi khoá kho
  (một bản sai ⇒ không ghi gì), `put` = `put_many` một phần tử.
- **Test** (`crates/tmylink-link/tests/row_store.rs`): `put_many_ghi_ca_lo_dung_thu_tu_va_khoa_trung` (lô xen bảng nội dung + `audit_log`,
  khoá trùng, `seq` khớp `changes_after`, so với `put` lần lượt, ghi lại cả lô vô hại, lô rỗng), `put_many_loi_giua_lo_khong_ghi_gi` (bảng
  lạ, nội dung sai, lệch đồng hồ ở giữa lô ⇒ không bản nào ghi), `merge_many_dong_bo_qua_put_many`. Cả workspace: test + clippy `-D warnings`
  ĐẠT. Future của tsulink 0.13 ~20 KB ⇒ bọc `Box::pin` ở FFI (lint `large_futures`).
- **Chuỗi cung ứng**: `aws-lc-rs` thay `ring` ⇒ `cargo vet` tin `rust-lang-owner` cho `cmake`/`jobserver` (như Mozilla/ISRG/Bytecode
  Alliance), miễn trừ có ghi chú `aws-lc-rs`, `aws-lc-sys`, `dunce`, `fs_extra`.
- **Ngày**: 09/12/2026

