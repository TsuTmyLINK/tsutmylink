# ADR-0012 - Phát hành Android: kênh `github` (APK + `PackageInstaller`) và kênh `play` (AAB + In-App Updates)

- **Trạng thái**: Chấp nhận (08/12/2026, agent-tsutmylink theo ủy quyền tự chủ ADR-0018 bộ quy ước; khoá ký do chủ dự án tạo - mục 6)
- **Phase**: P9 (`docs/PLAN.md`); nối tiếp ADR-0011 (cập nhật một chạm Windows), DP-0003 phần Android, DP-0010 (Play sau 25/12/2026)
- **Chuẩn**: `APP_INTEGRITY.md` mục 2.7 + 2.7.1 + 5.2, `DISTRIBUTION_TRUST.md` mục 1.3, `VERSIONING.md` mục 2.2, ADR-0008/0009 bộ quy ước

## 1. Bối cảnh

App Flutter đã dựng được APK debug arm64 trong CI (`flutter.yml`) nhưng: bản release ký bằng khoá debug, không R8, không có luồng cập nhật
một chạm (route Android = **Tải thủ công**), `release.yml` chỉ có Windows. Bản Android sẵn sàng trước 26/12/2026 chỉ lên GitHub Releases
(DP-0010); Play Console làm ở Phase `⏰ Play Console`, nhưng mã cho kênh Play (AAB, In-App Updates) phải có ngay để không dựng lại.

## 2. Quyết định

### 2.1. Hai flavor Gradle, một mã Dart

`productFlavors` chiều `kenh`: `github` và `play`, cùng `applicationId` `com.tsumind.tmylink`. Dart biết kênh qua
`--dart-define=TMY_CHANNEL=github|play` (đã có cho Windows).

| | `github` | `play` |
| --- | --- | --- |
| Gói | APK `tsutmylink_<V>_android-arm64.apk` (chỉ `arm64-v8a`) + `tsutmylink_<V>_android-universal.apk` (`arm64-v8a`, `armeabi-v7a`, `x86_64`) | AAB `tsutmylink_<V>_android-universal.aab` (Play tự tách theo ABI) |
| Khoá ký | keystore **APK riêng** `tmylink-apk-2026` (Environment `release`) | khoá **upload** Play (Environment `release`), Play App Signing giữ khoá ký app |
| Cập nhật một chạm | tải + kiểm mô tả gói ký Ed25519 (như ADR-0011) ⇒ `PackageInstaller` phiên cài đặt | In-App Updates `IMMEDIATE` (`com.google.android.play:app-update`) |
| Quyền riêng | `REQUEST_INSTALL_PACKAGES` (chỉ manifest `src/github`) | không (thư viện Play chỉ nói chuyện với app Play Store qua IPC - E3 cửa hàng) |

- `REQUEST_INSTALL_PACKAGES` là quyền nhạy cảm theo chính sách Play ⇒ **KHÔNG** có trong bản Play (`DISTRIBUTION_TRUST` 1.3 điểm 6); thư viện Play
  không có trong bản GitHub (bản GitHub không phụ thuộc mã đóng của Google). Mỗi flavor chỉ dựng mã Kotlin của mình (`src/<flavor>/kotlin`).
- Hai khoá khác nhau theo `DISTRIBUTION_TRUST` 1.3 điểm 3 ⇒ bản Play và bản APK **không cập nhật chéo** được; trang Tải về + ghi chú phát hành
  ghi rõ. App chỉ cập nhật trong kênh của mình (kênh biết lúc dựng, không đoán lúc chạy).

**Vì sao không tách APK theo từng ABI bằng `--split-per-abi`**: Flutter cộng `1000 × mã ABI` vào `versionCode` từng tệp ⇒ máy đã cài bản
universal không "cập nhật" sang bản arm64 cùng phiên bản và ngược lại thành hạ cấp. Dựng riêng hai lần (`--target-platform android-arm64` và
mặc định) với **cùng** `versionCode` ⇒ chuyển qua lại hợp lệ. `x86_64`/`armeabi-v7a` không có tệp riêng (khuôn `arch` của `VERSIONING` 2.2 không
có `arm`; máy 32-bit và giả lập dùng bản universal).

### 2.2. `versionCode`

`versionCode = YY·10⁶ + M·10⁴ + DD·10² + NN` (`26.12.0401` ⇒ `26120401`, `27.1.0101` ⇒ `27010101`) - khớp ví dụ của `VERSIONING` 2.2
(`26111704`) và **luôn tăng** qua năm. Chữ `YYMDDNN` của bảng (tháng một chữ số) đọc theo nghĩa đen cho `27.1.0101` ra `2710101` < `26120401`
⇒ hạ cấp; đã gửi phiếu `KN-0034` cho bộ quy ước. Bản thử `-beta.N`/`-rc.N` dùng chung `versionCode` với bản chính cùng ngày ⇒ bản thử KHÔNG
tự cập nhật lên bản chính cùng số (Rust `NotNewer`, Kotlin `not_newer`) - cài tay hoặc chờ bản kế. `pubspec.yaml` giữ `version: <V>+<versionCode>`; `release.yml` kiểm số sau `+` bằng công thức.

### 2.3. Cập nhật một chạm kênh `github`

Lõi Rust thêm `Target::AndroidArm64` / `Target::AndroidUniversal` vào `integrity/update.rs` - cùng mọi bước kiểm của ADR-0011 mục 2.3 (URL dựng từ
hằng số + `latest` đã kiểm, mô tả `tsutmylink_<V>_update-android-<arch>.json` + `.sig` đúng khoá updater ghim, `version == latest > bản đang
chạy`, `asset` đúng khuôn, `size`, SHA-256). Cùng khoá updater `tmylink-updater-2026` (khoá theo sản phẩm, không theo nền tảng).

1. App chọn `arch`: `Build.SUPPORTED_ABIS` có `arm64-v8a` **và** thư viện gốc của bản đang chạy là arm64 ⇒ `arm64`; còn lại `universal`.
2. Tải vào `<cacheDir>/update/` (thư mục riêng của app, không cần `FileProvider`, không quyền bộ nhớ).
3. Trước khi cài: lõi Rust kiểm lại tên + cỡ + SHA-256 (`update_checked_path`); Kotlin so chứng thư ký của tệp APK với chứng thư của app đang chạy (khác ⇒ dừng,
   mã `update.mismatch`; Android cũng tự từ chối, kiểm trước để báo lỗi rõ và không mở hộp thoại hệ điều hành vô ích).
4. `PackageInstaller.createSession(MODE_FULL_INSTALL)` + `setAppPackageName`, Android 12+ `setRequireUserAction(USER_ACTION_NOT_REQUIRED)`
   (chỉ có tác dụng khi chính app là trình cài đã ghi nhận - lần đầu cài từ trình duyệt thì hệ điều hành vẫn hỏi), Android 14+
   `setPackageSource(PACKAGE_SOURCE_DOWNLOADED_FILE)`; ghi luồng, `commit` với `PendingIntent` tới activity trung chuyển không xuất (`InstallResultActivity`,
   `exported=false`; bản <= 26.12.1201 dùng receiver). Android 14+ bên tạo `PendingIntent` phải cho phép mở activity (`ActivityOptions`,
   LO-0041), nếu không màn xác nhận bị chặn im lặng.
   `STATUS_PENDING_USER_ACTION` ⇒ mở màn xác nhận của hệ điều hành (giới hạn nền tảng - bảng 2.7).
5. Chưa cho phép "cài ứng dụng không rõ nguồn gốc" ⇒ app mở đúng màn cài đặt của hệ điều hành
   (`ACTION_MANAGE_UNKNOWN_APP_SOURCES`), quay lại thì cài tiếp.
6. Hệ điều hành dừng app khi thay gói; trước bước 4 app lưu `resume_route` (như Windows), lần mở sau về đúng màn hình và dọn tệp tạm.
   Mở lại (sửa 15/12/2026, HD-0214 + LO-0041): `InstallResultActivity` nhận `STATUS_SUCCESS` ⇒ mở `MainActivity`; Android 15+ chặn lượt mở
   này (`BAL_BLOCK`, giới hạn nền tảng) ⇒ receiver `MY_PACKAGE_REPLACED` hiện thông báo "Đã cập nhật - chạm để mở lại", gỡ khi app mở. Cả hai
   chỉ chạy khi chính app là bên cài, trong 5 phút, đúng một lần (`UpdateRules.shouldRelaunch`).
   Người dùng chưa cho phép thông báo (Android 13+; app chỉ hỏi khi bật nhắc việc) ⇒ không có thông báo, phải tự mở app; câu ở bước cài nói rõ.
   `commit` chỉ gọi khi app đang ở trước mặt (app ở nền ⇒ chờ quay lại, vì màn xác nhận sẽ bị chặn); phiên không có kết quả sau 60 giây app
   ở trước mặt (3 phút khi hệ điều hành đã hỏi xác nhận, vì có thể đang cài thật) ⇒ bỏ phiên, về modal để bấm lại.
7. Lỗi/huỷ ⇒ một câu + **Thử lại** + **Tải thủ công** (trang Release); bản đang chạy không bị đụng.

### 2.4. Cập nhật một chạm kênh `play`

Nút **Cập nhật ngay** ⇒ `AppUpdateManager.appUpdateInfo` ⇒ có bản và cho phép `IMMEDIATE` ⇒ `startUpdateFlowForResult` (màn của Google).
Play chưa có bản (bản kê đi trước Play vài giờ) ⇒ "đang chờ cửa hàng" thay vì lỗi; lỗi khác ⇒ mở trang sản phẩm trên Play. Bản kê có chữ ký vẫn
là nguồn quyết định **khi nào** khoá app (`APP_INTEGRITY` 2.2) cho cả hai kênh.

### 2.5. Gia cố bản dựng (`APP_INTEGRITY` 5.2)

`isMinifyEnabled = true`, `isShrinkResources = true`, R8 mặc định (không bật full mode: OPEN, không làm rối). Quy tắc ProGuard tối thiểu cho
lớp JNI của `flutter_rust_bridge`/cargokit; test = bản release dựng được + chạy `flutter test integration` ⏰ P12 trên máy thật, CI kiểm APK
release có `libtmylink_ffi.so` và mở được bằng `apkanalyzer`. `--split-debug-info` vào thư mục ngoài repo của runner, không công khai.
Không Play Integrity, không chứng thực gửi máy chủ (ADR-0008 bộ quy ước 2.2/2.5).

### 2.6. Ký trong CI - mã dựng không bao giờ thấy khoá

Gradle, plugin Flutter, cargokit và mã dựng của gói pub là mã bên thứ ba ⇒ job `android` của `release.yml` dựng **không có bí mật nào**:
bản release ký khoá debug (Gradle không có cấu hình ký phát hành), tải lên artifact `android-chua-ky` (tên không khớp `build-*` nên job
`publish` không thể gom nhầm). Job `ky-cap-nhat` (Environment `release`: chỉ thẻ `v*`, có người duyệt, đã giữ khoá updater) chỉ chạy công cụ
của Android SDK/JDK có sẵn trên runner:

1. Giải mã kho khoá vào `$RUNNER_TEMP` (`umask 077`), xoá ở bước `always()`; mật khẩu chỉ qua biến môi trường (`--ks-pass env:`).
2. `apksigner sign` (v2 + v3, tắt v1 - minSdk 26) cho hai APK; `apksigner verify --print-certs` ⇒ đúng **một** người ký và SHA-256 chứng thư
   bằng `data/android/apk-signing-cert.sha256` (ghim trong repo, như `data/updater/jwks.json`). Đã ghim mà thiếu secret hoặc lệch ⇒ dừng.
   **Chưa ghim** (chủ dự án chưa tạo khoá) ⇒ cảnh báo, bỏ Android ở bản đó (không APK, không mô tả gói Android, ghi chú phát hành bỏ đoạn
   Android) - bản Windows không bị chặn bởi việc của nền tảng khác.
3. AAB: `jarsigner` bằng khoá upload, đối chiếu `data/android/upload-signing-cert.sha256`; chưa có khoá upload ⇒ `::notice::` bỏ AAB, không chặn.
4. Ký mô tả gói (`mo_ta_goi.py --dich windows-x64,android-arm64,android-universal`) trên APK **đã ký** - SHA-256 trong mô tả là của tệp
   người dùng tải.

Bí mật: `TMYLINK_APK_STORE` (base64 PKCS12), `TMYLINK_APK_STORE_PASSWORD`, `TMYLINK_APK_KEY_ALIAS`; khoá upload `TMYLINK_PLAY_UPLOAD_*`.
`versionCode` của `pubspec.yaml` kiểm ở job `version` theo mục 2.2.

## 3. Hệ quả

- Tốt: một lõi kiểm gói chung cho Windows + Android; bản GitHub không có mã Google; bản Play không có quyền nhạy cảm.
- Phải làm: chủ dự án tạo keystore APK (mục 6) + sao lưu mã hoá ngoài máy (`SECURITY_BASELINE` bảng 12.2: khoá ký phát hành `MUST` có ≥ 1 bản
  sao lưu); đăng ký package name + chứng thư APK ở Android Developer Console (`DISTRIBUTION_TRUST` 1.3 điểm 2, cùng Phase Play).
- Rủi ro còn lại: lộ keystore APK + chiếm Release ⇒ phát tán bản giả cho người cài mới; người đã cài còn được khoá updater chặn (cần lộ cả hai).
  Mất keystore ⇒ người dùng phải gỡ cài lại (mất dữ liệu nếu không sao lưu `.tsubak`) - lý do bắt buộc sao lưu.

## 4. Kiểm thử

- Rust (`integrity/update.rs`): mọi ca (a)-(f) của 2.7 chạy cho cả `WindowsX64` và hai đích Android (tên tệp, `platform`/`arch` lệch ⇒ dừng).
- Dart (`update_install_test.dart`): route `apk` đi tải ⇒ cài; route `play` gọi thẳng cầu Play; chưa có quyền cài ⇒ màn giải thích.
- Kotlin: hàm thuần chọn `arch` + so chứng thư có test JVM (`src/test`, `./gradlew testGithubDebugUnitTest`).
- CI (`flutter.yml`): APK release `--flavor github` (R8, khoá debug) có `libtmylink_ffi.so` + quyền `REQUEST_INSTALL_PACKAGES`, AAB
  `--flavor play` dựng được, `./gradlew :app:testGithubDebugUnitTest`; `release.yml` kiểm chứng thư ghim sau khi ký.
- Tay (P12, máy thật qua `adb`): cài bản N từ GitHub, phát hành N+1, bấm **Cập nhật ngay** ⇒ một xác nhận hệ điều hành, mở lại đúng màn hình.

## 5. Phương án đã loại

- **Một APK universal duy nhất**: đơn giản nhưng ~3 lần dung lượng thư viện Rust cho 95% máy arm64.
- **Cùng một khoá cho APK và Play (tải khoá ký app lên Play)**: cập nhật chéo được, nhưng trái `DISTRIBUTION_TRUST` 1.3 điểm 3 và giao khoá APK cho Google.
- **Gọi `ACTION_VIEW` mở tệp APK bằng trình cài của hệ thống**: cần `FileProvider` + hộp thoại trình cài đầy đủ; `PackageInstaller` cho phép
  cập nhật không hỏi khi app là trình cài đã ghi nhận.

## 6. Keystore APK (👤 chủ dự án)

`./scripts/tao-keystore-android.sh` (một lần, khuôn của `tao-khoa-updater.sh`): `keytool` sinh PKCS12 RSA 4096 hạn 30 năm trong `/dev/shm`, mật khẩu
ngẫu nhiên (keytool đọc qua `:env`); bản sao lưu `age -p` BẮT BUỘC khi chủ dự án tự chạy (kho khoá + mật khẩu, tệp `.age` ngoài repo);
đẩy base64 kho khoá + mật khẩu + alias vào Environment `release` qua stdin; ghi SHA-256 chứng thư vào `data/android/<loại>-signing-cert.sha256`;
xoá bản rõ. `apk` trước bản Android đầu tiên; `upload` ở Phase `⏰ Play Console`.
Agent KHÔNG tạo, đọc hay xoay khoá này (khoá ký phát hành, `SECURITY_BASELINE` 12.3 ý 4) trừ khi chủ dự án ủy quyền rõ (`--uy-quyen`).
