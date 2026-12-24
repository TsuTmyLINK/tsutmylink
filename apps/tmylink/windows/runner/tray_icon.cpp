#include "tray_icon.h"

#include <flutter/standard_method_codec.h>
#include <windowsx.h>

#include "autostart.h"
#include "resource.h"
#include "single_instance.h"

namespace {

constexpr UINT kCallbackMessage = WM_APP + 0x54;
constexpr UINT kQuitMessage = WM_APP + 0x55;
constexpr UINT kQuitIfNeverShownMessage = WM_APP + 0x56;
constexpr UINT_PTR kRetryTimer = 0x7459;
constexpr UINT kRetryMs = 2000;
constexpr UINT kSlowRetryMs = 60000;  // sau kFastRetries lần, thử thưa mãi: app ẩn không biểu tượng là app vô hình
constexpr int kFastRetries = 30;
constexpr UINT kIconId = 1;
constexpr UINT kMenuOpen = 1;
constexpr UINT kMenuQuit = 2;
constexpr wchar_t kTitle[] = L"Tsu Tmy LINK";

std::wstring Utf16FromUtf8(const std::string& utf8) {
  if (utf8.empty()) return std::wstring();
  const int length = ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), static_cast<int>(utf8.size()),
                                           nullptr, 0);
  if (length <= 0) return std::wstring();
  std::wstring out(static_cast<size_t>(length), L'\0');
  ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), static_cast<int>(utf8.size()), out.data(), length);
  return out;
}

const char* Name(AutostartState state) {
  switch (state) {
    case AutostartState::kOff:
      return "off";
    case AutostartState::kOn:
      return "on";
    case AutostartState::kBlocked:
      return "blocked";
    case AutostartState::kUnsupported:
      break;
  }
  return "unsupported";
}

}  // namespace

TrayIcon::TrayIcon(HWND hwnd, flutter::BinaryMessenger* messenger, bool started_hidden)
    : hwnd_(hwnd),
      taskbar_created_(::RegisterWindowMessageW(L"TaskbarCreated")),
      hidden_(started_hidden),
      never_shown_(started_hidden) {
  // App chạy quyền quản trị: vẫn nhận thông điệp từ bản mở sau và Explorer (quyền thường).
  for (const UINT message : {ShowWindowMessage(), QuitIfHiddenMessage(), taskbar_created_}) {
    ::ChangeWindowMessageFilterEx(hwnd_, message, MSGFLT_ALLOW, nullptr);
  }
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      messenger, "tmylink/tray", &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler([this](const flutter::MethodCall<flutter::EncodableValue>& call,
                                        std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
    const std::string& method = call.method_name();
    const bool* flag = call.arguments() ? std::get_if<bool>(call.arguments()) : nullptr;
    if (method == "setEnabled" || method == "setAutostart") {
      if (flag == nullptr) {
        result->Error("bad_args", "can bool");
        return;
      }
      if (method == "setAutostart") {
        result->Success(flutter::EncodableValue(Name(SetAutostart(*flag))));
        return;
      }
      enabled_ = *flag;
      if (enabled_) {
        AddIcon();
      } else if (!hidden_) {
        // Đang ẩn thì giữ biểu tượng tới lần mở kế - không thì người dùng mất lối vào app đang chạy.
        RemoveIcon();
      }
    } else if (method == "autostart") {
      result->Success(flutter::EncodableValue(Name(GetAutostart())));
      return;
    } else if (method == "show") {
      ShowMain();
    } else if (method == "quitIfNeverShown") {
      ::PostMessageW(hwnd_, kQuitIfNeverShownMessage, 0, 0);
    } else if (method == "setStatus") {
      const std::string* text = call.arguments() ? std::get_if<std::string>(call.arguments()) : nullptr;
      if (text == nullptr) {
        result->Error("bad_args", "can chuoi");
        return;
      }
      status_ = Utf16FromUtf8(*text);
      if (added_) Notify(NIM_MODIFY);
    } else if (method == "remove") {
      RemoveIcon();
    } else {
      result->NotImplemented();
      return;
    }
    result->Success();
  });
  if (started_hidden) AddIcon();
}

TrayIcon::~TrayIcon() {
  if (channel_) channel_->SetMethodCallHandler(nullptr);
  RemoveIcon();
  if (icon_) ::DestroyIcon(icon_);
}

std::optional<LRESULT> TrayIcon::OnMessage(UINT message, WPARAM wparam, LPARAM lparam) {
  if (message == ShowWindowMessage()) {
    ShowMain();
    return kShowWindowAck;
  }
  if (message == QuitIfHiddenMessage()) {
    if (!hidden_ || !::IsWindowEnabled(hwnd_)) return 0;
    ::PostMessageW(hwnd_, kQuitMessage, 0, 0);
    return kQuitAck;
  }
  if (message == taskbar_created_) {
    // Explorer khởi động (lại): mọi biểu tượng khay cũ đã mất.
    added_ = false;
    if (wanted_) AddIcon();
    return std::nullopt;
  }
  switch (message) {
    case WM_CLOSE:
      if (!enabled_) return std::nullopt;
      if (!added_) AddIcon();
      // Không có biểu tượng thì không ẩn: người dùng sẽ không thấy app còn chạy ⇒ đóng thật.
      if (!added_) return std::nullopt;
      HideToTray();
      return 0;
    case WM_TIMER:
      if (wparam != kRetryTimer) return std::nullopt;
      if (wanted_ && !added_) AddIcon();
      return 0;
    case kQuitIfNeverShownMessage:
      // Kiểm lúc xử lý: người dùng có thể vừa mở cửa sổ.
      if (never_shown_) Quit();
      return 0;
    case kQuitMessage:
      Quit();
      return 0;
    case kCallbackMessage:
      // NOTIFYICON_VERSION_4: LOWORD(lparam) = sự kiện, wparam = toạ độ.
      switch (LOWORD(lparam)) {
        case NIN_SELECT:
        case NIN_KEYSELECT:
          ShowMain();
          break;
        case WM_CONTEXTMENU:
          OpenMenu(GET_X_LPARAM(wparam), GET_Y_LPARAM(wparam));
          break;
      }
      return 0;
  }
  return std::nullopt;
}

void TrayIcon::SetIcon(HICON icon, const std::wstring& label) {
  if (icon) {
    if (HICON copy = ::CopyIcon(icon)) {
      if (icon_) ::DestroyIcon(icon_);
      icon_ = copy;
    }
  }
  label_ = label;
  if (added_) Notify(NIM_MODIFY);
}

bool TrayIcon::Notify(DWORD action) {
  NOTIFYICONDATAW data{};
  data.cbSize = sizeof(data);
  data.hWnd = hwnd_;
  data.uID = kIconId;
  data.uVersion = NOTIFYICON_VERSION_4;
  if (action == NIM_ADD || action == NIM_MODIFY) {
    data.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
    data.uCallbackMessage = kCallbackMessage;
    data.hIcon = icon_ ? icon_
                       : static_cast<HICON>(::LoadImageW(::GetModuleHandleW(nullptr), MAKEINTRESOURCEW(IDI_APP_ICON),
                                                         IMAGE_ICON, ::GetSystemMetrics(SM_CXSMICON),
                                                         ::GetSystemMetrics(SM_CYSMICON), LR_SHARED));
    std::wstring tip = kTitle;
    if (!status_.empty()) tip += L" - " + status_;
    if (!label_.empty()) tip += L" - " + label_;
    ::lstrcpynW(data.szTip, tip.c_str(), ARRAYSIZE(data.szTip));
  }
  return ::Shell_NotifyIconW(action, &data) != FALSE;
}

void TrayIcon::AddIcon() {
  wanted_ = true;
  if (added_) return;
  // Lúc đăng nhập, Explorer bận có thể báo lỗi dù đã thêm ⇒ thử NIM_MODIFY để biết chắc.
  added_ = Notify(NIM_ADD) || Notify(NIM_MODIFY);
  if (added_) {
    ::KillTimer(hwnd_, kRetryTimer);
    retries_ = 0;
    Notify(NIM_SETVERSION);
  } else {
    if (retries_ < kFastRetries) ++retries_;
    ::SetTimer(hwnd_, kRetryTimer, retries_ < kFastRetries ? kRetryMs : kSlowRetryMs, nullptr);
  }
}

void TrayIcon::RemoveIcon() {
  wanted_ = false;
  retries_ = 0;
  ::KillTimer(hwnd_, kRetryTimer);
  if (!added_) return;
  added_ = false;
  Notify(NIM_DELETE);
}

void TrayIcon::HideToTray() {
  if (hidden_) return;
  hidden_ = true;
  // Báo Dart TRƯỚC khi ẩn: app khoá lại (PIN) như khi đóng hẳn rồi mở lại.
  Emit("hidden");
  ::ShowWindow(hwnd_, SW_HIDE);
}

void TrayIcon::ShowMain() {
  const bool was_hidden = hidden_;
  hidden_ = false;
  never_shown_ = false;
  ::ShowWindow(hwnd_, ::IsIconic(hwnd_) ? SW_RESTORE : SW_SHOW);
  ::SetForegroundWindow(hwnd_);
  if (was_hidden) Emit("shown");
  if (!enabled_) RemoveIcon();
}

void TrayIcon::Quit() {
  if (!::IsWindowEnabled(hwnd_)) {
    // Hộp thoại của hệ điều hành (chọn/lưu tệp) đang mở: nó chạy lồng trong plugin, huỷ engine lúc này là sập ⇒ đưa hộp thoại ra
    // trước cho người dùng đóng, chưa thoát.
    ShowMain();
    ::SetForegroundWindow(::GetLastActivePopup(hwnd_));
    return;
  }
  RemoveIcon();
  ::DestroyWindow(hwnd_);  // huỷ luôn đối tượng này (FlutterWindow::OnDestroy) - không đụng thành viên sau dòng này
}

void TrayIcon::OpenMenu(int x, int y) {
  // Menu chạy vòng lặp thông điệp lồng: cửa sổ (và đối tượng này) có thể bị huỷ trước khi menu trả về.
  const HWND hwnd = hwnd_;
  HMENU menu = ::CreatePopupMenu();
  if (!menu) return;
  ::AppendMenuW(menu, MF_STRING, kMenuOpen, L"Mở Tsu Tmy LINK");
  ::AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  ::AppendMenuW(menu, MF_STRING, kMenuQuit, L"Thoát");
  ::SetMenuDefaultItem(menu, kMenuOpen, FALSE);
  // Cửa sổ phải ở trước thì bấm ra ngoài menu mới đóng (tài liệu TrackPopupMenu).
  ::SetForegroundWindow(hwnd_);
  const UINT align = ::GetSystemMetrics(SM_MENUDROPALIGNMENT) ? TPM_RIGHTALIGN : TPM_LEFTALIGN;
  const int choice = static_cast<int>(
      ::TrackPopupMenuEx(menu, align | TPM_BOTTOMALIGN | TPM_RIGHTBUTTON | TPM_RETURNCMD, x, y, hwnd_, nullptr));
  ::DestroyMenu(menu);
  if (!::IsWindow(hwnd)) return;
  ::PostMessageW(hwnd_, WM_NULL, 0, 0);
  if (choice == static_cast<int>(kMenuOpen)) {
    ShowMain();
  } else if (choice == static_cast<int>(kMenuQuit)) {
    ::PostMessageW(hwnd_, kQuitMessage, 0, 0);
  }
}

void TrayIcon::Emit(const char* event) { channel_->InvokeMethod(event, nullptr); }
