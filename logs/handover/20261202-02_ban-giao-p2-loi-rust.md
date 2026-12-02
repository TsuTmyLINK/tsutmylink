# Phiếu bàn giao 20261202-02 - P2 lõi Rust (dữ liệu, mã hoá, tìm kiếm)

- **Từ**: agent-tsutmylink (phiên P2, Opus) · **Tới**: phiên kế (P1 nếu đã có quyền Admin, ngược lại P3)
- **Ngày**: 02/12/2026 · **Nhánh máy**: `phase-p2/loi-rust` (tách từ `phase-p0/khoi-tao`, CHƯA push - chưa có quyền ghi)

## 1. Đã làm

- Kiểm quyền đầu phiên: `Tmy156/LINK` chỉ `pull`; không có lời mời ở cả hai nhãn gh. **Lưu ý nhãn lệch tên**: nhãn
  `tsudev-tsudev` đăng nhập thật là `tsumind-tsudev`; nhãn `b4djl1h` mới là login thật `tsudev-tsudev`. Lời mời O1
  phải gửi tới `tsudev-tsudev`, chấp nhận bằng `GH_TOKEN=$(gh auth token --user b4djl1h) gh api -X PATCH
  user/repository_invitations/<id>`.
- Workspace Cargo: `Cargo.toml` (lint chặt như tsuscan), `rust-toolchain.toml` 1.99.1, `clippy.toml`, `rustfmt.toml`,
  `deny.toml` (chỉ giấy phép đang gặp), `.gitleaks.toml` (miễn đúng `third_party/libsqlite3-sys/sqlite3/sqlite3ext.h` -
  3 dương tính giả `sqlite3_api->...`).
- `third_party/libsqlite3-sys`: bản vá SQLite3MC lấy từ tsuscan, đổi sang **chỉ SQLCipher v4** (`TMYLINK.md`).
- `crates/tmylink-core`: `store` (mở kho mã hoá, migration, CRUD có kiểu, `insert_many`), `key` (`DbKey`,
  `KeyProvider`, `MemoryKeyProvider`), `model` (lược đồ v1), `hlc`, `sync` (xuất/áp LWW + bia mộ, hợp nhật ký),
  `text` (chuẩn hoá tiếng Việt, FTS, tô sáng), `query` (lọc/sắp/phân trang, `Ctrl+K`), `error` (mã lỗi ổn định).
- `docs/adr/ADR-0004-*` (mã hoá, lược đồ, xung đột, tìm kiếm, số đo); THREAT_MODEL bản 2 (T1/T9 xong phần lõi, thêm
  T15 lệch giờ/lô độc, T16 xoá còn dấu vết); ARCHITECTURE mục 3; AGENTS B.4 thêm 2 lệch chuẩn.
- `.github/workflows/rust.yml`: fmt, clippy, llvm-cov >= 85 %, test ngân sách release, cargo-deny (công cụ ghim sha256).

## 2. Kết quả cổng (chạy ở máy, repo chưa có CI)

| Cổng | Kết quả |
| --- | --- |
| `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings` | sạch |
| `cargo test -p tmylink-core` | 40 test xanh (+1 test ngân sách `--ignored`) |
| `cargo llvm-cov report --package tmylink-core --fail-under-lines 85` | 96,6 % dòng |
| `cargo test --release --test budget -- --ignored` | đạt: tìm tệ nhất 8-19 ms (< 50), lọc < 100, mở kho 1,4 ms |
| `cargo deny check` (0.20.2) · `cargo audit` | sạch |
| `gitleaks` (staged + thư mục) · `./scripts/check-standards.sh` | sạch · đạt (4 lưu ý cũ: en-dash `index.html`, ngày trong `.standards`) |

Công cụ cargo-deny/cargo-llvm-cov tải đúng bản + sha256 như CI tsuscan vào thư mục tạm của phiên (không cài vào hệ thống);
phiên sau cần thì tải lại theo `rust.yml`.

## 3. Việc tiếp theo

1. Kiểm quyền như mục 1. Có quyền ⇒ **P1**: push `phase-p0/khoi-tao` + `phase-p2/loi-rust`, gộp `rust.yml` vào `ci.yml`
   (hoặc giữ riêng) và đặt `rust` là check bắt buộc của ruleset; chủ dự án duyệt `.gitleaks.toml` + workflow (tệp nhạy cảm).
2. Chưa có quyền ⇒ **P3** (gói `.tmypack` Ed25519 + giám sát) tiếp trên nhánh máy mới tách từ `phase-p2/loi-rust`.
   `pack` dùng `System.pack_id`; `monitor` dùng `System.monitor`; nhập gói dùng `Store::insert_many`/`update`.
3. P4: cài `KeyProvider` thật theo nền tảng (khoá 32 byte, `DbKey::generate` lần đầu rồi cất kho khoá) - không đổi lõi.

## 4. Bẫy / lưu ý

- Bộ đệm trang mặc định 2 MiB làm mọi truy vấn chậm 10× (giải mã lại trang); giữ `PRAGMA cache_size = -32768`.
- Mỗi `insert` là một giao dịch (~1,4 ms); nhập hàng loạt dùng `insert_many` (10.000 bản ghi 2,5 s).
- `benches/support/fake.rs` dùng chung cho bench và test (đặt trong thư mục con để Cargo không coi là bench riêng).
- Clippy 1.99 có lint `assert_is_empty`, `manual_is_multiple_of` - viết `assert_eq!(x.len(), 0)`, `is_multiple_of`.
- Chưa kiểm chéo tệp bằng SQLCipher CLI độc lập (máy không có) - để P11.
- O2 (gỡ link trang tính + Zalo) vẫn chờ chủ dự án đồng ý; phiên P2 không đụng `index.html`/trang cũ.
