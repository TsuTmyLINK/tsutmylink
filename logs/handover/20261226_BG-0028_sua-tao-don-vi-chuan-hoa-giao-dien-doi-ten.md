# PHIẾU BÀN GIAO - Sửa lỗi tạo đơn vị, chuẩn hoá giao diện, danh bạ theo người dùng, đổi tên "Tmy LINK"

- **Mã phiếu**: BG-0028 (thay BG-0027)
- **Từ**: `agent-tsutmylink` (phiên 26/12) - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 26/12/2026
- **Trạng thái**: MỞ
- **Mô hình**: Opus cho CN1 (tìm lỗi), CN2 (đường dữ liệu), CN5 (quyền, riêng tư); Sonnet cho phần giao diện đã có mẫu
- **Kế hoạch**: `docs/PLAN.md`, các Phase CN1-CN6, làm lần lượt tới khi hết

## 1. Yêu cầu của chủ dự án (26/12)

1. Tạo "Đơn vị thử nghiệm" ở trang quản trị nhưng đơn vị không xuất hiện.
2. Rà sâu toàn bộ `quantri-tmylink.tsumind.com`: chuẩn hoá giao diện, nút bấm, ô nhập, bố cục cho chuyên nghiệp, hiện đại.
3. Rà sâu app: không chồng lấn, che khuất. Ví dụ: mục "Đôn đốc" trên điện thoại che vùng văn bản, không cuộn được.
4. Dữ liệu đồng bộ và hiển thị đúng vai trò, phân quyền. "Danh bạ hệ thống" thống nhất trên mọi thiết bị, tài khoản; dùng để theo dõi trạng thái hệ thống của từng người; mỗi người vào Cài đặt
   chọn những hệ thống mình phụ trách thay vì thấy hàng chục mục.
5. Đổi tên phần mềm từ "Tsu Tmy LINK" thành "Tmy LINK".

Ảnh chủ dự án gửi (có email, KHÔNG đưa vào repo): `~/.local/share/tsumind/tsutmylink-bg0028/` - `7.png` trang Đơn vị, `8.png` trang Tài khoản, `9.png` app Windows, màn Tổng quan.
Chưa có ảnh màn Đôn đốc trên điện thoại.

## 2. Đã xong trong phiên này

- PR #217 (`f4334b6`): deploy API và trang quản trị phải có chủ dự án duyệt (Environment `production-may-chu`). Chủ dự án đã duyệt, cả hai lượt đạt bằng token mới.
- Token cũ `tsutmylink-ci-quantri` đã thu hồi, secret `CLOUDFLARE_ADMIN_API_TOKEN` đã xoá khỏi Environment `production`.
- `server/scripts/nghiem-thu-chinh-thuc.mjs`, `server/scripts/tai-sao-luu.mjs`: đã thử cục bộ, có khôi phục ở giữa. Chưa chạy trên production.

## 3. Lỗi tạo đơn vị: đã biết gì

**Chắc chắn** (đọc D1 production sau khi chủ dự án báo): 0 đơn vị; nhật ký quản trị không có dòng nào mới hơn 17/12. Không có đơn vị nào được tạo. Lỗi mạng hay máy chủ từ chối thì chưa loại trừ được
bằng hai số liệu này.

**Hai đường im lặng đọc thấy trong mã** (chưa tái hiện, chưa biết chủ dự án gặp đường nào):

1. Phiên nhạy quá 15 phút: `hoiLyDoNhay` ⇒ `damBaoNhay` ⇒ `chuyenXacNhan` (`admin/web/goi-api.ts`) chuyển cả trang sang đăng nhập lại rồi về `/`. Biểu mẫu vừa gõ mất, thẻ đang mở cũng mất vì
   địa chỉ không ghi thẻ, và không có câu nào nói "chưa tạo, hãy gõ lại". Người dùng dễ tưởng đã tạo xong. Khả năng cao nhất.
2. Hộp lý do (`hoiLyDo`, `admin/web/dom.ts`): lý do dưới 3 ký tự thì bấm "Xác nhận" cũng đóng hộp và trả `null`, giống hệt bấm "Huỷ". Không báo gì.

Cả hai ảnh hưởng MỌI thao tác nhạy, không riêng tạo đơn vị. Hỏi chủ dự án một câu: sau khi bấm "Tạo đơn vị" có thấy trang đăng nhập hoặc hộp nhập lý do không?

## 4. Bẫy phải tránh

- **Đổi tên làm mất dữ liệu**: trên Windows, `getApplicationSupportDirectory` lấy thư mục từ `CompanyName` + `ProductName` trong `apps/tmylink/windows/runner/Runner.rc`, hiện là
  `%APPDATA%\TsuMIND\Tsu Tmy LINK`. Đổi `ProductName` là app mở ra trống trơn. Giữ `ProductName`, hoặc dời thư mục có kiểm chứng; kèm test nâng cấp từ bản đã phát hành.
- Đổi tên hiển thị KHÔNG đổi: slug `tsutmylink`, `com.tsumind.tmylink`, repo, tên miền, khoá ký, mã sản phẩm `tmylink`, tên gói winget/Scoop, đuôi `.tsubak`. Thư mục cài, khoá gỡ cài, lối tắt cũ:
  bản cập nhật phải nhận ra bản đã cài (`packaging/windows/tmylink.nsi`, `test-install.ps1`, `crates/tmylink-core/src/integrity/install.rs`).
- `single_instance.cpp` tìm cửa sổ đang chạy theo tiêu đề: bản mới và bản cũ khác tiêu đề thì không thấy nhau.
- Bản phát hành đã công bố, nhật ký, ADR cũ, phiếu cũ: giữ tên cũ. Giá trị lưu trong nhật ký kiểm toán nằm trong chuỗi băm: không sửa.
- Giám sát trạng thái hệ thống hiện chỉ lưu trên từng máy (ADR-0007, dữ liệu ở thiết bị). Cho người khác xem trạng thái hệ thống của một người là gửi dữ liệu mới lên máy chủ: cần ADR và chủ dự án
  duyệt. Mặc định khi chưa có quyết định: mỗi người chỉ xem của mình.
- Trang quản trị giữ CSP không `unsafe-inline`, không thư viện có mạng.
- `wrangler dev` và `deploy --dry-run` ở đường dẫn repo chính trên máy này lỗi `Cannot read file .../tsutmylink/tsutmylink/server/src/index.ts`, chưa rõ nguyên nhân. Chạy trong worktree thì được.
- `cargo` ở `~/.cargo/bin`, không có sẵn trong PATH. Worktree mới: `npm ci`, `npm run build:wasm`.
- Hook máy chặn lệnh có biểu thức `jq` dạng ngoặc vuông và heredoc nhắc tới thư mục hook: viết tệp bằng công cụ Write, đọc JSON bằng Python.
- Không chạy `git fetch --depth=1` ở repo trên máy (cắt lịch sử).

## 5. Chờ chủ dự án

- Trả lời câu hỏi ở mục 3.
- Duyệt lượt deploy `production-may-chu` sau mỗi PR đụng `server/` hoặc `admin/` (API trước, Admin sau). Agent không duyệt hộ.
- Duyệt mẫu giao diện trên staging trước khi gộp CN3, CN4 (đổi bố cục là quyết định của chủ dự án).
- Chọn: có cho lãnh đạo xem trạng thái hệ thống của người khác không (CN5).
- Sau CN1: tạo lại "Đơn vị thử nghiệm" rồi chạy nghiệm thu (CN6). Kiểm tệp khoá trên USB có đủ `AGE_DANH_TINH=`, `KEK_TEP=`.
- Xem các số trong ngoặc vuông ở Điều 5 thoả thuận mẫu (chuyển từ BG-0027).

## Kết quả

**CN1 (26/12)** - mã xong, chờ chủ dự án duyệt deploy rồi tạo đơn vị trên production.

- Ba đường im lặng tìm thấy, đều đã sửa; chưa biết chủ dự án gặp đường nào. (1) Phiên nhạy quá 15 phút: cả trang rời đi, biểu mẫu mất, về Tổng quan không lời báo.
  (2) Lý do dưới 3 ký tự: bấm "Xác nhận" đóng hộp như bấm "Huỷ". (3) Máy chủ từ chối (vd. ô trống): câu lỗi nằm đầu trang, ngoài tầm nhìn khi đã cuộn.
- Cách sửa: `admin/web/dang-nhap-lai.ts` (đăng nhập lại ở thẻ mới, trang đang làm đứng nguyên), lỗi tại ô, dải thông báo dính đầu màn hình, hộp sửa tài khoản và đổi email
  chỉ đóng khi đã xong. Đăng nhập lại bằng tài khoản khác thì dừng. Test: `admin/test/thao-tac-nhay.test.ts`.
- Chưa thử với Cloudflare Access thật (cần người đăng nhập). Địa chỉ trang ghi thẻ và đơn vị đang mở: để ở CN3 như kế hoạch.

**CN2 (26/12)** - đổi tên hiển thị thành "Tmy LINK", ADR-0027. Dữ liệu và bản đã cài không dời chỗ. CI Windows nâng cấp thử từ bản `26.12.2301`. Tên mới tới người dùng ở lần
phát hành kế (CN6); website và trang quản trị có ngay khi triển khai.

**CN5 (26/12)** - mã xong, chờ duyệt ảnh. "Hệ thống của tôi" theo ADR-0028 (lưu ở máy, đi theo ghép máy và sao lưu).

- Rà quyền: máy chủ và trang quản trị khớp ma trận quyền. App lệch hai chỗ, đều chỉ là lối vào thừa, không lộ dữ liệu: mục Văn bản của quản trị đơn vị, và "Đưa văn bản lên" với
  vai trò không được nhập sổ. Đã sửa. Test: `unit_permissions_matrix_test.dart`, `my_systems_test.dart`.
- Danh bạ vốn đã cùng một nguồn ở mọi máy và hai chế độ; thêm thứ tự cố định khi hai mục trùng tên và trùng số thứ tự.

## Bài học rút ra

- AKB `LES-20261226-0225-1781` (Environment có người duyệt và concurrency).
