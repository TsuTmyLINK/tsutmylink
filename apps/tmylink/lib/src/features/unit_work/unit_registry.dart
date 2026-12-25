// Xuất sổ đăng ký văn bản ở chế độ Đơn vị (VB3, ADR-0025): đổi văn bản đang có trong máy sang dòng của sổ.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../registry/registry_export.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

RegistryRow unitRegistryRow(UnitSnapshot snap, UnitDoc d) => RegistryRow(
  number: d.number,
  issuedOn: d.issuedOn,
  receivedOn: d.receivedOn,
  party: d.issuer,
  summary: d.summary,
  receiver: [snap.deptNameEver(d.leadDept), snap.personName(d.leadPerson)].where((s) => s.isNotEmpty).join(', '),
  remark: d.registryNote ?? '',
);

/// Xuất sổ từ mọi văn bản đang thấy, hoặc đúng các văn bản có mã trong [picked] (không hỏi khoảng ngày).
///
/// Dữ liệu và quyền đọc lại từ ảnh chụp hiện tại mỗi khi có thay đổi. Văn bản chưa có trên máy chủ không vào sổ: máy chủ còn có thể từ chối nó.
void exportUnitRegistry(BuildContext context, UnitWorkController c, {Set<String> picked = const {}}) {
  RegistryData? read() {
    final snap = c.snapshot;
    if (!c.repo.running || snap == null || !UnitPermissions.canExportRegistry(snap.me)) return null;
    final docs = snap.live.where((d) => picked.isEmpty || picked.contains(d.id)).toList();
    List<RegistryRow> rows({required bool incoming}) => [
      for (final d in docs)
        if (d.incoming == incoming && !d.item.localOnly) unitRegistryRow(snap, d),
    ];
    int unsent({required bool incoming}) => docs.where((d) => d.incoming == incoming && d.item.localOnly).length;
    return (
      rows: {DocDirection.incoming: rows(incoming: true), DocDirection.outgoing: rows(incoming: false)},
      unitName: snap.unitName,
      unsent: {DocDirection.incoming: unsent(incoming: true), DocDirection.outgoing: unsent(incoming: false)},
    );
  }

  unawaited(
    exportRegistryBook(
      context,
      read: read,
      changes: c,
      today: vietnamWallClock(AppScope.of(context).platform.now()),
      picked: picked.isNotEmpty,
      show: (b) => showUnitDialog(context, c, builder: b),
    ),
  );
}
