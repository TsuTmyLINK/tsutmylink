import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

import '../bridge/generated/api/directory.dart' show DirectoryHandle;
import '../bridge/generated/api/link.dart';
import 'key_storage.dart';

export '../bridge/generated/api/link.dart'
    show
        DiscoveredPeerDto,
        LinkCancel,
        LinkDiscovery,
        LinkHandle,
        LinkListener,
        LinkPairingHost,
        LinkSas,
        PairedDeviceDto,
        QrMatrix,
        SyncReportDto,
        qrEncode,
        qrScanLuma;

/// Đồng bộ thiết bị TsuLink (P7, ADR-0008): mở `Node` trên kho đang mở + phần phụ thuộc nền tảng của màn đồng bộ.
/// `null` trên web/test (màn ẩn mục đồng bộ).
abstract interface class DeviceSync {
  /// Node của kho (mở lần đầu khi vào màn; giữ cho tới khi app đóng - mỗi kho một Node).
  Future<LinkHandle> open();

  /// Android: giữ/nhả khoá multicast để nghe lời rao (chỉ khi màn mở - L4). Nền tảng khác: không làm gì.
  Future<void> setDiscoveryActive(bool on);

  /// Có quét mã QR bằng camera được không (Android).
  bool get canScanQr;

  /// Windows hỏi tường lửa lần đầu mở cổng ⇒ app giải thích trước.
  bool get asksFirewall;

  /// Xoá danh sách thiết bị đã ghép đôi (thư mục kho đồng bộ + khoá kho) để ghép đôi lại - lối thoát khi kho không mở
  /// được bằng khoá hiện có (`link.storage_key`). Danh tính thiết bị và dữ liệu nghiệp vụ (kho SQLCipher) giữ nguyên.
  /// Chỉ gọi khi chưa có `LinkHandle` nào đang mở.
  Future<void> resetPairings();
}

/// Tên tệp đánh dấu kho đồng bộ đã mã hoá (tsulink ADR-0007).
const linkVaultMarker = 'vault.json';

/// Khoá kho đã mất mà thư mục kho đồng bộ ĐÃ MÃ HOÁ còn trên máy ⇒ không khoá nào mở lại được nó: xoá thư mục để
/// lần mở kế tạo kho mới (người dùng ghép đôi lại). Thư mục RÕ của bản cũ (chỉ có `devices.json`, chưa có
/// [linkVaultMarker]) KHÔNG bị đụng - tsulink tự chuyển nó sang kho mã hoá ở lần mở đầu. Trả `true` khi đã xoá.
Future<bool> dropOrphanLinkVault(String dataDir) async {
  final dir = Directory(dataDir);
  if (!File('$dataDir${Platform.pathSeparator}$linkVaultMarker').existsSync()) return false;
  await dir.delete(recursive: true);
  return true;
}

/// Bản thật trên lõi Rust.
final class RustDeviceSync implements DeviceSync {
  RustDeviceSync(this._directory, this._storage, this._dataDir);

  final DirectoryHandle _directory;
  final KeyStorage _storage;
  final String _dataDir;
  Future<LinkHandle>? _opening;

  static const _channel = MethodChannel('com.tsumind.tmylink/link');

  @override
  Future<LinkHandle> open() => _opening ??= _open().catchError((Object e) {
    _opening = null;
    throw e;
  });

  Future<LinkHandle> _open() async {
    final (cert, key) = await _identity();
    final storageKey = await _storageKey();
    try {
      return await LinkHandle.open(
        directory: _directory,
        dataDir: _dataDir,
        alias: deviceAlias(),
        storageKey: storageKey,
        certDer: cert,
        keyPkcs8Der: key,
      );
    } finally {
      storageKey.fillRange(0, storageKey.length, 0);
      key.fillRange(0, key.length, 0);
    }
  }

  /// Khoá kho đồng bộ trong kho bí mật; chưa có ⇒ sinh, ghi, đọc lại (ghi lỗi thì không mở kho bằng khoá chưa lưu -
  /// nếu không, lần sau mất khoá và phải ghép đôi lại).
  Future<Uint8List> _storageKey() async {
    var stored = await _storage.read(SecretKeys.linkStorageKey);
    if (stored == null) {
      // Kho bí mật mất khoá (cài lại HĐH, xoá dữ liệu kho bí mật...) ⇒ kho mã hoá cũ thành mồ côi, không mở lại được.
      await dropOrphanLinkVault(_dataDir);
      final fresh = await linkGenerateStorageKey();
      await _storage.write(SecretKeys.linkStorageKey, base64Encode(fresh));
      fresh.fillRange(0, fresh.length, 0);
      stored = await _storage.read(SecretKeys.linkStorageKey);
      if (stored == null) throw StateError('kho bí mật không lưu được khoá kho đồng bộ');
    }
    return base64Decode(stored);
  }

  @override
  Future<void> resetPairings() async {
    if (_opening != null) throw StateError('kho đồng bộ đang mở');
    final dir = Directory(_dataDir);
    if (dir.existsSync()) await dir.delete(recursive: true);
    await _storage.delete(SecretKeys.linkStorageKey);
  }

  /// Danh tính thiết bị trong kho bí mật; chưa có ⇒ sinh, ghi, đọc lại (ghi lỗi thì không dùng danh tính chưa lưu).
  Future<(Uint8List, Uint8List)> _identity() async {
    var cert = await _storage.read(SecretKeys.linkCert);
    var key = await _storage.read(SecretKeys.linkKey);
    if (cert == null || key == null) {
      final id = await linkGenerateIdentity();
      await _storage.write(SecretKeys.linkKey, base64Encode(id.keyPkcs8Der));
      await _storage.write(SecretKeys.linkCert, base64Encode(id.certDer));
      id.keyPkcs8Der.fillRange(0, id.keyPkcs8Der.length, 0);
      cert = await _storage.read(SecretKeys.linkCert);
      key = await _storage.read(SecretKeys.linkKey);
      if (cert == null || key == null) throw StateError('kho bí mật không lưu được danh tính thiết bị');
    }
    return (base64Decode(cert), base64Decode(key));
  }

  @override
  Future<void> setDiscoveryActive(bool on) async {
    if (!Platform.isAndroid) return;
    try {
      await _channel.invokeMethod<bool>(on ? 'acquireMulticast' : 'releaseMulticast');
    } on PlatformException {
      // Không có khoá multicast: vẫn ghép đôi/đồng bộ được qua địa chỉ trong mã QR, máy kia nghe thấy máy này.
    }
  }

  @override
  bool get canScanQr => Platform.isAndroid;

  @override
  bool get asksFirewall => Platform.isWindows;
}

/// Tên máy gửi sang máy kia (chỉ để hiện).
String deviceAlias() {
  final h = Platform.localHostname.trim();
  if (h.isNotEmpty && h != 'localhost') return h;
  return Platform.isAndroid ? 'Android' : 'Tsu Tmy LINK';
}

/// Vân tay rút gọn để hai người đối chiếu bằng mắt: 4 nhóm đầu, vd. `AB12 CD34 EF56 7890`.
String shortFingerprint(String fp) {
  final s = fp.toUpperCase();
  final groups = <String>[];
  for (var i = 0; i + 4 <= s.length && groups.length < 4; i += 4) {
    groups.add(s.substring(i, i + 4));
  }
  return groups.join(' ');
}
