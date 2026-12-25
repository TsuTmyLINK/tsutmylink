# Đặc tả API đơn vị và giao thức đồng bộ - phiên bản `v1`

- **Quyết định**: ADR-0022. **Quyền**: `quyen.json` (nguồn duy nhất). **Điểm cuối**: `openapi.yaml`. **Mối đe doạ**: THREAT_MODEL T52-T61.
- Miền: `api-tmylink.tsumind.com` (production), `api-thu-tmylink.tsumind.com` (staging, chỉ dữ liệu giả).
- Mọi thông điệp là JSON UTF-8, có trường `v` (số nguyên, hiện là `1`). Máy chủ nhận `v` nó biết; lạ ⇒ `400 phien_ban_la`. Trường lạ trong
  thông điệp gửi lên ⇒ `400 truong_la` (lược đồ chặt, không bỏ qua im lặng). Trần thân yêu cầu 256 KiB (trừ tệp); trần một lô 100 lệnh.

## 1. Mô hình dữ liệu (trong Durable Object của đơn vị)

Mã định danh: UUIDv7 dạng chuỗi do bên tạo sinh (app với lệnh tạo, máy chủ với bản ghi máy chủ tạo). Ngày là `YYYY-MM-DD` theo giờ Việt Nam;
thời điểm là mili-giây Unix UTC. Mọi bản ghi có `version` (số nguyên tăng mỗi lần đổi) và `seq` của lần đổi cuối.

| Bản ghi | Trường chính | Ghi chú |
| --- | --- | --- |
| `don_vi` | `id`, `ten`, `cau_hinh_nhac` | Một mỗi DO |
| `bo_phan` | `id`, `ten`, `thu_tu`, `da_xoa` | Cơ cấu |
| `tai_khoan` | `id`, `ho_ten`, `chuc_vu`, `bo_phan`, `vai_tro`, `phu_trach[]`, `trang_thai` (`hoat_dong`/`khoa`) | Không email, SĐT, CCCD |
| `thiet_bi` | `id`, `tai_khoan`, `ten`, `nen_tang`, `khoa_cong_khai` (SPKI P-256), `khoa_phan_cung` (1/0/NULL, lời khai của máy lúc kích hoạt, chỉ hiện cho quản trị), `danh_thuc` (mã FCM, mã hoá), `trang_thai` | Tối đa 3 hoạt động mỗi tài khoản |
| `van_ban` | `chieu` (`den`/`di`), `so_ky_hieu`, `ngay_ban_hanh`, `ngay_den`, `co_quan_ban_hanh`, `trich_yeu`, `do_khan` (0 thường, 1 khẩn, 2 hoả tốc), `ghi_chu_so`; giao việc: `bo_phan_chu_tri`, `nguoi_chu_tri`, `bo_phan_phoi_hop[]`, `nguoi_phoi_hop[]`, `lanh_dao_chi_dao`, `y_kien_chi_dao`, `han_xu_ly`, `ket_qua_du_kien`, `chia_se[]`; tiến độ: `trang_thai` (`moi`/`dang_xu_ly`/`hoan_thanh`/`huy`), `tien_do_phan_tram`, `ghi_chu_tien_do`, `ngay_hoan_thanh`, `ket_qua`; `xoa_luc`, `nguoi_xoa` (thùng rác; `nguoi_xoa` chỉ ra ở `GET /v1/thung-rac`) | Không có trường độ mật (ADR-0022 mục 2.7) |
| `gia_han` | `id`, `van_ban`, `nguoi_de_nghi`, `han_de_nghi`, `ly_do`, `trang_thai` (`cho`/`dong_y`/`tu_choi`), `nguoi_duyet` | Đi qua đồng bộ NHÚNG trong `van_ban.gia_han[]` (mục 4) |
| `nhac` | `id`, `van_ban`, `nguoi_nhan`, `moc` (`truoc_3`/`truoc_1`/`dung_han`/`qua_han`/`tong_hop`), `ngay`, `da_toi`, `da_xem` | Máy chủ tạo |
| `don_doc` | `id`, `van_ban`, `nguoi_gui`, `nguoi_nhan`, `loi_nhan` (≤ 500 ký tự), `gui_luc`, `toi_luc`, `xem_luc`, `phan_hoi` (≤ 500), `phan_hoi_luc` | |
| `tep` | `id`, `van_ban`, `ten`, `mime`, `co`, `sha256`, `nguoi_tai_len`, `tai_len_luc`, `da_xoa` | Nội dung ở R2, mã hoá; đi qua đồng bộ NHÚNG trong `van_ban.tep[]` (mục 6) |
| `thay_doi` | `seq`, `loai_ban_ghi`, `id`, `version`, `luc`, `nguoi`, `lenh`, `truong` (JSON các trường đã đổi - để trộn theo trường) | Nhật ký đồng bộ, nén sau 30 ngày |
| `nhat_ky` | `seq`, `luc`, `nguoi`, `thiet_bi`, `hanh_dong`, `doi_tuong`, `ket_qua` (`ap`, `ap_khong_doi`, `tu_choi:<mã>`), `bam_truoc`, `bam_sau` (SHA-256 bản ghi), `bam_chuoi` (SHA-256 nối chuỗi) | Chỉ thêm (trigger chặn sửa/xoá dưới 12 tháng), giữ 12 tháng; lệnh bị từ chối cũng ghi |

Ràng buộc máy chủ kiểm ở mọi lệnh: người được chọn thuộc đơn vị và đang `hoat_dong`; `nguoi_chu_tri` thuộc `bo_phan_chu_tri`; `han_xu_ly` ≥
ngày nhận; chuỗi đã chuẩn hoá NFC, cắt khoảng trắng, độ dài trong trần (trích yếu ≤ 2 000, ghi chú ≤ 4 000); bộ lọc dấu hiệu độ mật (giống
app, `tmylink-core`) chạy trên `trich_yeu`, `ghi_chu_so`, `y_kien_chi_dao`, `ket_qua_du_kien`, `ghi_chu_tien_do`, `ket_qua`, lý do gia hạn,
tên tệp ⇒ `422 nghi_van_ban_mat`.

## 2. Kích hoạt và phiên

1. Quản trị cấp mã kích hoạt cho tài khoản (trang quản trị): 12 ký tự bảng chữ Crockford Base32, hạn 24 giờ, máy chủ lưu `SHA-256(mã)`. QR
   chứa `https://tmylink.tsumind.com/kich-hoat#<mã>`.
2. App tạo cặp khoá **ECDSA P-256** (ES256 - có ở Android Keystore mọi máy và Windows TPM; Ed25519 không có trên TPM) trong kho khoá phần cứng,
   không xuất được. Android: `setUserAuthenticationRequired(true)` với thời hạn 4 giờ (mở khoá máy làm mới; TT4 mốc B - lý do ở THREAT_MODEL T53), `setUnlockedDeviceRequired` (API 28+), StrongBox khi có. Máy đang khoá ⇒ không ký được ⇒ đồng bộ nền chờ tới khi mở khoá.
3. `POST /v1/thiet-bi/kich-hoat` `{v, ma, khoa_cong_khai, ten_thiet_bi, nen_tang, khoa_phan_cung?}` ⇒
   `{v, thiet_bi, tai_khoan: {id, ho_ten, ...}, don_vi: {id, ten, ...}}` (đối tượng - app hiện họ tên + tên đơn vị để người dùng xác nhận). Mã dùng một lần;
   sai ⇒ `401 ma_khong_hop_le` (không phân biệt sai, hết hạn, đã dùng hay đã huỷ); mã đúng gửi kèm khoá công khai hỏng ⇒ `400` và đếm vào mã,
   5 lần ⇒ mã bị huỷ (mã sai không gắn được với mã nào: chống đoán bằng 60 bit + 10 lần / 15 phút / IP); tài khoản đã có 3 thiết bị ⇒
   `403 khong_du_quyen`, mã không bị tiêu. Thành công ⇒ `201`.
4. `POST /v1/phien/thach-thuc` `{v, thiet_bi}` ⇒ `{v, thach_thuc (32 byte base64url), het_han (60 giây)}`.
5. `POST /v1/phien` `{v, thiet_bi, thach_thuc, chu_ky}`; chữ ký ES256 trên chuỗi
   `"tmylink-phien-v1\n" + thiet_bi + "\n" + thach_thuc + "\n" + "api-tmylink.tsumind.com"` (miền đúng môi trường) ⇒
   `{v, phien, het_han (10 phút), tai_khoan, vai_tro, seq_hien_tai}`. Thách thức dùng một lần. Phiên là 32 byte ngẫu nhiên, máy chủ lưu băm,
   ràng buộc `thiet_bi`; gửi bằng `Authorization: Bearer <phien>`.
6. Máy chủ không có dữ liệu để kết luận (đơn vị mất dữ liệu chưa khôi phục, bảng định tuyến không có thiết bị) ⇒ `503 tam_ngung`, app GIỮ bản đệm và thử lại.
   Thiết bị hoặc tài khoản bị thu hồi/khoá ⇒ mọi phiên bị vô hiệu (dòng phiên giữ tới hết hạn để trả đúng mã), WebSocket đóng mã `4401`, mọi yêu cầu ⇒ `401 thu_hoi` kèm `xoa_ban_dem: true`
   ⇒ app xoá kho đệm của chế độ Đơn vị.

## 3. Ghi: lệnh

`POST /v1/lenh` `{v, lenh: [ {khoa, loai, id?, base_version?, du_lieu} ]}`.

- `khoa`: UUIDv7 do app tạo khi người dùng thao tác (KHÔNG tạo lại khi gửi lại). Máy chủ nhớ `(thiet_bi, khoa)` 7 ngày: trùng ⇒ trả lại đúng kết
  quả lần đầu, không áp lần hai.
- `loai`: tên hành động trong `quyen.json` (`hanh_dong`). Không có ⇒ `400 lenh_la`.
- `base_version`: bắt buộc với lệnh sửa bản ghi đã có.
- Áp **lần lượt**, mỗi lệnh một giao dịch; kết quả từng lệnh: `{khoa, ket_qua: "ap"|"trung"|"tu_choi", ma_loi?, ban_ghi?, seq?}`. Lệnh lỗi không
  chặn lệnh sau, trừ khi lệnh sau phụ thuộc bản ghi do lệnh lỗi tạo (⇒ `424 phu_thuoc_loi`).
- **Xung đột**: `base_version` khác `version` hiện tại ⇒ máy chủ so các trường lệnh ghi với các trường đã đổi từ `base_version` (lấy từ
  `thay_doi`): không giao nhau ⇒ áp (trộn theo trường); giao nhau ⇒ `409 xung_dot` kèm bản ghi mới nhất đã chiếu theo quyền. Thiếu dấu vết
  (đã nén) ⇒ coi là xung đột. `base_version` lớn hơn `version` ⇒ `du_lieu_sai`. Lệnh sửa không đổi giá trị nào ⇒ `ap`, không tăng `version`/`seq`.
- Lỗi máy chủ bất ngờ giữa lô ⇒ `500` cho cả yêu cầu; các lệnh trước đó đã áp - app gửi lại cả lô cùng `khoa`, lệnh đã áp trả `trung`.
- Chỉ lệnh `ap` được nhớ cho idempotency; lệnh bị từ chối gửi lại sẽ được xét lại (không bao giờ áp hai lần vì lần trước không áp).
- **Phía app** (`tmylink-sync`, `ban_dem.rs`): hàng đợi lệnh bền trong bản đệm SQLCipher; lệnh đã đánh dấu `da_gui` KHÔNG được gộp thêm
  trường (máy chủ có thể đã áp bản cũ, gửi lại cùng `khoa` sẽ trả `trung` và nuốt phần gộp) ⇒ giao diện xếp lệnh mới. Sau `ap`/`trung`:
  bản ghi trả về đúng `base_version + 1` (chỉ lệnh này đổi nó) ⇒ dời `base_version` của các lệnh SAU cho cùng bản ghi lên phiên bản mới
  (lần sửa thứ hai của chính người dùng không thành xung đột với lần thứ nhất); nhảy hơn 1 (người khác sửa chen) ⇒ KHÔNG dời, để máy chủ
  trộn theo trường hoặc trả `xung_dot`. `400`/`413`/`422` cho cả lô ⇒ app tách lô tới khi cô lập lệnh hỏng, chuyển nó sang danh sách lệnh
  lỗi, lệnh khác vẫn đi - TRỪ `400 phien_ban_la` (app lệch phiên bản giao thức): dừng, giữ hàng đợi, báo cần cập nhật app. Lấy lô và
  đánh dấu `da_gui` trong cùng một khoá bản đệm (giao diện không gộp chen được vào lệnh đã đọc). Thu hồi: luôn báo `Revoked` (kể cả khi
  xoá trong tệp hỏng) rồi `Stopped` sau khi bộ máy nhả tệp ⇒ app mới đóng + xoá tệp và khoá. Giao diện hiển thị bản ghi đã áp + phủ lệnh chờ của chính máy (nhãn "Chưa gửi"); lệnh bị từ chối hiện ở mục
  riêng với **Thử lại** (kèm `base_version` mới người dùng đã xem) / **Bỏ**.
- Kiểm theo thứ tự: phiên ⇒ lược đồ ⇒ bản ghi có trong phạm vi XEM (không ⇒ `404 khong_tim_thay`, giống hệt bản ghi không tồn tại) ⇒ quyền hành
  động (⇒ `403 khong_du_quyen`) ⇒ ràng buộc nghiệp vụ (⇒ `422 <ma>`) ⇒ giới hạn tần suất (⇒ `429`).

## 3a. Lệnh tiến độ, đổi hạn, phân công, gia hạn (TT4)

Quyền theo `quyen.json`; ràng buộc dưới đây kiểm SAU quyền (thứ tự mục 3). "Đang làm" = `trang_thai` là `moi` hoặc `dang_xu_ly`.

- **Việc của cả văn bản** (`hoan_thanh`, `mo_lai`, `huy_viec`, `doi_han`, `de_nghi_gia_han`, `duyet_gia_han`): trưởng bộ phận chỉ khi bộ phận
  mình là `bo_phan_chu_tri`; lãnh đạo có danh sách phụ trách chỉ khi `bo_phan_chu_tri` trong danh sách (như giao việc). Không ⇒ `403`.
  Bộ phận phối hợp (và lãnh đạo phụ trách nó) chỉ cập nhật tiến độ và phân công người của mình.
- `cap_nhat_tien_do` `{tien_do_phan_tram? (0-100), trang_thai? ("dang_xu_ly"), ghi_chu_tien_do?}`: công chức phải là chủ trì hoặc phối hợp
  (điều kiện `xu_ly`; người chỉ được chia sẻ chỉ xem); chỉ khi đang làm; `trang_thai` khác
  `dang_xu_ly` ⇒ `422 trang_thai_sai`.
- `hoan_thanh` `{trang_thai: "hoan_thanh", ngay_hoan_thanh, ket_qua?}`: chỉ khi đang làm; thiếu ngày ⇒ `400 du_lieu_sai`; ngày sau hôm nay
  (giờ VN) ⇒ `422 han_sai`.
- `mo_lai` `{trang_thai: "dang_xu_ly", ngay_hoan_thanh: null}`: từ `hoan_thanh`; từ `huy` chỉ lãnh đạo (trưởng bộ phận không gỡ quyết định huỷ).
- `huy_viec` `{trang_thai: "huy"}`: chỉ khi đang làm.
- `doi_han` `{han_xu_ly}`: chỉ khi đang làm; bỏ trống hoặc trước ngày nhận ⇒ `422 han_sai`.
- `phan_cong_trong_bo_phan` `{nguoi_chu_tri?, nguoi_phoi_hop?}`: chỉ khi đang làm; `nguoi_chu_tri` chỉ đổi khi bộ phận của trưởng bộ phận là
  `bo_phan_chu_tri`; mọi người được thêm/bớt trong `nguoi_phoi_hop` phải thuộc bộ phận của trưởng bộ phận (người bộ phận khác giữ nguyên) - không ⇒ `403`.
- `de_nghi_gia_han`: `id` = mã đề nghị mới (UUIDv7), không `base_version`, `du_lieu` `{van_ban, han_de_nghi, ly_do?}`. Văn bản phải đang làm,
  có `han_xu_ly`, chưa có đề nghị `cho` (không ⇒ `422 trang_thai_sai`); `han_de_nghi` phải sau `han_xu_ly` (⇒ `422 han_sai`).
- `duyet_gia_han`: `id` = mã đề nghị, `base_version` = `version` của đề nghị (trong `van_ban.gia_han[]`), `du_lieu` `{dong_y: bool}`. Đề nghị
  có phiên bản mới hơn `base_version` (người khác vừa duyệt) ⇒ `409 xung_dot` kèm văn bản; đề nghị không `cho` ⇒ `422 trang_thai_sai`. Đồng ý ⇒
  `han_xu_ly` = `han_de_nghi` trong cùng giao dịch; hạn hiện tại đã bằng/sau hạn đề nghị (đổi hạn sau khi đề nghị) hoặc hạn đề nghị trước ngày
  nhận ⇒ `422 han_sai` kèm văn bản (không rút hạn về) - từ chối vẫn được.
- Hai lệnh gia hạn tăng `version` của VĂN BẢN (trường `gia_han`, và `han_xu_ly` khi đồng ý) và trả văn bản đã chiếu làm `ban_ghi` (kể cả khi
  gửi lại ⇒ `trung`). Lệnh đổi hạn soạn trên phiên bản trước khi duyệt ⇒ `409 xung_dot` (cùng trường `han_xu_ly`).

## 3b. Thùng rác (VB1, ADR-0023)

- `xoa_van_ban`, `khoi_phuc_van_ban`, `xoa_han_van_ban`: `id` = văn bản, `base_version` bắt buộc, `du_lieu` rỗng. Không ghi trường nội dung nên `base_version` cũ
  vẫn áp, không có `xung_dot`; lớn hơn `version` hiện tại ⇒ `400 du_lieu_sai`.
- Lãnh đạo có danh sách phụ trách chỉ làm được ba lệnh này khi bộ phận CHỦ TRÌ trong danh sách (như `huy_viec`); bộ phận phối hợp không đủ.
- `xoa_van_ban`: văn bản rời mọi máy (`thu_hoi`), thôi nhắc hạn, mọi lệnh khác trên nó ⇒ `404`. Trả lời `ap` không kèm `ban_ghi`.
- `khoi_phuc_van_ban`: văn bản không ở thùng rác ⇒ `ap`, không đổi gì (hoàn tác một lệnh xoá đã bị từ chối là vô hại).
- `xoa_han_van_ban`: văn bản chưa vào thùng rác ⇒ `422 trang_thai_sai`; quá 20 văn bản / người / 24 giờ ⇒ `429 qua_nhieu` ở lệnh đó. Áp xong: nội dung, gia
  hạn, nhắc, chữ trong đôn đốc và tệp ở R2 đều mất. Máy còn giữ văn bản nhận `xoa`. Mã văn bản không dùng lại được.
- Người không khôi phục được văn bản trong thùng rác nhận `404 khong_tim_thay` cho cả ba lệnh, như văn bản không tồn tại.
- `GET /v1/thung-rac` ⇒ `{v, van_ban: [{id, version, chieu, so_ky_hieu, ngay_ban_hanh, co_quan_ban_hanh, trich_yeu, xoa_luc, nguoi_xoa, xoa_han}], con_nua}`: chỉ
  văn bản người hỏi khôi phục được, mới xoá trước, tối đa 500. `xoa_han` = người hỏi được xoá hẳn dòng đó. App chỉ hiện, không ghi vào bản đệm.
- Quá 30 ngày trong thùng rác ⇒ tự xoá hẳn trong lượt bảo trì 02:30, kiểm toán ghi người `he_thong`.

## 3c. Lịch sử sửa (VB2, ADR-0024)

- Mỗi lần văn bản tăng `version` (trừ bước nhảy sau khôi phục đơn vị), máy chủ ghi một dòng: `version`, lúc nào, ai, lệnh gì, và `doi` = `{trường: [cũ, mới]}` của đúng các trường đã đổi.
- `GET /v1/lich-su?van_ban=<id>[&truoc=<version>]` ⇒ `{v, muc: [{version, luc, nguoi, lenh, doi}], con_nua}`: mới nhất trước, 50 dòng một trang; trang sau gửi `truoc` =
  `version` nhỏ nhất đã nhận. App chỉ hiện, không ghi vào bản đệm.
- `tao_van_ban`, `xoa_van_ban`, `khoi_phuc_van_ban`: `doi` rỗng. Tệp: `tep` = `[null, tên]` khi thêm, `[tên, null]` khi xoá. Gia hạn: `gia_han` = `[null, "cho"]` kèm `han_de_nghi`,
  `ly_do` khi đề nghị; `["cho", "dong_y" | "tu_choi"]` khi duyệt, kèm `han_xu_ly` nếu hạn đổi.
- Không thấy văn bản, hoặc văn bản ở thùng rác ⇒ `404 khong_tim_thay`. Chỉ thấy nhờ `chia_se` ⇒ `403 khong_du_quyen`.
- Giữ ít nhất 500 lần sửa gần nhất của mỗi văn bản. Xoá hẳn văn bản thì xoá cả lịch sử. Lần sửa trước lược đồ V9 không có trong lịch sử.

## 4. Đọc: thay đổi, ảnh chụp, WebSocket

Loại bản ghi đi qua đồng bộ (TT3): `don_vi`, `bo_phan`, `tai_khoan` (đã bỏ trường chỉ quản trị), `van_ban`; từ TT5 thêm `nhac`, `don_doc`
(mục 5; ảnh chụp đọc theo thứ tự này, loại mới luôn thêm ở CUỐI). `gia_han` (TT4) KHÔNG là loại
riêng: văn bản mang `gia_han[]` = tối đa 10 đề nghị gần nhất `{id, nguoi_de_nghi, han_de_nghi, ly_do, trang_thai, nguoi_duyet, version}` (thấy
theo văn bản - `quyen.json` `xem.gia_han`, nên thu hồi/chiếu/nén đi cùng văn bản). `tep` (TT6) nhúng cùng cách trong `van_ban.tep[]` (mục 6); `thiet_bi`, mã kích hoạt, nhật ký kiểm toán KHÔNG bao giờ đi qua đồng bộ. Mọi đường ra (kéo,
ảnh chụp, WebSocket, và kết quả lệnh `ap`/`xung_dot`/`trung`) dùng MỘT hàm chiếu theo quyền HIỆN TẠI của người hỏi.

- `GET /v1/thay-doi?tu=<seq>&gioi_han=<1..500, mặc định 500>` ⇒ `{v, thay_doi: [...], den: <seq>, con_nua: bool}`. Tham số lạ ⇒ `400 truong_la`;
  số sai khuôn ⇒ `400 du_lieu_sai`; `tu` lớn hơn `seq` hiện tại ⇒ `410 can_tai_lai`. Khôi phục từ bản sao lưu nâng `seq` và điểm nén
  lên trên mọi con trỏ đã cấp ⇒ con trỏ trước khôi phục luôn nhận `410`. `gioi_han` đếm DÒNG của nhật ký thay đổi; một bản ghi đổi nhiều lần trong trang
  chỉ ra MỘT phần tử (trạng thái hiện tại, ở vị trí lần đổi cuối). Mỗi phần tử là MỘT trong:
  - `{loai: "ban_ghi", kieu, id, version, seq, du_lieu}` - bản ghi người hỏi được thấy, trạng thái HIỆN TẠI đã chiếu trường theo quyền (có thể
    mới hơn `den`; app áp khi `version` lớn hơn bản đang giữ);
  - `{loai: "thu_hoi", kieu, id, seq}` - người hỏi KHÔNG còn được thấy (bị gỡ khỏi việc, văn bản vào thùng rác, đổi bộ phận) ⇒ app xoá bản ghi
    và tệp của nó khỏi bản đệm;
  - `{loai: "xoa", kieu, id, seq}` - bản ghi bị xoá hẳn.
  Thay đổi người hỏi không được thấy và chưa từng thấy thì không xuất hiện; `den` vẫn tiến qua chúng (không lộ có thay đổi hay không qua khoảng
  trống - `seq` là số của đơn vị, nhảy cóc là bình thường). "Từng thấy" = được thấy ở trạng thái tại con trỏ `tu` hoặc ở bất kỳ trạng thái nào
  sau đó (máy chủ ghi phần quyết định quyền xem của văn bản sau mỗi lần đổi - `thay_doi.pham_vi`; dòng ghi trước lược đồ V4 được điền ở V5).
  Tài khoản chỉ đổi cột chỉ quản trị (khoá/mở khoá) ⇒ vai trò khác không nhận phần tử nào.
- **Nén**: dòng `thay_doi` cũ hơn 30 ngày bị bỏ nếu bản ghi đó còn dòng mới hơn; dòng cuối của mỗi bản ghi luôn giữ. `diem_nen` = `seq` lớn nhất
  đã nén; `tu` nhỏ hơn `diem_nen` ⇒ `410 can_tai_lai`.
- **Ảnh chụp**: `GET /v1/anh-chup` (tuỳ chọn `?trang=<con_tro>`) ⇒ `{v, ban_ghi, seq, trang_tiep}` - mọi bản ghi người hỏi thấy (phần tử
  `ban_ghi`), theo loại (`don_vi`, `bo_phan`, `tai_khoan`, `van_ban`) rồi `id`, tối đa 2 000 bản ghi, khoảng 1,5 triệu ký tự (dưới xa trần 16 MiB của app)
  và quét tối đa 5 000 dòng mỗi trang (trang có thể ít hoặc rỗng mà vẫn còn `trang_tiep`); `trang_tiep: null` = trang cuối. `seq` cố
  định từ trang đầu (con trỏ mang theo); bản ghi đổi giữa các trang có thể mới hơn `seq` - vô hại vì sau đó app kéo `thay-doi` từ `seq`. Con trỏ
  là chuỗi mờ (≤ 200 ký tự), hỏng ⇒ `400 du_lieu_sai`. App **khởi đầu bằng ảnh chụp** (lần đầu sau kích hoạt, sau `410`, sau `4409`): thay bản
  đệm bằng ảnh chụp rồi kéo `thay-doi` từ `seq` đó.
- **Đổi quyền của chính người hỏi** (đổi vai trò, bộ phận, phụ trách) ⇒ máy chủ ghi `tai_khoan.quyen_seq`; WebSocket đóng mã `4409`; kéo với
  `tu < quyen_seq` hoặc ảnh chụp có `seq < quyen_seq` ⇒ `410 can_tai_lai`.
- **WebSocket** `GET /v1/ws?tu=<seq>` (Upgrade) với `Authorization: Bearer <phien>` NGAY trên yêu cầu nâng cấp (app là ứng dụng gốc, gửi được
  tiêu đề; kết nối chưa xác thực không bao giờ tới DO). Sai phiên ⇒ `401` trước khi nâng cấp; không phải Upgrade ⇒ `400 du_lieu_sai`. Tính vào
  giới hạn "kéo thay đổi". Nối xong, máy chủ đẩy ngay phần còn thiếu từ `tu`, rồi sau mỗi lần ghi đẩy `{v, loai: "thay_doi", thay_doi, den}` -
  cùng hàm kéo với HTTP, chiếu theo quyền của TỪNG kết nối. Lần ghi người đó không được thấy ⇒ KHÔNG gửi gì (không lộ nhịp thay đổi của bản
  ghi khác); app lưu `den` làm con trỏ. App gửi `"ping"` (chữ thô) mỗi 30 giây, máy chủ trả `"pong"` mà không đánh thức DO (Hibernation).
  App gửi thêm được `{v: 1, loai: "da_toi", id: [...]}` (mục 5). Thông điệp khác ⇒ đóng `4400`. Lệnh KHÔNG gửi qua WebSocket (luôn `POST /v1/lenh`,
  có mã trạng thái HTTP rõ). Mã đóng:

  | Mã | Lý do | App làm |
  | --- | --- | --- |
  | `4000` | `thay_the` - thiết bị mở kết nối thứ ba, máy chủ đóng kết nối cũ nhất (tối đa 2 mỗi thiết bị) | Không nối lại kết nối này |
  | `4400` | `thong_diep_la` - app gửi thông điệp không nhận | Báo lỗi, nối lại |
  | `4401` | `thu_hoi` / `phien_het_han` | Lấy phiên mới (`401 thu_hoi` ⇒ xoá bản đệm) rồi nối lại với `tu` cuối |
  | `4408` | `keo_http` - phần thiếu quá 2 trang (1 000 dòng) | Kéo `thay-doi` qua HTTP tới hết rồi nối lại |
  | `4409` | `can_tai_lai` - quyền đổi hoặc con trỏ quá cũ | Ảnh chụp rồi nối lại |

  Phiên hết hạn (10 phút) ⇒ máy chủ đóng `4401` ở lần đẩy hoặc thông điệp kế; app nên lấy phiên mới và nối lại TRƯỚC khi hết hạn.

  **Kéo định kỳ (TT4 mốc C)**: WebSocket chỉ đẩy thay đổi thiết bị THẤY, nên thiết bị ít việc có con trỏ đứng yên tới khi tụt dưới điểm
  nén (`4409`/`410` ⇒ chụp lại cả bản đệm). App kéo `GET /v1/thay-doi` qua HTTP ít nhất mỗi 6 giờ (`tmylink-sync` `CHU_KY_KEO`, kiểm ở đầu
  mỗi lượt nối - lượt nối đầu không kéo) để dời con trỏ qua cả thay đổi không thấy (`den`).
- Mục tiêu: p95 < 1 giây từ lúc lệnh trả `ap` tới lúc máy khác nhận sự kiện (cả hai trực tuyến, cùng khu vực).

## 5. Nhắc việc và đôn đốc

Mốc A của TT5 (máy chủ) xong 23/12/2026: lịch nhắc, lệnh đôn đốc, biên nhận, `da_toi`. FCM (`dang_ky_danh_thuc`, cần O7) ở mốc C - tới lúc đó lệnh
này trả `lenh_la`.

- **Lịch**: MỘT Alarm của DO cho hai lịch - sao lưu 02:30 và nhắc `gio` (mặc định 07:30), giờ Việt Nam (`UTC+7`, không giờ mùa hè); mốc kế
  của từng lịch lưu trong DO, Alarm đặt vào mốc sớm hơn. `cau_hinh_nhac` mặc định:
  `{"truoc_ngay": [3, 1], "gio": "07:30", "qua_han": "moi_ngay_lam_viec", "ngay_nghi": [6, 7], "ngay_le": [], "tong_hop_lanh_dao": true}`
  (`ngay_nghi` theo ISO: thứ hai = 1 ... chủ nhật = 7; `ngay_le` là danh sách `YYYY-MM-DD` đơn vị tự nhập; `truoc_ngay` ⊆ `[3, 1]`; `qua_han`
  `moi_ngay_lam_viec` | `khong`). Trường hỏng ⇒ dùng mặc định của trường đó (lịch không bao giờ dừng vì cấu hình sai; lúc ghi thì
  kiểm chặt - lệnh quản trị `cau_hinh_nhac` `{id: mã đơn vị, version: phiên bản đã đọc, cau_hinh: đủ sáu trường}`, thay trọn cấu hình; sai một trường ⇒ `du_lieu_sai`, người khác
  vừa sửa ⇒ `xung_dot`). Đổi giờ ⇒ tính lại mốc
  kế; lượt hôm nay chưa chạy mà giờ mới đã qua ⇒ hôm nay vẫn chạy theo giờ cũ; lượt đã tới
  hạn mà trễ chưa tới một ngày ⇒ vẫn chạy bù ngay, cho đúng ngày của nó.
- **Mốc của một văn bản** (đang làm: `moi`/`dang_xu_ly`, ngoài thùng rác, có `han_xu_ly`): chỉ gửi vào **ngày làm việc**. Mốc `truoc_3`,
  `truoc_1`, `dung_han` rơi vào ngày nghỉ/lễ ⇒ gửi vào ngày làm việc liền trước. Nhiều mốc dồn về cùng một ngày ⇒ chỉ mốc gấp nhất
  (`dung_han` > `truoc_1` > `truoc_3`). Sau hạn ⇒ `qua_han` mỗi ngày làm việc.
- **Người nhận**: người chủ trì (mọi mốc; văn bản chưa có người chủ trì ⇒ trưởng bộ phận chủ trì nhận thay, để phân công), người phối hợp
  (`dung_han`), trưởng bộ phận chủ trì (`qua_han`). Lãnh đạo nhận MỘT `tong_hop` mỗi ngày làm việc (bản ghi có `van_ban` = `""`) khi có văn bản
  quá hạn trong phạm vi xem của mình; app tự đếm từ bản đệm. Chỉ tài khoản hoạt động và thấy được văn bản. Khoá duy nhất
  `(van_ban, nguoi_nhan, moc, ngay)` ⇒ Alarm chạy lại không nhắc lặp. Một dòng kiểm toán `chay_nhac` mỗi lượt có nhắc mới.
- **Lịch chạy**: lượt nhắc chạy cho NGÀY của mốc (Alarm trễ qua nửa đêm không bỏ ngày đó; trễ quá một ngày ⇒ hôm nay); lỗi ⇒ thử lại sau 15
  phút nếu còn cùng ngày. DO không còn được định tuyến (khôi phục/diễn tập) ⇒ không nhắc, thôi đặt lịch. DO từ trước TT5 chưa có mốc sao lưu ⇒
  mốc = Alarm đang đặt, không thấy Alarm ⇒ sao lưu ngay (thừa nhiều nhất một lượt, không bỏ lượt).
- **Đồng bộ**: `nhac` chỉ người nhận thấy (người nhận không đổi ⇒ không có `thu_hoi`; người nhận mất quyền xem văn bản vẫn giữ nhắc cũ - mã
  văn bản + mốc, không nội dung - rủi ro còn lại ghi ở T67; app không hiện nhắc của văn bản không có trong bản đệm). Bảo trì hằng ngày xoá nhắc cũ hơn 60 ngày (không gửi
  `xoa`) ⇒ app tự bỏ nhắc có `ngay` cũ hơn 60 ngày. `don_doc` thấy được bởi người nhận, và lãnh đạo/trưởng bộ phận theo phạm vi HIỆN TẠI của
  văn bản (`quyen.json` `xem.don_doc`; văn bản trong thùng rác ⇒ chỉ người nhận). Văn bản đổi phạm vi xem ⇒ máy chủ ghi thêm một dòng thay đổi
  cho từng đôn đốc của nó (không đổi `version`): người mới vào phạm vi nhận đôn đốc, người ra khỏi phạm vi nhận `thu_hoi` (chỉ khi đã thấy
  được đôn đốc đó - phạm vi xét từ lúc đôn đốc ra đời). App nhận `thu_hoi`/
  `xoa` của một văn bản thì cũng bỏ nhắc của văn bản đó khỏi giao diện.
- **Đôn đốc**: lệnh `don_doc` `{van_ban, nguoi_nhan: [1..20 mã tài khoản, không trùng], loi_nhan?: ≤ 500 ký tự}` (không cần `id`/`base_version`;
  máy chủ tạo một bản ghi mỗi người nhận, kết quả `ap` + `seq`, bản ghi về qua đồng bộ). Kiểm theo thứ tự: không thấy văn bản ⇒ `404
  khong_tim_thay`; không có quyền `don_doc` (`lanh_dao_pham_vi` / trưởng bộ phận `bo_phan`) ⇒ `403 khong_du_quyen`; văn bản không đang làm ⇒
  `422 trang_thai_sai`; lời nhắn có dấu hiệu độ mật ⇒ `nghi_van_ban_mat`; người nhận không phải người chủ trì/phối hợp, không hoạt động, là chính
  mình, hoặc (trưởng bộ phận) ngoài bộ phận mình ⇒ `nguoi_khong_hop_le`; đã đôn đốc cùng văn bản + người nhận trong 60 phút ⇒ `qua_nhieu`. Lỗi ở
  một người nhận ⇒ cả lệnh bị từ chối. Mỗi bản ghi một dòng kiểm toán. Đôn đốc nhiều văn bản trong app = nhiều lệnh `don_doc` xếp chung một lô, mỗi văn bản một lệnh.
- **Biên nhận**: `xac_nhan_da_xem` (`id` = mã đôn đốc, `du_lieu` rỗng) đặt `xem_luc`; `phan_hoi_don_doc` (`du_lieu: {phan_hoi}`, 1-500 ký tự,
  không rỗng) đặt `phan_hoi` + `phan_hoi_luc` (gửi lại ⇒ thay phản hồi cũ). Cả hai đặt luôn `toi_luc` nếu còn trống. Chỉ người nhận; người khác
  ⇒ `khong_tim_thay` (không lộ tồn tại).
- **Đã tới**: thiết bị nhận nhắc/đôn đốc ⇒ gửi qua WebSocket `{"v": 1, "loai": "da_toi", "id": ["<mã>", ...]}` (1-100 mã, thân ≤ 8 KiB). Máy
  chủ đặt `nhac.da_toi` / `don_doc.toi_luc` = lần tới ĐẦU TIÊN cho bản ghi người của kết nối là người nhận; mã khác bị bỏ qua im lặng; sai khuôn
  ⇒ đóng `4400`. Mỗi kết nối gửi tối đa 30 thông điệp mỗi phút (WebSocket không qua giới hạn tần suất của Worker); vượt ⇒ đóng `4400`
  (`qua_nhieu`). Thiết bị chỉ kéo HTTP (thức dậy do FCM/WorkManager) nối WebSocket ngắn để gửi `da_toi`.
  App (`tmylink-sync`) chỉ gửi `da_toi` qua WebSocket: lúc rơi về kéo HTTP (`CHU_KY_KEO`, sau `4408`) bản ghi vẫn về nhưng chưa báo đã tới
  tới khi WebSocket nối lại - người đôn đốc có thể thấy "Chưa nhận" dù máy đã nhận. Mỗi kết nối mới gửi lại mọi mã còn trống (máy chủ lấy lần
  tới đầu tiên nên gửi lặp vô hại); hơn 100 mã ⇒ chia lô cách nhau 3 giây. Khung bị đóng `4400` ⇒ app lùi dần rồi nối lại, không dừng đồng bộ.
  App tự dọn nhắc có `ngay` cũ hơn 60 ngày (giờ Việt Nam) mỗi lượt nối.
- **Thông báo ở app (TT5 mốc B3)**: chỉ số đếm (không trích yếu, số ký hiệu, lời nhắn, tên người), Android `private` trên màn khoá. Lịch cục bộ
  dự phòng: app tính mốc 14 ngày tới từ bản đệm theo đúng luật trên (cấu hình `don_vi.cau_hinh_nhac`, trừ `tong_hop`) rồi giao hệ điều hành
  giữ lịch - mất mạng/app đóng vẫn nhắc. Mỗi NGÀY một mã thông báo cố định dùng chung cho ô cục bộ và nhắc máy chủ của ngày đó: nhắc máy chủ
  về: khoá đã nằm trong ô cục bộ hôm nay đã qua giờ ⇒ chỉ ghi sổ, không kêu lại; có khoá mới ⇒ huỷ lịch còn chờ của mã ngày rồi hiện bản gộp
  (số đếm cả hai). Máy chủ đã gửi nhắc hôm nay ⇒ không lập ô cục bộ hôm nay. Lập lại lịch không huỷ ô đã qua giờ (AlarmManager có thể hiện
  trễ); mã theo chu kỳ 16 ngày nên lịch 14 ngày tới không đụng thông báo hôm qua/hôm kia. Giới hạn chấp nhận: ô cục bộ bị hệ điều hành bỏ
  (force-stop Android trước giờ nhắc) mà nhắc máy chủ cùng khoá về sau giờ đó ⇒ không thông báo lại (người dùng vẫn thấy ở thẻ "Nhắc việc"). Đôn đốc tới mình trong 24 giờ chưa xem ⇒ một thông báo, số đếm gộp. Sổ khoá (mã ngẫu nhiên + ngày) gắn tài khoản, giữ
  60 ngày; rời đơn vị/thu hồi/đổi tài khoản ⇒ chờ lượt đang chạy xong rồi huỷ lịch, gỡ thông báo đơn vị, xoá sổ.
- **Windows chạy nền (TT5 mốc B3b)**: máy đã kích hoạt chế độ Đơn vị ⇒ đóng cửa sổ chỉ ẩn app xuống khay, WebSocket giữ nguyên; "Thoát" ở menu
  khay mới dừng. Mặc định mở ẩn cùng Windows (tắt được). Một bản app mỗi phiên đăng nhập nên không tự giành kết nối (`4000`) với chính mình.
- **Android chạy nền (TT5 mốc B3c)**: WorkManager khoảng 15 phút một lượt khi có mạng và pin không yếu (hệ điều hành có thể hoãn khi Doze): lấy
  phiên, mở WebSocket, nhận phần còn thiếu, hiện thông báo số đếm, gửi `da_toi`, đóng. App đang mở ⇒ lượt nền nhường kết nối của giao diện
  (không tự gây `4000`). Máy đang khoá màn hình không ký được ⇒ bỏ lượt; "đã tới" vì vậy có thể trễ tới khi mở khoá máy (mốc C dùng FCM).
- **"Chưa nhận"**: app của người đôn đốc tự hiện khi `toi_luc` còn trống sau 2 giờ kể từ `gui_luc` (không cần sự kiện riêng từ máy chủ).
- **Giao khi app đóng (mốc C)**: người nhận không có phiên mở ⇒ gửi FCM tới từng thiết bị đã `dang_ky_danh_thuc`, thân chỉ
  `{"t": "<mã ngẫu nhiên>"}` (không liên kết được với bản ghi). App thức dậy ⇒ lấy phiên ⇒ kéo `thay-doi` ⇒ hiện thông báo cục bộ (`private` trên
  màn khoá) ⇒ gửi `da_toi`.

## 6. Tệp

- `PUT /v1/tep/{id}` thân là nội dung tệp (luồng), tiêu đề `X-Van-Ban`, `X-Ten-Tep` (UTF-8 mã hoá phần trăm), `Content-Length`, `X-Sha256`. Ba bước:
  1. **Giữ chỗ** (`DonVi`): thấy văn bản + quyền `them_tep` ⇒ bộ lọc dấu mật ở tên ⇒ trần văn bản (20 tệp, 100 MiB) + trần đơn vị (5 GiB, tính cả
     tệp đã xoá còn ở R2) ⇒ ghi `tep_cho`. Mã tệp đã có: đúng tệp đó của chính người gửi ⇒ `200 {ket_qua: "trung"}`; khác ⇒ `400 du_lieu_sai`.
  2. **Xử lý** (`XuLyTep`, mỗi lúc một tệp, không làm ở Worker vì gói Free chỉ có 10 ms CPU mỗi yêu cầu): đọc vào bộ nhớ (≤ 30 MiB) ⇒ bộ kiểm
     ADR-0017 (WebAssembly từ mã Rust của app) ⇒ băm khớp ⇒ mã hoá ⇒ ghi R2 `<don_vi>/<id>/<lần gửi>` (mỗi lần gửi một khoá, không bao giờ đè).
  3. **Chốt** (`DonVi`): kiểm LẠI quyền ⇒ tạo bản ghi `tep`, văn bản tăng `version` ⇒ `201 {ket_qua: "ap", ban_ghi: <văn bản>}`.
  Bước nào hỏng ⇒ xoá đối tượng R2, đánh dấu bỏ chỗ giữ (dòng giữ lại một giờ để xoá lần nữa, phòng R2 ghi muộn), ghi kiểm toán `tu_choi`; Worker chết giữa chừng ⇒ bảo trì hằng ngày dọn sau 1 giờ.
  Chống giữ hàng đợi: ≤ 20 giây giữa hai mẩu, ≥ 64 KiB/giây sau 15 giây đầu, ≤ 5 phút cả tệp, ≤ 2 phút chờ tới lượt, ≤ 8 tệp trong hàng; có người khác đang chờ thì tệp
  đang nhận chỉ còn tới mốc muộn hơn trong hai: 60 giây từ lúc bắt đầu, 45 giây từ lúc có người chờ (30 MiB cần khoảng 0,5 MiB/giây lúc đông) ⇒ quá thì `429 qua_nhieu` (app thử lại, lùi dần có ngẫu nhiên). Mỗi thiết bị một tệp đang gửi: lần gửi mới thay lần cũ (kiểm toán `tu_choi:thay_the`)
  ⇒ app gửi TUẦN TỰ. Mỗi tài khoản gửi cùng lúc tối đa 2 thiết bị. Mỗi người tối đa 500 MiB tệp mình gửi rồi TỰ xoá còn chờ dọn (gửi - xoá lặp lại không chiếm hết trần đơn vị).
- **Danh sách tệp nhúng trong văn bản** (như `gia_han`, KHÔNG là loại đồng bộ riêng): `van_ban.tep[]` = `{id, ten, mime, co, sha256, nguoi_tai_len,
  tai_len_luc}`, chỉ tệp chưa xoá. Thêm/xoá tệp ⇒ một thay đổi của văn bản với trường `tep`; thu hồi, chiếu quyền, nén, ảnh chụp đi cùng văn bản.
- **Phía app** (`tmylink-sync`): tệp chờ gửi và nội dung đã tải nằm TRONG bản đệm SQLCipher; mã tệp sinh một lần lúc chọn tệp, gửi lại luôn cùng mã. `401`/`408`/`429`/`5xx`/mất
  mạng ⇒ giữ hàng, lùi dần; `400`/`403`/`404`/`413`/`422` KÈM mã lỗi của API ⇒ dừng tệp đó, gửi tiếp tệp sau (không có mã lỗi, vd. trang chặn HTML ⇒ thử lại). Tệp làm máy chủ lỗi 3 lần
  thì nhường các tệp sau và nghỉ 1 tới 15 phút giữa hai lần. Văn bản đã khai đúng mã + `sha256` của tệp đang chờ (mất trả lời) ⇒ coi là đã gửi. "Thử lại" tệp bị `du_lieu_sai` (mã đã dùng) ⇒ đổi mã mới.
  Văn bản rời bản đệm hoặc `tep[]` không còn tệp ⇒ xoá nội dung trong cùng giao dịch. Bản đệm tối đa 500 MiB (bỏ tệp lâu chưa mở), hàng chờ tối đa 300 MiB.
- **Trả lời tới sau thu hồi**: `thu_hoi` qua WebSocket có thể tới TRƯỚC trả lời của lệnh hoặc lần gửi tệp. Bản đệm không có bản ghi mà con trỏ đã qua `seq` của nó ⇒ app bỏ qua
  `ban_ghi` trong trả lời, vì máy chủ không gửi lại `thu_hoi`.
- Lệnh `xoa_tep`: `id` = mã tệp, `du_lieu` `{}`, không `base_version`. Tệp biến khỏi văn bản ngay; bản mã ở R2 dọn sau 30 ngày (bằng thời gian giữ
  bản sao lưu).
- **Khoá**: DEK ngẫu nhiên mỗi đơn vị, sinh ở tệp đầu tiên, lưu trong DO và bản sao lưu ở dạng bọc AES-256-GCM bằng KEK (secret `KEK_TEP`, khuôn
  `<số>:<base64 32 byte>[,<số>:<base64>]`, khoá đầu dùng để bọc). Xoay KEK: đặt khoá mới lên ĐẦU, giữ khoá cũ phía sau; DEK tự bọc lại ở lần dùng
  tệp kế tiếp của từng đơn vị. Chỉ bỏ khoá cũ khi mọi đơn vị đã bọc lại VÀ mọi bản sao lưu còn giữ (30 ngày) đã được tạo sau lần bọc lại. Thiếu
  hoặc sai KEK ⇒ `503 tam_ngung` cho tệp, phần còn lại của API vẫn chạy.
- **Khuôn bản mã `TMT1`** (`server/src/ma-hoa-tep.ts`): `"TMT1" ‖ muối 16 byte ‖ khối…`, mỗi khối là 1 MiB bản rõ mã hoá AES-256-GCM kèm thẻ 16
  byte. Khoá riêng từng tệp = HKDF-SHA256(DEK đơn vị, muối, `tmylink-tep-v1\n<don_vi>\n<id>`); nonce = 7 byte 0 ‖ số khối u32 BE ‖ cờ khối cuối;
  dữ liệu liên kết `<sha256>\n<cỡ>`. Giải mã theo luồng, chỉ trả byte đã xác thực; cắt, đảo, lặp khối hay tráo tệp đều bị từ chối.
- `GET /v1/tep/{id}` kiểm quyền xem văn bản ⇒ ghi kiểm toán `tai_tep` ⇒ giải mã theo luồng ⇒ trả kèm `X-Sha256`; app kiểm băm trước khi lưu vào bản
  đệm. Tối đa 3 luồng đang mở mỗi tài khoản (16 mỗi DO xử lý) ⇒ quá thì `429`; mỗi khối 1 MiB phải nhận trong 30 giây (khoảng 35 KiB/giây), cả tệp
  trong 10 phút ⇒ quá thì bị ngắt. Khối đầu giải mã trước khi trả tiêu đề (tệp hỏng ⇒ `500`); hỏng giữa chừng ⇒ kết nối bị ngắt, không kết thúc bình thường.
- Không cấp URL ký trực tiếp tới R2.

## 7. Mã lỗi

| HTTP | `loi` | Ý nghĩa |
| --- | --- | --- |
| 400 | `phien_ban_la`, `truong_la`, `lenh_la`, `du_lieu_sai` | Thông điệp sai lược đồ |
| 401 | `chua_dang_nhap`, `phien_het_han`, `thu_hoi`, `ma_khong_hop_le`, `chu_ky_sai` | Danh tính |
| 403 | `khong_du_quyen` | Thấy bản ghi nhưng không được làm hành động |
| 404 | `khong_tim_thay` | Không tồn tại HOẶC không được thấy (cố ý không phân biệt) |
| 409 | `xung_dot` | Cùng trường đã bị sửa từ `base_version` |
| 410 | `can_tai_lai` | Con trỏ quá cũ hoặc quyền đổi |
| 413 | `qua_lon` | Vượt trần thân yêu cầu/tệp |
| 422 | `nghi_van_ban_mat`, `nguoi_khong_hop_le`, `han_sai`, `tep_bi_tu_choi`, `vuot_tran_tep`, `trang_thai_sai` | Ràng buộc nghiệp vụ |
| 424 | `phu_thuoc_loi` | Lệnh phụ thuộc lệnh lỗi cùng lô |
| 429 | `qua_nhieu` | Giới hạn tần suất; kèm `Retry-After` |
| 503 | `tam_ngung` | Đóng băng khẩn cấp hoặc bảo trì; app giữ hàng đợi |

Thân lỗi: `{v, loi, chi_tiet?}`; `chi_tiet` là câu tiếng Việt cho người dùng, không chứa dữ liệu của bản ghi người hỏi không được thấy.

**Chuyển đơn vị (khôi phục)**: trong lúc chuyển, nơi cũ từ chối mọi lệnh, tệp gửi lên, kích hoạt, lệnh quản trị và WebSocket mới bằng `503 tam_ngung` (`Retry-After: 30`),
đóng WebSocket đang mở (`4401`); đọc vẫn được. Chuyển xong thì nơi cũ không nhận ghi nữa. App giữ hàng đợi, nối lại, nhận `410` và tải ảnh chụp mới.

## 8. Giới hạn tần suất (mặc định, cấu hình được)

| Đối tượng | Giới hạn |
| --- | --- |
| Kích hoạt, theo IP | 10 / 15 phút |
| Mọi yêu cầu, theo IP: có phiên hợp lệ | 600 / phút |
| Mọi yêu cầu, theo IP: không có phiên, phiên sai hoặc hết hạn | 60 / phút |
| Thách thức + phiên, theo thiết bị | 30 / 10 phút |
| Yêu cầu gửi lệnh, theo thiết bị | 120 / phút |
| Số lệnh, theo thiết bị (đếm trong DO; vượt ⇒ cả lô `429`, không ghi gì) | 1 200 / phút, 3 000 / ngày; cả đơn vị 5 000 / ngày (ngày UTC, đổi lúc 07:00 giờ Việt Nam; ADR-0026); riêng lệnh và tệp bị từ chối 200 / phút, 2 000 / ngày, chạm mức này thì lệnh hợp lệ cũng phải chờ. `Retry-After` 60 giây, gửi lệnh vượt trần ngày thì 3 600 giây. App phải hoãn gửi nhưng vẫn mở WebSocket và nhận thay đổi, đồng thời báo người dùng việc đang nằm chờ |
| Kéo thay đổi + ảnh chụp + mở WebSocket, theo thiết bị | 60 / phút |
| Tải lên tệp, theo tài khoản | 60 / giờ |
| Kết nối WebSocket đồng thời, theo thiết bị | 2 |
