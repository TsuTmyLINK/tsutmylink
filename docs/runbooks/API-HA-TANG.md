# API-HA-TANG.md - Dựng, nghiệm thu, sao lưu và khôi phục API đơn vị (ADR-0022, Phase TT1)

Phạm vi: Worker `tsutmylink-api` (+ bản thử `tsutmylink-api-thu`), Durable Object `DonVi` (mỗi đơn vị một DO, SQLite), D1 định tuyến, R2 sao lưu.
Mã ở `server/`; đặc tả ở `docs/api/`; mối đe doạ T52-T63 ở `docs/THREAT_MODEL.md`. Tài khoản Cloudflare ghim: TsuMIND
(`9541f44e84433a32b013ec31bae14848`).

## 1. Hiện trạng (21/12/2026)

| Môi trường | Worker | Tên miền | D1 | R2 (sao lưu) | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| staging | `tsutmylink-api-thu` | `api-thu-tmylink.tsumind.com` | `tsutmylink-api-thu` (`066ac46b-…`) | `tsutmylink-api-saoluu-thu`, hết hạn 14 ngày | Đã dựng, nghiệm thu TT1 ĐẠT 21/12 |
| production | `tsutmylink-api` | `api-tmylink.tsumind.com` | `tsutmylink-api` (`87121c6f-…`) | `tsutmylink-api-saoluu`, hết hạn 30 ngày | D1, R2 đã tạo 25/12 (trống), khoá sao lưu và `KEK_TEP` đã đặt 25/12; đã deploy 25/12 (#206), chưa có đơn vị |

Không dùng Cron Trigger: tài khoản gói Free chỉ có 5 cron cho mọi Worker (đã hết). Sao lưu hằng ngày do Alarm của từng DO đặt lúc 02:30 giờ VN.

## 2. Dựng một môi trường (thứ tự)

1. `cd server && set -a; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a`
2. D1: `npx wrangler d1 create tsutmylink-api[-thu]` ⇒ điền `database_id` vào `server/wrangler.jsonc` (PR).
3. R2: `npx wrangler r2 bucket create tsutmylink-api-saoluu[-thu]`; vòng đời
   `npx wrangler r2 bucket lifecycle add <bucket> het-han-<n>-ngay --expire-days <30 production | 14 staging> --force`. Không bật URL công khai.
   Bucket tệp đính kèm `npx wrangler r2 bucket create tsutmylink-tep[-thu]`: KHÔNG đặt vòng đời (DO tự dọn), không URL công khai.
4. Khoá age: production - **chủ dự án** chạy `server/scripts/tao-khoa-production.sh` trên máy của mình (sinh cả `KEK_TEP` ở điểm 8, không in giá trị), khoá riêng cất ngoại tuyến + kho bí mật, chỉ đưa khoá CÔNG KHAI
   (`age1…`) vào `vars.SAO_LUU_NGUOI_NHAN`. Staging - khoá riêng của staging ở `~/.config/tsumind/tsutmylink-api-thu.env` (`AGE_DANH_TINH_THU`, 600).
5. `npm run build:wasm` (bộ kiểm tệp từ lõi Rust, cần target `wasm32-unknown-unknown`), rồi `node scripts/kiem-cau-hinh.mjs --deploy <production|staging>`
   phải ĐẠT.
6. `npx wrangler d1 migrations apply DB --remote [--env staging]` rồi `npx wrangler deploy [--env staging]`.
7. Chỉ staging: `printf '%s' "$KHOA_THU" | npx wrangler secret put KHOA_THU --env staging` (giá trị từ tệp env, không in). **Production không
   bao giờ có `KHOA_THU`** (T62).
8. `KEK_TEP` (khoá chủ bọc khoá tệp, dong-bo.md mục 6): `printf '%s' "$KEK_TEP" | npx wrangler secret put KEK_TEP [--env staging]`. Staging - agent sinh,
   lưu ở `~/.config/tsumind/tsutmylink-api-thu.env`. Production - **chủ dự án** sinh (cùng công cụ ở điểm 4) và cất trong kho bí mật TRƯỚC
   khi đặt: **mất KEK là mất mọi tệp đính kèm**, Cloudflare không cho đọc lại secret. Không đặt lại giá trị khác khi đã có tệp - xoay theo mục 7.
9. CI tầng 0: Environment GitHub `staging` (chỉ nhánh `main`) chứa `CLOUDFLARE_API_TOKEN` (token CI riêng: Workers Scripts Edit, D1 Edit, Workers
   Routes Edit trên zone `tsumind.com`, hạn ≤ 30 ngày) + `CLOUDFLARE_ACCOUNT_ID`; bật biến repo `API_STAGING_DEPLOY_ENABLED=true`. Production:
   Environment `production-may-chu` (mục 2a), bật `API_DEPLOY_ENABLED=true` sau bước 1-5 và 8.
   Bật biến sau khi đã gộp thì phải chạy tay workflow API trên `main`.

10. Thứ tự: triển khai máy chủ TRƯỚC app. App có `khoa_phan_cung` (TT8) gặp máy chủ trước lược đồ V7 bị `truong_la`, không kích hoạt được thiết bị mới ⇒
    không lùi Worker về trước V7 khi app đó đã phát hành.

## 2a. Duyệt lượt deploy production (từ 26/12/2026)

Máy chủ đơn vị và trang quản trị dùng chung Environment GitHub `production-may-chu`: chỉ nhánh `main`, người duyệt `nguyentrangtinhsu`, quản trị viên repo
không bỏ qua được. Token `tsutmylink-ci-may-chu-<ngày>`: Workers Scripts, D1 (tài khoản), Workers Routes, Zone Read (chỉ zone `tsumind.com`), hạn 30 ngày.
Website vẫn ở Environment `production` và tự lên.

- 👤 Duyệt: mở lượt chạy workflow **API** hoặc **Admin** trên `main`, bấm **Review deployments**, chọn `production-may-chu`, **Approve and deploy**.
  Agent KHÔNG duyệt hộ (máy chủ giữ dữ liệu cá nhân, SECURITY_BASELINE mục 12.6).
- API: chỉ duyệt khi `Kiểm` và `Deploy staging` xanh. Admin không có job staging: chỉ cần `Kiểm` xanh. Một lần gộp đổi cả hai thì duyệt API trước, Admin sau.
- Có nhiều lượt chờ thì **Reject** các lượt cũ, chỉ duyệt lượt mới nhất. Duyệt nhầm lượt cũ thì job tự dừng trước khi áp migration.
- Người duyệt chặn lượt deploy của workflow, không chặn chính token: token staging cũng có quyền Workers và D1 trên cả tài khoản (T42).
- [ ] Dọn token cũ: khi API và Admin đều deploy đạt bằng token mới, xoá secret `CLOUDFLARE_ADMIN_API_TOKEN` ở Environment `production` và thu hồi token
  `tsutmylink-ci-quantri`. Chưa xong thì vẫn còn một token ghi production ở Environment không có người duyệt.
- Lượt không ai duyệt trong 30 ngày thì GitHub tự huỷ; chạy lại workflow trên `main`.

## 3. Nghiệm thu staging (TT1)

```sh
cd server
set -a; . ~/.config/tsumind/tsutmylink-api-thu.env; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
node scripts/nghiem-thu-thu.mjs
```

Kịch bản tạo một đơn vị giả (tên bắt đầu `THỬ `), gửi lệnh tạo/sửa văn bản qua `/thu/lenh`, kiểm `seq`, trộn theo trường, `409`, quyền, idempotency,
nhật ký kiểm toán + chuỗi băm, sao lưu, tải bản mã về thư mục tạm, giải mã bằng `age -d -i -` (khoá qua stdin), khôi phục vào DO mới và so băm,
thử bản sao lưu bị sửa. Mỗi lần chạy để lại một đơn vị giả trên staging - chấp nhận được (chỉ dữ liệu giả, bản sao lưu tự hết hạn).

## 3a. Nghiệm thu máy chủ chính thức bằng đơn vị giả (👤 chạy)

Cần "Đơn vị thử nghiệm" có bộ phận Văn phòng và ba tài khoản giả: Văn thư, Lãnh đạo (không gán bộ phận phụ trách), Công chức thuộc Văn phòng. Mã kích hoạt chỉ gõ vào cửa sổ
lệnh, không gửi vào chat. Chạy trong `server/` (đã `npm ci`).

1. Cấp sẵn mã cho cả ba tài khoản rồi chạy `node scripts/nghiem-thu-chinh-thuc.mjs --buoc truoc`: kích hoạt, quyền, giao việc, tệp 100 KB và 30 MiB. Công cụ in mã đơn vị.
   Phải chạy lại thì chờ 15 phút (trần 10 lần kích hoạt mỗi IP), thu hồi các "Máy nghiệm thu" cũ (mỗi tài khoản tối đa 3 máy) và cấp mã mới.
2. Sáng hôm sau (đã có lượt sao lưu 02:30), tải và giải mã bản sao lưu:

   ```bash
   mkdir -p ~/khoi-phuc-thu && chmod 700 ~/khoi-phuc-thu
   ( set -a; . ~/.config/tsumind/tsutmylink-api-production.env; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
     node scripts/tai-sao-luu.mjs --don-vi <mã đơn vị> --ra ~/khoi-phuc-thu )
   ```

3. Trang quản trị, mở đơn vị, "Khôi phục từ bản sao lưu": chọn tệp vừa tải, lần đầu KHÔNG đánh dấu chuyển; đúng số văn bản và tệp thì làm lại có chuyển.
4. Cấp mã mới cho Văn thư, chạy `node scripts/nghiem-thu-chinh-thuc.mjs --buoc sau`: đơn vị đã sang bản khôi phục, văn bản, việc đã giao và hai tệp còn đúng từng byte, ghi tiếp được.
5. Xoá `~/khoi-phuc-thu` (bản rõ). Ngừng sử dụng đơn vị giả theo mục 5a; vẫn phải bấm "Xác nhận đã trao bản xuất" với lý do "đơn vị giả", không thì máy chủ giữ mãi.

`tai-sao-luu.mjs` cũng là cách lấy bản sao lưu khi phải khôi phục đơn vị thật (mục 5); dữ liệu đã hỏng từ trước bản mới nhất thì thêm `--ngay YYYY-MM-DD`.

## 4. Sao lưu

- Mỗi DO đặt Alarm 02:30 giờ VN; tới giờ: xuất mọi bảng nghiệp vụ + `thay_doi` + `nhat_ky` + `lenh_da_ap` + bộ đếm `seq` theo luồng, băm SHA-256,
  nén gzip, mã hoá `age` bằng `SAO_LUU_NGUOI_NHAN`, ghi `<don_vi>/<YYYY-MM-DD>/<luc>.ndjson.gz.age` (nhiều phần, không ghi đè), ghi một dòng D1 `sao_luu` (đạt/lỗi, `seq`, băm).
- Định dạng v2 (`server/src/ban-sao-luu.ts`): dòng đầu (đơn vị, lược đồ, `seq`), mỗi bảng một dòng tên cột rồi từng dòng dữ liệu, dòng cuối mang băm.
  Dữ liệu đổi trong lúc xuất ⇒ bỏ lượt tải và xuất lại, tối đa 5 lần. Bản v1 (`*.json.age`, chỉ từng có ở staging) không nạp được nữa.
- Chỉ DO đang được định tuyến (D1 `don_vi.do_ten`) mới sao lưu; DO cũ sau khôi phục và DO diễn tập tự thôi đặt lịch.
- Đơn vị KHÔNG có lượt đạt nào trong 26 giờ (phải trả 0 dòng; đơn vị mới tạo trong ngày hiện ở đây là bình thường):
  `npx wrangler d1 execute DB --remote [--env staging] --command "SELECT d.id FROM don_vi d LEFT JOIN sao_luu s ON s.don_vi = d.id AND s.ket_qua = 'dat' AND s.luc > (unixepoch() - 93600) * 1000 WHERE s.don_vi IS NULL"`.
- Kiểm hằng tuần (tới khi TT8 có cảnh báo tự động):
  `npx wrangler d1 execute DB --remote [--env staging] --command "SELECT ngay, ket_qua, count(*) FROM sao_luu GROUP BY 1, 2 ORDER BY 1 DESC LIMIT 14"`.

## 5. Khôi phục

Nguyên tắc: không bao giờ ghi đè DO đang có dữ liệu; nạp vào DO MỚI, kiểm băm trước và sau, đổi định tuyến là bước riêng; DO cũ giữ 30 ngày để đối chiếu.

- Quá 30 ngày kể từ đêm sao lưu đầu tiên sau khi chuyển, DO cũ và DO nạp thử tự xoá sạch, chỉ khi D1 xác nhận đơn vị đang ở DO khác và DO đó
  có bản sao lưu đạt trong 2 ngày gần nhất với `seq` không thấp hơn DO sắp xoá. Không đủ thì giữ và hỏi lại mỗi ngày.
  Việc rơi giữa mốc sao lưu và lúc chuyển (kể cả nhật ký kiểm toán đoạn đó) chỉ còn ở DO cũ: cần giữ lâu hơn thì phải đối chiếu, xuất ra trong 30 ngày này.
- Quay lui D1 (Time Travel) thì kiểm `don_vi.do_ten` của MỌI đơn vị ngay sau đó: tên đúng là `do_ten` ở dòng `don_vi.khoi_phuc` MỚI NHẤT
  có `da_chuyen: true` trong nhật ký trang quản trị; không có dòng nào thì tên DO chính là mã đơn vị.
  Có dòng `ket_qua: chua_ro` mới hơn thì đối chiếu `seq` của hai DO trước khi trỏ (DO đúng có `seq` cao hơn). Trỏ về DO đã tự xoá thì
  app nhận `tam_ngung` (không mất bản đệm), trỏ lại DO đúng là chạy tiếp.
- DO bị bỏ từ trước bản này không có lịch nên không tự xoá (chỉ có ở staging).

- **Staging / diễn tập**: như `nghiem-thu-thu.mjs` - tải bản `.ndjson.gz.age`, `age -d` ở máy (ra tệp `.ndjson.gz`, KHÔNG cần giải nén),
  `POST /thu/khoi-phuc?don_vi=…&bam=…` thân `application/gzip` (`&chuyen=1` đổi định tuyến sang DO mới).
- **Production** (không có `/thu`): trang quản trị, mục đơn vị, chọn tệp `.ndjson.gz` đã giải mã (chỉ `chu`, phiên nhạy 15 phút, tối đa 95 MiB đã nén -
  đơn vị 20.000 văn bản khoảng 4 MB). Trình duyệt đọc đơn vị, ngày, băm rồi gửi nguyên tệp; máy chủ nạp theo luồng. Diễn tập khôi phục production là tiêu chí TT8 trước khi ra mắt.

- Dữ liệu cũ mất sạch ⇒ khôi phục có chuyển thu hồi MỌI thiết bị; việc phải làm trước khi cấp mã mới ở `DIEN-TAP-DON-VI.md` mục 1.
- **Hạn mức ghi**: khôi phục ghi lại mọi dòng của đơn vị. Gói miễn phí cho 100.000 dòng ghi/ngày, nên mỗi ngày một lần khôi phục nạp
  tối đa khoảng 40.000 dòng rồi trả `dang_do` kèm `tiep_luc` (07:00 giờ Việt Nam hôm sau). Từ lúc đó gửi lại ĐÚNG tệp cũ, cùng băm, để nạp tiếp; lặp tới khi xong. Đơn vị không bị động
  tới cho tới lần cuối. Để quá 3 ngày không gửi tiếp thì phần dở bị xoá, làm lại từ đầu. Tệp gửi bị đứt thì gửi lại, phần đã nạp vẫn giữ.
  Gửi lại nhiều lần vẫn cùng một lỗi máy chủ: ngừng gửi 3 ngày thì phần dở tự xoá, hoặc dùng bản sao lưu của ngày khác.
  Nạp thử trước (không chuyển) rồi gửi lại có chuyển thì dùng luôn bản đã nạp. Nên làm cuối tuần hoặc ngày đơn vị ít việc,
  và mỗi ngày chỉ một lần khôi phục (ADR-0026 mục 5). Khôi phục có chuyển: báo đơn vị tạm ngừng nhập, vì việc làm trong lúc chờ không có trong bản khôi phục.
- Bản sao lưu của lược đồ CŨ hơn máy chủ nạp được: DO mới dựng đúng lược đồ đó, nạp, kiểm băm, rồi nâng. Bản của lược đồ MỚI hơn máy chủ bị từ chối
  (đã lùi phiên bản Worker) ⇒ triển khai lại bản Worker mới trước khi khôi phục.
- Chuyển định tuyến (`chuyen: true`) nâng `seq` và `version` văn bản thêm 1.000.000 ⇒ mọi thiết bị tải lại ảnh chụp một lần, không bỏ sót thay đổi; lệnh
  soạn trước khôi phục trả `xung_dot` để người dùng xem lại. Băm dữ
  liệu sau khi chuyển vì vậy khác bản sao lưu; so băm ở lần nạp diễn tập (không `chuyen`).

- Tệp đính kèm sau khôi phục: DO mới dùng lại đối tượng R2 cũ. Tệp gửi SAU thời điểm bản sao lưu còn ở bucket `tsutmylink-tep[-thu]` nhưng không có dòng
  nào trỏ tới: liệt kê `<don_vi>/` ở bucket, đối chiếu cột `tep.khoa_r2`, giữ 30 ngày rồi xoá phần thừa.

## 5a. Ngừng sử dụng một đơn vị

1. Trước khi ngừng: báo đơn vị để mọi máy đồng bộ xong. Ngừng là mọi máy xoá bản đệm, việc chưa gửi mất. Mọi quản trị viên đã gắn bị gỡ.
2. Trang quản trị, mở đơn vị, mục "Ngừng sử dụng" (chỉ `chu`) ⇒ mọi đường đóng ngay. Vẫn sao lưu hằng ngày trong 90 ngày.
3. **Trao bản xuất trong hạn 90 ngày** (thoả thuận Điều 5). Từ sáng hôm sau ngày ngừng (đã có bản sao lưu 02:30), 👤 chạy trên máy của mình, trong `server/` (đã `npm ci`):

   ```bash
   mkdir -p ~/trao-don-vi
   ( set -a; . ~/.config/tsumind/tsutmylink-api-production.env; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
     node scripts/xuat-don-vi.mjs --don-vi <mã đơn vị> --ra ~/trao-don-vi )
   ```

   Cập nhật mã trước (`git pull`, `npm ci`): mã cũ hơn máy chủ thì công cụ từ chối. Tên bắt đầu bằng `THU-` là bản thử (đơn vị chưa ngừng), không trao.
   Ra một tệp ZIP mã hoá AES-256 (trang HTML xem không cần mạng, CSV, tệp gốc, bảng kê SHA-256) và một tệp mật khẩu riêng ở `~/.config/tsumind`. Công cụ chỉ đọc máy chủ, tự mở
   lại gói để so khớp; một tệp thiếu hay sai băm là không ra gói. Gói không có khoá, không có tệp đã xoá. Gửi gói và mật khẩu bằng hai đường KHÁC nhau.
   Đơn vị mở được bằng 7-Zip và xem được `index.html` rồi mới bấm "Xác nhận đã trao bản xuất"; chưa bấm thì máy chủ không xoá.
   Ghi SHA-256 của gói (công cụ in ra) vào biên bản `docs/phap-ly/MAU-BIEN-BAN-XOA-DU-LIEU.md` rồi mới xoá gói và tệp mật khẩu trên máy mình.
   Đơn vị không nhận dù đã báo đủ lần (thoả thuận Điều 5 khoản 4): bấm xác nhận với lý do ghi rõ hai ngày đã báo; giữ gói và mật khẩu tới khi máy chủ
   xoá xong, phòng khi đơn vị nhận muộn.
4. Mở lại khi chưa xoá: cấp mã kích hoạt mới cho từng người, gắn lại quản trị viên.
5. Sau 90 ngày, lượt 02:30 tự xoá: log `don_vi_da_xoa`, D1 `don_vi.xoa_xong_luc` có giá trị, `ten` rỗng. `xoa_luc` có mà `xoa_xong_luc` trống quá 2 ngày: xem log `ngung_loi`.
   D1 quay lui về trước lúc xoá: tìm log `don_vi_da_xoa` sau mốc quay lui, ghi lại `ten = ''`, `ngung_luc`, `xoa_luc`, `xoa_xong_luc` và `thiet_bi.thu_hoi = 1` cho đơn vị đó.
   Bản sao lưu ở R2 hết hạn sau tối đa 30 ngày nữa; bản khôi phục theo thời điểm của Cloudflare cũng tối đa 30 ngày.
6. Hoàn tất biên bản, gửi đơn vị ký.

## 6. Sự cố thường gặp

| Hiện tượng | Nguyên nhân | Xử lý |
| --- | --- | --- |
| Deploy báo `reached the Workers Free limit of 5 cron triggers` | Thêm lại `triggers.crons` | Bỏ cron (cổng cấu hình chặn); sao lưu dùng Alarm |
| `/thu/*` trả 404 trên staging | Thiếu secret `KHOA_THU` hoặc ngắn hơn 32 ký tự | Đặt lại secret (mục 2 bước 7) |
| Dòng `sao_luu` = `loi` | `SAO_LUU_NGUOI_NHAN` sai khuôn, R2/D1 lỗi | Xem log Worker (`su_kien: sao_luu_loi`, chỉ tên lỗi); sửa rồi chờ lượt kế hoặc gọi `/thu/sao-luu` (staging) |

## 7. Xoay KEK của tệp

1. Sinh khoá mới số kế tiếp; đặt `KEK_TEP` = `<mới>,<cũ>` (khoá mới ĐỨNG ĐẦU). Tệp cũ vẫn đọc được ngay.
2. DEK của từng đơn vị tự bọc lại ở lần gửi/tải tệp kế tiếp; không mã hoá lại tệp nào.
3. Chỉ bỏ khoá cũ sau khi mọi đơn vị đã bọc lại VÀ đã qua 30 ngày (bản sao lưu cũ còn DEK bọc bằng khoá cũ). Bỏ sớm ⇒ tệp trả `503 tam_ngung`;
   đặt lại khoá cũ là hết, không mất dữ liệu.
