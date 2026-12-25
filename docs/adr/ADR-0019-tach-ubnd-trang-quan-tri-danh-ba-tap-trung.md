# ADR-0019 - Tách hoàn toàn khỏi hệ thống UBND; trang quản trị riêng + Danh bạ hệ thống quản lý tập trung

- **Trạng thái**: Chủ dự án chốt hướng 16/12/2026. Phần **tách khỏi UBND** (mục 2.1) có hiệu lực ngay. Phần **máy chủ, trang quản trị,
  danh bạ tải qua mạng** (mục 2.2-2.6) đã có ngoại lệ ở bộ quy ước: **ADR-0037** (chủ dự án duyệt 16/12/2026, phiếu `XD-0075`, bộ quy ước
  `v13.101.0`; sửa ADR này cho khớp theo phiếu `HD-0226`). Mã sản phẩm chỉ viết sau khi qua các điều kiện còn lại của Phase QT0 (mục 2.7).
- **Nguồn yêu cầu**: chủ dự án 16/12/2026: tsutmylink tách biệt hoàn toàn khỏi dự án UBND; có website quản trị chuyên nghiệp để quản lý,
  giám sát, tạo/sửa/xoá tài khoản (mật khẩu, thông tin đăng nhập) và dữ liệu của hệ thống tsutmylink, bảo mật ngang mức dự án `ubnd`; "Danh bạ
  hệ thống" không cần nhập gói cấu hình, quản trị viên sửa trên website và mọi người dùng app thấy cùng một danh bạ.
- **Thay thế**: ADR-0015 mục 2.2-2.6 (đăng nhập, phân quyền, đồng bộ với UBND). ADR-0015 mục 2.1 (sổ văn bản theo mẫu, trên thiết bị) giữ nguyên.
- **Liên quan**: ADR-0005 (gói cấu hình), ADR-0007 (giám sát, E5), ADR-0014 (liên kết danh bạ); bộ quy ước ADR-0008 (dữ liệu ở thiết bị),
  **ADR-0037** (ngoại lệ "dữ liệu dùng chung phát từ trang quản trị riêng" - nguồn của mọi yêu cầu `MUST` ở mục 2.2-2.4, 2.8), `CONTROL_PLANE.md`
  mục 3 (bảy lớp khoá), `PRODUCT_POLICY.md` mục 3.9 điểm 5 (kiểm cú pháp liên kết); ADR-0035 (dòng `tsutmylink` hết hiệu lực, ADR-0037 thay).

## 1. Bối cảnh

- Hôm nay danh bạ đến từ tệp `.tmypack` ký số, từng người tự nhập. Sửa một link nghĩa là phát hành gói mới và nhờ mọi người nhập lại; các máy
  lệch nhau mà không ai biết.
- App chưa có dòng mã nào nối với UBND (kiểm 16/12/2026: GV3-GV5 chưa bắt đầu, `network-egress.json` không có miền đơn vị). Việc tách chỉ
  chạm kế hoạch và tài liệu.
- ADR-0008 của bộ quy ước cấm tài khoản và máy chủ dữ liệu trong sản phẩm. Ngoại lệ hiện có (ADR-0035) chỉ cho đăng nhập bằng định danh của
  UBND và nói rõ không tạo tiền lệ cho máy chủ riêng. Hướng mới cần một ngoại lệ mới ghi ở bộ quy ước; repo không tự xếp mình vào. Ngoại lệ
  đó là **ADR-0037** (16/12/2026). Khi ADR này và ADR-0037 lệch nhau, ADR-0037 thắng; sửa ADR này cho khớp.

## 2. Quyết định

### 2.1. Tách khỏi UBND

1. Không dùng `id.xanuicam.vn`, API, tài khoản, RBAC, CSDL, miền hay hạ tầng của `ubnd`. Không chia sẻ mã chạy, khoá, token, CSDL.
2. Huỷ Phase GV3, GV4, GV5 bản cũ. Rút `HD-0216`, `HD-0218` bằng phiếu gửi `ubnd`. THREAT_MODEL T33-T36 hết áp dụng (thay ở QT0).
3. "Giống `ubnd`" là **mức bảo mật tham chiếu** (MFA, phân quyền, kiểm toán, giới hạn tần suất), tự hiện thực trong repo này.

### 2.2. Ba thành phần

| Thành phần | Công nghệ dự kiến | Việc |
| --- | --- | --- |
| Trang quản trị - `quantri-tmylink.tsumind.com` (ADR-0037 mục 4) | TypeScript `strict`, SPA tĩnh, `noindex`, sau Cloudflare Access | Giao diện cho quản trị viên |
| API quản trị - cùng tên miền trên, đường `/api` | Cloudflare Workers + D1, Worker chạy TRƯỚC tệp tĩnh | Tài khoản, phiên, quyền, danh bạ, kiểm toán, ký bản phát |
| Bản phát danh bạ - `danhba-tmylink.tsumind.com` (ADR-0037 mục 4) | Tệp tĩnh công khai: 64 byte chữ ký Ed25519 + phần được ký (nội dung JSON) | Thứ DUY NHẤT app tải về |

Tách "nơi sửa" khỏi "nơi đọc" **cả về tên miền**: app không bao giờ gọi, biết hay liên kết tới trang/API quản trị. API hỏng hay bị chặn thì bản
phát vẫn tải được; máy chủ phát không có đường ghi nào, không bật phân tích lưu lượng, không lưu nhật ký gắn IP với lượt tải; app đông người không
tạo tải lên CSDL. Đổi tên hai máy chủ (vẫn dưới `tsumind.com`) trước khi ra mắt ⇒ phiếu gửi bộ quy ước sửa bảng ADR-0037 mục 4 (bản PATCH)
TRƯỚC khi đổi trong repo. Lựa chọn nền tảng nhắm chi phí 0; QT0 phải đo trước khi chốt (mục 4).

### 2.3. Tài khoản và phân quyền trên trang quản trị

| Vai trò | Được làm |
| --- | --- |
| Chủ hệ thống | Mọi quyền; tạo/khoá/xoá tài khoản, cấp lại passkey, gán vai trò; xoay khoá phát danh bạ |
| Quản trị viên | Quản lý tài khoản cấp dưới; duyệt và phát hành danh bạ; khôi phục phiên bản cũ |
| Biên tập viên | Soạn, sửa nháp danh bạ; không phát hành |
| Giám sát | Chỉ đọc: trạng thái, nhật ký kiểm toán, lịch sử phát hành |

Yêu cầu bảo mật tối thiểu (bảy lớp L1-L7 theo ADR-0037 mục 2.3, tương đương `CONTROL_PLANE.md` mục 3):

- **L1 - Cloudflare Access phủ CẢ tên miền quản trị, kể cả `/api`**: danh sách email cụ thể, phiên Access ≤ 24 giờ. Tắt hoặc chặn mọi đường
  vòng qua Access: `workers.dev`, `*.pages.dev`, URL xem trước (preview). Giám sát dùng Service Token riêng, chỉ được `GET /healthz`.
- **L2 - Worker kiểm JWT của Access** (`aud`, `iss`, chữ ký, hạn) ở MỌI request, kể cả tệp tĩnh (Worker chạy trước tệp tĩnh). Thiếu JWT, JWT
  sai, hoặc không tải được khoá của Access ⇒ từ chối (đóng khi lỗi, không mở). Đệm JWKS tối đa 1 giờ.
- **L3** - **[THAY THẾ từ 17/12/2026 bởi ADR-0020 (ĐÃ CHẤP NHẬN, bộ quy ước ADR-0037 mục 2.3.1 L3-A, phiếu `XD-0077`): Access là lớp xác thực duy nhất, email JWT = danh tính, bỏ passkey/lời mời/phiên riêng; mã đổi ở Phase QT2b. Đoạn dưới giữ làm lịch sử.]** Email trên Access và tài khoản đăng nhập của sản phẩm `MUST` là cùng một người (Worker đối chiếu). **Đăng nhập CHỈ bằng passkey
  (WebAuthn, `userVerification: required`); hệ thống không có mật khẩu, không TOTP, không mã dự phòng dạng chữ** - chốt ở QT0 16/12/2026: Argon2id
  cấu hình OWASP rẻ nhất cần ≥ 82 ms CPU, hạn gói miễn phí 10 ms (`docs/security/qt0-spike.md`); KHÔNG hạ tham số băm (ADR-0037 L3). Passkey có
  xác minh người dùng là hai yếu tố và chống lừa đảo. "Quản lý thông tin đăng nhập" là: thêm, đặt tên, thu hồi passkey; cấp lại; thu hồi phiên.
- Không tự đăng ký: tài khoản do cấp trên tạo, kích hoạt bằng liên kết một lần (dùng một lần, hạn 24 giờ, chỉ lưu băm SHA-256, chỉ dùng được
  khi email Access trùng email được mời). Mỗi tài khoản đăng ký ≥ 2 passkey trên 2 thiết bị trước khi được quyền phát hành. Mất hết passkey ⇒
  cấp trên cấp liên kết mới (thu hồi mọi passkey và phiên cũ); riêng chủ hệ thống ⇒ runbook cửa khẩn cấp. Tài khoản chủ đầu tiên tạo bằng lệnh
  một lần.
- Phiên phía máy chủ, cookie `__Host-` + `HttpOnly` + `Secure` + `SameSite=Strict`, chống CSRF, hết hạn khi nhàn rỗi, xem và thu hồi từng phiên.
- **L4** - Quyền kiểm ở máy chủ cho từng API, đọc từ CSDL, mặc định từ chối; test `403` cho từng cặp vai trò × hành động.
- **L5** - Không dùng chung CSDL, khoá, token, phiên với `console.`, `id.`, UBND hay sản phẩm khác.
- **Phân cấp**: không ai cấp được vai trò ngang hoặc cao hơn vai trò của mình, không tự đổi vai trò của mình, không tác động lên tài khoản ngang
  hoặc cao hơn. Vai trò Chủ hệ thống chỉ cấp bằng seed vào CSDL, không qua giao diện hay API. "Lệnh một lần" tạo chủ đầu tiên là lệnh
  `wrangler d1` ghi băm của một lời mời, KHÔNG phải route HTTP; mỗi lần dùng cửa khẩn cấp ghi một dòng vào chuỗi kiểm toán.
- **L6** - **[THAY THẾ từ 17/12/2026 bởi ADR-0020 mục 2.3 (L6-A): đường nhạy `/nhay/` sau ứng dụng Access thứ hai phiên ≤ 15 phút, Worker đòi `aud` riêng + `iat` ≤ 15 phút, lý do + băm hành động; luật hai người và đóng băng bên dưới GIỮ, người phát hành không còn đòi ≥ 2 passkey. Đoạn dưới giữ làm lịch sử.]** Thao tác nhạy (phát hành, khôi phục phiên bản, đổi vai trò, tạo/cấp lại/khoá/xoá tài khoản, đổi email, thêm/thu hồi passkey, xoay
  khoá) đòi xác thực lại bằng passkey trong vòng 5 phút **và lý do bằng chữ** (ghi vào kiểm toán). Với phát hành, khôi phục, đổi vai trò, cấp
  lại và xoay khoá, thử thách WebAuthn **gắn băm của chính hành động đó** (loại + đối tượng + nội dung), dùng một lần: cookie bị trộm trong
  cửa sổ 5 phút không làm được hành động khác.
- **Luật hai người** (chốt ở QT0):
  - Chế độ hai người là **cờ bền trong CSDL**, tự bật khi lần đầu có hai tài khoản hoạt động mang quyền phát hành. KHÔNG suy ra từ số tài khoản
    hiện tại. Tắt cờ, và mọi thao tác làm giảm số người phát hành (cấp lại passkey, thu hồi passkey làm còn dưới 2, khoá, hạ vai trò, xoá, đổi
    email), đòi một người phát hành khác duyệt và chờ 24 giờ; không còn ai duyệt được ⇒ runbook cửa khẩn cấp. Riêng tự thu hồi phiên thì làm ngay.
  - Khi cờ bật: máy chủ từ chối phát hành nếu người bấm đã sửa bất kỳ mục nào của nháp kể từ bản phát trước; lời duyệt gắn với băm nội dung
    nháp (nháp đổi sau khi xem ⇒ từ chối). **Khôi phục phiên bản cũ cũng cần người thứ hai** và chạy lại bộ kiểm URL hiện hành (tên miền cũ có
    thể đã đổi chủ).
  - **Ứng phó khi một người phát hành bị chiếm**: bất kỳ người phát hành nào cũng bấm được **đóng băng khẩn cấp** ngay, không cần duyệt (vẫn
    đòi passkey): thu hồi mọi phiên và chặn mọi lượt phát hành nội dung mới của tất cả; gỡ đóng băng cần người phát hành khác hoặc runbook cửa
    khẩn cấp. Khôi phục **về đúng bản liền trước** được làm một mình, kể cả khi đang đóng băng, nếu bản đó do người khác duyệt và qua bộ kiểm
    URL hiện hành; khôi phục về bản xa hơn vẫn cần hai người.
    **Bổ sung 17/12/2026 (rà độc lập QT3 PR3b)**: làm một mình chỉ khi bản ĐANG phục vụ là bản phát hành nội dung mới; nếu đang phục vụ là bản
    khôi phục thì luôn cần hai người (nếu không, bản xấu vừa rút trở thành "liền trước" và bị đưa lại). Đánh đổi: kẻ chiếm một tài khoản lùi
    được một bản tốt, đưa lại phải có hai người. Sau khôi phục, người đã sửa các bản bị rút lại tính là "đã sửa nháp". Đề nghị gỡ đóng băng chỉ
    có giá trị cho đúng lần đóng băng nó được lập. Bản bị rút bằng khôi phục tự mang dấu **bản hỏng**; người phát hành khai có/không cho bản đang
    phục vụ ở mỗi lượt phát, hoặc đánh dấu sau (một người làm được, không bỏ dấu được). Khôi phục về bản hỏng luôn cần hai người. Không cấm
    "người viết tự khôi phục": hệ có một người viết và một người duyệt sẽ mất đường rút khẩn cấp. Rủi ro còn lại: bản xấu được thay mà không ai
    đánh dấu thì một tài khoản bị chiếm vẫn đưa lại được; ngược lại, một tài khoản bị chiếm đánh dấu hỏng bản TỐT thì không ai rút một mình
    được nữa (còn hai người thì vẫn duyệt được, còn một người thì dùng runbook rút bản).
  - Khi cờ chưa từng bật (chỉ một người): cho tự phát hành và tự khôi phục, dòng kiểm toán ghi `tu_duyet`.
- **Ngân sách giới hạn tần suất** (chốt ở QT0; vượt ⇒ `429`, ghi kiểm toán):

  | Đường | Theo | Trần |
  | --- | --- | --- |
  | Lấy thử thách + xác minh passkey (đăng nhập, xác thực lại) | email Access và IP | 10 lần / 5 phút |
  | Dùng liên kết mời / cấp lại | email Access và IP | 5 lần / giờ |
  | API ghi khác | phiên | 60 / phút |
  | API đọc | phiên | 300 / phút |
  | Phát hành nội dung mới | toàn hệ | 6 / giờ, 30 / ngày |
  | Khôi phục phiên bản cũ | toàn hệ, bộ đếm RIÊNG (phát bản xấu liên tục không chặn được khôi phục) | 12 / giờ; runbook rút bản phát không qua trần |

  Bộ đếm của ba dòng nhạy (passkey, liên kết, phát hành) nằm ở D1; hai dòng còn lại dùng binding Rate Limiting của Workers. Không khoá cứng tài
  khoản theo số lần sai (passkey không dò được, khoá cứng chỉ tạo đường từ chối dịch vụ). Thông báo lỗi không lộ tài khoản có tồn tại hay không.
- Phiên: nhàn rỗi 30 phút, tuyệt đối 8 giờ (`CONTROL_PLANE.md` mục 3), mã phiên 256 bit chỉ lưu băm SHA-256. CSP chặt, HSTS.
- **L7** - Nhật ký kiểm toán chỉ-thêm **có chuỗi băm** (mỗi dòng mang băm của dòng trước; có lệnh kiểm chuỗi), ghi ai, làm gì, trước/sau, lúc
  nào; không chứa mật khẩu, mã MFA, token.
- Xoá tài khoản và mục danh bạ là xoá mềm có khôi phục. CSDL có sao lưu mã hoá và đã diễn tập khôi phục trước khi ra mắt.
- Runbook cửa khẩn cấp theo `CONTROL_PLANE.md` mục 3: chỉ chủ dự án, không tài khoản cửa sau nào trong mã.
- Pháp lý: tài khoản quản trị là dữ liệu cá nhân trên máy chủ ⇒ theo `LEGAL_COMPLIANCE.md`; chỉ thu tên hiển thị và email, có thời hạn giữ và
  cách xoá.

### 2.4. Danh bạ tập trung

1. Luồng: biên tập viên soạn nháp ⇒ xem trước + bảng khác biệt ⇒ quản trị viên phát hành ⇒ máy chủ sinh bản phát có số phiên bản tăng dần,
   ký Ed25519 ⇒ app tải, kiểm chữ ký bằng khoá ghim, thay nguyên khối.
   **Kiến trúc phát** (chốt ở QT0): khoá ký chỉ nằm ở một Worker ký riêng, không có route công khai, chỉ Worker quản trị gọi qua service binding;
   Worker ký **không tin bên gọi về việc đã được duyệt**: tự đọc D1, đối chiếu bản ghi duyệt (băm nháp, hai người khác nhau khi cờ hai người
   bật, dòng kiểm toán tương ứng), tự kiểm lược đồ, URL, trần 512 KiB. Phần được ký có thêm `phat_luc` (thời điểm phát) để app hiện tuổi của
   danh bạ và cảnh báo khi quá cũ (cách làm, 25/12/2026: hiện ngày phát hành; cảnh báo theo lần kiểm thành công cuối quá 14 ngày, vì danh bạ
   ít đổi thì ngày phát cũ là bình thường).
   **Giới hạn đã biết** (17/12/2026): dòng kiểm toán do Worker quản trị ghi, nên Worker quản trị bị chiếm HẲN (thay mã) vẫn giả được cả yêu cầu lẫn
   vết kiểm toán; Worker ký chỉ chặn được lỗi logic và dòng chèn lẻ. Chặn hẳn cần Worker ký tự kiểm assertion WebAuthn (chưa làm, xét ở QT7).
   D1 và R2 không chung giao dịch: đóng băng bấm đúng lúc Worker ký đang ghi R2 có thể không chặn kịp lượt đó, runbook đóng băng phải kiểm lại
   bản đang phục vụ.
   **Số phát hành**: Worker ký tự cấp = max(số lớn nhất ở D1, số của bản đang có trên R2) + 1, giữ chỗ bằng ràng buộc `UNIQUE` ở D1; ghi R2 có
   điều kiện theo `ETag` đã đọc (`onlyIf`), trượt ⇒ huỷ lượt. Vì lấy cả số trên R2, khôi phục D1 về bản sao lưu cũ không làm số lùi.
   **Tệp**: chữ ký và nội dung ở trong MỘT tệp nên không lệch cặp. Mỗi bản lưu `v1/lich-su/<số>.bin` (`immutable`); app chỉ tải
   `v1/danhba.bin` (`Cache-Control: max-age=60, must-revalidate`; runbook khôi phục có bước xoá đệm CDN). Bucket R2 gắn tên miền
   `danhba-tmylink.tsumind.com` (chỉ đọc từ ngoài), tắt `r2.dev`.
2. Khoá ký danh bạ là khoá **riêng**, không dùng chung khoá updater, khoá bản kê hay khoá ký gói `.tmypack`. Vì nằm trên máy chủ nên coi là khoá
   trực tuyến: chỉ ký được danh bạ. **App ghim HAI khoá công khai** (đang dùng + dự phòng); khoá riêng dự phòng KHÔNG nằm trên máy chủ. Có runbook
   xoay khoá và đã diễn tập trước khi ra mắt. Sau mỗi lần phải dùng khoá dự phòng, runbook bắt buộc tạo cặp mới và phát hành bản app ghim cặp
   mới trong 14 ngày (nếu không, lần lộ thứ hai không còn khoá ngoại tuyến để cứu).
3. Kiểm bản phát ở app (ADR-0037 mục 2.1):
   - Kiểm chữ ký Ed25519 trên TOÀN BỘ byte nhận được TRƯỚC khi phân tích; giới hạn kích thước tải. Phần được ký có tên sản phẩm, loại dữ liệu,
     phiên bản định dạng, số phát hành. Sai bất kỳ điểm nào ⇒ bỏ, giữ bản tốt cuối.
   - **Số phát hành so theo TỪNG khoá**: nhỏ hơn bản đang giữ của khoá đó, hoặc bằng mà khác nội dung ⇒ bỏ.
   - **Đã nhận một bản hợp lệ ký bằng khoá dự phòng ⇒ từ chối vĩnh viễn khoá cũ**, kể cả sau khi mở lại app (ghi bền trên máy). Kẻ giữ khoá cũ vì
     vậy không chặn được bản sạch bằng cách phát số rất lớn.
   - **Khôi phục phiên bản = phát hành lại nội dung cũ với số MỚI**, không bao giờ phát lại số cũ.
4. App: kiểm khi mở và định kỳ bằng `GET` qua HTTPS tới đúng `danhba-tmylink.tsumind.com`; không cookie, token, thân yêu cầu, tham số hay header
   định danh người dùng/máy; `User-Agent` chung `TsuMIND/tsutmylink`; `ETag` chỉ suy từ nội dung bản phát. Mất mạng hoặc bản phát hỏng ⇒ giữ bản
   tốt cuối. Bộ cài mang sẵn một bản danh bạ để lần mở đầu không trống.
5. Dữ liệu riêng của người dùng (ghim, liên kết tự thêm, cờ giám sát) ở trên máy, không bị bản phát ghi đè và không gửi lên máy chủ. Bản phát
   **chỉ là dữ liệu hiển thị**: không đổi cấu hình, không bật tính năng, **không bật được giám sát**, không khai được dải IP riêng, không chứa mã/
   HTML chạy được (giữ luật E5, ADR-0007; ADR-0008 mục 2.2 bộ quy ước). Mục trong danh bạ chỉ thành đích giám sát E5 khi chính người dùng bật cho
   mục đó trên máy; **URL của mục đổi ⇒ cờ giám sát của mục đó tắt lại**.
6. Bản phát là **công khai** (ai có URL cũng đọc được), không dữ liệu cá nhân. **Máy chủ từ chối phát hành mục app không mở được**: không qua bộ
   kiểm cú pháp của app (`PRODUCT_POLICY.md` 3.9 điểm 5(b): chỉ `https` - không `http://`, không `userinfo`, `\`, `xn--`, dấu chấm cuối...), IP
   riêng/loopback, tên miền nội bộ, token/mật khẩu trong tham số. Bộ kiểm phía máy chủ là chính bộ kiểm của lõi Rust biên dịch sang WASM (QT3; nếu không dựng được thì bản TypeScript + test vector chung). Liên kết nội bộ của cơ
   quan không đưa vào danh bạ chung, người dùng tự thêm trên máy. Liên kết chỉ mở khi người dùng tự bấm; app vẫn tự kiểm đủ cú pháp khi mở dù bản phát đã ký; thẻ hiện tên miền đích;
   liên kết đổi tên miền so với bản trước có dấu báo.
7. Máy đã cài từ gói `.tmypack`: mục trùng với bản phát được ghép (giữ ghim, giữ cờ giám sát khi URL không đổi), mục không trùng chuyển thành
   mục riêng trên máy. Không mục nào biến mất khi nâng cấp.
   - *Làm rõ khi thực hiện (18/12/2026)*: nội dung bản phát nằm ở bảng riêng trên từng máy, **không đồng bộ, không vào `.tsubak`** (mỗi máy tự tải và
     kiểm chữ ký), nên máy giữ bản cũ không đè được máy giữ bản mới. Ghim và giám sát của mục bản phát là cài đặt đồng bộ riêng; giám sát lưu
     **liên kết lúc bật**, chỉ có hiệu lực khi trùng liên kết hiện tại.
   - Mục gói trùng liên kết bị **ẩn**, không xoá; bản phát bỏ mục đó thì mục gói hiện lại. "Mục riêng trên máy" = mục ở lại trong gói đã cài (tách ra là
     mất đường gỡ và quyền kiểm địa chỉ nội bộ của ADR-0007).
   - Mục bản phát chỉ dùng quyền địa chỉ nội bộ và máy chủ phụ mà người dùng đã cho **gói** với đúng liên kết đó; bản phát tự nó không khai được. Liên kết
     đổi, gói bị gỡ hoặc quyền bị thu hồi ⇒ hết ngay.
8. Nút "Nhập gói cấu hình" rời màn Danh bạ. Nhập tệp còn ở Cài đặt > Nâng cao cho máy không có mạng; gỡ hẳn là quyết định sau.
9. Tên đơn vị ở đầu bảng theo dõi xuất Excel (GV2) hiện lấy từ gói cấu hình: chuyển thành trường "Tên đơn vị" trong Cài đặt trên máy, điền sẵn
   từ gói đã cài. Phải xong cùng Phase bỏ luồng nhập gói.
   - *Làm rõ khi thực hiện (20/12/2026)*: điểm 6 "so với bản trước" = so với tên miền người dùng máy đó đã thấy lần cuối (mỗi máy tự nhớ), nên đổi qua
     nhiều bản phát liên tiếp hoặc bỏ mục rồi thêm lại vẫn báo. Tên đơn vị là cài đặt đồng bộ trong kho mã hoá; chưa đặt thì theo gói cài gần nhất.

### 2.5. Tài khoản của người dùng app

Xem danh bạ **không cần đăng nhập**. ADR-0037 mục 2 điểm 2: người dùng app không có tài khoản, không đăng nhập, không gửi dữ liệu lên máy chủ.
**Chốt 16/12/2026** (chủ dự án ủy quyền agent chọn): KHÔNG làm loại tài khoản "người dùng app", KHÔNG làm Phase QT6. Danh bạ là dữ liệu công khai
nên đăng nhập không bảo vệ thêm gì, trong khi nó kéo theo: dữ liệu cá nhân của cán bộ nằm trên máy chủ,
nghĩa vụ theo Luật Bảo vệ dữ liệu cá nhân, khai lại An toàn dữ liệu trên cửa hàng, và hành vi khi mất mạng. Muốn mở lại: chủ dự án yêu cầu và
sửa ADR-0037 ở bộ quy ước trước.

### 2.6. Ngoài phạm vi

- Không lưu, không quản lý mật khẩu của các hệ thống bên ngoài mà danh bạ trỏ tới (Một cửa, VNPT iOffice...). Quyết định Q3 giữ nguyên.
- Không đưa sổ văn bản, nhắc việc, tệp đính kèm lên máy chủ. Các dữ liệu này vẫn chỉ ở thiết bị, đồng bộ TsuLink như cũ.
- Đôn đốc qua thông báo sang máy người khác (ghi 16/12 ở GV4 cũ) cần tài khoản người dùng app + máy chủ giữ việc giao: không làm, theo mục 2.5.
- Máy chủ quản trị không gọi ra các URL trong danh bạ để kiểm link hỏng (chốt 16/12/2026): đó là bề mặt SSRF và trái `admin_egress` của ADR-0037.
  Quản trị viên mở link từ màn xem trước trong trình duyệt của mình; người dùng có giám sát E5 trên máy.

### 2.7. Cổng trước khi viết mã sản phẩm (Phase QT0)

1. ~~Bộ quy ước ghi ngoại lệ ADR-0008 cho tsutmylink~~ - XONG 16/12/2026: ADR-0037, bộ quy ước `v13.101.0` (phiếu `XD-0075` ⇒ `HD-0226`).
2. THREAT_MODEL cập nhật cho bề mặt mới (tối thiểu theo ADR-0037 mục 2.4: chiếm tài khoản quản trị, lộ khoá ký, bản phát giả/cũ).
3. Spike đo được: Argon2id trong hạn CPU của gói Workers miễn phí; không đạt ⇒ chốt "chỉ passkey" (mục 2.3 L3), có số liệu.
4. Rà độc lập (opus) kiến trúc bảo mật ĐẠT. Test các điều kiện của mục 2.3-2.4 (có ca hỏng) thuộc nghiệm thu QT2-QT4 và phải đủ trước khi
   bật (ADR-0037 mục 2.4).

### 2.8. Thi hành trong repo (ADR-0037 mục 3)

- `network-egress.json` giữ `"kind": "app"`, thêm khối `signed_feed` (`adr` trỏ ADR này, `hosts: ["danhba-tmylink.tsumind.com"]`, `purpose`) ngay
  trong PR đầu tiên có mã nhắc máy chủ phát. Đích Worker quản trị gọi ra (khoá kiểm JWT của Access `<nhóm>.cloudflareaccess.com`) khai ở `signed_feed.admin_egress`; đích khác cần sửa ADR-0037.
- Mã trang quản trị và API nằm trong `admin/` ở gốc repo, dựng và triển khai riêng, không vào bộ cài hay website. Mã ngoài `admin/` không nhắc
  `quantri-tmylink.tsumind.com`; không `http://`/`ws://` tới hai máy chủ. App không nhập hằng từ `admin/`.
- Trang đăng nhập trong `admin/` khai ở `.central-login-allow` kèm lý do `ADR-0037`.
- Website công khai, app và tài liệu người dùng không dẫn tới trang quản trị. `noindex`, CSP không tài nguyên bên thứ ba, giới hạn tần suất.
- `/privacy`, `PRIVACY.md` và khai An toàn dữ liệu kênh `play` nêu đường tải danh bạ trước bản phát hành đầu tiên có nó.
- Người rà PR thêm `signed_feed` đối chiếu những điểm cổng `check-network-egress.sh` không bắt được (ADR-0037 mục 3): tên máy chủ ghép chuỗi
  hay mã hoá `%`, phương thức khác `GET`, CSP khai `*.tsumind.com`, tệp trong `scan_exclude`.

## 3. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Giữ đăng nhập qua `ubnd` (ADR-0015) | Trái yêu cầu tách hoàn toàn |
| Sửa một tệp JSON trong repo rồi deploy | Không có trang quản trị, tài khoản, phân quyền, kiểm toán như yêu cầu |
| App gọi thẳng API quản trị để lấy danh bạ | Mở API có ghi cho mọi máy; API hỏng thì danh bạ hỏng; app phải mang thông tin xác thực |
| Bản phát không ký, chỉ dựa vào HTTPS | Ai chiếm được hosting/CDN đổi được link "Một cửa" thành trang lừa đảo trên mọi máy |
| Máy chủ tự vận hành (VPS + Postgres như `ubnd`) | Có chi phí và việc vận hành thường xuyên; spike Argon2id không đạt thì chốt passkey, không phải lý do chuyển VPS; đổi nền tảng vì lý do khác vẫn phải sau Cloudflare Access và đủ L1-L7 |

## 4. Rủi ro còn mở

- **Chỉ passkey** (đã chốt, mục 2.3 L3): mất mọi thiết bị của chủ hệ thống thì phải qua runbook cửa khẩn cấp. Giảm bằng bắt buộc ≥ 2 passkey.
- **Chiếm tài khoản quản trị = đổi link trên mọi máy.** Giảm bằng Access + JWT, MFA, xác thực lại ≤ 5 phút khi phát hành, kiểm toán có chuỗi băm,
  khôi phục phiên bản bằng số mới, luật hai người khi có từ hai quản trị viên.
- **Lộ khoá ký trực tuyến**: chuyển sang khoá dự phòng (không nằm trên máy chủ); app nhận bản ký bằng khoá dự phòng thì bỏ hẳn khoá cũ.
- **Điều khoản và Quyền riêng tư** hiện ghi app chỉ dùng mạng để kiểm cập nhật và giám sát: phải cập nhật trước bản phát hành có danh bạ tải về.

## 5. Hệ quả

- App thêm một loại kết nối mạng (GET danh bạ); khai trong `network-egress.json`.
- Repo thêm một thành phần có máy chủ, có CSDL, có bí mật vận hành: thêm việc sao lưu, xoay khoá, ứng phó sự cố.
- Lịch phát triển không còn phụ thuộc repo `ubnd`.
