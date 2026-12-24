/// Lịch đồng bộ nền chế độ Đơn vị khi app đóng (TT5 B3c). Android: WorkManager; Windows: app chạy ở khay nên không cần.
abstract interface class UnitBackground {
  /// Bật khi máy đã kích hoạt + xác nhận, tắt khi rời / bị thu hồi. Gọi lại nhiều lần vô hại.
  Future<void> setEnabled(bool on);
}

final class NoUnitBackground implements UnitBackground {
  const NoUnitBackground();

  @override
  Future<void> setEnabled(bool on) async {}
}
