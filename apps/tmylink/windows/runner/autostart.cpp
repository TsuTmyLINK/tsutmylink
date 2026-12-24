#include "autostart.h"

#include <windows.h>

#include <appmodel.h>

#include <string>

namespace {

constexpr wchar_t kRunKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
constexpr wchar_t kApprovedKey[] =
    L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
constexpr wchar_t kValueName[] = L"TsuTmyLINK";

// Windows bỏ qua lệnh Run dài hơn 260 ký tự.
constexpr size_t kMaxRunCommand = 260;

bool IsPackaged() {
  UINT32 length = 0;
  return ::GetCurrentPackageFullName(&length, nullptr) != APPMODEL_ERROR_NO_PACKAGE;
}

// Rỗng khi không lấy được đường dẫn hoặc lệnh quá dài.
std::wstring Command() {
  wchar_t path[MAX_PATH + 1];
  const DWORD length = ::GetModuleFileNameW(nullptr, path, MAX_PATH + 1);
  if (length == 0 || length > MAX_PATH) return std::wstring();
  const std::wstring command = L"\"" + std::wstring(path, length) + L"\" --tray";
  return command.size() > kMaxRunCommand ? std::wstring() : command;
}

// Byte đầu lẻ = người dùng đã tắt mục khởi động này.
bool DisabledByUser() {
  BYTE data[64];
  DWORD size = sizeof(data);
  return ::RegGetValueW(HKEY_CURRENT_USER, kApprovedKey, kValueName, RRF_RT_REG_BINARY, nullptr, data, &size) ==
             ERROR_SUCCESS &&
         size > 0 && (data[0] & 1) != 0;
}

}  // namespace

AutostartState GetAutostart() {
  if (IsPackaged()) return AutostartState::kUnsupported;
  const std::wstring want = Command();
  if (want.empty()) return AutostartState::kUnsupported;
  wchar_t have[kMaxRunCommand + 1];
  DWORD size = sizeof(have);
  if (::RegGetValueW(HKEY_CURRENT_USER, kRunKey, kValueName, RRF_RT_REG_SZ, nullptr, have, &size) != ERROR_SUCCESS ||
      ::CompareStringOrdinal(have, -1, want.c_str(), -1, TRUE) != CSTR_EQUAL) {
    return AutostartState::kOff;
  }
  return DisabledByUser() ? AutostartState::kBlocked : AutostartState::kOn;
}

AutostartState SetAutostart(bool on) {
  if (IsPackaged()) return AutostartState::kUnsupported;
  if (on) {
    const std::wstring command = Command();
    if (command.empty()) return AutostartState::kUnsupported;
    ::RegSetKeyValueW(HKEY_CURRENT_USER, kRunKey, kValueName, REG_SZ, command.c_str(),
                      static_cast<DWORD>((command.size() + 1) * sizeof(wchar_t)));
  } else {
    ::RegDeleteKeyValueW(HKEY_CURRENT_USER, kRunKey, kValueName);
  }
  return GetAutostart();
}
