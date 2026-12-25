import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../bridge/generated/api/error.dart';
import '../../services/device_sync.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import 'pair_dialogs.dart';

/// Thiết bị đã ghép đôi nghe thấy gần đây hơn chừng này thì coi là "đang ở gần".
const _nearbyFor = Duration(seconds: 15);

/// Chu kỳ rao máy này trong mạng nội bộ khi màn mở.
const _announceEvery = Duration(seconds: 3);

/// Màn "Đồng bộ thiết bị" (P7, `LOCAL_SYNC.md`): cổng đồng bộ + khám phá CHỈ chạy khi màn mở (L4) - rời màn, khoá app
/// hoặc 10 phút không ai nối ⇒ đóng. Đồng bộ do người dùng bấm trên một máy; máy kia (cũng đang mở màn) tự phục vụ.
class SyncPage extends StatefulWidget {
  const SyncPage({super.key, required this.sync});

  final DeviceSync sync;

  @override
  State<SyncPage> createState() => _SyncPageState();
}

class _SyncPageState extends State<SyncPage> {
  LinkHandle? _link;
  LinkListener? _listener;
  LinkDiscovery? _discovery;

  /// Nút huỷ của vòng phục vụ/khám phá - tạo khi cổng mở (đối tượng Rust: không tạo lúc dựng màn).
  LinkCancel? _stop;
  Timer? _announce;
  final _loops = <Future<void>>[];

  List<PairedDeviceDto> _devices = const [];
  final _nearby = <String, (DiscoveredPeerDto, DateTime)>{};

  /// Cổng đang mở.
  bool _open = false;
  bool _starting = true;
  Object? _startError;

  /// Vân tay máy đang đồng bộ (bên gọi) + nút huỷ.
  String? _syncing;
  LinkCancel? _syncCancel;
  String? _status;

  AppScope? _scope;
  bool _closed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final s = AppScope.of(context);
    if (!identical(s, _scope)) {
      _scope?.lock.removeListener(_onLock);
      _scope = s..lock.addListener(_onLock);
    }
  }

  // Khoá app ⇒ đóng cổng và rời màn (màn đồng bộ đòi mở khoá - LOCAL_SYNC.md mục 6).
  void _onLock() {
    if (_scope?.lock.locked ?? false) {
      unawaited(_shutdown());
      if (mounted) Navigator.of(context).maybePop();
    }
  }

  @override
  void dispose() {
    _scope?.lock.removeListener(_onLock);
    unawaited(_shutdown());
    super.dispose();
  }

  Future<void> _start() async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    setState(() {
      _starting = true;
      _startError = null;
    });
    if (widget.sync.asksFirewall && !scope.settings.linkNetworkExplained) {
      final ok = await showDialog<bool>(context: context, builder: (_) => const _NetworkExplainDialog());
      if (ok != true) {
        if (mounted) setState(() => _starting = false);
        return;
      }
      await scope.settings.setLinkNetworkExplained();
    }
    try {
      final link = _link ??= await widget.sync.open();
      await link.pruneStaleDevices();
      final devices = await link.devices();
      await widget.sync.setDiscoveryActive(true);
      _stop = LinkCancel();
      _closed = false;
      final listener = await link.listen();
      final discovery = await link.discovery();
      if (!mounted || _closed) {
        listener.dispose();
        discovery.dispose();
        return;
      }
      setState(() {
        _listener = listener;
        _discovery = discovery;
        _devices = devices;
        _open = true;
        _starting = false;
        _status = null;
      });
      _loops
        ..add(_serveLoop(listener))
        ..add(_discoverLoop(discovery));
      unawaited(discovery.announce(port: listener.port()).catchError((_) => 0));
      _announce = Timer.periodic(_announceEvery, (_) {
        if (_open) unawaited(discovery.announce(port: listener.port()).catchError((_) => 0));
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _starting = false;
        _startError = e;
        _status = describeError(l, e);
      });
    }
  }

  /// Kho đồng bộ không mở được bằng khoá hiện có (khoá mất/không khớp, `vault.json` hỏng) ⇒ cho xoá danh sách thiết bị
  /// đã ghép để ghép đôi lại (không thì màn kẹt mãi ở lỗi).
  bool get _storageKeyBroken {
    final e = _startError;
    return e is ApiError && (e.code == 'link.storage_key' || e.code == 'link.storage_key_required');
  }

  Future<void> _resetPairings() async {
    final l = AppLocalizations.of(context);
    final ok = await confirmDanger(
      context,
      title: l.syncResetPairingsTitle,
      body: l.syncResetPairingsBody,
      action: l.syncResetPairings,
    );
    if (!ok || !mounted) return;
    try {
      await widget.sync.resetPairings();
    } on Object catch (e) {
      if (mounted) setState(() => _status = describeError(l, e));
      return;
    }
    if (mounted) await _start();
  }

  /// Đóng cổng + khám phá TẤT ĐỊNH (không chờ bộ gom rác): huỷ vòng chờ, đợi chúng thoát rồi giải phóng đối tượng Rust.
  Future<void> _shutdown() async {
    if (_closed) return;
    _closed = true;
    _open = false;
    _announce?.cancel();
    _stop?.cancel();
    _syncCancel?.cancel();
    final loops = List.of(_loops);
    _loops.clear();
    await Future.wait(loops).timeout(const Duration(seconds: 5), onTimeout: () => const []);
    _listener?.dispose();
    _discovery?.dispose();
    _listener = null;
    _discovery = null;
    await widget.sync.setDiscoveryActive(false);
  }

  Future<void> _serveLoop(LinkListener listener) async {
    while (!_stop!.isCancelled()) {
      try {
        final rep = await listener.serveOne(cancel: _stop!);
        await _onSynced(rep);
      } on ApiError catch (e) {
        if (e.code == 'link.cancelled' || _stop!.isCancelled()) return;
        if (e.code == 'link.idle') {
          // 10 phút không ai nối ⇒ tsulink đã đóng cổng (L4).
          await _shutdown();
          if (mounted) setState(() => _status = AppLocalizations.of(context).syncIdleClosed);
          return;
        }
        if (mounted) setState(() => _status = describeError(AppLocalizations.of(context), e));
        // Máy lạ/hỏng nối liên tục không làm vòng quay hết CPU.
        await Future<void>.delayed(const Duration(milliseconds: 500));
      }
    }
  }

  Future<void> _discoverLoop(LinkDiscovery discovery) async {
    while (!_stop!.isCancelled()) {
      try {
        final p = await discovery.next(waitMs: 1000, cancel: _stop!);
        final now = DateTime.now();
        // Thiết bị lạ bị bỏ qua (L2): chỉ hiện máy đã ghép đôi.
        if (p != null && p.paired) _nearby[p.fingerprint] = (p, now);
        _nearby.removeWhere((_, v) => now.difference(v.$2) > _nearbyFor);
        if (mounted) setState(() {});
      } on ApiError catch (e) {
        if (e.code == 'link.cancelled' || _stop!.isCancelled()) return;
        await Future<void>.delayed(const Duration(seconds: 1));
      }
    }
  }

  Future<void> _reloadDevices() async {
    final link = _link;
    if (link == null) return;
    final d = await link.devices();
    if (mounted) setState(() => _devices = d);
  }

  Future<void> _onSynced(SyncReportDto rep) async {
    if (rep.rows > 0) {
      _scope?.documentChanges.bump();
      await _scope?.directoryReplaced();
    }
    await _reloadDevices();
    if (!mounted) return;
    final l = AppLocalizations.of(context);
    final name = rep.peerAlias.isEmpty ? shortFingerprint(rep.peer) : rep.peerAlias;
    setState(() => _status = rep.rows == 0 ? l.syncUpToDate(name) : l.syncDone(name, rep.rows));
  }

  Future<void> _syncWith(PairedDeviceDto d) async {
    final link = _link;
    final near = _nearby[d.fingerprint];
    if (link == null || near == null || _syncing != null) return;
    final cancel = _syncCancel = LinkCancel();
    setState(() {
      _syncing = d.fingerprint;
      _status = null;
    });
    try {
      final rep = await link.syncWith(peer: d.fingerprint, addr: near.$1.addr, cancel: cancel);
      await _onSynced(rep);
    } on ApiError catch (e) {
      if (mounted && e.code != 'link.cancelled') {
        setState(() => _status = describeError(AppLocalizations.of(context), e));
      }
    } finally {
      _syncCancel = null;
      if (mounted) setState(() => _syncing = null);
    }
  }

  Future<void> _remove(PairedDeviceDto d) async {
    final l = AppLocalizations.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AppDialog(
        title: Text(l.syncRemoveTitle(d.alias)),
        content: Text(l.syncRemoveBody),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l.actionCancel)),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l.syncRemove)),
        ],
      ),
    );
    if (ok != true || _link == null) return;
    try {
      await _link!.removeDevice(fingerprint: d.fingerprint);
      _nearby.remove(d.fingerprint);
      await _reloadDevices();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _paired(PairedDeviceDto? d) async {
    if (d == null || !mounted) return;
    await _reloadDevices();
    if (mounted) setState(() => _status = AppLocalizations.of(context).syncPaired(d.alias));
  }

  Future<void> _showQr() async {
    final link = _link;
    if (link == null) return;
    await _paired(
      await showDialog<PairedDeviceDto>(
        context: context,
        barrierDismissible: false,
        builder: (_) => HostPairDialog(link: link),
      ),
    );
  }

  Future<void> _scanQr() async {
    final link = _link;
    if (link == null) return;
    final scope = AppScope.of(context);
    if (!scope.settings.linkCameraExplained) {
      final ok = await showDialog<bool>(context: context, builder: (_) => const _CameraExplainDialog());
      if (ok != true) return;
      await scope.settings.setLinkCameraExplained();
    }
    if (!mounted) return;
    final uri = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const ScanQrPage()));
    if (uri == null || !mounted) return;
    await _paired(
      await showDialog<PairedDeviceDto>(
        context: context,
        barrierDismissible: false,
        builder: (_) => JoinQrDialog(link: link, uri: uri),
      ),
    );
  }

  Future<void> _joinSas() async {
    final link = _link;
    if (link == null) return;
    await _paired(
      await showDialog<PairedDeviceDto>(
        context: context,
        barrierDismissible: false,
        builder: (_) => JoinSasDialog(link: link),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final link = _link;
    return Scaffold(
      appBar: AppBar(title: PageTitle(l.syncTitle, style: Theme.of(context).appBarTheme.titleTextStyle, header: false)),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: ListTile(
                  leading: const Icon(Icons.wifi_lock_outlined),
                  title: Text(l.syncPrivacyTitle),
                  subtitle: Text(l.syncPrivacyBody),
                ),
              ),
              const SizedBox(height: 8),
              Card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ListTile(
                      leading: Icon(
                        _open ? Icons.sensors : Icons.sensors_off,
                        color: _open ? p.success : p.textSecondary,
                      ),
                      title: Text(_starting ? l.syncStarting : (_open ? l.syncOpenNow : l.syncClosedNow)),
                      subtitle: link == null
                          ? null
                          : Text(l.syncThisDevice(link.alias(), shortFingerprint(link.fingerprint()))),
                      trailing: !_open && !_starting
                          ? OutlinedButton(onPressed: _start, child: Text(l.syncReopen))
                          : null,
                    ),
                    if (_status != null)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                        child: Semantics(liveRegion: true, child: Text(_status!, style: t.bodyMedium)),
                      ),
                    if (_storageKeyBroken && !_starting)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton.icon(
                            onPressed: _resetPairings,
                            icon: const Icon(Icons.restart_alt),
                            label: Text(l.syncResetPairings),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (_startError == null && link != null) ...[
                const SizedBox(height: 16),
                Semantics(header: true, child: Text(l.syncPairNew, style: t.titleMedium)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: _open ? _showQr : null,
                      icon: const Icon(Icons.qr_code_2),
                      label: Text(l.syncShowQr),
                    ),
                    if (widget.sync.canScanQr)
                      OutlinedButton.icon(
                        onPressed: _open ? _scanQr : null,
                        icon: const Icon(Icons.qr_code_scanner),
                        label: Text(l.syncScanQr),
                      ),
                    OutlinedButton.icon(
                      onPressed: _open ? _joinSas : null,
                      icon: const Icon(Icons.pin_outlined),
                      label: Text(l.syncEnterAddress),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Semantics(header: true, child: Text(l.syncPairedDevices, style: t.titleMedium)),
                const SizedBox(height: 8),
                if (_devices.isEmpty)
                  Text(l.syncNoDevices, style: t.bodyMedium?.copyWith(color: p.textSecondary))
                else
                  Card(child: Column(children: [for (final d in _devices) _deviceTile(context, d)])),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _deviceTile(BuildContext context, PairedDeviceDto d) {
    final l = AppLocalizations.of(context);
    final near = _nearby.containsKey(d.fingerprint);
    final busy = _syncing == d.fingerprint;
    final last = d.lastSyncAt == d.pairedAt
        ? l.syncNeverSynced
        : l.syncLastSynced(
            DateFormat(
              'HH:mm dd/MM/yyyy',
              Localizations.localeOf(context).toLanguageTag(),
            ).format(DateTime.fromMillisecondsSinceEpoch(d.lastSyncAt.toInt() * 1000)),
          );
    return ListTile(
      leading: Icon(near ? Icons.devices : Icons.devices_other),
      title: Text(d.alias),
      subtitle: Text('${shortFingerprint(d.fingerprint)} · ${near ? l.syncNearby : l.syncNotNearby} · $last'),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (busy)
            TextButton(onPressed: () => _syncCancel?.cancel(), child: Text(l.actionCancel))
          else
            FilledButton(
              onPressed: near && _open && _syncing == null ? () => _syncWith(d) : null,
              child: Text(l.syncNow),
            ),
          IconButton(
            tooltip: l.syncRemove,
            icon: const Icon(Icons.link_off),
            onPressed: busy ? null : () => _remove(d),
          ),
        ],
      ),
    );
  }
}

/// Giải thích trước khi Windows hỏi tường lửa (lần đầu mở cổng).
class _NetworkExplainDialog extends StatelessWidget {
  const _NetworkExplainDialog();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      icon: const Icon(Icons.security),
      title: Text(l.syncFirewallTitle),
      content: Text(l.syncFirewallBody),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: Text(l.actionCancel)),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(l.actionContinue)),
      ],
    );
  }
}

/// Giải thích trước khi Android hỏi quyền camera.
class _CameraExplainDialog extends StatelessWidget {
  const _CameraExplainDialog();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      icon: const Icon(Icons.photo_camera_outlined),
      title: Text(l.syncCameraTitle),
      content: Text(l.syncCameraBody),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: Text(l.actionCancel)),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(l.actionContinue)),
      ],
    );
  }
}
