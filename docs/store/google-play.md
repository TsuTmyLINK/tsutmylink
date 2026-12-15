# Hồ sơ Google Play Console - Tsu Tmy LINK

> Nguồn sự thật cho mọi trường trên Play Console (`STORE_SUBMISSION.md` mục 2 + 4.1.1 bộ quy ước, phiếu DP-0010). Lập 06/12/2026 khi
> app CHƯA có trên Play (lần nộp đầu, Phase P9 + Phase `⏰ Play Console` trong `docs/PLAN.md`). **KHÔNG gửi/sửa gì trên Play Console
> trước 26/12/2026.** Ngày gửi: đối chiếu lại từng dòng với manifest gộp của ĐÚNG bản gửi + trang trợ giúp Google (đọc lại trong phiên
> đó, sửa cột ngày), rồi mới điền. Giá trị định danh lấy từ `docs/store/IDENTITY.md`.

## 1. Hành vi thật của bản sẽ gửi (đối chiếu 06/12/2026, `main` sau PR #34 + DP-0010)

- **Không tài khoản, không đăng nhập**, không quảng cáo, không phân tích/telemetry, không báo lỗi qua mạng, không SDK bên thứ ba có
  mạng (ADR-0008 bộ quy ước; cổng `check-network-egress.sh`). Dữ liệu nghiệp vụ nằm trong kho SQLCipher trên máy; khoá trong kho bí mật HĐH.
- **Mạng** (`network-egress.json`):
  - (a) E1 - GET bản kê phiên bản đã ký `tsumind.com/.well-known/...` (header `X-Tsu-App` = tên app + phiên bản + kênh + nền tảng, UA
    chung; không định danh người dùng/máy) và tải gói cập nhật từ GitHub Releases (chỉ bản ngoài Play). Bản Play cập nhật qua Play
    In-App Updates `IMMEDIATE` (`android/app/src/play/kotlin/.../UpdateBridge.kt`, thư viện `com.google.android.play:app-update` chỉ ở
    flavor `play` - ADR-0012, P9 M3-M4).
  - Mở địa chỉ hệ thống trong danh bạ: do người dùng bấm, mở bằng trình duyệt của máy (Custom Tabs/trình duyệt ngoài, chỉ `https`) -
    app không gửi gì kèm.
  - (b) E5 - HEAD tới địa chỉ hệ thống do NGƯỜI DÙNG tự nhập/cài từ gói cấu hình đơn vị, chỉ khi người dùng bật giám sát (ADR-0007);
    đi thẳng từ máy tới hệ thống đó, không qua máy chủ TsuMIND.
  - (c) E4 - đồng bộ trực tiếp giữa các thiết bị của chính người dùng trong mạng LAN, mTLS đầu-cuối (TsuLink), khoá chỉ trên các máy đã
    ghép đôi; không máy chủ trung gian.
- **Quyền trong manifest gộp release** (đối chiếu 06/12 trước khi có flavor; từ P9 dùng `processPlayReleaseMainManifest`, minSdk 26, targetSdk 36): `INTERNET`,
  `ACCESS_NETWORK_STATE`, `CHANGE_WIFI_MULTICAST_STATE` (khám phá máy trong LAN, chỉ khi màn đồng bộ mở), `CAMERA` (quét QR ghép đôi,
  giải mã Rust trên máy, không ML Kit, có hộp giải thích trước và lối nhập địa chỉ thủ công khi từ chối), `POST_NOTIFICATIONS` (nhắc việc,
  tắt mặc định), `RECEIVE_BOOT_COMPLETED` + `WAKE_LOCK` (lập lại lịch nhắc/giám sát), `VIBRATE`, `USE_BIOMETRIC`/`USE_FINGERPRINT` (mở
  khoá app). Đã gỡ: `RECORD_AUDIO`, `WRITE_EXTERNAL_STORAGE`, `READ_EXTERNAL_STORAGE` (quyền suy ra từ camerax - DP-0010),
  `FOREGROUND_SERVICE*`. Nhập/xuất tệp qua bộ chọn tệp hệ thống (SAF).
- **Quyền theo kênh** (ADR-0012 mục 2.1, cập nhật 08/12/2026 - P9 M6). Manifest chính dùng chung cho hai flavor; chỉ khác nhau ở bảng dưới.
  Bản gửi Play là flavor `play` (`--flavor play`), tệp AAB `tsutmylink_<phiên bản>_android-universal.aab`.

  | Mục | `github` (APK trên GitHub Releases) | `play` (AAB gửi Play) | Nguồn |
  | --- | --- | --- | --- |
  | `REQUEST_INSTALL_PACKAGES` | Có - cài bản cập nhật đã kiểm chữ ký bằng `PackageInstaller`, hệ điều hành hỏi cho phép một lần | **Không** (quyền bị Play giới hạn; Play tự cập nhật) | `android/app/src/github/AndroidManifest.xml` |
  | `InstallResultActivity`, `InstallResultReceiver`, `PackageReplacedReceiver` (đều `exported="false"`) | Có | Không | như trên |
  | Thư viện Google Play `app-update` | Không (bản GitHub không có mã đóng của Google) | Có - In-App Updates `IMMEDIATE` | `android/app/build.gradle.kts` `playImplementation` |
  | Mạng tải gói cập nhật | GET `github.com`/`objects.githubusercontent.com`/`release-assets.githubusercontent.com` (gói + mô tả gói ký Ed25519) | Không - Play tải | `network-egress.json` |
  | Mọi quyền còn lại (mục trên) | Như nhau | Như nhau | `android/app/src/main/AndroidManifest.xml` |

  Ngày gửi: chạy `./gradlew :app:processPlayReleaseMainManifest` rồi đối chiếu `build/app/intermediates/merged_manifest/playRelease/`
  (không có `REQUEST_INSTALL_PACKAGES`) - có thì DỪNG, không gửi. Đối chiếu MASVS L2: `docs/security/masvs-l2.md`.
- **Không** Play Integrity / chứng thực gửi máy chủ (ADR-0008 2.2/2.5). Không tính năng AI tạo sinh. Miễn phí, không mua trong app.

## 2. Bảng điền

| Trang / modal | Tên trường (đúng chữ trên trang) | Giá trị | Nguồn (IDENTITY.md / tệp mã / URL) | Giới hạn | Ngày đối chiếu chính sách |
| --- | --- | --- | --- | --- | --- |
| Tạo ứng dụng | App name | `Tsu Tmy LINK` | IDENTITY "Tên hiển thị" | 30 | - |
| Tạo ứng dụng | Default language | Tiếng Việt - vi-VN (chỉ tiếng Việt, ADR-0021) | ADR-0021 bộ quy ước | - | - |
| Tạo ứng dụng | App or game / Free or paid | App / Free | IDENTITY "Thanh toán" | - | - |
| Gói | Package name | `com.tsumind.tmylink` (đổi = app mới, KHÔNG BAO GIỜ đổi sau khi tạo) | `android/app/build.gradle.kts` `applicationId` | - | - |
| Store listing | Short description | `Danh bạ, sổ văn bản, nhắc việc cho đơn vị - mã hoá, chỉ trên thiết bị` | IDENTITY "Mô tả ngắn vi" | 80 | - |
| Store listing | Full description | Soạn từ `packaging/package.json` `description.vi` + trang chủ; nêu rõ: không tài khoản, dữ liệu chỉ trên thiết bị | `site/src/components/TrangChu.astro` | 4000 | - |
| Store listing | App icon / Feature graphic / Phone screenshots | Từ `assets/brand/` (BR-0001) + ảnh chụp `website_shots_test` khổ điện thoại | `assets/brand/brand.json` | 512 px / 1024×500 / ≥ 2 ảnh | - |
| Store settings | App category | Productivity (Năng suất) | IDENTITY "Danh mục" | - | - |
| Store settings | Contact details - Website / Email | `https://tmylink.tsumind.com/` / hộp thư hỗ trợ chủ dự án chọn ngày gửi (👤) | IDENTITY "Trang chủ", "Hỗ trợ" | - | - |
| App content | Privacy policy | `https://tmylink.tsumind.com/privacy/` (công khai, không đăng nhập, HTML) | IDENTITY; `site/src/pages/privacy.astro` | - | 06/12/2026 (answer/9859455: bắt buộc kể cả app không thu dữ liệu) |
| App content | App access | Không phần nào bị giới hạn bởi đăng nhập ⇒ chọn mục "mọi chức năng dùng được không cần quyền truy cập đặc biệt" (khoá PIN do người dùng tự đặt, không phải thông tin đăng nhập) | hành vi app | - | 06/12/2026 (answer/9859455 "Sign-in details": chỉ áp khi app bị giới hạn bởi đăng nhập) |
| App content | Ads | No, my app does not contain ads | hành vi app | - | 06/12/2026 (answer/9859455) |
| App content | Content rating (IARC) | Trả lời theo IDENTITY "Xếp hạng nội dung" (dự kiến Mọi lứa tuổi; người dùng không tương tác nhau qua app) | IDENTITY | - | ngày gửi |
| App content | Target audience | 18+ (đề xuất - công cụ cho cán bộ đơn vị), không nhắm trẻ em | hành vi app | - | ngày gửi |
| Data safety | Does your app collect or share any of the required user data types? | **No** (đề xuất - xem ghi chú (a), (b)) | mục 1; `network-egress.json` | - | 06/12/2026 (answer/10787469) |
| Data safety | Data deletion questions | Trả lời theo câu hỏi trên form ngày gửi: không thu dữ liệu ⇒ không có dữ liệu trên máy chủ để xoá; dữ liệu trên máy xoá bằng gỡ app | hành vi app | - | 06/12/2026 (answer/13327111: mọi nhà phát triển phải trả lời) |
| Data safety | Account deletion URL | **Không áp dụng** - app không cho tạo tài khoản | ADR-0008 | - | 06/12/2026 (answer/13327111: chỉ app cho tạo tài khoản) |
| App content | Government apps | No (app không đại diện/được cơ quan nhà nước phát hành) | IDENTITY "Nhà phát hành" | - | ngày gửi |
| App content | Financial features / Health / News | Không có | hành vi app | - | ngày gửi |
| Release | Countries / regions | Việt Nam | ADR-0021 | - | - |
| Release | App bundle | AAB ký bằng khoá tải lên (Play App Signing); keystore ở GitHub Secrets, không bao giờ ở repo | P9 | - | - |

### Ghi chú Data safety (06/12/2026, answer/10787469)

- Định nghĩa: "'Collect' means transmitting data from your app off a user's device"; dữ liệu "only processed locally on the user's
  device and not sent off device does not need to be disclosed"; dữ liệu "unreadable by you or anyone other than the sender and
  recipient as a result of end-to-end encryption does not need to be disclosed".
- (c) Đồng bộ LAN mTLS đầu-cuối giữa máy của chính người dùng ⇒ thuộc ngoại lệ đầu-cuối, không khai.
- (a) GET bản kê: không gửi loại dữ liệu người dùng nào trong danh mục của form (chỉ tên app, phiên bản, kênh, nền tảng - thông tin app, không phải người dùng); máy chủ là trang tĩnh. **Kiểm lại ngày
  gửi**: website chính `tsumind.com` không ghi log định danh theo yêu cầu bản kê (hỏi phiên `tsumind` bằng phiếu nếu chưa có xác nhận) -
  nếu có lưu IP gắn định danh thì khai lại theo form.
- (b) HEAD giám sát: do người dùng bật, tới hệ thống người dùng chỉ định, không tới nhà phát triển hay bên thứ ba của nhà phát triển;
  không mang dữ liệu người dùng (chỉ HEAD tới URL). Trang Google không có câu trực tiếp cho ca này ⇒ **đọc lại phần cuối answer/10787469
  ngày gửi** rồi chốt.
- Camera: QR giải mã trên máy, ảnh không lưu, không gửi ⇒ không khai.

## 3. Việc còn lại trước ngày gửi (Phase `⏰ Play Console` trong `docs/PLAN.md`)

- Dựng AAB release thật (flavor `play`), chạy lại `processPlayReleaseMainManifest` ⇒ cập nhật mục 1 nếu quyền đổi.
- Đọc lại 4 trang trợ giúp (10787469, 13327111, 9859455, 9888170) + User Data policy (10144311) trong chính phiên gửi, sửa cột ngày.
- Ghi kết quả vào `logs/store/google-play.md` (STORE_SUBMISSION 4.1.1 bước 6).
