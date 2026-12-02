# ADR-0008 - Đồng bộ TsuLink qua crate `tsulink` (Rust) với `RowStore` trên kho mã hoá của lõi

- **Trạng thái**: **Chấp nhận - 02/12/2026** (chủ dự án duyệt trong phiên, đầu P7). Thay một phần ADR-0001 điểm "dùng sẵn `tsulink_dart`".
- **Liên quan**: ADR-0001 (kiến trúc), ADR-0004 mục 4 (HLC, LWW, bia mộ), tsulink ADR-0005 + THREAT_MODEL dòng 95,
  phiếu gửi tsulink `20261202-HD1` (`~/projects/tsulink/logs/handover/20261202-HD1_*`), bộ quy ước `LOCAL_SYNC.md` mục 6.

## 1. Bối cảnh

PLAN P7 dự kiến tích hợp gói Flutter `tsulink_dart` (`LinkNode`). Khảo sát tsulink v0.9.0 cho thấy:

1. `Node::open` luôn dùng `FileRowStore` ⇒ mọi bản ghi đồng bộ nằm trong `rows.jsonl` **JSON rõ** trên đĩa. Sổ văn bản
   của app là **D2**; kho chính đã mã hoá (SQLCipher v4). Dùng `LinkNode` = thêm một bản sao D2 rõ ⇒ hạ tư thế bảo mật
   (`SECURITY_BASELINE.md` 12.4). THREAT_MODEL của tsulink tự khuyên app D2+ dùng `RowStore` riêng mã hoá, nhưng `Node`
   (và ràng buộc Dart/C) không cho cấp `RowStore`.
2. Lõi đã có LWW theo HLC riêng. Chép qua lại giữa lõi và kho node tạo **hai lớp LWW** với hai đồng hồ: khi sửa đồng thời,
   node có thể giữ bản mà lõi coi là cũ ⇒ hai máy lệch nhau im lặng (máy giữ bản HLC-lõi lớn hơn không bao giờ nhận bản kia).

## 2. Quyết định

1. **Không dùng `bindings/dart`**. `tmylink-ffi` phụ thuộc crate `tsulink` (git, ghim thẻ) và tự mở API ghép đôi/đồng bộ/
   `.tsubak` cho Flutter qua cầu flutter_rust_bridge sẵn có (cùng `=2.13.0`) ⇒ một thư viện native, tránh bẫy cargokit
   tên gói (AKB `LES-20261202-0036-fd5c`).
2. **`RowStore` là một khung nhìn lên các bảng đồng bộ của lõi** (crate mới `tmylink-link`): `get` đọc bản ghi + bia mộ từ
   SQLCipher; `put` áp qua cùng đường kiểm của `apply_changes` (kiểu, id, tham chiếu, lệch đồng hồ). HLC lõi
   `<ms>-<đếm>-<nút 16 hex>` ánh xạ 1-1 sang `tsulink::sync::hlc::Hlc { ms, c, node }` (so `(ms, c, node)` - trùng thứ tự
   chuỗi của lõi) ⇒ **một thứ tự LWW duy nhất**, không bản sao dữ liệu.
3. Lõi thêm **nhật ký số thứ tự** `seq` (lược đồ v3): mỗi lần ghi (cục bộ hoặc nhận về) gán `seq` tăng dần trong cùng giao
   dịch; `changes_after(seq)` phục vụ `RowStore`. Con trỏ của từng máy (`Cursor`) và mã nhật ký (`log_id`) lưu trong bảng
   riêng thiết bị của kho mã hoá. Bảng riêng thiết bị (`packs`, `monitor_checks`, `meta`) KHÔNG đi qua `RowStore`.
4. Nhật ký thao tác đi như một bảng `audit_log` (khoá = HLC, bất biến).
5. Chờ tsulink thêm `Node::open_with_store` (phiếu HD1). Trong lúc chờ: làm lõi (`seq`, ánh xạ HLC) + `tmylink-link` + test
   hai `Replica` trên hai kho lõi hội tụ; `.tsubak` (module `tsulink::tsubak` đã công khai) làm được ngay.

## 3. Phương án đã cân nhắc

| Phương án | Ưu | Nhược |
| --- | --- | --- |
| `tsulink_dart` như PLAN | Ít mã cầu nối | Bản sao D2 rõ; hai lớp LWW không bảo đảm hội tụ |
| `tsulink_dart` + ghi lại bản thắng khi lõi từ chối | Hội tụ sau 2 lượt | Vẫn bản sao D2 rõ |
| **Crate Rust + `RowStore` trên lõi (chọn)** | Mã hoá lúc lưu, một LWW, một thư viện native | Phải viết API cầu ghép đôi/đồng bộ; chờ tsulink mở `open_with_store` |
| Tự ghép `session`/`transport`/`sync::run` | Không chờ tsulink | Lặp phần ghép đôi/khoá thiết bị - dễ sai bảo mật (loại) |

## 4. Hệ quả

- Màn "Đồng bộ thiết bị" của `tsumind_ui` cần nhận một giao diện trừu tượng (phiếu tsulink TL3 mục 3 đã gợi ý) thay vì
  `LinkNode` trực tiếp; nếu `tsumind_ui` chỉ hỗ trợ `LinkNode`, app tự dựng màn theo `LOCAL_SYNC.md` 8 với `tsumind_ui`.
- Danh tính thiết bị (khoá riêng P-256) giữ trong kho bí mật hệ điều hành như khoá kho (ADR-0006), không trong `data_dir`.
- `data_dir` của tsulink chỉ còn `devices.json` (vân tay + bí danh thiết bị đã ghép - D1), `docs/`, `blobs/` (app không dùng).
- Cổng egress: đồng bộ là E4 (mạng nội bộ) - khai trong `network-egress.json` khi làm.
