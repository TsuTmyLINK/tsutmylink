#ifndef RUNNER_TRAY_ICON_H_
#define RUNNER_TRAY_ICON_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <windows.h>

#include <shellapi.h>

#include <memory>
#include <optional>
#include <string>

// Biểu tượng khay hệ thống (TT5 B3b): ở chế độ Đơn vị, đóng cửa sổ chỉ ẨN app xuống khay để giữ WebSocket; "Thoát" ở menu khay mới
// đóng hẳn. Khi chưa bật (máy không ở chế độ Đơn vị), nút X đóng app như thường.
//
// Kênh "tmylink/tray". Dart gọi: setEnabled(bool), autostart(), setAutostart(bool) -> "unsupported|off|on|blocked", show(),
// quitIfNeverShown(), remove(),
// setStatus(chuỗi - thêm vào tooltip, rỗng = bình thường). Runner gọi Dart: "hidden" / "shown" khi cửa sổ ẩn xuống khay / hiện lại (Dart khoá app theo đó, không dựa
// vào vòng đời của Flutter).
class TrayIcon {
 public:
  // `started_hidden`: mở bằng `--tray` (khởi động cùng Windows) - có biểu tượng ngay để người dùng luôn mở/thoát được, kể cả khi Dart
  // chưa chạy xong hoặc kho lỗi.
  TrayIcon(HWND hwnd, flutter::BinaryMessenger* messenger, bool started_hidden);
  ~TrayIcon();

  TrayIcon(const TrayIcon&) = delete;
  TrayIcon& operator=(const TrayIcon&) = delete;

  // Gọi TRƯỚC engine cho mọi thông điệp của cửa sổ chính (engine tự xử lý WM_CLOSE). Có giá trị ⇒ đã xử lý.
  std::optional<LRESULT> OnMessage(UINT message, WPARAM wparam, LPARAM lparam);

  // Biểu tượng + nhãn huy hiệu "bản cũ" (APP_INTEGRITY.md mục 2.6): UpdateBadge gọi mỗi khi đổi. Shell chép biểu tượng.
  void SetIcon(HICON icon, const std::wstring& label);

  // Đang ẩn ở khay ⇒ khung hình đầu không được tự hiện cửa sổ.
  bool hidden() const { return hidden_; }

 private:
  void AddIcon();
  void RemoveIcon();
  bool Notify(DWORD action);
  void HideToTray();
  void ShowMain();
  void OpenMenu(int x, int y);
  void Quit();
  void Emit(const char* event);

  HWND hwnd_;
  UINT taskbar_created_;
  bool enabled_ = false;
  bool hidden_;
  bool never_shown_;
  bool wanted_ = false;  // muốn có biểu tượng (có thể chưa thêm được khi Explorer chưa sẵn sàng)
  bool added_ = false;
  int retries_ = 0;
  HICON icon_ = nullptr;  // bản sao riêng
  std::wstring label_;
  std::wstring status_;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
};

#endif  // RUNNER_TRAY_ICON_H_
