// Sinh lib/src/ui/theme/tokens.g.dart từ .standards/tokens/design-tokens.json (lớp nền) + tokens/products/<id>.json
// (lớp bản sắc - DESIGN_SYSTEM.md mục 1.2.1: gộp đè vai trò nhấn lúc build, không chép mã màu tay).
// Chạy: dart run tool/gen_tokens.dart && dart format lib/src/ui/theme (CI so khớp bằng git diff).
import 'dart:convert';
import 'dart:io';

const _out = 'lib/src/ui/theme/tokens.g.dart';
const _src = '../../.standards/tokens/design-tokens.json';
// Lớp bản sắc riêng `tmylink` (xanh coban + vàng nắng, MAU-0002 / HD-0136 bộ quy ước v13.77.0).
// Khối `app` (DESIGN_SYSTEM.md mục 5.1): bo góc của app lấy `app.radius`, không lấy `radius`/`shape` của website.
const _product = 'tmylink';
const _productSrc = '../../.standards/tokens/products/$_product.json';

String _camel(String k) {
  final parts = k.split('-');
  return parts.first + parts.skip(1).map((p) => p[0].toUpperCase() + p.substring(1)).join();
}

String _color(String v) {
  final hex = RegExp(r'^#([0-9A-Fa-f]{6})$').firstMatch(v);
  if (hex != null) return 'Color(0xFF${hex.group(1)!.toUpperCase()})';
  final rgba = RegExp(r'^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$').firstMatch(v);
  if (rgba != null) {
    final a = (double.parse(rgba.group(4)!) * 255).round();
    String h(int x) => x.toRadixString(16).padLeft(2, '0').toUpperCase();
    return 'Color(0x${h(a)}${h(int.parse(rgba.group(1)!))}${h(int.parse(rgba.group(2)!))}${h(int.parse(rgba.group(3)!))})';
  }
  throw FormatException('Màu không đọc được', v);
}

double _px(String v) => double.parse(v.replaceAll('px', '').replaceAll('ms', ''));

String generate(Map<String, Object?> json, Map<String, Object?> product) {
  final color = json['color']! as Map<String, Object?>;
  final accent = product['colors']! as Map<String, Object?>;
  final app = json['app']! as Map<String, Object?>;
  Map<String, String> merge(String mode) => {
    ...(color[mode]! as Map).cast<String, String>(),
    ...(accent[mode]! as Map).cast<String, String>(),
    'button-edge': (app[mode]! as Map)['button-edge']! as String,
  };
  final light = merge('light');
  final dark = merge('dark');
  final keys = light.keys.toList();
  final b = StringBuffer()
    ..writeln('// TỆP SINH TỰ ĐỘNG bởi tool/gen_tokens.dart - KHÔNG SỬA TAY.')
    ..writeln(
      '// Nguồn: .standards/tokens/design-tokens.json v${(json['meta']! as Map)['version']} + products/$_product.json',
    )
    ..writeln()
    ..writeln("import 'dart:ui' show Color;")
    ..writeln()
    ..writeln('/// Bảng màu một chế độ (Sáng/Tối). Chế độ Ấm đã ngừng dùng (DESIGN_SYSTEM.md mục 1).')
    ..writeln('final class TsPalette {')
    ..writeln('  const TsPalette({');
  for (final k in keys) {
    b.writeln('    required this.${_camel(k)},');
  }
  b.writeln('  });');
  for (final k in keys) {
    b.writeln('  final Color ${_camel(k)};');
  }
  void palette(String name, Map<String, String> m) {
    b.writeln('  static const $name = TsPalette(');
    for (final k in keys) {
      b.writeln('    ${_camel(k)}: ${_color(m[k]!)},');
    }
    b.writeln('  );');
  }

  palette('light', light);
  palette('dark', dark);
  b.writeln('}');

  void numbers(String cls, String doc, Map<String, Object?> m, {String prefix = ''}) {
    b
      ..writeln()
      ..writeln('/// $doc')
      ..writeln('abstract final class $cls {');
    m.forEach((k, v) {
      if (v is String) b.writeln('  static const double ${prefix.isEmpty ? _camel(k) : '$prefix$k'} = ${_px(v)};');
    });
    b.writeln('}');
  }

  final typo = json['typography']! as Map<String, Object?>;
  numbers('TsRadius', 'Bo góc của app (px).', (app['radius']! as Map).cast());
  numbers('TsSpace', 'Khoảng cách bội số 4px.', (json['spacing']! as Map).cast(), prefix: 's');
  numbers('TsFontSize', 'Cỡ chữ (px).', (typo['font-size']! as Map).cast());
  final motion = (json['motion']! as Map).cast<String, String>()..remove('easing');
  numbers('TsMotion', 'Thời lượng chuyển động (ms).', motion);
  final lh = (typo['line-height']! as Map).cast<String, String>();
  b
    ..writeln()
    ..writeln('/// Chiều cao dòng (hệ số).')
    ..writeln('abstract final class TsLineHeight {');
  lh.forEach((k, v) => b.writeln('  static const double ${_camel(k)} = $v;'));
  b.writeln('}');
  b
    ..writeln()
    ..writeln('/// Phông tiêu đề của bản sắc sản phẩm.')
    ..writeln("const tsFontDisplay = '${product['fontDisplay']}';");
  return b.toString();
}

void main() {
  final json = jsonDecode(File(_src).readAsStringSync()) as Map<String, Object?>;
  final product = jsonDecode(File(_productSrc).readAsStringSync()) as Map<String, Object?>;
  final code = generate(json, product);
  File(_out).writeAsStringSync(code);
}
