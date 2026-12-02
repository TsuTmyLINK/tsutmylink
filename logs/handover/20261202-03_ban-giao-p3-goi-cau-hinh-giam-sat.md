# Phiếu bàn giao 20261202-03 - P3 gói cấu hình đơn vị + giám sát truy cập (lõi)

- **Từ**: agent-tsutmylink (phiên P3, Opus) · **Tới**: phiên kế (P1 nếu đã có quyền Admin, ngược lại P4)
- **Ngày**: 02/12/2026 · **Nhánh máy**: `phase-p3/goi-giam-sat` (tách từ `phase-p2/loi-rust`, CHƯA push - chưa có quyền ghi)

## 1. Đã làm

- Kiểm quyền đầu phiên (~14 giờ): chỉ `pull`, không lời mời ⇒ làm P3. **Kiểm lại 15:40: có lời mời id `347940010` từ
  `Tmy156`, quyền `write` (không phải Admin)** - KHÔNG chấp nhận (prompt chỉ uỷ quyền Admin; P1 cần Admin). Xem STATE O1.
- `tmylink-core::pack`: `.tmypack` v1 - phong bì JSON 6 trường, payload JSON chuẩn hoá base64url, Ed25519 `verify_strict`
  + tách miền `tmypack/v1/Ed25519\n`, chặn khoá yếu, kiểm 1 MiB trước khi phân tích, nội dung chỉ phân tích sau chữ ký,
  trường lạ/trùng ⇒ từ chối, chuỗi NFC không ký tự điều khiển; vân tay 128 bit; PEM PKCS#8; mã lỗi `pack.*`.
- `tmylink-core::pack_store`: `check_pack` / `install_pack(pack, confirm_fingerprint)` / `remove_pack` / `installed_packs`;
  ghim `signers` theo gói (TOFU có xác nhận vân tay bắt buộc), chống nhảy lùi + equivocation, hạn <= 400 ngày (dung sai
  24 giờ), mã bản ghi UUIDv8 tất định (2 thiết bị không sinh bản trùng khi đồng bộ), giữ ghim/giám sát/ghi chú của người
  dùng, mục đã ẩn không hiện lại khi cập nhật.
- `tmylink-core::monitor`: `monitor_due` (5 phút + rải 0-60 giây), `record_check` (7 ngày, <= 2.100 lượt/hệ thống),
  `monitor_history/latest/last`, `clear_monitor_history`; `Monitor` (tính năng Cargo `monitor`, mặc định bật):
  reqwest 0.13 + rustls ring + kho gốc hệ điều hành, HEAD → GET khi 405/501, không cookie, chuyển hướng <= 5 chỉ `https`
  + máy chủ khai báo, chặn loopback/link-local/multicast ở IP thẳng lẫn DNS, giới hạn 5 phút/hệ thống trong client,
  ngày hết hạn chứng thư; `check_all` 4 lượt đồng thời.
- Lược đồ v2 `0002_packs_monitor.sql`: `systems.monitor_hosts` (đồng bộ, `System.monitor_hosts` kiểm tên máy chủ),
  `packs` + `monitor_checks` (riêng thiết bị).
- `crates/tmylink-cli`: `pack keygen|pubkey|sign|verify|inspect` (khoá 600, không ghi đè, `--key -` đọc stdin cho `age -d`).
- `packs/an-giang-nui-cam.{json,tmypack}` + `packs/README.md`: 10 hệ thống, 5 nhóm, KHÔNG trang tính/Zalo (test khẳng
  định). Khoá mẫu `~/.config/tsumind/tmylink-goi-mau-ed25519.pem` (600), vân tay `4BB6-77B9-8F22-5F27-F832-4069-D609-9DCC`.
- `fuzz/` (ngoài workspace): `pack_read`, `pack_payload` (+ `fuzz/seeds/pack_read/mau.tmypack`).
- Tài liệu: `docs/GOI_CAU_HINH.md`, ADR-0005, THREAT_MODEL bản 3 (T2/T5/T6/T7 cập nhật, thêm T17 SSRF, T18 lộ khoá ký),
  ARCHITECTURE mục 3b. CI `rust.yml`: job `fuzz` (PR 45 giây/đích, lịch thứ Hai 10 phút/đích), clippy không tính năng mạng.
- `deny.toml` thêm BSD-3-Clause, ISC, CDLA-Permissive-2.0 (có lý do); `.gitleaks.toml` miễn `generic-api-key` cho đúng
  `packs/*.tmypack` và `fuzz/seeds/pack_read/*.tmypack` (khoá CÔNG KHAI). **Cả hai là tệp nhạy cảm - chủ dự án duyệt ở PR.**

## 2. Kết quả cổng (ở máy, repo chưa có CI)

| Cổng | Kết quả |
| --- | --- |
| `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, clippy `--no-default-features` | sạch |
| `cargo test --workspace` | 84 test xanh (+1 ngân sách `--ignored`) |
| `cargo llvm-cov report --package tmylink-core --fail-under-lines 85` | 97,0 % dòng (pack 98,8 %, pack_store 98,1 %, monitor 97,0 %, net 98,3 %); CLI 82,3 % |
| Fuzz (nightly-2026-12-02, cargo-fuzz) 180 giây/đích | `pack_read` 1.765.397 lượt, `pack_payload` 52.039 lượt - không lỗi |
| `cargo deny check` 0.20.2 · `cargo audit` | sạch |
| `gitleaks git --staged` · `./scripts/check-standards.sh` | sạch · đạt (4 lưu ý cũ) |
| Ngân sách 10k (release) | **CHƯA xác nhận được ở máy**: tải 13-22 trên 4 nhân (phiên khác dựng .NET) ⇒ tìm tệ nhất 30-200 ms > 50 ms. Chạy xen kẽ 3 lần mỗi bản với bản P2 (worktree `phase-p2/loi-rust`, chưa có mã P3): cả 6 lần đều đỏ, số đo P2 (tệ nhất 22-61 ms) và P3 (31-115 ms) cùng khoảng nhiễu ⇒ không phải hồi quy (lược đồ v2 không đổi bảng `documents`/FTS). Phiên sau chạy lại khi máy rảnh hoặc dựa vào CI (P1) |

## 3. Việc tiếp theo

1. Kiểm quyền: `GH_TOKEN=$(gh auth token --user b4djl1h) gh api repos/Tmy156/LINK --jq .permissions` + lời mời. Lời mời
   Admin ⇒ chấp nhận (`gh api -X PATCH user/repository_invitations/<id>`) và làm **P1** (push `phase-p0/khoi-tao`,
   `phase-p2/loi-rust`, `phase-p3/goi-giam-sat`; `rust` + `fuzz` thành check bắt buộc). Chỉ có lời mời `write` ⇒ hỏi chủ dự
   án (STATE O1) rồi làm **P4** trên nhánh máy mới tách từ `phase-p3/goi-giam-sat`.
2. P4: màn nhập gói = `pack::read` → `Store::check_pack` → màn đối chiếu vân tay (hiện `fingerprint`, người dùng gõ/xác
   nhận) → `install_pack`. Mã lỗi `pack.*` / `monitor.*` cần chuỗi ARB vi/en.
3. P6: lịch nền gọi `monitor_due(interval)` → `check_all(&Monitor, targets, store.now)` → `record_check`; giờ ghi lấy từ kho.

## 4. Bẫy / lưu ý

- `ed25519-dalek` 3.0 không có tính năng `std` (dùng `alloc`); `Signature::from_bytes` không trả `Result`.
- reqwest 0.13 `rustls-no-provider` cần `rustls::crypto::ring::default_provider().install_default()` trước khi dựng client.
- IP viết thẳng trong URL KHÔNG qua bộ phân giải DNS tuỳ biến - phải kiểm riêng (đã làm trong `check_url`).
- gitleaks `generic-api-key` bắt trường `"key"` của gói (khoá công khai) - đã miễn hẹp theo đường dẫn.
- Test ngân sách hiệu năng rất nhạy tải máy (tải 14-17 trên 4 nhân khi phiên khác dựng .NET ⇒ tệ nhất 100-200 ms); chạy
  khi máy rảnh hoặc dựa vào CI.
- `pack_payload` chậm (~290 lượt/giây) vì mỗi lượt ký Ed25519 - bình thường.
- Đổi gói mẫu: sửa `packs/an-giang-nui-cam.json`, TĂNG `serial`, ký lại bằng khoá mẫu (test `shipped_sample_pack_*` so nguồn ↔
  gói, trừ thời điểm).
