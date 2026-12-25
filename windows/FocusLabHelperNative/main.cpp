#include "HttpServer.h"
#include "SelfTest.h"

#include <windows.h>
#include <shellapi.h>
#include <objbase.h>

#include <cwctype>
#include <iostream>
#include <string>
#include <thread>

#pragma comment(lib, "ole32.lib")

namespace {
constexpr wchar_t kInstanceMutex[] = L"Local\\FocusLabWallpaperHelperV1";
constexpr wchar_t kTrayClass[] = L"FocusLabHelperNative.TrayWindow";
constexpr UINT kTrayMessage = WM_APP + 1;
enum : UINT { kMenuPause = 1001, kMenuResume, kMenuStop, kMenuRevoke, kMenuOpen, kMenuQuit };

void PrintUsage() {
  std::cout << "FocusLabHelperNative.exe [--self-test] [--status-fixture] [--revoke] [--register-wake] [--unregister-wake] [--port 47321] [--data-dir path]\n";
}
std::wstring Lower(std::wstring value) {
  for (auto& character : value) character = static_cast<wchar_t>(towlower(character));
  return value;
}
bool IsWakeUri(const std::wstring& value) {
  const auto uri = Lower(value);
  return uri == L"focuslab-helper://wake" || uri == L"focuslab-helper://wake/" ||
         uri.rfind(L"focuslab-helper://wake?", 0) == 0 || uri.rfind(L"focuslab-helper://wake#", 0) == 0 ||
         uri == L"focuslab-helper:/wake" || uri == L"focuslab-helper:/wake/";
}
void RegisterUriScheme() {
  wchar_t executable[MAX_PATH]{};
  const DWORD length = GetModuleFileNameW(nullptr, executable, ARRAYSIZE(executable));
  if (!length || length >= ARRAYSIZE(executable)) return;
  HKEY scheme = nullptr;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Classes\\focuslab-helper", 0, nullptr,
                      REG_OPTION_NON_VOLATILE, KEY_WRITE, nullptr, &scheme, nullptr) != ERROR_SUCCESS) return;
  const wchar_t description[] = L"URL:FocusLab Helper";
  const wchar_t protocol[] = L"";
  RegSetValueExW(scheme, nullptr, 0, REG_SZ, reinterpret_cast<const BYTE*>(description), sizeof(description));
  RegSetValueExW(scheme, L"URL Protocol", 0, REG_SZ, reinterpret_cast<const BYTE*>(protocol), sizeof(protocol));
  HKEY command = nullptr;
  if (RegCreateKeyExW(scheme, L"shell\\open\\command", 0, nullptr, REG_OPTION_NON_VOLATILE,
                      KEY_WRITE, nullptr, &command, nullptr) == ERROR_SUCCESS) {
    // URI activation is deliberately a pure wake-up.  The shell passes no
    // user-controlled command arguments to the helper; the process only
    // enters its normal single-instance tray/HTTP lifecycle.
    std::wstring value = L"\"" + std::wstring(executable, length) + L"\" --wake";
    RegSetValueExW(command, nullptr, 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()),
                   static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(command);
  }
  RegCloseKey(scheme);
}
void UnregisterUriScheme() { RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Classes\\focuslab-helper"); }

struct TrayState {
  HWND window = nullptr;
  HINSTANCE instance = nullptr;
  focuslab::native::HttpServer* server = nullptr;
  focuslab::native::WallpaperService* wallpaper = nullptr;
  focuslab::native::TokenStore* tokens = nullptr;
  bool classRegistered = false;
  NOTIFYICONDATAW icon{};

  static LRESULT CALLBACK WindowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
    auto* state = reinterpret_cast<TrayState*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    if (message == WM_NCCREATE) {
      const auto* create = reinterpret_cast<const CREATESTRUCTW*>(lParam);
      state = reinterpret_cast<TrayState*>(create->lpCreateParams);
      SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(state));
      state->window = window;
    }
    if (!state) return DefWindowProcW(window, message, wParam, lParam);
    if (message == kTrayMessage && lParam == WM_RBUTTONUP) { state->ShowMenu(); return 0; }
    if (state->taskbarCreated && message == state->taskbarCreated) { state->AddIcon(); return 0; }
    if (message == WM_COMMAND) { state->Command(LOWORD(wParam)); return 0; }
    if (message == WM_CLOSE) { DestroyWindow(window); return 0; }
    if (message == WM_DESTROY) { state->RemoveIcon(); PostQuitMessage(0); return 0; }
    return DefWindowProcW(window, message, wParam, lParam);
  }

  bool Create(HINSTANCE hInstance, focuslab::native::HttpServer& http,
              focuslab::native::WallpaperService& service, focuslab::native::TokenStore& store) {
    instance = hInstance; server = &http; wallpaper = &service; tokens = &store;
    WNDCLASSW klass{}; klass.lpfnWndProc = WindowProc; klass.hInstance = instance; klass.lpszClassName = kTrayClass;
    if (RegisterClassW(&klass) || GetLastError() == ERROR_CLASS_ALREADY_EXISTS) classRegistered = true;
    if (!classRegistered) return false;
    taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");
    window = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, kTrayClass, L"FocusLab Helper", 0,
                             -32000, -32000, 1, 1, nullptr, nullptr, instance, this);
    if (!window) return false;
    AddIcon(); return true;
  }
  void Destroy() {
    if (window) DestroyWindow(window);
    window = nullptr;
    if (classRegistered) { UnregisterClassW(kTrayClass, instance); classRegistered = false; }
  }

 private:
  UINT taskbarCreated = 0;
  void AddIcon() {
    if (!window) return;
    icon = NOTIFYICONDATAW{}; icon.cbSize = sizeof(icon); icon.hWnd = window; icon.uID = 1;
    icon.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP; icon.uCallbackMessage = kTrayMessage;
    icon.hIcon = LoadIconW(nullptr, IDI_APPLICATION); wcscpy_s(icon.szTip, L"FocusLab Helper");
    Shell_NotifyIconW(NIM_ADD, &icon);
  }
  void RemoveIcon() { if (window) Shell_NotifyIconW(NIM_DELETE, &icon); }
  void ShowMenu() {
    HMENU menu = CreatePopupMenu(); if (!menu) return;
    std::wstring status = L"Status: Idle";
    if (wallpaper && tokens) {
      const auto json = wallpaper->StatusJson(*tokens);
      if (json.find("\"state\":\"running\"") != std::string::npos) status = L"状态：运行中";
      else if (json.find("\"state\":\"paused\"") != std::string::npos) status = L"状态：已暂停";
      else if (json.find("\"state\":\"error\"") != std::string::npos) status = L"状态：错误";
      else status = L"状态：空闲";
    }
    AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, status.c_str());
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, kMenuPause, L"Pause live wallpaper");
    AppendMenuW(menu, MF_STRING, kMenuResume, L"Resume live wallpaper");
    AppendMenuW(menu, MF_STRING, kMenuStop, L"Stop live wallpaper");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, kMenuRevoke, L"Revoke paired websites");
    AppendMenuW(menu, MF_STRING, kMenuOpen, L"Open FocusLab");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, kMenuQuit, L"Quit helper");
    POINT point{}; GetCursorPos(&point); SetForegroundWindow(window);
    TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, point.x, point.y, 0, window, nullptr);
    DestroyMenu(menu); PostMessageW(window, WM_NULL, 0, 0);
  }
  void Command(UINT command) {
    switch (command) {
      case kMenuPause: if (wallpaper) wallpaper->Control("pause", "all"); break;
      case kMenuResume: if (wallpaper) wallpaper->Control("resume", "all"); break;
      case kMenuStop: if (wallpaper) wallpaper->Control("stop", "all"); break;
      case kMenuRevoke: if (tokens) tokens->Revoke(); if (wallpaper) wallpaper->RevokeAndStop(); break;
      case kMenuOpen: ShellExecuteW(nullptr, L"open", L"https://focuslab.cv", nullptr, nullptr, SW_SHOWNORMAL); break;
      case kMenuQuit: if (server) server->Stop(); DestroyWindow(window); break;
      default: break;
    }
  }
};
}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
  int argc = 0; wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc); if (!argv) return 2;
  bool selfTest = false, statusFixture = false, revoke = false, registerWake = false, unregisterWake = false, wake = false; uint16_t port = focuslab::native::kPort;
  std::wstring dataDirectory, launchUri;
  for (int index = 1; index < argc; ++index) {
    const std::wstring argument = argv[index];
    if (argument == L"--self-test") selfTest = true;
    else if (argument == L"--status-fixture") statusFixture = true;
    else if (argument == L"--revoke") revoke = true;
    else if (argument == L"--revoke-pairing") revoke = true;
    else if (argument == L"--register-wake") registerWake = true;
    else if (argument == L"--unregister-wake") unregisterWake = true;
    else if (argument == L"--wake") wake = true;
    else if (argument == L"--help" || argument == L"-h") { PrintUsage(); LocalFree(argv); return 0; }
    else if (argument == L"--port" && index + 1 < argc) {
      try { port = static_cast<uint16_t>(std::stoul(argv[++index])); } catch (...) { std::cerr << "Invalid port\n"; LocalFree(argv); return 2; }
    } else if (argument == L"--data-dir" && index + 1 < argc) dataDirectory = argv[++index];
    else if (argument.rfind(L"focuslab-helper:", 0) == 0) launchUri = argument;
    else { std::cerr << "Unknown argument\n"; PrintUsage(); LocalFree(argv); return 2; }
  }
  LocalFree(argv); if (selfTest) return focuslab::native::RunSelfTest();
  (void)wake; // A wake activation intentionally follows the normal lifecycle.
  if (registerWake) { RegisterUriScheme(); return 0; }
  if (unregisterWake) { UnregisterUriScheme(); return 0; }
  if (revoke) {
    focuslab::native::TokenStore tokens(dataDirectory);
    tokens.Revoke();
    return 0;
  }
  if (!launchUri.empty() && !IsWakeUri(launchUri)) return 0;
  RegisterUriScheme();
  SetLastError(ERROR_SUCCESS);
  HANDLE mutex = CreateMutexW(nullptr, FALSE, kInstanceMutex); if (!mutex) return 2;
  if (GetLastError() == ERROR_ALREADY_EXISTS) { CloseHandle(mutex); return 0; }
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  focuslab::native::TokenStore tokens(dataDirectory);
  if (statusFixture) {
    std::cout << "{\"ok\":true,\"requestId\":\"fixture\",\"data\":{\"protocol\":\"1.0\",\"version\":\"1.0.0\",\"platform\":\"win32\",\"paired\":"
              << (tokens.IsPaired() ? "true" : "false") << ",\"state\":\"idle\",\"stateRevision\":0,\"displayTopologyRevision\":\"fixture\",\"updatedAt\":\""
              << focuslab::native::IsoNow() << "\",\"displays\":[],\"activeOperation\":null}}\n";
    CoUninitialize(); CloseHandle(mutex); return 0;
  }
  focuslab::native::WallpaperService wallpaper; focuslab::native::HelperService service(tokens, wallpaper);
  focuslab::native::HttpServer server(service, port);
  if (!server.Start()) { std::cerr << "FocusLab Helper could not bind 127.0.0.1:" << port << ": port_in_use\n"; CoUninitialize(); CloseHandle(mutex); return 2; }
  TrayState tray;
  if (!tray.Create(instance, server, wallpaper, tokens)) { server.Stop(); CoUninitialize(); CloseHandle(mutex); return 2; }
  std::thread httpThread([&server] { server.Run(); });
  MSG message{}; while (GetMessageW(&message, nullptr, 0, 0) > 0) { TranslateMessage(&message); DispatchMessageW(&message); }
  server.Stop(); if (httpThread.joinable()) httpThread.join(); tray.Destroy();
  CoUninitialize(); CloseHandle(mutex); return 0;
}
