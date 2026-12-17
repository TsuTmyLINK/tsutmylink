# PHIẾU BÀN GIAO - QT2b hoàn tất gộp + Phase QT3c (giao diện) + nhập danh bạ production

- **Mã phiếu**: BG-0018
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: ĐÓNG 17/12/2026 (việc còn lại chuyển sang BG-0019)
- **Đọc trước**: `BG-0017` (mục 5), `LO-0049` (mục 7), `docs/runbooks/QUAN-TRI-HA-TANG.md` mục 3a/4/4b/6, `docs/PLAN.md` Phase QT2b + QT3c

## 1. Quyết định của chủ dự án (17/12/2026)

- **Chỉ MỘT tài khoản quản trị: `dev.nguyentrangtinhsu@gmail.com`.** Policy allow của cả 5 ứng dụng Access (App Launcher, `/nhay` + thường x 2 môi trường)
  đã rút về đúng email này. Các email khác (kể cả `nguyentrangtinhsu@` và email thứ ba) ĐÃ GỠ; không cần đăng ký MFA cho họ.
- Chủ dự án duyệt: nhập `packs/an-giang-nui-cam.json` thay vì nhập tay; giữ cả hai môi trường (staging + production) nhưng làm khó nhầm; giao diện
  hoàn chỉnh theo màu website `tmylink.tsumind.com` (Phase QT3c).
- CẢNH BÁO xung đột cần xử lý bằng văn bản: runbook 3a ghi "giữ >= 2 email quản trị độc lập" và luật hai người (ADR-0019/ADR-0037) cần HAI người khác nhau.
  Một tài khoản duy nhất thì luật hai người KHÔNG thể thoả (cờ `che_do_hai_nguoi` hiện `false`). Phiên sau: ghi quyết định của chủ dự án thành mục "rủi ro chấp
  nhận" trong ADR-0020 mục 2.4 (chủ dự án là người duy nhất đổi được điều kiện này), sửa dòng liên quan ở runbook 3a, và báo phiên bộ quy ước (`XD-0077`) bằng phiếu
  `XD`. KHÔNG tự bật `che_do_hai_nguoi`. Kèm cửa khẩn cấp (mục 5 runbook): chỉ có một hộp thư, mất hộp thư thì phải dùng token Cloudflare; ghi vào phiếu.

## 2. Trạng thái hạ tầng (đã làm hôm nay, không làm lại)

| Hạng mục | Staging | Production |
|---|---|---|
| Access ứng dụng thường | 1 email, chỉ Google, phiên 8 h, MFA 8 h | như staging |
| Access ứng dụng nhạy `/nhay` | aud `3044...f8a5`, phiên 15 phút, MFA 15 phút | aud `1aa1...0458`, như staging |
| App Launcher (không MFA, để đăng ký MFA) | một ứng dụng chung cho team (`cf0a1a51-...`) | - |
| Migration `0005` | ĐÃ áp, Worker QT2b đã deploy | CHƯA (CI áp khi gộp PR #114) |
| Tài khoản `chu` | có (`dev.nguyentrangtinhsu@`) | CHƯA tạo |
| Danh bạ nháp | 5 nhóm, 10 mục (nhập từ gói) | CHƯA nhập |
| MFA độc lập | tổ chức cho phép TOTP/sinh trắc/khoá bảo mật; chủ có 1 thiết bị TOTP | như staging |

`ACCESS_AUD_NHAY` đã điền trong `admin/wrangler.jsonc`; gitleaks allowlist đã thêm hai giá trị. CI PR #114 xanh (kiểm cuối 17/12). Token tạm Access hạn 6 giờ đều đã thu hồi.

## 3. Việc kế (theo thứ tự)

1. **Rà độc lập opus rồi gộp PR #114 bằng `duyet-pr.py`** (làn C cần `--da-ra` + `--ra-doc-lap` >= 40 ký tự; `--thu` báo thiếu hai cờ này vì chạm `wrangler.jsonc`). Chạy
   ĐỨNG RIÊNG, không `cd &&`/pipe (KN-0028). Tệp thay đổi từ lần rà trước: `.gitleaks.toml`, `wrangler.jsonc`, hai script nhập/tạo chủ, tài liệu. PR đang NHÁP nên chạy `gh pr ready 114` trước.
2. **Sau khi CI deploy production xanh**: kiểm mục 2 runbook (302 không JWT; `/healthz` Service Token 200); tạo chủ production:
   `tsu-kv --tai-khoan may-agent-ghi chay cloudflare-tsumind-workers -- node scripts/tao-chu-dau-tien.mjs --env production --email dev.nguyentrangtinhsu@gmail.com --ten "Nguyễn Trang Tình Sử"`
   (script đã sửa chịu dòng tiến trình của wrangler 4.169; ghi `lenh-mot-lan` vào kiểm toán là bình thường). Chủ dự án đăng nhập thử MFA ở production.
3. **Spike ADR-0020 mục 2.6 trên staging** (chủ dự án đăng nhập thật; xem `amr`/`iat`/cookie hai ứng dụng; kết quả vào ADR-0020 mục 2.6). Hôm nay đã đo được: vào `/` rồi `/nhay` không lặp,
   `/nhay/api/con-han` trả `{"ok":true}`; lỗi nhấp nháy ban đầu do staging chưa có tài khoản (nay hết). KHÔNG dùng `browser_navigate` ở các URL đăng nhập Access (đầu ra chứa token
   trạng thái, hook Zero Secret Exposure gắn cờ JWT; token đã hết hạn 5 phút nên không cần xoay, nhưng đừng lặp lại): nhờ chủ dự án chụp DevTools.
4. **Nhập danh bạ vào production** (runbook 4b, `--env production`) khi production đã có chủ; sau đó PR3c (Worker ký, R2, khoá, runbook) và PHÁT HÀNH (cần luật hai người, xem mục 1).
5. **Sau >= 7 ngày**: sao lưu D1 + migration `0006` (runbook mục 6 bước 4).
6. **Phase QT3c (giao diện)** trên nhánh riêng SAU khi PR #114 gộp - checklist trong PLAN. Việc đầu tiên: bảng nhãn nhật ký (`tai_khoan.tao_chu_dau_tien`, `danh_ba.nhap_tu_goi`, `lenh-mot-lan`, đối tượng `tk:<id>` thành tên/email), biểu ngữ "MÔI TRƯỜNG THỬ",
   favicon (đang 404) và lỗi CSP chặn ảnh `data:` SVG (console). Chủ dự án duyệt mẫu trên staging trước khi gộp.
7. App đã cài không báo cập nhật: có thể đúng (bản mới nhất `v26.12.1201` trùng `pubspec.yaml`). 👤 chủ dự án xem số phiên bản trong Cài đặt của app; nhỏ hơn 26.12.1201 mà không báo thì điều tra `apps/tmylink/lib/src/services/app_updater.dart`.

## 4. Bài học rút ra

- App Launcher của team Access KHÔNG tự có: chưa tạo ứng dụng `app_launcher` thì không ai đăng ký được MFA (trang "contact your administrator"). Tạo trước khi bật MFA độc lập.
- API Cloudflare: PUT cấu hình tổ chức chỉ nhận các trường ghi được (gửi lại cả thân GET thì 400 `invalid_org_config`); danh sách thiết bị MFA của người dùng KHÔNG đọc được qua API (404), nên xác nhận đăng ký bằng lời chủ dự án.
- Email trong policy Access so khớp CHUỖI, không bỏ dấu chấm kiểu Gmail: `devnguyen...` khác `dev.nguyen...`, đăng nhập sẽ báo "That account does not have access".
- wrangler >= 4.1xx in dòng tiến trình ra stdout với `--file` dù có `--json`, nên script phải tách phần JSON (đã sửa hai script).
- Email còn trong policy mà chưa có MFA là lỗ hổng (lần đăng ký MFA đầu không đòi MFA): rút danh sách gọn nhất có thể.

## 5. Kết quả xử lý (phiên nhận điền)

- **Đã làm** (17/12, phiên sau): rà opus phần mới ĐẠT CÓ GÓP Ý; ghi quyết định một tài khoản vào ADR-0020 2.4 + runbook 3a; PR #114 GỘP `0099e53`, deploy production xanh (migration 0005), 302 không JWT ở `/` và `/nhay/api/con-han`; tạo chủ production `dev.nguyentrangtinhsu@`. Mục 3.1-3.2 XONG.
- **Còn**: 👤 đăng nhập thử MFA ở production; mục 3.3 spike 2.6 (chủ dự án chụp DevTools); 3.5 migration 0006 sau 7 ngày (từ 24/12); 3.6 QT3c (nhánh riêng, chủ dự án duyệt mẫu staging). 3.4 XONG 17/12: nhập 5 nhóm, 10 mục vào nháp production. Phiếu `XD` KHÔNG cần (bộ quy ước ghi ADR-0037 2.3.1 v13.106.0). 👤 đăng ký bộ xác thực MFA thứ hai (hiện một TOTP).
- **Ngày**: 17/12/2026
