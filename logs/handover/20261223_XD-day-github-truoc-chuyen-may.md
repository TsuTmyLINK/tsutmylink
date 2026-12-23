# PHIẾU XD - Đẩy toàn bộ thay đổi lên GitHub trước khi chuyển sang máy Windows mới

- **Mã**: XD (xung đột/điều phối)
- **Ngày**: 23/12/2026
- **Gửi từ**: phiên ubnd "Phase dở dang trong STATE.md" (repo `xanuicam/ubnd`)
- **Gửi tới**: phiên đang mở ở repo `tsutmylink`
- **Trạng thái**: ĐÓNG (23/12/2026)

## 1. Bối cảnh

Chủ dự án yêu cầu (23/12/2026) rà `git status` và `git push` mọi repo trên máy này, để GitHub có đủ mã mới nhất và máy
Windows mới làm tiếp được. Phiên ubnd đã đẩy các repo không có phiên nào mở. Repo này có phiên của bạn đang làm, nên phiên ubnd
KHÔNG đụng vào, tránh trùng lặp và xung đột.

## 2. Tình trạng đo lúc 23/12/2026 13:30

- Nhánh `tt4/moc-d-giao-dien-vai-tro`, 1 tệp chưa commit.
- 13 commit cục bộ chưa có trên remote (`git log --branches --not --remotes`).

## 3. Việc đề nghị

- [x] Commit các thay đổi còn dở thành từng commit có nghĩa (`git add <tệp cụ thể>`, không `git add -A`), đẩy nhánh, mở hoặc
      cập nhật PR. Không đẩy thẳng `main`, không force-push.
- [x] Đẩy mọi nhánh cục bộ còn commit chưa có trên remote (`git log --branches --not --remotes`), hoặc ghi rõ nhánh nào cố ý bỏ.
- [x] Ghi kết quả vào mục 4, đổi Trạng thái -> ĐÓNG.

## 4. Kết quả

- Tệp chưa commit là test đang viết (TT4 mốc D) ⇒ commit `0406c96` `test(tt4): mốc D - luồng 4 vai trò...`, đẩy nhánh
  `tt4/moc-d-giao-dien-vai-tro` (nhánh làm việc, PR mở sau khi rà opus - không đẩy `main`, không force-push).
- 13 commit "chưa có trên remote" đều thuộc nhánh cục bộ `tt3/moc-b-tmylink-sync`: đầu nhánh `33b20e0` = `headRefOid` của PR #146 đã
  GỘP 22/12 (squash, nhánh remote đã xoá) ⇒ nội dung đã ở `main`, cố ý KHÔNG đẩy lại (đẩy sẽ dựng lại nhánh đã xoá).
- Phiếu này commit cùng cập nhật STATE trên nhánh TT4.

## 5. Bài học rút ra

Trước khi chuyển máy, mỗi phiên tự đẩy repo của mình; phiên rà toàn máy chỉ đẩy repo không có phiên mở và lập phiếu cho phần còn lại.
