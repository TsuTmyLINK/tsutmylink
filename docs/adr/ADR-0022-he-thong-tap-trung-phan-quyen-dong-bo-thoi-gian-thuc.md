# ADR-0022 - Hệ thống tập trung: tài khoản phân quyền, đồng bộ thời gian thực, đôn đốc

- **Trạng thái**: Chấp nhận phía repo - chủ dự án yêu cầu và ủy quyền agent chọn phương án 21/12/2026 (phiên `agent-tsutmylink`).
  **Cổng ngoài**: cần bộ quy ước sửa ADR-0008 + ADR-0037 mục 2 điểm 2 (phiếu `XD` mục 3). Trước khi bộ quy ước chấp nhận: chỉ tài liệu,
  đặc tả, mã máy chủ + app trên staging; KHÔNG phát hành bản app có đăng nhập, KHÔNG đưa dữ liệu thật lên máy chủ.
  **23/12/2026: bộ quy ước đã ban hành ADR-0044** (ngoại lệ hệ thống làm việc nhóm của tổ chức, `v13.123.0`, trả lời phiếu `XD-0088`):
  máy chủ API khai ở khối `org_workspace` của `network-egress.json`; đối chiếu W1-W8 ở mục 2.11. Phát hành bản có đăng nhập và dữ liệu thật
  vẫn chờ ADR-0044 mục 2.3 (nơi lưu dữ liệu, hợp đồng xử lý dữ liệu, hồ sơ đánh giá tác động - việc 👤).
- **Nguồn yêu cầu** (chủ dự án 21/12/2026, tóm tắt): dùng và đồng bộ dữ liệu theo thời gian thực để mọi tài khoản thấy thông tin thống nhất,
  chính xác theo phân quyền; tài khoản lãnh đạo theo dõi toàn bộ nội dung, tiến độ, trễ hạn và đôn đốc, nhắc việc đến hạn; tài khoản công chức
  chỉ thấy văn bản và thông tin của mình, không vượt thẩm quyền; có trang tải và cài APK Android để đăng nhập và đồng bộ; agent tự chọn phương
  án, kể cả cách đôn đốc. Yêu cầu bỏ chặn văn bản mật: **không làm** (mục 2.7).
- **Thay thế**: ADR-0008 của repo (đồng bộ TsuLink) và ADR-0009 (màn ghép đôi QR) cho dữ liệu công việc; ADR-0019 mục 2.5 và mục 2.6 điểm
  2-3; ADR-0021 (nhánh DK2, chưa gộp) phần truyền tệp qua TsuLink. **Giữ nguyên**: ADR-0002 (không lưu mật khẩu hệ thống ngoài), ADR-0005 + ADR-0019/0037 (Danh bạ
  hệ thống ký Ed25519), ADR-0006 (khoá app - nay bắt buộc khi có tài khoản), ADR-0007 (giám sát E5 trên máy), ADR-0016/0017 (tệp, độ khẩn),
  ADR-0020 (trang quản trị sau Cloudflare Access).
- **Liên quan**: THREAT_MODEL T52-T61 (mới), bộ quy ước ADR-0008, ADR-0037, `SECURITY_BASELINE.md` 12.4, `LEGAL_COMPLIANCE.md`.

## 1. Bối cảnh

Đến 21/12/2026 sổ văn bản, nhắc việc, tệp đính kèm chỉ nằm trên từng máy; đồng bộ là TsuLink qua mạng nội bộ giữa máy của CÙNG một cán bộ
(E4). Mô hình này không làm được điều chủ dự án cần:

- Lãnh đạo không thấy được việc của người khác, nên không theo dõi được trễ hạn toàn đơn vị.
- Không có danh tính, nên không phân quyền được: ai có máy là thấy hết dữ liệu trên máy đó.
- Đôn đốc phải đến được máy của NGƯỜI KHÁC ngay khi bấm. Điều này cần một nơi giữ việc giao và biết ai đang ở đâu.
- TsuLink chỉ chạy khi hai máy cùng mạng và cùng mở app. Không có "thời gian thực".

Bộ quy ước (ADR-0008, ADR-0037 mục 2 điểm 2) cấm tài khoản người dùng app và máy chủ giữ dữ liệu riêng của người dùng. ADR-0037 ghi rõ đổi
điều này là quyết định của chủ dự án và phải sửa ADR-0037 trước. Chủ dự án đã quyết; repo xin sửa bằng phiếu (mục 3), không tự xếp mình vào.

## 2. Quyết định

### 2.1. Dữ liệu nào lên máy chủ

| Lên máy chủ (dữ liệu của ĐƠN VỊ) | Ở lại trên máy |
| --- | --- |
| Cơ cấu đơn vị, bộ phận; tài khoản (họ tên, chức vụ, bộ phận, vai trò), thiết bị đã kích hoạt | Danh bạ cá nhân, ghim, cài đặt giao diện |
| Sổ văn bản đến/đi, giao việc (chủ trì, phối hợp, hạn), tiến độ, kết quả, ghi chú công việc | Kết quả giám sát truy cập (E5, ADR-0007) |
| Tệp đính kèm của văn bản | Ghi chú cá nhân không gắn văn bản |
| Nhắc việc, đôn đốc, biên nhận đã nhận/đã xem | Bản đệm mã hoá của dữ liệu đơn vị (mục 2.5) |
| Nhật ký kiểm toán | Khoá thiết bị (không bao giờ rời máy) |

Không thu: số điện thoại, CCCD, ngày sinh, địa chỉ, ảnh, vị trí, danh bạ điện thoại, định danh quảng cáo. Không lưu mật khẩu hệ thống ngoài
(Q3 giữ nguyên). Danh bạ hệ thống vẫn là bản phát ký Ed25519, tải không định danh (ADR-0037 mục 2.1 không đổi).

**Chế độ "Trên máy"** giữ cho người chưa được đơn vị cấp tài khoản (sản phẩm miễn phí, mọi xã dùng được): sổ văn bản trên máy như hiện nay,
KHÔNG còn đồng bộ thiết bị. Kích hoạt tài khoản đơn vị ⇒ chế độ "Đơn vị" là chế độ chính; bước "Đưa dữ liệu lên đơn vị" (TT7) cho người
dùng chọn văn bản nào chuyển, máy chủ kiểm quyền từng văn bản như lệnh tạo thường.

### 2.2. Kiến trúc máy chủ

- **Worker API riêng** `tsutmylink-api` (TypeScript `strict`, Cloudflare Workers) tại `api-tmylink.tsumind.com`, tách khỏi Worker quản trị
  (`tsutmylink-quantri`, sau Access) và máy phát danh bạ. App chỉ biết miền API và miền phát danh bạ.
- **Mỗi đơn vị một Durable Object** (lưu trữ SQLite) là: ranh giới cách ly dữ liệu giữa các đơn vị; người ghi duy nhất (mọi lệnh của đơn vị
  đi qua một luồng ⇒ không tranh chấp ghi, giao dịch thật); nơi kiểm quyền; nơi giữ kết nối WebSocket (API Hibernation) để đẩy thay đổi;
  nơi đặt lịch nhắc (Alarm). Không có truy vấn nào chạy chéo hai đơn vị.
- **D1** chỉ giữ bảng định tuyến nhỏ (mã thiết bị ⇒ mã đơn vị, trạng thái thu hồi) và danh mục đơn vị cho trang quản trị. Dữ liệu văn bản
  không nằm ở D1.
- **R2** `tsutmylink-tep` giữ tệp đính kèm, **mã hoá lớp ứng dụng** AES-256-GCM, khoá dữ liệu riêng mỗi đơn vị (DEK) bọc bằng khoá chủ (KEK) là
  bí mật Worker. Xoay KEK = bọc lại DEK, không mã hoá lại tệp. Lộ một bucket R2 không lộ nội dung tệp.
- **Vị trí**: `locationHint: "apac"` khi tạo DO của đơn vị. Cloudflare không có vùng lưu trữ đặt tại Việt Nam (xem mục 2.9).
- **Dời được**: giao thức (mục 2.5) và lược đồ được đặc tả trong `docs/api/` (OpenAPI + đặc tả đồng bộ có phiên bản), app không phụ thuộc
  API riêng của Durable Objects ⇒ có thể chuyển máy chủ sang hạ tầng đặt tại Việt Nam mà không đổi app.
- Giới hạn tần suất theo thiết bị, tài khoản và đơn vị; trần kích thước mọi thân yêu cầu; mặc định từ chối; CORS đóng (app không phải trình
  duyệt); không HTML; tiêu đề bảo mật chuẩn.

### 2.3. Tài khoản, thiết bị, đăng nhập

- **Không tự đăng ký.** Quản trị đơn vị tạo tài khoản trên trang quản trị (sau Access, ADR-0020): họ tên, chức vụ, bộ phận, vai trò.
- **Kích hoạt thiết bị** thay mật khẩu: quản trị cấp mã kích hoạt một lần (QR + 12 ký tự, hạn 24 giờ, máy chủ chỉ lưu băm, giới hạn số lần
  thử). App tạo **cặp khoá thiết bị** trong kho khoá phần cứng, không xuất được (Android Keystore - StrongBox khi có, TEE khi không; Windows
  CNG với TPM, dự phòng DPAPI) và gửi khoá công khai kèm mã. Tối đa 3 thiết bị mỗi tài khoản. Liên kết QR là
  `https://tmylink.tsumind.com/kich-hoat#<mã>`: mã nằm sau `#` nên không bao giờ tới máy chủ website.
- **Đăng nhập** = ký thách thức của máy chủ bằng khoá thiết bị ⇒ phiên ngắn 10 phút (token ngẫu nhiên, máy chủ giữ băm, ràng buộc thiết bị).
  Hết hạn ⇒ ký lại, không có token làm mới sống lâu. WebSocket xác thực bằng thông điệp đầu tiên, không đặt token trong URL.
- **Hai yếu tố, chống lừa đảo**: khoá thiết bị (cái có) + khoá app PIN hoặc sinh trắc (ADR-0006, cái biết hoặc cái là) BẮT BUỘC ở chế độ
  Đơn vị. Android đặt khoá thiết bị cần xác thực người dùng trong khung thời gian ngắn. Không có mật khẩu để lộ, không có mã OTP để bị lừa đọc.
- **Thu hồi tức thì**: quản trị khoá tài khoản hoặc thu hồi một thiết bị ⇒ DO đóng các WebSocket của thiết bị đó, từ chối mọi phiên; lần kết
  nối kế máy chủ trả lệnh xoá bản đệm, app xoá kho đệm (cố gắng tối đa; máy không bao giờ kết nối lại thì bản đệm vẫn được SQLCipher + khoá
  app bảo vệ). Mất máy ⇒ thu hồi + cấp mã kích hoạt mới.

### 2.4. Vai trò và ma trận quyền

Phạm vi: **Đơn vị** ⇒ **Bộ phận**. Một tài khoản có một vai trò chính và có thể được gán phụ trách nhiều bộ phận (lãnh đạo phụ trách lĩnh vực).

| Vai trò | Thấy | Làm được |
| --- | --- | --- |
| Quản trị đơn vị | Tài khoản, thiết bị, cơ cấu, cấu hình nhắc, nhật ký kiểm toán. **Không** thấy nội dung văn bản nếu không có thêm vai trò khác | Tạo/khoá tài khoản, cấp mã kích hoạt, thu hồi thiết bị, gán vai trò thấp hơn mình |
| Lãnh đạo | Toàn bộ văn bản của đơn vị (Chủ tịch) hoặc của các bộ phận được phân công (lãnh đạo phụ trách), bảng trễ hạn | Giao việc, đổi người xử lý và hạn, duyệt gia hạn, đôn đốc, đánh dấu hoàn thành, xem biên nhận |
| Trưởng bộ phận | Văn bản giao cho bộ phận mình | Phân công trong bộ phận, đôn đốc trong bộ phận, đề nghị gia hạn |
| Văn thư | Sổ đăng ký đến/đi của đơn vị và tệp kèm | Nhập văn bản đến/đi, cấp số đến, trình, phân phối theo ý kiến lãnh đạo |
| Công chức | CHỈ văn bản mình chủ trì, phối hợp hoặc được chia sẻ đích danh | Cập nhật tiến độ, kết quả, tệp kết quả, ghi chú; đề nghị gia hạn; xác nhận đã xem đôn đốc. Không đổi hạn, không đổi người xử lý |

Luật thi hành (`MUST`):

1. Quyền tính **ở máy chủ** cho TỪNG bản ghi và TỪNG trường, đọc từ dữ liệu của DO, mặc định từ chối. App chỉ ẩn nút cho dễ dùng; nó không
   quyết định gì.
2. Đọc được lọc tại nguồn: máy chủ chỉ gửi bản ghi (và trường) người hỏi được thấy. Không tải về rồi lọc ở app.
3. Không ai cấp vai trò ngang hoặc cao hơn mình, không tự đổi vai trò của mình (như ADR-0019 mục 2.3).
4. Mất quyền với một văn bản (bị gỡ khỏi việc, đổi bộ phận) ⇒ máy chủ gửi sự kiện **thu hồi** cho thiết bị của người đó, app xoá văn bản và
   tệp khỏi bản đệm.
5. Test sinh tự động cho mọi tổ hợp vai trò × hành động × phạm vi (cùng bộ phận, khác bộ phận, khác đơn vị, không liên quan): mỗi ô sai
   quyền phải ra `403` và không lộ bản ghi có tồn tại hay không.

### 2.5. Đồng bộ thời gian thực

- **Nguồn sự thật là DO của đơn vị.** Mỗi thay đổi nhận một số thứ tự `seq` tăng dần của đơn vị; thiết bị giữ con trỏ `seq` cuối đã nhận.
- **Ghi = lệnh nghiệp vụ**, không phải dòng dữ liệu thô: `tao_van_ban`, `giao_viec`, `cap_nhat_tien_do`, `de_nghi_gia_han`, `duyet_gia_han`,
  `don_doc`, `xac_nhan_da_xem`, `hoan_thanh`... Mỗi lệnh có `idempotency_key` (UUIDv7 do app tạo) và `base_version` của bản ghi. Máy chủ kiểm
  quyền + ràng buộc, áp trong một giao dịch, tăng `version` bản ghi. Gửi lại cùng khoá ⇒ trả kết quả cũ, không áp hai lần.
- **Xung đột**: hai người sửa KHÁC trường của cùng bản ghi ⇒ máy chủ trộn theo trường. Cùng trường với `base_version` cũ ⇒ từ chối
  `409`, app hiện giá trị mới nhất và cho người dùng sửa lại. Bỏ LWW theo đồng hồ máy (HLC) cho dữ liệu đơn vị: đồng hồ máy sai không còn
  quyết định ai thắng.
- **Đẩy**: sau mỗi lệnh, DO gửi sự kiện qua WebSocket tới mọi phiên CÓ QUYỀN thấy bản ghi (chiếu theo quyền từng phiên). Mục tiêu độ trễ
  từ lúc lệnh được chấp nhận tới lúc máy khác hiển thị: p95 < 1 giây khi cả hai đang trực tuyến.
- **Kéo bù**: mở app, có mạng lại, hoặc mất sự kiện ⇒ `GET /v1/thay-doi?tu=<seq>` trả các thay đổi đã lọc quyền theo trang. Con trỏ quá cũ
  (đã nén nhật ký) ⇒ máy chủ yêu cầu tải lại ảnh chụp theo quyền.
- **Ngoại tuyến**: app đọc bản đệm (kho SQLCipher của lõi Rust hiện có); lệnh vào hàng đợi bền và gửi lại theo thứ tự khi có mạng. Giao diện
  ghi rõ "Chưa gửi" cho thao tác đang chờ và trạng thái kết nối.
- **Lõi giao thức phía app viết bằng Rust** (crate mới `tmylink-sync`: mã hoá/giải mã thông điệp có phiên bản `v`, hàng đợi lệnh, áp thay
  đổi vào bản đệm, xử lý thu hồi); bộ đọc thông điệp máy chủ có fuzz. Thông điệp JSON có trần kích thước và lược đồ chặt.
- Điểm cuối (đặc tả đầy đủ ở TT1): `POST /v1/thiet-bi/kich-hoat`, `POST /v1/phien`, `POST /v1/lenh`, `GET /v1/thay-doi`, `GET /v1/ws`,
  `PUT|GET /v1/tep/{id}`.

### 2.6. Đôn đốc và nhắc việc (agent chọn theo ủy quyền)

- **Máy chủ là nơi tính hạn duy nhất.** Mỗi đơn vị có lịch nhắc chạy bằng Alarm của DO, theo giờ Việt Nam, với mốc cấu hình được của đơn vị.
  Mặc định: trước hạn 3 ngày và 1 ngày; đúng ngày hạn lúc 07:30; quá hạn nhắc lúc 07:30 mỗi ngày làm việc. Mỗi lần nhắc là một bản ghi
  `nhac` có người nhận: người chủ trì (mọi mốc), người phối hợp (ngày hạn), trưởng bộ phận (khi quá hạn), lãnh đạo (một bảng tổng hợp quá
  hạn mỗi sáng, không phải từng thông báo).
- **Đôn đốc thủ công**: lãnh đạo hoặc trưởng bộ phận bấm "Đôn đốc" trên một văn bản hay trên nhiều văn bản trễ hạn, kèm lời nhắn ngắn tuỳ
  chọn ⇒ bản ghi `don_doc` + thông báo tới người xử lý. Người nhận có nút "Đã xem" và phản hồi ngắn. Người đôn đốc thấy trạng thái từng người:
  đã gửi ⇒ đã tới máy ⇒ đã xem ⇒ đã phản hồi. Giới hạn: 1 lần đôn đốc mỗi văn bản mỗi người trong 1 giờ.
- **Kênh giao**:
  1. App đang mở (mọi nền tảng): qua WebSocket, tức thì.
  2. Android khi app đóng: tin nhắn dữ liệu FCM ưu tiên cao **chỉ chứa mã đánh thức** (không tiêu đề, số, trích yếu, tên người). App thức
     dậy, xác thực, kéo nội dung qua kênh của mình rồi hiện thông báo cục bộ; nội dung ẩn trên màn hình khoá. Máy không có dịch vụ Google ⇒
     WorkManager kéo bù mỗi 15 phút.
  3. Windows: app chạy nền ở khay hệ thống (tuỳ chọn khởi động cùng Windows, bật mặc định ở chế độ Đơn vị) giữ WebSocket.
  4. Dự phòng ngoại tuyến: lịch nhắc cục bộ hiện có dựng lại từ bản đệm, khử trùng lặp theo mã nhắc của máy chủ.
- **Bảo đảm giao**: nhắc và đôn đốc là bản ghi bền. Thiết bị báo "đã tới" khi nhận ⇒ không gửi lặp. Sau 2 giờ chưa tới thiết bị nào ⇒ bảng
  của người đôn đốc hiện "Chưa nhận" để liên hệ cách khác.
- Không gửi qua SMS, email, Zalo: thêm bên thứ ba giữ nội dung công việc. Muốn thêm phải có ADR riêng.

### 2.7. Văn bản mật: giữ chặn

Luật Bảo vệ bí mật nhà nước 2018 (Điều 5) cấm soạn thảo, lưu giữ tài liệu chứa bí mật nhà nước trên thiết bị kết nối Internet, và cấm
truyền đưa bí mật nhà nước qua phương tiện viễn thông trái quy định về cơ yếu. Hệ thống tập trung qua Internet thuộc đúng các trường hợp này,
nên **không nhận văn bản mật, tối mật, tuyệt mật**, kể cả khi người dùng muốn:

- Giữ hộp cảnh báo, băng cảnh báo, bộ lọc dấu hiệu độ mật ở trường và tên tệp (T12, T37). **Máy chủ kiểm lại** cùng bộ quy tắc; app không
  phải lớp duy nhất.
- Độ khẩn Thường / Khẩn / Hoả tốc dùng đầy đủ.
- Theo dõi văn bản mật nằm ngoài phạm vi. Mở lại chỉ khi đơn vị có văn bản xác nhận của người phụ trách bảo vệ bí mật nhà nước về một hình
  thức hợp pháp (vd. chỉ dòng tối thiểu: số ký hiệu, hạn, người xử lý, không trích yếu, không tệp) + ADR mới + chủ dự án duyệt.

### 2.8. Tệp đính kèm trên máy chủ

- Tải lên qua Worker theo luồng (không cấp URL ký công khai cho tải lên); **bộ kiểm ADR-0017 chạy ở máy chủ** bằng CHÍNH mã Rust
  `attachment::validate` dựng sang WebAssembly, nên app và máy chủ kiểm giống hệt nhau. Trượt ⇒ không ghi.
- Trần giữ ADR-0017 (7 loại, trần theo loại, 20 tệp / 100 MiB mỗi văn bản); thêm trần mỗi đơn vị (mặc định 5 GiB, quản trị xem được mức dùng).
- Tải xuống: kiểm quyền mỗi lần, giải mã và truyền theo luồng qua Worker; app giữ bản đệm tệp đã mở trong kho mã hoá, mở bằng bản tạm như
  ADR-0016. Kênh Android chọn tệp theo luồng (`FileBridge.kt`, đọc cỡ trước khi đọc nội dung) chuyển từ nhánh DK2 sang TT6.

### 2.9. Dữ liệu cá nhân, pháp lý, vận hành

- **Vai trò pháp lý**: đơn vị sử dụng là bên kiểm soát dữ liệu; TsuMIND vận hành máy chủ là bên xử lý. Trước khi đưa dữ liệu thật lên: thoả
  thuận xử lý dữ liệu mẫu, hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (Luật 91/2025, Nghị định 356/2025), cập nhật `/privacy`, `PRIVACY.md`, khai An toàn
  dữ liệu trên Play.
- **Cấp độ an toàn hệ thống thông tin**: đơn vị lập hồ sơ đề xuất cấp độ (Nghị định 331/2026, thay cách xác định của Nghị định 85/2016); repo cung cấp tài liệu kỹ thuật (kiến trúc, mô
  hình đe doạ, biện pháp). Đề xuất: cấp độ 2.
- **Nơi lưu dữ liệu**: dữ liệu nằm trên hạ tầng Cloudflare ngoài Việt Nam. Trước khi ra mắt phải xác minh quy định áp cho đơn vị (quy định
  về lưu trữ dữ liệu trong nước, tiêu chí dịch vụ điện toán đám mây cho cơ quan nhà nước). Nếu bắt buộc lưu trong nước ⇒ dời máy chủ theo mục
  2.2 "Dời được" trước khi ra mắt. Đây là việc 👤. Tra 25/12/2026: Luật An ninh mạng 116/2025 Điều 25 khoản 3 buộc *doanh nghiệp* cung cấp dịch vụ
  trên mạng lưu dữ liệu người dùng tại Việt Nam; bốn cách vận hành và câu hỏi cần gửi ở `docs/phap-ly/CAN-CU-DON-VI.md`.
- **Nhật ký kiểm toán**: mọi lệnh ghi, mọi lần tải tệp, đăng nhập, kích hoạt, thu hồi, đôn đốc. Chỉ thêm, không sửa; giữ 12 tháng (như QT5);
  lãnh đạo và quản trị đơn vị xem được phần của đơn vị mình.
- **Sao lưu máy chủ**: mỗi ngày xuất dữ liệu từng DO, mã hoá `age` bằng khoá công khai (khoá riêng không nằm trên máy chủ) lên bucket R2
  riêng; diễn tập khôi phục trước khi ra mắt (như QT5). Người dùng không còn tự xuất `.tsubak` dữ liệu đơn vị (đó là đường mang dữ liệu ra
  ngoài); `.tsubak` chỉ còn cho dữ liệu ở chế độ Trên máy.
- **Chi phí**: Durable Objects lưu trữ SQLite, R2, D1 nằm trong hạn mức miễn phí ở quy mô một vài xã. Không dùng gói trả phí: chạm trần thì
  việc chờ sang ngày sau (chủ dự án chốt 25/12/2026, ADR-0026); có cảnh báo từ QT5 trước khi chạm trần.

### 2.10. Phân phối app

- Android: APK kênh `github` ở trang `/tai-ve/` (đã có, có vân tay ký) + kênh Play. Thêm trang `/kich-hoat/`: hướng dẫn cài APK, bật cài từ
  nguồn này, mở app, quét QR kích hoạt; App Link `https://tmylink.tsumind.com/kich-hoat` mở thẳng app (khai `assetlinks.json`).
- Windows: bộ cài như cũ; cùng luồng kích hoạt bằng QR (quét bằng điện thoại không cần) hoặc gõ 12 ký tự.
- Linux, macOS, iOS vẫn dừng (ADR-0009 bộ quy ước).

### 2.11. Đối chiếu W1-W8 của ADR-0044 bộ quy ước (23/12/2026, phiếu `XD-0088.tsutmylink`)

Đo trên `main` 23/12/2026. "Còn thiếu" là việc phải xong trước cổng ADR-0044 mục 2.3 điểm 4 (rà độc lập W1-W8, Phase TT8).

| # | Hiện trạng | Còn thiếu |
| --- | --- | --- |
| W1 | Quản trị đơn vị cấp tài khoản (TT2), không tự đăng ký. Bảng `tai_khoan` chỉ có họ tên, chức vụ, bộ phận, vai trò, phạm vi phụ trách | - |
| W2 | Khoá thiết bị ES256 không xuất được: Android Keystore/StrongBox, Windows CNG TPM rồi lùi KSP phần mềm (Windows tự bảo vệ bằng DPAPI) - `crates/tmylink-khoa`. Khoá app bắt buộc. Không mật khẩu, OTP. Phiên 10 phút (`HAN_PHIEN_MS`), gắn thiết bị; thu hồi chặn ngay | - (`khoa_phan_cung` ghi lúc kích hoạt, trang quản trị hiện theo lời khai của máy - TT8) |
| W3 | Quyền tính ở máy chủ cho từng bản ghi + trường, mặc định từ chối, lọc trước khi gửi (`server/src/quyen.ts`); `server/test/ma-tran-quyen.test.ts` sinh MỌI hành động x vai trò x phạm vi từ `docs/api/quyen.json`, chạy cả đầu-cuối | - |
| W4 | Mỗi đơn vị một Durable Object | Mã hoá tệp lớp ứng dụng, khoá riêng từng đơn vị - TT6 |
| W5 | `nhat_ky` chỉ thêm (trigger chặn sửa, giữ 12 tháng, chuỗi băm). Sao lưu hằng ngày mã hoá `age` bằng khoá công khai, khoá riêng không ở máy chủ | Diễn tập khôi phục có biên bản - TT8 |
| W6 | Không telemetry, Analytics, Crashlytics, cấu hình từ xa (cổng egress). Chế độ Trên máy dùng đủ chức năng không cần tài khoản | - |
| W7 | Máy chủ từ chối `nghi_van_ban_mat` (`server/src/van-ban.ts`); app chặn tệp có dấu mật (`tmylink-core`) và hiện lỗi máy chủ; không cấu hình nào mở | - (`unit_sensitive.dart` chặn ngay ở ô nhập - TT8) |
| W8 | Công tắc chế độ + chip trạng thái (TT4 mốc D); dữ liệu Trên máy không tự lên máy chủ | Chọn từng mục để đưa lên - TT7 (chuyển dữ liệu cũ) |

Bản dựng phát hành không gọi máy chủ thử: máy chủ thử chỉ tới được qua `UnitEnv.staging`, chỉ sinh khi dựng với `TMY_UNIT=staging`;
test `apps/tmylink/test/unit_activation_test.dart` kiểm kịch bản dựng phát hành không truyền cờ này (kể cả `--dart-define-from-file`) và
`lib/src` (trừ mã sinh từ FFI) không nhắc máy chủ thử. Tên máy chủ thử vẫn có trong `crates/tmylink-sync/src/mang.rs` và mã sinh FFI, nhưng chỉ
chọn được qua `unitBuildEnv`.

## 3. Ngoại lệ cần ở bộ quy ước (phiếu `XD` gửi `tsumind-standards`) - ✅ đã ban hành ở ADR-0044 bộ quy ước (23/12/2026)

Sửa ADR-0037 mục 2 điểm 2 và thêm dòng ngoại lệ ADR-0008 cho tsutmylink, gồm:

1. Tài khoản người dùng app, do đơn vị cấp (không tự đăng ký), đăng nhập bằng khoá thiết bị + khoá app.
2. Máy chủ giữ dữ liệu công việc của đơn vị (mục 2.1) với các điều kiện mục 2.2-2.9.
3. FCM là đường mạng của bên thứ ba, chỉ mang mã đánh thức (mục 2.6), chỉ ở chế độ Đơn vị.
4. Khai `network-egress.json`: miền API, FCM; cổng `check-network-egress.sh` nhận loại ngoại lệ mới.

Cho tới khi phiếu được chấp nhận: làm TT0-TT6 trên staging với dữ liệu giả; không phát hành bản app có đăng nhập.

## 4. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Giữ TsuLink qua mạng nội bộ | Không thời gian thực, không phân quyền tập trung, không đôn đốc sang máy người khác |
| Đồng bộ ngang hàng / CRDT / LWW theo đồng hồ máy | Máy chủ không kiểm được quyền từng thao tác; xung đột khó hiểu với người dùng; đồng hồ sai quyết định kết quả |
| Firebase Firestore / Supabase giữ dữ liệu | Thêm bên thứ ba giữ toàn bộ dữ liệu; quyền viết bằng luật phía CSDL dễ sai; ngoài nền Cloudflare đã vận hành (QT1-QT5) |
| D1 cho dữ liệu văn bản | Không đẩy thời gian thực; mọi đơn vị chung một CSDL (cách ly yếu hơn mỗi đơn vị một DO) |
| Mã hoá đầu cuối, máy chủ không đọc được | Máy chủ phải đọc hạn, người xử lý, bộ phận để kiểm quyền và tính nhắc; quản lý khoá nhóm khi đổi người phức tạp. Bù bằng mã hoá tệp lớp ứng dụng, cách ly DO, kiểm toán |
| Mật khẩu + OTP | Lộ và bị lừa được; phải làm luồng quên mật khẩu |
| Đăng nhập SSO tỉnh / VNeID | Phụ thuộc hệ thống ngoài, trái Q4 (độc lập hệ thống UBND) |
| Đôn đốc qua SMS / email / Zalo | Bên thứ ba giữ nội dung công việc; chi phí |
| Bỏ chặn văn bản mật | Trái Luật Bảo vệ bí mật nhà nước 2018 (mục 2.7) |

## 5. Hệ quả

- App cần mạng cho chế độ Đơn vị (vẫn đọc và xếp hàng thao tác khi mất mạng). Thêm vận hành máy chủ: giám sát, sao lưu, sự cố (dựa sổ tay QT5).
- `/privacy`, An toàn dữ liệu, `THREAT_MODEL.md`, `network-egress.json`, website (trang Tải về, Kích hoạt, giới thiệu) phải viết lại trước bản
  phát hành có đăng nhập.
- Phase P7 (TsuLink), DK2 (phần truyền tệp), QT6 được thay bằng nhóm Phase TT trong `docs/PLAN.md`. Phiếu tsulink `XD-0087` không còn cần cho
  tsutmylink (báo lại repo tsulink).
- Thi hành: Phase **TT0 ⇒ TT8** trong `docs/PLAN.md`.
