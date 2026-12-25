# ADR-0027 - Tên hiển thị đổi từ "Tsu Tmy LINK" thành "Tmy LINK"

- **Trạng thái**: Chấp nhận 26/12/2026. Chủ dự án yêu cầu đổi tên (`BG-0028` mục 1 điểm 5). Thi hành ở Phase **CN2**.
- **Liên quan**: ADR-0003 (tên và repo), ADR-0011 (cập nhật một chạm), `docs/ARCHITECTURE.md` mục 3d, `docs/store/IDENTITY.md`.

## 1. Bối cảnh

Tên cũ nằm ở gần 100 tệp, và trên Windows nó không chỉ là chữ hiển thị. Thư viện `path_provider` ghép `CompanyName` + `ProductName` trong `Runner.rc` thành thư mục dữ liệu
`%APPDATA%\TsuMIND\Tsu Tmy LINK`. Đổi `ProductName` thì app mở ra trống trơn: kho cũ còn trên máy nhưng app tìm ở chỗ khác. Tiêu đề cửa sổ cũng là cách bộ cài và app nhận
ra bản đang chạy.

## 2. Quyết định

**Đổi** mọi nơi người dùng đọc thấy: giao diện app, tiêu đề cửa sổ, khay, thông báo, nhãn Android, trang quản trị, website, ảnh chia sẻ, tên bộ cài, tên trong danh sách ứng dụng
Windows, lối tắt, tên gói hiển thị ở winget và Microsoft Store, ghi chú phát hành, tài liệu đang dùng, mẫu pháp lý.

**Giữ**:

| Giữ | Vì sao |
| --- | --- |
| `ProductName` trong `Runner.rc`, thư mục `TsuMIND\Tsu Tmy LINK` (chương trình, dữ liệu, đệm, nhật ký) | dữ liệu và bản đã cài còn nguyên |
| Slug `tsutmylink`, `com.tsumind.tmylink`, repo, tên miền, mã sản phẩm `tmylink`, mã winget, tên Scoop, `TsuMIND.TmyLINK` (thông báo), khoá gỡ cài `TsuTmyLINK`, đuôi `.tsubak`, `.tmypack` | định danh máy đọc; đổi là gãy cập nhật |
| Khoá ký, tên trong chứng thư ký APK | không xoay khoá vì một cái tên |
| Gói mẫu `packs/an-giang-nui-cam` | đã ký; đổi ở lần ký kế |
| Migration đã phát hành, ADR, phiếu, nhật ký, ghi chú của bản đã công bố | lịch sử |

Bộ cài tìm cửa sổ đang chạy theo **cả hai** tiêu đề. App mới mở lên mà thấy cửa sổ của bản cũ thì nhờ người dùng đóng bản cũ trước, để hai bản không cùng ghi một kho.
Bộ cài xoá lối tắt mang tên cũ rồi tạo lối tắt mới.

Phương án bị loại: đổi `ProductName` rồi dời thư mục dữ liệu. Phải dời an toàn khi mất điện giữa chừng, khi bản cũ còn chạy, khi người dùng quay lại bản cũ. Đổi lại chỉ được
một tên thư mục hầu như không ai mở.

## 3. Hệ quả

- Người dùng xem thuộc tính tệp `tmylink.exe` hoặc mở thư mục dữ liệu vẫn thấy tên cũ. Chấp nhận.
- Mở bản cũ khi bản mới đang chạy thì không chặn được: các bản tới `26.12.2301` không kiểm bản đang chạy. Giới hạn đã có từ trước.
- `scripts/kiem-ten-san-pham.py` chạy trong CI, chặn tên cũ quay lại. Danh sách giữ và lý do nằm trong chính tệp đó.
- CI Windows cài bản phát hành `26.12.2301` thật, chạy cho có kho dữ liệu, nâng cấp khi nó đang mở, rồi kiểm kho, chỗ cài, lối tắt (`packaging/windows/test-install.ps1 -OldSetup`).
- Trước khi nộp Microsoft Store: giữ chỗ tên `Tmy LINK`, đối chiếu lại `msix.identityName`.
