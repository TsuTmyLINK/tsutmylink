# Sổ tay sự cố và vận hành trang quản trị (QT5)

Dùng khi nghi tài khoản quản trị bị chiếm, danh bạ phát sai, nhật ký hỏng hoặc mất dữ liệu. Liên quan: `KHOA-KY-DANH-BA.md` (khoá ký, đóng băng,
rút bản), `QUAN-TRI-HA-TANG.md` (Access, tài khoản chủ, cửa khẩn cấp), ADR-0019, ADR-0020. Việc 👤 chỉ chủ dự án làm được.

## 1. Dấu hiệu và nơi xem

| Dấu hiệu | Xem ở | Làm tiếp |
| --- | --- | --- |
| Có người bị từ chối vào trang | Tổng quan › Cảnh báo 7 ngày; Nhật ký › lọc "Truy cập bị từ chối" | Email lạ qua được Access ⇒ rà policy hai ứng dụng (mục 3a hạ tầng) |
| Đăng nhập hỏng (sai tài khoản, email ngoài danh sách) | Cloudflare Zero Trust › Logs › Access. Không tới Worker nên trang quản trị không thấy | Dồn dập vào một email ⇒ báo người đó đổi mật khẩu, kiểm xác minh 2 bước |
| Thao tác không ai nhận | Nhật ký › lọc theo người thực hiện và ngày | Mục 2 |
| "Lượt phát chưa rõ kết quả", "Lượt sửa sổ theo bản đang phục vụ" | Tổng quan, Nhật ký › "Máy chủ ký" | `KHOA-KY-DANH-BA.md` mục 8 |
| "CHUỖI BỊ HỎNG" | Tổng quan, Nhật ký | Mục 5 |

## 2. Tài khoản biên tập hoặc quản trị bị chiếm

Làm đúng thứ tự; bước 1-3 trước, tìm nguyên nhân sau.

1. **Khoá tài khoản**: Tài khoản › chọn người › Khoá. Hiệu lực ngay ở yêu cầu kế tiếp của người đó, không cần chờ phiên hết hạn.
   **Trừ khi** người đó là Quản trị viên và hệ đã có từ hai người phát hành: khoá chỉ tạo đề nghị, cần người khác duyệt và chờ 24 giờ. Khi đó làm bước 2 và
   đóng băng (bước 3) TRƯỚC, rồi mới khoá bằng đề nghị. Không còn ai duyệt ⇒ chạy cửa khẩn cấp với `--tat-hai-nguoi` (`QUAN-TRI-HA-TANG.md` mục 5),
   sau đó Chủ hệ thống khoá người đó trong trang.
2. **Thu hồi phiên Access** 👤: Cloudflare Zero Trust › Users › người đó › Revoke session, và gỡ email khỏi policy CẢ HAI ứng dụng.
3. Bản đang phát có nội dung xấu ⇒ **Đóng băng** (Phát hành › Đóng băng), rồi **Khôi phục** bản tốt gần nhất. Khôi phục vẫn chạy khi đang đóng băng.
   Người dùng nhận bản mới ở lần kiểm kế tiếp (mở app, hoặc tối đa 6 giờ khi app đang chạy và có mạng).
4. Kiểm bản đang phục vụ: `node scripts/kiem-ban-phat.mjs --env production` (trong `admin/`), so số với tab Phát hành.
5. Đánh dấu bản xấu là hỏng (khôi phục tự đánh dấu; rút tay thì phải bấm).
6. **Dọn nháp**: khôi phục chỉ thay bản ĐANG PHÁT, nháp vẫn còn mục kẻ xấu thêm. Lọc Nhật ký theo người bị chiếm, sửa hoặc xoá từng mục, xem trước
   không còn thay đổi lạ.
7. **Gỡ đóng băng**: có người phát hành thứ hai ⇒ đề nghị rồi người kia duyệt. Chỉ một người ⇒ trang không cho tự gỡ, dùng cửa khẩn cấp 👤:
   `node scripts/tao-chu-dau-tien.mjs --env production --email <email chủ> --ten "<tên>" --khan-cap --go-dong-bang`.
   Lệnh ghi vào nhật ký kiểm toán, từ chối khi hệ không đóng băng hoặc khi còn người phát hành thứ hai (trừ khi
   kèm `--tat-hai-nguoi` vì không còn ai duyệt được).
8. **Bảng nháp đầy dòng đã xoá** (thêm mục báo "Đã tới giới hạn" dù danh sách ít): kẻ xấu thêm rồi xoá lặp lại. Sao lưu D1 (mục 6), khôi phục các mục
   cần giữ trên trang trước, rồi dọn hẳn phần đã xoá:
   `npx wrangler d1 execute DB --remote --command "DELETE FROM dm_muc WHERE xoa_luc IS NOT NULL; DELETE FROM dm_nhom WHERE xoa_luc IS NOT NULL AND id NOT IN (SELECT nhom_id FROM dm_muc WHERE nhom_id IS NOT NULL)"`.
   Mỗi tài khoản có trần sửa nháp theo ngày (mã `qua-tran-ngay`), hết trần thì tự mở lại lúc 07:00 giờ Việt Nam.
9. Xuất Nhật ký (JSON) cất kèm biên bản; mở ADR hoặc phiếu ghi nguyên nhân và việc đã sửa.

## 3. Tài khoản Chủ hệ thống bị chiếm hoặc mất hộp thư 👤

`QUAN-TRI-HA-TANG.md` mục 5 (cửa khẩn cấp). Không ai khác trong trang khoá được Chủ hệ thống, nên chặn ở Cloudflare trước: gỡ email khỏi hai policy
và thu hồi phiên, sau đó mới chạy lệnh. Tài khoản Cloudflare cũng có dấu hiệu lạ ⇒ đổi mật khẩu, thu hồi token API trước mọi việc khác.
Vào lại được rồi thì làm tiếp mục 2 từ bước 3: kiểm bản đang phát, khôi phục nếu có nội dung lạ, dọn nháp.

## 4. Khoá ký bị lộ hoặc nghi lộ 👤

`KHOA-KY-DANH-BA.md` mục 4: đóng băng, xoay sang khoá dự phòng, phát một bản, phát hành app bỏ khoá lộ. Agent không tự xoay khoá ký.

## 5. Nhật ký kiểm toán hỏng chuỗi

1. Không sửa gì trong CSDL. Xuất JSON, và chạy sao lưu (mục 6): bản hỏng vẫn được giữ ở dạng mã hoá, tên có đuôi `-HONG`, lệnh báo hỏng ở đâu và thoát
   mã 1.
2. Kiểm ngoài máy chủ: `node scripts/kiem-nhat-ky.mjs <tệp.json> --moc <băm dòng cuối của bản sao lưu gần nhất>`.
   Chuỗi băm không có khoá bí mật: người ghi được thẳng vào D1 có thể dựng lại cả chuỗi cho "đúng". `--moc` bắt được việc đó, nên phải cất băm đầu
   chuỗi (tệp `.json` của mỗi lần sao lưu) ở nơi khác D1.
3. Nhật ký chỉ sửa được bằng quyền D1 của tài khoản Cloudflare ⇒ coi như token hoặc tài khoản Cloudflare bị lộ: thu hồi token, xem Audit Log của
   Cloudflare, đối chiếu `tai_khoan` với bản sao lưu trước khi mở lại.

## 6. Sao lưu D1 mã hoá

Chạy hằng tuần và trước mỗi migration. D1 còn có Time Travel của Cloudflare để quay lại nhanh; bản sao lưu này là bản nằm ngoài Cloudflare.

1. Một lần 👤: tạo cặp khoá `age` cho sao lưu, cất phần bí mật ngoài máy làm việc. Phần công khai (`age1...`) không phải bí mật.
2. Trong `admin/`, với token Cloudflare có quyền D1 trong môi trường:
   `node scripts/sao-luu-d1.mjs sao-luu --env production --khoa age1... --ra <thư mục ngoài repo>`
   D1 ngừng phục vụ trong lúc xuất (vài giây), nên chạy ngoài giờ. Bản rõ nằm trong bộ nhớ (`XDG_RUNTIME_DIR` hoặc `/dev/shm`), xoá khi xong, khi lỗi và khi
   bấm Ctrl+C; tiến trình bị giết cứng thì lượt sau dọn. Dùng CÙNG một thư mục `--ra` mỗi lần: lệnh so chuỗi kiểm toán với bản ĐẠT trước đó.
   ĐẠT nghĩa là bản xuất nạp lại được, có dữ liệu, trigger chỉ-thêm còn chặn, chuỗi toàn vẹn và nối tiếp bản trước
   (lệnh in rõ đã so với bản nào; lượt đầu trong thư mục thì chưa có gì để so).
   Quay D1 về quá khứ có chủ đích (Time Travel) thì bản kế tiếp bị báo `-HONG` vì mất mốc: ghi biên bản rồi dùng thư mục `--ra` mới.
3. Diễn tập khôi phục mỗi quý (không đụng hệ đang chạy), danh tính `age` đưa qua stdin:
   `<lệnh xuất danh tính> | node scripts/sao-luu-d1.mjs dien-tap --tep <tệp .sql.age> --danh-tinh -`

**Khôi phục thật** 👤 (Worker quản trị và Worker ký dùng CHUNG một D1, phải chuyển cả hai):

1. Đóng băng nếu trang còn chạy. Tạo D1 mới: `npx wrangler d1 create <tên mới>`.
2. Giải mã vào bộ nhớ, nạp, rồi xoá bản rõ ngay:

   ```sh
   T=$(mktemp -d /dev/shm/kp-XXXX) && <lệnh xuất danh tính> | age -d -i - -o "$T/d1.sql" <tệp .sql.age>
   npx wrangler d1 execute <tên mới> --remote -y --file "$T/d1.sql"; rm -rf "$T"
   ```
3. Đối chiếu `tai_khoan` (trạng thái, vai trò) với nhật ký kiểm toán: tài khoản khoá hoặc hạ quyền SAU lúc sao lưu đã sống lại, khoá lại trước khi mở.
4. Một PR đổi `database_name` + `database_id` ở CẢ `admin/wrangler.jsonc` và `admin/ky/wrangler.jsonc`, và tên CSDL trong `admin/scripts/`. Deploy Worker ký
   trước (`KHOA-KY-DANH-BA.md` mục 2). Chỉ đổi một nơi thì hai Worker đọc hai CSDL khác nhau, mọi lượt phát hỏng.
5. Kiểm: số phát hành trên R2 có thể lớn hơn sổ D1 vừa khôi phục, lượt đối soát trước khi phát tự sửa. Giữ D1 cũ để điều tra.

## 7. Thời hạn giữ và cách xoá dữ liệu tài khoản quản trị

Dữ liệu cá nhân của cơ sở dữ liệu trang quản trị là email và tên hiển thị của người quản trị. Họ tên, chức vụ cán bộ của đơn vị nằm ở kho của đơn vị (`docs/DATA_MAP.md`);
nhật ký trang chỉ ghi là đã đổi, không ghi giá trị. Nhật ký có email và tên hiển thị của người quản trị trang, không xoá được. KHÔNG gõ họ tên cán bộ vào ô lý do.

| Dữ liệu | Giữ | Xoá |
| --- | --- | --- |
| Tài khoản đang dùng | Trong thời gian được giao quyền | Tài khoản › Xoá: mất quyền ngay, bản ghi còn để nhật ký đọc được tên |
| Tài khoản đã xoá | 12 tháng kể từ ngày xoá | Ẩn danh bằng lệnh dưới đây 👤 |
| Nhật ký kiểm toán | Suốt thời gian vận hành hệ; chỉ-thêm | Không xoá lẻ được vì chuỗi băm. Nhật ký có email ở dòng tạo tài khoản và dòng đổi email |
| Email bị từ chối | Trong nhật ký, chỉ chữ đầu và tên miền | Như nhật ký |
| Bản sao lưu | 12 tháng | Xoá tệp |

Ẩn danh tài khoản xoá quá 12 tháng (làm sau khi sao lưu; ghi vào biên bản ngày chạy và số dòng). Email còn ở bảng đề nghị nên dọn cùng:

```sh
npx wrangler d1 execute tsutmylink-quantri --remote --command "
DELETE FROM de_nghi WHERE tao_luc < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 months');
UPDATE tai_khoan SET email = 'da-xoa-' || id || '@invalid', ten = 'Đã xoá' WHERE xoa_luc IS NOT NULL AND xoa_luc < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 months') AND email NOT LIKE 'da-xoa-%'"
```

Chỉ khi migration `0006` CHƯA áp (hai bảng thời passkey còn đó), chạy thêm: `--command "DELETE FROM loi_moi; DELETE FROM thu_thach;"`.

Người quản trị yêu cầu xoá sớm: xoá tài khoản trong trang, huỷ đề nghị đang chờ của người đó, rồi ẩn danh theo mã (`tk:<id>` trong Nhật ký):

```sh
npx wrangler d1 execute tsutmylink-quantri --remote --command "
DELETE FROM de_nghi WHERE doi_tuong = '<id>';
UPDATE tai_khoan SET email = 'da-xoa-' || id || '@invalid', ten = 'Đã xoá' WHERE id = '<id>' AND xoa_luc IS NOT NULL"
```

Sau đó trả lời rõ phần còn lại: dòng nhật ký kiểm toán (bằng chứng an ninh, không xoá
lẻ được) và các bản sao lưu đã có, hết hạn sau tối đa 12 tháng nữa. Thời hạn phản hồi theo `.standards/docs/LEGAL_COMPLIANCE.md`.
Dừng hẳn hệ quản trị ⇒ xoá cả D1 gồm nhật ký.
