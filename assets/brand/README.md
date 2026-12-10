# Bộ nhận diện Tsu Tmy LINK

Logo riêng của sản phẩm (BRAND_ASSETS mục 15 + 15.1). Chủ dự án ủy quyền agent tự thiết kế ngày 10/12/2026 (phiếu HD-0127),
thay logo dải lụa của Phase BR-0001 (ảnh raster chỉ khoảng 390 px, không đạt chuẩn logo nguồn >= 512 px; ảnh cũ còn trong lịch sử git).

## Ý tưởng

Vòng vuông (đơn vị, hệ thống) lồng vòng tròn (con người) - một mắt nối "LINK". Xanh dương là chuyển đổi số, vàng là sự ấm áp,
năng động. Không chữ, không nền; tên sản phẩm đặt bằng chữ giao diện cạnh logo.

## Nguồn (SVG, nền trong suốt)

| Tệp trong `source/` | Dùng khi |
| --- | --- |
| `tmylink-logo.svg` | nền Tối (mặc định) |
| `tmylink-logo-light.svg` | nền Sáng (vàng hổ phách đậm hơn, đạt khoảng 3:1 trên trắng) |
| `tmylink-logo-adaptive.svg` | một tệp tự theo `prefers-color-scheme` (favicon SVG) |

Màu nền Tối: xanh `#0F5BE0` → `#3B8BFF`, vàng `#FFAE1A` → `#FFD84D`. Nền Sáng: xanh `#0A47B8` → `#2370F0`, vàng `#A86800` → `#CC8A00`.

Icon của hệ điều hành/cửa hàng (`.ico`, tile MSIX, launcher Android, PWA, apple-touch) dùng ô trắng bo góc theo yêu cầu nền tảng,
sinh từ logo bản Sáng (ngoại lệ mục 15.1 điểm 1).

## Đổi logo

```bash
(cd site && npm ci)                       # một lần: sharp đã ghim của website
# 1. sửa SVG trong assets/brand/source/, cập nhật sha256 trong brand.json
node site/scripts/brand-assets.mjs        # 2. sinh lại mọi bản, tự xoá tệp cũ không còn dùng
(cd site && node scripts/tao-og.mjs)      # 3. chụp lại ảnh chia sẻ (cần Chromium của Playwright)
```

CI (`website.yml`) chạy `brand-assets.mjs --check` và `check-logo-nen.py`. Cổng logo bỏ qua `tsumind-symbol-*` (logo thương hiệu
mẹ, nguồn ở bộ quy ước).

Danh sách đầu ra đầy đủ ở phần chú thích đầu `site/scripts/brand-assets.mjs`.
