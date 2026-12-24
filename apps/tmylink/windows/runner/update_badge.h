#ifndef RUNNER_UPDATE_BADGE_H_
#define RUNNER_UPDATE_BADGE_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <shobjidl.h>
#include <windows.h>

#include <functional>
#include <memory>
#include <string>

// Huy hiệu "bản cũ" vàng/đỏ (APP_INTEGRITY.md mục 2.6) trên Windows:
// - nút thanh tác vụ: ITaskbarList3::SetOverlayIcon với ico/badge-update-<mức>[-hc].ico của bộ chung, chuỗi mô tả = nhãn trợ năng;
// - biểu tượng cửa sổ (thanh tiêu đề, Alt+Tab, nút thanh tác vụ khi tắt overlay): biểu tượng app đã ghép huy hiệu.
// Bản -hc khi Windows bật tương phản cao. Dart gửi qua kênh "tmylink/update_badge", phương thức "set" {level, label};
// mức chỉ nhận đúng ba giá trị none/warning/critical (danh sách đóng), nhãn cắt ở 260 ký tự.
class UpdateBadge {
 public:
  // `on_change` nhận biểu tượng nhỏ đã ghép + nhãn (rỗng khi không có huy hiệu) mỗi lần áp - cho biểu tượng khay. Biểu tượng chỉ hợp lệ
  // trong lời gọi.
  using OnChange = std::function<void(HICON icon, const std::wstring& label)>;
  UpdateBadge(HWND hwnd, flutter::BinaryMessenger* messenger, OnChange on_change);
  ~UpdateBadge();

  UpdateBadge(const UpdateBadge&) = delete;
  UpdateBadge& operator=(const UpdateBadge&) = delete;

  // Gọi cho mọi thông điệp của cửa sổ chính (không tiêu thụ thông điệp): áp lại khi nút thanh tác vụ được tạo
  // (Explorer khởi động lại), khi đổi tương phản cao/giao diện, khi đổi DPI.
  void OnMessage(UINT message, WPARAM wparam);

 private:
  enum class Level { kNone, kWarning, kCritical };

  void Apply();
  HICON LoadIconSized(int id, int metric) const;

  HWND hwnd_;
  OnChange on_change_;
  UINT taskbar_button_created_;
  Level level_ = Level::kNone;
  std::wstring label_;
  ITaskbarList3* taskbar_ = nullptr;
  bool taskbar_failed_ = false;
  HICON icon_big_ = nullptr;
  HICON icon_small_ = nullptr;
  HICON overlay_ = nullptr;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
};

#endif  // RUNNER_UPDATE_BADGE_H_
