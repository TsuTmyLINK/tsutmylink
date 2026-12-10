/// Chính sách mở liên kết ra ngoài app (bộ quy ước `PRODUCT_POLICY.md` v7.0.0 mục 3.9, ADR-0030; mẫu
/// `.standards/docs/templates/UNG_HO_VA_MO_NGOAI_APP.md` mục 3; ADR-0014 của repo).
///
/// Hai lớp:
/// - [allowedAppLink]: lối ra của CHÍNH app (cập nhật, tải bản chính thức, Ủng hộ) - danh sách trắng GHIM trong mã,
///   luôn qua modal xác nhận (`open_external.dart`).
/// - [allowedDirectoryLink]: liên kết hệ thống trong danh bạ - dữ liệu của đơn vị/người dùng nên KHÔNG ghim tên miền
///   được (ADR-0014, chủ dự án chốt 10/12/2026), nhưng vẫn qua đúng bộ kiểm cú pháp của mẫu mục 3 điểm 5.
///
/// Cả hai trả về [Uri] đã phân tích: nơi gọi MUST mở `uri.toString()` (chuỗi tuần tự hoá lại), không mở chuỗi gốc.
library;

/// Mã sản phẩm trong `tokens/products/tmylink.json`.
const productSlug = 'tmylink';

/// `applicationId` Android (`docs/store/IDENTITY.md`).
const appPackageId = 'com.tsumind.tmylink';

/// Mã Microsoft Store của app - CHƯA có (app chưa lên Store, `docs/store/IDENTITY.md`). Rỗng ⇒ mọi
/// `ms-windows-store://` và `apps.microsoft.com` đều trượt. Có mã thì ghim tại đây (không đọc từ cấu hình).
const msStoreProductId = '';

/// Repo của chính app (ngoài org `tsumind-org`, ghim đúng repo - mẫu mục 3 điểm 4).
const appGithubRepo = '/TsuTmyLINK/tsutmylink';

/// Đích nút "Mở trang ủng hộ" - không kèm tham số nào khác (mẫu mục 2).
const supportUrl = 'https://tsumind.com/ung-ho?app=$productSlug';

/// URL Release mặc định - khớp `DEFAULT_UPDATE_URL` của lõi (`crates/tmylink-core/src/integrity.rs`). Dùng khi `updateUrl`
/// của bản kê trượt danh sách trắng, để người dùng ở modal khoá vẫn có lối tải thủ công.
const defaultUpdateUrl = 'https://github.com/TsuTmyLINK/tsutmylink/releases/latest';

/// Phần authority (giữa `//` và `/`, `?`, `#` đầu tiên) của chuỗi gốc; rỗng khi không có `//`.
String _authority(String raw) {
  final start = raw.indexOf('//');
  if (start < 0) return '';
  final rest = raw.substring(start + 2);
  final end = rest.indexOf(RegExp('[/?#]'));
  return end < 0 ? rest : rest.substring(0, end);
}

/// Kiểm chuỗi GỐC trước khi phân tích (mẫu mục 3 điểm 5): không ký tự điều khiển, không khoảng trắng, không `\`; chỉ
/// ASCII (với [asciiOnlyInAuthority] - liên kết danh bạ, ADR-0014 - chỉ bắt buộc ASCII ở authority: đường dẫn/tham số
/// có chữ Việt được `Uri` mã hoá phần trăm khi tuần tự hoá lại); authority không có `%` (thư viện tự giải mã `%74` ⇒ `t`).
bool _rawOk(String raw, {bool asciiOnlyInAuthority = false}) {
  if (raw.isEmpty || raw.length > 2048) return false;
  final authority = _authority(raw);
  for (final c in raw.codeUnits) {
    if (c <= 0x20 || c == 0x7f || c == 0x5c) return false;
    if (c > 0x7f && !asciiOnlyInAuthority) return false;
    if (c >= 0x80 && c <= 0x9f) return false; // C1 điều khiển
    if (c == 0x2028 || c == 0x2029 || (c >= 0x200b && c <= 0x200f) || c == 0xfeff) return false; // vô hình/đổi chiều
    if (c >= 0x202a && c <= 0x202e) return false;
  }
  for (final c in authority.codeUnits) {
    if (c > 0x7e) return false;
  }
  return !authority.contains('%');
}

/// Host chung cho `https`: không rỗng, không dấu chấm cuối, không nhãn `xn--` (hệ không dùng IDN, chặn tên miền đồng
/// hình), không nhãn rỗng.
bool _hostOk(String host) {
  if (host.isEmpty || host.endsWith('.')) return false;
  for (final label in host.split('.')) {
    if (label.isEmpty || label.startsWith('xn--')) return false;
  }
  return true;
}

/// Phân tích `https` chung: không thông tin đăng nhập (kể cả `@` rỗng), host hợp lệ.
Uri? _parseHttps(String raw, {bool asciiOnlyInAuthority = false}) {
  if (!_rawOk(raw, asciiOnlyInAuthority: asciiOnlyInAuthority)) return null;
  final Uri u;
  try {
    u = Uri.parse(raw);
  } on FormatException {
    return null;
  }
  if (u.scheme != 'https' || !u.hasAuthority || u.userInfo.isNotEmpty) return null;
  // `Uri` bỏ `@` rỗng ở `userInfo` ⇒ kiểm thêm trên authority của chuỗi gốc.
  if (_authority(raw).contains('@')) return null;
  if (!_hostOk(u.host)) return null;
  if (u.hasPort && (u.port < 1 || u.port > 65535)) return null;
  return u;
}

/// Đường dẫn GitHub đã chuẩn hoá, không có đoạn `..` hay mã hoá `.`/`/`/`\`.
bool _pathClean(Uri u, String raw) {
  final lower = raw.toLowerCase();
  if (lower.contains('%2e') || lower.contains('%2f') || lower.contains('%5c')) return false;
  if (raw.contains('/../') || raw.endsWith('/..') || raw.contains('/./')) return false;
  return !u.pathSegments.contains('..') && !u.pathSegments.contains('.');
}

/// Tham số `key` xuất hiện đúng một lần và bằng tuyệt đối `want` (không tham số nào khác).
bool _onlyParam(Uri u, String key, String want) {
  if (want.isEmpty) return false;
  final all = u.queryParametersAll;
  return all.length == 1 && all[key]?.length == 1 && all[key]!.single == want && u.fragment.isEmpty;
}

/// Lối ra của CHÍNH app: danh sách trắng ghim (mẫu mục 3 điểm 4-5). Trả `null` khi trượt.
Uri? allowedAppLink(String raw) {
  if (!_rawOk(raw)) return null;
  final lowerRaw = raw.toLowerCase();
  // Scheme cửa hàng - danh sách đóng, so đủ scheme/host/đường dẫn/tham số.
  if (lowerRaw.startsWith('market:') || lowerRaw.startsWith('ms-windows-store:')) {
    if (raw.contains('@')) return null;
    final Uri u;
    try {
      u = Uri.parse(raw);
    } on FormatException {
      return null;
    }
    if (u.userInfo.isNotEmpty || u.hasPort) return null;
    if (u.scheme == 'market' && u.host == 'details' && u.path.isEmpty) {
      return _onlyParam(u, 'id', appPackageId) ? u : null;
    }
    if (u.scheme == 'ms-windows-store' && u.host == 'pdp' && (u.path == '/' || u.path.isEmpty)) {
      return _onlyParam(u, 'productid', msStoreProductId) ? u : null;
    }
    return null;
  }
  final u = _parseHttps(raw);
  if (u == null) return null;
  if (u.hasPort && u.port != 443) return null;
  final host = u.host; // `Uri` đã hạ chữ thường.
  if (host == 'tsumind.com' || host.endsWith('.tsumind.com')) return u;
  if (host == 'github.com') {
    if (!_pathClean(u, raw)) return null;
    final p = u.path;
    if (p.startsWith('/tsumind-org/') || p == appGithubRepo || p.startsWith('$appGithubRepo/')) return u;
    return null;
  }
  if (host == 'play.google.com' && u.path == '/store/apps/details') {
    return _onlyParam(u, 'id', appPackageId) ? u : null;
  }
  if (host == 'apps.microsoft.com' && msStoreProductId.isNotEmpty && u.path == '/detail/$msStoreProductId') {
    return u.query.isEmpty && u.fragment.isEmpty ? u : null;
  }
  return null;
}

/// Liên kết hệ thống trong danh bạ (ADR-0014): `https`, không thông tin đăng nhập, host hợp lệ, cổng bất kỳ (hệ
/// thống nội bộ hay chạy `:8443`). KHÔNG ghim tên miền. Trả `null` khi trượt.
Uri? allowedDirectoryLink(String raw) => _parseHttps(raw.trim(), asciiOnlyInAuthority: true);

/// Một dòng log cục bộ khi trượt (mẫu mục 3 điểm 6): chỉ scheme + host, cắt 100 ký tự - không đường dẫn/tham số.
String rejectedLinkLog(String raw) {
  // Scheme ngoài khuôn RFC 3986 (vd. `0912345678:abc`) có thể là dữ liệu người dùng ⇒ không in.
  final colon = raw.indexOf(':');
  final candidate = colon < 0 ? '' : raw.substring(0, colon);
  final scheme = RegExp(r'^[A-Za-z][A-Za-z0-9+.-]{0,15}$').hasMatch(candidate) ? candidate.toLowerCase() : '?';
  var host = _authority(raw);
  if (host.contains('@')) host = host.substring(host.lastIndexOf('@') + 1);
  final line = 'link.rejected scheme=$scheme host=$host'.replaceAll(RegExp(r'[^\x21-\x7e ]'), '?');
  return line.length > 100 ? line.substring(0, 100) : line;
}
