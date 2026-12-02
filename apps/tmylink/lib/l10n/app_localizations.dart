import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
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
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates = <LocalizationsDelegate<dynamic>>[
    delegate,
    GlobalMaterialLocalizations.delegate,
    GlobalCupertinoLocalizations.delegate,
    GlobalWidgetsLocalizations.delegate,
  ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('en'), Locale('vi')];

  /// No description provided for @appTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tsu Tmy LINK'**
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
  /// **'Nhập gói cấu hình do văn thư hoặc lãnh đạo đơn vị phát hành (tệp .tmypack) để có sẵn các hệ thống văn phòng điện tử của đơn vị.'**
  String get directoryEmptyBody;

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
  /// **'Gói cấu hình Tsu Tmy LINK'**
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
  /// **'Theo hệ thống'**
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

  /// No description provided for @settingsLanguage.
  ///
  /// In vi, this message translates to:
  /// **'Ngôn ngữ'**
  String get settingsLanguage;

  /// No description provided for @languageSystem.
  ///
  /// In vi, this message translates to:
  /// **'Theo hệ thống'**
  String get languageSystem;

  /// No description provided for @languageVi.
  ///
  /// In vi, this message translates to:
  /// **'Tiếng Việt'**
  String get languageVi;

  /// No description provided for @languageEn.
  ///
  /// In vi, this message translates to:
  /// **'English'**
  String get languageEn;

  /// No description provided for @settingsSecurity.
  ///
  /// In vi, this message translates to:
  /// **'Bảo mật'**
  String get settingsSecurity;

  /// No description provided for @settingsPacks.
  ///
  /// In vi, this message translates to:
  /// **'Gói cấu hình đơn vị'**
  String get settingsPacks;

  /// No description provided for @settingsAbout.
  ///
  /// In vi, this message translates to:
  /// **'Giới thiệu'**
  String get settingsAbout;

  /// No description provided for @aboutVersion.
  ///
  /// In vi, this message translates to:
  /// **'Lõi Tsu Tmy LINK phiên bản {version}'**
  String aboutVersion(String version);

  /// No description provided for @aboutPrivacy.
  ///
  /// In vi, this message translates to:
  /// **'Dữ liệu chỉ nằm trên thiết bị của bạn và được mã hoá. App không lưu mật khẩu của các hệ thống; bạn đăng nhập trực tiếp trên trình duyệt như bình thường.'**
  String get aboutPrivacy;

  /// No description provided for @lockTitle.
  ///
  /// In vi, this message translates to:
  /// **'Tsu Tmy LINK đang khoá'**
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
  /// **'Mở khoá Tsu Tmy LINK'**
  String get lockBiometricReason;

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
}

class _AppLocalizationsDelegate extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) => <String>['en', 'vi'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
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
