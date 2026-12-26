// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Vietnamese (`vi`).
class AppLocalizationsVi extends AppLocalizations {
  AppLocalizationsVi([String locale = 'vi']) : super(locale);

  @override
  String get appTitle => 'Tmy LINK';

  @override
  String get navDirectory => 'Danh bạ';

  @override
  String get navSettings => 'Cài đặt';

  @override
  String get actionCancel => 'Huỷ';

  @override
  String get actionDelete => 'Xoá';

  @override
  String get actionRetry => 'Thử lại';

  @override
  String get actionSave => 'Lưu';

  @override
  String get startupOpening => 'Đang mở dữ liệu…';

  @override
  String get startupErrorTitle => 'Không mở được dữ liệu';

  @override
  String get startupKeyMissing =>
      'Khoá mã hoá dữ liệu trên máy này không còn (thường do cài lại hệ điều hành hoặc chép dữ liệu từ máy khác). Dữ liệu cũ không đọc được. Bạn có thể tạo kho mới rồi nhập lại gói cấu hình của đơn vị.';

  @override
  String get startupResetTitle => 'Tạo kho dữ liệu mới?';

  @override
  String get startupResetConfirm => 'Dữ liệu cũ trên máy này sẽ bị xoá vĩnh viễn. Không hoàn tác được.';

  @override
  String get startupResetAction => 'Tạo kho mới';

  @override
  String get directoryTitle => 'Danh bạ hệ thống';

  @override
  String get directoryPinned => 'Đã ghim';

  @override
  String get directoryUngrouped => 'Khác';

  @override
  String get directorySso => 'SSO';

  @override
  String get directoryLoadError => 'Không tải được danh bạ';

  @override
  String get directoryEmptyTitle => 'Danh bạ đang trống';

  @override
  String get directoryEmptyBody =>
      'Danh bạ hệ thống do Tmy LINK phát hành chưa tải được trên máy này. Kết nối mạng rồi bấm Kiểm tra lại; sau khi có, danh bạ vẫn mở được khi không có mạng. Máy không nối mạng: nhập gói ở Cài đặt, mục Nâng cao.';

  @override
  String get directoryEmptyNoSource =>
      'Bản này chưa nhận danh bạ qua mạng. Nhập gói cấu hình của đơn vị ở Cài đặt, mục Nâng cao.';

  @override
  String directoryIssued(String date) {
    return 'Danh bạ hệ thống phát hành ngày $date.';
  }

  @override
  String get directoryNeverChecked =>
      'Máy này chưa kiểm được danh bạ mới lần nào. Địa chỉ có thể đã đổi, hãy kết nối mạng rồi kiểm tra lại.';

  @override
  String directoryStale(int days) {
    return 'Đã $days ngày máy này chưa kiểm được danh bạ mới. Địa chỉ có thể đã đổi, hãy kết nối mạng rồi kiểm tra lại.';
  }

  @override
  String get directoryCheckUnchanged => 'Đã kiểm tra, chưa có danh bạ mới.';

  @override
  String get errorDirectoryUnreachable => 'Không kết nối được máy chủ danh bạ. Kiểm tra mạng rồi thử lại.';

  @override
  String get errorDirectoryRejected => 'Danh bạ tải về không đạt kiểm tra an toàn nên không dùng. Thử lại sau.';

  @override
  String get directoryEmptyCheck => 'Kiểm tra lại';

  @override
  String directoryOpenSemantics(String name) {
    return 'Mở $name trong trình duyệt';
  }

  @override
  String directoryPin(String name) {
    return 'Ghim $name';
  }

  @override
  String directoryUnpin(String name) {
    return 'Bỏ ghim $name';
  }

  @override
  String get movedTitle => 'Liên kết đã đổi tên miền';

  @override
  String movedBody(String name, String old, String host) {
    return '$name trước đây mở $old, nay mở $host. Bản danh bạ mới đã đổi địa chỉ này. Chỉ tiếp tục khi bạn nhận ra tên miền mới; chưa chắc thì hỏi người phụ trách.';
  }

  @override
  String get movedOpen => 'Dùng tên miền mới';

  @override
  String movedBadge(String host) {
    return 'Tên miền mới: $host';
  }

  @override
  String movedSemantics(String name, String host) {
    return 'Mở $name, liên kết đã đổi sang tên miền $host';
  }

  @override
  String get movedStale => 'Danh bạ vừa được cập nhật. Xem lại địa chỉ rồi thử lại.';

  @override
  String get unitSection => 'Đơn vị';

  @override
  String get unitNameTitle => 'Tên đơn vị';

  @override
  String get unitNameEmpty => 'Chưa đặt tên đơn vị';

  @override
  String get unitNameHelp => 'In ở đầu bảng theo dõi, đôn đốc khi xuất Excel';

  @override
  String get unitNameHint => 'Ví dụ: UBND phường Mẫu';

  @override
  String get paletteHint => 'Tìm hệ thống (gõ có hoặc không dấu)';

  @override
  String get paletteShortcut => 'Ctrl+K';

  @override
  String get paletteNoResult => 'Không có hệ thống nào khớp.';

  @override
  String paletteResultCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count kết quả', one: '1 kết quả');
    return '$_temp0';
  }

  @override
  String get paletteKeys => '↑ ↓ chọn · Enter mở · Esc đóng';

  @override
  String get packImport => 'Nhập gói cấu hình';

  @override
  String get packFileType => 'Gói cấu hình Tmy LINK';

  @override
  String packUnchanged(String publisher, int serial) {
    return 'Gói của $publisher (bản $serial) đã được cài, không có gì mới.';
  }

  @override
  String packInstalled(int created, int updated, int removed) {
    return 'Đã cài gói: $created mục mới, $updated cập nhật, $removed gỡ bỏ.';
  }

  @override
  String get packPreviewTitleFirst => 'Cài gói cấu hình mới';

  @override
  String get packPreviewTitleUpdate => 'Cập nhật gói cấu hình';

  @override
  String get packPublisher => 'Đơn vị phát hành';

  @override
  String get packUnit => 'Đơn vị';

  @override
  String get packSerial => 'Bản số';

  @override
  String packSerialUpdate(int from, int to) {
    return '$from → $to';
  }

  @override
  String get packValidity => 'Hiệu lực';

  @override
  String packValidityRange(String from, String to) {
    return '$from đến $to';
  }

  @override
  String get packContents => 'Nội dung';

  @override
  String packContentsCount(int groups, int systems) {
    return '$groups nhóm, $systems hệ thống';
  }

  @override
  String get packSystemsHeading => 'Hệ thống trong gói';

  @override
  String get packFirstNotice =>
      'Chữ ký của gói đã hợp lệ, nhưng đây là lần đầu máy này gặp khoá ký của đơn vị. Hãy đối chiếu vân tay dưới đây với vân tay in trên văn bản chính thức của đơn vị (công văn, thông báo) rồi gõ lại để xác nhận. Từ nay máy chỉ nhận bản cập nhật ký bằng khoá này.';

  @override
  String get packUpdateNotice =>
      'Bản cập nhật được ký bằng khoá đơn vị đã tin trên máy này. Các mục bạn đã ghim được giữ nguyên.';

  @override
  String get packFingerprintLabel => 'Vân tay khoá ký';

  @override
  String get packFingerprintTyped => 'Vân tay in trên văn bản của đơn vị';

  @override
  String get packFingerprintHelp => 'Gõ đủ 32 ký tự; dấu gạch, khoảng trắng và chữ hoa/thường không quan trọng.';

  @override
  String get packFingerprintMismatch =>
      'Chưa khớp vân tay của gói. Nếu bạn đã gõ đúng theo văn bản, KHÔNG cài gói này và báo đơn vị.';

  @override
  String get packInstall => 'Tin và cài';

  @override
  String get packUpdate => 'Cập nhật';

  @override
  String get packNone => 'Chưa cài gói nào.';

  @override
  String packExpires(String date) {
    return 'hết hạn $date';
  }

  @override
  String get packRemove => 'Gỡ gói';

  @override
  String get packRemoveTitle => 'Gỡ gói cấu hình?';

  @override
  String packRemoveBody(String publisher) {
    return 'Mọi hệ thống do gói của $publisher quản lý sẽ bị xoá khỏi danh bạ trên máy này và máy sẽ thôi tin khoá ký của gói.';
  }

  @override
  String packRemoveTooltip(String publisher) {
    return 'Gỡ gói của $publisher';
  }

  @override
  String get settingsTitle => 'Cài đặt';

  @override
  String get settingsAppearance => 'Giao diện';

  @override
  String get settingsTheme => 'Chế độ màu';

  @override
  String get themeSystem => 'Hệ thống';

  @override
  String get themeLight => 'Sáng';

  @override
  String get themeDark => 'Tối';

  @override
  String get settingsSecurity => 'Bảo mật';

  @override
  String get settingsPacks => 'Nâng cao: gói cấu hình đơn vị';

  @override
  String get settingsAbout => 'Giới thiệu';

  @override
  String aboutVersion(String version) {
    return 'Lõi Tmy LINK phiên bản $version';
  }

  @override
  String get aboutPrivacy =>
      'Dữ liệu chỉ nằm trên thiết bị của bạn và được mã hoá. App không lưu mật khẩu của các hệ thống; bạn đăng nhập trực tiếp trên trình duyệt như bình thường.';

  @override
  String get lockTitle => 'Tmy LINK đang khoá';

  @override
  String get lockEnterPin => 'Nhập PIN';

  @override
  String get lockUnlock => 'Mở khoá';

  @override
  String get lockUseBiometric => 'Dùng sinh trắc học / Windows Hello';

  @override
  String get lockBiometricReason => 'Mở khoá Tmy LINK';

  @override
  String get lockBiometricTitle => 'Cần xác thực';

  @override
  String get lockBiometricHint => 'Xác minh danh tính';

  @override
  String get lockBiometricCancel => 'Dùng mã PIN';

  @override
  String lockWrongPin(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'PIN sai ($count lần)',
      one: 'PIN sai (1 lần)',
    );
    return '$_temp0';
  }

  @override
  String lockWait(int seconds) {
    return 'Thử lại sau $seconds giây';
  }

  @override
  String get lockSetting => 'Khoá app bằng PIN';

  @override
  String get lockSettingHelp => 'Hỏi PIN khi mở app và khi quay lại sau 1 phút.';

  @override
  String get lockBiometric => 'Mở khoá bằng sinh trắc học / Windows Hello';

  @override
  String get lockChangePin => 'Đổi PIN';

  @override
  String get lockNow => 'Khoá ngay';

  @override
  String get lockEnabledInfo => 'Đã bật khoá app.';

  @override
  String get lockDisableTitle => 'Tắt khoá app?';

  @override
  String get lockDisableBody => 'Ai cầm máy đang mở cũng xem được danh bạ của bạn.';

  @override
  String get lockDisable => 'Tắt khoá';

  @override
  String get pinSetTitle => 'Đặt PIN';

  @override
  String get pinSetBody => 'PIN gồm 4-12 chữ số, chỉ dùng để mở app trên máy này.';

  @override
  String get pinNew => 'PIN mới';

  @override
  String get pinConfirm => 'Nhập lại PIN';

  @override
  String get pinRule => 'PIN phải gồm 4-12 chữ số.';

  @override
  String get pinMismatch => 'Hai lần nhập không khớp.';

  @override
  String get errorDbKey => 'Khoá mã hoá dữ liệu không đúng hoặc không lấy được.';

  @override
  String get errorDbTooNew => 'Dữ liệu được tạo bởi phiên bản app mới hơn. Hãy cập nhật app.';

  @override
  String get errorStorage => 'Lỗi lưu trữ trên thiết bị.';

  @override
  String get errorNotFound => 'Không tìm thấy mục này (có thể đã bị xoá).';

  @override
  String get errorInvalidInput => 'Dữ liệu không hợp lệ.';

  @override
  String get errorPackTooLarge => 'Tệp quá lớn để là gói cấu hình (tối đa 1 MiB).';

  @override
  String get errorPackMalformed => 'Tệp không phải gói cấu hình hợp lệ.';

  @override
  String get errorPackUnsupported => 'Gói dùng định dạng mới hơn bản app này. Hãy cập nhật app.';

  @override
  String get errorPackBadSignature => 'Chữ ký của gói không hợp lệ: gói đã bị sửa hoặc giả mạo. Không dùng tệp này.';

  @override
  String get errorPackUntrustedKey =>
      'Gói được ký bằng khoá khác với khoá đơn vị đã tin trên máy này. Hãy hỏi lại đơn vị phát hành.';

  @override
  String get errorPackFingerprint => 'Vân tay không khớp - gói chưa được cài.';

  @override
  String get errorPackRollback => 'Gói cũ hơn bản đang cài - không thể quay về bản cũ.';

  @override
  String get errorPackEquivocation =>
      'Cùng số bản nhưng nội dung khác bản đang cài - gói đáng ngờ, hãy báo đơn vị phát hành.';

  @override
  String get errorPackExpired => 'Gói đã hết hạn. Xin đơn vị bản mới.';

  @override
  String get errorPackNotYetValid => 'Gói chưa đến ngày hiệu lực - kiểm tra ngày giờ của máy.';

  @override
  String get errorPackNotInstalled => 'Gói này chưa được cài.';

  @override
  String get errorOpenFailed => 'Không mở được trình duyệt cho địa chỉ này.';

  @override
  String get errorFileUnreadable => 'Không đọc được tệp đã chọn.';

  @override
  String get errorUnknown => 'Đã có lỗi. Hãy thử lại.';

  @override
  String get actionContinue => 'Tiếp tục';

  @override
  String get pinCurrentTitle => 'Xác nhận PIN hiện tại';

  @override
  String get pinCurrent => 'PIN hiện tại';

  @override
  String get navDocuments => 'Văn bản';

  @override
  String get docsTitle => 'Sổ văn bản';

  @override
  String get docsTabIncoming => 'Văn bản đến';

  @override
  String get docsTabOutgoing => 'Văn bản đi';

  @override
  String get docsAdd => 'Thêm văn bản';

  @override
  String get docsEdit => 'Sửa văn bản';

  @override
  String get docsSearchHint => 'Tìm số, trích yếu, cơ quan, người xử lý';

  @override
  String get docsFilterStatus => 'Trạng thái';

  @override
  String get docsFilterOverdue => 'Quá hạn';

  @override
  String get docsFilterDueSoon => 'Sắp tới hạn';

  @override
  String get docsClearFilters => 'Xoá bộ lọc';

  @override
  String get docsColumns => 'Chọn cột';

  @override
  String get docsColNumber => 'Số, ký hiệu';

  @override
  String get docsColIssuedOn => 'Ngày ban hành';

  @override
  String get docsColReceivedOn => 'Ngày nhận';

  @override
  String get docsColIssuer => 'Cơ quan ban hành';

  @override
  String get docsColRecipient => 'Nơi nhận';

  @override
  String get docsColSummary => 'Trích yếu';

  @override
  String get docsColAssignee => 'Người xử lý';

  @override
  String get docsColDepartment => 'Bộ phận';

  @override
  String get docsColDueOn => 'Hạn xử lý';

  @override
  String get docsColStatus => 'Trạng thái';

  @override
  String get docsColUrgency => 'Độ khẩn';

  @override
  String get docsColDoneOn => 'Ngày xong';

  @override
  String get docsColLeader => 'Lãnh đạo chỉ đạo';

  @override
  String get docsColCoDepartments => 'Phòng / đơn vị phối hợp';

  @override
  String get docsColExpectedOutput => 'Sản phẩm / văn bản kết quả';

  @override
  String get docsColRemark => 'Ghi chú';

  @override
  String get docsDirection => 'Loại văn bản';

  @override
  String get statusNew => 'Mới';

  @override
  String get statusInProgress => 'Đang xử lý';

  @override
  String get statusDone => 'Đã xong';

  @override
  String get statusCancelled => 'Đã huỷ';

  @override
  String get urgencyNormal => 'Thường';

  @override
  String get urgencyUrgent => 'Khẩn';

  @override
  String get urgencyFlash => 'Hoả tốc';

  @override
  String dueOverdue(int days) {
    return 'Quá hạn $days ngày';
  }

  @override
  String get dueToday => 'Hạn hôm nay';

  @override
  String dueSoon(int days) {
    return 'Còn $days ngày';
  }

  @override
  String get docsEmptyTitle => 'Chưa có văn bản nào';

  @override
  String get docsEmptyBody => 'Thêm văn bản để theo dõi trạng thái và hạn xử lý.';

  @override
  String get docsNoMatch => 'Không có kết quả khớp bộ lọc';

  @override
  String get docsLoadError => 'Không tải được dữ liệu';

  @override
  String get docsDeleteTitle => 'Xoá văn bản?';

  @override
  String docsDeleteBody(String name) {
    return 'Văn bản \"$name\" sẽ bị xoá khỏi sổ, kể cả trên các thiết bị đồng bộ.';
  }

  @override
  String get docsSaved => 'Đã lưu văn bản.';

  @override
  String get quickStatus => 'Đổi tình trạng';

  @override
  String get quickStatusTitle => 'Tình trạng xử lý';

  @override
  String get quickOutput => 'Ghi sản phẩm / văn bản kết quả';

  @override
  String get quickOutputTitle => 'Sản phẩm / văn bản kết quả';

  @override
  String get quickExtend => 'Gia hạn';

  @override
  String get quickExtendTitle => 'Chọn hạn xử lý mới';

  @override
  String get docsDeleted => 'Đã xoá văn bản.';

  @override
  String get docsSecretWarning =>
      'Không nhập, không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp đính kèm được mã hoá và chỉ lưu trên máy này.';

  @override
  String get docsNoNumber => '(chưa có số)';

  @override
  String docsRowActions(String name) {
    return 'Thao tác cho văn bản $name';
  }

  @override
  String docsSortBy(String column) {
    return 'Sắp xếp theo $column';
  }

  @override
  String get formRequired => 'Bắt buộc nhập';

  @override
  String formTooLong(int max) {
    return 'Tối đa $max ký tự';
  }

  @override
  String get formDateInvalid => 'Ngày không hợp lệ (dd/mm/yyyy)';

  @override
  String get formDateBeforeIssued => 'Không được trước ngày ban hành';

  @override
  String get formPickDate => 'Chọn ngày';

  @override
  String get tablePageSizeLabel => 'Số bản ghi mỗi trang';

  @override
  String get tablePerPage => '/ trang';

  @override
  String tableRange(String from, String to, String total) {
    return '$from-$to / $total';
  }

  @override
  String tableRangeFiltered(String from, String to, String total, String all) {
    return '$from-$to / $total (lọc từ $all)';
  }

  @override
  String tableCount(String count) {
    return '$count mục';
  }

  @override
  String tableCountFiltered(String count, String all) {
    return '$count mục (lọc từ $all)';
  }

  @override
  String tableAnnounce(String from, String to, String total) {
    return 'Đang hiển thị $from đến $to trong $total mục';
  }

  @override
  String get tablePagination => 'Phân trang';

  @override
  String get tablePrev => 'Trước';

  @override
  String get tableNext => 'Sau';

  @override
  String tablePage(int page) {
    return 'Trang $page';
  }

  @override
  String get tableGoToPage => 'Tới trang';

  @override
  String get settingsReminders => 'Nhắc việc';

  @override
  String get reminderSetting => 'Nhắc hạn xử lý văn bản';

  @override
  String get reminderSettingHelp =>
      'Thông báo của hệ điều hành vào ngày có văn bản quá hạn hoặc sắp tới hạn, cả khi app đã đóng. Thông báo chỉ ghi số lượng, không ghi nội dung văn bản.';

  @override
  String get reminderMilestones => 'Mốc nhắc trước hạn';

  @override
  String get reminderMilestonesHelp => 'Văn bản quá hạn luôn được nhắc mỗi ngày.';

  @override
  String reminderMilestoneDays(int days) {
    return '$days ngày';
  }

  @override
  String get reminderMilestoneOnDue => 'Đúng hạn';

  @override
  String get reminderNoDueSetting => 'Nhắc văn bản chưa có hạn';

  @override
  String get reminderNoDueSettingHelp => 'Thứ Hai hằng tuần vào giờ nhắc, chỉ ghi số lượng.';

  @override
  String get reminderHourLabel => 'Giờ nhắc';

  @override
  String reminderHourValue(int hour) {
    return '$hour giờ';
  }

  @override
  String get reminderPermissionTitle => 'Cho phép thông báo?';

  @override
  String get reminderPermissionBody =>
      'Để nhắc hạn xử lý, app cần quyền hiện thông báo. Thông báo chỉ ghi số văn bản quá hạn hoặc sắp tới hạn - không ghi trích yếu, số ký hiệu - và không gửi gì ra khỏi máy. Có thể tắt bất cứ lúc nào trong Cài đặt.';

  @override
  String get reminderPermissionContinue => 'Tiếp tục';

  @override
  String get reminderBlocked =>
      'Hệ điều hành đang chặn thông báo của app. Bật lại trong cài đặt thông báo của máy rồi bấm Thử lại.';

  @override
  String get reminderRetry => 'Thử lại';

  @override
  String reminderActive(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Đã lập $count lời nhắc trong 14 ngày tới.',
      zero: 'Không có văn bản nào cần nhắc trong 14 ngày tới.',
    );
    return '$_temp0';
  }

  @override
  String get reminderUnsupported => 'Máy này chưa hỗ trợ nhắc việc bằng thông báo.';

  @override
  String get reminderFailed => 'Chưa lập được lịch nhắc. Bấm Thử lại; nếu vẫn lỗi, tắt rồi bật lại nhắc việc.';

  @override
  String get uwNotifyExplain =>
      'Bật thông báo để nhận đôn đốc và nhắc việc khi không mở app. Thông báo chỉ ghi số lượng, không ghi nội dung văn bản.';

  @override
  String get uwNotifyEnable => 'Bật thông báo';

  @override
  String get uwNotifyDenied => 'Thông báo đang bị tắt. Bật lại trong Cài đặt của máy để nhận đôn đốc.';

  @override
  String get uwAutostart => 'Mở cùng Windows';

  @override
  String get uwAutostartHelp =>
      'App chạy ẩn ở khay hệ thống khi đăng nhập Windows để nhận đôn đốc và nhắc việc. Đóng cửa sổ chỉ thu app xuống khay; muốn tắt hẳn, bấm chuột phải biểu tượng ở khay rồi chọn Thoát.';

  @override
  String get uwAutostartBlocked => 'Windows đang tắt mục này. Bật lại trong Cài đặt Windows > Ứng dụng > Khởi động.';

  @override
  String get uwTrayStopped => 'Đã dừng nhận đôn đốc, mở app để xem';

  @override
  String get uwTrayNoticeTitle => 'Tmy LINK vẫn chạy ở khay';

  @override
  String get uwTrayNoticeBody =>
      'App tiếp tục nhận đôn đốc và nhắc việc. Muốn tắt hẳn: bấm chuột phải biểu tượng ở khay rồi chọn Thoát.';

  @override
  String get unitNotifyNudgeTitle => 'Đôn đốc mới';

  @override
  String unitNotifyNudgeBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Bạn có $count đôn đốc mới - mở app để xem',
    );
    return '$_temp0';
  }

  @override
  String get unitNotifySummary => 'Có văn bản quá hạn trong phạm vi theo dõi';

  @override
  String get reminderTitle => 'Nhắc việc văn bản';

  @override
  String reminderOverdue(int count) {
    return '$count văn bản quá hạn';
  }

  @override
  String reminderDueToday(int count) {
    return '$count tới hạn hôm nay';
  }

  @override
  String reminderDueIn(int count, int days) {
    return '$count tới hạn sau $days ngày';
  }

  @override
  String reminderNoDue(int count) {
    return '$count chưa có hạn xử lý';
  }

  @override
  String get docsImport => 'Nhập từ tệp';

  @override
  String get docsExportCsv => 'Xuất CSV';

  @override
  String get docsExportXlsx => 'Xuất Excel (XLSX)';

  @override
  String get docsExported => 'Đã lưu tệp xuất.';

  @override
  String get docsMoreActions => 'Nhập / Xuất tệp';

  @override
  String get importTitle => 'Nhập sổ văn bản từ tệp';

  @override
  String get importSecretTitle => 'Trước khi nhập tệp';

  @override
  String get importSecretBody =>
      'Tệp KHÔNG được chứa văn bản mật, tối mật, tuyệt mật. Dòng có dấu hiệu độ mật sẽ bị bỏ qua. Chỉ nhập thông tin quản lý: số, ngày, trích yếu, người xử lý, hạn xử lý.';

  @override
  String get importPickFile => 'Chọn tệp CSV/XLSX';

  @override
  String get importFileType => 'Bảng tính CSV/Excel';

  @override
  String importFileInfo(String kind, int rows) {
    return '$kind · $rows dòng dữ liệu';
  }

  @override
  String get importSheets => 'Trang tính nhập';

  @override
  String get importSheetsHint =>
      'Bỏ chọn trang chép lại dữ liệu của trang khác (vd. \"Tổng hợp\") để không nhập trùng. Phải giữ ít nhất một trang.';

  @override
  String importSheetChip(String name, int rows) {
    return '$name · $rows dòng';
  }

  @override
  String get importMapping => 'Ghép cột';

  @override
  String get importMappingHint => 'Chọn trường cho từng cột của tệp. Cột \"Trích yếu\" là bắt buộc.';

  @override
  String get importSkipColumn => 'Bỏ qua cột này';

  @override
  String importColumnSample(String value) {
    return 'Ví dụ: $value';
  }

  @override
  String get importDefaultDirection => 'Loại văn bản khi tệp không có cột \"Hướng\"';

  @override
  String importPreview(int count) {
    return 'Xem trước $count dòng đầu';
  }

  @override
  String importLine(int line) {
    return 'Dòng $line';
  }

  @override
  String importSheetLine(String sheet, int line) {
    return 'Trang \"$sheet\", dòng $line';
  }

  @override
  String get importChecking => 'Đang kiểm tra tệp...';

  @override
  String importSummary(int valid, int skipped) {
    return '$valid dòng sẽ được nhập, $skipped dòng bị bỏ qua';
  }

  @override
  String get importIssues => 'Dòng bị bỏ qua';

  @override
  String importIssueEmpty(String field) {
    return '$field: chưa có giá trị';
  }

  @override
  String importIssueTooLong(String field, int max) {
    return '$field: quá $max ký tự';
  }

  @override
  String importIssueFormat(String field) {
    return '$field: sai định dạng';
  }

  @override
  String importIssueOutOfRange(String field) {
    return '$field: không hợp lệ (ví dụ trước ngày ban hành)';
  }

  @override
  String get importIssueConfidential => 'Có dấu hiệu văn bản mật - không nhập';

  @override
  String get importIssueDuplicate => 'Trùng văn bản đã có (cùng loại, số, ngày ban hành)';

  @override
  String importMoreIssues(int count) {
    return '... và $count dòng khác';
  }

  @override
  String importCommit(int count) {
    return 'Nhập $count văn bản';
  }

  @override
  String importDone(int count) {
    return 'Đã nhập $count văn bản.';
  }

  @override
  String get importFieldIssuer => 'Cơ quan ban hành / nơi nhận';

  @override
  String get errorImportTooLarge => 'Tệp quá lớn (tối đa 16 MB).';

  @override
  String get errorImportTooManyRows => 'Tệp quá nhiều dòng (tối đa 20.000 dòng mỗi lần nhập).';

  @override
  String get errorImportTooManyColumns => 'Tệp quá nhiều cột (tối đa 64 cột).';

  @override
  String get errorImportEncoding =>
      'Tệp CSV không phải UTF-8. Trong Excel chọn Lưu thành \"CSV UTF-8\", hoặc lưu dạng .xlsx.';

  @override
  String get errorImportEmpty => 'Tệp không có dữ liệu.';

  @override
  String get errorImportMalformed =>
      'Tệp hỏng hoặc không phải CSV/XLSX. Tệp .xls cũ hoặc có mật khẩu: mở bằng Excel rồi lưu lại dạng .xlsx.';

  @override
  String get errorImportSummaryNotMapped => 'Chưa chọn cột \"Trích yếu\".';

  @override
  String get errorFileUnwritable => 'Không ghi được tệp.';

  @override
  String get importLineHeader => 'Dòng';

  @override
  String get navDashboard => 'Tổng quan';

  @override
  String get dashTitle => 'Tổng quan';

  @override
  String get dashRefresh => 'Tải lại';

  @override
  String get dashLocalOnly => 'Số liệu đọc từ dữ liệu trên máy này, không gửi đi đâu.';

  @override
  String get dashOpenDocs => 'Đang xử lý';

  @override
  String get dashOpenDocsHint => 'Mới + đang xử lý';

  @override
  String get dashOverdue => 'Quá hạn';

  @override
  String get dashDueSoon => 'Sắp tới hạn';

  @override
  String dashDueSoonHint(int days) {
    return 'Trong $days ngày tới';
  }

  @override
  String get dashDone => 'Đã xong';

  @override
  String get dashByStatus => 'Văn bản theo trạng thái';

  @override
  String get dashNoDocs => 'Chưa có văn bản nào trong sổ.';

  @override
  String dashDueNext(int days) {
    return 'Hạn xử lý $days ngày tới';
  }

  @override
  String dashDueNextEmpty(int days) {
    return 'Không có văn bản nào tới hạn trong $days ngày tới.';
  }

  @override
  String dashDueBar(String date, int count) {
    return '$date: $count văn bản tới hạn';
  }

  @override
  String get dashToday => 'Hôm nay';

  @override
  String get dashHealth => 'Tình trạng hệ thống';

  @override
  String get dashHealthHint => 'Kết quả kiểm tra truy cập 7 ngày gần nhất, chỉ lưu trên máy này.';

  @override
  String get dashHealthEmpty => 'Chưa có hệ thống nào được giám sát';

  @override
  String get dashHealthEmptyBody =>
      'Giám sát truy cập tắt mặc định. Khi bật trong Cài đặt, kết quả kiểm tra sẽ hiện ở đây.';

  @override
  String get healthUp => 'Hoạt động';

  @override
  String get healthSlow => 'Chậm';

  @override
  String get healthDown => 'Không truy cập được';

  @override
  String get healthUnknown => 'Chưa kiểm tra';

  @override
  String get healthPaused => 'Đã tắt giám sát';

  @override
  String healthLatency(int ms) {
    return '$ms ms';
  }

  @override
  String healthChecked(String time) {
    return 'Kiểm lúc $time';
  }

  @override
  String healthCertSoon(int days) {
    return 'Chứng thư hết hạn sau $days ngày';
  }

  @override
  String get healthCertExpired => 'Chứng thư đã hết hạn';

  @override
  String healthDay(String date, int total, int up, int slow, int down) {
    return '$date: $total lượt kiểm - $up tốt, $slow chậm, $down lỗi';
  }

  @override
  String healthDayAvg(int ms) {
    return 'phản hồi TB $ms ms';
  }

  @override
  String healthDayEmpty(String date) {
    return '$date: chưa có lượt kiểm';
  }

  @override
  String get healthLegend => 'Mỗi ô là một ngày, cũ bên trái';

  @override
  String get dashLoadError => 'Không tải được số liệu';

  @override
  String get monitorSetting => 'Giám sát truy cập';

  @override
  String get monitorSettingHelp =>
      'Định kỳ gửi yêu cầu HEAD (chỉ hỏi máy chủ còn trả lời không - không đọc nội dung, không gửi thông tin đăng nhập hay định danh) tới các hệ thống bạn bật giám sát, rồi báo bằng thông báo của máy khi sập, chậm hoặc chứng thư sắp hết hạn. Kết quả chỉ lưu trên máy này. Mặc định tắt.';

  @override
  String get monitorIntervalLabel => 'Chu kỳ kiểm';

  @override
  String monitorIntervalValue(int minutes) {
    return '$minutes phút';
  }

  @override
  String get monitorSlowLabel => 'Coi là chậm khi quá';

  @override
  String monitorSlowValue(int seconds) {
    return '$seconds giây';
  }

  @override
  String get monitorMetered => 'Cho phép dùng dữ liệu di động';

  @override
  String get monitorMeteredHelp =>
      'Mặc định chỉ kiểm khi có Wi-Fi. Android tự hoãn lượt kiểm khi pin yếu hoặc máy đang tiết kiệm pin.';

  @override
  String get monitorDesktopNote =>
      'Trên máy tính, giám sát chỉ chạy khi app đang mở - không chạy nền, không tự khởi động cùng máy.';

  @override
  String monitorSystemsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Đang giám sát $count hệ thống.',
      zero: 'Chưa hệ thống nào bật giám sát - bật cho từng hệ thống bằng nút ⋮ trên thẻ ở Danh bạ.',
    );
    return '$_temp0';
  }

  @override
  String monitorDownTitle(String name) {
    return '$name không truy cập được';
  }

  @override
  String monitorRecoveredTitle(String name) {
    return '$name đã truy cập lại được';
  }

  @override
  String monitorSlowTitle(String name) {
    return '$name phản hồi chậm';
  }

  @override
  String monitorCertTitle(String name) {
    return 'Chứng thư bảo mật của $name sắp hết hạn';
  }

  @override
  String monitorBodyLatency(int ms) {
    return 'Phản hồi sau $ms ms.';
  }

  @override
  String get monitorBodyDown => 'Lượt kiểm vừa rồi không nhận được trả lời hợp lệ.';

  @override
  String monitorBodyCert(String date) {
    return 'Hết hạn ngày $date. Báo bộ phận quản trị hệ thống.';
  }

  @override
  String systemActions(String name) {
    return 'Thao tác khác cho $name';
  }

  @override
  String get systemMonitorOn => 'Bật giám sát';

  @override
  String get systemMonitorOff => 'Tắt giám sát';

  @override
  String get systemCheckNow => 'Kiểm ngay';

  @override
  String get systemMonitored => 'Đang giám sát';

  @override
  String checkNowUp(String name, int ms) {
    return '$name: truy cập được ($ms ms)';
  }

  @override
  String checkNowSlow(String name, int ms) {
    return '$name: truy cập được nhưng chậm ($ms ms)';
  }

  @override
  String checkNowDown(String name) {
    return '$name: không truy cập được';
  }

  @override
  String get errorMonitorRateLimited => 'Hệ thống này vừa được kiểm. Mỗi hệ thống chỉ kiểm tối đa 5 phút một lần.';

  @override
  String packMonitorHeading(int count) {
    return 'Gói gợi ý giám sát $count hệ thống';
  }

  @override
  String get packMonitorHelp =>
      'Đánh dấu hệ thống bạn muốn giám sát truy cập (mặc định không chọn). Giám sát chỉ chạy khi bật \"Giám sát truy cập\" trong Cài đặt.';

  @override
  String packPrivateHeading(int count) {
    return 'Gói xin quyền kiểm $count địa chỉ trong mạng nội bộ';
  }

  @override
  String get packPrivateConfirm =>
      'Cho phép kiểm các địa chỉ nội bộ này (chỉ đúng các mục trên, thu hồi được trong Cài đặt)';

  @override
  String packPrivateAllowed(int count) {
    return 'Đã cho phép kiểm $count địa chỉ nội bộ';
  }

  @override
  String get packPrivateRevoke => 'Thu hồi quyền mạng nội bộ';

  @override
  String get errorPackPrivateRange =>
      'Gói xin quyền một dải địa chỉ nội bộ quá rộng (rộng hơn /24 hoặc /64) nên bị từ chối. Liên hệ đơn vị phát hành.';

  @override
  String get syncTitle => 'Đồng bộ thiết bị';

  @override
  String get syncSettingsEntry => 'Đồng bộ với máy khác';

  @override
  String get syncOpenHelp =>
      'Đồng bộ danh bạ, sổ văn bản giữa máy tính và điện thoại trong cùng mạng Wi-Fi - không qua internet.';

  @override
  String get syncPrivacyTitle => 'Dữ liệu đi thẳng giữa hai thiết bị';

  @override
  String get syncPrivacyBody =>
      'Chỉ trong cùng mạng nội bộ, mã hoá hai chiều, chỉ với máy đã ghép đôi; không qua internet hay máy chủ nào. Cổng đồng bộ chỉ mở khi màn này đang mở và tự đóng sau 10 phút không dùng.';

  @override
  String get syncStarting => 'Đang mở cổng đồng bộ…';

  @override
  String get syncOpenNow => 'Đang sẵn sàng đồng bộ - mở màn này trên máy kia';

  @override
  String get syncClosedNow => 'Cổng đồng bộ đang đóng';

  @override
  String get syncIdleClosed => 'Đã đóng cổng sau 10 phút không có thiết bị nào nối tới.';

  @override
  String get syncReopen => 'Mở lại';

  @override
  String syncThisDevice(String name, String fingerprint) {
    return 'Máy này: $name · $fingerprint';
  }

  @override
  String get syncPairNew => 'Ghép đôi thiết bị mới';

  @override
  String get syncShowQr => 'Hiện mã QR';

  @override
  String get syncScanQr => 'Quét mã QR';

  @override
  String get syncEnterAddress => 'Nhập địa chỉ, so mã số';

  @override
  String get syncPairedDevices => 'Thiết bị đã ghép đôi';

  @override
  String get syncNoDevices => 'Chưa ghép đôi thiết bị nào.';

  @override
  String get syncNearby => 'đang ở gần';

  @override
  String get syncNotNearby => 'chưa thấy trong mạng';

  @override
  String get syncNeverSynced => 'chưa đồng bộ lần nào';

  @override
  String syncLastSynced(String time) {
    return 'đồng bộ lúc $time';
  }

  @override
  String get syncNow => 'Đồng bộ';

  @override
  String syncUpToDate(String name) {
    return 'Đã khớp với $name - không có thay đổi mới.';
  }

  @override
  String syncDone(String name, int count) {
    return 'Đã đồng bộ với $name: nhận $count thay đổi.';
  }

  @override
  String syncPaired(String name) {
    return 'Đã ghép đôi với $name. Bấm \"Đồng bộ\" khi máy đó mở màn này.';
  }

  @override
  String get syncRemove => 'Gỡ ghép đôi';

  @override
  String syncRemoveTitle(String name) {
    return 'Gỡ ghép đôi với $name?';
  }

  @override
  String get syncRemoveBody =>
      'Máy đó sẽ không đồng bộ được với máy này nữa cho tới khi ghép đôi lại. Dữ liệu trên cả hai máy giữ nguyên.';

  @override
  String get syncFirewallTitle => 'Cho phép trong mạng riêng';

  @override
  String get syncFirewallBody =>
      'Để máy kia nối tới, app mở một cổng trong mạng nội bộ khi màn này mở. Windows có thể hỏi quyền tường lửa: chỉ chọn \"Mạng riêng\" (Private networks), KHÔNG chọn mạng công cộng. App không nhận kết nối từ internet.';

  @override
  String get syncCameraTitle => 'Dùng camera để quét mã';

  @override
  String get syncCameraBody =>
      'App cần camera chỉ để đọc mã QR trên màn hình máy kia. Ảnh chỉ xử lý trong bộ nhớ máy này, không lưu, không gửi đi. Không ghi âm.';

  @override
  String get syncCameraDenied =>
      'Chưa có quyền camera. Cho phép trong Cài đặt của máy, hoặc dùng \"Nhập địa chỉ, so mã số\".';

  @override
  String get syncCameraNone => 'Không mở được camera. Dùng \"Nhập địa chỉ, so mã số\".';

  @override
  String get syncScanHelp => 'Hướng camera vào mã QR trên màn \"Đồng bộ thiết bị\" của máy kia.';

  @override
  String get syncQrHelp => 'Trên máy kia, mở Đồng bộ thiết bị → Quét mã QR.';

  @override
  String get syncQrSemantics => 'Mã QR ghép đôi';

  @override
  String syncQrExpiresIn(int seconds) {
    return 'Mã hết hạn sau $seconds giây';
  }

  @override
  String get syncQrRenew => 'Tạo mã mới';

  @override
  String syncAddressHint(String addresses) {
    return 'Máy không có camera: chọn \"So mã số\" rồi nhập $addresses trên máy kia.';
  }

  @override
  String get syncUseSas => 'So mã số';

  @override
  String get syncUseQr => 'Dùng mã QR';

  @override
  String get syncSasTitle => 'Ghép đôi bằng so mã số';

  @override
  String get syncSasHostHelp => 'Trên máy kia, chọn \"Nhập địa chỉ, so mã số\" rồi nhập một trong các địa chỉ:';

  @override
  String get syncSasJoinHelp => 'Nhập địa chỉ hiện trên máy kia (Hiện mã QR → So mã số).';

  @override
  String get syncAddressLabel => 'Địa chỉ (IP:cổng)';

  @override
  String get syncConnect => 'Kết nối';

  @override
  String syncSasCompare(String name) {
    return 'So mã dưới đây với mã trên $name. Chỉ bấm \"Khớp\" khi hai mã GIỐNG HỆT nhau.';
  }

  @override
  String syncSasCodeSemantics(String digits) {
    return 'Mã so: $digits';
  }

  @override
  String get syncSasMatch => 'Khớp';

  @override
  String get syncSasMismatch => 'Không khớp';

  @override
  String get syncPairing => 'Đang ghép đôi…';

  @override
  String get syncErrBadQr => 'Mã QR không phải mã ghép đôi của Tmy LINK.';

  @override
  String get syncErrPublic => 'Chỉ đồng bộ trong mạng nội bộ - địa chỉ này thuộc internet nên bị từ chối.';

  @override
  String get syncErrExpired => 'Mã ghép đôi đã hết hạn. Tạo mã mới trên máy kia.';

  @override
  String get syncErrNoNetwork => 'Máy này chưa nối mạng nội bộ (Wi-Fi/LAN).';

  @override
  String get syncErrConnect =>
      'Không nối được tới máy kia. Kiểm tra hai máy cùng Wi-Fi, màn Đồng bộ thiết bị đang mở, và tường lửa cho phép mạng riêng.';

  @override
  String get syncErrLocked => 'Sai quá nhiều lần - ghép đôi tạm khoá 10 phút.';

  @override
  String get syncErrRejected => 'Ghép đôi bị từ chối, hoặc máy kia đã gỡ ghép đôi với máy này.';

  @override
  String get syncErrSchema => 'Hai máy khác phiên bản dữ liệu - cập nhật app trên cả hai máy rồi thử lại.';

  @override
  String get syncErrClock => 'Đồng hồ hai máy lệch quá 1 giờ - chỉnh giờ rồi đồng bộ lại.';

  @override
  String get syncErrAddress => 'Địa chỉ phải có dạng IP:cổng, ví dụ 192.168.1.20:41234.';

  @override
  String get syncErrIdentity => 'Không dùng được danh tính thiết bị trong kho bí mật của máy.';

  @override
  String get syncErrCorrupt => 'Dữ liệu nhận về không hợp lệ nên đã bị bỏ qua.';

  @override
  String get syncErrStorageKey =>
      'Khoá kho đồng bộ trên máy này không khớp nên không đọc được danh sách thiết bị đã ghép đôi. Hãy xoá danh sách thiết bị đã ghép đôi rồi ghép đôi lại.';

  @override
  String get syncResetPairings => 'Xoá danh sách thiết bị đã ghép';

  @override
  String get syncResetPairingsTitle => 'Xoá danh sách thiết bị đã ghép đôi?';

  @override
  String get syncResetPairingsBody =>
      'Máy này sẽ quên mọi thiết bị đã ghép đôi; bạn cần ghép đôi lại từng thiết bị. Danh bạ, sổ văn bản và dữ liệu khác trên máy giữ nguyên.';

  @override
  String get backupTitle => 'Sao lưu dữ liệu';

  @override
  String get backupExport => 'Xuất bản sao lưu';

  @override
  String get backupExportHelp =>
      'Lưu toàn bộ danh bạ, sổ văn bản, nhắc việc, ghi chú vào một tệp .tsubak ở nơi bạn chọn. Tệp không được gửi đi đâu.';

  @override
  String get backupRestore => 'Khôi phục từ bản sao lưu';

  @override
  String get backupRestoreHelp =>
      'Gộp dữ liệu trong tệp .tsubak vào máy này - bản ghi trên máy mới hơn được giữ nguyên.';

  @override
  String get backupEncrypt => 'Mã hoá bằng mật khẩu (khuyên dùng)';

  @override
  String get backupEncryptOff =>
      'Không mã hoá: ai có tệp đều đọc được toàn bộ sổ văn bản. Chỉ tắt khi bạn tự cất tệp ở nơi an toàn.';

  @override
  String get backupPassword => 'Mật khẩu sao lưu';

  @override
  String get backupPasswordConfirm => 'Nhập lại mật khẩu';

  @override
  String get backupPasswordHelp =>
      'Ít nhất 10 ký tự. App không lưu mật khẩu này - quên mật khẩu là không mở được bản sao lưu.';

  @override
  String get backupPasswordShort => 'Mật khẩu cần ít nhất 10 ký tự.';

  @override
  String get backupPasswordMismatch => 'Hai lần nhập không khớp.';

  @override
  String get backupCreate => 'Tạo bản sao lưu';

  @override
  String get backupWorking => 'Đang xử lý - mã hoá/giải mã có thể mất vài giây…';

  @override
  String backupSaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Đã lưu bản sao lưu ($count bản ghi).',
      zero: 'Đã lưu bản sao lưu (chưa có bản ghi nào).',
    );
    return '$_temp0';
  }

  @override
  String get backupFileType => 'Bản sao lưu Tmy LINK (.tsubak)';

  @override
  String get backupUnlockTitle => 'Nhập mật khẩu bản sao lưu';

  @override
  String get backupRestoreTitle => 'Khôi phục dữ liệu?';

  @override
  String get backupRestoreBody =>
      'Bản ghi trong tệp sẽ được gộp vào máy này. Bản nào trên máy mới hơn được giữ nguyên; bản ghi đã xoá không sống lại. Thiết bị đã ghép đôi nhận các thay đổi ở lần đồng bộ kế.';

  @override
  String get backupRestoreAction => 'Khôi phục';

  @override
  String backupRestored(int applied, int skipped) {
    return 'Đã khôi phục $applied bản ghi, giữ nguyên $skipped bản ghi trên máy.';
  }

  @override
  String get errorBackupNotTsubak => 'Tệp này không phải bản sao lưu .tsubak.';

  @override
  String get errorBackupNewer => 'Bản sao lưu được tạo từ phiên bản app mới hơn - hãy cập nhật app rồi khôi phục lại.';

  @override
  String get errorBackupOlder => 'Bản sao lưu được tạo từ phiên bản app cũ mà phiên bản này chưa đọc được.';

  @override
  String get errorBackupWrongApp => 'Đây là bản sao lưu của ứng dụng khác.';

  @override
  String get errorBackupTooLarge => 'Tệp sao lưu quá lớn.';

  @override
  String get errorBackupDamaged => 'Bản sao lưu bị hỏng hoặc đã bị sửa - dữ liệu trên máy không bị thay đổi.';

  @override
  String get errorBackupWrongPassword => 'Mật khẩu không đúng.';

  @override
  String get errorBackupWeakPassword => 'Mật khẩu cần ít nhất 10 ký tự.';

  @override
  String get updateRequiredTitle => 'Cần cập nhật ứng dụng';

  @override
  String updateRequiredBody(String latest, String current) {
    return 'Đã có phiên bản $latest. Để bảo vệ an toàn cho bạn và hệ thống, phiên bản $current không còn được sử dụng. Vui lòng cập nhật lên phiên bản mới nhất.';
  }

  @override
  String get updateNow => 'Cập nhật ngay';

  @override
  String get updateExportData => 'Xuất dữ liệu';

  @override
  String get updateOpenFailed => 'Không mở được trang tải bản mới. Hãy tải bản mới nhất tại tmylink.tsumind.com.';

  @override
  String get updateBadgeWarning => 'Có phiên bản mới - cần cập nhật';

  @override
  String get updateBadgeCritical => 'Đã cũ nhiều phiên bản - cần cập nhật ngay';

  @override
  String updateDownloading(int percent, String received, String total) {
    return 'Đang tải bản cập nhật: $percent% ($received / $total)';
  }

  @override
  String get updateCancel => 'Huỷ';

  @override
  String get updateInstalling => 'Đang cài đặt - ứng dụng sẽ tự mở lại.';

  @override
  String get updateInstallingAndroid =>
      'Đang cài đặt. Nếu ứng dụng không tự mở lại, hãy chạm vào thông báo hoặc biểu tượng ứng dụng.';

  @override
  String get updateRetry => 'Thử lại';

  @override
  String get updateManualDownload => 'Tải thủ công';

  @override
  String get updateErrorNetwork => 'Không tải được bản cập nhật - hãy kiểm tra kết nối mạng rồi thử lại.';

  @override
  String get updateErrorVerify => 'Bản cập nhật tải về không qua được bước kiểm tra an toàn nên chưa được cài.';

  @override
  String get updateErrorIo => 'Không ghi được tệp cập nhật - ổ đĩa có thể đã đầy hoặc tệp đang bị khoá.';

  @override
  String get updateErrorNotNewer => 'Bản cập nhật không mới hơn phiên bản đang chạy nên chưa được cài.';

  @override
  String get updateErrorDraft => 'Không lưu tạm được biểu mẫu đang sửa nên chưa cài bản cập nhật.';

  @override
  String get updateErrorPermission => 'Cần cho phép Tmy LINK cài ứng dụng (màn cài đặt vừa mở) rồi bấm Thử lại.';

  @override
  String get updateErrorStorePending => 'Cửa hàng chưa có bản mới - thường chỉ chậm vài giờ, hãy thử lại sau.';

  @override
  String get docsDraftRestored =>
      'Đây là nội dung bạn đang sửa dở trước khi app cập nhật - chưa được lưu. Kiểm tra rồi bấm Lưu.';

  @override
  String get docsDraftLost => 'Không mở lại được văn bản đang sửa trước khi cập nhật (văn bản có thể đã bị xoá).';

  @override
  String aboutAppVersion(String version) {
    return 'Phiên bản $version';
  }

  @override
  String get unofficialTitle => 'Phiên bản không chính thức';

  @override
  String get unofficialBody =>
      'Ứng dụng này đã bị sửa đổi hoặc không được tải từ nguồn chính thức nên không thể kết nối với hệ thống TsuMIND. Hãy tải bản chính thức tại tsumind.com.';

  @override
  String get unofficialDownload => 'Tải bản chính thức';

  @override
  String get unofficialOpenFailed => 'Không mở được trang tải. Hãy tải bản chính thức tại tmylink.tsumind.com.';

  @override
  String get captureSetting => 'Cho phép chụp màn hình';

  @override
  String get captureSettingHelp =>
      'Tắt (mặc định): chặn chụp, ghi màn hình và che nội dung app trong danh sách ứng dụng gần đây để danh bạ, sổ văn bản không bị lộ.';

  @override
  String get captureEnableTitle => 'Cho phép chụp màn hình?';

  @override
  String get captureEnableBody =>
      'Ảnh chụp màn hình có thể chứa trích yếu văn bản, tên người và danh bạ hệ thống. Ảnh nằm ngoài vùng mã hoá của app và có thể được điện thoại tự sao lưu lên đám mây. Chỉ bật khi thật cần, tắt lại sau khi chụp xong.';

  @override
  String get captureEnable => 'Cho phép';

  @override
  String externalTitle(String target, String domain) {
    return 'Mở $target trên $domain?';
  }

  @override
  String get externalBodyBrowser =>
      'Tmy LINK sẽ mở trình duyệt của bạn tới địa chỉ dưới đây. Bạn có thể quay lại Tmy LINK bất cứ lúc nào.';

  @override
  String externalBodyStore(String store) {
    return 'Tmy LINK sẽ mở $store tới địa chỉ dưới đây. Bạn có thể quay lại Tmy LINK bất cứ lúc nào.';
  }

  @override
  String externalOpen(String target) {
    return 'Mở $target';
  }

  @override
  String get externalCancel => 'Huỷ';

  @override
  String get externalTargetDownload => 'trang tải về';

  @override
  String get externalTargetStore => 'trang cửa hàng';

  @override
  String get attachmentsTitle => 'Tệp đính kèm';

  @override
  String get attachmentsHint =>
      'Mã hoá, chỉ lưu trên máy này. Nhận PDF (tối đa 30 MB), Word/Excel .docx/.xlsx (20 MB), .doc/.xls (10 MB), ảnh JPG/PNG (10 MB); không nhận tệp có macro.';

  @override
  String get attachmentsUpload => 'Tải tệp lên';

  @override
  String get attachmentsEmpty => 'Chưa có tệp nào.';

  @override
  String get attachmentsPending => 'Tệp được lưu cùng văn bản khi bấm Lưu.';

  @override
  String get attachmentsFileType => 'Tài liệu';

  @override
  String get attachmentOpen => 'Mở';

  @override
  String get attachmentSaveAs => 'Lưu ra máy';

  @override
  String get attachmentDelete => 'Xoá tệp';

  @override
  String attachmentDeleteConfirm(String name) {
    return 'Xoá tệp \"$name\"? Không hoàn tác được.';
  }

  @override
  String get attachmentWarnTitle => 'Trước khi đính kèm';

  @override
  String get attachmentWarnBody =>
      'Không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp được mã hoá trong kho của app và chỉ lưu trên máy này: không đồng bộ sang thiết bị khác, chưa có trong bản sao lưu .tsubak.';

  @override
  String get attachmentWarnContinue => 'Chọn tệp';

  @override
  String docsDeleteAttachments(int count) {
    return '$count tệp đính kèm của văn bản cũng bị xoá vĩnh viễn (chưa có trong bản sao lưu).';
  }

  @override
  String attachmentsSomeFailed(int count) {
    return 'Văn bản đã lưu; $count tệp không đính kèm được.';
  }

  @override
  String attachmentAdded(int count) {
    return 'Đã đính kèm $count tệp.';
  }

  @override
  String get errorAttachmentTooLarge =>
      'Tệp vượt dung lượng cho phép: PDF tối đa 30 MB; .docx/.xlsx 20 MB; .doc/.xls và ảnh JPG/PNG 10 MB.';

  @override
  String get errorAttachmentTooMany => 'Mỗi văn bản đính kèm tối đa 20 tệp.';

  @override
  String get errorAttachmentDocumentFull => 'Tổng tệp đính kèm của một văn bản tối đa 100 MB.';

  @override
  String get errorAttachmentQuota => 'Đã dùng hết 2 GB dành cho tệp đính kèm trên máy này.';

  @override
  String get errorAttachmentBadType =>
      'Chỉ nhận PDF, Word (.docx, .doc), Excel (.xlsx, .xls), ảnh JPG/PNG - đúng nội dung với đuôi tệp, không đặt mật khẩu. Tệp xuất từ phần mềm khác: mở bằng Word/Excel rồi Lưu thành .docx/.xlsx.';

  @override
  String get errorAttachmentActiveContent =>
      'Tệp có macro, mã chạy được hoặc tệp nhúng - lưu lại thành bản thường (.docx, .xlsx) hoặc in ra PDF rồi đính kèm.';

  @override
  String get errorAttachmentBadName => 'Tên tệp không hợp lệ.';

  @override
  String get errorAttachmentConfidential => 'Tên tệp có dấu hiệu văn bản mật - không đính kèm.';

  @override
  String get errorAttachmentEmpty => 'Tệp rỗng.';

  @override
  String get errorAttachmentCorrupt => 'Tệp đính kèm bị hỏng, không mở được.';

  @override
  String get errorAttachmentNotFound => 'Không tìm thấy tệp đính kèm.';

  @override
  String get docsTabFollowUp => 'Đôn đốc';

  @override
  String get docsFilterNoDue => 'Chưa có hạn';

  @override
  String get docsFilterInProgress => 'Đang xử lý';

  @override
  String docsFilterDueWithin(int days) {
    return 'Đến hạn ≤ $days ngày';
  }

  @override
  String get docsFilterOpenAll => 'Tất cả việc còn mở';

  @override
  String get docsFilterAnyone => 'Tất cả';

  @override
  String get docsFilterDepartment => 'Phòng chủ trì';

  @override
  String get docsFilterAssignee => 'Chuyên viên';

  @override
  String get docsExportTracking => 'Xuất bảng theo dõi (mẫu đơn vị)';

  @override
  String get trackingTitle => 'Xuất bảng theo dõi, đôn đốc';

  @override
  String get trackingPeriod => 'Kỳ theo dõi';

  @override
  String get trackingMonth => 'Tháng';

  @override
  String get trackingQuarter => 'Quý';

  @override
  String get trackingYear => 'Năm';

  @override
  String trackingMonthValue(int month) {
    return 'Tháng $month';
  }

  @override
  String trackingQuarterValue(int quarter) {
    return 'Quý $quarter';
  }

  @override
  String get trackingHint => 'Mỗi chuyên viên một trang tính; theo bộ lọc đang chọn. Tên đơn vị đặt trong Cài đặt.';

  @override
  String get trackingExport => 'Xuất';

  @override
  String get unitModeSection => 'Chế độ Đơn vị (thử nghiệm)';

  @override
  String get unitModeEntry => 'Kích hoạt tài khoản đơn vị';

  @override
  String get unitModeEntryHelp =>
      'Dùng mã hoặc mã QR quản trị đơn vị cấp. Bản thử nghiệm: chỉ máy chủ thử, dữ liệu giả.';

  @override
  String unitModeActiveEntry(String unitName) {
    return 'Đã kích hoạt: $unitName';
  }

  @override
  String get unitActivateTitle => 'Kích hoạt chế độ Đơn vị';

  @override
  String get unitActivateIntro =>
      'Nhập mã kích hoạt 12 ký tự quản trị đơn vị cấp cho bạn, hoặc dán liên kết kích hoạt. Mỗi mã dùng một lần, hết hạn sau 24 giờ.';

  @override
  String get unitCodeLabel => 'Mã kích hoạt';

  @override
  String get unitCodeHint => 'XXXX-XXXX-XXXX';

  @override
  String get unitCodeInvalid => 'Mã gồm 12 chữ và số (có thể có gạch ngang), hoặc là liên kết kích hoạt.';

  @override
  String get unitScanQr => 'Quét mã QR kích hoạt';

  @override
  String get unitScanHelp => 'Đưa mã QR kích hoạt vào khung hình.';

  @override
  String get unitActivateAction => 'Kích hoạt';

  @override
  String get unitActivating => 'Đang tạo khoá thiết bị và kích hoạt…';

  @override
  String get unitNeedLockTitle => 'Cần đặt mã PIN khoá app';

  @override
  String get unitNeedLockBody => 'Dữ liệu đơn vị chỉ mở trên máy có khoá app. Đặt mã PIN trước khi kích hoạt.';

  @override
  String get unitSetPin => 'Đặt mã PIN';

  @override
  String get unitConfirmTitle => 'Kiểm tra thông tin';

  @override
  String get unitConfirmBody => 'Máy này vừa được gắn với tài khoản dưới đây. Đúng là bạn?';

  @override
  String get unitFullName => 'Họ tên';

  @override
  String get unitUnitName => 'Đơn vị';

  @override
  String get unitConfirmYes => 'Đúng, hoàn tất';

  @override
  String get unitConfirmNo => 'Không phải tôi';

  @override
  String get unitNotMeDone => 'Đã xoá kích hoạt trên máy này. Báo quản trị đơn vị thu hồi thiết bị và cấp mã mới.';

  @override
  String get unitActivatedInfo => 'Đã kích hoạt chế độ Đơn vị.';

  @override
  String get unitKeyHardware => 'Khoá thiết bị nằm trong chip bảo mật của máy.';

  @override
  String get unitKeySoftware =>
      'Máy không có chip bảo mật dùng được: khoá thiết bị được bảo vệ bằng tài khoản Windows.';

  @override
  String get unitLeave => 'Rời đơn vị trên máy này';

  @override
  String get unitLeaveTitle => 'Rời đơn vị trên máy này?';

  @override
  String get unitLeaveBody =>
      'Bản sao dữ liệu đơn vị và khoá thiết bị trên máy này bị xoá, kể cả thao tác và tệp chưa gửi hoặc bị từ chối; dữ liệu trên máy chủ không đổi. Muốn dùng lại cần mã kích hoạt mới. Báo quản trị đơn vị thu hồi thiết bị.';

  @override
  String get unitLeaveUnsentUnknown =>
      'Có thể còn thao tác hoặc tệp chưa gửi lên máy chủ. Rời đơn vị bây giờ thì các mục đó mất hẳn.';

  @override
  String unitLeaveUnsent(int count) {
    return 'Còn $count thao tác hoặc tệp chưa gửi lên máy chủ. Rời đơn vị bây giờ thì các mục này mất hẳn.';
  }

  @override
  String get unitLeft => 'Đã rời đơn vị trên máy này.';

  @override
  String get unitErrCode => 'Mã không đúng, đã dùng hoặc đã hết hạn. Xin quản trị đơn vị cấp mã mới.';

  @override
  String get unitErrTooManyDevices => 'Tài khoản đã có đủ số thiết bị. Nhờ quản trị đơn vị thu hồi một thiết bị cũ.';

  @override
  String get unitErrRateLimited => 'Thử quá nhiều lần. Chờ 15 phút rồi thử lại.';

  @override
  String get unitErrNetwork => 'Không kết nối được máy chủ đơn vị. Kiểm tra mạng rồi thử lại.';

  @override
  String get unitErrNoLockScreen =>
      'Máy chưa đặt màn khoá (mã PIN, hình vẽ hoặc mật khẩu). Đặt màn khoá trong Cài đặt của máy rồi thử lại.';

  @override
  String get unitErrKeyStore => 'Kho khoá của máy báo lỗi, chưa tạo được khoá thiết bị.';

  @override
  String unitErrGeneric(String code) {
    return 'Chưa kích hoạt được ($code). Thử lại sau.';
  }

  @override
  String get unitLockRequired =>
      'Đang dùng chế độ Đơn vị nên không tắt được khoá app. Rời đơn vị trên máy này trước nếu muốn tắt.';

  @override
  String get unitErrSavedServerOnly =>
      'Máy chủ đã nhận kích hoạt nhưng máy này không lưu được. Nhờ quản trị đơn vị thu hồi thiết bị này rồi cấp mã mới.';

  @override
  String get unitErrBadKey => 'Máy chủ không nhận khoá thiết bị của máy này. Thử lại; vẫn lỗi thì báo quản trị đơn vị.';

  @override
  String get uwModeLocal => 'Trên máy';

  @override
  String get uwModeLocalLong => 'Trên máy (sổ riêng của máy này)';

  @override
  String uwModeUnitNamed(String unitName) {
    return 'Đơn vị: $unitName';
  }

  @override
  String get uwModeSwitch => 'Chuyển chế độ';

  @override
  String get uwNavOverview => 'Trễ hạn';

  @override
  String get uwNavDeptWork => 'Việc của bộ phận';

  @override
  String get uwNavRegistry => 'Sổ đăng ký';

  @override
  String get uwNavMyWork => 'Việc của tôi';

  @override
  String get uwNavHome => 'Trang chính';

  @override
  String get uwNavDocuments => 'Văn bản đơn vị';

  @override
  String get uwStatusOnline => 'Đã kết nối';

  @override
  String get uwStatusConnecting => 'Đang kết nối…';

  @override
  String get uwStatusOffline => 'Ngoại tuyến';

  @override
  String get uwStatusSendPaused => 'Tạm hoãn gửi';

  @override
  String get uwStatusPaused => 'Tạm dừng đồng bộ';

  @override
  String uwUnsentShort(int count) {
    return '$count chưa gửi';
  }

  @override
  String uwUnsentCount(int count) {
    return 'Thao tác chưa gửi: $count';
  }

  @override
  String get uwSyncTitle => 'Đồng bộ đơn vị';

  @override
  String get uwSyncOnlineBody =>
      'Thay đổi của người khác tới ngay; thao tác của bạn gửi lên máy chủ đơn vị ngay khi bấm.';

  @override
  String get uwSyncDayLimitBody =>
      'Máy này hoặc cả đơn vị đã hết lượt gửi trong ngày. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi trong khoảng 7 đến 8 giờ sáng hôm sau, khi app đang mở. Bạn vẫn nhận việc mới bình thường.';

  @override
  String get uwSyncSendPausedBody =>
      'Vừa có nhiều thao tác gửi cùng lúc nên phần còn lại phải chờ. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi sau ít phút.';

  @override
  String get uwSyncConnectingBody => 'Đang nối tới máy chủ đơn vị.';

  @override
  String get uwSyncKeyBusyBody =>
      'Khoá thiết bị trên máy này tạm thời chưa dùng được nên chưa nối được máy chủ. App tự thử lại; nếu kéo dài, hãy khởi động lại máy. Thao tác của bạn vẫn được giữ ở mục Chưa gửi. Khởi động lại vẫn không được thì báo quản trị đơn vị; rời đơn vị rồi kích hoạt lại là cách cuối cùng vì mất các mục chưa gửi.';

  @override
  String get uwSyncOfflineBody =>
      'Chưa kết nối được máy chủ đơn vị. Thao tác của bạn vẫn được giữ ở mục Chưa gửi và tự gửi khi có mạng.';

  @override
  String get uwSyncPausedBody => 'Đồng bộ đang dừng. Làm theo hướng dẫn ở dải cảnh báo phía trên màn hình.';

  @override
  String uwSyncRetryIn(int seconds) {
    return 'Tự thử lại sau $seconds giây.';
  }

  @override
  String get uwRejectedTitle => 'Bị máy chủ từ chối';

  @override
  String get uwRetry => 'Thử lại';

  @override
  String get uwDiscard => 'Bỏ';

  @override
  String get uwReconnect => 'Nối lại';

  @override
  String get uwClose => 'Đóng';

  @override
  String get uwActCreate => 'Nhập văn bản';

  @override
  String get uwActRegister => 'Sửa thông tin sổ';

  @override
  String get uwActAssign => 'Giao việc';

  @override
  String get uwActDistribute => 'Phân phối';

  @override
  String get uwActDelegate => 'Phân công';

  @override
  String get uwActProgress => 'Cập nhật tiến độ';

  @override
  String get uwActComplete => 'Hoàn thành';

  @override
  String get uwActReopen => 'Mở lại';

  @override
  String get uwActCancel => 'Huỷ việc';

  @override
  String get uwActChangeDue => 'Đổi hạn';

  @override
  String get uwActRequestExt => 'Đề nghị gia hạn';

  @override
  String get uwActReviewExt => 'Duyệt gia hạn';

  @override
  String get uwErrConflict => 'Người khác vừa sửa cùng nội dung. Xem lại bản mới rồi thử lại hoặc bỏ.';

  @override
  String get uwErrForbidden => 'Bạn không có quyền làm việc này với văn bản.';

  @override
  String get uwErrNotFound => 'Văn bản không còn, hoặc bạn không còn được xem văn bản này.';

  @override
  String get uwErrBadDate => 'Ngày hoặc hạn không hợp lệ.';

  @override
  String get uwErrBadState => 'Trạng thái văn bản đã đổi nên không làm được việc này nữa.';

  @override
  String get uwErrSensitiveInput => 'Có dấu hiệu văn bản mật. Sửa lại nội dung thì mới gửi được.';

  @override
  String get uwErrSensitive => 'Nội dung có dấu hiệu văn bản mật, không được đưa lên hệ thống.';

  @override
  String get uwErrBadPerson => 'Người được chọn không hợp lệ (đã khoá hoặc không thuộc bộ phận).';

  @override
  String get uwErrDependency => 'Thao tác trước đó trên cùng văn bản bị từ chối.';

  @override
  String uwErrOther(String code) {
    return 'Bị từ chối ($code).';
  }

  @override
  String get uwBannerAuth => 'Cần mở khoá màn hình máy để tiếp tục đồng bộ dữ liệu đơn vị.';

  @override
  String get uwBannerAuthWeak =>
      'Cách mở khoá vừa dùng không đủ mạnh. Dùng mã PIN, hình vẽ, mật khẩu màn khoá hoặc vân tay.';

  @override
  String get uwReauth => 'Mở khoá';

  @override
  String get uwAuthTitle => 'Mở khoá để đồng bộ';

  @override
  String get uwAuthReason => 'Xác nhận là bạn để tiếp tục đồng bộ dữ liệu đơn vị';

  @override
  String get uwBannerKeyLost =>
      'Khoá thiết bị không còn dùng được (màn khoá của máy vừa đổi). Rời đơn vị trên máy này rồi xin quản trị đơn vị mã kích hoạt mới.';

  @override
  String get uwBannerKeyMissing =>
      'Không tìm thấy khoá thiết bị trên máy này. Bấm Thử lại; vẫn không được thì khởi động lại máy, sau cùng mới rời đơn vị và xin mã kích hoạt mới.';

  @override
  String get uwBannerReplaced => 'Máy này vừa mở đồng bộ ở một phiên khác nên phiên này tạm dừng.';

  @override
  String get uwBannerUpdateApp => 'Cần cập nhật app để tiếp tục đồng bộ với máy chủ đơn vị.';

  @override
  String uwBannerFailed(String code) {
    return 'Đồng bộ dừng do lỗi ($code).';
  }

  @override
  String uwBannerRejected(int count) {
    return '$count thao tác bị máy chủ từ chối.';
  }

  @override
  String get uwSeeDetails => 'Xem';

  @override
  String get uwRevokedNotice =>
      'Máy này đã bị thu hồi khỏi đơn vị. Dữ liệu đơn vị trên máy đã xoá; app về chế độ Trên máy.';

  @override
  String uwRevokedNoticeUnsent(int count) {
    return 'Máy này đã bị thu hồi khỏi đơn vị. Dữ liệu đơn vị trên máy đã xoá, trong đó có $count thao tác hoặc tệp chưa kịp gửi; app về chế độ Trên máy.';
  }

  @override
  String get uwLoading => 'Đang tải dữ liệu đơn vị…';

  @override
  String uwLoadError(String error) {
    return 'Không đọc được dữ liệu đơn vị ($error).';
  }

  @override
  String get uwKpiOverdue => 'Quá hạn';

  @override
  String uwKpiDueSoon(int days) {
    return 'Đến hạn trong $days ngày';
  }

  @override
  String get uwKpiWaitingExt => 'Chờ duyệt gia hạn';

  @override
  String get uwKpiUnassigned => 'Chưa giao';

  @override
  String get uwDeptTable => 'Theo bộ phận';

  @override
  String get uwColDept => 'Bộ phận';

  @override
  String get uwColOverdue => 'Quá hạn';

  @override
  String get uwColDueSoon => 'Sắp hạn';

  @override
  String get uwColOpen => 'Đang làm';

  @override
  String get uwNoDepts => 'Chưa có bộ phận nào trong phạm vi của bạn.';

  @override
  String get uwRegistryIncoming => 'Đến';

  @override
  String get uwRegistryOutgoing => 'Đi';

  @override
  String get uwNewDoc => 'Nhập văn bản';

  @override
  String get uwRegistryEmpty => 'Sổ chưa có văn bản nào.';

  @override
  String uwNeedsDistribution(int count) {
    return 'Chờ phân phối: $count';
  }

  @override
  String get uwGroupOverdue => 'Quá hạn';

  @override
  String get uwGroupSoon => 'Sắp đến hạn';

  @override
  String get uwGroupDoing => 'Đang làm';

  @override
  String get uwGroupDone => 'Đã xong';

  @override
  String get uwMyWorkEmpty => 'Chưa có việc nào giao cho bạn.';

  @override
  String get uwAdminInfo =>
      'Tài khoản quản trị đơn vị không xem văn bản. Quản lý tài khoản và thiết bị trên trang quản trị đơn vị.';

  @override
  String get uwUnknownRole => 'Chưa nhận đủ thông tin tài khoản từ máy chủ đơn vị. Chờ đồng bộ xong.';

  @override
  String get uwSearchHint => 'Tìm số ký hiệu, trích yếu';

  @override
  String get uwFilterAll => 'Tất cả';

  @override
  String get uwFilterMine => 'Của tôi';

  @override
  String get uwFilterDone => 'Đã xong';

  @override
  String uwFilterDeptChip(String name) {
    return 'Bộ phận: $name';
  }

  @override
  String get uwDocsEmpty => 'Không có văn bản nào khớp.';

  @override
  String get uwSelectHint => 'Chọn một văn bản để xem chi tiết.';

  @override
  String get uwUnsentTag => 'Chưa gửi';

  @override
  String get uwRejectedTag => 'Bị từ chối';

  @override
  String uwDue(String date) {
    return 'Hạn $date';
  }

  @override
  String get uwNoDue => 'Chưa có hạn';

  @override
  String uwOverdueDays(int days) {
    return 'Quá hạn $days ngày';
  }

  @override
  String get uwUrgent => 'Khẩn';

  @override
  String get uwFlash => 'Hoả tốc';

  @override
  String get uwUrgencyLabel => 'Độ khẩn';

  @override
  String get uwUrgencyNormal => 'Thường';

  @override
  String get uwNoNumber => '(Chưa có số)';

  @override
  String get uwDocTitle => 'Văn bản';

  @override
  String get uwStateFresh => 'Mới';

  @override
  String get uwStateDoing => 'Đang xử lý';

  @override
  String get uwStateDone => 'Hoàn thành';

  @override
  String get uwStateCancelled => 'Đã huỷ';

  @override
  String get uwLocalOnlyNote =>
      'Văn bản mới nhập trên máy này, chưa lên máy chủ. Các thao tác khác mở sau khi gửi xong.';

  @override
  String get uwSectionRegistry => 'Thông tin sổ';

  @override
  String get uwSectionAssignment => 'Giao việc';

  @override
  String get uwSectionProgress => 'Tiến độ';

  @override
  String get uwFieldDirection => 'Loại';

  @override
  String get uwFieldNumber => 'Số, ký hiệu';

  @override
  String get uwFieldIssuer => 'Cơ quan ban hành';

  @override
  String get uwFieldIssued => 'Ngày ban hành';

  @override
  String get uwFieldReceived => 'Ngày đến';

  @override
  String get uwFieldSummary => 'Trích yếu';

  @override
  String get uwFieldRegistryNote => 'Ghi chú sổ';

  @override
  String get uwFieldLeader => 'Lãnh đạo chỉ đạo';

  @override
  String get uwFieldInstruction => 'Ý kiến chỉ đạo';

  @override
  String get uwFieldLeadDept => 'Bộ phận chủ trì';

  @override
  String get uwFieldLeadPerson => 'Người chủ trì';

  @override
  String get uwFieldSupportDepts => 'Bộ phận phối hợp';

  @override
  String get uwFieldSupportPeople => 'Người phối hợp';

  @override
  String get uwFieldDue => 'Hạn xử lý';

  @override
  String get uwFieldExpected => 'Kết quả dự kiến';

  @override
  String get uwFieldProgress => 'Tiến độ';

  @override
  String get uwFieldProgressNote => 'Ghi chú tiến độ';

  @override
  String get uwFieldDoneOn => 'Ngày hoàn thành';

  @override
  String get uwFieldResult => 'Kết quả';

  @override
  String get uwExtTitle => 'Gia hạn';

  @override
  String uwExtLine(String name, String date) {
    return '$name đề nghị hạn mới $date';
  }

  @override
  String uwExtCurrentDue(String date) {
    return 'Hạn hiện tại: $date';
  }

  @override
  String get uwExtWaiting => 'Chờ duyệt';

  @override
  String get uwExtApproved => 'Đã đồng ý';

  @override
  String get uwExtRejected => 'Đã từ chối';

  @override
  String get uwExtApprove => 'Đồng ý';

  @override
  String get uwExtReject => 'Từ chối';

  @override
  String get uwExtNewDue => 'Hạn đề nghị';

  @override
  String get uwExtReason => 'Lý do';

  @override
  String get uwReopenBody => 'Văn bản quay lại trạng thái đang xử lý.';

  @override
  String get uwCancelBody => 'Văn bản bị huỷ việc. Chỉ lãnh đạo mở lại được.';

  @override
  String get uwNobody => '(Chưa chọn)';

  @override
  String get uwUnknownPerson => '(Không rõ người này)';

  @override
  String get uwModeStopped => 'Chế độ Đơn vị đã dừng trên máy này nên thao tác chưa được ghi.';

  @override
  String get uwDeptLockedHasPerson => 'Đã có người chủ trì - nhờ lãnh đạo giao lại nếu cần đổi bộ phận chủ trì.';

  @override
  String get uwPickDate => 'Chọn ngày';

  @override
  String get uwRequired => 'Bắt buộc nhập';

  @override
  String get uwSave => 'Lưu';

  @override
  String get uwCancelAction => 'Huỷ';

  @override
  String get uwQueued => 'Đã ghi thao tác. Thao tác tự gửi lên máy chủ đơn vị khi có mạng.';

  @override
  String get uwActNudge => 'Đôn đốc';

  @override
  String get uwActSeen => 'Đã xem';

  @override
  String get uwActReply => 'Phản hồi';

  @override
  String get uwActTrash => 'Xoá';

  @override
  String get uwActRestore => 'Khôi phục';

  @override
  String get uwActPurge => 'Xoá hẳn';

  @override
  String get uwErrPurgeLimit => 'Bạn đã xoá hẳn 20 văn bản trong 24 giờ qua. Thử lại vào ngày mai.';

  @override
  String get uwUndo => 'Hoàn tác';

  @override
  String uwTrashed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Đã chuyển $count văn bản vào thùng rác.',
      one: 'Đã chuyển văn bản vào thùng rác.',
    );
    return '$_temp0';
  }

  @override
  String get uwFieldShared => 'Chia sẻ cho';

  @override
  String get uwFieldState => 'Trạng thái';

  @override
  String get uwHistTitle => 'Lịch sử sửa';

  @override
  String get uwHistNote => 'Mới nhất ở trên. Danh sách lấy từ máy chủ đơn vị, không lưu trên máy này.';

  @override
  String get uwHistEmpty => 'Chưa có lần sửa nào được ghi lại.';

  @override
  String get uwHistFailed => 'Chưa lấy được lịch sử sửa';

  @override
  String get uwHistMore => 'Xem các lần sửa cũ hơn';

  @override
  String get uwHistEmptyValue => '(trống)';

  @override
  String get uwHistGone => '(không còn trong danh bạ)';

  @override
  String get uwHistFile => 'Tệp';

  @override
  String get uwHistFileAdded => 'Đính kèm tệp';

  @override
  String get uwHistExtUntil => 'Hạn đề nghị';

  @override
  String get uwHistExtReason => 'Lý do gia hạn';

  @override
  String get registryTitle => 'Xuất sổ đăng ký văn bản';

  @override
  String get registryByReceived => 'Văn bản có ngày đến trong khoảng';

  @override
  String get registryByIssued => 'Văn bản có ngày ban hành trong khoảng';

  @override
  String get registryFrom => 'Từ';

  @override
  String get registryTo => 'Đến';

  @override
  String registryCount(int n) {
    return '$n văn bản vào sổ';
  }

  @override
  String registryNoReceived(int n) {
    return '$n văn bản chưa ghi ngày đến nên không vào sổ.';
  }

  @override
  String registryNoIssued(int n) {
    return '$n văn bản chưa ghi ngày ban hành nên không vào sổ.';
  }

  @override
  String registryUnsent(int n) {
    return '$n văn bản chưa gửi lên máy chủ nên không vào sổ.';
  }

  @override
  String registryOtherOutgoing(int n) {
    return '$n văn bản đi đã chọn thuộc sổ đi, cần xuất riêng.';
  }

  @override
  String registryOtherIncoming(int n) {
    return '$n văn bản đến đã chọn thuộc sổ đến, cần xuất riêng.';
  }

  @override
  String get registryBusy => 'Đang tạo tệp...';

  @override
  String registryMissing(String chars) {
    return 'Các ký tự sau không in được trong PDF, hiện thành ô vuông: $chars. Tệp Excel vẫn giữ đủ.';
  }

  @override
  String registryMissingMore(int n) {
    return 'Và $n ký tự khác.';
  }

  @override
  String get registryBlankIncoming =>
      'Theo mẫu Nghị định 30/2020/NĐ-CP, khổ A4 ngang. Cột Số đến, Ngày chuyển, Ký nhận để trống để ghi tay.';

  @override
  String get registryBlankOutgoing =>
      'Theo mẫu Nghị định 30/2020/NĐ-CP, khổ A4 ngang. Cột Người ký, Bản lưu, Số lượng bản, Ngày chuyển, Ký nhận để trống để ghi tay.';

  @override
  String get registryExport => 'Xuất Excel';

  @override
  String get registryExportPdf => 'Xuất PDF';

  @override
  String get registryDone => 'Đã lưu sổ đăng ký.';

  @override
  String get uwTrashTitle => 'Thùng rác';

  @override
  String get uwTrashFilesTitle => 'Còn tệp chưa gửi';

  @override
  String uwTrashFilesBody(int count) {
    return '$count tệp đính kèm chưa tới máy chủ, chỉ có ở máy này. Xoá văn bản thì các tệp đó mất, khôi phục văn bản không lấy lại được.';
  }

  @override
  String get uwTrashNote =>
      'Văn bản ở đây tự xoá hẳn sau 30 ngày kể từ lúc bị xoá. Danh sách lấy từ máy chủ đơn vị, không lưu trên máy này.';

  @override
  String get uwTrashEmpty => 'Thùng rác trống.';

  @override
  String get uwTrashFailed => 'Chưa lấy được thùng rác';

  @override
  String get uwTrashMore => 'Chỉ hiện 500 văn bản bị xoá gần nhất.';

  @override
  String uwTrashedAt(String time) {
    return 'Xoá lúc $time';
  }

  @override
  String uwTrashedAtBy(String person, String time) {
    return '$person xoá lúc $time';
  }

  @override
  String uwTrashDaysLeft(int days) {
    return 'còn $days ngày';
  }

  @override
  String get uwTrashBusy => 'Đang gửi lên máy chủ';

  @override
  String get uwPurgeTitle => 'Xoá hẳn văn bản?';

  @override
  String uwPurgeBody(String name) {
    return '\"$name\" cùng tệp đính kèm, gia hạn và nội dung đôn đốc sẽ mất vĩnh viễn, không khôi phục được.';
  }

  @override
  String get uwPickStart => 'Chọn nhiều văn bản';

  @override
  String uwPickCount(int count) {
    return 'Đã chọn $count';
  }

  @override
  String get uwPickAll => 'Chọn tất cả';

  @override
  String get uwPickDone => 'Thôi chọn';

  @override
  String uwPickMax(int count) {
    return 'Mỗi lần chọn tối đa $count văn bản.';
  }

  @override
  String get uwPickNoAction => 'Không có thao tác chung nào bạn được làm với các văn bản đã chọn.';

  @override
  String get uwPickHint => 'Chọn văn bản để giao việc, đổi trạng thái hoặc xoá cùng lúc.';

  @override
  String get uwBulkMore => 'Thao tác khác';

  @override
  String uwBulkButton(String action, int count) {
    return '$action ($count)';
  }

  @override
  String uwBulkApplies(int count) {
    return 'Áp dụng cho $count văn bản.';
  }

  @override
  String uwBulkAssignNote(int count) {
    return 'Áp dụng cho $count văn bản. Ô để trống thì giữ nguyên nội dung cũ của từng văn bản, riêng người chủ trì luôn theo hộp này.';
  }

  @override
  String uwBulkQueued(int count) {
    return 'Đã ghi thao tác cho $count văn bản. Thao tác tự gửi lên máy chủ đơn vị khi có mạng.';
  }

  @override
  String uwBulkNudgeScope(int people, int count) {
    return 'Gửi tới $people người, về $count văn bản. Mỗi văn bản một đôn đốc riêng.';
  }

  @override
  String uwBulkNudgeSkipped(int count) {
    return 'Bỏ qua $count văn bản: đã xong, chưa có người nhận phù hợp, hoặc người nhận vừa được đôn đốc trong 60 phút qua.';
  }

  @override
  String uwBulkNudgeResting(int count) {
    return 'Không gửi lại $count lượt vì người nhận vừa được đôn đốc văn bản đó trong 60 phút qua.';
  }

  @override
  String get uwBulkNudgeSupport => 'Gửi cả người phối hợp';

  @override
  String get uwErrTooMany => 'Người nhận vừa được đôn đốc văn bản này trong 60 phút qua.';

  @override
  String get uwNudgeTitle => 'Đôn đốc xử lý văn bản';

  @override
  String get uwNudgeRecipients => 'Người nhận';

  @override
  String get uwNudgeLead => 'chủ trì';

  @override
  String get uwNudgeSupport => 'phối hợp';

  @override
  String uwNudgeRecent(String time) {
    return 'Đã đôn đốc lúc $time';
  }

  @override
  String get uwNudgeMessage => 'Lời nhắn (không bắt buộc)';

  @override
  String get uwNudgeSend => 'Gửi đôn đốc';

  @override
  String get uwNudgeNoTarget => 'Văn bản chưa có người chủ trì hoặc phối hợp để đôn đốc.';

  @override
  String get uwReceiptsTitle => 'Đôn đốc đã gửi';

  @override
  String get uwReceiptPerson => 'Người nhận';

  @override
  String get uwReceiptSent => 'Gửi';

  @override
  String get uwReceiptArrived => 'Tới';

  @override
  String get uwReceiptSeen => 'Xem';

  @override
  String get uwReceiptReplied => 'Phản hồi';

  @override
  String get uwReceiptNotArrived => 'Chưa nhận';

  @override
  String uwReceiptCount(int count) {
    return '$count lần';
  }

  @override
  String uwReceiptBy(String name) {
    return 'Người gửi: $name';
  }

  @override
  String uwReceiptLine(String sent, String arrived, String seen) {
    return 'Gửi $sent · Tới $arrived · Xem $seen';
  }

  @override
  String uwNudgeFrom(String name, String time) {
    return '$name đôn đốc lúc $time';
  }

  @override
  String uwNudgeYourReply(String reply) {
    return 'Phản hồi của bạn: $reply';
  }

  @override
  String get uwNudgeReplyHint => 'Nội dung phản hồi';

  @override
  String get uwNudgeEditReply => 'Sửa phản hồi';

  @override
  String get uwInboxTitle => 'Nhắc việc';

  @override
  String uwInboxNudge(String name, String doc) {
    return '$name đôn đốc: $doc';
  }

  @override
  String get uwInboxNew => 'Mới';

  @override
  String uwInboxNotArrived(String name, String doc) {
    return '$name chưa nhận đôn đốc: $doc';
  }

  @override
  String uwInboxNotArrivedSub(String time) {
    return 'Gửi lúc $time, quá 2 giờ thiết bị người nhận chưa báo đã nhận.';
  }

  @override
  String uwInboxSummary(int count) {
    return 'Tổng hợp quá hạn hôm nay: $count văn bản';
  }

  @override
  String get uwMarkThreeDays => 'Còn 3 ngày đến hạn';

  @override
  String get uwMarkOneDay => 'Còn 1 ngày đến hạn';

  @override
  String get uwMarkDueToday => 'Đến hạn hôm nay';

  @override
  String get uwMarkOverdue => 'Đã quá hạn';

  @override
  String get uwMarkOther => 'Nhắc việc';

  @override
  String get uwInboxSummaryNoCount => 'Tổng hợp văn bản quá hạn hôm nay';

  @override
  String docsAttachmentCount(int count) {
    return '$count tệp đính kèm';
  }

  @override
  String get errorUnitUnreachable => 'Chưa tải được từ máy chủ đơn vị. Kiểm tra mạng rồi thử lại.';

  @override
  String get uwFileAdd => 'Đính kèm tệp';

  @override
  String get uwFileHint => 'PDF tối đa 30 MB, Word/Excel 20 MB, ảnh JPG/PNG 10 MB.';

  @override
  String get uwFileWarnBody =>
      'Không đính kèm văn bản mật, tối mật, tuyệt mật. Tệp được gửi lên máy chủ của đơn vị; mọi người được xem văn bản này đều mở được.';

  @override
  String uwFileQueued(int count) {
    return 'Đã đính kèm $count tệp. Tệp được gửi khi có mạng.';
  }

  @override
  String get uwFileWaiting => 'Chờ gửi';

  @override
  String get uwFileOnDevice => 'Có sẵn trên máy';

  @override
  String get uwFileDeleting => 'Đang chờ xoá';

  @override
  String get uwFileCancelOpen => 'Thôi tải';

  @override
  String uwFileDeleteBody(String name) {
    return 'Xoá tệp \"$name\" khỏi văn bản? Mọi người trong đơn vị sẽ không mở được nữa.';
  }

  @override
  String get uwFileErrRejected => 'Máy chủ không nhận tệp này: sai loại, hỏng hoặc có macro.';

  @override
  String get uwFileErrQuota => 'Đã hết chỗ cho tệp của văn bản hoặc của đơn vị.';

  @override
  String get uwRejectedFilesTitle => 'Tệp máy chủ không nhận';

  @override
  String uwBannerFilesDropped(int count) {
    return '$count tệp chưa gửi đã bị bỏ vì bạn không còn được xem văn bản chứa tệp.';
  }

  @override
  String get uwGotIt => 'Đã hiểu';

  @override
  String settingsAttachmentUsage(int count, String size) {
    return 'Tệp đính kèm trên máy: $count tệp, $size';
  }

  @override
  String uwFilePartial(int added, String names, String reason) {
    return 'Đã đính kèm $added tệp. Không đính kèm được $names: $reason';
  }

  @override
  String get uwFileDropTitle => 'Bỏ tệp chưa gửi?';

  @override
  String uwFileDropBody(String name) {
    return 'Tệp \"$name\" chưa tới máy chủ. Bỏ thì phải đính kèm lại từ đầu.';
  }

  @override
  String get upTitle => 'Đưa văn bản lên đơn vị';

  @override
  String get upEntryHelp => 'Chọn văn bản đã nhập ở chế độ Trên máy để chuyển vào sổ của đơn vị.';

  @override
  String upIntro(String unit) {
    return 'Văn bản được chọn sẽ chép vào sổ của $unit; bản trên máy này vẫn giữ nguyên. Người xử lý, hạn và ghi chú cũ được ghi vào ghi chú sổ để giao lại việc.';
  }

  @override
  String get upNoRight => 'Chỉ văn thư và lãnh đạo được nhập văn bản vào sổ đơn vị.';

  @override
  String get upStopped => 'Chế độ Đơn vị đang dừng trên máy này. Bật lại chế độ Đơn vị rồi mở lại trang này.';

  @override
  String get upEmpty => 'Trên máy này không có văn bản nào.';

  @override
  String get upSelectAll => 'Chọn tất cả văn bản đưa lên được';

  @override
  String upSelected(int count) {
    return 'Đã chọn $count văn bản';
  }

  @override
  String get upSend => 'Đưa lên đơn vị';

  @override
  String upConfirmTitle(int count) {
    return 'Đưa $count văn bản lên đơn vị?';
  }

  @override
  String upConfirmBody(String unit) {
    return 'Nội dung sẽ rời máy này, lưu trên máy chủ của $unit và người có quyền trong đơn vị xem được. Không đưa văn bản mật lên.';
  }

  @override
  String get upConfirmSlow =>
      'Máy chủ nhận tối đa 3.000 thay đổi mỗi ngày từ một máy và 5.000 từ cả đơn vị, nên lần này sẽ gửi trong nhiều ngày. Việc bạn làm sau đó trên máy này cũng phải chờ tới lượt. Nên chỉ một máy đưa sổ cũ lên, mỗi ngày một phần không quá 2.500 văn bản.';

  @override
  String upQueued(int count) {
    return 'Đã xếp $count văn bản vào hàng gửi.';
  }

  @override
  String get upOnUnit => 'Đã có trên đơn vị';

  @override
  String get upWaiting => 'Chờ gửi';

  @override
  String get upDuplicate => 'Có thể trùng: đơn vị đã có văn bản cùng số và ngày';

  @override
  String get upConfidential => 'Có dấu hiệu văn bản mật, không đưa lên được';

  @override
  String get upClipped => 'Nội dung quá dài, phần vượt sẽ không lên máy chủ';

  @override
  String upFilesTitle(int files, int docs) {
    return '$files tệp đính kèm của $docs văn bản chưa lên đơn vị';
  }

  @override
  String upFilesBlocked(int count) {
    return '$count tệp không đưa lên được vì văn bản hoặc tên tệp có dấu hiệu văn bản mật';
  }

  @override
  String get upFilesHelp => 'Xem danh sách tệp rồi chọn tệp cần gửi.';

  @override
  String get upFilesPick => 'Chọn tệp';

  @override
  String get upFilesDialogTitle => 'Gửi tệp đính kèm lên đơn vị';

  @override
  String get upFilesDialogHelp => 'Tệp đơn vị đã xoá trước đây cũng hiện lại ở đây; bỏ chọn nếu không muốn gửi lại.';

  @override
  String upRejected(String reason) {
    return 'Lần gửi trước máy chủ không nhận: $reason';
  }

  @override
  String get upRejectedKnown =>
      'đơn vị có thể đã có văn bản này nhưng ngoài phạm vi bạn được xem, hoặc dữ liệu không hợp lệ.';

  @override
  String get upLimitedScope =>
      'Bạn chỉ thấy văn bản thuộc phạm vi phụ trách, nên trang này không nhận ra văn bản trùng nằm ngoài phạm vi đó.';

  @override
  String upPartial(int sent, int left, String reason) {
    return 'Đã xếp $sent văn bản vào hàng gửi. Còn $left văn bản chưa xếp được: $reason';
  }

  @override
  String upFilesSend(int count) {
    return 'Gửi $count tệp';
  }

  @override
  String upFilesQueued(int count) {
    return 'Đã xếp $count tệp vào hàng gửi.';
  }

  @override
  String get upFilesLocked => 'ứng dụng đã khoá. Mở khoá rồi gửi tiếp.';

  @override
  String upFilesPartial(int added, int left, String reason) {
    return 'Đã xếp $added tệp. Còn $left tệp chưa gửi được: $reason';
  }

  @override
  String get mineTitle => 'Hệ thống của tôi';

  @override
  String get mineHelp =>
      'Đánh dấu những hệ thống bạn phụ trách. Danh bạ sẽ mở vào phần này, vẫn xem được tất cả bất cứ lúc nào. Mỗi lần bấm được lưu ngay trên máy; lựa chọn đi theo khi ghép máy tính với điện thoại và khi sao lưu, không gửi lên máy chủ.';

  @override
  String get mineChoose => 'Chọn hệ thống của tôi';

  @override
  String get mineEdit => 'Sửa lựa chọn';

  @override
  String get mineNone => 'Chưa chọn, danh bạ hiện tất cả hệ thống.';

  @override
  String mineCount(int chosen, int total) {
    return 'Đã chọn $chosen/$total hệ thống';
  }

  @override
  String mineViewMine(int count) {
    return 'Của tôi ($count)';
  }

  @override
  String mineViewAll(int count) {
    return 'Tất cả ($count)';
  }

  @override
  String mineStatusTitle(int count) {
    return 'Trạng thái $count hệ thống của tôi';
  }

  @override
  String mineUp(int count) {
    return '$count hoạt động';
  }

  @override
  String mineSlow(int count) {
    return '$count chậm';
  }

  @override
  String mineDown(int count) {
    return '$count không truy cập được';
  }

  @override
  String mineUnchecked(int count) {
    return '$count chưa kiểm';
  }

  @override
  String mineDownNames(String names) {
    return 'Không truy cập được: $names';
  }

  @override
  String mineSlowNames(String names) {
    return 'Chậm: $names';
  }

  @override
  String mineAndMore(String names, int count) {
    return '$names và $count hệ thống khác';
  }

  @override
  String mineLastChecked(String time) {
    return 'Kiểm gần nhất lúc $time. Kết quả chỉ lưu trên máy này.';
  }

  @override
  String get mineNeverChecked => 'Chưa có lượt kiểm nào trong 24 giờ qua.';

  @override
  String get mineMonitorAction => 'Theo dõi trạng thái các hệ thống này';

  @override
  String mineMonitorTitle(int count) {
    return 'Theo dõi $count hệ thống của tôi';
  }

  @override
  String mineMonitorMoved(int count) {
    return '$count hệ thống vừa đổi tên miền nên chưa được theo dõi. Mở từng hệ thống để xác nhận tên miền mới trước.';
  }

  @override
  String mineMonitorOthers(int count) {
    return 'Ngoài phần của tôi, $count hệ thống khác bạn đã bật giám sát từ trước cũng sẽ được kiểm lại.';
  }
}
