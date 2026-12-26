# STATE.md - Trạng thái project Tsu Tmy LINK

> Agent đọc file này ở đầu mỗi phiên và cập nhật ở cuối mỗi phiên.
> Quy trình: `.standards/docs/AGENT_PROTOCOL.md`. Kế hoạch: `docs/PLAN.md` (một Phase mỗi ngữ cảnh).
> Rà sâu gần nhất: xem `logs/RA_QUET.md` (quá 3 ngày ⇒ `.standards/scripts/gh-ra-quet.sh --sau --cong --ghi-nhat-ky`, SECURITY_BASELINE 4.5.1).

## Ổ đĩa (07/12/2026)

- Mục "Dừng build" (XD-0020) GỠ 07/12: kiểm `df -h /mnt/c` còn 181 GB trống (VHDX đã thu nhỏ); build/test cục bộ chạy lại bình thường,
  vẫn dọn bản build theo `DISK_AND_WSL_SAFETY.md` mục 6 sau mỗi Phase.

## Chờ chủ dự án

> Danh sách duyệt theo lô (ADR-0014 bộ quy ước mục 2.6). Lệnh `!` gõ RIÊNG từng dòng trong Claude Code, theo thứ tự.

- Duyệt + gộp PR của máy: agent tự làm bằng `duyet-pr.py ... --gop` chạy ĐỨNG RIÊNG (ADR-0024, bộ quy ước v13.47.0; làn C = `--da-ra`
  + `--ra-doc-lap` của subagent opus). Hook trên máy đã là bản ADR-0024 (kiểm 06/12). Không còn PR chờ chủ dự án.
- Nhóm C còn mở (chi tiết ở mục dưới): O2 (khẩn), O4, O5, O6, O9. O10 XONG 03/12 (chủ dự án cài ffmpeg). O3 XONG (secret Cloudflare có trong
  Environment `production`, kiểm 03/12).

- 10/12: winget #496348 còn `OPEN`. 👤 Nghiệm thu icon trên máy Windows + điện thoại Android thật (HD-0163) ở bản phát hành kế.

## Hàng đợi task (làm từ trên xuống)

- **26/12 - CN5 ĐÚNG VAI TRÒ + "HỆ THỐNG CỦA TÔI"** (PR #223 nháp, rẽ từ CN4, CI xanh; ADR-0028): chọn hệ thống mình phụ trách, danh bạ mở vào phần đã chọn, thẻ trạng thái gộp. Lựa chọn
  lưu ở máy, đi theo ghép máy và sao lưu, không lên máy chủ. Quản trị đơn vị hết thấy mục Văn bản trống; vai trò không được nhập sổ hết thấy lối vào "Đưa văn bản lên". Test đối chiếu app với `quyen.json`.
  👤 (1) Duyệt ảnh `~/.local/share/tsumind/tsutmylink-bg0028/cn5/xem.html`; gộp theo thứ tự #222 rồi CN5, làn C. (2) Có cho lãnh đạo xem trạng thái hệ thống của người khác không (chưa quyết thì không làm).
  Dọn build: CHƯA (công cụ giữ 4,6 GB vì vừa ghi trong 120 phút), phiên kế chạy lại ở worktree `cn5-vai-tro`. Chưa kiểm: hai máy thật ghép TsuLink. Lệnh `chia_se` có quyền ở máy chủ nhưng app chưa có màn (không phải lỗi quyền). **Kế: CN6** (cần chủ dự án thao tác trên máy chủ chính thức).
- **26/12 - CN4 GIAO DIỆN APP** (PR #222, nháp, CI xanh kể cả cài thật trên Windows): hộp Đôn đốc hết co về 0 khi mở bàn phím (`AppDialog`), thanh thao tác một hàng trên ngăn hẹp, đầu trang cuộn theo danh sách
  trên màn nhỏ (`HeaderList`), chiều cao theo cỡ chữ; ma trận tự động khổ màn × cỡ chữ. 👤 Duyệt ảnh `~/.local/share/tsumind/tsutmylink-bg0028/cn4/xem.html` rồi mới gộp (làn C: rà độc lập trước khi gộp).
  Chưa kiểm: điện thoại thật, trang ghép thiết bị, hộp sao lưu. Bẫy: hộp thoại mới dùng `AppDialog`, không `AlertDialog`; danh sách trong `HeaderList` không tự đặt `controller`.
  Dọn build: worktree CN2 đã gộp. **Kế: CN5** (Opus; rẽ nhánh từ `cn4/giao-dien-app` nếu #222 chưa gộp; bắt đầu từ rà quyền theo `docs/api/quyen.json`, rồi ADR "Hệ thống của tôi").
- **26/12 - CN3 GIAO DIỆN QUẢN TRỊ** (PR #221, nháp): 👤 duyệt ảnh `~/.local/share/tsumind/tsutmylink-bg0028/cn3/xem.html` rồi mới gộp.
- **26/12 - CN2 ĐỔI TÊN "Tmy LINK"** (#220 đã gộp, ADR-0027; phiếu WEB-0054, HD-0287): giữ `ProductName` và thư mục dữ liệu.
- **26/12 - CN1 XONG PHẦN MÃ**: đăng nhập lại ở thẻ mới, không mất biểu mẫu; lỗi báo tại ô; không còn đường im lặng. 👤 Duyệt deploy Admin rồi tạo "Đơn vị thử nghiệm". (#219 đã gộp)
- **26/12 - BẮT ĐẦU TỪ ĐÂY: phiếu `BG-0028`, PLAN Phase CN1 → CN6 làm lần lượt tới khi hết.** CN1 sửa lỗi tạo đơn vị (0 đơn vị trên production, chưa lệnh nào ghi được), CN2 đổi tên
  "Tmy LINK" (bẫy: `ProductName` quyết định thư mục dữ liệu Windows), CN3 giao diện quản trị, CN4 giao diện app (Đôn đốc trên điện thoại), CN5 vai trò + "Hệ thống của tôi", CN6 nghiệm thu + phát hành.
- **26/12 - NGƯỜI DUYỆT CHO DEPLOY PRODUCTION (PR #217, làn C (workflow, Environment, token), rà độc lập opus: 0 cao, 4 vừa đã sửa)**: Environment `production-may-chu`
  cho API + trang quản trị; token `tsutmylink-ci-may-chu-20261226` (id `856d6dbe98f421fc41ca5ee4a32c1a1b`, Workers Scripts + D1 + Workers Routes + Zone Read, hạn 24/01/2027).
  Chủ dự án đã duyệt, API và Admin deploy ĐẠT bằng token mới; token cũ `tsutmylink-ci-quantri` đã thu hồi, secret cũ đã xoá, sổ hạn đã sửa. Nghiệm thu production: 👤 chạy `nghiem-thu-chinh-thuc.mjs` (mục 3a), đã thử đủ hai bước kèm khôi phục ở máy cục bộ.
- 26/12 - phiếu `BG-0027`, đã thay bằng `BG-0028` (nghiệm thu máy chủ chính thức; việc chờ 👤, thứ tự làm tiếp, bẫy). Dọn build: ~4 GB (worktree đã gộp, bản build tạm).
- **25/12 - MÁY CHỦ CHÍNH THỨC ĐÃ CHẠY** (`api-tmylink.tsumind.com`, #205-#207), 0 đơn vị; trang quản trị production đã nối. CHƯA nghiệm thu, CHƯA nhận dữ liệu thật:
  còn đủ các dòng `[ ]` cuối `docs/phap-ly/MAU-THOA-THUAN-XU-LY-DU-LIEU.md`. 👤 đang tạo "Đơn vị thử nghiệm" ở `quantri-tmylink.tsumind.com` và đo đăng nhập lại sau 15 phút
  (ADR-0020 mục 2.6).
- **26/12 - NGỪNG SỬ DỤNG ĐƠN VỊ N1-N5 XONG** (#209-#212): ngừng, mở lại, xuất ZIP mã hoá để trao (`server/scripts/xuat-don-vi.mjs`), xác nhận trao, tự xoá lúc 02:30 khi đủ 90 ngày.
  Quy trình `API-HA-TANG.md` mục 5a, mẫu `docs/phap-ly/MAU-BIEN-BAN-XOA-DU-LIEU.md`. Nghiệm thu staging 60/60. 👤 xem lại các số trong ngoặc vuông ở Điều 5 thoả thuận mẫu.
  **Kế**: nghiệm thu production bằng "Đơn vị thử nghiệm" (chờ 👤 tạo) ⇒ người duyệt cho Environment `production` (tách Environment riêng cho API + trang quản trị,
  cần token triển khai mới; website vẫn tự lên).
- **26/12 - TRANG QUYỀN RIÊNG TƯ CHẾ ĐỘ ĐƠN VỊ ĐÃ LÊN** (#214, rà độc lập 3 lượt): `/rieng-tu-don-vi/`; bộ đếm có băm IP dọn mỗi ngày; `quan_tri` không còn đọc nhật ký về đơn vị khác,
  không có nút xuất JSON. Nghiệm thu staging bản đủ (tệp 30 MiB: lên 3,1 giây, xuống 1,7 giây) 60/60, không gặp lại lỗi 500. **Trước đơn vị thật thứ hai**: vai trò riêng cho quản trị đơn vị (PLAN).

- **24/12 - TT6 mốc A1 (PR #174) + A2 (PR #175, `14b1b8e`) ĐÃ GỘP, staging nghiệm thu ĐẠT** (`nghiem-thu-thu.mjs`: gửi/tải/xoá tệp, 30 MiB lên 4,6 giây, xuống 1,9 giây;
  gói Free đủ, số đo ở PLAN TT6). A2 rà opus 4 lượt; lượt 2 bắt được đường xoá nhầm tệp vừa chốt do chính bản sửa lượt 1 ⇒ test đột biến 6/6.
  Bộ kiểm ZIP chung app + máy chủ đã siết (EOCD lùi, trùng tên): app đã cài chỉ có bản vá ở lần phát hành kế.
  **Mốc B (nhánh `tt6/moc-b-loi-app`)**: lõi `tmylink-sync` - hàng tệp chờ gửi và bản đệm tệp trong kho mã hoá (lược đồ bản đệm 3), gửi/tải song song với đồng bộ,
  mất quyền ⇒ nội dung rời máy trong cùng giao dịch; bài `tep_dinh_kem_giua_cac_may` với máy chủ cục bộ ĐẠT.
  👤 Production (khi dựng): chủ dự án tự sinh + cất `KEK_TEP` (runbook API-HA-TANG mục 2 điểm 8 - mất KEK là mất mọi tệp).
  **Mốc B ĐÃ GỘP (PR #176, `0cdd50e`, rà opus 3 lượt).** **Mốc C ĐÃ GỘP (PR #177, rà opus 3 lượt)**: cầu FFI, khu tệp ở chi tiết văn bản Đơn vị (đính kèm, chờ
  gửi/bị từ chối, mở, lưu ra máy, xoá), kẹp giấy ở danh sách hai chế độ, dung lượng ở Cài đặt và trang quản trị, kênh chọn tệp theo luồng của Android.
  👤 Nghiệm thu máy thật (staging): Windows đính kèm một PDF, điện thoại Android mở được, tài khoản ngoài phạm vi không thấy.
  **TT7 mốc A (nhánh `tt7/moc-a-dua-du-lieu`)**: trang "Đưa văn bản lên đơn vị" (văn bản, rồi tệp đính kèm). ĐÃ GỘP (PR #178, `ad6c2fd`, rà opus 2 lượt).
  **TT8 mốc A (nhánh `tt8/chan-mat-va-muc-khoa`)**: W7 chặn chữ mật ở ô nhập, W2 nơi giữ khoá thiết bị (lược đồ V7), nạp bản sao lưu lược đồ cũ,
  thế hệ `seq` sau khôi phục, 5 góp ý thấp của PR #178. ĐÃ GỘP (PR #179, `8d769f0`, rà opus 2 lượt), staging nghiệm thu 49 mục ĐẠT.
  **TT8 mốc B ĐÃ GỘP (PR #180, rà opus 2 lượt)**: sao lưu/khôi phục theo luồng (định dạng v2), ảnh chụp nhanh gần 10 lần, tải thử 20.000 văn bản ĐẠT (số đo ở PLAN TT8).
  **TT8 mốc C ĐÃ GỘP (PR #181)**: diễn tập trong bộ test + sổ tay `DIEN-TAP-DON-VI.md`; dữ liệu cũ mất sạch ⇒ khôi phục thu hồi mọi thiết bị.
  **TT8 mốc D ĐÃ GỘP (PR #182, `ba1428b`, rà opus 3 lượt)**: rà máy chủ toàn hệ, trần theo số lệnh, niêm phong khi chuyển đơn vị, công cụ thử xâm nhập ma trận quyền.
  **TT8 mốc E (PR #183) và F (PR #184) ĐÃ GỘP**: sửa hết phát hiện rà app + giao thức; trang `/kich-hoat/`, `/quan-tri-don-vi/`.
  Phần TT8 còn lại chờ chủ dự án (pháp lý O6, thí điểm O8).
  **VB1 mốc A ĐÃ GỘP (PR #185, `51c397c`, rà opus 3 lượt)**: thùng rác ở máy chủ (ADR-0023). **Mốc B ĐÃ GỘP (PR #186, `b732d36`,
  rà opus 2 lượt)**: app xoá + hoàn tác, màn thùng rác, chọn nhiều văn bản. Phase VB1 xong, staging nghiệm thu ĐẠT.
  **VB2 mốc A ĐÃ GỘP (PR #187, `99f79af`, rà opus 2 lượt)**: lịch sử sửa ở máy chủ (ADR-0024, lược đồ V9). **Mốc B ĐÃ GỘP (PR #188, `63d211d`)**: app xem lịch sử;
  kèm sửa ba khe nhỏ của thùng rác. Staging nghiệm thu VB2 ĐẠT 59 mục.
  **VB3 ĐÃ GỘP (PR #189, `111769f`, rà opus 3 lượt)**: xuất sổ đăng ký `.xlsx` và `.pdf` theo Phụ lục IV Nghị định 30/2020/NĐ-CP (ADR-0025). 583 test app + 4 bài nhiều thiết bị ĐẠT.
  Dọn build: ~5 GB (8 worktree đã gộp). Bước kế: UI-51 (chờ bộ quy ước), P12 và các mục 👤; bản phát hành kế mang VB2-VB3 (chế độ Trên máy có xuất sổ).
  Bản in thử sổ đăng ký: chủ dự án đã xem 25/12. Quyết định 2279/QĐ-TTg (18/11/2026) giao sửa Nghị định 30/2020 ⇒ có bản mới thì đối chiếu lại mẫu.
  👤 Diễn tập phần cần đăng nhập/máy thật (danh sách ở `DIEN-TAP-DON-VI.md` mục 2).
  **KP0 (nhánh `kp0/khong-dong`, ADR-0026)**: chủ dự án chốt 0 đồng ⇒ bỏ giả định gói trả phí. Trần lệnh ngày 3.000/máy, 5.000/đơn vị; khôi phục chia nhiều ngày;
  bỏ hai chỉ mục (lược đồ V10); IP có phiên hợp lệ 600/phút. ĐÃ GỘP (PR #191 `64af1fb`, PR #192; rà opus 4 lượt).
  Nghiệm thu sau #191 trượt 1 mục (tệp sao lưu bị sửa vẫn báo thành công khi bản đúng đã nạp sẵn), sửa ở #192 (`d7b6615`), chạy lại ĐẠT trọn. Hai điểm nhỏ còn lại (app báo khi bị hoãn gửi; nạp thử chen lượt chuyển) ĐÃ GỘP (PR #194 `041f377`, rà opus 2 lượt);
  staging: mọi mục đạt với tệp 1 MiB, bài 30 MiB chưa chạy được vì đường tải lên tới `tsumind.com` chậm (PLAN KP0). Còn: phiếu gửi bộ quy ước
  XD-0101 (luật tần suất ở tầng ngoài, cần trước khi ra mắt) và HD-0272 (hoàn thiện an toàn thông tin).
  **TT5 phần còn thiếu ĐÃ GỘP (PR #197, `3bb679f`, 25/12, rà opus 2 lượt; staging đạt 59 mục với tệp 1 MiB)**: đơn vị tự đổi lịch nhắc + ngày lễ ở trang quản trị; đôn đốc nhiều văn bản một lần trong app. TT5 chỉ còn FCM (chờ O7).
  **Pháp lý O6, bản nháp (25/12, PR #201 và #202 ĐÃ GỘP, rà opus 2 và 3 lượt)**: `docs/phap-ly/` gồm căn cứ, mẫu thoả thuận, tài liệu kỹ thuật cho hồ sơ. 👤 Luật An ninh mạng 2025
  Điều 25 khoản 3 (lưu dữ liệu tại Việt Nam) và NĐ 356/2025 Điều 21-22 (dịch vụ có điều kiện) có thể ảnh hưởng cách vận hành máy chủ đơn vị. **Chủ dự án quyết 25/12:
  không gửi câu hỏi, hồ sơ cho cơ quan** (phiếu HD-0282 sang bộ quy ước, HD-0283 sang website chính); **chọn cách vận hành A**, cho đưa dữ liệu thật lên khi production dựng xong và đủ các dòng cuối mẫu thoả thuận.
  Production: D1 và hai kho R2 đã tạo (trống). 👤 Chờ: chạy `server/scripts/tao-khoa-production.sh` rồi cất khoá ngoại tuyến. Kế tiếp agent làm: ngừng sử dụng một đơn vị. Cùng nhánh: xoá tài khoản đơn vị (lược đồ V11), dọn thiết bị thu hồi quá 90 ngày, thanh chọn nhiều gọn ở 360 px.
  **Xoá dữ liệu cá nhân (#201, #202)**: xoá tài khoản đơn vị, dọn thiết bị thu hồi 90 ngày, kho cũ sau khôi phục tự xoá 30 ngày, nhật ký trang quản trị không ghi họ tên.
  Staging 25/12 ở `ae47d5c`: API nghiệm thu ĐẠT 59 mục (tệp 1 MiB), trang quản trị deploy tay cùng bản. Lượt đầu có MỘT lần tải tệp lên trả 500 sau 49 giây, chạy lại đạt,
  chưa rõ nguyên nhân (mạng tải lên khoảng 20 KB/giây, ngay sau khi deploy); gặp lại thì xem log Worker. Bài 30 MiB vẫn chờ mạng.
  **QT7 rà toàn luồng danh bạ ĐÃ GỘP (PR #198, `bba03cb`, 25/12)**: 0 cao, 5 vừa đã xử lý; app hiện ngày phát hành + cảnh báo quá 14 ngày. 👤 Trước bản danh bạ
  production đầu tiên: sinh CẶP khoá ký (có dự phòng ngoại tuyến) (runbook `KHOA-KY-DANH-BA.md` mục 3).
  Staging 25/12: Worker ký và trang quản trị deploy tay từ `bba03cb` (CI chỉ tự deploy API), kiểm ngoài đạt; bản danh bạ thử vẫn kiểm được chữ ký. 👤 Mở
  `quantri-tmylink-thu.tsumind.com` thử biểu mẫu "Lịch nhắc" ở trang đơn vị. Dọn build: ~4,8 GB (4 worktree đã gộp + bản dựng).
  **Bước tiếp**: phần tự làm được còn bài tệp 30 MiB khi mạng thông (PLAN KP0) và thanh nút chọn nhiều ở 360 px; phần pháp lý/website của QT7, TT8 đi cùng bản phát hành.
  Mốc B (gỡ TsuLink) HOÃN tới lần phát hành đầu tiên có chế độ Đơn vị (lý do ở PLAN TT7). 
  👤 Nghiệm thu mốc A trên máy đang có dữ liệu thật: tài khoản văn thư staging, đưa vài văn bản có tệp lên, bấm lần hai không tạo bản trùng.

- **24/12 - TT5 mốc B3c (Android chạy nền) ĐÃ GỘP (PR #172, `5e80fc7`)**: WorkManager 15 phút, khoá độc quyền bản đệm ở lõi Rust,
  plugin nội bộ kênh khoá thiết bị, `device_key.locked` (chi tiết PLAN TT5). Máy này không có JDK/NDK ⇒ Kotlin + APK chỉ kiểm ở CI. Rà sâu
  GitHub 24/12 lượt 2: 0 vi phạm (lượt trước báo thiếu `tsuguard` vì PATH không có `~/.cargo/bin`).
  👤 Nghiệm thu trên điện thoại Android thật (bản staging): đóng app, đôn đốc ⇒ có thông báo sau khoảng 15 phút khi máy đang mở khoá.
  Rà opus 3 lượt, CI xanh (APK, test Kotlin, Windows).
  **Bước kế: mốc C FCM (chờ 👤 O7)**; O7 chưa có ⇒ TT6 đang làm ở nhánh `tt6/moc-a-tep-may-chu`
  (worktree `~/worktrees/TsuTmyLINK/tsutmylink/tt6-moc-a`).

- **24/12 - TT5 mốc B3b (Windows khay) ĐÃ GỘP (PR #170, `212cd17`)**: HD-0254 XONG (repo đã ở `~/projects/TsuTmyLINK/tsutmylink`). Khay,
  một bản app, khởi động cùng Windows, khoá ngay khi ẩn (chi tiết PLAN TT5). `tray_test.dart` 19 ca, `update_draft_test.dart`
  thêm 2 ca (thử ngược đỏ); rà opus 4 lượt: 1-3 ĐẠT CÓ GÓP Ý ⇒ sửa hết, lượt 4 ĐẠT; CI xanh trên `817701a` (toàn bộ test app, MSVC, kiểm cài thật). Rà sâu GitHub định kỳ: 0 cảnh báo quá hạn, máy thiếu `tsuguard`.
  Dọn build: 0 GB (còn 0,07 GB, công cụ giữ vì mới ghi trong 120 phút).
  👤 Nghiệm thu khay trên máy Windows thật (bản dựng staging), kèm bộ cài `/S` khi app đang ẩn ở khay (CI chưa phủ). **Bước kế: B3c Android WorkManager.**

- **24/12 - TT5 mốc B3a ĐÃ GỘP (PR #166, `2d5b5c9`)** - chi tiết B3a: B3 chia B3a/B3b/B3c (chi tiết PLAN TT5). B3a: lõi Rust
  `BanDem::don_nhac_cu` (nhắc > 60 ngày, gọi mỗi lượt nối) + 3 test (dọn nhắc, > 100 mã chia lô + nối lại gửi lại, `4400` lùi dần); app
  `unit_alerts.dart` (thông báo chỉ số đếm, kênh `unit_nudges`, lịch cục bộ dự phòng 14 ngày, khử trùng lặp `(van_ban, moc, ngay)`), thẻ "Bật
  thông báo". PR #166: rà opus lượt 1 KHÔNG ĐẠT (1 cao, 3 TB, 4 thấp) ⇒ sửa hết (mã thông báo theo ngày dùng chung, chỉ huỷ ô còn chờ, `close()`
  chờ lượt dở, sổ gắn tài khoản...; chi tiết PLAN); lượt 2 ĐẠT CÓ GÓP Ý (1 TB, 4 thấp) ⇒ sửa hết. `cargo test -p tmylink-sync` + clippy ĐẠT;
  `unit_alerts_test.dart` 21/21 (thử ngược đỏ); toàn bộ test app 452/452 (bản lượt 1), nhóm Đơn vị/thông báo 189/189 (bản lượt 2).
  **Bước kế: B3b Windows khay**, rồi B3c Android WorkManager (cần kênh khoá thiết bị ở engine nền + chặn hai `UnitSync` cùng bản đệm).

- **23/12 - TT5 mốc B2 (giao diện) trên nhánh `tt5/moc-b2-giao-dien`**: nút Đôn đốc + hộp chọn người nhận, bảng biên nhận phương án A, thẻ
  đôn đốc gửi cho mình (Đã xem/Phản hồi), thẻ Nhắc việc ở màn chính (chi tiết PLAN TT5). Máy đã có lại Flutter 3.50.3 ghim
  (`~/.local/share/flutter-3.50.3`) ⇒ test app chạy được ở máy. Test Đơn vị + golden + l10n ĐẠT. **Bước kế: B3 chạy nền** (thông báo cục bộ,
  khay Windows, WorkManager, lịch cục bộ dự phòng, dọn nhắc > 60 ngày, góp ý thấp B1).

- **23/12 - TT5 mốc B1 (lõi Rust) ĐÃ GỘP (PR #163, `5b446d1`; rà opus lượt 2 ĐẠT CÓ GÓP Ý 0 cao/0 TB, 4 thấp ⇒ ghi PLAN B3)**: `Kieu::Nhac`/`DonDoc`, lược đồ bản đệm 2 (bỏ con trỏ ⇒
  tải lại ảnh chụp, giữ hàng đợi lệnh), `BanDem::cho_bao_da_toi`, `dung_da_toi`, vòng WebSocket gửi `da_toi` (giãn `NHIP_DA_TOI` 3 giây,
  `da_bao` theo kết nối). Test: 3 test đơn vị + `ws_bao_da_toi_cho_nhac_don_doc_cua_minh` (máy chủ giả); `cargo test -p tmylink-sync`, clippy
  sync + FFI ĐẠT. FFI không đổi (`records("nhac"|"don_doc")`, `enqueue("don_doc", null, ...)` dùng được ngay).
  PR #161 (đồng bộ v13.126.1) ĐÃ GỘP `46ec44e` - dòng "PR #161 CHỜ" bên dưới đã hết hiệu lực. Tài khoản máy: chủ dự án sửa
  `tai-khoan-may.tsv` login agent ⇒ `tsumind-dev` (HD-0251 bước 1), `kiem-tai-khoan-may.sh` OK.
  **Bước kế: B2 giao diện** (bố cục bảng biên nhận phương án A đã chốt), rồi B3 chạy nền.

- **23/12 - Đồng bộ bộ quy ước `v13.126.1` + phiếu XD-0088 / HD-0243 / HD-0248** (nhánh `chore/dong-bo-quy-uoc-13126`): `org_workspace` khai
  trong `network-egress.json` (ADR-0044 đã ban hành ⇒ cổng egress ĐẠT); ADR-0022 mục 2.11 đối chiếu W1-W8 - còn thiếu W2 (máy chủ chưa ghi mức
  bảo vệ khoá từng thiết bị), W4 (TT6), W5 diễn tập, W7 app chặn trước khi gửi, W8 (TT7) ⇒ ghi PLAN TT8; test Dart bản phát hành không gọi máy
  chủ thử; `build.ps1` so FileVersion dạng số (KN-0026). HD-0243 đã đúng sẵn. HD-0248: quét web ĐẠT, còn MỞ mục `scoop bucket add`.
  Phát hành bản có chế độ Đơn vị vẫn chờ 👤 ADR-0044 mục 2.3 (nơi lưu dữ liệu, hợp đồng xử lý dữ liệu, đánh giá tác động).

- **23/12 - TT5 mốc A (máy chủ) ĐÃ GỘP (PR #159, `90ecec1`)**: lịch nhắc ở Alarm DO theo giờ VN (ngày làm việc + ngày lễ, mốc rơi ngày nghỉ gửi sớm,
  dồn mốc ⇒ mốc gấp nhất, `tong_hop` cho lãnh đạo), một Alarm cho sao lưu + nhắc (DO cũ không mất lượt sao lưu), lệnh `don_doc`/`xac_nhan_da_xem`/
  `phan_hoi_don_doc`, WebSocket `da_toi` (≤ 30/phút/kết nối), đồng bộ thêm `nhac`/`don_doc`. 13 test mới, 143/143 ĐẠT; rà opus lượt 1 ĐẠT CÓ GÓP Ý
  (2 TB, 6 thấp) ⇒ sửa hết; lượt 2 ĐẠT. CI xanh; `api.yml` deploy staging; `nghiem-thu-thu.mjs` thêm 7 mục TT5 ⇒ ĐẠT toàn bộ. AKB
  `LES-20261223-1903-4ef3` (một Alarm cho nhiều lịch). Dọn build: ~0,42 GB (`server/node_modules`).
  **Bước kế: TT5 mốc B (app)** - thông báo cục bộ ẩn nội dung trên màn khoá, nút Đôn đốc/Đã xem/Phản hồi, bảng biên nhận + "Chưa nhận" (2 giờ),
  gửi `da_toi`, Windows chạy nền ở khay, WorkManager 15 phút, lịch cục bộ dự phòng; cần 👤 chọn bố cục bảng biên nhận TRƯỚC khi viết.
  Mốc C (FCM) chờ 👤 **O7** (dự án Firebase chỉ FCM + tài khoản dịch vụ vào `tsu-kv`). TT4 + TT2 mốc B vẫn chờ 👤 nghiệm thu staging.

- **23/12 - PH-KE2 XONG: `v26.12.2301` ĐÃ CÔNG BỐ (Latest)** (chủ dự án ủy quyền tự làm hết): PR #155 nâng phiên bản ⇒ thẻ ký trên `3cb6e19` ⇒
  run 51301545673 (Environment `release` duyệt qua `duyet-moi-truong.py`, rà độc lập opus ĐẠT) ⇒ Release nháp 16 tệp; agent kiểm SHA-256 13/13,
  `gh attestation verify` 4 tệp chính ĐẠT (máy không có cosign); thêm "Có gì mới" vào ghi chú rồi công bố. `kenh-phat-hanh` chạy sau công bố
  (bản kê `versions.json`); `kenh:cai` release=26.12.2301 (PR website). Nguyên nhân Release/website đứng ở 1201 từ 12/12: phát hành chỉ kích
  hoạt bằng thẻ `v*` sau commit nâng phiên bản thủ công, sau PH-KE không Phase nào giữ "bản kế", hướng chuyển sang TT0-TT8 (21/12) ⇒ 75 commit
  chưa phát hành. XD-0088 chỉ chặn bản có đăng nhập (TT8). Phiếu bộ quy ước **HD-0243** (tự phát hành: lịch + trần trễ 7 ngày + bản vá bảo mật
  24 giờ + đồng bộ kênh sau công bố) ĐÃ GỬI, chờ phiên điều phối (không có phiên mở để nhắn). Máy hiện không có Flutter ⇒ test app chạy trên CI.
  Scoop XONG (scoop-bucket PR #72 gộp: 0401 ⇒ 2301, gỡ khoá cập nhật bản Scoop đã cài); website Tải về + bản kê `versions.json` = 2301 (kiểm live).
  Còn: winget #496348 (OPEN, bản 0401), excavator bucket vẫn đỏ (LO-0029 mở), 👤 nghiệm thu HD-0163 + thử cập nhật một chạm 1201 ⇒ 2301 trên máy thật.

- **23/12 - TT4 mốc D ĐÃ GỘP (PR #153, `3ca01b0`)**: giao diện chế độ Đơn vị theo vai trò (bố cục phương án A chủ dự án chốt), công tắc chế
  độ, chip trạng thái + "Chưa gửi", dải cảnh báo; test tích hợp `hai_thiet_bi.rs` luồng 4 vai trò + Phó chủ tịch với máy chủ local (job
  `dong-bo.yml`). Rà opus 2 lượt: lượt 1 KHÔNG ĐẠT (1 cao: PCT tạo văn bản bị `khong_du_quyen`; 5 TB; 4 thấp) ⇒ sửa hết; lượt 2 ĐẠT CÓ GÓP Ý ⇒
  sửa (đồng hồ giả UTC, chip người không rõ, báo khi chế độ dừng). CI lượt 1 đỏ vì test chạm RL_IP 429 ⇒ chờ mỗi bước 90 giây ⇒ xanh toàn bộ.
  AKB `LES-20261223-1608-47d7` (đồng hồ giả UTC khi quy đổi giờ VN), `LES-20261223-1608-30a8` (test chung IP chờ quá cửa sổ RL_IP).
  Để sau: `UnitPerson.active` luôn đúng với vai trò không quản trị (ghi PLAN, TT5/TT6). Phiếu `20261223_XD-day-github-truoc-chuyen-may` ĐÓNG.
  Dọn build: ~0,92 GB (23/12).
  **Bước kế**: 👤 nghiệm thu TT4 trên staging (luồng thật 4 vai trò, 2 Windows + 1 Android: văn thư nhập ⇒ lãnh đạo giao ⇒ công chức thấy ngay,
  cập nhật tiến độ ⇒ lãnh đạo thấy ngay; kèm hộp xác thực Android thật, Windows có TPM) - đạt thì đánh `[x]` Phase TT4 rồi sang TT5. Bản dựng thử:
  `--dart-define=TMY_UNIT=staging`.

- **23/12 - TT4 mốc C ĐÃ GỘP (PR #150)**: `UnitRepository` (lớp dữ liệu chế độ Đơn vị bọc `UnitSync`,
  phủ "Chưa gửi"/lệnh bị từ chối, xác thực lại khoá Android, thu hồi ⇒ xoá phần đơn vị, kho Trên máy không đụng), `UnitSyncActivator`,
  Android `device_key.authenticate` (BiometricPrompt mạnh API 30+, Keyguard 26-29), kéo HTTP 6 giờ (mốc bền trong bản đệm). Rà opus lượt 1
  ĐẠT CÓ GÓP Ý (8 mục) ⇒ sửa ở `6b26d5d`; lượt 2 ĐẠT CÓ GÓP Ý (3 mục thấp) ⇒ sửa 2 (kéo hỏng không chặn WebSocket, không đè `revoked`), mục 3 chuyển mốc D: giao diện cho `authRequired`/`reauthenticate`, chuỗi riêng cho `device_key.auth_weak` (dùng mật khẩu/PIN màn khoá hoặc sinh trắc mạnh), `keyLost`, `revoked` (báo rồi về Trên máy), `replaced`. Toàn bộ test app + `cargo test -p tmylink-sync` + clippy ĐẠT ở máy. Kotlin chỉ kiểm được trên CI;
  👤 nghiệm thu hộp xác thực trên Android thật (máy chỉ có mở khoá khuôn mặt lớp 2 ⇒ phải hiện lựa chọn PIN). CI 21/21 xanh (APK biên dịch Kotlin, Windows, CNG). Kèm PR #151 (vá `domutils` high: `overrides` css-select 7.0.0, lockfile npm 11 giữ `libc`; AKB `LES-20261223-0847-12a2`; gỡ override khi svgo nhận css-select ^7). Dọn build: ~7,61 GB (23/12). **Bước kế: TT4 mốc D**
  (phác bố cục giao diện theo vai trò để 👤 chọn TRƯỚC khi viết).

- **23/12 - TT4 mốc B ĐÃ GỘP (PR #148)**: khoá thiết bị Windows (crate `tmylink-khoa`, CNG TPM ⇒ KSP, `unsafe` chỉ `cng.rs`, job CI
  `khoa-windows` chạy CNG thật) + Android (`DeviceKey.kt`, Keystore/StrongBox ⇒ TEE, màn khoá bắt buộc, xác thực hạn 4 giờ); FFI
  `device_key.rs`, `unit_activation_code`, `unit_qr_scan_luma`; App Link `.UnitActivationLink` bật theo `TMY_UNIT`, `assetlinks.json`;
  `RustUnitActivator` (PIN kiểm trong `activate`, dọn khi lỗi, hồ sơ `confirmed`, `UnitSavedOnServerOnly`) + `UnitActivationPage`; T53.
  Rà opus ĐẠT CÓ GÓP Ý ⇒ đã sửa hết. CI: 3 lỗi đã sửa (Gradle `java.util` ⇒ import, cổng egress đọc nhầm regex ⇒ `Regex.escape`,
  aws-lc-sys cần NASM ⇒ `AWS_LC_SYS_PREBUILT_NASM=1`). `network-egress.json` vẫn chờ `XD-0088`.
  **Bước kế: TT4 mốc C** (`UnitRepository` bọc `UnitSync`, ký qua `DeviceKeyStore`; `device_key.auth_required` ⇒ hỏi xác thực lại;
  hồ sơ `confirmed: false` ⇒ chưa đồng bộ; kéo HTTP 6 giờ; thu hồi ⇒ về Trên máy). 👤 nghiệm thu Windows có TPM + Android thật cuối TT4.
  Dọn build: ~0,57 GB (23/12; `target` 7,5 GB giữ vì mới ghi < 120 phút - dọn ở phiên sau).

- **22/12 - TT4 mốc A ĐÃ GỘP (PR #147, `c143d35`)**: lệnh `cap_nhat_tien_do`, `hoan_thanh`, `mo_lai`, `huy_viec`, `doi_han`,
  `phan_cong_trong_bo_phan`, `de_nghi_gia_han`, `duyet_gia_han` (gia hạn nhúng `van_ban.gia_han[]`); điều kiện quyền mới `xu_ly` (chủ trì/phối hợp,
  KHÔNG chia_se). 130 test ĐẠT; rà opus 2 lượt ĐẠT CÓ GÓP Ý, đã sửa hết; staging `bb947733` nghiệm thu ĐẠT. AKB `LES-20261222-2229-49a7`
  (nghiệm thu chạy > 3 lần/15 phút ⇒ 429 kích hoạt). Production API chưa dựng (không đổi).
  **Bước kế: TT4 mốc B** (nhánh `tt4/moc-b-khoa-thiet-bi` đã tạo từ main). Thiết kế đã khảo sát:
  - Chế độ Đơn vị CHỈ bật ở bản dựng có `--dart-define=TMY_UNIT=staging` (phiếu bộ quy ước `XD-0088` còn MỞ); bản phát hành tắt.
  - Windows: crate Rust mới (vd. `crates/tmylink-khoa`, chỉ `cfg(windows)`) bọc CNG qua `windows-sys` 0.61.2 (đã có trong Cargo.lock, chỉ thêm
    feature `Win32_Security_Cryptography`): `NCryptCreatePersistedKey` P-256 ở `MS_PLATFORM_CRYPTO_PROVIDER` (TPM) ⇒ lùi `MS_KEY_STORAGE_PROVIDER`;
    xuất `BCRYPT_ECCPUBLIC_BLOB` ⇒ dựng SPKI DER; `NCryptSignHash` trên SHA-256 ⇒ r||s 64 byte; `NCryptDeleteKey` khi thu hồi. `unsafe` gói
    trong một mô-đun (crate `tmylink-ffi/src/api` cấm unsafe). Không có máy Windows ở đây ⇒ `cargo check --target x86_64-pc-windows-msvc` + CI Windows.
  - Android: `DeviceKey.kt` + MethodChannel `com.tsumind.tmylink/device_key`: Keystore EC secp256r1 `SHA256withECDSA`, StrongBox nếu có, bắt buộc
    màn khoá an toàn, `setUserAuthenticationParameters(<thời hạn>, DEVICE_CREDENTIAL|BIOMETRIC_STRONG)` (API 30+; cũ hơn dùng ValidityDuration) +
    `setUnlockedDeviceRequired` - đồng bộ ký mỗi ~8 phút nên không đòi xác thực mỗi lần ký; ghi lựa chọn vào THREAT_MODEL T53.
  - Màn kích hoạt: dùng lại `ScanQrPage` (quét QR Rust thuần `qrScanLuma`); liên kết QR `https://tmylink.tsumind.com/kich-hoat#<MÃ>` (mã 12 ký tự
    Crockford, chuẩn hoá như `server/src/khoa-thiet-bi.ts` `chuanHoaMa`); màn xác nhận họ tên + tên đơn vị (`unitActivate`); bắt buộc khoá app (PIN
    sẵn có `features/lock`). App Link + `site/.well-known/assetlinks.json`. `network-egress.json`: khai miền API khi `XD-0088` trả lời (ghi rõ trong PR).
  - Mốc D (giao diện theo vai trò) cần 👤 chọn bố cục trước khi viết.

- **22/12 - TT3 XONG (mốc B gộp qua PR #146)** (nhánh `tt3/moc-b-tmylink-sync`): crate `tmylink-sync` + FFI `unit_sync.rs` + fuzz
  `sync_message` (CI ĐẠT) + workflow mới `dong-bo.yml` (hai thiết bị với máy chủ local mỗi PR, ĐẠT). **Nghiệm thu staging: p95 223 ms**
  (30 mẫu), ngoại tuyến + mạng chập chờn áp đúng một lần. Rà opus độc lập ĐẠT CÓ GÓP Ý ⇒ sửa ở `620027e` (race gộp lệnh, thu hồi, thứ tự
  `Stopped`, hạn đọc, `phien_ban_la`, DER 64 byte) ⇒ rà lại ĐẠT. Chuyển TT4: kéo HTTP định kỳ để dời con trỏ khi ít việc. Máy mới vẫn
  thiếu nightly + cargo-fuzz (fuzz chạy trên CI). **Bước kế: Phase TT4** (app chế độ Đơn vị - Sonnet, Opus rà).

- **22/12 - TT3 mốc A (máy chủ) XONG mã + nghiệm thu staging** (nhánh `tt3/dong-bo-may-chu`): `GET /v1/thay-doi` (lọc quyền, `thu_hoi` chỉ tới
  người từng thấy qua `thay_doi.pham_vi`, `den` tiến qua thay đổi không thấy), `GET /v1/anh-chup` (con trỏ mờ, `seq` cố định), `GET /v1/ws`
  Hibernation (Bearer trên yêu cầu nâng cấp - ĐỔI đặc tả, bỏ thông điệp `xac_thuc`; tối đa 2/thiết bị; đóng 4000/4400/4401/4408/4409), nén
  `thay_doi` > 30 ngày, `410` khi quyền đổi (`quyen_seq`) hoặc con trỏ < điểm nén; mở lệnh `giao_viec`/`phan_phoi`/`chia_se`; `quyen.json` thêm
  `xem.bo_phan` + `xem.don_vi`; `RL_KEO`. 119 test + typecheck + lint ĐẠT (sau góp ý rà opus PR #144). Staging `d41cded6` deploy từ máy: `do-tre-thu.mjs` ĐẠT, **p95 135 ms**
  (gửi lệnh ⇒ máy kia nhận, 50 mẫu); `nghiem-thu-thu.mjs` vẫn ĐẠT. Hạn chế đã ghi PLAN: bản sao lưu V3 không nạp vào DO V4 (⇒ TT8).
  **ĐÃ GỘP PR #144** (rà opus ĐẠT CÓ GÓP Ý, đã xử lý; staging `4378a6ad` p95 182 ms). **Bước kế: TT3 mốc B** (crate `tmylink-sync` Rust: thông điệp có phiên bản, hàng đợi lệnh bền, áp vào
  bản đệm SQLCipher, thu hồi, nối lại lùi dần, fuzz bộ đọc, FFI `flutter_rust_bridge`; test hai thiết bị + máy chủ local, mất mạng ngẫu nhiên).
  TT2 mốc B vẫn chờ 👤 nghiệm thu trang quản trị (không chặn TT3).

- **22/12 - PR #143 thay Dependabot #134** (nhánh `deps/sqlite3mc-2-8-0`): sqlite3mc-src 208 (SQLite3MC 2.8.0) gốc + fuzz; 2.8.0 thêm lược đồ
  `aes256gcm` mặc định BẬT ⇒ bản vá thêm `-DHAVE_CIPHER_AES256GCM=0` + test `only_sqlcipher_scheme_is_compiled_in` (thử ngược đỏ). Tệp mẫu
  `kho-sqlite3mc-2.7.1.tmydb` sinh trước khi nâng; kiểm chéo SQLCipher 4.12.0 ĐẠT; phiếu `docs/security/ra-soat-sqlite3mc-2-8-0.md`.
  2.8.0 viết lại AES-CBC (AES-NI/ARMv8/BearSSL ct64): đã kiểm AES-NI + phần mềm; **👉 TRƯỚC bản phát hành Android kế: chạy
  `sqlite3mc_compat` + `store_encryption` + `kiem-cheo-sqlcipher.py` trên arm64** (nhánh ARMv8 chưa chạy). Rà opus ĐẠT CÓ GÓP Ý (đã xử lý).
- **22/12 - PR #142 (ĐÃ GỘP `09edd7b`) thay Dependabot #133 và #141** (nhánh `deps/rusqlite-0.44-sqlite3mc-208`): rusqlite 0.44 kéo libsqlite3-sys 0.41.0 ⇒ `[patch]`
  0.40.0 bị bỏ qua, kho dựng SQLite gốc không mã hoá (Store::open từ chối mở ⇒ CI đỏ, không lộ dữ liệu). Bản vá `third_party` lên 0.41.0,
  giữ bindings SQLite 3.54.1 (TMYLINK.md điểm 4), bước CI chặn `[patch]` không dùng, test khớp bindings, vet/deny ĐẠT. Rà opus ĐẠT CÓ GÓP Ý
  (đã xử lý). AKB `LES-20261222-1805-07fa`; phiếu `KN-0070` gửi bộ quy ước + tsuscan (tsuscan dùng cùng bản vá, rusqlite 0.43). Gộp xong ⇒
  đóng #133; #134 (sqlite3mc-src 208 chỉ ở fuzz) làm riêng theo quy trình nâng sqlite3mc (tệp mẫu trước, cả gốc + fuzz cùng lúc).

- **22/12 - TT2 mốc B XONG mã** (nhánh `tt2/moc-b-quan-tri-don-vi`, PR #139, phiếu `BG-0024`): `admin/worker/don-vi.ts` 10 đường gọi `QuanTriApi`
  qua binding `API` (chỉ staging), ánh xạ `chu` ⇒ hệ thống / `quan_tri` ⇒ tài khoản quản trị đơn vị qua `gan_don_vi` (D1 `0006`), trần thân 8 MiB
  chỉ cho khôi phục, tab "Đơn vị" + QR (`uqr@0.1.3`), THREAT_MODEL T63 + T65. Admin 249 test + typecheck + lint + build ĐẠT. Lệch phiếu: kiểm
  toán sau RPC không rào `TK_CON` (lý do trong `don-vi.ts`). Máy mới: đã thêm target `wasm32-unknown-unknown` (test admin chạy được).
  Rà opus độc lập ĐẠT CÓ GÓP Ý, đã xử lý ở `9b629ba` (trần 8 MiB chỉ khi email là `chu` + phiên nhạy, kiểm TRƯỚC khi đọc thân; hạ vai trò rời
  `quan_tri`/xoá tài khoản gỡ dòng gắn cùng lô; kiểm toán hỏng sau RPC ⇒ 200 + `kiem_toan: false`; hiện mã trước khi tải lại). 252 test.
  **ĐÃ GỘP PR #139 (`fbbe758`)**; staging deploy từ máy (D1 `0006` đã áp, phiên bản `0f07930e`); CI production đã áp `0006` + deploy (không `API`).
  **Bước kế 👤**: nghiệm thu trên `quantri-tmylink-thu.tsumind.com` - tạo đơn vị thử, cấp mã, kích hoạt (`server/scripts/nghiem-thu-thu.mjs`),
  gắn quản trị viên, thử khôi phục - và duyệt bố cục tab Đơn vị. Sau đó đánh `[x]` mục đầu Phase TT2, rà lại `/thu/*` (T62), dọn build.

- **22/12 - Rà soát sau cài lại máy (SSD hỏng 21/12)**: không mất việc. 9 tệp chưa theo dõi trên `main` là bản cũ của nhánh TT2 (đã dời ra
  thư mục tạm); nhánh `cuu/20261222-wip-tsutmylink` nằm gọn trong commit TT2 `b864572` (xoá được). Máy mới thiếu bộ công cụ ⇒ đã cài Node
  26.15.0 (`~/tools/node-v26.15.0-linux-x64`, kiểm SHA-256) + Rust 1.99.1 (rustup đã kiểm tổng); **Flutter 3.50.3 chưa cài** (cần trước TT4).
  Chạy lại test máy chủ trên máy mới: 100/100 + typecheck + lint ĐẠT. Đã gộp: **#137 (TT2 mốc A)**, #131 (wrangler), #135 (pub), #132
  (actions; rà opus ĐẠT). Còn #133 + #134 (cargo/sqlite3mc MAJOR, CI đỏ) ⇒ PR nâng cấp riêng. **Bước kế: TT2 mốc B theo phiếu `BG-0024`**
  (thiết kế đã chốt). Migration gỡ bảng passkey dời từ 0006 sang 0007 (0006 = `gan_don_vi`).

- **21/12 - TT2 mốc A (máy chủ) XONG** (nhánh `tt2/tai-khoan-kich-hoat-quyen`): bộ kiểm quyền mọi đối tượng (`quyen.ts`), kích hoạt thiết bị + phiên
  ES256 (`phien.ts`, `khoa-thiet-bi.ts`, D1 `0003`, DO lược đồ V3), cổng RPC `QuanTriApi` (`quan-tri.ts`) cho trang quản trị, `/thu/lenh` GỠ (T62),
  neo chuỗi kiểm toán + dọn 12 tháng, hàm chiếu chung cho ap/xung_dot/trung, lãnh đạo phụ trách tạo văn bản có giao việc. 99 test (ma trận quyền
  sinh từ quyen.json × bảng chân trị viết tay). Staging đã deploy từ máy (migration 0003 đã áp) + nghiệm thu ĐẠT 23/23. THREAT_MODEL T53/T54/T62/T63
  cập nhật, thêm T64. **Bước kế: TT2 mốc B** (giao diện trang quản trị + service binding `API` + gắn tài khoản quản trị ⇒ `quan_tri` đơn vị + nút
  khôi phục sau `/nhay/*`) - xem ghi chú đầu Phase TT2 trong PLAN. Dọn build: chưa (giữ `server/node_modules` cho mốc B).

- **21/12 - TT1 XONG** (nhánh `tt1/nen-may-chu-api`): `server/` (Worker `tsutmylink-api` + DO `DonVi` SQLite, D1 định tuyến, R2 sao lưu `age`),
  51 test trong runtime Workers, CI `.github/workflows/api.yml`, runbook `docs/runbooks/API-HA-TANG.md`, THREAT_MODEL T62-T63. Staging
  `api-thu-tmylink.tsumind.com` đã dựng từ máy (token tầng 1 workers), nghiệm thu `server/scripts/nghiem-thu-thu.mjs` ĐẠT 16/16. Sao lưu dùng
  **Alarm của DO** thay Cron (tài khoản gói Free đã hết 5 cron - AKB `LES-20261221-1352-c062`). Bí mật mới: `~/.config/tsumind/tsutmylink-api-thu.env`
  (`KHOA_THU`, `AGE_DANH_TINH_THU` - CHỈ staging, 600). `network-egress.json` dời sang TT4 (chờ `XD-0088`). **Bước kế: TT2.**
  Dọn build: ~0.5 GB (site; giữ `server/node_modules` + `target` cho TT2). PR #130 đã gộp. 21/12: Environment GitHub `staging` (chỉ `main`) có
  `CLOUDFLARE_API_TOKEN` (`ci-tsutmylink-api-staging`, hết 20/01/2027) + biến `API_STAGING_DEPLOY_ENABLED=true` - `api.yml` deploy staging qua CI ĐẠT.
  Token máy `cloudflare-tsumind-workers.env` đã thay bằng `tsumind-workers-deploy-20261221` (hết 20/01/2027, deploy thử ĐẠT); bản cũ `.cu-20261202` (600)
  xoá sau khi 👤 thu hồi token `tsumind-workers-deploy-20261202` trên dashboard. 👤 còn: khoá age production tự sinh khi dựng production (sau `XD-0088`).

- **21/12 - ĐỔI HƯỚNG (chủ dự án): hệ thống tập trung**, ADR-0022 + PLAN nhóm Phase **TT0 → TT8** + THREAT_MODEL T52-T61 (nhánh
  `kt/adr-0022-he-thong-tap-trung`). Tài khoản do đơn vị cấp, kích hoạt thiết bị bằng QR (khoá thiết bị + khoá app), quyền tính ở máy chủ
  (Lãnh đạo / Trưởng bộ phận / Văn thư / Công chức), mỗi đơn vị một Durable Object, đồng bộ thời gian thực qua WebSocket, nhắc + đôn đốc ở máy
  chủ (FCM chỉ mã đánh thức). Văn bản mật GIỮ CHẶN (luật BVBMNN 2018) dù chủ dự án đề nghị bỏ. **Chặn phát hành**: phiếu `XD-0088` gửi bộ quy
  ước sửa ADR-0008/ADR-0037 (chưa có phản hồi) - TT1-TT6 chạy staging dữ liệu giả. DK2 ⏸ DỪNG (nhánh `dk2/dinh-kem-sao-luu-dong-bo` giữ, không
  gộp; FileBridge dùng lại ở TT6). `XD-0087` (tsulink) hạ ưu tiên. **TT0 XONG 21/12** (`docs/api/dong-bo.md`, `openapi.yaml`, `quyen.json`, `docs/DATA_MAP.md`; khoá thiết bị chọn ECDSA P-256 vì TPM không có
  Ed25519). **Bước kế: TT1** (nền máy chủ `server/` trên staging).
  👤 mới: O6 (pháp lý nơi lưu dữ liệu, NĐ 13/2023, hồ sơ cấp độ), O7 (dự án Firebase chỉ FCM), O8 (đơn vị thí điểm, hạn mức).
- **17/12 - QT3 PR3c (staging) XONG mã + hạ tầng** (nhánh `qt3c/worker-ky-staging`, phiếu `BG-0020`): Worker ký `tsutmylink-danhba-ky-thu` + Worker
  quản trị staging đã deploy với binding `DB`/`KHO`/`KY`, bucket `tsutmylink-danhba-thu` gắn `danhba-tmylink-thu.tsumind.com` (r2.dev tắt), khoá THỬ
  mới (công khai `NY3TPfGTGQewu8KlR5X4DSbYHPlfUGgzuBPrWqLxr_I`), runbook `docs/runbooks/KHOA-KY-DANH-BA.md`, `admin/scripts/kiem-ban-phat.mjs`.
  Nghiệm thu staging ĐẠT 17/12 (phát, sửa, khôi phục). Production (khoá chủ dự án tự sinh, runbook mục 3) làm ở PR riêng trước QT7;
  👤 trước đó chủ dự án quyết khoá DỰ PHÒNG (runbook mục 3-4, ghi ADR).
- **17/12 - QT4 mục 1 (lõi Rust) XONG**, PR #120 đã gộp (`9273b65`), CI xanh, rà opus 4 lượt (lượt cuối ĐẠT CÓ GÓP Ý, đã xử lý hết): `directory::{content,
  store,feed}`, fuzz `directory_read`. Chưa nối vào app. **Bước kế: QT4 mục 2** (FFI + bản mang theo bộ cài + lịch kiểm + cổng chặn bản phát hành dùng
  `feed::STAGING`), đọc phiếu `BG-0021`. Nghiệm thu staging của PR3c: BG-0020 mục 3.
- **17/12 - QT4 mục 2 XONG**, PR #122 đã gộp (rà opus ĐẠT CÓ GÓP Ý, đã xử lý; CI xanh), phiếu `BG-0022`: FFI `system_directory.rs`, `SystemDirectoryController`,
  `Feed::bundled` + `Store::adopt_bundled`, cổng `TMY_DANHBA_NGUON` (chỉ debug) + bước CI. Chưa có tệp bản kèm thật (chờ khoá production, QT7).
- **18/12 - QT4 mục 3 XONG, PR #123 đã gộp** (rà opus 3 lượt, lượt cuối ĐẠT CÓ GÓP Ý; CI xanh; phiếu `BG-0023`): bản phát ở bảng riêng không đồng bộ (lược đồ v7), ghép mục gói trùng liên kết. Chủ dự án xác
  nhận chưa có người dùng thật ⇒ không dựng test nâng cấp từ bản đã phát hành. Còn: thử thật với nguồn staging trên Windows + Android.
  **Bước kế: QT4 mục 4** (giao diện: gỡ nút nhập gói, trạng thái trống, dấu báo đổi tên miền).
- **20/12 - QT4 mục 4 XONG mã** (PR #125 đã gộp, rà opus 3 lượt ĐẠT): gỡ nút nhập gói khỏi Danh bạ, dấu báo liên kết đổi tên miền (xác nhận trước khi mở),
  trường "Tên đơn vị" ở Cài đặt. Kho thử (debug) đã mở bằng `main` sau PR #123 phải xoá trước khi
  thử tiếp: 0007 được sửa thẳng (thêm `danhba_seen`) vì lược đồ v7 chưa phát hành. Còn của QT4: tệp bản kèm thật (chờ khoá production, QT7) và thử trên máy thật với nguồn staging.
  **Bước kế: QT5**, rồi HD-0241 + HD-0017 (đồng bộ bộ quy ước, nâng công cụ; hạn 16-17/01/2027), DK2, VB1-VB3. Dọn build 18/12: giữ `target/debug/deps`.
- **20/12 - QT5 XONG mã** (nhánh `qt5/giam-sat-van-hanh`): nhật ký lọc/xuất CSV + JSON, thẻ cảnh báo 7 ngày, ghi truy cập bị từ chối, `sao-luu-d1.mjs`,
  `kiem-nhat-ky.mjs`, `--go-dong-bang`, sổ tay `SU-CO-QUAN-TRI.md`, biên bản `DIEN-TAP-QT5.md` lượt 1 (trên máy). 👤 Còn: tạo khoá `age` sao lưu, diễn tập lượt 2 trên
  staging, duyệt thời hạn giữ dữ liệu quản trị 12 tháng (sổ tay mục 7).
- **21/12 - HD-0241 + HD-0017 XONG mã** (nhánh `hd/0241-0017-cong-cu`): bộ quy ước `v13.114.1`, Flutter 3.50.3 (`~/tools/flutter-3.50.3`), Node 26.15.0, tổng kiểm
  Gradle, quyền `pull-requests: read` cho cổng dấu vết AI. 53 dòng `ignore: deprecated_member_use` chờ `tsumind_ui` chuyển `material_ui` (AGENTS.md B.4).
  QT5 đã gộp (PR #126) và deploy; PR #112 đóng (thay bằng #119). **Bước kế: DK2**, rồi VB1-VB3, QT7, P12.
- 20/12: rà định kỳ báo `tsuguard` 4 phát hiện = AUD ứng dụng Cloudflare Access trong `admin/wrangler.jsonc` (định danh công khai) ⇒ loại trừ theo vân tay.
- **Phiếu tới `HD-0017.tsutmylink` MỞ** (đồng bộ bộ quy ước >= 13.107.0, `fetch-depth: 0` + `GH_TOKEN` cho `check-standards.sh`, quét dấu vết AI):
  hạn 16/01/2027, làm ở PR riêng; tệp phiếu chưa commit ở `logs/handover/`.

> Repo: `TsuTmyLINK/tsutmylink`. Tên `Tmy156/LINK` nay dành cho repo GỐC của `Tmy156` (chủ dự án chốt 03/12, ADR-0003 mục 2c) -
> KHÔNG dùng URL đó cho dự án này, không đẩy mã tsutmylink lên đó. Đẩy nhánh:
> `GH_TOKEN=$(gh auth token --user tsumind-tsudev) git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push ...`
> (Từ 03/12: `b4djl1h`/`tsudev-tsudev` vai trò `cam` - KHÔNG dùng để ghi; chạy `.standards/scripts/kiem-tai-khoan-may.sh` trước lệnh ghi.)

> **Đổi hướng 16/12/2026 (chủ dự án)**: tách hoàn toàn khỏi dự án UBND; làm trang quản trị riêng + Danh bạ hệ thống quản lý tập trung. Quyết định:
> `docs/adr/ADR-0019-*`, Phase QT0-QT7 trong PLAN. Bước kế: QT0 (chờ ngoại lệ ở bộ quy ước cho phần máy chủ; THREAT_MODEL + spike làm trước được).
> GV3-GV5 cũ, `HD-0216`, `HD-0218`, `HD-0219` HUỶ. Chờ chủ dự án: app có bắt người dùng đăng nhập không (QT6; mặc định chưa).

- [x] **QT3c - giao diện trang quản trị** (**ĐÃ GỘP 17/12, PR #117, deploy production xanh, 302 kiểm lại đạt; rà opus ĐẠT CÓ GÓP Ý đã sửa. Bước kế: BG-0019 mục 3 điểm 2 = PR3c**) (17/12, nhánh `qt3c/giao-dien-quan-tri`): mã xong (khung thanh bên + thanh trên, tab Tổng quan, trạng thái phát hành
  từng mục, nhãn tiếng Việt cho nhật ký + test quét mã nguồn, biểu ngữ môi trường thử, font/biểu tượng tự phục vụ, sáng/tối). **Chủ dự án ĐÃ DUYỆT
  17/12**, PR #117 (nháp) chờ rà opus rồi gộp. **Bước kế và thứ tự toàn bộ việc còn lại (kể cả app Windows + Android): phiếu `BG-0019` mục 3.**
- [ ] **QT2b - xác thực chỉ bằng Cloudflare Access** (17/12, nhánh `qt2b/access-only`, phiếu `BG-0017`): XD-0077 HOÀN THÀNH, bộ quy ước `v13.105.0`
  đã sync. Mã + giao diện + 213 test XONG (đường nhạy `/nhay/api/` aud riêng + iat ≤ 15 phút, CSRF header, băm hành động, gỡ passkey; migration
  0005 không phá huỷ, 0006 gỡ bảng để PR sau). Rà opus tài liệu ĐẠT CÓ GÓP Ý (đã sửa); rà opus diff mã 2 lượt (C1 đã sửa, ĐẠT CÓ GÓP Ý). PR nháp #114. **17/12 (phiên sau, ủy quyền runbook 3a+6)**: agent đã dựng Access ứng dụng nhạy + tắt OTP cả hai môi trường, điền `ACCESS_AUD_NHAY` (BG-0017 mục 5); còn 👤: spike đăng nhập thật trên staging, MFA độc lập Access, xác nhận 2FA hộp thư; CHỦ DỰ ÁN CHỐT 17/12: chỉ MỘT tài khoản quản trị dev.nguyentrangtinhsu@gmail.com (5 policy Access đã rút gọn, MFA độc lập đã áp cả hai môi trường); việc kế ở BG-0018. PR #114 đã hết xung đột, CI xanh, staging đã deploy (migration 0005); **ĐÃ GỘP 17/12 (`0099e53`, deploy production xanh, chủ production đã tạo; nháp danh bạ production đã nhập; spike 2.6 CHƯA làm dù ADR ghi phải trước deploy, xem BG-0019 mục 2)**; ~~CHƯA GỘP~~ vì LO-0049: MFA độc lập mới cho phép ở cấp tổ chức, 👤 hai người đăng ký bộ xác thực ở App Launcher, rồi agent áp Custom MFA cho hai ứng dụng (staging trước) + spike, sau đó `duyet-pr.py` (làn C cần `--da-ra`/`--ra-doc-lap`). ~~Chặn gộp + deploy production~~ (cũ):
  👤 runbook `QUAN-TRI-HA-TANG.md` mục 3a (ứng dụng Access thứ hai `/nhay/*` 15 phút, tắt One-time PIN cả hai, MFA độc lập Access nếu có, 2 bước mọi
  email, gửi hai `aud` nhạy) ⇒ agent điền `ACCESS_AUD_NHAY` + spike ADR-0020 mục 2.6 trên staging. `kiem-cau-hinh --deploy` chặn khi `ACCESS_AUD_NHAY` trống.
- [x] **HD-0226** (16/12, nhánh `hd-0226/ap-adr-0037`): sync `v13.101.0`, ADR-0019 khớp ADR-0037 (bộ quy ước duyệt máy chủ riêng + danh bạ ký số),
  PLAN QT0-QT4 cập nhật. Bước kế: phần còn lại của QT0 (THREAT_MODEL, spike Argon2id/D1, chốt luật hai người + giới hạn tần suất, rà opus), Opus.
  Loại tài khoản "người dùng app" + QT6 chờ chủ dự án.
- [x] **QT0 - cổng kiến trúc và bảo mật** (16-17/12, nhánh `qt0/cong-kien-truc-bao-mat`): chỉ passkey (Argon2id ≥ 82 ms / hạn 10 ms, `docs/security/qt0-spike.md`),
  luật hai người + trần tần suất + Worker ký riêng chốt ở ADR-0019, THREAT_MODEL bản 12 (T38-T50), rà opus 2 lượt. Theo ủy quyền chủ dự án 16/12:
  KHÔNG làm tài khoản người dùng app/QT6, KHÔNG kiểm link từ phía máy chủ. Bước kế: QT1 (nền máy chủ).
- [x] **QT2 - tài khoản, passkey, phân quyền** (17/12, nhánh `qt2/tai-khoan-passkey`): API + giao diện + migration `0002` + lệnh một lần tạo chủ
  đầu tiên/cửa khẩn cấp; 70 test; rà độc lập opus 3 lượt, bài học chính: mọi lô ghi phải có rào chắn kiểm lại trạng thái trong giao dịch.
- **QT3 đang làm** (17/12): PR1 (#104) và PR2 (#106) đã gộp. PR3a XONG (#107 đã gộp, phiếu `BG-0014`): định dạng tệp 64 byte chữ ký + JSON chuẩn hoá (`admin/ky/dinh-dang.ts`), khung Worker ký đóng-khi-lỗi, bộ kiểm Rust `tmylink-core::directory`, vector chung 14 ca. PR3b phần máy chủ XONG 17/12 (#109 đã gộp `2d8fff4`, migration 0004 đã áp + deploy production xanh, phiếu `BG-0015`, rà opus 5 lượt cuối ĐẠT). PR3b-ui XONG 17/12 (nhánh `qt3/phat-hanh-ui`, tab Phát hành một cột, phiếu `BG-0016`). PR3c staging XONG 17/12 (`BG-0020`); còn 👤 nghiệm thu giao diện + production.
- 👤 còn: tạo chủ đầu tiên trên staging (`docs/runbooks/QUAN-TRI-HA-TANG.md` mục 4) + đăng ký 2 passkey; sau đó agent thử một lượt 409 `xung-dot`.
- [x] **QT1 - nền máy chủ** (17/12, PR #99 + #102): `admin/` chạy thật hai môi trường sau Cloudflare Access; `/healthz` 200 bằng Service Token,
  không JWT 302, `workers.dev` tắt; deploy production qua CI (`ADMIN_DEPLOY_ENABLED=true`). Lỗi 403 mọi request do `redirect: 'error'`: KN-0065.
  Phiếu mở gửi bộ quy ước: LO-0047 (hook chặn nhầm), KN-0065.
- [x] P0 - Khởi tạo dự án + kế hoạch
- [x] P1 - Đưa repo lên nền chuẩn + gỡ link nhạy cảm (PR #1-#5 đã gộp vào `main`) - phiếu `logs/handover/20261202-05_*`
- [x] P2 - Lõi Rust: dữ liệu, mã hoá, tìm kiếm (PR #2) - phiếu `logs/handover/20261202-02_*`
- [x] P3 - Gói cấu hình đơn vị + giám sát truy cập (lõi) (PR #3) - phiếu `logs/handover/20261202-03_*`
- [x] P4 - App Flutter: khung, giao diện, danh bạ (PR #4, build Windows xanh) - phiếu `logs/handover/20261202-04_*`
- [x] P5 - Sổ văn bản + nhắc việc (PR #7 đã gộp 03/12)
- [x] P6 - Bảng điều khiển + giám sát (giao diện) - XONG 03/12 (PR #8 nhánh `phase-p6/bang-dieu-khien`)
- [x] P7 - Đồng bộ thiết bị + sao lưu (TsuLink) - XONG 03/12: mục 1 (PR #10), mục 2 (PR #11, nhánh `phase-p7/man-dong-bo`), mục 3 `.tsubak` (ADR-0010, PR #12 xếp chồng trên #11, CI xanh 6/6). Chạy thật Windows ↔ Android: kiểm ở P8/P9/P12
- [x] P10 - Website `tmylink.tsumind.com` - XONG 03/12 (PR #15 deploy Pages, PR chuyển hướng `legacy/`); việc theo sau: sync bộ quy ước v13.13.0 ⇒ `data-product="tmylink"` (phiếu HD8)
- [ ] P8 - Phát hành Windows - M1-M7 XONG (PR #18 đã gộp, PR #19 trang Tải về đã gộp 04/12, nhánh `phase-p8/phat-hanh-windows`; M7 04/12: manifest winget/Scoop, hồ sơ C4/C5/C6, Tải về theo bản chụp, phiếu WEB-0002); M8 04/12: `v26.12.0401` ĐÃ CÔNG BỐ (Release GitHub); Scoop XONG (HD-0004 HOÀN THÀNH, `bucket/tsutmylink.json`); winget #496348 CLA ký 06/12, chờ moderator; phiếu WEB bản kê + `/apps`
- [x] DP-0003 - Cập nhật một chạm + vị trí cài đặt chuẩn - XONG 04/12 (PR #22 gộp `f562b3c`). Phần Android chuyển sang P9. Bản phát hành kế tiếp: kiểm job `ky-cap-nhat` chạy thật; bản sau nữa: kiểm nút **Cập nhật ngay** với gói ký thật
- [x] **HD-0106 (bộ quy ước 13.73.0, ADR-0030)** - phần mã XONG 10/12 (nhánh `hd-0106/ung-ho-va-modal-ngoai-app`), phát hành cùng bản KẾ:
  sync `13.73.0` (gỡ `tokens/pro-themes.*`, `templates/tsulic/` - repo không nạp); A: quét không có Pro (tiêu chí `git grep` sạch ngoài
  `logs/`); B: nút "Ủng hộ" ở Cài đặt > Giới thiệu, modal nguyên văn, hằng dựng `supportEnabled` bỏ nút khi `TMY_CHANNEL=play|appstore`
  (chuỗi `vi` vẫn nằm trong tệp l10n sinh - gen-l10n không tách theo kênh); C: `services/link_policy.dart` (`allowedAppLink` danh sách
  trắng ghim, `allowedDirectoryLink`), `features/external/open_external.dart` (modal xác nhận, focus Huỷ), mọi lối ra của app (Cập nhật
  ngay/Tải thủ công, Tải bản chính thức, Ủng hộ) qua modal; `test/external_link_test.dart` đủ bảng ca mục 3 điểm 9 (a-e).
  **Liên kết danh bạ: ngoại lệ, không modal** (chủ dự án chốt 10/12) - ADR-0014, phiếu `XD-0047` gửi bộ quy ước. THREAT_MODEL T8 siết +
  T30. `msStoreProductId` còn rỗng (👤 khi có mã Partner Center, `docs/store/IDENTITY.md`). Website: không có khối Pro ⇒ không phiếu WEB.
  Cờ dựng dùng `TMY_CHANNEL` sẵn có thay `TSU_KENH` của mẫu (cùng giá trị `play`). PR #69: CI lượt đầu xanh 6/6; rà độc lập opus ĐẠT CÓ
  GÓP Ý ⇒ đã sửa: `updateUrl` trượt danh sách trắng lùi về `defaultUpdateUrl` (không kẹt modal khoá), nút quay lại trên modal khoá đóng
  hộp thoại phía trên (`NestedNavigatorBack`), danh bạ cho chữ Việt ngoài authority + cổng 1..65535, log không in scheme lạ, `market:`
  chặn `@`, vai trò `alertDialog`. Phiên bộ quy ước đề nghị giữ modal cho danh bạ trong lúc chờ 13.74.0 - KHÔNG làm vì chủ dự án đã
  chốt không modal; đã trả lời phiên đó. Nợ XONG 10/12 (PR #72): lõi `allowed_update_url` cùng luật Dart; `check_openable_url` áp lúc lưu/nhập (KHÔNG áp đồng bộ/sao
  lưu để bản ghi cũ không làm trượt cả lô); CI chạy test kênh `play` kiểm không có `support-button`.
- [x] **Phát hành `v26.12.1001`** - XONG 10/12 (chủ dự án chốt phát hành ngay, agent công bố): gom KN-0051, 6f, HD-0029, HD-0018, KN-0047,
  HD-0038. PR #67 (nâng phiên bản + sync 13.72.1 + gỡ dự phòng secret, làn C, rà độc lập ĐẠT) ⇒ thẻ trên `8f35f52` ⇒ run 48376597612 (duyệt
  Environment `release` qua `duyet-moi-truong.py`, rà độc lập ĐẠT) ⇒ Release nháp 16 tệp. Agent kiểm: SHA-256 13/13, 3 mô tả gói ký
  `tmylink-updater-2026` hợp lệ + khớp tệp (kèm ca đối chứng trượt), 2 APK v2+v3 = vân tay ghim `94da…ef3c` (máy không có apksigner -
  đọc APK Signing Block bằng script), `gh attestation verify` 4 tệp ĐẠT. Chưa: cosign, VirusTotal, cài thật. Công bố Latest ⇒ `kenh-phat-hanh`
  run 48427483034 nâng `versions.json` github ⇒ 26.12.1001 (lần đầu qua `TSU_VERSIONS_TOKEN`). Theo sau: `kenh:cai` (PR), winget bản mới
  (khi #496348 gộp), Scoop: bản 26.12.0401 đã cài vẫn đọc kênh `github` ⇒ BỊ KHOÁ tới khi bucket lên bản mới (LO-0029, scoop-bucket).
  Gợi ý rà độc lập (chưa làm): tách `check-install-update.sh` khỏi job `publish` (`contents: write`) sang job chỉ đọc chạy trước `ky-cap-nhat`.
- [x] **PH-KE** - XONG 13/12: `v26.12.1201` ĐÃ CÔNG BỐ (Latest; run 48998517232, rà độc lập opus ĐẠT, SHA-256 13/13, attestation 3 tệp chính ĐẠT); `kenh:cai` (release=26.12.1201). Còn: winget #496348 (OPEN) rồi bản mới, Scoop bucket lên bản mới (LO-0029), 👤 nghiệm thu HD-0163 trên máy thật.
- [x] **PN1 - phiếu nhận 13-15/12** - XONG 15/12, PR #81 ĐÃ GỘP (làn C, rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa: đọc chứng thư lỗi ⇒ `false`): sync `13.95.2`; HD-0209 (Sáng / Tối / Hệ thống + cổng
  `check-giao-dien-app.py` + test đo tương phản), KN-0057 (`biometric:1.4.0` + chữ hộp sinh trắc tiếng Việt), HD-0211 (`--kiem-da-noi` ở
  `release.yml`, `--kiem-sau` + Issue ở `kenh-phat-hanh.yml`, `unofficial_test`), KN-0061 (ghi nhận - không nâng quyền). Rà sâu 15/12: 1 vi
  phạm = lượt Dependabot cũ đã `fixed` ⇒ lý do ở THREAT_MODEL. Còn: 👤 thử máy thật (Android 9 vân tay, cổng cập nhật) ở P12.
- [x] **PN2 - HD-0214 tự mở lại app sau cập nhật** - phần mã XONG 15/12 (nhánh `pn2/tu-mo-lai-sau-cap-nhat`): Android activity trung
  chuyển `InstallResultActivity` + dự phòng `MY_PACKAGE_REPLACED` + `Relaunch` (chỉ khi chính app cài, 5 phút, đúng một lần; mẫu tsuscan);
  Windows đã có `/RELAUNCH` từ DP-0003, thêm nhật ký lỗi `Logs\cap-nhat.log` + kiểm đúng một lần/không tự bật khi người dùng chạy bộ cài
  trong `test-install.ps1`; `app-integrity.json` `update_gate.relaunch` (test `UpdateRulesTest.kt`, `device_check` rỗng ⇒ luật H còn LƯU Ý
  tới 01/02/2027). Còn: 👤 thử thật cập nhật từ bản N-1 trên Windows + Android rồi ghi ngày vào `device_check`. Phát hành cùng bản kế.
- [x] **DK1 - độ khẩn + tệp đính kèm trên máy** (PR #85 ĐÃ GỘP 15/12 `9971c32`) (chủ dự án 15/12, ADR-0016, nhánh `dk1/dinh-kem-do-khan`; làm TRƯỚC GV2): lược đồ v6, "Độ ưu
  tiên" ⇒ "Độ khẩn" Thường/Khẩn/Hoả tốc (dữ liệu cũ Cao ⇒ Khẩn, Khẩn ⇒ Khẩn); khu "Tệp đính kèm" ở biểu mẫu văn bản (50 MB/tệp, 20 tệp/văn
  bản, mã hoá trong kho, mở bằng app mặc định). Cổng cục bộ xanh 15/12 (cargo test/clippy, flutter analyze, flutter test 273). Tệp CHƯA vào
  `.tsubak`/TsuLink (DK2). PR #85 mở 15/12. Rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa: nháp v1 đổi Khẩn 2 ⇒ 1, lỗi lạ khi ghi tệp chờ không tạo văn bản trùng + thông báo tệp lỗi không bị "Đã lưu" đè, trần 20 tệp khi chọn, tên tệp 200 byte + bỏ ký tự định dạng vô hình + thêm tên dành riêng Windows, nhập "2"/"urgent" ⇒ Khẩn, hộp xoá văn bản báo số tệp, dọn bản tạm cũ khi app quay lại, Android mở thẳng `ACTION_VIEW`; để DK2: chọn tệp Android đọc cả tệp vào RAM. Còn: CI lượt sửa, gộp; 👤 thử mở PDF/Word thật trên Windows + Android. Bước kế: GV2, nhánh mới từ `main`.
- [x] **DK1b - chính sách tiếp nhận tệp** (PR #86 ĐÃ GỘP 15/12) (chủ dự án 15/12, ADR-0017, nhánh `dk1b/chinh-sach-tiep-nhan-tep`; PHẢI vào bản phát hành
  kế cùng DK1): danh sách trắng đóng PDF/DOCX/XLSX/DOC/XLS/JPG/PNG (bỏ PPT/PPTX/ODT/ODS/TXT), trần theo loại 30/20/20/10/10/10/10 MiB,
  100 MiB/văn bản; lõi kiểm cấu trúc ZIP/OLE + từ chối macro/ActiveX/JavaScript PDF (`attachment.active_content`); FFI `kinds`; đích fuzz
  `attachment_check` (+ matrix `rust.yml` ⇒ làn C). CI 16/16 xanh; rà độc lập opus 2 lượt (lượt 1 KHÔNG ĐẠT: quét tên PDF cả
  dữ liệu luồng nén ⇒ bản quét bị từ chối nhầm; lượt 2 ĐẠT CÓ GÓP Ý) - đã sửa hết, bộ quét PDF nay tách từ tố như trình đọc. Tồn đọng:
  XLM trong .xls, tên trong ObjStm nén (ADR-0017 mục 3). Còn: 👤 thử tệp thật (PDF ký số của tỉnh, .doc/.xls cũ) xem có bị từ chối nhầm.
- [x] **PN3 - LO-0041** (PR #88 ĐÃ GỘP 16/12): mã + đo máy ảo Android 16 XONG 16/12: màn xác nhận cài hiện, Android chặn tự mở
  (`BAL_BLOCK`) ⇒ thông báo "chạm để mở lại" hoạt động; `device_check` đã ghi; sync `v13.98.0`. Phát hành cùng bản kế. Còn: 👤 thử máy thật
  với gói ký thật (PN2/P12). Rà độc lập bắt thêm lỗi kẹt modal khi app ở nền lúc tải xong ⇒ đã sửa (chỉ `commit` khi RESUMED, bỏ phiên kẹt
  60 giây / 3 phút); phiếu `KN-0063` gửi bộ quy ước (đề nghị báo lotus-share, tsuscan). Tồn đọng thấp: bỏ dở màn xác nhận phải chờ 3 phút (cân
  nhắc nút Huỷ sau 30 giây); nếu thêm quyền `UPDATE_PACKAGES_WITHOUT_USER_ACTION` thì phải nâng mốc 60 giây ở `UpdateRules.stuckTimeoutMs`.
  Bước kế: GV2, nhánh mới từ `main`.
- [x] **GV2 - bảng đôn đốc** - XONG 16/12, PR #90 ĐÃ GỘP (squash, làn C; rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ 4 góp ý đã sửa kèm test,
  ghi chú chủ ý vào ADR-0015). Gồm: bảng đôn đốc ở Sổ văn bản, xuất bảng theo dõi đúng mẫu theo kỳ (đầu trang từ gói cấu hình), mốc
  nhắc 3/1/đúng hạn + nhắc chưa có hạn (thứ Hai), thao tác nhanh từ menu dòng, chọn trang tính khi nhập + trần dòng hai tầng (T32),
  kiểm XLSX bằng `openpyxl` trong CI. CI lượt đầu đỏ cổng egress (URL giả `http://x` trong script ⇒ đổi `x.invalid`, AKB LES
  20261216-1218) + `cargo fmt`. Chọn nhiều = VB1. 👤 Thử thật bảng theo dõi xuất ra với mẫu đơn vị ở bản phát hành kế. Bước kế: UH1.
- [x] **UH1 - gỡ nút "Ủng hộ"** - XONG 16/12, PR #92 ĐÃ GỘP (squash, làn C; rà độc lập opus lượt 1 ĐẠT CÓ GÓP Ý ⇒ sửa 7, lượt 2 ĐẠT)
  (chủ dự án 16/12/2026, ADR-0018): gỡ nút, modal, URL, chuỗi ở mọi kênh; bước CI kênh `play` nay chỉ kiểm `TMY_CHANNEL` vào `appChannel`
  (`test/app_channel_test.dart`); test hồi quy "Giới thiệu không có nút/chữ ủng hộ"; giữ modal xác nhận + danh sách trắng cho lối ra còn
  lại. `flutter test` 286 đạt, CI xanh. `XD-0072` ĐÓNG ở bộ quy ước v13.99.3 (ngoại lệ đích danh) - sync >= 13.99.3 làm cùng HD-0220.
  Phát hành cùng bản kế. Bước kế: HD-0220, nhánh mới từ `main`.
- [x] **HD-0220** - XONG 16/12, PR #94 ĐÃ GỘP (làn C, rà opus 2 lượt ĐẠT CÓ GÓP Ý); website deploy, đo production: `/tai/...` 302 ⇒ 200,
  không còn địa chỉ GitHub của hệ trên các trang. App + manifest winget phát hành cùng bản kế. Còn (việc nhỏ, làm ngữ cảnh mới): PR riêng
  sync bộ quy ước `v13.100.1` (LO-0045 đã đóng; cũng phủ ngoại lệ XD-0072). Góp ý để lại: sinh từng dòng `/tai/` thay placeholder,
  `check-dist` quét cả tệp văn bản khác HTML, `kenh-cai.mjs` tính ngày theo giờ Việt Nam.
- Chủ dự án 16/12: "Đôn đốc" phải hiện thông báo trên máy người được đôn đốc ⇒ cần tài khoản người dùng app + máy chủ; chỉ xét lại sau QT6 (ADR-0019 mục 2.6).
- [x] **HD-0219** - HUỶ 16/12: tách khỏi UBND (ADR-0019), không khai `org_identity`, không làm GV3-GV6.
- [x] **GV1 - giao việc theo mẫu đơn vị** - XONG 15/12, PR #84 ĐÃ GỘP (làn C, rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa). Bước kế: GV2 (bảng đôn đốc + xuất đúng mẫu), nhánh `gv2/bang-don-doc`; gom thêm: chọn trang ở màn xem trước (trang Tổng hợp trùng tiêu đề), trần tổng dòng chỉ tính trang được lấy. (chủ dự án 15/12: rà `mau-theo-doi-don-doc-cong-viec.xlsx` + đăng nhập tài khoản
  `quantri.xanuicam.vn` + RBAC; nhánh `gv/giao-viec-theo-mau-va-ubnd`): ADR-0015 + THREAT_MODEL T32-T36 + Phase GV1-GV5 trong PLAN.
  Lõi lược đồ v5 (4 trường: lãnh đạo chỉ đạo, đơn vị phối hợp, sản phẩm, ghi chú), `.tsubak` v4 ⇒ v5, nhập đúng mẫu nhiều trang tính,
  cầu FFI sinh lại, biểu mẫu Flutter 4 ô mới + tên trang tính ở lỗi nhập. `flutter analyze` + `flutter test` (266) xanh 15/12. PR #84 đã mở 15/12. Rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa (autofilter 16 cột, trang bìa, dòng đệm đếm `skipped`, tên trang tính làm sạch; Fuzz `table_read` đỏ lượt đầu do bất biến dòng đệm ⇒ sửa + hạt hồi quy); để sau: trang "Tổng hợp" trùng tiêu đề nhân đôi dòng không số (cho chọn trang ở GV2), trần tổng dòng tính cả trang bị bỏ. Còn: CI lượt 2 xanh ⇒ gộp qua `duyet-pr.py`.
  Hướng chủ dự án chốt: tích hợp hệ `ubnd` qua OIDC + PKCE (`id.xanuicam.vn`), quyền do máy chủ `ubnd` quyết; GV3-GV5 CHỜ phiếu
  `XD-0068` (bộ quy ước - ngoại lệ ADR-0008) + `HD-0216` (`ubnd` - client OIDC `tsutmylink`, trường giao việc, API). Tệp Excel của đơn vị
  có họ tên cán bộ thật - KHÔNG chép vào repo/test (test dùng tệp giả cùng khuôn).
- [ ] **Phiếu nhận 04-05/12** (làm trước P9; gom vào bản phát hành Windows KẾ TIẾP), thứ tự đề xuất:
  1. [x] HD-0029 (cao) - ghim thêm khoá bản kê `tsu-versions-2026b`: mã + test xong 05/12, nhánh `hd-0029/ghim-khoa-ban-ke-2026b`;
     còn: phát hành bản ghim hai khoá rồi báo phiên `tsumind`; bản SAU khi tsumind chuyển ký ⇒ gỡ `tsu-versions-2026`.
  2. [x] Sync bộ quy ước `13.26.0` ⇒ `13.44.0` - XONG 05/12 (nhánh `chore/sync-13.44.0`): cổng `check-standards.sh` ĐẠT; token Dart không đổi
     (app vẫn dùng lớp `tsumind` - đổi sang lớp `tmylink` là MAU-0001); PACKAGING v1.6.0 4.2: `sinh_manifest.py` lọc phiên bản/ngày/SHA-256
     theo danh sách cho phép + test ca chèn mã (11 test ĐẠT). LOCAL_SYNC v1.1-1.2 (TLS lai, thay khoá) nằm ở `tsulink` ⇒ theo HD-0020.
  3. [x] HD-0007 (cao) - XONG 05/12 (nhánh `hd-0007/doi-sang-tsumind`): cổng `check-naming.sh` `NAMING_LEGACY=full NAMING_STRICT=1` ĐẠT và
     bật trong `ci.yml` (PR #30 đã gộp); `allowlist-legacy.txt` (logs/, ADR, bản sao bộ quy ước, hướng dẫn KP-0001).
     Còn: URL bản kê `/.well-known/tsudev/` giữ kèm `TMNC-EXCEPTION` tới khi website chính phục vụ `/.well-known/tsumind/` (PLAN Phase HD-0007).
  4. [x] HD-0018 - XONG 05/12 (nhánh `hd-0018/chi-tieng-viet`, PR `refactor(i18n)`): app chỉ `vi` (bỏ mục Ngôn ngữ), website gỡ `/en/*`
     + 301 (`_redirects`), winget/MSIX/NSIS chỉ `vi-VN`; phiếu WEB-0009 gửi website chính. PR #31 ĐÃ GỘP 06/12 (làn C, HD-0049);
     còn: phát hành cùng bản Windows kế. Tên bước `website.yml` đã bỏ chữ "hreflang" (PR HD-0076).
  5. [x] HD-0020 - XONG 06/12, PR #32 ĐÃ GỘP (rà độc lập bắt lỗi chặn "mất khoá kho ⇒ màn đồng bộ kẹt `link.storage_key`" - sửa bằng
     dọn kho mồ côi + nút "Xoá danh sách thiết bị đã ghép" + `resetDirectory` xoá kho đồng bộ, ADR-0008 mục 6):
     ghim tsulink `v0.12.0` (`808c630`), `open_with_store_encrypted` + khoá kho `tmylink.link_storage_key.v1` trong kho bí mật HĐH,
     mã lỗi cầu `link.internal`/`link.storage_key`/`link.storage_key_required`, `From<tsubak::Error>` (tsulink 0.11 tách `tsubak`);
     ADR-0008 mục 6. HD-0038 XONG 09/12 (nhánh `hd-0038/put-many-ghi-lo`): ghim tsulink `v0.13.1`, `CoreRowStore::put_many` ghi cả lô trong MỘT giao dịch
     SQLCipher (`Store::apply_log_batch` của lõi) + 3 test; `cargo vet`: tin `rust-lang-owner` cho `cmake`/`jobserver`, miễn trừ có ghi chú
     `aws-lc-rs`/`aws-lc-sys`/`dunce`/`fs_extra` (tsulink 0.13 đổi `ring` ⇒ `aws-lc-rs`). Còn: kiểm chuyển kho rõ → mã hoá trên máy thật ở P12.
  6. [x] HD-0049 - XONG 06/12: sync `v13.47.0` (PR #33), gộp PR treo #31 + #32 qua `duyet-pr.py` làn C, gỡ ghi chú "chờ chủ dự án"
     (PR dọn `chore/hd-0049-don-ghi-chu`); dòng bản quyền đã là TsuMIND từ HD-0007. Nợ nhỏ (rà độc lập, không chặn): `sync_page.dart`
     gán `_stop!` vào biến cục bộ trong vòng phục vụ/khám phá; cân nhắc đổi tên thay vì xoá kho mồ côi; gộp mẫu sinh-ghi-đọc lại của
     `_storageKey`/`_identity`; xoá khoá `locale` cũ khỏi SharedPreferences.
  6b. [x] DP-0010 - XONG 06/12 (nhánh `dp-0010/play-console-sau-25-12`): sync `v13.50.0`; Phase `⏰ Play Console (sau 25/12/2026)` trong PLAN;
     hồ sơ `docs/store/google-play.md` (lập mới, đối chiếu manifest gộp release + trợ giúp Google 06/12); gỡ `READ_EXTERNAL_STORAGE` suy ra
     từ camerax. KHÔNG đụng Play Console trước 26/12/2026.
  6c. [x] KN-0047 (tsuscan, 09/12) - nâng SQLite3MC 2.6.1 → 2.7.1 (nhánh `kn-0047/sqlite3mc-2-7-1`): tệp mẫu kho 2.6.1 + test
     `sqlite3mc_compat`, kiểm chéo SQLCipher Zetetic ĐẠT; bẫy ChaCha20 không áp dụng (kho dùng SQLCipher v4). Phiếu rà soát
     `docs/security/ra-soat-sqlite3mc-2-7-1.md`. Lần nâng sau: sinh thêm tệp mẫu bằng bản CŨ trước, giữ tệp cũ. Phát hành cùng bản kế.
  6d. [x] HD-0076 (bộ quy ước, 09/12) - XONG 09/12 (nhánh `hd-0076/cong-cai-dat-cap-nhat`): sync `13.70.0`; `app-integrity.json` thêm
     `update_gate.silent_test` trỏ test 6 ca cập nhật một chạm (`APP_INTEGRITY.md` 2.7); `release.yml` gọi
     `.standards/scripts/check-install-update.sh` trước bước tạo Release (làn C). Phiếu `logs/handover/20261209_HD-0076_*`. PR #62 ĐÃ GỘP 09/12.
  6e. [ ] **HD-0088 (bộ quy ước, 09/12, cao; 5e TRƯỢT từ 01/01/2027) - LÀM TIẾP**, nhánh `hd-0088/ci-nang-ban-ke`: sync `13.71.0`;
     `app-integrity.json` `version_raise`; thay `packaging/tools/nang_ban_ke.py` bằng `.standards/scripts/nang-ban-ke.py` (kênh `play` giữ
     pipeline Play); chép `kenh-phat-hanh.yml` + job `nang-latest` vào `release.yml` SAU job xuất bản (làn C); thử `--dry-run`; kiểm ruleset thẻ
     `v*`; Environment `versions` do phiên điều phối đặt (gửi phiếu `XD` khi sẵn sàng). Phiếu `logs/handover/20261209_HD-0088_*`.
     Tiến độ 09/12 (phần mã xong): sync 13.71.0 xong; `version_raise` khai (winget `tsumind.TmyLINK`, scoop portable.zip);
     `kenh-phat-hanh.yml` theo mẫu, dùng `.standards/scripts/nang-ban-ke.py` (secret `TSU_VERSIONS_TOKEN || VERSIONS_RAISE_TOKEN`);
     gỡ `packaging/tools/nang_ban_ke.py` + test; CỐ Ý không thêm job `nang-latest` vào release.yml (Release nháp). `--dry-run` ĐẠT.
     `check-standards.sh` đạt. PR #63 ĐÃ GỘP 09/12 (làn C), chạy tay trên `main` xanh. XD-0044 (10/12): phiên điều phối đặt `TSU_VERSIONS_TOKEN`,
     xoá `VERSIONS_RAISE_TOKEN` ⇒ gỡ dự phòng `||` khỏi `kenh-phat-hanh.yml` (PR #67). CÒN: 👤 ruleset thẻ `v*` (một dòng soạn sẵn trong
     phiếu XD-0044 ở bộ quy ước; `--kiem` trượt riêng điều kiện này); 10/12: `versions.json` github = 26.12.1001 ĐẠT.
  6f. [ ] **Bản cài Scoop bị khoá khi bucket chậm** (cao, phát hiện 09/12 lúc rà PR #63): phần mã xong 10/12 (nhánh
     `fix-6f/scoop-doc-kenh-scoop`): bản chạy từ thư mục Scoop đọc kênh `scoop` của bản kê (`InstallRoute::manifest_channel`, ADR-0011 mục 2.2);
     bản kê chưa có kênh `scoop` hoặc bucket còn bản cũ ⇒ không khoá; 3 test. CÒN: phát hành cùng bản kế; thử trên Windows thật (P12).
     Bản Scoop `26.12.0401` đã cài vẫn đọc `github` ⇒ chỉ hết khoá khi bucket lên bản mới: LO-0029 (scoop-bucket, kiểm 09/12 bucket vẫn `26.12.0401`).
  6g. [x] KN-0051 - XONG 10/12 (nhánh `kn-0051/rustls-aws-lc-rs`): rustls 0.23.46 ⇒ 0.23.48, nhà cung cấp `ring` ⇒ `aws_lc_rs`
     (`monitor::net::crypto_provider`), `rcgen` (dev) cũng `aws_lc_rs` ⇒ `ring` rời cây phụ thuộc; KHÔNG bật `prefer-post-quantum` (0.23.48
     đã lỗi thời, X25519MLKEM768 mặc định đứng đầu) - test `crypto_provider_uu_tien_hau_luong_tu` giữ thứ tự. `cargo vet`: nâng miễn trừ
     rustls kèm ghi chú rà diff. Clippy/test/vet/deny/fmt ĐẠT cục bộ; dựng APK + Windows kiểm ở CI. Phát hành cùng bản kế.
  7. [x] HD-0025 (phiếu ĐÓNG 09/12, v26.12.0803 đã duyệt qua `duyet-moi-truong.py`) - duyệt Environment `release` qua `~/.claude/hooks/duyet-moi-truong.py` (`--ra-doc-lap` vì có khoá ký) ở lượt phát hành kế.
- [ ] **Việc chủ dự án giao 05/12** (PLAN mục 7):
  - [x] BR-0001 - XONG 05/12 (nhánh `br-0001/bo-nhan-dien`): `site/scripts/brand-assets.mjs` + `assets/brand/brand.json` sinh 74 tệp từ
    `assets/brand/source/logo-tsutmylink.png`, `--check` trong `website.yml`; raster theo ngoại lệ 15.4 (vtracer 85 KB, bệt màu); logo thanh
    bên app, golden sinh lại bằng Flutter ghim; phiếu WEB-0008 gửi website chính. PR #29 ĐÃ GỘP (`757f56b`), workflow Website trên `main` xanh.
  - [x] MAU-0001 - XONG 07/12 (nhánh `mau-0001/mau-hong-phan-tram`): website đã hồng phấn trầm từ sync `v13.50.0` (kiểm CSS production
    07/12); app đổi `tool/gen_tokens.dart` sang `products/tmylink.json`, sinh lại `tokens.g.dart` + 16 golden + ảnh/video website bằng
    Flutter ghim 3.47.8; gỡ dòng lệch chuẩn AGENTS.md B.4. Thẻ `/apps` của website chính lấy màu từ lớp `.standards` ⇒ không cần phiếu WEB.
  - [ ] KP-0001 - repo gốc ĐÃ KHÔI PHỤC 05/12: `Tmy156/LINK` Private, chủ `Tmy156`, 67 commit, đỉnh `d43627b`. Còn: bật Pages khôi phục giao diện gốc - chờ O2 (đổi quyền trang tính) hoặc `Tmy156` đồng ý commit gỡ 2 link nhạy cảm; agent hết quyền vào repo sau Transfer.
- [x] P9 - Phát hành Android - XONG 09/12 (ADR-0012, ADR-0013): M1-M7; `v26.12.0803` ĐÃ CÔNG BỐ (Windows + APK arm64/universal, Latest),
  trang Tải về có Android (PR #52). Nợ sang P11: `FLAG_SECURE` (👤 chốt mặc định), modal "Phiên bản không chính thức" Android. P12: cài thật qua
  `adb`, quét VirusTotal. Phần Play ⇒ Phase `⏰ Play Console` (sau 25/12/2026). Chi tiết lượt phát hành: mục "Việc chờ chủ dự án" dưới.
- [x] P11 - Gia cố bảo mật + pháp lý - XONG 09/12 (PR #56, nhánh `phase-p11/gia-co-bao-mat`; báo cáo `docs/security/bao-cao-p11.md`):
  `FLAG_SECURE` mặc định + công tắc (chủ dự án chốt 09/12), modal "Phiên bản không chính thức" Android `github`, THREAT_MODEL bản 11 (T29),
  MASVS L2 đạt đủ, ASVS L2, fuzz dài 30 phút/đích sạch, fuzz CI matrix (bản cũ luôn bị huỷ vì timeout), `cargo vet --locked` trong CI,
  `scorecard.yml`, kiểm chéo SQLCipher, privacy/terms theo luật 2025. Rà độc lập opus ĐẠT. Đóng phiếu HD-0025/HD3/HD4R/NB1R.
  👤 còn: O5 duyệt câu chữ privacy/terms; C1 chọn giữ giấy phép độc quyền (C1 không áp dụng) hay đổi OSI (ADR).
  Theo dõi: lượt Scorecard đầu trên `main` (runner `ubuntu-24.04` - nếu bước publish báo lỗi xác minh workflow thì đổi `ubuntu-latest`);
  PR Dependabot nâng crate sẽ đỏ bước `cargo vet` tới khi `cargo vet diff` + `certify`/miễn trừ có lý do (chủ đích). KN-0040 đã ĐÓNG
  ở bộ quy ước v13.66.0 ⇒ sync `.standards/` lượt kế. Việc nghiệm thu thiết bị thật dồn vào checklist P12.
- [x] VK-0001 - XONG 09/12 - Đưa tsutmylink vào bản kê phiên bản chung (WEB-0012 ĐÓNG 09/12, tsumind#540): bản kê chưa có sản phẩm ⇒ cổng phiên bản
  trong app bất hoạt. Token đã có trên máy (`versions-raise.env`) ⇒ KHÔNG chờ chủ dự án: agent đưa vào Environment `release` + thêm bước
  vào `release.yml` (mẫu `tsudisk`). Làm trước P12.
  09/12 (PR #58, nhánh `vk-0001/nang-ban-ke`): workflow `kenh-phat-hanh.yml` (release published + lịch 6 giờ + chạy tay) + công cụ
  `packaging/tools/nang_ban_ke.py` (13 test); Environment `versions` (main + thẻ `v*`) giữ `VERSIONS_RAISE_TOKEN`. Rà độc lập opus ĐẠT;
  đã sửa 2 mục nên sửa (chặn chuyển hướng khi POST - urllib chép header token; đọc bản kê bỏ qua lượt thừa vì máy chủ nhận lại đúng
  bản bằng 200 + ghi kiểm toán). Đã gộp, chạy tay ⇒ `versions.json` production có `tsutmylink` github 26.12.0803; lượt lại bỏ qua;
  test bản kê thật (`--ignored`) kiểm khoá Windows + Android ĐẠT. Gợi ý chưa làm: ruleset thẻ `v*` (chặn
  tạo/xoá/sửa trừ admin) bảo vệ cả Environment `release` + `versions`. AKB LES-20261209-1705-e9f9; phiếu KN-0046 gửi bộ quy ước.
- 09/12: chủ dự án giao 2 việc toàn hệ ⇒ phiếu ở bộ quy ước: HD-0064 (đổi tên Worker/Pages/Render `tsudev*` ⇒ `tsumind*`, tsutmylink không
  có tài nguyên phải đổi), KN-0044 (hướng dẫn cấp quyền API GitHub/Google/Cloudflare/Telegram); đã nhắn `tsudev-standards-8a`.
- [x] **HD-0127 - logo mới không nền, không chữ** (10/12, nhánh `hd-0127/logo-khong-nen`): chủ dự án ủy quyền agent thiết kế; logo SVG
  vòng vuông lồng vòng tròn (xanh dương + vàng) thay dải lụa; mọi icon website/app/MSIX/Android, golden, ảnh + video website, OG sinh
  lại; cổng `check-logo-nen.py` trong `website.yml`; sync `13.75.0`. XONG: PR #70 đã gộp, website deploy, phiếu `WEB-0021` gửi website chính.
  Phát hành cùng bản kế.
- [x] **MAU-0002 - màu xanh coban + vàng nắng** (10-11/12, nhánh `mau-0002/xanh-vang`): sync `13.79.0`; app (nút chính gradient, vạch vàng
  dưới tiêu đề, nút "Nhập / Xuất tệp" có chữ), website, golden, ảnh + video, OG. HD-0185: website chỉ còn Windows/Android + cổng CI.
  HD-0163: cổng logo thêm `--css` + maskable, sửa ảnh website mất logo; còn 👤 nghiệm thu icon máy thật. XONG: PR #74 gộp `a31a7f8`, website deploy 11/12, đã báo
  phiên website chính xử lý `WEB-0025`.
- [x] **HD-0207 + HD-0199** (12/12, PR #77 ĐÃ GỘP `1f863f0`, làn C; Scorecard `CIIBestPracticesID` đã dismiss "won't fix"): modal cập nhật/không chính thức chỉ khoá vùng app
  (Android Quay lại ⇒ `moveTaskToBack`, kênh `com.tsumind.tmylink/window`; Windows cửa sổ thường đã đạt, test chốt runner/manifest);
  gỡ khoá bản kê nghi lộ `tsu-versions-2026` (chỉ ghim `2026b`, bản kê thật ký khoá cũ ⇒ `UnknownKey`, mẫu thật 12/12). Rà độc lập opus ĐẠT CÓ GÓP Ý ⇒ đã sửa: Quay lại không pop trang
  Navigator gốc nằm dưới modal (bộ điều phối `ModalBackDispatcher` cài trước `MaterialApp`, kiểm ngược: bỏ bản sửa thì test đỏ). Còn: sync nhãn
  `v13.88.0` khi bộ quy ước gắn nhãn (12/12 main đã 13.88.0, chưa nhãn). Rà 12/12: Scorecard `CIIBestPracticesID` ghi rủi ro chấp nhận
  THREAT_MODEL mục 4 ⇒ dismiss "won't fix" SAU khi PR gộp; `BranchProtectionID` = trần thiết kế (không dismiss).
- [ ] **PH-KE** - phát hành bản kế (MAU-0002 + HD-0106 + HD-0127 + HD-0207 + HD-0199), rồi VB1 → VB2 → VB3 → UI-51 (thứ tự ở `docs/PLAN.md`).
- [ ] P12 - Nghiệm thu đa thiết bị (trình duyệt + adb) + v1.0.0
- [ ] P13 (GĐ2) Linux · P14 (GĐ3) macOS + iOS - ⏸ DỪNG (ADR-0009), chờ chủ dự án chốt ngày

## Việc chờ chủ dự án 👤

- Rà sâu 09/12 (HD-0061, sau sync bộ quy ước `13.64.0`, nhánh `chore/sync-13.64.0`): 2 vi phạm ĐÃ SỬA - `fuzz/Cargo.lock` serde_json
  1.0.154 ⇒ 1.0.157 (RUSTSEC-2026-0649/0650/0659; lock fuzz còn tsulink 0.10.0 ⇒ khớp 0.12.0 như workspace), tsuguard 2 dương tính giả
  (mật khẩu giả test sao lưu, ngoại lệ fingerprint trong `.tsuguard.toml`). Lượt lại: 0 vi phạm.
  PR #54 ĐÃ GỘP (làn C, rà độc lập opus ĐẠT). Ruleset `main-bao-ve` ĐÃ SIẾT 09/12 (chủ dự án chốt + tự chạy, hook chặn agent ghi ruleset):
  0 ⇒ 1 Approve bắt buộc, bỏ bypass `OrganizationAdmin`; `gh-ra-quet.sh` đọc lại đạt RQ1; ghi ADR-0013. Việc kế: Phase P11.

- P9 M7 (09/12) - `v26.12.0803` ĐÃ CÔNG BỐ (chủ dự án chốt agent công bố, chưa quét VirusTotal/cài thử điện thoại - 👤 nên làm khi tiện).
  Sau công bố XONG: HD-0029 mục 7, phiếu WEB-0012 ở repo website chính (phiên đó không chạy 09/12 - đọc khi mở), `kenh:cai` + Tải về (PR #52).
  Phiếu đã gửi bộ quy ước: XD-0030 (đóng, 13.60.0), KN-0038 (đóng, 13.63.0), KN-0040 (apksigner 37, MỞ).
  - Duyệt Environment: chủ dự án chốt 08/12 cho agent duyệt (ADR-0013): `release` thêm người duyệt `tsumind-tsudev`, tắt `prevent_self_review`,
    giữ `tag:v*`; agent duyệt qua `duyet-moi-truong.py` (XD-0030 bộ quy ước 13.60.0, KN-0038 13.63.0).
  - v26.12.0801 + v26.12.0802 dừng ở bước ký APK (thẻ giữ, không Release): kho khoá KHỚP ghim; runner đổi build-tools 37.0.0, apksigner in
    `V3.0 Signer: certificate SHA-256 digest:` ⇒ sed cũ rỗng (PR #49 chẩn đoán, PR #50 sửa; phiếu KN-0040, AKB ISS-20261208-2217-828d).
  - 09/12: v26.12.0803 run 48107566071 THÀNH CÔNG, Release NHÁP 16 tệp (Windows setup/portable, APK arm64 + universal, mô tả gói 3 đích,
    SBOM, SLSA, SHA256SUMS + Sigstore, winget/Scoop). Agent kiểm: SHA-256 13/13 khớp, APK = vân tay ghim `94da…ef3c`, 3 mô tả gói ký
    `tmylink-updater-2026` hợp lệ + khớp tệp, `gh attestation verify` APK ĐẠT. Chưa kiểm: cosign (máy chưa cài), cài thật Android (không có máy adb).
  - Việc agent sau đó: sync bộ quy ước `13.63.0` (KN-0034/KN-0038 đã đóng); 👤 nên chạy `ap-mau-quyen.py --ghi` (dòng `!` hook in đầu phiên).

- P9 M7 (08/12): khoá ký APK `tmylink-apk-2026` ĐÃ TẠO (chủ dự án chạy `tao-keystore-android.sh apk`): 3 secret `TMYLINK_APK_*` ở Environment
  `release` (kiểm 08/12: không có ở cấp repo), vân tay ghim `data/android/apk-signing-cert.sha256` = `94da3001...71bef3c` (PR #43), bản sao lưu
  `age -p` `/mnt/e/tsudev-sao-luu/tsutmylink-apk-khoa-20261208.tar.age`. 👤 Nên chép thêm tệp `.age` đó ra USB/đám mây (ổ E: trong máy); cụm mật
  khẩu giữ ngoài máy. Khoá upload Play (`... upload`) để tới Phase `⏰ Play Console`.

- Logo riêng app: XONG 05/12 (BR-0001) - logo chủ dự án giao thay dấu tạm ở mọi icon; nợ độ phân giải (ô gốc 516 px) ghi ở
  `assets/brand/README.md` - có ảnh gốc >= 1536 px hoặc vector thì thay ảnh gốc rồi chạy lại.
- XONG 04/12 (chủ dự án chốt trong phiên P8 M8): giấy phép **độc quyền TsuMIND** (`LICENSE`); ký mã theo **chi phí 0** ⇒ C6
  `không áp dụng` (không OSI ⇒ không SignPath; không mua chứng thư) - bản GitHub chưa ký Authenticode, Store ký lại MSIX; **duyệt**
  mã winget `tsumind.TmyLINK` + tên Scoop `tsutmylink`; **ủy quyền agent tự duyệt** PR #18 (`release.yml`) và phát hành bản đầu.
- MSIX: đã có tài khoản Partner Center chung (KN-0074), `publisher` đã đúng; `identityName` chốt khi giữ tên app lúc sắp nộp.
- P8 M8 còn lại (04/12):
  - winget-pkgs **#496348** mở 04/12 (agent, chủ dự án ủy quyền). 06/12: check `license/cla` treo từ 03/12 (gộp #486462 KHÔNG có nghĩa
    đã ký CLA) ⇒ chủ dự án chốt "đồng ý, cá nhân", agent bình luận `@microsoft-github-policy-service agree` ⇒ `license/cla` = pass;
    10/10 bước kiểm ĐẠT, nhãn `Validation-Completed`. Còn: chờ moderator duyệt. Kiểm:
    `gh pr view 496348 -R microsoft/winget-pkgs`; gộp xong ⇒ `npm run kenh:cai` in lệnh winget.
  - Scoop: phiếu `HD-0004` ở `scoop-bucket` (MỞ). Website chính: đã báo `tsudev-f4` làm WEB-0002 mục 3b-3c.
  - Sau khi winget/Scoop có gói: `npm run kenh:cai` + PR deploy; phiếu WEB cho lệnh cài (WEB-0002 mục 3d).
  - XONG 04/12 (PR #20 gộp `6cf1d47` theo ủy quyền trực tiếp của chủ dự án; Approve bị bộ phân loại chặn - phiếu KN-0007 gửi bộ quy ước): sync bộ quy ước `13.23.1`, dòng `$schema` bật lại (bảng `WINGET_SCHEMA_URL` viết
    nguyên văn - cổng 5f không nhận URL ghép f-string), C6/C11 `không áp dụng`.
- DP-0001 XONG 04/12 (cổng 5k ĐẠT, 0 phiếu dọn). DP-0003 XONG 04/12 (PR #22).
- 👤 DP-0003: khoá `tmylink-updater-2026` CHƯA có bản sao lưu: muốn có thì tạo lại khoá TRƯỚC bản phát hành kế
  tiếp. Từ bản đó, mỗi lần phát hành chờ `nguyentrangtinhsu` duyệt Environment `release` một lần.

- Phiếu WEB "ra mắt" (sau DNS): phiên website chính `tsudev-f4` đã nhận WEB1 (chưa đăng thẻ `/apps`); lưu ý `eco:contributors`
  phải đọc được repo ở tổ chức `TsuTmyLINK` (repo công khai - đã đạt), ghi rõ trong phiếu ra mắt.
- O10 - XONG 03/12: chủ dự án cài ffmpeg 8.0.1 (libsvtav1 + libx264); video P10 đã sinh.
- KN5R (03/12, phiếu `logs/handover/20261203-KN5R-*`, hạn 10/12): Windows chỉ target x64, ARM64 chỉ chạy tay; thêm `docs/vi/PHAT-TRIEN.md`;
  sync bộ quy ước 13.10.0, cổng 5j. Trái với PLAN P8 ("x64 + ARM64") ⇒ sửa PLAN P8 khi làm KN5R (ngữ cảnh riêng).

- KN9R (03/12, phiếu `logs/handover/20261203-KN9R-*`, hạn 10/12): ĐÃ NHẬN - làm ở ngữ cảnh kế (sync 13.8.0, phân nhóm A/B/C việc 👤,
  tự duyệt/gộp PR của máy theo ADR-0014 2.2). Có thể thay dòng PR #11 bên dưới (chạm `.gitleaks.toml`) khi đủ rào chắn.

- HD4R (03/12, phiếu `logs/handover/20261203-HD4R-*`, hạn 10/12): kế hoạch huy hiệu chi phí 0 (C10/C11 `không áp dụng`, C4/C6
  Windows chỉ đường miễn phí, SEO website ở P10) - việc tài liệu của agent, làm cùng HH1 mục 2-4 ở ngữ cảnh riêng.
  HD3 (tự làm trọn PR của tài khoản trên máy) còn MỞ: sync bộ quy ước trước 10/12. HD6 HOÀN THÀNH (ADR-0014 bộ quy ước):
  chờ sync bộ quy ước 13.8.0 khi phát hành (gộp cùng 13.5.0 của HD3/HD4R).

- O9 (03/12, ADR-0003 mục 2c) - khôi phục repo gốc `Tmy156/LINK` (67 commit gốc, đỉnh `d43627b`) cho tài khoản `Tmy156`:
  chủ `Tmy156` tạo repo TRỐNG `Tmy156/LINK` (khuyến nghị Private tới khi O2 xong) rồi mời `tsumind-tsudev` (Write) để agent đẩy,
  hoặc tự đẩy từ `~/projects/_khoi-phuc-Tmy156-LINK/LINK-goc-d43627b.bundle`. Hướng dẫn: `docs/HUONG_DAN_KHOI_PHUC_REPO_GOC.md`.

- O7 + O8 - XONG 02/12 23:55: chủ dự án xác nhận duyệt ADR-0007 (trả lời mục 8) và ADR-0008. P7 vẫn chờ tsulink
  `Node::open_with_store` (phiếu `~/projects/tsulink/logs/handover/20261202-HD1_*`).
- O1 - XONG 02/12 (admin org `TsuTmyLINK`).
- O2 - **Khẩn - còn mở (kiểm 02/12 20 giờ: trang tính vẫn HTTP 200 không đăng nhập)**: mở trang tính "Sổ văn bản đi năm 2026"
  bằng tài khoản Google chủ sở hữu → nút **Chia sẻ** → mục **Quyền truy cập chung** đổi "Bất kỳ ai có đường liên kết" thành
  **"Bị hạn chế"** → **Xong**; thêm đích danh email người cần dùng (quyền Người xem/Người chỉnh sửa). Nếu người khác là chủ
  sở hữu: nhờ họ làm, hoặc tạo bản sao (Tệp → Tạo bản sao) chia sẻ đích danh rồi xoá bản cũ. Báo agent để kiểm lại link.
  Lịch sử git KHÔNG viết lại (ADR-0003 mục 2b). Gỡ link khỏi trang: XONG (PR #1).
- O6 - Khoá ký gói MẪU `~/.config/tsumind/tmylink-goi-mau-ed25519.pem` (600, ngoài repo, vân tay `4BB6-77B9-8F22-5F27-F832-4069-D609-9DCC`)
  do agent tạo ở P3: chủ dự án quyết giữ (sao lưu `age -p`) hay tạo lại + ký lại `packs/an-giang-nui-cam.tmypack` (ADR-0005 mục 5).
- O3 - Token Cloudflare CI tầng 0 cho P10: làm theo `docs/HUONG_DAN_TOKEN_CLOUDFLARE.md` (Environment `production` đã tạo). O4 - ký mã Windows / Play Console (P8-P9). O5 - duyệt chính sách (P12).

- NB1 (02/12, phiếu bộ quy ước, PR tsumind-standards#184): dữ liệu tuyệt đối ở thiết bị - chỉ GET bản kê + gói cập nhật đã ký.
  Phiên điều phối trả lời 02/12: đồng bộ TsuLink trong LAN = E4, ĐƯỢC PHÉP (P7). Giám sát HEAD: chủ dự án chọn (a) - ngoại lệ,
  nhưng PHẢI có ADR riêng của repo (khuôn E5 của ADR-0008 bộ quy ước) + chủ dự án DUYỆT trước khi làm P6 phần giám sát nền.
  Điều kiện tối thiểu: chỉ HEAD; chỉ URL trong danh bạ/gói đơn vị hoặc người dùng tự nhập; tắt mặc định, bật rõ, tắt được;
  chặn loopback/link-local/IP riêng + kiểm chuyển hướng; không cookie/header định danh, User-Agent chung; kết quả chỉ lưu máy;
  khai miền/lớp địa chỉ trong `network-egress.json` (cổng egress v12.0.0). Việc: viết ADR đó ĐẦU P6 → hàng đợi duyệt (AGENT_PROTOCOL 6.2).
  Lưu ý xung đột: P3 cho phép HEAD tới IP riêng khi gói đã ký khai (mạng chuyên dùng) - ADR phải nêu rõ để chủ dự án quyết.
  Phiên điều phối đồng ý phương án IP riêng "mặc định chặn, chỉ mở khi gói ĐÃ KÝ (khoá ghim trong app, sai chữ ký ⇒ bỏ cờ)
  khai rõ host/dải + người dùng xác nhận"; ADR ghi thêm: chỉ đúng host/dải gói khai (không mở cả 10/8); LUÔN chặn
  loopback/link-local/169.254 metadata; chuyển hướng không được đi từ địa chỉ công khai sang IP riêng. Chủ dự án quyết cuối.

- Bộ quy ước v12.1.0 (tin nhắn phiên tsudev-standards 02/12, PR #191): mọi trao đổi tiếng Việt có dấu (kể cả commit/PR);
  sự kiện liên dự án (WEB/KN/XD/HD/LO) PHẢI có phiếu ở `logs/handover/` repo nhận rồi mới nhắn. Việc của repo: khi P10
  website ra mắt ⇒ phiếu WEB (mẫu `PHIEU_WEBSITE_CHINH.md`) gửi `~/projects/tsudev`. Đã sync v12.1.0 (03/12).

- Egress: XONG 03/12 - sync bộ quy ước v12.1.0 (thay cả `scripts/sync-standards.sh` theo bản trung tâm - bản cũ không chép
  `check-network-egress.sh`), gỡ `scan_exclude` test Rust, cổng ĐẠT (5 lưu ý).

- UT1 (02/12, phiếu `logs/handover/20261202-UT1_*`, bộ quy ước v12.0.0 ADR-0009): thứ tự Website → Windows → Android; Linux/macOS/iOS
  (P13, P14) DỪNG, hỏi chủ dự án ngày. Repo chưa có job macOS/iOS/đóng gói Linux. Việc: sắp lại PLAN (P10 website lên trước P8) ở
  ngữ cảnh kế, điền mục Kết quả phiếu. NB1R (`logs/handover/20261202-NB1R_*`): làm cùng ADR giám sát HEAD đầu P6 + khai
  `network-egress.json` mục exceptions.

## Đang thực hiện

| Task | Agent | Bắt đầu |
| --- | --- | --- |
| P8 đang làm (nhánh `phase-p8/phat-hanh-windows`): M1 sync 13.14.0, M2 lõi `integrity`, M3 tải + đệm tệp + FFI, M4 Flutter (modal khoá, lịch kiểm, huy hiệu trong app, test bản cũ) XONG 03/12. Kế: M5 biểu tượng ghép + overlay thanh tác vụ + `app-integrity.json`. Phiếu DP-0001 (sync 13.15.0, `tsu-phieu`, hạn 10/12) chưa làm. Việc phụ còn treo: KN9R mục 4, HD4R (5i: C11), `workflow_dispatch` cho `rust.yml` (5h). | agent-tsutmylink | 03/12/2026 |

## Đã hoàn thành (mới nhất trên cùng)

- 03/12/2026 - KN5R: Windows chỉ x64 (PLAN P8), `docs/vi/PHAT-TRIEN.md`, bộ so sánh trước/sau nhập/xuất CSV/XLSX
  (`crates/tmylink-core/tests/tabular_golden.rs`, mẫu + kỳ vọng `tests/mau/tabular/`), cổng 5j ĐẠT. HD9R ghi vào P8.
  WEB2 (tin phiên `tsudev-f4`): `Tmy156` vào OWNER_LOGINS ⇒ Tsu Tmy LINK "Tự phát triển", chờ gộp tsumind-org/tsumind#479.

- 03/12/2026 - P10 XONG: PR #15 gộp (`e40d629`, chủ dự án duyệt - 7 tệp nhạy cảm), deploy Cloudflare Pages `tsutmylink` qua CI tầng 0,
  `https://tmylink.tsumind.com/` + `/en/` + gói mẫu + video + sitemap + security.txt trả 200, CSP/HSTS đúng. Video demo 08:00/14:00
  (vi, en) WebM AV1 + MP4 H.264 + VTT. DNS + lớp bản sắc `tmylink` (đồng thau trầm H 87) do bộ quy ước làm (phiếu HD8, PR #225).
  `legacy/` (GitHub Pages) chuyển hướng tới website mới. Phiếu WEB2 "ra mắt" gửi website chính.

- 03/12/2026 - P10 (một phần, nhánh `phase-p10/website`): `site/` Astro 7 tĩnh - trang chủ dòng thời gian một ngày (hero "lịch trình"),
  Tải về (trạng thái thật: chưa phát hành), Hướng dẫn (nhãn đối chiếu ARB), Gói cấu hình (gói mẫu chép từ `packs/` lúc dựng, vân tay tính
  lại khớp README), Bảo mật, `/privacy/`, `/terms/`, Nhật ký, 404; tiếng Anh `/en/`, `/en/download/`, `/en/privacy/`, `/en/terms/` +
  hreflang; JSON-LD, OG 1200×630, sitemap, robots, security.txt; ảnh app thật dữ liệu giả từ `test/website_shots_test.dart` (chỉ chạy khi
  đặt WEBSITE_SHOTS_DIR) → AVIF/WebP. Cổng: check-dist 0, a11y 13 trang × 2 chế độ 0, theme 0, perf 0 (LCP ≤ 1,9 s, JS 2,5 KB, CLS ≤ 0,022),
  bố cục 13 trang × 8 khổ 320-3840 × 2 chế độ 0; egress + check-standards đạt. Cloudflare Pages dự án `tsutmylink` tạo bằng token
  tầng 1 (`--force` vì wrangler 4.169 ủy quyền sang Workers - AKB `ISS-20261203-1939-ba70`). Phiếu: HD8 (bộ quy ước: lớp bản sắc
  `tmylink` + DNS), WEB1 (website chính: dựng mới).

- 03/12/2026 - Hậu kiểm tự gộp (ADR-0014 2.2 điểm 5): PR #11, làn B, đã rà: ngoại lệ gitleaks/tsuguard hẹp cho dương tính giả,
  quyền Android multicast/camera (gỡ ghi âm/bộ nhớ ngoài), `qr_scan_luma` kiểm cỡ, không chạm workflow/ký (gộp `1479df1`).
  PR #13 làn A (sync bộ quy ước v13.9.0, `c85c0b8`). PR #12 làn A (`.tsubak`, `94f395b`). Duyệt: chủ dự án chạy lệnh `!` (nhãn
  `nguyentrangtinhsu`), agent gộp `--merge` không `--admin`.

- 03/12/2026 - P7 mục 2 (ADR-0009): FFI `api/link.rs` (`DirectoryHandle` giữ `Arc<Mutex<Store>>`; `LinkHandle`, cổng ghép đôi
  QR/so mã số, `LinkListener`, `LinkDiscovery`, `LinkCancel`; lỗi `link.*` không lộ địa chỉ), QR vẽ bằng `qrcode` + quét bằng
  `rqrr` (Rust thuần, KHÔNG ML Kit); Dart `services/device_sync.dart` (danh tính thiết bị trong kho bí mật), màn
  `features/sync/` (L4 đóng tất định khi rời màn/khoá app/10 phút; giải thích tường lửa Windows + camera Android trước khi
  xin), mục trong Cài đặt, 64 chuỗi vi/en; Android: `CHANGE_WIFI_MULTICAST_STATE` + kênh khoá multicast, `CAMERA`, gỡ
  `RECORD_AUDIO`/`WRITE_EXTERNAL_STORAGE`. Ngoại lệ hẹp gitleaks/Tsu Guard cho tên trường `keyPkcs8Der` trong mã cầu sinh.
  Test: Rust 5 đơn vị + 3 tích hợp hai máy (`tmylink-ffi/tests/link_api.rs`), Flutter 111 xanh (thêm cầu QR/Node +
  `device_sync_test.dart`), clippy/fmt/deny/egress đạt. CHƯA chạy thật trên thiết bị (Windows ↔ Android) - kiểm ở P8/P9/P12.

- 03/12/2026 - P7 mục 1 (ADR-0008 mục 5): ghim `tsulink` thẻ `v0.10.0` (`8afaf74`, `deny.toml` cho phép nguồn git);
  lõi lược đồ v4 `sync_log`/`sync_seq`/`sync_cursors` - `seq` do trigger cấp = max(mốc cao + 1, giờ µs), một dòng mỗi bản
  ghi, backfill theo HLC; API `log_id/row_seq/log_get/log_after/max_hlc/sync_cursor/purge_tombstones`; crate mới
  `tmylink-link` (`CoreRowStore` cài `RowStore`, HLC 1-1 khuôn lõi, giá trị JSON v1, `open_node`). Test: 6 test lõi
  `sync_log.rs`, 4 test `row_store.rs` (gồm hai `Node` ghép QR + đồng bộ hai chiều, không `rows.jsonl`). clippy/deny/cổng ĐẠT.
  Song song: PR #9 tách repo gốc `Tmy156/LINK` (ADR-0003 mục 2c) đã gộp; chờ chủ `Tmy156` (O9). Phiếu HD3 áp từ phiên này.

- 03/12/2026 - P6 "Lịch giám sát nền" theo ADR-0007: lõi (chỉ HEAD, UA chung, IP riêng chặn mặc định + `private_targets`
  gói v2, `PackChoice`, công tắc tổng, Kiểm ngay, `busy_timeout`); Android kiểm chứng thư bằng kho gốc Mozilla
  (`rustls-platform-verifier` cần JNI); FFI `api/monitor.rs` (sự kiện theo chuyển trạng thái); Flutter `MonitorScheduler`
  (máy tính hẹn giờ khi app mở, Android WorkManager chỉ Wi-Fi mặc định), Cài đặt, menu ⋮ Kiểm ngay, ô chọn ở màn đối chiếu
  gói, thu hồi quyền nội bộ; Android `INTERNET`, gỡ `FOREGROUND_SERVICE*`. 116 test Flutter + Rust xanh, cổng ĐẠT.
  RQ1: 0 cảnh báo, tsuguard 5 dương tính giả ⇒ `.tsuguard.toml`. PR #7 (P5) gộp; PR #8 (P6).
  Còn ngỏ (không chặn): CLI chưa có test ký gói v2 riêng (lõi `pack::sign` tự chọn v2 - đã test); fuzz chưa chạy lại
  sau đổi phong bì (CI job fuzz chạy trên PR).

- 02/12/2026 - P6 "Tổng quan + biểu đồ": lõi `Store::document_stats` (đếm theo hướng × trạng thái, quá hạn, hạn theo ngày
  `today..today+N`, N kẹp 1..31, ngày do giao diện truyền - lõi không biết múi giờ) + `Store::monitor_overview(bounds)` (hệ
  thống bật giám sát hoặc còn lịch sử, gộp lượt kiểm theo mốc tăng dần 2..169, TB phản hồi chỉ tính lượt mở được); FFI
  `api/dashboard.rs`; màn `features/dashboard/dashboard_page.dart` (mục điều hướng thứ 3 "Tổng quan"): 4 ô số liệu, thanh
  xếp đoạn theo trạng thái (đến/đi, nhãn đọc màn hình đủ số), cột hạn 7 ngày tới, tình trạng hệ thống (nhãn chữ + icon, ms,
  giờ kiểm, chứng thư < 14 ngày, dải 7 ngày mốc 0 giờ địa phương theo lịch). CHỈ đọc kho - không gọi mạng (giám sát nền vẫn
  chờ ADR-0007). Golden mới `tong-quan-*` + sinh lại golden cũ (thanh điều hướng thêm mục) bằng Flutter 3.47.8 ghim CI.
  Rust: clippy sạch, test `tests/dashboard.rs`; Flutter 100 test xanh (kể cả cầu FFI thật); cổng bộ quy ước ĐẠT.

- 02/12/2026 - P5: sổ văn bản (bảng DATA_TABLE, biểu mẫu, trạng thái + hạn), nhắc việc (Windows toast hẹn giờ / Android
  báo thức không chính xác, chỉ số đếm - T20), nhập/xuất CSV/XLSX: lõi `tmylink-core::tabular` (tính năng `tabular`:
  calamine 0.39 + csv 1.4 + rust_xlsxwriter 0.105, zip 9 kiểm cỡ khai) đọc theo luồng có giới hạn 16 MiB / 128 MiB giải nén /
  20.000 dòng / 64 cột, ghép cột tự đoán (có/không dấu), lỗi theo dòng, LOẠI dòng có dấu hiệu mật, chống trùng; xuất CSV
  chống chèn công thức + XLSX ngày thật, khứ hồi giữ nguyên; FFI `ImportDraft` (mờ) + `check_import`/`commit_import`/
  `export_documents` theo bộ lọc; màn ghép cột/xem trước/lỗi; Android lưu qua kênh SAF tự viết (`MainActivity.kt`, KHÔNG dùng
  `file_saver` vì kéo quyền INTERNET). Fuzz `table_read` 10 phút tại máy không lỗi. Ngân sách 10k (`budget.rs`, release, máy
  tải 3,4/4 lõi): đọc+kiểm CSV 0,56 s / XLSX 0,50 s, xuất CSV 9 ms / XLSX 0,17 s, ghi lô 3,5 s (< 5 s; cùng mức `fake::fill`
  P2 - có thể tối ưu sau). 140+ test Rust, 88 test Flutter (golden mới: nhập tệp 360 sáng / 1366 tối). THREAT_MODEL bản 6.

- 02/12/2026 - P1 + gộp P2-P4: repo chuyển thành `TsuTmyLINK/tsutmylink`; bật secret scanning + push protection, Dependabot
  alerts/updates, báo lỗ hổng riêng, CodeQL default; ruleset `main-bao-ve` (check `Quy ước`, `Quét lộ bí mật (gitleaks)`);
  Pages nguồn `workflow` chỉ `legacy/`, bỏ `xanuicam.vn`, gỡ link trang tính + Zalo; team `@TsuTmyLINK/tsutmylink-maintainers`
  (CODEOWNERS); Environment `production` (chỉ `main`); CI sửa: gitleaks `--log-opts=HEAD`, fmt P3, dart format, Windows ghim
  `windows-2022`. PR #1-#4 gộp theo uỷ quyền chủ dự án (không tự duyệt bằng tài khoản người duyệt - bị chặn).

- 02/12/2026 - P4: `crates/tmylink-ffi` (frb 2.13.0) + `apps/tmylink` (Flutter 3.47.8, `tsumind_ui`, i18n vi/en + cổng chuỗi cứng,
  điều hướng thích ứng, `Ctrl+K`, danh bạ, nhập gói gõ lại vân tay, khoá app PIN Argon2id + sinh trắc, khoá CSDL trong kho bảo mật);
  96 test Rust + 43 test Flutter (golden 360/768/1366/1920), ADR-0006, THREAT_MODEL bản 4 (T19), CI `flutter.yml` (chưa chạy - chưa push)

- 02/12/2026 - P3: `.tmypack` v1 (phong bì JSON + payload chuẩn hoá + Ed25519 tách miền, ghim `signers` theo gói với xác nhận vân tay,
  chống nhảy lùi/equivocation, hạn <= 400 ngày, mã bản ghi UUIDv8 tất định); `tmylink-cli pack keygen|pubkey|sign|verify|inspect`;
  giám sát (HEAD, chuyển hướng có kiểm, chặn loopback/link-local, 5 phút/hệ thống, lịch sử 7 ngày cục bộ); lược đồ v2; gói mẫu
  An Giang/Núi Cấm; fuzz 2 đích; 84 test, phủ 97,0 %; ADR-0005; THREAT_MODEL bản 3 (T17, T18); CI thêm job fuzz (chưa chạy - chưa push); ngân sách 10k CHƯA xác nhận lại do máy quá tải (P2 cũng đỏ cùng điều kiện) - chạy lại khi máy rảnh

- 02/12/2026 - P2: workspace Cargo + `crates/tmylink-core` (kho SQLite3MC lược đồ SQLCipher v4, khoá thô 256 bit qua `KeyProvider`; lược đồ v1 + migration;
  HLC + LWW + bia mộ + nhật ký thao tác; FTS5 tiếng Việt có/không dấu + tô sáng; lọc/sắp/phân trang; `insert_many`); 40 test, phủ 96,6 %,
  deny/audit sạch, ngân sách 10k đạt; ADR-0004; THREAT_MODEL bản 2 (T15, T16); CI `rust.yml` (chưa chạy - chưa push)

- 02/12/2026 - P0: clone `Tmy156/LINK` (giữ lịch sử) vào `~/projects/tsutmylink`, nhánh máy `phase-p0/khoi-tao` (chưa push - chưa có quyền ghi);
  bộ quy ước v11.3.1; PLAN P0-P14; ADR-0001..0003; THREAT_MODEL; ARCHITECTURE; AGENTS/CLAUDE/README/SECURITY (agent-tsutmylink)

## Quyết định quan trọng

- 02/12/2026 - Chủ dự án chốt: P1 trên `TsuTmyLINK/tsutmylink`; gỡ link trang tính + Zalo; bỏ hẳn tên miền `xanuicam.vn`
  (dự án không thuộc hệ thống UBND); định danh kỹ thuật tên chuyên nghiệp tiếng Anh (team `tsutmylink-maintainers`, phiếu
  TEN1 gửi bộ quy ước - đổi `main-bao-ve` → `main-protection` khi TEN1 phát hành); uỷ quyền gộp PR - ADR-0003 mục 2a

- 02/12/2026 - App: frb 2.13.0, khoá CSDL cất trong kho bảo mật trước khi tạo CSDL, khoá app PIN Argon2id, chỉ mở `https` không userinfo - `docs/adr/ADR-0006-app-flutter-cau-noi-khoa-va-khoa-app.md`

- 02/12/2026 - Gói `.tmypack`: Ed25519 trên payload chuẩn hoá, TOFU có đối chiếu vân tay, `signers` thay toàn bộ (xoay 2 bước,
  thu hồi bằng khoá dự phòng), không khoá gốc TsuMIND; giám sát HEAD + chặn địa chỉ cục bộ, cho phép mạng riêng - `docs/adr/ADR-0005-*`

- 02/12/2026 - Kho SQLite3MC chỉ bật SQLCipher v4, khoá thô không KDF, LWW theo bản ghi + bia mộ xoá trắng, lệch giờ > 1 giờ từ chối lô, FTS5 không lưu nội dung - `docs/adr/ADR-0004-mo-hinh-du-lieu-ma-hoa-va-quy-tac-xung-dot.md`

- 02/12/2026 - Q1-Q6 chủ dự án chốt (sản phẩm TsuMIND; repo `Tmy156/LINK`; không lưu mật khẩu; độc lập ubnd-app; 0 đồng; i18n vi/en) - `docs/PLAN.md` mục 2
- 02/12/2026 - Lõi Rust + app Flutter mọi nền tảng + SQLCipher + TsuLink - `docs/adr/ADR-0001-kien-truc-tsutmylink.md`
- 02/12/2026 - Không lưu mật khẩu, mở bằng trình duyệt hệ điều hành - `docs/adr/ADR-0002-khong-luu-mat-khau-mo-bang-trinh-duyet.md`
- 02/12/2026 - Phát triển trong `Tmy156/LINK`, giữ trang cũ ở `legacy/` - `docs/adr/ADR-0003-repo-tmy156-link-va-trang-cu.md`

## Sự cố bảo mật

- 02/12/2026 - Repo công khai gốc chứa link trang tính "Sổ văn bản đi năm 2026" mở cho bất kỳ ai có link (HTTP 200 không đăng nhập).
  Chưa đọc nội dung. Đã báo chủ dự án (O2). Biện pháp chính: chủ trang tính hạn chế chia sẻ. Trạng thái: MỞ.
  Cập nhật 02/12: link đã gỡ khỏi trang công khai (PR #1); kiểm lại 20 giờ vẫn HTTP 200; quyết định không viết lại lịch sử (ADR-0003 mục 2b).
