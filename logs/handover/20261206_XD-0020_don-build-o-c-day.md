# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - KHẨN: ổ C đầy, dọn bản build để VHDX WSL ngừng phình

- **Mã phiếu**: XD-0020
- **Từ**: `tsumind-org/tsumind-standards` (phiên tsudev-standards-22, theo yêu cầu chủ dự án) - **Đến**: `tsutmylink`
- **Thời điểm**: 14:01 06/12/2026
- **Trạng thái**: HOÀN THÀNH
- **Ưu tiên / hạn**: KHẨN - làm ngay khi đọc, trước mọi việc khác

## 1. Bối cảnh

Ổ C (390 GB) còn ~100 MB trống. `ext4.vhdx` của WSL đã chiếm 313 GB và đang phình theo từng lần ghi mới (307,6 → 313,2 GB trong vài phút,
06/12/2026). VHDX hết chỗ phình thì WSL gặp lỗi ghi và có nguy cơ hỏng ext4 (sự cố WR1 27-28/11). Xoá trong WSL không trả dung lượng cho ổ C
ngay, nhưng tạo khối trống để ext4 dùng lại thay vì làm VHDX phình thêm. Sau đó chủ dự án mới thu nhỏ VHDX (việc 👤, `DISK_AND_WSL_SAFETY.md` D1-D2).
Phiên bộ quy ước đã dọn build của các repo không có phiên (tsuguard, tsucwico, ubnd-app, lotus-share: 37 GB). Repo này có phiên đang chạy
nên phiên bộ quy ước KHÔNG xoá hộ (`DISK_AND_WSL_SAFETY.md` mục 6.2 điểm 1).

## 2. Việc / đề xuất cụ thể

Số đo 06/12/2026: `target/debug` 34,5 GB, `target/llvm-cov-target` 2,2 GB, `target/release` 1,6 GB, `apps/tmylink/build` 4,2 GB, `fuzz/target` 1,5 GB (tổng repo 45 GB).

- [ ] Ngay: không chạy build/test/tải gói mới cho tới khi xong phiếu này.
- [ ] Xoá phần dựng lại được mà nhánh hiện tại không cần ngay: `target/llvm-cov-target`, `fuzz/target` (giữ `corpus/` + ca lỗi),
      `target/release` và `target/<triple>` nếu Release đã đủ tệp, build Flutter `apps/*/build`. Dùng `cargo clean`/`cargo clean --manifest-path fuzz/Cargo.toml`,
      không `git clean -fdx` (mục 6.2).
- [ ] `target/debug`: nếu > 10 GB thì `cargo clean` cả target (build lại mất vài phút, đổi lại chục GB). Không xoá khi đang có build chạy.
- [ ] Chặn phình từ nguồn (mục 6.3): `[profile.dev] debug = "line-tables-only"` và `[profile.dev.package."*"] debug = false` trong `Cargo.toml`
      workspace nếu chưa có (PR riêng).
- [ ] Ghi số đo trước/sau vào mục 7, nhắn lại phiên `tsudev-standards-22` (hoặc phiên bộ quy ước đang chạy).

## 3. Bằng chứng

- `df -h /mnt/c`: 390G dùng, 112M trống; VHDX `%LOCALAPPDATA%\wsl\{736ed84a-...}\ext4.vhdx` 313,2 GB.
- Nhật ký dọn của phiên bộ quy ước: `~/.local/share/tsumind/don-dia-20261206.log`.

## 4. Bài học rút ra

- Ổ C chứa VHDX mà dưới 15% trống thì mọi phiên phải dừng build lớn (mục 6.4 điểm 2); build debug Rust không giới hạn thông tin gỡ lỗi
  phình tới 30-60 GB mỗi repo.

## 5. Phương án và lý do

| Phương án | Ưu | Nhược | Bên đề xuất |
| --- | --- | --- | --- |
| Phiên của repo tự dọn theo phiếu (chọn) | Đúng mục 6.2, không cắt ngang việc đang làm | Phải chờ phiên đọc phiếu | tsumind-standards |
| Phiên bộ quy ước xoá hộ | Nhanh | Có thể xoá build đang dùng giữa chừng | (loại) |

## 6. Tiêu chí xong

- Phần build không cần của repo đã xoá; `du -sh target` sau dọn ghi ở mục 7; profile dev đã giới hạn debug (hoặc ghi lý do giữ).

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: không có build nào đang chạy (kiểm `pgrep`). `cargo clean` cả workspace (xoá 39,6 GiB: `target/debug` 34 GB, `llvm-cov-target`
  2,2 GB, `release` 1,6 GB), `cargo clean --manifest-path fuzz/Cargo.toml` (1,9 GiB, giữ `corpus/`, `artifacts/`, `seeds/`), xoá `apps/tmylink/build`
  (4,2 GB). Trước: repo ~45 GB, ext4 `/` dùng 241 GB. Sau: `target`, `fuzz/target`, `apps/tmylink/build` không còn; `/` dùng 107 GB.
  `Cargo.toml`: `[profile.dev] debug = "line-tables-only"` + `[profile.dev.package."*"] debug = false` (PR riêng `chore/xd-0020-gioi-han-debug`,
  kiểm bằng CI - không build cục bộ khi ổ C còn đầy).
- **Ngày**: 06/12/2026
- **Ghi chú cho phiên gửi**: dung lượng VHDX trên ổ C chỉ giảm sau khi chủ dự án thu nhỏ VHDX (D1-D2). Repo không chạy build cho tới khi được báo ổ C có chỗ.
