# ADR-0032: Tác giả commit là chủ dự án; giữ tài khoản máy; quy trình trước khi xoá một tài khoản GitHub

- **Trạng thái**: Chấp nhận (10/12/2026)
- **Người quyết định**: chủ dự án (chọn phương án A của phiếu XD-0048, 10/12/2026); phiên bộ quy ước soạn
- **Nguồn**: phiếu XD-0048 (phiên UBND `xanuicam/ubnd`)
- **Sửa**:
  - `AGENT_PROTOCOL.md` mục 6.3.1 điểm 2a: email tác giả commit của máy đổi từ noreply `tsumind-tsudev` sang noreply `nguyentrangtinhsu`.
  - Hook `phase-context.py` (`danh_tinh_git`): chấp nhận noreply của login vai trò `agent` HOẶC `nguoi-duyet`.
  - ADR-0004, ADR-0005: thêm dẫn chiếu, không đổi vai trò.
- **Không thay**:
  - Vai trò tài khoản (ADR-0004/0005): `tsumind-tsudev` = `agent` (đẩy nhánh, mở PR, gộp); `nguyentrangtinhsu` = `nguoi-duyet` (Approve,
    không bao giờ active); `tsudev-tsudev` = `cam` (giữ tên).
  - Kiểm "PR của máy" (`kiem-tai-khoan-may.sh --pr`): đã chấp nhận commit có tác giả `agent` hoặc `nguoi-duyet` từ trước.
  - Luật BẤT KHẢ XÂM PHẠM của tên repo/tài khoản cũ (`TSUMIND_MIGRATION.md` 0.6, D-19).

## 1. Bối cảnh

Chủ dự án muốn đóng góp và huy hiệu GitHub dồn về MỘT tài khoản cá nhân `nguyentrangtinhsu`, và định xoá `dieuhanhcongviecxanuicam`,
`tsumind-tsudev`, `b4djl1h` (có thể cả `tsudev-tsudev`). Phiên UBND đo trạng thái thật (XD-0048 mục 2); phiên bộ quy ước đo thêm:

- Đóng góp tính theo email **tác giả hoặc đồng tác giả** (`Co-authored-by`) của commit trên nhánh mặc định. Gộp squash: GitHub ghi tác giả
  commit squash là tác giả PR (`tsumind-tsudev`; PR Dependabot thì `dependabot[bot]`) và tự thêm dòng `Co-authored-by` cho tác giả các
  commit trong PR khác tác giả PR (đo trên `main`, 10/12/2026) ⇒ đóng góp đến `nguyentrangtinhsu` qua dòng đồng tác giả đó; gộp merge
  commit/rebase giữ nguyên commit gốc nên tác giả đến thẳng.
- Máy đang ghi tác giả `291851597+tsumind-tsudev@users.noreply.github.com` ở 32 repo (XD-0035) ⇒ mọi đóng góp đang dồn cho tài khoản máy.
- `b4djl1h` là tên cũ của tài khoản giữ tên `tsudev-tsudev` (id `245447864`, D-19), không phải tài khoản riêng.
- Xoá `dieuhanhcongviecxanuicam` ngay làm chết `ttpvhcc.xanuicam.vn` (GitHub Pages, 92 mã QR đã in) và để CNAME trỏ `<tên>.github.io` bỏ
  ngỏ ⇒ lỗ chiếm tên miền con. Xoá `tsudev-tsudev` gãy chuyển hướng tên repo cũ (updater bản app đã cài). Xoá `tsumind-tsudev` dừng mọi
  lệnh ghi của máy và mất fork `winget-pkgs`.

Phương án B (chỉ còn `nguyentrangtinhsu`, máy dùng token của nó) bị loại vì hạ bảo mật: token toàn quyền của người chủ nằm trên máy agent,
và GitHub không cho tự duyệt PR mình mở ⇒ mất người duyệt độc lập, phải gỡ yêu cầu duyệt ở ruleset mọi repo (ADR-0011).

## 2. Quyết định

### 2.1. Tác giả commit của máy là chủ dự án

- MỌI repo trên máy dùng `git config user.name "Tsu MIND"` và
  `git config user.email 75172546+nguyentrangtinhsu@users.noreply.github.com` (noreply của `nguyentrangtinhsu`; đối chiếu ID bằng
  `gh api users/nguyentrangtinhsu --jq .id`). Cấu hình toàn cục `~/.gitconfig` đặt cùng giá trị cho repo mới.
- Tài khoản đẩy, mở PR, gộp vẫn là `tsumind-tsudev` (vai trò `agent`). Người Approve vẫn là `nguyentrangtinhsu` qua `duyet-pr.py`:
  GitHub chỉ chặn tác giả PR và người đẩy cuối tự duyệt, không chặn tác giả commit, nên ruleset ADR-0011 giữ nguyên.
- Commit cũ mang tác giả `tsumind-tsudev` giữ nguyên, KHÔNG viết lại lịch sử `main`. Nhánh PR đang mở trộn hai tác giả vẫn là PR của máy
  (cả hai vai trò được `--pr` chấp nhận) - không cần reset-author.
- Agent không tự viết dòng `Co-Authored-By` nào (quy tắc máy "Sản phẩm đứng tên chủ dự án" cấm đồng tác giả AI). Dòng
  `Co-authored-by: ... nguyentrangtinhsu ...` do GitHub sinh khi gộp squash là của chủ dự án, không vi phạm quy tắc đó.
- Phụ thuộc: gộp squash phải để GitHub tự sinh thông điệp (repo `squash_merge_commit_message` = `PR_BODY` hoặc `COMMIT_MESSAGES`;
  `duyet-pr.py` gọi `PUT .../merge` không truyền `commit_message`). Công cụ gộp nào tự đặt `commit_message` `MUST` giữ các dòng
  `Co-authored-by` GitHub sinh, nếu không đóng góp mất.

### 2.2. Giữ tài khoản

| Tài khoản | Quyết định |
| --- | --- |
| `tsumind-tsudev` | GIỮ làm tài khoản máy (bot). Đổi tên hiển thị được, KHÔNG đổi login (gãy `gh` nhãn, `tai-khoan-may.tsv`, fork winget). |
| `nguyentrangtinhsu` | Tài khoản cá nhân nhận đóng góp + người duyệt. Muốn huy hiệu PR thì chủ dự án tự mở PR bằng tài khoản này (không qua máy). |
| `tsudev-tsudev` (tên cũ `b4djl1h`) | KHÔNG BAO GIỜ xoá, đổi tên (D-19). Chỉ xét lại ở `TSUMIND_MIGRATION.md` 0.6 bước 5. |
| `dieuhanhcongviecxanuicam` | Xoá được, SAU khi đủ danh mục mục 2.3 (phiên UBND làm, hệ `xanuicam`). |

### 2.3. Danh mục bắt buộc trước khi xoá MỘT tài khoản GitHub

Áp mọi tài khoản trong `tai-khoan-may.tsv`. Mỗi dòng phải đủ `[x]` trong phiếu của repo sở hữu, mới được xoá:

1. Repo sở hữu (kể cả private, fork làm nguồn PR như `winget-pkgs`) đã chuyển (transfer) sang org, không xoá.
2. GitHub Pages + CNAME: tên miền con trỏ `<tên>.github.io` đã đổi sang `<org>.github.io` và **xác minh tên miền ở org** (chống chiếm
   tên miền con) TRƯỚC khi xoá.
3. Thành viên/quản trị org: org còn ít nhất một quản trị khác; không org nào mất chủ.
4. Tham chiếu tên trong `CODEOWNERS`, `dependabot.yml`, `FUNDING.yml`, ruleset bypass, tài liệu: đã đổi sang team/org.
5. Đăng nhập OAuth "Sign in with GitHub" ở nền tảng (Cloudflare, Render, Vercel, Supabase, Upstash, Sentry, Resend...) và tích hợp
   deploy GitHub App: đã chuyển sang tài khoản/org khác (👤 chủ dự án nếu cần đăng nhập).
6. Tên login nằm trong luật BẤT KHẢ XÂM PHẠM ⇒ KHÔNG xoá (chuyển hướng tên chết ngay khi tên được tạo lại).
7. Đo >= 14 ngày sau bước 1-5 không còn gì gọi tới (log Pages, lỗi deploy, webhook), rồi mới xoá. Xoá xong: dòng trong `tai-khoan-may.tsv`
   gỡ, `gh auth logout --user <nhãn>`.

## 3. Hệ quả

- Tốt: đóng góp dồn về `nguyentrangtinhsu` ngay từ commit kế, không gãy URL nào, không đổi tư thế bảo mật (người duyệt vẫn tách khỏi tài
  khoản đẩy).
- Ghi nhận: commit "của chủ dự án" do máy tạo - đúng quy tắc sản phẩm đứng tên chủ dự án; tệp điều phối nội bộ vẫn gọi đúng tên agent.
- Rủi ro còn lại: một phiên quên cấu hình ⇒ commit ghi tác giả `tsumind-tsudev` (vẫn hợp lệ, chỉ mất đóng góp) - hook `[6.3.1]` không cảnh
  báo trường hợp này; khác email noreply của hai vai trò trên thì hook vẫn cảnh báo như trước.
- Đảo lại: đổi `user.email` về noreply `tsumind-tsudev`; không cần sửa script.
