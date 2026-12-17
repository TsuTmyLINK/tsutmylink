# PHIẾU BÀN GIAO - QT3: PR3b phần máy chủ xong, việc kế PR3b-ui rồi PR3c

- **Mã phiếu**: BG-0015
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: ĐÓNG (17/12/2026, PR3c staging xong, tiếp ở BG-0020)

## 1. Đã xong (nhánh `qt3/phat-hanh-api`)

- `admin/migrations/0004_phat_hanh.sql`: bảng `yeu_cau_phat` (bản ghi duyệt Worker ký đối chiếu, trạng thái `cho_duyet → san_sang → dang_ky → da_dung|huy`),
  cột mới của `ban_phat` (`so_goc`, `tu_duyet`, `yeu_cau_id`), cờ `dong_bang`, `nhap_chua_duyet` trong `co_he_thong`.
- `admin/ky/luat.ts` (dùng chung hai Worker): người phát hành, luật hai người, đóng băng, trần toàn hệ (6/giờ, 30/ngày; khôi phục 12/giờ riêng),
  `kiemNoiDung` (hình dạng chặt, chữ NFC không ký tự định hướng/độ rộng 0, URL qua WASM), `docNhap` (mục ẩn không vào bản phát) + vân tay nháp, `bamNoiDung`.
- `admin/ky/index.ts`: `POST /phat {yeu_cau_id}` (nhận một lần, tự kiểm lại mọi điều kiện, số = max(D1, R2) + 1, giữ chỗ UNIQUE, ký, tự kiểm khoá khớp
  khoá công khai, R2 `onlyIf`, lỗi ⇒ `huy`); `GET /hien-hanh` cho bảng khác biệt. Thiếu `DB`/`KHO`/`KHOA_KY`/`KHOA_CONG_KHAI` ⇒ 503.
- `admin/worker/danh-ba/phat-hanh.ts`: `xem-truoc`, `ban-phat`, `phat-hanh`, `khoi-phuc`, `yeu-cau/{id}/duyet|huy`, `dong-bang`; `api.ts`: gỡ đóng băng
  `/api/he-thong/dong-bang/go` qua đề nghị (luôn cần người phát hành khác, không chờ 24 giờ). `openapi.yaml` 0.4.0.
- Quyết định thiết kế: khi luật hai người có hiệu lực, người bấm phát hành KHÔNG được nằm trong `dm_nguoi_sua` (người bấm chính là người duyệt thứ hai,
  `ban_phat.duyet_boi` = người bấm). Nháp nhập bằng lệnh `nhap-tu-goi.mjs` đặt cờ `nhap_chua_duyet` ⇒ tài khoản `chu` không tự phát bản đầu.
- Test: 144 (thêm 36, gồm hồi quy rà độc lập: một người, hai người, nhập bằng lệnh, đóng băng + gỡ, khôi phục cần người thứ hai, trần, ký tự định hướng, Worker ký từ chối yêu cầu
  giả/đã dùng/quá hạn/băm lệch/R2 hỏng/onlyIf trượt/khoá lệch/bản gốc bị thay/URL cũ nay trượt, sửa chen giữa lúc ký).

## 2. Việc kế

- **PR3b-ui**: `admin/web/` màn Phát hành (xem trước đúng như app, bảng khác biệt + dấu đổi tên miền, nút phát hành/khôi phục/duyệt/huỷ/đóng băng, báo
  trước `toi_da_sua`, thử thách gắn hành động qua `/api/xac-thuc-lai/bat-dau` với `hanh_dong`).
- **PR3c**: bucket R2 thử + `danhba-tmylink-thu.tsumind.com`, binding `DB`/`KHO` + `vars.KHOA_CONG_KHAI` ở `ky/wrangler.jsonc`, service binding `KY` ở
  `wrangler.jsonc` (deploy Worker ký TRƯỚC Worker quản trị), khoá thử qua stdin, runbook khoá; job deploy Worker ký + `d1 migrations apply` 0004.
- Rà độc lập opus của PR3b: xem mục 4.

## 3. Lưu ý

- Công cụ ghi tệp của agent đổi chuỗi `\u` + 4 chữ số hex thành ký tự thật (gây lỗi `no-irregular-whitespace`): trong mã dùng `String.fromCharCode`
  hoặc ghi bằng python với `chr(92)`.
- Nếu R2 đã ghi xong mà lô D1 cuối lỗi: Worker ký trả `{so, canh_bao}` và cố ghi `da_phat` (bản đó ĐANG phục vụ).

- PR3c: runbook đóng băng phải có bước kiểm bản đang phục vụ sau khi bấm (khe D1/R2); giám sát dòng kiểm toán `danh_ba.ky.khong_ro`, `doi_soat`.
- Rà opus lượt 1: KHÔNG ĐẠT (A-C cao, D-F trung, G-I thấp, J thiếu test). Đã sửa A-F, H, I, J; G xử lý một phần: `xem-truoc` trả `muc_an` để người
  phát thấy mục ẩn, dấu người sửa mục ẩn vẫn bị xoá khi phát - PR3b-ui PHẢI hiện danh sách này.
- Rà opus lượt 2: KHÔNG ĐẠT (K, L, M mới). Đã sửa: Worker ký có `POST /doi-soat` gọi trước khi xét khôi phục (K); cờ `ban_phat.hong` (L); lượt
  kết thúc trễ không xoá dấu người sửa (M); `xem-truoc` báo `trung_ban_hong`, `con_nguoi_phat_duoc` (N, O); bản cũ trả kèm trạng thái (P).
- PR3b-ui PHẢI: hỏi rõ "bản đang phục vụ có hỏng không" ở mỗi lượt phát (`ban_truoc_hong` bắt buộc, nằm trong nội dung gắn passkey), nút đánh
  dấu hỏng, báo khi không còn ai phát được (runbook: thêm người phát hành, hoặc tắt chế độ hai người qua đề nghị 24 giờ).
- Rà opus lượt 3 (`63fe8cb`): ĐẠT CÓ GÓP Ý. Đã sửa Q (lượt phát gửi `hien_hanh_so` đã thấy, gắn passkey, đối soát trước), S (dấu hỏng xét theo băm),
  T, và R phần passkey gắn số bản. PR3c: runbook rút bản phải xử lý ca hệ hai người, một người bị chiếm và đã đánh dấu hỏng bản tốt.
- Rà opus lượt 4 (`0ab352e`): ĐẠT CÓ GÓP Ý. Đã sửa U (rút bản tay trên R2 xong vẫn phát được), V (khai hỏng khi chưa có bản ⇒ 400). Runbook rút
  bản ở PR3c: sau khi rút tay phải đánh dấu hỏng qua `ban-phat/{so}/hong`; dấu theo băm nên đi theo nội dung sang cả số mới.

## 4. Kết quả xử lý

PR3b (#109) đã gộp vào `main` 17/12/2026, CI Admin xanh, migration 0004 + deploy production thành công. Việc kế: PR3b-ui rồi PR3c (mục 2-3). Giữ phiếu MỞ tới khi PR3c xong.

## 5. Bắt đầu phiên sau (agent `agent-tsutmylink`, 17/12/2026)

Phiên này đóng ở ngưỡng ngữ cảnh: không còn tiến trình nền, khoá hay theo dõi nào treo. `main` đang ở `2d8fff4` (+ PR tài liệu chốt phiên #110 nếu đã gộp).

1. Đọc `AGENTS.md`, `logs/STATE.md`, phiếu này, rồi `docs/adr/ADR-0019-*` mục 2.3-2.4 và `docs/security/qt0-spike.md` khi cần. `akb start "QT3 PR3b-ui"`.
2. **Việc kế 1 - PR3b-ui** (Sonnet, `admin/web/`): màn Phát hành. Đã có API: `GET xem-truoc` (bam, noi_dung, loi, khac_biet, muc_an, trung_ban_hong, con_nguoi_phat_duoc, toi_da_sua, hien_hanh_so, hai_nguoi, dong_bang), `GET ban-phat` + `ban-phat/{so}`, `POST phat-hanh|khoi-phuc|yeu-cau/{id}/duyet|huy|dong-bang|ban-phat/{so}/hong`, `POST he-thong/dong-bang/go`. Mọi POST ghi cần `xac_thuc` = thử thách WebAuthn gắn hành động (xem `GAN_HANH_DONG` trong `quyen.ts` và `kiemGanHanhDong` trong `api.ts`; nội dung gắn của phát hành là `{bam, ban_truoc_hong:'0'|'1', hien_hanh_so}`). Phải hiện: xem trước + bảng khác biệt + dấu đổi tên miền, `muc_an`, hỏi rõ "bản đang phục vụ có hỏng không", báo `trung_ban_hong` / `con_nguoi_phat_duoc` / `toi_da_sua`, nút đóng băng + gỡ, duyệt/huỷ khôi phục (xem bản gốc bằng `ban-phat/{so}` trước khi duyệt). Mô hình: giao diện cần chủ dự án duyệt bố cục (hỏi trước khi làm).
3. **Việc kế 2 - PR3c** (Opus lập, Sonnet làm): bucket R2 thử + `danhba-tmylink-thu.tsumind.com`, binding `DB`/`KHO` + `vars.KHOA_CONG_KHAI` ở `admin/ky/wrangler.jsonc`, service binding `KY` ở `admin/wrangler.jsonc` (deploy Worker ký TRƯỚC Worker quản trị), khoá thử qua stdin (`wrangler secret put`, không in), job deploy Worker ký, runbook khoá + runbook rút bản/đóng băng (xem mục 2-3 phiếu này). Thiếu quyền ⇒ phiếu `XD` + việc 👤 vào STATE. 👤 khoá production do chủ dự án tự chạy.
4. Việc 👤 còn: tạo chủ đầu tiên trên staging (`docs/runbooks/QUAN-TRI-HA-TANG.md` mục 4) + 2 passkey rồi thử lượt 409 `xung-dot`; winget #496348; nghiệm thu icon (HD-0163).
5. Cuối phiên: cập nhật phiếu mới (BG-0016), STATE, PLAN, `akb close`, `akb sync --project tsutmylink`.
