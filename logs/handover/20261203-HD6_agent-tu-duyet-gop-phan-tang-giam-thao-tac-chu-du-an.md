# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - Góp ý: mở rộng quyền agent tự duyệt/gộp + làm thay bước 👤

- **Mã phiếu**: 20261203-HD6 (phiếu con; phiếu chính ở tsumind-standards
  `logs/handover/20261203-HD6_agent-tu-duyet-gop-phan-tang-giam-thao-tac-chu-du-an.md`)
- **Từ**: tsuguard (phiên `tsuguard-11`) - **Đến**: tsutmylink
- **Thời điểm**: 16:11 03/12/2026
- **Trạng thái**: HOÀN THÀNH - chủ dự án đã quyết trực tiếp ⇒ ADR-0014 bộ quy ước (PR tsumind-standards #214, bản 13.8.0)
- **Ưu tiên / hạn**: vừa - trước 05/12/2026
- **AKB**: không

## 1. Bối cảnh

Chủ dự án (03/12/2026) muốn agent có quyền duyệt và gộp các yêu cầu do agent trên máy này thực hiện, và tự làm các bước cần thiết để
chủ dự án không phải thao tác, nhằm tiết kiệm thời gian phát triển. Hiện `AGENT_PROTOCOL.md` 6.3.1 đã cho agent tự làm PR của máy, trừ
**PR chạm tệp nhạy cảm** và **bước 👤**. Phiếu chính đề xuất phân tầng: **T1** máy móc, kiểm được bằng script (sync `.standards/` khớp
byte, bump SHA action, workflow chỉ thêm job) ⇒ agent tự gộp; **T2** nhạy cảm có rào chắn bù (rà soát độc lập bằng subagent Opus + cửa sổ
phản đối) ⇒ agent tự duyệt; **T3** khoá ký, ruleset/CODEOWNERS, quyền ghi/bí mật workflow, làm yếu bảo mật ⇒ vẫn chủ dự án, nhưng gom
duyệt theo lô. Bước 👤 chia nhóm A (agent làm thay), B (cấp quyền một lần), C (bắt buộc chủ dự án). Đọc phiếu chính mục 2.1-2.2.

## 2. Việc / đề xuất cụ thể

- [ ] Liệt kê PR 7 ngày qua phải chờ chủ dự án: số PR, tệp nhạy cảm nào, thời gian chờ, theo bảng phiếu chính rơi vào T1/T2/T3.
- [ ] Liệt kê mục 👤 đang mở trong `logs/STATE.md`, phân nhóm A/B/C.
- [ ] Phản biện: tầng nào sai, rủi ro riêng của repo này, số giờ hợp lý cho cửa sổ phản đối T2, phương án bạn chọn (A/B/C/D).
- [ ] Điền mục 7 dưới đây, rồi nhắn một dòng cho phiên `tsudev-standards-*` (phiên điều phối tổng hợp thành ADR).

## 3. Bằng chứng

Xem phiếu chính mục 3 (dữ liệu của tsuguard: PR #11, #12, #14 chờ vì tệp nhạy cảm; 18 dòng 👤 trong STATE).

## 4. Bài học rút ra

- Danh sách tệp nhạy cảm theo đường dẫn đối xử ngang nhau thay đổi rủi ro ~0 và rủi ro cao; phân loại theo nội dung kiểm chứng được giúp
  bớt chờ mà không hạ bảo mật.

## 5. Phương án và lý do

Xem phiếu chính mục 5 (A giữ nguyên / B tự duyệt toàn bộ - HD3 đã bác / **C phân tầng** - tsuguard khuyến nghị / D chỉ gom duyệt theo lô).

## 6. Tiêu chí xong

- Mục 7 có đủ: danh sách PR chờ, danh sách 👤 đã phân nhóm, phản biện + phương án chọn; đã nhắn phiên điều phối.

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: không cần góp ý nữa - chủ dự án quyết trực tiếp 03/12/2026: agent tự duyệt/gộp PR của máy (T1 + T2 có rào chắn bù, không
  cửa sổ phản đối), nhóm DỪNG ở ADR-0014 mục 2.3, bước 👤 A/B/C ở mục 2.5, duyệt theo lô ở mục 2.6
- **Ngày**: 03/12/2026
- **Ghi chú cho phiên gửi**: (tsuguard đóng thay) repo này chỉ cần sync bộ quy ước `13.8.0` khi phát hành rồi làm theo ADR-0014
