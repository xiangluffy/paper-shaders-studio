#include "spike.h"

#include <windows.h>
#include <sstream>

namespace focuslab::native {

const wchar_t* SurfaceModeName(SurfaceMode mode) noexcept {
  return mode == SurfaceMode::Layered ? L"layered" : L"dcomp";
}

std::wstring FormatHresult(HRESULT hr) {
  wchar_t buffer[32]{};
  swprintf_s(buffer, L"0x%08lX", static_cast<unsigned long>(hr));
  return buffer;
}

std::wstring Win32Message(DWORD error) {
  if (!error) return {};
  wchar_t* message = nullptr;
  const DWORD flags = FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM |
                      FORMAT_MESSAGE_IGNORE_INSERTS;
  const DWORD length = FormatMessageW(flags, nullptr, error, 0,
                                      reinterpret_cast<wchar_t*>(&message), 0, nullptr);
  std::wstring output = length && message ? std::wstring(message, length) : L"unknown Win32 error";
  if (message) LocalFree(message);
  while (!output.empty() && (output.back() == L'\r' || output.back() == L'\n' || output.back() == L' ')) output.pop_back();
  return output;
}

std::wstring WindowClass(HWND hwnd) {
  if (!hwnd) return {};
  wchar_t buffer[256]{};
  return GetClassNameW(hwnd, buffer, ARRAYSIZE(buffer)) ? buffer : L"";
}

std::wstring WindowHandle(HWND hwnd) {
  if (!hwnd) return L"0x0000000000000000";
  wchar_t buffer[32]{};
  swprintf_s(buffer, L"0x%p", static_cast<void*>(hwnd));
  return buffer;
}

std::wstring GetOsBuild() {
  // RtlGetVersion avoids compatibility-manifest version lies without adding a
  // dependency on a third-party library. The fallback remains useful on old OSes.
  using RtlGetVersionFn = LONG(WINAPI*)(PRTL_OSVERSIONINFOW);
  HMODULE ntdll = GetModuleHandleW(L"ntdll.dll");
  auto rtl = ntdll ? reinterpret_cast<RtlGetVersionFn>(GetProcAddress(ntdll, "RtlGetVersion")) : nullptr;
  RTL_OSVERSIONINFOW version{};
  version.dwOSVersionInfoSize = sizeof(version);
  if (rtl && rtl(&version) == 0) {
    wchar_t output[64]{};
    swprintf_s(output, L"%lu.%lu.%lu", version.dwMajorVersion, version.dwMinorVersion, version.dwBuildNumber);
    return output;
  }
  return L"unknown";
}

}  // namespace focuslab::native
