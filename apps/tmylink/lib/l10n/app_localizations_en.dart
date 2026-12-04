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

  @override
  String get navDocuments => 'Documents';

  @override
  String get docsTitle => 'Document register';

  @override
  String get docsTabIncoming => 'Incoming';

  @override
  String get docsTabOutgoing => 'Outgoing';

  @override
  String get docsAdd => 'Add document';

  @override
  String get docsEdit => 'Edit document';

  @override
  String get docsSearchHint => 'Search number, summary, issuer, assignee';

  @override
  String get docsFilterStatus => 'Status';

  @override
  String get docsFilterOverdue => 'Overdue';

  @override
  String get docsFilterDueSoon => 'Due soon';

  @override
  String get docsClearFilters => 'Clear filters';

  @override
  String get docsColumns => 'Columns';

  @override
  String get docsColNumber => 'Number';

  @override
  String get docsColIssuedOn => 'Issued on';

  @override
  String get docsColReceivedOn => 'Received on';

  @override
  String get docsColIssuer => 'Issued by';

  @override
  String get docsColRecipient => 'Recipient';

  @override
  String get docsColSummary => 'Summary';

  @override
  String get docsColAssignee => 'Assignee';

  @override
  String get docsColDepartment => 'Department';

  @override
  String get docsColDueOn => 'Due date';

  @override
  String get docsColStatus => 'Status';

  @override
  String get docsColPriority => 'Priority';

  @override
  String get docsColDoneOn => 'Completed on';

  @override
  String get docsDirection => 'Document type';

  @override
  String get statusNew => 'New';

  @override
  String get statusInProgress => 'In progress';

  @override
  String get statusDone => 'Done';

  @override
  String get statusCancelled => 'Cancelled';

  @override
  String get priorityNormal => 'Normal';

  @override
  String get priorityHigh => 'High';

  @override
  String get priorityUrgent => 'Urgent';

  @override
  String dueOverdue(int days) {
    return '$days days overdue';
  }

  @override
  String get dueToday => 'Due today';

  @override
  String dueSoon(int days) {
    return '$days days left';
  }

  @override
  String get docsEmptyTitle => 'No documents yet';

  @override
  String get docsEmptyBody => 'Add a document to track its status and due date.';

  @override
  String get docsNoMatch => 'No results match the filters';

  @override
  String get docsLoadError => 'Could not load data';

  @override
  String get docsDeleteTitle => 'Delete document?';

  @override
  String docsDeleteBody(String name) {
    return 'Document \"$name\" will be removed from the register, including on synced devices.';
  }

  @override
  String get docsSaved => 'Document saved.';

  @override
  String get docsDeleted => 'Document deleted.';

  @override
  String get docsSecretWarning =>
      'Do not enter classified documents. Record only management details (number, dates, summary, assignee) - never the document content.';

  @override
  String get docsNoNumber => '(no number)';

  @override
  String docsRowActions(String name) {
    return 'Actions for document $name';
  }

  @override
  String docsSortBy(String column) {
    return 'Sort by $column';
  }

  @override
  String get formRequired => 'Required';

  @override
  String formTooLong(int max) {
    return 'At most $max characters';
  }

  @override
  String get formDateInvalid => 'Invalid date (dd/mm/yyyy)';

  @override
  String get formDateBeforeIssued => 'Cannot be before the issue date';

  @override
  String get formPickDate => 'Pick a date';

  @override
  String get tablePageSizeLabel => 'Records per page';

  @override
  String get tablePerPage => '/ page';

  @override
  String tableRange(String from, String to, String total) {
    return '$from-$to of $total';
  }

  @override
  String tableRangeFiltered(String from, String to, String total, String all) {
    return '$from-$to of $total (filtered from $all)';
  }

  @override
  String tableCount(String count) {
    return '$count items';
  }

  @override
  String tableCountFiltered(String count, String all) {
    return '$count items (filtered from $all)';
  }

  @override
  String tableAnnounce(String from, String to, String total) {
    return 'Showing $from to $to of $total items';
  }

  @override
  String get tablePagination => 'Pagination';

  @override
  String get tablePrev => 'Previous';

  @override
  String get tableNext => 'Next';

  @override
  String tablePage(int page) {
    return 'Page $page';
  }

  @override
  String get tableGoToPage => 'Go to page';

  @override
  String get settingsReminders => 'Reminders';

  @override
  String get reminderSetting => 'Remind me of document deadlines';

  @override
  String get reminderSettingHelp =>
      'System notifications on days with overdue or upcoming documents, even when the app is closed. Notifications only show counts, never document content.';

  @override
  String get reminderLeadDays => 'Remind before deadline';

  @override
  String reminderLeadValue(int days) {
    String _temp0 = intl.Intl.pluralLogic(days, locale: localeName, other: '$days days', one: '1 day');
    return '$_temp0';
  }

  @override
  String get reminderHourLabel => 'Reminder time';

  @override
  String reminderHourValue(int hour) {
    return '$hour:00';
  }

  @override
  String get reminderPermissionTitle => 'Allow notifications?';

  @override
  String get reminderPermissionBody =>
      'To remind you of deadlines, the app needs permission to show notifications. Notifications only show how many documents are overdue or due soon - no summaries or reference numbers - and nothing leaves this device. You can turn this off at any time in Settings.';

  @override
  String get reminderPermissionContinue => 'Continue';

  @override
  String get reminderBlocked =>
      'The system is blocking this app\'s notifications. Turn them back on in the device notification settings, then tap Retry.';

  @override
  String get reminderRetry => 'Retry';

  @override
  String reminderActive(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count reminders scheduled in the next 14 days.',
      one: '1 reminder scheduled in the next 14 days.',
      zero: 'No documents need a reminder in the next 14 days.',
    );
    return '$_temp0';
  }

  @override
  String get reminderUnsupported => 'Notification reminders are not available on this device yet.';

  @override
  String get reminderFailed =>
      'Could not schedule reminders. Tap Retry; if it keeps failing, turn reminders off and on again.';

  @override
  String get reminderTitle => 'Document reminders';

  @override
  String reminderOverdue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count overdue documents',
      one: '1 overdue document',
    );
    return '$_temp0';
  }

  @override
  String reminderDueToday(int count) {
    return '$count due today';
  }

  @override
  String reminderDueSoon(int count, int days) {
    String _temp0 = intl.Intl.pluralLogic(days, locale: localeName, other: '$days days', one: '1 day');
    return '$count due within $_temp0';
  }

  @override
  String get docsImport => 'Import from file';

  @override
  String get docsExportCsv => 'Export CSV';

  @override
  String get docsExportXlsx => 'Export Excel (XLSX)';

  @override
  String get docsExported => 'Export saved.';

  @override
  String get docsMoreActions => 'Import/export';

  @override
  String get importTitle => 'Import documents from file';

  @override
  String get importSecretTitle => 'Before importing';

  @override
  String get importSecretBody =>
      'The file MUST NOT contain classified documents (confidential, secret, top secret). Rows that look classified are skipped. Import management details only: number, dates, summary, assignee, deadline.';

  @override
  String get importPickFile => 'Choose CSV/XLSX file';

  @override
  String get importFileType => 'CSV/Excel spreadsheet';

  @override
  String importFileInfo(String kind, int rows) {
    return '$kind · $rows data rows';
  }

  @override
  String get importMapping => 'Map columns';

  @override
  String get importMappingHint => 'Choose a field for each file column. \"Summary\" is required.';

  @override
  String get importSkipColumn => 'Skip this column';

  @override
  String importColumnSample(String value) {
    return 'Example: $value';
  }

  @override
  String get importDefaultDirection => 'Document type when the file has no \"Direction\" column';

  @override
  String importPreview(int count) {
    return 'Preview of the first $count rows';
  }

  @override
  String importLine(int line) {
    return 'Row $line';
  }

  @override
  String get importChecking => 'Checking file...';

  @override
  String importSummary(int valid, int skipped) {
    return '$valid rows will be imported, $skipped rows skipped';
  }

  @override
  String get importIssues => 'Skipped rows';

  @override
  String importIssueEmpty(String field) {
    return '$field: missing';
  }

  @override
  String importIssueTooLong(String field, int max) {
    return '$field: longer than $max characters';
  }

  @override
  String importIssueFormat(String field) {
    return '$field: invalid format';
  }

  @override
  String importIssueOutOfRange(String field) {
    return '$field: out of range (e.g. before the issue date)';
  }

  @override
  String get importIssueConfidential => 'Looks classified - not imported';

  @override
  String get importIssueDuplicate => 'Duplicate of an existing document (same type, number, issue date)';

  @override
  String importMoreIssues(int count) {
    return '... and $count more rows';
  }

  @override
  String importCommit(int count) {
    return 'Import $count documents';
  }

  @override
  String importDone(int count) {
    return 'Imported $count documents.';
  }

  @override
  String get importFieldIssuer => 'Issuer / recipient';

  @override
  String get errorImportTooLarge => 'File too large (max 16 MB).';

  @override
  String get errorImportTooManyRows => 'Too many rows (max 20,000 per import).';

  @override
  String get errorImportTooManyColumns => 'Too many columns (max 64).';

  @override
  String get errorImportEncoding => 'The CSV file is not UTF-8. In Excel use Save As \"CSV UTF-8\", or save as .xlsx.';

  @override
  String get errorImportEmpty => 'The file has no data.';

  @override
  String get errorImportMalformed =>
      'The file is damaged or not CSV/XLSX. Old .xls or password-protected files: open in Excel and save as .xlsx.';

  @override
  String get errorImportSummaryNotMapped => 'Choose the \"Summary\" column.';

  @override
  String get errorFileUnwritable => 'Could not write the file.';

  @override
  String get importLineHeader => 'Row';

  @override
  String get navDashboard => 'Overview';

  @override
  String get dashTitle => 'Overview';

  @override
  String get dashRefresh => 'Refresh';

  @override
  String get dashLocalOnly => 'Figures are read from data on this device and never sent anywhere.';

  @override
  String get dashOpenDocs => 'Open';

  @override
  String get dashOpenDocsHint => 'New + in progress';

  @override
  String get dashOverdue => 'Overdue';

  @override
  String get dashDueSoon => 'Due soon';

  @override
  String dashDueSoonHint(int days) {
    return 'Within $days days';
  }

  @override
  String get dashDone => 'Done';

  @override
  String get dashByStatus => 'Documents by status';

  @override
  String get dashNoDocs => 'No documents yet.';

  @override
  String dashDueNext(int days) {
    return 'Due in the next $days days';
  }

  @override
  String dashDueNextEmpty(int days) {
    return 'Nothing due in the next $days days.';
  }

  @override
  String dashDueBar(String date, int count) {
    return '$date: $count due';
  }

  @override
  String get dashToday => 'Today';

  @override
  String get dashHealth => 'System status';

  @override
  String get dashHealthHint => 'Access checks from the last 7 days, stored only on this device.';

  @override
  String get dashHealthEmpty => 'No systems are monitored';

  @override
  String get dashHealthEmptyBody =>
      'Access monitoring is off by default. Once enabled in Settings, results appear here.';

  @override
  String get healthUp => 'Up';

  @override
  String get healthSlow => 'Slow';

  @override
  String get healthDown => 'Unreachable';

  @override
  String get healthUnknown => 'Not checked yet';

  @override
  String get healthPaused => 'Monitoring off';

  @override
  String healthLatency(int ms) {
    return '$ms ms';
  }

  @override
  String healthChecked(String time) {
    return 'Checked $time';
  }

  @override
  String healthCertSoon(int days) {
    return 'Certificate expires in $days days';
  }

  @override
  String get healthCertExpired => 'Certificate expired';

  @override
  String healthDay(String date, int total, int up, int slow, int down) {
    return '$date: $total checks - $up ok, $slow slow, $down failed';
  }

  @override
  String healthDayAvg(int ms) {
    return 'avg $ms ms';
  }

  @override
  String healthDayEmpty(String date) {
    return '$date: no checks';
  }

  @override
  String get healthLegend => 'One cell per day, oldest on the left';

  @override
  String get dashLoadError => 'Could not load figures';

  @override
  String get monitorSetting => 'Access monitoring';

  @override
  String get monitorSettingHelp =>
      'Periodically sends a HEAD request (only asks whether the server answers - reads no content, sends no login or identifying data) to the systems you choose, then shows a device notification when one is down, slow or its certificate is about to expire. Results stay on this device. Off by default.';

  @override
  String get monitorIntervalLabel => 'Check every';

  @override
  String monitorIntervalValue(int minutes) {
    return '$minutes minutes';
  }

  @override
  String get monitorSlowLabel => 'Slow when over';

  @override
  String monitorSlowValue(int seconds) {
    return '$seconds seconds';
  }

  @override
  String get monitorMetered => 'Allow mobile data';

  @override
  String get monitorMeteredHelp =>
      'By default checks only run on Wi-Fi. Android postpones checks when the battery is low or battery saver is on.';

  @override
  String get monitorDesktopNote =>
      'On computers, monitoring only runs while the app is open - no background service, no start with the system.';

  @override
  String monitorSystemsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Monitoring $count systems.',
      one: 'Monitoring 1 system.',
      zero: 'No system is monitored yet - turn it on per system with the ⋮ button on its card in Directory.',
    );
    return '$_temp0';
  }

  @override
  String monitorDownTitle(String name) {
    return '$name is unreachable';
  }

  @override
  String monitorRecoveredTitle(String name) {
    return '$name is reachable again';
  }

  @override
  String monitorSlowTitle(String name) {
    return '$name is responding slowly';
  }

  @override
  String monitorCertTitle(String name) {
    return 'The certificate of $name expires soon';
  }

  @override
  String monitorBodyLatency(int ms) {
    return 'Responded after $ms ms.';
  }

  @override
  String get monitorBodyDown => 'The last check got no valid answer.';

  @override
  String monitorBodyCert(String date) {
    return 'Expires on $date. Tell the system administrators.';
  }

  @override
  String systemActions(String name) {
    return 'More actions for $name';
  }

  @override
  String get systemMonitorOn => 'Monitor';

  @override
  String get systemMonitorOff => 'Stop monitoring';

  @override
  String get systemCheckNow => 'Check now';

  @override
  String get systemMonitored => 'Monitored';

  @override
  String checkNowUp(String name, int ms) {
    return '$name: reachable ($ms ms)';
  }

  @override
  String checkNowSlow(String name, int ms) {
    return '$name: reachable but slow ($ms ms)';
  }

  @override
  String checkNowDown(String name) {
    return '$name: unreachable';
  }

  @override
  String get errorMonitorRateLimited =>
      'This system was just checked. Each system is checked at most once every 5 minutes.';

  @override
  String packMonitorHeading(int count) {
    return 'The pack suggests monitoring $count systems';
  }

  @override
  String get packMonitorHelp =>
      'Tick the systems you want to monitor (none are ticked by default). Monitoring only runs when \"Access monitoring\" is on in Settings.';

  @override
  String packPrivateHeading(int count) {
    return 'The pack asks to check $count addresses on the internal network';
  }

  @override
  String get packPrivateConfirm =>
      'Allow checking these internal addresses (only the entries above; can be revoked in Settings)';

  @override
  String packPrivateAllowed(int count) {
    return 'Checking of $count internal addresses allowed';
  }

  @override
  String get packPrivateRevoke => 'Revoke internal network permission';

  @override
  String get errorPackPrivateRange =>
      'The pack asks for an internal address range that is too wide (wider than /24 or /64), so it was rejected. Contact the publisher.';

  @override
  String get syncTitle => 'Device sync';

  @override
  String get syncSettingsEntry => 'Sync with another device';

  @override
  String get syncOpenHelp =>
      'Sync the directory and document register between your computer and phone on the same Wi-Fi - never through the internet.';

  @override
  String get syncPrivacyTitle => 'Data goes straight between the two devices';

  @override
  String get syncPrivacyBody =>
      'Only within the same local network, encrypted both ways, only with paired devices; never through the internet or any server. The sync port is open only while this screen is open and closes after 10 idle minutes.';

  @override
  String get syncStarting => 'Opening the sync port…';

  @override
  String get syncOpenNow => 'Ready to sync - open this screen on the other device';

  @override
  String get syncClosedNow => 'The sync port is closed';

  @override
  String get syncIdleClosed => 'Closed the port after 10 minutes without any device connecting.';

  @override
  String get syncReopen => 'Reopen';

  @override
  String syncThisDevice(String name, String fingerprint) {
    return 'This device: $name · $fingerprint';
  }

  @override
  String get syncPairNew => 'Pair a new device';

  @override
  String get syncShowQr => 'Show QR code';

  @override
  String get syncScanQr => 'Scan QR code';

  @override
  String get syncEnterAddress => 'Enter address, compare code';

  @override
  String get syncPairedDevices => 'Paired devices';

  @override
  String get syncNoDevices => 'No paired devices yet.';

  @override
  String get syncNearby => 'nearby';

  @override
  String get syncNotNearby => 'not seen on the network';

  @override
  String get syncNeverSynced => 'never synced';

  @override
  String syncLastSynced(String time) {
    return 'synced at $time';
  }

  @override
  String get syncNow => 'Sync';

  @override
  String syncUpToDate(String name) {
    return 'In sync with $name - nothing new.';
  }

  @override
  String syncDone(String name, int count) {
    return 'Synced with $name: received $count changes.';
  }

  @override
  String syncPaired(String name) {
    return 'Paired with $name. Tap \"Sync\" while that device has this screen open.';
  }

  @override
  String get syncRemove => 'Unpair';

  @override
  String syncRemoveTitle(String name) {
    return 'Unpair $name?';
  }

  @override
  String get syncRemoveBody =>
      'That device can no longer sync with this one until you pair again. Data on both devices is kept.';

  @override
  String get syncFirewallTitle => 'Allow on private networks';

  @override
  String get syncFirewallBody =>
      'So the other device can connect, the app opens a port on the local network while this screen is open. Windows may ask for firewall access: choose \"Private networks\" only, NOT public networks. The app never accepts connections from the internet.';

  @override
  String get syncCameraTitle => 'Use the camera to scan';

  @override
  String get syncCameraBody =>
      'The app needs the camera only to read the QR code on the other device\'s screen. Frames are processed in this device\'s memory, never saved or sent. No audio is recorded.';

  @override
  String get syncCameraDenied =>
      'No camera permission. Allow it in the device settings, or use \"Enter address, compare code\".';

  @override
  String get syncCameraNone => 'Couldn\'t open the camera. Use \"Enter address, compare code\".';

  @override
  String get syncScanHelp => 'Point the camera at the QR code on the other device\'s \"Device sync\" screen.';

  @override
  String get syncQrHelp => 'On the other device, open Device sync → Scan QR code.';

  @override
  String get syncQrSemantics => 'Pairing QR code';

  @override
  String syncQrExpiresIn(int seconds) {
    return 'Code expires in $seconds s';
  }

  @override
  String get syncQrRenew => 'New code';

  @override
  String syncAddressHint(String addresses) {
    return 'No camera? Choose \"Compare code\" and enter $addresses on the other device.';
  }

  @override
  String get syncUseSas => 'Compare code';

  @override
  String get syncUseQr => 'Use QR code';

  @override
  String get syncSasTitle => 'Pair by comparing a code';

  @override
  String get syncSasHostHelp =>
      'On the other device, choose \"Enter address, compare code\" and enter one of these addresses:';

  @override
  String get syncSasJoinHelp => 'Enter the address shown on the other device (Show QR code → Compare code).';

  @override
  String get syncAddressLabel => 'Address (IP:port)';

  @override
  String get syncConnect => 'Connect';

  @override
  String syncSasCompare(String name) {
    return 'Compare the code below with the one on $name. Tap \"Match\" only if both are EXACTLY the same.';
  }

  @override
  String syncSasCodeSemantics(String digits) {
    return 'Code: $digits';
  }

  @override
  String get syncSasMatch => 'Match';

  @override
  String get syncSasMismatch => 'Doesn\'t match';

  @override
  String get syncPairing => 'Pairing…';

  @override
  String get syncErrBadQr => 'This QR code isn\'t a Tsu Tmy LINK pairing code.';

  @override
  String get syncErrPublic => 'Sync works only on the local network - this address is on the internet and was refused.';

  @override
  String get syncErrExpired => 'The pairing code has expired. Create a new one on the other device.';

  @override
  String get syncErrNoNetwork => 'This device isn\'t on a local network (Wi-Fi/LAN).';

  @override
  String get syncErrConnect =>
      'Couldn\'t reach the other device. Check both are on the same Wi-Fi, the Device sync screen is open, and the firewall allows private networks.';

  @override
  String get syncErrLocked => 'Too many failed attempts - pairing is locked for 10 minutes.';

  @override
  String get syncErrRejected => 'Pairing was refused, or the other device has unpaired this one.';

  @override
  String get syncErrSchema => 'The two devices use different data versions - update the app on both and try again.';

  @override
  String get syncErrClock => 'The clocks differ by more than an hour - fix the time and sync again.';

  @override
  String get syncErrAddress => 'The address must look like IP:port, e.g. 192.168.1.20:41234.';

  @override
  String get syncErrIdentity => 'The device identity in the system keystore can\'t be used.';

  @override
  String get syncErrCorrupt => 'Received data was invalid and was ignored.';

  @override
  String get backupTitle => 'Data backup';

  @override
  String get backupExport => 'Export a backup';

  @override
  String get backupExportHelp =>
      'Save the whole directory, document register, reminders and notes to one .tsubak file wherever you choose. The file is never sent anywhere.';

  @override
  String get backupRestore => 'Restore from a backup';

  @override
  String get backupRestoreHelp =>
      'Merge the data in a .tsubak file into this device - records that are newer on this device are kept.';

  @override
  String get backupEncrypt => 'Encrypt with a password (recommended)';

  @override
  String get backupEncryptOff =>
      'Not encrypted: anyone with the file can read the whole document register. Only turn this off if you keep the file somewhere safe.';

  @override
  String get backupPassword => 'Backup password';

  @override
  String get backupPasswordConfirm => 'Repeat the password';

  @override
  String get backupPasswordHelp =>
      'At least 10 characters. The app does not store this password - if you forget it, the backup cannot be opened.';

  @override
  String get backupPasswordShort => 'The password needs at least 10 characters.';

  @override
  String get backupPasswordMismatch => 'The two entries don\'t match.';

  @override
  String get backupCreate => 'Create backup';

  @override
  String get backupWorking => 'Working - encryption may take a few seconds…';

  @override
  String backupSaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Backup saved ($count records).',
      one: 'Backup saved (1 record).',
      zero: 'Backup saved (no records yet).',
    );
    return '$_temp0';
  }

  @override
  String get backupFileType => 'Tsu Tmy LINK backup (.tsubak)';

  @override
  String get backupUnlockTitle => 'Enter the backup password';

  @override
  String get backupRestoreTitle => 'Restore data?';

  @override
  String get backupRestoreBody =>
      'Records in the file will be merged into this device. Records that are newer on this device are kept; deleted records stay deleted. Paired devices receive the changes at the next sync.';

  @override
  String get backupRestoreAction => 'Restore';

  @override
  String backupRestored(int applied, int skipped) {
    return 'Restored $applied records, kept $skipped records already on this device.';
  }

  @override
  String get errorBackupNotTsubak => 'This file is not a .tsubak backup.';

  @override
  String get errorBackupNewer => 'The backup was made by a newer version of the app - update the app and try again.';

  @override
  String get errorBackupOlder =>
      'The backup was made by an older version of the app that this version cannot read yet.';

  @override
  String get errorBackupWrongApp => 'This backup belongs to another app.';

  @override
  String get errorBackupTooLarge => 'The backup file is too large.';

  @override
  String get errorBackupDamaged => 'The backup is damaged or has been modified - nothing on this device was changed.';

  @override
  String get errorBackupWrongPassword => 'Wrong password.';

  @override
  String get errorBackupWeakPassword => 'The password needs at least 10 characters.';

  @override
  String get updateRequiredTitle => 'Update required';

  @override
  String updateRequiredBody(String latest, String current) {
    return 'Version $latest is available. To keep you and the system safe, version $current can no longer be used. Please update to the latest version.';
  }

  @override
  String get updateNow => 'Update now';

  @override
  String get updateExportData => 'Export data';

  @override
  String get updateOpenFailed =>
      'Could not open the download page. Please get the latest version at tmylink.tsumind.com.';

  @override
  String get updateBadgeWarning => 'Update available - please update';

  @override
  String get updateBadgeCritical => 'Several versions behind - update now';

  @override
  String updateDownloading(int percent, String received, String total) {
    return 'Downloading update: $percent% ($received / $total)';
  }

  @override
  String get updateCancel => 'Cancel';

  @override
  String get updateInstalling => 'Installing - the app will reopen by itself.';

  @override
  String get updateRetry => 'Try again';

  @override
  String get updateManualDownload => 'Download manually';

  @override
  String get updateErrorNetwork => 'Couldn\'t download the update - check your network connection and try again.';

  @override
  String get updateErrorVerify => 'The downloaded update failed the safety check, so it wasn\'t installed.';

  @override
  String get updateErrorIo => 'Couldn\'t write the update file - the disk may be full or the file is locked.';

  @override
  String get updateErrorNotNewer => 'The update isn\'t newer than the running version, so it wasn\'t installed.';

  @override
  String get updateErrorDraft => 'Couldn\'t keep the form you were editing, so the update wasn\'t installed.';

  @override
  String get docsDraftRestored =>
      'These are the unsaved changes you were making before the app updated. Check them, then select Save.';

  @override
  String get docsDraftLost =>
      'Couldn\'t reopen the document you were editing before the update (it may have been deleted).';

  @override
  String aboutAppVersion(String version) {
    return 'Version $version';
  }
}
