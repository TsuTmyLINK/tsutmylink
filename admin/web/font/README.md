# Font của trang quản trị

- `bieu-tuong.woff2`: tập con 22 biểu tượng Material Icons (Google, Apache License 2.0), cùng nguồn với app Flutter để nhóm hiện đúng biểu
  tượng như trong app. Danh sách tên ⇒ mã: `web/bieu-tuong.ts`. Tạo lại khi thêm biểu tượng:
  `pyftsubset MaterialIcons-Regular.otf --unicodes=<mã> --flavor=woff2 --no-layout-closure` (tệp nguồn nằm trong Flutter SDK, `bin/cache/artifacts/material_fonts/`).
- Giấy phép Apache 2.0 của biểu tượng: `web/public/giay-phep/Apache-2.0-MaterialIcons.txt` (phục vụ cùng bản dựng).
- Inter, Chivo Mono: dùng chung tệp của website (`site/public/fonts/`), Vite chép vào bản dựng. Giấy phép SIL OFL 1.1: `web/public/giay-phep/`.
