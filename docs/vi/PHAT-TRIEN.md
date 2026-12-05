# Hướng dẫn phát triển - Tsu Tmy LINK

> Theo mẫu bộ quy ước (`TESTING_QUALITY.md` mục 9-10, ADR-0009 mục 2.2.1; phiếu KN5R 03/12/2026). Stack: lõi Rust + app Flutter.

## 1. Target phát hành

- Windows: **`x64`** (một target). Máy Windows 11 ARM chạy bản x64 qua lớp giả lập Prism.
- Ngoại lệ ARM64: **không có** (không driver, không thành phần nạp vào tiến trình ARM64 gốc, không tải nặng cần số đo).
- Đánh đổi đã chấp nhận khi chọn x64: trên máy ARM, app (và lõi Rust qua cầu FFI) chạy giả lập - chậm hơn bản gốc, chấp nhận được với
  khối lượng sổ văn bản/danh bạ (ngân sách 10.000 bản ghi đo trên x64).
- Android: APK/AAB theo ABI ở P9 (không thuộc quy tắc này). Linux, macOS, iOS: DỪNG (ADR-0009 bộ quy ước), không có workflow.

## 2. Vòng lặp nhanh (Debug, tiến trình x64)

| Việc | Lệnh |
| --- | --- |
| Chạy app trên Windows | `cd apps/tmylink && flutter run -d windows` (Debug; lõi Rust dựng qua cargokit) |
| Trước phát hành | chạy thử gói x64 do CI dựng (artifact `tmylink-windows-x64-goi` của job "Windows" trong `flutter.yml`: bộ cài, portable, MSIX thử) |
| Sửa API cầu FFI | `./scripts/gen-bridge.sh` rồi chạy lại app |

Test:

```bash
cargo test --workspace && cargo clippy --workspace -- -D warnings   # lõi Rust
cargo build -p tmylink_ffi                                          # thư viện cho test cầu nối thật
cd apps/tmylink && flutter test                                     # app (golden: --update-goldens)
```

Cổng quy ước: `./scripts/check-standards.sh`.

## 3. Chạy tay kiến trúc phụ

CI **không có** job Windows ARM64 nào (tự chạy hay chạy tay) - chỉ dựng x64. Khi có ngoại lệ ARM64 được duyệt, job phải chỉ chạy tay
(`workflow_dispatch` + `inputs.arm64` mặc định `false` + `if: ${{ inputs.arm64 }}`), rồi:

```bash
gh workflow run flutter.yml -f arm64=true
```

Repo chưa từng có workflow macOS/iOS/Linux đóng gói nên không có tệp nào phải xoá/khôi phục.

## 4. Độ chính xác nhập/xuất bảng (CSV/XLSX)

App nhập/xuất sổ văn bản CSV/XLSX (lõi `tmylink-core::tabular`) ⇒ có **bộ so sánh trước/sau** trên tệp mẫu (dữ liệu giả):

- Mẫu: `crates/tmylink-core/tests/mau/tabular/` - `nhap.csv` (phân cách `;`, tiêu đề không chuẩn, nhiều kiểu ngày, ô nhiều dòng, nháy kép,
  chuỗi giống công thức, dòng mật, dòng trùng, ngày sai) và `nhap.xlsx` (cấu trúc Excel: chuỗi chung, ngày sê-ri numFmt 14, ô thưa, số,
  chuỗi nội tuyến; sinh lại bằng `python3 tao-nhap-xlsx.py`, tất định).
- Kỳ vọng đã duyệt: `ky-vong/` - kết quả đọc + ghép cột + lỗi dòng + văn bản nhập, CSV xuất (so từng byte), nội dung ô XLSX xuất; thêm kiểm
  khứ hồi xuất → nhập giữ nguyên mọi trường.
- Lệnh: `cargo test -p tmylink-core --all-features --test tabular_golden`. CI chạy trong job "Lõi Rust" cho mọi PR chạm `crates/**`,
  `Cargo.*`, `third_party/**`.
- Chạy trước khi gộp mọi thay đổi mã nhập/xuất, cấu hình build hoặc nâng thư viện (calamine, csv, rust_xlsxwriter, zip). Kết quả đổi ⇒
  **không gộp**; thay đổi là chủ ý thì sinh lại bằng `CAP_NHAT_MAU=1` cùng lệnh trên, rà diff `ky-vong/` và nêu lý do trong PR
  (`TESTING_QUALITY.md` mục 10).

## 5. Logo và biểu tượng

Mọi logo, icon, favicon của website và app (`.ico` Windows, tile MSIX, launcher Android, huy hiệu "bản cũ", logo thanh bên app) sinh
từ một ảnh gốc `assets/brand/source/logo-tsutmylink.png` bằng một lệnh:

```bash
(cd site && npm ci)                   # một lần
node site/scripts/brand-assets.mjs    # sinh lại; CI chạy kèm --check
(cd site && node scripts/tao-og.mjs)  # chụp lại ảnh chia sẻ
```

Đổi logo: thay ảnh gốc, sửa `sha256` (và vùng cắt nếu bố cục khác) trong `assets/brand/brand.json`, chạy lại, rồi sinh lại golden
bằng Flutter ghim (`flutter test --update-goldens test/layout_golden_test.dart`) vì logo hiện ở thanh bên. Chi tiết, bằng chứng chọn
raster thay SVG và nợ độ phân giải: `assets/brand/README.md`.
