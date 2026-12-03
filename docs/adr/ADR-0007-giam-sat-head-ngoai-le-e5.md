# ADR-0007 - Giám sát truy cập bằng `HEAD`: ngoại lệ E5 của "dữ liệu tuyệt đối ở thiết bị"

- **Trạng thái**: **Chấp nhận - 02/12/2026**: phiên điều phối duyệt theo ủy quyền, chủ dự án xác nhận trực tiếp trong phiên
  tsutmylink. Bộ quy ước ghi ngoại lệ IP riêng hẹp ở ADR-0008 mục 2.3 điểm 4 (commit `8be4f4c`). Trả lời mục 7 ở mục 8.
- **Liên quan**: bộ quy ước ADR-0008 mục 2.3 (khuôn E5), phiếu NB1/NB1R; ADR-0005 mục 6 (thay một phần, xem mục 4);
  THREAT_MODEL T6, T7, T17; `network-egress.json` mục `exceptions`.

## 1. Bối cảnh

Bộ quy ước v12.0.0 (ADR-0008) chốt: sản phẩm chỉ dùng mạng E1-E5. Tsu Tmy LINK có một **chức năng chính** cần internet:
cho cán bộ biết hệ thống dịch vụ công / phần mềm chuyên ngành trong danh bạ đang **mở được, chậm hay sập**, và chứng thư
HTTPS của hệ thống sắp hết hạn chưa (trang Tổng quan, thông báo sập/chậm - PLAN P6).

Không làm được bằng E1-E4:

- E1/E2 chỉ tới máy chủ của TsuMIND; đích ở đây là máy chủ của cơ quan nhà nước do người dùng chọn.
- E3 (cửa hàng) và E4 (mạng nội bộ đã ghép đôi) không chạm được tới máy chủ ngoài.
- Máy chủ trung gian của TsuMIND đi kiểm hộ còn tệ hơn: phải gửi danh sách hệ thống người dùng dùng ra ngoài (trái 2.2).

Chủ dự án đã chọn phương án (a) "giữ giám sát, làm ngoại lệ" (NB1, 02/12/2026) với điều kiện có ADR riêng này và duyệt nó.

## 2. Quyết định (đủ 7 điều kiện khuôn E5)

| # | Điều kiện E5 | Thi hành trong Tsu Tmy LINK | Hiện trạng mã (P3) | Việc sau khi duyệt |
| --- | --- | --- | --- | --- |
| 1 | Phương thức tối thiểu | **Chỉ `HEAD`**, không đọc thân, không `GET`/`POST`. Mã 405/501 (máy chủ không nhận `HEAD`) ⇒ coi là "mở được" vì máy chủ đã trả lời | Rơi về `GET` khi 405/501 | Bỏ nhánh `GET`; test 405 ⇒ `up`, máy chủ giả chỉ thấy `HEAD` |
| 2 | Đích do người dùng | Chỉ URL hệ thống trong danh bạ: người dùng tự nhập, hoặc từ gói `.tmypack` người dùng tự chọn nạp (đã ký, gõ lại vân tay). Chuyển hướng chỉ tới máy chủ của URL + `monitor_hosts` gói khai. Không đích cài cứng trong app; gói mẫu không tự nạp | Đúng | Test: CSDL trống ⇒ 0 yêu cầu |
| 3 | Tắt mặc định, bật rõ, tắt được | **Công tắc tổng** "Giám sát truy cập" trong Cài đặt, mặc định TẮT; cờ `monitor` từng hệ thống mặc định TẮT; gói chỉ **gợi ý** (màn đối chiếu gói hiện "gói gợi ý giám sát N hệ thống" + ô chọn, mặc định không chọn). Nút "Kiểm ngay" trên một hệ thống là đồng ý rõ cho đúng một lần đúng một mục. Tắt công tắc tổng ⇒ huỷ lịch nền ngay | Mục mới từ gói nhận luôn cờ `monitor` của gói (`pack_store.rs:318`) - **gói bật hộ người dùng**; chưa có công tắc tổng | Mục mới luôn `monitor=false` trừ khi người dùng chọn ở màn đối chiếu; thêm công tắc tổng (cài đặt thiết bị, không đồng bộ) |
| 4 | Chặn địa chỉ nội bộ, kiểm chuyển hướng | LUÔN chặn: loopback, link-local (gồm `169.254.169.254` và IPv6 `fe80::/10`), multicast, không xác định, broadcast, dành riêng. **Mặc định chặn** IP riêng (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`). Kiểm trên địa chỉ SAU phân giải DNS (chống DNS rebinding) và lại ở TỪNG bước chuyển hướng, tối đa 5 bước; chuyển hướng **không được** đi từ địa chỉ công khai sang địa chỉ riêng. Ngoại lệ mạng chuyên dùng: xem mục 3 | Chặn loopback/link-local đúng; **IP riêng đang mở mặc định** (ADR-0005 mục 6) | Đổi mặc định sang chặn + cơ chế mục 3; test bảng địa chỉ + test chuyển hướng công khai → riêng |
| 5 | Không định danh | Client riêng không kho cookie, không header xác thực, không `Accept-Language`, không proxy hệ thống; User-Agent chung **`TsuMIND/tmylink`** (không số phiên bản, không URL) | UA đang là `TsuTmyLINK/<phiên bản> (giam-sat-truy-cap; +https://tmylink.tsumind.com)` | Đổi UA; test máy chủ giả kiểm đúng tập header |
| 6 | Kết quả chỉ trên máy | Bảng `monitor_checks` riêng thiết bị, KHÔNG đồng bộ (cả TsuLink P7), giữ 7 ngày / <= 2.100 lượt mỗi hệ thống; thông báo là thông báo cục bộ của hệ điều hành | Đúng | Giữ test "không đồng bộ" khi làm P7 |
| 7 | Khai trong `network-egress.json` | `exceptions: [{ "adr": "docs/adr/ADR-0007-...", "methods": ["HEAD"], "hosts": "user-provided" }]`; cổng `check-network-egress.sh` đạt | Đã khai 02/12/2026 | - |

**Giới hạn tải** (giữ từ ADR-0005, T6): tối thiểu 5 phút/hệ thống kể cả "Kiểm ngay"; rải 0-60 giây theo (thiết bị, hệ
thống, chu kỳ); tối đa 4 lượt đồng thời; thời gian chờ 15 giây. **Tôn trọng thiết bị**: Android chạy bằng lịch nền của hệ
điều hành (WorkManager, ràng buộc "có mạng", mặc định "không chạy trên dữ liệu di động" - người dùng đổi được, không chạy khi
bật tiết kiệm pin); Windows chỉ chạy khi app đang mở (không dịch vụ nền, không tự khởi động cùng máy).

**Chứng thư sắp hết hạn**: đọc ngày hết hạn từ chứng thư lá trong bắt tay TLS của chính yêu cầu `HEAD` - không yêu cầu thêm.

## 3. IP riêng cho mạng truyền số liệu chuyên dùng

Một số hệ thống của đơn vị chỉ có địa chỉ riêng (mạng chuyên dùng). Phương án (phiên điều phối đã đồng ý 02/12/2026, chủ dự
án quyết cuối):

1. Mặc định chặn mọi địa chỉ riêng (mục 2 điều 4).
2. Chỉ mở khi **gói đã ký** khai rõ trường mới `private_targets`: danh sách máy chủ cụ thể và/hoặc dải hẹp (IPv4 không rộng
   hơn `/24`, IPv6 không rộng hơn `/64`; tối đa 16 mục). Gói khai dải rộng hơn ⇒ gói bị từ chối (`pack.private_range_too_wide`),
   không cắt bớt âm thầm. Không bao giờ mở cả `10/8`.
3. Khoá ký gói phải là khoá đã ghim cho đơn vị (TOFU, ADR-0005/0006); chữ ký sai hoặc khoá đổi ⇒ bỏ toàn bộ quyền
   `private_targets` của gói đó cho tới khi người dùng đối chiếu lại vân tay.
4. Màn đối chiếu gói hiện riêng "Gói xin quyền kiểm N địa chỉ trong mạng nội bộ: ..." + ô xác nhận, mặc định không chọn.
5. Loopback, link-local, `169.254.169.254` vẫn chặn kể cả khi gói khai. Chuyển hướng từ công khai sang riêng vẫn chặn.

Lược đồ: cột mới trong bảng `packs` (riêng thiết bị), phiên bản định dạng gói tăng (`v` gói khai trường mới; app cũ từ chối
trường lạ như hiện nay).

## 4. Thay thế trong ADR-0005 mục 6

- Dòng "Chỉ `HEAD`, rơi về `GET` khi 405/501" ⇒ **chỉ `HEAD`**, 405/501 là "mở được".
- Dòng "cho phép mạng riêng 10/8, 172.16/12, 192.168/16" ⇒ **chặn mặc định**, mở theo mục 3.
- UA ⇒ `TsuMIND/tmylink`.

## 5. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Bỏ hẳn giám sát | Mất chức năng chính chủ dự án muốn giữ (NB1 chọn a) |
| Máy chủ trung gian TsuMIND kiểm hộ | Gửi danh sách hệ thống người dùng dùng lên máy chủ - trái ADR-0008 2.2 |
| `GET` để đọc trang lỗi/tiêu đề | Tải thân trang, nặng cho máy chủ nhà nước, không cần cho xanh/vàng/đỏ |
| ICMP ping / dò cổng TCP | Cần quyền cao trên Windows, không phản ánh dịch vụ web, giống công cụ quét |
| Cho phép IP riêng mặc định (như P3) | Biến app thành công cụ dò mạng nội bộ từ gói/URL lạ (T17) |

## 6. Hệ quả

- P6 mục 2 (lịch nền + cài đặt + thông báo) chỉ bắt đầu sau khi ADR này chuyển "Chấp nhận"; mục 1 (Tổng quan + biểu đồ) chỉ đọc
  lịch sử cục bộ, làm trước được.
- Test chế độ máy bay (`TESTING_QUALITY.md`): công tắc tổng tắt ⇒ 0 yêu cầu ngoài E1/E2 trong toàn bộ phiên dùng app.
- Trang `/privacy` (P10) nêu rõ: "Khi bạn bật giám sát, app gửi yêu cầu `HEAD` tới đúng địa chỉ bạn chọn; kết quả chỉ lưu trên máy".
- THREAT_MODEL cập nhật T6/T17 khi thi hành.
- Android: `AndroidManifest.xml` hiện KHÔNG khai `android.permission.INTERNET` (kiểm kê 02/12/2026) - bản release chưa gửi
  được yêu cầu nào. Thi hành ADR này (và E1 kiểm phiên bản ở P9) mới thêm `INTERNET`; không thêm `ACCESS_NETWORK_STATE` trừ
  khi cần cho ràng buộc "không chạy trên dữ liệu di động" (WorkManager tự xin).

## 7. Câu hỏi cho chủ dự án

1. Duyệt ADR này (chuyển "Chấp nhận") không?
2. Dải IP riêng tối đa gói được khai: `/24` (đề xuất) hay hẹp/rộng hơn?
3. "Kiểm ngay" khi công tắc tổng đang tắt: cho phép như đồng ý một lần (đề xuất) hay bắt bật công tắc tổng trước?

## 8. Trả lời (02/12/2026)

1. **Duyệt** - trạng thái "Chấp nhận".
2. Dải IP riêng tối đa gói được khai: **IPv4 `/24`, IPv6 `/64`, tối đa 16 mục**; khai rộng hơn ⇒ **từ chối cả gói**.
3. "Kiểm ngay" khi công tắc tổng tắt: **cho phép**, coi là đồng ý một lần cho đúng một mục; KHÔNG tạo lịch nền, KHÔNG đổi
   cờ `monitor`.

## 9. Ghi chú thực thi (P6, 03/12/2026)

- Lõi: `netrange.rs` (lớp địa chỉ, `private_targets`), `monitor/net.rs` (chỉ HEAD, UA chung, bộ phân giải có bảo vệ),
  gói phong bì v2 (`version: 2` chỉ khi có `private_targets`; phong bì v1 mang trường mới bị từ chối), `PackChoice`,
  công tắc tổng `monitor_enabled` trong kho (riêng thiết bị). Kho đặt `busy_timeout` 5 giây vì tác vụ nền Android và
  app có thể cùng mở CSDL.
- Cầu FFI `api/monitor.rs`: `run_due_checks` (chu kỳ 15/30/60/180 phút), `check_now`, sự kiện tính theo CHUYỂN trạng
  thái so với lượt trước đã lưu (sập, phục hồi, chậm, chứng thư < 14 ngày - báo một lần mỗi chứng thư) ⇒ không báo lặp.
- Kiểm chứng thư: Windows dùng kho hệ điều hành (`rustls-platform-verifier`); **Android dùng kho gốc Mozilla**
  (`webpki-root-certs`) vì bộ kiểm của hệ điều hành trên Android cần khởi tạo JNI + thành phần Kotlin riêng - thiếu thì
  mọi lượt kiểm HTTPS hỏng. Hành vi tương đương: app Android mặc định cũng không tin CA người dùng tự cài.
- Android: WorkManager định kỳ (ràng buộc mạng không tính phí trừ khi người dùng cho dùng dữ liệu di động, pin không yếu),
  không dịch vụ tiền cảnh (gỡ `FOREGROUND_SERVICE*` plugin tự chèn), thêm quyền `INTERNET`. Máy tính: hẹn giờ 5 phút trong
  app khi đang mở; lõi tự chọn hệ thống tới lượt.

