# ADR-0021 - Tệp đính kèm trong sao lưu `.tsubak` và đồng bộ TsuLink (lược đồ v8)

- **Trạng thái**: Chấp nhận - 21/12/2026, phiên `agent-tsutmylink`, agent chọn phương án theo `AGENT_PROTOCOL.md` mục 6.5. Thi hành ở
  Phase **DK2**. Bổ sung ADR-0016 mục 2.2 (đoạn "DK1: tệp chỉ ở máy này") và ADR-0017 mục 2.2 (dòng "Khôi phục sao lưu").
- **Liên quan**: ADR-0004 (kho SQLCipher, HLC, bia mộ), ADR-0008 (TsuLink), ADR-0010 (`.tsubak`), ADR-0016, ADR-0017; THREAT_MODEL T12,
  T32, T37.

## 1. Bối cảnh

- DK1 lưu tệp đính kèm dạng BLOB trong kho SQLCipher, chỉ ở một máy: khôi phục sao lưu hay đồng bộ sang máy khác đều mất tệp, và xoá văn
  bản ở máy A không xoá tệp của nó ở máy B.
- Trần hiện có: 30 MiB một tệp, 20 tệp và 100 MiB một văn bản, 2 GiB mỗi kho. `.tsubak` (thư viện `tsubak` của tsulink `v0.13.1`) cho tối
  đa 2 GiB bản rõ và đã có hàm ghi/đọc **theo luồng** (`write_file_from` + `Input`, `read_file_into` + `Sink`): bộ nhớ không tỉ lệ cỡ tệp,
  bản rõ không ra đĩa. App hiện chuyển cả tệp `.tsubak` qua bộ nhớ Dart (trần 256 MiB) - không chứa nổi kho có tệp.
- TsuLink đã có lớp truyền tệp (`sync::run`, trường `wanted` + `FileProvider`): khối 1 MiB kiểm BLAKE3, nối lại khi đứt, lưu dạng mã hoá
  `BlobFormat::Sealed` (đoạn AEAD, ADR-0007 của tsulink). Định danh tệp là BLAKE3.
- Lược đồ v5, v6, v7 chưa phát hành (bản mới nhất `v26.12.1201` = v4) ⇒ thêm v8 không làm hỏng máy nào; ghi chú phát hành vẫn là "cập nhật
  mọi máy" (bắt tay khác lược đồ ⇒ từ chối, T32).

## 2. Quyết định

### 2.1. Siêu dữ liệu tệp là một bảng đồng bộ (lược đồ v8)

- Migration `0008`: bảng `attachments` thêm cột đồng bộ như mọi bảng (`seq`, `hlc`, `deleted`, `updated_ms`) và cột `blake3`; trigger nhật
  ký đồng bộ như `notes`. `Entity::Attachment` (bảng `attachments`) đi TsuLink và `.tsubak` như bản ghi thường: tên, loại, cỡ, SHA-256,
  BLAKE3, văn bản chứa nó. Nội dung (`attachment_blobs`) KHÔNG đi nhật ký đồng bộ.
- Xoá tệp = bia mộ (HLC mới), lan sang máy khác; nội dung xoá ngay (trigger, `secure_delete`). Xoá văn bản (kể cả bia mộ đến từ máy khác
  hoặc từ khôi phục) ⇒ trigger xoá HẲN mọi tệp của nó trên máy đó (bản ghi, nội dung, dòng nhật ký đồng bộ), cùng giao dịch - không cần bia mộ
  riêng cho từng tệp vì máy nào nhận bia mộ văn bản cũng tự xoá như vậy (SQL trigger không tạo được HLC). Bản ghi tệp đến sau cho văn bản đã
  là bia mộ ⇒ bỏ khi gộp. Văn bản chưa tới thì vẫn nhận bản ghi tệp (lô có thể tới trước văn bản); tệp của văn bản chưa có/đã xoá không hiện
  và không tính vào hạn mức văn bản. Bản ghi tệp nhận về phải tự khớp (`AttachmentRecord::check`): tên sạch, không dấu hiệu mật, đuôi thuộc
  7 loại, MIME đúng loại, cỡ trong trần, hai mã băm đúng khuôn - sai ⇒ từ chối cả lô như mọi bảng.
- Bản ghi tệp nhận về mà máy chưa có nội dung ⇒ giao diện hiện "Chưa nhận nội dung - đồng bộ lại với máy có tệp"; mở/lưu bị khoá.

### 2.2. Nội dung tệp qua TsuLink - không tin máy gửi

- Sau phần bảng, mỗi phiên tự lập danh sách tệp còn thiếu (bản ghi sống, chưa có nội dung, BLAKE3 hợp lệ) và xin qua lớp tệp TsuLink,
  lưu `BlobFormat::Sealed` vào thư mục nhận của nút (không có bản rõ trên đĩa). Phiên đứt ⇒ lần sau nối tiếp khối dở.
- Phục vụ máy kia: `FileProvider` chỉ trả tệp khi BLAKE3 thuộc một bản ghi tệp sống có nội dung; app dựng bản mã `Sealed` từ BLOB (trong
  bộ nhớ, tối đa 30 MiB một tệp) vào thư mục phục vụ tạm, xoá khi phiên kết thúc.
- Nhận xong một tệp: giải mã từng khối trong bộ nhớ, đòi **khớp cả BLAKE3, SHA-256, cỡ** với bản ghi, rồi chạy lại **đúng bộ kiểm ADR-0017**
  (`validate`: tên, loại theo nội dung, trần loại, nội dung chủ động, dấu hiệu mật) và trần 2 GiB mỗi kho (trần 20 tệp / 100 MiB mỗi văn bản
  chỉ áp khi THÊM ở máy này - hai máy cùng thêm có thể vượt, từ chối nội dung khi đó chỉ tạo bản ghi không bao giờ nhận được). Trượt ⇒ không ghi
  nội dung, xoá bản mã nhận về, đếm vào báo cáo phiên (`dinh_kem_tu_choi`). Đạt ⇒ ghi BLOB trong một giao dịch, xoá bản mã.
- Quyền ghi của máy kia (ADR-0008, chỉ đọc) áp cho bản ghi tệp như mọi bảng; nội dung chỉ được xin cho bản ghi đã gộp.
- **Phụ thuộc** (21/12/2026): `Node` của tsulink `v0.13.1` chỉ nhập/xuất tệp qua tệp RÕ trên đĩa (`file_import(&Path)`, `file_export(…,
  &Path)`), `BlobKey` không công khai ⇒ phần truyền nội dung chờ tsulink thêm `file_import_bytes` / `file_read` / `file_remove` (phiếu
  `XD-0087` ở repo tsulink). Trong lúc chờ: bản ghi tệp đã đồng bộ, nội dung đi qua sao lưu/khôi phục; máy nhận thấy "Chưa nhận nội dung".
  KHÔNG dùng đường tắt ghi tệp rõ tạm (hạ tư thế bảo mật, trái ADR-0016).

### 2.3. `.tsubak` lược đồ 8 mang nội dung tệp, đọc/ghi theo luồng

- Bản sao lưu thêm `data/attachments.json` (bản ghi tệp, tự có vì `Entity::ALL`) và `dinh-kem/<sha256>` cho mỗi tệp có nội dung. Ghi bằng
  `tsubak::write_file_from`: mỗi tệp là một `Input` đọc BLOB từ kho (hai lượt, đúng hợp đồng của thư viện). Đọc bằng `read_file_into` với
  `Sink` của app, HAI lượt: lượt 1 kiểm toàn tệp (mã hoá xác thực + SHA-256 từng mục) và chỉ giữ bản ghi; đạt mới gộp mọi bản ghi trong MỘT
  giao dịch (như trước). Lượt 2 nhận nội dung, mỗi tệp tối đa 30 MiB trong bộ nhớ, qua `receive_attachment_content`, mỗi tệp một giao dịch -
  đứt giữa chừng thì khôi phục lại cùng tệp sẽ nhận tiếp (lặp lại vô hại). Không gộp cả hai vào một giao dịch vì nội dung tới 2 GiB.
- API FFI đổi từ "mảng byte" sang **đường dẫn tệp**: Dart không còn nạp `.tsubak` vào bộ nhớ. Trần khôi phục nâng từ 256 MiB lên trần của
  `tsubak` (2 GiB bản rõ; app nhận tệp tới 3 GiB để chừa phần mã hoá + tiêu đề zip); app kiểm cỡ tệp trước khi mở như cũ. Xuất: lõi ghi vào
  `<tạm>/tmylink-sao-luu/` rồi chép theo luồng tới nơi người dùng chọn, xoá bản tạm ở mọi nhánh. Lõi giữ khoá kho trong lúc ghi/khôi phục (màn
  khác chờ) - chấp nhận vì là thao tác người dùng chủ động, có vòng chờ.
- Bản lược đồ 4-7 vẫn khôi phục được (không có `dinh-kem/`, không có `attachments.json` ⇒ coi như không có tệp).
- Tệp mồ côi trong `dinh-kem/` (không có bản ghi sống) hoặc bản ghi sống không có nội dung ⇒ bỏ qua tệp đó, ghi vào báo cáo (không làm
  trượt cả bản sao lưu - bản sao lưu cũ vẫn có giá trị).

### 2.4. Android: kênh tệp theo luồng

- Một kênh nền tảng riêng (`tmylink/tep`) cho ba việc: chọn tệp đính kèm, chọn `.tsubak` để khôi phục, lưu `.tsubak`. Chọn tệp ⇒ đọc cỡ
  bằng `OpenableColumns.SIZE` TRƯỚC khi đọc nội dung, vượt trần ⇒ từ chối không đọc; đạt ⇒ chép theo luồng vào `cache/tmylink-nhan/` (xoá
  khi dùng xong, khi mở app, khi khoá app) và trả đường dẫn. Lưu ⇒ Rust ghi `.tsubak` vào bộ nhớ đệm của app rồi kênh chép theo luồng ra
  URI người dùng chọn, xoá bản đệm. Thay `file_selector` cho các việc này trên Android; Windows giữ hộp thoại hiện có (đã trả đường dẫn).
- Hai thư mục tạm chỉ dọn khi mở app (và khi dùng xong), KHÔNG dọn khi khoá app: hộp chọn nơi lưu của hệ thống đưa app xuống nền (có thể
  khoá) giữa lúc bản tạm đang chờ chép. Tên bản chép là chuỗi ngẫu nhiên + đuôi (tên hiển thị của nhà cung cấp không làm đường dẫn).

## 3. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Nội dung tệp nằm trong bản ghi đồng bộ (base64 trong JSON) | Lô bản ghi trần 1 MiB (`MAX_ROWS_FRAME`); không nối lại được; phình nhật ký. |
| Chép tệp rõ ra đĩa để dùng `Node::file_import`/`file_export` | Bản rõ trên đĩa ngoài khoá app (ADR-0016 mục 2.2 đã loại). |
| Giữ API `.tsubak` dạng mảng byte, nâng trần | Kho 2 GiB không nạp được vào bộ nhớ Dart trên điện thoại. |
| Kéo tệp khi người dùng bấm mở | Mất mạng/khác mạng lúc cần là không mở được - đúng tình huống DK1 muốn tránh. |

## 4. Hệ quả

- `SCHEMA_VERSION = 8`; `.tsubak` nhận 4-8; bắt tay TsuLink v7 ↔ v8 từ chối (chưa phát hành v5-v7 nên không ảnh hưởng người dùng).
- Lưu tạm gấp đôi trong lúc đồng bộ (bản mã nhận/phục vụ + BLOB), tối đa cỡ các tệp đang truyền; dọn khi phiên kết thúc và khi mở app.
- Cài đặt hiện dung lượng tệp đính kèm; bảng văn bản có biểu tượng kẹp giấy; bỏ câu "Tệp đính kèm chỉ lưu trên máy này".
- THREAT_MODEL T37 bổ sung đường vào "nhận tệp qua TsuLink / khôi phục"; ADR-0017 bảng mục 2.2 sửa dòng "Khôi phục sao lưu" (2 GiB, theo
  luồng) và thêm dòng "Tệp đính kèm nhận từ máy khác".
