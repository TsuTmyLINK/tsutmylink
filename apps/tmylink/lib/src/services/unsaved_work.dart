/// Việc đang sửa dở cần giữ lại khi app tự cập nhật (`APP_INTEGRITY.md` mục 2.7 bước 4, DP-0003 M3b).
///
/// Modal khoá cập nhật che mọi màn hình nên người dùng không bấm **Lưu** được: biểu mẫu đang mở đăng ký ở đây; ngay
/// TRƯỚC khi chạy bộ cài, modal gọi [saveAll] để ghi nháp (kho mã hoá), cài lỗi thì [discardSaved] (biểu mẫu vẫn mở,
/// nháp thành cũ). Biểu mẫu chứa bí mật (PIN, mật khẩu sao lưu, mã ghép thiết bị) KHÔNG đăng ký.
class UnsavedWork {
  final _entries = <Object, ({Future<void> Function() save, Future<void> Function() discard})>{};

  /// [save] tự bỏ qua khi không có gì đổi; [discard] xoá nháp [save] đã ghi.
  void register(Object owner, {required Future<void> Function() save, required Future<void> Function() discard}) {
    _entries[owner] = (save: save, discard: discard);
  }

  void unregister(Object owner) => _entries.remove(owner);

  bool get isEmpty => _entries.isEmpty;

  /// Ghi mọi nháp; lỗi bất kỳ ⇒ ném lại (modal KHÔNG được chạy bộ cài khi chưa giữ được dữ liệu sửa dở).
  Future<void> saveAll() async {
    for (final e in [..._entries.values]) {
      await e.save();
    }
  }

  /// Xoá mọi nháp đã ghi (lỗi xoá bỏ qua - lần mở sau chỉ mở lại biểu mẫu với nội dung cũ, không mất dữ liệu).
  Future<void> discardSaved() async {
    for (final e in [..._entries.values]) {
      try {
        await e.discard();
      } on Object {
        // bỏ qua
      }
    }
  }
}
