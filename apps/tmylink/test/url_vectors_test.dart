// Bộ kiểm liên kết danh bạ của app phải khớp bộ kiểm của lõi và trang quản trị (ADR-0019 mục 2.4 điểm 6): liên kết lõi
// cho là mở được thì app mở được, liên kết lõi từ chối thì app cũng từ chối.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/services/link_policy.dart';

void main() {
  final vectors = (jsonDecode(File('../../crates/tmylink-url/tests/vectors.json').readAsStringSync()) as List)
      .cast<Map<String, dynamic>>();

  test('khớp test vector của lõi', () {
    expect(vectors.length, greaterThan(50));
    final lech = [
      for (final v in vectors)
        if ((allowedDirectoryLink(v['url'] as String) != null) != (v['ket'] != 'cu-phap')) '${v['url']} (${v['ket']})',
    ];
    expect(lech, isEmpty);
  });
}
