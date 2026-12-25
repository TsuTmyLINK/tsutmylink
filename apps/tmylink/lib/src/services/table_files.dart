import 'dart:io' show Platform;

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';

import '../data/directory_repository.dart';
import 'data_backup.dart' show maxBackupBytes;

/// Cỡ tệp nhập tối đa - khớp `tabular::MAX_INPUT_BYTES` của lõi (kiểm trước khi đọc vào bộ nhớ).
const maxTableBytes = 16 * 1024 * 1024;

/// Chọn tệp CSV/XLSX để nhập và lưu tệp xuất.
abstract interface class TableFiles {
  /// Nội dung tệp; `null` khi huỷ. Tệp > [maxTableBytes] ⇒ [ApiError] `import.too_large` (không đọc vào bộ nhớ);
  /// không đọc được ⇒ `file.unreadable`.
  Future<Uint8List?> pick({required String typeLabel});

  /// Nội dung tệp sao lưu `.tsubak`; `null` khi huỷ. Tệp > [maxBackupBytes] ⇒ `backup.too_large` (không đọc vào bộ
  /// nhớ); không đọc được ⇒ `file.unreadable`.
  Future<Uint8List?> pickBackup({required String typeLabel});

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

  @override
  Future<Uint8List?> pickBackup({required String typeLabel}) => _pick(
    // Android không có kiểu MIME riêng cho `.tsubak` ⇒ cho chọn mọi tệp nhị phân/zip; lõi kiểm khuôn sau.
    XTypeGroup(label: typeLabel, extensions: const ['tsubak'], mimeTypes: const [backupMime, 'application/zip']),
    maxBackupBytes,
    const ApiError(code: 'backup.too_large', detail: 'tệp lớn hơn 256 MiB'),
  );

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

const pdfMime = 'application/pdf';
const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const csvMime = 'text/csv';

/// Kiểu MIME khi lưu `.tsubak` (zip, không gán kiểu riêng để trình quản lý tệp không tự mở/giải nén).
const backupMime = 'application/octet-stream';
