# Mô hình mối đe doạ - Tsu Tmy LINK (bản 9, 03/12/2026 - P7 màn đồng bộ + quét QR không ML Kit, ADR-0009)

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
| T1 | Tiết lộ | Mất/bị lấy máy, đọc CSDL | SQLCipher v4 qua SQLite3MC (AES-256-CBC + HMAC-SHA512 từng trang, cả WAL; bảng tạm chỉ trong RAM; secure_delete), khoá thô 256 bit ngẫu nhiên trong kho khoá nền tảng (không xuất được nếu nền tảng cho phép); sai khoá không tạo đè; khoá app khi ở nền > 1 phút; Android `FLAG_SECURE` tuỳ chọn. **P2 xong phần kho** (test `store_encryption`). **P4**: khoá cất trong `flutter_secure_storage` (Keystore/DPAPI) trước khi tạo CSDL; Android `allowBackup=false` + `data_extraction_rules` loại mọi miền (ADR-0006) | P2, P4 |
| T2 | Giả mạo | Gói cấu hình giả đổi URL sang trang lừa đảo | Chữ ký Ed25519 `verify_strict` + tách miền, chặn khoá yếu; ghim `signers` theo gói khi cài lần đầu với vân tay 128 bit người dùng phải xác nhận (lõi bắt buộc khớp); chống nhảy lùi (`serial`) + phát hiện cùng serial khác nội dung; hạn <= 400 ngày; chỉ `https://`; trạng thái tin cậy riêng từng thiết bị. **P3 xong phần lõi** (`tests/pack.rs`, ADR-0005), **P4**: hộp xem trước bắt gõ lại vân tay ở lần cài đầu, không tự điền; kiểm ≤ 1 MiB trước khi đọc tệp (ADR-0006 mục 5) | P3, P4 |
| T3 | Giả mạo | Thiết bị lạ trong Wi-Fi giả làm máy đã ghép đôi | mTLS TLS 1.3 + ghim vân tay (TsuLink), ghép đôi QR/so mã số có cam kết nonce | P7 |
| T4 | Tiết lộ | Nghe lén đồng bộ trên Wi-Fi công cộng | TLS 1.3 bắt buộc, không chế độ `http`; cổng chỉ mở khi màn đồng bộ đang mở, tự đóng sau 10 phút | P7 |
| T5 | Leo thang | Tệp CSV/XLSX/gói/`.tsubak` độc hại (zip bomb, tràn bộ nhớ, đường dẫn `../`) | Bộ đọc Rust an toàn bộ nhớ, giới hạn kích thước/số dòng/tỉ lệ nén, chuẩn hoá đường dẫn, fuzz ở CI. **P3: gói** - kiểm 1 MiB trước khi phân tích, nội dung chỉ phân tích sau chữ ký, trường lạ/trùng bị từ chối, giới hạn số nhóm/hệ thống/độ dài; fuzz `pack_read` + `pack_payload`. **P5: CSV/XLSX** - xem T21 | P3, P5, P7 |
| T6 | Từ chối dịch vụ | Giám sát bị lợi dụng để dội yêu cầu vào hệ thống nhà nước | Tối thiểu 5 phút/hệ thống thi hành trong lõi (cả "kiểm ngay"), độ lệch rải 0-60 giây theo thiết bị, tối đa 4 lượt đồng thời, CHỈ `HEAD` (405/501 = mở được, không bao giờ `GET`), User-Agent chung `TsuMIND/tmylink`; công tắc tổng mặc định TẮT + cờ từng hệ thống mặc định tắt (gói chỉ gợi ý); chu kỳ >= 15 phút; Android qua WorkManager (mặc định chỉ Wi-Fi, pin không yếu), máy tính chỉ khi app mở; chuyển hướng <= 5, chỉ `https`, chỉ máy chủ khai báo. **P3 + P6 xong** (ADR-0007) | P3, P6 |
| T7 | Tiết lộ | Giám sát làm lộ phiên đăng nhập | Client HTTP riêng của lõi (không tính năng cookie), không header xác thực, không thông tin đăng nhập trong URL; test khẳng định không gửi `Cookie` kể cả sau `Set-Cookie`. **P3 xong** | P3 |
| T8 | Giả mạo | Mở URL độc (`javascript:`, `intent:`, `file:`) | Lõi chỉ nhận `https` khi ghi; app kiểm lại ngay trước khi mở (`safeHttpsUri`: `https`, có host, không `userinfo`); mở bằng trình duyệt hệ điều hành/Custom Tabs, không WebView. **P4 xong** (test `app_flow_test`) | P4 |
| T9 | Chối bỏ | Không biết ai sửa văn bản trên máy nào | Nhật ký thao tác cục bộ (thiết bị, HLC, loại thao tác; không nội dung), ghi cùng giao dịch, đồng bộ bằng hợp; **P2 xong** | P2 |
| T10 | Giả mạo | Bản cập nhật app giả | Cập nhật có ký (`APP_INTEGRITY.md`), kiểm chữ ký trước khi cài; provenance + SBOM | P8, P9 |
| T11 | Tiết lộ | Chuỗi cung ứng (crate/pub/npm độc) | Khoá phiên bản, `cargo deny`/`audit`/`vet`, Dependabot, action ghim SHA, gitleaks | P1 → |
| T12 | Tiết lộ | Nhập văn bản mật vào app | Cảnh báo rõ ở biểu mẫu + tài liệu; không có trường đính kèm tệp ở v1. **P5 nhập tệp**: hộp cảnh báo bắt buộc trước khi chọn tệp + băng cảnh báo cố định ở màn ghép cột; dòng có dấu hiệu độ mật (cột "Độ mật" có giá trị, cụm "tối mật/tuyệt mật/độ mật/văn bản mật/tài liệu mật/bí mật nhà nước", chữ "MẬT" viết hoa đứng riêng) bị LOẠI, báo theo dòng - so khớp có dấu, báo nhầm thì nhập tay | P5 |
| T13 | Tiết lộ | Dữ liệu thật lọt vào repo/ảnh chụp/video | `.gitignore` chặn `*.db`, `*.tsubak`; chỉ dữ liệu giả cho test/demo; gitleaks + kiểm ảnh trước commit | Mọi Phase |
| T14 | Tiết lộ | Nhật ký/crash report chứa dữ liệu | Không gửi telemetry; nhật ký cục bộ không ghi nội dung văn bản; `DbKey` không in qua `Debug`; lỗi lõi không chứa nội dung bản ghi | P2 → |
| T15 | Giả mạo / Từ chối dịch vụ | Thiết bị ghép đôi giờ sai (hoặc bị chiếm) gửi thay đổi HLC tương lai để thắng mọi bản sửa, hoặc gửi dữ liệu hỏng/cực lớn | Từ chối cả lô khi lệch > 1 giờ; kiểm toàn bộ lô (kiểu, enum, ngày, URL `https`, độ dài, id) trước khi ghi, một lỗi ⇒ không ghi gì; tối đa 5.000 thay đổi/lô; HLC không lùi khi giờ máy lùi (ADR-0004 mục 4) | P2, P7 |
| T16 | Tiết lộ | Bản xoá vẫn còn nội dung (bia mộ, chỉ mục, trang trống) | Bia mộ xoá trắng nội dung + gỡ FTS ngay; FTS không lưu nội dung; `SQLITE_SECURE_DELETE` ghi đè trang đã xoá | P2 |
| T17 | Giả mạo / Tiết lộ | Gói hoặc DNS độc dắt giám sát gửi yêu cầu tới máy cục bộ, bộ định tuyến, dịch vụ siêu dữ liệu (SSRF) | Chặn loopback, link-local (gồm 169.254.169.254), multicast, không xác định, `0.0.0.0/8` ở cả IP viết thẳng và kết quả DNS (bộ phân giải riêng); `monitor_hosts` chỉ tên miền, không IP; IP riêng (10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7) CHẶN mặc định, chỉ mở đúng máy chủ/dải <= /24 (/64) gói ĐÃ KÝ khai trong `private_targets` + người dùng đánh dấu xác nhận; quyền mất khi gói xin thêm hoặc đổi khoá ký; chuyển hướng công khai → riêng luôn chặn (ADR-0007 mục 3) | P3, P6 |
| T18 | Giả mạo | Khoá ký gói của đơn vị bị lộ/mất | Khuyến nghị 2 khoá trong `signers` (một khoá ngoại tuyến), xoay hai bước, thu hồi bằng gói mới; mất khoá duy nhất ⇒ gỡ gói + cài lại có đối chiếu; CLI tạo khoá quyền 600, không ghi đè, đọc khoá từ stdin để cất bản `age` (ADR-0005 mục 3, `GOI_CAU_HINH.md` mục 5) | P3 |
| T19 | Leo thang / Tiết lộ | Người cầm máy đang mở phiên tắt khoá app hoặc dò PIN | Bộ kiểm Argon2id trong kho bảo mật; trạng thái khoá suy từ bộ kiểm (xoá SharedPreferences không tắt được); 5 lần sai rồi chờ 30 s nhân đôi tới 1 giờ, bộ đếm trong kho bảo mật; tắt khoá/đổi PIN đòi PIN hiện tại; màn khoá chặn ngữ nghĩa nội dung phía dưới (ADR-0006 mục 3). **P4 xong** (test `app_lock_test`) | P4 |
| T20 | Tiết lộ | Thông báo nhắc việc hiện trên màn khoá máy / trung tâm thông báo - ngoài vòng khoá app | Thông báo CHỈ chứa số đếm (quá hạn, tới hạn, sắp tới hạn) - không trích yếu, số ký hiệu, người xử lý; Android `visibility: private`; tắt mặc định, bật có giải thích trước khi xin quyền; lịch tính tại máy, không gọi mạng; không xin báo thức chính xác. **P5 xong** (test `reminders_test`) | P5 |
| T21 | Từ chối dịch vụ / Giả mạo | Tệp CSV/XLSX nhập độc hại: bom zip, ô ở toạ độ cực lớn (`XFD1048576`) làm cấp phát bảng dày, CSV hỏng/không UTF-8, công thức/macro/liên kết ngoài; tệp XUẤT mở bằng bảng tính chạy công thức chèn từ dữ liệu (CSV injection) | Lõi Rust `tabular` (calamine + csv): nhận định dạng theo nội dung; kiểm 16 MiB trước khi đọc (Dart kiểm cỡ trước `readAsBytes`); tổng cỡ giải nén khai ở thư mục zip <= 128 MiB (zip 9 chặn luồng giải nén vượt cỡ khai ⇒ khai dối = hỏng); XLSX đọc theo luồng từng ô, cột >= 64 / dòng > 20.000 dừng sớm; chỉ đọc giá trị đã lưu, không thực thi công thức/macro/liên kết; mã lỗi ổn định `import.*`. Xuất: CSV thêm `'` trước `= + - @ TAB CR` (khứ hồi giữ nguyên giá trị), XLSX ghi chuỗi (không bao giờ là công thức). Nhập ghi MỘT giao dịch, kiểm lại dưới khoá kho, chống trùng (hướng + số + ngày ban hành). Fuzz `table_read` (bộ đọc + kiểm + khứ hồi xuất → nhập); 10 phút tại máy 02/12: 28.299 lượt, không lỗi. Xuất Android qua `ACTION_CREATE_DOCUMENT` (không quyền bộ nhớ, không bảng chia sẻ) | P5 |
| T22 | Tiết lộ / Giả mạo / Toàn vẹn | Đồng bộ TsuLink: bản sao D2 rõ trên đĩa (`rows.jsonl`); máy đã ghép gửi bản ghi sai kiểu, bảng riêng thiết bị (`packs`, `monitor_checks`), HLC dị dạng hoặc vượt giờ để chiếm LWW; hai lớp LWW làm hai máy lệch im lặng; `seq` dùng lại sau mất điện làm máy kia bỏ sót | `tmylink-link::CoreRowStore` cắm vào `Node::open_with_store` - bản ghi chỉ nằm trong SQLCipher, không `rows.jsonl` (test hai `Node`). Chỉ 7 bảng nội dung + `audit_log` đi qua; bảng lạ ⇒ `Corrupt`. Nhận về qua `apply_changes`/`apply_audit` của lõi (kiểu, UUID, nội dung, độ dài, lệch đồng hồ <= ngưỡng, cả lô hoặc không gì). HLC phải đúng khuôn lõi (48 bit ms, 24 bit đếm, nút 16 hex thường) ⇒ một thứ tự LWW duy nhất. `seq` (lược đồ v4) = max(mốc cao + 1, giờ µs) do trigger cấp trong cùng giao dịch ghi. Ghép đôi, mTLS, cổng L4 do tsulink v0.10.0 lo (THREAT_MODEL tsulink). **P7 mục 1 xong** | P7 |
| T23 | Tiết lộ / Leo quyền / Từ chối dịch vụ | Màn đồng bộ: cổng/khám phá còn mở sau khi rời màn hoặc khi app khoá; SDK quét QR gửi dữ liệu ra ngoài (ML Kit); khoá riêng thiết bị lộ ra tệp; ảnh camera bị lưu; QR/khung hình dị dạng làm hỏng bộ nhớ; người dùng mở tường lửa cho mạng công cộng | Màn đóng cổng + khám phá TẤT ĐỊNH (huỷ vòng chờ rồi `dispose`) khi rời màn, khi khoá app, hoặc 10 phút không ai nối; khoá multicast Android chỉ giữ khi màn mở. Quét QR = `camera` (kênh Y trong bộ nhớ, không ghi âm - gỡ `RECORD_AUDIO`) + giải mã Rust thuần `rqrr` (tắt tính năng `image`), kiểm kích thước/bộ đệm trước khi đọc; KHÔNG ML Kit (ADR-0009). Danh tính thiết bị chỉ trong kho bí mật hệ điều hành. Hộp giải thích trước khi Windows hỏi tường lửa (chỉ "Mạng riêng") và trước khi Android hỏi camera. Lỗi `link.*` không kèm địa chỉ/vân tay. **P7 mục 2** | P7 |
| T24 | Tiết lộ / Toàn vẹn / Từ chối dịch vụ | Tệp `.tsubak` bị lấy, bị sửa, hoặc độc hại khi khôi phục; khôi phục bản cũ đè dữ liệu mới; trùng mã nút giữa hai máy | Mã hoá mặc định BẬT (`TS 01`: XChaCha20-Poly1305 secretstream, Argon2id 64 MiB/3 lượt, mật khẩu ≥ 10 ký tự, không lưu); tắt phải chủ động + cảnh báo; SHA-256 từng tệp + AEAD ⇒ sửa bị từ chối (test sửa từng byte); chống zip bom/đường dẫn (`tsubak`), trần 256 MiB trước khi đọc; kiểm khuôn app (tệp lạ/thiếu bảng/sai bảng) + mọi bản ghi qua đường kiểm của đồng bộ, MỘT giao dịch; gộp LWW (bản mới hơn giữ, bia mộ không sống lại); kho giữ mã nút riêng; khác lược đồ ⇒ từ chối; fuzz `backup_parse` (ADR-0010) | P7 |
| T25 | Giả mạo / Từ chối dịch vụ | Cổng phiên bản (`APP_INTEGRITY.md` mục 2): bản kê giả/cũ (DNS độc, máy chủ bị chiếm, phát lại) để KHOÁ người dùng bằng modal hoặc gỡ khoá bản cũ có lỗ hổng; URL **Cập nhật ngay** dắt tới trang lạ; bản kê dị dạng làm hỏng app; khoá nhầm khi không có bản để cập nhật | Chữ ký JWS tách Ed25519 `verify_strict` bằng khoá ghim lúc dựng (`tsu-versions-2026`, không tải JWKS lúc chạy, không cấu hình nào đổi khoá/URL), kiểm chữ ký TRƯỚC khi đọc JSON; `alg` chỉ `EdDSA`, từ chối `crit`; ≤ 256 KiB; cửa sổ ≤ 7 ngày, hết hạn ⇒ bỏ, `issued_at` cũ hơn bản đệm ⇒ bỏ; mục sản phẩm đọc lỏng (mục lạ của sản phẩm khác không làm hỏng). Mọi thứ không chắc ⇒ KHÔNG khoá, KHÔNG huy hiệu; chốt chặn theo kênh + nền tảng (`paused`). URL cập nhật chỉ nhận tiền tố phát hành chính thức của sản phẩm (không `..`, `@`, khoảng trắng), sai ⇒ trang Releases mặc định. Modal luôn có **Xuất dữ liệu** (I6). Test `crates/tmylink-core/tests/integrity.rs` (gồm bản kê production thật 03/12), fuzz `manifest_verify` (ký lại đầu vào bằng khoá thử để đi qua bước chữ ký); 60 s tại máy 03/12: 48.242 lượt, không lỗi. **P8 M2** | P8 |

## 4. Rủi ro tồn đọng đã biết (03/12/2026)

- Giám sát gửi HEAD tới địa chỉ mạng riêng CHỈ khi gói đã ký khai đúng máy chủ/dải hẹp và người dùng xác nhận (ADR-0007
  mục 3) - người ký gói chịu trách nhiệm nội dung khai. Giám sát không đi qua proxy hệ thống (có chủ đích: không lộ
  danh sách hệ thống cho proxy). Android kiểm chứng thư bằng kho gốc Mozilla (`webpki-root-certs`) thay kho hệ điều
  hành: CA do cơ quan tự cài lên máy Android không được tin (giống app Android mặc định); Windows dùng kho hệ điều hành.
  Thông báo giám sát hiện tên hệ thống (không URL, không nội dung) và ẩn trên màn khoá Android (`private`). Gói mẫu ký bằng khoá do agent tạo (ADR-0005 mục 5) - chủ dự án quyết giữ hay tạo lại.

- Tệp xuất CSV/XLSX là bản RÕ (không mã hoá) - người dùng chủ động lưu ra ngoài kho; app không tự gửi đi đâu. Sao lưu
  mã hoá là `.tsubak` (P7, ADR-0010) - mặc định mã hoá; nếu người dùng tự tắt mã hoá thì `.tsubak` cũng là bản rõ toàn bộ
  sổ văn bản. Quên mật khẩu sao lưu = mất bản sao lưu (có chủ đích, không cửa hậu). Nhận diện văn bản mật dựa từ khoá, không thay được trách nhiệm của người nhập.

- Định dạng tệp SQLCipher v4 chưa được kiểm chéo bằng SQLCipher CLI độc lập (P11). Chuỗi `PRAGMA key` đi qua bộ
  nhớ của SQLite, phía Rust không xoá về 0 được. Trang đã giải mã nằm trong RAM tiến trình (bộ đệm 32 MiB) khi kho mở.

- Lịch sử git công khai của `Tmy156/LINK` chứa link trang tính "Sổ văn bản đi năm 2026" đang mở cho mọi người có link
  (PLAN O2). Biện pháp: chủ trang tính đổi quyền chia sẻ. Gỡ link khỏi trang không đủ.

- Khoá CSDL trên Windows được DPAPI bảo vệ theo tài khoản người dùng: mã độc chạy cùng tài khoản đọc được. Khoá app
  (PIN) chỉ chặn người cầm máy, không thay khoá màn hình hệ điều hành. Mất kho khoá (cài lại máy) ⇒ mất dữ liệu cục bộ,
  khôi phục bằng `.tsubak`/đồng bộ (P7) - có chủ đích, không cửa hậu (ADR-0006).
