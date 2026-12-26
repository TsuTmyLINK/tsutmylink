import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../services/settings_store.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import '../../ui/widgets/record_footer.dart';
import '../registry/registry_export.dart';
import 'document_attachments.dart' show AttachmentMark;
import 'document_form.dart';
import 'document_labels.dart';
import 'import_documents.dart';
import 'quick_actions.dart';

/// Mã bảng cho ghi nhớ cỡ trang + cột (`DATA_TABLE.md` mục 5).
const documentsTableId = 'documents';

/// Thao tác nhập/xuất tệp.
enum _Transfer { import, xlsx, csv, registry, tracking }

/// Lọc nhanh theo hạn.
enum DueFilter { none, overdue, soon, noDue }

/// Lựa chọn đầu trang Sổ văn bản: văn bản đến, đi, hoặc bảng đôn đốc (mọi hướng, việc còn mở - ADR-0015, Phase GV2).
enum DocMode { incoming, outgoing, followUp }

/// Cột của bảng văn bản.
enum DocColumn {
  number(DocSort.number, 150),
  issuedOn(DocSort.issuedOn, 130),
  receivedOn(null, 120),
  issuer(null, 160),
  summary(null, 0),
  assignee(null, 140),
  department(null, 140),
  leader(null, 150),
  dueOn(DocSort.dueOn, 140),
  status(null, 120),
  priority(null, 100);

  const DocColumn(this.sort, this.width);

  /// Cột sắp được (bấm đầu cột).
  final DocSort? sort;

  /// Bề rộng cố định; 0 = giãn (trích yếu).
  final double width;

  /// Không ẩn được (bảng không còn ý nghĩa nếu thiếu).
  bool get required => this == summary;

  static const defaultHidden = {receivedOn, department, leader, priority};

  /// Cột luôn hiện ở bảng đôn đốc (lọc theo chúng).
  static const followUpShown = {leader, department, assignee};

  /// Cột ẩn ở bảng đôn đốc: mẫu bảng theo dõi không có, và bảng không đủ chỗ ngang khi thêm 3 cột người/đơn vị.
  static const followUpHidden = {issuedOn, receivedOn, issuer, priority};
}

String columnLabel(AppLocalizations l, DocColumn c, DocDirection d) => switch (c) {
  DocColumn.number => l.docsColNumber,
  DocColumn.issuedOn => l.docsColIssuedOn,
  DocColumn.receivedOn => l.docsColReceivedOn,
  DocColumn.issuer => d == DocDirection.incoming ? l.docsColIssuer : l.docsColRecipient,
  DocColumn.summary => l.docsColSummary,
  DocColumn.assignee => l.docsColAssignee,
  DocColumn.department => l.docsColDepartment,
  DocColumn.leader => l.docsColLeader,
  DocColumn.dueOn => l.docsColDueOn,
  DocColumn.status => l.docsColStatus,
  DocColumn.priority => l.docsColUrgency,
};

/// Màn Sổ văn bản: đến/đi, tìm, lọc trạng thái/hạn, sắp, phân trang chuẩn, chọn cột, thêm/sửa/xoá.
class DocumentsPage extends StatefulWidget {
  const DocumentsPage({super.key});

  @override
  State<DocumentsPage> createState() => _DocumentsPageState();
}

class _DocumentsPageState extends State<DocumentsPage> {
  DocDirection _direction = DocDirection.incoming;
  bool _followUp = false;
  String? _leader;
  String? _department;
  String? _assignee;
  Map<DocValueColumn, List<String>> _choices = const {};
  final _search = TextEditingController();
  Timer? _debounce;
  final Set<DocStatus> _statuses = {};
  DueFilter _due = DueFilter.none;
  DocSort _sort = DocSort.dueOn;
  bool _descending = false;
  int _page = 1;

  /// Số tệp đính kèm theo văn bản của trang đang hiện - biểu tượng kẹp giấy.
  Map<String, int> _files = const {};
  int? _pageSize;
  Set<DocColumn>? _hidden;

  DocumentPage? _data;
  Object? _error;
  bool _loading = false;
  int _request = 0;
  DirectoryChanges? _changes;

  SettingsStore get _settings => AppScope.of(context).settings;

  bool get _filtered =>
      _search.text.trim().isNotEmpty ||
      _statuses.isNotEmpty ||
      _due != DueFilter.none ||
      (_followUp && (_leader != null || _department != null || _assignee != null));

  DocMode get _mode => _followUp
      ? DocMode.followUp
      : _direction == DocDirection.incoming
      ? DocMode.incoming
      : DocMode.outgoing;

  void _setMode(DocMode m) => _refilter(() {
    _followUp = m == DocMode.followUp;
    if (m == DocMode.incoming) _direction = DocDirection.incoming;
    if (m == DocMode.outgoing) _direction = DocDirection.outgoing;
    if (_followUp) unawaited(_loadChoices());
  });

  /// Giá trị cho ô lọc lãnh đạo / phòng / chuyên viên (lỗi ⇒ ô lọc rỗng, bảng vẫn dùng được).
  Future<void> _loadChoices() async {
    final docs = AppScope.of(context).documents;
    final out = <DocValueColumn, List<String>>{};
    for (final c in DocValueColumn.values) {
      try {
        out[c] = await docs.values(c);
      } on Object {
        out[c] = const [];
      }
    }
    if (mounted) setState(() => _choices = out);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = AppScope.of(context);
    _pageSize ??= scope.settings.pageSize(documentsTableId);
    // Chưa từng chọn cột ⇒ bộ mặc định gọn; đã chọn ⇒ đúng lựa chọn (bỏ tên lạ, không ẩn cột bắt buộc).
    _hidden ??= scope.settings.hasHiddenColumns(documentsTableId)
        ? {
            for (final name in scope.settings.hiddenColumns(documentsTableId))
              ...DocColumn.values.where((c) => c.name == name && !c.required),
          }
        : {...DocColumn.defaultHidden};
    if (!identical(scope.documentChanges, _changes)) {
      _changes?.removeListener(_load);
      _changes = scope.documentChanges..addListener(_load);
      _load();
    }
  }

  @override
  void dispose() {
    _changes?.removeListener(_load);
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  /// Truy vấn đúng bộ lọc đang hiện (dùng cho bảng và xuất tệp). [tracking]: xuất bảng theo dõi - KHÔNG áp mặc định "chỉ việc
  /// còn mở" của bảng đôn đốc (bảng theo dõi phải có cả việc đã xong trong kỳ; lõi lọc theo kỳ), chỉ giữ tình trạng người
  /// dùng tự chọn.
  DocumentQuery _currentQuery({bool tracking = false}) {
    final today = AppScope.of(context).platform.now();
    final todayCivil = civilDate(today);
    return DocumentQuery(
      text: _search.text.trim().isEmpty ? null : _search.text.trim(),
      direction: _followUp ? null : _direction,
      // Bảng đôn đốc: mặc định chỉ việc còn mở.
      statuses: _statuses.isEmpty && _followUp && !tracking
          ? const [DocStatus.new_, DocStatus.inProgress]
          : (_statuses.toList()..sort((a, b) => a.index.compareTo(b.index))),
      leader: _followUp ? _leader : null,
      department: _followUp ? _department : null,
      assignee: _followUp ? _assignee : null,
      noDue: _due == DueFilter.noDue,
      overdueOn: _due == DueFilter.overdue ? todayCivil : null,
      dueFrom: _due == DueFilter.soon ? todayCivil : null,
      dueTo: _due == DueFilter.soon ? civilDate(DateTime(today.year, today.month, today.day + dueSoonDays - 1)) : null,
      // "Sắp tới hạn" chỉ tính văn bản còn mở.
      sort: _sort,
      descending: _descending,
      page: _page,
      pageSize: _pageSize!,
    ).withOpenStatusesFor(_due);
  }

  Future<void> _load() async {
    if (!mounted) return;
    final scope = AppScope.of(context);
    final id = ++_request;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await scope.documents.query(_currentQuery());
      var files = const <String, int>{};
      try {
        files = await scope.documents.attachmentCounts([for (final d in r.items) d.id]);
      } on Object {
        // Không đếm được tệp thì bảng vẫn hiện, chỉ thiếu kẹp giấy.
      }
      if (!mounted || id != _request) return;
      setState(() {
        _data = r;
        _files = files;
        _loading = false;
      });
    } on Object catch (e) {
      if (!mounted || id != _request) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  /// Bộ lọc/từ khoá đổi ⇒ về trang 1, giữ cỡ trang (`DATA_TABLE.md` mục 4).
  void _refilter(VoidCallback change) {
    setState(change);
    _page = 1;
    _load();
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 250), () => _refilter(() {}));
  }

  void _clearFilters() => _refilter(() {
    _search.clear();
    _statuses.clear();
    _due = DueFilter.none;
    _leader = null;
    _department = null;
    _assignee = null;
  });

  void _setPageSize(int size) {
    final old = _pageSize!;
    setState(() {
      _page = pageKeepingFirstRow(page: _page, oldSize: old, newSize: size);
      _pageSize = size;
    });
    unawaited(_settings.setPageSize(documentsTableId, size));
    _load();
  }

  void _setPage(int page) {
    setState(() => _page = page);
    _load();
  }

  void _sortBy(DocSort s) {
    setState(() {
      if (_sort == s) {
        _descending = !_descending;
      } else {
        _sort = s;
        _descending = s == DocSort.issuedOn;
      }
    });
    _load();
  }

  void _toggleColumn(DocColumn c) {
    setState(() {
      final h = _hidden!;
      if (!h.remove(c)) h.add(c);
    });
    unawaited(_settings.setHiddenColumns(documentsTableId, {for (final c in _hidden!) c.name}));
  }

  Future<void> _add() async {
    final saved = await showDocumentForm(context, direction: _direction);
    if (saved != null && mounted) showDocumentSaved(context, saved);
  }

  Future<void> _edit(DocumentDto d) async {
    final saved = await showDocumentForm(context, existing: d);
    if (saved != null && mounted) showDocumentSaved(context, saved);
  }

  Future<void> _import() async {
    final n = await importDocuments(context, direction: _direction);
    if (n != null && mounted) showInfo(context, AppLocalizations.of(context).importDone(n));
  }

  Future<void> _onTransfer(_Transfer a) => switch (a) {
    _Transfer.import => _import(),
    _Transfer.csv => exportDocuments(context, query: _currentQuery(), kind: TableKind.csv),
    _Transfer.xlsx => exportDocuments(context, query: _currentQuery(), kind: TableKind.xlsx),
    _Transfer.registry => _exportRegistry(),
    _Transfer.tracking => exportTracking(context, query: _currentQuery(tracking: true)),
  };

  Future<void> _exportRegistry() async {
    final docs = AppScope.of(context).documents;
    try {
      final incoming = await docs.registrySource(DocDirection.incoming);
      final outgoing = await docs.registrySource(DocDirection.outgoing);
      if (!mounted) return;
      await exportRegistryBook(
        context,
        read: () => (
          rows: {DocDirection.incoming: incoming.entries, DocDirection.outgoing: outgoing.entries},
          unitName: incoming.unitName,
          unsent: const {},
        ),
        today: AppScope.of(context).platform.now(),
        direction: _direction,
      );
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _delete(DocumentDto d) async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final body = l.docsDeleteBody(d.number.isEmpty ? l.docsNoNumber : d.number);
    var files = 0;
    try {
      files = (await scope.documents.attachments(d.id)).length;
    } on Object {
      // Không đọc được danh sách tệp ⇒ vẫn hỏi xoá như cũ.
    }
    if (!mounted) return;
    final ok = await confirmDanger(
      context,
      title: l.docsDeleteTitle,
      body: files == 0 ? body : '$body ${l.docsDeleteAttachments(files)}',
    );
    if (!ok) return;
    try {
      await scope.documents.delete(d.id);
      scope.documentChanges.bump();
      if (mounted) showInfo(context, l.docsDeleted);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final narrow = textWidth(context) < Breakpoints.compact;
    final pad = narrow ? TsSpace.s4 : TsSpace.s6;
    return Padding(
      padding: EdgeInsets.fromLTRB(pad, TsSpace.s4, pad, TsSpace.s4),
      child: HeaderList(
        body: _records(context, l),
        header: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(child: PageTitle(l.docsTitle)),
                PopupMenuButton<_Transfer>(
                  key: const ValueKey('doc-transfer'),
                  // Màn rộng đã có chữ trên nút: chuỗi rỗng tắt tooltip để trình đọc màn hình không đọc hai lần.
                  tooltip: narrow ? l.docsMoreActions : '',
                  borderRadius: BorderRadius.circular(TsRadius.control),
                  // Màn rộng: nút có chữ để người dùng thấy đường nhập tệp; màn hẹp chỉ đủ chỗ cho biểu tượng.
                  icon: narrow ? const Icon(Icons.import_export) : null,
                  onSelected: _onTransfer,
                  itemBuilder: (_) => [
                    PopupMenuItem(
                      key: const ValueKey('doc-import'),
                      value: _Transfer.import,
                      child: ListTile(leading: const Icon(Icons.upload_file_outlined), title: Text(l.docsImport)),
                    ),
                    const PopupMenuDivider(),
                    PopupMenuItem(
                      key: const ValueKey('doc-export-xlsx'),
                      value: _Transfer.xlsx,
                      child: ListTile(leading: const Icon(Icons.table_view_outlined), title: Text(l.docsExportXlsx)),
                    ),
                    PopupMenuItem(
                      key: const ValueKey('doc-export-csv'),
                      value: _Transfer.csv,
                      child: ListTile(leading: const Icon(Icons.text_snippet_outlined), title: Text(l.docsExportCsv)),
                    ),
                    PopupMenuItem(
                      key: const ValueKey('doc-export-registry'),
                      value: _Transfer.registry,
                      child: ListTile(leading: const Icon(Icons.menu_book_outlined), title: Text(l.registryTitle)),
                    ),
                    if (_followUp)
                      PopupMenuItem(
                        key: const ValueKey('doc-export-tracking'),
                        value: _Transfer.tracking,
                        child: ListTile(
                          leading: const Icon(Icons.assignment_outlined),
                          title: Text(l.docsExportTracking),
                        ),
                      ),
                  ],
                  child: narrow ? null : _TransferLabel(l.docsMoreActions),
                ),
                const SizedBox(width: TsSpace.s2),
                narrow
                    ? IconButton.filled(
                        key: const ValueKey('doc-add'),
                        tooltip: l.docsAdd,
                        onPressed: _add,
                        icon: const Icon(Icons.add),
                      )
                    : FilledButton.icon(
                        key: const ValueKey('doc-add'),
                        onPressed: _add,
                        icon: const Icon(Icons.add),
                        label: Text(l.docsAdd),
                      ),
              ],
            ),
            const SizedBox(height: TsSpace.s3),
            SegmentedButton<DocMode>(
              key: const ValueKey('doc-tabs'),
              showSelectedIcon: false,
              segments: [
                ButtonSegment(
                  value: DocMode.incoming,
                  icon: narrow ? null : const Icon(Icons.move_to_inbox_outlined),
                  label: SegmentLabel(l.docsTabIncoming),
                ),
                ButtonSegment(
                  value: DocMode.outgoing,
                  icon: narrow ? null : const Icon(Icons.outbox_outlined),
                  label: SegmentLabel(l.docsTabOutgoing),
                ),
                ButtonSegment(
                  value: DocMode.followUp,
                  // Màn hẹp: bỏ biểu tượng để ba nhãn không xuống dòng.
                  icon: narrow ? null : const Icon(Icons.notification_important_outlined),
                  label: SegmentLabel(l.docsTabFollowUp, key: const ValueKey('doc-tab-follow-up')),
                ),
              ],
              selected: {_mode},
              onSelectionChanged: (v) => _setMode(v.first),
            ),
            const SizedBox(height: TsSpace.s3),
            _toolbar(context, l),
            const SizedBox(height: TsSpace.s3),
          ],
        ),
      ),
    );
  }

  Widget _toolbar(BuildContext context, AppLocalizations l) {
    final search = TextField(
      key: const ValueKey('doc-search'),
      controller: _search,
      onChanged: _onSearch,
      decoration: InputDecoration(
        isDense: true,
        prefixIcon: const Icon(Icons.search),
        hintText: l.docsSearchHint,
        suffixIcon: _search.text.isEmpty
            ? null
            : IconButton(
                tooltip: l.docsClearFilters,
                icon: const Icon(Icons.clear),
                onPressed: () => _refilter(_search.clear),
              ),
      ),
    );
    final chips = _followUp
        ? _followUpChips(l)
        : <Widget>[
            for (final s in DocStatus.values)
              FilterChip(
                key: ValueKey('filter-${s.name}'),
                label: Text(statusLabel(l, s)),
                selected: _statuses.contains(s),
                onSelected: (on) => _refilter(() => on ? _statuses.add(s) : _statuses.remove(s)),
              ),
            FilterChip(
              key: const ValueKey('filter-overdue'),
              avatar: const Icon(Icons.error_outline, size: 18),
              label: Text(l.docsFilterOverdue),
              selected: _due == DueFilter.overdue,
              onSelected: (on) => _refilter(() => _due = on ? DueFilter.overdue : DueFilter.none),
            ),
            FilterChip(
              key: const ValueKey('filter-soon'),
              avatar: const Icon(Icons.schedule, size: 18),
              label: Text(l.docsFilterDueSoon),
              selected: _due == DueFilter.soon,
              onSelected: (on) => _refilter(() => _due = on ? DueFilter.soon : DueFilter.none),
            ),
            if (_filtered)
              TextButton.icon(
                key: const ValueKey('filter-clear'),
                onPressed: _clearFilters,
                icon: const Icon(Icons.filter_alt_off_outlined),
                label: Text(l.docsClearFilters),
              ),
          ];
    final columns = PopupMenuButton<DocColumn>(
      key: const ValueKey('doc-columns'),
      tooltip: l.docsColumns,
      icon: const Icon(Icons.view_column_outlined),
      onSelected: _toggleColumn,
      itemBuilder: (_) => [
        for (final c in DocColumn.values)
          CheckedPopupMenuItem(
            value: c,
            enabled: !c.required,
            checked: !_hidden!.contains(c),
            child: Text(columnLabel(l, c, _direction)),
          ),
      ],
    );
    final people = _followUp ? _peopleFilters(l) : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: search),
            const SizedBox(width: TsSpace.s2),
            columns,
          ],
        ),
        if (people != null) ...[const SizedBox(height: TsSpace.s2), people],
        const SizedBox(height: TsSpace.s2),
        // Điện thoại: một hàng cuộn ngang - nhường chỗ cho vùng bản ghi.
        if (MediaQuery.sizeOf(context).width < 600)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final c in chips)
                  Padding(
                    padding: const EdgeInsets.only(right: TsSpace.s2),
                    child: c,
                  ),
              ],
            ),
          )
        else
          Wrap(
            spacing: TsSpace.s2,
            runSpacing: TsSpace.s2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: chips,
          ),
      ],
    );
  }

  /// Nhóm của bảng đôn đốc (chọn một): còn mở / quá hạn / đến hạn ≤ N ngày / chưa có hạn / đang xử lý.
  List<Widget> _followUpChips(AppLocalizations l) {
    final inProgress = _statuses.length == 1 && _statuses.contains(DocStatus.inProgress);
    final all = _due == DueFilter.none && _statuses.isEmpty;
    Widget chip(String key, IconData? icon, String label, bool selected, VoidCallback pick) => ChoiceChip(
      key: ValueKey('group-$key'),
      avatar: icon == null ? null : Icon(icon, size: 18),
      label: Text(label),
      selected: selected,
      onSelected: (_) => _refilter(pick),
    );
    void only(DueFilter due, {DocStatus? status}) {
      _due = due;
      _statuses
        ..clear()
        ..addAll([?status]);
    }

    return [
      chip('open', null, l.docsFilterOpenAll, all, () => only(DueFilter.none)),
      chip(
        'overdue',
        Icons.error_outline,
        l.docsFilterOverdue,
        _due == DueFilter.overdue,
        () => only(DueFilter.overdue),
      ),
      chip(
        'soon',
        Icons.schedule,
        l.docsFilterDueWithin(dueSoonDays),
        _due == DueFilter.soon,
        () => only(DueFilter.soon),
      ),
      chip(
        'no-due',
        Icons.event_busy_outlined,
        l.docsFilterNoDue,
        _due == DueFilter.noDue,
        () => only(DueFilter.noDue),
      ),
      chip(
        'in-progress',
        Icons.autorenew,
        l.docsFilterInProgress,
        inProgress && _due == DueFilter.none,
        () => only(DueFilter.none, status: DocStatus.inProgress),
      ),
    ];
  }

  /// Ô lọc lãnh đạo chỉ đạo / phòng chủ trì / chuyên viên (khớp đúng giá trị đã nhập).
  Widget _peopleFilters(AppLocalizations l) {
    Widget pick(DocValueColumn c, String label, String? value, void Function(String?) set) {
      final items = _choices[c] ?? const <String>[];
      return SizedBox(
        width: 220,
        child: DropdownButtonFormField<String?>(
          key: ValueKey('filter-${c.name}'),
          initialValue: items.contains(value) ? value : null,
          isExpanded: true,
          decoration: InputDecoration(isDense: true, labelText: label),
          items: [
            DropdownMenuItem<String?>(child: Text(l.docsFilterAnyone)),
            for (final v in items)
              DropdownMenuItem<String?>(
                value: v,
                child: Text(v, overflow: TextOverflow.ellipsis),
              ),
          ],
          onChanged: (v) => _refilter(() => set(v)),
        ),
      );
    }

    return Wrap(
      spacing: TsSpace.s2,
      runSpacing: TsSpace.s2,
      children: [
        pick(DocValueColumn.leader, l.docsColLeader, _leader, (v) => _leader = v),
        pick(DocValueColumn.department, l.docsFilterDepartment, _department, (v) => _department = v),
        pick(DocValueColumn.assignee, l.docsFilterAssignee, _assignee, (v) => _assignee = v),
      ],
    );
  }

  Widget _records(BuildContext context, AppLocalizations l) {
    final p = context.palette;
    final data = _data;
    final today = AppScope.of(context).platform.now();
    final Widget body;
    var footerEmpty = false;
    if (_error != null) {
      body = EmptyState(
        icon: Icons.error_outline,
        title: l.docsLoadError,
        body: errorCodeLabel(_error!),
        action: OutlinedButton(onPressed: _load, child: Text(l.actionRetry)),
      );
    } else if (data == null) {
      body = _Skeleton(rows: _pageSize!);
    } else if (data.items.isEmpty && data.total == 0 && !_filtered) {
      footerEmpty = true;
      body = EmptyState(
        icon: Icons.description_outlined,
        title: l.docsEmptyTitle,
        body: l.docsEmptyBody,
        action: FilledButton.icon(onPressed: _add, icon: const Icon(Icons.add), label: Text(l.docsAdd)),
      );
    } else if (data.items.isEmpty) {
      body = EmptyState(
        icon: Icons.filter_alt_off_outlined,
        title: l.docsNoMatch,
        action: OutlinedButton(onPressed: _clearFilters, child: Text(l.docsClearFilters)),
      );
    } else {
      final visible = [
        for (final c in DocColumn.values)
          if (_followUp
              ? DocColumn.followUpShown.contains(c) || (!_hidden!.contains(c) && !DocColumn.followUpHidden.contains(c))
              : !_hidden!.contains(c))
            c,
      ];
      final list = LayoutBuilder(
        builder: (context, c) => c.maxWidth >= 900
            ? _Table(
                docs: data.items,
                files: _files,
                columns: visible,
                direction: _direction,
                sort: _sort,
                descending: _descending,
                today: today,
                onSort: _sortBy,
                onEdit: _edit,
                onDelete: _delete,
              )
            : _Cards(docs: data.items, files: _files, today: today, onEdit: _edit, onDelete: _delete),
      );
      // Đang tải lại: giữ dữ liệu cũ mờ 0.5 + vòng quay (DATA_TABLE.md mục 9) - bảng không co giãn.
      body = Stack(
        children: [
          Positioned.fill(
            child: Opacity(opacity: _loading ? 0.5 : 1, child: list),
          ),
          if (_loading) const Center(child: CircularProgressIndicator()),
        ],
      );
    }
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.bgSurface,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(TsRadius.lg),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(TsRadius.lg),
        child: Column(
          children: [
            Expanded(
              child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 240), child: body),
            ),
            RecordFooter(
              page: data?.page ?? _page,
              pageSize: _pageSize!,
              total: data?.total ?? 0,
              totalPages: data?.totalPages ?? 1,
              unfilteredTotal: data?.unfilteredTotal,
              busy: _loading || _error != null || data == null,
              empty: footerEmpty,
              onPageSize: _setPageSize,
              onPage: _setPage,
            ),
          ],
        ),
      ),
    );
  }

  String errorCodeLabel(Object e) => describeError(AppLocalizations.of(context), e);
}

extension on DocumentQuery {
  /// "Sắp tới hạn" chỉ tính văn bản còn mở (mới/đang xử lý) - trừ khi người dùng đã chọn trạng thái.
  DocumentQuery withOpenStatusesFor(DueFilter due) =>
      (due != DueFilter.soon && due != DueFilter.noDue) || statuses.isNotEmpty
      ? this
      : DocumentQuery(
          text: text,
          direction: direction,
          statuses: const [DocStatus.new_, DocStatus.inProgress],
          assignee: assignee,
          leader: leader,
          department: department,
          noDue: noDue,
          dueFrom: dueFrom,
          dueTo: dueTo,
          overdueOn: overdueOn,
          sort: sort,
          descending: descending,
          page: page,
          pageSize: pageSize,
        );
}

class _Skeleton extends StatelessWidget {
  const _Skeleton({required this.rows});
  final int rows;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    // Khung xương đúng số dòng theo mốc đang chọn (DATA_TABLE.md mục 9).
    return ListView.builder(
      physics: const NeverScrollableScrollPhysics(),
      itemCount: rows,
      itemBuilder: (_, _) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s3),
        child: Container(
          height: 20,
          decoration: BoxDecoration(color: p.bgSubtle, borderRadius: BorderRadius.circular(TsRadius.sm)),
        ),
      ),
    );
  }
}

class _RowMenu extends StatelessWidget {
  const _RowMenu({required this.doc, required this.onEdit, required this.onDelete});
  final DocumentDto doc;
  final ValueChanged<DocumentDto> onEdit;
  final ValueChanged<DocumentDto> onDelete;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    Widget item(IconData icon, String text) =>
        ListTile(leading: Icon(icon), title: Text(text), contentPadding: EdgeInsets.zero);
    // `null` = sửa, `QuickAction` = thao tác nhanh (PLAN GV2), `false` = xoá.
    return PopupMenuButton<Object>(
      key: ValueKey('doc-menu-${doc.id}'),
      tooltip: l.docsRowActions(doc.number.isEmpty ? l.docsNoNumber : doc.number),
      icon: const Icon(Icons.more_vert),
      onSelected: (v) => switch (v) {
        final QuickAction a => unawaited(runQuickAction(context, doc, a)),
        false => onDelete(doc),
        _ => onEdit(doc),
      },
      itemBuilder: (_) => [
        PopupMenuItem(value: true, child: item(Icons.edit_outlined, l.docsEdit)),
        const PopupMenuDivider(),
        PopupMenuItem(
          key: const ValueKey('quick-menu-status'),
          value: QuickAction.status,
          child: item(Icons.flag_outlined, l.quickStatus),
        ),
        PopupMenuItem(
          key: const ValueKey('quick-menu-output'),
          value: QuickAction.output,
          child: item(Icons.task_outlined, l.quickOutput),
        ),
        PopupMenuItem(
          key: const ValueKey('quick-menu-extend'),
          value: QuickAction.extend,
          child: item(Icons.event_repeat_outlined, l.quickExtend),
        ),
        const PopupMenuDivider(),
        PopupMenuItem(
          value: false,
          child: ListTile(
            leading: Icon(Icons.delete_outline, color: context.palette.danger),
            title: Text(l.actionDelete),
            contentPadding: EdgeInsets.zero,
          ),
        ),
      ],
    );
  }
}

class _Table extends StatelessWidget {
  const _Table({
    required this.docs,
    required this.files,
    required this.columns,
    required this.direction,
    required this.sort,
    required this.descending,
    required this.today,
    required this.onSort,
    required this.onEdit,
    required this.onDelete,
  });
  final List<DocumentDto> docs;
  final Map<String, int> files;
  final List<DocColumn> columns;
  final DocDirection direction;
  final DocSort sort;
  final bool descending;
  final DateTime today;
  final ValueChanged<DocSort> onSort;
  final ValueChanged<DocumentDto> onEdit;
  final ValueChanged<DocumentDto> onDelete;

  Widget _sized(DocColumn c, Widget child) =>
      c.width == 0 ? Expanded(child: child) : SizedBox(width: c.width, child: child);

  Widget _cell(BuildContext context, DocColumn c, DocumentDto d) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    const small = TextStyle(fontSize: TsFontSize.sm);
    Text text(String v, {int lines = 1, TextStyle style = small}) =>
        Text(v, maxLines: lines, overflow: TextOverflow.ellipsis, style: style);
    return switch (c) {
      DocColumn.number => text(
        d.number.isEmpty ? l.docsNoNumber : d.number,
        style: small.copyWith(fontWeight: FontWeight.w600, color: d.number.isEmpty ? p.textMuted : null),
      ),
      DocColumn.issuedOn => text(displayDate(d.issuedOn)),
      DocColumn.receivedOn => text(displayDate(d.receivedOn)),
      DocColumn.issuer => text(d.issuer, lines: 2),
      DocColumn.summary => Row(
        children: [
          Expanded(child: text(d.summary, lines: 2)),
          if (files[d.id] case final n?) AttachmentMark(count: n),
        ],
      ),
      DocColumn.assignee => text(d.assignee),
      DocColumn.department => text(d.department),
      DocColumn.leader => text(d.leader),
      DocColumn.dueOn => DueCell(doc: d, today: today),
      DocColumn.status => Align(alignment: Alignment.centerLeft, child: DocStatusChip(d.status)),
      DocColumn.priority => text(
        urgencyLabel(l, d.priority),
        // Độ khẩn (ADR-0016): Khẩn màu cảnh báo, Hoả tốc màu lỗi + đậm hơn.
        style: switch (d.priority) {
          2 => small.copyWith(color: p.danger, fontWeight: FontWeight.w700),
          1 => small.copyWith(color: p.warning, fontWeight: FontWeight.w600),
          _ => small,
        },
      ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final header = Container(
      height: 44,
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4),
      decoration: BoxDecoration(
        color: p.bgSubtle,
        border: Border(bottom: BorderSide(color: p.border)),
      ),
      child: Row(
        children: [
          for (final c in columns)
            _sized(
              c,
              Padding(
                padding: const EdgeInsets.only(right: TsSpace.s3),
                child: _HeaderCell(
                  label: columnLabel(l, c, direction),
                  sort: c.sort,
                  active: c.sort != null && c.sort == sort,
                  descending: descending,
                  onSort: onSort,
                ),
              ),
            ),
          const SizedBox(width: 40),
        ],
      ),
    );
    return Column(
      children: [
        header,
        Expanded(
          child: ListView.separated(
            itemCount: docs.length,
            separatorBuilder: (_, _) => Divider(height: 1, color: p.border),
            itemBuilder: (context, i) {
              final d = docs[i];
              return InkWell(
                key: ValueKey('doc-row-${d.id}'),
                onTap: () => onEdit(d),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 52),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
                    child: Row(
                      children: [
                        for (final c in columns)
                          _sized(
                            c,
                            Padding(
                              padding: const EdgeInsets.only(right: TsSpace.s3),
                              child: _cell(context, c, d),
                            ),
                          ),
                        SizedBox(
                          width: 40,
                          child: _RowMenu(doc: d, onEdit: onEdit, onDelete: onDelete),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _HeaderCell extends StatelessWidget {
  const _HeaderCell({
    required this.label,
    required this.sort,
    required this.active,
    required this.descending,
    required this.onSort,
  });
  final String label;
  final DocSort? sort;
  final bool active;
  final bool descending;
  final ValueChanged<DocSort> onSort;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final text = Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(fontSize: TsFontSize.sm, fontWeight: FontWeight.w600, color: p.textSecondary),
    );
    final s = sort;
    if (s == null) return Align(alignment: Alignment.centerLeft, child: text);
    return Semantics(
      button: true,
      label: AppLocalizations.of(context).docsSortBy(label),
      excludeSemantics: true,
      child: InkWell(
        key: ValueKey('sort-${s.name}'),
        onTap: () => onSort(s),
        child: Row(
          children: [
            Flexible(child: text),
            const SizedBox(width: 4),
            Icon(
              active ? (descending ? Icons.arrow_downward : Icons.arrow_upward) : Icons.unfold_more,
              size: 16,
              color: active ? p.primary : p.textMuted,
            ),
          ],
        ),
      ),
    );
  }
}

class _Cards extends StatelessWidget {
  const _Cards({
    required this.docs,
    required this.files,
    required this.today,
    required this.onEdit,
    required this.onDelete,
  });
  final List<DocumentDto> docs;
  final Map<String, int> files;
  final DateTime today;
  final ValueChanged<DocumentDto> onEdit;
  final ValueChanged<DocumentDto> onDelete;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    return ListView.separated(
      itemCount: docs.length,
      separatorBuilder: (_, _) => Divider(height: 1, color: p.border),
      itemBuilder: (context, i) {
        final d = docs[i];
        final due = dueLabel(l, d, today);
        final meta = [
          if (d.issuer.isNotEmpty) d.issuer,
          if (d.dueOn != null) '${l.docsColDueOn}: ${displayDate(d.dueOn)}',
        ].join(' · ');
        return InkWell(
          key: ValueKey('doc-row-${d.id}'),
          onTap: () => onEdit(d),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(TsSpace.s4, TsSpace.s3, TsSpace.s1, TsSpace.s3),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: TsSpace.s2,
                        runSpacing: TsSpace.s1,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            d.number.isEmpty ? l.docsNoNumber : d.number,
                            style: t.labelLarge?.copyWith(color: d.number.isEmpty ? p.textMuted : null),
                          ),
                          DocStatusChip(d.status),
                          if (due != null)
                            StatusChip(
                              label: due,
                              color: dueState(d, today) == DueState.overdue ? p.danger : p.warning,
                              icon: dueState(d, today) == DueState.overdue ? Icons.error_outline : Icons.schedule,
                            ),
                        ],
                      ),
                      const SizedBox(height: TsSpace.s1),
                      Row(
                        children: [
                          Expanded(
                            child: Text(d.summary, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodyMedium),
                          ),
                          if (files[d.id] case final n?) AttachmentMark(count: n),
                        ],
                      ),
                      if (meta.isNotEmpty) ...[
                        const SizedBox(height: TsSpace.s1),
                        Text(
                          meta,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodySmall?.copyWith(color: p.textSecondary),
                        ),
                      ],
                    ],
                  ),
                ),
                _RowMenu(doc: d, onEdit: onEdit, onDelete: onDelete),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Mặt nút "Nhập / Xuất tệp" theo kiểu nút phụ; bấm và focus do `PopupMenuButton` bọc ngoài lo.
class _TransferLabel extends StatelessWidget {
  const _TransferLabel(this.label);

  final String label;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    // `InkWell` bọc ngoài vẽ hiệu ứng dưới nền đặc của nút nên phải tự vẽ viền focus (WCAG 2.4.7).
    final focused = Focus.of(context).hasPrimaryFocus;
    return Semantics(
      button: true,
      child: Container(
        constraints: const BoxConstraints(minHeight: 48),
        padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4),
        decoration: BoxDecoration(
          color: p.bgSurface,
          border: Border.all(color: focused ? p.focusRing : p.borderControl),
          borderRadius: BorderRadius.circular(TsRadius.control),
        ),
        foregroundDecoration: focused
            ? BoxDecoration(
                border: Border.all(color: p.focusRing, width: 2),
                borderRadius: BorderRadius.circular(TsRadius.control),
              )
            : null,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.import_export, size: 18),
            const SizedBox(width: TsSpace.s2),
            Text(label, style: Theme.of(context).textTheme.labelLarge),
          ],
        ),
      ),
    );
  }
}
