# API_ACCESS.md - Cấp quyền API để agent tự động thao tác nền tảng (v1.0.0)

> Phiếu KN-0044 (tsutmylink, chủ dự án giao 09/12/2026). Bổ sung, không thay thế:
> [ADR-0003](adr/0003-pham-vi-token-theo-tai-khoan-nhom-quyen.md) (token theo tài khoản × nhóm quyền, `SECURITY_BASELINE.md` mục 12.6) và
> [ADR-0007](adr/0007-kho-bi-mat-cli-may-agent.md) (kho `tsu-kv`, mục 12.7). Tài liệu này trả lời: **chủ dự án tạo gì, một lần, ở đâu**, để
> agent tự làm phần còn lại mà không cần thao tác tay lặp lại.

## 0. Nguyên tắc

1. "Tự động hoàn toàn" luôn có **một điểm khởi đầu thủ công cho mỗi nền tảng**: tạo token/ứng dụng. Agent `MUST` soạn sẵn mọi giá trị chính
   xác (tên, URL, callback, phạm vi quyền, hạn) để chủ dự án chỉ dán/bấm; agent `MUST NOT` tự tạo/xoay token (12.6 điểm 3).
2. `MUST NOT` cấp cho token của agent quyền **tự tạo token khác** (Cloudflare `API Tokens: Edit`, GitHub `Administration` cấp org cho việc
   không cần, Google `roles/iam.serviceAccountKeyAdmin`/`Owner`/`Editor`): token đó vô hiệu hoá mọi giới hạn còn lại.
3. `MUST NOT` dùng token quyền rộng (Global API Key, PAT classic `repo`+`admin:org`, Owner) hay đăng nhập trình duyệt bằng tài khoản chủ dự án
   để agent làm thay: lộ một khoá = mất cả hệ (12.4).
4. Production deploy ưu tiên CI tầng 0 (Environment secret từng repo, OIDC khi nền tảng có). Token máy agent là tầng 1-3.

## 1. Quy trình chung (chủ dự án)

1. Tạo token/ứng dụng trên trang nền tảng theo bảng giá trị agent soạn (mục 3-6).
2. Dán giá trị **TRỰC TIẾP** vào Bitwarden Secrets Manager (không qua chat/terminal): tên `<BO>__<BIEN>`, ghi chú `quyền tóm tắt; han=YYYY-MM-DD`,
   project theo tầng - `tsumind-doc` (chỉ đọc) · `tsumind-ghi` (tầng 1/2) · `tsumind-dieu-phoi` (DNS, WAF, Access, ruleset, IAM). Chi tiết:
   `scripts/kv/README.md` mục 1.2.
3. Ghi sổ hạn: `python3 ~/.claude/hooks/so-han.py them ...` (hook nhắc trước 14 ngày). Hạn: ghi production <= 30 ngày, còn lại <= 90 ngày.
   Nền tảng không đặt được hạn (Telegram, khoá JSON Google không có Organization) ⇒ vẫn ghi sổ 90 ngày để xoay.
4. Báo agent **tên bó**. Agent dùng `tsu-kv [--tai-khoan <tk>] chay <bo> -- <lệnh>`, chạy bước chỉ đọc (`--kiem`, kế hoạch) trước mọi lệnh ghi.

## 2. Bảng: việc gì tự động được

| Việc | Tự động? | Ghi chú |
| --- | --- | --- |
| Tạo/xoay chính token | KHÔNG (theo thiết kế) | Chủ dự án tạo, agent dùng (12.6 điểm 3) |
| GitHub: repo, ruleset, Environment, secret, Pages, nhãn, PR | CÓ | `gh` tài khoản máy `tsumind-tsudev` (ADR-0004/0005); thiếu quyền org ⇒ PAT chi tiết (mục 3.1) |
| GitHub **OAuth App**: tạo/sửa | KHÔNG | GitHub không có API; agent soạn bảng giá trị, chủ dự án dán trên web (~2 phút) |
| GitHub **App**: tạo | Gần như có | Luồng manifest: chủ dự án bấm MỘT lần "Create", agent đổi `code` lấy thông tin xác thực (mục 3.2) |
| Google: màn hình đồng ý OAuth, OAuth client ID, xác minh thương hiệu | KHÔNG | Chỉ trên Console; xác minh do Google duyệt tay |
| Google: bật API, Cloud Run, Storage, Secret Manager, IAM dự án | CÓ | Tài khoản dịch vụ quyền tối thiểu (mục 4) |
| Cloudflare: DNS, Workers, Pages, R2, D1, Turnstile, Access, ruleset | CÓ | Account API token theo nhóm quyền (mục 5) |
| Telegram: tạo bot, đổi `@username`, ảnh đại diện | KHÔNG | Chỉ qua @BotFather |
| Telegram: tên hiển thị, mô tả, lệnh, webhook, gửi tin | CÓ | Bot API (mục 6) |

## 3. GitHub

### 3.1. Tự động hoá repo/org

- Mặc định: `GH_TOKEN=$(gh auth token --user tsumind-tsudev) <lệnh>` - không cần token mới.
- Thiếu quyền ⇒ **fine-grained PAT do org sở hữu**: Settings › Developer settings › Fine-grained tokens › Resource owner `tsumind-org`;
  chỉ chọn repo cần; quyền theo việc (ruleset: Administration Read and write; secret: Secrets Read and write; Environment: Environments Read
  and write); hạn <= 90 ngày (<= 30 nếu chạm production). Bó: `github-tsumind-<nhom>`, biến `GH_TOKEN`.
- `MUST NOT` PAT classic; `MUST NOT` cấp `Administration` cấp org (tạo/xoá repo) nếu việc không cần.

### 3.2. Đăng nhập bằng GitHub (chỉ cổng hệ thống)

ADR-0008: sản phẩm dữ liệu-ở-thiết-bị KHÔNG có tài khoản/đăng nhập. Mục này chỉ cho cổng hệ thống (`id.tsumind.com`, `console.` -
`CONTROL_PLANE.md`, `AUTH_AND_ACCOUNT.md`).

- Ưu tiên **GitHub App** thay OAuth App: quyền chi tiết, token cài đặt hết hạn sau 1 giờ, cài theo repo.
  1. Agent soạn manifest JSON (`name`, `url`, `callback_urls`, `redirect_url`, `hook_attributes`, `default_permissions` tối thiểu,
     `public: false`) và tạo trang HTML cục bộ gửi biểu mẫu POST tới `https://github.com/organizations/tsumind-org/settings/apps/new`.
  2. Chủ dự án mở trang, kiểm tên + quyền, bấm **Create GitHub App**.
  3. GitHub chuyển về `redirect_url` kèm `code` (hiệu lực 1 giờ); agent gọi `POST /app-manifests/{code}/conversions` và ghi App ID, client
     secret, private key **thẳng vào tệp 600** (không in), rồi tạo tệp nhập kho (`tsu-kv tao-tep-nhap`) để chủ dự án nhập vào kho. Private
     key PEM mã hoá theo 12.2 (`noleak-inspect.py --ma-hoa-pem`).
- Thư viện bắt buộc OAuth App ⇒ chủ dự án tạo trên web theo bảng agent soạn: Homepage URL, Authorization callback URL chỉ `https://`, đúng
  đường dẫn, không ký tự đại diện; sinh **client secret** rồi dán vào kho. Phía máy chủ dùng PKCE + `state`.

## 4. Google Cloud

- Một project GCP cho mỗi sản phẩm cần (vd. `tsumind-id`); bật thanh toán chỉ khi chứng minh gói miễn phí không đủ (AGENTS.md mục 5).
- **Tài khoản dịch vụ** `agent-<nhom>@<project>.iam.gserviceaccount.com`, vai trò tối thiểu theo việc (vd. `roles/run.developer`,
  `roles/serviceusage.serviceUsageAdmin`); `MUST NOT` `Owner`/`Editor`/`roles/iam.serviceAccountKeyAdmin`.
- **CI**: Workload Identity Federation với GitHub OIDC, điều kiện giới hạn `assertion.repository` + `assertion.environment`; không khoá JSON.
- **Máy agent**: khoá JSON tài khoản dịch vụ là bí mật dài hạn; tài khoản Gmail cá nhân không có Organization nên không đặt được chính sách tự
  hết hạn khoá ⇒ sổ hạn 90 ngày, xoá khoá cũ khi xoay. Cất cả tệp JSON dưới một biến `GOOGLE_SA_KEY_JSON_B64` (base64 khi nhập kho).
  Bó: `google-<project>-<nhom>`.
- Màn hình đồng ý OAuth + OAuth client ID: chủ dự án tạo trên Console theo bảng agent soạn (tên app, miền được ủy quyền, URI chuyển hướng
  chính xác, phạm vi tối thiểu `openid email`); client secret dán vào kho. API quản trị OAuth brand/client của IAP đã bị Google thông báo
  ngừng - không xây tự động hoá dựa vào nó.

## 5. Cloudflare

- Tạo **Account API token** (Manage Account › Account API Tokens; My Profile › API Tokens chỉ cho token người dùng - không dùng khi account
  token làm được). Mỗi nhóm quyền một token, lọc IP máy khi được, hạn theo mục 1 điểm 3.
- Nhóm hiện có trên máy (tầng 1/3): `cloudflare-tsumind-{pages,workers,turnstile,chi-doc}`, `cloudflare-tsumind-dns`.
- Nhóm điều phối (chỉ phiên điều phối dùng, project kho `tsumind-dieu-phoi`, KHÔNG gộp vào token Pages/Workers): Zone › DNS: Edit,
  Zone › Workers Routes: Edit, Account › Workers Scripts: Edit (Custom Domain), Zone › Config Rules/Transform Rules/WAF: Edit cho
  `apply-zone.sh` của tsumind-infra - chỉ đúng zone `tsumind.com`/`tsudev.com`.
- `MUST NOT` cấp `User › API Tokens: Edit` cho token nào của agent.
- Cloudflare chưa có OIDC cho GitHub Actions ⇒ CI dùng Environment secret từng repo.

## 6. Telegram

- Bot mới: @BotFather › `/newbot` › tên hiển thị `TsuMIND <vai trò>` › username kết thúc `bot` › dán token vào kho (`TELEGRAM_BOT_TOKEN`,
  bó `telegram-tsumind-<vai-tro>`). Trong BotFather: `/setjoingroups` Disable (bot chỉ nhắn riêng), `/setprivacy` Enable.
- Token Telegram không có hạn ⇒ sổ hạn 90 ngày, xoay bằng `/revoke`.
- Agent tự làm qua Bot API: `setMyName`, `setMyDescription`, `setMyShortDescription`, `setMyCommands`, `setWebhook` (bắt buộc
  `secret_token`; máy chủ `MUST` so khớp header `X-Telegram-Bot-Api-Secret-Token` bằng so sánh thời gian hằng).
- Bot đã có: `telegram-tsumind-canh` (cảnh báo).

## 7. Tồn đọng đã biết (09/12/2026)

- `render.env`: Render API key phủ CẢ tài khoản, Render không có token phạm vi hẹp ⇒ coi như nhóm điều phối; chủ dự án chuyển vào kho
  project `tsumind-dieu-phoi`.
- Nhiều token còn ở tệp `.env` máy, chưa vào kho ⇒ chuyển theo `scripts/kv/README.md` (`tsu-kv tao-tep-nhap`).
- Bó `cloudflare-tsumind-dns` đang ở project `tsumind-ghi` với ghi chú `han=2026-02-01` (sai) ⇒ chủ dự án sửa ghi chú + sổ hạn và chuyển sang
  `tsumind-dieu-phoi` theo mục 5.
