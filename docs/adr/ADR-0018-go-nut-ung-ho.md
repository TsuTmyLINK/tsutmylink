# ADR-0018 - Gỡ nút "Ủng hộ" khỏi app (ngoại lệ ADR-0030 bộ quy ước)

- **Trạng thái**: Chấp nhận - chủ dự án yêu cầu 16/12/2026 (phiên `agent-tsutmylink`): gỡ nút "Ủng hộ" khỏi Tsu Tmy LINK. Thi hành ở
  task **UH1**.
- **Thay thế**: phần B của HD-0106 (nút "Ủng hộ" ở Cài đặt > Giới thiệu, hằng dựng `supportEnabled`). Phần C của HD-0106 (modal xác nhận
  trước mọi lối ra ngoài app, danh sách trắng ghim `allowedAppLink`) và ADR-0014 GIỮ NGUYÊN.
- **Liên quan**: bộ quy ước ADR-0030, `PRODUCT_POLICY.md` mục 3 (bảng nơi phân phối) + 3.7 + 3.9; THREAT_MODEL T30; phiếu `XD-0072` gửi
  bộ quy ước.

## 1. Bối cảnh

- ADR-0030 của bộ quy ước gỡ Pro, chỉ còn lối ủng hộ thụ động: nút "Ủng hộ" ở Cài đặt > Giới thiệu ⇒ modal "Ủng hộ tính năng mới" ⇒ modal
  xác nhận ⇒ `https://tsumind.com/ung-ho?app=<slug>`. Bảng nơi phân phối của `PRODUCT_POLICY.md` mục 3 ghi bản tải trực tiếp, winget/Scoop,
  APK ngoài Play "Có" nút; Google Play/App Store "Không".
- Chủ dự án 16/12/2026 chốt app không có nút ủng hộ (lý do không được ghi lại trong yêu cầu; agent không suy đoán thay).
- ADR-0030 mục 3 điểm 3 ghi website, `.exe`/winget/Scoop, APK ngoài Play và Microsoft Store "hiện nút". Không có chữ `MUST`, nhưng bỏ nút ở
  các kênh đó vẫn là LỆCH chuẩn chung ⇒ đây là ngoại lệ do chủ dự án quyết. Bỏ nút không làm yếu bảo mật: bớt một lối ra ngoài app.

## 2. Quyết định

1. Gỡ ở mọi kênh dựng (github, msstore, play, appstore): nút `support-button`, hàm `showSupportDialog`, hằng `supportEnabled` /
   `supportEnabledFor`, hằng `supportUrl`, giá trị `ExternalTarget.support`, các chuỗi `support*` và `externalTargetSupport` trong `app_vi.arb`.
2. Gỡ `test/support_button_channel_test.dart` và bước CI kiểm nút ở kênh Play. Phần còn giá trị của bước đó (chứng minh `TMY_CHANNEL=play`
   thật sự vào `appChannel`, giá trị chọn luồng cập nhật) giữ lại ở `test/app_channel_test.dart` + bước CI riêng. Thêm test hồi quy trong
   `test/external_link_test.dart`: Cài đặt > Giới thiệu không có nút, không có chữ "ủng hộ".
3. Giữ modal xác nhận + danh sách trắng cho các lối ra còn lại (Cập nhật ngay / Tải thủ công, Tải bản chính thức); test modal dùng URL
   trang tải về `https://tmylink.tsumind.com/tai-ve` thay URL ủng hộ.
4. Website `tmylink.tsumind.com` không có khối ủng hộ (kiểm 16/12) ⇒ không phiếu `WEB`.
5. Muốn bật lại nút ⇒ ADR mới thay ADR này, chủ dự án duyệt.

## 3. Phương án đã cân nhắc

| Phương án | Ưu | Nhược |
| --- | --- | --- |
| A. Giữ nút như ADR-0030 | Theo đúng bảng nơi phân phối | Trái quyết định chủ dự án |
| B. Ẩn nút bằng cờ dựng, giữ mã | Bật lại nhanh | Giữ mã chết + chuỗi + test theo kênh; dễ lộ nút khi dựng sai cờ |
| **C. Gỡ hẳn (chọn)** | Gọn, ít bề mặt; không còn chỗ dựng sai | Bật lại phải viết lại (mã nhỏ, có trong lịch sử git) |

## 4. Hệ quả

- Bản phát hành kế không còn nút "Ủng hộ"; ghi chú phát hành nêu "gỡ nút Ủng hộ".
- Phiếu `XD-0072` ĐÓNG 16/12/2026 ở bộ quy ước `v13.99.3`: `PRODUCT_POLICY.md` v7.4.2 mục 3 ghi ngoại lệ `tsutmylink`. Bản chép `.standards`
  của repo nhận nội dung này khi đồng bộ >= 13.99.3 (làm cùng HD-0220).
