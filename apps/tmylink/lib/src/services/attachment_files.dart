import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/directory_repository.dart' show ApiError;

const _mib = 1024 * 1024;

/// Trần cỡ theo đuôi tệp (ADR-0017 mục 2.1) - khớp `attachment::kinds()` của lõi (test `rust_bridge_test` đối chiếu). Lõi
/// kiểm lại cỡ, chữ ký và cấu trúc tệp; app kiểm trước để không đọc tệp quá cỡ vào bộ nhớ.
const attachmentMaxBytesByExt = <String, int>{
  'pdf': 30 * _mib,
  'docx': 20 * _mib,
  'xlsx': 20 * _mib,
  'doc': 10 * _mib,
  'xls': 10 * _mib,
  'jpg': 10 * _mib,
  'jpeg': 10 * _mib,
  'png': 10 * _mib,
};

/// Cỡ tối đa một tệp của loại lớn nhất - khớp `attachment::MAX_FILE_BYTES` của lõi.
const maxAttachmentBytes = 30 * _mib;

/// Số tệp tối đa của một văn bản - khớp `attachment::MAX_PER_DOCUMENT` của lõi.
const maxAttachmentsPerDocument = 20;

/// Tổng dung lượng tệp của một văn bản - khớp `attachment::MAX_DOCUMENT_BYTES` của lõi.
const maxAttachmentBytesPerDocument = 100 * _mib;

/// Đuôi được phép - khớp `attachment::allowed_extensions()` của lõi.
final attachmentExtensions = attachmentMaxBytesByExt.keys.toList(growable: false);

/// Đuôi tệp (chữ thường) của [name]; rỗng khi không có.
String attachmentExt(String name) {
  final dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
}

/// Kiểm đuôi + cỡ TRƯỚC khi đọc nội dung: đuôi lạ ⇒ `attachment.bad_type`, quá trần của loại ⇒ `attachment.too_large`.
void checkAttachmentBeforeRead(String name, int size) {
  final cap = attachmentMaxBytesByExt[attachmentExt(name)];
  if (cap == null) throw const ApiError(code: 'attachment.bad_type', detail: 'loại tệp không được phép');
  if (size > cap) throw const ApiError(code: 'attachment.too_large', detail: 'tệp vượt trần của loại tệp');
}

/// Kiểm số tệp + tổng cỡ của một lượt chọn TRƯỚC khi đọc: không nạp cả loạt tệp lớn vào bộ nhớ rồi mới từ chối.
void checkAttachmentsTotal(List<int> sizes) {
  if (sizes.length > maxAttachmentsPerDocument) {
    throw const ApiError(code: 'attachment.too_many', detail: 'quá số tệp của một văn bản');
  }
  if (sizes.fold<int>(0, (a, b) => a + b) > maxAttachmentBytesPerDocument) {
    throw const ApiError(code: 'attachment.document_full', detail: 'quá tổng cỡ của một văn bản');
  }
}

const _mimeTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
  'image/jpeg',
  'image/png',
];

/// Một tệp người dùng vừa chọn (chưa ghi vào kho).
final class PickedAttachment {
  const PickedAttachment(this.name, this.bytes);
  final String name;
  final Uint8List bytes;
}

/// Chọn tệp để đính kèm và mở tệp đã đính kèm bằng app mặc định của hệ điều hành (ADR-0016 mục 2.2).
abstract interface class AttachmentFiles {
  /// Chọn một hay nhiều tệp; rỗng khi huỷ. Đuôi ngoài danh sách trắng ⇒ `attachment.bad_type`, tệp vượt trần của loại
  /// ([attachmentMaxBytesByExt]) ⇒ `attachment.too_large` (không đọc vào bộ nhớ).
  Future<List<PickedAttachment>> pick({required String typeLabel});

  /// Ghi nội dung ra thư mục tạm riêng của app rồi mở bằng app mặc định. Windows gắn Mark-of-the-Web để Office/Acrobat
  /// mở ở Chế độ bảo vệ. Lỗi ⇒ `open.failed`.
  Future<void> open(String name, String mime, Uint8List data);

  /// Xoá bản tạm đã giải mã: mọi bản (khi mở app, khi khoá app) hoặc chỉ bản cũ hơn [olderThan] (khi app quay lại
  /// trước - bản mới có thể còn đang mở ở app khác).
  Future<void> purge({Duration? olderThan});
}

final class SystemAttachmentFiles implements AttachmentFiles {
  const SystemAttachmentFiles({@visibleForTesting this.tempDir = getTemporaryDirectory});

  final Future<Directory> Function() tempDir;

  static const _android = MethodChannel('com.tsumind.tmylink/save_file');

  /// Kênh tệp theo luồng (`FileBridge.kt`): Android đọc cỡ bằng `OpenableColumns.SIZE` TRƯỚC khi đọc nội dung; `file_selector` trên
  /// Android đọc cả tệp ở phía native rồi mới trả về.
  static const _stream = MethodChannel('com.tsumind.tmylink/tep');

  /// Tăng ở mỗi lần dọn TRỌN (khoá app, thu hồi...). [open] đang ghi dở mà số này đổi ⇒ xoá bản vừa ghi, không mở.
  static int _epoch = 0;

  /// Đang chọn tệp qua kênh Android: khoá app lúc này không được xoá bản chép đang đọc ([pickStreamed] tự xoá khi xong).
  static int _picking = 0;

  /// Thư mục con của thư mục tạm (Android: `cache/`, trùng đường dẫn khai ở `res/xml/file_paths.xml`).
  static const tempFolder = 'tmylink-xem';

  @override
  Future<List<PickedAttachment>> pick({required String typeLabel}) async {
    if (Platform.isAndroid) return pickStreamed(_stream);
    final List<XFile> files;
    try {
      files = await openFiles(
        acceptedTypeGroups: [XTypeGroup(label: typeLabel, extensions: attachmentExtensions, mimeTypes: _mimeTypes)],
      );
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không mở được hộp chọn tệp');
    }
    final out = <PickedAttachment>[];
    try {
      checkAttachmentsTotal([for (final f in files) await f.length()]);
    } on ApiError {
      rethrow;
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    }
    for (final f in files) {
      try {
        checkAttachmentBeforeRead(f.name, await f.length());
        out.add(PickedAttachment(f.name, await f.readAsBytes()));
      } on ApiError {
        rethrow;
      } on Object {
        throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
      }
    }
    return out;
  }

  /// Chọn tệp qua kênh Android: tệp đã chép vào thư mục tạm riêng của app ⇒ đọc rồi xoá bản chép.
  @visibleForTesting
  static Future<List<PickedAttachment>> pickStreamed(MethodChannel channel) async {
    _picking++;
    try {
      return await _pickStreamed(channel);
    } finally {
      _picking--;
    }
  }

  static Future<List<PickedAttachment>> _pickStreamed(MethodChannel channel) async {
    final List<Object?>? got;
    try {
      got = await channel.invokeMethod<List<Object?>>('pick', {
        'mimes': _mimeTypes,
        'max': maxAttachmentBytes,
        'maxByExt': attachmentMaxBytesByExt,
        'multiple': true,
      });
    } on PlatformException catch (e) {
      throw e.code == 'too_large'
          ? const ApiError(code: 'attachment.too_large', detail: 'tệp vượt trần của loại tệp')
          : const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    }
    final files = [
      for (final m in (got ?? const []).cast<Map<Object?, Object?>>())
        (name: m['name']! as String, path: m['path']! as String, size: (m['size']! as num).toInt()),
    ];
    try {
      checkAttachmentsTotal([for (final f in files) f.size]);
      for (final f in files) {
        checkAttachmentBeforeRead(f.name, f.size);
      }
      return [for (final f in files) PickedAttachment(f.name, await File(f.path).readAsBytes())];
    } on ApiError {
      rethrow;
    } on Object {
      throw const ApiError(code: 'file.unreadable', detail: 'không đọc được tệp');
    } finally {
      for (final f in files) {
        try {
          await File(f.path).delete();
        } on Object {
          // Dọn ở lần [purge] kế.
        }
      }
    }
  }

  Future<Directory> _root() async => Directory('${(await tempDir()).path}/$tempFolder');

  @override
  Future<void> open(String name, String mime, Uint8List data) async {
    // Hệ điều hành chọn app theo đuôi của ĐÚNG tên đem ghi ⇒ kiểm ở đây, không chỉ dựa vào tên lõi đã kiểm.
    checkAttachmentBeforeRead(name, data.length);
    final epoch = _epoch;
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
      if (epoch != _epoch) {
        await dir.delete(recursive: true);
        return;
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
    if (olderThan == null) _epoch++;
    if (Platform.isAndroid && olderThan == null && _picking == 0) {
      // Bản chép tệp vừa chọn mà app bị giết trước khi xoá.
      unawaited(_stream.invokeMethod<bool>('purge').onError((_, _) => false));
    }
    try {
      final root = await _root();
      if (!await root.exists()) return;
      final cutoff = olderThan == null ? null : DateTime.now().subtract(olderThan);
      final left = <FileSystemEntity>[];
      // Xoá từng mục: một tệp bị app khác giữ (Windows) không được giữ lại các tệp khác.
      for (final e in await root.list(followLinks: false).toList()) {
        try {
          if (cutoff == null || (await e.stat()).modified.isBefore(cutoff)) await e.delete(recursive: true);
        } on Object {
          left.add(e);
        }
      }
      if (cutoff == null && left.isNotEmpty) _retry(left, 20);
    } on Object {
      // Không đọc được thư mục tạm ⇒ lần sau dọn tiếp; không chặn luồng chính.
    }
  }

  /// Tệp còn bị app khác giữ sau khi dọn trọn (khoá app, thu hồi, rời đơn vị): thử lại mỗi 30 giây, chỉ đúng các mục đó để không đụng
  /// tệp người dùng mở sau.
  static void _retry(List<FileSystemEntity> items, int times) {
    Timer(const Duration(seconds: 30), () async {
      final left = <FileSystemEntity>[];
      for (final e in items) {
        try {
          if (await e.exists()) await e.delete(recursive: true);
        } on Object {
          left.add(e);
        }
      }
      if (left.isNotEmpty && times > 1) _retry(left, times - 1);
    });
  }
}
