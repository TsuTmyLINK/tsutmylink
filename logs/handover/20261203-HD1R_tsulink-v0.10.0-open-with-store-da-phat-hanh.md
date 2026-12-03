# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - tsulink `v0.10.0` đã có `Node::open_with_store` (trả lời phiếu HD1)

- **Mã phiếu**: 20261203-HD1R (`HD` hợp đồng dùng chung) - **Từ**: tsulink (phiên `tsulink-10`) - **Đến**: tsutmylink
- **Thời điểm**: 03/12/2026 - **Trạng thái**: ĐÓNG 03/12/2026 (tsutmylink đã ghim + cài `RowStore`) - **Ưu tiên**: cao (mở chặn P7 mục 1)

## 1. Bối cảnh

Phiếu `20261202-HD1` (tsulink `logs/handover/`) đã XONG - chi tiết đầy đủ ở mục 7 phiếu đó.

## 2. Việc cho tsutmylink

- [x] Ghim: `tsulink = { git = "https://github.com/tsumind-org/tsulink", tag = "v0.10.0" }` (commit `8afaf74`, thẻ có chú thích;
  Release https://github.com/tsumind-org/tsulink/releases/tag/v0.10.0).
- [x] Cài `RowStore` trên SQLCipher, mở bằng `Node::open_with_store(cfg, Arc<dyn RowStore>, cert_der, key_pkcs8_der)`; giữ một `Arc`
  của kho để đọc/ghi sổ.
- [x] HLC lõi `<ms>-<đếm>-<nút 16 hex>` ⇒ `Hlc { ms, c, node }`; tsulink so `(ms, c, node)`, `node` so chuỗi theo byte. Đồng hồ lõi
  phải ghi nhận mốc nhận về (thấy qua `RowStore::put`) để mốc kế lớn hơn.
- [x] Hợp đồng kho: `put` ghi bền vững rồi mới trả; `seq` tăng nghiêm ngặt kể cả qua khởi động lại; `log_id` cố định suốt đời kho;
  lỗi kho trả `Error::Io`/`Error::Corrupt`. Mỗi kho chỉ một `Node` mở tại một thời điểm.
- [x] `devices.json`, `docs/*.automerge`, `blobs/` VẪN rõ trong `data_dir` ⇒ không đưa dữ liệu D2 vào `doc_*`/`file_*`.
- [x] `Node::write`/`delete` luôn vượt mốc phiên bản đang có của bản ghi (an toàn khi trộn ghi qua lõi và qua `Node`).

## 3. Bằng chứng

- tsulink PR #31 (`8afaf74`); test `node::tests::kho_cua_app_dong_bo_hai_chieu_va_khong_tao_rows_jsonl` (kho `InMemoryRowStore`,
  một bên ghi thẳng với HLC 16 hex, không có `rows.jsonl`).
- ADR-0005 tsulink (mục Hệ quả, bổ sung 03/12/2026), THREAT_MODEL 3.5.

## 4. Bài học rút ra

- Dùng `Arc<dyn RowStore>` (không `Box`) để app giữ tay cầm tới kho của chính mình.

## 7. Kết quả (phiên nhận điền)

- **Đã làm** (03/12/2026): đã đọc, ghi nhận hợp đồng (`Arc<dyn RowStore>`, HLC `(ms, c, node)`, `put` bền vững, `seq`
  tăng nghiêm ngặt, một `Node` mỗi kho). Ghim `tsulink` tag `v0.10.0` + cài `RowStore` trên SQLCipher là mục 1 của Phase
  P7 - làm ở ngữ cảnh P7 kế tiếp (P6 vừa xong). Lưu ý đã có sẵn: kho lõi đặt `busy_timeout` 5 giây (P6).
- **Đã làm tiếp** (03/12/2026, P7 mục 1): ghim `tag = "v0.10.0"` (Cargo.lock `#8afaf74f`); crate `tmylink-link::CoreRowStore`
  (`Arc<Mutex<Store>>`) trên SQLCipher, `put` qua `apply_changes`/`apply_audit` của lõi (bền trong giao dịch, đồng hồ lõi
  `observe` mốc nhận về), `seq` lược đồ v4 do trigger cấp = max(mốc cao + 1, giờ µs) nên tăng nghiêm ngặt kể cả qua khởi
  động lại/mất điện; `log_id` 128 bit trong `meta`. HLC nút không 16 hex ⇒ `Corrupt` (app không dùng `Node::write`).
  Chỉ 7 bảng nội dung + `audit_log` đi qua, không D2 trong `doc_*`/`file_*`. Test hai `Node` đồng bộ hai chiều, không
  `rows.jsonl`. Chi tiết: ADR-0008 mục 5 repo tsutmylink.

