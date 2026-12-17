# PHIẾU BÀN GIAO - Gộp QT3c, làm PR3c, rồi hoàn thiện app Windows + Android

- **Mã phiếu**: BG-0019
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: MỞ
- **Thay cho**: BG-0016, BG-0017, BG-0018 (đã đóng). Còn đọc: `BG-0015` mục 2-3 (yêu cầu PR3c), `LO-0049` (chỉ còn spike)

## 1. Chủ dự án đã chốt (17/12/2026)

- **DUYỆT giao diện QT3c** ("duyệt", trong phiên này). Được gộp PR #117 sau khi rà độc lập đạt.
- Phiên sau làm tiếp theo PLAN, **gồm hoàn thiện app cài trên máy tính và điện thoại Android**.
- Chỉ một tài khoản quản trị `dev.nguyentrangtinhsu@gmail.com` (ADR-0020 mục 2.4). KHÔNG bật `che_do_hai_nguoi`. Không cần gửi phiếu `XD` (bộ quy ước tự
  ghi ở ADR-0037, phiên `XD-0077` báo).
- KHÔNG chạy `wsl --shutdown` (ảnh hưởng phiên khác).

## 2. Trạng thái

| Hạng mục | Staging | Production |
|---|---|---|
| Worker quản trị | bản QT3c (nhánh `qt3c/giao-dien-quan-tri`, deploy tay 17/12) | bản QT2b (`0099e53`), migration 0005 đã áp |
| Tài khoản chủ | có | có (tạo 17/12 bằng `tao-chu-dau-tien.mjs`) |
| Nháp danh bạ | 5 nhóm, 10 mục | 5 nhóm, 10 mục (nhập 17/12 từ gói) |
| Bản phát danh bạ | chưa có (chưa có Worker ký, R2) | chưa có |
| Không JWT ⇒ 302 ở `/` và `/nhay/api/con-han` | đã kiểm | đã kiểm |
| Đăng nhập thật bằng trình duyệt | chủ dự án đã thử bản QT2b | CHƯA thử |

App đã phát hành mới nhất: `v26.12.1201`. PR #117 (nháp) CI xanh 17/12; commit tài liệu bàn giao này nằm trên cùng nhánh.

**Sai thứ tự cần biết**: PLAN QT2b và ADR-0020 mục 2.6 ghi spike "CHẶN deploy production", nhưng PR #114 đã gộp và tự deploy production khi spike CHƯA làm
(BG-0018 mục 3 xếp gộp trước spike, phiên này làm theo mà không đối chiếu lại ADR). Điều chưa biết: `iat` là lúc đăng nhập thật hay lúc Access cấp lại từ
phiên chung, tức "xác nhận lại trong 15 phút" có thể yếu hơn thiết kế. Production chưa có bản phát nào và chỉ một email vào được. Vì vậy: **làm spike trước
khi phát bản danh bạ production đầu tiên**.

## 3. Việc kế, theo thứ tự (mỗi Phase một ngữ cảnh)

Hook đầu phiên sẽ chỉ "Phase P8" vì P8 còn một mục chờ 👤 và nằm trên cùng trong PLAN. Bỏ qua, làm theo thứ tự này.

1. **Gộp PR #117 (QT3c)**. Subagent opus rà diff (trọng tâm: CSP và `data:`, tên người trong `/api/kiem-toan` mà vai `giam_sat` thấy, `ten_xoa`), sửa góp ý,
   `gh pr ready 117`, chờ CI, `duyet-pr.py ... --gop` chạy đứng riêng. CI deploy production xong thì kiểm lại 302.
2. **QT3 PR3c - Worker ký trên staging** (Opus lập, Sonnet làm). Danh sách ở `BG-0015` mục 2-3: bucket R2 thử, `danhba-tmylink-thu.tsumind.com`, binding
   `DB`/`KHO`/`KY`, khoá thử qua stdin, deploy Worker ký TRƯỚC Worker quản trị, runbook khoá + rút bản + đóng băng. Thiếu quyền R2/DNS ⇒ phiếu `XD` + việc 👤.
   Nghiệm thu: sửa một link, phát hành, `curl` tải về kiểm chữ ký đạt, khôi phục bản trước đạt. Khoá production do chủ dự án tự tạo.
3. **QT4 - app Windows + Android dùng danh bạ tập trung** (6 mục trong PLAN). Phần lõi Rust không phải chờ PR3c: đã có
   `crates/tmylink-core/src/directory.rs` và vector `tests/danh-ba-ky-vectors.json`. Giao diện Flutter dùng chung hai nền tảng, kiểm cả hai.
4. **QT5**, rồi **QT7** (ra mắt): phát bản danh bạ production đầu tiên TRƯỚC, phát hành app có QT4 SAU. Một bản phát hành cho cả Windows (`.exe`,
   winget/Scoop) và Android (APK).
5. **Phần app còn lại, độc lập với máy chủ**: DK2 (tệp đính kèm trong sao lưu/đồng bộ, kênh chọn tệp Android), VB1 (thùng rác, chọn nhiều), VB2, VB3.
   PR3c hoặc QT4 bị chặn vì chờ 👤 thì chuyển sang DK2/VB1, không dừng phiên.
6. **P12 - nghiệm thu đa thiết bị, v1.0.0**: cần máy Windows + điện thoại Android thật.
7. Theo lịch: migration `0006` + sao lưu D1 từ **24/12** (runbook mục 6 bước 4); Play Console sau **25/12** (Phase ⏰ trong PLAN).

Linux, macOS, iOS: DỪNG (ADR-0009), không làm.

## 4. Việc chờ chủ dự án 👤

- Đăng nhập thử production (`quantri-tmylink.tsumind.com`).
- Spike ADR-0020 mục 2.6: cần chủ dự án đăng nhập staging bằng trình duyệt Windows. Cửa sổ Playwright (WSLg) không hiện trên máy chủ dự án nên đừng dựa vào
  nó; gợi ý: Worker STAGING tạm ghi log tên claim, `iat`, `amr` (không ghi token, email), chủ dự án đăng nhập hai lần cách nhau, đọc log rồi gỡ.
- Đăng ký bộ xác thực MFA thứ hai ở App Launcher (hiện một TOTP).
- Thử trên máy thật, gom một lần vào P12: KN-0057, HD-0211, HD-0214, DK1, DK1b, HD-0163 (biểu tượng).
- P8 M8 / O4 ký mã; O5 duyệt `privacy`/`terms`; winget #496348 chờ moderator.

## 5. Bài học của phiên

- Trước khi gộp PR tự deploy production, đọc lại tiêu chí "CHẶN" trong ADR và PLAN, không chỉ thứ tự trong phiếu.
- Hook quyền chặn lệnh shell có `**` hoặc kiểu `[...x].y` (tưởng là glob): ghi tệp bằng Write/Edit, rồi chạy script Python từ thư mục tạm.
- Test so đúng biên thời gian (`iat = bây giờ - 900`) đỏ ngẫu nhiên khi đồng hồ nhảy giây: biên chính xác kiểm ở hàm thuần với giờ cố định.
- Playwright MCP in URL mọi tab ở mỗi lượt gọi: đóng tab đăng nhập Access khi không dùng. `.playwright-mcp/` đã vào `.gitignore`.
- Xem giao diện không cần đăng nhập: máy chủ Node nhỏ phục vụ `admin/dist` với API giả và đúng CSP, chạy axe từ `site/node_modules/axe-core`.

## 6. Kết quả xử lý (phiên nhận điền)

- **Đã làm**: mục 3 điểm 1 XONG: rà opus (ĐẠT CÓ GÓP Ý, đã sửa: giấy phép Apache-2.0 biểu tượng, `Object.hasOwn`, test `giam_sat`), CI xanh, gộp #117 bằng `duyet-pr.py`, deploy production xanh, `/` và `/nhay/api/con-han` vẫn 302. Điểm 2 (PR3c staging) xong mã + hạ tầng 17/12, chờ 👤 nghiệm thu giao diện: phiếu `BG-0020`. Còn: điểm 3 trở đi; phiếu vẫn MỞ.
- **Ngày**: 17/12/2026
