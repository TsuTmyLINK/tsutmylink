# Văn bản chuẩn đoạn "Cơ chế thi hành" của mục B.1b trong `AGENTS.md` repo con (ADR-0023, bộ quy ước 13.43.0)

Repo con có mục B.1b (bản quyền, giấy phép, nhãn hiệu) THAY đoạn bắt đầu bằng "Cơ chế thi hành KHÔNG dựa vào việc agent tự giác" bằng
khối dưới. Chỉ thay đoạn đó: KHÔNG sửa các dòng liệt kê phía trên (chúng chứa dấu hiệu bản quyền nên cổng đòi chủ dự án duyệt, và nội
dung được bảo vệ không đổi). Giữ nguyên tên team riêng của repo nếu khác.

```markdown
Cơ chế thi hành KHÔNG dựa vào việc agent tự giác: check bắt buộc `Bảo vệ bản quyền` chặn merge mọi PR chạm các thứ trên
cho tới khi tài khoản trong `nguoi_duyet` (`nguyentrangtinhsu`, team `tsumind-org/maintainers`) PHÊ DUYỆT trên đúng commit đầu PR.
Từ ADR-0023 của bộ quy ước (chủ dự án chốt 05/12/2026, phiếu XD-0009) agent được Approve lượt đó CHỈ qua
`python3 ~/.claude/hooks/duyet-pr.py --da-ra ... --ra-doc-lap ...` (làn bản quyền): PR của tài khoản agent trên máy, mọi check khác
xanh, rà độc lập bằng subagent opus, nhận xét PR ghi lý do; công cụ tự chạy lại cổng và chỉ gộp khi cổng xanh. Làn này KHÔNG BAO GIỜ
cho qua - agent `MUST` mở PR, ghi lý do, DỪNG, báo chủ dự án duyệt tay - khi PR chạm: tệp giấy phép, ghi công, nhãn hiệu
(`LICENSE*`, `NOTICE*`, `COPYING*`, `AUTHORS*`...), dòng thêm/bỏ chứa dấu hiệu trong `dau_hieu_bao_ve`, chính cổng (`scripts/bao-ve-ban-quyen.mjs`,
`config/ban-quyen.json` gồm `nguoi_duyet`, workflow `Bảo vệ bản quyền`) hay kênh ủng hộ.
`MUST NOT` Approve bằng lệnh `gh` trần, thêm tài khoản agent vào `nguoi_duyet`/team người duyệt, tắt check, `--admin` hay vượt ruleset.
```

Lưu ý: khối trên cố ý không chứa chữ nào thuộc `dau_hieu_bao_ve` mặc định, để PR thay đoạn này qua được làn bản quyền (công cụ thoát 3
nếu dòng thêm/bỏ chứa dấu hiệu, kể cả `trademark` viết hoa). Đoạn cũ hay tên team riêng của repo có dấu hiệu riêng trong
`dau_hieu_bao_ve` của repo ⇒ PR đó chờ chủ dự án duyệt tay.
