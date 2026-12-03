# ADR-0005 - Gói cấu hình đơn vị ký Ed25519 (ghim khoá, xoay, thu hồi) và giám sát truy cập

- **Trạng thái**: Chấp nhận - 02/12/2026 (Phase P3)
- **Bối cảnh liên quan**: PLAN mục 1.2, 1.4 và Phase P3; `docs/THREAT_MODEL.md` T2, T5, T6, T7, T17, T18;
  ADR-0002 (không lưu mật khẩu); ADR-0004 (lược đồ, HLC, bia mộ). Đặc tả: `docs/GOI_CAU_HINH.md`.

## 1. Bối cảnh

Đơn vị cần một nơi kiểm soát danh bạ hệ thống trên mọi máy cán bộ: URL sai có thể dẫn tới trang lừa đảo (A6). Gói phải
đi qua kênh không tin cậy (Zalo, USB, thư) nên toàn vẹn phải đến từ chữ ký, không từ kênh. Cùng lúc, app kiểm khả năng
truy cập các hệ thống nhà nước từ chính thiết bị - không được thành công cụ dội yêu cầu hay làm lộ phiên đăng nhập.

## 2. Định dạng gói

| Phương án | Ưu | Nhược | Kết luận |
| --- | --- | --- | --- |
| **Phong bì JSON + payload base64url chuẩn hoá + Ed25519 tách miền** | Một thuật toán, khoá 32 byte dễ đọc vân tay; ký trên byte thô nên không cần thư viện chuẩn hoá JSON phía kiểm; bắt buộc chuẩn hoá ⇒ mỗi nội dung một dạng | Payload không đọc được bằng mắt trong tệp (dùng `inspect`) | **Chọn** |
| JSON + JCS (RFC 8785) ký trực tiếp | Đọc được bằng mắt | Bộ kiểm phải tự chuẩn hoá lại đúng như bộ ký - nguồn lỗi kinh điển | Loại |
| minisign/signify tách tệp chữ ký | Công cụ có sẵn | Hai tệp, dễ thất lạc; không có `pack_id`/serial/hạn trong phần được ký | Loại |
| COSE/CBOR | Chuẩn | Thêm bộ phân tích nhị phân cho dữ liệu không tin cậy; công cụ khó với văn thư | Loại |

Chốt: Ed25519 (`ed25519-dalek` 3, `verify_strict`, chặn khoá yếu), tách miền `tmypack/v1/Ed25519\n`, trường `format`,
`version`, `alg` bắt buộc khớp đúng; nội dung chỉ phân tích sau khi chữ ký đúng; trường lạ/trùng ⇒ từ chối; chuỗi NFC
không ký tự điều khiển; giới hạn kích thước/số lượng trước khi cấp phát.

## 3. Tin cậy: ghim khoá theo gói, xoay và thu hồi

- **TOFU có đối chiếu**: lần đầu cài một `pack_id`, app hiện vân tay khoá (128 bit) để người dùng so với công văn của đơn
  vị; lõi bắt buộc chuỗi xác nhận khớp vân tay (giao diện không thể vô tình tự tin). Không có "khoá gốc" chung của
  TsuMIND: mỗi đơn vị tự chủ khoá của mình, TsuMIND không thể ký thay đơn vị.
- **Danh sách khoá thay toàn bộ**: `signers` trong mỗi bản là tập khoá được ký bản KẾ TIẾP. Cho phép xoay khoá hai bước
  và thu hồi khoá bị lộ khi có khoá dự phòng (khuyến nghị luôn 2 khoá). Mất khoá duy nhất ⇒ gỡ gói và cài lại có đối chiếu
  (không có đường tắt - mọi đường tắt đều là cửa hậu).
- **Chống nhảy lùi**: `serial` tăng nghiêm ngặt; cùng serial khác nội dung ⇒ báo `equivocation` (dấu hiệu khoá bị lạm
  dụng). Hạn hiệu lực tối đa 400 ngày; dung sai giờ 24 giờ cho `issued_ms`.
- Trạng thái tin cậy là của từng thiết bị (bảng `packs`, không đồng bộ) - thiết bị bị chiếm không đẩy được khoá giả sang
  thiết bị khác qua TsuLink.

## 4. Áp nội dung

Mã bản ghi tất định (UUIDv8 từ SHA-256 có độ dài từng phần) ⇒ cùng gói trên hai thiết bị không sinh bản trùng khi đồng
bộ. Gói quản lý trường "của đơn vị"; người dùng giữ ghim, bật/tắt giám sát, ghi chú; mục người dùng đã ẩn không hiện lại
khi cập nhật. Mọi ghi trong một giao dịch, có nhật ký thao tác (T9). Không trường nào của gói được chạy như mã hay mở tự
động; URL vẫn chỉ `https://`.

## 5. Khoá ký mẫu

Gói mẫu `packs/an-giang-nui-cam.tmypack` ký bằng khoá tạo ở P3, cất ngoài repo tại máy chủ dự án
(`~/.config/tsumind/tmylink-goi-mau-ed25519.pem`, quyền 600). Đây KHÔNG phải khoá phát hành app (A5) và không được app
tin sẵn; chủ dự án quyết giữ (sao lưu mã hoá `age -p`) hay tạo lại khoá và ký lại gói mẫu.

## 6. Giám sát truy cập

> **Đã thay một phần bởi ADR-0007** (Chấp nhận 02/12/2026, thực thi P6 03/12/2026): chỉ `HEAD` (không rơi về `GET`),
> IP riêng chặn mặc định (mở theo `private_targets` của gói đã ký + xác nhận), User-Agent `TsuMIND/tmylink`, công tắc
> tổng mặc định tắt, gói chỉ gợi ý `monitor`. Các dòng bảng dưới mâu thuẫn ADR-0007 thì ADR-0007 thắng.

| Quyết định | Lý do |
| --- | --- |
| `reqwest` 0.13 + rustls (ring) + kiểm chứng thư bằng kho gốc hệ điều hành (`rustls-platform-verifier`), client RIÊNG không cookie, không header xác thực | T7: không chạm phiên đăng nhập của trình duyệt; kiểm chứng thư như trình duyệt của máy |
| Chỉ `HEAD`, rơi về `GET` khi 405/501, không đọc thân | Nhẹ nhất cho máy chủ nhà nước; 401/403/3xx-tới-trang-đăng-nhập vẫn là "mở được" |
| Tự theo chuyển hướng tối đa 5 lần, chỉ `https`, chỉ máy chủ của URL + `monitor_hosts` | T6: không bị dắt đi gửi yêu cầu tới bên thứ ba |
| Chặn loopback, link-local (gồm `169.254.169.254`), multicast, không xác định cả ở IP viết thẳng lẫn kết quả DNS; cho phép mạng riêng 10/8, 172.16/12, 192.168/16 | T17: không thành công cụ quét máy cục bộ; mạng truyền số liệu chuyên dùng dùng địa chỉ riêng |
| Tối thiểu 5 phút/hệ thống, thi hành trong `Monitor` (kể cả nút "kiểm ngay") và lịch `monitor_due`; độ lệch rải 0-60 giây theo (thiết bị, hệ thống, chu kỳ); tối đa 4 lượt đồng thời | T6: nhiều máy một đơn vị không dội cùng lúc |
| Lịch sử chỉ cục bộ (bảng `monitor_checks`, không đồng bộ), giữ 7 ngày và <= 2.100 lượt/hệ thống | Đủ biểu đồ 7 ngày P6; không thu thập gì ra ngoài |
| Ngày hết hạn chứng thư đọc từ chứng thư lá của phản hồi cuối (`x509-parser`) | P6 báo "chứng thư sắp hết hạn" |
| Tính năng Cargo `monitor` (mặc định bật) gói mọi phụ thuộc mạng | Fuzz và công cụ ký không kéo theo ngăn xếp mạng |

Ngưỡng "chậm" mặc định 3 giây, thời gian chờ 15 giây (kẹp 1-60 giây). Proxy hệ thống chưa hỗ trợ (P6 xem lại nếu đơn vị
dùng proxy bắt buộc).

## 7. Hệ quả

- Lược đồ v2 (`0002_packs_monitor.sql`): cột `systems.monitor_hosts` (đồng bộ), bảng `packs` và `monitor_checks`
  (riêng thiết bị). Thiết bị khác phiên bản lược đồ không đồng bộ với nhau (P7 từ chối theo `schema_version`).
- CI thêm job fuzz (`pack_read`, `pack_payload`) mỗi PR 45 giây/đích và lịch tuần 10 phút/đích.
- P4/P6 dùng `check_pack` → màn đối chiếu vân tay → `install_pack`; `monitor_due` + `check_all` + `record_check`.
