#include "HttpServer.h"
#include "SelfTest.h"

#include <windows.h>
#include <shellapi.h>
#include <objbase.h>

#include <iostream>
#include <string>

#pragma comment(lib, "ole32.lib")

namespace {
void PrintUsage() {
  std::cout << "FocusLabHelperNative.exe [--self-test] [--status-fixture] [--revoke] [--port 47321] [--data-dir path]\n";
}
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  int argc = 0;
  wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  if (!argv) return 2;
  bool selfTest = false, statusFixture = false, revoke = false;
  uint16_t port = focuslab::native::kPort;
  std::wstring dataDirectory;
  for (int index = 1; index < argc; ++index) {
    const std::wstring argument = argv[index];
    if (argument == L"--self-test") selfTest = true;
    else if (argument == L"--status-fixture") statusFixture = true;
    else if (argument == L"--revoke") revoke = true;
    else if (argument == L"--help" || argument == L"-h") { PrintUsage(); LocalFree(argv); return 0; }
    else if (argument == L"--port" && index + 1 < argc) {
      try { port = static_cast<uint16_t>(std::stoul(argv[++index])); } catch (...) { std::cerr << "Invalid port\n"; return 2; }
    } else if (argument == L"--data-dir" && index + 1 < argc) dataDirectory = argv[++index];
    else { std::cerr << "Unknown argument\n"; PrintUsage(); LocalFree(argv); return 2; }
  }
  LocalFree(argv);
  if (selfTest) return focuslab::native::RunSelfTest();
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  focuslab::native::TokenStore tokens(dataDirectory);
  if (revoke) { tokens.Revoke(); CoUninitialize(); return 0; }
  if (statusFixture) {
    std::cout << "{\"ok\":true,\"requestId\":\"fixture\",\"data\":{\"protocol\":\"1.0\",\"version\":\"1.0.0\",\"platform\":\"win32\",\"paired\":"
              << (tokens.IsPaired() ? "true" : "false") << ",\"state\":\"idle\",\"stateRevision\":0,\"displayTopologyRevision\":\"fixture\",\"updatedAt\":\""
              << focuslab::native::IsoNow() << "\",\"displays\":[],\"activeOperation\":null}}\n";
    CoUninitialize(); return 0;
  }
  focuslab::native::WallpaperService wallpaper;
  focuslab::native::HelperService service(tokens, wallpaper);
  focuslab::native::HttpServer server(service, port);
  if (!server.Start()) {
    std::cerr << "FocusLab Helper could not bind 127.0.0.1:" << port << ": port_in_use\n";
    CoUninitialize(); return 2;
  }
  std::cout << "FocusLab native helper listening on http://127.0.0.1:" << port << "\n";
  server.Run();
  CoUninitialize();
  return 0;
}
