#include "single_instance.h"

namespace {

constexpr wchar_t kMutexName[] = L"Local\\TsuMIND.TmyLINK.Instance";
// Tiêu đề của bản phát hành trước ADR-0027 (tới 26.12.2301). Các bản đó KHÔNG tạo mutex: chỉ nhận ra được qua cửa sổ.
constexpr wchar_t kOldTitle[] = L"Tsu Tmy LINK";  // ten-cu
constexpr DWORD kStepMs = 200;
constexpr UINT kAckTimeoutMs = 2000;
constexpr ULONGLONG kMaxWaitMs = 15000;       // bản kia không có cửa sổ (đang mở hoặc đang thoát)
constexpr ULONGLONG kMaxWaitWindowMs = 45000;  // bản kia có cửa sổ nhưng chưa trả lời (máy chậm lúc đăng nhập)

// Bản cũ đang mở cùng kho dữ liệu ⇒ nhờ người dùng đóng nó rồi mới mở bản này. false ⇒ không mở.
bool WaitOldVersionClosed(const wchar_t* window_class, const wchar_t* title, bool show) {
  while (::FindWindowW(window_class, kOldTitle)) {
    if (!show) return false;
    const int choice = ::MessageBoxW(nullptr,
                                     L"Bản cũ của phần mềm này (Tsu Tmy LINK) đang mở.\n\nHãy đóng cửa sổ đó rồi bấm Thử lại.",  // ten-cu
                                     title, MB_RETRYCANCEL | MB_ICONWARNING | MB_SETFOREGROUND);
    if (choice != IDRETRY) return false;
  }
  return true;
}
}  // namespace

UINT ShowWindowMessage() {
  static const UINT message = ::RegisterWindowMessageW(L"TsuMIND.TmyLINK.ShowWindow");
  return message;
}

UINT QuitIfHiddenMessage() {
  static const UINT message = ::RegisterWindowMessageW(L"TsuMIND.TmyLINK.QuitIfHidden");
  return message;
}

bool ClaimSingleInstance(const wchar_t* window_class, const wchar_t* title, bool show) {
  // Giữ tới khi tiến trình kết thúc (hệ điều hành tự nhả) - cố ý không đóng.
  const HANDLE mutex = ::CreateMutexW(nullptr, TRUE, kMutexName);
  const DWORD error = ::GetLastError();
  // Từ chối truy cập = bản đang chạy có quyền cao hơn (quản trị) ⇒ vẫn là "đã có bản chạy".
  if (mutex == nullptr ? error != ERROR_ACCESS_DENIED : error != ERROR_ALREADY_EXISTS) {
    return WaitOldVersionClosed(window_class, title, show);
  }
  ULONGLONG start = ::GetTickCount64();
  bool has_window = false;
  while (::GetTickCount64() - start < (has_window ? kMaxWaitWindowMs : kMaxWaitMs)) {
    const HWND window = ::FindWindowW(window_class, title);
    // Cửa sổ vừa mất: bản kia đang thoát ⇒ tính lại hạn chờ để kịp nhận mutex.
    if (has_window && !window) start = ::GetTickCount64();
    has_window = window != nullptr;
    if (window) {
      bool done = !show;
      if (show) {
        DWORD pid = 0;
        ::GetWindowThreadProcessId(window, &pid);
        ::AllowSetForegroundWindow(pid);
        DWORD_PTR ack = 0;
        done = ::SendMessageTimeoutW(window, ShowWindowMessage(), 0, 0, SMTO_ABORTIFHUNG, kAckTimeoutMs, &ack) != 0 &&
               ack == static_cast<DWORD_PTR>(kShowWindowAck);
      }
      if (done) {
        if (mutex) ::CloseHandle(mutex);
        return false;
      }
    }
    // Bản kia đang mở, đang thoát (vd. bộ cài mở lại app ngay sau khi app đóng) hoặc chưa trả lời ⇒ chờ nó nhả rồi thử lại.
    if (mutex == nullptr) {
      ::Sleep(kStepMs);
    } else {
      const DWORD wait = ::WaitForSingleObject(mutex, kStepMs);
      if (wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED) return WaitOldVersionClosed(window_class, title, show);
    }
  }
  if (has_window) {
    // Mở bản hai lúc này là hai bộ đồng bộ trên cùng kho ⇒ nói rõ cho người dùng thay vì tự mở.
    ::MessageBoxW(nullptr,
                  L"Tmy LINK đang chạy nhưng không phản hồi.\n\nMở Trình quản lý Tác vụ (Ctrl+Shift+Esc), kết thúc "
                  L"Tmy LINK rồi mở lại app.",
                  title, MB_OK | MB_ICONWARNING | MB_SETFOREGROUND);
    return false;
  }
  // Tiến trình kia còn mà không có cửa sổ: vẫn cho mở, không để người dùng mất lối vào app.
  return WaitOldVersionClosed(window_class, title, show);
}
