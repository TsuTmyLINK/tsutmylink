# Runbook - Khoá ký, Worker ký, rút bản và đóng băng Danh bạ

Áp dụng ADR-0019 mục 2.4 (Worker ký, R2, số phát hành) và ADR-0037 mục 4. Lập 17/12/2026 ở PR3c. Mọi lệnh chạy trong `admin/`, token lấy qua
`tsu-kv --tai-khoan may-agent-ghi chay cloudflare-tsumind-workers -- <lệnh>` (không in giá trị). Bạn đọc: chủ dự án và agent của repo.

## 1. Hạ tầng

| Thành phần | Staging (thử) | Production |
|---|---|---|
| Worker ký (không route, không workers.dev) | `tsutmylink-danhba-ky-thu` | `tsutmylink-danhba-ky` (CHƯA deploy) |
| D1 (chung với Worker quản trị cùng môi trường) | `tsutmylink-quantri-thu` | `tsutmylink-quantri` |
| Bucket R2 (binding `KHO`, `r2.dev` TẮT) | `tsutmylink-danhba-thu` | `tsutmylink-danhba` (CHƯA tạo) |
| Tên miền công khai, chỉ đọc | `danhba-tmylink-thu.tsumind.com` | `danhba-tmylink.tsumind.com` |
| Khoá ký | khoá THỬ do agent sinh 17/12/2026 | chủ dự án tự sinh (mục 3) |
| Binding `KY` ở Worker quản trị | có | CHƯA (thêm cùng PR bật production) |

Tệp trên R2: `v1/danhba.bin` (bản đang phục vụ, `Cache-Control: public, max-age=60, must-revalidate`) và `v1/lich-su/<số>.bin` (mọi bản, ghi
một lần, `public, max-age=31536000, immutable`).
Tải từ ngoài thấy `max-age=14400`: Cloudflare nâng thời gian đệm của TRÌNH DUYỆT, máy chủ biên vẫn hỏi lại R2 sau 60 giây (đo 25/12/2026); app không dùng đệm
này nên không nhận bản mới chậm hơn.
Định dạng: 64 byte chữ ký Ed25519 + JSON chuẩn hoá (`admin/ky/dinh-dang.ts`).

Cổng `node scripts/kiem-cau-hinh.mjs --deploy <môi trường>` từ chối: Worker ký có route/workers.dev/preview; binding `KY` trỏ Worker ký khác môi
trường; Worker ký khác D1 với Worker quản trị; thiếu `KHO`/`KHOA_CONG_KHAI`; staging và production chung bucket hoặc chung khoá.

## 2. Deploy (thứ tự bắt buộc)

1. `npm run build:wasm && npm run build`, rồi `node scripts/kiem-cau-hinh.mjs --deploy <môi trường>`.
2. `npx wrangler d1 migrations apply DB --remote [--env staging]`.
3. **Worker ký TRƯỚC**: `npx wrangler deploy --config ky/wrangler.jsonc [--env staging]`. Kết quả phải ghi "No targets deployed" (không route).
4. Worker quản trị: `npx wrangler deploy [--env staging]`. Bảng binding phải có `env.KY (<Worker ký cùng môi trường>)`.
5. Kiểm từ ngoài: `curl -s -o /dev/null -w '%{http_code}'` tới `https://<Worker ký>.tsumind.workers.dev/` (không trả lời) và `r2.dev` của bucket (401);
   `PUT` vào tên miền danh bạ ⇒ 401; trang quản trị không JWT ⇒ 302.

Worker quản trị deploy trước khi Worker ký tồn tại ⇒ wrangler báo lỗi binding; Worker ký thiếu `DB`/`KHO`/khoá ⇒ trả 503 `chua-bat` (đóng khi lỗi).

## 3. Tạo khoá ký (production: CHỈ chủ dự án 👤)

Khoá riêng đi thẳng từ bộ sinh vào `wrangler secret put` qua ống, không ra đĩa, không ra màn hình. Chỉ khoá công khai (32 byte, base64url) được in.
Worker ký phải ĐÃ deploy (mục 2 bước 3) trước `secret put`, nếu không wrangler có thể tự tạo một Worker rỗng cùng tên.

```bash
T=$(mktemp -d)   # ngoài cây git
cat > "$T/sinh-khoa.mjs" <<'EOF2'
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const spki = publicKey.export({ type: 'spki', format: 'der' });
writeFileSync(process.argv[2], spki.subarray(spki.length - 32).toString('base64url') + '\n');
process.stdout.write(privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
EOF2
# STAGING (khoá thử):
node "$T/sinh-khoa.mjs" "$T/khoa-cong-khai.txt" | npx wrangler secret put KHOA_KY --config ky/wrangler.jsonc --env staging
# PRODUCTION (chỉ chủ dự án):
node "$T/sinh-khoa.mjs" "$T/khoa-cong-khai.txt" | npx wrangler secret put KHOA_KY --config ky/wrangler.jsonc
cat "$T/khoa-cong-khai.txt"; rm -r "$T"
```

- Ghi khoá công khai vào `vars.KHOA_CONG_KHAI` của `ky/wrangler.jsonc` (cổng chỉ cho phép đúng biến này trong `vars`; khoá riêng KHÔNG bao giờ nằm
  trong tệp) và GHIM vào app (QT4) TRƯỚC khi phát bản production đầu tiên.
- Khoá thử staging (17/12/2026): khoá công khai `NY3TPfGTGQewu8KlR5X4DSbYHPlfUGgzuBPrWqLxr_I`. Khoá này không được xuất hiện trong app phát hành.
- **Khoá dự phòng production BẮT BUỘC trước bản phát production đầu tiên** (rà QT7 V1; test `nguon_production_ghim_dung` của lõi chặn khi thiếu): xoay khoá không gián đoạn (mục 4) cần app đã ghim sẵn
  khoá kế tiếp, nghĩa là phải giữ khoá riêng dự phòng ở đâu đó ngoài secret của Worker. Cách làm 👤: lúc dựng sinh HAI khoá, khoá đang dùng
  vào `secret put`, khoá dự phòng ống thẳng vào `age -p` thành tệp `.age` cất ngoài máy (`SECURITY_BASELINE.md` mục 12.2); `KHOA_CONG_KHAI` và app
  ghim cả hai. Không có nó thì mất/lộ khoá là phải phát hành app mới và người dùng không cập nhật sẽ kẹt bản cũ.
- `ADMIN_DEPLOY_ENABLED` đã bật từ 25/12/2026, Environment `production` trên GitHub CHƯA có người duyệt: phải thêm trước khi đặt khoá ký production và
  trước đơn vị thật đầu tiên. CI deploy Worker ký rồi mới tới Worker quản trị.

## 4. Xoay khoá

Worker ký đọc bản đang phục vụ bằng `KHOA_CONG_KHAI` để lấy số phát hành, và tự kiểm chữ ký mới bằng `KHOA_CONG_KHAI`: bản đang phục vụ không kiểm
được ⇒ huỷ lượt (`r2-khong-kiem-duoc`); khoá riêng không khớp khoá công khai nào ⇒ huỷ lượt (`khoa-khong-khop`). Thứ tự (khi có khoá dự phòng, mục 3):

1. `KHOA_CONG_KHAI` đã là `"<đang dùng>,<dự phòng>"`, app đã ghim cả hai. Giải mã `.age` ống thẳng vào `npx wrangler secret put KHOA_KY ...`.
2. Phát ngay một bản (khôi phục bản tốt hiện hành cũng được) để bản đang phục vụ do khoá mới ký.
3. Sinh khoá dự phòng mới (mục 3), `KHOA_CONG_KHAI = "<mới đang dùng>,<dự phòng mới>"`, phát hành app ghim cặp mới.
4. **Hệ quả khi bỏ khoá cũ khỏi `KHOA_CONG_KHAI`**: mọi bản lịch sử do khoá cũ ký không còn kiểm được (khôi phục về chúng trả `r2-khong-kiem-duoc`,
   xem bản gốc trả 500). Trước khi bỏ, bảo đảm có ít nhất một bản tốt do khoá mới ký (bước 2); muốn giữ đường khôi phục về bản cũ thì khôi phục
   chúng lần lượt TRƯỚC khi bỏ khoá.

**KHÔNG BAO GIỜ ghim khoá CŨ vào vị trí dự phòng của app** (`feed::PRODUCTION`, `KeyRing::backup`). App hiểu "đã nhận bản ký khoá dự phòng" là "khoá
chính đã bị thay", nên máy đang giữ bản ký khoá cũ sẽ thu hồi luôn khoá chính MỚI và kẹt cập nhật. Dự phòng trong app luôn là khoá CHƯA từng ký bản
nào. Thứ tự `"<mới>,<cũ>"` dưới đây chỉ dành cho biến `KHOA_CONG_KHAI` ở máy chủ.

Không có khoá dự phòng: chỉ có thể `secret put` khoá mới cùng lúc đổi `KHOA_CONG_KHAI = "<mới>,<cũ>"`, và app chỉ ghim khoá cũ sẽ từ chối mọi bản mới
tới khi cập nhật app.

Khoá bị lộ: đóng băng (mục 6) NGAY, xoay sang khoá dự phòng (bước 1-2), phát hành app bỏ khoá lộ; ghi sự cố vào ADR mới.

## 5. Kiểm một bản phát

`node scripts/kiem-ban-phat.mjs --env staging` (hoặc `--env production`, `--tep <tệp.bin>`, `--khoa <..> --url <https://..>`): tải như app (GET trần,
chỉ HTTPS, không theo chuyển hướng), kiểm chữ ký bằng khoá trong `ky/wrangler.jsonc`, đầu tệp, và JSON phải đúng dạng chuẩn hoá Worker ký ghi (bắt
trùng khoá). In số phát hành, lúc phát, số nhóm/mục. Mã thoát 0 đạt, 1 sai, 2 tải/đọc lỗi hoặc sai tham số. Script CHƯA kiểm lược đồ từng mục như app
(`tmylink-core::directory::verify`): "ĐẠT" nghĩa là tệp nguyên vẹn do Worker ký dựng, không thay được việc người duyệt đọc nội dung.

## 6. Đóng băng

1. Trang quản trị › Phát hành › **Đóng băng** (người phát hành, phiên Access nhạy). Từ lúc này mọi lượt phát nội dung MỚI bị từ chối ở cả hai Worker
   và yêu cầu `phat_hanh` đang chờ bị huỷ. **Khôi phục bản cũ VẪN chạy** (để rút bản xấu) - tài khoản bị chiếm vẫn khôi phục được: nghi bị chiếm thì
   ngay sau khi đóng băng khoá tài khoản đó (`POST /nhay/api/tai-khoan/<id>/khoa`) và gỡ email khỏi policy Access + thu hồi phiên Access của nó.
2. D1 và R2 không chung giao dịch: một lượt ký đang chạy đúng lúc bấm có thể vẫn ghi xong. **Sau khi bấm, chờ 1 phút rồi** chạy mục 5 và so số
   phát hành với số cuối ở tab Phát hành. Lệch ⇒ có bản phát lọt: xem dòng kiểm toán `danh_ba.ky.da_phat`/`danh_ba.ky.khong_ro`, quyết định rút
   bản đó (mục 7).
3. Gỡ đóng băng: đề nghị qua `/nhay/api/he-thong/dong-bang/go`, luôn cần một người phát hành KHÁC người đề nghị. Chỉ có một
   người phát hành ⇒ cửa khẩn cấp `--go-dong-bang` (`SU-CO-QUAN-TRI.md` mục 2 bước 7).

## 7. Rút bản (bản đang phục vụ sai hoặc độc)

Ưu tiên **khôi phục** qua trang quản trị (tạo bản số MỚI với nội dung bản cũ; số không bao giờ lùi). Chỉ rút tay khi trang quản trị không dùng được.

Rút tay (chủ dự án 👤, token R2 ghi):
1. Đóng băng nếu còn làm được (mục 6).
2. Lấy bản tốt gần nhất: `npx wrangler r2 object get <bucket>/v1/lich-su/<số tốt>.bin --file tot.bin --remote`, kiểm bằng mục 5 (`--tep tot.bin`)
   VÀ đọc nội dung (script không kiểm lược đồ từng mục).
3. Đè: `npx wrangler r2 object put <bucket>/v1/danhba.bin --file tot.bin --content-type application/octet-stream --cache-control "public, max-age=60, must-revalidate" --remote`.
   App từ chối bản có số NHỎ HƠN số đã thấy (chống lùi), nên app đã tải bản xấu sẽ giữ bản xấu tới lượt phát kế: phát ngay một bản mới
   (khôi phục) khi trang quản trị dùng lại được.
4. Xoá đệm CDN của `https://<tên miền>/v1/danhba.bin` (Cloudflare › Caching › Purge by URL), rồi chạy mục 5.
5. **Bắt buộc** đánh dấu bản xấu là hỏng: `POST /nhay/api/danh-ba/ban-phat/<số xấu>/hong` (nút "Đánh dấu hỏng" ở tab Phát hành). Dấu đi theo băm
   nội dung: chặn KHÔI PHỤC một mình về nội dung đó (dưới mọi số) và làm xem trước báo `trung_ban_hong` khi nháp trùng nội dung đó - KHÔNG tự
   chặn một lượt phát hành mới có cùng nội dung, người phát phải đọc cảnh báo.
6. Sau khi đè tay, sổ D1 có số lớn hơn bản trên R2 tới lượt đối soát kế (`/doi-soat` tự chạy trước mỗi lượt phát và khôi phục). Lúc đó "hai bản
   cuối" lệch nên khôi phục một mình có thể bị `can-nguoi-thu-hai`: dùng phát hành mới, hoặc nhờ người phát hành thứ hai.
7. Hệ hai người mà một người bị chiếm: khoá tài khoản, tắt chế độ hai người, nâng người mới đều phải qua đề nghị có người phát hành KHÁC duyệt -
   chỉ còn một người thật thì BẾ TẮC trong trang quản trị. Dùng **cửa khẩn cấp** (`docs/runbooks/QUAN-TRI-HA-TANG.md` mục 5, ADR-0019 mục cửa
   khẩn cấp): gỡ email bị chiếm khỏi policy Access + thu hồi phiên bằng token Cloudflare, sửa D1 theo đúng runbook đó (có ghi kiểm toán), rồi
   khôi phục bản tốt.

## 8. Giám sát

Tab Kiểm toán, lọc:
- `danh_ba.ky.khong_ro`: R2 đã ghi nhưng D1 chưa ghi xong. Bản đó ĐANG phục vụ; lượt đối soát kế (`/doi-soat`, tự chạy trước mỗi lượt phát và khôi phục) sẽ ghi lại.
- `danh_ba.ky.doi_soat`: sổ D1 được sửa theo R2. Xảy ra mà không có `khong_ro` trước đó ⇒ có ai ghi R2 ngoài Worker ký: xử lý như sự cố, rút bản (mục 7).
- `danh_ba.ky.ban_huy_tren_r2`: bản đang phục vụ là bản đã bị huỷ, tức có ai ghi R2 ngoài Worker ký: xử lý như sự cố, thu hồi token R2, rút bản (mục 7).
- `danh_ba.ky.huy` lặp lại: xem trường `sau.loi`; `khoa-khong-khop` ⇒ `KHOA_KY` không khớp `KHOA_CONG_KHAI` (mục 3-4); `chua-bat` ⇒ thiếu
  binding/secret/khoá công khai; `r2-khong-kiem-duoc` ⇒ bản trên R2 không kiểm được bằng `KHOA_CONG_KHAI` (xoay khoá sai thứ tự, hoặc R2 bị ghi
  ngoài Worker ký: xử lý như sự cố).

## 9. Sổ có số nhảy bất thường (`so-nhay-bat-thuong`)

Worker ký dừng khi số lớn nhất trong sổ D1 đi trước bản đang phục vụ quá 1.000. Vận hành bình thường không thể tới mức đó: có ai chèn dòng vào D1.
Phát tiếp sẽ đốt hết không gian số và khoá mọi app ở bản ấy, xoay khoá cũng không cứu được vì máy chủ vẫn lấy số lớn nhất.

0. **Kho phát mất `v1/danhba.bin`** (bị xoá, đổi bucket) mà hệ đã phát hơn 1.000 số cũng ra mã này: chép lại lên `v1/danhba.bin` (mục 7) tệp
   `v1/lich-su/<số>.bin` có số lớn nhất mà sổ ghi `da_phat` và không bị đánh dấu hỏng (tệp mới nhất có thể là bản đã huỷ). KHÔNG xoá dòng sổ nào.
1. Xử lý như sự cố lộ token Cloudflare: thu hồi token có quyền D1/Workers, xem Nhật ký và nhật ký kiểm toán của Cloudflare.
2. Xem dòng lạ (thêm `--env staging` nếu là staging):
   `npx wrangler d1 execute DB --remote --command "SELECT so, trang_thai, phat_luc, yeu_cau_id FROM ban_phat ORDER BY so DESC LIMIT 20"`.
3. Sao lưu D1 (`SU-CO-QUAN-TRI.md` mục 6), rồi xoá đúng các dòng lạ theo số: `DELETE FROM ban_phat WHERE so = <số lạ>`. Không xoá dòng có bản thật
   trong `v1/lich-su/`.
4. Kiểm bản đang phục vụ (mục 5) rồi khôi phục bản tốt. Nếu một bản ĐÃ KÝ có số rất lớn từng lên R2 thì app đã nhận nó sẽ từ chối mọi bản khoá
   chính về sau: làm bước 2-3, đè tay bản tốt (mục 7), rồi xoay sang khoá dự phòng (mục 4). App đếm số riêng theo từng khoá.
