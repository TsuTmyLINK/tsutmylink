// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Tsu Tmy LINK';

  @override
  String get navDirectory => 'Directory';

  @override
  String get navSettings => 'Settings';

  @override
  String get actionCancel => 'Cancel';

  @override
  String get actionDelete => 'Delete';

  @override
  String get actionRetry => 'Try again';

  @override
  String get actionSave => 'Save';

  @override
  String get startupOpening => 'Opening your data…';

  @override
  String get startupErrorTitle => 'Could not open your data';

  @override
  String get startupKeyMissing =>
      'The encryption key for your data is no longer on this device (usually after reinstalling the operating system or copying data from another device). The old data cannot be read. You can create a new store and import your unit\'s configuration pack again.';

  @override
  String get startupResetTitle => 'Create a new data store?';

  @override
  String get startupResetConfirm => 'The old data on this device will be permanently deleted. This cannot be undone.';

  @override
  String get startupResetAction => 'Create new store';

  @override
  String get directoryTitle => 'System directory';

  @override
  String get directoryPinned => 'Pinned';

  @override
  String get directoryUngrouped => 'Other';

  @override
  String get directorySso => 'SSO';

  @override
  String get directoryLoadError => 'Could not load the directory';

  @override
  String get directoryEmptyTitle => 'The directory is empty';

  @override
  String get directoryEmptyBody =>
      'Import the configuration pack issued by your unit\'s clerk or leadership (a .tmypack file) to get your unit\'s e-office systems.';

  @override
  String directoryOpenSemantics(String name) {
    return 'Open $name in the browser';
  }

  @override
  String directoryPin(String name) {
    return 'Pin $name';
  }

  @override
  String directoryUnpin(String name) {
    return 'Unpin $name';
  }

  @override
  String get paletteHint => 'Search systems';

  @override
  String get paletteShortcut => 'Ctrl+K';

  @override
  String get paletteNoResult => 'No matching systems.';

  @override
  String paletteResultCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count results', one: '1 result');
    return '$_temp0';
  }

  @override
  String get paletteKeys => '↑ ↓ select · Enter open · Esc close';

  @override
  String get packImport => 'Import configuration pack';

  @override
  String get packFileType => 'Tsu Tmy LINK configuration pack';

  @override
  String packUnchanged(String publisher, int serial) {
    return 'The pack from $publisher (version $serial) is already installed; nothing new.';
  }

  @override
  String packInstalled(int created, int updated, int removed) {
    return 'Pack installed: $created new, $updated updated, $removed removed.';
  }

  @override
  String get packPreviewTitleFirst => 'Install a new configuration pack';

  @override
  String get packPreviewTitleUpdate => 'Update configuration pack';

  @override
  String get packPublisher => 'Publisher';

  @override
  String get packUnit => 'Unit';

  @override
  String get packSerial => 'Version';

  @override
  String packSerialUpdate(int from, int to) {
    return '$from → $to';
  }

  @override
  String get packValidity => 'Valid';

  @override
  String packValidityRange(String from, String to) {
    return '$from to $to';
  }

  @override
  String get packContents => 'Contents';

  @override
  String packContentsCount(int groups, int systems) {
    return '$groups groups, $systems systems';
  }

  @override
  String get packSystemsHeading => 'Systems in this pack';

  @override
  String get packFirstNotice =>
      'The pack\'s signature is valid, but this device has not seen the unit\'s signing key before. Compare the fingerprint below with the one printed on the unit\'s official document, then type it to confirm. From now on this device only accepts updates signed with this key.';

  @override
  String get packUpdateNotice =>
      'This update is signed with the unit key already trusted on this device. Your pinned items are kept.';

  @override
  String get packFingerprintLabel => 'Signing key fingerprint';

  @override
  String get packFingerprintTyped => 'Fingerprint printed on the unit\'s document';

  @override
  String get packFingerprintHelp => 'Type all 32 characters; dashes, spaces and letter case do not matter.';

  @override
  String get packFingerprintMismatch =>
      'Does not match the pack. If you typed it exactly as printed, do NOT install this pack and notify your unit.';

  @override
  String get packInstall => 'Trust and install';

  @override
  String get packUpdate => 'Update';

  @override
  String get packNone => 'No packs installed.';

  @override
  String packExpires(String date) {
    return 'expires $date';
  }

  @override
  String get packRemove => 'Remove pack';

  @override
  String get packRemoveTitle => 'Remove configuration pack?';

  @override
  String packRemoveBody(String publisher) {
    return 'All systems managed by the pack from $publisher will be removed from the directory on this device, and the device will stop trusting the pack\'s signing key.';
  }

  @override
  String packRemoveTooltip(String publisher) {
    return 'Remove the pack from $publisher';
  }

  @override
  String get settingsTitle => 'Settings';

  @override
  String get settingsAppearance => 'Appearance';

  @override
  String get settingsTheme => 'Color mode';

  @override
  String get themeSystem => 'System';

  @override
  String get themeLight => 'Light';

  @override
  String get themeDark => 'Dark';

  @override
  String get settingsLanguage => 'Language';

  @override
  String get languageSystem => 'System';

  @override
  String get languageVi => 'Tiếng Việt';

  @override
  String get languageEn => 'English';

  @override
  String get settingsSecurity => 'Security';

  @override
  String get settingsPacks => 'Unit configuration packs';

  @override
  String get settingsAbout => 'About';

  @override
  String aboutVersion(String version) {
    return 'Tsu Tmy LINK core version $version';
  }

  @override
  String get aboutPrivacy =>
      'Your data stays on your device and is encrypted. The app never stores passwords for the systems; you sign in directly in the browser as usual.';

  @override
  String get lockTitle => 'Tsu Tmy LINK is locked';

  @override
  String get lockEnterPin => 'Enter PIN';

  @override
  String get lockUnlock => 'Unlock';

  @override
  String get lockUseBiometric => 'Use biometrics / Windows Hello';

  @override
  String get lockBiometricReason => 'Unlock Tsu Tmy LINK';

  @override
  String lockWrongPin(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Wrong PIN ($count attempts)',
      one: 'Wrong PIN (1 attempt)',
    );
    return '$_temp0';
  }

  @override
  String lockWait(int seconds) {
    return 'Try again in $seconds seconds';
  }

  @override
  String get lockSetting => 'Lock the app with a PIN';

  @override
  String get lockSettingHelp => 'Ask for the PIN when opening the app and after 1 minute in the background.';

  @override
  String get lockBiometric => 'Unlock with biometrics / Windows Hello';

  @override
  String get lockChangePin => 'Change PIN';

  @override
  String get lockNow => 'Lock now';

  @override
  String get lockEnabledInfo => 'App lock is on.';

  @override
  String get lockDisableTitle => 'Turn off app lock?';

  @override
  String get lockDisableBody => 'Anyone holding your unlocked device can see your directory.';

  @override
  String get lockDisable => 'Turn off';

  @override
  String get pinSetTitle => 'Set PIN';

  @override
  String get pinSetBody => 'The PIN has 4-12 digits and only unlocks the app on this device.';

  @override
  String get pinNew => 'New PIN';

  @override
  String get pinConfirm => 'Confirm PIN';

  @override
  String get pinRule => 'The PIN must have 4-12 digits.';

  @override
  String get pinMismatch => 'The two entries do not match.';

  @override
  String get errorDbKey => 'The data encryption key is wrong or unavailable.';

  @override
  String get errorDbTooNew => 'The data was created by a newer version of the app. Please update the app.';

  @override
  String get errorStorage => 'A storage error occurred on this device.';

  @override
  String get errorNotFound => 'This item was not found (it may have been deleted).';

  @override
  String get errorInvalidInput => 'Invalid data.';

  @override
  String get errorPackTooLarge => 'The file is too large to be a configuration pack (max 1 MiB).';

  @override
  String get errorPackMalformed => 'The file is not a valid configuration pack.';

  @override
  String get errorPackUnsupported => 'The pack uses a newer format than this app supports. Please update the app.';

  @override
  String get errorPackBadSignature =>
      'The pack signature is invalid: the pack was modified or forged. Do not use this file.';

  @override
  String get errorPackUntrustedKey =>
      'The pack is signed with a different key than the one trusted on this device. Check with the issuing unit.';

  @override
  String get errorPackFingerprint => 'The fingerprint does not match - the pack was not installed.';

  @override
  String get errorPackRollback => 'The pack is older than the installed version - downgrades are not allowed.';

  @override
  String get errorPackEquivocation =>
      'Same version number but different content than the installed pack - suspicious, notify the issuing unit.';

  @override
  String get errorPackExpired => 'The pack has expired. Ask your unit for a new one.';

  @override
  String get errorPackNotYetValid => 'The pack is not valid yet - check this device\'s date and time.';

  @override
  String get errorPackNotInstalled => 'This pack is not installed.';

  @override
  String get errorOpenFailed => 'Could not open the browser for this address.';

  @override
  String get errorFileUnreadable => 'Could not read the selected file.';

  @override
  String get errorUnknown => 'Something went wrong. Please try again.';

  @override
  String get actionContinue => 'Continue';

  @override
  String get pinCurrentTitle => 'Confirm current PIN';

  @override
  String get pinCurrent => 'Current PIN';
}
