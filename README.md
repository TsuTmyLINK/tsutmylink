# Tsu Tmy LINK

**Bàn làm việc số cho cán bộ, công chức UBND cấp xã/phường.** Mở đúng hệ thống văn phòng điện tử trong một chạm, biết ngay
hệ thống nào đang sập hoặc chậm, theo dõi văn bản đến/đi và hạn xử lý, đồng bộ máy tính với điện thoại bằng mã QR. Dữ liệu
nằm trên thiết bị của bạn, không qua máy chủ nào.

> Trạng thái: **đang xây dựng** (Phase P0 - kế hoạch). Lộ trình: [`docs/PLAN.md`](docs/PLAN.md).
> Trang liên kết cũ của xã Núi Cấm vẫn giữ nguyên trong repo này và sẽ chuyển vào `legacy/`.

## Tính năng (v1)

- **Danh bạ hệ thống**: nhóm theo Bộ/ngành/tỉnh/SSO, tìm nhanh `Ctrl+K`, mở bằng trình duyệt của máy. App không lưu mật
  khẩu: bạn đăng nhập trực tiếp qua SSO tỉnh, VNeID hoặc passkey như bình thường.
- **Giám sát truy cập**: kiểm tra định kỳ, báo khi hệ thống sập, chậm hoặc chứng thư sắp hết hạn.
- **Sổ văn bản + nhắc việc**: đến/đi, hạn, trạng thái, tìm có/không dấu, nhập/xuất Excel.
- **Gói cấu hình đơn vị**: lãnh đạo/văn thư phát hành danh bạ chuẩn có chữ ký số; mọi máy cập nhật đồng loạt.
- **Đồng bộ thiết bị**: ghép đôi bằng QR, truyền thẳng qua Wi-Fi nội bộ, mã hoá hai chiều.

Không dùng cho văn bản mật.

## Nền tảng

Windows, Android (giai đoạn 1) → Linux → macOS, iOS. Website: `tmylink.tsumind.com` (sắp có).

## Công nghệ

Lõi Rust (SQLCipher, FTS5, Ed25519, rustls) · app Flutter · đồng bộ TsuLink · website Astro. Chi tiết:
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

Bảng bản ghi (`DATA_TABLE.md` mục 11) cài lại bằng Flutter (`apps/tmylink/lib/src/ui/widgets/record_footer.dart`), lệch
bản React tham chiếu ở hai chỗ: không có tham số URL `page_size`/`page` (app không có thanh địa chỉ) và cỡ trang nhớ trong tệp
cài đặt của app với khoá `tsumind.pagesize.<mã-bảng>` (hệ đã đổi tên tsudev → tsumind).

## Bảo mật

Báo lỗ hổng riêng tư: xem [`SECURITY.md`](SECURITY.md).

Một sản phẩm của hệ sinh thái TsuMIND.
