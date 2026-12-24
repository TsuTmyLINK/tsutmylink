#ifndef RUNNER_SINGLE_INSTANCE_H_
#define RUNNER_SINGLE_INSTANCE_H_

#include <windows.h>

// Một bản app cho mỗi phiên đăng nhập (TT5 B3b). App thu ở khay vẫn chạy ⇒ bấm lối tắt lần nữa phải hiện lại cửa sổ cũ, không mở bản
// thứ hai (hai bộ đồng bộ cùng thiết bị giành kết nối của nhau - máy chủ đóng `4000`).

// Thông điệp đã đăng ký: bản chạy sau nhờ bản đang chạy hiện cửa sổ.
UINT ShowWindowMessage();

// `true` ⇒ bản này được chạy tiếp. `false` ⇒ đã có bản đang chạy (đã nhờ nó hiện cửa sổ khi `show`), bản này phải thoát.
bool ClaimSingleInstance(const wchar_t* window_class, const wchar_t* title, bool show);

#endif  // RUNNER_SINGLE_INSTANCE_H_
