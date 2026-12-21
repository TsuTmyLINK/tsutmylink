import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../ui/theme/app_theme.dart';
import 'directory_page.dart';
import 'highlighted_text.dart';

/// Số kết quả tối đa của bảng lệnh.
const paletteLimit = 20;

/// Bảng lệnh `Ctrl+K`: gõ tới đâu ra tới đó (có/không dấu như nhau), ↑/↓ chọn, Enter mở, Esc đóng.
Future<void> showCommandPalette(BuildContext context) async {
  final scope = AppScope.of(context);
  final picked = await showDialog<SystemDto>(
    context: context,
    builder: (_) => CommandPalette(repository: scope.repository),
  );
  if (picked != null && context.mounted) await openSystem(context, picked);
}

class CommandPalette extends StatefulWidget {
  const CommandPalette({super.key, required this.repository});
  final DirectoryRepository repository;

  @override
  State<CommandPalette> createState() => _CommandPaletteState();
}

class _CommandPaletteState extends State<CommandPalette> {
  final _query = TextEditingController();
  List<SearchHit> _hits = const [];
  int _selected = 0;
  int _seq = 0;
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    unawaited(_search(''));
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  /// Kết quả cũ về muộn (gõ nhanh) bị bỏ qua theo số thứ tự yêu cầu.
  Future<void> _search(String q) async {
    final seq = ++_seq;
    try {
      final hits = await widget.repository.search(q, limit: paletteLimit);
      if (!mounted || seq != _seq) return;
      setState(() {
        _hits = hits;
        _selected = 0;
        _loaded = true;
      });
    } on Object {
      if (!mounted || seq != _seq) return;
      setState(() {
        _hits = const [];
        _loaded = true;
      });
    }
  }

  void _move(int delta) {
    if (_hits.isEmpty) return;
    setState(() => _selected = (_selected + delta) % _hits.length);
  }

  void _pick([int? i]) {
    final index = i ?? _selected;
    if (index < 0 || index >= _hits.length) return;
    Navigator.of(context).pop(_hits[index].system);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final size = MediaQuery.sizeOf(context);
    final narrow = size.width < 600;
    final content = CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.arrowDown): () => _move(1),
        const SingleActivator(LogicalKeyboardKey.arrowUp): () => _move(-1),
        const SingleActivator(LogicalKeyboardKey.enter): _pick,
        const SingleActivator(LogicalKeyboardKey.numpadEnter): _pick,
      },
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.all(TsSpace.s3),
            child: TextField(
              key: const ValueKey('palette-field'),
              controller: _query,
              autofocus: true,
              textInputAction: TextInputAction.go,
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search),
                hintText: l.paletteHint,
                // Không có nút đóng riêng trên máy tính: Esc; điện thoại có nút quay lại.
              ),
              onChanged: (v) => unawaited(_search(v)),
              onSubmitted: (_) => _pick(),
            ),
          ),
          Divider(height: 1, color: p.border),
          Flexible(
            child: !_loaded
                ? const Padding(padding: EdgeInsets.all(TsSpace.s6), child: CircularProgressIndicator())
                : _hits.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(TsSpace.s6),
                    child: Text(l.paletteNoResult, style: TextStyle(color: p.textSecondary)),
                  )
                : Semantics(
                    liveRegion: true,
                    label: l.paletteResultCount(_hits.length),
                    child: ListView.builder(
                      shrinkWrap: true,
                      padding: const EdgeInsets.symmetric(vertical: TsSpace.s1),
                      itemCount: _hits.length,
                      itemBuilder: (context, i) =>
                          _HitTile(hit: _hits[i], selected: i == _selected, onTap: () => _pick(i)),
                    ),
                  ),
          ),
          if (!narrow)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: p.border)),
              ),
              child: Text(
                l.paletteKeys,
                style: TextStyle(fontSize: TsFontSize.xs, color: p.textSecondary),
              ),
            ),
        ],
      ),
    );
    if (narrow) {
      return Dialog.fullscreen(
        child: SafeArea(
          child: Column(
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: BackButton(onPressed: () => Navigator.of(context).pop()),
              ),
              Expanded(child: content),
            ],
          ),
        ),
      );
    }
    return Dialog(
      alignment: Alignment.topCenter,
      insetPadding: EdgeInsets.only(top: size.height * 0.12, left: TsSpace.s6, right: TsSpace.s6),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: 640, maxHeight: size.height * 0.7),
        child: content,
      ),
    );
  }
}

class _HitTile extends StatelessWidget {
  const _HitTile({required this.hit, required this.selected, required this.onTap});
  final SearchHit hit;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final s = hit.system;
    return ListTile(
      selected: selected,
      selectedTileColor: p.bgHover,
      selectedColor: p.textPrimary,
      onTap: onTap,
      leading: Icon(s.pinned ? Icons.push_pin : Icons.language, color: s.pinned ? p.primary : p.textSecondary),
      title: HighlightedName(text: s.name, ranges: hit.nameHighlights, style: t.bodyLarge),
      subtitle: s.description.isEmpty
          ? null
          : HighlightedName(
              text: s.description,
              ranges: hit.descriptionHighlights,
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
      trailing: selected ? Icon(Icons.keyboard_return, size: 18, color: p.textSecondary) : null,
    );
  }
}

/// Bọc [HighlightedText] một dòng.
class HighlightedName extends StatelessWidget {
  const HighlightedName({super.key, required this.text, required this.ranges, this.style});
  final String text;
  final List<Highlight> ranges;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) => HighlightedText(text, ranges: ranges, style: style, maxLines: 1);
}
