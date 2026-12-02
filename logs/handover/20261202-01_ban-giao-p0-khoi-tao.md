# Phiếu bàn giao 20261202-01 - P0 khởi tạo Tsu Tmy LINK

- **Từ**: agent-tsutmylink (phiên P0, Opus) · **Tới**: phiên kế (P1, hoặc P2 nếu chưa có quyền Admin)
- **Ngày**: 02/12/2026 · **Nhánh máy**: `phase-p0/khoi-tao` (CHƯA push: `tsudev-tsudev` chỉ có quyền đọc `Tmy156/LINK`)

## 1. Đã làm

- Khảo sát `Tmy156/LINK`: 5 trang HTML link tĩnh (index, boyte, botuphap, boxaydung, hethongsso), `QuocHuy.png`, `BO Y TE.png`,
  `trongdong.jpg`, `CNAME` = `xanuicam.vn` (Pages "built", nhưng `xanuicam.vn` 301 → `thongtin.xanuicam.vn`).
- Chủ dự án chốt Q1-Q6 (PLAN mục 2). Kiến trúc ADR-0001, không lưu mật khẩu ADR-0002, repo ADR-0003, THREAT_MODEL bản 1.
- Bộ quy ước v11.3.1, `.gitignore` (base + rust + mobile + node + riêng), AGENTS/CLAUDE/README/SECURITY, ARCHITECTURE, STATE, LOCKS.
- AKB: slug `tsutmylink` (`akb link-project tsutmylink ~/projects/tsutmylink`).

## 2. Việc tiếp theo

1. Kiểm quyền: `gh api repos/Tmy156/LINK --jq .permissions` và `gh api user/repository_invitations`.
   - Có lời mời ⇒ chấp nhận: `GH_TOKEN=$(gh auth token --user tsudev-tsudev) gh api -X PATCH user/repository_invitations/<id>`, rồi làm **P1**.
   - Chưa có ⇒ làm **P2** (lõi Rust) ở máy, chưa push.
2. P1: làm theo checklist PLAN; ảnh chụp cấu hình bảo mật trước/sau vào phiếu P1. Gỡ link trang tính + Zalo **chỉ khi** STATE
   ghi chủ dự án đã đồng ý (O2). Push nhánh `phase-p0/khoi-tao` cùng P1 thành một PR.
3. Lưu ý: chuyển HTML vào `legacy/` sẽ đổi đường dẫn Pages; làm workflow Pages trước, kiểm trang vẫn mở được rồi mới merge.

## 3. Bẫy / lưu ý

- Không thêm CNAME `xanuicam.vn`; không đụng repo UBND.
- Lịch sử git công khai vẫn chứa link trang tính - không tự viết lại lịch sử repo của người khác.
- Repo chưa có CI ⇒ mỗi Phase chạy cổng ở máy và ghi kết quả vào phiếu.
