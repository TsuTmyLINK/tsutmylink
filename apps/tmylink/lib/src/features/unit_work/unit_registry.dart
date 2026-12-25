// Xuất sổ đăng ký văn bản ở chế độ Đơn vị (VB3, ADR-0025): đổi văn bản đang có trong máy sang dòng của sổ.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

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
  receiver: [snap.deptName(d.leadDept), snap.personName(d.leadPerson)].where((s) => s.isNotEmpty).join(', '),
  remark: d.registryNote ?? '',
);

/// Xuất sổ từ [docs]; [picked]: đúng các văn bản đã chọn, không hỏi khoảng ngày.
void exportUnitRegistry(
  BuildContext context,
  UnitWorkController c,
  UnitSnapshot snap,
  List<UnitDoc> docs, {
  bool picked = false,
}) {
  List<RegistryRow> rows({required bool incoming}) => [
    for (final d in docs)
      if (d.incoming == incoming) unitRegistryRow(snap, d),
  ];
  unawaited(
    exportRegistryBook(
      context,
      rows: {DocDirection.incoming: rows(incoming: true), DocDirection.outgoing: rows(incoming: false)},
      unitName: snap.unitName,
      picked: picked,
      show: (b) => showUnitDialog(context, c, builder: b),
    ),
  );
}
