# KẾ HOẠCH - Tsu Tmy LINK (bàn làm việc số cho cán bộ, công chức)

> Mẫu theo `.standards/docs/AGENT_PROTOCOL.md` mục 4.2. **Làm từng Phase**: xong Phase -> đánh `[x]` -> cập nhật
> `logs/STATE.md` -> commit (+ push/PR khi có quyền) -> phiếu bàn giao `logs/handover/` -> AKB -> báo một dòng
> `✅ Phase <id> xong, sang Phase <id kế>.` rồi làm tiếp. Kiến trúc: `docs/adr/ADR-0001-kien-truc-tsutmylink.md`.
> Mô hình mối đe doạ: `docs/THREAT_MODEL.md` (đọc trước khi viết mã đụng dữ liệu, mạng, mật mã).

## 1. Mục tiêu

**Tsu Tmy LINK** là "bàn làm việc số" chạy trên máy của cán bộ, công chức UBND cấp xã/phường. App gom về một nơi:

1. **Danh bạ hệ thống**: các hệ thống văn phòng điện tử, một cửa, chuyên ngành, phân nhóm theo Bộ/ngành/tỉnh/SSO. Mở
   bằng một chạm, tìm nhanh bằng `Ctrl+K`.
2. **Giám sát truy cập**: kiểm tra từ chính thiết bị xem từng hệ thống có mở được không, phản hồi nhanh hay chậm,
   chứng thư TLS còn hạn không; báo khi một hệ thống sập hoặc chậm.
3. **Sổ theo dõi văn bản đến/đi**: hạn xử lý, người/bộ phận xử lý, trạng thái, nhắc việc, ghi chú, tìm kiếm tiếng Việt
   có/không dấu. Thay cho sổ Google Sheets công khai.
4. **Gói cấu hình đơn vị**: lãnh đạo/văn thư ký và phát hành bộ danh bạ chuẩn của đơn vị. Cán bộ nhận cập nhật có kiểm
   chữ ký, nên một nơi kiểm soát được thông tin trên mọi máy.
5. **Hệ thống tập trung theo đơn vị** (chủ dự án 21/12/2026, ADR-0022): tài khoản do đơn vị cấp, kích hoạt thiết bị bằng QR, phân quyền
   Lãnh đạo / Trưởng bộ phận / Văn thư / Công chức tính ở máy chủ; sổ văn bản, giao việc, tiến độ, tệp đính kèm đồng bộ **thời gian thực**
   giữa mọi máy của đơn vị; lãnh đạo theo dõi trễ hạn và **đôn đốc** tới máy người xử lý ngay lập tức; công chức chỉ thấy việc của mình.
   Thay đồng bộ TsuLink qua mạng nội bộ (ADR-0008 repo). Chế độ "Trên máy" giữ cho người chưa có tài khoản đơn vị.

Chạy được trên Windows và Android (GĐ1), Linux (GĐ2), macOS và iOS (GĐ3). Giao diện phản hồi tức thì, dữ liệu nằm trên
thiết bị, chi phí 0 đồng.

## 2. Quyết định đã chốt với chủ dự án (02/12/2026)

| # | Quyết định |
| --- | --- |
| Q1 | **Sản phẩm TsuMIND**: miễn phí, mã nguồn mở, xã/phường nào cũng dùng được. Bộ link xã Núi Cấm / tỉnh An Giang trong repo gốc là **gói cấu hình mẫu**. Website `tmylink.tsumind.com`, slug `tsutmylink`, định danh app `com.tsumind.tmylink`. |
| Q2 | **Repo**: phát triển ngay trong `Tmy156/LINK` (giữ lịch sử 67 commit). Chủ `Tmy156` sẽ mời `tsudev-tsudev` làm collaborator **Admin** (sau 15 giờ 02/12/2026). Chưa có quyền ghi thì làm việc trên nhánh ở máy, chưa push. ADR-0003. | <!-- TMNC-EXCEPTION: tên tài khoản GitHub thật (lịch sử) -->
| Q3 | **Không lưu mật khẩu** của các hệ thống bên ngoài. Mở hệ thống bằng trình duyệt của hệ điều hành (Windows: trình duyệt mặc định, tuỳ chọn hồ sơ riêng; Android: Custom Tabs). Cán bộ đăng nhập trực tiếp qua SSO tỉnh / VNeID / passkey như bình thường. Không tự động điền, không cào dữ liệu, không gọi API trái phép. ADR-0002. Agent được chủ dự án uỷ quyền chọn phương án này. |
| Q4 | **Độc lập hoàn toàn với dự án UBND** (chủ dự án chốt lại 16/12/2026, ADR-0019): không dùng tài khoản, đăng nhập, API hay hạ tầng của `ubnd`; hệ thống điều hành xã chỉ là một mục trong danh bạ, không sửa repo đó. |
| Q5 | Chi phí 0 đồng (`FREE_TIER_STACK.md`). Chủ dự án cấp token qua `~/.config/tsumind/*.env` theo ADR-0003 bộ quy ước, thu hồi sau. |
| Q6 | Ngôn ngữ trao đổi và tài liệu: tiếng Việt. Giao diện i18n từ đầu: `vi` (mặc định), `en`. |
| Q7 | **Hệ thống tập trung** (chủ dự án 21/12/2026, ADR-0022): tài khoản do đơn vị cấp, phân quyền theo vai trò ở máy chủ, đồng bộ thời gian thực, đôn đốc tới máy người xử lý; agent chọn phương án. Văn bản mật vẫn chặn theo luật. Cần bộ quy ước sửa ADR-0008/ADR-0037 trước bản phát hành có đăng nhập. |

## 3. Kiến trúc tóm tắt (chi tiết ADR-0001)

| Lớp | Công nghệ | Ghi chú |
| --- | --- | --- |
| Lõi nghiệp vụ | **Rust** (`crates/tmylink-core`) | Mô hình dữ liệu, SQLite + **SQLCipher**, migration, HLC + bia mộ (đồng bộ LWW), FTS5 tiếng Việt, giám sát truy cập (`reqwest` + rustls), gói cấu hình ký Ed25519. `#![forbid(unsafe_code)]`, fuzz `cargo-fuzz`. |
| Công cụ dòng lệnh | Rust (`crates/tmylink-cli`) | Ký/kiểm gói cấu hình đơn vị, nhập/xuất sổ văn bản, chẩn đoán. |
| App (mọi nền tảng) | **Flutter/Dart** (`apps/tmylink`) + `flutter_rust_bridge` 2.x | Một mã giao diện cho Windows, Android, Linux, macOS, iOS. Dùng `tsumind_ui` (giao diện chung, màn "Đồng bộ thiết bị") và `tsulink_dart` (đồng bộ). i18n bằng ARB + `gen-l10n`. |
| Máy chủ dữ liệu đơn vị (ADR-0022) | **TypeScript strict**, Cloudflare Workers + Durable Object mỗi đơn vị (SQLite) + R2 mã hoá lớp ứng dụng + D1 định tuyến | Tài khoản, kích hoạt thiết bị, quyền tính ở máy chủ, đồng bộ thời gian thực qua WebSocket, lịch nhắc + đôn đốc, kiểm toán. Lõi giao thức phía app: crate Rust `tmylink-sync`. TsuLink (cũ) gỡ ở TT7. |
| Website | **Astro + TypeScript strict**, Cloudflare Workers static assets | `tmylink.tsumind.com`: giới thiệu, ảnh chụp màn hình, video demo, tải về, hướng dẫn, chính sách quyền riêng tư, gói cấu hình mẫu đã ký. |
| Kho mã | `TsuTmyLINK/tsutmylink` (ADR-0003 mục 2c), monorepo hình trạng B | `apps/`, `crates/`, `site/`, `packs/`, `docs/`, `legacy/` (trang link cũ). |

Hiệu năng (ngân sách mục 4) đạt được nhờ: dữ liệu cục bộ (không chờ mạng), truy vấn SQLite có chỉ mục + FTS5, công việc
nặng (giám sát, đồng bộ, nhập tệp) ở isolate/luồng Rust, danh sách ảo hoá.

## 4. Ngân sách chất lượng (áp dụng cho mọi Phase có mã)

| Hạng mục | Ngưỡng bắt buộc |
| --- | --- |
| Phản hồi giao diện | Thao tác cục bộ (mở, lưu, lọc, tìm) < 100 ms ở 10.000 văn bản; khởi động nguội < 1,5 s (Windows), < 2 s (Android tầm trung); 60 fps khi cuộn |
| Tìm kiếm | `Ctrl+K` gõ tới đâu ra tới đó, < 50 ms ở 10.000 bản ghi; có/không dấu như nhau (`SEARCH_AND_FILTER.md`) |
| Bảo mật mã | `cargo clippy -D warnings`, `cargo deny`, `cargo audit`, `flutter analyze --fatal-infos`, gitleaks (binary ghim sha256), CodeQL, Dependabot; action ghim SHA |
| Kiểm thử | Lõi Rust bao phủ >= 85 % dòng; fuzz bộ đọc gói cấu hình + CSV/XLSX >= 10 phút/target ở CI theo lịch; widget test + golden (Flutter ghim 3.50.3); integration test trên Windows + Android |
| Truy cập | WCAG 2.1 AA: tương phản, cỡ chữ động, đọc màn hình (Semantics), dùng được hoàn toàn bằng bàn phím trên máy tính |
| Bố cục | Không chồng lấn/che khuất ở 320, 360, 768, 1024, 1366, 1920 px và TV 3840 px; golden test từng cỡ |
| Website | Lighthouse di động: Performance >= 95, Accessibility/Best Practices/SEO = 100; LCP < 2,0 s; CLS < 0,05; CSP không `unsafe-inline`; Observatory A+ |
| Kích thước | Bộ cài Windows <= 30 MB; APK theo ABI <= 25 MB |

## 5. Ngoài phạm vi (có chủ đích)

- **Văn bản mật, tối mật, tuyệt mật** (Luật Bảo vệ bí mật nhà nước 2018, Điều 5): KHÔNG nhập nội dung, tệp hay dòng theo dõi lên hệ thống;
  app và máy chủ cùng chặn (ADR-0022 mục 2.7). Chủ dự án đề nghị bỏ chặn 21/12/2026 - không làm vì trái luật. Độ khẩn Thường / Khẩn / Hoả tốc
  dùng đầy đủ.
- Đăng nhập thay, lưu mật khẩu, tự động điền, cào dữ liệu hay điều khiển các hệ thống của Bộ/tỉnh (ADR-0002).
- ~~Máy chủ lưu dữ liệu người dùng; đồng bộ giữa các cán bộ khác nhau~~ - **đưa VÀO phạm vi 21/12/2026** (ADR-0022, nhóm Phase TT), chờ bộ
  quy ước sửa ADR-0008/ADR-0037 trước bản phát hành có đăng nhập.
- Đôn đốc qua SMS, email, Zalo; đăng nhập SSO tỉnh/VNeID (ADR-0022 mục 4).
- Quảng cáo, theo dõi hành vi, phân tích bên thứ ba.

## 6. Việc chờ chủ dự án 👤

| # | Việc | Chặn Phase |
| --- | --- | --- |
| O1 | Chủ `Tmy156` mời `tsudev-tsudev` làm collaborator **Admin** của `Tmy156/LINK` (Settings > Collaborators). Agent chấp nhận lời mời bằng `gh api`. | P1 | <!-- TMNC-EXCEPTION: tên tài khoản GitHub thật (lịch sử) -->
| O2 | **Khẩn - an toàn dữ liệu**: trang tính Google "Sổ văn bản đi năm 2026" đang **mở cho bất kỳ ai có link** (kiểm 02/12/2026: HTTP 200 không cần đăng nhập) và link nằm trong repo công khai. Chủ trang tính đổi chia sẻ sang "Bị hạn chế". Đề xuất: agent gỡ link trang tính và link nhóm Zalo nội bộ khỏi trang công khai ở P1. **Chờ chủ dự án đồng ý** (hai link này do chủ `Tmy156` đặt). Lưu ý: gỡ khỏi repo không xoá được lịch sử git, nên đổi quyền chia sẻ trang tính mới là bước bắt buộc. | Không chặn, làm ngay |
| O3 | Token Cloudflare: tầng 1 Pages đã có trên máy; chủ dự án tạo token CI tầng 0 theo `docs/HUONG_DAN_TOKEN_CLOUDFLARE.md`; DNS do phiên điều phối. | P10 |
| O4 | Chứng thư ký mã Windows (hoặc chấp nhận ký Sigstore + SmartScreen tạo uy tín dần) và tài khoản Google Play Console (đã có của hệ). | P8, P9 |
| O5 | Duyệt câu chữ chính sách quyền riêng tư + điều khoản (P11) trước khi phát hành. | P12 |
| O6 | Hệ thống tập trung (ADR-0022 mục 2.9). **Chủ dự án quyết 25/12/2026: không gửi câu hỏi, hồ sơ cho cơ quan chuyên trách** (HD-0282). **Chọn cách vận hành A** (TsuMIND, Cloudflare) và cho đưa dữ liệu thật lên khi production dựng xong và đủ các dòng ở cuối `docs/phap-ly/MAU-THOA-THUAN-XU-LY-DU-LIEU.md`. Còn 👤: sinh hai khoá production (TT8). | TT8 |
| O7 | Tạo dự án Firebase chỉ dùng FCM cho kênh Android (không Analytics, không Crashlytics), cấp tài khoản dịch vụ quyền gửi FCM vào kho bí mật (`tsu-kv`). | TT5 |
| O8 | Chọn đơn vị thí điểm + người làm Quản trị đơn vị; không dùng gói trả phí (ADR-0026). | TT8 |

## 7. Lộ trình Phase

Ký hiệu mô hình: **Opus** = kiến trúc/bảo mật/mật mã/phát hành; **Sonnet** = thực thi theo kế hoạch.
Thứ tự TUYỆT ĐỐI (bộ quy ước v12.0.0 ADR-0009, phiếu UT1 02/12/2026): **Website (P10) → Windows (P8) → Android (P9)**; P10 làm ngay sau P7, trước P8. Linux (P13), macOS + iOS (P14) **DỪNG** - không dựng/ký/phát hành, không job CI `macos-*`; tới lúc cần thì hỏi chủ dự án ngày. Mạng: chỉ E1-E5 (ADR-0008 bộ quy ước), khai ở `network-egress.json`; giám sát `HEAD` là E5 (ADR-0007).

### Phase P0 - Khởi tạo dự án + kế hoạch

**Nghiệm thu**: `~/projects/tsutmylink` có git (lịch sử gốc), `.standards` v11.3.1, `AGENTS.md`, `CLAUDE.md`, `README.md`,
`SECURITY.md`, PLAN, ADR-0001..0003, `docs/THREAT_MODEL.md`, `logs/*`, phiếu P0; `./scripts/check-standards.sh` chạy được;
commit trên nhánh `phase-p0/khoi-tao`. **Mô hình**: Opus

- [x] Khảo sát `Tmy156/LINK` (5 trang HTML, 17 link, CNAME `xanuicam.vn` đã chuyển hướng sang `thongtin.xanuicam.vn`)
- [x] Hỏi chủ dự án Q1-Q4, ghi PLAN mục 2
- [x] Đồng bộ bộ quy ước, `.gitignore`, AGENTS/CLAUDE/README/SECURITY, ADR, THREAT_MODEL, STATE/LOCKS
- [x] Cổng kiểm; commit; phiếu `logs/handover/20261202-01_*`; AKB

### Phase P1 - Đưa repo lên nền chuẩn + gỡ link nhạy cảm (cần O1)

**Nghiệm thu**: có quyền Admin trên `Tmy156/LINK`; nhánh `main` có ruleset (PR bắt buộc, check bắt buộc, cấm force-push);
secret scanning + push protection, Dependabot (cargo, pub, npm, github-actions), Private vulnerability reporting, CodeQL bật;
workflow `standards.yml` + `ci.yml` khung (gitleaks binary ghim, check-standards) xanh; trang link cũ chuyển vào `legacy/`
và **không còn link trang tính + Zalo**; GitHub Pages vẫn phục vụ trang cũ (hoặc chuyển hướng) không gãy. **Mô hình**: Sonnet

- [x] Chấp nhận lời mời collaborator; đọc cấu hình Pages hiện tại (nguồn, CNAME) và ghi vào ADR-0003 (mục 2a: repo đã chuyển sang `TsuTmyLINK/tsutmylink`)
- [x] Bật các lớp bảo mật repo (ảnh chụp trước/sau trong phiếu `20261202-05` mục 4)
- [x] Chuyển `*.html`, ảnh, CNAME vào `legacy/` + workflow Pages (`actions/deploy-pages` ghim SHA) chỉ xuất bản `legacy/`; gỡ link trang tính + Zalo
  - [x] Chuyển vào `legacy/` + `pages.yml`, `ci.yml` (quy ước + gitleaks ghim sha256), `dependabot.yml`, PR mẫu (nhánh `phase-p1/nen-chuan`, chưa push)
  - [x] Gỡ link trang tính + Zalo (O2 đồng ý 02/12); bỏ `CNAME` + tên miền `xanuicam.vn` (chủ dự án chốt); Pages nguồn `workflow`
- [x] Ruleset `main`, CODEOWNERS (`@TsuTmyLINK/tsutmylink-maintainers` - chủ dự án chốt tên chuyên nghiệp, phiếu TEN1), PR mẫu; PR P0+P1 → merge
  - [x] Ruleset `main-bao-ve`, CODEOWNERS, PR mẫu; PR #1 mở, CI xanh
  - [x] PR #1 gộp (uỷ quyền chủ dự án 02/12); `pages.yml` xanh, `tsutmylink.github.io/tsutmylink/` HTTP 200 không còn 2 link
- [x] Phiếu bàn giao, STATE, AKB

### Phase P2 - Lõi Rust: dữ liệu, mã hoá, tìm kiếm

**Nghiệm thu**: crate `tmylink-core` có lược đồ v1 (đơn vị, nhóm, hệ thống, văn bản, nhắc việc, ghi chú, nhật ký thao tác,
cài đặt), migration có phiên bản, SQLCipher với khoá 256-bit từ kho khoá nền tảng (giao diện `KeyProvider`, bản thử
dùng khoá giả), HLC + bia mộ cho mọi bảng đồng bộ, FTS5 bỏ dấu tiếng Việt; API Rust có kiểu cho CRUD + truy vấn lọc/sắp/
phân trang; bench chứng minh ngân sách mục 4; `cargo test`, clippy, deny, audit xanh; ADR-0004 (mô hình dữ liệu + quy tắc
xung đột). **Mô hình**: Opus (lược đồ, mật mã) → Sonnet (CRUD, test)

- [x] Workspace Cargo `crates/`, `rust-toolchain.toml` ghim (1.99.1), `deny.toml`, `#![forbid(unsafe_code)]`
- [x] Lược đồ + migration + HLC + bia mộ; ADR-0004
- [x] SQLCipher (SQLite3MC lược đồ SQLCipher v4) + `KeyProvider`; kiểm tệp DB không đọc được khi thiếu khoá
- [x] FTS5 + chuẩn hoá tiếng Việt (NFC, bỏ dấu, `đ`→`d`), test bảng chữ cái đầy đủ
- [x] Bench `criterion` 10.000 văn bản; CI job `rust` (`.github/workflows/rust.yml`, chạy khi push được - P1)

**Kết quả P2 (02/12/2026, nhánh máy `phase-p2/loi-rust`)**: 40 test xanh, clippy `-D warnings` sạch, cargo-deny +
cargo-audit sạch, độ phủ dòng `tmylink-core` 96,6 %; ngân sách 10.000 văn bản đạt (tìm tệ nhất 8-19 ms, mở kho 1,4 ms) -
chi tiết ADR-0004 mục 6.

### Phase P3 - Gói cấu hình đơn vị + giám sát truy cập (lõi)

**Nghiệm thu**: định dạng `.tmypack` v1 (JSON chuẩn hoá + chữ ký Ed25519, trường `format`, `version`, `alg`), đặc tả ở
`docs/GOI_CAU_HINH.md`; `tmylink-cli pack sign|verify|inspect`; bộ đọc từ chối gói lạ/sai chữ ký/hết hạn/nhảy lùi phiên
bản; fuzz target bộ đọc; gói mẫu `packs/an-giang-nui-cam.tmypack` từ link cũ (không trang tính, không Zalo); module giám
sát: HEAD/GET không cookie, không theo chuyển hướng ra ngoài miền khai báo, giới hạn tần suất (>= 5 phút/hệ thống),
đo thời gian phản hồi, ngày hết hạn chứng thư, lưu lịch sử cục bộ có giới hạn. **Mô hình**: Opus

- [x] Đặc tả + ADR-0005 (khoá ký đơn vị, xoay khoá, thu hồi)
- [x] Ký/kiểm + CLI + fuzz
- [x] Gói mẫu An Giang / Núi Cấm
- [x] Module giám sát + test với máy chủ giả (`wiremock`)

**Kết quả P3 (02/12/2026, nhánh máy `phase-p3/goi-giam-sat`, tách từ `phase-p2/loi-rust`)**: `.tmypack` v1 (đặc tả
`docs/GOI_CAU_HINH.md`, ADR-0005), `tmylink-cli pack keygen|pubkey|sign|verify|inspect`, lược đồ v2; 84 test xanh, phủ dòng
`tmylink-core` 97,0 %; fuzz `pack_read` 1,76 triệu lượt + `pack_payload` 52 nghìn lượt (3 phút/đích) không lỗi; deny/audit
sạch; gói mẫu 10 hệ thống, 5 nhóm, không trang tính/Zalo.

### Phase P4 - App Flutter: khung, giao diện, danh bạ (Windows)

**Nghiệm thu**: `apps/tmylink` Flutter 3.47.8 + frb 2.13.0 gọi lõi Rust; giao diện `tsumind_ui` (sáng/tối, phông Exo 2/Inter);
i18n ARB `vi`/`en` không còn chuỗi cứng (cổng kiểm); bố cục thích ứng (ngăn điều hướng trái >= 1024 px, thanh dưới
< 600 px); khoá app (PIN + Windows Hello/sinh trắc); màn Danh bạ: nhóm, tìm `Ctrl+K`, mở hệ thống bằng trình duyệt hệ điều
hành, ghim/yêu thích, nhập gói cấu hình; bản Windows chạy được; golden test 360/768/1366/1920. **Mô hình**: Sonnet

- [x] Khung app + frb + CI job `flutter` (Linux runner: analyze, test, golden) - `.github/workflows/flutter.yml`, `test/rust_bridge_test.dart` gọi thật lõi
- [x] Chủ đề + i18n + điều hướng thích ứng + khoá app (ADR-0006; tắt khoá/đổi PIN đòi PIN hiện tại)
- [x] Màn Danh bạ + bảng lệnh `Ctrl+K` + nhập gói (gõ lại vân tay lần đầu)
- [x] Build Windows (`flutter build windows`) trên CI - xanh lần đầu ở PR #4 (02/12), runner ghim `windows-2022` (local_auth_windows `/await` lỗi STL1011 trên VS 18)

### Phase P5 - Sổ văn bản + nhắc việc

**Nghiệm thu**: sổ văn bản đến/đi theo `DATA_TABLE.md` (lọc, sắp, phân trang, chọn số bản ghi, chọn cột), biểu mẫu
thêm/sửa có kiểm hợp lệ, trạng thái + hạn xử lý + nhắc việc (thông báo Windows toast / Android notification, chạy cả khi
app đóng nếu nền tảng cho phép), nhập từ CSV/XLSX (ánh xạ cột, xem trước, báo lỗi theo dòng), xuất CSV/XLSX, cảnh báo
"không nhập văn bản mật"; 10.000 bản ghi vẫn đạt ngân sách. **Mô hình**: Sonnet

- [x] Bảng + biểu mẫu + trạng thái/hạn (02/12/2026: `documents.rs` FFI, `DocumentsPage`, `RecordFooter` theo `DATA_TABLE.md`)
- [x] Nhắc việc + thông báo (02/12/2026: `ReminderScheduler` gộp theo ngày 14 ngày tới, `flutter_local_notifications` Windows toast hẹn giờ + Android báo thức không chính xác, mục Cài đặt "Nhắc việc", THREAT_MODEL T20)
- [x] Nhập/xuất CSV/XLSX (bộ đọc Rust `calamine`, fuzz) (02/12/2026: `tabular.rs` đọc theo luồng có giới hạn + ghép cột tự đoán + lỗi theo dòng + loại dòng có dấu hiệu mật + chống trùng; xuất CSV chống chèn công thức / XLSX ngày thật; màn ghép cột + xem trước; Android lưu qua SAF; fuzz `table_read`; 10k: đọc+kiểm ~0,5 s, xuất XLSX 0,17 s, THREAT_MODEL T21)

### Phase P6 - Bảng điều khiển + giám sát (giao diện)

**Nghiệm thu**: trang Tổng quan: số văn bản theo trạng thái, quá hạn, sắp tới hạn, tình trạng hệ thống (xanh/vàng/đỏ, thời
gian phản hồi, lịch sử 7 ngày cục bộ), biểu đồ nhẹ; giám sát chạy nền có giới hạn, tắt được, tôn trọng chế độ tiết kiệm
pin/dữ liệu di động. **Mô hình**: Sonnet

- [x] ADR-0007 giám sát `HEAD` (ngoại lệ E5) + `network-egress.json` (cổng egress đạt) - 02/12/2026, **Chấp nhận** 02/12/2026
- [x] Tổng quan + biểu đồ - 02/12/2026 (lõi `document_stats` + `monitor_overview`, chỉ đọc kho cục bộ; màn `features/dashboard`)
- [x] Lịch giám sát nền + cài đặt + thông báo sập/chậm/chứng thư sắp hết hạn - 03/12/2026 (lõi theo ADR-0007 mục 2-4; FFI `api/monitor.rs`; Windows hẹn giờ khi app mở, Android WorkManager; Cài đặt, menu ⋮ Kiểm ngay, ô chọn ở màn đối chiếu gói; ghi chú ADR-0007 mục 9)

### Phase P7 - Đồng bộ thiết bị + sao lưu (TsuLink)

> **Thay thế 21/12/2026 (ADR-0022)**: đồng bộ dữ liệu công việc chuyển sang máy chủ theo đơn vị (nhóm Phase TT). Mã TsuLink giữ tới TT7
> (chuyển dữ liệu) rồi gỡ; `.tsubak` chỉ còn cho chế độ Trên máy.

**Nghiệm thu**: màn "Đồng bộ thiết bị" của `tsumind_ui`; ghép đôi QR + so mã số; đồng bộ delta theo HLC giữa Windows ↔
Android trên cùng Wi-Fi; cổng chỉ mở khi màn đang mở (L4); khác `schema_version` thì từ chối; xuất/nhập `.tsubak` mã hoá
(mặc định bật); test hai phiên bản lõi đồng bộ nhau trong CI (loopback). **Mô hình**: Opus

- [x] Tích hợp TsuLink theo ADR-0008: ghim `tsulink` v0.10.0, lược đồ v4 `sync_log`, crate `tmylink-link` (`CoreRowStore` + `open_node`), test hai `Node` (03/12, ADR-0008 mục 5)
- [x] Màn đồng bộ + quyền mạng/tường lửa (giải thích trước khi xin) - 03/12, ADR-0009: API cầu `api/link.rs`, màn `features/sync/` (QR + so mã số, máy đã ghép đôi, đồng bộ bấm tay), L4 đóng tất định, quét QR `camera` + `rqrr` (không ML Kit), test hai máy qua cầu. Chạy thật Windows ↔ Android: kiểm ở bản dựng P8/P9 (P12 nghiệm thu)
- [x] `.tsubak` + test khôi phục - 03/12, ADR-0010: `tmylink-link::backup` (JSON đúng khuôn đồng bộ, mã hoá mặc định bật qua `tsulink::tsubak`), khôi phục = gộp LWW một giao dịch (`Store::restore`), mục Cài đặt "Sao lưu dữ liệu", test Rust/cầu/Dart + fuzz `backup_parse`

### Phase P10 - Website `tmylink.tsumind.com` (cần O3)

**Nghiệm thu**: `site/` Astro, bố cục trang chủ riêng (không kiểu hero + khối tính năng): dải "một ngày làm việc của cán bộ"
cuộn kể chuyện, ảnh chụp màn hình thật của app với **dữ liệu giả**, video demo (quay tự động từ integration test, WebM/MP4
AV1/H.264 có phụ đề), trang tải về (liên kết Releases của `TsuTmyLINK/tsutmylink`), hướng dẫn, chính sách quyền riêng tư, gói cấu
hình mẫu đã ký; responsive 320 → 3840 px; deploy qua CI tầng 0 (`environment: production`); trang cũ (Pages `legacy/`)
trỏ sang website mới; không biểu mẫu, không CDN lúc chạy. **Mô hình**: Sonnet

Mốc (03/12/2026):

- [x] M1 - Khung `site/` (Astro 7, Workers Static Assets, `_headers` CSP, phông tự lưu trữ, theme.js, token nền)
- [x] M2 - Ảnh chụp app thật dữ liệu giả: `apps/tmylink/tool/website_shots_test.dart` → AVIF/WebP `srcset`
- [x] M3 - Trang chủ dòng thời gian một ngày (ARCHITECTURE mục 4) + trang Tải về, Hướng dẫn, Gói cấu hình, Bảo mật,
      `/privacy/`, `/terms/`, Nhật ký, 404; bản tiếng Anh `/en/` (trang chủ, tải về, privacy, terms) + hreflang
- [x] M4 - Video demo quay tự động từ test (khung hình app thật → WebM AV1 + MP4 H.264 + phụ đề VTT): 08:00 `Ctrl+K` và 14:00
      thêm văn bản, vi + en (`site/scripts/tao-video.mjs`, ffmpeg chủ dự án cài 03/12)
- [x] M5 - SEO (canonical, OG `/og-image.png`, sitemap, robots, JSON-LD `SoftwareApplication`), `security.txt`
- [x] M6 - Cổng: check-dist (CSP, liên kết), a11y axe Sáng/Tối, theme, tốc độ (LCP/JS/CLS), bố cục 320 → 3840 px
- [x] M7 - CI `website.yml` (build mỗi PR, deploy tầng 0 `environment: production`) - deploy đầu 03/12 (PR #15, `e40d629`),
      `tmylink.tsumind.com` 200; `legacy/` (GitHub Pages) chỉ còn trang chuyển hướng (ADR-0003 mục 3)
- [x] M8 - ARCHITECTURE "Website sản phẩm", phiếu WEB cho website chính, phiếu HD lớp bản sắc `tmylink` cho bộ quy ước

### Phase P8 - Phát hành Windows

**Nghiệm thu**: bộ cài (MSIX + NSIS cài theo người dùng) chỉ **x64** (ADR-0009 mục 2.2.1 bộ quy ước, phiếu KN5R: Windows 11 ARM chạy
bản x64 qua Prism, không job ARM64 - `docs/vi/PHAT-TRIEN.md`), ký mã (theo O4), cập nhật có ký theo `APP_INTEGRITY.md`
(cổng phiên bản + huy hiệu chấm than vàng/đỏ "bản cũ" mục 2.6 - phiếu HD9R: biểu tượng ghép bằng `ghep-huy-hieu.mjs`, khay/overlay
thanh tác vụ + trong app, đếm `k` từ `recent` của bản kê đã kiểm chữ ký, test 4 ca, `app-integrity.json` `update_gate.badge`), SBOM CycloneDX, provenance (`actions/attest-build-provenance`), kênh Scoop/winget theo `PACKAGING.md`;
bản đầu tiên trên GitHub Releases, số phiên bản khuôn `YY.M.DDNN` (`VERSIONING.md` mục 2 - KHÔNG phải SemVer `0.1.0`). **Mô hình**: Opus

Mốc (lập 03/12/2026; bản kê chung `https://tsumind.com/.well-known/tsudev/versions.json` + `.sig`, khoá `tsu-versions-2026` - đối chiếu <!-- TMNC-EXCEPTION: đường bản kê đang phục vụ; /.well-known/tsumind/ còn 404 (PLAN HD-0007) -->
JWKS 03/12, khuôn mã theo `tsucwico` `crates/cwico-core/src/integrity/`):

- [x] M1 - Sync bộ quy ước 13.14.0 (phiếu HD9R), checklist mốc này
- [x] M2 - Lõi Rust `tmylink-core::integrity`: kiểm JWS tách (khoá ghim + test khớp `data/versions/jwks.json`), cửa sổ ≤ 7 ngày, chống
      phát lại theo bản đệm, chọn kênh + `platforms.windows`/`android` (`paused`), so `YY.M.DDNN`, đếm `k` từ `recent` (thiếu ⇒ 1);
      test đủ `APP_INTEGRITY.md` mục 6 + 4 ca huy hiệu - 03/12: `tests/integrity.rs` 19 test (gồm bản kê production thật), fuzz
      `manifest_verify`, THREAT_MODEL T25
- [x] M3 - Tải bản kê (E1: một GET, 5 s, ≤ 256 KiB, chỉ header `X-Tsu-App`, UA chung), đệm ~~trong kho~~ ra TỆP (bảng `settings` đồng bộ + ghi kiểm
      toán - không hợp); FFI; `network-egress.json` - 03/12: `integrity::{cache,fetch}` (hai GET song song, 7 test wiremock + 1 test
      `#[ignore]` gọi production thật ĐẠT 1,4 s), FFI `api/integrity.rs` (`update_gate_cached` sync, `update_gate_check`)
- [x] M4 - Flutter: modal khoá nguyên văn vi/en (không đóng được, bẫy focus, **Cập nhật ngay** + **Xuất dữ liệu** `.tsubak`), lịch kiểm
      (mở app, quay lại ≥ 30 phút, mỗi 6 giờ), huy hiệu trong app cạnh số phiên bản; test "bản cũ thấy yêu cầu cập nhật" - 03/12:
      `services/update_gate.dart` (lịch kiểm), `features/update/update_lock.dart` (modal trên Navigator riêng, DƯỚI màn khoá PIN; huy
      hiệu PNG bộ chung + `-hc`), `app_version.dart` (biến dựng `TMY_APP_VERSION`/`TMY_CHANNEL`), `test/update_gate_test.dart` 19 test
- [x] M5 - Biểu tượng ghép huy hiệu (`ghep-huy-hieu.mjs --hc`), overlay thanh tác vụ Windows (`ITaskbarList3::SetOverlayIcon`) + bản
      `-hc`, `app-integrity.json` (`update_gate` + `badge`), cổng 5e ĐẠT - 03/12: `apps/tmylink/tool/tao-bieu-tuong.mjs` (biểu tượng
      app TẠM từ `tmylink-mark.svg` - logo riêng chờ chủ dự án duyệt, BRAND_ASSETS mục 15; `app_icon.ico` 8 lớp), runner
      `update_badge.cpp` (kênh `tmylink/update_badge`, overlay + biểu tượng cửa sổ đã ghép, `-hc`), Dart `SystemBadge`, 6 test (PR #18 nháp)
- [x] M6 - Đóng gói: thông tin phiên bản tệp `.exe` (`DISTRIBUTION_TRUST` 1.1 điểm 4), NSIS cài theo người dùng + MSIX, chỉ x64;
      `packaging/package.json`; workflow phát hành (thẻ `v*`: test cổng, `SHA256SUMS.txt` + Sigstore, attestation, SBOM CycloneDX, Release nháp)
      - 03/12: `packaging/windows/{tmylink.nsi,build.ps1,test-install.ps1,msix/}`, FileVersion `26.12.0201.0` (runner CMakeLists đệm DDNN),
      job Windows của `flutter.yml` đóng gói + MSIX thử + kiểm cài thật mỗi PR (ĐẠT run 47154213528), `release.yml` (cổng = gọi lại
      ci/rust/flutter, hai kênh github/msstore, Release NHÁP), `docs/vi/PHAT-HANH.md`. MSIX identity + giấy phép là giá trị TẠM (👤)
- [x] M7 - Scoop/winget, hồ sơ C4/C5/C6, phiếu WEB (thêm sản phẩm vào bản kê chung + trang Tải về), cập nhật trang Tải về - 04/12:
      `packaging/tools/sinh_manifest.py` (winget 1.10.0 bốn tệp + Scoop có `checkver`/`autoupdate`, SHA-256 từ chính tệp) + 5 test
      (job `Quy ước`), chạy trên tệp thật ở job Windows `flutter.yml`, `release.yml` đính kèm `_winget-manifest.zip` + `_scoop.json`
      (bản ổn định); `docs/store/IDENTITY.md`; hồ sơ `docs/certification/{microsoft-store,winget-scoop,ky-ma-windows}.md`; trang Tải về
      sinh từ bản chụp `site/scripts/kenh-cai.mjs` (`npm run kenh:cai`, PACKAGING 8.1 - chưa có Release ⇒ giữ "chưa có"); phiếu
      `WEB-0002` (website chính), `LO-0001` (lỗi `tsu-phieu`, bộ quy ước)
- [ ] M8 - 👤 phát hành bản đầu (O4 ký mã hoặc chấp nhận chưa ký; workflow phát hành đi làn C - ADR-0024); sau khi công bố:
      `npm run kenh:cai` + deploy website, báo `WEB-0002` mục 3b-3c, `winget validate` + nộp winget-pkgs (khi 👤 duyệt mã), phiếu thêm
      `tsutmylink` vào scoop-bucket, rồi phiếu WEB cho lệnh cài (`docs/certification/winget-scoop.md` mục 2-4)
      - 04/12: chủ dự án chốt độc quyền (`LICENSE`), chi phí 0 ⇒ không ký Authenticode (C6 `không áp dụng`), duyệt `tsumind.TmyLINK`/`tsutmylink`,
        ủy quyền agent duyệt PR #18 + phát hành; phiên bản `26.12.0401`
        - 04/12: PR #18 gộp (`8d6748c`), thẻ `v26.12.0401`, workflow Phát hành xanh 9/9, Release CÔNG BỐ; kiểm ngoài CI: `sha256sum -c`,
          `gh attestation verify`, `winget validate` đạt (sửa `Moniker`; `$schema` bật lại 04/12 sau sync bộ quy ước 13.23.1 - KN-0004); `npm run kenh:cai` (release=26.12.0401). Còn: phiếu
          scoop-bucket, nộp winget-pkgs, phiếu WEB bản kê/`/apps`

### Phase DP-0003 - Cập nhật một chạm + vị trí cài đặt chuẩn (phiếu DP-0003, hạn: trước bản phát hành kế tiếp)

Đối chiếu 04/12/2026 (`docs/ARCHITECTURE.md` mục 3d): nút **Cập nhật ngay** của modal khoá hiện chỉ MỞ trang tải trên trình duyệt
(`update_lock.dart`) - trái `APP_INTEGRITY.md` mục 2.7 (`MUST NOT` mở trình duyệt). Kênh của app đều cài ngầm được ⇒ không được khai
`silent_update: {"na"}`; `app-integrity.json` để trống `silent_update` (cổng 5e LƯU Ý) tới khi Phase này xong.

- [x] ADR chọn cơ chế cài ngầm Windows + nhận biết kênh - `docs/adr/ADR-0011-cap-nhat-mot-cham-windows.md` (04/12): giữ NSIS `/S /UPDATE`
      (không Velopack), mô tả gói `_update-windows-x64.json` ký Ed25519 bằng khoá updater riêng, winget dùng luồng `github`, Scoop
      `scoop update`, MSIX mở Store (chưa phát hành)
- [x] M1 - Lõi Rust `integrity::update`: dựng URL từ hằng số + `V`, kiểm mô tả gói (chữ ký, sản phẩm/nền tảng, phiên bản = `latest` >
      bản chạy, trần cỡ), tải gói có tiến trình + huỷ + trần cỡ + chỉ chuyển hướng trong danh sách host, SHA-256, dọn tệp tạm; test (a)-(e)
      trong `crates/tmylink-core/src/integrity/update.rs` (8 test xanh 04/12); `network-egress.json` thêm `release-assets.githubusercontent.com`;
      `keys::UPDATER` RỖNG tới 👤 khoá (mọi mô tả gói bị từ chối - fail closed)
- [x] M2 - Cầu nối FFI (tải có tiến trình/huỷ dạng stream) + nhận biết kênh lúc chạy (MSIX/Scoop/NSIS) + chạy bộ cài tách rời (Windows) -
      04/12: `integrity::install` (kênh theo đường dẫn tệp chạy - ADR-0011 2.2 sửa, kiểm lại SHA-256 ngay trước khi chạy, `setup.exe /S
      /UPDATE /RELAUNCH` tách rời, Scoop qua PowerShell ẩn chờ app thoát rồi mở lại `current\`), `api/update.rs` (`update_route`,
      `update_download` luồng `UpdateEvent` + `UpdateCancel`, `update_install`, `update_install_scoop`, `update_clean`; mã lỗi `update.*`);
      nhánh `cfg(windows)` do job build Windows của CI kiểm (máy agent không có target MSVC)
- [x] M3 - Modal: tiến trình (% + dung lượng) + **Huỷ**; lỗi ⇒ một câu + **Thử lại** + **Tải thủ công**; lưu `resume_route` rồi thoát;
      `--after-update` mở lại đúng màn hình + dọn tệp tạm; vi/en; test `apps/tmylink/test/update_install_test.dart` - 04/12: `AppUpdater`
      (`services/app_updater.dart`, tệp tạm `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Cache\update`), modal 4 bước (chờ/tải/cài/lỗi), kênh
      Store/không cài tại chỗ ⇒ mở trang; lưu thẻ khung chính `update.resume_tab` (đọc một lần); 9 test mới xanh
- [x] M3b - Biểu mẫu đang sửa dở (2.7 bước 4): modal khoá che biểu mẫu nên người dùng không lưu được ⇒ tự lưu nháp biểu mẫu (danh bạ,
      văn bản) trước khi chạy bộ cài và mở lại sau `--after-update`, hoặc hỏi bỏ thay đổi; test - 04/12: biểu mẫu ghi được duy nhất là
      văn bản (danh bạ chỉ nhập từ gói, không có biểu mẫu sửa); nháp nằm trong bảng `meta` của kho SQLCipher (`draft.rs`, không đồng bộ,
      không vào `.tsubak`, trần 64 KiB, tên ô chữ thường) - KHÔNG SharedPreferences bản rõ; `UnsavedWork` (AppScope) ghi nháp TRƯỚC bộ
      cài, ghi lỗi ⇒ không cài (`update.draft`), cài lỗi ⇒ bỏ nháp; mở app ⇒ `HomeShell` lấy nháp một lần, mở lại biểu mẫu + dải báo
      "chưa được lưu"; biểu mẫu bí mật (PIN, mật khẩu sao lưu, mã ghép) không ghi nháp; test `tests/draft.rs` (4) +
      `test/update_draft_test.dart` (7)
- [x] M4 (04/12, CI Windows xanh) - NSIS: `/UPDATE` chờ app đóng (60 giây), chống hạ cấp theo `DisplayVersion`, cài nguyên tử `$INSTDIR.tmylink-new`/`.tmylink-old` có bản lùi,
      `/RELAUNCH`; `test-install.ps1` thêm ca cập nhật N → N+1 + ca cùng phiên bản bị từ chối
- [x] M5 (04/12) - `release.yml` job `ky-cap-nhat` (Environment `release`) sinh + ký mô tả gói bằng `packaging/tools/mo_ta_goi.py`, đính vào
      Release; `scripts/tao-khoa-updater.sh` cho chủ dự án; mẫu ký từ công cụ qua được bộ kiểm của app (test Rust); phiếu DP-0005 không
      áp dụng (chưa có khoá nào từng phát hành); sync bộ quy ước 13.26.0
- [x] M6 (04/12) - khoá updater tạo theo ủy quyền của chủ dự án (chưa có bản sao lưu), khoá công khai `tmylink-updater-2026` ghim vào `integrity/keys.rs`
- [x] PR #22 chủ dự án duyệt, gộp 04/12 (`f562b3c`)
- [x] Test năm ca (a)-(e) mục 2.7; kiểm trên Windows thật (04/12, Windows 11, tài khoản thường, UAC bật, gói CI của `f26b0ae`): `test-install.ps1`
      đạt, không hộp thoại UAC, không cửa sổ trình cài. Chưa kiểm được: bấm **Cập nhật ngay** tải gói ký thật từ Release - cần hai bản phát
      hành có luồng này, kiểm ở bản thứ hai
- [x] `app-integrity.json` `silent_update: true`; cổng 5e hết LƯU Ý (04/12)
- [x] Vị trí cài (04/12, CI Windows xanh): NSIS `InstallDir "$LOCALAPPDATA\Programs\TsuMIND\${PRODUCT}"` (bản cài mới; bản cũ giữ chỗ qua `InstallDirRegKey`),
      lối tắt `$SMPROGRAMS\TsuMIND\${PRODUCT}.lnk` (gỡ cài xoá cả lối tắt cũ ở gốc), bộ đệm bản kê sang
      `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Cache\integrity` (bản kê đệm cũ bỏ được - lần chạy sau tải lại); cập nhật bảng mục 3d

**Nghiệm thu**: test (a)-(e) xanh trong CI, `check-standards.sh` mục 5e ĐẠT không lưu ý, bảng `ARCHITECTURE.md` mục 3d toàn "đạt"/"không
áp dụng". **Mô hình**: Opus (cập nhật, chữ ký, cài đặt)

### Phase BR-0001 - Bộ nhận diện thương hiệu từ `logo-tsutmylink.png` (chủ dự án giao 05/12/2026)

> 05/12 chiều: chủ dự án đã chép `logo-tsutmylink.png` (1024×1024 RGBA, nền trắng, biểu tượng xanh dương + vàng kim trên ô xanh đen bo góc
> ~515 px ở giữa, không có chữ) ⇒ làm ở phiên SAU, ngữ cảnh riêng. Chủ dự án chốt: website GIỮ hồng san hô (MAU-0001), logo giữ màu riêng.

- [x] Nhận ảnh gốc (05/12): theo BRAND_ASSETS 15.1 đặt ở `assets/brand/source/logo-tsutmylink.png` (không phải `site/public/brand/nguon/`),
      1024×1024, SHA-256 `ead34e0b…1448` ghi ở `assets/brand/README.md` + `brand.json` (dây chuyền từ chối ảnh lệch)
- [x] Tách nền (05/12): hai bản - **ô** (xoá nền trắng nối mép, giữ ô xanh đen) cho icon HĐH; **dấu** (khoá màu theo khoảng cách tới
      nền ô chuyển sắc, khử pha trộn) nền trong suốt cho giao diện. Ảnh gốc không có chữ ⇒ không cần cắt chữ
- [x] Vector hoá (05/12): ĐÃ THỬ vtracer - bệt màu, mất chuyển sắc, viền tối quanh nét vàng, 85 KB sau SVGO ⇒ dùng **ngoại lệ logo minh
      hoạ** mục 15.4 (raster nền trong suốt, `<picture>` AVIF → WebP → PNG); bằng chứng `assets/brand/bang-chung/raster-vs-vtracer.webp`
- [x] Một script sinh mọi bản (05/12): `site/scripts/brand-assets.mjs` + `assets/brand/brand.json`, chế độ `--check` chạy trong
      `website.yml` (74 tệp: favicon `.ico` 7 lớp + PNG, dấu 32/64/128 PNG/WebP/AVIF, PWA, maskable, apple-touch, `.ico` Windows 8 lớp,
      huy hiệu qua `ghep-huy-hieu.mjs`, MSIX, launcher Android, logo thanh bên app 1x/2x/3x); OG chụp lại bằng `tao-og.mjs`. Thay
      `site/scripts/tao-bieu-tuong.mjs` + `apps/tmylink/tool/tao-bieu-tuong.mjs` (đã xoá). Android adaptive + `monochrome` ⇒ P9
- [x] Thay dấu tạm (05/12): icon Windows/MSIX/Android/web + `Icons.hub_outlined` ở thanh bên app ⇒ logo thật (golden sinh lại bằng
      Flutter ghim); `manifest.webmanifest` giữ đường dẫn cũ (không đổi); tài liệu `docs/vi/PHAT-TRIEN.md` mục 5
- [x] Phiếu `WEB` cho website chính (ảnh thẻ `/apps`) - WEB-0008 (05/12, `~/projects/tsudev/logs/handover/20261205_WEB-0008_*`), đã nhắn `tsudev-5d` <!-- TMNC-EXCEPTION: đường thư mục máy + tên phiên thật -->

**Nghiệm thu**: một lệnh sinh lại toàn bộ biểu tượng từ một nguồn SVG (05/12: nguồn là ảnh gốc raster theo ngoại lệ 15.4, xem mục vector hoá); ảnh chụp trình duyệt sáng/tối + biểu tượng Windows sắc nét ở 16/32/256;
build website + Windows xanh. **Mô hình**: Sonnet (Opus khi vector hoá cần quyết định thẩm mỹ)

### Phase MAU-0001 - Đổi màu chủ đạo website + app sang tông tươi sáng (chủ dự án giao 05/12/2026)

> Màu lấy từ lớp `data-product="tmylink"` trong bộ quy ước (`.standards/tokens/products.css`, hiện đồng thau `#786740`) - repo này KHÔNG
> sửa `.standards/`. Chủ dự án chọn bảng màu cùng agent trước, rồi gửi phiếu `HD` sang `tsumind-standards`.

- [x] Chủ dự án chọn bảng màu 05/12: **hồng san hô** `#C9304F` (tối `#FF8FA3`, OKLCH H 14.8) (ưu tiên ý tưởng nữ tính của người lập ý tưởng `Tmy156`); kiểm tương phản WCAG AA (>= 4.5:1) sáng + tối,
      không trùng sắc độ sản phẩm khác (`contact` #AB437B, `files`, `lotus`, `compass`...)
- [x] Phiếu `HD-0037` XỬ LÝ 05/12 ở bộ quy ước `v13.44.0`: hồng san hô trượt cổng `check-products.mjs` (tối sát `danger`, sát TsuContact) ⇒
      chủ dự án chọn **hồng phấn trầm** sáng `#8A5D66` / tối `#CA98A1` (bảng sinh tự động). Lịch sử: phiếu ĐÃ GỬI 05/12 (`tsumind-standards/logs/handover/20261205_HD-0037_*`, nhắn `tsudev-standards-22`): đổi lớp `tmylink` (sáng + tối) + ghi chú bản sắc; chờ phát hành bộ quy ước <!-- TMNC-EXCEPTION: tên phiên thật -->
- [x] Sync bộ quy ước, kiểm website (`site/`) + app Flutter (bảng màu app lấy cùng mã), ảnh chụp trước/sau, deploy qua CI - 07/12: website đã
      hồng từ sync `v13.50.0`; app `gen_tokens.dart` → `products/tmylink.json`, 16 golden + ảnh/video website sinh lại (Flutter ghim 3.47.8)
- [x] Phiếu `WEB` cho website chính nếu thẻ `/apps` dùng màu sản phẩm - không cần: website chính lấy lớp `tmylink` từ bản sao `.standards`

**Nghiệm thu**: cổng màu của bộ quy ước ĐẠT, ảnh chụp sáng/tối, không còn mã màu chép tay ngoài `.standards`.

### Phase KP-0001 - Khôi phục repo gốc `Tmy156/LINK` (O9, ADR-0003 mục 2c; chủ dự án nhắc lại 05/12/2026)

> Máy agent không đăng nhập `Tmy156`, và agent không tạo hay đổi tên repo nào ở tài khoản đó ⇒ bước tạo repo do chủ `Tmy156` làm.
> 05/12 kiểm: `Tmy156/LINK` vẫn chuyển hướng sang `TsuTmyLINK/tsutmylink` (chưa có repo gốc); bundle `LINK-goc-d43627b.bundle` hợp lệ (`git bundle verify`).

- [x] 05/12 (chủ dự án chọn cách bàn giao qua Transfer): agent tạo repo Private tạm `tsumind-tsudev/LINK`, đẩy đúng 67 commit gốc (tác giả <!-- TMNC-EXCEPTION: tên tài khoản GitHub thật (lịch sử) -->
      100% `Tmy156`), đỉnh trên GitHub `d43627b17e6c` khớp bundle; Pages chưa bật
- [x] 05/12 chủ dự án đã gửi Transfer `tsumind-tsudev/LINK` ⇒ `Tmy156` (API trả 202, repo vẫn tên cũ khi chờ chấp nhận) <!-- TMNC-EXCEPTION: tên tài khoản GitHub thật (lịch sử) -->
- [x] 05/12 chủ `Tmy156` đã chấp nhận: `Tmy156/LINK` (Private, chủ `Tmy156`), 67 commit tác giả `Tmy156`, đỉnh `d43627b` khớp bundle
- [ ] Khôi phục giao diện + tính năng gốc: bật GitHub Pages (nguồn `main` `/`, địa chỉ mặc định `tmy156.github.io/LINK/`, KHÔNG `CNAME` `xanuicam.vn`)
      CHỈ khi O2 xong (trang tính đổi quyền) hoặc chủ `Tmy156` chọn đặt commit gỡ 2 link nhạy cảm lên đỉnh; kiểm bằng trình duyệt
- [x] Kiểm `TsuTmyLINK/tsutmylink` không bị ảnh hưởng (remote máy trỏ tên mới, CI PR #26 xanh); ghi ADR-0003 mục 2d

**Nghiệm thu**: `gh api repos/Tmy156/LINK` trả đúng repo gốc, 67 commit khớp SHA; trang gốc mở được (nếu bật Pages) không còn link nhạy cảm.

### Phase HD-0007 - Đổi tên cũ của hệ sang TsuMIND/tsumind.com (phiếu HD-0007, NAMING_CONVENTION.md mục 21)

**Nghiệm thu**: `NAMING_LEGACY=full NAMING_STRICT=1 .standards/scripts/check-naming.sh` đạt và chạy trong CI (job `Quy ước`).

- [x] 05/12: đổi tên trong `.gitignore`, `AGENTS.md`, README, chú thích mã, `site/public/theme.js`; tên chuẩn `TsuScan`; giữ theo mục 21.2
      (tên tài khoản GitHub thật, lịch sử `logs/`, ADR, bản sao nguyên văn của bộ quy ước) qua `allowlist-legacy.txt` + `TMNC-EXCEPTION`;
      bật cổng trong `ci.yml`
- [ ] Khi `https://tsumind.com/.well-known/tsumind/versions.json` (+ `.sig`, `versions-jwks.json`) trả `200` (website chính dựng - phiếu
      HD-0007 của repo `tsumind`): đổi `MANIFEST_URL`/`SIGNATURE_URL` (`integrity.rs`) + chú thích `keys.rs` (`network-egress.json` chỉ ghi host `tsumind.com` - không đổi),
      gỡ `TMNC-EXCEPTION`, gom vào bản phát hành kế tiếp. Đổi thẳng, không cầu nối (mục 21.1)

### Phase P9 - Phát hành Android

Thiết kế: ADR-0012 (kênh `github` APK + `PackageInstaller`, kênh `play` AAB + In-App Updates; mã dựng không thấy khoá). M1-M5 gộp ở PR #40 (08/12).

- [x] M1 - ADR-0012 + chia mốc (08/12)
- [x] M2 - Lõi Rust: `Target::AndroidArm64`/`AndroidUniversal`, cầu `update_download(target)` + `update_checked_path`, test mọi đích chỉ nhận
      mô tả của mình (08/12)
- [x] M3 - Cập nhật một chạm Android (chuyển từ Phase DP-0003): Kotlin `UpdateBridge` mỗi flavor (`PackageInstaller` + so chứng thư/`versionCode`;
      In-App Updates `IMMEDIATE`), `AndroidAppUpdater` Dart, modal xử lý `apk`/`play`/huỷ ở màn hệ điều hành/chưa cho phép cài; test Dart + JVM (08/12)
- [x] M4 - Gradle: flavor `github`/`play`, R8 + `shrinkResources`, `REQUEST_INSTALL_PACKAGES` chỉ ở `src/github`, thư viện Play chỉ ở `play` (08/12)
- [x] M5 - `release.yml`: job `android` (không bí mật) + ký lại bằng `apksigner`/`jarsigner` ở `ky-cap-nhat`, đối chiếu vân tay ghim, mô tả gói
      ba đích, kiểm `versionCode`; `flutter.yml` dựng hai flavor release + test Kotlin; `mo_ta_goi.py --dich`; `scripts/tao-keystore-android.sh` (08/12)
- [x] M6 - Hồ sơ: `docs/store/google-play.md` thêm quyền theo kênh, `docs/security/masvs-l2.md` (đối chiếu MASVS L2 theo mã thật), trang Tải
      về website thêm APK (phiếu WEB), `app-integrity.json`/`THREAT_MODEL.md` thêm Android (08/12): Tải về tự hiện khối Android + lệnh
      `apksigner` + vân tay khi Release có APK (khuôn `android-*` trong `packaging/package.json`); `app-integrity.json` đã khai `android`/`play`
      từ P8 - không đổi; THREAT_MODEL bản 10 (T27 cập nhật APK, T28 chuỗi cung ứng khoá APK). MASVS L2 **CHƯA ĐẠT** PLATFORM-3 (`FLAG_SECURE`)
      ⇒ P11; modal "Phiên bản không chính thức" Android ⇒ P11. Phiếu WEB (Android `sap-co` ⇒ `co`) gửi website chính KHI Release có APK (M7)
- [x] M7 - 👤 chủ dự án: `./scripts/tao-keystore-android.sh apk` (sao lưu `age -p` bắt buộc) - XONG 08/12, ghim vân tay PR #43 ⇒ phát hành bản Windows +
      Android kế tiếp (gom HD-0029, HD-0018, HD-0025); kiểm cài thật trên máy Android qua `adb` (P12 làm đầy đủ)
      - 09/12: `v26.12.0803` ĐÃ CÔNG BỐ (Latest, chủ dự án chốt agent công bố, bỏ qua quét VirusTotal + cài thử điện thoại): Windows + APK arm64/
        universal; agent kiểm SHA-256, vân tay APK, chữ ký mô tả gói, `gh attestation` ĐẠT. 0801/0802 dừng do định dạng apksigner 37 (PR #49/#50).
        Sau công bố: HD-0029 mục 7, phiếu WEB-0012, `kenh:cai` + trang Tải về có Android (PR #52, đã triển khai). Cài thật Android qua `adb` ⇒ P12.

**Nghiệm thu**: APK/AAB theo ABI, minSdk 23, targetSdk mới nhất Play yêu cầu, keystore ở GitHub Secrets (không bao giờ
ở repo), KHÔNG chứng thực gửi máy chủ (Play Integrity bị cấm - ADR-0008 2.2/2.5), toàn vẹn theo `APP_INTEGRITY.md` v2, quyền tối thiểu (`POST_NOTIFICATIONS`, `NEARBY_WIFI_DEVICES` khi đồng bộ,
`CAMERA` khi quét QR), mục Data safety khai đúng (không thu dữ liệu), hồ sơ cửa hàng theo `STORE_SUBMISSION.md`; kiểm
OWASP MASVS L2. **Mô hình**: Opus

Ghi chú DP-0010 (06/12/2026): bản Android sẵn sàng TRƯỚC 26/12/2026 ⇒ chỉ phát hành GitHub Releases (APK), phần Play làm ở Phase
`⏰ Play Console` dưới. Manifest gộp release đã gỡ `READ_EXTERNAL_STORAGE` suy ra từ camerax; minSdk thật là 26 (`build.gradle.kts`).
Khoá upload Play: `./scripts/tao-keystore-android.sh upload` ở Phase `⏰ Play Console` (release.yml tự bỏ AAB khi chưa có).

### Phase ⏰ Play Console (sau 25/12/2026) - lần nộp đầu (phiếu DP-0010, `STORE_SUBMISSION.md` mục 4.1.1)

> `MUST NOT` gửi bản/sửa hồ sơ/đổi bất kỳ trường nào trên Play Console trước 26/12/2026. Điều kiện bắt đầu: P9 xong (AAB ký, cập nhật
> một chạm Android) VÀ ngày >= 26/12/2026.

- [ ] `docs/store/google-play.md` khớp ĐÚNG bản gửi: chạy lại `processReleaseMainManifest` của AAB gửi, đối chiếu quyền + `network-egress.json`
- [ ] Đọc lại trang trợ giúp Google (Data safety 10787469, xoá tài khoản 13327111, chuẩn bị duyệt 9859455, quyền nhạy cảm 9888170, User Data
      10144311) trong chính phiên gửi, sửa cột "Ngày đối chiếu chính sách"; chốt ghi chú Data safety (a) bản kê, (b) HEAD giám sát
- [ ] Xác nhận với phiên `tsumind` (phiếu) website chính không ghi log định danh theo yêu cầu bản kê - điều kiện để khai "không thu thập"
- [ ] Báo trước 👤 (app, phiên bản/thẻ, danh sách trường sẽ điền, thời lượng) ⇒ chờ xác nhận ⇒ mở trình duyệt, 👤 tự đăng nhập
- [ ] Agent điền theo bảng mục 2, đọc lại từng màn sau khi lưu; trước "Gửi để xem xét"/"Phát hành" tóm tắt và chờ 👤 đồng ý trong phiên
- [ ] Ghi `logs/store/google-play.md` (ngày, giá trị đã khai, mã bản, trạng thái duyệt) + `logs/STATE.md`; bị từ chối ⇒ chép nguyên văn lý
      do, AKB `issue` (tag `store-submission`) + phiếu `KN` cho bộ quy ước

**Nghiệm thu**: bản trên Play khớp hồ sơ trong repo; Data safety "không thu thập, không chia sẻ" có căn cứ ghi ở `google-play.md`; không
lưu cookie/phiên đăng nhập vào repo. **Mô hình**: Opus

### Phase P11 - Gia cố bảo mật + pháp lý

**Nghiệm thu**: rà THREAT_MODEL theo mã thật; kiểm OWASP ASVS L2 (phần áp dụng) + MASVS L2; fuzz dài; `cargo vet`/`deny`
sạch; chính sách quyền riêng tư + điều khoản theo Luật An ninh mạng 2025, Luật Bảo vệ dữ liệu cá nhân 2025, Nghị định
13/2023, chính sách Google Play / Microsoft Store / Apple (`LEGAL_COMPLIANCE.md`); báo cáo trong `docs/security/`.
**Mô hình**: Opus

Ghi chú 09/12/2026: NĐ 13/2023 đã bị NĐ 356/2025/NĐ-CP thay thế hoàn toàn từ 01/01/2026 (`LEGAL_COMPLIANCE.md` V2) ⇒ căn cứ là
Luật BVDLCN 91/2025/QH15 + NĐ 356/2025 + Luật An ninh mạng 116/2025/QH15. Apple: DỪNG (ADR-0009) ⇒ chỉ ghi "không áp dụng".

- [x] M1 - Android `FLAG_SECURE`: **bật mặc định, cho tắt** (chủ dự án chốt 09/12/2026) - công tắc "Cho phép chụp màn hình" ở Cài đặt,
      tắt đòi PIN khi đã đặt khoá app; test widget + JVM; MASVS PLATFORM-3 ⇒ Đạt
- [x] M2 - Modal "Phiên bản không chính thức" Android (`APP_INTEGRITY.md` 2.3): so SHA-256 chứng thư ký lúc chạy với vân tay ghim lúc dựng
      (`data/android/apk-signing-cert.sha256`); kênh `play` thêm vân tay Play App Signing ở Phase `⏰ Play Console` (tới lúc đó kênh
      `play` không kiểm - không khoá nhầm); bản debug không kiểm; Windows: không áp dụng (C6 - không ký Authenticode)
- [x] M3 - Rà THREAT_MODEL theo mã thật (bản 11) + rà lại `docs/security/masvs-l2.md`
- [x] M4 - OWASP ASVS L2 phần áp dụng (app cục bộ + website tĩnh): `docs/security/asvs-l2.md`
- [x] M5 - Fuzz dài: 5 đích, mỗi đích >= 30 phút tại máy + đối chiếu lượt fuzz lịch 10 phút trên CI; ghi số lượt/lỗi
- [x] M6 - Chuỗi cung ứng + mật mã: `cargo vet` (khởi tạo `supply-chain/`, nhập kiểm định công khai, miễn trừ có lý do) chạy trong CI;
      `cargo deny`/`audit` sạch; kiểm chéo định dạng SQLCipher v4 bằng CLI độc lập (rủi ro tồn đọng mục 4)
- [x] M7 - Huy hiệu (C1 CHẶN bởi giấy phép độc quyền - 👤 chọn, xem `docs/certification/openssf-best-practices.md`): `scorecard.yml` (C2, action ghim SHA) + soạn hồ sơ OpenSSF Best Practices (C1, chưa nộp)
- [x] M8 - Pháp lý (bản nháp xong; 👤 O5 duyệt câu chữ chuyển checklist P12): trang `privacy` + `terms` theo V1/V2/V6 + chính sách Google Play / Microsoft Store; bảng đối chiếu
      `docs/security/phap-ly.md`; chủ dự án duyệt câu chữ (O5)
- [x] M9 - Báo cáo tổng `docs/security/bao-cao-p11.md`, PR, AKB

### Phase VK-0001 - Đưa tsutmylink vào bản kê phiên bản chung (phiếu WEB-0012 mục 6, 09/12/2026) - ✅ XONG 09/12 (PR #58)

Bản kê `tsumind.com/.well-known/tsudev/versions.json` (đo 09/12) CHƯA có `tsutmylink` ⇒ cổng phiên bản trong app (T25) không bao giờ thấy bản <!-- TMNC-EXCEPTION: URL bản kê thật tới khi website chính phục vụ /.well-known/tsumind/ (Phase HD-0007) -->
mới: không khoá nhầm (đúng thiết kế "không chắc ⇒ không khoá") nhưng cũng KHÔNG nhắc/khoá bản cũ có lỗ hổng. Làm trước P12.

- [x] Đưa `VERSIONS_RAISE_TOKEN` vào Environment `versions` (09/12: Environment RIÊNG, chỉ `main` + thẻ `v*`, không người duyệt - `release` có người duyệt sẽ chặn lượt tự động; nạp bằng `gh secret set -f <tệp env>`, không in) - kế hoạch gốc: Environment `release` (token ĐÃ có trên máy `~/.config/tsumind/versions-raise.env`, kiểm 09/12; agent nạp
      `set -a; . <tệp>; set +a` rồi `gh secret set --env release` qua stdin, không in) - chủ dự án ủy quyền 09/12; mẫu bước: `tsudisk` `release.yml`
- [x] (09/12: workflow RIÊNG `kenh-phat-hanh.yml` - sự kiện `release: published` + lịch 6 giờ + chạy tay, công cụ `packaging/tools/nang_ban_ke.py` + 9 test; lý do: Release của `release.yml` luôn NHÁP ⇒ trang 404 ⇒ máy chủ từ chối; đường công khai `POST tsumind.com/api/versions/raise/tsutmylink/github`) - kế hoạch gốc: `release.yml`: sau khi công bố Release, bước `POST /api/pipeline/versions/tsutmylink/<kênh>` (máy chủ đo URL Release trước khi nhận),
      lỗi ⇒ job đỏ; không in token; theo mẫu repo website chính (phiếu WEB-0012)
- [x] Kiểm: bản kê có `tsutmylink` (kênh + nền tảng `windows`, `android`), app bản cũ hiện huy hiệu/modal đúng (test `integrity.rs` với bản kê thật)
      - 09/12: chạy tay ⇒ `đã nâng: github -> 26.12.0803`; `versions.json` production có `tsutmylink.channels.github` (latest + recent + url
        Release); máy chủ chỉ nâng cấp kênh (không `platforms`) ⇒ áp cho cả `windows` + `android`. Lượt chạy lại ⇒ `bỏ qua`. Test
        `ban_ke_production_tai_va_kiem_duoc` (`--ignored`) thêm kiểm: 26.12.0201 bị khoá trên Windows + Android, bản mới nhất mở - ĐẠT

**Nghiệm thu**: lượt phát hành kế tự nâng bản kê; `versions.json` production có `tsutmylink`. **Mô hình**: Opus (workflow phát hành, làn C)

### Phase HD-0127 - Logo mới không nền, không chữ (phiếu HD-0127, chủ dự án ủy quyền thiết kế 10/12/2026)

- [x] Logo vector mới (vòng vuông lồng vòng tròn, xanh dương + vàng) 3 bản Tối/Sáng/adaptive; mọi icon website + app sinh lại
- [x] Cổng `check-logo-nen.py` trong `website.yml`; sync bộ quy ước `13.75.0`
- [x] Phiếu `WEB-0021` cho website chính (thẻ `/apps`) - PR #70 gộp 10/12

**Nghiệm thu**: cổng logo đạt trong CI, `brand-assets.mjs --check` khớp, golden xanh, phiếu `WEB` đã gửi.

### Phase MAU-0002 - Đổi màu chủ đạo sang xanh dương + vàng (chủ dự án giao 10/12/2026) - LÀM TRƯỚC bản phát hành kế

> Yêu cầu: tươi sáng, trẻ trung, năng động; hợp môi trường nhà nước, tinh thần chuyển đổi số chuyên nghiệp, vẫn đẹp và có dấu ấn
> sản phẩm cá nhân. Thay hồng phấn trầm của MAU-0001. Hướng đề xuất: chính xanh dương `#1F6FEB`, nhấn vàng `#F2B000` (khớp logo mới).

- [x] Phiếu `HD` ở bộ quy ước đổi `tokens/products/tmylink.json` (repo này KHÔNG sửa `.standards/`); bộ quy ước chạy cổng
      `check-products.mjs`. Rủi ro cần xử lý: xanh dương sát `tsumind` (H 249) và `guard` (H 273); vàng sát màu cảnh báo - vàng chỉ
      làm màu nhấn/trang trí, không làm chữ trên nền sáng, không dùng cho trạng thái
- [x] Sync bộ quy ước; website (`site/`), app Flutter (`tool/gen_tokens.dart`), `manifest.webmanifest` `theme_color`, màu logo nếu
      bảng chốt khác màu logo hiện tại
- [x] Sinh lại golden + ảnh/video website + ảnh OG bằng Flutter ghim 3.47.8; ảnh trước/sau Sáng + Tối cho chủ dự án xem
- [x] Phiếu `WEB` cho website chính (màu thẻ `/apps`); gộp chung được với phiếu logo của HD-0127

- [x] Nút "Nhập / Xuất tệp" có chữ ở Sổ văn bản; vạch vàng (`highlight`, chỉ trang trí) dưới tiêu đề mỗi màn (chủ dự án chốt 10/12)
- [x] Website chỉ liệt kê nền tảng đang phát triển (chủ dự án chốt 10/12, phiếu `HD-0151`)
- (dời sang Phase UI-51) Chuẩn app 5.1 phần còn lại (kính mờ thanh đầu/menu/hộp thoại, bóng `app.shadow-*`): chờ widget `tsumind_ui` (`HD-0138`)

**Nghiệm thu**: tương phản WCAG AA hai giao diện (axe-core trong CI), golden + website xanh, chủ dự án duyệt ảnh. **Mô hình**: Sonnet

Làm thêm trong Phase này: sync bộ quy ước `13.79.0`; hai cổng CI mới (`check-nen-tang-dung.py` - HD-0185; `check-logo-nen.py
--css` + icon maskable - HD-0163); sửa ảnh website mất logo ở thanh bên (có từ HD-0127).

### Thứ tự còn lại (làm từ trên xuống)

1. ~~**PH-KE**~~ XONG 13/12 (`v26.12.1201`) - phát hành bản Windows + Android kế (gom MAU-0002, HD-0106, HD-0127): nâng phiên bản, thẻ, kiểm tệp, công bố,
   `kenh:cai`, Scoop. Nghiệm thu HD-0163 trên máy thật (icon Windows, khay, launcher Android) là 👤.
2. ~~**PN1**~~ XONG 15/12 (PR #81) - phiếu nhận 13-15/12 (sync `13.95.2`, HD-0209, KN-0057, HD-0211, KN-0061) - mục dưới.
3. **PN2** - HD-0214 tự mở lại app sau cập nhật (Windows + Android) - LÀM TRƯỚC bản phát hành kế.
   ~~**PH-KE2**~~ XONG 23/12 (`v26.12.2301` Latest) - phát hành `v26.12.2301`: gom mọi thay đổi từ 12/12 (75 commit: PN1/PN2, DK1b, VB1, QT3, chế độ Đơn vị TẮT ở bản
   phát hành vì không có `TMY_UNIT`); nâng phiên bản, thẻ, Environment `release`, kiểm tệp, công bố, `kenh:cai` + deploy website, Scoop. Nguyên
   nhân trễ: phát hành chỉ chạy khi có người nâng phiên bản + thẻ, không Phase nào giữ "bản kế" sau PH-KE ⇒ phiếu bộ quy ước tự phát hành.
4. **VB1** - thùng rác + chọn nhiều dòng.
5. **VB2** - lịch sử sửa văn bản.
6. **VB3** - in sổ đăng ký văn bản.
7. **UI-51** - kính mờ, bóng theo `app.*` bằng widget `tsumind_ui` (CHỜ bộ quy ước phát hành gói, HD-0138).
8. **P11 còn lại / P12** - nghiệm thu đa thiết bị + v1.0.0.

### Phase PN1 - Phiếu nhận 13-15/12/2026 (sync bộ quy ước `13.95.2`)

- [x] Rà sâu định kỳ (`gh-ra-quet.sh`): 1 vi phạm = lượt `Dependabot Updates` đỏ cũ (css-what đã `fixed`) - lý do ở THREAT_MODEL mục 4.
- [x] Sync `13.95.2` (`check-standards.sh` đạt; token `tmylink` không đổi).
- [x] HD-0209: bộ chọn Sáng / Tối / Hệ thống, nhãn "Hệ thống"; cổng `check-giao-dien-app.py` trong `ci.yml`; test đo tương phản
  `test/tuong_phan_dieu_huong_test.dart` (NavigationBar + NavigationRail, hai chế độ).
- [x] KN-0057: `androidx.biometric:biometric:1.4.0`; `BiometricText` + `AndroidAuthMessages` tiếng Việt.
- [x] HD-0211: `release.yml` chạy `nang-ban-ke.py --kiem-da-noi` ở job đầu; `kenh-phat-hanh.yml` thêm `--kiem-sau` + Issue khi lệch (repo
  không có job `nang-latest` - Release nháp); `update_gate.unofficial_test` = `device_guard_test.dart` - CHỈ phủ Android; **Windows = "na"**: bản GitHub chưa ký Authenticode (O4,
  chi phí 0) nên chưa có cơ chế cục bộ, khoá `unofficial_test` chỉ nhận một chuỗi (đã góp ý bộ quy ước trong phiếu HD-0211). Có chứng thư
  ⇒ thêm kiểm `WinVerifyTrust` + test Windows. Android lỗi đọc chứng thư ⇒ `false` (đóng an toàn, `GuardRules.officialReading`).
- [x] KN-0061: không có luồng nâng quyền (NSIS `RequestExecutionLevel user`) ⇒ chỉ ghi nhận.
- [ ] 👤 thử thật: KN-0057 trên máy ảo/máy Android 9 có vân tay; HD-0211 cài bản cũ ⇒ modal ⇒ "Cập nhật ngay" (gom vào P12).

**Nghiệm thu**: `check-standards.sh` mục 5e không còn LƯU Ý luật F/G; `flutter analyze` + `flutter test` xanh; CI xanh. **Mô hình**: Sonnet

### Phase PN2 - HD-0214: tự mở lại app sau cập nhật

- [x] Windows: bộ cài NSIS chạy im lặng từ cập nhật một chạm ⇒ mở lại `tmylink.exe` đúng một lần (chỉ khi app tự cập nhật) - đã có từ
  DP-0003 (`/RELAUNCH` + `--after-update`); 15/12 thêm nhật ký lỗi mở lại + kiểm "đúng một lần" và "người dùng tự chạy bộ cài thì không
  tự bật app" trong `test-install.ps1` (CI cài thật).
- [x] Android: kết quả phiên `PackageInstaller` gửi tới `InstallResultActivity` (`PendingIntent.getActivity`), dự phòng
  `MY_PACKAGE_REPLACED`; `Relaunch` chỉ mở khi bên cài là chính app, trong 5 phút, đúng một lần (mẫu tsuscan). Receiver cũ giữ cho phiên do
  bản <= 26.12.1201 mở.
- [x] Mở lại đúng màn đang dùng (thẻ + nháp biểu mẫu - có từ DP-0003, dùng chung hai nền tảng); lỗi mở lại ⇒ logcat / `Logs\cap-nhat.log`.
  Android dọn APK tạm ở mỗi lần mở app.
- [x] Test luồng mở lại (`UpdateRulesTest.tuMoLaiChiKhiChinhAppCapNhatDungMotLan`) + `app-integrity.json` `update_gate.relaunch`.
- [ ] 👤 thử thật "cập nhật từ bản N-1 ⇒ tự mở lại, đúng màn hình, dữ liệu còn" trên Windows + Android rồi ghi `device_check` (cổng
  luật H đã xanh nhờ lượt đo máy ảo PN3 - việc này VẪN còn). Bản N-1 trên Android là 26.12.1201 (receiver cũ `InstallResultReceiver`); thử lần hai
  từ bản PN2 lên bản sau để kiểm đường activity trung chuyển.
  Thử thêm: rời app khi đang tải, bấm HOME ở màn xác nhận, chia màn hình, máy chưa cấp quyền thông báo (PN3).
  Chọn máy Android 14+ (giới hạn mở activity từ nền), thử cả ca huỷ ở màn xác nhận: phải về lại app, không rơi ra màn hình chính.

**Nghiệm thu**: luật H đạt, test xanh, 👤 thử thật cập nhật từ bản N-1. **Mô hình**: Opus lập phương án (nhiều nền tảng), Sonnet thực thi

### Phase PN3 - LO-0041: Android 15+ chặn tự mở lại sau cài đè

- [x] `PendingIntent` kết quả cài cho phép mở activity phía bên tạo (API 34+); màn xác nhận cài hiện trên Android 16
- [x] `MY_PACKAGE_REPLACED` ⇒ thông báo "Đã cập nhật - chạm để mở lại", cùng luật `Relaunch`; mở app thì gỡ; không `startActivity` từ receiver
- [x] Đo máy ảo Android 16 (xác nhận, huỷ, cài xong, chạm thông báo, cài qua adb không báo) + `device_check`; sync `v13.98.0`
- [x] Rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa: app ở nền lúc tải xong thì chờ quay lại mới `commit` + lưới bỏ phiên kẹt 60 giây / 3 phút (trước đó modal kẹt
  vĩnh viễn), câu "Đang cài đặt" riêng cho Android, intent mở lại dạng MAIN/LAUNCHER
- [x] CI xanh, gộp PR (#88, 16/12; rà lượt 3 ĐẠT)

**Nghiệm thu**: luật H đạt; test xanh; đo Android 15+ đạt. Thử máy thật với gói ký thật: gom ở PN2/P12. **Mô hình**: Opus

### Phase GV1 - Sổ văn bản theo mẫu "Bảng theo dõi, đôn đốc thực hiện văn bản giao việc" (chủ dự án 15/12/2026, ADR-0015)

- [x] ADR-0015 + THREAT_MODEL T32-T36 + phiếu `XD-0068` (bộ quy ước - ngoại lệ) + `HD-0216` (`ubnd` - client OIDC, API giao việc)
- [x] Lõi: `Document` thêm `leader`, `co_departments`, `expected_output`, `remark`; migration `0005_giao_viec.sql` (lược đồ v5); `.tsubak`
  v4 ⇒ v5 nâng tự động có kiểm; test migration + khôi phục bản cũ (15/12, `khoi_phuc_ban_sao_luu_v4_vao_v5`)
- [x] Nhập bảng tính: dò dòng tiêu đề (20 dòng đầu), đọc mọi trang tính cùng tiêu đề, tách "Số, ký hiệu & Ngày tháng", chuẩn hoá trạng thái
  ghi nhầm ở cột sản phẩm, bỏ dòng trống/chữ ký; nhận diện đủ 11 tiêu đề của mẫu; xuất CSV/XLSX có 4 cột mới; test bằng tệp giả cùng khuôn
  (15/12, `nhap_mau_bang_theo_doi_don_doc`; tệp kỳ vọng `tests/mau/tabular/ky-vong/` sinh lại: chỉ thêm 4 trường rỗng + 4 cột xuất)
- [x] FFI + app: biểu mẫu văn bản có 4 trường mới, tìm kiếm theo lãnh đạo chỉ đạo; `flutter analyze` + `flutter test` xanh (15/12)

**Nghiệm thu**: `cargo test` + `cargo clippy -D warnings` + `flutter test` xanh; nhập tệp giả cùng khuôn mẫu đơn vị ra đúng số dòng/trường.
**Mô hình**: Opus (ADR) → Sonnet

### Phase DK1 - Độ khẩn + tệp đính kèm trên máy (chủ dự án 15/12/2026, ADR-0016) - làm trước GV2

- [x] ADR-0016 + THREAT_MODEL T12/T37
- [x] Lõi: lược đồ v6 (độ khẩn Thường/Khẩn/Hoả tốc, bảng tệp đính kèm), nâng `.tsubak` v4/v5, nhãn nhập/xuất bảng tính
- [x] FFI + app: khu "Tệp đính kèm" ở biểu mẫu thêm/sửa (tải lên, mở, lưu ra máy, xoá), nhắc văn bản mật, "Độ khẩn"
- [x] CI xanh (gồm build Windows + Android), rà độc lập, gộp PR (#85, 15/12)
- [ ] 👤 Thử thật: mở PDF/Word đính kèm trên Windows (Chế độ bảo vệ) và Android

**Nghiệm thu**: `cargo test`, `cargo clippy -D warnings`, `flutter analyze`, `flutter test` xanh. **Mô hình**: Opus

### Phase DK1b - Chính sách tiếp nhận tệp: 7 loại + trần theo loại (chủ dự án 15/12/2026, ADR-0017) - trước bản phát hành kế

- [x] ADR-0017 (thay một phần ADR-0016 mục 2.2) + bảng mọi đường nhận tệp của app + THREAT_MODEL T37
- [x] Lõi: danh sách trắng đóng PDF/DOCX/XLSX/DOC/XLS/JPG/PNG, trần riêng (30/20/20/10/10/10/10 MiB), 100 MiB/văn bản; kiểm cấu trúc
  ZIP (thư mục trung tâm, không giải nén) và mục thư mục OLE; lỗi `attachment.active_content` (macro, ActiveX, JavaScript/Launch/tệp
  nhúng PDF), `attachment.document_full`; test đủ ca (đuôi giả, .docm/.xlsm đổi đuôi, .jar đổi đuôi, tệp mật khẩu, chữ "Macros" trong
  nội dung không bị tính, `#xx` trong tên PDF)
- [x] FFI `AttachmentLimits.kinds` + `max_document_bytes`; app kiểm đuôi + trần của loại trước khi đọc tệp; hộp chọn chỉ 7 loại; chữ
  gợi ý và thông báo lỗi nêu trần + cách sửa; `rust_bridge_test` đối chiếu bảng trần Dart = lõi
- [x] CI xanh, rà độc lập opus (làn C - đụng kiểm tệp không tin cậy), gộp PR (#86, 15/12; rà lượt 1 KHÔNG ĐẠT - PDF quét bị từ chối nhầm, lượt 2 ĐẠT CÓ GÓP Ý - đều đã sửa)
- [ ] 👤 Thử thật: đính kèm PDF ký số của hệ thống tỉnh, .docx/.xlsx/.doc/.xls thật, ảnh điện thoại - không bị từ chối nhầm

**Nghiệm thu**: `cargo test`, `cargo clippy -D warnings`, `flutter analyze`, `flutter test` xanh. **Mô hình**: Opus

### Phase DK2 - Tệp đính kèm trong sao lưu + đồng bộ - ⏸ DỪNG 21/12/2026 (thay bởi TT6, ADR-0022)

> Mã đã làm nằm ở nhánh `dk2/dinh-kem-sao-luu-dong-bo` (commit `27b7463`, KHÔNG gộp): đồng bộ tệp qua TsuLink không còn cần. Phần dùng lại ở
> TT6: kênh Android chọn tệp theo luồng (`FileBridge.kt`, `FileRules.kt` + test), kẹp giấy ở bảng văn bản, dung lượng tệp ở Cài đặt.
> Các mục dưới đây không làm tiếp.

- (dừng) ADR bổ sung: `.tsubak` kèm tệp (trần cỡ mới), truyền tệp qua TsuLink theo khúc, kiểm SHA-256; tệp nhận từ khôi phục/đồng bộ
  đi lại qua cùng bộ kiểm ADR-0017 (`classify`) - không tin máy gửi
- (dừng) Thực thi + test; Cài đặt hiện dung lượng tệp; bảng văn bản có biểu tượng kẹp giấy; bỏ câu "chỉ lưu trên máy này"
- (dừng) Android: chọn tệp đính kèm qua kênh riêng trả URI, đọc cỡ (`OpenableColumns.SIZE`) trước khi đọc nội dung (rà độc lập DK1 mục 3)

**Nghiệm thu**: khôi phục và đồng bộ hai máy giữ nguyên tệp. **Mô hình**: Opus

### Phase GV2 - Bảng đôn đốc + xuất đúng mẫu + mốc nhắc - ✅ XONG 16/12/2026 (PR #90)

> Chủ dự án chốt 16/12/2026: bảng đôn đốc là lựa chọn thứ ba "Đôn đốc" cạnh "Đến | Đi" ở Sổ văn bản; đầu trang bảng theo dõi CHỈ lấy
> từ gói cấu hình (tên đơn vị; phần gói chưa có - cơ quan cấp trên, địa danh - để trống, chức danh người duyệt theo mẫu).

- [x] Lõi + FFI (16/12, commit `92af919`): `tabular::tracking` xuất XLSX đúng mẫu (11 cột A-K, mỗi cán bộ một trang tính, quốc hiệu, kỳ
  tháng/quý/năm, khối chữ ký, tô quá hạn/sắp hạn, cố định tiêu đề, khổ A4 ngang), nhập lại được; lọc `leader`/`department`/`no_due`;
  `document_values` cho ô lọc; test lõi + FFI xanh

- [x] Bảng đôn đốc: lọc theo lãnh đạo chỉ đạo / phòng chủ trì / chuyên viên; nhóm Quá hạn, Đến hạn <= 3 ngày, Chưa có hạn, Đang xử lý
  (16/12: lựa chọn "Đôn đốc" ở Sổ văn bản, mọi hướng, mặc định việc còn mở, cột lãnh đạo/phòng/chuyên viên luôn hiện; `follow_up_test.dart`)
- [x] (giao diện) Mục "Xuất bảng theo dõi (mẫu đơn vị)" ở bảng đôn đốc: chọn kỳ tháng/quý/năm, đầu trang lấy tên đơn vị từ gói cài gần nhất
- [x] Xuất XLSX đúng mẫu: quốc hiệu, tên đơn vị (từ gói cấu hình), kỳ theo dõi (tháng/quý/năm), dòng tiêu đề, mỗi cán bộ một trang tính,
  khối chữ ký; tô màu quá hạn/sắp hạn; cố định dòng tiêu đề; chống chèn công thức (T21)
- [x] Mốc nhắc chọn được (mặc định 3 ngày, 1 ngày, đúng hạn) + nhắc "chưa có hạn"; thông báo chỉ số đếm (T20)
  (16/12: nhắc đúng mốc thay vì dồn mỗi ngày trong khoảng "trước N ngày"; khoá cũ `lead_days` chuyển thành {N, 1, 0}; quá hạn vẫn
  nhắc hằng ngày; chưa có hạn: thứ Hai hằng tuần, có công tắc; `reminders_test.dart`)
- [x] Thao tác nhanh: đổi trạng thái/ghi sản phẩm/gia hạn từ bảng; chọn nhiều (gộp với VB1)
  (16/12: menu dòng ở mọi chế độ của Sổ văn bản - `quick_actions.dart`, ghi qua `update` như biểu mẫu, "Đã xong" ghi ngày xong;
  chọn nhiều + ghi cả lô một giao dịch thuộc VB1 như PLAN đã gộp - không làm ở GV2; `follow_up_test.dart`)
- [x] Gom từ GV1: chọn trang tính ở màn xem trước nhập (trang "Tổng hợp" trùng tiêu đề), trần tổng dòng chỉ tính trang được lấy
  (16/12: lõi `plan_import_sheets` + `Table::sheet_rows`, trần nhập `MAX_ROWS` trên trang được chọn, trần đọc thô `MAX_RAW_ROWS` =
  2 x `MAX_ROWS` (T32); FFI `check_import`/`commit_import` nhận `sheets`; màn xem trước có ô chọn trang, "Tổng hợp" mặc định bỏ)
- [x] `xlsx` xuất mở bằng `openpyxl` trong CI (tiêu chí nghiệm thu) - 16/12: test lõi `ghi_tep_mau_cho_openpyxl` ghi tệp khi có
  `TMY_XLSX_MAU_DIR`, `scripts/kiem-xlsx-openpyxl.py` kiểm đầu trang, tiêu đề, cố định dòng, A4 ngang, màu quá hạn/sắp hạn, không công
  thức (cả sổ văn bản); bước CI ở `rust.yml` (openpyxl từ apt Ubuntu)

**Nghiệm thu**: test golden bảng đôn đốc, test nội dung ô tệp xuất (mở bằng `openpyxl` trong CI), test lập lịch nhắc. **Mô hình**: Sonnet

### Phase GV3-GV5 (cũ: đăng nhập và đồng bộ với hệ thống UBND) - ❌ HUỶ 16/12/2026

Chủ dự án 16/12/2026: tsutmylink tách biệt hoàn toàn khỏi dự án UBND. Chưa có dòng mã nào của ba Phase này được viết. Thay bằng nhóm Phase QT
bên dưới (ADR-0019). GV1-GV2 (sổ văn bản theo mẫu, trên thiết bị) không bị ảnh hưởng. Nội dung cũ xem lịch sử git và ADR-0015.

## Trang quản trị + Danh bạ tập trung (chủ dự án 16/12/2026, ADR-0019) - làm theo thứ tự QT0 → QT5, rồi QT7

> Mục tiêu: quản trị viên quản lý tài khoản và sửa "Danh bạ hệ thống" trên website quản trị; mọi máy chạy app thấy cùng một danh bạ, không ai phải
> nhập gói cấu hình. Sổ văn bản, nhắc việc, tệp đính kèm vẫn chỉ ở thiết bị. Không liên quan hệ thống UBND.

### Phase QT0 - Cổng kiến trúc và bảo mật (trước mọi mã sản phẩm)

- [x] ADR-0019; phiếu `XD` gửi bộ quy ước (ngoại lệ ADR-0008); phiếu `HD` gửi `ubnd` (tách, rút `HD-0216` + `HD-0218`)
- [x] Bộ quy ước ghi ngoại lệ cho máy chủ riêng + danh bạ tải qua mạng; xử lý dòng tsutmylink trong ADR-0035 - ADR-0037, `v13.101.0` (16/12, `XD-0075` ⇒ `HD-0226`; ADR-0019 đã sửa cho khớp)
- [x] THREAT_MODEL (bản 12, T38-T50): chiếm tài khoản quản trị, lộ khoá ký danh bạ, bản phát giả/cũ, leo quyền, CSRF/XSS, dò đường đăng nhập, lộ CSDL; đóng T33-T36
- [x] Spike đo: Argon2id không đạt (≥ 82 ms / hạn 10 ms) ⇒ chỉ passkey; D1 cho phiên + kiểm toán có chuỗi băm đạt; số đo ở `docs/security/qt0-spike.md`, nền tảng chốt ở ADR-0019
- [x] Chốt cách áp luật hai người khi phát hành, ngân sách giới hạn tần suất (ADR-0019 mục 2.3) (hai tên miền đã chốt ở ADR-0037 mục 4)
- [x] Rà độc lập opus kiến trúc bảo mật (lượt 1 KHÔNG ĐẠT ⇒ sửa thiết kế; lượt 2 ĐẠT CÓ GÓP Ý ⇒ đã đưa vào ADR-0019)

**Nghiệm thu**: bốn điều kiện ADR-0019 mục 2.7 đều đạt, có bằng chứng. **Mô hình**: Opus

### Phase QT1 - Nền máy chủ

- [x] `admin/` (SPA) + `admin/worker/` (API), TypeScript `strict`, D1 có migration đánh số, hợp đồng API viết trước - 17/12: `admin/{web,worker,migrations,openapi.yaml}`, migration `0001` (kiểm toán chỉ-thêm có chuỗi băm), `/healthz`
- [x] Môi trường thử tách production; CI: typecheck, test, lint, quét phụ thuộc; deploy qua GitHub Actions, Environment `production-may-chu` (từ 26/12)
      - 17/12: D1 + tên miền hai môi trường đã dựng (XD-0076), deploy production qua `admin.yml` (run 49882559830), biến `ADMIN_DEPLOY_ENABLED=true`
- [x] Header an toàn (CSP chặt, HSTS), `noindex`, log có cấu trúc không chứa bí mật hay dữ liệu cá nhân - 17/12: `worker/tieu-de.ts`, `worker/log.ts` (danh sách trắng trường), test
- [x] (17/12 nghiệm thu thật cả hai môi trường: không JWT ⇒ 302, Service Token `/healthz` 200, `/` và `/api` 403, `workers.dev`/URL xem trước tắt) Cloudflare Access phủ cả tên miền kể cả `/api`; Worker kiểm JWT của Access trước cả tệp tĩnh (test ca thiếu/sai/hết hạn/không tải được khoá); tắt `workers.dev`, `*.pages.dev`, URL xem trước
- [x] Khai trọn khối `signed_feed` (kể cả `hosts` và `admin_egress`) trong `network-egress.json` ở PR đầu tiên có mã nhắc hai máy chủ; trang đăng nhập khai ở `.central-login-allow` kèm lý do `ADR-0037` - 17/12: `check-network-egress.sh` ĐẠT

**Nghiệm thu**: trang quản trị rỗng + `/healthz` chạy trên môi trường thử, CI xanh. **Mô hình**: Sonnet

### Phase QT2 - Tài khoản, passkey, phân quyền

- [x] Tạo tài khoản chủ đầu tiên bằng lệnh một lần; mời người dùng bằng liên kết một lần có hạn; không tự đăng ký
- [x] Đăng nhập chỉ bằng passkey (`userVerification: required`, ≥ 2 passkey trước khi được phát hành); phiên phía máy chủ, xem và thu hồi từng phiên; chống CSRF
- [x] Màn quản lý tài khoản: tạo, sửa, khoá, xoá mềm + khôi phục, cấp lại/thu hồi passkey, gán vai trò (KHÔNG làm loại "người dùng app", ADR-0019 mục 2.5)
- [x] Bốn vai trò theo ADR-0019 mục 2.3, mặc định từ chối; xác thực lại trong 5 phút cho thao tác nhạy; giới hạn tần suất theo bảng ADR-0019 mục 2.3; email Access = tài khoản đăng nhập
- [x] Test: ma trận vai trò × hành động (cả ca 403), hết hạn phiên, dùng lại liên kết mời, phát lại thử thách WebAuthn, sai `origin`/`rpId`, vượt trần tần suất

**Nghiệm thu**: ma trận quyền đạt 100%, không API nào trả dữ liệu khi chưa đăng nhập; rà độc lập opus ĐẠT. **Mô hình**: Opus

> XONG 17/12/2026 (nhánh `qt2/tai-khoan-passkey`): 70 test; rà độc lập opus 3 lượt (KHÔNG ĐẠT, KHÔNG ĐẠT, ĐẠT CÓ GÓP Ý, góp ý đã sửa). Chưa thử trên staging và thiết bị thật (làm cùng nghiệm thu QT1).

### Phase QT2b - Xác thực quản trị chỉ bằng Cloudflare Access (chủ dự án 17/12/2026, ADR-0020) - mã + test xong ở nhánh `qt2b/access-only`, chờ 👤 Access + spike

> Lý do (chủ dự án duyệt và ủy quyền chọn phương án 17/12): đăng nhập passkey riêng sau Access làm quản trị chậm; mục tiêu "chỉ cần cấu hình Access hoàn chỉnh, một tài khoản như email quản trị phụ vào
> là làm được mọi cấu hình". `XD-0077` HOÀN THÀNH 17/12 (bộ quy ước `v13.105.0`, ADR-0037 mục 2.3.1 L3-A/L6-A).

- [x] Duyệt ADR-0020 (chủ dự án 17/12); đồng bộ bộ quy ước `v13.105.0`
- [ ] 👤 Làm đủ runbook `QUAN-TRI-HA-TANG.md` mục 3a cho staging + production: ứng dụng Access thứ hai `/nhay/*` phiên 15 phút, tắt One-time PIN cả hai ứng dụng, MFA độc lập của Access nếu có, bật 2 bước mọi email; gửi hai `aud` nhạy (không phải bí mật) để điền `ACCESS_AUD_NHAY`
- [x] Rà opus ADR-0020 + THREAT_MODEL bản 13 trước khi sửa mã (ĐẠT CÓ GÓP Ý; góp ý đã đưa vào ADR-0020 mục 2.3-2.5 và mã)
- [ ] Spike (staging, cần 👤 ở bước trên): `iat` là lúc đăng nhập IdP hay lúc Access cấp lại từ phiên chung; `amr`/`auth_time`; cookie hai ứng dụng cùng host. Ghi vào ADR-0020 mục 2.6 (không đạt tiêu chí ⇒ ghi rủi ro chấp nhận ở 2.4). CHẶN deploy production (17/12: production đã deploy trước khi spike - BG-0019 mục 2; nay CHẶN bản phát danh bạ production đầu tiên VÀ đơn vị thật đầu tiên)
- [x] Mã: danh tính từ JWT (`worker/danh-tinh.ts`), CSRF header `x-tmy-yeu-cau` + Origin + `Sec-Fetch-Site`, đường nhạy `/nhay/api/` (`aud` riêng + `iat` ≤ 15 phút, 403), băm hành động mọi thao tác nhạy, gỡ passkey/mời/phiên/thử thách, người phát hành không còn đòi passkey, tăng tập người phát hành cũng cần duyệt khi hai người bật, chống trùng email Gmail
- [x] Giao diện: thêm người = email + vai trò; bỏ màn đăng nhập/kích hoạt/passkey; cột "Vào gần nhất (phiên Access)"; chuyển trang `/nhay/xac-nhan` khi phiên nhạy hết hạn
- [x] Migration `0005` chỉ thêm cột `thay_luc` (không phá huỷ - CI áp migration trước deploy); `tao-chu-dau-tien.mjs` ghi thẳng chủ hoạt động, khẩn cấp có `--email-cu`
- [ ] Migration `0007` (0006 đã dùng cho `gan_don_vi`, TT2 mốc B) gỡ bảng passkey/lời mời/phiên/thử thách - PR sau, khi production chạy ổn ≥ 7 ngày + sao lưu D1 (runbook mục 6)
- [x] `kiem-cau-hinh.mjs` (ACCESS_AUD_NHAY bắt buộc khi deploy, không giao/trùng AUD) + runbook mục 3a, 4, 5, 6
- [x] Test (215): ma trận vai trò × hành động, CSRF, đường nhạy sai `aud`/`iat`, open redirect, email lạ, khoá, luật hai người tăng/giảm, đề nghị gắn vân tay đích; rà opus độc lập trên diff 2 lượt (CHƯA ĐẠT ⇒ sửa C1 ⇒ ĐẠT CÓ GÓP Ý, góp ý đã làm)
- [x] ADR-0019 L3/L6 trỏ ADR-0020, THREAT_MODEL bản 13, bỏ "2 passkey" ở QT7; `huong-dan.astro` không nói về trang quản trị (không cần sửa)

**Nghiệm thu**: email quản trị phụ (vd. `dev...@gmail.com`) được thêm bằng một thao tác ở Access + một thao tác ở màn Tài khoản, vào trang, soạn nháp, phát hành
và khôi phục KHÔNG phải đăng ký hay chạm passkey; không JWT ⇒ 302; đường nhạy với phiên Access cũ > 15 phút ⇒ đòi đăng nhập lại; rà opus ĐẠT. **Mô hình**: Opus → Sonnet

### Phase QT3 - Quản lý Danh bạ hệ thống trên web

> Phương án duyệt 17/12, chia 3 PR (chi tiết: phiếu BG-0013). PR1 bộ kiểm liên kết Rust → WASM: XONG (#104). PR2 dữ liệu + API + giao diện soạn nháp: XONG (nhánh `qt3/danh-ba-soan-nhap`, rà opus ĐẠT CÓ GÓP Ý, đã sửa B/C/E). PR3a định dạng tệp + vector chữ ký + khung Worker ký: XONG (nhánh `qt3/worker-ky`). PR3b phần máy chủ: XONG (nhánh `qt3/phat-hanh-api`: migration 0004, API phát hành/khôi phục/duyệt/đóng băng, Worker ký đọc D1 + ghi R2, 144 test). PR3b-ui: XONG (nhánh `qt3/phat-hanh-ui`: tab Phát hành một cột theo bố cục chủ dự án chọn 17/12). PR3c hạ tầng STAGING: XONG 17/12 (nhánh `qt3c/worker-ky-staging`: bucket `tsutmylink-danhba-thu` + `danhba-tmylink-thu.tsumind.com`, khoá thử, binding `DB`/`KHO`/`KY`, cổng cấu hình, `kiem-ban-phat.mjs`, runbook `KHOA-KY-DANH-BA.md`, cả hai Worker staging đã deploy). Nghiệm thu staging bằng giao diện ĐẠT 17/12 (phát, sửa, khôi phục: bản 1-4, BG-0020). Còn: production (khoá do chủ dự án sinh, bucket, binding) ở PR riêng trước QT7.

- [x] Mô hình dữ liệu: nhóm (tên, biểu tượng, thứ tự) và mục (tên, mô tả, URL, từ khoá tìm, thứ tự, ẩn/hiện); nhập một lần từ `packs/*.json` hiện có
- [x] Giao diện thêm, sửa, xoá mềm, kéo sắp thứ tự, tìm kiếm; máy chủ từ chối phát hành mục app không mở được (bộ kiểm cú pháp của app: `http://`, `userinfo`, `xn--`...), IP riêng, miền nội bộ, token trong tham số
- [x] Luồng nháp → xem trước đúng như trong app → bảng khác biệt → phát hành → khôi phục phiên bản cũ (phát lại nội dung cũ với số MỚI)
- [x] (staging 25/12/2026; production chờ 👤 cặp khoá ký) Worker ký riêng (service binding, không route) sinh bản phát một tệp, tự cấp số phát hành + chữ ký Ed25519 bằng khoá riêng của danh bạ; luật hai người + đóng băng khẩn cấp có test ca hỏng; phục vụ tĩnh có `ETag` tại `danhba-tmylink.tsumind.com` (không đường ghi)
- [x] Test vector chữ ký dùng chung cho Worker và lõi Rust (PR3a: `admin/ky/dinh-dang.ts`, `crates/tmylink-core/src/directory.rs`, `crates/tmylink-core/tests/danh-ba-ky-vectors.json`)

**Nghiệm thu**: sửa một link trên môi trường thử, phát hành, tải bản phát bằng `curl` và kiểm chữ ký đạt; khôi phục về bản trước đạt. **Mô hình**: Opus → Sonnet

### Phase QT3c - Giao diện trang quản trị hoàn chỉnh (chủ dự án chốt hướng 17/12/2026, sau PR QT2b)

> Yêu cầu chủ dự án: giao diện chuyên nghiệp, đủ cấu trúc của một hệ thống web có liên kết chặt chẽ, an toàn, bảo mật; màu chủ đạo theo website
> `tmylink.tsumind.com` (token `data-product="tmylink"`: xanh `#0148CB` sáng / `#4785FF` tối, nhấn vàng `#F2B000`, bo góc 4-8 px, font Inter + Chivo Mono).
> Làm SAU khi PR #114 (QT2b) gộp, trên nhánh riêng. Giao diện/bố cục: chủ dự án duyệt mẫu trên staging trước khi gộp.

- [x] Dùng chung token của website (`.standards/tokens/tokens.css` + `products.css`, `data-product="tmylink"`), chế độ sáng/tối theo hệ thống, tương phản AA
- [x] Khung ứng dụng: thanh bên (Danh bạ, Phát hành, Tài khoản, Nhật ký) + thanh trên (tên môi trường, người đang đăng nhập, vai trò, đăng xuất), phù hợp điện thoại
- [x] Danh bạ: nhóm theo bộ, thẻ mục có biểu tượng/mô tả/miền như trong app Flutter, tìm kiếm, trạng thái nháp/đã phát hành, bảng khác biệt trước khi phát hành
- [x] Tổng quan: bản đang phát hành (số, hạn, người ký), nháp chờ duyệt, đề nghị đang chờ, tình trạng chuỗi kiểm toán
- [x] Nhật ký kiểm toán đọc được: BẢNG NHÃN tiếng Việt cho mã hành động (`tai_khoan.tao_chu_dau_tien` -> "Tạo tài khoản Chủ hệ thống", `danh_ba.nhap_tu_goi` -> "Nhập danh bạ từ gói"...),
      người thực hiện (`lenh-mot-lan` -> "Lệnh quản trị một lần"), đối tượng hiện TÊN/EMAIL thay cho `tk:<id>`; GIÁ TRỊ LƯU không đổi (nằm trong chuỗi băm), chỉ đổi phần hiển thị; mã lạ -> hiện nguyên mã + chú thích
- [x] Biểu ngữ môi trường: staging có dải màu "MÔI TRƯỜNG THỬ - không phải dữ liệu thật", production không có; tiêu đề tab khác nhau
- [x] An toàn giao diện giữ nguyên: CSP không `unsafe-inline`, không thư viện ngoài có mạng, font/ảnh tự phục vụ (ADR-0008), favicon, không lỗi console
- [x] Trợ năng: nhãn, focus, điều hướng bàn phím, đọc màn hình; test giao diện + chụp ảnh đối chiếu hai chế độ màu

> 17/12/2026 (nhánh `qt3c/giao-dien-quan-tri`): mã xong cả 8 mục; chủ dự án DUYỆT giao diện 17/12, còn rà opus + gộp PR #117. "Hạn" của bản phát KHÔNG hiện ở Tổng
> quan vì định dạng tệp danh bạ (QT3) không có trường hạn. Đo cục bộ bằng dữ liệu mẫu, 5 tab x sáng/tối x 1280/390 px: không lỗi console/CSP, không
> tràn ngang, axe không còn vi phạm tương phản/nhãn.

**Nghiệm thu**: chủ dự án duyệt ảnh chụp staging (sáng/tối, máy tính/điện thoại); không còn mã máy trên màn hình; `npm run check` xanh; không lỗi console. **Mô hình**: Sonnet (Opus rà bảo mật CSP)

### Phase QT4 - App dùng danh bạ tập trung, bỏ bước nhập gói cấu hình

- [x] Lõi Rust: tải, kiểm chữ ký bằng hai khoá ghim (số phát hành so theo từng khoá; nhận bản ký khoá dự phòng ⇒ bỏ hẳn khoá cũ), chống hạ phiên bản, giới hạn kích thước, giữ bản tốt cuối; fuzz bộ đọc bản phát
      - 17/12 (PR #120 ĐÃ GỘP): `tmylink-core::directory::{content,store,feed}`, fuzz `directory_read`; khoá THỬ staging ghim, `feed::PRODUCTION = None` tới khi có cặp khoá production (QT7);
        mục 2 phải có cổng chặn bản dựng phát hành dùng `feed::STAGING`
- [ ] Bộ cài mang sẵn một bản danh bạ; kiểm bản mới khi mở app và định kỳ (khối `signed_feed` đã khai từ QT1)
      - 17/12 (nhánh `qt4/muc-2-ffi-lich-kiem`): FFI `api/system_directory.rs`, `SystemDirectoryController` (mở app, mỗi 6 giờ, quay lại sau ≥ 30 phút),
        `Feed::bundled` + test bản kèm phải kiểm đạt bằng khoá ghim; cổng: `TMY_DANHBA_NGUON=thu` chỉ dựng được ở debug (khẳng định hằng + bước CI).
        PR #122 ĐÃ GỘP. Còn: tệp bản kèm thật (cần khoá production, QT7); nối giao diện ở mục 3-4
- [x] Nâng cấp từ máy đang dùng gói: ghép mục trùng (giữ ghim, giữ cờ giám sát khi URL không đổi), mục lạ thành mục riêng trên máy
      - 18/12 (nhánh `qt4/muc-3-ghep-danh-ba`): `directory::apply` + migration 0007: bản phát ở bảng riêng không đồng bộ, lựa chọn ở `settings`, mọi màn đọc view
        `directory_systems`. App ghép khi mở kho, có bản mới, sau khi nhập gói, đồng bộ, khôi phục (ADR-0019 mục 2.4 điểm 7, phần làm rõ)
- [x] Giao diện: gỡ nút "Nhập gói cấu hình" khỏi màn Danh bạ, sửa trạng thái trống; nhập tệp chuyển vào Cài đặt > Nâng cao; dấu báo liên kết đổi tên miền
      - 18/12 (nhánh `qt4/muc-4-giao-dien`): XONG phần gỡ nút nhập gói khỏi tiêu đề + trạng thái trống (nút "Kiểm tra lại" gọi `SystemDirectoryController.check`),
        nhập tệp ở Cài đặt > "Nâng cao: gói cấu hình đơn vị", 5 golden danh bạ cập nhật.
      - 20/12: dấu báo liên kết đổi tên miền: lõi nhớ tên miền đã thấy (`danhba_seen`), thẻ báo "Tên miền mới", mở phải xác nhận. Không cần so riêng với mục gói đang
        ẩn: mục gói chỉ ghép khi trùng liên kết nên tên miền của nó đã nằm trong `danhba_seen`
- [x] Tìm kiếm dùng từ khoá của bản phát (`tu_khoa`, 18/12 cùng mục 3)
- [x] (20/12) Trường "Tên đơn vị" trong Cài đặt cho bảng theo dõi xuất Excel (thay nguồn từ gói cấu hình), điền sẵn từ gói đã cài
- [x] Bản phát không bật được giám sát, không khai được dải IP riêng; URL của mục đổi ⇒ cờ giám sát tắt lại (test: `tests/system_directory.rs`, 18/12)

**Nghiệm thu**: máy mới cài thấy danh bạ ngay không thao tác gì; sửa trên web thì máy Windows + Android thật thấy ở lần kiểm kế; chế độ máy bay vẫn mở được danh bạ; nâng từ bản đang phát hành không mất mục nào. **Mô hình**: Opus → Sonnet

### Phase QT5 - Giám sát và vận hành

- [x] Bảng tổng quan cho quản trị: phiên bản danh bạ đang phát, lần phát gần nhất, đăng nhập thất bại (không kiểm link từ phía máy chủ, ADR-0019 mục 2.6).
      Trang đếm người bị từ chối sau Access; đăng nhập hỏng ở chính Access xem ở nhật ký Cloudflare (không gọi API Cloudflare từ Worker)
- [x] Nhật ký kiểm toán: xem, lọc, xuất; chỉ-thêm
- [x] Sao lưu D1 mã hoá + diễn tập khôi phục; runbook xoay khoá ký danh bạ + diễn tập trước ra mắt; sổ tay sự cố (khoá tài khoản, thu hồi phiên, rút bản phát) + runbook cửa khẩn cấp (`CONTROL_PLANE.md` mục 3); thời hạn giữ và cách xoá tài khoản quản trị (`LEGAL_COMPLIANCE.md`)
- [x] Số liệu chỉ lấy phía máy chủ quản trị; app không gửi telemetry
- [ ] 👤 Lượt diễn tập trên staging thật và bản sao lưu production đầu tiên (`docs/runbooks/DIEN-TAP-QT5.md`)

**Nghiệm thu**: diễn tập "tài khoản biên tập bị chiếm" từ phát hiện tới khôi phục danh bạ đúng, có biên bản. **Mô hình**: Opus → Sonnet

### Phase QT6 - Đăng nhập trong app cho người dùng - ↪ THAY bởi TT2 + TT4 (chủ dự án 21/12/2026, ADR-0022)

Chủ dự án mở lại 21/12/2026: đăng nhập không để xem danh bạ (vẫn công khai, không định danh) mà cho dữ liệu công việc của đơn vị.

### Phase QT7 - Gia cố, pháp lý, ra mắt

- [x] Rà độc lập opus toàn luồng (web quản trị → bản phát → app), sửa hết phát hiện mức cao: 25/12/2026 ở `3bb679f`, 0 cao, 5 vừa, 5 thấp; đã sửa hết phần sửa
  được bằng mã, phần còn lại ghi rõ ở THREAT_MODEL T42-T44, T47, T50 (PR #198, `bba03cb`, rà opus 2 lượt)
- [ ] 👤 Trước bản danh bạ production đầu tiên: sinh CẶP khoá ký (đang dùng + dự phòng ngoại tuyến, runbook `KHOA-KY-DANH-BA.md` mục 3). Người duyệt
  cho lượt deploy đã có từ 26/12/2026 (Environment `production-may-chu`)
- [ ] Cập nhật Quyền riêng tư, Điều khoản, trang Bảo mật, hướng dẫn sử dụng (kể cả hướng dẫn cho quản trị viên), An toàn dữ liệu kênh `play`
- [ ] Nếu đã có người phát hành thứ hai: bật cờ hai người trước bản danh bạ production đầu tiên; chưa có thì ghi rủi ro một người (T38) vào biên bản ra mắt
- [ ] Production: tạo tài khoản chủ thật (👤 theo ADR-0020: một email quản trị theo quyết định 17/12, mục 2.4; bật 2 bước, làm đủ runbook `QUAN-TRI-HA-TANG.md` mục 3a), phát bản danh bạ đầu tiên, rồi mới phát hành bản app có QT4
- [ ] Phiếu `WEB` cho website chính

**Nghiệm thu**: quản trị viên thật sửa một link trên production và người dùng thật thấy thay đổi, không cần ai hỗ trợ kỹ thuật. **Mô hình**: Opus → Sonnet

## Hệ thống tập trung: tài khoản phân quyền, đồng bộ thời gian thực, đôn đốc (chủ dự án 21/12/2026, ADR-0022) - làm theo thứ tự TT0 → TT8

> Mục tiêu: mọi máy của một đơn vị thấy cùng dữ liệu công việc ngay khi có thay đổi, theo đúng quyền của từng tài khoản; lãnh đạo theo dõi
> trễ hạn và đôn đốc tới máy người xử lý tức thì. Kiến trúc: Worker API + mỗi đơn vị một Durable Object (SQLite) + R2 mã hoá lớp ứng dụng
> (ADR-0022 mục 2.2). **Cổng ngoài**: bộ quy ước sửa ADR-0008/ADR-0037 (phiếu `XD`) trước bản phát hành app có đăng nhập; tới lúc đó TT1-TT6
> chạy staging với dữ liệu giả. Phase VB1-VB3 làm SAU TT4 và trên dữ liệu máy chủ (thùng rác, lịch sử sửa lấy từ nhật ký lệnh).
> Văn bản mật: giữ chặn ở app VÀ máy chủ (ADR-0022 mục 2.7).

### Phase TT0 - Cổng kiến trúc, bảo mật, pháp lý (trước mọi mã) - ✅ XONG 21/12/2026 (phần trong repo; bộ quy ước chưa trả lời `XD-0088`)

- [x] ADR-0022 (21/12/2026): dữ liệu lên máy chủ, kiến trúc, tài khoản + kích hoạt thiết bị, ma trận quyền, giao thức đồng bộ, đôn đốc, văn
  bản mật, tệp, pháp lý, phân phối, phương án đã loại
- [x] `THREAT_MODEL.md` T52-T61 (leo quyền ngang, chiếm thiết bị, mã kích hoạt, lộ dữ liệu tập trung, bản đệm sau thu hồi, đôn đốc giả/spam,
  lộ qua thông báo đẩy, từ chối dịch vụ, văn bản mật, phát lại lệnh)
- [x] Phiếu `XD-0088` gửi bộ quy ước xin sửa ADR-0008 + ADR-0037 mục 2 điểm 2; báo repo tsulink phiếu `XD-0087` không còn cần cho tsutmylink
- [x] Đặc tả `docs/api/` (21/12): OpenAPI các điểm cuối, đặc tả đồng bộ (thông điệp có `v`, lệnh, sự kiện, thu hồi, mã lỗi), ma trận quyền dạng bảng
  máy đọc được (`docs/api/quyen.json`) - nguồn sinh test cho TT2
- [x] Sơ đồ dữ liệu (`docs/DATA_MAP.md`, 21/12): trường nào, ở đâu, ai thấy, giữ bao lâu, xoá thế nào - đầu vào cho hồ sơ NĐ 356/2025 (O6)

**Nghiệm thu**: đặc tả + ma trận quyền đủ để viết test trước mã; phiếu `XD` đã gửi. **Mô hình**: Opus

### Phase TT1 - Nền máy chủ API (staging) - ✅ XONG 21/12/2026 (nghiệm thu staging ĐẠT; 👤 token CI staging để bật deploy tự động)

- [x] `server/` (TypeScript `strict`, Workers): Worker `tsutmylink-api` + Durable Object `DonVi` (lưu trữ SQLite, `locationHint: "apac"`),
  lược đồ + migration trong DO, bảng `thay_doi` (`seq`), nhật ký kiểm toán chỉ thêm; D1 định tuyến thiết bị ⇒ đơn vị (21/12: lược đồ v1 đủ
  mọi bảng của `dong-bo.md`; lệnh `tao_van_ban`, `sua_thong_tin_so` với quyền đọc thẳng `quyen.json`, trộn theo trường, idempotency, phụ thuộc
  lỗi trong lô; kiểm toán nối chuỗi băm, trigger chặn sửa/xoá; 51 test trong runtime Workers)
- [x] Môi trường staging `api-thu-tmylink` tách hẳn production; giới hạn tần suất (thiết bị, tài khoản, đơn vị); trần thân yêu cầu; tiêu đề
  bảo mật; lỗi không lộ chi tiết (21/12: Worker/DO/D1/R2/namespace riêng; đường `/thu/*` chỉ staging + secret, T62; production chưa dựng)
- [x] CI: typecheck, lint, test (`vitest` + pool Workers), deploy staging khi gộp `main`, production chỉ qua Environment `production-may-chu` (từ 26/12);
  action ghim SHA (21/12: `.github/workflows/api.yml`; deploy staging bật bằng `API_STAGING_DEPLOY_ENABLED` sau khi 👤 cấp token CI vào
  Environment `staging` - runbook `API-HA-TANG.md` mục 2 bước 8; tới lúc đó deploy staging chạy tay từ máy, tầng 1).
  `network-egress.json` khai miền API ⇒ **dời sang TT4** (lúc app gọi API lần đầu): cổng `check-network-egress.sh` chưa có khoá cho API trung
  tâm, chờ bộ quy ước trả lời `XD-0088`; TT1 không có mã app nào gọi mạng mới.
- [x] Sao lưu DO hằng ngày mã hoá `age` lên R2 riêng + kịch bản khôi phục (dựa QT5) (21/12: Alarm của từng DO lúc 02:30 giờ VN thay Cron -
  gói Free hết 5 cron; nạp vào DO mới + so băm; T63; production khôi phục qua trang quản trị ở TT2)

**Nghiệm thu**: lệnh giả tạo/sửa văn bản qua staging, `seq` tăng đúng, kiểm toán ghi đủ, khôi phục từ bản sao lưu ra đúng dữ liệu. **Mô hình**: Opus → Sonnet

**Kết quả 21/12/2026**: `server/scripts/nghiem-thu-thu.mjs` trên `api-thu-tmylink.tsumind.com` ĐẠT 16/16 mục (tạo, sửa, trộn, `409`, quyền,
idempotency, `seq` 8 ⇒ 11, 5 lệnh vào kiểm toán kể cả bị từ chối, chuỗi băm toàn vẹn, sao lưu + giải mã ở máy + khôi phục cùng băm, bản bị sửa bị từ chối).

### Phase TT2 - Tài khoản, kích hoạt thiết bị, phân quyền - 🟡 mốc A (máy chủ) XONG 21/12, còn mốc B (giao diện trang quản trị)

> Chia hai mốc: **A - máy chủ** (nhánh `tt2/tai-khoan-kich-hoat-quyen`): bộ kiểm quyền, kích hoạt + phiên, cổng RPC `QuanTriApi`, neo kiểm toán,
> test ma trận, nghiệm thu staging ĐẠT 23/23 (`server/scripts/nghiem-thu-thu.mjs`). **B - trang quản trị**: màn đơn vị/bộ phận/tài khoản/thiết
> bị/mã QR gọi `QuanTriApi` qua service binding, gắn tài khoản trang quản trị ⇒ tài khoản `quan_tri` của đơn vị, nút khôi phục production sau
> ứng dụng Access nhạy. Quyết định mốc A: phiên + thách thức + định tuyến mã ở D1 (Worker kiểm nhanh), khoá công khai + trạng thái ở DO (DO
> quyết, kiểm lại mọi lệnh); thu hồi thiết bị GIỮ dòng phiên để phiên cũ trả `401 thu_hoi` + `xoa_ban_dem` (không phải `chua_dang_nhap`);
> "5 lần sai mỗi mã" áp cho mã ĐÚNG gửi khoá hỏng (mã sai không gắn được với mã nào - chặn bằng 60 bit + 10 lần/15 phút/IP); không chuyển bảng
> sang `STRICT` (phải dựng lại bảng có trigger, CHECK đã chặn kiểu ở cột quan trọng; xét lại khi có migration lớn).
> Rà độc lập opus PR #137 (ĐẠT CÓ GÓP Ý) đã xử lý: khôi phục áp lại trạng thái an ninh của DO cũ; khoá tài khoản ⇒ `thu_hoi` như thu hồi thiết
> bị; bộ phận chủ trì của lãnh đạo phụ trách phải trong phạm vi; huỷ kích hoạt trả lại mã; đặc tả đếm sai mã. Chuyển đi: 👤 quản trị đơn vị tự
> cấp danh tính để đọc văn bản (T64 rủi ro còn lại - chọn báo thiết bị mới và/hoặc vai trò thấy rộng do chủ hệ thống duyệt); đối chiếu neo D1
> với chuỗi trong DO (lúc nạp sao lưu + giám sát) ⇒ TT8.

- [x] (staging 25/12/2026; 👤 còn duyệt bố cục tab Đơn vị) Trang quản trị (sau Access): đơn vị, bộ phận, tài khoản, vai trò, phụ trách bộ phận; cấp mã kích hoạt (QR + 12 ký tự, 24 giờ, băm);
  danh sách thiết bị, thu hồi; khoá tài khoản (21/12 mốc A: máy chủ xong - `server/src/quan-tri.ts` (`QuanTriApi`: `danhSachDonVi`, `taoDonVi`,
  `tongQuan`, `lenh` [sua_co_cau, tao/sua/khoa_tai_khoan, cap_ma_kich_hoat, thu_hoi_thiet_bi], `nhatKy`, `khoiPhuc`), 11 test; **còn mốc B**:
  giao diện + service binding `API` ở `admin/wrangler.jsonc` + bảng gắn tài khoản trang quản trị ⇒ `quan_tri` đơn vị) (22/12 mốc B: mã XONG -
  nhánh `tt2/moc-b-quan-tri-don-vi`: `admin/worker/don-vi.ts` 10 đường, `lenh-don-vi.ts` dùng chung băm, D1 `0006_gan_don_vi`, tab "Đơn vị"
  `admin/web/don-vi.ts` + QR `uqr@0.1.3`, 20 test mới; **còn**: gộp PR, deploy staging từ máy (áp 0006), nghiệm thu thật trên staging,
  👤 duyệt bố cục tab Đơn vị. Việc gỡ bảng passkey ghi ở 0005 dời sang migration **0007**)
- [x] Kích hoạt + đăng nhập bằng khoá thiết bị (ký thách thức, phiên 10 phút ràng buộc thiết bị); tối đa 3 thiết bị; thu hồi đóng WebSocket
  ngay (21/12: `server/src/phien.ts`, `khoa-thiet-bi.ts`, migration D1 `0003`, lược đồ DO V3; 14 test; `dongKetNoi` đóng 4401/4409 theo nhãn
  thiết bị - WebSocket chấp nhận + gắn nhãn ở TT3)
- [x] Bộ kiểm quyền duy nhất ở DO (từng bản ghi, từng trường, mặc định từ chối) sinh từ `docs/api/quyen.json` (TT1 đã có `server/src/quyen.ts`
  đọc thẳng tệp cho văn bản - mở rộng mọi đối tượng + điều kiện `nguoi_nhan`, `nguoi_tai_len`, `thap_hon`, `ban_than`) (21/12: mọi đối tượng
  xem + hành động, điều kiện lạ/thiếu mô tả ⇒ nạp lỗi; `chieuTaiKhoan` ẩn trường chỉ quản trị)
- [x] Lãnh đạo CÓ phụ trách tạo văn bản: bắt buộc bộ phận chủ trì trong phạm vi hoặc tự đặt `lanh_dao_chi_dao` (nếu không, văn bản vừa tạo
  nằm ngoài phạm vi xem của chính họ - phát hiện ở TT1) (21/12: `tao_van_ban` nhận trường giao việc (lãnh đạo) / phân phối (văn thư) + ràng
  buộc tham chiếu `kiemGiao`; người tạo phải thấy văn bản mình tạo)
- [x] Từ rà độc lập PR #130: một hàm chiếu trường theo quyền dùng chung cho `ban_ghi` của `ap`, `xung_dot` VÀ `trung` (bản lưu trong
  `lenh_da_ap` phải chiếu lại theo quyền HIỆN TẠI, không trả bản chụp cũ); neo băm đầu chuỗi kiểm toán (lưu ở D1 mỗi ngày) trước khi xoá dòng
  > 12 tháng - nếu không `chuoi_toan_ven` báo sai và bản sao lưu sau khi xoá không nạp được (trigger `seq` liền sau); cân nhắc bảng `STRICT`
  (21/12: `chieuVanBan`; `lenh_da_ap` chỉ nhớ khoá/seq/id; bảng `neo_kiem_toan` trong DO + sao lưu, `donNhatKy` trong Alarm, neo D1 hằng ngày;
  3 test; STRICT: không - xem ghi chú đầu Phase)
- [x] (phần agent xong 25/12/2026; 👤 còn bấm thử nút khôi phục trên staging) Rà lại đường `/thu/*` của staging (T62) khi kích hoạt + phiên thật chạy (gỡ phần gửi lệnh thay thiết bị); nối khôi phục production vào trang quản trị (RPC qua service binding,
  ứng dụng Access nhạy - T63) (21/12: `/thu/lenh` đã gỡ, thêm `/thu/ma-kich-hoat`; `QuanTriApi.khoiPhuc` chỉ chủ hệ thống; **còn mốc B**: nút
  trang quản trị sau `/nhay/*`) (22/12 mốc B: nút khôi phục `POST /nhay/api/don-vi/{dv}/khoi-phuc` xong mã, T63/T65; còn nghiệm thu staging;
  rà lại `/thu/*` sau khi trang quản trị cấp mã thật được) (25/12: đã rà `/thu/*` - đóng ở production kể cả khi có khoá, `api.test.ts`; còn 👤 bấm nút
  khôi phục trên trang quản trị staging)
- [x] Test sinh tự động MỌI tổ hợp vai trò × hành động × phạm vi (cùng bộ phận / khác bộ phận / khác đơn vị / không liên quan): sai quyền ⇒
  `403`, không lộ tồn tại; test thu hồi; test không tự nâng quyền (21/12: `test/ma-tran-quyen.test.ts` - bảng chân trị viết tay × quyen.json,
  12 người × 16 phạm vi × mọi hành động + mọi đối tượng xem; đầu-cuối qua `/v1/lenh`: không thấy ⇒ câu trả lời GIỐNG HỆT bản ghi không tồn
  tại, khác đơn vị ⇒ 404; `thay-doi`/`ws`/`tep` thêm vào bộ này ở TT3/TT6 khi điểm cuối mở - cùng hàm chiếu)

**Nghiệm thu**: ma trận quyền xanh 100 %; công chức A không đọc được bất kỳ trường nào của văn bản chỉ giao cho B qua mọi điểm cuối (kể cả
`thay-doi`, `ws`, `tep`). Rà độc lập opus. **Mô hình**: Opus

### Phase TT3 - Giao thức đồng bộ thời gian thực - ✅ XONG 22/12 (mốc A PR #144, mốc B PR #146)

> Mốc A (nhánh `tt3/dong-bo-may-chu`): lược đồ DO V4 (`thay_doi.pham_vi`, `tai_khoan.quyen_seq`, `diem_nen`); "từng thấy" tính từ phạm vi sau mỗi
> lần đổi (không lưu tập đã gửi theo thiết bị - không ghi khi đọc); WebSocket xác thực bằng Bearer trên yêu cầu nâng cấp (đổi đặc tả: bỏ thông
> điệp `xac_thuc` - không có cửa sổ kết nối chưa xác thực), app gửi `ping`; lệnh `giao_viec`/`phan_phoi`/`chia_se` mở (cần để thu hồi có thật);
> bộ phận + đơn vị thêm vào `quyen.json` `xem` (mọi vai trò). Chuyển đi: bản sao lưu lược đồ cũ (V3) KHÔNG nạp được vào DO V4 (`NAP: lược đồ`)
> ⇒ nâng bản sao lưu khi nạp ở TT8 (production chưa có dữ liệu); `phan_cong_trong_bo_phan` + lệnh tiến độ ⇒ TT4. Rà độc lập opus PR #144
> ĐẠT CÓ GÓP Ý, đã sửa: lãnh đạo phụ trách không giao việc/gỡ bộ phận chủ trì ngoài phạm vi (xét giá trị sau khi áp), WebSocket chỉ đẩy 2 trang
> khi nối, ảnh chụp quét tối đa 2 000 dòng/trang, lỗi đẩy không làm lệnh đã áp thành lỗi, tài khoản chiếu theo danh sách trắng + không phát lần
> đổi chỉ cột quản trị, V5 điền `pham_vi` dòng cũ, `tu` > seq ⇒ `410`. Chuyển TT8: thế hệ con trỏ sau khôi phục, `RL_IP` với văn phòng chung NAT.

- [x] Máy chủ: `POST /v1/lenh` (idempotency, `base_version`, trộn theo trường, `409` khi cùng trường), `GET /v1/thay-doi` lọc quyền theo
  trang, ảnh chụp khi con trỏ quá cũ, WebSocket Hibernation đẩy sự kiện đã chiếu theo quyền từng phiên, sự kiện thu hồi (22/12: `dong-bo.ts`
  + khối đồng bộ trong `DonVi`, nén `thay_doi` > 30 ngày giữ dòng cuối mỗi bản ghi, `410` khi con trỏ < điểm nén hoặc quyền của chính người
  hỏi đổi, WebSocket tối đa 2/thiết bị, mã đóng 4000/4400/4401/4408/4409, `RL_KEO` 60/phút; 19 test mới + ma trận đầu-cuối qua `thay-doi`/
  `anh-chup` - 119 test; staging `d41cded6`: `server/scripts/do-tre-thu.mjs` ĐẠT, **p95 135 ms từ lúc gửi lệnh tới máy kia** (50 mẫu),
  `nghiem-thu-thu.mjs` TT1+TT2 vẫn ĐẠT)
- [x] Lõi app: crate `tmylink-sync` (Rust) - thông điệp có phiên bản, hàng đợi lệnh bền, áp thay đổi vào bản đệm SQLCipher, thu hồi, kết nối
  lại có lùi dần; fuzz bộ đọc thông điệp; FFI qua `flutter_rust_bridge`
  - 22/12 tiến độ (nhánh `tt3/moc-b-tmylink-sync`, đã đẩy): XONG `thong_diep` (bộ đọc chặt + dựng), `ban_dem` (tệp SQLCipher RIÊNG qua
    `tmylink_core::store::open_encrypted`, hàng đợi bền, `da_gui` chặn gộp lệnh đã rời máy, mỗi lô một lệnh/bản ghi, dời `base_version` CHỈ khi
    bản trả về đúng base+1, ảnh chụp thay trọn ở trang cuối, `xoa_sach`), `ky` (DER ⇒ thô 64 byte), `lui_dan` (jitter đầy đủ + Retry-After),
    `mang` (reqwest + tokio-tungstenite trên tokio-rustls, kho gốc Mozilla mọi nền tảng, trần 16 MiB), `dong_bo` (phiên đổi sau 8 phút theo
    đồng hồ đơn điệu, 4000/4401/4408/4409, 400/413 tách lô cô lập lệnh hỏng, `kich_hoat`); fuzz `sync_message` (biên dịch ĐẠT, CHƯA chạy -
    máy mới thiếu nightly + cargo-fuzz; đã thêm vào ma trận rust.yml); cargo vet: miễn trừ tungstenite/tokio-tungstenite/sha1 có ghi chú.
    22/12 (phiên 2): `tests/may_gia.rs` - máy chủ giả theo kịch bản, thời gian ảo: thu hồi giữa phiên (4401 ⇒ `401 thu_hoi`) xoá sạch bản
    ghi/lệnh lỗi/danh tính/con trỏ và không thử lại; `410` khi nâng cấp WS + 4409 ⇒ ảnh chụp nhiều trang thay trọn; 4408 ⇒ kéo HTTP; `400`
    trên lô ⇒ tách tới khi cô lập lệnh hỏng (thứ tự lô 3,1,2,1,1); 4000 ⇒ dừng không nối lại; `401` thường ⇒ phiên mới, gửi lại cùng `khoa`.
    6/6 ĐẠT; thử ngược (làm hỏng 4 nhánh bộ máy) ⇒ 4 test đỏ.
    22/12 (phiên 2): FFI `crates/tmylink-ffi/src/api/unit_sync.rs` - `unit_activate` (trả họ tên + tên đơn vị để xác nhận; `kich_hoat`
    giờ trả trọn `KichHoat`), `UnitSync.open` + `events()` (luồng sự kiện, runtime tokio riêng 2 luồng), đọc bản ghi, xếp/gộp lệnh, lệnh
    lỗi thử lại/bỏ, `unit_wipe_cache`; ký qua callback Dart (khoá riêng không qua cầu; Dart trả rỗng khi thất bại, future chạy trong tác
    vụ riêng + hạn 2 phút ⇒ ngoại lệ lọt qua chỉ thành `Loi::Ky`); máy chủ chỉ chọn trong `UnitEnv` (production/staging). 5 test FFI;
    Dart sinh lại, `flutter analyze` sạch; deny/vet ĐẠT (không crate mới). Máy đã có Flutter 3.50.3 (`~/tools/flutter-3.50.3`, commit
    khớp ghim CI) + codegen 2.13.0.
    22/12 (phiên 2): tài liệu XONG - THREAT_MODEL T56/T61 (phía app) + T66 mới (bộ đọc, TLS, máy chủ cố định, ký qua callback),
    ARCHITECTURE (mô-đun `tmylink-sync` + cầu), dong-bo.md (khuôn kích hoạt trả đối tượng, luật phía app: không gộp lệnh đã gửi, dời
    `base_version`, tách lô, phủ lệnh chờ). **CÒN**: PR + rà opus làn C (workflow đổi).
- [x] Test: hai thiết bị giả + máy chủ local - thay đổi tới máy kia, ngoại tuyến rồi gửi lại không trùng, xung đột cùng trường, mất quyền giữa
  chừng xoá bản đệm; đo độ trễ p95
  - 22/12: `crates/tmylink-sync/tests/hai_thiet_bi.rs` + `server/scripts/chay-cuc-bo.sh` (wrangler dev local, KHOA_THU giả) - ĐẠT 5 kịch bản
    với mã máy chủ thật: tới máy kia, p95 ~21-25 ms (local), xung đột cùng trường (một áp, một `xung_dot`, hội tụ) + trộn khác trường, 12 sửa
    + 6 tạo ngoại tuyến qua mạng chập chờn (mất 13 trước/6 sau máy chủ, rớt WS 11) áp ĐÚNG một lần, giao lại việc ⇒ rời bản đệm. Không đặt
    `TMYLINK_API_GOC` ⇒ bỏ qua. Lưu ý: RL_IP 60/phút chung IP ⇒ chạy lại trong cùng phút bị 429 chờ 60 giây (lượt đó mất ~10 phút).
    22/12 (phiên 3): staging `api-thu-tmylink.tsumind.com` ĐẠT cả 5 kịch bản - **p95 223 ms** (p50 187 ms, tối đa 236 ms, 30 mẫu, từ lúc
    xếp lệnh tới bản đệm máy kia); ngoại tuyến + chập chờn (mất 10 trước/6 sau máy chủ, rớt WS 5) áp đúng một lần. Workflow mới
    `.github/workflows/dong-bo.yml` chạy test này với máy chủ local mỗi PR chạm `tmylink-sync`/`tmylink-core`/`server/`.
    PR #146: CI xanh (job mới `Hai thiết bị + máy chủ local` ĐẠT, fuzz `sync_message` ĐẠT trên CI). Rà opus độc lập ĐẠT CÓ GÓP Ý, đã sửa:
    race lấy lô/đánh dấu `da_gui` (cùng một khoá - `lay_lo_de_gui`), thu hồi luôn phát `ThuHoi` kể cả khi xoá trong tệp hỏng, `DaDung`
    phát SAU khi bộ máy nhả bản đệm (FFI: chờ `Stopped` rồi mới dispose + xoá tệp), hạn mạng theo lần đọc 30 giây + trần tổng 5 phút
    (trang ảnh chụp lớn trên 3G), `400 phien_ban_la` ⇒ dừng giữ hàng đợi (test mới, thử ngược đỏ), chữ ký DER dài đúng 64 byte, vòng chờ
    máy chủ trong `dong-bo.yml`. **Chuyển TT4**: thiết bị ít việc không nhận đẩy WS nên con trỏ không tiến ⇒ có thể 4409/410 + chụp lại
    toàn bộ khi điểm nén vượt con trỏ - kéo HTTP định kỳ (vd. mỗi 6 giờ) để dời con trỏ; `DuLieuDoi` sau ảnh chụp chỉ đếm trang cuối
    (chỉ hiển thị).

**Nghiệm thu**: p95 < 1 giây giữa hai máy trực tuyến trên staging; 0 lệnh áp hai lần trong test mất mạng ngẫu nhiên. **Mô hình**: Opus

### Phase TT4 - App: chế độ Đơn vị - 🟡 mốc A (máy chủ) XONG 22/12, mốc B (khoá thiết bị + kích hoạt) ĐÃ GỘP 23/12 (PR #148), mốc C (dữ liệu đơn vị) ĐÃ GỘP 23/12 (PR #150)

> Chia 4 mốc (chủ dự án duyệt 22/12), mỗi mốc một nhánh/PR + rà opus độc lập: **A - lệnh còn thiếu ở máy chủ** (tiến độ, hoàn thành, mở lại,
> huỷ, đổi hạn, phân công trong bộ phận, đề nghị + duyệt gia hạn); **B - khoá thiết bị + kích hoạt** (Android Keystore/StrongBox, Windows CNG
> TPM ⇒ phần mềm KSP, khoá riêng không vào Dart; màn kích hoạt QR/mã; App Link; `network-egress.json`); **C - dữ liệu đơn vị trong app**
> (`UnitRepository` bọc `UnitSync`, phủ "Chưa gửi", lệnh bị từ chối, kéo HTTP định kỳ 6 giờ - việc TT3 chuyển sang, thu hồi ⇒ về chế độ Trên
> máy, hai chế độ hai tệp/khoá riêng); **D - giao diện theo vai trò** (phác bố cục để 👤 chọn trước khi viết; widget + golden + tích hợp).
> Quyết định mốc A: đề nghị gia hạn đi qua đồng bộ NHÚNG trong `van_ban.gia_han[]` (10 gần nhất) thay vì loại bản ghi riêng - thấy theo văn
> bản nên thu hồi/chiếu/nén đi cùng văn bản, không cần sửa `tmylink-sync`; việc của CẢ văn bản (hoàn thành, mở lại, huỷ, đổi hạn, gia hạn)
> chỉ bộ phận chủ trì + lãnh đạo phụ trách nó (siết hơn quyen.json - ghi chú `hoan_thanh`); huỷ chỉ lãnh đạo mở lại.
> Mốc A (nhánh `tt4/moc-a-lenh-tien-do`, 22/12): `server/src/don-vi.ts` (`kiemTienDo`, `deNghiGiaHan`, `duyetGiaHan`, `vanBanDu`), khuôn
> trường ở `van-ban.ts`, `test/tien-do.test.ts` (11 test, thử ngược đỏ), 130 test + typecheck + lint ĐẠT; `dong-bo.md` mục 3a; T52; staging
> `546086b2`: `nghiem-thu-thu.mjs` ĐẠT (thêm 8 mục TT4). Rà opus PR #147 ĐẠT CÓ GÓP Ý, đã sửa: điều kiện mới `xu_ly`
> (chủ trì/phối hợp, KHÔNG chia_se) cho `cap_nhat_tien_do` + `them_tep`; duyệt gia hạn không rút hạn về (`han_sai`) + kiểm ngày nhận; hai người
> duyệt ⇒ `xung_dot` kèm văn bản; `doi_han` qua kiểm chủ trì; `phu_thuoc_loi` cho gia hạn trên văn bản tạo lỗi.

- [x] Màn kích hoạt (quét QR / gõ mã), khoá app bắt buộc, App Link `tmylink.tsumind.com/kich-hoat` (`assetlinks.json`) - mốc B 22/12
  (nhánh `tt4/moc-b-khoa-thiet-bi`): crate `tmylink-khoa` (Windows CNG TPM ⇒ KSP, `unsafe` chỉ ở `cng.rs`, SPKI kiểm với openssl),
  FFI `device_key.rs` + `unit_activation_code`/`unit_qr_scan_luma`; Android `DeviceKey.kt` (Keystore/StrongBox, màn khoá bắt buộc,
  xác thực hạn 4 giờ, `setUnlockedDeviceRequired`) + kênh `unit_link`; App Link bí danh `.UnitActivationLink` bật theo `TMY_UNIT`;
  Dart `RustUnitActivator` (lỗi ⇒ dọn khoá + bản đệm), `UnitActivationPage`, không tắt PIN khi đã kích hoạt; test + golden 4 cỡ.
  `network-egress.json` vẫn chờ `XD-0088` (chỉ bản dựng staging gọi máy chủ thử). Chưa thử trên máy Windows/Android thật (👤 nghiệm thu).
> Mốc C (PR #150, gộp 23/12): `apps/tmylink/lib/src/services/unit_repository.dart` - `UnitRepository` bọc `UnitSync`
> (trạng thái `UnitPhase`, `items()` phủ "Chưa gửi" + lệnh bị từ chối, `send`/`amend`/`retry`/`discard`); ký qua `DeviceKeyStore`:
> `auth_required` ⇒ DỪNG đồng bộ tới khi `reauthenticate` (Android API 30+ `BiometricPrompt` sinh trắc mạnh/mật khẩu màn khoá, API 26-29
> Keyguard; ký thử sau xác nhận ⇒ `auth_weak`), khoá vô hiệu ⇒ `keyLost`; hồ sơ chưa xác nhận ⇒ không đồng bộ; thu hồi ⇒ chờ `stopped`
> rồi xoá phần đơn vị (kho Trên máy không đụng), `_stopping` tuần tự hoá với start/stop/leave; `UnitSyncActivator` (xác nhận ⇒ đồng bộ,
> rời ⇒ dừng trước khi xoá); `home_shell` bắt đầu đồng bộ lúc mở app. `tmylink-sync`: kéo `thay-doi` định kỳ 6 giờ, mốc lưu trong bản
> đệm theo đồng hồ thực. 21 test Dart + 12 test máy giả (thử ngược đỏ); rà opus ĐẠT CÓ GÓP Ý ⇒ đã sửa hết. Giao diện dùng dữ liệu này ⇒ mốc D.

> Mốc D - bố cục chủ dự án chốt 23/12 (cả 4 mục phương án A): (1) công tắc chế độ ở đầu thanh điều hướng; chế độ Đơn vị có thẻ đầu là
> màn chính theo vai trò (Lãnh đạo "Trễ hạn", Trưởng bộ phận "Việc của bộ phận", Văn thư "Sổ đăng ký" Đến|Đi, Công chức "Việc của tôi"),
> rồi Văn bản đơn vị, Danh bạ, Cài đặt; Trên máy giữ nguyên 4 thẻ, hai sổ không hiện chung; (2) Lãnh đạo: 4 ô số liệu (Quá hạn, ≤ 3 ngày,
> Chờ duyệt gia hạn, Chưa giao) + bảng theo bộ phận, bấm để lọc; (3) chip trạng thái gọn (kết nối · N chưa gửi) mở bảng chi tiết, dải cảnh
> báo chỉ khi cần hành động (xác thực lại, bị từ chối, thu hồi); (4) chi tiết văn bản ở ngăn phải trên máy tính, trang riêng trên điện
> thoại, nút hành động theo vai trò ở chân ngăn.
> Mốc D tiến độ 23/12 (nhánh `tt4/moc-d-giao-dien-vai-tro`): `apps/tmylink/lib/src/features/unit_work/` - `unit_work_model.dart` (vai trò,
> `UnitDoc`, số liệu, bảng bộ phận theo phạm vi, bộ lọc, "Việc của tôi", `UnitPermissions` bám quyen.json + mục 3a, `newUnitId` UUIDv7),
> `unit_work_controller.dart`, `unit_status.dart` (chip + bảng chi tiết + dải cảnh báo), `unit_home.dart`, `unit_documents.dart`,
> `unit_doc_detail.dart` (giao việc/phân phối/phân công/tiến độ/hoàn thành/mở lại/huỷ/đổi hạn/đề nghị + duyệt gia hạn), `unit_doc_form.dart`;
> `home_shell.dart` công tắc chế độ (cài đặt `unit.mode_on`), thu hồi ⇒ về Trên máy. Test: 15 mô hình + 16 luồng giao diện (thử ngược đỏ)
> + 18 golden + không tràn 320/3840. Bắt được lỗi: máy chủ KHÔNG nhận `null` ở trường chữ (rỗng = xoá) ⇒ giao diện gửi chuỗi rỗng.
> Test tích hợp XONG 23/12 (`0406c96`): `hai_thiet_bi.rs` `luong_bon_vai_tro_khuon_giao_dien` - văn thư nhập ⇒ phân phối ⇒ lãnh đạo giao
> (`nguoi_chu_tri: null`) ⇒ trưởng bộ phận phân công ⇒ công chức tiến độ (ghi chú rỗng) + đề nghị gia hạn ⇒ lãnh đạo duyệt ⇒ hoàn thành ⇒
> mở lại (`ngay_hoan_thanh: null`) ⇒ văn thư xoá trường chữ bằng chuỗi rỗng; ĐẠT với máy chủ local (chạy trong job `dong-bo.yml`).
> Rà opus lượt 1 23/12: KHÔNG ĐẠT (1 cao, 5 TB, 4 thấp) ⇒ đã sửa hết + test (chi tiết STATE). Lượt 2: ĐẠT CÓ GÓP Ý ⇒ sửa test phụ thuộc
> múi giờ (`unitFakeNow` UTC), chip người phối hợp không rõ, `runUnitAction` bắt `StateError` khi chế độ đã dừng. Để sau (có từ trước):
> `UnitPerson.active` luôn đúng với vai trò không phải quản trị (`trang_thai` chỉ quản trị nhận) ⇒ tài khoản đã khoá vẫn hiện trong danh
> sách chọn, chọn thì máy chủ trả `nguoi_khong_hop_le` - cần máy chủ chiếu trạng thái khoá cho mọi vai trò (việc của TT5/TT6).
> **ĐÃ GỘP PR #153 (23/12)**, CI xanh. **Còn của TT4**: 👤 nghiệm thu staging (luồng thật 4 vai trò, 2 Windows + 1 Android) - chưa đạt thì Phase chưa `[x]`.

- [x] Sổ văn bản đọc/ghi qua `tmylink-sync` (lớp dữ liệu XONG mốc C; màn hình ⇒ mốc D); giao diện theo vai trò (Lãnh đạo: bảng trễ hạn toàn đơn vị/bộ phận phụ trách; Văn thư: sổ đăng
  ký đến/đi; Công chức: "Việc của tôi"); trạng thái kết nối + "Chưa gửi"; giao việc, gia hạn (đề nghị/duyệt), hoàn thành
- [x] Chế độ Trên máy giữ nguyên cho người chưa có tài khoản; chuyển qua lại không lẫn dữ liệu hai chế độ (tách tệp/khoá + thu hồi chỉ
  xoá phần đơn vị XONG mốc C, có test; lối chuyển chế độ trên giao diện ⇒ mốc D)
- [x] Widget test + golden mọi cỡ màn cho các màn mới; test tích hợp với máy chủ local

**Nghiệm thu**: luồng thật trên staging với 4 vai trò, 2 máy Windows + 1 Android: văn thư nhập ⇒ lãnh đạo giao ⇒ công chức thấy ngay, cập
nhật tiến độ ⇒ lãnh đạo thấy ngay. **Mô hình**: Sonnet (Opus rà)

### Phase TT5 - Đôn đốc + nhắc việc thời gian thực - 🟡 mốc A (máy chủ) ĐÃ GỘP 23/12 (PR #159, staging nghiệm thu ĐẠT)

> Chia 3 mốc (agent chọn 23/12 theo ủy quyền, như TT4): **A - máy chủ** (lịch nhắc ở DO, lệnh đôn đốc + biên nhận, `da_toi` qua WebSocket,
> nhắc + đôn đốc vào đồng bộ); **B - app** (thông báo cục bộ ẩn nội dung trên màn khoá, nút Đôn đốc/Đã xem/Phản hồi, bảng biên nhận + "Chưa
> nhận", gửi `da_toi`, Windows chạy nền ở khay, WorkManager 15 phút, lịch nhắc cục bộ dự phòng khử trùng lặp theo mã nhắc); **C - FCM** (cần
> 👤 O7: dự án Firebase chỉ FCM + tài khoản dịch vụ trong `tsu-kv`; `dang_ky_danh_thuc`, máy chủ gửi mã đánh thức, `network-egress.json`).
> Mốc A (nhánh `tt5/moc-a-nhac-don-doc-may-chu`, 23/12): `server/src/nhac.ts` (hàm thuần: mốc 07:30 giờ VN, ngày làm việc + ngày lễ, mốc rơi
> ngày nghỉ gửi sớm vào ngày làm việc liền trước, dồn mốc ⇒ mốc gấp nhất), `DonVi` một Alarm cho hai lịch (sao lưu 02:30 + nhắc; mốc kế lưu
> `_meta`; DO cũ lấy Alarm đang đặt làm mốc sao lưu), `chayNhac` (người nhận theo mốc, chủ trì trống ⇒ trưởng bộ phận, `tong_hop` cho lãnh đạo,
> không lặp), `donNhac` (60 ngày), lệnh `don_doc`/`xac_nhan_da_xem`/`phan_hoi_don_doc`, thông điệp `da_toi`, `KIEU_DONG_BO` + `nhac`/`don_doc`
> (chiếu theo quyen.json; văn bản đổi phạm vi ⇒ chạm đôn đốc để thu hồi/nhận). "Chưa nhận" tính ở app (`gui_luc` + 2 giờ, `toi_luc` trống).
> `test/nhac-don-doc.test.ts` 13 test (thử ngược đỏ), 143/143 test máy chủ + typecheck + lint ĐẠT; `dong-bo.md` mục 5 viết lại; T67.
> Rà opus PR #159: ĐẠT CÓ GÓP Ý (2 TB, 6 thấp) ⇒ sửa hết: DO cũ thức lúc Alarm chạy (`getAlarm` null) ⇒ sao lưu ngay; kiểm định tuyến trước khi
> nhắc; `donNhac` giữ dòng thay đổi cuối (nạp sao lưu); WS ≤ 30 thông điệp/phút/kết nối + đếm byte; thu hồi đôn đốc xét từ lúc tạo; chạy theo
> ngày của mốc + thử lại 15 phút; thứ tự kiểm `nguoi_khong_hop_le` trước `qua_nhieu`; nhắc sau khi mất quyền xem ⇒ rủi ro còn lại T67.

> Mốc B chia 3 phần (agent chọn 23/12/2026): **B1 - lõi Rust** (bản đệm nhận `nhac`/`don_doc` - lược đồ 2 bỏ con trỏ để tải lại ảnh chụp
> vì bản cũ đã bỏ qua hai loại này; `cho_bao_da_toi`; gửi `da_toi` qua WebSocket giãn nhịp 3 giây ≤ 20/phút, không gửi lặp trên một kết nối)
> ✅ 23/12 nhánh `tt5/moc-b1-da-toi-ban-dem`; **B2 - giao diện** (nút Đôn đốc chọn người nhận + lời nhắn, Đã xem/Phản hồi, bảng biên nhận
> phương án A, đếm "Chưa nhận" 2 giờ, danh sách nhắc của tôi); **B3 - chạy nền** (thông báo cục bộ ẩn nội dung trên màn khoá, khay Windows,
> WorkManager 15 phút + WebSocket ngắn gửi `da_toi`, lịch nhắc cục bộ dự phòng khử trùng lặp theo mã nhắc).
> Từ rà PR #163: B2/B3 dọn nhắc trong bản đệm có `ngay` cũ hơn 60 ngày (máy chủ xoá không gửi `xoa`; không dọn thì nhắc cũ tích mãi và
> nhắc cũ còn trống `da_toi` bị gửi lại mỗi kết nối). TT8 rà máy chủ: `chieuBanGhi` cho `nhac` chỉ kiểm `nguoi_nhan` (T67 - mã văn bản + mốc).
> B1 ĐÃ GỘP 23/12 (PR #163, `5b446d1`; rà opus lượt 2 ĐẠT CÓ GÓP Ý, 0 cao/0 TB). Góp ý thấp còn lại ⇒ B3: (a) `da_toi` chỉ gửi qua WebSocket -
> khi rơi về kéo HTTP (`CHU_KY_KEO`, sau 4408) không báo, ghi rõ trong `dong-bo.md`; (b) thêm test > 100 mã chờ (lô 100 rồi lô kế sau 3 giây),
> kết nối lại gửi lại mã còn trống (`da_bao.clear()`), nhánh `retain` khi truy vấn bị cắt; (c) khung `da_toi` bị máy chủ từ chối (4400) đang
> thành `Loi::MayChu 400` - kiểm vòng ngoài lùi dần chứ không dừng đồng bộ vĩnh viễn.
> B2 (nhánh `tt5/moc-b2-giao-dien`, 23/12): `unit_nudge.dart` - nút Đôn đốc (lãnh đạo trong phạm vi / trưởng bộ phận theo bộ phận; người nhận =
> chủ trì + phối hợp hoạt động, trưởng bộ phận chỉ người bộ phận mình; chọn sẵn người chủ trì; khoá người đã đôn đốc < 60 phút như máy chủ
> `gui_luc > lúc - 60 phút`; lệnh `don_doc` không mã/không base, "Chưa gửi"/bị từ chối hiện ở văn bản), bảng biên nhận phương án A (bảng ≥ 560 px,
> danh sách khi hẹp; "Chưa nhận" = `toi_luc` trống sau 2 giờ, tự vẽ lại đúng mốc), thẻ đôn đốc gửi cho mình (Đã xem ⇒ `xac_nhan_da_xem`, Phản
> hồi 1-500 ký tự ⇒ `phan_hoi_don_doc`), thẻ "Nhắc việc" ở màn chính (Chưa nhận của mình, đôn đốc chưa phản hồi, nhắc hôm nay + tổng hợp quá
> hạn). Nhắc/đôn đốc của văn bản không còn trên máy không hiện. Test `unit_nudge_test.dart` (10 mô hình + 6 giao diện) + 5 golden mới, 4 golden
> "văn bản + chi tiết" sinh lại (thêm nút Đôn đốc). Dọn nhắc > 60 ngày khỏi bản đệm ⇒ B3.
> Rà opus PR #164: ĐẠT CÓ GÓP Ý (2 TB, 5 thấp) ⇒ sửa hết: một nguồn `UnitSnapshot.inbox` cho thẻ Nhắc việc và điều kiện màn trống "Việc của tôi";
> "Chưa nhận"/đôn đốc chưa phản hồi chỉ tính văn bản còn đang làm; hẹn vẽ lại bảng biên nhận theo văn bản (cả đôn đốc người khác gửi); nhắc mốc
> lạ xếp cuối; nút Đã xem khoá ngay khi bấm; đủ 20 người nhận thì khoá ô chưa chọn; tổng hợp đếm 0 ⇒ không ghi số. Test thêm 5 ca (lọc văn bản
> vắng, văn bản xong/huỷ, thứ tự nhắc, hẹn vẽ lại theo văn bản, `qua_nhieu`). Lượt 2 ĐẠT CÓ GÓP Ý (1 TB, 2 thấp) ⇒ sửa: thẻ đôn đốc khoá
> theo mã (không thừa hưởng "đã bấm Đã xem"), trả lại nút khi không xếp được lệnh; "Việc của tôi" vẽ lại đúng mốc 2 giờ; hẹn vẽ lại bỏ văn bản đã xong.

> B3 chia 3 phần (agent chọn 23/12): **B3a - thông báo + lịch cục bộ** (nhánh `tt5/moc-b3-thong-bao`): lõi Rust dọn nhắc `ngay` cũ hơn 60
> ngày mỗi lượt nối (`BanDem::don_nhac_cu`, giờ VN tính trong SQLite) + test góp ý B1 (b) > 100 mã chia lô / nối lại gửi lại, (c) `4400` lùi dần
> không dừng, (a) ghi `dong-bo.md`; app `unit_alerts.dart`: thông báo trực tiếp CHỈ số đếm (nhắc hôm nay, đôn đốc 24 giờ chưa xem; kênh Android
> riêng `unit_nudges` mức cao, `private`), lịch cục bộ dự phòng 14 ngày bản Dart của `nhac.ts` (người nhận như `chayNhac`, trừ `tong_hop`),
> khử trùng lặp theo `(van_ban, moc, ngay)` bằng sổ trong SharedPreferences (60 ngày, xoá khi rời/thu hồi), thẻ "Bật thông báo" ở màn chính
> Đơn vị (giải thích trước khi hỏi quyền). Rà opus PR #166 lượt 1 KHÔNG ĐẠT (1 cao: `replace` huỷ cả 14 mã ⇒ gỡ thông báo đã hiện
> khi nhắc máy chủ về; 3 TB: race rời đơn vị, sổ không gắn tài khoản, lập lịch lại mỗi lần; 4 thấp) ⇒ sửa hết: mã thông báo cố định theo
> ngày dùng chung cho ô cục bộ + nhắc máy chủ (thay, gộp số đếm), chỉ huỷ ô còn chờ, `close()` chờ lượt dở, sổ gắn tài khoản, bỏ qua khi
> kế hoạch không đổi, đọc cấu hình như `laNgay`, dọn nhắc Rust không chặn lượt nối + chỉ `ngay` dạng chuỗi. Test `unit_alerts_test.dart`
> 19 ca (thử ngược 3 lỗi chính đều đỏ) + test tích hợp `moi_luot_noi_don_nhac_cu_va_bao_du_lieu_doi`. Lượt 2 ĐẠT CÓ GÓP Ý (1 TB: nhắc máy chủ
> trùng ô cục bộ đã hiện vẫn kêu lại; 4 thấp) ⇒ sửa: khoá đã có trong ô đã qua giờ ⇒ chỉ ghi sổ, khoá mới ⇒ huỷ lịch chờ rồi hiện bản gộp; mã
> chu kỳ 16 ngày; sổ lệch tài khoản ⇒ dọn lịch cũ; thu hồi lúc app đóng ⇒ mở app dọn sổ; chuỗi `_alertsChain` nối các lần đổi hồ sơ; `1.0`
> là số nguyên. Test 21 ca (thử ngược đỏ). **B3b - Windows khay**: đóng cửa sổ ở chế độ
> Đơn vị ⇒ thu xuống khay giữ WebSocket, menu Mở/Thoát, tuỳ chọn khởi động cùng Windows (bật mặc định ở chế độ Đơn vị, khoá `HKCU\...\Run`).
> B3b (ĐÃ GỘP PR #170 `212cd17`, 24/12): runner C++ không thêm phụ thuộc - `tray_icon` (kênh `tmylink/tray`; X ⇒ ẩn khi máy đã kích hoạt
> chế độ Đơn vị, kể cả đang xem Trên máy; menu Mở/Thoát; biểu tượng + tooltip theo huy hiệu "bản cũ"; thêm lại khi Explorer khởi động lại),
> `single_instance` (một bản mỗi phiên đăng nhập, bản sau nhờ bản đầu hiện cửa sổ - không thì hai bộ đồng bộ giành nhau `4000`), `autostart`
> (`HKCU\...\Run` = `"<exe>" --tray`, tôn trọng mục người dùng tắt trong Windows). App: ẩn xuống khay ⇒ khoá PIN NGAY; đang ẩn không bật Windows
> Hello; khởi động ẩn tự xin một khung vẽ (Flutter ngừng vẽ khi cửa sổ ẩn ⇒ đồng bộ không mở); công tắc "Mở cùng Windows"; báo một lần
> "vẫn chạy ở khay"; máy hết chế độ Đơn vị ⇒ xoá mục khởi động, bản mở ẩn tự thoát. Bộ gỡ xoá mục khởi động. **Còn lại**: bản MSIX không có mục
> khởi động (registry ảo hoá - cần `desktop:StartupTask` trước khi nộp Store có chế độ Đơn vị); 👤 nghiệm thu khay trên máy Windows thật.
> Rà opus PR #170: ĐẠT CÓ GÓP Ý (0 cao, 5 TB, 6 thấp) ⇒ sửa hết: cửa sổ bị huỷ khi menu khay đang mở; Thoát lúc hộp chọn tệp mở ⇒ đưa hộp ra trước,
> chưa thoát; lỗi đọc hồ sơ tạm thời ⇒ giữ nguyên + thử lại giãn dần (5 giây tới 5 phút); thu hồi khi ẩn/khoá ⇒ báo khi mở lại; bộ cài/gỡ nhờ app
> đang ẩn tự thoát (chờ 10 giây; `/S` không tự mở lại app - APP_INTEGRITY 2.7.2 - khay có lại ở lần đăng nhập kế); bản mở sau chờ bản đầu xác nhận;
> tooltip báo khi đồng bộ đã dừng. `tray_test.dart` 17 ca.
> Lượt 2 ĐẠT CÓ GÓP Ý (0 cao, 1 TB, 6 thấp) ⇒ sửa hết: rời đơn vị khi đang đồng bộ không tắt khay (lỗi có sẵn: `leave` báo trước khi xoá hồ sơ);
> thử lại giãn dần đúng; cờ thu hồi lưu bền; ẩn xuống khay ghi nháp biểu mẫu; bộ cài hỏi app ở mỗi lần Thử lại; bản đầu treo ⇒ báo người dùng,
> không mở bản hai. `tray_test.dart` 19 ca. Lượt 3 (1 TB, 1 thấp) ⇒ sửa: app mở ẩn không lấy nháp ra khỏi kho trước khi cửa sổ hiện. Lượt 4 ĐẠT.
> CI chưa phủ: bộ cài `/S` khi app đang ẩn (cần máy đã kích hoạt) ⇒ gộp vào 👤 nghiệm thu.
> **B3c - Android chạy nền**: WorkManager 15 phút (khi không có FCM) mở `UnitSync` ngắn ⇒ kéo + hiện thông báo + gửi `da_toi` rồi dừng; cần
> kênh khoá thiết bị đăng ký được ở engine nền (hiện ở `MainActivity`), chặn hai `UnitSync` cùng bản đệm trong một tiến trình (giao diện mở thì
> tác vụ nền bỏ lượt - tránh `4000` thay thế lẫn nhau); khoá Android `setUnlockedDeviceRequired` ⇒ máy đang khoá màn hình không ký được ⇒ lượt
> nền chỉ chạy được khi máy đang mở khoá (giới hạn chấp nhận tới mốc C FCM - ghi T53).
> B3c ĐÃ GỘP (PR #172, 24/12): lõi `doc_quyen.rs` - mỗi bản đệm một bộ máy trong tiến trình: giao diện đòi bên giữ nhường
> (đóng WebSocket 2 giây rồi cắt), tác vụ nền gặp giao diện ⇒ `unit.busy` + thúc nó nối lại (`noi_ngay`), bộ máy mồ côi (activity huỷ, tiến trình
> còn) tự nhả. App: `unit_background_run.dart` (nối ≤ 45 giây ⇒ chờ bản đệm yên 5 giây ⇒ `UnitAlerts` ⇒ dừng; thu hồi ⇒ dọn + cờ báo khi mở),
> `WorkManagerUnitBackground` (chung điểm vào với giám sát truy cập), plugin nội bộ `apps/tmylink/device_key` để engine nền có kênh khoá.
> `device_key.locked` tách khỏi `auth_required`: máy khoá màn hình là lỗi tạm, app không đòi xác thực thừa. Rà opus lượt 1 ĐẠT CÓ GÓP Ý ⇒ sửa: mở mà chưa chạy
> vẫn nhường được, dọn thu hồi dở thì dọn nốt (theo dấu `unit_wiping` trong kho khoá) + cờ báo ghi trước khi xoá, sổ thông báo đọc thẳng từ kho, hệ điều hành dừng lượt nền thì đóng
> bộ máy tử tế, thúc lúc trực tuyến thì `ping` hạn 8 giây. Chấp nhận: giao diện đang hiện ở "cần xác thực lại" chỉ biết thu hồi khi quay lại app.

- [x] Lịch nhắc ở DO (Alarm, giờ Việt Nam; mặc định 3 ngày, 1 ngày, ngày hạn 07:30, quá hạn 07:30 mỗi ngày làm
  việc); người nhận theo vai trò; bảng tổng hợp quá hạn mỗi sáng cho lãnh đạo
- [x] Đơn vị đổi được mốc nhắc và nhập ngày lễ (25/12/2026): lệnh `cau_hinh_nhac` ở máy chủ, mục "Lịch nhắc việc" ở màn đơn vị của trang quản trị; đổi giờ không
  làm mất lượt nhắc của ngày đang chạy. 👤 Nhập ngày lễ của năm trước khi đơn vị dùng thật
- [x] Đôn đốc nhiều văn bản một lần (25/12/2026): chọn nhiều trong danh sách, mặc định gửi người chủ trì, tuỳ chọn thêm người phối hợp; người vừa được đôn đốc
  trong 60 phút tự bỏ qua
- [x] Đôn đốc thủ công (từng văn bản, lời nhắn tuỳ chọn), biên nhận đã tới/đã xem/đã phản hồi, giới hạn 1 lần/văn bản/người/giờ, mục
  "Chưa nhận" sau 2 giờ
  - Bố cục bảng biên nhận (👤 chủ dự án chốt 23/12/2026): **phương án A - bảng theo người**: mỗi dòng một người nhận, cột Tới / Xem /
    Phản hồi ghi giờ; người "Chưa nhận" xếp đầu, tô đỏ; màn hẹp (điện thoại) gập thành danh sách.
- [ ] (còn FCM - mốc C, chờ O7; phần khác đã gộp) Kênh giao: WebSocket; FCM chỉ mã đánh thức (O7) + thông báo cục bộ ẩn nội dung trên màn khoá; WorkManager 15 phút khi không có dịch vụ
  Google; Windows chạy nền ở khay; lịch nhắc cục bộ dự phòng khử trùng lặp theo mã nhắc
- [x] Test: mốc nhắc theo giờ VN quanh nửa đêm/ngày nghỉ, không nhắc lặp khi đã tới, đôn đốc vượt quyền ⇒ `khong_du_quyen`

**Nghiệm thu**: lãnh đạo bấm Đôn đốc ⇒ điện thoại Android đang đóng app hiện thông báo trong < 10 giây (trên staging), trạng thái "đã tới" về
máy lãnh đạo; nhắc quá hạn đúng 07:30. **Mô hình**: Opus → Sonnet

### Phase TT6 - Tệp đính kèm trên máy chủ - 🟡 A1 (PR #174), A2 (PR #175) ĐÃ GỘP + nghiệm thu staging; B (PR #176) ĐÃ GỘP; C (nhánh `tt6/moc-c-giao-dien`) chờ gộp + 👤 nghiệm thu trên máy thật

> Chia mốc: **A1** bộ kiểm dùng chung (crate `tmylink-attachment` + vỏ WASM), mã hoá theo khối, Durable Object tính toán `XuLyTep`, đường đo
> `/thu/do-tep` ở staging (xác nhận tệp 30 MiB lọt hạn CPU gói Free TRƯỚC khi dựng phần còn lại; đo cả nhiều tệp song song - nhiều DO có thể
> chung 128 MB, kết quả quyết định A2 dùng một `XuLyTep` mỗi đơn vị hay dùng chung có trần).
> A2 phải có trước khi mở `PUT`: tốc độ tải lên tối thiểu, mỗi thiết bị một tệp đang gửi, hạn chờ trong hàng (rà độc lập PR #174, TB2). **A2** DEK/KEK, R2, `PUT`/`GET /v1/tep/{id}`,
> lệnh `xoa_tep`, trần đơn vị, đồng bộ loại `tep`, nghiệm thu staging. **B** lõi app: tải lên/xuống, bản đệm tệp mã hoá. **C** giao diện.
> **Số đo A1 trên staging (gói Free, 24/12/2026)**: 37/37 lượt tệp 30 MiB đạt (đơn lẻ 2,2-2,9 giây ở máy chủ; 4 tệp cùng lúc và 3 luồng × 10 tệp cũng
> đạt), tệp nhỏ 41/42 (một `404` ngay sau deploy, 40 lượt sau không lặp lại - nhiều khả năng bản cũ còn phục vụ vài giây) ⇒ KHÔNG cần Workers Paid, giữ trần 30 MiB.
> A2: danh sách tệp nhúng trong văn bản (không thêm loại đồng bộ); hai DO `XuLyTep` dùng chung cho mọi đơn vị vì các DO có thể chung 128 MB.

- [x] Dựng `attachment::validate` (Rust) sang WebAssembly cho Worker; tải lên theo luồng qua Worker, kiểm ADR-0017 ở máy chủ, mã hoá
  AES-256-GCM với DEK đơn vị bọc bởi KEK; trần đơn vị 5 GiB
- [x] Tải xuống kiểm quyền mỗi lần, giải mã theo luồng; bản đệm tệp trong kho mã hoá của app (mốc B: `tmylink-sync` `tep.rs`, `dong_tep.rs`)
- [x] Cầu FFI cho tệp + mở bằng bản tạm như ADR-0016 (mốc C: `unit_attachments.dart`; dọn bản tạm cả khi thu hồi/rời đơn vị; đóng ngăn chi tiết ⇒ thôi tải)
- [x] Trang quản trị hiện dung lượng tệp đã dùng của đơn vị trên trần 5 GiB (ADR-0022 mục 2.8) - mốc C
- [x] Đưa từ nhánh DK2: `FileBridge.kt`/`FileRules.kt` + test (chọn tệp theo luồng, đọc cỡ trước), kẹp giấy ở bảng văn bản, dung lượng tệp ở Cài đặt
- [ ] 👤 Nghiệm thu trên máy thật (staging): Windows đính kèm, Android mở được; tài khoản ngoài phạm vi không thấy
- [x] Máy chủ kiểm lại dấu hiệu độ mật ở trường và tên tệp (ADR-0022 mục 2.7)

**Nghiệm thu**: tệp tải lên ở máy A mở được ở máy B có quyền, máy C không quyền không thấy tệp (`404`, không lộ tồn tại; chỉ được chia sẻ thì xem được, gửi nhận `403`); tệp sai loại bị máy chủ từ chối dù app bị sửa.
**Mô hình**: Opus

### Phase TT7 - Chuyển dữ liệu cũ + gỡ TsuLink

- [x] Mốc A "Đưa dữ liệu lên đơn vị": chọn văn bản ở chế độ Trên máy ⇒ lệnh tạo thường (kiểm quyền, khử trùng lặp theo số ký hiệu + ngày)
  > Cài đặt > Chế độ Đơn vị. Chọn sẵn việc đang làm; đã xong và nghi trùng do người dùng chọn; nghi mật khoá hẳn. Giữ mã văn bản nên gửi lại
  > không trùng. Tệp đính kèm gửi ở bước sau, khi máy chủ đã nhận văn bản. Người xử lý/hạn cũ vào ghi chú sổ, không tự giao việc (T69).
> **Mốc B HOÃN 25/12/2026, làm ở lần phát hành đầu tiên có chế độ Đơn vị (sau cổng TT8)**: chế độ Đơn vị mới bật ở bản dựng staging, bản đang
> phát hành (26.12.2301) chỉ có TsuLink để đồng bộ hai máy. Gỡ sớm thì bản vá kế tiếp làm người dùng mất đồng bộ mà chưa có gì thay thế.

- [ ] Gỡ màn ghép đôi QR, crate `tmylink-link` phần `Node`, quyền mạng nội bộ Android, `local_network` trong `network-egress.json`; `.tsubak`
  chỉ còn cho chế độ Trên máy; báo người dùng bản cũ trong ghi chú phát hành

**Nghiệm thu**: máy đang có dữ liệu TsuLink chuyển lên đơn vị không mất văn bản; app không còn mở cổng mạng nội bộ. **Mô hình**: Sonnet

### Phase VB1 - Thùng rác và chọn nhiều văn bản (chế độ Đơn vị, ADR-0023)

- [x] ADR-0023, THREAT_MODEL T70 trước mã (25/12/2026)
- [x] Mốc A - máy chủ: `xoa_van_ban`, `khoi_phuc_van_ban`, `xoa_han_van_ban`, `GET /v1/thung-rac`, tự xoá hẳn sau 30 ngày; `thung-rac.test.ts`, `xam-nhap.test.ts`
- [x] Mốc B - app: xoá + hoàn tác, màn thùng rác, chọn nhiều dòng (xoá, giao, chuyển trạng thái), xếp cả lô trong một giao dịch ở lõi (25/12/2026):
  `unit_trash_test.dart`, bài `thung_rac_giua_hai_may` với máy chủ thật chạy cục bộ (workflow Đồng bộ)
- [x] Nghiệm thu staging: xoá ở máy A biến khỏi máy B, khôi phục về lại, xoá hẳn thì tệp mất khỏi R2 (25/12/2026, `nghiem-thu-thu.mjs` 57 mục ĐẠT)

**Nghiệm thu**: như trên; `flutter test`, `cargo test`, test máy chủ xanh. **Mô hình**: Opus (máy chủ), Sonnet (app)

### Phase TT8 - Gia cố, pháp lý, ra mắt hệ thống tập trung

- [ ] Rà độc lập opus toàn hệ (API, DO, quyền, giao thức, app, FCM); kiểm thử xâm nhập ma trận quyền bằng công cụ tự viết; sửa hết mức cao
  - [x] Công cụ thử xâm nhập theo thời gian `server/test/xam-nhap.test.ts` (25/12/2026): lệnh ngẫu nhiên của mọi vai trò xen đổi quyền, khoá; đối chiếu từng người
    thấy gì với bộ phán quyết viết tay. Chạy 3 hạt giống ở mỗi PR, chạy dài bằng `XAM_NHAP=<hạt>:<số hạt>:<số bước>`
  - [x] Rà máy chủ + trang quản trị (25/12/2026): 0 cao, 1 vừa, 5 thấp. Đã sửa: trần theo số lệnh, niêm phong nơi cũ khi chuyển đơn vị, lịch sao lưu sống lại
    sau khi chuyển, người lạ không làm D1 ghi, chọn rõ phạm vi Lãnh đạo. Rà lại bản sửa (0 cao, 3 vừa, 6 thấp) và sửa tiếp: hai lượt khôi phục chồng nhau,
    nơi cũ đóng hẳn sau khi chuyển, tệp bị từ chối tính chung trần. Trần lệnh hợp lệ siết lại ở Phase KP0. Chấp nhận: suy ra khoá/mở khoá (THREAT_MODEL mục 4)
  - [x] Rà app + giao thức (25/12/2026): 0 cao, 2 vừa, 6 thấp. Đã sửa ở mốc E: khoá TPM lỗi tạm không còn bị báo mất khoá, hạn 15 giây bắt tay TLS, dừng
    được khi kẹt lúc nối, `429` chỉ hoãn gửi, dọn dữ liệu và hộp thoại khi bị thu hồi, báo số việc chưa gửi sẽ mất. Rà lại bản sửa: 5 góp ý thấp, đã sửa
  - [ ] FCM: rà khi làm TT5 mốc C (chờ O7)
- [x] Tải thử: 1 đơn vị 50 tài khoản, 20.000 văn bản; đo p95 đồng bộ, thời gian kích hoạt, hạn mức Cloudflare (25/12/2026, `server/scripts/tai-thu.mjs`,
  máy chủ cục bộ workerd trên máy phát triển - staging gói Free chỉ cho 100.000 dòng ghi/ngày). Đẩy tới 50 máy: p50 26 ms, p95 42 ms. Kích hoạt + mở phiên 50 máy
  cùng lúc: p95 1,1 giây. Nối lại 50 máy cùng lúc: p95 1,0 giây. Ảnh chụp đầu 50 máy cùng lúc: 190 giây ⇒ 19,5 giây sau khi bỏ truy vấn con thừa và
  nâng trang lên 2.000 bản ghi (730 ⇒ 286 yêu cầu, máy nặng nhất 18 MiB chưa nén). Sao lưu: 1,8 giây, tệp 3,9 MB (bản cũ ước 36 MB, không khôi phục được vì vượt trần).
  Hạn mức: nhập 20.000 văn bản ghi vài trăm nghìn dòng DO ⇒ đơn vị nhập sổ cũ lớn chia nhiều ngày (KP0, ADR-0026)
- [x] Sao lưu, khôi phục theo luồng (định dạng v2, `*.ndjson.gz.age`): cỡ đơn vị không còn bị chặn bởi bộ nhớ DO, trần 16 MiB và trần 8 MiB của trang quản trị.
  Khôi phục đơn vị lớn chia nhiều ngày trong hạn mức ghi miễn phí (KP0, ADR-0026)
- [x] Diễn tập: thu hồi thiết bị bị mất, khôi phục DO từ sao lưu, xoay KEK, khoá tài khoản khẩn cấp (25/12/2026, `server/test/dien-tap.test.ts` chạy lại ở
  mỗi PR; sổ tay + biên bản `docs/runbooks/DIEN-TAP-DON-VI.md`). Sửa một lỗ hổng: dữ liệu cũ mất sạch thì máy cũ vào lại được với quyền đã bị hạ sau mốc sao lưu
- [x] Từ TT3 (rà PR #144): nạp được bản sao lưu lược đồ cũ (dựng DO ở lược đồ đó, nạp, kiểm băm, nâng); khôi phục mở thế hệ `seq` mới ⇒ con trỏ cũ
  bị `410` (25/12/2026, chỉ sửa máy chủ)
- [x] Từ TT3: `RL_IP` 60/phút cho văn phòng nhiều máy chung NAT. Đã đo (25/12): 50 máy chung một IP, 20.000 văn bản ⇒ lần tải đầu 286 yêu cầu (khoảng 5 phút),
  cả phòng nối lại 150 yêu cầu (khoảng 2,5 phút); app tự lùi dần nên vẫn xong, chỉ chậm. Đã làm ở KP0 (ADR-0026 mục 2 điểm 5): yêu cầu có phiên
  Bearer dùng ngăn đếm IP riêng 600/phút (thiết bị vẫn bị chặn 60/phút, đơn vị 3.000/phút); yêu cầu chưa có phiên giữ 60/phút; kích hoạt giữ 10 lần/15 phút
- [ ] Từ TT4 mốc B (rà PR #148): thêm vân tay khoá Play App Signing vào `site/public/.well-known/assetlinks.json` khi lên Play; 👤 nghiệm thu khoá thiết bị trên máy Windows CÓ TPM (kỳ vọng `phan_cung = true`, CI không có TPM); ghi tên máy vào dữ liệu thu ở ADR-0022 mục 2.1
- [x] Pháp lý (O6), bản nháp: căn cứ + câu hỏi cần gửi, mẫu thoả thuận xử lý dữ liệu, tài liệu kỹ thuật cho hồ sơ cấp độ và đánh giá tác động ở `docs/phap-ly/`
  (25/12/2026). Phát hiện: nơi lưu dữ liệu và "dịch vụ xử lý dữ liệu cá nhân" có thể ảnh hưởng cách vận hành. 25/12: chủ dự án quyết không gửi câu hỏi (O6)
- [x] Nhật ký trang quản trị: `quan_tri` không còn đọc được dòng về đơn vị không được gắn (26/12/2026, rà PR #214 V2)
- [ ] Trước đơn vị thật thứ hai: vai trò riêng cho quản trị đơn vị trên trang quản trị. `quan_tri` hiện còn thấy danh sách tài khoản trang (có email) và phát hành được Danh bạ;
  họ cũng tạo hoặc sửa được tài khoản `giam_sat` (thấy trọn nhật ký) nếu có người trong danh sách Access tiếp tay
- [x] Trang `/rieng-tu-don-vi/`: dữ liệu trên máy chủ, ai xem, giữ bao lâu, lưu ở đâu, quyền của người dùng (26/12/2026); bộ đếm có băm IP dọn chắc mỗi ngày
- [ ] Pháp lý lúc phát hành app có chế độ Đơn vị: `/privacy`, `PRIVACY.md`, điều khoản, An toàn dữ liệu Play (O6 đã chọn cách A); `/privacy` và điều khoản mục 6 đang nói "chỉ trên máy", sửa cùng lúc phát hành
- [x] (25/12/2026) Xoá dữ liệu đúng như `DATA_MAP.md` đã hứa: xoá tài khoản đã nghỉ (bỏ họ tên); dọn thiết bị đã
  thu hồi quá 90 ngày; dọn nhật ký lượt sao lưu quá 12 tháng
- [x] Kho cũ sau khi khôi phục (có chuyển) và nơi nạp thử (nơi nạp dở đã tự xoá sau 3 ngày từ trước): tự xoá sạch sau 30 ngày không còn được định tuyến (rà độc lập PR #201, V1). Rào chắn: D1 xác nhận
  đơn vị đang trỏ kho KHÁC, kho đó có bản sao lưu đạt trong 2 ngày gần nhất và `seq` không thấp hơn; D1 lỗi, thiếu dòng hay trỏ về chính nó thì không xoá.
- [x] Ngừng sử dụng một đơn vị: xuất trao đơn vị, xoá kho + tệp sau 90 ngày. O6 đã chọn cách A ⇒ LÀM, xong trước khi ký thoả thuận với đơn vị đầu tiên. Thiết kế (25/12/2026):
  - [x] **N1 máy chủ**: D1 `0005` thêm `don_vi.ngung_luc`, `xoa_luc`. RPC `ngungDonVi`/`moLaiDonVi` chỉ `he_thong`. Kho ghi `_meta.ngung_luc` TRƯỚC, D1 sau: mọi lệnh, kéo,
    tệp, kích hoạt, lệnh quản trị bị từ chối (thu hồi mọi dòng `thiet_bi` trong kho là đủ đóng các đường của app; còn phải chặn riêng `kichHoat`, `quanTri`, `khoiPhucDonVi`,
    và `chayNhac`); mọi máy bị thu hồi (app tự xoá bản đệm bằng cơ chế `401 thu_hoi` sẵn có); thôi nhắc. Vẫn sao lưu hằng ngày tới lúc xoá. Mở lại trong 90 ngày thì mọi máy kích hoạt lại
  - [x] **N2 xoá sau 90 ngày**: Alarm của kho, chỉ khi D1 trỏ đúng kho này VÀ `ngung_luc` ở D1 và ở kho cùng nói đã quá hạn. Xoá tệp R2 theo từng trang rồi mới dọn kho, sau cùng D1:
    bỏ tên đơn vị, mã kích hoạt, phiên; GIỮ mã thiết bị + cờ thu hồi (mã mờ) để máy lâu không mở vẫn nhận lệnh xoá. Lỗi giữa chừng thì lượt sau làm tiếp. Bản sao lưu tự hết hạn 30 ngày.
    Kho đã bỏ (`xuLyKhoBo`) của đơn vị đã ngừng cũng phải xoá được dù không còn bản sao lưu mới
  - [x] **N3 trang quản trị**: nút "Ngừng sử dụng" / "Mở lại" ở đường nhạy, gõ lại tên đơn vị, hiện ngày sẽ xoá; dòng kiểm toán; bắt xác nhận đã trao bản xuất thì máy chủ mới được tự xoá (thêm cột D1); ngừng thì gỡ `gan_don_vi`
  - [x] **N4 bản xuất trao đơn vị**: công cụ chạy trên máy người vận hành (không chạm giới hạn CPU máy chủ): bản sao lưu đã giải mã + tệp R2 + `KEK_TEP` ⇒ thư mục có trang HTML xem được
    khi không có mạng, CSV từng bảng, tệp gốc đúng băm, bảng kê SHA-256; đóng gói ZIP AES-256, mật khẩu sinh ngẫu nhiên (`server/scripts/xuat-don-vi.mjs`). Không gồm khoá, băm mã kích hoạt, khoá thiết bị
  - [x] **N5**: test (từng điểm từ chối, mở lại, xoá đúng hạn, xoá dở rồi tiếp, đơn vị khác không bị đụng, khôi phục đơn vị đã ngừng bị từ chối), DATA_MAP, THREAT_MODEL, runbook, biên bản xoá mẫu
- [ ] Dựng máy chủ production (runbook `API-HA-TANG.md` mục 2). Xong 25/12: D1 `tsutmylink-api`, R2 `tsutmylink-api-saoluu` (hết hạn 30 ngày), `tsutmylink-tep`, không URL công khai.
  Khoá đã sinh và cất (👤 25/12), `KEK_TEP` đã đặt, máy chủ đã deploy 25/12 (#206), trang quản trị nối ở #207. Còn: nghiệm thu bằng đơn vị giả (tạo đơn vị, tệp, sao lưu, khôi phục)
- [x] Website: trang `/kich-hoat/` (nơi liên kết QR mở ra khi máy chưa có app; không đọc mã), hướng dẫn `/quan-tri-don-vi/`; cả hai ghi rõ đang thử nghiệm (25/12/2026)
- [ ] Website lúc phát hành app có chế độ Đơn vị: cập nhật `/tai-ve/`, trang chủ (câu "dữ liệu chỉ nằm trên máy", "không tài khoản"), đưa hai trang trên vào menu;
  phiếu `WEB` cho website chính. Chưa làm trước vì bản tải công khai chưa có chế độ này
- [x] Bộ quy ước chấp nhận phiếu `XD-0088` (ADR-0044, `v13.123.0`) ⇒ khai `org_workspace` trong `network-egress.json` (23/12/2026)
- [x] W2 (ADR-0022 mục 2.11): máy chủ ghi nơi giữ khoá theo lời khai của máy (`khoa_phan_cung`, lược đồ V7) lúc kích hoạt, hiện ở trang quản trị;
  W7: app chặn chữ có dấu mật ngay ở ô nhập chế độ Đơn vị (25/12/2026)
- [x] W5: diễn tập khôi phục có biên bản (lượt 1 trên máy + CI). 👤 Còn: nút khôi phục trên trang quản trị staging, thu hồi máy thật, bản sao lưu production
- [ ] Cổng ADR-0044 mục 2.3 (👤; bộ quy ước đang sửa theo HD-0282, bỏ phần gửi hồ sơ): nơi lưu dữ liệu, hợp đồng xử lý dữ liệu, hồ sơ đánh giá tác động + chuyển dữ liệu ra nước ngoài (Luật 91/2025,
  NĐ 356/2025), rà độc lập W1-W8 không còn mức cao ⇒ phát hành app có chế độ Đơn vị; thí điểm một đơn vị (O8)

**Nghiệm thu**: đơn vị thí điểm dùng một tuần, lãnh đạo đôn đốc và công chức nhận đúng việc của mình, không sự cố quyền. **Mô hình**: Opus

> **Phase VB1 bản chế độ Trên máy (lập 10/12/2026) đã thay bằng VB1 chế độ Đơn vị ở trên** (ADR-0023: thùng rác nằm ở máy chủ). Mục "xuất các dòng đã chọn" chuyển sang VB3.

### Phase VB2 - Lịch sử sửa từng văn bản (chế độ Đơn vị, ADR-0024)

> Thay bản kế hoạch 10/12/2026 (nhật ký trên từng máy): có máy chủ thì lịch sử ghi ở máy chủ, đủ và giống nhau cho mọi người.

- [x] ADR-0024, THREAT_MODEL T71 trước mã (25/12/2026)
- [x] Mốc A - máy chủ: bảng `lich_su` (lược đồ V9) ghi cùng giao dịch với mỗi lần đổi, `GET /v1/lich-su`, xoá hẳn thì xoá theo; `lich-su.test.ts`, `xam-nhap.test.ts`
- [x] Mốc B - app: xem lịch sử ở chi tiết văn bản (ai, lúc nào, trường nào, cũ và mới), chỉ khi có mạng, không lưu vào máy; `unit_history_test.dart`,
      bài máy chủ thật `thung_rac_giua_hai_may`; kèm sửa ba khe nhỏ của thùng rác do rà PR #186 nêu
- [x] Nghiệm thu staging: 59 mục ĐẠT (25/12/2026, `nghiem-thu-thu.mjs`)

**Nghiệm thu**: test máy chủ + giao diện; xoá hẳn văn bản thì mất cả lịch sử. **Mô hình**: Opus → Sonnet

### Phase VB3 - In / xuất sổ đăng ký văn bản đến, đi

- [x] Đối chiếu mẫu sổ trong Nghị định 30/2020/NĐ-CP từ bản ký số trên cổng Chính phủ TRƯỚC khi làm (nguồn + ánh xạ cột ở ADR-0025)
- [x] Mốc A - XLSX đúng mẫu theo khoảng ngày, chiều đến/đi, hoặc chỉ các dòng đã chọn (từ VB1), ở cả hai chế độ; ô chữ không bao giờ là công thức
- [x] Mốc B - PDF cùng nội dung, in được trên máy không có phần mềm bảng tính (phông Inter nhúng phần chữ có dùng; hàng dài cắt sang trang sau, không mất chữ)
- [x] 👤 Chủ dự án xem bản in thử (25/12/2026)

**Nghiệm thu**: tệp mẫu khớp mẫu sổ, test nội dung ô, chủ dự án xem bản in thử. **Mô hình**: Sonnet

### Phase KP0 - Giữ hệ thống trong gói miễn phí (ADR-0026)

- [x] Đo số dòng ghi mỗi lệnh; bỏ hai chỉ mục thừa (lược đồ V10): tạo văn bản 10 ⇒ 8 dòng; `do-ghi.test.ts` chặn tăng lại
- [x] Trần lệnh ngày 3.000 mỗi máy, 5.000 mỗi đơn vị; app báo trước khi đưa trên 2.500 văn bản một lần
- [x] Khôi phục chia nhiều ngày, gửi lại đúng tệp thì nạp tiếp (máy chủ + trang quản trị)
- [x] Ngăn đếm IP riêng cho yêu cầu có phiên hợp lệ
- [x] Bỏ giả định "gói trả phí" khỏi PLAN, runbook, THREAT_MODEL, ADR-0022
- [x] Lượt nạp thử đang đọc tệp mà lượt khác áp quyền hoặc chuyển đơn vị sang chính nơi đó ⇒ báo gửi lại, không trả số liệu lẫn
- [x] App báo rõ khi máy chủ hoãn gửi: chip "Tạm hoãn gửi", bảng chi tiết nói hết lượt trong ngày (tự gửi khoảng 7 đến 8 giờ sáng hôm sau) hay gửi dồn
- [x] Nghiệm thu staging: ĐẠT ở `d7b6615` (25/12/2026, `nghiem-thu-thu.mjs`)
- [ ] Chạy lại trọn nghiệm thu staging ở bản `main` mới nhất khi tuyến mạng tới `tsumind.com` thông: 25/12 tải lên chỉ 28-70 KB/giây (trang tĩnh cùng tên miền
  cũng vậy), bài tệp 30 MiB quá hạn. Bản chạy tạm với tệp 1 MiB thay tệp 30 MiB: mọi mục ĐẠT ở `041f377` (PR #194) và ở `3bb679f` (PR #197, 59 mục)
- [x] Góp ý giao diện: thanh nút khi chọn nhiều văn bản cao 3 hàng trên điện thoại 360 px ⇒ còn hai nút hay dùng và menu "Thao tác khác" (25/12/2026)
- [ ] Luật tần suất ở tầng ngoài cho `api-tmylink.tsumind.com` (chờ phiên điều phối, phiếu `XD`); cần trước khi ra mắt

**Nghiệm thu**: test máy chủ, trang quản trị, app xanh; staging đạt. **Mô hình**: Opus

## Đợt chuẩn hoá theo yêu cầu chủ dự án 26/12/2026 (phiếu `BG-0028`) - làm lần lượt CN1 → CN6, TRƯỚC P12

### Phase CN1 - Sửa lỗi tạo đơn vị và mọi thao tác nhạy trên trang quản trị

- [x] Tái hiện với phiên nhạy đã hết hạn và với lý do ngắn (máy cục bộ, Chromium thật, máy chủ giả: staging cần người đăng nhập Access); nguyên nhân ở `BG-0028` mục Kết quả
- [x] Đăng nhập lại ở thẻ MỚI, thẻ đang làm đứng nguyên nên biểu mẫu, tệp đã chọn, lý do còn đủ (không cất dữ liệu cá nhân ở đâu). Hết hạn đúng lúc gửi thì báo "CHƯA được gửi"
      và chờ người dùng bấm, không tự gửi lại thao tác
- [x] Hộp lý do: thiếu ký tự thì báo ngay tại ô, không đóng. Ô bắt buộc trống thì báo tại ô
- [x] Mọi thao tác có trạng thái đang gửi, khoá nút chống bấm đôi, và kết quả hiện ở chỗ người dùng đang nhìn; tạo xong mở ngay đơn vị mới, danh sách có đơn vị đó
- [x] Rà cùng lỗi ở mọi chỗ gọi `hoiLyDoNhay`, `goiNhay`, `goiNhayTep`; test cho từng đường
- [ ] 👤 Duyệt lượt deploy trang quản trị rồi tạo "Đơn vị thử nghiệm" trên production

**Nghiệm thu**: chủ dự án tạo được "Đơn vị thử nghiệm" trên production. **Mô hình**: Opus.

### Phase CN2 - Đổi tên hiển thị "Tsu Tmy LINK" thành "Tmy LINK"

- [x] ADR-0027: đổi những gì, giữ những gì. `ProductName` và thư mục trên máy người dùng giữ tên cũ, vì Windows lấy chúng làm đường dẫn dữ liệu
- [x] App, trang quản trị, website, bộ cài, bản kê, logo và ảnh chia sẻ, tài liệu đang dùng, pháp lý, mẫu cửa hàng. Còn hai video demo ở website mang tên cũ: quay lại ở CN6
- [x] Windows: bộ cài và app nhận ra bản cũ đang chạy theo cả hai tiêu đề; CI nâng cấp từ bản phát hành thật `26.12.2301`, kiểm kho dữ liệu, chỗ cài, lối tắt. Android: chỉ đổi nhãn
- [x] Cổng `scripts/kiem-ten-san-pham.py` trong CI chặn tên cũ quay lại (trừ danh sách giữ có lý do)
- [x] Phiếu `WEB` cho website chính; phiếu `HD` cho bộ quy ước (tên sản phẩm trong danh mục thương hiệu): WEB-0054, HD-0287

**Nghiệm thu**: không còn tên cũ trên giao diện nào; nâng cấp trên Windows giữ đủ dữ liệu. **Mô hình**: Opus cho phần đường dữ liệu.

### Phase CN3 - Chuẩn hoá giao diện trang quản trị

- [x] Kiểm kê mọi màn (Tổng quan, Đơn vị, chi tiết đơn vị, Danh bạ, Phát hành, Tài khoản, Nhật ký, hộp thoại) ở 390, 768, 1280, 1920 px, sáng và tối: ảnh chụp + danh sách lỗi
- [x] Một bộ thành phần chung: ô nhập có nhãn trên, gợi ý và lỗi dưới ô; nút chính, phụ, nguy hiểm; thẻ; bảng; trạng thái trống; thông báo. Ô cùng hàng thẳng hàng, cùng chiều cao
- [x] Bố cục dùng hết bề ngang hợp lý trên màn rộng; danh sách đơn vị là bảng, "Tạo đơn vị" là nút mở biểu mẫu riêng; địa chỉ trang ghi thẻ và đơn vị đang mở (F5 không mất chỗ)
- [x] Bàn phím, đọc màn hình, tương phản AA, không tràn ngang, không lỗi CSP

Kiểm kê bản cũ: 90 mục lỗi trên 10 màn × 4 bề rộng × sáng/tối (đích bấm nhỏ, ô lệch hàng, Nhật ký tràn ngang 390 px). Bản mới: 21 màn và hộp, 0 lỗi, không lỗi CSP.
Trang một đơn vị chia bốn phần (Tài khoản và thiết bị, Bộ phận và lịch nhắc, Vận hành, Nhật ký); màn dưới 1100 px mỗi dòng bảng thành một thẻ. Chưa thử với trình đọc màn hình thật.

- [x] 👤 Chủ dự án duyệt (26/12/2026, ủy quyền trong phiên), sau khi rà độc lập và sửa câu báo bị hàng nút che

### Phase CN4 - Chuẩn hoá giao diện app, trước hết là "Đôn đốc" trên điện thoại

- [x] Dựng lại lỗi màn Đôn đốc (`unit_nudge.dart`, `unit_alerts.dart`) ở 360x640, 390x844, xoay ngang, bàn phím mở, cỡ chữ 1,0 / 1,3 / 2,0: vùng văn bản luôn đọc và cuộn được
- [x] Rà mọi màn và hộp thoại của hai chế độ ở cùng ma trận + Windows 1024 tới 2560 px: tràn, che khuất, nút dưới thanh điều hướng, chữ bị cắt
- [x] Test tự động cho ma trận kích thước và cỡ chữ (lỗi tràn là test đỏ), ảnh chuẩn cho các màn chính
- [x] Thống nhất khoảng cách, tiêu đề, thẻ, trạng thái trống giữa các màn
- [x] `single_instance.cpp`: mọi đường giành được mutex đều kiểm bản mang tên cũ còn mở (rà độc lập #220, T-a)
- [x] 👤 Chủ dự án duyệt (26/12/2026, ủy quyền trong phiên). Thử trên điện thoại thật: làm cùng bản phát hành CN6

**Nghiệm thu**: test ma trận xanh; chủ dự án xem ảnh trước khi gộp; thử trên điện thoại thật.

### Phase CN5 - Dữ liệu đúng vai trò, Danh bạ hệ thống theo người dùng

- [x] Rà mọi màn theo năm vai trò của `docs/api/quyen.json`: thấy đúng phần được xem, không hiện nút không có quyền; đối chiếu app, máy chủ, trang quản trị
- [x] Danh bạ hệ thống giống nhau trên mọi thiết bị và hai chế độ (cùng nguồn đã ký, cùng thứ tự, cùng nhóm)
- [x] Cài đặt › "Hệ thống của tôi": chọn các hệ thống mình phụ trách, có tìm kiếm và chọn theo nhóm; danh bạ mặc định chỉ hiện phần đã chọn, luôn có nút xem tất cả; chưa chọn thì hiện tất cả
- [x] ADR-0028: lựa chọn này có đồng bộ giữa các máy của cùng một tài khoản đơn vị không (dữ liệu tối thiểu, chỉ chủ tài khoản đọc được); chế độ Trên máy thì lưu tại máy. Chốt: lưu ở máy, đi theo ghép máy (TsuLink) và sao lưu, không lên máy chủ
- [x] Trạng thái các hệ thống đã chọn: tổng số, đang mở được, chậm, lỗi, lần kiểm gần nhất. Giữ ADR-0007: chỉ `HEAD`, tắt mặc định, kết quả ở máy
- [x] 👤 Quyết 26/12/2026: lãnh đạo được xem trạng thái hệ thống của người khác ⇒ ADR-0029, Phase CN5B
- [x] 👤 Duyệt ảnh CN5 (26/12/2026, ủy quyền trong phiên); rà độc lập rồi gộp

**Nghiệm thu**: test quyền theo vai trò; hai thiết bị cùng tài khoản thấy cùng danh bạ và cùng lựa chọn (nếu ADR chọn đồng bộ). **Mô hình**: Opus.

### Phase CN5B - Lãnh đạo xem trạng thái hệ thống trong phạm vi phụ trách (ADR-0029)

- [ ] Tính lượt ghi theo hạn mức miễn phí; đặc tả lệnh và đường đọc trong `docs/api/dong-bo.md`, quyền trong `quyen.json`
- [ ] Máy chủ: bảng chỉ giữ dòng mới nhất, tự xoá sau 7 ngày và khi khoá/xoá tài khoản, ngoài `thay_doi`, sao lưu và bản xuất; test ma trận quyền năm vai trò × phạm vi phụ trách
- [ ] App: câu báo và đồng ý một lần, gửi gộp khi trạng thái đổi hoặc 6 giờ một lần, xoá khi tắt hoặc bỏ chọn; gặp máy chủ cũ thì không gửi
- [ ] App: màn của lãnh đạo, gộp theo hệ thống rồi tới từng người; vào ma trận khổ màn × cỡ chữ
- [ ] `DATA_MAP.md`, `THREAT_MODEL.md`, `network-egress.json`, `/privacy`, `PRIVACY.md`, điều khoản, mẫu thoả thuận, An toàn dữ liệu trên Play
- [ ] Rà độc lập (bảo mật, dữ liệu cá nhân) trước khi gộp

**Nghiệm thu**: lãnh đạo có phụ trách không thấy người ngoài phạm vi, vai trò khác không thấy ai; liên kết và mục tự thêm không rời máy (test bắt gói gửi). **Mô hình**: Opus.

### Phase CN6 - Nghiệm thu máy chủ chính thức và phát hành

- [ ] 👤 Đo đăng nhập lại sau 15 phút (ADR-0020 mục 2.6); tạo đơn vị giả và ba tài khoản, chạy `nghiem-thu-chinh-thuc.mjs` (`API-HA-TANG.md` mục 3a), sáng hôm sau khôi phục có chuyển rồi chạy bước `sau`
- [ ] Đánh dấu các dòng còn lại cuối `docs/phap-ly/MAU-THOA-THUAN-XU-LY-DU-LIEU.md`
- [ ] Trước khi phát hành app có chế độ Đơn vị: `/privacy`, điều khoản mục 6, An toàn dữ liệu trên Play, `/tai-ve/`, trang chủ, phiếu `WEB`
- [ ] Chụp lại ảnh và quay lại hai video demo của website theo giao diện mới (`site/scripts/tao-anh.mjs`, `tao-video.mjs`; máy chạy cần `ffmpeg` có libsvtav1, máy `dell` chưa có)
- [ ] Phát hành bản mang CN2, CN4, CN5 theo quy trình hiện có

### Phase P12 - Nghiệm thu đa thiết bị + v1.0.0

**Nghiệm thu**: phiên mới điều khiển trình duyệt + điện thoại qua `adb` chạy toàn bộ kịch bản (danh bạ, sổ văn bản, nhắc
việc, giám sát, đồng bộ, sao lưu/khôi phục, khoá app; chỉ tiếng Việt - ADR-0021) trên Windows + Android thật; mọi lỗi tìm thấy có
issue + bản sửa + test hồi quy; phát hành v1.0.0. **Mô hình**: Opus → Sonnet

Việc dồn từ các Phase trước (ghi 09/12/2026):
- [ ] Chế độ máy bay + đo proxy: đủ tính năng trừ kiểm cập nhật; 0 yêu cầu ngoài E1-E5 (phiếu NB1R)
- [ ] Android thật: `FLAG_SECURE` (ảnh app gần đây bị che, chụp màn hình bị chặn; cho phép ở Cài đặt rồi chặn lại), APK ký lại bằng khoá
      khác ⇒ modal "Phiên bản không chính thức" (P11 M1, M2)
- [ ] Cài APK thật qua `adb` + quét VirusTotal bản `v26.12.0803` (P9 M7)
- [ ] 👤 O5 duyệt câu chữ `privacy`/`terms` bản 09/12/2026 (P11 M8)

### GĐ2 - Phase P13 - Linux - ⏸ DỪNG (ADR-0009, chờ chủ dự án chốt ngày)

AppImage + `.deb`/`.rpm` qua kho `linux-packages`, Flatpak tuỳ chọn; secret service cho khoá.

### GĐ3 - Phase P14 - macOS + iOS - ⏸ DỪNG (ADR-0009, chờ chủ dự án chốt ngày)

Theo `APPLE_CICD.md`; quyền mạng nội bộ cho TsuLink; Keychain; App Store Connect.

## Kế hoạch huy hiệu

> Theo bộ quy ước `13.2.0` ADR-0012 + `docs/CERTIFICATION.md` (phiếu `logs/handover/20261203-HH1-*`, 03/12/2026). Repo thuộc tài khoản
> khách `TsuTmyLINK` ⇒ agent chỉ lập kế hoạch + soạn hồ sơ; NỘP chỉ khi chủ dự án ủy quyền cho đúng repo này (ADR-0012 mục 2.5).
> Sản phẩm: website (P10) + app Windows (P8) + app Android (P9) ⇒ C1-C9. Linux/macOS/iOS DỪNG (ADR-0009) ⇒ không lập hồ sơ.

| Mã | Huy hiệu | Trạng thái | Hồ sơ | Hạn | Người làm |
| --- | --- | --- | --- | --- | --- |
| C1 | OpenSSF Best Practices | chưa (Public; trước khai: README/CONTRIBUTING/SECURITY phần English, mẫu Issue báo lỗi, chính sách test viết ra) | `docs/certification/openssf-best-practices.{json,md}` | soạn trong P11; nộp khi được ủy quyền | agent, 👤 đăng nhập |
| C2 | OpenSSF Scorecard | chưa (chưa có `scorecard.yml`) | `.github/workflows/scorecard.yml` (ghim SHA) | P11 | agent |
| C3 | Ký + chứng thực bản phát hành (Sigstore, attestation, SBOM) | chưa (chưa có Release) | `docs/APP_INTEGRITY.md` của bộ quy ước | bản đầu tiên P8 | agent (CI) |
| C4 | Microsoft Partner Center (Store) + IARC | đang soạn (hồ sơ 04/12; tài khoản chung đã có 24/12, KN-0074) | `docs/certification/microsoft-store.md` | P8 | 👤 đồng ý nộp + agent soạn |
| C5 | winget-pkgs / Scoop | đang soạn (bộ sinh manifest + CI 04/12; nộp sau M8, 👤 duyệt mã winget) | `docs/certification/winget-scoop.md` | P8 | agent (CI) |
| C6 | Ký mã Windows (chỉ SignPath Foundation; Certum: không áp dụng - có phí) | không áp dụng: giấy phép độc quyền (không OSI ⇒ không SignPath), chi phí 0 ⇒ không mua chứng thư (chủ dự án chốt 04/12) | `docs/certification/ky-ma-windows.md` | - | - |
| C7 | Microsoft WDSI (báo nhầm) | không áp dụng tới khi có tệp bị gắn cờ | `docs/certification/wdsi.md` | khi phát sinh | agent soạn, 👤 đăng nhập |
| C8 | Google Play Console (An toàn dữ liệu, IARC, quyền truy cập app) | chưa (khai đúng: quyền `INTERNET` chỉ cho giám sát HEAD người dùng bật, không thu thập dữ liệu) | `docs/certification/google-play.md` | P9 | 👤 tài khoản + agent soạn |
| C9 | Google Search Console + Bing Webmaster | chưa (cần O3, website P10) | `docs/certification/search-console.md` | P10 | 👤 xác minh DNS, agent theo dõi |
| C10 | Nhãn hiệu (Cục SHTT) | không áp dụng: thuộc thương hiệu TsuMIND do phiên điều phối lập | - | - | - |
| C11 | Quyền tác giả phần mềm | không áp dụng: có phí (nguyên tắc chi phí 0) | - | - | - |

## 8. Quy tắc chung cho mọi phiên

- Đầu phiên: đọc `CLAUDE.md` → `AGENTS.md` → `logs/STATE.md` → phiếu mới nhất → Phase đầu tiên còn `- [ ]`; `akb start`.
- Khoá tệp trong `logs/LOCKS.md` trước khi sửa, nhả ngay khi xong.
- Không tự cắt phạm vi Phase để đỡ token; ngữ cảnh >= 75 % thì chốt tiến độ vào PLAN/STATE + phiếu rồi làm tiếp (AGENT_PROTOCOL 4.5).
- Mọi dữ liệu mẫu, ảnh chụp màn hình, video dùng **dữ liệu giả** rõ ràng; không tên/số văn bản thật.
- Không câu chữ "do AI thực hiện" trong sản phẩm, commit, PR.
