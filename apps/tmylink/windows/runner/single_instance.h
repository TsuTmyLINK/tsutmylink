#ifndef RUNNER_SINGLE_INSTANCE_H_
#define RUNNER_SINGLE_INSTANCE_H_

#include <windows.h>

// Một bản app cho mỗi phiên đăng nhập (TT5 B3b). App thu ở khay vẫn chạy ⇒ bấm lối tắt lần nữa phải hiện lại cửa sổ cũ, không mở bản
// thứ hai (hai bộ đồng bộ cùng thiết bị giành kết nối của nhau - máy chủ đóng `4000`).

// Thông điệp đã đăng ký: bản chạy sau nhờ bản đang chạy hiện cửa sổ. Bản đang chạy trả kShowWindowAck khi đã hiện.
UINT ShowWindowMessage();
constexpr LRESULT kShowWindowAck = 0x544D;

// Thông điệp đã đăng ký: bộ cài (packaging/windows/tmylink.nsi) nhờ app ĐANG ẨN ở khay thoát để thay tệp. Trả kQuitAck khi
// sẽ thoát; đang hiện cửa sổ hoặc hộp thoại ⇒ 0.
UINT QuitIfHiddenMessage();
constexpr LRESULT kQuitAck = 1;

// `true` ⇒ bản này được chạy tiếp. `false` ⇒ đã có bản đang chạy (đã hiện cửa sổ của nó khi `show`), bản này phải thoát.
bool ClaimSingleInstance(const wchar_t* window_class, const wchar_t* title, bool show);

#endif  // RUNNER_SINGLE_INSTANCE_H_
