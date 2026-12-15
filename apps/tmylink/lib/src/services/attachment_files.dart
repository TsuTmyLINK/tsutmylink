import 'dart:io';
import 'dart:math';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/directory_repository.dart' show ApiError;

/// Cỡ tối đa một tệp đính kèm - khớp `attachment::MAX_FILE_BYTES` của lõi (test `rust_bridge_test` đối chiếu).
const maxAttachmentBytes = 50 * 1024 * 1024;

/// Số tệp tối đa của một văn bản - khớp `attachment::MAX_PER_DOCUMENT` của lõi.
const maxAttachmentsPerDocument = 20;

/// Đuôi được phép - khớp `attachment::allowed_extensions()` của lõi (lõi kiểm lại theo chữ ký đầu tệp).
const attachmentExtensions = [
  'pdf', 'doc', 'xls', 'ppt', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'jpg', 'jpeg', 'png', 'txt', //
];

const _mimeTypes = [
  'application/pdf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'image/jpeg',
  'image/png',
  'text/plain',
];

/// Một tệp người dùng vừa chọn (chưa ghi vào kho).
final class PickedAttachment {
  const PickedAttachment(this.name, this.bytes);
  final String name;
  final Uint8List bytes;
}

/// Chọn tệp để đính kèm và mở tệp đã đính kèm bằng app mặc định của hệ điều hành (ADR-0016 mục 2.2).
abstract interface class AttachmentFiles {
  /// Chọn một hay nhiều tệp; rỗng khi huỷ. Tệp > [maxAttachmentBytes] ⇒ `attachment.too_large` (không đọc vào bộ nhớ).
  Future<List<PickedAttachment>> pick({required String typeLabel});

  /// Ghi nội dung ra thư mục tạm riêng của app rồi mở bằng app mặc định. Windows gắn Mark-of-the-Web để Office/Acrobat
  /// mở ở Chế độ bảo vệ. Lỗi ⇒ `open.failed`.
  Future<void> open(String name, String mime, Uint8List data);

  /// Xoá bản tạm đã giải mã: mọi bản (khi mở app, khi khoá app) hoặc chỉ bản cũ hơn [olderThan] (khi app quay lại
  /// trước - bản mới có thể còn đang mở ở app khác).
  Future<void> purge({Duration? olderThan});
}

final class SystemAttachmentFiles implements AttachmentFiles {
  const SystemAttachmentFiles();

  static const _android = MethodChannel('com.tsumind.tmylink/save_file');

  /// Thư mục con của thư mục tạm (Android: `cache/`, trùng đường dẫn khai ở `res/xml/file_paths.xml`).
  static const tempFolder = 'tmylink-xem';

  @override
  Future<List<PickedAttachment>> pick({required String typeLabel}) async {
    final List<XFile> files;
    try {
      files = await openFiles(
        acceptedTypeGroups: [XTypeGroup(label: typeLabel, extensions: attachmentExtensions, mimeTypes: _mimeTypes)],
      );
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không mở được hộp chọn tệp');
    }
    final out = <PickedAttachment>[];
    for (final f in files) {
      try {
        if (await f.length() > maxAttachmentBytes) {
          throw const ApiError(code: 'attachment.too_large', detail: 'tệp lớn hơn 50 MiB');
        }
        out.add(PickedAttachment(f.name, await f.readAsBytes()));
      } on ApiError {
        rethrow;
      } on Object {
        throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
      }
    }
    return out;
  }

  Future<Directory> _root() async => Directory('${(await getTemporaryDirectory()).path}/$tempFolder');

  @override
  Future<void> open(String name, String mime, Uint8List data) async {
    try {
      // Mỗi lần mở một thư mục ngẫu nhiên: không đè tệp đang mở ở app khác, không đoán được đường dẫn.
      final rnd = Random.secure();
      final token = List.generate(12, (_) => rnd.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
      final dir = Directory('${(await _root()).path}/$token');
      await dir.create(recursive: true);
      final file = File('${dir.path}/$name');
      await file.writeAsBytes(data, flush: true);
      if (Platform.isWindows) {
        // Mark-of-the-Web (vùng Internet): Office mở ở Protected View, SmartScreen hỏi trước khi chạy macro/nội dung.
        await File('${file.path}:Zone.Identifier').writeAsString('[ZoneTransfer]\r\nZoneId=3\r\n', flush: true);
      }
      if (Platform.isAndroid) {
        final ok = await _android.invokeMethod<bool>('open', {'path': file.path, 'mime': mime});
        if (ok != true) throw const ApiError(code: 'open.failed', detail: 'không có app mở được tệp');
        return;
      }
      if (!await launchUrl(Uri.file(file.path))) {
        throw const ApiError(code: 'open.failed', detail: 'không có app mở được tệp');
      }
    } on ApiError {
      rethrow;
    } on Object {
      throw const ApiError(code: 'open.failed', detail: 'không mở được tệp');
    }
  }

  @override
  Future<void> purge({Duration? olderThan}) async {
    try {
      final root = await _root();
      if (!await root.exists()) return;
      if (olderThan == null) {
        await root.delete(recursive: true);
        return;
      }
      final cutoff = DateTime.now().subtract(olderThan);
      await for (final e in root.list(followLinks: false)) {
        try {
          if ((await e.stat()).modified.isBefore(cutoff)) await e.delete(recursive: true);
        } on Object {
          // Tệp đang bị app khác giữ ⇒ lần sau.
        }
      }
    } on Object {
      // Tệp đang bị app khác giữ (Windows) ⇒ lần sau dọn tiếp; không chặn luồng chính.
    }
  }
}
