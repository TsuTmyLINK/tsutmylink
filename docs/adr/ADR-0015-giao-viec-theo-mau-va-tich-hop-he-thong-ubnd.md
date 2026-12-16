# ADR-0015 - Theo dõi, đôn đốc văn bản giao việc theo mẫu đơn vị + đăng nhập/đồng bộ với hệ thống UBND

> **16/12/2026: mục 2.2-2.6 (đăng nhập, phân quyền, đồng bộ với UBND) ĐÃ BỊ THAY THẾ bởi ADR-0019** - chủ dự án tách tsutmylink hoàn toàn khỏi
> dự án UBND. Mục 2.1 (sổ văn bản theo mẫu, trên thiết bị) vẫn hiệu lực.

- **Trạng thái**: Chủ dự án chốt hướng 15/12/2026 (phiên `agent-tsutmylink`). Phần **trên thiết bị** (mục 2.1, Phase GV1-GV2) thi hành
  ngay. Phần **kết nối hệ thống UBND** (mục 2.2-2.6, Phase GV3-GV6) chỉ viết mã sau khi (a) bộ quy ước ghi ngoại lệ cho TsuTmyLINK
  (phiếu `XD-0060` gửi `tsumind-standards`) và (b) phiên `ubnd` đăng ký client OIDC + mở API theo phiếu `HD-0001` gửi `ubnd`.
- **Nguồn yêu cầu**: chủ dự án 15/12/2026 - mẫu "BẢNG THEO DÕI, ĐÔN ĐỐC THỰC HIỆN VĂN BẢN GIAO VIỆC" (Văn phòng HĐND và UBND xã, mỗi
  cán bộ một trang tính); "đăng nhập bằng tài khoản tạo tại `quantri.xanuicam.vn`", "sử dụng 100% tài khoản và đồng bộ dữ liệu logic với
  hệ thống UBND", phân quyền RBAC chuyên nghiệp, tự nhắc hạn trước khi hết hạn.
- **Liên quan**: ADR-0001 (kiến trúc), ADR-0004 (mô hình dữ liệu), ADR-0007 (ngoại lệ E5 giám sát), ADR-0010 (`.tsubak`); bộ quy ước
  ADR-0008 (dữ liệu ở thiết bị), ADR-0003 (token theo tầng), ADR-0028 (tiền lệ loại có máy chủ); repo `ubnd` ADR 004 (RBAC), ADR 009
  (OIDC + PKCE cho app native).

## 1. Bối cảnh

### 1.1. Mẫu bảng theo dõi của đơn vị (đọc 15/12/2026, chỉ lấy CẤU TRÚC - không chép dữ liệu thật vào repo)

| Cột | Tiêu đề trong mẫu | Ánh xạ |
| --- | --- | --- |
| A | STT | bỏ qua khi nhập; sinh khi xuất |
| B | Số, ký hiệu & Ngày tháng văn bản | `number` + `issued_on` (một ô dạng `13725/STC-NSX ngày 14/12/2026` ⇒ tách) |
| C | Trích yếu nội dung nhiệm vụ giao | `summary` |
| D | Lãnh đạo chỉ đạo | **MỚI** `leader` |
| E | Phòng chuyên môn chủ trì | `department` |
| F | Chuyên viên trực tiếp xử lý | `assignee` |
| G | Phòng / Đơn vị phối hợp | **MỚI** `co_departments` |
| H | Thời hạn hoàn thành | `due_on` |
| I | Sản phẩm / Văn bản kết quả | **MỚI** `expected_output` |
| J | Tình trạng tiến độ | `status` (Quá hạn TÍNH từ hạn, không lưu) |
| K | Ghi chú | **MỚI** `remark` |

Quan sát khi rà mẫu thật (3 trang tính, 46 dòng có nội dung):

- Tiêu đề bảng ở **dòng 7** (dòng 1-5 là quốc hiệu, tên đơn vị, tên bảng, kỳ theo dõi) ⇒ bộ nhập phải tự dò dòng tiêu đề.
- **Mỗi cán bộ một trang tính**, cùng bộ cột ⇒ bộ nhập đọc MỌI trang tính có cùng tiêu đề.
- Cột J (tiến độ) bỏ trống ở mọi dòng; trạng thái bị ghi nhầm vào cột I ("Đã xử lý" ở 11 dòng) ⇒ cần chuẩn hoá: cột I chỉ là sản phẩm;
  "Đã xử lý"/"Hoàn thành" ở cột I mà cột J trống ⇒ hiểu là trạng thái **Đã xong** và để trống sản phẩm.
- Hạn bỏ trống ở khoảng một nửa số dòng ⇒ không nhắc được; app phải làm nổi "chưa có hạn" để lãnh đạo ấn định.
- Số ký hiệu không thống nhất ("Công văn số …", có/không "ngày …", xuống dòng, khoảng trắng thừa) ⇒ chuẩn hoá khi nhập.
- Dòng chỉ có STT, dòng chữ ký "NGƯỜI LẬP BIỂU"/"LÃNH ĐẠO VĂN PHÒNG" ⇒ bỏ qua khi nhập, sinh lại khi xuất.
- Không có ràng buộc dữ liệu, định dạng có điều kiện hay cố định dòng tiêu đề ⇒ không có cảnh báo quá hạn/sắp hạn nào trong bảng tính.

### 1.2. Hệ thống UBND đã có (repo `ubnd`, `xanuicam/ubnd`, đọc 15/12/2026)

- Máy chủ định danh `id.xanuicam.vn` là nhà cung cấp **OIDC** (ADR 009 của `ubnd`): Authorization Code + PKCE `S256`, client đăng ký TĨNH
  trong mã, `redirect_uri` so khớp tuyệt đối, access token ≤ 10 phút, refresh token xoay vòng (dùng lại ⇒ huỷ cả họ phiên), nhàn rỗi 30
  ngày, tối đa 90 ngày; access token của client `native` mới gọi được API UBND (client `web` chỉ nhận `id_token`).
- Tài khoản tạo ở `quantri.xanuicam.vn`, phân quyền **RBAC A+/A/B/C/D + ABAC theo phòng ban**, MFA, nhật ký kiểm toán.
- API công việc `/api/tasks` (giao nhiều cấp, người được giao, trạng thái, bình luận, tệp, lịch sử, thùng rác) và nhắc hạn máy chủ
  (`task_reminders`).

### 1.3. Ràng buộc của hệ sinh thái

Bộ quy ước ADR-0008: sản phẩm không tài khoản, không máy chủ dữ liệu, mạng chỉ E1-E5. Khuôn E5 đòi tính năng tắt mặc định và đích do người
dùng nhập - không vừa với "đăng nhập bằng tài khoản UBND". Vì vậy cần một ngoại lệ ghi ở bộ quy ước (như ADR-0028 cho web sự kiện) chứ
repo không tự xếp mình vào ngoại lệ.

## 2. Quyết định

### 2.1. Sổ văn bản trên thiết bị theo đúng mẫu (GV1-GV2, không cần mạng)

1. `Document` thêm 4 trường `leader`, `co_departments`, `expected_output`, `remark` (văn bản thường, có trần độ dài), lược đồ **v5**
   (migration `0005_giao_viec.sql`, `ALTER TABLE … ADD COLUMN … DEFAULT ''` - dữ liệu cũ giữ nguyên).
2. Tương thích: đồng bộ TsuLink trao `schema_version` lúc bắt tay ⇒ máy v4 và v5 **không** đồng bộ với nhau cho tới khi cả hai cập nhật
   (từ chối rõ ràng, không mất dữ liệu). Khôi phục `.tsubak` lược đồ **v4** vào app v5 được nâng tự động (điền trường mới rỗng); bản sao lưu
   lược đồ khác ⇒ vẫn từ chối (luật L5).
3. Nhập bảng tính: tự dò dòng tiêu đề trong 20 dòng đầu; đọc mọi trang tính có cùng tiêu đề; tách "Số, ký hiệu & Ngày tháng" thành số +
   ngày; chuẩn hoá trạng thái ghi nhầm ở cột sản phẩm; bỏ dòng trống/dòng chữ ký. Mọi dòng vẫn qua kiểm của lõi, một giao dịch.
4. Nhắc hạn (đã có từ P5): thông báo gộp theo ngày - quá hạn, tới hạn hôm nay, sắp tới hạn trong N ngày (mặc định 3, chỉnh ở Cài đặt);
   thông báo chỉ chứa SỐ ĐẾM (T20). GV2 thêm bảng đôn đốc: lọc theo lãnh đạo chỉ đạo / phòng chủ trì / chuyên viên, nhóm "Quá hạn",
   "Đến hạn ≤ 3 ngày", "Chưa có hạn", và xuất đúng mẫu bảng theo dõi (quốc hiệu, kỳ theo dõi, mỗi cán bộ một trang tính, chữ ký).
   Bổ sung khi làm GV2 (16/12/2026):
   - Nhắc theo MỐC chọn được (7/5/3/2/1 ngày, đúng hạn; mặc định 3, 1, đúng hạn) thay cho "nhắc mỗi ngày trong N ngày"; quá hạn vẫn
     nhắc hằng ngày; văn bản chưa có hạn nhắc thứ Hai hằng tuần (tắt được).
   - Kỳ theo dõi gồm: văn bản giao trong kỳ; giao trước kỳ mà còn mở, hoặc xong từ đầu kỳ trở đi (kể cả xong sau kỳ); đã xong không
     ghi ngày xong thì chỉ tính khi có ngày giao. Xuất từ màn Đôn đốc không áp mặc định "chỉ việc còn mở" của bảng trên màn.
   - Cột J "Quá hạn" và tô màu tính theo NGÀY XUẤT, không theo cuối kỳ (chủ ý: bảng dùng để đôn đốc hôm nay; xuất lại kỳ đã qua
     phản ánh tình trạng hiện tại).
   - Nhập lại bảng theo dõi: ô "Quá hạn" thành "Đang xử lý" (văn bản "Mới" quá hạn nhập lại thành "Đang xử lý") - chấp nhận.
   - Nhập tệp nhiều trang: người dùng chọn trang (trang "Tổng hợp" mặc định bỏ); trần 20.000 dòng tính trên trang được chọn.

### 2.2. Đăng nhập bằng tài khoản UBND (GV3)

1. TsuTmyLINK là client OIDC **native công khai** `tsutmylink` đăng ký tĩnh ở `ubnd` (`oidcConfig.ts`), phạm vi
   `openid profile offline_access tasks`. Không lưu mật khẩu, không màn nhập mật khẩu trong app: đăng nhập, MFA, đổi mật khẩu đều ở trang
   `id.xanuicam.vn` mở bằng **trình duyệt hệ thống** (RFC 8252 - không WebView nhúng).
2. `redirect_uri`: Windows = loopback `http://127.0.0.1:<cổng ngẫu nhiên>/callback` (RFC 8252 mục 7.3 - máy chủ so khớp mọi phần trừ cổng,
   chỉ cho `127.0.0.1`); Android = App Link https đã xác minh `assetlinks.json` (ưu tiên) hoặc scheme riêng `vn.xanuicam.tmylink:/callback`.
   PKCE `S256` + `state` + `nonce` bắt buộc; kiểm `id_token` (chữ ký JWKS, `iss`, `aud`, `exp`, `nonce`) trong lõi Rust.
3. Refresh token chỉ trong kho bí mật hệ điều hành (DPAPI/Android Keystore - cùng chỗ khoá CSDL), mở bằng khoá app/sinh trắc; access token
   chỉ trong bộ nhớ. Đăng xuất ⇒ `POST /api/oidc/revoke` + xoá token + xoá bộ đệm dữ liệu UBND trên máy. Khi `ubnd` có DPoP (A2c) thì bật.
4. Không đăng nhập vẫn dùng được sổ cá nhân (mục 2.1) - người không có tài khoản UBND không bị khoá khỏi app.

### 2.3. Phân quyền: máy chủ UBND là nơi duy nhất quyết

1. RBAC/ABAC thi hành ở `ubnd` (A+/A/B/C/D + phòng ban). App **không** tự quyết quyền: mọi thao tác ghi gửi lên máy chủ, máy chủ trả
   `403` ⇒ app hoàn tác hiển thị. Vai trò trong `id_token`/`userinfo` chỉ dùng để ẨN nút, không để cho phép.
2. Ánh xạ vai trò hiển thị (chốt cuối cùng với phiên `ubnd` trong phiếu `HD-0001`):

   | Vai trò TsuTmyLINK | Cấp `ubnd` (dự kiến) | Được làm |
   | --- | --- | --- |
   | Lãnh đạo | A+ / A | Giao việc, ấn định/gia hạn hạn, đôn đốc, xem toàn đơn vị, đóng việc |
   | Văn thư / tổng hợp | A hoặc B có quyền tạo việc | Nhập văn bản giao việc, giao theo chỉ đạo, xuất bảng theo dõi |
   | Trưởng phòng | B | Xem + phân công trong phòng mình, cập nhật tiến độ việc của phòng |
   | Chuyên viên | C / D | Xem việc được giao, cập nhật tiến độ, ghi sản phẩm/kết quả, xin gia hạn |

3. Mọi thay đổi có nhật ký kiểm toán ở máy chủ (`ubnd`), app không giữ bản sao nhật ký của người khác.

### 2.4. Dữ liệu và đồng bộ với UBND (GV4)

1. **Máy chủ UBND là nguồn sự thật** của việc giao; app giữ bộ đệm trong kho SQLCipher (bảng riêng, KHÔNG đi qua TsuLink/`.tsubak` - dữ
   liệu của đơn vị không lan sang máy chưa đăng nhập), xoá khi đăng xuất hoặc khi tài khoản mất quyền.
2. Đọc: kéo tăng dần theo `updated_since` + `ETag`; ghi: hàng đợi thao tác khi mất mạng, gửi lại khi có mạng, `If-Match` chống ghi đè
   (xung đột ⇒ máy chủ thắng, hiện cho người dùng bản của máy chủ và thao tác bị từ chối).
3. Trường theo mẫu (mục 1.1) phải có ở `tasks` của `ubnd` (số ký hiệu văn bản, ngày văn bản, lãnh đạo chỉ đạo, phòng chủ trì, đơn vị phối
   hợp, sản phẩm) - phiên `ubnd` thêm trong phiếu `HD-0001`; app KHÔNG ghi trường lạ vào `description`.
4. Sổ cá nhân ⇒ UBND: người dùng chọn "Đưa lên hệ thống UBND" cho từng dòng/lô (không tự động), máy chủ kiểm quyền tạo việc.

### 2.5. Nhắc hạn hai lớp (GV5)

- Máy chủ `ubnd` (`task_reminders`) nhắc qua kênh của hệ thống - đúng cho cả khi máy người dùng tắt.
- App lập thông báo cục bộ từ bộ đệm (mốc mặc định 3 ngày, 1 ngày, đúng hạn, quá hạn hằng ngày lúc giờ chọn), chỉ số đếm.
- Lãnh đạo có nút "Đôn đốc" trên việc quá hạn/sắp hạn ⇒ máy chủ gửi nhắc (có giới hạn tần suất, ghi kiểm toán).

### 2.6. Mạng và ngoại lệ hệ sinh thái

- Đích mạng thêm: CHỈ `id.xanuicam.vn` (OIDC) và miền API của `ubnd` khai ở `network-egress.json` (loại mới theo ADR bộ quy ước); TLS hệ
  thống + HSTS, không tắt kiểm chứng thư; không telemetry, không SDK bên thứ ba có mạng, không gửi nhật ký lỗi lên máy chủ.
- Dữ liệu cá nhân (họ tên cán bộ) thuộc đơn vị xử lý dữ liệu là UBND (Nghị định 13/2023/NĐ-CP); app không gửi dữ liệu tới máy chủ TsuMIND.
- Phần mã GV3+ nằm sau hằng dựng `TMY_UBND` mặc định TẮT tới khi bộ quy ước chấp nhận ngoại lệ; bản cửa hàng (`play`) chỉ bật sau khi
  khai lại An toàn dữ liệu.

## 3. Phương án đã loại

| Phương án | Lý do loại |
| --- | --- |
| Ngang hàng trong mạng nội bộ, vai trò ký bằng khoá đơn vị | Không dùng được tài khoản UBND (yêu cầu của chủ dự án); quyền thi hành ở máy khách nên yếu; trùng việc với `ubnd` |
| Máy chủ riêng cho TsuTmyLINK (Workers + D1) | Trùng toàn bộ RBAC/MFA/kiểm toán của `ubnd`; hai nơi giữ tài khoản; dữ liệu công vụ thêm một nơi lưu |
| WebView nhúng trang đăng nhập / app tự nhận mật khẩu | Trái RFC 8252 + ADR 009 của `ubnd`; app thấy được mật khẩu; lừa đảo dễ |
| Đồng bộ việc giao qua TsuLink giữa máy cán bộ | Dữ liệu đơn vị lan sang máy không đăng nhập; không thu hồi được khi cán bộ chuyển công tác |

## 4. Hệ quả

- Lược đồ v5: hai máy phải cùng lên bản mới mới đồng bộ được; ghi rõ trong ghi chú phát hành.
- Thêm bề mặt tấn công mạng (OIDC, API) ⇒ THREAT_MODEL T32-T36; rà độc lập (opus) bắt buộc trước khi bật `TMY_UBND`.
- TsuTmyLINK phụ thuộc lịch phát hành của `ubnd` cho GV3+; GV1-GV2 không phụ thuộc.
