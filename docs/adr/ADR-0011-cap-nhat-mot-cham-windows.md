# ADR-0011 - Cập nhật một chạm trên Windows: NSIS im lặng + mô tả gói ký Ed25519

- **Trạng thái**: Chấp nhận (04/12/2026, agent-tsutmylink theo ủy quyền tự chủ ADR-0018 bộ quy ước; khoá updater do chủ dự án tạo - mục 5)
- **Phiếu**: `logs/handover/20261204_DP-0003.tsutmylink_cap-nhat-mot-cham-vi-tri-cai-dat.md`, Phase DP-0003 (`docs/PLAN.md`)
- **Chuẩn**: `APP_INTEGRITY.md` v2.2.0 mục 2.7 + 8.1, `INSTALL_LOCATIONS.md` v1.0.0, `DISTRIBUTION_TRUST.md` mục 2 điểm 5, ADR-0008 bộ quy ước (E1/E2)

## 1. Bối cảnh

Nút **Cập nhật ngay** của modal khoá (`apps/tmylink/lib/src/features/update/update_lock.dart`) đang mở trang Release trên trình duyệt -
trái mục 2.7 (`MUST NOT` mở trình duyệt, chạy trình cài có giao diện). Bản đang phát hành (`26.12.0401`) dùng bộ cài **NSIS theo người dùng**
(`packaging/windows/tmylink.nsi`, `RequestExecutionLevel user`), cùng tệp đó là nguồn của manifest winget (`InstallerType: nullsoft`, PR
winget-pkgs #496348 đang chờ duyệt) và test cài thật trong CI (`packaging/windows/test-install.ps1`).

Hai khoảng trống của chuẩn với repo này:

1. Bản kê chung `versions.json` (mục 2.1, do tsumind.com ký) chỉ có `latest`/`url` - **không có SHA-256 hay tên tệp gói**, nên bước
   "SHA-256 trùng bản kê" không làm được chỉ với bản kê.
2. Bản Windows **không ký Authenticode** (C6 `không áp dụng`, chi phí 0) ⇒ "chữ ký gói" phải là chữ ký riêng của app.

## 2. Quyết định

### 2.1. Cơ chế cài ngầm: giữ NSIS, chạy `/S` (không chuyển Velopack)

App tải `tsutmylink_<V>_windows-x64-setup.exe` của chính Release, kiểm (mục 2.3), lưu trạng thái màn hình, chạy bộ cài **tách rời**
`setup.exe /S /UPDATE /RELAUNCH` rồi thoát. Bộ cài ở chế độ `/UPDATE`:

- chờ app đóng (tối đa 60 giây; quá ⇒ mã thoát riêng, không cài) thay vì thoát ngay như `/S` thường;
- **chống hạ cấp lần hai**: so `VERSION` của mình với `DisplayVersion` trong khoá gỡ cài đặt, không lớn hơn ⇒ không cài;
- **cài nguyên tử có bản lùi**: giải nén vào `$INSTDIR.tmylink-new`, đổi `$INSTDIR` → `$INSTDIR.tmylink-old`, `.tmylink-new` → `$INSTDIR`;
  lỗi ở bước nào thì đổi tên ngược lại và mở lại bản cũ (2.7 bước 5); xong mới xoá bản lùi. Hậu tố riêng vì `.old`/`.new` trơn có thể trùng
  thư mục của người dùng; tệp người dùng để chung thư mục cài được chuyển sang bản mới trước khi xoá (sửa 04/12/2026, M4);
- chạy lại `tmylink.exe --after-update` (app mở lại đúng màn hình đã lưu).

`RequestExecutionLevel user` + thư mục theo người dùng ⇒ không UAC; `/S` ⇒ không cửa sổ trình cài.

**Vì sao không Velopack** (bảng 2.7 gợi ý cho Flutter): (a) Velopack cài vào `%LOCALAPPDATA%\<packId>` và đổi cấu trúc thư mục ⇒ phải viết
bước chuyển cho người đã cài bản NSIS `26.12.0401`; (b) đổi `InstallerType` winget giữa lúc PR #496348 đang chờ duyệt; (c) thêm chuỗi
công cụ .NET (`vpk`) vào workflow phát hành (tệp nhạy cảm); (d) Velopack không có chữ ký gói khi thiếu Authenticode - vẫn phải tự thêm
lớp mục 2.3. Cập nhật delta là lợi ích duy nhất bị bỏ; gói ~20 MB nên chấp nhận. Mọi `MUST` của 2.7 đạt bằng NSIS. Xem lại khi app có
chứng thư Authenticode hoặc gói vượt 100 MB.

### 2.2. Nhận biết kênh cài lúc chạy

| Dấu hiệu (theo thứ tự) | Kênh | Cách cập nhật |
| --- | --- | --- |
| Đường dẫn chương trình chứa `\WindowsApps\` (gói MSIX luôn chạy từ đó, ổ nào cũng vậy) | `msstore` | mở trang sản phẩm Store (giới hạn nền tảng; chưa phát hành kênh này - O4) |
| Đường dẫn chương trình chứa `\scoop\apps\tsutmylink\` | `scoop` | chạy ẩn `scoop update tsutmylink` rồi mở lại; không tự ghi đè tệp của Scoop |
| Còn lại (bộ cài NSIS - kể cả cài bằng winget) | `github` | luồng mục 2.1 |

**Cổng phiên bản đọc đúng kênh cập nhật (sửa 09/12/2026, STATE 6f)**: bản Scoop dùng chung tệp dựng kênh `github`, nhưng
`InstallRoute::manifest_channel` đổi sang kênh `scoop` của bản kê khi chạy từ thư mục Scoop. Bản kê chưa có kênh `scoop`, hoặc bucket còn ở
bản cũ ⇒ không khoá, vì `scoop update` chưa có gì để cài. Trước đó app đọc `github` và có thể khoá người dùng khi bucket chậm.

winget với `InstallerType: nullsoft` chỉ chạy đúng bộ cài này, không quản lý tệp; bộ cài NSIS tự cập nhật khoá gỡ cài đặt (`DisplayVersion`)
nên `winget list/upgrade` thấy đúng bản mới. Vì vậy bản cài bằng winget dùng luồng `github` (không gọi `winget upgrade`: kho winget trễ
bản kê nhiều ngày và lệnh có thể bật UAC nếu máy cấu hình `--scope machine`). Không có dấu hiệu tin cậy nào phân biệt hai cách cài này mà
không ghi thêm dữ liệu - và không cần.

Nhận biết theo **đường dẫn tệp chạy** (`integrity::install::route_for_exe`, hàm thuần có test trên Linux) thay vì gọi
`GetCurrentPackageFullName`: lớp cầu nối cấm `unsafe` (`api/mod.rs`) và dấu hiệu đường dẫn đủ tin cậy cho việc chọn luồng - chọn sai
chỉ dẫn tới **Tải thủ công**/bộ cài tự từ chối, không bỏ qua bước kiểm nào. Bản chạy từ `build\windows\` (bản dựng lập trình viên) ⇒
**Tải thủ công**. (Sửa 04/12/2026, M2.)

### 2.3. Nguồn tin cậy của gói: mô tả gói ký Ed25519 bằng khoá updater ghim trong app

Workflow phát hành sinh thêm cho mỗi Release:

- `tsutmylink_<V>_update-windows-x64.json` - mô tả gói:
  `{"v":1,"product":"tsutmylink","platform":"windows","arch":"x64","version":"<V>","asset":"tsutmylink_<V>_windows-x64-setup.exe","size":<byte>,"sha256":"<hex>"}`
- `tsutmylink_<V>_update-windows-x64.json.sig` - chữ ký tách cùng định dạng bản kê (`<b64url(header)>..<b64url(sig)>`, header
  `{"alg":"EdDSA","kid":"tmylink-updater-2026"}`) bằng **khoá updater** riêng của sản phẩm.

App kiểm theo thứ tự, sai bước nào dừng ngay + xoá tệp tạm:

1. Bản kê có chữ ký (đã có) nói kênh/nền tảng có `latest` = `V` > bản đang chạy.
2. Tải mô tả + chữ ký từ `https://github.com/TsuTmyLINK/tsutmylink/releases/download/v<V>/` (URL dựng từ hằng số + `V` đã kiểm cú pháp, không
   lấy từ dữ liệu tải về); chữ ký đúng với khoá ghim ⇒ `product`/`platform`/`arch` đúng, `version` **bằng** `V` và **lớn hơn** bản đang chạy
   (chống hạ cấp), `asset` đúng mẫu tên, `size` ≤ 512 MiB.
3. Tải `asset` cùng thư mục Release, dừng khi vượt `size`; SHA-256 trùng mô tả.
4. Bộ cài tự so phiên bản lần hai (mục 2.1).

Chữ ký phủ phiên bản + SHA-256 ⇒ đạt "SHA-256 từ nguồn đã ký" (`DISTRIBUTION_TRUST` 2 điểm 5) và "chữ ký gói bằng khoá updater ghim" (2.7
bước 2), không cần Authenticode. Bản kê chung vẫn là nguồn quyết định **khi nào** cập nhật; mô tả gói quyết định **tệp nào** được chạy.
Lệch chữ nghĩa với 2.7 ("SHA-256 trùng bản kê") gửi phiếu `KN` cho bộ quy ước: đề xuất trường tuỳ chọn `sha256`/`asset` ở
`platforms.<nền tảng>` của bản kê, khi có thì app kiểm thêm.

Không dùng Sigstore trong app: kiểm bundle ngoại tuyến cần nhúng gốc tin cậy TUF + phụ thuộc lớn chưa được `cargo vet`; Sigstore vẫn ký
`SHA256SUMS.txt` cho người kiểm tay.

### 2.4. Mạng (E1/E2)

Chỉ GET tới `github.com` (chuyển hướng tới `release-assets.githubusercontent.com`/`objects.githubusercontent.com`), HTTPS, chỉ theo chuyển
hướng trong danh sách host này, không header định danh ngoài User-Agent chung. Thêm `release-assets.githubusercontent.com` vào
`network-egress.json` `update_hosts`.

### 2.5. Trạng thái + dữ liệu

- Trước khi chạy bộ cài: app lưu tuyến đường hiện tại vào cài đặt (`resume_route`); dữ liệu đã ghi ngay khi sửa (kho SQLite mã hoá giao dịch)
  nên không có "dữ liệu sửa dở" ngoài biểu mẫu đang mở - biểu mẫu chưa lưu ⇒ tự ghi nháp vào kho mã hoá, mở lại sau cập nhật (M3b).
- Tệp tạm: `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Cache\update\` (bộ đệm, `INSTALL_LOCATIONS` mục 2); dọn khi huỷ/lỗi và lần mở sau cập nhật.

## 3. Hệ quả

- Tốt: không đổi bộ cài/kênh đã phát hành; mọi bước kiểm nằm trong lõi Rust, test chạy trên Linux CI; một khoá riêng sản phẩm, lộ khoá chỉ
  ảnh hưởng Tsu Tmy LINK.
- Phải làm: khoá updater (mục 5); bản `26.12.0401` đã phát hành KHÔNG có luồng này - người dùng bản đó cập nhật một lần bằng tay (modal mở
  trang tải), từ bản kế tiếp trở đi là một chạm.
- Rủi ro còn lại: lộ khoá updater ⇒ kẻ chiếm được cả Release GitHub mới lợi dụng được (cần cả hai); xử lý theo `docs/incident-response.md`
  + xoay `kid` (`tmylink-updater-2027`) bằng một bản dựng ghim cả hai khoá trước.

## 4. Kiểm thử (2.7, khai `silent_update: true`)

Lõi Rust (`crates/tmylink-core/src/integrity/update.rs`, mô-đun `tests` - cần điểm cuối thử nội bộ): (a) mô tả + gói hợp lệ ⇒ kế hoạch cài đúng tệp; (b) SHA-256 sai ⇒ dừng, xoá tệp
tạm; (c) chữ ký sai/`kid` lạ ⇒ dừng; (d) `version` ≤ bản đang chạy hoặc khác `latest` ⇒ dừng; (e) huỷ giữa lúc tải ⇒ dừng, không tệp tạm
sót. App (`apps/tmylink/test/update_install_test.dart`): tiến trình + **Huỷ** về modal, lỗi ⇒ **Thử lại** + **Tải thủ công**, (a) mở lại
đúng màn hình sau `--after-update`. CI Windows (`test-install.ps1`): cài bản N, chạy app, `setup.exe /S /UPDATE /RELAUNCH` bản N+1 ⇒ app
đóng, cài, mở lại, không cửa sổ nào khác; bộ cài cùng phiên bản ⇒ từ chối.

## 5. Khoá updater (👤 chủ dự án)

Chủ dự án chạy `./scripts/tao-khoa-updater.sh` (một lần): sinh cặp Ed25519 trong bộ nhớ, đưa khoá riêng thẳng vào GitHub Environment
`release` (secret `TMYLINK_UPDATER_KEY`, qua stdin, không ghi đĩa, không in) và in khoá công khai để ghim vào `integrity/keys.rs`. Bản sao lưu
khoá riêng chỉ khi chủ dự án chọn (`age -p`, ngoài máy agent). Agent KHÔNG tạo, đọc hay xoay khoá này (khoá ký phát hành).

Thực hiện 04/12/2026: chủ dự án ủy quyền trực tiếp cho agent tạo khoá này (`--uy-quyen`); khoá riêng không qua đĩa hay màn hình và **chưa có
bản sao lưu**. Mất secret thì phải ghim khoá mới và người dùng cập nhật tay một lần.

Cách làm (M5, 04/12/2026): job `ky-cap-nhat` của `release.yml` chạy `packaging/tools/mo_ta_goi.py`; khoá công khai suy ra từ secret phải
có trong `data/updater/jwks.json` (test `keys.rs` giữ tệp này khớp khoá ghim trong app), lệch thì dừng, không có Release. Dùng Environment
`release` riêng thay vì `production` như chữ của `APP_INTEGRITY.md` 2.7.1: `production` của repo này giữ token Cloudflare của website và chỉ
nhận nhánh `main`; gộp vào thì job website đọc được khoá ký và ngược lại. `release` chỉ nhận thẻ `v*` và có người duyệt, nên mỗi lần phát
hành chủ dự án bấm duyệt một lần.
