// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/paging.dart';
import '../theme/app_theme.dart';

/// Ô trong dải phân trang số: số trang hoặc dấu `…`.
sealed class PageCell {
  const PageCell();
}

final class PageNumber extends PageCell {
  const PageNumber(this.page);
  final int page;
  @override
  bool operator ==(Object other) => other is PageNumber && other.page == page;
  @override
  int get hashCode => page.hashCode;
  @override
  String toString() => '$page';
}

final class PageGap extends PageCell {
  const PageGap();
  @override
  bool operator ==(Object other) => other is PageGap;
  @override
  int get hashCode => 0;
  @override
  String toString() => '…'; // l10n-ok
}

/// Tối đa 7 ô: `1 … 5 6 7 … 13` (`DATA_TABLE.md` mục 6).
List<PageCell> pageCells(int current, int total) {
  if (total <= 7) return [for (var i = 1; i <= total; i++) PageNumber(i)];
  if (current <= 4) return [for (var i = 1; i <= 5; i++) PageNumber(i), const PageGap(), PageNumber(total)];
  if (current >= total - 3) {
    return [const PageNumber(1), const PageGap(), for (var i = total - 4; i <= total; i++) PageNumber(i)];
  }
  return [
    const PageNumber(1),
    const PageGap(),
    PageNumber(current - 1),
    PageNumber(current),
    PageNumber(current + 1),
    const PageGap(),
    PageNumber(total),
  ];
}

/// Chân vùng bản ghi theo `DATA_TABLE.md` mục 3: TRÁI bộ chọn số bản ghi - GIỮA dòng tóm tắt - PHẢI phân trang.
/// Dưới 640 px xếp hai hàng (bộ chọn vẫn bên trái, phân trang thu về Trước/Sau).
class RecordFooter extends StatelessWidget {
  const RecordFooter({
    super.key,
    required this.page,
    required this.pageSize,
    required this.total,
    required this.totalPages,
    required this.onPageSize,
    required this.onPage,
    this.unfilteredTotal,
    this.busy = false,
    this.empty = false,
  });

  final int page;
  final int pageSize;
  final int total;
  final int totalPages;

  /// Tổng khi bỏ lọc - khác [total] ⇒ ghi "(lọc từ N)".
  final int? unfilteredTotal;

  /// Đang tải/lỗi ⇒ bộ chọn `Disabled` (vẫn hiện - mục 4, 9).
  final bool busy;

  /// Rỗng vì chưa có gì ⇒ bộ chọn `Disabled`, không hiện tóm tắt.
  final bool empty;
  final ValueChanged<int> onPageSize;
  final ValueChanged<int> onPage;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final fmt = NumberFormat.decimalPattern(Localizations.localeOf(context).toLanguageTag());
    final first = total == 0 ? 0 : ((page - 1) * pageSize + 1).clamp(1, total);
    final last = (page * pageSize).clamp(0, total);
    final filtered = unfilteredTotal != null && unfilteredTotal != total;
    final String summary;
    if (total == 0 || first > total) {
      summary = '';
    } else if (totalPages <= 1) {
      summary = filtered
          ? l.tableCountFiltered(fmt.format(total), fmt.format(unfilteredTotal))
          : l.tableCount(fmt.format(total));
    } else {
      final (a, b, t) = (fmt.format(first), fmt.format(last), fmt.format(total));
      summary = filtered ? l.tableRangeFiltered(a, b, t, fmt.format(unfilteredTotal)) : l.tableRange(a, b, t);
    }
    final announce = summary.isEmpty ? '' : l.tableAnnounce(fmt.format(first), fmt.format(last), fmt.format(total));
    final summaryText = Semantics(
      liveRegion: true,
      label: announce,
      child: ExcludeSemantics(
        child: Text(
          summary,
          key: const ValueKey('table-summary'),
          style: TextStyle(fontSize: TsFontSize.sm, color: p.textMuted),
          overflow: TextOverflow.ellipsis,
        ),
      ),
    );
    final selector = _PageSizeSelect(value: pageSize, enabled: !busy && !empty, onChanged: onPageSize);
    final canPrev = !busy && page > 1;
    final canNext = !busy && page < totalPages;
    return LayoutBuilder(
      builder: (context, c) {
        final narrow = c.maxWidth < 640;
        final Widget content;
        if (narrow) {
          content = Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: 48,
                child: Row(
                  children: [
                    selector,
                    const SizedBox(width: TsSpace.s3),
                    Expanded(
                      child: Align(alignment: Alignment.centerRight, child: summaryText),
                    ),
                  ],
                ),
              ),
              Semantics(
                container: true,
                label: l.tablePagination,
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        key: const ValueKey('page-prev'),
                        onPressed: canPrev ? () => onPage(page - 1) : null,
                        icon: const Icon(Icons.chevron_left),
                        label: Text(l.tablePrev),
                      ),
                    ),
                    const SizedBox(width: TsSpace.s2),
                    Expanded(
                      child: OutlinedButton(
                        key: const ValueKey('page-next'),
                        onPressed: canNext ? () => onPage(page + 1) : null,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [Text(l.tableNext), const Icon(Icons.chevron_right)],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: TsSpace.s2),
            ],
          );
        } else {
          content = SizedBox(
            height: 48,
            child: Row(
              children: [
                selector,
                const SizedBox(width: TsSpace.s4),
                Expanded(child: Center(child: summaryText)),
                const SizedBox(width: TsSpace.s4),
                _Pager(page: page, totalPages: totalPages, enabled: !busy, onPage: onPage),
              ],
            ),
          );
        }
        return DecoratedBox(
          decoration: BoxDecoration(
            color: p.bgSubtle,
            border: Border(top: BorderSide(color: p.border)),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4),
            child: content,
          ),
        );
      },
    );
  }
}

class _PageSizeSelect extends StatelessWidget {
  const _PageSizeSelect({required this.value, required this.enabled, required this.onChanged});
  final int value;
  final bool enabled;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Semantics(
          label: l.tablePageSizeLabel,
          child: Container(
            height: 32,
            padding: const EdgeInsets.symmetric(horizontal: TsSpace.s2),
            decoration: BoxDecoration(
              color: p.bgSurface,
              borderRadius: BorderRadius.circular(TsRadius.md),
              border: Border.all(color: p.border),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<int>(
                key: const ValueKey('page-size'),
                value: value,
                isDense: true,
                focusColor: Colors.transparent,
                onChanged: enabled ? (v) => v == null ? null : onChanged(v) : null,
                items: [
                  for (final s in pageSizes)
                    DropdownMenuItem(
                      value: s,
                      child: Text('$s', style: const TextStyle(fontSize: TsFontSize.sm)),
                    ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(width: TsSpace.s2),
        ExcludeSemantics(
          child: Text(
            l.tablePerPage,
            style: TextStyle(fontSize: TsFontSize.sm, color: p.textMuted),
          ),
        ),
      ],
    );
  }
}

class _Pager extends StatelessWidget {
  const _Pager({required this.page, required this.totalPages, required this.enabled, required this.onPage});
  final int page;
  final int totalPages;
  final bool enabled;
  final ValueChanged<int> onPage;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    Widget cell({required Widget child, VoidCallback? onTap, bool current = false, String? label, Key? key}) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: Semantics(
        button: onTap != null,
        selected: current,
        label: label,
        child: Material(
          color: current ? p.primary : Colors.transparent,
          borderRadius: BorderRadius.circular(TsRadius.md),
          child: InkWell(
            key: key,
            borderRadius: BorderRadius.circular(TsRadius.md),
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 32, minHeight: 32, maxHeight: 32),
              child: Center(
                widthFactor: 1,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: DefaultTextStyle.merge(
                    style: TextStyle(
                      fontSize: TsFontSize.sm,
                      color: current ? p.onPrimary : (onTap == null ? p.textMuted : p.textPrimary),
                      fontWeight: current ? FontWeight.w600 : FontWeight.w400,
                    ),
                    child: IconTheme.merge(
                      data: IconThemeData(color: onTap == null ? p.textMuted : p.textPrimary, size: 18),
                      child: child,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );

    return Semantics(
      container: true,
      label: l.tablePagination,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          cell(
            key: const ValueKey('page-prev'),
            label: l.tablePrev,
            onTap: enabled && page > 1 ? () => onPage(page - 1) : null,
            child: const ExcludeSemantics(child: Icon(Icons.chevron_left)),
          ),
          for (final c in pageCells(page, totalPages))
            switch (c) {
              PageNumber(:final page) => cell(
                key: ValueKey('page-$page'),
                current: page == this.page,
                label: l.tablePage(page),
                onTap: enabled && page != this.page ? () => onPage(page) : null,
                child: ExcludeSemantics(child: Text('$page')),
              ),
              PageGap() => cell(child: Text('$c')),
            },
          cell(
            key: const ValueKey('page-next'),
            label: l.tableNext,
            onTap: enabled && page < totalPages ? () => onPage(page + 1) : null,
            child: const ExcludeSemantics(child: Icon(Icons.chevron_right)),
          ),
          if (totalPages > 20) ...[
            const SizedBox(width: TsSpace.s2),
            _GoToPage(totalPages: totalPages, enabled: enabled, onPage: onPage),
          ],
        ],
      ),
    );
  }
}

/// Ô `Tới trang` khi quá 20 trang (`DATA_TABLE.md` mục 6).
class _GoToPage extends StatefulWidget {
  const _GoToPage({required this.totalPages, required this.enabled, required this.onPage});
  final int totalPages;
  final bool enabled;
  final ValueChanged<int> onPage;

  @override
  State<_GoToPage> createState() => _GoToPageState();
}

class _GoToPageState extends State<_GoToPage> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return SizedBox(
      width: 64,
      height: 32,
      child: TextField(
        key: const ValueKey('page-goto'),
        controller: _c,
        enabled: widget.enabled,
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: TsFontSize.sm),
        decoration: InputDecoration(
          isDense: true,
          hintText: l.tableGoToPage,
          contentPadding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
        ),
        onSubmitted: (v) {
          final n = int.tryParse(v);
          if (n != null) widget.onPage(n.clamp(1, widget.totalPages));
          _c.clear();
        },
      ),
    );
  }
}
