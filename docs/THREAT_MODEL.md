# Mô hình mối đe doạ - Tsu Tmy LINK (bản 2, 02/12/2026 - P2)

> Viết trước mã theo `LANGUAGE_SELECTION.md` 5.2. Cập nhật ở mỗi Phase đụng dữ liệu/mạng/mật mã; rà toàn bộ ở P11.
> Phương pháp: STRIDE theo luồng dữ liệu.

## 1. Tài sản cần bảo vệ

| Mã | Tài sản | Mức (`SECURITY_BASELINE` mục 2) |
| --- | --- | --- |
| A1 | Sổ văn bản, nhắc việc, ghi chú của cán bộ (có thể có tên công dân trong trích yếu) | D2 - dữ liệu cá nhân |
| A2 | Khoá cơ sở dữ liệu (SQLCipher) | Bí mật |
| A3 | Khoá riêng thiết bị TsuLink + danh sách thiết bị đã ghép đôi | Bí mật |
| A4 | Khoá ký gói cấu hình của đơn vị (Ed25519) | Bí mật, ngoài app (máy văn thư/lãnh đạo) |
| A5 | Khoá ký phát hành (Windows, Android keystore, cập nhật) | Bí mật, chỉ ở GitHub Secrets |
| A6 | Tính toàn vẹn danh bạ (URL hệ thống) | Toàn vẹn - URL sai có thể dẫn tới trang lừa đảo |

## 2. Ranh giới tin cậy

1. Người dùng ↔ app (khoá app PIN/sinh trắc).
2. App ↔ tệp trên đĩa (CSDL mã hoá, tệp nhập CSV/XLSX, gói `.tmypack`, `.tsubak`).
3. App ↔ mạng nội bộ (TsuLink, khám phá multicast).
4. App ↔ internet (giám sát truy cập, tải gói cấu hình, kiểm cập nhật).
5. App ↔ trình duyệt hệ điều hành (mở URL).

## 3. Mối đe doạ và biện pháp

| # | STRIDE | Mối đe doạ | Biện pháp | Phase |
| --- | --- | --- | --- | --- |
| T1 | Tiết lộ | Mất/bị lấy máy, đọc CSDL | SQLCipher v4 qua SQLite3MC (AES-256-CBC + HMAC-SHA512 từng trang, cả WAL; bảng tạm chỉ trong RAM; secure_delete), khoá thô 256 bit ngẫu nhiên trong kho khoá nền tảng (không xuất được nếu nền tảng cho phép); sai khoá không tạo đè; khoá app khi rời > N phút; Android `FLAG_SECURE` tuỳ chọn. **P2 xong phần kho** (test `store_encryption`), kho khoá nền tảng ở P4 | P2, P4 |
| T2 | Giả mạo | Gói cấu hình giả đổi URL sang trang lừa đảo | Chữ ký Ed25519, ghim khoá công khai đơn vị khi nhập lần đầu (hiện vân tay để đối chiếu), chống nhảy lùi phiên bản, hạn hiệu lực; chỉ `https://` | P3 |
| T3 | Giả mạo | Thiết bị lạ trong Wi-Fi giả làm máy đã ghép đôi | mTLS TLS 1.3 + ghim vân tay (TsuLink), ghép đôi QR/so mã số có cam kết nonce | P7 |
| T4 | Tiết lộ | Nghe lén đồng bộ trên Wi-Fi công cộng | TLS 1.3 bắt buộc, không chế độ `http`; cổng chỉ mở khi màn đồng bộ đang mở, tự đóng sau 10 phút | P7 |
| T5 | Leo thang | Tệp CSV/XLSX/gói/`.tsubak` độc hại (zip bomb, tràn bộ nhớ, đường dẫn `../`) | Bộ đọc Rust an toàn bộ nhớ, giới hạn kích thước/số dòng/tỉ lệ nén, chuẩn hoá đường dẫn, fuzz ở CI | P3, P5, P7 |
| T6 | Từ chối dịch vụ | Giám sát bị lợi dụng để dội yêu cầu vào hệ thống nhà nước | Tần suất tối thiểu 5 phút/hệ thống, chỉ HEAD/GET, ngẫu nhiên hoá thời điểm, tắt được; không theo chuyển hướng ra ngoài miền khai báo | P3 |
| T7 | Tiết lộ | Giám sát làm lộ phiên đăng nhập | Yêu cầu không cookie, không header xác thực, client HTTP riêng tách khỏi trình duyệt | P3 |
| T8 | Giả mạo | Mở URL độc (`javascript:`, `intent:`, `file:`) | Danh sách cho phép lược đồ `https` + miền của mục; kiểm cả khi nhập tay | P4 |
| T9 | Chối bỏ | Không biết ai sửa văn bản trên máy nào | Nhật ký thao tác cục bộ (thiết bị, HLC, loại thao tác; không nội dung), ghi cùng giao dịch, đồng bộ bằng hợp; **P2 xong** | P2 |
| T10 | Giả mạo | Bản cập nhật app giả | Cập nhật có ký (`APP_INTEGRITY.md`), kiểm chữ ký trước khi cài; provenance + SBOM | P8, P9 |
| T11 | Tiết lộ | Chuỗi cung ứng (crate/pub/npm độc) | Khoá phiên bản, `cargo deny`/`audit`/`vet`, Dependabot, action ghim SHA, gitleaks | P1 → |
| T12 | Tiết lộ | Nhập văn bản mật vào app | Cảnh báo rõ ở biểu mẫu + tài liệu; không có trường đính kèm tệp ở v1 | P5 |
| T13 | Tiết lộ | Dữ liệu thật lọt vào repo/ảnh chụp/video | `.gitignore` chặn `*.db`, `*.tsubak`; chỉ dữ liệu giả cho test/demo; gitleaks + kiểm ảnh trước commit | Mọi Phase |
| T14 | Tiết lộ | Nhật ký/crash report chứa dữ liệu | Không gửi telemetry; nhật ký cục bộ không ghi nội dung văn bản; `DbKey` không in qua `Debug`; lỗi lõi không chứa nội dung bản ghi | P2 → |
| T15 | Giả mạo / Từ chối dịch vụ | Thiết bị ghép đôi giờ sai (hoặc bị chiếm) gửi thay đổi HLC tương lai để thắng mọi bản sửa, hoặc gửi dữ liệu hỏng/cực lớn | Từ chối cả lô khi lệch > 1 giờ; kiểm toàn bộ lô (kiểu, enum, ngày, URL `https`, độ dài, id) trước khi ghi, một lỗi ⇒ không ghi gì; tối đa 5.000 thay đổi/lô; HLC không lùi khi giờ máy lùi (ADR-0004 mục 4) | P2, P7 |
| T16 | Tiết lộ | Bản xoá vẫn còn nội dung (bia mộ, chỉ mục, trang trống) | Bia mộ xoá trắng nội dung + gỡ FTS ngay; FTS không lưu nội dung; `SQLITE_SECURE_DELETE` ghi đè trang đã xoá | P2 |

## 4. Rủi ro tồn đọng đã biết (02/12/2026)

- Định dạng tệp SQLCipher v4 chưa được kiểm chéo bằng SQLCipher CLI độc lập (P11). Chuỗi `PRAGMA key` đi qua bộ
  nhớ của SQLite, phía Rust không xoá về 0 được. Trang đã giải mã nằm trong RAM tiến trình (bộ đệm 32 MiB) khi kho mở.

- Lịch sử git công khai của `Tmy156/LINK` chứa link trang tính "Sổ văn bản đi năm 2026" đang mở cho mọi người có link
  (PLAN O2). Biện pháp: chủ trang tính đổi quyền chia sẻ. Gỡ link khỏi trang không đủ.
