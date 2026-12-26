import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_vi.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale) : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate = _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegates.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates = <LocalizationsDelegate<dynamic>>[
    delegate,
    ...GlobalMaterialLocalizations.delegates,
  ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('vi')];

  /// No description provided for @appTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tmy LINK'**
  String get appTitle;

  /// No description provided for @navDirectory.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ'**
  String get navDirectory;

  /// No description provided for @navSettings.
  ///
  /// In vi, this message translates to:
  /// **'Cài đặt'**
  String get navSettings;

  /// No description provided for @actionCancel.
  ///
  /// In vi, this message translates to:
  /// **'Huỷ'**
  String get actionCancel;

  /// No description provided for @actionDelete.
  ///
  /// In vi, this message translates to:
  /// **'Xoá'**
  String get actionDelete;

  /// No description provided for @actionRetry.
  ///
  /// In vi, this message translates to:
  /// **'Thử lại'**
  String get actionRetry;

  /// No description provided for @actionSave.
  ///
  /// In vi, this message translates to:
  /// **'Lưu'**
  String get actionSave;

  /// No description provided for @startupOpening.
  ///
  /// In vi, this message translates to:
  /// **'Đang mở dữ liệu…'**
  String get startupOpening;

  /// No description provided for @startupErrorTitle.
  ///
  /// In vi, this message translates to:
  /// **'Không mở được dữ liệu'**
  String get startupErrorTitle;

  /// No description provided for @startupKeyMissing.
  ///
  /// In vi, this message translates to:
  /// **'Khoá mã hoá dữ liệu trên máy này không còn (thường do cài lại hệ điều hành hoặc chép dữ liệu từ máy khác). Dữ liệu cũ không đọc được. Bạn có thể tạo kho mới rồi nhập lại gói cấu hình của đơn vị.'**
  String get startupKeyMissing;

  /// No description provided for @startupResetTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tạo kho dữ liệu mới?'**
  String get startupResetTitle;

  /// No description provided for @startupResetConfirm.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu cũ trên máy này sẽ bị xoá vĩnh viễn. Không hoàn tác được.'**
  String get startupResetConfirm;

  /// No description provided for @startupResetAction.
  ///
  /// In vi, this message translates to:
  /// **'Tạo kho mới'**
  String get startupResetAction;

  /// No description provided for @directoryTitle.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ hệ thống'**
  String get directoryTitle;

  /// No description provided for @directoryPinned.
  ///
  /// In vi, this message translates to:
  /// **'Đã ghim'**
  String get directoryPinned;

  /// No description provided for @directoryUngrouped.
  ///
  /// In vi, this message translates to:
  /// **'Khác'**
  String get directoryUngrouped;

  /// No description provided for @directorySso.
  ///
  /// In vi, this message translates to:
  /// **'SSO'**
  String get directorySso;

  /// No description provided for @directoryLoadError.
  ///
  /// In vi, this message translates to:
  /// **'Không tải được danh bạ'**
  String get directoryLoadError;

  /// No description provided for @directoryEmptyTitle.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ đang trống'**
  String get directoryEmptyTitle;

  /// No description provided for @directoryEmptyBody.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ hệ thống do Tmy LINK phát hành chưa tải được trên máy này. Kết nối mạng rồi bấm Kiểm tra lại; sau khi có, danh bạ vẫn mở được khi không có mạng. Máy không nối mạng: nhập gói ở Cài đặt, mục Nâng cao.'**
  String get directoryEmptyBody;

  /// No description provided for @directoryEmptyNoSource.
  ///
  /// In vi, this message translates to:
  /// **'Bản này chưa nhận danh bạ qua mạng. Nhập gói cấu hình của đơn vị ở Cài đặt, mục Nâng cao.'**
  String get directoryEmptyNoSource;

  /// No description provided for @directoryIssued.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ hệ thống phát hành ngày {date}.'**
  String directoryIssued(String date);

  /// No description provided for @directoryNeverChecked.
  ///
  /// In vi, this message translates to:
  /// **'Máy này chưa kiểm được danh bạ mới lần nào. Địa chỉ có thể đã đổi, hãy kết nối mạng rồi kiểm tra lại.'**
  String get directoryNeverChecked;

  /// No description provided for @directoryStale.
  ///
  /// In vi, this message translates to:
  /// **'Đã {days} ngày máy này chưa kiểm được danh bạ mới. Địa chỉ có thể đã đổi, hãy kết nối mạng rồi kiểm tra lại.'**
  String directoryStale(int days);

  /// No description provided for @directoryCheckUnchanged.
  ///
  /// In vi, this message translates to:
  /// **'Đã kiểm tra, chưa có danh bạ mới.'**
  String get directoryCheckUnchanged;

  /// No description provided for @errorDirectoryUnreachable.
  ///
  /// In vi, this message translates to:
  /// **'Không kết nối được máy chủ danh bạ. Kiểm tra mạng rồi thử lại.'**
  String get errorDirectoryUnreachable;

  /// No description provided for @errorDirectoryRejected.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ tải về không đạt kiểm tra an toàn nên không dùng. Thử lại sau.'**
  String get errorDirectoryRejected;

  /// No description provided for @directoryEmptyCheck.
  ///
  /// In vi, this message translates to:
  /// **'Kiểm tra lại'**
  String get directoryEmptyCheck;

  /// No description provided for @directoryOpenSemantics.
  ///
  /// In vi, this message translates to:
  /// **'Mở {name} trong trình duyệt'**
  String directoryOpenSemantics(String name);

  /// No description provided for @directoryPin.
  ///
  /// In vi, this message translates to:
  /// **'Ghim {name}'**
  String directoryPin(String name);

  /// No description provided for @directoryUnpin.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ ghim {name}'**
  String directoryUnpin(String name);

  /// No description provided for @movedTitle.
  ///
  /// In vi, this message translates to:
  /// **'Liên kết đã đổi tên miền'**
  String get movedTitle;

  /// No description provided for @movedBody.
  ///
  /// In vi, this message translates to:
  /// **'{name} trước đây mở {old}, nay mở {host}. Bản danh bạ mới đã đổi địa chỉ này. Chỉ tiếp tục khi bạn nhận ra tên miền mới; chưa chắc thì hỏi người phụ trách.'**
  String movedBody(String name, String old, String host);

  /// No description provided for @movedOpen.
  ///
  /// In vi, this message translates to:
  /// **'Dùng tên miền mới'**
  String get movedOpen;

  /// No description provided for @movedBadge.
  ///
  /// In vi, this message translates to:
  /// **'Tên miền mới: {host}'**
  String movedBadge(String host);

  /// No description provided for @movedSemantics.
  ///
  /// In vi, this message translates to:
  /// **'Mở {name}, liên kết đã đổi sang tên miền {host}'**
  String movedSemantics(String name, String host);

  /// No description provided for @movedStale.
  ///
  /// In vi, this message translates to:
  /// **'Danh bạ vừa được cập nhật. Xem lại địa chỉ rồi thử lại.'**
  String get movedStale;

  /// No description provided for @unitSection.
  ///
  /// In vi, this message translates to:
  /// **'Đơn vị'**
  String get unitSection;

  /// No description provided for @unitNameTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tên đơn vị'**
  String get unitNameTitle;

  /// No description provided for @unitNameEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Chưa đặt tên đơn vị'**
  String get unitNameEmpty;

  /// No description provided for @unitNameHelp.
  ///
  /// In vi, this message translates to:
  /// **'In ở đầu bảng theo dõi, đôn đốc khi xuất Excel'**
  String get unitNameHelp;

  /// No description provided for @unitNameHint.
  ///
  /// In vi, this message translates to:
  /// **'Ví dụ: UBND phường Mẫu'**
  String get unitNameHint;

  /// No description provided for @paletteHint.
  ///
  /// In vi, this message translates to:
  /// **'Tìm hệ thống (gõ có hoặc không dấu)'**
  String get paletteHint;

  /// No description provided for @paletteShortcut.
  ///
  /// In vi, this message translates to:
  /// **'Ctrl+K'**
  String get paletteShortcut;

  /// No description provided for @paletteNoResult.
  ///
  /// In vi, this message translates to:
  /// **'Không có hệ thống nào khớp.'**
  String get paletteNoResult;

  /// No description provided for @paletteResultCount.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =1{1 kết quả} other{{count} kết quả}}'**
  String paletteResultCount(int count);

  /// No description provided for @paletteKeys.
  ///
  /// In vi, this message translates to:
  /// **'↑ ↓ chọn · Enter mở · Esc đóng'**
  String get paletteKeys;

  /// No description provided for @packImport.
  ///
  /// In vi, this message translates to:
  /// **'Nhập gói cấu hình'**
  String get packImport;

  /// No description provided for @packFileType.
  ///
  /// In vi, this message translates to:
  /// **'Gói cấu hình Tmy LINK'**
  String get packFileType;

  /// No description provided for @packUnchanged.
  ///
  /// In vi, this message translates to:
  /// **'Gói của {publisher} (bản {serial}) đã được cài, không có gì mới.'**
  String packUnchanged(String publisher, int serial);

  /// No description provided for @packInstalled.
  ///
  /// In vi, this message translates to:
  /// **'Đã cài gói: {created} mục mới, {updated} cập nhật, {removed} gỡ bỏ.'**
  String packInstalled(int created, int updated, int removed);

  /// No description provided for @packPreviewTitleFirst.
  ///
  /// In vi, this message translates to:
  /// **'Cài gói cấu hình mới'**
  String get packPreviewTitleFirst;

  /// No description provided for @packPreviewTitleUpdate.
  ///
  /// In vi, this message translates to:
  /// **'Cập nhật gói cấu hình'**
  String get packPreviewTitleUpdate;

  /// No description provided for @packPublisher.
  ///
  /// In vi, this message translates to:
  /// **'Đơn vị phát hành'**
  String get packPublisher;

  /// No description provided for @packUnit.
  ///
  /// In vi, this message translates to:
  /// **'Đơn vị'**
  String get packUnit;

  /// No description provided for @packSerial.
  ///
  /// In vi, this message translates to:
  /// **'Bản số'**
  String get packSerial;

  /// No description provided for @packSerialUpdate.
  ///
  /// In vi, this message translates to:
  /// **'{from} → {to}'**
  String packSerialUpdate(int from, int to);

  /// No description provided for @packValidity.
  ///
  /// In vi, this message translates to:
  /// **'Hiệu lực'**
  String get packValidity;

  /// No description provided for @packValidityRange.
  ///
  /// In vi, this message translates to:
  /// **'{from} đến {to}'**
  String packValidityRange(String from, String to);

  /// No description provided for @packContents.
  ///
  /// In vi, this message translates to:
  /// **'Nội dung'**
  String get packContents;

  /// No description provided for @packContentsCount.
  ///
  /// In vi, this message translates to:
  /// **'{groups} nhóm, {systems} hệ thống'**
  String packContentsCount(int groups, int systems);

  /// No description provided for @packSystemsHeading.
  ///
  /// In vi, this message translates to:
  /// **'Hệ thống trong gói'**
  String get packSystemsHeading;

  /// No description provided for @packFirstNotice.
  ///
  /// In vi, this message translates to:
  /// **'Chữ ký của gói đã hợp lệ, nhưng đây là lần đầu máy này gặp khoá ký của đơn vị. Hãy đối chiếu vân tay dưới đây với vân tay in trên văn bản chính thức của đơn vị (công văn, thông báo) rồi gõ lại để xác nhận. Từ nay máy chỉ nhận bản cập nhật ký bằng khoá này.'**
  String get packFirstNotice;

  /// No description provided for @packUpdateNotice.
  ///
  /// In vi, this message translates to:
  /// **'Bản cập nhật được ký bằng khoá đơn vị đã tin trên máy này. Các mục bạn đã ghim được giữ nguyên.'**
  String get packUpdateNotice;

  /// No description provided for @packFingerprintLabel.
  ///
  /// In vi, this message translates to:
  /// **'Vân tay khoá ký'**
  String get packFingerprintLabel;

  /// No description provided for @packFingerprintTyped.
  ///
  /// In vi, this message translates to:
  /// **'Vân tay in trên văn bản của đơn vị'**
  String get packFingerprintTyped;

  /// No description provided for @packFingerprintHelp.
  ///
  /// In vi, this message translates to:
  /// **'Gõ đủ 32 ký tự; dấu gạch, khoảng trắng và chữ hoa/thường không quan trọng.'**
  String get packFingerprintHelp;

  /// No description provided for @packFingerprintMismatch.
  ///
  /// In vi, this message translates to:
  /// **'Chưa khớp vân tay của gói. Nếu bạn đã gõ đúng theo văn bản, KHÔNG cài gói này và báo đơn vị.'**
  String get packFingerprintMismatch;

  /// No description provided for @packInstall.
  ///
  /// In vi, this message translates to:
  /// **'Tin và cài'**
  String get packInstall;

  /// No description provided for @packUpdate.
  ///
  /// In vi, this message translates to:
  /// **'Cập nhật'**
  String get packUpdate;

  /// No description provided for @packNone.
  ///
  /// In vi, this message translates to:
  /// **'Chưa cài gói nào.'**
  String get packNone;

  /// No description provided for @packExpires.
  ///
  /// In vi, this message translates to:
  /// **'hết hạn {date}'**
  String packExpires(String date);

  /// No description provided for @packRemove.
  ///
  /// In vi, this message translates to:
  /// **'Gỡ gói'**
  String get packRemove;

  /// No description provided for @packRemoveTitle.
  ///
  /// In vi, this message translates to:
  /// **'Gỡ gói cấu hình?'**
  String get packRemoveTitle;

  /// No description provided for @packRemoveBody.
  ///
  /// In vi, this message translates to:
  /// **'Mọi hệ thống do gói của {publisher} quản lý sẽ bị xoá khỏi danh bạ trên máy này và máy sẽ thôi tin khoá ký của gói.'**
  String packRemoveBody(String publisher);

  /// No description provided for @packRemoveTooltip.
  ///
  /// In vi, this message translates to:
  /// **'Gỡ gói của {publisher}'**
  String packRemoveTooltip(String publisher);

  /// No description provided for @settingsTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cài đặt'**
  String get settingsTitle;

  /// No description provided for @settingsAppearance.
  ///
  /// In vi, this message translates to:
  /// **'Giao diện'**
  String get settingsAppearance;

  /// No description provided for @settingsTheme.
  ///
  /// In vi, this message translates to:
  /// **'Chế độ màu'**
  String get settingsTheme;

  /// No description provided for @themeSystem.
  ///
  /// In vi, this message translates to:
  /// **'Hệ thống'**
  String get themeSystem;

  /// No description provided for @themeLight.
  ///
  /// In vi, this message translates to:
  /// **'Sáng'**
  String get themeLight;

  /// No description provided for @themeDark.
  ///
  /// In vi, this message translates to:
  /// **'Tối'**
  String get themeDark;

  /// No description provided for @settingsSecurity.
  ///
  /// In vi, this message translates to:
  /// **'Bảo mật'**
  String get settingsSecurity;

  /// No description provided for @settingsPacks.
  ///
  /// In vi, this message translates to:
  /// **'Nâng cao: gói cấu hình đơn vị'**
  String get settingsPacks;

  /// No description provided for @settingsAbout.
  ///
  /// In vi, this message translates to:
  /// **'Giới thiệu'**
  String get settingsAbout;

  /// No description provided for @aboutVersion.
  ///
  /// In vi, this message translates to:
  /// **'Lõi Tmy LINK phiên bản {version}'**
  String aboutVersion(String version);

  /// No description provided for @aboutPrivacy.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu chỉ nằm trên thiết bị của bạn và được mã hoá. App không lưu mật khẩu của các hệ thống; bạn đăng nhập trực tiếp trên trình duyệt như bình thường.'**
  String get aboutPrivacy;

  /// No description provided for @lockTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tmy LINK đang khoá'**
  String get lockTitle;

  /// No description provided for @lockEnterPin.
  ///
  /// In vi, this message translates to:
  /// **'Nhập PIN'**
  String get lockEnterPin;

  /// No description provided for @lockUnlock.
  ///
  /// In vi, this message translates to:
  /// **'Mở khoá'**
  String get lockUnlock;

  /// No description provided for @lockUseBiometric.
  ///
  /// In vi, this message translates to:
  /// **'Dùng sinh trắc học / Windows Hello'**
  String get lockUseBiometric;

  /// No description provided for @lockBiometricReason.
  ///
  /// In vi, this message translates to:
  /// **'Mở khoá Tmy LINK'**
  String get lockBiometricReason;

  /// No description provided for @lockBiometricTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cần xác thực'**
  String get lockBiometricTitle;

  /// No description provided for @lockBiometricHint.
  ///
  /// In vi, this message translates to:
  /// **'Xác minh danh tính'**
  String get lockBiometricHint;

  /// No description provided for @lockBiometricCancel.
  ///
  /// In vi, this message translates to:
  /// **'Dùng mã PIN'**
  String get lockBiometricCancel;

  /// No description provided for @lockWrongPin.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =1{PIN sai (1 lần)} other{PIN sai ({count} lần)}}'**
  String lockWrongPin(int count);

  /// No description provided for @lockWait.
  ///
  /// In vi, this message translates to:
  /// **'Thử lại sau {seconds} giây'**
  String lockWait(int seconds);

  /// No description provided for @lockSetting.
  ///
  /// In vi, this message translates to:
  /// **'Khoá app bằng PIN'**
  String get lockSetting;

  /// No description provided for @lockSettingHelp.
  ///
  /// In vi, this message translates to:
  /// **'Hỏi PIN khi mở app và khi quay lại sau 1 phút.'**
  String get lockSettingHelp;

  /// No description provided for @lockBiometric.
  ///
  /// In vi, this message translates to:
  /// **'Mở khoá bằng sinh trắc học / Windows Hello'**
  String get lockBiometric;

  /// No description provided for @lockChangePin.
  ///
  /// In vi, this message translates to:
  /// **'Đổi PIN'**
  String get lockChangePin;

  /// No description provided for @lockNow.
  ///
  /// In vi, this message translates to:
  /// **'Khoá ngay'**
  String get lockNow;

  /// No description provided for @lockEnabledInfo.
  ///
  /// In vi, this message translates to:
  /// **'Đã bật khoá app.'**
  String get lockEnabledInfo;

  /// No description provided for @lockDisableTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tắt khoá app?'**
  String get lockDisableTitle;

  /// No description provided for @lockDisableBody.
  ///
  /// In vi, this message translates to:
  /// **'Ai cầm máy đang mở cũng xem được danh bạ của bạn.'**
  String get lockDisableBody;

  /// No description provided for @lockDisable.
  ///
  /// In vi, this message translates to:
  /// **'Tắt khoá'**
  String get lockDisable;

  /// No description provided for @pinSetTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đặt PIN'**
  String get pinSetTitle;

  /// No description provided for @pinSetBody.
  ///
  /// In vi, this message translates to:
  /// **'PIN gồm 4-12 chữ số, chỉ dùng để mở app trên máy này.'**
  String get pinSetBody;

  /// No description provided for @pinNew.
  ///
  /// In vi, this message translates to:
  /// **'PIN mới'**
  String get pinNew;

  /// No description provided for @pinConfirm.
  ///
  /// In vi, this message translates to:
  /// **'Nhập lại PIN'**
  String get pinConfirm;

  /// No description provided for @pinRule.
  ///
  /// In vi, this message translates to:
  /// **'PIN phải gồm 4-12 chữ số.'**
  String get pinRule;

  /// No description provided for @pinMismatch.
  ///
  /// In vi, this message translates to:
  /// **'Hai lần nhập không khớp.'**
  String get pinMismatch;

  /// No description provided for @errorDbKey.
  ///
  /// In vi, this message translates to:
  /// **'Khoá mã hoá dữ liệu không đúng hoặc không lấy được.'**
  String get errorDbKey;

  /// No description provided for @errorDbTooNew.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu được tạo bởi phiên bản app mới hơn. Hãy cập nhật app.'**
  String get errorDbTooNew;

  /// No description provided for @errorStorage.
  ///
  /// In vi, this message translates to:
  /// **'Lỗi lưu trữ trên thiết bị.'**
  String get errorStorage;

  /// No description provided for @errorNotFound.
  ///
  /// In vi, this message translates to:
  /// **'Không tìm thấy mục này (có thể đã bị xoá).'**
  String get errorNotFound;

  /// No description provided for @errorInvalidInput.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu không hợp lệ.'**
  String get errorInvalidInput;

  /// No description provided for @errorPackTooLarge.
  ///
  /// In vi, this message translates to:
  /// **'Tệp quá lớn để là gói cấu hình (tối đa 1 MiB).'**
  String get errorPackTooLarge;

  /// No description provided for @errorPackMalformed.
  ///
  /// In vi, this message translates to:
  /// **'Tệp không phải gói cấu hình hợp lệ.'**
  String get errorPackMalformed;

  /// No description provided for @errorPackUnsupported.
  ///
  /// In vi, this message translates to:
  /// **'Gói dùng định dạng mới hơn bản app này. Hãy cập nhật app.'**
  String get errorPackUnsupported;

  /// No description provided for @errorPackBadSignature.
  ///
  /// In vi, this message translates to:
  /// **'Chữ ký của gói không hợp lệ: gói đã bị sửa hoặc giả mạo. Không dùng tệp này.'**
  String get errorPackBadSignature;

  /// No description provided for @errorPackUntrustedKey.
  ///
  /// In vi, this message translates to:
  /// **'Gói được ký bằng khoá khác với khoá đơn vị đã tin trên máy này. Hãy hỏi lại đơn vị phát hành.'**
  String get errorPackUntrustedKey;

  /// No description provided for @errorPackFingerprint.
  ///
  /// In vi, this message translates to:
  /// **'Vân tay không khớp - gói chưa được cài.'**
  String get errorPackFingerprint;

  /// No description provided for @errorPackRollback.
  ///
  /// In vi, this message translates to:
  /// **'Gói cũ hơn bản đang cài - không thể quay về bản cũ.'**
  String get errorPackRollback;

  /// No description provided for @errorPackEquivocation.
  ///
  /// In vi, this message translates to:
  /// **'Cùng số bản nhưng nội dung khác bản đang cài - gói đáng ngờ, hãy báo đơn vị phát hành.'**
  String get errorPackEquivocation;

  /// No description provided for @errorPackExpired.
  ///
  /// In vi, this message translates to:
  /// **'Gói đã hết hạn. Xin đơn vị bản mới.'**
  String get errorPackExpired;

  /// No description provided for @errorPackNotYetValid.
  ///
  /// In vi, this message translates to:
  /// **'Gói chưa đến ngày hiệu lực - kiểm tra ngày giờ của máy.'**
  String get errorPackNotYetValid;

  /// No description provided for @errorPackNotInstalled.
  ///
  /// In vi, this message translates to:
  /// **'Gói này chưa được cài.'**
  String get errorPackNotInstalled;

  /// No description provided for @errorOpenFailed.
  ///
  /// In vi, this message translates to:
  /// **'Không mở được trình duyệt cho địa chỉ này.'**
  String get errorOpenFailed;

  /// No description provided for @errorFileUnreadable.
  ///
  /// In vi, this message translates to:
  /// **'Không đọc được tệp đã chọn.'**
  String get errorFileUnreadable;

  /// No description provided for @errorUnknown.
  ///
  /// In vi, this message translates to:
  /// **'Đã có lỗi. Hãy thử lại.'**
  String get errorUnknown;

  /// No description provided for @actionContinue.
  ///
  /// In vi, this message translates to:
  /// **'Tiếp tục'**
  String get actionContinue;

  /// No description provided for @pinCurrentTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xác nhận PIN hiện tại'**
  String get pinCurrentTitle;

  /// No description provided for @pinCurrent.
  ///
  /// In vi, this message translates to:
  /// **'PIN hiện tại'**
  String get pinCurrent;

  /// No description provided for @navDocuments.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản'**
  String get navDocuments;

  /// No description provided for @docsTitle.
  ///
  /// In vi, this message translates to:
  /// **'Sổ văn bản'**
  String get docsTitle;

  /// No description provided for @docsTabIncoming.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản đến'**
  String get docsTabIncoming;

  /// No description provided for @docsTabOutgoing.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản đi'**
  String get docsTabOutgoing;

  /// No description provided for @docsAdd.
  ///
  /// In vi, this message translates to:
  /// **'Thêm văn bản'**
  String get docsAdd;

  /// No description provided for @docsEdit.
  ///
  /// In vi, this message translates to:
  /// **'Sửa văn bản'**
  String get docsEdit;

  /// No description provided for @docsSearchHint.
  ///
  /// In vi, this message translates to:
  /// **'Tìm số, trích yếu, cơ quan, người xử lý'**
  String get docsSearchHint;

  /// No description provided for @docsFilterStatus.
  ///
  /// In vi, this message translates to:
  /// **'Trạng thái'**
  String get docsFilterStatus;

  /// No description provided for @docsFilterOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn'**
  String get docsFilterOverdue;

  /// No description provided for @docsFilterDueSoon.
  ///
  /// In vi, this message translates to:
  /// **'Sắp tới hạn'**
  String get docsFilterDueSoon;

  /// No description provided for @docsClearFilters.
  ///
  /// In vi, this message translates to:
  /// **'Xoá bộ lọc'**
  String get docsClearFilters;

  /// No description provided for @docsColumns.
  ///
  /// In vi, this message translates to:
  /// **'Chọn cột'**
  String get docsColumns;

  /// No description provided for @docsColNumber.
  ///
  /// In vi, this message translates to:
  /// **'Số, ký hiệu'**
  String get docsColNumber;

  /// No description provided for @docsColIssuedOn.
  ///
  /// In vi, this message translates to:
  /// **'Ngày ban hành'**
  String get docsColIssuedOn;

  /// No description provided for @docsColReceivedOn.
  ///
  /// In vi, this message translates to:
  /// **'Ngày nhận'**
  String get docsColReceivedOn;

  /// No description provided for @docsColIssuer.
  ///
  /// In vi, this message translates to:
  /// **'Cơ quan ban hành'**
  String get docsColIssuer;

  /// No description provided for @docsColRecipient.
  ///
  /// In vi, this message translates to:
  /// **'Nơi nhận'**
  String get docsColRecipient;

  /// No description provided for @docsColSummary.
  ///
  /// In vi, this message translates to:
  /// **'Trích yếu'**
  String get docsColSummary;

  /// No description provided for @docsColAssignee.
  ///
  /// In vi, this message translates to:
  /// **'Người xử lý'**
  String get docsColAssignee;

  /// No description provided for @docsColDepartment.
  ///
  /// In vi, this message translates to:
  /// **'Bộ phận'**
  String get docsColDepartment;

  /// No description provided for @docsColDueOn.
  ///
  /// In vi, this message translates to:
  /// **'Hạn xử lý'**
  String get docsColDueOn;

  /// No description provided for @docsColStatus.
  ///
  /// In vi, this message translates to:
  /// **'Trạng thái'**
  String get docsColStatus;

  /// No description provided for @docsColUrgency.
  ///
  /// In vi, this message translates to:
  /// **'Độ khẩn'**
  String get docsColUrgency;

  /// No description provided for @docsColDoneOn.
  ///
  /// In vi, this message translates to:
  /// **'Ngày xong'**
  String get docsColDoneOn;

  /// No description provided for @docsColLeader.
  ///
  /// In vi, this message translates to:
  /// **'Lãnh đạo chỉ đạo'**
  String get docsColLeader;

  /// No description provided for @docsColCoDepartments.
  ///
  /// In vi, this message translates to:
  /// **'Phòng / đơn vị phối hợp'**
  String get docsColCoDepartments;

  /// No description provided for @docsColExpectedOutput.
  ///
  /// In vi, this message translates to:
  /// **'Sản phẩm / văn bản kết quả'**
  String get docsColExpectedOutput;

  /// No description provided for @docsColRemark.
  ///
  /// In vi, this message translates to:
  /// **'Ghi chú'**
  String get docsColRemark;

  /// No description provided for @docsDirection.
  ///
  /// In vi, this message translates to:
  /// **'Loại văn bản'**
  String get docsDirection;

  /// No description provided for @statusNew.
  ///
  /// In vi, this message translates to:
  /// **'Mới'**
  String get statusNew;

  /// No description provided for @statusInProgress.
  ///
  /// In vi, this message translates to:
  /// **'Đang xử lý'**
  String get statusInProgress;

  /// No description provided for @statusDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã xong'**
  String get statusDone;

  /// No description provided for @statusCancelled.
  ///
  /// In vi, this message translates to:
  /// **'Đã huỷ'**
  String get statusCancelled;

  /// No description provided for @urgencyNormal.
  ///
  /// In vi, this message translates to:
  /// **'Thường'**
  String get urgencyNormal;

  /// No description provided for @urgencyUrgent.
  ///
  /// In vi, this message translates to:
  /// **'Khẩn'**
  String get urgencyUrgent;

  /// No description provided for @urgencyFlash.
  ///
  /// In vi, this message translates to:
  /// **'Hoả tốc'**
  String get urgencyFlash;

  /// No description provided for @dueOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn {days} ngày'**
  String dueOverdue(int days);

  /// No description provided for @dueToday.
  ///
  /// In vi, this message translates to:
  /// **'Hạn hôm nay'**
  String get dueToday;

  /// No description provided for @dueSoon.
  ///
  /// In vi, this message translates to:
  /// **'Còn {days} ngày'**
  String dueSoon(int days);

  /// No description provided for @docsEmptyTitle.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có văn bản nào'**
  String get docsEmptyTitle;

  /// No description provided for @docsEmptyBody.
  ///
  /// In vi, this message translates to:
  /// **'Thêm văn bản để theo dõi trạng thái và hạn xử lý.'**
  String get docsEmptyBody;

  /// No description provided for @docsNoMatch.
  ///
  /// In vi, this message translates to:
  /// **'Không có kết quả khớp bộ lọc'**
  String get docsNoMatch;

  /// No description provided for @docsLoadError.
  ///
  /// In vi, this message translates to:
  /// **'Không tải được dữ liệu'**
  String get docsLoadError;

  /// No description provided for @docsDeleteTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xoá văn bản?'**
  String get docsDeleteTitle;

  /// No description provided for @docsDeleteBody.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản \"{name}\" sẽ bị xoá khỏi sổ, kể cả trên các thiết bị đồng bộ.'**
  String docsDeleteBody(String name);

  /// No description provided for @docsSaved.
  ///
  /// In vi, this message translates to:
  /// **'Đã lưu văn bản.'**
  String get docsSaved;

  /// No description provided for @quickStatus.
  ///
  /// In vi, this message translates to:
  /// **'Đổi tình trạng'**
  String get quickStatus;

  /// No description provided for @quickStatusTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tình trạng xử lý'**
  String get quickStatusTitle;

  /// No description provided for @quickOutput.
  ///
  /// In vi, this message translates to:
  /// **'Ghi sản phẩm / văn bản kết quả'**
  String get quickOutput;

  /// No description provided for @quickOutputTitle.
  ///
  /// In vi, this message translates to:
  /// **'Sản phẩm / văn bản kết quả'**
  String get quickOutputTitle;

  /// No description provided for @quickExtend.
  ///
  /// In vi, this message translates to:
  /// **'Gia hạn'**
  String get quickExtend;

  /// No description provided for @quickExtendTitle.
  ///
  /// In vi, this message translates to:
  /// **'Chọn hạn xử lý mới'**
  String get quickExtendTitle;

  /// No description provided for @docsDeleted.
  ///
  /// In vi, this message translates to:
  /// **'Đã xoá văn bản.'**
  String get docsDeleted;

  /// No description provided for @docsSecretWarning.
  ///
  /// In vi, this message translates to:
  /// **'Không nhập, không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp đính kèm được mã hoá và chỉ lưu trên máy này.'**
  String get docsSecretWarning;

  /// No description provided for @docsNoNumber.
  ///
  /// In vi, this message translates to:
  /// **'(chưa có số)'**
  String get docsNoNumber;

  /// No description provided for @docsRowActions.
  ///
  /// In vi, this message translates to:
  /// **'Thao tác cho văn bản {name}'**
  String docsRowActions(String name);

  /// No description provided for @docsSortBy.
  ///
  /// In vi, this message translates to:
  /// **'Sắp xếp theo {column}'**
  String docsSortBy(String column);

  /// No description provided for @formRequired.
  ///
  /// In vi, this message translates to:
  /// **'Bắt buộc nhập'**
  String get formRequired;

  /// No description provided for @formTooLong.
  ///
  /// In vi, this message translates to:
  /// **'Tối đa {max} ký tự'**
  String formTooLong(int max);

  /// No description provided for @formDateInvalid.
  ///
  /// In vi, this message translates to:
  /// **'Ngày không hợp lệ (dd/mm/yyyy)'**
  String get formDateInvalid;

  /// No description provided for @formDateBeforeIssued.
  ///
  /// In vi, this message translates to:
  /// **'Không được trước ngày ban hành'**
  String get formDateBeforeIssued;

  /// No description provided for @formPickDate.
  ///
  /// In vi, this message translates to:
  /// **'Chọn ngày'**
  String get formPickDate;

  /// No description provided for @tablePageSizeLabel.
  ///
  /// In vi, this message translates to:
  /// **'Số bản ghi mỗi trang'**
  String get tablePageSizeLabel;

  /// No description provided for @tablePerPage.
  ///
  /// In vi, this message translates to:
  /// **'/ trang'**
  String get tablePerPage;

  /// No description provided for @tableRange.
  ///
  /// In vi, this message translates to:
  /// **'{from}-{to} / {total}'**
  String tableRange(String from, String to, String total);

  /// No description provided for @tableRangeFiltered.
  ///
  /// In vi, this message translates to:
  /// **'{from}-{to} / {total} (lọc từ {all})'**
  String tableRangeFiltered(String from, String to, String total, String all);

  /// No description provided for @tableCount.
  ///
  /// In vi, this message translates to:
  /// **'{count} mục'**
  String tableCount(String count);

  /// No description provided for @tableCountFiltered.
  ///
  /// In vi, this message translates to:
  /// **'{count} mục (lọc từ {all})'**
  String tableCountFiltered(String count, String all);

  /// No description provided for @tableAnnounce.
  ///
  /// In vi, this message translates to:
  /// **'Đang hiển thị {from} đến {to} trong {total} mục'**
  String tableAnnounce(String from, String to, String total);

  /// No description provided for @tablePagination.
  ///
  /// In vi, this message translates to:
  /// **'Phân trang'**
  String get tablePagination;

  /// No description provided for @tablePrev.
  ///
  /// In vi, this message translates to:
  /// **'Trước'**
  String get tablePrev;

  /// No description provided for @tableNext.
  ///
  /// In vi, this message translates to:
  /// **'Sau'**
  String get tableNext;

  /// No description provided for @tablePage.
  ///
  /// In vi, this message translates to:
  /// **'Trang {page}'**
  String tablePage(int page);

  /// No description provided for @tableGoToPage.
  ///
  /// In vi, this message translates to:
  /// **'Tới trang'**
  String get tableGoToPage;

  /// No description provided for @settingsReminders.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc việc'**
  String get settingsReminders;

  /// No description provided for @reminderSetting.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc hạn xử lý văn bản'**
  String get reminderSetting;

  /// No description provided for @reminderSettingHelp.
  ///
  /// In vi, this message translates to:
  /// **'Thông báo của hệ điều hành vào ngày có văn bản quá hạn hoặc sắp tới hạn, cả khi app đã đóng. Thông báo chỉ ghi số lượng, không ghi nội dung văn bản.'**
  String get reminderSettingHelp;

  /// No description provided for @reminderMilestones.
  ///
  /// In vi, this message translates to:
  /// **'Mốc nhắc trước hạn'**
  String get reminderMilestones;

  /// No description provided for @reminderMilestonesHelp.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản quá hạn luôn được nhắc mỗi ngày.'**
  String get reminderMilestonesHelp;

  /// No description provided for @reminderMilestoneDays.
  ///
  /// In vi, this message translates to:
  /// **'{days} ngày'**
  String reminderMilestoneDays(int days);

  /// No description provided for @reminderMilestoneOnDue.
  ///
  /// In vi, this message translates to:
  /// **'Đúng hạn'**
  String get reminderMilestoneOnDue;

  /// No description provided for @reminderNoDueSetting.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc văn bản chưa có hạn'**
  String get reminderNoDueSetting;

  /// No description provided for @reminderNoDueSettingHelp.
  ///
  /// In vi, this message translates to:
  /// **'Thứ Hai hằng tuần vào giờ nhắc, chỉ ghi số lượng.'**
  String get reminderNoDueSettingHelp;

  /// No description provided for @reminderHourLabel.
  ///
  /// In vi, this message translates to:
  /// **'Giờ nhắc'**
  String get reminderHourLabel;

  /// No description provided for @reminderHourValue.
  ///
  /// In vi, this message translates to:
  /// **'{hour} giờ'**
  String reminderHourValue(int hour);

  /// No description provided for @reminderPermissionTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép thông báo?'**
  String get reminderPermissionTitle;

  /// No description provided for @reminderPermissionBody.
  ///
  /// In vi, this message translates to:
  /// **'Để nhắc hạn xử lý, app cần quyền hiện thông báo. Thông báo chỉ ghi số văn bản quá hạn hoặc sắp tới hạn - không ghi trích yếu, số ký hiệu - và không gửi gì ra khỏi máy. Có thể tắt bất cứ lúc nào trong Cài đặt.'**
  String get reminderPermissionBody;

  /// No description provided for @reminderPermissionContinue.
  ///
  /// In vi, this message translates to:
  /// **'Tiếp tục'**
  String get reminderPermissionContinue;

  /// No description provided for @reminderBlocked.
  ///
  /// In vi, this message translates to:
  /// **'Hệ điều hành đang chặn thông báo của app. Bật lại trong cài đặt thông báo của máy rồi bấm Thử lại.'**
  String get reminderBlocked;

  /// No description provided for @reminderRetry.
  ///
  /// In vi, this message translates to:
  /// **'Thử lại'**
  String get reminderRetry;

  /// No description provided for @reminderActive.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =0{Không có văn bản nào cần nhắc trong 14 ngày tới.} other{Đã lập {count} lời nhắc trong 14 ngày tới.}}'**
  String reminderActive(int count);

  /// No description provided for @reminderUnsupported.
  ///
  /// In vi, this message translates to:
  /// **'Máy này chưa hỗ trợ nhắc việc bằng thông báo.'**
  String get reminderUnsupported;

  /// No description provided for @reminderFailed.
  ///
  /// In vi, this message translates to:
  /// **'Chưa lập được lịch nhắc. Bấm Thử lại; nếu vẫn lỗi, tắt rồi bật lại nhắc việc.'**
  String get reminderFailed;

  /// No description provided for @uwNotifyExplain.
  ///
  /// In vi, this message translates to:
  /// **'Bật thông báo để nhận đôn đốc và nhắc việc khi không mở app. Thông báo chỉ ghi số lượng, không ghi nội dung văn bản.'**
  String get uwNotifyExplain;

  /// No description provided for @uwNotifyEnable.
  ///
  /// In vi, this message translates to:
  /// **'Bật thông báo'**
  String get uwNotifyEnable;

  /// No description provided for @uwNotifyDenied.
  ///
  /// In vi, this message translates to:
  /// **'Thông báo đang bị tắt. Bật lại trong Cài đặt của máy để nhận đôn đốc.'**
  String get uwNotifyDenied;

  /// No description provided for @uwAutostart.
  ///
  /// In vi, this message translates to:
  /// **'Mở cùng Windows'**
  String get uwAutostart;

  /// No description provided for @uwAutostartHelp.
  ///
  /// In vi, this message translates to:
  /// **'App chạy ẩn ở khay hệ thống khi đăng nhập Windows để nhận đôn đốc và nhắc việc. Đóng cửa sổ chỉ thu app xuống khay; muốn tắt hẳn, bấm chuột phải biểu tượng ở khay rồi chọn Thoát.'**
  String get uwAutostartHelp;

  /// No description provided for @uwAutostartBlocked.
  ///
  /// In vi, this message translates to:
  /// **'Windows đang tắt mục này. Bật lại trong Cài đặt Windows > Ứng dụng > Khởi động.'**
  String get uwAutostartBlocked;

  /// No description provided for @uwTrayStopped.
  ///
  /// In vi, this message translates to:
  /// **'Đã dừng nhận đôn đốc, mở app để xem'**
  String get uwTrayStopped;

  /// No description provided for @uwTrayNoticeTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tmy LINK vẫn chạy ở khay'**
  String get uwTrayNoticeTitle;

  /// No description provided for @uwTrayNoticeBody.
  ///
  /// In vi, this message translates to:
  /// **'App tiếp tục nhận đôn đốc và nhắc việc. Muốn tắt hẳn: bấm chuột phải biểu tượng ở khay rồi chọn Thoát.'**
  String get uwTrayNoticeBody;

  /// Tiêu đề thông báo đôn đốc (chế độ Đơn vị). Không chứa nội dung văn bản (T20).
  ///
  /// In vi, this message translates to:
  /// **'Đôn đốc mới'**
  String get unitNotifyNudgeTitle;

  /// No description provided for @unitNotifyNudgeBody.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, other{Bạn có {count} đôn đốc mới - mở app để xem}}'**
  String unitNotifyNudgeBody(int count);

  /// No description provided for @unitNotifySummary.
  ///
  /// In vi, this message translates to:
  /// **'Có văn bản quá hạn trong phạm vi theo dõi'**
  String get unitNotifySummary;

  /// No description provided for @reminderTitle.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc việc văn bản'**
  String get reminderTitle;

  /// No description provided for @reminderOverdue.
  ///
  /// In vi, this message translates to:
  /// **'{count} văn bản quá hạn'**
  String reminderOverdue(int count);

  /// No description provided for @reminderDueToday.
  ///
  /// In vi, this message translates to:
  /// **'{count} tới hạn hôm nay'**
  String reminderDueToday(int count);

  /// No description provided for @reminderDueIn.
  ///
  /// In vi, this message translates to:
  /// **'{count} tới hạn sau {days} ngày'**
  String reminderDueIn(int count, int days);

  /// No description provided for @reminderNoDue.
  ///
  /// In vi, this message translates to:
  /// **'{count} chưa có hạn xử lý'**
  String reminderNoDue(int count);

  /// No description provided for @docsImport.
  ///
  /// In vi, this message translates to:
  /// **'Nhập từ tệp'**
  String get docsImport;

  /// No description provided for @docsExportCsv.
  ///
  /// In vi, this message translates to:
  /// **'Xuất CSV'**
  String get docsExportCsv;

  /// No description provided for @docsExportXlsx.
  ///
  /// In vi, this message translates to:
  /// **'Xuất Excel (XLSX)'**
  String get docsExportXlsx;

  /// No description provided for @docsExported.
  ///
  /// In vi, this message translates to:
  /// **'Đã lưu tệp xuất.'**
  String get docsExported;

  /// No description provided for @docsMoreActions.
  ///
  /// In vi, this message translates to:
  /// **'Nhập / Xuất tệp'**
  String get docsMoreActions;

  /// No description provided for @importTitle.
  ///
  /// In vi, this message translates to:
  /// **'Nhập sổ văn bản từ tệp'**
  String get importTitle;

  /// No description provided for @importSecretTitle.
  ///
  /// In vi, this message translates to:
  /// **'Trước khi nhập tệp'**
  String get importSecretTitle;

  /// No description provided for @importSecretBody.
  ///
  /// In vi, this message translates to:
  /// **'Tệp KHÔNG được chứa văn bản mật, tối mật, tuyệt mật. Dòng có dấu hiệu độ mật sẽ bị bỏ qua. Chỉ nhập thông tin quản lý: số, ngày, trích yếu, người xử lý, hạn xử lý.'**
  String get importSecretBody;

  /// No description provided for @importPickFile.
  ///
  /// In vi, this message translates to:
  /// **'Chọn tệp CSV/XLSX'**
  String get importPickFile;

  /// No description provided for @importFileType.
  ///
  /// In vi, this message translates to:
  /// **'Bảng tính CSV/Excel'**
  String get importFileType;

  /// No description provided for @importFileInfo.
  ///
  /// In vi, this message translates to:
  /// **'{kind} · {rows} dòng dữ liệu'**
  String importFileInfo(String kind, int rows);

  /// No description provided for @importSheets.
  ///
  /// In vi, this message translates to:
  /// **'Trang tính nhập'**
  String get importSheets;

  /// No description provided for @importSheetsHint.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ chọn trang chép lại dữ liệu của trang khác (vd. \"Tổng hợp\") để không nhập trùng. Phải giữ ít nhất một trang.'**
  String get importSheetsHint;

  /// No description provided for @importSheetChip.
  ///
  /// In vi, this message translates to:
  /// **'{name} · {rows} dòng'**
  String importSheetChip(String name, int rows);

  /// No description provided for @importMapping.
  ///
  /// In vi, this message translates to:
  /// **'Ghép cột'**
  String get importMapping;

  /// No description provided for @importMappingHint.
  ///
  /// In vi, this message translates to:
  /// **'Chọn trường cho từng cột của tệp. Cột \"Trích yếu\" là bắt buộc.'**
  String get importMappingHint;

  /// No description provided for @importSkipColumn.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ qua cột này'**
  String get importSkipColumn;

  /// No description provided for @importColumnSample.
  ///
  /// In vi, this message translates to:
  /// **'Ví dụ: {value}'**
  String importColumnSample(String value);

  /// No description provided for @importDefaultDirection.
  ///
  /// In vi, this message translates to:
  /// **'Loại văn bản khi tệp không có cột \"Hướng\"'**
  String get importDefaultDirection;

  /// No description provided for @importPreview.
  ///
  /// In vi, this message translates to:
  /// **'Xem trước {count} dòng đầu'**
  String importPreview(int count);

  /// No description provided for @importLine.
  ///
  /// In vi, this message translates to:
  /// **'Dòng {line}'**
  String importLine(int line);

  /// No description provided for @importSheetLine.
  ///
  /// In vi, this message translates to:
  /// **'Trang \"{sheet}\", dòng {line}'**
  String importSheetLine(String sheet, int line);

  /// No description provided for @importChecking.
  ///
  /// In vi, this message translates to:
  /// **'Đang kiểm tra tệp...'**
  String get importChecking;

  /// No description provided for @importSummary.
  ///
  /// In vi, this message translates to:
  /// **'{valid} dòng sẽ được nhập, {skipped} dòng bị bỏ qua'**
  String importSummary(int valid, int skipped);

  /// No description provided for @importIssues.
  ///
  /// In vi, this message translates to:
  /// **'Dòng bị bỏ qua'**
  String get importIssues;

  /// No description provided for @importIssueEmpty.
  ///
  /// In vi, this message translates to:
  /// **'{field}: chưa có giá trị'**
  String importIssueEmpty(String field);

  /// No description provided for @importIssueTooLong.
  ///
  /// In vi, this message translates to:
  /// **'{field}: quá {max} ký tự'**
  String importIssueTooLong(String field, int max);

  /// No description provided for @importIssueFormat.
  ///
  /// In vi, this message translates to:
  /// **'{field}: sai định dạng'**
  String importIssueFormat(String field);

  /// No description provided for @importIssueOutOfRange.
  ///
  /// In vi, this message translates to:
  /// **'{field}: không hợp lệ (ví dụ trước ngày ban hành)'**
  String importIssueOutOfRange(String field);

  /// No description provided for @importIssueConfidential.
  ///
  /// In vi, this message translates to:
  /// **'Có dấu hiệu văn bản mật - không nhập'**
  String get importIssueConfidential;

  /// No description provided for @importIssueDuplicate.
  ///
  /// In vi, this message translates to:
  /// **'Trùng văn bản đã có (cùng loại, số, ngày ban hành)'**
  String get importIssueDuplicate;

  /// No description provided for @importMoreIssues.
  ///
  /// In vi, this message translates to:
  /// **'... và {count} dòng khác'**
  String importMoreIssues(int count);

  /// No description provided for @importCommit.
  ///
  /// In vi, this message translates to:
  /// **'Nhập {count} văn bản'**
  String importCommit(int count);

  /// No description provided for @importDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã nhập {count} văn bản.'**
  String importDone(int count);

  /// No description provided for @importFieldIssuer.
  ///
  /// In vi, this message translates to:
  /// **'Cơ quan ban hành / nơi nhận'**
  String get importFieldIssuer;

  /// No description provided for @errorImportTooLarge.
  ///
  /// In vi, this message translates to:
  /// **'Tệp quá lớn (tối đa 16 MB).'**
  String get errorImportTooLarge;

  /// No description provided for @errorImportTooManyRows.
  ///
  /// In vi, this message translates to:
  /// **'Tệp quá nhiều dòng (tối đa 20.000 dòng mỗi lần nhập).'**
  String get errorImportTooManyRows;

  /// No description provided for @errorImportTooManyColumns.
  ///
  /// In vi, this message translates to:
  /// **'Tệp quá nhiều cột (tối đa 64 cột).'**
  String get errorImportTooManyColumns;

  /// No description provided for @errorImportEncoding.
  ///
  /// In vi, this message translates to:
  /// **'Tệp CSV không phải UTF-8. Trong Excel chọn Lưu thành \"CSV UTF-8\", hoặc lưu dạng .xlsx.'**
  String get errorImportEncoding;

  /// No description provided for @errorImportEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Tệp không có dữ liệu.'**
  String get errorImportEmpty;

  /// No description provided for @errorImportMalformed.
  ///
  /// In vi, this message translates to:
  /// **'Tệp hỏng hoặc không phải CSV/XLSX. Tệp .xls cũ hoặc có mật khẩu: mở bằng Excel rồi lưu lại dạng .xlsx.'**
  String get errorImportMalformed;

  /// No description provided for @errorImportSummaryNotMapped.
  ///
  /// In vi, this message translates to:
  /// **'Chưa chọn cột \"Trích yếu\".'**
  String get errorImportSummaryNotMapped;

  /// No description provided for @errorFileUnwritable.
  ///
  /// In vi, this message translates to:
  /// **'Không ghi được tệp.'**
  String get errorFileUnwritable;

  /// No description provided for @importLineHeader.
  ///
  /// In vi, this message translates to:
  /// **'Dòng'**
  String get importLineHeader;

  /// No description provided for @navDashboard.
  ///
  /// In vi, this message translates to:
  /// **'Tổng quan'**
  String get navDashboard;

  /// No description provided for @dashTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tổng quan'**
  String get dashTitle;

  /// No description provided for @dashRefresh.
  ///
  /// In vi, this message translates to:
  /// **'Tải lại'**
  String get dashRefresh;

  /// No description provided for @dashLocalOnly.
  ///
  /// In vi, this message translates to:
  /// **'Số liệu đọc từ dữ liệu trên máy này, không gửi đi đâu.'**
  String get dashLocalOnly;

  /// No description provided for @dashOpenDocs.
  ///
  /// In vi, this message translates to:
  /// **'Đang xử lý'**
  String get dashOpenDocs;

  /// No description provided for @dashOpenDocsHint.
  ///
  /// In vi, this message translates to:
  /// **'Mới + đang xử lý'**
  String get dashOpenDocsHint;

  /// No description provided for @dashOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn'**
  String get dashOverdue;

  /// No description provided for @dashDueSoon.
  ///
  /// In vi, this message translates to:
  /// **'Sắp tới hạn'**
  String get dashDueSoon;

  /// No description provided for @dashDueSoonHint.
  ///
  /// In vi, this message translates to:
  /// **'Trong {days} ngày tới'**
  String dashDueSoonHint(int days);

  /// No description provided for @dashDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã xong'**
  String get dashDone;

  /// No description provided for @dashByStatus.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản theo trạng thái'**
  String get dashByStatus;

  /// No description provided for @dashNoDocs.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có văn bản nào trong sổ.'**
  String get dashNoDocs;

  /// No description provided for @dashDueNext.
  ///
  /// In vi, this message translates to:
  /// **'Hạn xử lý {days} ngày tới'**
  String dashDueNext(int days);

  /// No description provided for @dashDueNextEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Không có văn bản nào tới hạn trong {days} ngày tới.'**
  String dashDueNextEmpty(int days);

  /// No description provided for @dashDueBar.
  ///
  /// In vi, this message translates to:
  /// **'{date}: {count} văn bản tới hạn'**
  String dashDueBar(String date, int count);

  /// No description provided for @dashToday.
  ///
  /// In vi, this message translates to:
  /// **'Hôm nay'**
  String get dashToday;

  /// No description provided for @dashHealth.
  ///
  /// In vi, this message translates to:
  /// **'Tình trạng hệ thống'**
  String get dashHealth;

  /// No description provided for @dashHealthHint.
  ///
  /// In vi, this message translates to:
  /// **'Kết quả kiểm tra truy cập 7 ngày gần nhất, chỉ lưu trên máy này.'**
  String get dashHealthHint;

  /// No description provided for @dashHealthEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có hệ thống nào được giám sát'**
  String get dashHealthEmpty;

  /// No description provided for @dashHealthEmptyBody.
  ///
  /// In vi, this message translates to:
  /// **'Giám sát truy cập tắt mặc định. Khi bật trong Cài đặt, kết quả kiểm tra sẽ hiện ở đây.'**
  String get dashHealthEmptyBody;

  /// No description provided for @healthUp.
  ///
  /// In vi, this message translates to:
  /// **'Hoạt động'**
  String get healthUp;

  /// No description provided for @healthSlow.
  ///
  /// In vi, this message translates to:
  /// **'Chậm'**
  String get healthSlow;

  /// No description provided for @healthDown.
  ///
  /// In vi, this message translates to:
  /// **'Không truy cập được'**
  String get healthDown;

  /// No description provided for @healthUnknown.
  ///
  /// In vi, this message translates to:
  /// **'Chưa kiểm tra'**
  String get healthUnknown;

  /// No description provided for @healthPaused.
  ///
  /// In vi, this message translates to:
  /// **'Đã tắt giám sát'**
  String get healthPaused;

  /// No description provided for @healthLatency.
  ///
  /// In vi, this message translates to:
  /// **'{ms} ms'**
  String healthLatency(int ms);

  /// No description provided for @healthChecked.
  ///
  /// In vi, this message translates to:
  /// **'Kiểm lúc {time}'**
  String healthChecked(String time);

  /// No description provided for @healthCertSoon.
  ///
  /// In vi, this message translates to:
  /// **'Chứng thư hết hạn sau {days} ngày'**
  String healthCertSoon(int days);

  /// No description provided for @healthCertExpired.
  ///
  /// In vi, this message translates to:
  /// **'Chứng thư đã hết hạn'**
  String get healthCertExpired;

  /// No description provided for @healthDay.
  ///
  /// In vi, this message translates to:
  /// **'{date}: {total} lượt kiểm - {up} tốt, {slow} chậm, {down} lỗi'**
  String healthDay(String date, int total, int up, int slow, int down);

  /// No description provided for @healthDayAvg.
  ///
  /// In vi, this message translates to:
  /// **'phản hồi TB {ms} ms'**
  String healthDayAvg(int ms);

  /// No description provided for @healthDayEmpty.
  ///
  /// In vi, this message translates to:
  /// **'{date}: chưa có lượt kiểm'**
  String healthDayEmpty(String date);

  /// No description provided for @healthLegend.
  ///
  /// In vi, this message translates to:
  /// **'Mỗi ô là một ngày, cũ bên trái'**
  String get healthLegend;

  /// No description provided for @dashLoadError.
  ///
  /// In vi, this message translates to:
  /// **'Không tải được số liệu'**
  String get dashLoadError;

  /// No description provided for @monitorSetting.
  ///
  /// In vi, this message translates to:
  /// **'Giám sát truy cập'**
  String get monitorSetting;

  /// No description provided for @monitorSettingHelp.
  ///
  /// In vi, this message translates to:
  /// **'Định kỳ gửi yêu cầu HEAD (chỉ hỏi máy chủ còn trả lời không - không đọc nội dung, không gửi thông tin đăng nhập hay định danh) tới các hệ thống bạn bật giám sát, rồi báo bằng thông báo của máy khi sập, chậm hoặc chứng thư sắp hết hạn. Kết quả chỉ lưu trên máy này. Mặc định tắt.'**
  String get monitorSettingHelp;

  /// No description provided for @monitorIntervalLabel.
  ///
  /// In vi, this message translates to:
  /// **'Chu kỳ kiểm'**
  String get monitorIntervalLabel;

  /// No description provided for @monitorIntervalValue.
  ///
  /// In vi, this message translates to:
  /// **'{minutes} phút'**
  String monitorIntervalValue(int minutes);

  /// No description provided for @monitorSlowLabel.
  ///
  /// In vi, this message translates to:
  /// **'Coi là chậm khi quá'**
  String get monitorSlowLabel;

  /// No description provided for @monitorSlowValue.
  ///
  /// In vi, this message translates to:
  /// **'{seconds} giây'**
  String monitorSlowValue(int seconds);

  /// No description provided for @monitorMetered.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép dùng dữ liệu di động'**
  String get monitorMetered;

  /// No description provided for @monitorMeteredHelp.
  ///
  /// In vi, this message translates to:
  /// **'Mặc định chỉ kiểm khi có Wi-Fi. Android tự hoãn lượt kiểm khi pin yếu hoặc máy đang tiết kiệm pin.'**
  String get monitorMeteredHelp;

  /// No description provided for @monitorDesktopNote.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy tính, giám sát chỉ chạy khi app đang mở - không chạy nền, không tự khởi động cùng máy.'**
  String get monitorDesktopNote;

  /// No description provided for @monitorSystemsCount.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =0{Chưa hệ thống nào bật giám sát - bật cho từng hệ thống bằng nút ⋮ trên thẻ ở Danh bạ.} other{Đang giám sát {count} hệ thống.}}'**
  String monitorSystemsCount(int count);

  /// No description provided for @monitorDownTitle.
  ///
  /// In vi, this message translates to:
  /// **'{name} không truy cập được'**
  String monitorDownTitle(String name);

  /// No description provided for @monitorRecoveredTitle.
  ///
  /// In vi, this message translates to:
  /// **'{name} đã truy cập lại được'**
  String monitorRecoveredTitle(String name);

  /// No description provided for @monitorSlowTitle.
  ///
  /// In vi, this message translates to:
  /// **'{name} phản hồi chậm'**
  String monitorSlowTitle(String name);

  /// No description provided for @monitorCertTitle.
  ///
  /// In vi, this message translates to:
  /// **'Chứng thư bảo mật của {name} sắp hết hạn'**
  String monitorCertTitle(String name);

  /// No description provided for @monitorBodyLatency.
  ///
  /// In vi, this message translates to:
  /// **'Phản hồi sau {ms} ms.'**
  String monitorBodyLatency(int ms);

  /// No description provided for @monitorBodyDown.
  ///
  /// In vi, this message translates to:
  /// **'Lượt kiểm vừa rồi không nhận được trả lời hợp lệ.'**
  String get monitorBodyDown;

  /// No description provided for @monitorBodyCert.
  ///
  /// In vi, this message translates to:
  /// **'Hết hạn ngày {date}. Báo bộ phận quản trị hệ thống.'**
  String monitorBodyCert(String date);

  /// No description provided for @systemActions.
  ///
  /// In vi, this message translates to:
  /// **'Thao tác khác cho {name}'**
  String systemActions(String name);

  /// No description provided for @systemMonitorOn.
  ///
  /// In vi, this message translates to:
  /// **'Bật giám sát'**
  String get systemMonitorOn;

  /// No description provided for @systemMonitorOff.
  ///
  /// In vi, this message translates to:
  /// **'Tắt giám sát'**
  String get systemMonitorOff;

  /// No description provided for @systemCheckNow.
  ///
  /// In vi, this message translates to:
  /// **'Kiểm ngay'**
  String get systemCheckNow;

  /// No description provided for @systemMonitored.
  ///
  /// In vi, this message translates to:
  /// **'Đang giám sát'**
  String get systemMonitored;

  /// No description provided for @checkNowUp.
  ///
  /// In vi, this message translates to:
  /// **'{name}: truy cập được ({ms} ms)'**
  String checkNowUp(String name, int ms);

  /// No description provided for @checkNowSlow.
  ///
  /// In vi, this message translates to:
  /// **'{name}: truy cập được nhưng chậm ({ms} ms)'**
  String checkNowSlow(String name, int ms);

  /// No description provided for @checkNowDown.
  ///
  /// In vi, this message translates to:
  /// **'{name}: không truy cập được'**
  String checkNowDown(String name);

  /// No description provided for @errorMonitorRateLimited.
  ///
  /// In vi, this message translates to:
  /// **'Hệ thống này vừa được kiểm. Mỗi hệ thống chỉ kiểm tối đa 5 phút một lần.'**
  String get errorMonitorRateLimited;

  /// No description provided for @packMonitorHeading.
  ///
  /// In vi, this message translates to:
  /// **'Gói gợi ý giám sát {count} hệ thống'**
  String packMonitorHeading(int count);

  /// No description provided for @packMonitorHelp.
  ///
  /// In vi, this message translates to:
  /// **'Đánh dấu hệ thống bạn muốn giám sát truy cập (mặc định không chọn). Giám sát chỉ chạy khi bật \"Giám sát truy cập\" trong Cài đặt.'**
  String get packMonitorHelp;

  /// No description provided for @packPrivateHeading.
  ///
  /// In vi, this message translates to:
  /// **'Gói xin quyền kiểm {count} địa chỉ trong mạng nội bộ'**
  String packPrivateHeading(int count);

  /// No description provided for @packPrivateConfirm.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép kiểm các địa chỉ nội bộ này (chỉ đúng các mục trên, thu hồi được trong Cài đặt)'**
  String get packPrivateConfirm;

  /// No description provided for @packPrivateAllowed.
  ///
  /// In vi, this message translates to:
  /// **'Đã cho phép kiểm {count} địa chỉ nội bộ'**
  String packPrivateAllowed(int count);

  /// No description provided for @packPrivateRevoke.
  ///
  /// In vi, this message translates to:
  /// **'Thu hồi quyền mạng nội bộ'**
  String get packPrivateRevoke;

  /// No description provided for @errorPackPrivateRange.
  ///
  /// In vi, this message translates to:
  /// **'Gói xin quyền một dải địa chỉ nội bộ quá rộng (rộng hơn /24 hoặc /64) nên bị từ chối. Liên hệ đơn vị phát hành.'**
  String get errorPackPrivateRange;

  /// No description provided for @syncTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ thiết bị'**
  String get syncTitle;

  /// No description provided for @syncSettingsEntry.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ với máy khác'**
  String get syncSettingsEntry;

  /// No description provided for @syncOpenHelp.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ danh bạ, sổ văn bản giữa máy tính và điện thoại trong cùng mạng Wi-Fi - không qua internet.'**
  String get syncOpenHelp;

  /// No description provided for @syncPrivacyTitle.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu đi thẳng giữa hai thiết bị'**
  String get syncPrivacyTitle;

  /// No description provided for @syncPrivacyBody.
  ///
  /// In vi, this message translates to:
  /// **'Chỉ trong cùng mạng nội bộ, mã hoá hai chiều, chỉ với máy đã ghép đôi; không qua internet hay máy chủ nào. Cổng đồng bộ chỉ mở khi màn này đang mở và tự đóng sau 10 phút không dùng.'**
  String get syncPrivacyBody;

  /// No description provided for @syncStarting.
  ///
  /// In vi, this message translates to:
  /// **'Đang mở cổng đồng bộ…'**
  String get syncStarting;

  /// No description provided for @syncOpenNow.
  ///
  /// In vi, this message translates to:
  /// **'Đang sẵn sàng đồng bộ - mở màn này trên máy kia'**
  String get syncOpenNow;

  /// No description provided for @syncClosedNow.
  ///
  /// In vi, this message translates to:
  /// **'Cổng đồng bộ đang đóng'**
  String get syncClosedNow;

  /// No description provided for @syncIdleClosed.
  ///
  /// In vi, this message translates to:
  /// **'Đã đóng cổng sau 10 phút không có thiết bị nào nối tới.'**
  String get syncIdleClosed;

  /// No description provided for @syncReopen.
  ///
  /// In vi, this message translates to:
  /// **'Mở lại'**
  String get syncReopen;

  /// No description provided for @syncThisDevice.
  ///
  /// In vi, this message translates to:
  /// **'Máy này: {name} · {fingerprint}'**
  String syncThisDevice(String name, String fingerprint);

  /// No description provided for @syncPairNew.
  ///
  /// In vi, this message translates to:
  /// **'Ghép đôi thiết bị mới'**
  String get syncPairNew;

  /// No description provided for @syncShowQr.
  ///
  /// In vi, this message translates to:
  /// **'Hiện mã QR'**
  String get syncShowQr;

  /// No description provided for @syncScanQr.
  ///
  /// In vi, this message translates to:
  /// **'Quét mã QR'**
  String get syncScanQr;

  /// No description provided for @syncEnterAddress.
  ///
  /// In vi, this message translates to:
  /// **'Nhập địa chỉ, so mã số'**
  String get syncEnterAddress;

  /// No description provided for @syncPairedDevices.
  ///
  /// In vi, this message translates to:
  /// **'Thiết bị đã ghép đôi'**
  String get syncPairedDevices;

  /// No description provided for @syncNoDevices.
  ///
  /// In vi, this message translates to:
  /// **'Chưa ghép đôi thiết bị nào.'**
  String get syncNoDevices;

  /// No description provided for @syncNearby.
  ///
  /// In vi, this message translates to:
  /// **'đang ở gần'**
  String get syncNearby;

  /// No description provided for @syncNotNearby.
  ///
  /// In vi, this message translates to:
  /// **'chưa thấy trong mạng'**
  String get syncNotNearby;

  /// No description provided for @syncNeverSynced.
  ///
  /// In vi, this message translates to:
  /// **'chưa đồng bộ lần nào'**
  String get syncNeverSynced;

  /// No description provided for @syncLastSynced.
  ///
  /// In vi, this message translates to:
  /// **'đồng bộ lúc {time}'**
  String syncLastSynced(String time);

  /// No description provided for @syncNow.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ'**
  String get syncNow;

  /// No description provided for @syncUpToDate.
  ///
  /// In vi, this message translates to:
  /// **'Đã khớp với {name} - không có thay đổi mới.'**
  String syncUpToDate(String name);

  /// No description provided for @syncDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã đồng bộ với {name}: nhận {count} thay đổi.'**
  String syncDone(String name, int count);

  /// No description provided for @syncPaired.
  ///
  /// In vi, this message translates to:
  /// **'Đã ghép đôi với {name}. Bấm \"Đồng bộ\" khi máy đó mở màn này.'**
  String syncPaired(String name);

  /// No description provided for @syncRemove.
  ///
  /// In vi, this message translates to:
  /// **'Gỡ ghép đôi'**
  String get syncRemove;

  /// No description provided for @syncRemoveTitle.
  ///
  /// In vi, this message translates to:
  /// **'Gỡ ghép đôi với {name}?'**
  String syncRemoveTitle(String name);

  /// No description provided for @syncRemoveBody.
  ///
  /// In vi, this message translates to:
  /// **'Máy đó sẽ không đồng bộ được với máy này nữa cho tới khi ghép đôi lại. Dữ liệu trên cả hai máy giữ nguyên.'**
  String get syncRemoveBody;

  /// No description provided for @syncFirewallTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép trong mạng riêng'**
  String get syncFirewallTitle;

  /// No description provided for @syncFirewallBody.
  ///
  /// In vi, this message translates to:
  /// **'Để máy kia nối tới, app mở một cổng trong mạng nội bộ khi màn này mở. Windows có thể hỏi quyền tường lửa: chỉ chọn \"Mạng riêng\" (Private networks), KHÔNG chọn mạng công cộng. App không nhận kết nối từ internet.'**
  String get syncFirewallBody;

  /// No description provided for @syncCameraTitle.
  ///
  /// In vi, this message translates to:
  /// **'Dùng camera để quét mã'**
  String get syncCameraTitle;

  /// No description provided for @syncCameraBody.
  ///
  /// In vi, this message translates to:
  /// **'App cần camera chỉ để đọc mã QR trên màn hình máy kia. Ảnh chỉ xử lý trong bộ nhớ máy này, không lưu, không gửi đi. Không ghi âm.'**
  String get syncCameraBody;

  /// No description provided for @syncCameraDenied.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có quyền camera. Cho phép trong Cài đặt của máy, hoặc dùng \"Nhập địa chỉ, so mã số\".'**
  String get syncCameraDenied;

  /// No description provided for @syncCameraNone.
  ///
  /// In vi, this message translates to:
  /// **'Không mở được camera. Dùng \"Nhập địa chỉ, so mã số\".'**
  String get syncCameraNone;

  /// No description provided for @syncScanHelp.
  ///
  /// In vi, this message translates to:
  /// **'Hướng camera vào mã QR trên màn \"Đồng bộ thiết bị\" của máy kia.'**
  String get syncScanHelp;

  /// No description provided for @syncQrHelp.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy kia, mở Đồng bộ thiết bị → Quét mã QR.'**
  String get syncQrHelp;

  /// No description provided for @syncQrSemantics.
  ///
  /// In vi, this message translates to:
  /// **'Mã QR ghép đôi'**
  String get syncQrSemantics;

  /// No description provided for @syncQrExpiresIn.
  ///
  /// In vi, this message translates to:
  /// **'Mã hết hạn sau {seconds} giây'**
  String syncQrExpiresIn(int seconds);

  /// No description provided for @syncQrRenew.
  ///
  /// In vi, this message translates to:
  /// **'Tạo mã mới'**
  String get syncQrRenew;

  /// No description provided for @syncAddressHint.
  ///
  /// In vi, this message translates to:
  /// **'Máy không có camera: chọn \"So mã số\" rồi nhập {addresses} trên máy kia.'**
  String syncAddressHint(String addresses);

  /// No description provided for @syncUseSas.
  ///
  /// In vi, this message translates to:
  /// **'So mã số'**
  String get syncUseSas;

  /// No description provided for @syncUseQr.
  ///
  /// In vi, this message translates to:
  /// **'Dùng mã QR'**
  String get syncUseQr;

  /// No description provided for @syncSasTitle.
  ///
  /// In vi, this message translates to:
  /// **'Ghép đôi bằng so mã số'**
  String get syncSasTitle;

  /// No description provided for @syncSasHostHelp.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy kia, chọn \"Nhập địa chỉ, so mã số\" rồi nhập một trong các địa chỉ:'**
  String get syncSasHostHelp;

  /// No description provided for @syncSasJoinHelp.
  ///
  /// In vi, this message translates to:
  /// **'Nhập địa chỉ hiện trên máy kia (Hiện mã QR → So mã số).'**
  String get syncSasJoinHelp;

  /// No description provided for @syncAddressLabel.
  ///
  /// In vi, this message translates to:
  /// **'Địa chỉ (IP:cổng)'**
  String get syncAddressLabel;

  /// No description provided for @syncConnect.
  ///
  /// In vi, this message translates to:
  /// **'Kết nối'**
  String get syncConnect;

  /// No description provided for @syncSasCompare.
  ///
  /// In vi, this message translates to:
  /// **'So mã dưới đây với mã trên {name}. Chỉ bấm \"Khớp\" khi hai mã GIỐNG HỆT nhau.'**
  String syncSasCompare(String name);

  /// No description provided for @syncSasCodeSemantics.
  ///
  /// In vi, this message translates to:
  /// **'Mã so: {digits}'**
  String syncSasCodeSemantics(String digits);

  /// No description provided for @syncSasMatch.
  ///
  /// In vi, this message translates to:
  /// **'Khớp'**
  String get syncSasMatch;

  /// No description provided for @syncSasMismatch.
  ///
  /// In vi, this message translates to:
  /// **'Không khớp'**
  String get syncSasMismatch;

  /// No description provided for @syncPairing.
  ///
  /// In vi, this message translates to:
  /// **'Đang ghép đôi…'**
  String get syncPairing;

  /// No description provided for @syncErrBadQr.
  ///
  /// In vi, this message translates to:
  /// **'Mã QR không phải mã ghép đôi của Tmy LINK.'**
  String get syncErrBadQr;

  /// No description provided for @syncErrPublic.
  ///
  /// In vi, this message translates to:
  /// **'Chỉ đồng bộ trong mạng nội bộ - địa chỉ này thuộc internet nên bị từ chối.'**
  String get syncErrPublic;

  /// No description provided for @syncErrExpired.
  ///
  /// In vi, this message translates to:
  /// **'Mã ghép đôi đã hết hạn. Tạo mã mới trên máy kia.'**
  String get syncErrExpired;

  /// No description provided for @syncErrNoNetwork.
  ///
  /// In vi, this message translates to:
  /// **'Máy này chưa nối mạng nội bộ (Wi-Fi/LAN).'**
  String get syncErrNoNetwork;

  /// No description provided for @syncErrConnect.
  ///
  /// In vi, this message translates to:
  /// **'Không nối được tới máy kia. Kiểm tra hai máy cùng Wi-Fi, màn Đồng bộ thiết bị đang mở, và tường lửa cho phép mạng riêng.'**
  String get syncErrConnect;

  /// No description provided for @syncErrLocked.
  ///
  /// In vi, this message translates to:
  /// **'Sai quá nhiều lần - ghép đôi tạm khoá 10 phút.'**
  String get syncErrLocked;

  /// No description provided for @syncErrRejected.
  ///
  /// In vi, this message translates to:
  /// **'Ghép đôi bị từ chối, hoặc máy kia đã gỡ ghép đôi với máy này.'**
  String get syncErrRejected;

  /// No description provided for @syncErrSchema.
  ///
  /// In vi, this message translates to:
  /// **'Hai máy khác phiên bản dữ liệu - cập nhật app trên cả hai máy rồi thử lại.'**
  String get syncErrSchema;

  /// No description provided for @syncErrClock.
  ///
  /// In vi, this message translates to:
  /// **'Đồng hồ hai máy lệch quá 1 giờ - chỉnh giờ rồi đồng bộ lại.'**
  String get syncErrClock;

  /// No description provided for @syncErrAddress.
  ///
  /// In vi, this message translates to:
  /// **'Địa chỉ phải có dạng IP:cổng, ví dụ 192.168.1.20:41234.'**
  String get syncErrAddress;

  /// No description provided for @syncErrIdentity.
  ///
  /// In vi, this message translates to:
  /// **'Không dùng được danh tính thiết bị trong kho bí mật của máy.'**
  String get syncErrIdentity;

  /// No description provided for @syncErrCorrupt.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu nhận về không hợp lệ nên đã bị bỏ qua.'**
  String get syncErrCorrupt;

  /// No description provided for @syncErrStorageKey.
  ///
  /// In vi, this message translates to:
  /// **'Khoá kho đồng bộ trên máy này không khớp nên không đọc được danh sách thiết bị đã ghép đôi. Hãy xoá danh sách thiết bị đã ghép đôi rồi ghép đôi lại.'**
  String get syncErrStorageKey;

  /// No description provided for @syncResetPairings.
  ///
  /// In vi, this message translates to:
  /// **'Xoá danh sách thiết bị đã ghép'**
  String get syncResetPairings;

  /// No description provided for @syncResetPairingsTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xoá danh sách thiết bị đã ghép đôi?'**
  String get syncResetPairingsTitle;

  /// No description provided for @syncResetPairingsBody.
  ///
  /// In vi, this message translates to:
  /// **'Máy này sẽ quên mọi thiết bị đã ghép đôi; bạn cần ghép đôi lại từng thiết bị. Danh bạ, sổ văn bản và dữ liệu khác trên máy giữ nguyên.'**
  String get syncResetPairingsBody;

  /// No description provided for @backupTitle.
  ///
  /// In vi, this message translates to:
  /// **'Sao lưu dữ liệu'**
  String get backupTitle;

  /// No description provided for @backupExport.
  ///
  /// In vi, this message translates to:
  /// **'Xuất bản sao lưu'**
  String get backupExport;

  /// No description provided for @backupExportHelp.
  ///
  /// In vi, this message translates to:
  /// **'Lưu toàn bộ danh bạ, sổ văn bản, nhắc việc, ghi chú vào một tệp .tsubak ở nơi bạn chọn. Tệp không được gửi đi đâu.'**
  String get backupExportHelp;

  /// No description provided for @backupRestore.
  ///
  /// In vi, this message translates to:
  /// **'Khôi phục từ bản sao lưu'**
  String get backupRestore;

  /// No description provided for @backupRestoreHelp.
  ///
  /// In vi, this message translates to:
  /// **'Gộp dữ liệu trong tệp .tsubak vào máy này - bản ghi trên máy mới hơn được giữ nguyên.'**
  String get backupRestoreHelp;

  /// No description provided for @backupEncrypt.
  ///
  /// In vi, this message translates to:
  /// **'Mã hoá bằng mật khẩu (khuyên dùng)'**
  String get backupEncrypt;

  /// No description provided for @backupEncryptOff.
  ///
  /// In vi, this message translates to:
  /// **'Không mã hoá: ai có tệp đều đọc được toàn bộ sổ văn bản. Chỉ tắt khi bạn tự cất tệp ở nơi an toàn.'**
  String get backupEncryptOff;

  /// No description provided for @backupPassword.
  ///
  /// In vi, this message translates to:
  /// **'Mật khẩu sao lưu'**
  String get backupPassword;

  /// No description provided for @backupPasswordConfirm.
  ///
  /// In vi, this message translates to:
  /// **'Nhập lại mật khẩu'**
  String get backupPasswordConfirm;

  /// No description provided for @backupPasswordHelp.
  ///
  /// In vi, this message translates to:
  /// **'Ít nhất 10 ký tự. App không lưu mật khẩu này - quên mật khẩu là không mở được bản sao lưu.'**
  String get backupPasswordHelp;

  /// No description provided for @backupPasswordShort.
  ///
  /// In vi, this message translates to:
  /// **'Mật khẩu cần ít nhất 10 ký tự.'**
  String get backupPasswordShort;

  /// No description provided for @backupPasswordMismatch.
  ///
  /// In vi, this message translates to:
  /// **'Hai lần nhập không khớp.'**
  String get backupPasswordMismatch;

  /// No description provided for @backupCreate.
  ///
  /// In vi, this message translates to:
  /// **'Tạo bản sao lưu'**
  String get backupCreate;

  /// No description provided for @backupWorking.
  ///
  /// In vi, this message translates to:
  /// **'Đang xử lý - mã hoá/giải mã có thể mất vài giây…'**
  String get backupWorking;

  /// No description provided for @backupSaved.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =0{Đã lưu bản sao lưu (chưa có bản ghi nào).} other{Đã lưu bản sao lưu ({count} bản ghi).}}'**
  String backupSaved(int count);

  /// No description provided for @backupFileType.
  ///
  /// In vi, this message translates to:
  /// **'Bản sao lưu Tmy LINK (.tsubak)'**
  String get backupFileType;

  /// No description provided for @backupUnlockTitle.
  ///
  /// In vi, this message translates to:
  /// **'Nhập mật khẩu bản sao lưu'**
  String get backupUnlockTitle;

  /// No description provided for @backupRestoreTitle.
  ///
  /// In vi, this message translates to:
  /// **'Khôi phục dữ liệu?'**
  String get backupRestoreTitle;

  /// No description provided for @backupRestoreBody.
  ///
  /// In vi, this message translates to:
  /// **'Bản ghi trong tệp sẽ được gộp vào máy này. Bản nào trên máy mới hơn được giữ nguyên; bản ghi đã xoá không sống lại. Thiết bị đã ghép đôi nhận các thay đổi ở lần đồng bộ kế.'**
  String get backupRestoreBody;

  /// No description provided for @backupRestoreAction.
  ///
  /// In vi, this message translates to:
  /// **'Khôi phục'**
  String get backupRestoreAction;

  /// No description provided for @backupRestored.
  ///
  /// In vi, this message translates to:
  /// **'Đã khôi phục {applied} bản ghi, giữ nguyên {skipped} bản ghi trên máy.'**
  String backupRestored(int applied, int skipped);

  /// No description provided for @errorBackupNotTsubak.
  ///
  /// In vi, this message translates to:
  /// **'Tệp này không phải bản sao lưu .tsubak.'**
  String get errorBackupNotTsubak;

  /// No description provided for @errorBackupNewer.
  ///
  /// In vi, this message translates to:
  /// **'Bản sao lưu được tạo từ phiên bản app mới hơn - hãy cập nhật app rồi khôi phục lại.'**
  String get errorBackupNewer;

  /// No description provided for @errorBackupOlder.
  ///
  /// In vi, this message translates to:
  /// **'Bản sao lưu được tạo từ phiên bản app cũ mà phiên bản này chưa đọc được.'**
  String get errorBackupOlder;

  /// No description provided for @errorBackupWrongApp.
  ///
  /// In vi, this message translates to:
  /// **'Đây là bản sao lưu của ứng dụng khác.'**
  String get errorBackupWrongApp;

  /// No description provided for @errorBackupTooLarge.
  ///
  /// In vi, this message translates to:
  /// **'Tệp sao lưu quá lớn.'**
  String get errorBackupTooLarge;

  /// No description provided for @errorBackupDamaged.
  ///
  /// In vi, this message translates to:
  /// **'Bản sao lưu bị hỏng hoặc đã bị sửa - dữ liệu trên máy không bị thay đổi.'**
  String get errorBackupDamaged;

  /// No description provided for @errorBackupWrongPassword.
  ///
  /// In vi, this message translates to:
  /// **'Mật khẩu không đúng.'**
  String get errorBackupWrongPassword;

  /// No description provided for @errorBackupWeakPassword.
  ///
  /// In vi, this message translates to:
  /// **'Mật khẩu cần ít nhất 10 ký tự.'**
  String get errorBackupWeakPassword;

  /// No description provided for @updateRequiredTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cần cập nhật ứng dụng'**
  String get updateRequiredTitle;

  /// Nguyên văn APP_INTEGRITY.md mục 2.2 - KHÔNG sửa câu chữ.
  ///
  /// In vi, this message translates to:
  /// **'Đã có phiên bản {latest}. Để bảo vệ an toàn cho bạn và hệ thống, phiên bản {current} không còn được sử dụng. Vui lòng cập nhật lên phiên bản mới nhất.'**
  String updateRequiredBody(String latest, String current);

  /// No description provided for @updateNow.
  ///
  /// In vi, this message translates to:
  /// **'Cập nhật ngay'**
  String get updateNow;

  /// No description provided for @updateExportData.
  ///
  /// In vi, this message translates to:
  /// **'Xuất dữ liệu'**
  String get updateExportData;

  /// No description provided for @updateOpenFailed.
  ///
  /// In vi, this message translates to:
  /// **'Không mở được trang tải bản mới. Hãy tải bản mới nhất tại tmylink.tsumind.com.'**
  String get updateOpenFailed;

  /// No description provided for @updateBadgeWarning.
  ///
  /// In vi, this message translates to:
  /// **'Có phiên bản mới - cần cập nhật'**
  String get updateBadgeWarning;

  /// No description provided for @updateBadgeCritical.
  ///
  /// In vi, this message translates to:
  /// **'Đã cũ nhiều phiên bản - cần cập nhật ngay'**
  String get updateBadgeCritical;

  /// No description provided for @updateDownloading.
  ///
  /// In vi, this message translates to:
  /// **'Đang tải bản cập nhật: {percent}% ({received} / {total})'**
  String updateDownloading(int percent, String received, String total);

  /// No description provided for @updateCancel.
  ///
  /// In vi, this message translates to:
  /// **'Huỷ'**
  String get updateCancel;

  /// No description provided for @updateInstalling.
  ///
  /// In vi, this message translates to:
  /// **'Đang cài đặt - ứng dụng sẽ tự mở lại.'**
  String get updateInstalling;

  /// No description provided for @updateInstallingAndroid.
  ///
  /// In vi, this message translates to:
  /// **'Đang cài đặt. Nếu ứng dụng không tự mở lại, hãy chạm vào thông báo hoặc biểu tượng ứng dụng.'**
  String get updateInstallingAndroid;

  /// No description provided for @updateRetry.
  ///
  /// In vi, this message translates to:
  /// **'Thử lại'**
  String get updateRetry;

  /// No description provided for @updateManualDownload.
  ///
  /// In vi, this message translates to:
  /// **'Tải thủ công'**
  String get updateManualDownload;

  /// No description provided for @updateErrorNetwork.
  ///
  /// In vi, this message translates to:
  /// **'Không tải được bản cập nhật - hãy kiểm tra kết nối mạng rồi thử lại.'**
  String get updateErrorNetwork;

  /// No description provided for @updateErrorVerify.
  ///
  /// In vi, this message translates to:
  /// **'Bản cập nhật tải về không qua được bước kiểm tra an toàn nên chưa được cài.'**
  String get updateErrorVerify;

  /// No description provided for @updateErrorIo.
  ///
  /// In vi, this message translates to:
  /// **'Không ghi được tệp cập nhật - ổ đĩa có thể đã đầy hoặc tệp đang bị khoá.'**
  String get updateErrorIo;

  /// No description provided for @updateErrorNotNewer.
  ///
  /// In vi, this message translates to:
  /// **'Bản cập nhật không mới hơn phiên bản đang chạy nên chưa được cài.'**
  String get updateErrorNotNewer;

  /// No description provided for @updateErrorDraft.
  ///
  /// In vi, this message translates to:
  /// **'Không lưu tạm được biểu mẫu đang sửa nên chưa cài bản cập nhật.'**
  String get updateErrorDraft;

  /// No description provided for @updateErrorPermission.
  ///
  /// In vi, this message translates to:
  /// **'Cần cho phép Tmy LINK cài ứng dụng (màn cài đặt vừa mở) rồi bấm Thử lại.'**
  String get updateErrorPermission;

  /// No description provided for @updateErrorStorePending.
  ///
  /// In vi, this message translates to:
  /// **'Cửa hàng chưa có bản mới - thường chỉ chậm vài giờ, hãy thử lại sau.'**
  String get updateErrorStorePending;

  /// No description provided for @docsDraftRestored.
  ///
  /// In vi, this message translates to:
  /// **'Đây là nội dung bạn đang sửa dở trước khi app cập nhật - chưa được lưu. Kiểm tra rồi bấm Lưu.'**
  String get docsDraftRestored;

  /// No description provided for @docsDraftLost.
  ///
  /// In vi, this message translates to:
  /// **'Không mở lại được văn bản đang sửa trước khi cập nhật (văn bản có thể đã bị xoá).'**
  String get docsDraftLost;

  /// No description provided for @aboutAppVersion.
  ///
  /// In vi, this message translates to:
  /// **'Phiên bản {version}'**
  String aboutAppVersion(String version);

  /// No description provided for @unofficialTitle.
  ///
  /// In vi, this message translates to:
  /// **'Phiên bản không chính thức'**
  String get unofficialTitle;

  /// Nguyên văn APP_INTEGRITY.md mục 2.3 - KHÔNG sửa câu chữ.
  ///
  /// In vi, this message translates to:
  /// **'Ứng dụng này đã bị sửa đổi hoặc không được tải từ nguồn chính thức nên không thể kết nối với hệ thống TsuMIND. Hãy tải bản chính thức tại tsumind.com.'**
  String get unofficialBody;

  /// No description provided for @unofficialDownload.
  ///
  /// In vi, this message translates to:
  /// **'Tải bản chính thức'**
  String get unofficialDownload;

  /// No description provided for @unofficialOpenFailed.
  ///
  /// In vi, this message translates to:
  /// **'Không mở được trang tải. Hãy tải bản chính thức tại tmylink.tsumind.com.'**
  String get unofficialOpenFailed;

  /// No description provided for @captureSetting.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép chụp màn hình'**
  String get captureSetting;

  /// No description provided for @captureSettingHelp.
  ///
  /// In vi, this message translates to:
  /// **'Tắt (mặc định): chặn chụp, ghi màn hình và che nội dung app trong danh sách ứng dụng gần đây để danh bạ, sổ văn bản không bị lộ.'**
  String get captureSettingHelp;

  /// No description provided for @captureEnableTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép chụp màn hình?'**
  String get captureEnableTitle;

  /// No description provided for @captureEnableBody.
  ///
  /// In vi, this message translates to:
  /// **'Ảnh chụp màn hình có thể chứa trích yếu văn bản, tên người và danh bạ hệ thống. Ảnh nằm ngoài vùng mã hoá của app và có thể được điện thoại tự sao lưu lên đám mây. Chỉ bật khi thật cần, tắt lại sau khi chụp xong.'**
  String get captureEnableBody;

  /// No description provided for @captureEnable.
  ///
  /// In vi, this message translates to:
  /// **'Cho phép'**
  String get captureEnable;

  /// No description provided for @externalTitle.
  ///
  /// In vi, this message translates to:
  /// **'Mở {target} trên {domain}?'**
  String externalTitle(String target, String domain);

  /// No description provided for @externalBodyBrowser.
  ///
  /// In vi, this message translates to:
  /// **'Tmy LINK sẽ mở trình duyệt của bạn tới địa chỉ dưới đây. Bạn có thể quay lại Tmy LINK bất cứ lúc nào.'**
  String get externalBodyBrowser;

  /// No description provided for @externalBodyStore.
  ///
  /// In vi, this message translates to:
  /// **'Tmy LINK sẽ mở {store} tới địa chỉ dưới đây. Bạn có thể quay lại Tmy LINK bất cứ lúc nào.'**
  String externalBodyStore(String store);

  /// No description provided for @externalOpen.
  ///
  /// In vi, this message translates to:
  /// **'Mở {target}'**
  String externalOpen(String target);

  /// No description provided for @externalCancel.
  ///
  /// In vi, this message translates to:
  /// **'Huỷ'**
  String get externalCancel;

  /// No description provided for @externalTargetDownload.
  ///
  /// In vi, this message translates to:
  /// **'trang tải về'**
  String get externalTargetDownload;

  /// No description provided for @externalTargetStore.
  ///
  /// In vi, this message translates to:
  /// **'trang cửa hàng'**
  String get externalTargetStore;

  /// No description provided for @attachmentsTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tệp đính kèm'**
  String get attachmentsTitle;

  /// No description provided for @attachmentsHint.
  ///
  /// In vi, this message translates to:
  /// **'Mã hoá, chỉ lưu trên máy này. Nhận PDF (tối đa 30 MB), Word/Excel .docx/.xlsx (20 MB), .doc/.xls (10 MB), ảnh JPG/PNG (10 MB); không nhận tệp có macro.'**
  String get attachmentsHint;

  /// No description provided for @attachmentsUpload.
  ///
  /// In vi, this message translates to:
  /// **'Tải tệp lên'**
  String get attachmentsUpload;

  /// No description provided for @attachmentsEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có tệp nào.'**
  String get attachmentsEmpty;

  /// No description provided for @attachmentsPending.
  ///
  /// In vi, this message translates to:
  /// **'Tệp được lưu cùng văn bản khi bấm Lưu.'**
  String get attachmentsPending;

  /// No description provided for @attachmentsFileType.
  ///
  /// In vi, this message translates to:
  /// **'Tài liệu'**
  String get attachmentsFileType;

  /// No description provided for @attachmentOpen.
  ///
  /// In vi, this message translates to:
  /// **'Mở'**
  String get attachmentOpen;

  /// No description provided for @attachmentSaveAs.
  ///
  /// In vi, this message translates to:
  /// **'Lưu ra máy'**
  String get attachmentSaveAs;

  /// No description provided for @attachmentDelete.
  ///
  /// In vi, this message translates to:
  /// **'Xoá tệp'**
  String get attachmentDelete;

  /// No description provided for @attachmentDeleteConfirm.
  ///
  /// In vi, this message translates to:
  /// **'Xoá tệp \"{name}\"? Không hoàn tác được.'**
  String attachmentDeleteConfirm(String name);

  /// No description provided for @attachmentWarnTitle.
  ///
  /// In vi, this message translates to:
  /// **'Trước khi đính kèm'**
  String get attachmentWarnTitle;

  /// No description provided for @attachmentWarnBody.
  ///
  /// In vi, this message translates to:
  /// **'Không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp được mã hoá trong kho của app và chỉ lưu trên máy này: không đồng bộ sang thiết bị khác, chưa có trong bản sao lưu .tsubak.'**
  String get attachmentWarnBody;

  /// No description provided for @attachmentWarnContinue.
  ///
  /// In vi, this message translates to:
  /// **'Chọn tệp'**
  String get attachmentWarnContinue;

  /// No description provided for @docsDeleteAttachments.
  ///
  /// In vi, this message translates to:
  /// **'{count} tệp đính kèm của văn bản cũng bị xoá vĩnh viễn (chưa có trong bản sao lưu).'**
  String docsDeleteAttachments(int count);

  /// No description provided for @attachmentsSomeFailed.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản đã lưu; {count} tệp không đính kèm được.'**
  String attachmentsSomeFailed(int count);

  /// No description provided for @attachmentAdded.
  ///
  /// In vi, this message translates to:
  /// **'Đã đính kèm {count} tệp.'**
  String attachmentAdded(int count);

  /// No description provided for @errorAttachmentTooLarge.
  ///
  /// In vi, this message translates to:
  /// **'Tệp vượt dung lượng cho phép: PDF tối đa 30 MB; .docx/.xlsx 20 MB; .doc/.xls và ảnh JPG/PNG 10 MB.'**
  String get errorAttachmentTooLarge;

  /// No description provided for @errorAttachmentTooMany.
  ///
  /// In vi, this message translates to:
  /// **'Mỗi văn bản đính kèm tối đa 20 tệp.'**
  String get errorAttachmentTooMany;

  /// No description provided for @errorAttachmentDocumentFull.
  ///
  /// In vi, this message translates to:
  /// **'Tổng tệp đính kèm của một văn bản tối đa 100 MB.'**
  String get errorAttachmentDocumentFull;

  /// No description provided for @errorAttachmentQuota.
  ///
  /// In vi, this message translates to:
  /// **'Đã dùng hết 2 GB dành cho tệp đính kèm trên máy này.'**
  String get errorAttachmentQuota;

  /// No description provided for @errorAttachmentBadType.
  ///
  /// In vi, this message translates to:
  /// **'Chỉ nhận PDF, Word (.docx, .doc), Excel (.xlsx, .xls), ảnh JPG/PNG - đúng nội dung với đuôi tệp, không đặt mật khẩu. Tệp xuất từ phần mềm khác: mở bằng Word/Excel rồi Lưu thành .docx/.xlsx.'**
  String get errorAttachmentBadType;

  /// No description provided for @errorAttachmentActiveContent.
  ///
  /// In vi, this message translates to:
  /// **'Tệp có macro, mã chạy được hoặc tệp nhúng - lưu lại thành bản thường (.docx, .xlsx) hoặc in ra PDF rồi đính kèm.'**
  String get errorAttachmentActiveContent;

  /// No description provided for @errorAttachmentBadName.
  ///
  /// In vi, this message translates to:
  /// **'Tên tệp không hợp lệ.'**
  String get errorAttachmentBadName;

  /// No description provided for @errorAttachmentConfidential.
  ///
  /// In vi, this message translates to:
  /// **'Tên tệp có dấu hiệu văn bản mật - không đính kèm.'**
  String get errorAttachmentConfidential;

  /// No description provided for @errorAttachmentEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Tệp rỗng.'**
  String get errorAttachmentEmpty;

  /// No description provided for @errorAttachmentCorrupt.
  ///
  /// In vi, this message translates to:
  /// **'Tệp đính kèm bị hỏng, không mở được.'**
  String get errorAttachmentCorrupt;

  /// No description provided for @errorAttachmentNotFound.
  ///
  /// In vi, this message translates to:
  /// **'Không tìm thấy tệp đính kèm.'**
  String get errorAttachmentNotFound;

  /// No description provided for @docsTabFollowUp.
  ///
  /// In vi, this message translates to:
  /// **'Đôn đốc'**
  String get docsTabFollowUp;

  /// No description provided for @docsFilterNoDue.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có hạn'**
  String get docsFilterNoDue;

  /// No description provided for @docsFilterInProgress.
  ///
  /// In vi, this message translates to:
  /// **'Đang xử lý'**
  String get docsFilterInProgress;

  /// No description provided for @docsFilterDueWithin.
  ///
  /// In vi, this message translates to:
  /// **'Đến hạn ≤ {days} ngày'**
  String docsFilterDueWithin(int days);

  /// No description provided for @docsFilterOpenAll.
  ///
  /// In vi, this message translates to:
  /// **'Tất cả việc còn mở'**
  String get docsFilterOpenAll;

  /// No description provided for @docsFilterAnyone.
  ///
  /// In vi, this message translates to:
  /// **'Tất cả'**
  String get docsFilterAnyone;

  /// No description provided for @docsFilterDepartment.
  ///
  /// In vi, this message translates to:
  /// **'Phòng chủ trì'**
  String get docsFilterDepartment;

  /// No description provided for @docsFilterAssignee.
  ///
  /// In vi, this message translates to:
  /// **'Chuyên viên'**
  String get docsFilterAssignee;

  /// No description provided for @docsExportTracking.
  ///
  /// In vi, this message translates to:
  /// **'Xuất bảng theo dõi (mẫu đơn vị)'**
  String get docsExportTracking;

  /// No description provided for @trackingTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xuất bảng theo dõi, đôn đốc'**
  String get trackingTitle;

  /// No description provided for @trackingPeriod.
  ///
  /// In vi, this message translates to:
  /// **'Kỳ theo dõi'**
  String get trackingPeriod;

  /// No description provided for @trackingMonth.
  ///
  /// In vi, this message translates to:
  /// **'Tháng'**
  String get trackingMonth;

  /// No description provided for @trackingQuarter.
  ///
  /// In vi, this message translates to:
  /// **'Quý'**
  String get trackingQuarter;

  /// No description provided for @trackingYear.
  ///
  /// In vi, this message translates to:
  /// **'Năm'**
  String get trackingYear;

  /// No description provided for @trackingMonthValue.
  ///
  /// In vi, this message translates to:
  /// **'Tháng {month}'**
  String trackingMonthValue(int month);

  /// No description provided for @trackingQuarterValue.
  ///
  /// In vi, this message translates to:
  /// **'Quý {quarter}'**
  String trackingQuarterValue(int quarter);

  /// No description provided for @trackingHint.
  ///
  /// In vi, this message translates to:
  /// **'Mỗi chuyên viên một trang tính; theo bộ lọc đang chọn. Tên đơn vị đặt trong Cài đặt.'**
  String get trackingHint;

  /// No description provided for @trackingExport.
  ///
  /// In vi, this message translates to:
  /// **'Xuất'**
  String get trackingExport;

  /// No description provided for @unitModeSection.
  ///
  /// In vi, this message translates to:
  /// **'Chế độ Đơn vị (thử nghiệm)'**
  String get unitModeSection;

  /// No description provided for @unitModeEntry.
  ///
  /// In vi, this message translates to:
  /// **'Kích hoạt tài khoản đơn vị'**
  String get unitModeEntry;

  /// No description provided for @unitModeEntryHelp.
  ///
  /// In vi, this message translates to:
  /// **'Dùng mã hoặc mã QR quản trị đơn vị cấp. Bản thử nghiệm: chỉ máy chủ thử, dữ liệu giả.'**
  String get unitModeEntryHelp;

  /// No description provided for @unitModeActiveEntry.
  ///
  /// In vi, this message translates to:
  /// **'Đã kích hoạt: {unitName}'**
  String unitModeActiveEntry(String unitName);

  /// No description provided for @unitActivateTitle.
  ///
  /// In vi, this message translates to:
  /// **'Kích hoạt chế độ Đơn vị'**
  String get unitActivateTitle;

  /// No description provided for @unitActivateIntro.
  ///
  /// In vi, this message translates to:
  /// **'Nhập mã kích hoạt 12 ký tự quản trị đơn vị cấp cho bạn, hoặc dán liên kết kích hoạt. Mỗi mã dùng một lần, hết hạn sau 24 giờ.'**
  String get unitActivateIntro;

  /// No description provided for @unitCodeLabel.
  ///
  /// In vi, this message translates to:
  /// **'Mã kích hoạt'**
  String get unitCodeLabel;

  /// No description provided for @unitCodeHint.
  ///
  /// In vi, this message translates to:
  /// **'XXXX-XXXX-XXXX'**
  String get unitCodeHint;

  /// No description provided for @unitCodeInvalid.
  ///
  /// In vi, this message translates to:
  /// **'Mã gồm 12 chữ và số (có thể có gạch ngang), hoặc là liên kết kích hoạt.'**
  String get unitCodeInvalid;

  /// No description provided for @unitScanQr.
  ///
  /// In vi, this message translates to:
  /// **'Quét mã QR kích hoạt'**
  String get unitScanQr;

  /// No description provided for @unitScanHelp.
  ///
  /// In vi, this message translates to:
  /// **'Đưa mã QR kích hoạt vào khung hình.'**
  String get unitScanHelp;

  /// No description provided for @unitActivateAction.
  ///
  /// In vi, this message translates to:
  /// **'Kích hoạt'**
  String get unitActivateAction;

  /// No description provided for @unitActivating.
  ///
  /// In vi, this message translates to:
  /// **'Đang tạo khoá thiết bị và kích hoạt…'**
  String get unitActivating;

  /// No description provided for @unitNeedLockTitle.
  ///
  /// In vi, this message translates to:
  /// **'Cần đặt mã PIN khoá app'**
  String get unitNeedLockTitle;

  /// No description provided for @unitNeedLockBody.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu đơn vị chỉ mở trên máy có khoá app. Đặt mã PIN trước khi kích hoạt.'**
  String get unitNeedLockBody;

  /// No description provided for @unitSetPin.
  ///
  /// In vi, this message translates to:
  /// **'Đặt mã PIN'**
  String get unitSetPin;

  /// No description provided for @unitConfirmTitle.
  ///
  /// In vi, this message translates to:
  /// **'Kiểm tra thông tin'**
  String get unitConfirmTitle;

  /// No description provided for @unitConfirmBody.
  ///
  /// In vi, this message translates to:
  /// **'Máy này vừa được gắn với tài khoản dưới đây. Đúng là bạn?'**
  String get unitConfirmBody;

  /// No description provided for @unitFullName.
  ///
  /// In vi, this message translates to:
  /// **'Họ tên'**
  String get unitFullName;

  /// No description provided for @unitUnitName.
  ///
  /// In vi, this message translates to:
  /// **'Đơn vị'**
  String get unitUnitName;

  /// No description provided for @unitConfirmYes.
  ///
  /// In vi, this message translates to:
  /// **'Đúng, hoàn tất'**
  String get unitConfirmYes;

  /// No description provided for @unitConfirmNo.
  ///
  /// In vi, this message translates to:
  /// **'Không phải tôi'**
  String get unitConfirmNo;

  /// No description provided for @unitNotMeDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã xoá kích hoạt trên máy này. Báo quản trị đơn vị thu hồi thiết bị và cấp mã mới.'**
  String get unitNotMeDone;

  /// No description provided for @unitActivatedInfo.
  ///
  /// In vi, this message translates to:
  /// **'Đã kích hoạt chế độ Đơn vị.'**
  String get unitActivatedInfo;

  /// No description provided for @unitKeyHardware.
  ///
  /// In vi, this message translates to:
  /// **'Khoá thiết bị nằm trong chip bảo mật của máy.'**
  String get unitKeyHardware;

  /// No description provided for @unitKeySoftware.
  ///
  /// In vi, this message translates to:
  /// **'Máy không có chip bảo mật dùng được: khoá thiết bị được bảo vệ bằng tài khoản Windows.'**
  String get unitKeySoftware;

  /// No description provided for @unitLeave.
  ///
  /// In vi, this message translates to:
  /// **'Rời đơn vị trên máy này'**
  String get unitLeave;

  /// No description provided for @unitLeaveTitle.
  ///
  /// In vi, this message translates to:
  /// **'Rời đơn vị trên máy này?'**
  String get unitLeaveTitle;

  /// No description provided for @unitLeaveBody.
  ///
  /// In vi, this message translates to:
  /// **'Bản sao dữ liệu đơn vị và khoá thiết bị trên máy này bị xoá, kể cả thao tác và tệp chưa gửi hoặc bị từ chối; dữ liệu trên máy chủ không đổi. Muốn dùng lại cần mã kích hoạt mới. Báo quản trị đơn vị thu hồi thiết bị.'**
  String get unitLeaveBody;

  /// No description provided for @unitLeaveUnsentUnknown.
  ///
  /// In vi, this message translates to:
  /// **'Có thể còn thao tác hoặc tệp chưa gửi lên máy chủ. Rời đơn vị bây giờ thì các mục đó mất hẳn.'**
  String get unitLeaveUnsentUnknown;

  /// No description provided for @unitLeaveUnsent.
  ///
  /// In vi, this message translates to:
  /// **'Còn {count} thao tác hoặc tệp chưa gửi lên máy chủ. Rời đơn vị bây giờ thì các mục này mất hẳn.'**
  String unitLeaveUnsent(int count);

  /// No description provided for @unitLeft.
  ///
  /// In vi, this message translates to:
  /// **'Đã rời đơn vị trên máy này.'**
  String get unitLeft;

  /// No description provided for @unitErrCode.
  ///
  /// In vi, this message translates to:
  /// **'Mã không đúng, đã dùng hoặc đã hết hạn. Xin quản trị đơn vị cấp mã mới.'**
  String get unitErrCode;

  /// No description provided for @unitErrTooManyDevices.
  ///
  /// In vi, this message translates to:
  /// **'Tài khoản đã có đủ số thiết bị. Nhờ quản trị đơn vị thu hồi một thiết bị cũ.'**
  String get unitErrTooManyDevices;

  /// No description provided for @unitErrRateLimited.
  ///
  /// In vi, this message translates to:
  /// **'Thử quá nhiều lần. Chờ 15 phút rồi thử lại.'**
  String get unitErrRateLimited;

  /// No description provided for @unitErrNetwork.
  ///
  /// In vi, this message translates to:
  /// **'Không kết nối được máy chủ đơn vị. Kiểm tra mạng rồi thử lại.'**
  String get unitErrNetwork;

  /// No description provided for @unitErrNoLockScreen.
  ///
  /// In vi, this message translates to:
  /// **'Máy chưa đặt màn khoá (mã PIN, hình vẽ hoặc mật khẩu). Đặt màn khoá trong Cài đặt của máy rồi thử lại.'**
  String get unitErrNoLockScreen;

  /// No description provided for @unitErrKeyStore.
  ///
  /// In vi, this message translates to:
  /// **'Kho khoá của máy báo lỗi, chưa tạo được khoá thiết bị.'**
  String get unitErrKeyStore;

  /// No description provided for @unitErrGeneric.
  ///
  /// In vi, this message translates to:
  /// **'Chưa kích hoạt được ({code}). Thử lại sau.'**
  String unitErrGeneric(String code);

  /// No description provided for @unitLockRequired.
  ///
  /// In vi, this message translates to:
  /// **'Đang dùng chế độ Đơn vị nên không tắt được khoá app. Rời đơn vị trên máy này trước nếu muốn tắt.'**
  String get unitLockRequired;

  /// No description provided for @unitErrSavedServerOnly.
  ///
  /// In vi, this message translates to:
  /// **'Máy chủ đã nhận kích hoạt nhưng máy này không lưu được. Nhờ quản trị đơn vị thu hồi thiết bị này rồi cấp mã mới.'**
  String get unitErrSavedServerOnly;

  /// No description provided for @unitErrBadKey.
  ///
  /// In vi, this message translates to:
  /// **'Máy chủ không nhận khoá thiết bị của máy này. Thử lại; vẫn lỗi thì báo quản trị đơn vị.'**
  String get unitErrBadKey;

  /// No description provided for @uwModeLocal.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy'**
  String get uwModeLocal;

  /// No description provided for @uwModeLocalLong.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy (sổ riêng của máy này)'**
  String get uwModeLocalLong;

  /// No description provided for @uwModeUnitNamed.
  ///
  /// In vi, this message translates to:
  /// **'Đơn vị: {unitName}'**
  String uwModeUnitNamed(String unitName);

  /// No description provided for @uwModeSwitch.
  ///
  /// In vi, this message translates to:
  /// **'Chuyển chế độ'**
  String get uwModeSwitch;

  /// No description provided for @uwNavOverview.
  ///
  /// In vi, this message translates to:
  /// **'Trễ hạn'**
  String get uwNavOverview;

  /// No description provided for @uwNavDeptWork.
  ///
  /// In vi, this message translates to:
  /// **'Việc của bộ phận'**
  String get uwNavDeptWork;

  /// No description provided for @uwNavRegistry.
  ///
  /// In vi, this message translates to:
  /// **'Sổ đăng ký'**
  String get uwNavRegistry;

  /// No description provided for @uwNavMyWork.
  ///
  /// In vi, this message translates to:
  /// **'Việc của tôi'**
  String get uwNavMyWork;

  /// No description provided for @uwNavHome.
  ///
  /// In vi, this message translates to:
  /// **'Trang chính'**
  String get uwNavHome;

  /// No description provided for @uwNavDocuments.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản đơn vị'**
  String get uwNavDocuments;

  /// No description provided for @uwStatusOnline.
  ///
  /// In vi, this message translates to:
  /// **'Đã kết nối'**
  String get uwStatusOnline;

  /// No description provided for @uwStatusConnecting.
  ///
  /// In vi, this message translates to:
  /// **'Đang kết nối…'**
  String get uwStatusConnecting;

  /// No description provided for @uwStatusOffline.
  ///
  /// In vi, this message translates to:
  /// **'Ngoại tuyến'**
  String get uwStatusOffline;

  /// No description provided for @uwStatusSendPaused.
  ///
  /// In vi, this message translates to:
  /// **'Tạm hoãn gửi'**
  String get uwStatusSendPaused;

  /// No description provided for @uwStatusPaused.
  ///
  /// In vi, this message translates to:
  /// **'Tạm dừng đồng bộ'**
  String get uwStatusPaused;

  /// No description provided for @uwUnsentShort.
  ///
  /// In vi, this message translates to:
  /// **'{count} chưa gửi'**
  String uwUnsentShort(int count);

  /// No description provided for @uwUnsentCount.
  ///
  /// In vi, this message translates to:
  /// **'Thao tác chưa gửi: {count}'**
  String uwUnsentCount(int count);

  /// No description provided for @uwSyncTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ đơn vị'**
  String get uwSyncTitle;

  /// No description provided for @uwSyncOnlineBody.
  ///
  /// In vi, this message translates to:
  /// **'Thay đổi của người khác tới ngay; thao tác của bạn gửi lên máy chủ đơn vị ngay khi bấm.'**
  String get uwSyncOnlineBody;

  /// No description provided for @uwSyncDayLimitBody.
  ///
  /// In vi, this message translates to:
  /// **'Máy này hoặc cả đơn vị đã hết lượt gửi trong ngày. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi trong khoảng 7 đến 8 giờ sáng hôm sau, khi app đang mở. Bạn vẫn nhận việc mới bình thường.'**
  String get uwSyncDayLimitBody;

  /// No description provided for @uwSyncSendPausedBody.
  ///
  /// In vi, this message translates to:
  /// **'Vừa có nhiều thao tác gửi cùng lúc nên phần còn lại phải chờ. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi sau ít phút.'**
  String get uwSyncSendPausedBody;

  /// No description provided for @uwSyncConnectingBody.
  ///
  /// In vi, this message translates to:
  /// **'Đang nối tới máy chủ đơn vị.'**
  String get uwSyncConnectingBody;

  /// No description provided for @uwSyncKeyBusyBody.
  ///
  /// In vi, this message translates to:
  /// **'Khoá thiết bị trên máy này tạm thời chưa dùng được nên chưa nối được máy chủ. App tự thử lại; nếu kéo dài, hãy khởi động lại máy. Thao tác của bạn vẫn được giữ ở mục Chưa gửi. Khởi động lại vẫn không được thì báo quản trị đơn vị; rời đơn vị rồi kích hoạt lại là cách cuối cùng vì mất các mục chưa gửi.'**
  String get uwSyncKeyBusyBody;

  /// No description provided for @uwSyncOfflineBody.
  ///
  /// In vi, this message translates to:
  /// **'Chưa kết nối được máy chủ đơn vị. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi khi có mạng.'**
  String get uwSyncOfflineBody;

  /// No description provided for @uwSyncPausedBody.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ đang dừng. Làm theo hướng dẫn ở dải cảnh báo phía trên màn hình.'**
  String get uwSyncPausedBody;

  /// No description provided for @uwSyncRetryIn.
  ///
  /// In vi, this message translates to:
  /// **'Tự thử lại sau {seconds} giây.'**
  String uwSyncRetryIn(int seconds);

  /// No description provided for @uwRejectedTitle.
  ///
  /// In vi, this message translates to:
  /// **'Bị máy chủ từ chối'**
  String get uwRejectedTitle;

  /// No description provided for @uwRetry.
  ///
  /// In vi, this message translates to:
  /// **'Thử lại'**
  String get uwRetry;

  /// No description provided for @uwDiscard.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ'**
  String get uwDiscard;

  /// No description provided for @uwReconnect.
  ///
  /// In vi, this message translates to:
  /// **'Nối lại'**
  String get uwReconnect;

  /// No description provided for @uwClose.
  ///
  /// In vi, this message translates to:
  /// **'Đóng'**
  String get uwClose;

  /// No description provided for @uwActCreate.
  ///
  /// In vi, this message translates to:
  /// **'Nhập văn bản'**
  String get uwActCreate;

  /// No description provided for @uwActRegister.
  ///
  /// In vi, this message translates to:
  /// **'Sửa thông tin sổ'**
  String get uwActRegister;

  /// No description provided for @uwActAssign.
  ///
  /// In vi, this message translates to:
  /// **'Giao việc'**
  String get uwActAssign;

  /// No description provided for @uwActDistribute.
  ///
  /// In vi, this message translates to:
  /// **'Phân phối'**
  String get uwActDistribute;

  /// No description provided for @uwActDelegate.
  ///
  /// In vi, this message translates to:
  /// **'Phân công'**
  String get uwActDelegate;

  /// No description provided for @uwActProgress.
  ///
  /// In vi, this message translates to:
  /// **'Cập nhật tiến độ'**
  String get uwActProgress;

  /// No description provided for @uwActComplete.
  ///
  /// In vi, this message translates to:
  /// **'Hoàn thành'**
  String get uwActComplete;

  /// No description provided for @uwActReopen.
  ///
  /// In vi, this message translates to:
  /// **'Mở lại'**
  String get uwActReopen;

  /// No description provided for @uwActCancel.
  ///
  /// In vi, this message translates to:
  /// **'Huỷ việc'**
  String get uwActCancel;

  /// No description provided for @uwActChangeDue.
  ///
  /// In vi, this message translates to:
  /// **'Đổi hạn'**
  String get uwActChangeDue;

  /// No description provided for @uwActRequestExt.
  ///
  /// In vi, this message translates to:
  /// **'Đề nghị gia hạn'**
  String get uwActRequestExt;

  /// No description provided for @uwActReviewExt.
  ///
  /// In vi, this message translates to:
  /// **'Duyệt gia hạn'**
  String get uwActReviewExt;

  /// No description provided for @uwErrConflict.
  ///
  /// In vi, this message translates to:
  /// **'Người khác vừa sửa cùng nội dung. Xem lại bản mới rồi thử lại hoặc bỏ.'**
  String get uwErrConflict;

  /// No description provided for @uwErrForbidden.
  ///
  /// In vi, this message translates to:
  /// **'Bạn không có quyền làm việc này với văn bản.'**
  String get uwErrForbidden;

  /// No description provided for @uwErrNotFound.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản không còn, hoặc bạn không còn được xem văn bản này.'**
  String get uwErrNotFound;

  /// No description provided for @uwErrBadDate.
  ///
  /// In vi, this message translates to:
  /// **'Ngày hoặc hạn không hợp lệ.'**
  String get uwErrBadDate;

  /// No description provided for @uwErrBadState.
  ///
  /// In vi, this message translates to:
  /// **'Trạng thái văn bản đã đổi nên không làm được việc này nữa.'**
  String get uwErrBadState;

  /// No description provided for @uwErrSensitiveInput.
  ///
  /// In vi, this message translates to:
  /// **'Có dấu hiệu văn bản mật. Sửa lại nội dung thì mới gửi được.'**
  String get uwErrSensitiveInput;

  /// No description provided for @uwErrSensitive.
  ///
  /// In vi, this message translates to:
  /// **'Nội dung có dấu hiệu văn bản mật, không được đưa lên hệ thống.'**
  String get uwErrSensitive;

  /// No description provided for @uwErrBadPerson.
  ///
  /// In vi, this message translates to:
  /// **'Người được chọn không hợp lệ (đã khoá hoặc không thuộc bộ phận).'**
  String get uwErrBadPerson;

  /// No description provided for @uwErrDependency.
  ///
  /// In vi, this message translates to:
  /// **'Thao tác trước đó trên cùng văn bản bị từ chối.'**
  String get uwErrDependency;

  /// No description provided for @uwErrOther.
  ///
  /// In vi, this message translates to:
  /// **'Bị từ chối ({code}).'**
  String uwErrOther(String code);

  /// No description provided for @uwBannerAuth.
  ///
  /// In vi, this message translates to:
  /// **'Cần mở khoá màn hình máy để tiếp tục đồng bộ dữ liệu đơn vị.'**
  String get uwBannerAuth;

  /// No description provided for @uwBannerAuthWeak.
  ///
  /// In vi, this message translates to:
  /// **'Cách mở khoá vừa dùng không đủ mạnh. Dùng mã PIN, hình vẽ, mật khẩu màn khoá hoặc vân tay.'**
  String get uwBannerAuthWeak;

  /// No description provided for @uwReauth.
  ///
  /// In vi, this message translates to:
  /// **'Mở khoá'**
  String get uwReauth;

  /// No description provided for @uwAuthTitle.
  ///
  /// In vi, this message translates to:
  /// **'Mở khoá để đồng bộ'**
  String get uwAuthTitle;

  /// No description provided for @uwAuthReason.
  ///
  /// In vi, this message translates to:
  /// **'Xác nhận là bạn để tiếp tục đồng bộ dữ liệu đơn vị'**
  String get uwAuthReason;

  /// No description provided for @uwBannerKeyLost.
  ///
  /// In vi, this message translates to:
  /// **'Khoá thiết bị không còn dùng được (màn khoá của máy vừa đổi). Rời đơn vị trên máy này rồi xin quản trị đơn vị mã kích hoạt mới.'**
  String get uwBannerKeyLost;

  /// No description provided for @uwBannerKeyMissing.
  ///
  /// In vi, this message translates to:
  /// **'Không tìm thấy khoá thiết bị trên máy này. Bấm Thử lại; vẫn không được thì khởi động lại máy, sau cùng mới rời đơn vị và xin mã kích hoạt mới.'**
  String get uwBannerKeyMissing;

  /// No description provided for @uwBannerReplaced.
  ///
  /// In vi, this message translates to:
  /// **'Máy này vừa mở đồng bộ ở một phiên khác nên phiên này tạm dừng.'**
  String get uwBannerReplaced;

  /// No description provided for @uwBannerUpdateApp.
  ///
  /// In vi, this message translates to:
  /// **'Cần cập nhật app để tiếp tục đồng bộ với máy chủ đơn vị.'**
  String get uwBannerUpdateApp;

  /// No description provided for @uwBannerFailed.
  ///
  /// In vi, this message translates to:
  /// **'Đồng bộ dừng do lỗi ({code}).'**
  String uwBannerFailed(String code);

  /// No description provided for @uwBannerRejected.
  ///
  /// In vi, this message translates to:
  /// **'{count} thao tác bị máy chủ từ chối.'**
  String uwBannerRejected(int count);

  /// No description provided for @uwSeeDetails.
  ///
  /// In vi, this message translates to:
  /// **'Xem'**
  String get uwSeeDetails;

  /// No description provided for @uwRevokedNotice.
  ///
  /// In vi, this message translates to:
  /// **'Máy này đã bị thu hồi khỏi đơn vị. Dữ liệu đơn vị trên máy đã xoá; app về chế độ Trên máy.'**
  String get uwRevokedNotice;

  /// No description provided for @uwRevokedNoticeUnsent.
  ///
  /// In vi, this message translates to:
  /// **'Máy này đã bị thu hồi khỏi đơn vị. Dữ liệu đơn vị trên máy đã xoá, trong đó có {count} thao tác hoặc tệp chưa kịp gửi; app về chế độ Trên máy.'**
  String uwRevokedNoticeUnsent(int count);

  /// No description provided for @uwLoading.
  ///
  /// In vi, this message translates to:
  /// **'Đang tải dữ liệu đơn vị…'**
  String get uwLoading;

  /// No description provided for @uwLoadError.
  ///
  /// In vi, this message translates to:
  /// **'Không đọc được dữ liệu đơn vị ({error}).'**
  String uwLoadError(String error);

  /// No description provided for @uwKpiOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn'**
  String get uwKpiOverdue;

  /// No description provided for @uwKpiDueSoon.
  ///
  /// In vi, this message translates to:
  /// **'Đến hạn trong {days} ngày'**
  String uwKpiDueSoon(int days);

  /// No description provided for @uwKpiWaitingExt.
  ///
  /// In vi, this message translates to:
  /// **'Chờ duyệt gia hạn'**
  String get uwKpiWaitingExt;

  /// No description provided for @uwKpiUnassigned.
  ///
  /// In vi, this message translates to:
  /// **'Chưa giao'**
  String get uwKpiUnassigned;

  /// No description provided for @uwDeptTable.
  ///
  /// In vi, this message translates to:
  /// **'Theo bộ phận'**
  String get uwDeptTable;

  /// No description provided for @uwColDept.
  ///
  /// In vi, this message translates to:
  /// **'Bộ phận'**
  String get uwColDept;

  /// No description provided for @uwColOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn'**
  String get uwColOverdue;

  /// No description provided for @uwColDueSoon.
  ///
  /// In vi, this message translates to:
  /// **'Sắp hạn'**
  String get uwColDueSoon;

  /// No description provided for @uwColOpen.
  ///
  /// In vi, this message translates to:
  /// **'Đang làm'**
  String get uwColOpen;

  /// No description provided for @uwNoDepts.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có bộ phận nào trong phạm vi của bạn.'**
  String get uwNoDepts;

  /// No description provided for @uwRegistryIncoming.
  ///
  /// In vi, this message translates to:
  /// **'Đến'**
  String get uwRegistryIncoming;

  /// No description provided for @uwRegistryOutgoing.
  ///
  /// In vi, this message translates to:
  /// **'Đi'**
  String get uwRegistryOutgoing;

  /// No description provided for @uwNewDoc.
  ///
  /// In vi, this message translates to:
  /// **'Nhập văn bản'**
  String get uwNewDoc;

  /// No description provided for @uwRegistryEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Sổ chưa có văn bản nào.'**
  String get uwRegistryEmpty;

  /// No description provided for @uwNeedsDistribution.
  ///
  /// In vi, this message translates to:
  /// **'Chờ phân phối: {count}'**
  String uwNeedsDistribution(int count);

  /// No description provided for @uwGroupOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn'**
  String get uwGroupOverdue;

  /// No description provided for @uwGroupSoon.
  ///
  /// In vi, this message translates to:
  /// **'Sắp đến hạn'**
  String get uwGroupSoon;

  /// No description provided for @uwGroupDoing.
  ///
  /// In vi, this message translates to:
  /// **'Đang làm'**
  String get uwGroupDoing;

  /// No description provided for @uwGroupDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã xong'**
  String get uwGroupDone;

  /// No description provided for @uwMyWorkEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có việc nào giao cho bạn.'**
  String get uwMyWorkEmpty;

  /// No description provided for @uwAdminInfo.
  ///
  /// In vi, this message translates to:
  /// **'Tài khoản quản trị đơn vị không xem văn bản. Quản lý tài khoản và thiết bị trên trang quản trị đơn vị.'**
  String get uwAdminInfo;

  /// No description provided for @uwUnknownRole.
  ///
  /// In vi, this message translates to:
  /// **'Chưa nhận đủ thông tin tài khoản từ máy chủ đơn vị. Chờ đồng bộ xong.'**
  String get uwUnknownRole;

  /// No description provided for @uwSearchHint.
  ///
  /// In vi, this message translates to:
  /// **'Tìm số ký hiệu, trích yếu'**
  String get uwSearchHint;

  /// No description provided for @uwFilterAll.
  ///
  /// In vi, this message translates to:
  /// **'Tất cả'**
  String get uwFilterAll;

  /// No description provided for @uwFilterMine.
  ///
  /// In vi, this message translates to:
  /// **'Của tôi'**
  String get uwFilterMine;

  /// No description provided for @uwFilterDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã xong'**
  String get uwFilterDone;

  /// No description provided for @uwFilterDeptChip.
  ///
  /// In vi, this message translates to:
  /// **'Bộ phận: {name}'**
  String uwFilterDeptChip(String name);

  /// No description provided for @uwDocsEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Không có văn bản nào khớp.'**
  String get uwDocsEmpty;

  /// No description provided for @uwSelectHint.
  ///
  /// In vi, this message translates to:
  /// **'Chọn một văn bản để xem chi tiết.'**
  String get uwSelectHint;

  /// No description provided for @uwUnsentTag.
  ///
  /// In vi, this message translates to:
  /// **'Chưa gửi'**
  String get uwUnsentTag;

  /// No description provided for @uwRejectedTag.
  ///
  /// In vi, this message translates to:
  /// **'Bị từ chối'**
  String get uwRejectedTag;

  /// No description provided for @uwDue.
  ///
  /// In vi, this message translates to:
  /// **'Hạn {date}'**
  String uwDue(String date);

  /// No description provided for @uwNoDue.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có hạn'**
  String get uwNoDue;

  /// No description provided for @uwOverdueDays.
  ///
  /// In vi, this message translates to:
  /// **'Quá hạn {days} ngày'**
  String uwOverdueDays(int days);

  /// No description provided for @uwUrgent.
  ///
  /// In vi, this message translates to:
  /// **'Khẩn'**
  String get uwUrgent;

  /// No description provided for @uwFlash.
  ///
  /// In vi, this message translates to:
  /// **'Hoả tốc'**
  String get uwFlash;

  /// No description provided for @uwUrgencyLabel.
  ///
  /// In vi, this message translates to:
  /// **'Độ khẩn'**
  String get uwUrgencyLabel;

  /// No description provided for @uwUrgencyNormal.
  ///
  /// In vi, this message translates to:
  /// **'Thường'**
  String get uwUrgencyNormal;

  /// No description provided for @uwNoNumber.
  ///
  /// In vi, this message translates to:
  /// **'(Chưa có số)'**
  String get uwNoNumber;

  /// No description provided for @uwDocTitle.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản'**
  String get uwDocTitle;

  /// No description provided for @uwStateFresh.
  ///
  /// In vi, this message translates to:
  /// **'Mới'**
  String get uwStateFresh;

  /// No description provided for @uwStateDoing.
  ///
  /// In vi, this message translates to:
  /// **'Đang xử lý'**
  String get uwStateDoing;

  /// No description provided for @uwStateDone.
  ///
  /// In vi, this message translates to:
  /// **'Hoàn thành'**
  String get uwStateDone;

  /// No description provided for @uwStateCancelled.
  ///
  /// In vi, this message translates to:
  /// **'Đã huỷ'**
  String get uwStateCancelled;

  /// No description provided for @uwLocalOnlyNote.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản mới nhập trên máy này, chưa lên máy chủ. Các thao tác khác mở sau khi gửi xong.'**
  String get uwLocalOnlyNote;

  /// No description provided for @uwSectionRegistry.
  ///
  /// In vi, this message translates to:
  /// **'Thông tin sổ'**
  String get uwSectionRegistry;

  /// No description provided for @uwSectionAssignment.
  ///
  /// In vi, this message translates to:
  /// **'Giao việc'**
  String get uwSectionAssignment;

  /// No description provided for @uwSectionProgress.
  ///
  /// In vi, this message translates to:
  /// **'Tiến độ'**
  String get uwSectionProgress;

  /// No description provided for @uwFieldDirection.
  ///
  /// In vi, this message translates to:
  /// **'Loại'**
  String get uwFieldDirection;

  /// No description provided for @uwFieldNumber.
  ///
  /// In vi, this message translates to:
  /// **'Số, ký hiệu'**
  String get uwFieldNumber;

  /// No description provided for @uwFieldIssuer.
  ///
  /// In vi, this message translates to:
  /// **'Cơ quan ban hành'**
  String get uwFieldIssuer;

  /// No description provided for @uwFieldIssued.
  ///
  /// In vi, this message translates to:
  /// **'Ngày ban hành'**
  String get uwFieldIssued;

  /// No description provided for @uwFieldReceived.
  ///
  /// In vi, this message translates to:
  /// **'Ngày đến'**
  String get uwFieldReceived;

  /// No description provided for @uwFieldSummary.
  ///
  /// In vi, this message translates to:
  /// **'Trích yếu'**
  String get uwFieldSummary;

  /// No description provided for @uwFieldRegistryNote.
  ///
  /// In vi, this message translates to:
  /// **'Ghi chú sổ'**
  String get uwFieldRegistryNote;

  /// No description provided for @uwFieldLeader.
  ///
  /// In vi, this message translates to:
  /// **'Lãnh đạo chỉ đạo'**
  String get uwFieldLeader;

  /// No description provided for @uwFieldInstruction.
  ///
  /// In vi, this message translates to:
  /// **'Ý kiến chỉ đạo'**
  String get uwFieldInstruction;

  /// No description provided for @uwFieldLeadDept.
  ///
  /// In vi, this message translates to:
  /// **'Bộ phận chủ trì'**
  String get uwFieldLeadDept;

  /// No description provided for @uwFieldLeadPerson.
  ///
  /// In vi, this message translates to:
  /// **'Người chủ trì'**
  String get uwFieldLeadPerson;

  /// No description provided for @uwFieldSupportDepts.
  ///
  /// In vi, this message translates to:
  /// **'Bộ phận phối hợp'**
  String get uwFieldSupportDepts;

  /// No description provided for @uwFieldSupportPeople.
  ///
  /// In vi, this message translates to:
  /// **'Người phối hợp'**
  String get uwFieldSupportPeople;

  /// No description provided for @uwFieldDue.
  ///
  /// In vi, this message translates to:
  /// **'Hạn xử lý'**
  String get uwFieldDue;

  /// No description provided for @uwFieldExpected.
  ///
  /// In vi, this message translates to:
  /// **'Kết quả dự kiến'**
  String get uwFieldExpected;

  /// No description provided for @uwFieldProgress.
  ///
  /// In vi, this message translates to:
  /// **'Tiến độ'**
  String get uwFieldProgress;

  /// No description provided for @uwFieldProgressNote.
  ///
  /// In vi, this message translates to:
  /// **'Ghi chú tiến độ'**
  String get uwFieldProgressNote;

  /// No description provided for @uwFieldDoneOn.
  ///
  /// In vi, this message translates to:
  /// **'Ngày hoàn thành'**
  String get uwFieldDoneOn;

  /// No description provided for @uwFieldResult.
  ///
  /// In vi, this message translates to:
  /// **'Kết quả'**
  String get uwFieldResult;

  /// No description provided for @uwExtTitle.
  ///
  /// In vi, this message translates to:
  /// **'Gia hạn'**
  String get uwExtTitle;

  /// No description provided for @uwExtLine.
  ///
  /// In vi, this message translates to:
  /// **'{name} đề nghị hạn mới {date}'**
  String uwExtLine(String name, String date);

  /// No description provided for @uwExtCurrentDue.
  ///
  /// In vi, this message translates to:
  /// **'Hạn hiện tại: {date}'**
  String uwExtCurrentDue(String date);

  /// No description provided for @uwExtWaiting.
  ///
  /// In vi, this message translates to:
  /// **'Chờ duyệt'**
  String get uwExtWaiting;

  /// No description provided for @uwExtApproved.
  ///
  /// In vi, this message translates to:
  /// **'Đã đồng ý'**
  String get uwExtApproved;

  /// No description provided for @uwExtRejected.
  ///
  /// In vi, this message translates to:
  /// **'Đã từ chối'**
  String get uwExtRejected;

  /// No description provided for @uwExtApprove.
  ///
  /// In vi, this message translates to:
  /// **'Đồng ý'**
  String get uwExtApprove;

  /// No description provided for @uwExtReject.
  ///
  /// In vi, this message translates to:
  /// **'Từ chối'**
  String get uwExtReject;

  /// No description provided for @uwExtNewDue.
  ///
  /// In vi, this message translates to:
  /// **'Hạn đề nghị'**
  String get uwExtNewDue;

  /// No description provided for @uwExtReason.
  ///
  /// In vi, this message translates to:
  /// **'Lý do'**
  String get uwExtReason;

  /// No description provided for @uwReopenBody.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản quay lại trạng thái đang xử lý.'**
  String get uwReopenBody;

  /// No description provided for @uwCancelBody.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản bị huỷ việc. Chỉ lãnh đạo mở lại được.'**
  String get uwCancelBody;

  /// No description provided for @uwNobody.
  ///
  /// In vi, this message translates to:
  /// **'(Chưa chọn)'**
  String get uwNobody;

  /// No description provided for @uwUnknownPerson.
  ///
  /// In vi, this message translates to:
  /// **'(Không rõ người này)'**
  String get uwUnknownPerson;

  /// No description provided for @uwModeStopped.
  ///
  /// In vi, this message translates to:
  /// **'Chế độ Đơn vị đã dừng trên máy này nên thao tác chưa được ghi.'**
  String get uwModeStopped;

  /// No description provided for @uwDeptLockedHasPerson.
  ///
  /// In vi, this message translates to:
  /// **'Đã có người chủ trì - nhờ lãnh đạo giao lại nếu cần đổi bộ phận chủ trì.'**
  String get uwDeptLockedHasPerson;

  /// No description provided for @uwPickDate.
  ///
  /// In vi, this message translates to:
  /// **'Chọn ngày'**
  String get uwPickDate;

  /// No description provided for @uwRequired.
  ///
  /// In vi, this message translates to:
  /// **'Bắt buộc nhập'**
  String get uwRequired;

  /// No description provided for @uwSave.
  ///
  /// In vi, this message translates to:
  /// **'Lưu'**
  String get uwSave;

  /// No description provided for @uwCancelAction.
  ///
  /// In vi, this message translates to:
  /// **'Huỷ'**
  String get uwCancelAction;

  /// No description provided for @uwQueued.
  ///
  /// In vi, this message translates to:
  /// **'Đã ghi thao tác. Thao tác tự gửi lên máy chủ đơn vị khi có mạng.'**
  String get uwQueued;

  /// No description provided for @uwActNudge.
  ///
  /// In vi, this message translates to:
  /// **'Đôn đốc'**
  String get uwActNudge;

  /// No description provided for @uwActSeen.
  ///
  /// In vi, this message translates to:
  /// **'Đã xem'**
  String get uwActSeen;

  /// No description provided for @uwActReply.
  ///
  /// In vi, this message translates to:
  /// **'Phản hồi'**
  String get uwActReply;

  /// No description provided for @uwActTrash.
  ///
  /// In vi, this message translates to:
  /// **'Xoá'**
  String get uwActTrash;

  /// No description provided for @uwActRestore.
  ///
  /// In vi, this message translates to:
  /// **'Khôi phục'**
  String get uwActRestore;

  /// No description provided for @uwActPurge.
  ///
  /// In vi, this message translates to:
  /// **'Xoá hẳn'**
  String get uwActPurge;

  /// No description provided for @uwErrPurgeLimit.
  ///
  /// In vi, this message translates to:
  /// **'Bạn đã xoá hẳn 20 văn bản trong 24 giờ qua. Thử lại vào ngày mai.'**
  String get uwErrPurgeLimit;

  /// No description provided for @uwUndo.
  ///
  /// In vi, this message translates to:
  /// **'Hoàn tác'**
  String get uwUndo;

  /// No description provided for @uwTrashed.
  ///
  /// In vi, this message translates to:
  /// **'{count, plural, =1{Đã chuyển văn bản vào thùng rác.} other{Đã chuyển {count} văn bản vào thùng rác.}}'**
  String uwTrashed(int count);

  /// No description provided for @uwFieldShared.
  ///
  /// In vi, this message translates to:
  /// **'Chia sẻ cho'**
  String get uwFieldShared;

  /// No description provided for @uwFieldState.
  ///
  /// In vi, this message translates to:
  /// **'Trạng thái'**
  String get uwFieldState;

  /// No description provided for @uwHistTitle.
  ///
  /// In vi, this message translates to:
  /// **'Lịch sử sửa'**
  String get uwHistTitle;

  /// No description provided for @uwHistNote.
  ///
  /// In vi, this message translates to:
  /// **'Mới nhất ở trên. Danh sách lấy từ máy chủ đơn vị, không lưu trên máy này.'**
  String get uwHistNote;

  /// No description provided for @uwHistEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có lần sửa nào được ghi lại.'**
  String get uwHistEmpty;

  /// No description provided for @uwHistFailed.
  ///
  /// In vi, this message translates to:
  /// **'Chưa lấy được lịch sử sửa'**
  String get uwHistFailed;

  /// No description provided for @uwHistMore.
  ///
  /// In vi, this message translates to:
  /// **'Xem các lần sửa cũ hơn'**
  String get uwHistMore;

  /// No description provided for @uwHistEmptyValue.
  ///
  /// In vi, this message translates to:
  /// **'(trống)'**
  String get uwHistEmptyValue;

  /// No description provided for @uwHistGone.
  ///
  /// In vi, this message translates to:
  /// **'(không còn trong danh bạ)'**
  String get uwHistGone;

  /// No description provided for @uwHistFile.
  ///
  /// In vi, this message translates to:
  /// **'Tệp'**
  String get uwHistFile;

  /// No description provided for @uwHistFileAdded.
  ///
  /// In vi, this message translates to:
  /// **'Đính kèm tệp'**
  String get uwHistFileAdded;

  /// No description provided for @uwHistExtUntil.
  ///
  /// In vi, this message translates to:
  /// **'Hạn đề nghị'**
  String get uwHistExtUntil;

  /// No description provided for @uwHistExtReason.
  ///
  /// In vi, this message translates to:
  /// **'Lý do gia hạn'**
  String get uwHistExtReason;

  /// No description provided for @registryTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xuất sổ đăng ký văn bản'**
  String get registryTitle;

  /// No description provided for @registryByReceived.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản có ngày đến trong khoảng'**
  String get registryByReceived;

  /// No description provided for @registryByIssued.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản có ngày ban hành trong khoảng'**
  String get registryByIssued;

  /// No description provided for @registryFrom.
  ///
  /// In vi, this message translates to:
  /// **'Từ'**
  String get registryFrom;

  /// No description provided for @registryTo.
  ///
  /// In vi, this message translates to:
  /// **'Đến'**
  String get registryTo;

  /// No description provided for @registryCount.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản vào sổ'**
  String registryCount(int n);

  /// No description provided for @registryNoReceived.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản chưa ghi ngày đến nên không vào sổ.'**
  String registryNoReceived(int n);

  /// No description provided for @registryNoIssued.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản chưa ghi ngày ban hành nên không vào sổ.'**
  String registryNoIssued(int n);

  /// No description provided for @registryUnsent.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản chưa gửi lên máy chủ nên không vào sổ.'**
  String registryUnsent(int n);

  /// No description provided for @registryOtherOutgoing.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản đi đã chọn thuộc sổ đi, cần xuất riêng.'**
  String registryOtherOutgoing(int n);

  /// No description provided for @registryOtherIncoming.
  ///
  /// In vi, this message translates to:
  /// **'{n} văn bản đến đã chọn thuộc sổ đến, cần xuất riêng.'**
  String registryOtherIncoming(int n);

  /// No description provided for @registryBusy.
  ///
  /// In vi, this message translates to:
  /// **'Đang tạo tệp...'**
  String get registryBusy;

  /// No description provided for @registryMissing.
  ///
  /// In vi, this message translates to:
  /// **'Các ký tự sau không in được trong PDF, hiện thành ô vuông: {chars}. Tệp Excel vẫn giữ đủ.'**
  String registryMissing(String chars);

  /// No description provided for @registryMissingMore.
  ///
  /// In vi, this message translates to:
  /// **'Và {n} ký tự khác.'**
  String registryMissingMore(int n);

  /// No description provided for @registryBlankIncoming.
  ///
  /// In vi, this message translates to:
  /// **'Theo mẫu Nghị định 30/2020/NĐ-CP, khổ A4 ngang. Cột Số đến, Ngày chuyển, Ký nhận để trống để ghi tay.'**
  String get registryBlankIncoming;

  /// No description provided for @registryBlankOutgoing.
  ///
  /// In vi, this message translates to:
  /// **'Theo mẫu Nghị định 30/2020/NĐ-CP, khổ A4 ngang. Cột Người ký, Bản lưu, Số lượng bản, Ngày chuyển, Ký nhận để trống để ghi tay.'**
  String get registryBlankOutgoing;

  /// No description provided for @registryExport.
  ///
  /// In vi, this message translates to:
  /// **'Xuất Excel'**
  String get registryExport;

  /// No description provided for @registryExportPdf.
  ///
  /// In vi, this message translates to:
  /// **'Xuất PDF'**
  String get registryExportPdf;

  /// No description provided for @registryDone.
  ///
  /// In vi, this message translates to:
  /// **'Đã lưu sổ đăng ký.'**
  String get registryDone;

  /// No description provided for @uwTrashTitle.
  ///
  /// In vi, this message translates to:
  /// **'Thùng rác'**
  String get uwTrashTitle;

  /// No description provided for @uwTrashFilesTitle.
  ///
  /// In vi, this message translates to:
  /// **'Còn tệp chưa gửi'**
  String get uwTrashFilesTitle;

  /// No description provided for @uwTrashFilesBody.
  ///
  /// In vi, this message translates to:
  /// **'{count} tệp đính kèm chưa tới máy chủ, chỉ có ở máy này. Xoá văn bản thì các tệp đó mất, khôi phục văn bản không lấy lại được.'**
  String uwTrashFilesBody(int count);

  /// No description provided for @uwTrashNote.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản ở đây tự xoá hẳn sau 30 ngày kể từ lúc bị xoá. Danh sách lấy từ máy chủ đơn vị, không lưu trên máy này.'**
  String get uwTrashNote;

  /// No description provided for @uwTrashEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Thùng rác trống.'**
  String get uwTrashEmpty;

  /// No description provided for @uwTrashFailed.
  ///
  /// In vi, this message translates to:
  /// **'Chưa lấy được thùng rác'**
  String get uwTrashFailed;

  /// No description provided for @uwTrashMore.
  ///
  /// In vi, this message translates to:
  /// **'Chỉ hiện 500 văn bản bị xoá gần nhất.'**
  String get uwTrashMore;

  /// No description provided for @uwTrashedAt.
  ///
  /// In vi, this message translates to:
  /// **'Xoá lúc {time}'**
  String uwTrashedAt(String time);

  /// No description provided for @uwTrashedAtBy.
  ///
  /// In vi, this message translates to:
  /// **'{person} xoá lúc {time}'**
  String uwTrashedAtBy(String person, String time);

  /// No description provided for @uwTrashDaysLeft.
  ///
  /// In vi, this message translates to:
  /// **'còn {days} ngày'**
  String uwTrashDaysLeft(int days);

  /// No description provided for @uwTrashBusy.
  ///
  /// In vi, this message translates to:
  /// **'Đang gửi lên máy chủ'**
  String get uwTrashBusy;

  /// No description provided for @uwPurgeTitle.
  ///
  /// In vi, this message translates to:
  /// **'Xoá hẳn văn bản?'**
  String get uwPurgeTitle;

  /// No description provided for @uwPurgeBody.
  ///
  /// In vi, this message translates to:
  /// **'\"{name}\" cùng tệp đính kèm, gia hạn và nội dung đôn đốc sẽ mất vĩnh viễn, không khôi phục được.'**
  String uwPurgeBody(String name);

  /// No description provided for @uwPickStart.
  ///
  /// In vi, this message translates to:
  /// **'Chọn nhiều văn bản'**
  String get uwPickStart;

  /// No description provided for @uwPickCount.
  ///
  /// In vi, this message translates to:
  /// **'Đã chọn {count}'**
  String uwPickCount(int count);

  /// No description provided for @uwPickAll.
  ///
  /// In vi, this message translates to:
  /// **'Chọn tất cả'**
  String get uwPickAll;

  /// No description provided for @uwPickDone.
  ///
  /// In vi, this message translates to:
  /// **'Thôi chọn'**
  String get uwPickDone;

  /// No description provided for @uwPickMax.
  ///
  /// In vi, this message translates to:
  /// **'Mỗi lần chọn tối đa {count} văn bản.'**
  String uwPickMax(int count);

  /// No description provided for @uwPickNoAction.
  ///
  /// In vi, this message translates to:
  /// **'Không có thao tác chung nào bạn được làm với các văn bản đã chọn.'**
  String get uwPickNoAction;

  /// No description provided for @uwPickHint.
  ///
  /// In vi, this message translates to:
  /// **'Chọn văn bản để giao việc, đổi trạng thái hoặc xoá cùng lúc.'**
  String get uwPickHint;

  /// No description provided for @uwBulkMore.
  ///
  /// In vi, this message translates to:
  /// **'Thao tác khác'**
  String get uwBulkMore;

  /// No description provided for @uwBulkButton.
  ///
  /// In vi, this message translates to:
  /// **'{action} ({count})'**
  String uwBulkButton(String action, int count);

  /// No description provided for @uwBulkApplies.
  ///
  /// In vi, this message translates to:
  /// **'Áp dụng cho {count} văn bản.'**
  String uwBulkApplies(int count);

  /// No description provided for @uwBulkAssignNote.
  ///
  /// In vi, this message translates to:
  /// **'Áp dụng cho {count} văn bản. Ô để trống thì giữ nguyên nội dung cũ của từng văn bản, riêng người chủ trì luôn theo hộp này.'**
  String uwBulkAssignNote(int count);

  /// No description provided for @uwBulkQueued.
  ///
  /// In vi, this message translates to:
  /// **'Đã ghi thao tác cho {count} văn bản. Thao tác tự gửi lên máy chủ đơn vị khi có mạng.'**
  String uwBulkQueued(int count);

  /// No description provided for @uwBulkNudgeScope.
  ///
  /// In vi, this message translates to:
  /// **'Gửi tới {people} người, về {count} văn bản. Mỗi văn bản một đôn đốc riêng.'**
  String uwBulkNudgeScope(int people, int count);

  /// No description provided for @uwBulkNudgeSkipped.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ qua {count} văn bản: đã xong, chưa có người nhận phù hợp, hoặc người nhận vừa được đôn đốc trong 60 phút qua.'**
  String uwBulkNudgeSkipped(int count);

  /// No description provided for @uwBulkNudgeResting.
  ///
  /// In vi, this message translates to:
  /// **'Không gửi lại {count} lượt vì người nhận vừa được đôn đốc văn bản đó trong 60 phút qua.'**
  String uwBulkNudgeResting(int count);

  /// No description provided for @uwBulkNudgeSupport.
  ///
  /// In vi, this message translates to:
  /// **'Gửi cả người phối hợp'**
  String get uwBulkNudgeSupport;

  /// No description provided for @uwErrTooMany.
  ///
  /// In vi, this message translates to:
  /// **'Người nhận vừa được đôn đốc văn bản này trong 60 phút qua.'**
  String get uwErrTooMany;

  /// No description provided for @uwNudgeTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đôn đốc xử lý văn bản'**
  String get uwNudgeTitle;

  /// No description provided for @uwNudgeRecipients.
  ///
  /// In vi, this message translates to:
  /// **'Người nhận'**
  String get uwNudgeRecipients;

  /// No description provided for @uwNudgeLead.
  ///
  /// In vi, this message translates to:
  /// **'chủ trì'**
  String get uwNudgeLead;

  /// No description provided for @uwNudgeSupport.
  ///
  /// In vi, this message translates to:
  /// **'phối hợp'**
  String get uwNudgeSupport;

  /// No description provided for @uwNudgeRecent.
  ///
  /// In vi, this message translates to:
  /// **'Đã đôn đốc lúc {time}'**
  String uwNudgeRecent(String time);

  /// No description provided for @uwNudgeMessage.
  ///
  /// In vi, this message translates to:
  /// **'Lời nhắn (không bắt buộc)'**
  String get uwNudgeMessage;

  /// No description provided for @uwNudgeSend.
  ///
  /// In vi, this message translates to:
  /// **'Gửi đôn đốc'**
  String get uwNudgeSend;

  /// No description provided for @uwNudgeNoTarget.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản chưa có người chủ trì hoặc phối hợp để đôn đốc.'**
  String get uwNudgeNoTarget;

  /// No description provided for @uwReceiptsTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đôn đốc đã gửi'**
  String get uwReceiptsTitle;

  /// No description provided for @uwReceiptPerson.
  ///
  /// In vi, this message translates to:
  /// **'Người nhận'**
  String get uwReceiptPerson;

  /// No description provided for @uwReceiptSent.
  ///
  /// In vi, this message translates to:
  /// **'Gửi'**
  String get uwReceiptSent;

  /// No description provided for @uwReceiptArrived.
  ///
  /// In vi, this message translates to:
  /// **'Tới'**
  String get uwReceiptArrived;

  /// No description provided for @uwReceiptSeen.
  ///
  /// In vi, this message translates to:
  /// **'Xem'**
  String get uwReceiptSeen;

  /// No description provided for @uwReceiptReplied.
  ///
  /// In vi, this message translates to:
  /// **'Phản hồi'**
  String get uwReceiptReplied;

  /// No description provided for @uwReceiptNotArrived.
  ///
  /// In vi, this message translates to:
  /// **'Chưa nhận'**
  String get uwReceiptNotArrived;

  /// No description provided for @uwReceiptCount.
  ///
  /// In vi, this message translates to:
  /// **'{count} lần'**
  String uwReceiptCount(int count);

  /// No description provided for @uwReceiptBy.
  ///
  /// In vi, this message translates to:
  /// **'Người gửi: {name}'**
  String uwReceiptBy(String name);

  /// No description provided for @uwReceiptLine.
  ///
  /// In vi, this message translates to:
  /// **'Gửi {sent} · Tới {arrived} · Xem {seen}'**
  String uwReceiptLine(String sent, String arrived, String seen);

  /// No description provided for @uwNudgeFrom.
  ///
  /// In vi, this message translates to:
  /// **'{name} đôn đốc lúc {time}'**
  String uwNudgeFrom(String name, String time);

  /// No description provided for @uwNudgeYourReply.
  ///
  /// In vi, this message translates to:
  /// **'Phản hồi của bạn: {reply}'**
  String uwNudgeYourReply(String reply);

  /// No description provided for @uwNudgeReplyHint.
  ///
  /// In vi, this message translates to:
  /// **'Nội dung phản hồi'**
  String get uwNudgeReplyHint;

  /// No description provided for @uwNudgeEditReply.
  ///
  /// In vi, this message translates to:
  /// **'Sửa phản hồi'**
  String get uwNudgeEditReply;

  /// No description provided for @uwInboxTitle.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc việc'**
  String get uwInboxTitle;

  /// No description provided for @uwInboxNudge.
  ///
  /// In vi, this message translates to:
  /// **'{name} đôn đốc: {doc}'**
  String uwInboxNudge(String name, String doc);

  /// No description provided for @uwInboxNew.
  ///
  /// In vi, this message translates to:
  /// **'Mới'**
  String get uwInboxNew;

  /// No description provided for @uwInboxNotArrived.
  ///
  /// In vi, this message translates to:
  /// **'{name} chưa nhận đôn đốc: {doc}'**
  String uwInboxNotArrived(String name, String doc);

  /// No description provided for @uwInboxNotArrivedSub.
  ///
  /// In vi, this message translates to:
  /// **'Gửi lúc {time}, quá 2 giờ thiết bị người nhận chưa báo đã nhận.'**
  String uwInboxNotArrivedSub(String time);

  /// No description provided for @uwInboxSummary.
  ///
  /// In vi, this message translates to:
  /// **'Tổng hợp quá hạn hôm nay: {count} văn bản'**
  String uwInboxSummary(int count);

  /// No description provided for @uwMarkThreeDays.
  ///
  /// In vi, this message translates to:
  /// **'Còn 3 ngày đến hạn'**
  String get uwMarkThreeDays;

  /// No description provided for @uwMarkOneDay.
  ///
  /// In vi, this message translates to:
  /// **'Còn 1 ngày đến hạn'**
  String get uwMarkOneDay;

  /// No description provided for @uwMarkDueToday.
  ///
  /// In vi, this message translates to:
  /// **'Đến hạn hôm nay'**
  String get uwMarkDueToday;

  /// No description provided for @uwMarkOverdue.
  ///
  /// In vi, this message translates to:
  /// **'Đã quá hạn'**
  String get uwMarkOverdue;

  /// No description provided for @uwMarkOther.
  ///
  /// In vi, this message translates to:
  /// **'Nhắc việc'**
  String get uwMarkOther;

  /// No description provided for @uwInboxSummaryNoCount.
  ///
  /// In vi, this message translates to:
  /// **'Tổng hợp văn bản quá hạn hôm nay'**
  String get uwInboxSummaryNoCount;

  /// No description provided for @docsAttachmentCount.
  ///
  /// In vi, this message translates to:
  /// **'{count} tệp đính kèm'**
  String docsAttachmentCount(int count);

  /// No description provided for @errorUnitUnreachable.
  ///
  /// In vi, this message translates to:
  /// **'Chưa tải được từ máy chủ đơn vị. Kiểm tra mạng rồi thử lại.'**
  String get errorUnitUnreachable;

  /// No description provided for @uwFileAdd.
  ///
  /// In vi, this message translates to:
  /// **'Đính kèm tệp'**
  String get uwFileAdd;

  /// No description provided for @uwFileHint.
  ///
  /// In vi, this message translates to:
  /// **'PDF tối đa 30 MB, Word/Excel 20 MB, ảnh JPG/PNG 10 MB.'**
  String get uwFileHint;

  /// No description provided for @uwFileWarnBody.
  ///
  /// In vi, this message translates to:
  /// **'Không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp được gửi lên máy chủ của đơn vị; mọi người được xem văn bản này đều mở được.'**
  String get uwFileWarnBody;

  /// No description provided for @uwFileQueued.
  ///
  /// In vi, this message translates to:
  /// **'Đã đính kèm {count} tệp. Tệp được gửi khi có mạng.'**
  String uwFileQueued(int count);

  /// No description provided for @uwFileWaiting.
  ///
  /// In vi, this message translates to:
  /// **'Chờ gửi'**
  String get uwFileWaiting;

  /// No description provided for @uwFileOnDevice.
  ///
  /// In vi, this message translates to:
  /// **'Có sẵn trên máy'**
  String get uwFileOnDevice;

  /// No description provided for @uwFileDeleting.
  ///
  /// In vi, this message translates to:
  /// **'Đang chờ xoá'**
  String get uwFileDeleting;

  /// No description provided for @uwFileCancelOpen.
  ///
  /// In vi, this message translates to:
  /// **'Thôi tải'**
  String get uwFileCancelOpen;

  /// No description provided for @uwFileDeleteBody.
  ///
  /// In vi, this message translates to:
  /// **'Xoá tệp \"{name}\" khỏi văn bản? Mọi người trong đơn vị sẽ không mở được nữa.'**
  String uwFileDeleteBody(String name);

  /// No description provided for @uwFileErrRejected.
  ///
  /// In vi, this message translates to:
  /// **'Máy chủ không nhận tệp này: sai loại, hỏng hoặc có macro.'**
  String get uwFileErrRejected;

  /// No description provided for @uwFileErrQuota.
  ///
  /// In vi, this message translates to:
  /// **'Đã hết chỗ cho tệp của văn bản hoặc của đơn vị.'**
  String get uwFileErrQuota;

  /// No description provided for @uwRejectedFilesTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tệp máy chủ không nhận'**
  String get uwRejectedFilesTitle;

  /// No description provided for @uwBannerFilesDropped.
  ///
  /// In vi, this message translates to:
  /// **'{count} tệp chưa gửi đã bị bỏ vì bạn không còn được xem văn bản chứa tệp.'**
  String uwBannerFilesDropped(int count);

  /// No description provided for @uwGotIt.
  ///
  /// In vi, this message translates to:
  /// **'Đã hiểu'**
  String get uwGotIt;

  /// No description provided for @settingsAttachmentUsage.
  ///
  /// In vi, this message translates to:
  /// **'Tệp đính kèm trên máy: {count} tệp, {size}'**
  String settingsAttachmentUsage(int count, String size);

  /// No description provided for @uwFilePartial.
  ///
  /// In vi, this message translates to:
  /// **'Đã đính kèm {added} tệp. Không đính kèm được {names}: {reason}'**
  String uwFilePartial(int added, String names, String reason);

  /// No description provided for @uwFileDropTitle.
  ///
  /// In vi, this message translates to:
  /// **'Bỏ tệp chưa gửi?'**
  String get uwFileDropTitle;

  /// No description provided for @uwFileDropBody.
  ///
  /// In vi, this message translates to:
  /// **'Tệp \"{name}\" chưa tới máy chủ. Bỏ thì phải đính kèm lại từ đầu.'**
  String uwFileDropBody(String name);

  /// No description provided for @upTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đưa văn bản lên đơn vị'**
  String get upTitle;

  /// No description provided for @upEntryHelp.
  ///
  /// In vi, this message translates to:
  /// **'Chọn văn bản đã nhập ở chế độ Trên máy để chuyển vào sổ của đơn vị.'**
  String get upEntryHelp;

  /// No description provided for @upIntro.
  ///
  /// In vi, this message translates to:
  /// **'Văn bản được chọn sẽ chép vào sổ của {unit}; bản trên máy này vẫn giữ nguyên. Người xử lý, hạn và ghi chú cũ được ghi vào ghi chú sổ để giao lại việc.'**
  String upIntro(String unit);

  /// No description provided for @upNoRight.
  ///
  /// In vi, this message translates to:
  /// **'Chỉ văn thư và lãnh đạo được nhập văn bản vào sổ đơn vị.'**
  String get upNoRight;

  /// No description provided for @upStopped.
  ///
  /// In vi, this message translates to:
  /// **'Chế độ Đơn vị đang dừng trên máy này. Bật lại chế độ Đơn vị rồi mở lại trang này.'**
  String get upStopped;

  /// No description provided for @upEmpty.
  ///
  /// In vi, this message translates to:
  /// **'Trên máy này không có văn bản nào.'**
  String get upEmpty;

  /// No description provided for @upSelectAll.
  ///
  /// In vi, this message translates to:
  /// **'Chọn tất cả văn bản đưa lên được'**
  String get upSelectAll;

  /// No description provided for @upSelected.
  ///
  /// In vi, this message translates to:
  /// **'Đã chọn {count} văn bản'**
  String upSelected(int count);

  /// No description provided for @upSend.
  ///
  /// In vi, this message translates to:
  /// **'Đưa lên đơn vị'**
  String get upSend;

  /// No description provided for @upConfirmTitle.
  ///
  /// In vi, this message translates to:
  /// **'Đưa {count} văn bản lên đơn vị?'**
  String upConfirmTitle(int count);

  /// No description provided for @upConfirmBody.
  ///
  /// In vi, this message translates to:
  /// **'Nội dung sẽ rời máy này, lưu trên máy chủ của {unit} và người có quyền trong đơn vị xem được. Không đưa văn bản mật lên.'**
  String upConfirmBody(String unit);

  /// No description provided for @upConfirmSlow.
  ///
  /// In vi, this message translates to:
  /// **'Máy chủ nhận tối đa 3.000 thay đổi mỗi ngày từ một máy và 5.000 từ cả đơn vị, nên lần này sẽ gửi trong nhiều ngày. Việc bạn làm sau đó trên máy này cũng phải chờ tới lượt. Nên chỉ một máy đưa sổ cũ lên, mỗi ngày một phần không quá 2.500 văn bản.'**
  String get upConfirmSlow;

  /// No description provided for @upQueued.
  ///
  /// In vi, this message translates to:
  /// **'Đã xếp {count} văn bản vào hàng gửi.'**
  String upQueued(int count);

  /// No description provided for @upOnUnit.
  ///
  /// In vi, this message translates to:
  /// **'Đã có trên đơn vị'**
  String get upOnUnit;

  /// No description provided for @upWaiting.
  ///
  /// In vi, this message translates to:
  /// **'Chờ gửi'**
  String get upWaiting;

  /// No description provided for @upDuplicate.
  ///
  /// In vi, this message translates to:
  /// **'Có thể trùng: đơn vị đã có văn bản cùng số và ngày'**
  String get upDuplicate;

  /// No description provided for @upConfidential.
  ///
  /// In vi, this message translates to:
  /// **'Có dấu hiệu văn bản mật, không đưa lên được'**
  String get upConfidential;

  /// No description provided for @upClipped.
  ///
  /// In vi, this message translates to:
  /// **'Nội dung quá dài, phần vượt sẽ không lên máy chủ'**
  String get upClipped;

  /// No description provided for @upFilesTitle.
  ///
  /// In vi, this message translates to:
  /// **'{files} tệp đính kèm của {docs} văn bản chưa lên đơn vị'**
  String upFilesTitle(int files, int docs);

  /// No description provided for @upFilesBlocked.
  ///
  /// In vi, this message translates to:
  /// **'{count} tệp không đưa lên được vì văn bản hoặc tên tệp có dấu hiệu văn bản mật'**
  String upFilesBlocked(int count);

  /// No description provided for @upFilesHelp.
  ///
  /// In vi, this message translates to:
  /// **'Xem danh sách tệp rồi chọn tệp cần gửi.'**
  String get upFilesHelp;

  /// No description provided for @upFilesPick.
  ///
  /// In vi, this message translates to:
  /// **'Chọn tệp'**
  String get upFilesPick;

  /// No description provided for @upFilesDialogTitle.
  ///
  /// In vi, this message translates to:
  /// **'Gửi tệp đính kèm lên đơn vị'**
  String get upFilesDialogTitle;

  /// No description provided for @upFilesDialogHelp.
  ///
  /// In vi, this message translates to:
  /// **'Tệp đơn vị đã xoá trước đây cũng hiện lại ở đây; bỏ chọn nếu không muốn gửi lại.'**
  String get upFilesDialogHelp;

  /// No description provided for @upRejected.
  ///
  /// In vi, this message translates to:
  /// **'Lần gửi trước máy chủ không nhận: {reason}'**
  String upRejected(String reason);

  /// No description provided for @upRejectedKnown.
  ///
  /// In vi, this message translates to:
  /// **'đơn vị có thể đã có văn bản này nhưng ngoài phạm vi bạn được xem, hoặc dữ liệu không hợp lệ.'**
  String get upRejectedKnown;

  /// No description provided for @upLimitedScope.
  ///
  /// In vi, this message translates to:
  /// **'Bạn chỉ thấy văn bản thuộc phạm vi phụ trách, nên trang này không nhận ra văn bản trùng nằm ngoài phạm vi đó.'**
  String get upLimitedScope;

  /// No description provided for @upPartial.
  ///
  /// In vi, this message translates to:
  /// **'Đã xếp {sent} văn bản vào hàng gửi. Còn {left} văn bản chưa xếp được: {reason}'**
  String upPartial(int sent, int left, String reason);

  /// No description provided for @upFilesSend.
  ///
  /// In vi, this message translates to:
  /// **'Gửi {count} tệp'**
  String upFilesSend(int count);

  /// No description provided for @upFilesQueued.
  ///
  /// In vi, this message translates to:
  /// **'Đã xếp {count} tệp vào hàng gửi.'**
  String upFilesQueued(int count);

  /// No description provided for @upFilesLocked.
  ///
  /// In vi, this message translates to:
  /// **'ứng dụng đã khoá. Mở khoá rồi gửi tiếp.'**
  String get upFilesLocked;

  /// No description provided for @upFilesPartial.
  ///
  /// In vi, this message translates to:
  /// **'Đã xếp {added} tệp. Còn {left} tệp chưa gửi được: {reason}'**
  String upFilesPartial(int added, int left, String reason);

  /// No description provided for @mineTitle.
  ///
  /// In vi, this message translates to:
  /// **'Hệ thống của tôi'**
  String get mineTitle;

  /// No description provided for @mineHelp.
  ///
  /// In vi, this message translates to:
  /// **'Đánh dấu những hệ thống bạn phụ trách. Danh bạ sẽ mở vào phần này, vẫn xem được tất cả bất cứ lúc nào. Mỗi lần bấm được lưu ngay trên máy; lựa chọn đi theo khi ghép máy tính với điện thoại và khi sao lưu, không gửi lên máy chủ.'**
  String get mineHelp;

  /// No description provided for @mineChoose.
  ///
  /// In vi, this message translates to:
  /// **'Chọn hệ thống của tôi'**
  String get mineChoose;

  /// No description provided for @mineEdit.
  ///
  /// In vi, this message translates to:
  /// **'Sửa lựa chọn'**
  String get mineEdit;

  /// No description provided for @mineNone.
  ///
  /// In vi, this message translates to:
  /// **'Chưa chọn, danh bạ hiện tất cả hệ thống.'**
  String get mineNone;

  /// No description provided for @mineCount.
  ///
  /// In vi, this message translates to:
  /// **'Đã chọn {chosen}/{total} hệ thống'**
  String mineCount(int chosen, int total);

  /// No description provided for @mineViewMine.
  ///
  /// In vi, this message translates to:
  /// **'Của tôi ({count})'**
  String mineViewMine(int count);

  /// No description provided for @mineViewAll.
  ///
  /// In vi, this message translates to:
  /// **'Tất cả ({count})'**
  String mineViewAll(int count);

  /// No description provided for @mineStatusTitle.
  ///
  /// In vi, this message translates to:
  /// **'Trạng thái {count} hệ thống của tôi'**
  String mineStatusTitle(int count);

  /// No description provided for @mineUp.
  ///
  /// In vi, this message translates to:
  /// **'{count} hoạt động'**
  String mineUp(int count);

  /// No description provided for @mineSlow.
  ///
  /// In vi, this message translates to:
  /// **'{count} chậm'**
  String mineSlow(int count);

  /// No description provided for @mineDown.
  ///
  /// In vi, this message translates to:
  /// **'{count} không truy cập được'**
  String mineDown(int count);

  /// No description provided for @mineUnchecked.
  ///
  /// In vi, this message translates to:
  /// **'{count} chưa kiểm'**
  String mineUnchecked(int count);

  /// No description provided for @mineDownNames.
  ///
  /// In vi, this message translates to:
  /// **'Không truy cập được: {names}'**
  String mineDownNames(String names);

  /// No description provided for @mineSlowNames.
  ///
  /// In vi, this message translates to:
  /// **'Chậm: {names}'**
  String mineSlowNames(String names);

  /// No description provided for @mineAndMore.
  ///
  /// In vi, this message translates to:
  /// **'{names} và {count} hệ thống khác'**
  String mineAndMore(String names, int count);

  /// No description provided for @mineLastChecked.
  ///
  /// In vi, this message translates to:
  /// **'Kiểm gần nhất lúc {time}. Kết quả chỉ lưu trên máy này.'**
  String mineLastChecked(String time);

  /// No description provided for @mineNeverChecked.
  ///
  /// In vi, this message translates to:
  /// **'Chưa có lượt kiểm nào trong 24 giờ qua.'**
  String get mineNeverChecked;

  /// No description provided for @mineMonitorAction.
  ///
  /// In vi, this message translates to:
  /// **'Theo dõi trạng thái các hệ thống này'**
  String get mineMonitorAction;

  /// No description provided for @mineMonitorTitle.
  ///
  /// In vi, this message translates to:
  /// **'Theo dõi {count} hệ thống của tôi'**
  String mineMonitorTitle(int count);

  /// No description provided for @mineMonitorMoved.
  ///
  /// In vi, this message translates to:
  /// **'{count} hệ thống vừa đổi tên miền nên chưa được theo dõi. Mở từng hệ thống để xác nhận tên miền mới trước.'**
  String mineMonitorMoved(int count);

  /// No description provided for @mineMonitorOthers.
  ///
  /// In vi, this message translates to:
  /// **'Ngoài phần của tôi, {count} hệ thống khác bạn đã bật giám sát từ trước cũng sẽ được kiểm lại.'**
  String mineMonitorOthers(int count);
}

class _AppLocalizationsDelegate extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) => <String>['vi'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'vi':
      return AppLocalizationsVi();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
