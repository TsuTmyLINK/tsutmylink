# PHIẾU BÀN GIAO - Nghiệm thu máy chủ chính thức bằng đơn vị giả

- **Mã phiếu**: BG-0027
- **Từ**: `agent-tsutmylink` (phiên 25-26/12) - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 26/12/2026
- **Trạng thái**: ĐÓNG, việc còn lại chuyển sang `BG-0028`
- **Mô hình**: Opus (dữ liệu production, khôi phục)

## 1. Đang ở đâu

- `main` sạch, không PR mở, không worktree dở. Đã gộp #205-#215.
- Máy chủ chính thức `api-tmylink.tsumind.com` và trang quản trị `quantri-tmylink.tsumind.com` chạy bản #214, chưa có đơn vị nào. Trang quản trị thử cũng ở bản #214.
- Máy chủ thử nghiệm thu bản đủ (tệp 30 MiB) đạt 60/60 ngày 26/12.
- KHÔNG đưa dữ liệu thật lên trước khi xong mọi dòng `[ ]` cuối `docs/phap-ly/MAU-THOA-THUAN-XU-LY-DU-LIEU.md`.

## 2. Chờ chủ dự án

1. Ở `quantri-tmylink.tsumind.com`: tạo "Đơn vị thử nghiệm" (bộ phận Văn phòng, Chuyên môn; quản trị Nguyễn Văn Thử), lý do "Nghiệm thu máy chủ".
2. Chờ hơn 15 phút, bấm Cấp mã: trang có bắt đăng nhập lại không (ADR-0020 mục 2.6). Không gửi mã vào chat.
3. Kiểm tệp khoá trên USB có đủ hai dòng `AGE_DANH_TINH=`, `KEK_TEP=`. Không gửi nội dung.
4. Xem lại các số trong ngoặc vuông ở Điều 5 của thoả thuận mẫu.
5. Phiên điều phối xử lý HD-0282, phiên website xử lý HD-0283 (tệp phiếu đang nằm chưa commit ở hai repo đó).

## 3. Làm tiếp, theo thứ tự

1. Có đơn vị giả: nghiệm thu production theo `docs/runbooks/API-HA-TANG.md` (tệp, sao lưu, khôi phục). `nghiem-thu-thu.mjs` CHỈ dành cho staging: production không có đường
   `/thu/`, nên dùng máy thật hoặc app bản thử để tạo văn bản và tệp. Bước giải mã bản sao lưu cần khoá do chủ dự án giữ: soạn lệnh để chủ dự án tự chạy, không xin khoá.
2. Người duyệt cho production: Environment `production` đang dùng chung cho API, trang quản trị, website và `cloudflare-verify`, chưa có người duyệt. Tách Environment riêng cho API +
   trang quản trị (chủ dự án duyệt), website vẫn tự lên. Cần token triển khai mới đặt vào Environment đó (token CI khác token máy, ADR-0003 bộ quy ước).
3. Trước đơn vị thật thứ hai: vai trò hẹp cho quản trị đơn vị trên trang quản trị (PLAN TT8).
4. Lúc phát hành app có chế độ Đơn vị: sửa `/privacy`, điều khoản mục 6, An toàn dữ liệu trên Play, `/tai-ve/`, trang chủ, phiếu `WEB`.

## 4. Bẫy đã gặp

- Worktree cũ thiếu gói mới thì `nghiem-thu-thu.mjs` trượt mục "bản xuất trao đơn vị" với `ERR_MODULE_NOT_FOUND`: chạy lại `npm ci` trong `server/`.
- `src/gen/kiem-tep.wasm` (server) và `worker/gen/kiem-url.wasm` (admin) bị gitignore: worktree mới phải chạy `npm run build:wasm`.
- npm trên máy này bỏ trường `libc` khỏi `package-lock.json` khi cài thêm gói: khôi phục trước khi commit.
- Trang quản trị STAGING deploy tay (`QUAN-TRI-HA-TANG.md`), không tự lên khi gộp.

## Kết quả

- Mục 3.2 xong (PR #217): Environment `production-may-chu`, token mới, đã thu hồi token cũ.
- Mục 3.1 có kịch bản sẵn nhưng chưa chạy được: tạo đơn vị trên production lỗi. Mục 3.1, 3.3, 3.4 chuyển sang `BG-0028` (CN1, CN6; 3.3 vẫn ở PLAN TT8).

## Bài học rút ra

- AKB `LES-20261226-0101-fd68` (xoá theo lịch), `LES-20261226-0145-c6e0` (lọc nhật ký có chuỗi băm, trang riêng tư).
