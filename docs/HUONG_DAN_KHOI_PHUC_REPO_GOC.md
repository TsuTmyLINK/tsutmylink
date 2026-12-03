# Hướng dẫn khôi phục repo gốc `Tmy156/LINK`

Theo ADR-0003 mục 2c (chủ dự án chốt 03/12/2026): repo gốc `Tmy156/LINK` được khôi phục cho tài khoản cá nhân `Tmy156` để
lưu trữ, **tách biệt hoàn toàn** khỏi dự án Tsu Tmy LINK (`TsuTmyLINK/tsutmylink`).

- Nội dung: đúng **67 commit gốc** của `Tmy156`, đỉnh `d43627b` (09/07/2026, "Create CNAME"). Không có commit nào của tsutmylink.
- Tệp bundle trên máy agent: `~/projects/_khoi-phuc-Tmy156-LINK/LINK-goc-d43627b.bundle`
  (sha256 `4a0904a8a483de8753c7adf3ca183cbf31d35a8bd893525d705c40125809bbe7`).

## Bước 1 - chủ `Tmy156` tạo repo trống

1. Đăng nhập GitHub bằng tài khoản `Tmy156` → nút **+** → **New repository**.
2. **Owner**: `Tmy156`, **Repository name**: `LINK`.
3. Khuyến nghị chọn **Private** (lịch sử gốc còn link trang tính "Sổ văn bản đi năm 2026" và nhóm Zalo - xem `logs/STATE.md`
   mục O2). Chuyển Public sau khi trang tính đã đổi quyền chia sẻ sang "Bị hạn chế".
4. **KHÔNG** tích "Add a README", "Add .gitignore", "Choose a license" (repo phải trống) → **Create repository**.

Lưu ý: tạo xong thì đường dẫn cũ `github.com/Tmy156/LINK` sẽ mở repo gốc này, không còn chuyển sang `TsuTmyLINK/tsutmylink`.

## Bước 2 - đẩy lịch sử gốc (chọn MỘT cách)

**Cách A - nhờ agent đẩy**: repo `Tmy156/LINK` → **Settings** → **Collaborators** → **Add people** → `tsumind-tsudev`
(quyền Write là đủ). Báo agent; agent chấp nhận lời mời rồi chạy:

```bash
git clone -b main ~/projects/_khoi-phuc-Tmy156-LINK/LINK-goc-d43627b.bundle LINK-goc && cd LINK-goc
GH_TOKEN=$(gh auth token --user tsumind-tsudev) git -c credential.helper= -c 'credential.helper=!gh auth git-credential' \
  push https://github.com/Tmy156/LINK.git main
```

Xong thì chủ `Tmy156` có thể gỡ `tsumind-tsudev` khỏi Collaborators.

**Cách B - chủ `Tmy156` tự đẩy** (nhận tệp `.bundle` từ chủ dự án), trên máy có Git:

```bash
git clone -b main LINK-goc-d43627b.bundle LINK
cd LINK
git remote set-url origin https://github.com/Tmy156/LINK.git
git push -u origin main
```

## Bước 3 - lưu trữ (tuỳ chọn)

- Repo → **Settings** → cuối trang **Archive this repository** để khoá chỉ đọc.
- **Không** bật lại GitHub Pages: tệp `CNAME` trỏ `xanuicam.vn` (tên miền do hệ thống UBND quản lý, ADR-0003 mục 2 điểm 5).

## Kiểm lại

- `github.com/Tmy156/LINK` hiện 67 commit, commit mới nhất `d43627b` "Create CNAME".
- `github.com/TsuTmyLINK/tsutmylink` vẫn hoạt động bình thường (không bị ảnh hưởng).
