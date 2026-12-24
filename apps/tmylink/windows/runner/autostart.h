#ifndef RUNNER_AUTOSTART_H_
#define RUNNER_AUTOSTART_H_

// Khởi động cùng Windows ở chế độ Đơn vị (TT5 B3b): giá trị `TsuTmyLINK` của HKCU\...\Run, chỉ người dùng hiện tại, không cần quyền
// quản trị. Lệnh = `"<đường dẫn exe>" --tray` (mở ẩn ở khay). Bộ gỡ (packaging/windows/tmylink.nsi) xoá giá trị này.
enum class AutostartState {
  kUnsupported,  // bản MSIX: registry bị ảo hoá, khoá Run không có tác dụng
  kOff,          // chưa có, hoặc trỏ sang đường dẫn khác
  kOn,
  kBlocked,  // có nhưng người dùng tắt trong Cài đặt Windows / Task Manager - tôn trọng, không tự bật lại
};

AutostartState GetAutostart();

// Trả trạng thái SAU khi đặt (ghi lỗi ⇒ trạng thái thật còn lại).
AutostartState SetAutostart(bool on);

#endif  // RUNNER_AUTOSTART_H_
