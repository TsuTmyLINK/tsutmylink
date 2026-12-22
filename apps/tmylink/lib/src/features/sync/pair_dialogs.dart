import 'dart:async';

import 'package:camera/camera.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../bridge/generated/api/error.dart';
import '../../services/device_sync.dart';
import '../../ui/widgets/feedback.dart';

/// Mã QR ghép đôi hết hạn sau chừng này (tsulink: 120 giây).
const qrLifetime = Duration(seconds: 120);

/// Chờ máy kia nối để so mã số tối đa (giây).
const _sasWaitSecs = 300;

/// Bên HIỆN mã QR (mặc định) hoặc chờ so mã số. Trả thiết bị vừa ghép đôi, `null` khi huỷ.
class HostPairDialog extends StatefulWidget {
  const HostPairDialog({super.key, required this.link});

  final LinkHandle link;

  @override
  State<HostPairDialog> createState() => _HostPairDialogState();
}

class _HostPairDialogState extends State<HostPairDialog> {
  LinkPairingHost? _host;
  LinkCancel _cancel = LinkCancel();
  String? _uri;
  QrMatrix? _qr;
  LinkSas? _sas;
  bool _sasMode = false;
  String? _error;
  int _left = qrLifetime.inSeconds;
  Timer? _tick;
  Future<void>? _waiting;
  bool _done = false;

  @override
  void initState() {
    super.initState();
    unawaited(_init());
  }

  Future<void> _init() async {
    try {
      final host = await widget.link.pairingHost();
      if (!mounted) {
        host.dispose();
        return;
      }
      _host = host;
      await _newQr();
    } on Object catch (e) {
      _fail(e);
    }
  }

  void _fail(Object e) {
    if (!mounted) return;
    if (e is ApiError && e.code == 'link.cancelled') return;
    setState(() => _error = describeError(AppLocalizations.of(context), e));
  }

  /// Huỷ lượt chờ đang chạy và đợi nó thoát (cổng ghép đôi chỉ phục vụ một lượt chờ mỗi lúc).
  Future<void> _stopWaiting() async {
    _tick?.cancel();
    _cancel.cancel();
    await _waiting;
    _cancel = LinkCancel();
  }

  Future<void> _newQr() async {
    final host = _host;
    if (host == null) return;
    await _stopWaiting();
    try {
      final uri = await host.qrUri();
      if (!mounted) return;
      setState(() {
        _uri = uri;
        _qr = qrEncode(text: uri);
        _sasMode = false;
        _sas = null;
        _error = null;
        _left = qrLifetime.inSeconds;
      });
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted && _left > 0) setState(() => _left--);
      });
      final cancel = _cancel;
      _waiting = host
          .acceptQr(cancel: cancel)
          .then(
            _finish,
            onError: (Object e) {
              if (e is ApiError && e.code == 'link.expired' && mounted) {
                setState(() => _left = 0);
              } else {
                _fail(e);
              }
            },
          );
    } on Object catch (e) {
      _fail(e);
    }
  }

  Future<void> _toSas() async {
    final host = _host;
    if (host == null) return;
    await _stopWaiting();
    if (!mounted) return;
    setState(() {
      _sasMode = true;
      _error = null;
    });
    final cancel = _cancel;
    _waiting = host.acceptSas(waitSecs: _sasWaitSecs, cancel: cancel).then((sas) {
      if (mounted) setState(() => _sas = sas);
    }, onError: _fail);
  }

  void _finish(PairedDeviceDto d) {
    if (_done || !mounted) return;
    _done = true;
    Navigator.of(context).pop(d);
  }

  @override
  void dispose() {
    _tick?.cancel();
    _cancel.cancel();
    final host = _host;
    // Đóng cổng ghép đôi khi lượt chờ đã thoát (không để bộ gom rác quyết - L4).
    unawaited((_waiting ?? Future<void>.value()).whenComplete(() => host?.dispose()));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final host = _host;
    final addresses = host?.addresses() ?? const <String>[];
    final Widget body;
    if (_sas != null) {
      body = SasConfirm(sas: _sas!, onDone: _finish, onError: _fail);
    } else if (_sasMode) {
      body = Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(l.syncSasHostHelp),
          const SizedBox(height: 12),
          for (final a in addresses) SelectableText(a, style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 12),
          const LinearProgressIndicator(),
        ],
      );
    } else if (_qr == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(l.syncQrHelp),
          const SizedBox(height: 12),
          Semantics(
            label: l.syncQrSemantics,
            child: Opacity(
              opacity: _left > 0 ? 1 : 0.2,
              child: QrView(matrix: _qr!, size: 240),
            ),
          ),
          const SizedBox(height: 8),
          if (_left > 0)
            Text(l.syncQrExpiresIn(_left))
          else
            OutlinedButton(onPressed: _newQr, child: Text(l.syncQrRenew)),
          if (addresses.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(l.syncAddressHint(addresses.join(', ')), textAlign: TextAlign.center),
          ],
        ],
      );
    }
    return AlertDialog(
      title: Text(_sasMode ? l.syncSasTitle : l.syncShowQr),
      content: SizedBox(
        width: 360,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              body,
              if (_error != null) ...[
                const SizedBox(height: 12),
                Semantics(
                  liveRegion: true,
                  child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
              ],
            ],
          ),
        ),
      ),
      actions: [
        if (!_sasMode && _uri != null) TextButton(onPressed: _toSas, child: Text(l.syncUseSas)),
        if (_sasMode && _sas == null) TextButton(onPressed: _newQr, child: Text(l.syncUseQr)),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
      ],
    );
  }
}

/// Hai người so 6 chữ số trên hai màn rồi cùng bấm "Khớp".
class SasConfirm extends StatefulWidget {
  const SasConfirm({super.key, required this.sas, required this.onDone, required this.onError});

  final LinkSas sas;
  final void Function(PairedDeviceDto) onDone;
  final void Function(Object) onError;

  @override
  State<SasConfirm> createState() => _SasConfirmState();
}

class _SasConfirmState extends State<SasConfirm> {
  bool _busy = false;

  Future<void> _answer(bool confirmed) async {
    setState(() => _busy = true);
    try {
      final d = await widget.sas.finish(confirmed: confirmed);
      widget.onDone(d);
    } on Object catch (e) {
      widget.onError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final code = widget.sas.code();
    final spaced = code.length == 6 ? '${code.substring(0, 3)} ${code.substring(3)}' : code;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(l.syncSasCompare(widget.sas.peerAlias())),
        const SizedBox(height: 12),
        Semantics(
          label: l.syncSasCodeSemantics(code.split('').join(' ')),
          child: ExcludeSemantics(
            child: Text(spaced, style: Theme.of(context).textTheme.displaySmall?.copyWith(letterSpacing: 4)),
          ),
        ),
        const SizedBox(height: 4),
        Text(shortFingerprint(widget.sas.peerFingerprint()), style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 16),
        if (_busy)
          const LinearProgressIndicator()
        else
          Wrap(
            spacing: 8,
            children: [
              OutlinedButton(onPressed: () => _answer(false), child: Text(l.syncSasMismatch)),
              FilledButton(onPressed: () => _answer(true), child: Text(l.syncSasMatch)),
            ],
          ),
      ],
    );
  }
}

/// Bên QUÉT: ghép đôi bằng nội dung mã QR vừa quét.
class JoinQrDialog extends StatefulWidget {
  const JoinQrDialog({super.key, required this.link, required this.uri});

  final LinkHandle link;
  final String uri;

  @override
  State<JoinQrDialog> createState() => _JoinQrDialogState();
}

class _JoinQrDialogState extends State<JoinQrDialog> {
  final _cancel = LinkCancel();
  String? _error;

  @override
  void initState() {
    super.initState();
    widget.link
        .joinQr(uri: widget.uri, cancel: _cancel)
        .then(
          (d) {
            if (mounted) Navigator.of(context).pop(d);
          },
          onError: (Object e) {
            if (!mounted || (e is ApiError && e.code == 'link.cancelled')) return;
            setState(() => _error = describeError(AppLocalizations.of(context), e));
          },
        );
  }

  @override
  void dispose() {
    _cancel.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AlertDialog(
      title: Text(l.syncPairing),
      content: _error == null ? const LinearProgressIndicator() : Text(_error!),
      actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel))],
    );
  }
}

/// Bên NHẬP địa chỉ cổng ghép đôi của máy kia rồi so mã số (máy không có camera).
class JoinSasDialog extends StatefulWidget {
  const JoinSasDialog({super.key, required this.link});

  final LinkHandle link;

  @override
  State<JoinSasDialog> createState() => _JoinSasDialogState();
}

class _JoinSasDialogState extends State<JoinSasDialog> {
  final _addr = TextEditingController();
  LinkCancel _cancel = LinkCancel();
  LinkSas? _sas;
  bool _busy = false;
  String? _error;
  bool _done = false;

  static final _addrPattern = RegExp(r'^[0-9a-fA-F:.\[\]%]+:\d{1,5}$');

  Future<void> _connect() async {
    final l = AppLocalizations.of(context);
    final addr = _addr.text.trim();
    if (!_addrPattern.hasMatch(addr)) {
      setState(() => _error = l.syncErrAddress);
      return;
    }
    _cancel = LinkCancel();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final sas = await widget.link.joinSas(addr: addr, cancel: _cancel);
      if (mounted) setState(() => _sas = sas);
    } on Object catch (e) {
      _fail(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _fail(Object e) {
    if (!mounted || (e is ApiError && e.code == 'link.cancelled')) return;
    setState(() {
      _sas = null;
      _error = describeError(AppLocalizations.of(context), e);
    });
  }

  void _finish(PairedDeviceDto d) {
    if (_done || !mounted) return;
    _done = true;
    Navigator.of(context).pop(d);
  }

  @override
  void dispose() {
    _cancel.cancel();
    _addr.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AlertDialog(
      title: Text(l.syncSasTitle),
      content: SizedBox(
        width: 360,
        child: _sas != null
            ? SasConfirm(sas: _sas!, onDone: _finish, onError: _fail)
            : Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(l.syncSasJoinHelp),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _addr,
                    enabled: !_busy,
                    autofocus: true,
                    keyboardType: TextInputType.url,
                    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9a-fA-F:.\[\]%]'))],
                    decoration: InputDecoration(labelText: l.syncAddressLabel, hintText: '192.168.1.20:41234'),
                    onSubmitted: (_) => _connect(),
                  ),
                  if (_busy) ...[const SizedBox(height: 12), const LinearProgressIndicator()],
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Semantics(
                      liveRegion: true,
                      child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                    ),
                  ],
                ],
              ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        if (_sas == null) FilledButton(onPressed: _busy ? null : _connect, child: Text(l.syncConnect)),
      ],
    );
  }
}

/// Quét mã QR ghép đôi bằng camera sau (Android). Chỉ đọc kênh độ sáng của khung hình trong bộ nhớ, giải mã bằng
/// Rust; không ghi âm, không lưu ảnh. Trả nội dung `tsulink:...`.
/// Giải mã một khung ảnh xám ⇒ nội dung QR được nhận, `null` khi không thấy.
typedef QrLumaScanner = Future<String?> Function({
  required int width,
  required int height,
  required int rowStride,
  required List<int> luma,
});

/// Màn camera quét QR, trả nội dung đầu tiên [scan] nhận. Mặc định: mã ghép đôi TsuLink; chế độ Đơn vị truyền
/// `unitQrScanLuma` + chữ riêng.
class ScanQrPage extends StatefulWidget {
  const ScanQrPage({super.key, this.scan = qrScanLuma, this.title, this.help});

  final QrLumaScanner scan;
  final String? title;
  final String? help;

  @override
  State<ScanQrPage> createState() => _ScanQrPageState();
}

class _ScanQrPageState extends State<ScanQrPage> {
  CameraController? _camera;
  bool _busy = false;
  bool _found = false;
  DateTime _last = DateTime.fromMillisecondsSinceEpoch(0);
  String? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_init());
  }

  Future<void> _init() async {
    final l = AppLocalizations.of(context);
    try {
      final cams = await availableCameras();
      if (cams.isEmpty) throw CameraException('none', null);
      final back = cams.firstWhere((c) => c.lensDirection == CameraLensDirection.back, orElse: () => cams.first);
      final c = CameraController(
        back,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.yuv420,
      );
      await c.initialize();
      if (!mounted) {
        await c.dispose();
        return;
      }
      setState(() => _camera = c);
      await c.startImageStream(_onFrame);
    } on CameraException catch (e) {
      if (mounted) {
        setState(
          () => _error = e.code.contains('Denied') || e.code.contains('denied') ? l.syncCameraDenied : l.syncCameraNone,
        );
      }
    }
  }

  Future<void> _onFrame(CameraImage img) async {
    final now = DateTime.now();
    if (_busy || _found || now.difference(_last) < const Duration(milliseconds: 250) || img.planes.isEmpty) return;
    _busy = true;
    _last = now;
    try {
      final y = img.planes.first;
      final uri = await widget.scan(width: img.width, height: img.height, rowStride: y.bytesPerRow, luma: y.bytes);
      if (uri != null && !_found && mounted) {
        _found = true;
        await _camera?.stopImageStream();
        if (mounted) Navigator.of(context).pop(uri);
      }
    } on Object {
      // Khung hỏng/không giải mã được ⇒ thử khung sau.
    } finally {
      _busy = false;
    }
  }

  @override
  void dispose() {
    unawaited(_camera?.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final c = _camera;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title ?? l.syncScanQr)),
      body: _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_error!, textAlign: TextAlign.center),
              ),
            )
          : c == null || !c.value.isInitialized
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Expanded(child: Center(child: CameraPreview(c))),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(widget.help ?? l.syncScanHelp, textAlign: TextAlign.center),
                ),
              ],
            ),
    );
  }
}

/// Vẽ ma trận QR: ô tối trên nền trắng + viền trắng 4 ô (luôn tối-trên-sáng kể cả giao diện tối, để camera đọc được).
class QrView extends StatelessWidget {
  const QrView({super.key, required this.matrix, required this.size});

  final QrMatrix matrix;
  final double size;

  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: size,
    child: CustomPaint(painter: _QrPainter(matrix)),
  );
}

class _QrPainter extends CustomPainter {
  _QrPainter(this.m);

  final QrMatrix m;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFFFFFFF));
    final n = m.size;
    if (n == 0) return;
    final cell = size.shortestSide / (n + 8);
    final dark = Paint()
      ..color = const Color(0xFF000000)
      ..isAntiAlias = false;
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (m.modules[y * n + x] == 1) {
          canvas.drawRect(Rect.fromLTWH((x + 4) * cell, (y + 4) * cell, cell + 0.5, cell + 0.5), dark);
        }
      }
    }
  }

  @override
  bool shouldRepaint(_QrPainter old) => old.m != m;
}
