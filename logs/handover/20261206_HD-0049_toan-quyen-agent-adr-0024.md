# PHIẾU HD - Toàn quyền agent, giữ 4 rào chắn (ADR-0024, bộ quy ước 13.46.0-13.47.0)

- **Mã phiếu**: HD-0049 (phiếu con của HD-0039)
- **Loại**: HD - đổi hợp đồng dùng chung
- **Từ**: tsumind-standards (phiên điều phối) - **Đến**: tsutmylink
- **Thời điểm**: 06/12/2026
- **Trạng thái**: ĐÃ XONG
- **Ưu tiên / hạn**: vừa - làm trong phiên kế của repo

## 1. Bối cảnh

Chủ dự án chốt 05/12/2026 (BG-0004, XD-0013): agent tự duyệt + gộp MỌI PR của máy, kể cả phần trước đây "chờ chủ dự án" (giấy phép,
NOTICE, dòng bản quyền, cổng bản quyền, kênh ủng hộ, workflow, cổng kiểm, Dependabot MAJOR), qua `duyet-pr.py` làn C (`--da-ra` +
`--ra-doc-lap` của subagent opus). Giữ 4 rào chắn: Zero Secret Exposure; khoá ký/updater; không `--admin`/force-push `main`/xoá-đổi tên
repo thành tên cũ, CI xanh; cảnh báo bảo mật sửa rồi mới đóng (báo nhầm thì đóng kèm lý do). Chuẩn: `.standards/docs/adr/0024-*.md`,
`AGENT_PROTOCOL.md` v2.31.0 mục 6.3, `SECURITY_BASELINE.md` 12.5.

## 2. Việc ở repo này

- [ ] Đồng bộ bộ quy ước `v13.47.0` (`docs/SYNC.md`), PR riêng, CI xanh.
- [ ] Gỡ mọi ghi chú "chờ chủ dự án duyệt" / "`duyet-pr.py` thoát 3" trong Phần B `AGENTS.md`, `logs/STATE.md`, `docs/PLAN.md` có gốc ở ADR-0014/0015/0020/0023 mà ADR-0024 đã mở (giữ 4 rào chắn: bí mật, khoá ký/updater, không vượt ruleset + CI xanh, cảnh báo bảo mật sửa rồi mới đóng).
- [ ] PR đang treo chỉ vì chờ chủ dự án duyệt (kể cả giấy phép/NOTICE/dòng bản quyền/kênh ủng hộ/workflow/cổng, Dependabot kể cả MAJOR): rà toàn diff, subagent opus rà độc lập, rồi `python3 ~/.claude/hooks/duyet-pr.py --repo <o/r> --pr <n> --da-ra "..." --ra-doc-lap "..." --gop`. PR `behind` ⇒ `gh pr update-branch` rồi chạy lại (Approve ghim theo SHA, xem XD-0015).
- [ ] Đổi dòng bản quyền của chủ dự án `tsudev`/`TsuDEV` -> `TsuMIND` (chủ dự án quyết 05/12/2026 qua qulythuchi; NAMING_CONVENTION mục 21.3) ở `LICENSE`, `NOTICE`, giao diện, siêu dữ liệu: `git grep -IniE '(copyright|©|\(c\)).{0,40}tsu ?dev'`. GIỮ: bản quyền tác giả gốc/upstream, hồ sơ lịch sử (CHANGELOG mục cũ, nhật ký cập nhật đã phát hành, bản kê winget đã nộp, phiếu, ADR), dữ liệu test; KHÔNG đổi loại giấy phép hay chủ thể. PR này là làn C (giấy phép/NOTICE).
- [ ] (KN-0028, bộ quy ước 13.48.0) Dòng STATE/phiếu còn ghi "lệnh gộp bị chặn ⇒ chủ dự án gộp" mà lệnh đã ghép `cd ... &&` / `| tail` / `; echo` ⇒ sửa dòng đó và chạy lại `python3 ~/.claude/hooks/duyet-pr.py ...` ĐỨNG RIÊNG (AGENT_PROTOCOL 6.3.1 điểm 4c).

Lưu ý: nếu `duyet-pr.py` trên máy vẫn thoát 3 với làn bản quyền thì hook chưa được cài bản ADR-0024 - ghi 👤 [OWNER] "cài lại hook theo
`scripts/agent-hooks/README.md` của bộ quy ước" vào STATE rồi làm việc khác, không tìm đường vòng.

## 3. Bài học rút ra

- Quyền tự động chỉ có hiệu lực khi đủ ba lớp: ADR, công cụ tất định có `allow`, bản hook/mẫu quyền đã cài trên máy (HD-0025).
- Đổi tên check bắt buộc phải đi cùng ruleset, nếu không PR kẹt vì check tên cũ không bao giờ báo.

## 4. Kết quả (phiên nhận điền)

- **Đã làm**:
  - Sync bộ quy ước `v13.47.0`: PR #33 (rà độc lập opus ĐẠT), CI xanh, đã gộp.
  - PR treo #31 (chỉ tiếng Việt) và #32 (tsulink 0.12, kho mã hoá) đã gộp qua `duyet-pr.py --gop` làn C. Rà độc lập #32 bắt một
    lỗi chặn thật (mất khoá kho ⇒ màn đồng bộ kẹt vĩnh viễn ở `link.storage_key`) ⇒ sửa trong PR (commit `03c2115`), rà lại ĐẠT.
  - Gỡ ghi chú "chờ chủ dự án duyệt"/Approve bị chặn ở `logs/STATE.md`, `docs/PLAN.md` (Phần B `AGENTS.md` không có ghi chú loại này).
  - Dòng bản quyền: không còn `tsudev` (HD-0007 đã đổi; `LICENSE` ghi TsuMIND). Sửa thêm link `/en/terms/` trong `LICENSE` ⇒ `/terms/`.
  - KN-0028: không có dòng STATE nào ghi "lệnh gộp bị chặn" do ghép lệnh; công cụ duyệt trên máy là bản ADR-0024 (không thoát 3).
- **Ngày**: 06/12/2026
- **Trạng thái sau**: ĐÃ XONG (chờ gộp PR dọn `chore/hd-0049-don-ghi-chu`).
