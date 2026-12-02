import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Nạp phông thật của app (Inter, Exo 2 - trong `assets/fonts`) + biểu tượng Material của SDK để golden hiện chữ và
/// biểu tượng thật thay vì ô vuông Ahem. Golden CHỈ khớp với Flutter ghim 3.47.8 trên Linux (bộ quy ước).
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  Future<void> load(String family, List<String> files) async {
    final loader = FontLoader(family);
    for (final f in files) {
      loader.addFont(Future.value(ByteData.sublistView(File(f).readAsBytesSync())));
    }
    await loader.load();
  }

  await load('Inter', [
    for (final w in ['Regular', 'Medium', 'SemiBold', 'Bold']) 'assets/fonts/Inter-$w.ttf',
  ]);
  await load('Exo 2', ['assets/fonts/Exo2-Variable.ttf']);
  await load('MaterialIcons', ['${_materialFontsDir().path}/MaterialIcons-Regular.otf']);
  await testMain();
}

Directory _materialFontsDir() {
  // flutter_tester nằm ở <flutter>/bin/cache/artifacts/engine/<nền tảng>/.
  final fromTester = Directory('${File(Platform.resolvedExecutable).parent.parent.parent.path}/material_fonts');
  if (fromTester.existsSync()) return fromTester;
  final root = Platform.environment['FLUTTER_ROOT'];
  final fromRoot = Directory('$root/bin/cache/artifacts/material_fonts');
  if (root != null && fromRoot.existsSync()) return fromRoot;
  throw StateError('Không tìm thấy material_fonts của Flutter SDK');
}
