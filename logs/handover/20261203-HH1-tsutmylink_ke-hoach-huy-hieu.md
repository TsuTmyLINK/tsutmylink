# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - HH1: lập "Kế hoạch huy hiệu" cho repo `TsuTmyLINK/tsutmylink`

- **Mã phiếu**: 20261203-HH1-tsutmylink (`HD` + yêu cầu chủ dự án; Phase HH1 ở bộ quy ước)
- **Từ**: `tsumind-org/tsumind-standards` (phiên `tsudev-standards`) - **Đến**: `TsuTmyLINK/tsutmylink` (`~/projects/tsutmylink`)
- **Thời điểm**: 03/12/2026
- **Trạng thái**: XONG mục 1 (03/12/2026); mục 2-4 theo kế hoạch
- **Ưu tiên / hạn**: trung bình - lập kế hoạch trong 7 ngày (10/12/2026); hồ sơ theo hạn trong kế hoạch
- **Chuẩn**: bộ quy ước `13.2.0` - ADR-0012, `docs/CERTIFICATION.md` (PR tsumind-standards #204; trước khi gộp đọc trên nhánh `hh1-chuong-trinh-huy-hieu`)

## 1. Bối cảnh

Chủ dự án (03/12/2026): mọi lập trình viên/agent khi xây dựng dự án/sản phẩm phải có KẾ HOẠCH và QUY TRÌNH đăng ký huy hiệu/nhãn/thương
hiệu/bản quyền (OpenSSF Best Practices, Microsoft, Google, nền tảng khác); agent được tự mở trình duyệt điền đầy đủ, chính xác để hồ sơ được chấp nhận.

## 2. Việc cần làm (chỉ repo này)

- [ ] 1. Thêm `## Kế hoạch huy hiệu` vào `docs/PLAN.md` theo `CERTIFICATION.md` mục 3: chọn các mã C1-C11 áp cho loại sản phẩm (mục 2),
      mỗi dòng có trạng thái, đường dẫn hồ sơ, hạn, người làm. Nền tảng đang DỪNG (Linux/macOS/iOS, ADR-0009) ⇒ không lập hồ sơ mới.
- [ ] 2. Repo chưa có hồ sơ OpenSSF Best Practices: nếu repo **Public** ⇒ soạn `docs/certification/openssf-best-practices.{json,md}` (mẫu: bộ quy ước `docs/certification/`), làm cho đạt mọi tiêu chí MUST trước, chạy thử `bp-wsl.cjs new` + `fill` (chưa `--submit`), ghi id vào kế hoạch; NỘP chỉ khi chủ dự án ủy quyền cho đúng repo này (ADR-0012 mục 2.5). Repo **Private** ⇒ C1 `không áp dụng: Private`.
- [ ] 3. Hồ sơ cửa hàng/nền tảng đang có (Microsoft Store, Google Play, winget...): chuyển câu trả lời vào `docs/certification/<kenh>.md`
      (hoặc trỏ tới `docs/store/<kenh>.md` đang có) để lần sau tái dùng.
- [ ] 4. Sync bộ quy ước `13.2.0` khi đã phát hành.


## 3. Rào chắn (ADR-0012 mục 2.3-2.5, `CERTIFICATION.md` mục 4)

- Trả lời ĐÚNG SỰ THẬT kèm bằng chứng trên nhánh mặc định; chưa đạt ⇒ làm cho đạt trước rồi mới khai; không câu chữ "do AI thực hiện".
- 👤 tự đăng nhập/2FA; agent KHÔNG nhập mật khẩu, mã 2FA, thanh toán, giấy tờ tuỳ thân; không dùng tài khoản `nguoi-duyet`/`cam` trong trình duyệt.
- Công cụ OpenSSF: `~/projects/logs/tools/bestpractices/bp-wsl.cjs` (hồ sơ trình duyệt `~/.config/tsumind/bp-profile`, một tiến trình một
  lúc - lỗi profile bận ⇒ chờ). Chủ mọi hồ sơ BP: bestpractices.dev user 61041 = GitHub `tsumind-tsudev`.

## 4. Bài học rút ra

- Hồ sơ BP tra theo `repo_url`, không theo chuyển hướng GitHub (AKB `tsudev-ui-flutter#LES-20261201-0818-c974`).
- Repo bộ quy ước phải làm cho đạt 4 tiêu chí trước khi khai: phần English README/CONTRIBUTING/SECURITY, mẫu Issue báo lỗi, chính sách test
  viết ra, 0 cảnh báo phân tích tĩnh (shellcheck) - repo khác nhiều khả năng thiếu cùng các mục này.

## 6. Tiêu chí xong

`docs/PLAN.md` có mục Kế hoạch huy hiệu; hồ sơ đã có được rà lại; mục 7 điền; nhắn phiên `tsudev-standards`.

## 7. Kết quả (phiên nhận điền)

- **Đã làm** (03/12/2026): `docs/PLAN.md` thêm `## Kế hoạch huy hiệu` (C1-C9 áp; C10 thuộc thương hiệu TsuMIND; C11 chủ dự án quyết).
  Repo Public nhưng là tài khoản khách ⇒ C1 soạn trong P11 (gia cố), chưa chạy `bp-wsl.cjs`, chưa nộp - chờ ủy quyền đúng repo.
  Chưa có hồ sơ cửa hàng nào (P8/P9 chưa tới) ⇒ mục 3 không có gì để chuyển. Mục 4 (sync `13.2.0`): khi bản phát hành.

