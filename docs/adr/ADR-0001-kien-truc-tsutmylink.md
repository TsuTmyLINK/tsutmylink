# ADR-0001 - Kiến trúc Tsu Tmy LINK: lõi Rust + app Flutter + dữ liệu cục bộ

- **Trạng thái**: Chấp nhận - 02/12/2026
- **Bối cảnh liên quan**: `docs/PLAN.md` mục 2-3, `.standards/docs/LANGUAGE_SELECTION.md` mục 5.2-5.3,
  `.standards/docs/LOCAL_SYNC.md`, `.standards/docs/FREE_TIER_STACK.md`

## 1. Bối cảnh

Repo gốc `Tmy156/LINK` là trang link tĩnh (5 tệp HTML) dẫn tới hệ thống của Bộ Y tế, Bộ Tư pháp, Bộ Xây dựng, Thanh tra
Chính phủ và SSO tỉnh An Giang. Chủ dự án cần một bộ công cụ cài trên máy tính và điện thoại để cán bộ quản lý, theo dõi,
kiểm soát công việc liên quan các hệ thống đó, với các yêu cầu: chạy trên mọi hệ điều hành, phản hồi tức thì, bảo mật
khắt khe, đồng bộ máy tính ↔ điện thoại, chi phí 0 đồng.

Ràng buộc thực tế: các hệ thống của Bộ/tỉnh **không có API mở**. App không đọc hay sửa được dữ liệu bên trong chúng. Việc
app làm được là: mở nhanh đúng hệ thống, theo dõi khả năng truy cập, và quản lý **công việc của chính cán bộ** (sổ văn
bản, hạn, nhắc việc).

## 2. Quyết định

1. **Lõi nghiệp vụ viết một lần bằng Rust** (`crates/tmylink-core`): mô hình dữ liệu, lưu trữ, mã hoá, tìm kiếm, giám sát,
   gói cấu hình. Đây là mã đọc dữ liệu không tin cậy (tệp CSV/XLSX, gói cấu hình, phản hồi mạng), nên phải an toàn bộ nhớ
   và fuzz được (`LANGUAGE_SELECTION` 5.2).
2. **Một app Flutter cho mọi nền tảng** (`apps/tmylink`), gọi lõi qua `flutter_rust_bridge`. Lý do so với phương án khác:

   | Phương án | Ưu | Nhược | Kết luận |
   | --- | --- | --- | --- |
   | Flutter mọi nền tảng + lõi Rust | Một mã giao diện; dùng sẵn `tsumind_ui` (có màn Đồng bộ thiết bị) và `tsulink_dart`; Android/iOS gốc mạnh | Bộ cài Windows lớn hơn Tauri vài MB | **Chọn** |
   | Tauri 2 máy tính + Flutter điện thoại | Bộ cài Windows nhỏ | Hai bộ giao diện phải giữ khớp nhau, gấp đôi công kiểm thử bố cục | Loại |
   | Tauri 2 mọi nền tảng | Một mã web | Android/iOS của Tauri chưa tốt bằng; `tsumind_ui` là Flutter | Loại |

3. **Dữ liệu cục bộ, mã hoá khi lưu**: SQLite + SQLCipher (AES-256), khoá 256-bit ngẫu nhiên giữ trong kho khoá nền tảng
   (DPAPI/CNG trên Windows, Android Keystore, Secret Service, Keychain). Không có máy chủ dữ liệu.
4. **Đồng bộ bằng TsuLink** theo `LOCAL_SYNC.md`: bảng bản ghi dùng LWW theo HLC + bia mộ; ghép đôi QR; mTLS; chỉ mạng
   nội bộ. Tài khoản (nếu sau này có) không mang dữ liệu (`LOCAL_SYNC` mục 7).
5. **Kiểm soát tập trung không cần máy chủ**: đơn vị ký "gói cấu hình" (danh bạ hệ thống, nhóm, hướng dẫn) bằng Ed25519;
   app chỉ nhận gói đúng khoá công khai đã ghim. Phát hành qua tệp, QR hoặc tệp tĩnh trên website (Cloudflare, miễn phí).
6. **Website** Astro + TypeScript strict, triển khai tĩnh lên Cloudflare Workers (static assets) tại `tmylink.tsumind.com`.
7. **Monorepo hình trạng B** (`PROJECT_STRUCTURE.md` mục 2):

   ```text
   apps/tmylink/        app Flutter (windows, android, linux, macos, ios)
   crates/tmylink-core/ lõi Rust
   crates/tmylink-cli/  công cụ dòng lệnh
   crates/tmylink-bridge/ lớp frb (sinh mã)
   packs/               gói cấu hình mẫu đã ký
   site/                website Astro
   legacy/              trang link gốc (Pages)
   docs/  logs/  scripts/  .standards/
   ```

8. **i18n từ đầu**: chuỗi giao diện chỉ qua ARB (`vi` mặc định, `en`); lõi Rust trả mã lỗi có kiểu, không trả chuỗi hiển thị.

## 3. Hệ quả

- Tốt: một nơi sửa logic; giao diện thống nhất trên mọi thiết bị; không có máy chủ để bị tấn công hay phải trả tiền;
  hoạt động khi mất mạng.
- Phải chấp nhận: dữ liệu chỉ ở thiết bị, nên mất máy mà chưa ghép đôi/sao lưu là mất dữ liệu. App phải nhắc sao lưu
  `.tsubak` một cách thụ động (không tự hiện popup, theo chính sách "Không làm phiền").
- Bộ cài Windows nặng hơn Tauri; vẫn trong ngân sách 30 MB.
- iOS và macOS chờ GĐ3 (Apple Developer 02/2027); mã giữ không phụ thuộc nền tảng ngay từ đầu.
