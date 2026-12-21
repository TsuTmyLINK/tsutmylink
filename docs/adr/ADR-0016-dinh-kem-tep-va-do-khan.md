# ADR-0016 - Đính kèm tệp vào hồ sơ văn bản + "Độ khẩn" thay "Độ ưu tiên" (lược đồ v6)

- **Trạng thái**: Chấp nhận - chủ dự án yêu cầu 15/12/2026 (phiên `agent-tsutmylink`), agent chọn phương án theo `AGENT_PROTOCOL.md`
  mục 6.5. Thi hành ở Phase **DK1** (trên máy) và **DK2** (sao lưu + đồng bộ tệp).
- **Nguồn yêu cầu**: (1) "người dùng có thể upload file văn bản/tài liệu vào mục hồ sơ nhắc hạn công việc"; (2) đổi "Độ ưu tiên"
  (Thường/Cao/Khẩn) thành **"Độ khẩn" (Thường/Khẩn/Hoả tốc)** giống hệ thống quản lý văn bản điều hành của tỉnh (màn "Thông tin văn
  bản đi" - trường `Độ khẩn(*)`: Thường, Khẩn, Hoả tốc; "File đính kèm: Tải tệp tin").
- **Liên quan**: ADR-0004 (kho SQLCipher, HLC, bia mộ), ADR-0008 (TsuLink), ADR-0010 (`.tsubak`), ADR-0015 (lược đồ v5); THREAT_MODEL
  T12 (văn bản mật), T37 (mới). **Bổ sung bởi ADR-0021** (DK2, 21/12/2026): tệp vào `.tsubak` và đồng bộ - mục 4 "DK1: tệp chỉ ở máy
  này" chỉ còn đúng cho bản trước lược đồ v8.

## 1. Bối cảnh

- Từ P5 sổ văn bản chỉ giữ **thông tin quản lý** (số, ngày, trích yếu, người xử lý); biểu mẫu cảnh báo "không đính kèm nội dung văn
  bản" và THREAT_MODEL T12 ghi "không có trường đính kèm tệp ở v1". Cán bộ phải mở hệ thống điều hành của tỉnh để xem lại văn bản gốc khi
  đôn đốc - chậm, và không làm được khi mất mạng.
- Độ khẩn là thuộc tính pháp lý của văn bản (Nghị định 30/2020/NĐ-CP: Khẩn, Thượng khẩn, Hoả tốc); hệ thống của tỉnh dùng ba mức
  Thường/Khẩn/Hoả tốc. Chữ "Cao" của app không có trong văn bản hành chính.
- Lược đồ v5 (GV1) CHƯA phát hành (bản mới nhất `v26.12.1201` = v4) ⇒ v6 đi cùng v5 trong bản phát hành kế; ghi chú phát hành vẫn là
  "cập nhật mọi máy" (bắt tay TsuLink khác lược đồ ⇒ từ chối, T32).

## 2. Quyết định

### 2.1. Độ khẩn

- Giữ cột `priority INTEGER 0..2` (không đổi kiểu, không đổi tên cột - tránh chép lại bảng); nghĩa mới: `0` Thường, `1` Khẩn, `2` Hoả tốc.
- Migration `0006` + nâng `.tsubak` v4/v5 ⇒ v6 **đổi dữ liệu cũ theo NHÃN, không theo số**: Thường ⇒ Thường; Cao ⇒ **Khẩn**; Khẩn ⇒
  **Khẩn** (`2 ⇒ 1`). Không bao giờ tự nâng một văn bản lên Hoả tốc: Hoả tốc chỉ do người dùng chọn. Đổi `2 ⇒ 1` ở migration là `UPDATE`
  không đổi HLC: mọi máy v6 đều tự đổi giống nhau, máy v5 bị bắt tay từ chối ⇒ không lệch. `UPDATE` này kích trigger nhật ký đồng bộ
  nên các dòng đổi nhận `seq` mới: máy v6 đã ghép kéo lại một lần rồi bỏ qua (HLC cục bộ >= HLC nhận) - chỉ thêm lưu lượng, không lệch.
  Nháp biểu mẫu do bản cũ ghi trước khi cập nhật (`DocumentDraft` v1) cũng đổi `2 ⇒ 1` khi đọc (nháp v2 mang nghĩa mới).
- Nhập bảng tính: "Thường/Bình thường/0" ⇒ 0; "Khẩn/Cao/1/2/urgent" ⇒ 1 (số `2` và "urgent" là Khẩn ở bảng tính soạn theo bản cũ - không
  tự nâng); "Hoả tốc/Hỏa tốc/Thượng khẩn/Hoả tốc hẹn giờ" ⇒ 2 (Thượng khẩn khẩn hơn Khẩn, làm tròn LÊN để không lỡ hạn). Hoả tốc chỉ nhận
  từ nhãn chữ. Tiêu đề cột "Độ khẩn" (vẫn nhận "Độ ưu tiên" ở tệp cũ). Xuất: "Độ khẩn" + Thường/Khẩn/Hoả tốc.
- Giao diện: chữ "Độ khẩn", chip/nhãn dùng màu cảnh báo cho Khẩn và màu lỗi cho Hoả tốc; sắp xếp/lọc giữ thứ tự số.

### 2.2. Đính kèm tệp - lưu TRONG kho SQLCipher

| Phương án | Đánh giá |
| --- | --- |
| Chép tệp rõ vào thư mục app | Bản rõ trên đĩa, ngoài khoá app, lọt sao lưu đám mây của HĐH. **Loại** (hạ tư thế bảo mật). |
| Tệp mã hoá riêng (`<id>.bin`, khoá con suy từ khoá kho) | Thêm định dạng + quản lý khoá + dọn tệp mồ côi khi xoá/khôi phục; xoá văn bản và tệp không cùng giao dịch. |
| **BLOB trong bảng riêng của kho SQLCipher** | Kế thừa mã hoá + khoá app + `secure_delete`; thêm/xoá cùng MỘT giao dịch với siêu dữ liệu; không có tệp mồ côi; không định dạng mới. Đổi lại: kho lớn lên ⇒ đặt trần. **Chọn**. |

- Bảng `attachments` (siêu dữ liệu: `id`, `document_id`, `name`, `mime`, `size`, `sha256`, `created_ms`) + `attachment_blobs` (`id`,
  `data BLOB`) - tách để liệt kê không phải đọc nội dung. Văn bản bị xoá (bia mộ, kể cả xoá đến từ đồng bộ/khôi phục) ⇒ trigger xoá tệp
  của nó trong cùng giao dịch.
- > **Đã thay bởi ADR-0017** (15/12/2026, DK1b): đoạn "Trần" và "Loại tệp" dưới đây - nay 7 loại PDF/DOCX/XLSX/DOC/XLS/JPG/PNG,
  trần riêng từng loại, 100 MiB/văn bản, từ chối macro/ActiveX/JavaScript PDF.
- **Trần**: 50 MiB một tệp (đủ bản quét PDF thường gặp; hệ thống tỉnh cho 500 MB vì ở máy chủ), 20 tệp một văn bản, 2 GiB tổng mỗi kho;
  kiểm ở lõi TRƯỚC khi ghi; app kiểm số tệp ngay khi chọn. Windows: Dart kiểm cỡ tệp trước khi đọc vào RAM. **Android**: plugin chọn tệp
  (`file_selector_android`) đọc cả tệp ở phía native rồi mới trả về Dart, nên tệp rất lớn có thể làm app hết bộ nhớ trước khi bị từ chối
  (tồn đọng, THREAT_MODEL T37) - sửa ở DK2 bằng kênh chọn tệp trả URI + đọc cỡ qua `OpenableColumns.SIZE`.
- **Loại tệp - danh sách trắng theo nội dung, không theo đuôi**: PDF, Word/Excel/PowerPoint (OOXML `.docx/.xlsx/.pptx` + bản cũ OLE
  `.doc/.xls/.ppt`), OpenDocument `.odt/.ods`, ảnh `.jpg/.png`, `.txt`. Lõi đọc chữ ký đầu tệp (magic) và đòi KHỚP đuôi; không khớp hoặc
  đuôi thực thi (`.exe .dll .msi .bat .cmd .ps1 .vbs .js .lnk .scr .hta .apk`...) ⇒ từ chối. Không giải nén/phân tích nội dung (không thêm
  bề mặt tấn công).
- **Tên tệp**: chuẩn hoá NFC, bỏ đường dẫn, ký tự điều khiển, ký tự định dạng vô hình (đảo chiều RTL, độ rộng 0), `<>:"/\|?*`, dấu
  chấm/khoảng trắng cuối, tên thiết bị Windows (`CON`, `NUL`, `CONIN$`, `COM0-9`, `LPT¹`...), tối đa 120 ký tự và 200 byte UTF-8 (hệ tệp
  Android giới hạn 255 byte); tên có dấu hiệu mật (cùng luật T12) ⇒ từ chối.
- **Mở tệp**: giải mã ra thư mục tạm riêng của app (`<tạm>/tmylink-xem/<ngẫu nhiên>/<tên>`), trên Windows gắn **Mark-of-the-Web**
  (`Zone.Identifier`, ZoneId=3) để Office/Acrobat mở ở Chế độ bảo vệ; mở bằng app mặc định của HĐH. Thư mục tạm bị xoá khi mở app và khi
  khoá app; máy không bật PIN thì mỗi lần app quay lại trước dọn các bản cũ hơn 30 phút (tệp đang bị app khác giữ ⇒ dọn ở lần sau).
  Android mở thẳng bằng `ACTION_VIEW` (không qua hộp chọn app) để biết khi không có app nào mở được. **Lưu ra máy**: hộp chọn nơi lưu của HĐH (người dùng chủ động - bản rõ do họ quản lý).
- **Văn bản mật**: cảnh báo ở biểu mẫu đổi thành "Không nhập/đính kèm văn bản mật, tối mật, tuyệt mật" và hiện LẠI trong hộp xác nhận
  trước khi chọn tệp. App không đọc được nội dung tệp nên trách nhiệm phân loại vẫn ở người nhập (rủi ro tồn đọng, THREAT_MODEL mục 4).
- **Xoá văn bản** (kể cả bia mộ đến từ máy khác) xoá luôn tệp của nó. Tệp chưa có trong `.tsubak` nên mất hẳn; hộp xác nhận xoá trên máy
  có tệp báo số tệp bị xoá. Máy khác xoá văn bản thì không biết máy này có tệp (tồn đọng tới DK2).
- **DK1: tệp chỉ ở máy này** - không đi TsuLink, không vào `.tsubak`, không vào nhật ký thao tác (nhật ký đồng bộ sang máy khác). Giao diện
  ghi rõ "Tệp đính kèm chỉ lưu trên máy này". **DK2** quyết riêng (ADR bổ sung): `.tsubak` có thư mục `dinh-kem/` + nâng trần 256 MiB, và
  truyền tệp qua TsuLink theo khúc, kéo theo nhu cầu, kiểm SHA-256.

## 3. Hệ quả

- Lược đồ v6: `SCHEMA_VERSION = 6`, `.tsubak` nhận v4/v5/v6 (nâng dần), bắt tay TsuLink v5 ↔ v6 từ chối.
- Kho lớn lên theo tệp; `VACUUM` không tự chạy. Màn Cài đặt hiện dung lượng tệp đính kèm (DK2).
- KHÔNG thêm phụ thuộc: máy tính mở bằng `url_launcher` (`file:` URI); Android dùng `FileProvider` (không export) + `ACTION_VIEW` cấp
  quyền đọc tạm, qua kênh nền tảng có sẵn, chỉ nhận tệp trong `cache/tmylink-xem/`.
- Tệp chờ của văn bản MỚI chưa lưu không nằm trong nháp cập nhật (T26): cập nhật giữa chừng thì phải chọn lại tệp.
