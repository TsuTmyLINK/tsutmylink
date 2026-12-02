import 'dart:io' show Platform;

import 'package:file_selector/file_selector.dart';

import '../data/directory_repository.dart';

/// Chọn tệp gói cấu hình đơn vị.
abstract interface class PackFilePicker {
  /// Nội dung tệp; `null` khi huỷ. Tệp > [maxPackBytes] ⇒ [ApiError] `pack.too_large` (không đọc vào bộ nhớ);
  /// không đọc được ⇒ `file.unreadable`.
  Future<List<int>?> pick({required String typeLabel});
}

final class SystemPackFilePicker implements PackFilePicker {
  const SystemPackFilePicker();

  @override
  Future<List<int>?> pick({required String typeLabel}) async {
    // Android: `.tmypack` không có kiểu MIME đăng ký ⇒ không lọc (lõi kiểm định dạng + chữ ký sau đó).
    final groups = Platform.isAndroid
        ? const <XTypeGroup>[]
        : [
            XTypeGroup(label: typeLabel, extensions: const ['tmypack']),
          ];
    final XFile? file;
    try {
      file = await openFile(acceptedTypeGroups: groups);
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không mở được hộp chọn tệp');
    }
    if (file == null) return null;
    try {
      if (await file.length() > maxPackBytes) {
        throw const ApiError(code: 'pack.too_large', detail: 'tệp lớn hơn 1 MiB');
      }
      return await file.readAsBytes();
    } on ApiError {
      rethrow;
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    }
  }
}
