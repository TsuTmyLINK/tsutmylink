// Cổng chuỗi (PLAN P4, ADR-0021): chỉ một tệp vi, đủ placeholder, và KHÔNG có chuỗi giao diện viết cứng trong lib/src.
// Ngoại lệ có chủ đích: thêm chú thích `// l10n-ok` cuối dòng (vd. tên riêng, ký hiệu không dịch).
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _arb(String lang) =>
    jsonDecode(File('lib/l10n/app_$lang.arb').readAsStringSync()) as Map<String, dynamic>;

Set<String> _keys(Map<String, dynamic> m) => m.keys.where((k) => !k.startsWith('@')).toSet();

Set<String> _placeholders(String text) => RegExp(r'\{(\w+)[,}]').allMatches(text).map((m) => m.group(1)!).toSet();

// Chuỗi chữ truyền thẳng vào Text(...) hoặc tham số hiển thị.
final _literal = RegExp(
  r'''(?:\bText\(\s*|\b(?:label|tooltip|hintText|labelText|helperText|errorText|semanticLabel|title|message|semanticsLabel)\s*:\s*)(?:const\s+)?(?:Text\(\s*)?(['"])((?:(?!\1).)*)\1''',
);

/// Có chữ cái sau khi bỏ phần nội suy (`$x`, `${...}`) ⇒ là chuỗi giao diện cần dịch.
bool isHardCoded(String line) => _literal
    .allMatches(line)
    .any((m) => RegExp(r'\p{L}', unicode: true).hasMatch(m.group(2)!.replaceAll(RegExp(r'\$\{[^}]*\}|\$\w+'), '')));

void main() {
  test('chỉ một tệp chuỗi vi (ADR-0021): không chuỗi rỗng, placeholder có khai báo', () {
    final arbs = Directory('lib/l10n').listSync().whereType<File>().where((f) => f.path.endsWith('.arb')).toList();
    expect(arbs.map((f) => f.uri.pathSegments.last), ['app_vi.arb'], reason: 'sản phẩm chỉ tiếng Việt');
    final vi = _arb('vi');
    for (final k in _keys(vi)) {
      final v = vi[k] as String;
      expect(v.trim(), isNotEmpty, reason: 'vi.$k rỗng');
      if (_placeholders(v).isNotEmpty) {
        expect(vi['@$k'], isNotNull, reason: 'thiếu khai báo @$k cho placeholder');
      }
    }
  });

  test('không chuỗi giao diện viết cứng trong lib/src', () {
    // Đối số chuỗi chữ (có chữ cái) truyền thẳng vào Text(...) hoặc các tham số hiển thị.
    final offenders = <String>[];
    for (final f in Directory('lib/src').listSync(recursive: true).whereType<File>()) {
      if (!f.path.endsWith('.dart') || f.path.contains('/bridge/generated/') || f.path.endsWith('.g.dart')) continue;
      final lines = f.readAsLinesSync();
      for (var i = 0; i < lines.length; i++) {
        final line = lines[i];
        if (line.trimLeft().startsWith('//') || line.contains('// l10n-ok')) continue;
        if (isHardCoded(line)) offenders.add('${f.path}:${i + 1}: ${line.trim()}');
      }
    }
    expect(offenders, isEmpty, reason: 'Chuyển các chuỗi sau vào lib/l10n/app_*.arb:\n${offenders.join('\n')}');
  });

  test('cổng bắt được chuỗi viết cứng (tự kiểm)', () {
    expect(isHardCoded("child: Text('Xin chào')"), isTrue);
    expect(isHardCoded("tooltip: 'Ghim'"), isTrue);
    expect(isHardCoded("title: const Text('Cài đặt')"), isTrue);
    expect(isHardCoded('child: Text(l.settingsTitle)'), isFalse);
    expect(isHardCoded("Text('\$count')"), isFalse);
    expect(isHardCoded("Text('→')"), isFalse);
  });
}
