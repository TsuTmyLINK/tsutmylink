import 'dart:io' show Directory, File, Platform;
import 'dart:math' show Random;

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import '../data/directory_repository.dart';
import 'data_backup.dart' show maxBackupBytes;

/// Cỡ tệp nhập tối đa - khớp `tabular::MAX_INPUT_BYTES` của lõi (kiểm trước khi đọc vào bộ nhớ).
const maxTableBytes = 16 * 1024 * 1024;

/// Chọn tệp CSV/XLSX để nhập và lưu tệp xuất.
abstract interface class TableFiles {
  /// Nội dung tệp; `null` khi huỷ. Tệp > [maxTableBytes] ⇒ [ApiError] `import.too_large` (không đọc vào bộ nhớ);
  /// không đọc được ⇒ `file.unreadable`.
  Future<Uint8List?> pick({required String typeLabel});

  /// Đường dẫn tệp sao lưu `.tsubak` người dùng chọn (không đọc vào bộ nhớ); `null` khi huỷ. Tệp > [maxBackupBytes] ⇒
  /// `backup.too_large` (Android: từ chối theo cỡ nhà cung cấp báo, trước khi chép); không đọc được ⇒ `file.unreadable`.
  /// Bản chép tạm (Android) bị xoá ở [purgeTransfers].
  Future<PickedPath?> pickBackup({required String typeLabel});

  /// Đường dẫn MỚI trong thư mục tạm riêng của app để ghi bản sao lưu trước khi [saveFile] chép tới nơi người dùng chọn.
  Future<String> backupTempPath(String name);

  /// Chép tệp [path] (do app vừa ghi ở [backupTempPath]) tới nơi người dùng chọn, theo luồng; xoá bản tạm. `false` khi
  /// người dùng huỷ. Lỗi ghi ⇒ `file.unwritable`.
  Future<bool> saveFile({required String suggestedName, required String mimeType, required String path});

  /// Xoá mọi bản chép/bản tạm của [pickBackup]/[backupTempPath] (khi mở app, khi khoá app).
  Future<void> purgeTransfers();

  /// Lưu tệp xuất qua hộp thoại của hệ điều hành; `false` khi người dùng huỷ. Lỗi ghi ⇒ `file.unwritable`.
  Future<bool> save({required String suggestedName, required String mimeType, required Uint8List bytes});
}

final class SystemTableFiles implements TableFiles {
  const SystemTableFiles();

  /// Kênh Android (`MainActivity.kt`): `ACTION_CREATE_DOCUMENT` - người dùng chọn nơi lưu, app ghi đúng tệp đó;
  /// không cần quyền bộ nhớ, không gửi dữ liệu đi đâu (khác bảng chia sẻ).
  static const _android = MethodChannel('com.tsumind.tmylink/save_file');

  @override
  Future<Uint8List?> pick({required String typeLabel}) => _pick(
    XTypeGroup(
      label: typeLabel,
      extensions: const ['csv', 'xlsx'],
      mimeTypes: const ['text/csv', 'text/comma-separated-values', xlsxMime],
    ),
    maxTableBytes,
    const ApiError(code: 'import.too_large', detail: 'tệp lớn hơn 16 MiB'),
  );

  /// Kênh tệp theo luồng (`FileBridge.kt`, ADR-0021 mục 2.4).
  static const _stream = MethodChannel('com.tsumind.tmylink/tep');

  static const _tooLargeBackup = ApiError(code: 'backup.too_large', detail: 'tệp lớn hơn 3 GiB');

  @override
  Future<PickedPath?> pickBackup({required String typeLabel}) async {
    if (Platform.isAndroid) {
      // Android không có kiểu MIME riêng cho `.tsubak` ⇒ cho chọn mọi tệp nhị phân/zip; lõi kiểm khuôn sau.
      final got = await pickStreamed(
        _stream,
        mimes: const [backupMime, 'application/zip'],
        max: maxBackupBytes,
        multiple: false,
        tooLarge: (_) => _tooLargeBackup,
      );
      return got.isEmpty ? null : PickedPath(got.first.path, temporary: true);
    }
    final XFile? file;
    try {
      file = await openFile(
        acceptedTypeGroups: [
          XTypeGroup(label: typeLabel, extensions: const ['tsubak']),
        ],
      );
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không mở được hộp chọn tệp');
    }
    if (file == null) return null;
    final int len;
    try {
      len = await file.length();
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    }
    if (len > maxBackupBytes) throw _tooLargeBackup;
    return PickedPath(file.path, temporary: false);
  }

  static Future<Directory> _dir(String name) async => Directory('${(await getTemporaryDirectory()).path}/$name');

  @override
  Future<String> backupTempPath(String name) async {
    final dir = await _dir(saveTempFolder);
    await dir.create(recursive: true);
    return '${dir.path}/${randomToken()}-$name';
  }

  @override
  Future<bool> saveFile({required String suggestedName, required String mimeType, required String path}) async {
    try {
      if (Platform.isAndroid) {
        final ok = await _stream.invokeMethod<bool>('save', {'name': suggestedName, 'mime': mimeType, 'path': path});
        return ok ?? false;
      }
      final ext = suggestedName.split('.').last;
      final loc = await getSaveLocation(
        suggestedName: suggestedName,
        acceptedTypeGroups: [
          XTypeGroup(label: ext.toUpperCase(), extensions: [ext], mimeTypes: [mimeType]),
        ],
      );
      if (loc == null) return false;
      var dest = loc.path;
      if (!dest.toLowerCase().endsWith('.$ext')) dest = '$dest.$ext';
      await File(path).copy(dest);
      return true;
    } on Object {
      throw const ApiError(code: 'file.unwritable', detail: 'không ghi được tệp');
    } finally {
      await deleteQuietly(path);
    }
  }

  @override
  Future<void> purgeTransfers() async {
    try {
      if (Platform.isAndroid) {
        await _stream.invokeMethod<bool>('purge');
        return;
      }
      for (final name in [saveTempFolder, pickTempFolder]) {
        final d = await _dir(name);
        if (d.existsSync()) await d.delete(recursive: true);
      }
    } on Object {
      // Tệp đang bị giữ ⇒ dọn ở lần sau.
    }
  }

  Future<Uint8List?> _pick(XTypeGroup group, int maxBytes, ApiError tooLarge) async {
    final groups = [group];
    final XFile? file;
    try {
      file = await openFile(acceptedTypeGroups: groups);
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không mở được hộp chọn tệp');
    }
    if (file == null) return null;
    try {
      if (await file.length() > maxBytes) throw tooLarge;
      return await file.readAsBytes();
    } on ApiError {
      rethrow;
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    }
  }

  @override
  Future<bool> save({required String suggestedName, required String mimeType, required Uint8List bytes}) async {
    try {
      if (Platform.isAndroid) {
        final ok = await _android.invokeMethod<bool>('save', {'name': suggestedName, 'mime': mimeType, 'bytes': bytes});
        return ok ?? false;
      }
      final ext = suggestedName.split('.').last;
      final loc = await getSaveLocation(
        suggestedName: suggestedName,
        acceptedTypeGroups: [
          XTypeGroup(label: ext.toUpperCase(), extensions: [ext], mimeTypes: [mimeType]),
        ],
      );
      if (loc == null) return false;
      var path = loc.path;
      if (!path.toLowerCase().endsWith('.$ext')) path = '$path.$ext';
      await XFile.fromData(bytes, mimeType: mimeType).saveTo(path);
      return true;
    } on Object {
      throw const ApiError(code: 'file.unwritable', detail: 'không ghi được tệp');
    }
  }
}

const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const csvMime = 'text/csv';

/// Kiểu MIME khi lưu `.tsubak` (zip, không gán kiểu riêng để trình quản lý tệp không tự mở/giải nén).
const backupMime = 'application/octet-stream';

/// Thư mục con của thư mục tạm cho bản sao lưu đang ghi (trùng `FileRules.SAVE_DIR` của Android).
const saveTempFolder = 'tmylink-sao-luu';

/// Thư mục con của thư mục tạm cho bản chép tệp người dùng chọn (trùng `FileRules.PICK_DIR` của Android).
const pickTempFolder = 'tmylink-nhan';

/// Một tệp đã chọn, theo đường dẫn. [temporary] ⇒ bản chép của app, xoá khi dùng xong.
final class PickedPath {
  const PickedPath(this.path, {required this.temporary});
  final String path;
  final bool temporary;
}

/// Một tệp kênh Android đã chép vào thư mục tạm của app.
final class StreamedFile {
  const StreamedFile(this.name, this.path, this.size);
  final String name;
  final String path;
  final int size;
}

/// Gọi `pick` của kênh tệp theo luồng (Android): nhà cung cấp báo cỡ vượt trần ⇒ kênh từ chối TRƯỚC khi đọc nội dung
/// ([tooLarge] nhận tên tệp); không biết cỡ ⇒ chép có đếm, vượt là dừng. Huỷ ⇒ danh sách rỗng.
Future<List<StreamedFile>> pickStreamed(
  MethodChannel channel, {
  required List<String> mimes,
  required int max,
  required bool multiple,
  required ApiError Function(String name) tooLarge,
  Map<String, int> maxByExt = const {},
}) async {
  final List<Object?>? got;
  try {
    got = await channel.invokeMethod<List<Object?>>('pick', {
      'mimes': mimes,
      'max': max,
      'maxByExt': maxByExt,
      'multiple': multiple,
    });
  } on PlatformException catch (e) {
    if (e.code == 'too_large') throw tooLarge(e.message ?? '');
    throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
  }
  return [
    for (final m in (got ?? const []).cast<Map<Object?, Object?>>())
      StreamedFile(m['name']! as String, m['path']! as String, (m['size']! as num).toInt()),
  ];
}

/// Chuỗi ngẫu nhiên 24 ký tự hex cho tên tệp tạm (không đoán được, không đè nhau).
String randomToken() {
  final rnd = Random.secure();
  return List.generate(12, (_) => rnd.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
}

/// Xoá tệp, bỏ qua lỗi (tệp đã xoá / đang bị giữ - dọn ở lần [TableFiles.purgeTransfers] sau).
Future<void> deleteQuietly(String path) async {
  try {
    final f = File(path);
    if (f.existsSync()) await f.delete();
  } on Object {
    // bỏ qua
  }
}
