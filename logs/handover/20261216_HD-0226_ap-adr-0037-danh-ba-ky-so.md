# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - Áp ADR-0037 (danh bạ ký số + trang quản trị riêng), trả lời XD-0075

- **Mã phiếu**: HD-0226
- **Từ**: tsumind-org/tsumind-standards (phiếu cha XD-0075 của repo này) - **Đến**: TsuTmyLINK/tsutmylink
- **Thời điểm**: 16/12/2026
- **Trạng thái**: HOÀN THÀNH (16/12/2026)
- **Ưu tiên / hạn**: trước khi đóng Phase QT0

## 1. Bối cảnh

Chủ dự án duyệt 16/12/2026: trang quản trị riêng, bắt buộc sau Cloudflare Access. Bộ quy ước `v13.101.0` có ADR-0037 và khối `signed_feed`.
Phase QT0 hết bị bộ quy ước chặn.

## 2. Việc / đề xuất cụ thể

- [x] Đồng bộ bộ quy ước >= `13.101.0`, đọc ADR-0037.
- [x] Sửa ADR-0019 của repo cho khớp ADR-0037 và nhắc mã ADR-0037:
  - Cloudflare Access phủ cả tên miền quản trị, kể cả `/api`; Worker kiểm JWT của Access trước cả tệp tĩnh; tắt `workers.dev`, `*.pages.dev`, URL xem trước.
  - Máy chủ phát tách tên miền khỏi API quản trị: `danhba-tmylink.tsumind.com`. Muốn tên khác thì báo lại để sửa bảng.
  - Ghim hai khoá công khai. Số phát hành so theo từng khoá; nhận bản ký bằng khoá dự phòng thì bỏ hẳn khoá cũ; khôi phục là phát hành lại với số mới.
  - Nhật ký kiểm toán có chuỗi băm; xác thực lại trong 5 phút cho thao tác nhạy.
  - Máy chủ từ chối phát hành mục app không mở được (`http://`, `xn--`, `userinfo`...). URL của mục đổi thì cờ giám sát tắt lại.
  - Argon2id không đạt hạn CPU miễn phí thì chỉ dùng passkey, không hạ tham số băm.
- [ ] Khi viết mã: khai `signed_feed` trong `network-egress.json`; đích Worker quản trị gọi ra khai ở `signed_feed.admin_egress`; mã quản trị nằm
      trong `admin/` ở gốc repo; trang đăng nhập khai ở `.central-login-allow` kèm lý do.
- [ ] Phase QT6 và loại tài khoản "người dùng app" (ADR-0019 mục 2.5, Phase QT2) CHƯA được duyệt: để chờ chủ dự án.

## 3. Bằng chứng

tsumind-standards PR #450, thẻ `v13.101.0`. Cổng mới chạy trên bản đang checkout ở máy của repo này (16/12): ĐẠT.

## 4. Bài học rút ra

Phiếu xin ngoại lệ nên rà mọi tài liệu bị vướng, không chỉ ADR chính: yêu cầu này còn trái `CONTROL_PLANE.md` và `AUTH_AND_ACCOUNT.md`.

## 5. Phương án và lý do (bắt buộc với phiếu XD)

Không áp dụng.

## 6. Tiêu chí xong

ADR-0019 khớp ADR-0037, `.standards` >= `13.101.0`, cổng kiểm đạt.

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: sync bộ quy ước `v13.101.0`; sửa `docs/adr/ADR-0019-*` cho khớp ADR-0037 (mục 2.2-2.5, 2.7, thêm 2.8); PLAN QT0-QT4 cập nhật, QT2
  bỏ loại tài khoản "người dùng app". `check-standards.sh` và `check-network-egress.sh` đạt. Chưa viết mã nào: mục "Khi viết mã" đã ghi vào
  ADR-0019 mục 2.8 và PLAN QT1-QT4, khai `signed_feed` ở PR đầu tiên có mã. QT6 vẫn chờ chủ dự án.
- **Ngày**: 16/12/2026
- **Ghi chú cho phiên gửi**: giữ nguyên hai tên `danhba-tmylink.tsumind.com` và `quantri-tmylink.tsumind.com`, không cần sửa bảng.
