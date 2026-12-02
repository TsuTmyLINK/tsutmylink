# STATE.md - Trạng thái project Tsu Tmy LINK

> Agent đọc file này ở đầu mỗi phiên và cập nhật ở cuối mỗi phiên.
> Quy trình: `.standards/docs/AGENT_PROTOCOL.md`. Kế hoạch: `docs/PLAN.md` (một Phase mỗi ngữ cảnh).

## Hàng đợi task (làm từ trên xuống)

> **Quy tắc rẽ nhánh**: P1 cần quyền Admin trên `Tmy156/LINK` (PLAN O1). Đầu phiên chạy
> `gh api repos/Tmy156/LINK --jq .permissions.admin` (hoặc kiểm lời mời `gh api user/repository_invitations`).
> Chưa có quyền ⇒ làm **P2** trước (chỉ ở máy, không push), quay lại P1 khi có quyền.

- [x] P0 - Khởi tạo dự án + kế hoạch
- [ ] **P1** - Đưa repo lên nền chuẩn + gỡ link nhạy cảm (cần O1; O2 chờ chủ dự án đồng ý) - phiếu `logs/handover/20261202-01_*`
- [ ] P2 - Lõi Rust: dữ liệu, mã hoá, tìm kiếm
- [ ] P3 - Gói cấu hình đơn vị + giám sát truy cập (lõi)
- [ ] P4 - App Flutter: khung, giao diện, danh bạ (Windows)
- [ ] P5 - Sổ văn bản + nhắc việc
- [ ] P6 - Bảng điều khiển + giám sát (giao diện)
- [ ] P7 - Đồng bộ thiết bị + sao lưu (TsuLink)
- [ ] P8 - Phát hành Windows
- [ ] P9 - Phát hành Android
- [ ] P10 - Website `tmylink.tsumind.com` (cần O3)
- [ ] P11 - Gia cố bảo mật + pháp lý
- [ ] P12 - Nghiệm thu đa thiết bị (trình duyệt + adb) + v1.0.0
- [ ] P13 (GĐ2) Linux · P14 (GĐ3) macOS + iOS

## Việc chờ chủ dự án 👤

- O1 - Chủ `Tmy156` mời `tsudev-tsudev` làm collaborator Admin (dự kiến sau 15 giờ 02/12/2026).
- **P1**: duyệt + gộp PR #1 `TsuTmyLINK/tsutmylink#1` (workflow, CODEOWNERS - tệp nhạy cảm).
- O2 - **Khẩn (còn một nửa)**: đổi quyền chia sẻ trang tính "Sổ văn bản đi năm 2026" sang "Bị hạn chế" (lịch sử git công khai còn link). Gỡ link khỏi trang: đồng ý 02/12, đã làm trong PR #1.
- O3 - Token Cloudflare tầng 1 cho `tmylink.tsumind.com` (P10). O4 - ký mã Windows / Play Console (P8-P9). O5 - duyệt chính sách (P12).

## Đang thực hiện

| Task | Agent | Bắt đầu |
| --- | --- | --- |

## Đã hoàn thành (mới nhất trên cùng)

- 02/12/2026 - P1 (trừ gộp PR): repo đã chuyển thành `TsuTmyLINK/tsutmylink` (remote đổi); secret scanning + push protection,
  Dependabot alerts + security updates, báo lỗ hổng riêng, CodeQL default bật; ruleset `main-bao-ve`; Pages nguồn `workflow`, bỏ
  `xanuicam.vn`; trang cũ vào `legacy/`, gỡ link trang tính + Zalo; `ci.yml` + `pages.yml`; PR #1 CI xanh

- 02/12/2026 - P0: clone `Tmy156/LINK` (giữ lịch sử) vào `~/projects/tsutmylink`, nhánh máy `phase-p0/khoi-tao` (chưa push - chưa có quyền ghi);
  bộ quy ước v11.3.1; PLAN P0-P14; ADR-0001..0003; THREAT_MODEL; ARCHITECTURE; AGENTS/CLAUDE/README/SECURITY (agent-tsutmylink)

## Quyết định quan trọng

- 02/12/2026 - Chủ dự án chốt: làm P1 trên `TsuTmyLINK/tsutmylink`; CODEOWNERS `@tsumind-tsudev`; gỡ link trang tính + Zalo; bỏ hẳn tên miền `xanuicam.vn` (dự án không thuộc hệ thống UBND) - ADR-0003 mục 2a

- 02/12/2026 - Q1-Q6 chủ dự án chốt (sản phẩm TsuMIND; repo `Tmy156/LINK`; không lưu mật khẩu; độc lập ubnd-app; 0 đồng; i18n vi/en) - `docs/PLAN.md` mục 2
- 02/12/2026 - Lõi Rust + app Flutter mọi nền tảng + SQLCipher + TsuLink - `docs/adr/ADR-0001-kien-truc-tsutmylink.md`
- 02/12/2026 - Không lưu mật khẩu, mở bằng trình duyệt hệ điều hành - `docs/adr/ADR-0002-khong-luu-mat-khau-mo-bang-trinh-duyet.md`
- 02/12/2026 - Phát triển trong `Tmy156/LINK`, giữ trang cũ ở `legacy/` - `docs/adr/ADR-0003-repo-tmy156-link-va-trang-cu.md`

## Sự cố bảo mật

- 02/12/2026 - Repo công khai gốc chứa link trang tính "Sổ văn bản đi năm 2026" mở cho bất kỳ ai có link (HTTP 200 không đăng nhập).
  Chưa đọc nội dung. Đã báo chủ dự án (O2). Biện pháp chính: chủ trang tính hạn chế chia sẻ. Trạng thái: MỞ.
