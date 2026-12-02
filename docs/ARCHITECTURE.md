# Kiến trúc - Tsu Tmy LINK

> Quyết định và lý do: `docs/adr/ADR-0001-kien-truc-tsutmylink.md`. Mối đe doạ: `docs/THREAT_MODEL.md`.

## 1. Sơ đồ khối

```text
┌──────────────── Thiết bị của cán bộ (Windows / Android / ...) ────────────────┐
│  App Flutter (apps/tmylink)                                                   │
│   ├─ Giao diện: tsumind_ui, i18n ARB (vi, en), bố cục thích ứng               │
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

Bản vá `third_party/libsqlite3-sys` (SQLite3MC) nạp qua `[patch.crates-io]`; cách nâng cấp ở `TMYLINK.md` cùng thư mục.

## 4. Bố cục website `tmylink.tsumind.com` (P10)

Không dùng kiểu "hero + lưới khối tính năng". Trang chủ kể chuyện theo **dòng thời gian một ngày làm việc**:

1. **7:30 - Mở máy**: ảnh/video app khởi động, Tổng quan hiện văn bản tới hạn hôm nay (dữ liệu giả).
2. **8:00 - Vào hệ thống**: `Ctrl+K` gõ "hộ tịch", mở đúng hệ thống trong trình duyệt (video ngắn).
3. **10:00 - Hệ thống chậm**: thẻ giám sát chuyển vàng, thông báo (ảnh động).
4. **14:00 - Nhận văn bản**: thêm vào sổ, đặt hạn, nhắc việc (video).
5. **17:00 - Về nhà**: quét QR, điện thoại có đủ dữ liệu, không qua internet (video hai màn hình).
6. Dải cuối: tải về theo nền tảng (tự nhận hệ điều hành), liên kết mã nguồn `github.com/Tmy156/LINK`, cam kết dữ liệu.

Trang phụ: Tải về, Hướng dẫn, Gói cấu hình, Bảo mật & quyền riêng tư, Điều khoản. Video quay tự động từ integration test;
ảnh AVIF/WebP có `srcset`; tôn trọng `prefers-reduced-motion`; kiểm bố cục 320 → 3840 px.
