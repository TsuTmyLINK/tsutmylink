# Biên bản diễn tập trang quản trị (QT5)

## Lượt 1 - 20/12/2026, trên máy (không đụng staging hay production)

Chạy trên mã thật của Worker quản trị và Worker ký, SQLite với đúng các migration, R2 giả, đồng hồ giả. Hai kịch bản đầu nằm trong bộ test
nên CI chạy lại ở mỗi PR đụng `admin/` (`admin/test/api.test.ts`, hai ca "diễn tập"). Kịch bản sao lưu: CI chỉ chạy phần kiểm bản xuất
(`admin/test/van-hanh.test.ts`); phần `wrangler` và `age` chạy tay.

| Kịch bản | Kết quả |
| --- | --- |
| Tài khoản biên tập bị chiếm, hệ một người phát hành: chèn mục giả, đã lỡ phát → lọc nhật ký theo người → khoá (lượt sau bị 403, hiện ở cảnh báo) → đóng băng → khôi phục bản trước → gỡ đóng băng → dọn nháp → phát lại | Đạt. Nội dung phục vụ trùng bản tốt, chuỗi kiểm toán toàn vẹn |
| Xoay sang khoá dự phòng, phát tiếp, bỏ khoá cũ; cấu hình nhầm khoá | Đạt. Số phát hành tăng liên tục; nhầm khoá thì không ghi gì lên R2 |
| Sao lưu D1: `wrangler d1 export` (D1 cục bộ) → kiểm → mã hoá `age` → giải mã → nạp lại | Đạt. Khoá `age` sai bị từ chối. CSDL rỗng, trigger mất tác dụng, nhật ký bị sửa hoặc bị dựng lại đều không đạt. Ngắt giữa chừng không để lại bản rõ |

**Phát hiện và đã sửa trong lượt này**: hệ chỉ có một người phát hành (quyết định 17/12/2026) thì đóng băng xong không gỡ được, vì trang đòi người thứ hai và
lệnh cửa khẩn cấp chưa có phần này. Đã thêm `--go-dong-bang`, có dòng kiểm toán.

**Bài học**: khôi phục chỉ thay bản đang phát. Nháp vẫn giữ mục của kẻ xấu, phát lượt sau mà không đọc xem trước là đưa lại đúng nội dung đó.

## Còn phải diễn tập trên staging thật 👤

Cần đăng nhập Access bằng trình duyệt của chủ dự án, nên lượt 1 KHÔNG chứng minh các phần sau:

- [ ] Thu hồi phiên Access và gỡ email khỏi policy có chặn ngay phiên đang mở.
- [ ] Đóng băng, khôi phục, gỡ bằng `--go-dong-bang` trên `quantri-tmylink-thu.tsumind.com`, app bản thử nhận bản khôi phục.
- [ ] Sao lưu D1 thật của staging và diễn tập khôi phục bằng khoá `age` thật.
- [ ] Xoay khoá ký thử.
