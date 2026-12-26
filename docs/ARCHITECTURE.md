# Kiến trúc - Tmy LINK

> Quyết định và lý do: `docs/adr/ADR-0001-kien-truc-tsutmylink.md`. Mối đe doạ: `docs/THREAT_MODEL.md`.

## 1. Sơ đồ khối

```text
┌──────────────── Thiết bị của cán bộ (Windows / Android / ...) ────────────────┐
│  App Flutter (apps/tmylink)                                                   │
│   ├─ Giao diện: tsumind_ui, chuỗi ARB chỉ tiếng Việt, bố cục thích ứng        │
│   ├─ Danh bạ ── mở URL ──► trình duyệt hệ điều hành / Custom Tabs (ADR-0002) │
│   └─ flutter_rust_bridge                                                      │
│        ▼                                                                      │
│  Lõi Rust (crates/tmylink-core)                                               │
│   ├─ Kho dữ liệu: SQLite3MC (SQLCipher v4) ◄── khoá từ kho khoá nền tảng     │
│   ├─ Tìm kiếm FTS5 tiếng Việt   ├─ HLC + bia mộ   ├─ Nhật ký thao tác         │
│   ├─ Gói cấu hình .tmypack (Ed25519)   ├─ Nhập/xuất CSV/XLSX                  │
│   └─ Giám sát truy cập (reqwest + rustls, ẩn danh, giới hạn tần suất)         │
│        ▼                                                                      │
│  TsuLink (tsulink_dart): ghép đôi QR, mTLS, đồng bộ delta, .tsubak            │
└───────────────┬───────────────────────────────────────────────────────────────┘
                │ Wi-Fi nội bộ (không internet)            ▲ HTTPS ẩn danh
                ▼                                          │ (giám sát, tải gói đã ký)
        Thiết bị khác của cùng cán bộ           Hệ thống Bộ/tỉnh, tmylink.tsumind.com
```

## 2. Luồng dữ liệu chính

| Luồng | Đi đâu | Bảo vệ |
| --- | --- | --- |
| Sổ văn bản, nhắc việc | Chỉ trong CSDL trên thiết bị | SQLCipher v4 (AES-256 + HMAC từng trang, cả WAL), khoá app |
| Đồng bộ | Thiết bị ↔ thiết bị cùng mạng | mTLS + ghim vân tay, delta HLC |
| Gói cấu hình | Đơn vị → tệp/QR/tệp tĩnh trên website → app | Chữ ký Ed25519, ghim khoá |
| Giám sát | App → trang công khai của hệ thống | Không cookie, ≥ 5 phút/hệ thống |
| Đăng nhập hệ thống | Trình duyệt hệ điều hành ↔ IdP (SSO/VNeID) | App không tham gia |

## 3. Mô-đun lõi (chốt ở P2 - ADR-0004)

| Mô-đun `tmylink-core` | Việc | Phase |
| --- | --- | --- |
| `store` | Mở kho mã hoá (SQLite3MC lược đồ SQLCipher v4, khoá thô 256 bit), migration có phiên bản, CRUD có kiểu, ghi kèm HLC + nhật ký + FTS trong một giao dịch | P2 |
| `key` | `DbKey` (xoá về 0), trait `KeyProvider` (bản thật theo nền tảng ở P4) | P2 → P4 |
| `model` | Đơn vị, nhóm, hệ thống, văn bản, nhắc việc, ghi chú, cài đặt; khai báo cột dùng chung cho CRUD và đồng bộ | P2 |
| `hlc` · `sync` | Đồng hồ logic lai; xuất/áp thay đổi LWW + bia mộ, hợp nhật ký thao tác | P2 (truyền tải P7) |
| `text` · `query` | Chuẩn hoá tiếng Việt, FTS5 có/không dấu, tô sáng ánh xạ ngược; lọc/sắp/phân trang | P2 |
| `error` | Lỗi có kiểu + `code()` ổn định cho ARB, không chuỗi hiển thị | P2 |
| `pack` · `monitor` | Gói cấu hình `.tmypack` (Ed25519), giám sát truy cập | P3 |
| `io` | Nhập/xuất CSV/XLSX (dùng `Store::insert_many`) | P5 |

**Chế độ Đơn vị (ADR-0022, TT3)** - crate `tmylink-sync`, giao thức `docs/api/dong-bo.md`:

| Mô-đun `tmylink-sync` | Việc |
| --- | --- |
| `thong_diep` | Bộ đọc chặt mọi thông điệp máy chủ (fuzz `sync_message`) + bộ dựng lệnh/phiên/kích hoạt, phiên bản `v: 1` |
| `ban_dem` | Bản đệm SQLCipher RIÊNG (`store::open_encrypted`, khoá riêng): bản ghi đã chiếu theo quyền, con trỏ `seq`, ảnh chụp tải dở, hàng đợi lệnh bền + lệnh lỗi, xoá sạch khi thu hồi |
| `dong_bo` | Bộ máy một thiết bị: phiên ES256 (đổi sau 8 phút theo đồng hồ đơn điệu) ⇒ ảnh chụp ⇒ gửi hàng đợi ⇒ WebSocket; mã đóng 4000/4401/4408/4409; lùi dần (`lui_dan`) |
| `mang` · `ky` | Trait `Mang` (thật: reqwest + tokio-tungstenite trên tokio-rustls, kho gốc Mozilla; test: máy chủ giả/mạng chập chờn) · trait `KyThietBi` + DER ⇒ chữ ký thô |

Cầu Dart: `crates/tmylink-ffi/src/api/unit_sync.rs` (`unit_activate`, `UnitSync.open/events/records/enqueue/...`, `unit_wipe_cache`); bộ máy
chạy trên runtime tokio riêng của cầu, sự kiện qua `StreamSink`; ký qua callback Dart gọi kho khoá nền tảng.

Bản vá `third_party/libsqlite3-sys` (SQLite3MC) nạp qua `[patch.crates-io]`; cách nâng cấp ở `TMYLINK.md` cùng thư mục.

## 3b. Gói cấu hình + giám sát (chốt ở P3 - ADR-0005)

| Mô-đun | Việc |
| --- | --- |
| `tmylink-core::pack` | Đọc/ký `.tmypack` v1 (phong bì JSON, payload chuẩn hoá, Ed25519 tách miền), vân tay khoá, PEM PKCS#8. Không mạng, không CSDL - đích fuzz |
| `tmylink-core::pack_store` | `check_pack` (hạn, khoá ghim, serial) → `install_pack` (xác nhận vân tay lần đầu, áp nội dung một giao dịch, mã UUIDv8 tất định) / `remove_pack` |
| `tmylink-core::monitor` | `monitor_due` (lịch 5 phút + độ lệch rải), `record_check`/`monitor_history`/`monitor_latest` (lịch sử cục bộ 7 ngày) |
| `tmylink-core::monitor::Monitor` (tính năng `monitor`) | Client reqwest + rustls riêng: HEAD, chuyển hướng có kiểm, chặn địa chỉ cục bộ, đo thời gian, ngày hết hạn chứng thư; `check_all` 4 lượt đồng thời |
| `tmylink-cli pack` | `keygen`, `pubkey`, `sign`, `verify`, `inspect` cho văn thư/lãnh đạo |
| `packs/` | Gói mẫu `an-giang-nui-cam` (nguồn JSON + tệp đã ký) |
| `fuzz/` | `pack_read`, `pack_payload` (nightly ghim, ngoài workspace) |

Lược đồ v2: `systems.monitor_hosts` (đồng bộ), `packs` + `monitor_checks` (riêng thiết bị).

Lược đồ v7 (QT4, ADR-0019 mục 2.4): `tmylink-core::directory::apply` đưa bản phát Danh bạ hệ thống vào bảng `danhba_*` (riêng thiết bị, không
đồng bộ, không sao lưu). Ghim/giám sát mục bản phát là `settings` `danhba.ghim.<mã>` / `danhba.giamsat.<mã>` (= liên kết lúc bật), chỉ ghi theo lựa chọn
của người dùng. **Mọi chỗ đọc danh bạ dùng view `directory_systems`** (`Store::directory_*`), không đọc thẳng bảng `systems`.
"Hệ thống của tôi" (ADR-0028) là `settings` `danhba.cuatoi.<mã>` (`1`/`0`, mọi loại mục), ghi từng thay đổi qua `Store::change_my_systems`, đọc qua `Store::my_systems`; đi theo
TsuLink và `.tsubak`, không lên máy chủ đơn vị.
`danhba_seen` giữ tên miền người dùng đã thấy của từng mục: khác tên miền hiện tại ⇒ `Store::moved_systems` ⇒ thẻ có dấu báo, mở phải xác nhận
(`acknowledge_system` chỉ nhận đúng liên kết đã hiện trong hộp hỏi). Tên đơn vị của bảng theo dõi là `settings` `don_vi.ten` (đồng bộ), chưa đặt thì
lấy từ gói cài gần nhất (`Store::unit_name`).

## 3c. App Flutter (chốt ở P4 - ADR-0006)

| Lớp | Thư mục | Vai trò |
| --- | --- | --- |
| Cầu nối | `crates/tmylink-ffi`, `apps/tmylink/lib/src/bridge/generated` | frb 2.13.0: `DirectoryHandle` (mở/tạo CSDL, nhóm, hệ thống, tìm, ghim, gói), PIN Argon2id, lỗi có mã ổn định |
| Khởi động | `lib/src/bootstrap` | `PlatformBindings` (kho bảo mật, PIN, sinh trắc, mở URL, chọn tệp, mở CSDL); bản thật `platform_native.dart`, bản giả trong `test/support.dart` |
| Dịch vụ | `lib/src/services` | `AppLockController` (khoá app), `SettingsStore` (giao diện; chỉ tiếng Việt), `UrlOpener` (`safeHttpsUri`), `PackFilePicker` |
| Dữ liệu | `lib/src/data` | `DirectoryRepository` (Rust thật / bộ nhớ cho test) |
| Màn hình | `lib/src/features` | `shell` (điều hướng thích ứng < 600 thanh dưới, 600-1023 ngăn gọn, ≥ 1024 ngăn mở; `Ctrl+K`), `directory` (danh bạ, bảng lệnh), `packs` (nhập gói, đối chiếu vân tay), `lock`, `settings` |
| Giao diện | `lib/src/ui/theme`, `lib/l10n` | token sinh từ bộ quy ước, `tsumind_ui`, phông Inter/Exo 2; một tệp ARB `vi` (chỉ tiếng Việt - ADR-0021 bộ quy ước, không dò ngôn ngữ hệ thống), cổng chặn chuỗi cứng (`test/l10n_test.dart`) |

Khởi động: đọc khoá CSDL trong kho bảo mật → chưa có CSDL thì sinh khoá, **cất khoá trước** rồi tạo → mở `DirectoryHandle`
→ dựng `AppScope`; có bộ kiểm PIN thì vào màn khoá trước. CSDL ở `<application support>/tmylink.db`.

## 3d. Vị trí cài đặt (đối chiếu `INSTALL_LOCATIONS.md` v1.0.0 mục 2-3, 04/12/2026, bản kế tiếp sau `v26.12.0401`)

`<Sp>` = `Tsu Tmy LINK`, tên thư mục giữ từ trước khi đổi tên hiển thị thành `Tmy LINK` (ADR-0027) (Runner.rc `CompanyName` = `TsuMIND`, `ProductName` = `Tsu Tmy LINK`). Bộ cài NSIS `packaging/windows/tmylink.nsi`
chạy `RequestExecutionLevel user` (không UAC); `app-integrity.json` khai `install_scope: "per-user"`.

| Mục | Chuẩn | Bản kế tiếp | Kết quả |
| --- | --- | --- | --- |
| Chương trình (Windows) | `%LOCALAPPDATA%\Programs\TsuMIND\<Sp>` (`SHOULD`) | `%LOCALAPPDATA%\Programs\TsuMIND\Tsu Tmy LINK` (bản cài từ `26.12.0401` giữ chỗ cũ khi cập nhật) | đạt |
| Dữ liệu người dùng (Windows) | `%APPDATA%\TsuMIND\<Sp>` (`MUST`) | `%APPDATA%\TsuMIND\Tsu Tmy LINK\tmylink.db` (`getApplicationSupportDirectory`) | đạt |
| Bộ đệm (Windows) | `%LOCALAPPDATA%\TsuMIND\<Sp>\Cache` | `...\Cache\integrity` (bản kê phiên bản), `...\Cache\update` (gói cập nhật tạm) | đạt |
| Nhật ký | `%LOCALAPPDATA%\TsuMIND\<Sp>\Logs` | không ghi tệp nhật ký | không áp dụng |
| Lối tắt | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\TsuMIND\<Sp>.lnk` (`SHOULD`) | `$SMPROGRAMS\TsuMIND\Tmy LINK.lnk` (bộ cài xoá lối tắt mang tên cũ) | đạt |
| winget | `Scope: user`, cài im lặng | manifest `Scope: user`, `InstallerType: nullsoft` (winget tự dùng `/S`) | đạt |
| Scoop | dữ liệu ngoài thư mục Scoop | dữ liệu ở `%APPDATA%` như trên | đạt |
| Android | hộp cát | `getApplicationSupportDirectory` (hộp cát) | đạt |

Gỡ cài đặt KHÔNG xoá dữ liệu (ADR-0008). Đổi thư mục chương trình chỉ áp cho bản cài mới; bản đã cài giữ chỗ cũ nhờ
`InstallDirRegKey HKCU` (không di chuyển dữ liệu nên không cần bước chuyển `INSTALL_LOCATIONS.md` mục 6).

## 4. Website sản phẩm `tmylink.tsumind.com` (P10)

Khai báo theo PRODUCT_POLICY 5.1 điểm 3 (đối chiếu toàn hệ: `logs/NN1_TRACKER.md` của bộ quy ước).

- **Kiểu hero**: "lịch trình một ngày" - chữ trái; phải là ảnh app thật trên khung máy + **thẻ lịch trình chồng góc dưới trái**
  (07:30 → 17:00, mỗi dòng là liên kết tới một giờ trong dòng thời gian). Khác: terminal (tsuguard), trước/sau (tsuscan),
  bảng thao tác (tsufiles), ảnh tràn phải không thẻ (lotus-share).
- **Bố cục khối**: dòng thời gian một ngày làm việc - trục dọc, cột giờ dính bên trái (`position: sticky`), mỗi giờ: chữ +
  ảnh/video. Không có lưới thẻ tính năng. Thứ tự: hero → 07:30 Mở máy (Tổng quan) → 08:00 Vào hệ thống (`Ctrl+K`) →
  10:00 Hệ thống chậm (giám sát) → 14:00 Nhận văn bản (sổ + nhắc việc) → 17:00 Về nhà (laptop + điện thoại, đồng bộ không
  qua internet) → cam kết dữ liệu (4 câu, viền trái) → nền tảng (trạng thái bằng chữ, tô máy đang xem) → hỏi đáp → hệ sinh thái.
- **Điểm nhấn / chuyển động**: ảnh hiện dần theo cuộn bằng CSS `animation-timeline: view()` (chỉ khi trình duyệt hỗ trợ và
  không `prefers-reduced-motion`; không JS). Phông Inter (cùng app) + Chivo Mono cho giờ, vân tay.
- **Kỹ thuật**: `site/` Astro 7 tĩnh, JS duy nhất `public/theme.js` (giao diện, nút chép, nhận hệ điều hành tại chỗ); CSP không
  `unsafe-inline`; Cloudflare Pages dự án `tsutmylink` (token tầng 0 chỉ `Pages · Edit`), deploy `.github/workflows/website.yml`.
  Lớp bản sắc `tokens/products/tmylink` chưa có ở bộ quy ước (phiếu HD) - đang dùng token nền.
- **Ảnh**: màn hình thật dựng bằng `apps/tmylink/test/website_shots_test.dart` (dữ liệu giả `.example`, mật độ 2) →
  `site/scripts/tao-anh.mjs` (AVIF + WebP, `srcset`). Video 08:00 + 14:00 (vi): cùng tệp test quay khung
  hình 10 khung/giây + mốc phụ đề → `site/scripts/tao-video.mjs` (ffmpeg: WebM AV1 libsvtav1 + MP4 H.264 High + WebVTT);
  không tự phát, không tiếng, `preload="none"`, poster là ảnh cùng màn.
- **Trang**: `/`, `/tai-ve/`, `/huong-dan/`, `/goi-cau-hinh/` (gói mẫu đã ký chép từ `packs/` lúc dựng, vân tay tính lại),
  `/bao-mat/`, `/privacy/`, `/terms/`, `/nhat-ky/`, 404. Chỉ tiếng Việt (ADR-0021): trang `/en/*` cũ chuyển 301 về trang
  tiếng Việt tương ứng (`public/_redirects`), không `hreflang`.
- **Cổng**: `check-dist` (title, canonical, không hreflang/`/en/`, `_redirects`, JSON-LD, CSP, sitemap, liên kết, security.txt), `check:a11y` (axe WCAG 2.2
  AA, Sáng + Tối), `check:theme`, `check:perf` (LCP/JS/CLS), `check:bo-cuc` (320 → 3840 px).
