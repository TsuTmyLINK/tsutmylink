# PHIẾU BÀN GIAO - TT2 mốc B: trang quản trị đơn vị (thiết kế đã chốt, chưa viết mã)

- **Mã phiếu**: BG-0024
- **Từ**: `agent-tsutmylink` (phiên rà soát sau cài lại máy) - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 22/12/2026
- **Trạng thái**: MỞ (chờ 👤 nghiệm thu staging)
- **Mô hình**: Opus (bảo mật, xác thực, quyền)

## 1. Bối cảnh

- Mốc A đã gộp (PR #137, `fa4f927`): `server/src/quan-tri.ts` có `QuanTriApi` (WorkerEntrypoint) với `danhSachDonVi`, `taoDonVi`, `tongQuan`,
  `lenh`, `nhatKy`, `khoiPhuc`. Mọi hàm trả `TraVe<T>` = `{ok:true, gia_tri}` | `{ok:false, loi, chi_tiet?}`. Tác nhân là
  `{loai:'he_thong', id}` (id khớp `^[A-Za-z0-9_-]{1,64}$`, DO bỏ qua kiểm quyền, chỉ đòi `kenh: quan_tri_web`) hoặc
  `{loai:'quan_tri', tai_khoan:<uuidv7 tài khoản trong đơn vị>}`.
- `kiemKhoiTao` / `kiemLenhQuanTri` đòi mọi `id` là UUIDv7 ⇒ Worker quản trị tự sinh id (chép `uuidV7` của `server/src/khoa-thiet-bi.ts`).

## 2. Thiết kế đã chốt (làm theo, đổi thì ghi lý do)

1. `admin/wrangler.jsonc`: CHỈ `env.staging.services` thêm `{ "binding": "API", "service": "tsutmylink-api-thu", "entrypoint": "QuanTriApi" }`.
   Production chưa có API (chờ `XD-0088`) ⇒ không khai; `Env.API?` thiếu ⇒ mọi đường đơn vị trả `503 chua-noi-api` (đóng khi lỗi, như `KY`).
2. `admin/worker/env.ts`: `API?: CongQuanTri`. Interface cấu trúc gồm 6 hàm trên, không import chéo từ `server/`.
3. Migration `admin/migrations/0006_gan_don_vi.sql`: bảng `gan_don_vi (tai_khoan TEXT REFERENCES tai_khoan(id), don_vi TEXT, tai_khoan_don_vi TEXT,
   tao_luc TEXT, tao_boi TEXT, PRIMARY KEY (tai_khoan, don_vi))`. Lưu ý: 0005 ghi "0006 gỡ bảng passkey" ⇒ việc gỡ đó chuyển sang **0007**
   (sửa ghi chú trong PLAN/STATE, KHÔNG sửa tệp 0005 đã áp).
4. Ánh xạ tác nhân (mới `admin/worker/don-vi.ts`): `chu` ⇒ `{he_thong, id: tai_khoan_id}`. `quan_tri` của trang chỉ thao tác đơn vị có dòng
   `gan_don_vi` ⇒ `{quan_tri, tai_khoan: tai_khoan_don_vi}`. Vai trò khác hoặc không có dòng ⇒ `403 khong-du-quyen`, cùng một câu trả lời,
   không lộ đơn vị có tồn tại hay không.
5. Quyền `admin/worker/quyen.ts`: `don_vi.xem` / `don_vi.sua` cho `chu` + `quan_tri` (có gắn); `don_vi.tao`, `don_vi.gan`, `don_vi.khoi_phuc` chỉ `chu`.
6. Đường (thêm `DUONG_DON_VI` vào `DUONG_PHIEN`, cập nhật `admin/openapi.yaml`, vì test đếm khớp `SO_DUONG_API`):
   - `GET /api/don-vi`: `chu` gọi `danhSachDonVi`; `quan_tri` lấy các dòng gắn rồi `tongQuan` lấy tên.
   - `POST /nhay/api/don-vi`: tạo đơn vị (`chu`), thân `{ten, bo_phan:[ten], quan_tri:{ho_ten, chuc_vu}, ly_do, bam_hanh_dong}`.
   - `GET /api/don-vi/{dv}`: `tongQuan`. `GET /api/don-vi/{dv}/nhat-ky?tu=&gioi_han=` (mặc định 100, trần 500).
   - `POST /api/don-vi/{dv}/co-cau`: `sua_co_cau` (thêm / đổi tên / xoá bộ phận, không nhạy; DO đã chặn xoá bộ phận còn người).
   - `POST /nhay/api/don-vi/{dv}/lenh`: `tao_tai_khoan`, `sua_tai_khoan`, `khoa_tai_khoan`, `cap_ma_kich_hoat`, `thu_hoi_thiet_bi`, kèm
     `ly_do` + `bam_hanh_dong`. Băm theo `bamHanhDong('don_vi.lenh', dv, {lenh: <JSON khoá sắp xếp, bỏ id tự sinh>})`, đặt hàm chuẩn hoá ở
     tệp thuần dùng chung cho cả `web/goi-api.ts`. Mỗi đường kiểm danh sách `loai` được phép; `sua_co_cau` không đi đường nhạy, lệnh nhạy
     không đi đường thường.
   - `POST /nhay/api/don-vi/{dv}/khoi-phuc` (`chu`): thân `{ban, chuyen, ly_do, bam_hanh_dong}`; băm `{bam: ban.bam, chuyen}`. Cần trần thân
     riêng (~8 MiB) cho ĐÚNG đường này: hiện `docChuThan` cắt ở `THAN_TOI_DA` 16 KiB trước khi định tuyến ⇒ chọn trần theo đường.
   - `GET /api/gan-don-vi`, `POST /nhay/api/gan-don-vi`, `POST /nhay/api/gan-don-vi/go` (`chu`). Khi gắn phải kiểm: tài khoản trang đang
     hoạt động và vai trò `quan_tri`; `tongQuan` (he_thong) thấy `tai_khoan_don_vi` có `vai_tro = quan_tri`, `trang_thai = hoat_dong`.
7. Mã lỗi `TraVe` ⇒ HTTP: `khong_du_quyen` 403, `khong_tim_thay` 404, `xung_dot`/`trang_thai_sai` 409, `qua_nhieu` 429, `loi_may_chu` 502,
   còn lại 400. Mã trả về đổi `_` thành `-`, `chi_tiet` cắt 200 ký tự.
8. Kiểm toán: mọi ghi gọi `ghi(...)` (có rào `TK_CON`) SAU khi RPC thành công. Hành động: `don_vi.tao`, `don_vi.co_cau`, `don_vi.lenh.<loai>`,
   `don_vi.khoi_phuc`, `don_vi.gan`, `don_vi.go_gan`. Mã kích hoạt rõ (`ma`, `lien_ket`) CHỈ trả cho người bấm, KHÔNG vào `sau`/log. Thêm nhãn
   vào `web/nhan-kiem-toan.ts` và tiền tố `don_vi` vào regex của `test/nhan-kiem-toan.test.ts`; tên quyền `don_vi.xem` / `don_vi.sua` vào
   danh sách loại trừ.
9. Giao diện: tab "Đơn vị" ở `web/main.ts`. Gồm danh sách, tổng quan (bộ phận, tài khoản, thiết bị, mã chờ), các biểu mẫu, và hiện mã
   12 ký tự + QR khi cấp mã (thư viện QR không phụ thuộc, ghim bản chính xác, chạy được dưới CSP hiện có). Nút khôi phục đi qua `/nhay/`.
   👤 Chủ dự án duyệt bố cục (AGENT_PROTOCOL 6.5: giao diện thì hỏi).
10. Test (`admin/test/api.test.ts`, hoặc tệp mới dùng lại khung `taoD1`): `env.API` giả ghi lại tác nhân nhận được. Phải phủ:
    `chu` ⇒ he_thong; quan_tri có gắn ⇒ đúng `tai_khoan_don_vi`; quan_tri gắn đơn vị A gọi đơn vị B ⇒ 403; giam_sat/bien_tap ⇒ 403;
    lệnh nhạy qua đường thường ⇒ 404; sai băm ⇒ 409; thiếu `API` ⇒ 503; khôi phục 8 MiB qua được, đường khác vẫn 413 ở 16 KiB; mã kích hoạt
    không có trong `kiem_toan`; openapi khớp.
11. Sau khi gộp: CI `admin.yml` áp migration staging + deploy; nghiệm thu thật trên staging (tạo đơn vị thử, cấp mã, kích hoạt bằng
    `server/scripts/nghiem-thu-thu.mjs` hoặc bản mở rộng). Cập nhật THREAT_MODEL (T63 khôi phục qua trang, ánh xạ tài khoản trang ⇒ đơn vị).

## 3. Việc khác còn mở (không thuộc mốc B)

- PR Dependabot #133 (cargo: rusqlite 0.44, calamine 0.40, rust_xlsxwriter 0.106 là đổi minor của `0.x` = MAJOR) và #134 (sqlite3mc-src 208,
  MAJOR) đỏ CI ⇒ một PR nâng cấp riêng (đọc log lỗi, sửa API), rà opus.
- Máy mới (22/12): Node 26.15.0 ở `~/tools/node-v26.15.0-linux-x64` (chưa vào PATH chung: dùng `PATH=~/tools/node-v26.15.0-linux-x64/bin:$PATH`),
  Rust 1.99.1 qua rustup (`~/.cargo/bin`, chưa có target wasm32 cho `admin` `build:wasm`, cần kiểm `scripts/dung-wasm.mjs`). Flutter 3.50.3 CHƯA
  cài (`~/tools/flutter-3.50.3`, cần cho TT4).

## Kết quả

- 22/12 (`agent-tsutmylink`): làm đủ mục 2.1-2.10 trên nhánh `tt2/moc-b-quan-tri-don-vi`, PR #139. Admin: 249 test (20 test mới ở
  `admin/test/don-vi.test.ts`, `API` giả ở `admin/test/api-gia.ts`, ma trận quyền phủ 5 quyền `don_vi.*`) + typecheck + lint + build ĐẠT.
- Lệch thiết kế (có lý do): (a) kiểm toán sau RPC KHÔNG rào `TK_CON` - thay đổi đã nằm ở DO, rào chỉ làm mất dấu vết; (b) thêm `UNIQUE (don_vi,
  tai_khoan_don_vi)` để một tài khoản đơn vị không gắn cho hai người; (c) `tao_don_vi` băm `{ten, bo_phan: JSON mảng tên, ho_ten, chuc_vu}`,
  gắn băm `{tai_khoan, tai_khoan_don_vi}`, gỡ băm `don_vi.go_gan` + `{tai_khoan}`; (d) phần thuần dùng chung đặt ở `admin/worker/lenh-don-vi.ts`
  (giao diện import thẳng).
- Rà opus độc lập ĐẠT CÓ GÓP Ý, đã sửa hết (`9b629ba`). PR #139 ĐÃ GỘP (`fbbe758`). Staging: D1 `0006` áp + Worker deploy từ máy; production: CI
  áp `0006` + deploy (không binding `API` ⇒ 503 `chua-noi-api`).
- Còn mục 2.11: 👤 nghiệm thu thật trên staging (cần đăng nhập Access) + duyệt bố cục. Xem STATE.

## Bài học rút ra

- Trần thân lớn cho MỘT đường mà đọc thân trước bước danh tính ⇒ mọi người qua Access đẩy được thân lớn vào isolate. Nâng trần chỉ sau khi
  kiểm rẻ (JWT nhạy + một truy vấn vai trò), rồi vẫn kiểm lại đầy đủ sau khi đọc (rà độc lập PR #139).
- Bảng gắn quyền phụ (vd. `gan_don_vi`) phải gỡ cùng lô khi tài khoản rời vai trò/bị xoá, nếu không quyền tự "sống lại" khi nâng vai trò lại.

- Sau khi dựng lại máy, tệp chưa theo dõi trên `main` có thể chỉ là bản sao cũ của nhánh đã đẩy. Đối chiếu từng tệp với các commit của nhánh
  trước khi coi là việc dở; nhánh `cuu/*` cũng phải đối chiếu (ở đây nằm gọn trong commit TT2).
