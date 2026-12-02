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
│   ├─ Kho dữ liệu: SQLite + SQLCipher ◄── khoá từ kho khoá nền tảng           │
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
| Sổ văn bản, nhắc việc | Chỉ trong CSDL trên thiết bị | SQLCipher, khoá app |
| Đồng bộ | Thiết bị ↔ thiết bị cùng mạng | mTLS + ghim vân tay, delta HLC |
| Gói cấu hình | Đơn vị → tệp/QR/tệp tĩnh trên website → app | Chữ ký Ed25519, ghim khoá |
| Giám sát | App → trang công khai của hệ thống | Không cookie, ≥ 5 phút/hệ thống |
| Đăng nhập hệ thống | Trình duyệt hệ điều hành ↔ IdP (SSO/VNeID) | App không tham gia |

## 3. Mô-đun lõi (dự kiến, chốt ở P2)

`store` (kết nối, migration, khoá) · `model` (đơn vị, nhóm, hệ thống, văn bản, nhắc việc, ghi chú) · `search` ·
`sync` (HLC, bia mộ, bộ chuyển TsuLink) · `pack` (đọc/ký/kiểm gói) · `monitor` · `io` (CSV/XLSX) · `audit` · `error` (mã lỗi có kiểu, không chuỗi hiển thị).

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
