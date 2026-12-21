// Gọi THẬT thư viện Rust qua flutter_rust_bridge (PLAN P4: "frb gọi lõi Rust"). Cần bản dựng máy chủ:
//   cargo build -p tmylink_ffi        (CI chạy trước `flutter test`, đặt TMYLINK_REQUIRE_FFI=1)
// Thiếu thư viện ở máy dev ⇒ bỏ qua, trừ khi TMYLINK_REQUIRE_FFI=1 (CI) thì báo lỗi.
import 'dart:io';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api.dart';
import 'package:tmylink/src/bridge/generated/api/attachments.dart';
import 'package:tmylink/src/bridge/generated/api/directory.dart';
import 'package:tmylink/src/bridge/generated/api/documents.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/bridge/generated/api/link.dart';
import 'package:tmylink/src/bridge/generated/api/pin.dart';
import 'package:tmylink/src/bridge/generated/frb_generated.dart';
import 'package:tmylink/src/data/directory_repository.dart' show RustDirectoryRepository, fingerprintMatches;
import 'package:tmylink/src/services/attachment_files.dart';
import 'package:tmylink/src/services/data_backup.dart';

String? _libPath() {
  final name = Platform.isWindows
      ? 'tmylink_ffi.dll'
      : Platform.isMacOS
      ? 'libtmylink_ffi.dylib'
      : 'libtmylink_ffi.so';
  for (final dir in ['../../target/debug', '../../target/release']) {
    final f = File('$dir/$name');
    if (f.existsSync()) return f.absolute.path;
  }
  return null;
}

void main() {
  final lib = _libPath();
  final required = Platform.environment['TMYLINK_REQUIRE_FFI'] == '1';
  if (lib == null && required) {
    test('thư viện Rust phải có khi TMYLINK_REQUIRE_FFI=1', () => fail('chưa `cargo build -p tmylink_ffi`'));
    return;
  }
  final skip = lib == null ? 'chưa dựng thư viện Rust (cargo build -p tmylink_ffi)' : null;

  late Directory tmp;
  setUpAll(() async {
    if (lib == null) return;
    await RustLib.init(externalLibrary: ExternalLibrary.open(lib));
    tmp = await Directory.systemTemp.createTemp('tmylink-ffi-');
  });
  tearDownAll(() async {
    if (lib == null) return;
    RustLib.dispose();
    await tmp.delete(recursive: true);
  });

  Future<ApiError> apiError(Future<Object?> f) async {
    try {
      await f;
    } on ApiError catch (e) {
      return e;
    }
    fail('mong lỗi ApiError');
  }

  test('lõi trả phiên bản, PIN Argon2id khớp/không khớp', () async {
    expect(coreVersion(), matches(RegExp(r'^\d+\.\d+\.\d+')));
    final v = await pinCreateVerifier(pin: '5791');
    expect(v, startsWith('pin1\$'));
    expect(await pinVerify(pin: '5791', verifier: v), isTrue);
    expect(await pinVerify(pin: '0000', verifier: v), isFalse);
    expect((await apiError(pinCreateVerifier(pin: '12'))).code, 'pin.invalid');
    expect(pinLockoutSeconds(failures: 4), 0);
    expect(pinLockoutSeconds(failures: 5), 30);
  }, skip: skip);

  test('hạn mức tệp đính kèm ở Dart khớp lõi (ADR-0016, ADR-0017)', () {
    final r = attachmentLimits();
    expect(r.maxFileBytes, BigInt.from(maxAttachmentBytes));
    expect(r.maxPerDocument, maxAttachmentsPerDocument);
    expect(r.maxDocumentBytes, BigInt.from(maxAttachmentBytesPerDocument));
    expect(r.extensions.toSet(), attachmentExtensions.toSet());
    expect({for (final k in r.kinds) k.ext: k.maxBytes.toInt()}, attachmentMaxBytesByExt);
  }, skip: skip);

  test('tạo CSDL mã hoá, sai khoá bị từ chối, cài + tìm + gỡ gói mẫu', () async {
    final path = '${tmp.path}/thu.db';
    final key = await generateDbKey();
    expect(key.length, 32);
    expect(storeExists(path: path), isFalse);
    expect((await apiError(DirectoryHandle.open(path: path, dbKey: [1, 2], create: true))).code, 'db.bad_key_length');

    final h = await DirectoryHandle.open(path: path, dbKey: key, create: true);
    expect(storeExists(path: path), isTrue);
    expect(await h.systems(), isEmpty);

    final pack = await File('../../packs/an-giang-nui-cam.tmypack').readAsBytes();
    final preview = await h.checkPack(bytes: pack);
    expect(preview.status, PackStatus.first);
    expect(preview.fingerprint, hasLength(39));
    expect(
      (await apiError(h.installPack(bytes: pack, monitor: const [], allowPrivate: false))).code,
      'pack.fingerprint_mismatch',
    );

    final typed = preview.fingerprint.toLowerCase().replaceAll('-', ' ');
    expect(fingerprintMatches(typed, preview.fingerprint), isTrue);
    final report = await h.installPack(bytes: pack, confirmFingerprint: typed, monitor: const [], allowPrivate: false);
    expect(report.created, greaterThan(0));
    expect((await h.checkPack(bytes: pack)).status, PackStatus.unchanged);

    final systems = await h.systems();
    expect(systems, isNotEmpty);
    final first = systems.first;
    final word = first.name.split(' ').firstWhere((w) => w.length >= 3);
    final hits = await h.search(query: word, limit: 10);
    expect(hits.map((x) => x.system.id), contains(first.id));
    expect(hits.first.nameHighlights, isNotEmpty);

    expect((await h.setPinned(id: first.id, pinned: true)).pinned, isTrue);
    expect((await h.installedPacks()).single.signerFingerprints, [preview.fingerprint]);

    // Bản dựng test không có nguồn Danh bạ hệ thống ⇒ không ghép gì.
    expect(await h.applySystemDirectory(dir: '$path.danhba'), isFalse);

    // Mở lại bằng khoá sai ⇒ không đọc được.
    final wrong = await generateDbKey();
    expect((await apiError(DirectoryHandle.open(path: path, dbKey: wrong, create: false))).code, startsWith('db.'));

    expect(await h.removePack(packId: preview.packId), greaterThan(0));
    expect((await h.installedPacks()), isEmpty);
  }, skip: skip);

  test('sổ văn bản qua cầu: thêm, lọc quá hạn, lỗi trường, cỡ trang lạ quy về mốc', () async {
    final h = await DirectoryHandle.open(path: '${tmp.path}/vb.db', dbKey: await generateDbKey(), create: true);
    DocumentInput input(String summary, {String? due, String? received}) => DocumentInput(
      direction: DocDirection.incoming,
      number: '1/GIA',
      issuedOn: '2026-12-01',
      receivedOn: received,
      issuer: 'UBND tỉnh Mẫu',
      summary: summary,
      assignee: '',
      department: '',
      dueOn: due,
      status: DocStatus.new_,
      priority: 0,
      leader: '',
      coDepartments: '',
      expectedOutput: '',
      remark: '',
    );
    final a = await h.createDocument(input: input('Kế hoạch chuyển đổi số (giả)', due: '2026-12-03'));
    await h.createDocument(input: input('Báo cáo giả', due: '2026-12-20'));
    final e = await apiError(h.createDocument(input: input('x', received: '2026-11-01')));
    expect((e.code, e.field), ('record.invalid', 'received_on'));
    DocumentQuery q({String? overdue, int size = 10}) => DocumentQuery(
      direction: DocDirection.incoming,
      statuses: const [],
      noDue: false,
      overdueOn: overdue,
      sort: DocSort.dueOn,
      descending: false,
      page: 1,
      pageSize: size,
    );
    final all = await h.queryDocuments(query: q(size: 33));
    expect((all.total, all.pageSize, all.totalPages), (2, 20, 1));
    final overdue = await h.queryDocuments(query: q(overdue: '2026-12-05'));
    expect(overdue.items.map((d) => d.id), [a.id]);
    expect(overdue.unfilteredTotal, 2);
    final st = await h.documentStats(today: '2026-12-02', days: 7);
    expect((st.incoming.new_, st.overdue), (2, 0));
    expect(st.dueByDay, [0, 1, 0, 0, 0, 0, 0]);
    expect((await apiError(h.documentStats(today: '02/12/2026', days: 7))).field, 'today');
    // Tổng quan giám sát: chưa có hệ thống nào ⇒ rỗng; mốc sai ⇒ `record.invalid`.
    final bounds = RustDirectoryRepository(h);
    expect(await bounds.monitorOverview([0, 86400000]), isEmpty);
    expect((await apiError(bounds.monitorOverview([5, 5]))).code, 'record.invalid');
    await h.deleteDocument(id: a.id);
    expect((await apiError(h.getDocument(id: a.id))).code, 'record.not_found');
  }, skip: skip);

  test('tô sáng trả vị trí UTF-16 cho chữ có dấu', () {
    final r = highlightRanges(text: 'Cổng Dịch vụ công', query: 'cong');
    expect(r.map((h) => 'Cổng Dịch vụ công'.substring(h.start, h.end)), ['Cổng', 'công']);
  }, skip: skip);

  test('đồng bộ thiết bị: danh tính mới, mở Node trên kho, QR mã hoá rồi quét lại (P7)', () async {
    final h = await DirectoryHandle.open(path: '${tmp.path}/dong-bo.db', dbKey: await generateDbKey(), create: true);
    final id = await linkGenerateIdentity();
    expect(id.fingerprint, matches(RegExp(r'^[0-9A-F]{64}$')));
    final storageKey = await linkGenerateStorageKey();
    expect(storageKey.length, 32);
    final link = await LinkHandle.open(
      directory: h,
      dataDir: '${tmp.path}/tsulink',
      alias: 'Máy thử',
      storageKey: storageKey,
      certDer: id.certDer,
      keyPkcs8Der: id.keyPkcs8Der,
    );
    expect(link.fingerprint(), id.fingerprint);
    expect(link.alias(), 'Máy thử');
    expect(link.schemaVersion(), greaterThanOrEqualTo(4));
    expect(await link.devices(), isEmpty);
    // Khoá không khớp chứng thư ⇒ link.identity, không mở được.
    final other = await linkGenerateIdentity();
    expect(
      (await apiError(
        LinkHandle.open(
          directory: h,
          dataDir: '${tmp.path}/tsulink2',
          alias: 'x',
          storageKey: storageKey,
          certDer: id.certDer,
          keyPkcs8Der: other.keyPkcs8Der,
        ),
      )).code,
      'link.identity',
    );
    // Khoá kho không đủ 32 byte ⇒ từ chối, không tạo kho.
    expect(
      (await apiError(
        LinkHandle.open(
          directory: h,
          dataDir: '${tmp.path}/tsulink3',
          alias: 'x',
          storageKey: storageKey.sublist(0, 31),
          certDer: id.certDer,
          keyPkcs8Der: id.keyPkcs8Der,
        ),
      )).code,
      'link.invalid',
    );

    const uri = 'tsulink:1?app=tmylink&fp=AB&a=192.168.1.5:4000&t=abc&exp=1';
    final m = qrEncode(text: uri);
    expect(m.modules.length, m.size * m.size);
    const scale = 4, quiet = 4;
    final side = (m.size + 2 * quiet) * scale;
    final img = Uint8List(side * side)..fillRange(0, side * side, 255);
    for (var y = 0; y < side; y++) {
      for (var x = 0; x < side; x++) {
        final cx = x ~/ scale - quiet, cy = y ~/ scale - quiet;
        if (cx >= 0 && cy >= 0 && cx < m.size && cy < m.size && m.modules[cy * m.size + cx] == 1) img[y * side + x] = 0;
      }
    }
    expect(await qrScanLuma(width: side, height: side, rowStride: side, luma: img), uri);
    expect(await qrScanLuma(width: side, height: side, rowStride: side, luma: Uint8List(10)), isNull);
    expect((await apiError(link.joinSas(addr: 'abc', cancel: LinkCancel()))).code, 'link.bad_address');
  }, skip: skip);

  test(
    'sao lưu .tsubak: mã hoá, sai mật khẩu bị từ chối, khôi phục sang kho khác, lặp lại không tạo bản sao (P7)',
    () async {
      final a = await DirectoryHandle.open(path: '${tmp.path}/sao-a.db', dbKey: await generateDbKey(), create: true);
      await a.createDocument(
        input: const DocumentInput(
          direction: DocDirection.incoming,
          number: '2/GIA',
          issuedOn: '2026-12-01',
          issuer: 'UBND tỉnh Mẫu',
          summary: 'Công văn sao lưu (giả)',
          assignee: '',
          department: '',
          status: DocStatus.new_,
          priority: 0,
          leader: '',
          coDepartments: '',
          expectedOutput: '',
          remark: '',
        ),
      );
      final out = '${tmp.path}/sao-luu.tsubak';
      final file = await RustDataBackup(a).export(path: out, password: 'mat-khau-gia-test');
      expect(file.encrypted, isTrue);
      expect(file.records, greaterThan(0));

      final b = RustDataBackup(
        await DirectoryHandle.open(path: '${tmp.path}/sao-b.db', dbKey: await generateDbKey(), create: true),
      );
      expect(await b.needsPassword(out), isTrue);
      expect((await apiError(b.restore(out, password: 'sai-mat-khau-gia'))).code, 'backup.wrong_password');
      final r = await b.restore(out, password: 'mat-khau-gia-test');
      expect(r.applied, file.records);
      expect((await b.restore(out, password: 'mat-khau-gia-test')).applied, 0);
      final rac = File('${tmp.path}/rac.tsubak')..writeAsBytesSync([1, 2, 3]);
      expect((await apiError(b.needsPassword(rac.path))).code, 'backup.not_tsubak');
    },
    skip: skip,
  );
}
