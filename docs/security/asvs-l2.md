# Đối chiếu OWASP ASVS 5.0 mức L2 (phần áp dụng) - Tsu Tmy LINK

> Lập 09/12/2026 (P11 M4) theo mã trên nhánh `phase-p11/gia-co-bao-mat`. ASVS viết cho ứng dụng web có máy chủ; Tsu Tmy LINK là app
> chạy trên thiết bị (lõi Rust + Flutter, không tài khoản, không máy chủ nhận dữ liệu - ADR-0008 bộ quy ước) và website tĩnh
> `tmylink.tsumind.com`. Bảng ghi theo **chương**, mỗi dòng chỉ ra mã thật làm bằng chứng; chương không áp dụng ghi lý do.
> Phần Android chi tiết: `docs/security/masvs-l2.md`. Mối đe doạ: `docs/THREAT_MODEL.md`.

## Tóm tắt

| Chương ASVS 5.0 | Phạm vi | Kết quả |
| --- | --- | --- |
| V1 Mã hoá đầu ra, làm sạch | App (xuất CSV/XLSX, mở URL), website | Đạt |
| V2 Kiểm đầu vào, logic nghiệp vụ | App (gói, bảng tính, đồng bộ, sao lưu, bản kê) | Đạt |
| V3 Bảo mật phía trình duyệt | Website | Đạt |
| V4 API, web service | - | Không áp dụng (không có API) |
| V5 Xử lý tệp | App | Đạt |
| V6 Xác thực | App (khoá PIN cục bộ) | Đạt (phần cục bộ) |
| V7 Phiên | - | Không áp dụng (không phiên máy chủ) |
| V8 Phân quyền | - | Không áp dụng (một người dùng mỗi thiết bị) |
| V9 Token tự chứa | App (bản kê JWS, mô tả gói) | Đạt |
| V10 OAuth/OIDC | - | Không áp dụng |
| V11 Mật mã | App | Đạt |
| V12 Truyền thông an toàn | App, website | Đạt |
| V13 Cấu hình | Repo, CI, bản dựng | Đạt |
| V14 Bảo vệ dữ liệu | App | Đạt |
| V15 Mã an toàn, kiến trúc, phụ thuộc | Repo | Đạt (sau P11 M6) |
| V16 Nhật ký, xử lý lỗi | App | Đạt |
| V17 WebRTC | - | Không áp dụng |

## Chi tiết

| Chương | Yêu cầu chính (L1-L2) | Bằng chứng |
| --- | --- | --- |
| V1 | Mã hoá theo ngữ cảnh; chống chèn công thức bảng tính; không tự dựng câu lệnh | Xuất CSV thêm `'` trước `= + - @ TAB CR`, XLSX chỉ ghi chuỗi (T21, `crates/tmylink-core` `tabular`); SQL chỉ tham số hoá (rusqlite); URL mở bằng `safeHttpsUri` (chỉ `https`, có host, không `userinfo` - T8); website Astro tĩnh, không chèn HTML động |
| V2 | Kiểm đầu vào theo danh sách cho phép, giới hạn kích thước/số lượng; logic chống lạm dụng | Gói `.tmypack`: kiểm 1 MiB, chữ ký trước khi phân tích, trường lạ bị từ chối (T2, T5); đồng bộ: kiểm cả lô, tối đa 5.000 thay đổi, lệch giờ <= 1 giờ (T15, T22); giám sát: tối thiểu 5 phút/hệ thống thi hành trong lõi, tối đa 4 lượt đồng thời (T6) |
| V3 | CSP chặt, HSTS, chống nhúng khung, không tài nguyên bên thứ ba | `site/public/_headers`: `default-src 'none'`, không `unsafe-inline`, `frame-ancestors 'none'`, HSTS preload, COOP/CORP, `Permissions-Policy`; không cookie, không biểu mẫu (`form-action 'none'`) |
| V5 | Giới hạn kích thước, chống bom zip/đường dẫn, không thực thi nội dung tệp | CSV/XLSX: 16 MiB, giải nén <= 128 MiB, cột/dòng có trần, không chạy công thức/macro (T21); `.tsubak`: 256 MiB, chuẩn hoá đường dẫn, AEAD (T24); APK cập nhật chỉ trong `cacheDir/update` (T27); fuzz 5 đích (M5) |
| V6 | Mật khẩu/PIN lưu bằng hàm băm chậm có muối; chống dò; xác thực lại cho thao tác nhạy cảm | PIN: Argon2id trong lõi Rust, bộ kiểm ở kho bí mật hệ điều hành; 5 lần sai ⇒ chờ tăng dần tới 1 giờ, bộ đếm trong kho bí mật (T19); tắt khoá/đổi PIN/cho phép chụp màn hình (P11) đòi PIN hiện tại; `.tsubak` mật khẩu >= 10 ký tự, Argon2id 64 MiB |
| V9 | Kiểm chữ ký bằng khoá ghim, thuật toán cố định, kiểm hạn | Bản kê: JWS tách Ed25519 `verify_strict`, `alg` chỉ `EdDSA`, từ chối `crit`, cửa sổ <= 7 ngày, chống phát lại `issued_at` (T25) |
| V11 | Thuật toán hiện hành, thư viện đã kiểm định, CSPRNG, quản lý khoá | SQLCipher v4 (AES-256 + HMAC-SHA512), XChaCha20-Poly1305, Ed25519, Argon2id - thư viện Rust; khoá 256 bit ngẫu nhiên trong Keystore/DPAPI; khoá ký chỉ ở Environment `release` (T28). Kiểm chéo định dạng SQLCipher: P11 M6 |
| V12 | TLS mọi kết nối, không hạ cấp | Lõi chỉ `https` + rustls; LAN mTLS TLS 1.3 ghim vân tay (T3, T4); website HSTS + `upgrade-insecure-requests` |
| V13 | Không bí mật trong mã/cấu hình; tối thiểu quyền CI; phụ thuộc ghim | gitleaks + tsuguard; action ghim SHA, `permissions` tối thiểu, zizmor/actionlint; bí mật chỉ Environment; Gradle không thấy khoá ký |
| V14 | Phân loại dữ liệu, mã hoá khi lưu, không rò qua bộ đệm/ảnh/sao lưu | D2 trong SQLCipher; Android `allowBackup=false` + `data_extraction_rules`; thông báo chỉ số đếm (T20); `FLAG_SECURE` mặc định (P11 M1); nháp cập nhật chỉ trong kho mã hoá (T26) |
| V15 | Phụ thuộc không lỗ hổng, nguồn tin cậy, mã an toàn bộ nhớ | `cargo deny` (advisories/bans/licenses/sources) + `cargo audit` sạch 09/12; `cargo vet` (P11 M6); Dependabot; lõi `#![forbid(unsafe_code)]` |
| V16 | Không ghi dữ liệu nhạy cảm vào nhật ký; lỗi không lộ nội dung | Không telemetry; `DbKey` không in qua `Debug`; mã lỗi ổn định không kèm nội dung/địa chỉ (T14, T23); nhật ký thao tác chỉ siêu dữ liệu (T9) |

## Ngoài phạm vi / rủi ro chấp nhận

Xem `docs/THREAT_MODEL.md` mục 4 (DPAPI theo tài khoản Windows, `PRAGMA key` không xoá được khỏi bộ nhớ SQLite, tệp xuất CSV/XLSX là
bản rõ do người dùng chủ động lưu).
