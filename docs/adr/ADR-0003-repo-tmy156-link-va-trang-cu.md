# ADR-0003 - Phát triển trong repo `Tmy156/LINK`, giữ trang link cũ

- **Trạng thái**: Chấp nhận - 02/12/2026 (chủ dự án chốt PLAN Q2)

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

## 3. Hệ quả

- Không phụ thuộc thời điểm chủ `Tmy156` cấp quyền để làm P2-P7 trên máy; chỉ P1 và các bước push/CI phải chờ.
- Trong lúc chưa push, CI chưa chạy: mỗi Phase phải chạy cổng ở máy và ghi kết quả vào phiếu.
