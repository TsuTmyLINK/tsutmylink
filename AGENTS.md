# AGENTS.md - tsutmylink (Tsu Tmy LINK)

> **ĐỌC FILE NÀY ĐẦU TIÊN trong mọi phiên làm việc mới.**

## Phần A - Quy ước chung của hệ sinh thái (KHÔNG SỬA Ở ĐÂY)

Toàn bộ quy ước chung nằm trong bản sao chỉ-đọc tại
[`.standards/AGENTS.md`](.standards/AGENTS.md). `MUST` đọc file đó trước.

Bản quy ước repo này đang dùng: xem [`.standards-version`](.standards-version).

| Cần gì | Đọc file nào |
| --- | --- |
| Điểm vào, nguyên tắc chung | `.standards/AGENTS.md` |
| Quy trình phiên, khóa file, bàn giao | `.standards/docs/AGENT_PROTOCOL.md` |
| Bảo mật bắt buộc | `.standards/docs/SECURITY_BASELINE.md` |
| Token nền tảng, deploy production (tầng 0-3) | `.standards/docs/SECURITY_BASELINE.md` mục 12.6, `.standards/docs/adr/0003-*.md` |
| Quy tắc `.gitignore` | `.standards/docs/GITIGNORE_POLICY.md` |
| Nhánh, commit, PR, phát hành | `.standards/docs/GIT_WORKFLOW.md` |
| Đăng nhập, đăng ký, xác minh tài khoản | `.standards/docs/AUTH_AND_ACCOUNT.md` |
| Giao diện và token | `.standards/docs/DESIGN_SYSTEM.md` |
| Bảng bản ghi, bộ chọn số bản ghi | `.standards/docs/DATA_TABLE.md` |
| Logo, favicon, icon ứng dụng | `.standards/docs/BRAND_ASSETS.md` |
| tsumind.com, ảnh đại diện, trang hồ sơ | `.standards/docs/ECOSYSTEM_IDENTITY.md` |
| Cấu trúc thư mục | `.standards/docs/PROJECT_STRUCTURE.md` |
| Chọn ngôn ngữ, framework | `.standards/docs/LANGUAGE_SELECTION.md` |
| Hạ tầng 0 đồng | `.standards/docs/FREE_TIER_STACK.md` |
| Trình soạn thảo nội dung | `.standards/docs/RICH_TEXT_EDITOR.md` |
| Tìm kiếm và lọc tiếng Việt | `.standards/docs/SEARCH_AND_FILTER.md` |
| Kiểm thử và chất lượng mã | `.standards/docs/TESTING_QUALITY.md` |
| Khả năng truy cập | `.standards/docs/ACCESSIBILITY.md` |

`MUST NOT` sửa bất kỳ file nào trong `.standards/`. Cần đổi quy ước thì mở đề
xuất tại repo `tsumind-standards` theo `.standards/docs/SYNC.md` mục 1.

## Phần B - Riêng của repo này

### B.1. Repo này là gì

- **Sản phẩm**: **Tsu Tmy LINK** - bàn làm việc số cho cán bộ, công chức UBND cấp xã/phường: danh bạ hệ thống văn phòng
  điện tử, giám sát truy cập, sổ theo dõi văn bản + nhắc việc, gói cấu hình đơn vị có ký, đồng bộ máy tính ↔ điện thoại qua
  QR (TsuLink). Sản phẩm TsuMIND, miễn phí, mã nguồn mở. Kế hoạch: `docs/PLAN.md`.
- **Loại**: app đa nền tảng (máy tính + điện thoại) + website sản phẩm.
- **Stack**: lõi Rust (`crates/`), app Flutter/Dart + flutter_rust_bridge (`apps/tmylink`), website Astro + TypeScript strict
  (`site/`). Lý do: `docs/adr/ADR-0001-kien-truc-tsutmylink.md`; tổng quan `docs/ARCHITECTURE.md`.
- **Nền tảng theo giai đoạn** (`LANGUAGE_SELECTION.md` 5.3): GĐ1 Windows + Android → GĐ2 Linux → GĐ3 macOS/iOS; đang ở GĐ1.
- **Website sản phẩm** (`PRODUCT_POLICY.md` 5.1): `tmylink.tsumind.com` (từ P10); bố cục khai ở `docs/ARCHITECTURE.md` mục 4.
- **Định danh**: slug `tsutmylink`, app `com.tsumind.tmylink`, mã sản phẩm TsuLink `tmylink`.
- **Repo**: `TsuTmyLINK/tsutmylink` (Public, org `TsuTmyLINK`). Dự án cải tiến TÁCH RIÊNG khỏi repo gốc `Tmy156/LINK` của
  tài khoản cá nhân `Tmy156` (khôi phục 03/12/2026, không liên quan dự án này) - ADR-0003 mục 2c. KHÔNG dùng URL `Tmy156/LINK`.
- **Mức phân loại dữ liệu cao nhất**: D2 (sổ văn bản có thể chứa tên công dân trong trích yếu) - chỉ trên thiết bị người dùng.
- **Người liên hệ khi có sự cố**: chủ dự án TsuMIND.
- **Token nền tảng** (`SECURITY_BASELINE.md` 12.6): tầng 0 cho deploy website (workflow CI + Environment `production`, từ P10);
  tầng 1 `~/.config/tsumind/cloudflare-tsumind-pages.env` trên máy agent. App không có máy chủ nên không có token runtime.

### B.2. Chạy trong 5 phút

```bash
./scripts/check-standards.sh                      # cổng bộ quy ước (từ P0)
cargo test --workspace && cargo clippy --workspace -- -D warnings   # lõi Rust (từ P2)
cargo build -p tmylink_ffi                                          # thư viện cho test cầu nối thật
cd apps/tmylink && ~/tools/flutter-3.50.3/bin/flutter test           # app (từ P4; golden: --update-goldens)
./scripts/gen-bridge.sh                                             # sinh lại cầu nối sau khi sửa crates/tmylink-ffi/src/api
cd site && npm ci --ignore-scripts && npm run check && npm run build # website (từ P10)
```

### B.3. Ranh giới sở hữu file

| Vùng | Chủ sở hữu |
| --- | --- |
| `.standards/`, `scripts/check-standards.sh` | repo bộ quy ước - chỉ cập nhật bằng `scripts/sync-standards.sh` |
| `legacy/` (trang link gốc, từ P1) | chủ `Tmy156` + chủ dự án; agent chỉ sửa khi PLAN cho phép |
| `crates/` | Phase P2, P3 (lõi) |
| `apps/tmylink/` | Phase P4 trở đi |
| `packs/` | Phase P3; gói thật của đơn vị chỉ do đơn vị ký, khoá ký KHÔNG BAO GIỜ vào repo |
| `site/` | Phase P10 |
| còn lại | agent Phase hiện hành, khoá theo `logs/LOCKS.md` |

### B.4. Điểm lệch chuẩn đã biết

| Lệch ở đâu | Vì sao | Kế hoạch |
| --- | --- | --- |
| Repo ở org `TsuTmyLINK` thay vì `tsumind-org` | Repo chuyển từ `Tmy156/LINK` 02/12; repo gốc khôi phục riêng cho `Tmy156` 03/12 | ADR-0003 mục 2a, 2c |
| Tệp HTML trang link cũ ở gốc repo (tới P1) | Đang được GitHub Pages phục vụ, chưa có quyền ghi để đổi workflow | P1 chuyển vào `legacy/` |
| Tìm kiếm tách theo âm tiết, chưa tách từ theo nghĩa (`SEARCH_AND_FILTER.md` 3.3) | Chưa có bộ tách từ tiếng Việt Rust ngoại tuyến đủ nhẹ; khớp mọi âm tiết theo tiền tố đủ cho số ký hiệu, tên, trích yếu | ADR-0004 mục 5; xem lại ở P11 |
| `third_party/libsqlite3-sys` là bản vá của crate ngoài | SQLite3MC thay amalgamation SQLite để mã hoá không cần OpenSSL | ADR-0004 mục 2; nâng cấp theo `TMYLINK.md` |
| Build Windows chỉ kiểm trên CI | Máy agent (WSL) không có bộ dựng Windows | Job `windows` trong `.github/workflows/flutter.yml` |
| 53 dòng `// ignore: deprecated_member_use` (51 import `material.dart`, `GlobalMaterialLocalizations` + `GlobalCupertinoLocalizations` ở `app.dart`) từ Flutter 3.50 (HD-0241) | `material_ui`/`cupertino_ui` là bản sao khác kiểu; `tsumind_ui` còn trả kiểu của `flutter/material` (phiếu MUI1 ở tsumind-ui-flutter, AKB `LES-20261125-0658-de67`) | Khi `tsumind_ui` chuyển: `dart fix --apply --code=migrate_design_widgets`, gỡ các dòng `ignore`. Mã mới: chèn `ignore` đúng dòng, không `ignore_for_file` |

### B.5. Việc riêng của repo cần biết trước khi sửa

- **Không lưu mật khẩu/cookie/token** của hệ thống bên ngoài; mở hệ thống bằng trình duyệt hệ điều hành (ADR-0002).
- **Không văn bản mật**; dữ liệu mẫu, ảnh chụp, video chỉ dùng dữ liệu giả rõ ràng.
- Không thêm CNAME trỏ `xanuicam.vn`/miền con; không sửa repo UBND (`xanuicam/*`, `dieuhanhcongviecxanuicam/*`).
- Đọc `docs/THREAT_MODEL.md` trước khi viết mã đụng dữ liệu, mạng, mật mã; cập nhật nó cùng PR.
- Flutter ghim `~/tools/flutter-3.50.3` (golden chỉ khớp bản ghim); frb 2.13.0 như `tsulink`.
- Không văn bản "do AI thực hiện" trong README/giao diện/commit/PR (quy tắc máy chủ dự án).
- Token: chỉ nạp `set -a; . ~/.config/tsumind/<tệp>.env; set +a`, không in giá trị.
