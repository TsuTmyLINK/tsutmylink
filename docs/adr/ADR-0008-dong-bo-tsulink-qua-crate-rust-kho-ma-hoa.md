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
- `data_dir` của tsulink chỉ còn danh sách thiết bị đã ghép (vân tay + bí danh - D1), `docs/`, `blobs/` (app không dùng);
  từ HD-0020 (mục 6) cả thư mục mã hoá có xác thực bằng khoá kho đồng bộ.
- Cổng egress: đồng bộ là E4 (mạng nội bộ) - khai trong `network-egress.json` khi làm.

## 5. Cài đặt (P7 mục 1, 03/12/2026)

- Ghim `tsulink = { git = "https://github.com/tsumind-org/tsulink", tag = "v0.10.0" }` (commit `8afaf74`); `deny.toml`
  cho phép đúng nguồn git này.
- Lõi lược đồ **v4** (`migrations/0004_sync_log.sql`): `sync_log(seq, tbl, key)` một dòng mỗi bản ghi (7 bảng nội dung +
  `audit_log`), `sync_seq` (mốc cao), `sync_cursors` (riêng thiết bị); `log_id` ở `meta` (128 bit ngẫu nhiên). `seq` do
  **trigger** cấp trong cùng giao dịch ghi - bắt mọi đường ghi (CRUD, nhập lô, gói cấu hình, `apply_*`). `seq` mới =
  `max(mốc cao + 1, giờ hiện tại µs)`: kho giữ `synchronous = NORMAL` (không fsync từng dòng), nếu mất điện làm rơi giao
  dịch cuối thì `seq` cấp sau vẫn lớn hơn mọi `seq` có thể đã gửi đi (giả định giờ máy không lùi qua lần mất điện).
  Thân trigger dùng `DELETE` + `INSERT`, không `INSERT OR REPLACE` (câu ngoài `INSERT OR IGNORE` ghi đè chính sách
  xung đột của thân trigger). Kho cũ được cấp `seq` 1..n theo thứ tự HLC khi nâng cấp.
- Crate `tmylink-link`: `CoreRowStore` (`Arc<Mutex<Store>>`) cài `RowStore`; giá trị JSON phiên bản 1
  (`{"v":1,"created_ms","updated_ms","fields"}`, nhật ký `{"v":1,"device","entity","row_id","action","at_ms"}`, bia mộ
  `None`); `put` = `apply_changes`/`apply_audit` của lõi rồi trả `seq` của bản ghi (lõi bỏ qua nếu bản cục bộ mới hơn -
  bản đó đã mang `seq` mới hơn); lỗi SQLite/khoá ⇒ `Error::Io`, dữ liệu sai/lệch đồng hồ ⇒ `Error::Corrupt`.
  `open_node` mở `Node` với `app = "tmylink"`, `schema_version` = lược đồ lõi (L5: khác lược đồ thì từ chối).
- App KHÔNG dùng `Node::write`/`delete` (mốc nút = vân tay, sai khuôn lõi ⇒ bị từ chối khi gộp): mọi ghi đi qua lõi.
- Test: `tmylink-core/tests/sync_log.rs`, `tmylink-link/tests/row_store.rs` (hợp đồng kho, hai máy sửa đồng thời hội tụ,
  hai `Node` ghép QR + đồng bộ hai chiều qua mạng nội bộ, không `rows.jsonl`).

## 6. Kho đồng bộ mã hoá (HD-0020, 06/12/2026)

- Ghim `tsulink` `v0.12.0` (commit `808c630`). `open_node` dùng `Node::open_with_store_encrypted` (tsulink ADR-0007): danh
  sách thiết bị, `docs/`, `blobs/` trong `data_dir` mã hoá XChaCha20-Poly1305 có xác thực; bản ghi vẫn ở kho SQLCipher
  của app. Không còn `devices.json` rõ (trước đây lộ vân tay + tên máy đã ghép).
- Khoá kho đồng bộ 32 byte: Dart sinh một lần (`link_generate_storage_key`), lưu ở kho bí mật hệ điều hành dưới tên
  `tmylink.link_storage_key.v1` (cùng chỗ khoá CSDL, ADR-0006), đọc lại trước khi dùng; đi qua cầu dưới dạng byte, xoá
  khỏi bộ nhớ ngay sau khi mở `Node`. KHÔNG lưu cạnh dữ liệu.
- Bản cài cũ (thư mục rõ): lần mở đầu bằng khoá tự chuyển sang kho mã hoá, giữ danh sách thiết bị đã ghép (không phải
  ghép lại); tắt giữa chừng thì lần sau làm tiếp (tsulink lo).
- Mã lỗi mới ở cầu: `link.internal` (23, panic đã chặn), `link.storage_key` (24, sai khoá/`vault.json` bị sửa - nhắc ghép
  đôi lại), `link.storage_key_required` (25). Mất khoá kho chỉ mất danh sách thiết bị đã ghép, không mất dữ liệu nghiệp vụ.
- Đường mất khoá (rà độc lập PR #32): kho bí mật mất khoá kho mà `data_dir` đã có `vault.json` ⇒ kho mồ côi, không khoá
  nào mở lại được ⇒ `dropOrphanLinkVault` xoá thư mục trước khi sinh khoá mới (thư mục RÕ của bản cũ, chưa có
  `vault.json`, giữ nguyên để tsulink tự chuyển). Khoá còn mà không khớp (`link.storage_key`/`_required`) ⇒ màn đồng bộ
  có nút **Xoá danh sách thiết bị đã ghép** (hộp xác nhận) gọi `DeviceSync.resetPairings` (xoá `data_dir` + khoá kho,
  giữ danh tính) rồi mở lại. `resetDirectory` (tạo kho mới khi mất khoá CSDL) xoá luôn `data_dir` + khoá kho.
- Giới hạn chấp nhận (như khoá CSDL, ADR-0006): bản sao khoá qua cầu FRB và chuỗi base64 trong heap Dart không xoá được
  tức thì; phía Rust bọc `Zeroizing`, phía Dart xoá `Uint8List` sau khi mở `Node`.
- `file_path` luôn rỗng ở kho mã hoá - app không dùng tệp của tsulink. Quyền theo thiết bị (`set_device_access`) chưa
  dùng: mọi máy đã ghép là đọc/ghi như trước.
- Chưa làm (HD-0038): khi tsulink `0.13.0` phát hành, cài đè `RowStore::put_many` ở `CoreRowStore` (một giao dịch
  SQLCipher mỗi lô).
- Test: `tmylink-link/tests/row_store.rs` (ghép đôi bằng `Node` rõ kiểu cũ rồi mở lại bằng khoá ⇒ danh sách thiết bị
  chuyển sang, đồng bộ được, không tệp nào còn vân tay/tên máy rõ; sai khoá ⇒ 24; mở không khoá ⇒ 25), test cầu
  `link_api.rs`, `rust_bridge_test.dart`, `device_sync_test.dart` (kho mồ côi/kho rõ cũ, nút xoá có xác nhận).
