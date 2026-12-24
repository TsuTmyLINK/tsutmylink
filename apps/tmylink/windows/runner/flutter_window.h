#ifndef RUNNER_FLUTTER_WINDOW_H_
#define RUNNER_FLUTTER_WINDOW_H_

#include <flutter/dart_project.h>
#include <flutter/flutter_view_controller.h>

#include <memory>

#include "tray_icon.h"
#include "update_badge.h"
#include "win32_window.h"

// A window that does nothing but host a Flutter view.
class FlutterWindow : public Win32Window {
 public:
  // Creates a new FlutterWindow hosting a Flutter view running |project|.
  // `start_hidden`: mở ẩn ở khay (`--tray`).
  FlutterWindow(const flutter::DartProject& project, bool start_hidden);
  virtual ~FlutterWindow();

 protected:
  // Win32Window:
  bool OnCreate() override;
  void OnDestroy() override;
  LRESULT MessageHandler(HWND window, UINT const message, WPARAM const wparam,
                         LPARAM const lparam) noexcept override;

 private:
  // The project to run.
  flutter::DartProject project_;
  bool start_hidden_;

  // The Flutter instance hosted by this window.
  std::unique_ptr<flutter::FlutterViewController> flutter_controller_;

  // Biểu tượng khay + ẩn khi đóng ở chế độ Đơn vị (TT5 B3b).
  std::unique_ptr<TrayIcon> tray_;

  // Huy hiệu "bản cũ" trên thanh tác vụ + biểu tượng cửa sổ (APP_INTEGRITY.md mục 2.6).
  std::unique_ptr<UpdateBadge> update_badge_;
};

#endif  // RUNNER_FLUTTER_WINDOW_H_
