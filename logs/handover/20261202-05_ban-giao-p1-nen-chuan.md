# Phiếu bàn giao 20261202-05 - P1 đưa repo lên nền chuẩn + gỡ link nhạy cảm

- **Từ**: agent-tsutmylink (phiên P1) · **Tới**: phiên kế (gộp PR #1, rồi đẩy P2 → P3 → P4)
- **Ngày**: 02/12/2026 · **Nhánh**: `phase-p1/nen-chuan` (tách từ `phase-p0/khoi-tao`, ĐÃ push) · **PR**: TsuTmyLINK/tsutmylink#1

## 1. Phát hiện đầu phiên

- `Tmy156/LINK` đã được chủ dự án chuyển thành **`TsuTmyLINK/tsutmylink`** (org `TsuTmyLINK` tạo 02/12/2026 09:18 UTC;
  `tsudev-tsudev` và `tsumind-tsudev` là admin org). Remote máy đã đổi sang tên mới. Tên cũ `Tmy156/LINK` BẤT KHẢ XÂM PHẠM
  (ADR-0003 mục 2a).

## 2. Chủ dự án chốt trong phiên

1. Làm toàn bộ P1 trên repo mới (bảo mật, push, PR, ruleset, Pages, remote).
2. CODEOWNERS dùng `@tsumind-tsudev` (cổng 5c báo lưu ý tên người - chấp nhận).
3. O2: đồng ý gỡ link trang tính "Sổ văn bản đi năm 2026" + nhóm Zalo khỏi trang công khai.
4. Gỡ hẳn tên miền `xanuicam.vn` khỏi Pages, xoá `CNAME` - dự án không thuộc hệ thống UBND.

## 3. Đã làm

- Trang cũ → `legacy/`; gỡ 2 link nhạy cảm (index.html, hethongsso.html); xoá `CNAME`.
- `.github/workflows/pages.yml` (configure/upload/deploy-pages ghim SHA, chỉ `legacy/`), `ci.yml` (job `Quy ước`,
  `Quét lộ bí mật (gitleaks)` binary 8.30.1 ghim sha256), `dependabot.yml` (actions, cargo `/` + `/fuzz`, pub `/apps/tmylink`),
  `pull_request_template.md`, `CODEOWNERS`.
- `.gitleaksignore`: 5 dương tính giả (trường `key` = khoá CÔNG KHAI Ed25519 trong `packs/*.tmypack`, `fuzz/seeds/pack_read/mau.tmypack`;
  macro `sqlite3_api->...` trong `third_party/.../sqlite3ext.h`). Vân tay gắn commit P2/P3 - còn hiệu lực khi đẩy các nhánh đó
  **nếu không rebase**; rebase đổi SHA ⇒ chạy lại `gitleaks git --redact -f json` và cập nhật vân tay.
- Ruleset `main-bao-ve` (id 28563750): cấm xoá, cấm force-push, PR bắt buộc (0 duyệt), check bắt buộc `Quy ước` +
  `Quét lộ bí mật (gitleaks)`; bypass OrganizationAdmin (như tsulink).
- Pages: `build_type` legacy → **workflow**, `cname` xanuicam.vn → **null**; địa chỉ mới `https://tsutmylink.github.io/tsutmylink/`.

## 4. Ảnh chụp cấu hình

```text
## truoc 2026-12-02T12:00:50Z
{"allow_auto_merge":false,"allow_forking":true,"delete_branch_on_merge":false,"has_pages":true,"sa":{"dependabot_security_updates":{"status":"disabled"},"secret_scanning":{"status":"disabled"},"secret_scanning_non_provider_patterns":{"status":"disabled"},"secret_scanning_push_protection":{"status":"disabled"},"secret_scanning_validity_checks":{"status":"disabled"}}}
pvr: false
vuln-alerts: HTTP/2.0 404 Not Found
codeql: not-configured
rulesets: 0

## sau 2026-12-02T12:05:16Z
{"delete_branch_on_merge":true,"sa":{"dependabot_security_updates":{"status":"enabled"},"secret_scanning":{"status":"enabled"},"secret_scanning_non_provider_patterns":{"status":"disabled"},"secret_scanning_push_protection":{"status":"enabled"},"secret_scanning_validity_checks":{"status":"disabled"}}}
pvr: true
vuln-alerts: HTTP/2.0 204 No Content
codeql: configured 
rulesets: main-bao-ve
{"build_type":"workflow","cname":null,"html_url":"https://tsutmylink.github.io/tsutmylink/"}
```

`secret_scanning_non_provider_patterns`, `validity_checks` vẫn tắt (API không bật được trên repo này - không chặn nghiệm thu).
CodeQL default setup `configured`, ngôn ngữ trống lúc chụp (main chỉ có HTML) - kiểm lại sau khi gộp P2 (Rust).

## 5. Việc tiếp theo

1. Chủ dự án duyệt + gộp PR #1 (có tệp nhạy cảm: workflow, CODEOWNERS). Sau khi gộp: kiểm `pages.yml` chạy xanh và
   `https://tsutmylink.github.io/tsutmylink/` mở được trang cũ không còn 2 link.
2. Đẩy P2 → P3 → P4: rebase `phase-p2/loi-rust` lên `main` mới (xung đột dự kiến: tệp HTML gốc đã chuyển vào `legacy/`;
   P2-P4 không sửa HTML nên lấy bản `main`), cập nhật `.gitleaksignore`, mỗi nhánh một PR. Thêm check bắt buộc `rust`,
   `fuzz`, `flutter`, `windows` vào ruleset khi job tương ứng đã chạy xanh trên `main`. Build Windows (việc còn lại P4).
3. 👤 Chủ trang tính vẫn phải đổi quyền chia sẻ sang "Bị hạn chế" (lịch sử git công khai còn link).

## 6. Bẫy

- Hook Zero Secret Exposure chặn `credential.helper` tự viết có `echo $GH_TOKEN`; push dùng
  `GH_TOKEN=$(gh auth token --user b4djl1h) git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push ...`.
- Nhãn gh `b4djl1h` = login thật `tsudev-tsudev`; nhãn `tsudev-tsudev` = login thật `tsumind-tsudev`.
