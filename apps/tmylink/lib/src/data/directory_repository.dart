import 'dart:typed_data' as td;

import 'package:flutter_rust_bridge/flutter_rust_bridge.dart' as frb;

import '../bridge/generated/api/dashboard.dart';
import '../bridge/generated/api/directory.dart';
import '../bridge/generated/api/error.dart';
import '../bridge/generated/api/monitor.dart';

export '../bridge/generated/api/dashboard.dart' show HealthBucketDto, HealthState, ProbeDto, SystemHealthDto;
export '../bridge/generated/api/directory.dart'
    show
        GroupDto,
        Highlight,
        InstalledPackDto,
        PackPreview,
        PackReportDto,
        PackStatus,
        PackSystemPreview,
        SearchHit,
        SystemDto;
export '../bridge/generated/api/error.dart' show ApiError;
export '../bridge/generated/api/monitor.dart' show MonitorEvent, MonitorEventKind, MonitorRunDto;

/// Kích thước tối đa một tệp gói (`docs/GOI_CAU_HINH.md`: lõi từ chối > 1 MiB) - kiểm trước khi đọc tệp.
const maxPackBytes = 1024 * 1024;

/// Danh bạ hệ thống + gói cấu hình (bản thật bọc lõi Rust; test/golden dùng [MemoryDirectoryRepository]).
abstract interface class DirectoryRepository {
  Future<List<GroupDto>> groups();
  Future<List<SystemDto>> systems();

  /// Bảng lệnh `Ctrl+K`: mục ghim trước, rồi theo độ liên quan.
  Future<List<SearchHit>> search(String query, {int limit = 20});
  Future<SystemDto> setPinned(String id, {required bool pinned});

  /// Mã các hệ thống người dùng chọn là của mình (chỉ mục đang có trong danh bạ).
  Future<Set<String>> mySystems();

  /// Thêm / bớt hệ thống của tôi. Chỉ gửi phần thay đổi, để lựa chọn từ máy khác vừa đồng bộ tới không bị đè.
  Future<void> changeMySystems({List<String> add = const [], List<String> remove = const []});

  /// Người dùng đồng ý mở liên kết [url] sau dấu báo đổi tên miền ([SystemDto.movedFrom]). `false` ⇒ bản phát vừa đổi liên kết khác.
  Future<bool> acknowledgeDomain(String id, {required String url});

  /// Tên đơn vị ở đầu bảng theo dõi: đã đặt trong Cài đặt, chưa thì theo gói cấu hình đã cài.
  Future<String> unitName();
  Future<void> setUnitName(String name);

  /// Kiểm chữ ký + đối chiếu thiết bị, không ghi. Lỗi ⇒ [ApiError] mã `pack.*`.
  Future<PackPreview> checkPack(List<int> bytes);

  /// [monitor]: khoá hệ thống người dùng chọn bật giám sát (gói chỉ gợi ý); [allowPrivate]: người dùng xác nhận quyền
  /// kiểm địa chỉ nội bộ gói xin (ADR-0007 mục 3).
  Future<PackReportDto> installPack(
    List<int> bytes, {
    String? confirmFingerprint,
    List<String> monitor = const [],
    bool allowPrivate = false,
  });
  Future<void> setPackPrivateOk(String packId, {required bool ok});
  Future<List<InstalledPackDto>> installedPacks();
  Future<int> removePack(String packId);

  /// Ghi bản Danh bạ hệ thống đang giữ vào kho, ghép với mục của gói (ADR-0019 mục 2.4). `true` ⇒ danh bạ đổi. Không mạng.
  Future<bool> applySystemDirectory();

  /// Tình trạng giám sát cho trang Tổng quan, gộp theo các mốc tăng dần [bounds] (ms Unix, 2..169 mốc). Chỉ đọc
  /// lịch sử cục bộ - không kiểm mạng.
  Future<List<SystemHealthDto>> monitorOverview(List<int> bounds);

  /// Công tắc tổng "Giám sát truy cập" (lưu trong kho của thiết bị, mặc định TẮT).
  Future<bool> monitorEnabled();
  Future<void> setMonitorEnabled(bool on);
  Future<SystemDto> setSystemMonitor(String id, {required bool on});

  /// Kiểm các hệ thống đã tới lượt (công tắc tổng tắt ⇒ không gửi gì). GỬI YÊU CẦU `HEAD` ra mạng.
  Future<MonitorRunDto> runDueChecks({required int intervalMin, required int slowMs});

  /// "Kiểm ngay" một hệ thống (đồng ý rõ cho một lượt; tối thiểu 5 phút - `monitor.rate_limited`).
  Future<MonitorRunDto> checkNow(String id, {required int slowMs});
}

final class RustDirectoryRepository implements DirectoryRepository {
  RustDirectoryRepository(this._h, {this.systemDirectoryDir});
  final DirectoryHandle _h;

  /// Thư mục giữ bản tốt cuối của Danh bạ hệ thống; `null` ⇒ không ghép.
  final String? systemDirectoryDir;

  @override
  Future<List<GroupDto>> groups() => _h.groups();
  @override
  Future<List<SystemDto>> systems() => _h.systems();
  @override
  Future<List<SearchHit>> search(String query, {int limit = 20}) => _h.search(query: query, limit: limit);
  @override
  Future<SystemDto> setPinned(String id, {required bool pinned}) => _h.setPinned(id: id, pinned: pinned);
  @override
  Future<Set<String>> mySystems() async => (await _h.mySystems()).toSet();
  @override
  Future<void> changeMySystems({List<String> add = const [], List<String> remove = const []}) =>
      _h.changeMySystems(add: add, remove: remove);
  @override
  Future<PackPreview> checkPack(List<int> bytes) => _h.checkPack(bytes: bytes);
  @override
  Future<bool> acknowledgeDomain(String id, {required String url}) => _h.acknowledgeDomain(id: id, url: url);
  @override
  Future<String> unitName() => _h.unitName();
  @override
  Future<void> setUnitName(String name) => _h.setUnitName(name: name);
  @override
  Future<PackReportDto> installPack(
    List<int> bytes, {
    String? confirmFingerprint,
    List<String> monitor = const [],
    bool allowPrivate = false,
  }) async {
    final report = await _h.installPack(
      bytes: bytes,
      confirmFingerprint: confirmFingerprint,
      monitor: monitor,
      allowPrivate: allowPrivate,
    );
    try {
      // Mục trùng với Danh bạ hệ thống gộp ngay, không hiện hai lần.
      await applySystemDirectory();
    } on Object {
      // Gói đã cài xong; lượt ghép kế (mở app, có bản mới) làm lại.
    }
    return report;
  }

  @override
  Future<void> setPackPrivateOk(String packId, {required bool ok}) => _h.setPackPrivateOk(packId: packId, ok: ok);
  @override
  Future<List<InstalledPackDto>> installedPacks() => _h.installedPacks();
  @override
  Future<int> removePack(String packId) => _h.removePack(packId: packId);
  @override
  Future<bool> applySystemDirectory() async {
    final dir = systemDirectoryDir;
    return dir != null && await _h.applySystemDirectory(dir: dir);
  }

  @override
  Future<List<SystemHealthDto>> monitorOverview(List<int> bounds) =>
      _h.monitorOverview(bounds: frb.Int64List.raw(td.Int64List.fromList(bounds)));
  @override
  Future<bool> monitorEnabled() => _h.monitorEnabled();
  @override
  Future<void> setMonitorEnabled(bool on) => _h.setMonitorEnabled(enabled: on);
  @override
  Future<SystemDto> setSystemMonitor(String id, {required bool on}) => _h.setSystemMonitor(id: id, enabled: on);
  @override
  Future<MonitorRunDto> runDueChecks({required int intervalMin, required int slowMs}) =>
      _h.runDueChecks(intervalMin: intervalMin, slowMs: slowMs);
  @override
  Future<MonitorRunDto> checkNow(String id, {required int slowMs}) => _h.checkNow(systemId: id, slowMs: slowMs);
}

/// Số ký tự tối đa của tên đơn vị (khớp `UNIT_NAME_MAX` của lõi).
const maxUnitNameLength = 200;

/// So vân tay như lõi (`Fingerprint::matches`): bỏ khoảng trắng và gạch, không phân biệt hoa thường.
bool fingerprintMatches(String expected, String typed) {
  String norm(String s) => s.replaceAll(RegExp(r'[\s-]'), '').toUpperCase();
  return typed.trim().isNotEmpty && norm(expected) == norm(typed);
}

/// Mã lỗi để giao diện dịch; lỗi không phải của lõi ⇒ `internal`.
String errorCode(Object e) => e is ApiError ? e.code : 'internal';
