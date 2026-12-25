# C4 - Microsoft Store (Partner Center) + IARC - Tmy LINK

> `CERTIFICATION.md` C4 mục 2.1 (chỉ đường miễn phí) + `STORE_SUBMISSION.md` mục 4.2. Giá trị lấy từ
> [`docs/store/IDENTITY.md`](../store/IDENTITY.md). Lập 04/12/2026 (P8 M7). Trạng thái: **chưa nộp (chỉ đường miễn phí)**. Đã có
> tài khoản Partner Center cá nhân dùng chung cho cả hệ, 0 đồng (24/12/2026, KN-0074) - KHÔNG mở thêm. Điền như chủ dự án tự điền (`STORE_SUBMISSION.md` 0.1).

## 1. Phí - đối chiếu khi đăng ký

| Ngày đối chiếu | Nguyên văn câu phí trên trang Partner Center | Kết luận |
| --- | --- | --- |
| _(👤/agent điền lúc đăng ký)_ | _(chép nguyên văn)_ | Trang đòi thanh toán (phí đăng ký/năm, thẻ có trừ tiền) ⇒ dừng, ghi `không áp dụng: có phí (đối chiếu <ngày>)` |

Không chọn dịch vụ trả phí của Store (quảng cáo, gói hỗ trợ).

## 2. Gói nộp

- MSIX `tsutmylink_<V>_windows-x64.msix` - artifact `store-msix` (30 ngày) của `release.yml`, dựng kênh `msstore` (Store tự cập nhật,
  app KHÔNG tự tải bản cập nhật - `APP_INTEGRITY.md`). Gói chưa ký; Store ký lại.
- `msix.publisher` (`CN=73A4CFD0-5AA5-4866-B790-5964A41C0691`) và `msix.publisherDisplayName` (`TsuMIND`) đã đúng tài khoản chung.
- **Trước khi nộp**: giữ tên app (hết hiệu lực sau 3 tháng nên chỉ giữ khi sắp nộp), đối chiếu `msix.identityName` trong `packaging/package.json`
  với trang *Product identity* của Partner Center, dựng lại, cập nhật `IDENTITY.md`.
- Phiên bản MSIX: `YY.M.DDNN` bỏ số 0 đầu của DDNN, số thứ tư `0` (26.12.0201 ⇒ `26.12.201.0`) - `package.json` `release.version.rule`.

## 3. Trường hồ sơ

| Trường (Partner Center) | Giá trị |
| --- | --- |
| Tên ứng dụng (đặt trước) | `Tmy LINK` (ADR-0027; giữ chỗ xong thì đối chiếu lại `msix.identityName`) |
| Danh mục | Năng suất (Productivity) |
| Giá | Miễn phí; không mua trong app |
| Thị trường | Mọi thị trường (mặc định) |
| Mô tả ngắn vi / en | theo `IDENTITY.md` |
| Mô tả | soạn từ trang chủ `tmylink.tsumind.com` (danh bạ, sổ văn bản, nhắc việc, giám sát truy cập, đồng bộ LAN, sao lưu `.tsubak`); không từ quảng cáo |
| Ảnh chụp màn hình | ≥ 1366×768, 4-6 ảnh từ app Windows thật (P12 hoặc trước khi nộp), vi + en |
| Biểu tượng | từ `site/scripts/brand-assets.mjs` (logo riêng do chủ dự án giao 05/12/2026, ảnh gốc `assets/brand/source/`, BRAND_ASSETS 15) |
| Chính sách quyền riêng tư | `https://tmylink.tsumind.com/privacy/` |
| Trang hỗ trợ | `https://github.com/TsuTmyLINK/tsutmylink/issues` |
| Yêu cầu hệ thống | Windows 10 2004 (19041) trở lên, x64 (Windows 11 ARM chạy bản x64) |
| Ghi chú cho người chứng nhận (`runFullTrust`) | "Tmy LINK is a Flutter desktop (Win32) app packaged as MSIX; runFullTrust is required for any Win32 desktop app. The app runs as the current user (no elevation), stores encrypted data only on the device, has no account or sign-in, and only connects to check the signed version manifest, to sync with the user's own devices on the local network, and to run HEAD checks on addresses the user enters." |
| Tính năng AI tạo sinh | Không |

## 4. IARC (bảng câu hỏi xếp hạng tuổi)

Trả lời theo hành vi thật của bản nộp (đối chiếu mã trước khi điền):

| Câu hỏi | Trả lời | Bằng chứng |
| --- | --- | --- |
| Bạo lực, sợ hãi, tình dục, ngôn ngữ thô tục, ma tuý, cờ bạc | Không | app quản lý danh bạ/văn bản |
| Người dùng tương tác/trao đổi nội dung với nhau qua app | Không (đồng bộ chỉ giữa thiết bị của cùng người dùng trong LAN) | ADR-0007/0008, P7 |
| Chia sẻ vị trí | Không | không có quyền vị trí |
| Mua bán số (in-app) | Không | - |
| Truy cập Internet không giới hạn | Không - chỉ bản kê phiên bản, đồng bộ LAN, giám sát HEAD địa chỉ người dùng nhập | `network-egress.json` |

Dự kiến: mọi lứa tuổi (3+). 👤 xác nhận câu trả lời trước khi gửi.

## 5. Tờ khai quyền riêng tư

Không thu thập, không chia sẻ dữ liệu cá nhân; không tài khoản; không telemetry; không SDK bên thứ ba có mạng (ADR-0008 bộ quy ước).

## 6. Khởi động phiên nộp (khi chủ dự án muốn nộp)

```
👤 Mở phiên nộp duyệt Microsoft Store cho Tmy LINK (khoảng 40 phút): mở phiên Claude mới trong repo tsutmylink, nói
"nộp Store theo docs/certification/microsoft-store.md". Chuẩn bị: đăng nhập sẵn Partner Center trên trình duyệt, điện thoại nhận
mã 2FA. Agent điền mọi trường; bạn đăng nhập, trả lời xác nhận IARC và bấm gửi cuối cùng.
```
