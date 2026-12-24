# ADR-0017 - Chính sách tiếp nhận tệp: danh sách trắng loại tệp + trần dung lượng theo từng loại

- **Trạng thái**: Chấp nhận - chủ dự án yêu cầu 15/12/2026 (phiên `agent-tsutmylink`): "giới hạn loại tệp/giới hạn dung lượng tệp tải
  lên nhằm đảm bảo an toàn bảo mật và an toàn thông tin cho toàn bộ hệ thống, chỉ chấp nhận các tệp đơn giản hàng ngày nhưng an toàn như
  PDF/DOCX/DOC/XLSX/XLS/PNG/JPG và dung lượng phù hợp với từng loại file". Agent chọn trần cụ thể theo `AGENT_PROTOCOL.md` mục 6.5.
  Thi hành ở Phase **DK1b**.
- **Thay thế một phần**: ADR-0016 mục 2.2 (đoạn "Trần" và "Loại tệp"). Phần còn lại của ADR-0016 giữ nguyên.
- **Liên quan**: THREAT_MODEL T37 (tệp đính kèm), T32 (nhập bảng tính), T8/T30 (cập nhật), ADR-0010 (`.tsubak`).

## 1. Bối cảnh

- DK1 (PR #85, CHƯA phát hành) cho đính kèm 13 đuôi (thêm PowerPoint, OpenDocument, TXT) với một trần chung 50 MiB, và chỉ kiểm chữ ký
  đầu tệp. Chữ ký đầu tệp KHÔNG phân biệt được `.docm` (có macro) đổi đuôi thành `.docx`, tệp `.jar`/`.apk` đổi đuôi thành `.xlsx`, hay
  `.doc` có macro VBA - THREAT_MODEL T37 ghi đó là tồn đọng.
- Người dùng là cán bộ văn phòng; tệp hằng ngày là văn bản PDF (bản quét hoặc bản ký số), Word, Excel và ảnh chụp. Mỗi loại tệp thừa
  ra là thêm bề mặt tấn công ở app mở tệp (Office, trình xem PDF) mà không tăng giá trị nghiệp vụ.
- Lược đồ v6 chưa phát hành ⇒ thu hẹp lúc này không làm hỏng dữ liệu của ai.

## 2. Quyết định

### 2.1. Tệp đính kèm - danh sách trắng ĐÓNG (7 loại)

| Loại | Đuôi nhận | Trần một tệp | Lý do trần | Kiểm nội dung (lõi Rust, không giải nén, không chạy gì) |
| --- | --- | --- | --- | --- |
| PDF | `.pdf` | **30 MiB** | Bản quét nhiều trang (300 dpi) thường 1-20 MB | `%PDF-` ở đầu; có `%%EOF` trong 1 KiB cuối (tệp cụt/ghép); KHÔNG có tên `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile(s)`, `/RichMedia`, `/XFA`, `/GoToE`, `/ImportData` (giải mã `#xx`; tách từ tố như trình đọc PDF: bỏ ghi chú `%` và chuỗi `(…)`, `stream` chỉ sau `>>`, không quét dữ liệu luồng - byte nén ngẫu nhiên trùng `/JS` làm từ chối nhầm bản quét - trừ `/ObjStm` không nén) |
| Word | `.docx` | **20 MiB** | Văn bản có ảnh nhúng | ZIP hợp lệ (đọc thư mục trung tâm); có `[Content_Types].xml` và phần `word/`; KHÔNG có `vbaProject.bin`, `activeX/`, `macrosheets/` (XLM), mục mã hoá; ≤ 2 000 mục (đọc ở EOCD TRƯỚC khi phân tích thư mục, ZIP64 ⇒ không nhận); EOCD cuối phải tự nhất quán: một đĩa, thư mục trung tâm ≤ 2 MiB nằm sát trước nó, không byte thừa sau nó, đi hết thư mục ra đúng số mục khai, không mục trùng tên (không phân biệt hoa thường), đầu mục cục bộ cùng tên với thư mục trung tâm, xét cả tên gốc lẫn tên thay thế - để mọi trình đọc thấy cùng một danh sách và thư viện ZIP không lùi về một thư mục khác; tổng cỡ giải nén khai báo ≤ 256 MiB |
| Excel | `.xlsx` | **20 MiB** | Bảng tính nhiều trang | Như `.docx` nhưng phần `xl/` |
| Word 97-2003 | `.doc` | **10 MiB** | Định dạng cũ, bề mặt tấn công lớn hơn ⇒ trần thấp hơn | Chữ ký OLE; có luồng `WordDocument`; KHÔNG có `_VBA_PROJECT`/`Macros` (tên luồng UTF-16LE) |
| Excel 97-2003 | `.xls` | **10 MiB** | Như trên | Chữ ký OLE; có luồng `Workbook` hoặc `Book`; KHÔNG có `_VBA_PROJECT` |
| Ảnh JPG | `.jpg`, `.jpeg` | **10 MiB** | Ảnh chụp điện thoại 2-8 MB | `FF D8 FF` |
| Ảnh PNG | `.png` | **10 MiB** | Ảnh chụp màn hình | Chữ ký PNG + khối `IHDR` ngay sau |

- **Bỏ** khỏi DK1: `.ppt`, `.pptx`, `.odt`, `.ods`, `.txt`. Tệp ngoài bảng (kể cả `.docm`, `.xlsm`, `.zip`, `.rar`, `.exe`, `.js`,
  `.html`, `.svg`, `.rtf`) ⇒ từ chối.
- Đuôi PHẢI khớp nội dung (`.xls` chứa luồng Word ⇒ từ chối; `.docx` mà là OLE - tức tệp Office đặt mật khẩu - ⇒ từ chối vì không
  kiểm được bên trong).
- **Nội dung chạy được** (macro VBA, ActiveX, JavaScript/Launch/tệp nhúng trong PDF) ⇒ mã lỗi riêng `attachment.active_content` để
  người dùng biết cách sửa ("Lưu thành bản không có macro rồi đính kèm lại" / "In ra PDF"). Đây là kiểm phòng thủ nhiều lớp: tên có thể
  nằm trong luồng nén của PDF nên kiểm không đầy đủ - lớp chính vẫn là Mark-of-the-Web + Chế độ bảo vệ (ADR-0016) và người dùng không
  bấm "Bật nội dung".
- **Hạn mức số lượng**: 20 tệp/văn bản (giữ), **tổng 100 MiB/văn bản** (mới), 2 GiB/kho (giữ).
- **Nơi kiểm**: lõi Rust là nơi quyết (mọi đường vào: FFI, test, sau này DK2 đồng bộ/khôi phục). App kiểm trước theo trần của ĐÚNG đuôi
  để không đọc tệp quá cỡ vào RAM; hộp chọn tệp chỉ hiện 7 loại. Bảng trần lấy từ lõi qua `attachment_limits()` - test đối chiếu Dart.
- Tệp đã đính kèm trước DK1b (chỉ có ở máy phát triển) vẫn mở/lưu ra được; chỉ việc THÊM mới áp luật mới.

### 2.2. Mọi đường nhận tệp khác của app (chuẩn hoá, không đổi trần)

| Đường vào | Định dạng | Trần | Kiểm |
| --- | --- | --- | --- |
| Gói cấu hình đơn vị | `.tmypack` (JSON ký Ed25519) | 1 MiB | Chữ ký trước khi phân tích, lược đồ JSON (P3) |
| Nhập sổ văn bản / danh bạ | `.csv`, `.xlsx` | 16 MiB; XLSX giải nén ≤ 128 MiB; số dòng có trần | Dò bom zip trước khi đọc, chặn công thức khi xuất (T32) |
| Khôi phục sao lưu | `.tsubak` | 256 MiB | Mã hoá xác thực, phiên bản lược đồ (ADR-0010) |
| Bản kê/mô tả cập nhật | JSON ký | 4 KiB | Chữ ký Ed25519, danh sách trắng URL (T8/T30) |
| Gói cập nhật | `.exe`/`.apk` | 512 MiB | SHA-256 trong mô tả đã ký |
| Nháp biểu mẫu | JSON nội bộ | 64 KiB | Phiên bản nháp |

- Quy tắc chung cho mọi đường vào mới: (1) danh sách trắng đuôi + kiểm nội dung ở lõi Rust; (2) trần cỡ kiểm TRƯỚC khi đọc vào bộ nhớ
  ở app và kiểm lại ở lõi; (3) định dạng nén ⇒ trần cỡ giải nén khai báo trước khi giải nén; (4) không chạy/hiển thị nội dung trong app
  (mở bằng app của HĐH có Mark-of-the-Web); (5) mã lỗi ổn định + câu tiếng Việt nói cách sửa; (6) ghi vào bảng này + THREAT_MODEL.

## 3. Hệ quả

- `crates/tmylink-core/src/attachment.rs`: bảng loại có trần riêng, kiểm cấu trúc ZIP qua crate `zip` (đã có, nay bắt buộc thay vì chỉ
  theo tính năng `tabular`), lỗi `ActiveContent`, `DocumentFull` (tổng 100 MiB). FFI `AttachmentLimits.kinds`.
- Giao diện: dòng gợi ý liệt kê 7 loại + trần; thông báo lỗi nêu trần của loại tệp.
- Không thêm phụ thuộc mới. Không phân tích sâu PDF/OLE (không thêm bộ phân tích - tránh bề mặt tấn công mới trong lõi).
- Từ chối CÓ CHỦ Ý: PDF/A-3 nhúng XML (hoá đơn điện tử), PDF biểu mẫu XFA/JavaScript - người dùng in ra PDF thường rồi đính kèm.
  Tệp `.xls`/`.doc` thực chất là HTML/RTF (xuất từ phần mềm khác) ⇒ `bad_type`, câu lỗi gợi ý mở bằng Word/Excel rồi Lưu thành .docx/.xlsx.
- Rủi ro tồn đọng: tên nguy hiểm nằm trong luồng nén của PDF (ObjStm) không bị phát hiện; macro Excel 4.0 (XLM) trong luồng `Workbook`
  của `.xls` không bị phát hiện (không phân tích BIFF); `vbaProject.bin` đổi tên không bị bắt (Office chỉ nạp VBA khi content type là
  macroEnabled - không đọc `[Content_Types].xml` để không giải nén); lỗ hổng của chính app mở tệp - giảm bằng Chế độ bảo vệ.
- Rà độc lập opus PR #86: KHÔNG ĐẠT lượt 1 (từ chối nhầm PDF quét) ⇒ sửa; lượt 2 ĐẠT CÓ GÓP Ý (lách bằng `/Filter stream` trong ghi chú/chuỗi, ZIP64) ⇒ sửa.
