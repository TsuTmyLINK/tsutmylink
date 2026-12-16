# PHIẾU BÀN GIAO - QT2 xong; việc kế: hoàn tất QT1 trên hạ tầng thật, rồi QT3

- **Mã phiếu**: BG-0012
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: HOÀN THÀNH
- **Nhánh git**: `qt2/tai-khoan-passkey` (đã đẩy; xem PR của nhánh)

## 1. Việc đã làm xong

- Phase QT2: `admin/worker/{api,phien,passkey,quyen,tan-suat,kiem-toan*}.ts`, migration `0002`, giao diện `admin/web/`, lệnh
  `admin/scripts/tao-chu-dau-tien.mjs`, 70 test, `openapi.yaml`, runbook mục 4-5. Rà độc lập opus 3 lượt, lượt cuối ĐẠT CÓ GÓP Ý (đã sửa).

## 2. Việc dang dở + bước tiếp theo CỤ THỂ

- [ ] Kiểm PR nhánh `qt2/tai-khoan-passkey`: CI xanh, gộp bằng `duyet-pr.py` (làn C, ĐỨNG RIÊNG) nếu chưa gộp.
- [ ] Làm nốt QT1 theo phiếu XD-0076 mục 3-5 (`~/projects/tsudev/logs/handover/20261217_XD-0076_*`, mục 4 có `database_id`, `ACCESS_AUD`
  hai môi trường): PR điền `admin/wrangler.jsonc`; trong `.github/workflows/admin.yml` đổi `secrets.CLOUDFLARE_API_TOKEN` ⇒
  `secrets.CLOUDFLARE_ADMIN_API_TOKEN` ở cả ba bước (KHÔNG đụng secret của Pages).
- [ ] Áp migration `0001` + `0002` cho staging, deploy thử:
  `tsu-kv --tai-khoan may-agent-ghi chay cloudflare-tsumind-workers -- npx wrangler deploy --env staging` (trong `admin/`).
  Thiếu quyền DNS/tên miền ⇒ nhắn phiên điều phối.
- [ ] Nghiệm thu QT1: `/healthz` bằng Service Token (`~/.config/tsumind/cloudflare-tsutmylink-quantri-thu-giam-sat.env`, nạp bằng
  `set -a; . <tệp>; set +a`, không in), không JWT ⇒ 302, `workers.dev` tắt. Rồi đặt biến repo `ADMIN_DEPLOY_ENABLED=true`, đóng XD-0076.
- [ ] Trên staging: tạo chủ đầu tiên (runbook mục 4) để 👤 đăng ký passkey thật; kiểm lệnh một lần chạy được với D1 thật (chưa kiểm
  `--file` từ xa có phải giao dịch không), và một lượt 409 `xung-dot`.
- [ ] Phase QT3 (`docs/PLAN.md`) - ngữ cảnh mới, Opus lập phương án trước.

## 3. File liên quan / đang khóa

Không khoá tệp nào. Không có monitor hay tiến trình nền còn chạy.

## 4. Yêu cầu gửi agent đang giữ khóa

Không.

## 5. Cảnh báo và quyết định quan trọng

- QT3 thêm đường ghi mới: PHẢI ghi qua `ghi()` trong `api.ts` (tự gắn rào chắn phiên/vai trò); quyết định nào dựa trên dữ liệu đọc trước
  thì thêm `raoChan(...)` vào `n.rao`. Thêm đường ⇒ thêm vào `openapi.yaml` (test đối chiếu số đường).
- Phát hành/khôi phục danh bạ (QT3) phải dùng thử thách gắn hành động (`GAN_HANH_DONG`) và `canHaiNguoi()`.
- `wrangler.jsonc` khai `ratelimits` (namespace 4101/4102, staging 4111/4112).
- Chưa thử passkey trên thiết bị thật (mới passkey ảo của Chrome).

## 6. Trạng thái cổng kiểm

- [x] typecheck, lint (`--max-warnings 0`), 70 test, build, `kiem-cau-hinh.mjs`
- [ ] `check-standards.sh`: xem CI của PR

## 7. Kết quả xử lý

- 17/12: QT2 (#101) đã gộp. QT1 trên staging ĐẠT (PR #102, chờ 👤 gộp - LO-0047). Phần còn lại: xem `logs/STATE.md` mục "QT1 trên hạ tầng thật". Phiếu giữ MỞ.

- 17/12: #102 đã gộp, QT1 nghiệm thu cả production. Việc kế QT3 ghi ở `logs/STATE.md`.
