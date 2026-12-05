# ADR-0003 - Phát triển trong repo `Tmy156/LINK`, giữ trang link cũ

- **Trạng thái**: Chấp nhận - 02/12/2026 (chủ dự án chốt PLAN Q2); bổ sung 2a (02/12), 2c (03/12/2026)

## 1. Bối cảnh

- `Tmy156/LINK` công khai, 67 commit, GitHub Pages bật với CNAME `xanuicam.vn`. Ngày 02/12/2026 `xanuicam.vn` trả 301 sang
  `thongtin.xanuicam.vn`, nên Pages thực tế không còn phục vụ ở tên miền đó.
- Tài khoản `tsudev-tsudev` chỉ có quyền đọc. Chủ dự án sẽ nhờ chủ `Tmy156` mời làm collaborator Admin.
- Quy tắc máy: repo mới của hệ thường nằm ở `tsumind-org`. Ở đây chủ dự án chọn giữ repo gốc để phối hợp với chủ `Tmy156`.

## 2. Quyết định

1. Mã nguồn Tsu Tmy LINK nằm trong `Tmy156/LINK`, giữ nguyên lịch sử. Không fork, không tạo repo trùng tên ở `tsumind-org`.
   Nếu sau này chuyển repo vào `tsumind-org` thì phải viết ADR mới, vì GitHub chỉ giữ chuyển hướng khi tên cũ không bị chiếm.
2. Chưa có quyền ghi: làm trên nhánh máy `phase-p0/khoi-tao`, không push. Có quyền: push nhánh, mở PR, ruleset bảo vệ `main`.
3. Trang link cũ chuyển vào `legacy/` ở P1; workflow Pages chỉ xuất bản `legacy/` cho tới khi website mới chạy (P10), sau đó
   trang cũ chuyển hướng tới `tmylink.tsumind.com`.
4. Hai link nhạy cảm (trang tính "Sổ văn bản đi năm 2026" đang mở công khai, nhóm Zalo nội bộ) đề xuất gỡ ở P1 khi chủ dự
   án đồng ý. Chủ trang tính đổi quyền chia sẻ, vì lịch sử git công khai vẫn còn link.
5. Không thêm `CNAME` mới trỏ `xanuicam.vn` hay miền con của nó: tên miền đó do hệ thống UBND quản lý (repo khác).

## 2a. Cập nhật 02/12/2026 (phiên P1) - repo đã chuyển sang `TsuTmyLINK/tsutmylink`

- Kiểm bằng API: `Tmy156/LINK` nay là `TsuTmyLINK/tsutmylink` (org `TsuTmyLINK` tạo 02/12/2026, 09:18 UTC). Tài khoản
  `tsudev-tsudev` là **admin org** và có `admin: true` trên repo. Tên cũ `Tmy156/LINK` còn chuyển hướng.
- Như mục 2 điểm 1: tên cũ `Tmy156/LINK` là **bất khả xâm phạm** - không tạo/fork/đổi tên repo nào thành `Tmy156/LINK`,
  nếu không GitHub bỏ chuyển hướng và link cũ, `git remote` cũ gãy im lặng. Việc chuyển do chủ dự án làm; ADR này ghi nhận
  thay cho ADR mới. Remote máy vẫn trỏ tên cũ (chuyển hướng) - đổi khi chủ dự án xác nhận.
- Cấu hình Pages lúc chuyển (đọc API `pages`): `build_type: legacy`, nguồn `main` thư mục `/`, `cname: xanuicam.vn`,
  `https_enforced: false`, `status: built`, công khai. Bảo mật repo lúc chuyển: secret scanning, push protection,
  Dependabot security updates đều **tắt**; chưa có ruleset nào.
- P1 đổi nguồn Pages sang `workflow` (`.github/workflows/pages.yml`, chỉ xuất bản `legacy/`).
- **Chủ dự án chốt 02/12/2026**: gỡ hẳn tên miền `xanuicam.vn` khỏi Pages và xoá tệp `CNAME` - dự án không thuộc hệ thống
  UBND, phát triển từ repo gốc trên GitHub. Trang cũ phục vụ ở địa chỉ mặc định `tsutmylink.github.io/tsutmylink/` cho
  tới P10. Gỡ link trang tính "Sổ văn bản đi năm 2026" và nhóm Zalo khỏi `legacy/` (O2 đồng ý; lịch sử git vẫn còn link).
- CODEOWNERS: `@tsumind-tsudev` theo lựa chọn của chủ dự án (cổng 5c báo lưu ý vì là tên người, chấp nhận).

## 2c. Cập nhật 03/12/2026 - khôi phục repo gốc `Tmy156/LINK`, tách biệt hẳn khỏi tsutmylink (chủ dự án chốt)

- **Chủ dự án chốt 03/12/2026**: tsutmylink là dự án cải tiến **tách riêng** khỏi dự án gốc. Khôi phục repo gốc `Tmy156/LINK`
  cho tài khoản cá nhân `Tmy156` để lưu trữ, không liên quan dự án này. Thay điểm "bất khả xâm phạm" của mục 2a.
- Hệ quả đã chấp nhận: khi `Tmy156` tạo lại `Tmy156/LINK`, GitHub **bỏ chuyển hướng** từ tên cũ sang `TsuTmyLINK/tsutmylink`.
  Trước đó repo này đã đổi mọi chỗ dùng URL cũ (`Cargo.toml`, `SECURITY.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`; remote máy
  đã trỏ tên mới). Link cũ bên ngoài (nếu có) sẽ mở repo gốc thay vì tsutmylink.
- Nội dung khôi phục: đúng **67 commit gốc** của `Tmy156`, đỉnh `d43627b` (09/07/2026, "Create CNAME") - không kèm commit nào
  của tsutmylink. Máy agent không đăng nhập `Tmy156` ⇒ chủ `Tmy156` tạo repo trống, rồi hoặc mời `tsumind-tsudev` (Write) để
  agent đẩy, hoặc tự đẩy từ tệp bundle (`docs/HUONG_DAN_KHOI_PHUC_REPO_GOC.md`).
- Lưu ý bảo mật: lịch sử gốc chứa link trang tính "Sổ văn bản đi năm 2026" + nhóm Zalo (mục 2b, O2). Khuyến nghị đặt repo
  khôi phục **Private** cho tới khi O2 xong; tệp `CNAME` (`xanuicam.vn`) vô hại nếu không bật Pages (không bật lại Pages).
- Agent tsutmylink KHÔNG đẩy mã tsutmylink lên `Tmy156/LINK`, không tạo/đổi tên repo nào ở tài khoản `Tmy156`.

## 2d. Cập nhật 05/12/2026 - repo gốc đã khôi phục qua Transfer

- Chủ dự án chọn bàn giao qua Transfer (tài khoản khác không tạo được repo dưới tài khoản cá nhân `Tmy156`): agent tạo repo Private tạm
  `tsumind-tsudev/LINK`, đẩy bundle `LINK-goc-d43627b.bundle` (67 commit, 100% tác giả `Tmy156`); chủ dự án gửi Transfer; chủ `Tmy156`
  chấp nhận cùng ngày. Kiểm API: `Tmy156/LINK` Private, chủ `Tmy156`, đỉnh `main` = `d43627b17e6c`, Pages chưa bật.
- Tên tạm `tsumind-tsudev/LINK` nay chuyển hướng sang `Tmy156/LINK`. Tên `Tmy156/LINK` không còn chuyển hướng về tsutmylink (đã chấp nhận ở 2c).
- Bật Pages để khôi phục giao diện gốc: chỉ sau O2 hoặc commit gỡ 2 link nhạy cảm do chủ `Tmy156` đồng ý; không thêm `CNAME` `xanuicam.vn`.

## 2b. Lịch sử git còn link trang tính - KHÔNG viết lại (quyết định 02/12/2026, chủ dự án uỷ quyền chọn phương án tối ưu)

- Link trang tính là **URL năng lực** (ai có link là đọc được). Cách thu hồi duy nhất có hiệu lực là **đổi quyền chia sẻ
  trang tính** sang "Bị hạn chế" (hoặc chuyển dữ liệu sang bản sao mới chia sẻ đích danh rồi xoá bản cũ). Sau đó link trong
  lịch sử vô hại: mở ra chỉ thấy yêu cầu đăng nhập + xin quyền.
- Viết lại lịch sử (`git filter-repo` + force-push `main`) **không thu hồi được**: repo công khai từ 07/2026 (đã có thể bị sao
  chép/lập chỉ mục); GitHub giữ commit cũ qua `refs/pull/*` của PR #1-#5 và truy cập theo SHA cho tới khi GitHub Support dọn;
  trong khi lại đổi SHA của mọi commit P0-P4 (gãy tham chiếu trong phiếu, AKB, PR), phải mở ruleset cho force-push.
  Đúng nguyên tắc `SECURITY_BASELINE.md` mục 9.2: thu hồi trước, không tự xoá lịch sử.
- Agent không có quyền vào Google Drive của chủ trang tính ⇒ bước đổi quyền chia sẻ do chủ dự án/chủ trang tính làm
  (hướng dẫn trong `logs/STATE.md` mục "Việc chờ chủ dự án"). Kiểm lại bằng: truy cập link không đăng nhập phải ra trang
  đăng nhập/xin quyền, không còn HTTP 200 nội dung.

## 3. Hệ quả

- Không phụ thuộc thời điểm chủ `Tmy156` cấp quyền để làm P2-P7 trên máy; chỉ P1 và các bước push/CI phải chờ.
- Trong lúc chưa push, CI chưa chạy: mỗi Phase phải chạy cổng ở máy và ghi kết quả vào phiếu.
