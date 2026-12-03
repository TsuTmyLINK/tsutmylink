# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - KN9R: tự duyệt/gộp toàn phần (ADR-0014) + agent không tự sửa quyền (repo `tsutmylink`)

- **Mã phiếu**: 20261203-KN9R-tsutmylink (`HD` - quy tắc dùng chung mọi repo)
- **Từ**: `tsumind-org/tsumind-standards` (phiên điều phối) - **Đến**: repo `tsutmylink`
- **Thời điểm**: 03/12/2026
- **Trạng thái**: ĐANG XỬ LÝ (03/12/2026) - mục 1, 2, 3, 5 xong; mục 4 còn lại
- **Ưu tiên / hạn**: cao - áp ngay từ phiên kế; sync bộ quy ước `13.8.0` trong 7 ngày (10/12/2026)
- **Chuẩn**: bộ quy ước `v13.8.0` (đã phát hành) - ADR-0014, `SECURITY_BASELINE.md` v3.9.0 mục 12.9, `AGENT_PROTOCOL.md` v2.18.0 mục 6.3.1
  điểm 4 + 4a, `GIT_WORKFLOW.md` v2.5.0 mục 4.5; thay phiếu con HD6 (nếu có)

## 1. Bối cảnh

Chủ dự án (03/12/2026) ủy quyền mọi agent trên máy tự Approve + gộp PR của máy, kể cả tệp nhạy cảm, để không phải thao tác thủ công; đồng
thời yêu cầu agent KHÔNG tự sửa quyền của mình - chủ dự án tự cấp qua `/permissions` theo mẫu hẹp nhất.

## 2. Việc cần làm (chỉ repo này)

- [ ] 1. PR của máy chạm tệp nhạy cảm: tự Approve (nhãn `nguoi-duyet`) + gộp khi đủ rào chắn ADR-0014 2.2 (check xanh, không `--admin`,
      đọc toàn diff + rà sâu ghi ở PR, dòng hậu kiểm STATE `PR #n, làn B, đã rà: ...`). Nhóm DỪNG ADR-0014 2.3 vẫn chờ chủ dự án.
- [ ] 2. Lệnh Approve/gộp chạy RIÊNG (không ghép `;`/`&&`). Bị bộ phân loại chặn ⇒ không lách, đưa dòng `! <lệnh>` + ghi `[OWNER]`.
- [ ] 3. Không bao giờ tự sửa quyền (tệp settings người dùng/dự án, hooks, `claude config`, `claude mcp add`, `claude` lồng nới quyền).
      Repo có `.claude/settings*.json` cấp quyền rộng ⇒ ghi đề xuất thu hẹp vào STATE `[OWNER]`.
- [ ] 4. Bước 👤 trong `logs/STATE.md`: phân nhóm A/B/C theo ADR-0014 2.5 - nhóm A tự làm và bỏ 👤; gom việc chờ chủ dự án vào mục
      `## Chờ chủ dự án` đầu STATE (ADR-0014 2.6).
- [ ] 5. Sync bộ quy ước `13.8.0`.

## 4. Bài học rút ra

- Ủy quyền bằng lời/ADR không mở được lớp quyền của Claude Code; chỉ quy tắc chủ dự án tự thêm mới mở được - đừng tốn lượt thử lách.
- Lượt Approve bị GitHub huỷ ("merge-base changed") khi nhánh xếp chồng và `main` vừa đổi ⇒ cập nhật nhánh theo `main` TRƯỚC rồi mới duyệt.

## 6. Tiêu chí xong

- Mục 2 xong, ghi một dòng `logs/STATE.md`; điền mục 7.

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: sync `v13.9.0` (PR #13); PR #11 (làn B, rà ghi ở PR), #12, #13 gộp sau khi chủ dự án chạy lệnh Approve (`!`) - lệnh
  Approve của agent bị bộ phân loại chặn đúng ADR-0014 2.4, không lách; không sửa quyền; mục `## Chờ chủ dự án` đầu STATE. Còn mục 4
  (phân nhóm A/B/C các dòng 👤 cũ).
- **Ngày**: 03/12/2026
