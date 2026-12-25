// Bộ điều khiển giao diện chế độ Đơn vị (TT4 mốc D): nạp lại [UnitSnapshot] mỗi khi bản đệm/hàng đợi đổi
// ([UnitRepository.revision]), giữ bộ lọc danh sách và văn bản đang chọn.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../services/unit_mode.dart';
import '../../services/unit_repository.dart';
import 'unit_work_model.dart';

final class UnitWorkController extends ChangeNotifier {
  UnitWorkController({required this.repo, required this.profile}) {
    repo.addListener(_onRepo);
    _onRepo();
  }

  final UnitRepository repo;
  final UnitProfile profile;

  UnitSnapshot? _snapshot;
  Object? _error;
  int _loadedRevision = -1;
  Future<void>? _run;
  bool _again = false;
  bool _disposed = false;

  UnitDocFilter _filter = UnitDocFilter.all;
  String? _dept;
  String? _selected;
  String _query = '';

  UnitSnapshot? get snapshot => _snapshot;
  Object? get error => _error;
  UnitStatus get status => repo.status;
  UnitDocFilter get filter => _filter;
  String? get dept => _dept;
  String get query => _query;

  /// Mã văn bản đang mở ở ngăn chi tiết.
  String? get selected => _selected;

  UnitDoc? get selectedDoc {
    final id = _selected;
    if (id == null) return null;
    return _snapshot?.live.where((d) => d.id == id).firstOrNull;
  }

  /// Văn bản đang chọn ở chế độ chọn nhiều, kèm phiên bản LÚC CHỌN; `null` khi không ở chế độ đó.
  Map<String, int>? _picked;

  bool get picking => _picked != null;

  /// Văn bản đang chọn còn nguyên như lúc chọn. Người khác vừa sửa, giao, xoá hoặc thu hồi ⇒ rời khỏi lựa chọn: lệnh cả lô không được đè lên thay đổi
  /// người dùng chưa xem (đọc lại phiên bản mới thì máy chủ không còn thấy xung đột).
  List<UnitDoc> get pickedDocs => [
    for (final d in _snapshot?.live ?? const <UnitDoc>[])
      if (_picked?[d.id] == d.version) d,
  ];

  void startPicking([UnitDoc? d]) {
    _picked = {if (d != null) d.id: d.version};
    notifyListeners();
  }

  void stopPicking() {
    if (_picked == null) return;
    _picked = null;
    notifyListeners();
  }

  /// Chọn/bỏ chọn; `false` khi đã đủ [unitBatchMax] văn bản.
  bool togglePick(UnitDoc d) {
    final p = _picked;
    if (p == null) return false;
    if (p[d.id] == d.version) {
      p.remove(d.id);
    } else {
      if (pickedDocs.length >= unitBatchMax) return false;
      p[d.id] = d.version;
    }
    notifyListeners();
    return true;
  }

  /// Chọn các văn bản đầu danh sách đang hiện, tối đa [unitBatchMax].
  void pickAll(Iterable<UnitDoc> docs) {
    _picked = {for (final d in docs.take(unitBatchMax)) d.id: d.version};
    notifyListeners();
  }

  void _onRepo() {
    if (_disposed) return;
    // Trạng thái kết nối đổi: báo ngay cho chip; bản đệm đổi: nạp lại.
    if (repo.running && repo.revision != _loadedRevision) {
      unawaited(reload());
    } else {
      notifyListeners();
    }
  }

  /// Xong khi lượt nạp đang chạy (nếu có) đã xong - tác vụ nền đọc [snapshot] sau bước này.
  Future<void> settled() => _run ?? Future.value();

  /// Nạp lại từ bản đệm; gọi chồng ⇒ chạy thêm đúng một lượt sau lượt đang chạy.
  Future<void> reload() {
    if (_run case final r?) {
      _again = true;
      return r;
    }
    return _run = _reload();
  }

  Future<void> _reload() async {
    // Có thể xong ngay (bộ máy đã dừng) ⇒ nhường một nhịp để `reload` gán `_run` trước khi bỏ ở dưới.
    await null;
    try {
      do {
        _again = false;
        if (!repo.running) break;
        final rev = repo.revision;
        try {
          _snapshot = await UnitSnapshot.load(repo, account: profile.account, unitName: profile.unitName);
          _error = null;
          _loadedRevision = rev;
        } on StateError {
          // Bộ máy vừa dừng giữa chừng (thu hồi, rời đơn vị): giữ ảnh chụp cũ tới khi giao diện đổi chế độ.
          break;
        } on Object catch (e) {
          _error = e;
        }
        if (repo.revision != rev) _again = true;
      } while (_again && !_disposed);
    } finally {
      // Cùng nhịp với lần kiểm `_again` cuối: không khe nào để một lần gọi bị bỏ sót.
      _run = null;
    }
    if (!_disposed) notifyListeners();
  }

  void setFilter(UnitDocFilter f, {String? dept}) {
    _filter = f;
    _dept = dept;
    _unpick();
    notifyListeners();
  }

  void setQuery(String q) {
    if (q == _query) return;
    _query = q;
    _unpick();
    notifyListeners();
  }

  /// Danh sách đổi ⇒ bỏ chọn hết: không thao tác trên văn bản người dùng không còn nhìn thấy.
  void _unpick() {
    if (_picked != null) _picked = {};
  }

  void select(String? id) {
    if (id == _selected) return;
    _selected = id;
    notifyListeners();
  }

  /// Trang chi tiết văn bản đã đẩy lên Navigator (máy hẹp) - phải đóng khi thu hồi/rời đơn vị/tắt chế độ, nếu không dữ liệu đơn vị
  /// còn hiện trên trang cũ và nút gọi kho đã dừng (rà độc lập TT4 mốc D).
  final List<Route<void>> _pages = [];

  /// `route` là trang đơn vị riêng (máy hẹp), không phải khung chính của app.
  bool ownsPage(Route<Object?>? route) => route != null && _pages.contains(route);

  /// Ghi nhớ trang `route` vừa đẩy; tự quên khi trang đóng.
  void trackPage(Route<void> route) {
    _pages.add(route);
    unawaited(route.popped.then((_) => _pages.remove(route)));
  }

  /// Đóng mọi trang đơn vị còn mở (kể cả hộp thoại mở phía trên chúng). Gọi TRƯỚC [dispose].
  void closePages() {
    final active = [
      for (final r in _pages)
        if (r.isActive) r,
    ];
    _pages.clear();
    if (active.isEmpty) return;
    final first = active.first;
    final nav = first.navigator;
    if (nav == null) return;
    nav.popUntil((r) => r == first);
    nav.pop();
  }

  @override
  void dispose() {
    _disposed = true;
    repo.removeListener(_onRepo);
    super.dispose();
  }
}

/// Mở hộp thoại của chế độ Đơn vị: như `showDialog`, nhưng hộp tự đóng (trả null) khi bị thu hồi, rời đơn vị hoặc tắt chế độ - dữ liệu
/// đơn vị không được ở lại màn hình.
Future<T?> showUnitDialog<T>(BuildContext context, UnitWorkController c, {required WidgetBuilder builder}) {
  final nav = Navigator.of(context, rootNavigator: true);
  final route = DialogRoute<T>(
    context: context,
    builder: builder,
    barrierColor: DialogTheme.of(context).barrierColor ?? Colors.black54,
    themes: InheritedTheme.capture(from: context, to: nav.context),
  );
  c.trackPage(route);
  return nav.push(route);
}

/// Đưa [UnitWorkController] xuống cây widget.
class UnitWorkScope extends InheritedNotifier<UnitWorkController> {
  const UnitWorkScope({super.key, required UnitWorkController controller, required super.child})
    : super(notifier: controller);

  static UnitWorkController of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<UnitWorkScope>()!.notifier!;
}
