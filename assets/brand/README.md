# Bộ nhận diện Tsu Tmy LINK

Logo riêng của sản phẩm (BRAND_ASSETS mục 15), chủ dự án giao ngày 05/12/2026 (Phase BR-0001). Mọi logo, icon, favicon của
website và app đều **sinh** từ một ảnh gốc, không cắt tay từng cỡ.

## Ảnh gốc

| Tệp | Kích thước | SHA-256 |
| --- | --- | --- |
| `source/logo-tsutmylink.png` | 1024 × 1024 RGBA, nền trắng; ô xanh đen bo góc 516 px ở giữa, dải lụa xanh dương + vàng kim, không có chữ | `ead34e0bf116d388186635d0ff5b1fa890a88f0c959a7c09beb32306dabd1448` |

Ảnh gốc giữ nguyên, không sửa đè. SHA-256 cũng ghi trong `brand.json`: dây chuyền từ chối chạy khi ảnh lệch.

## Đổi logo

```bash
(cd site && npm ci)                       # một lần: sharp đã ghim của website
# 1. thay assets/brand/source/<tệp>, sửa "source" + "sha256" (và vùng cắt "mark.crop" nếu bố cục khác) trong brand.json
node site/scripts/brand-assets.mjs        # 2. sinh lại mọi bản, tự xoá tệp cũ không còn dùng
(cd site && node scripts/tao-og.mjs)      # 3. chụp lại ảnh chia sẻ (cần Chromium của Playwright)
```

CI (`website.yml`) chạy `node scripts/brand-assets.mjs --check`: tệp đã commit lệch ảnh gốc hoặc thừa tệp ⇒ đỏ.

## Hai bản dựng

- **Ô**: giữ nguyên ô xanh đen của ảnh gốc, xoá nền trắng nối liền mép. Dùng cho icon ứng dụng của hệ điều hành: `.ico` Windows
  (8 lớp 16-256), tile MSIX, launcher Android, PWA `android-chrome-*`, ảnh đầu vào ghép huy hiệu "bản cũ".
- **Dấu**: dải lụa trên nền trong suốt (khoá màu theo khoảng cách tới nền ô chuyển sắc, khử pha trộn). Dùng cho giao diện: header
  website, favicon, ảnh OG, thanh bên app. `maskable` và `apple-touch-icon` đặt dấu lên nền đặc chuyển sắc lấy mẫu từ ô.

Danh sách đầu ra đầy đủ ở phần chú thích đầu `site/scripts/brand-assets.mjs`.

## Ngoại lệ logo minh hoạ: dùng raster, không dùng SVG (mục 15.4)

Logo có chuyển sắc và bóng khối. Đã thử vector hoá bằng `vtracer` 0.6.4 (`--colormode color -p 6 -f 4 -g 16 -m spline`) trên bản dấu
đã tách nền: kết quả bị bệt màu, mất chuyển sắc trên dải lụa, có viền tối răng cưa quanh nét vàng kim, và SVG nặng **85 KB** sau SVGO
(222 KB trước SVGO). So sánh (trái: raster của dây chuyền, phải: vtracer): `bang-chung/raster-vs-vtracer.webp`.

Vì vậy giao diện dùng raster nền trong suốt, phục vụ bằng `<picture>` AVIF → WebP → PNG theo mật độ điểm ảnh. Có tệp vector gốc ⇒
quay về SVG.

## Nợ độ phân giải

Ô trong ảnh gốc chỉ có 516 px, vùng dấu khoảng 390 px. Các bản tới 256 px là thu nhỏ (sắc nét). `android-chrome-512x512.png` gần 1:1.
`apps/tmylink/assets/icon/tmylink-icon-1024.png` (đầu vào ghép huy hiệu) là bản **phóng to** từ 516 px: không lộ ra người dùng vì
công cụ ghép chỉ xuất tới 256 px. Có ảnh gốc ≥ 1536 px hoặc vector ⇒ thay ảnh gốc rồi chạy lại.
