#include "single_instance.h"

namespace {

constexpr wchar_t kMutexName[] = L"Local\\TsuMIND.TmyLINK.Instance";
constexpr DWORD kStepMs = 200;
constexpr int kMaxSteps = 75;  // 15 giây

}  // namespace

UINT ShowWindowMessage() {
  static const UINT message = ::RegisterWindowMessageW(L"TsuMIND.TmyLINK.ShowWindow");
  return message;
}

bool ClaimSingleInstance(const wchar_t* window_class, const wchar_t* title, bool show) {
  // Giữ tới khi tiến trình kết thúc (hệ điều hành tự nhả) - cố ý không đóng.
  const HANDLE mutex = ::CreateMutexW(nullptr, TRUE, kMutexName);
  if (mutex == nullptr || ::GetLastError() != ERROR_ALREADY_EXISTS) return true;
  for (int i = 0; i < kMaxSteps; ++i) {
    if (const HWND window = ::FindWindowW(window_class, title)) {
      if (show) {
        DWORD pid = 0;
        ::GetWindowThreadProcessId(window, &pid);
        ::AllowSetForegroundWindow(pid);
        ::PostMessageW(window, ShowWindowMessage(), 0, 0);
      }
      ::CloseHandle(mutex);
      return false;
    }
    // Không có cửa sổ: bản kia đang mở, hoặc đang thoát (vd. bộ cài mở lại app ngay sau khi app đóng) ⇒ chờ nó nhả.
    const DWORD wait = ::WaitForSingleObject(mutex, kStepMs);
    if (wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED) return true;
  }
  // Bản kia treo không có cửa sổ: vẫn cho mở, không để người dùng mất lối vào app.
  return true;
}
