#include "update_badge.h"

#include <flutter/standard_method_codec.h>

#include "resource.h"

namespace {

constexpr size_t kMaxLabel = 260;

std::wstring Utf16FromUtf8(const std::string& utf8) {
  if (utf8.empty()) return std::wstring();
  const int len = ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), static_cast<int>(utf8.size()),
                                        nullptr, 0);
  if (len <= 0) return std::wstring();
  std::wstring out(static_cast<size_t>(len), L'\0');
  ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), static_cast<int>(utf8.size()), out.data(), len);
  if (out.size() > kMaxLabel) out.resize(kMaxLabel);
  return out;
}

const std::string* StringArg(const flutter::EncodableMap& args, const char* key) {
  const auto it = args.find(flutter::EncodableValue(key));
  if (it == args.end()) return nullptr;
  return std::get_if<std::string>(&it->second);
}

bool HighContrast() {
  HIGHCONTRASTW hc{};
  hc.cbSize = sizeof(hc);
  return ::SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(hc), &hc, 0) && (hc.dwFlags & HCF_HIGHCONTRASTON);
}

}  // namespace

UpdateBadge::UpdateBadge(HWND hwnd, flutter::BinaryMessenger* messenger, OnChange on_change)
    : hwnd_(hwnd), on_change_(std::move(on_change)), taskbar_button_created_(::RegisterWindowMessageW(L"TaskbarButtonCreated")) {
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      messenger, "tmylink/update_badge", &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler([this](const flutter::MethodCall<flutter::EncodableValue>& call,
                                        std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
    if (call.method_name() != "set") {
      result->NotImplemented();
      return;
    }
    const auto* args = std::get_if<flutter::EncodableMap>(call.arguments());
    const std::string* level = args ? StringArg(*args, "level") : nullptr;
    const std::string* label = args ? StringArg(*args, "label") : nullptr;
    if (level == nullptr || label == nullptr) {
      result->Error("bad_args", "can level + label");
      return;
    }
    if (*level == "none") {
      level_ = Level::kNone;
    } else if (*level == "warning") {
      level_ = Level::kWarning;
    } else if (*level == "critical") {
      level_ = Level::kCritical;
    } else {
      result->Error("bad_level", "muc khong hop le");
      return;
    }
    label_ = level_ == Level::kNone ? std::wstring() : Utf16FromUtf8(*label);
    Apply();
    result->Success();
  });
}

UpdateBadge::~UpdateBadge() {
  if (channel_) channel_->SetMethodCallHandler(nullptr);
  if (taskbar_) taskbar_->Release();
  for (HICON icon : {icon_big_, icon_small_, overlay_}) {
    if (icon) ::DestroyIcon(icon);
  }
}

void UpdateBadge::OnMessage(UINT message, WPARAM wparam) {
  if (message == taskbar_button_created_) {
    // Explorer tạo lại nút (khởi động lại Explorer): đối tượng thanh tác vụ cũ không còn dùng được.
    if (taskbar_) {
      taskbar_->Release();
      taskbar_ = nullptr;
    }
    taskbar_failed_ = false;
    Apply();
  } else if (message == WM_THEMECHANGED || message == WM_DPICHANGED ||
             (message == WM_SETTINGCHANGE && wparam == SPI_SETHIGHCONTRAST)) {
    Apply();
  }
}

HICON UpdateBadge::LoadIconSized(int id, int metric) const {
  const UINT dpi = ::GetDpiForWindow(hwnd_);
  const int size = ::GetSystemMetricsForDpi(metric, dpi ? dpi : USER_DEFAULT_SCREEN_DPI);
  return static_cast<HICON>(
      ::LoadImageW(::GetModuleHandleW(nullptr), MAKEINTRESOURCEW(id), IMAGE_ICON, size, size, LR_DEFAULTCOLOR));
}

void UpdateBadge::Apply() {
  const bool hc = HighContrast();
  int app_id = IDI_APP_ICON;
  int overlay_id = 0;
  switch (level_) {
    case Level::kNone:
      break;
    case Level::kWarning:
      app_id = hc ? IDI_APP_WARNING_HC : IDI_APP_WARNING;
      overlay_id = hc ? IDI_BADGE_WARNING_HC : IDI_BADGE_WARNING;
      break;
    case Level::kCritical:
      app_id = hc ? IDI_APP_CRITICAL_HC : IDI_APP_CRITICAL;
      overlay_id = hc ? IDI_BADGE_CRITICAL_HC : IDI_BADGE_CRITICAL;
      break;
  }

  // Biểu tượng cửa sổ: đặt cái mới trước, huỷ cái cũ sau (cửa sổ không bao giờ trỏ vào biểu tượng đã huỷ).
  // Tên biến tránh `small`: rpcndr.h của Windows SDK có `#define small char`.
  HICON new_big = LoadIconSized(app_id, SM_CXICON);
  HICON new_small = LoadIconSized(app_id, SM_CXSMICON);
  if (new_big) ::SendMessageW(hwnd_, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(new_big));
  if (new_small) ::SendMessageW(hwnd_, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(new_small));
  if (new_big) {
    if (icon_big_) ::DestroyIcon(icon_big_);
    icon_big_ = new_big;
  }
  if (new_small) {
    if (icon_small_) ::DestroyIcon(icon_small_);
    icon_small_ = new_small;
  }

  if (on_change_) on_change_(icon_small_, label_);

  // Overlay thanh tác vụ. Trước khi nút được tạo lời gọi thất bại - áp lại khi nhận TaskbarButtonCreated.
  if (!taskbar_ && !taskbar_failed_) {
    if (FAILED(::CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&taskbar_))) ||
        FAILED(taskbar_->HrInit())) {
      if (taskbar_) {
        taskbar_->Release();
        taskbar_ = nullptr;
      }
      taskbar_failed_ = true;
    }
  }
  if (!taskbar_) return;
  HICON overlay = overlay_id ? LoadIconSized(overlay_id, SM_CXSMICON) : nullptr;
  taskbar_->SetOverlayIcon(hwnd_, overlay, overlay ? label_.c_str() : nullptr);
  if (overlay_) ::DestroyIcon(overlay_);
  overlay_ = overlay;
}
