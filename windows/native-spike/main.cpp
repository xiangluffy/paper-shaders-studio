#include "spike.h"
#include "MediaPlayer.h"

#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <propvarutil.h>
#include <dxgi.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <wrl/client.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <thread>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "propsys.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "oleaut32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "dxgi.lib")
#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "dcomp.lib")

using Microsoft::WRL::ComPtr;
using focuslab::native::DesktopHost;
using focuslab::native::Diagnostics;
using focuslab::native::ErrorInfo;
using focuslab::native::MediaPlayer;
using focuslab::native::MonitorInfo;
using focuslab::native::Options;
using focuslab::native::PlayerConfig;
using focuslab::native::PlayerEvent;
using focuslab::native::SurfaceMode;
using focuslab::native::SurfaceTarget;

namespace {

std::string Narrow(const std::wstring& value) {
  if (value.empty()) return {};
  int length = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()),
                                  nullptr, 0, nullptr, nullptr);
  std::string output(static_cast<size_t>(length), '\0');
  WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), output.data(),
                      length, nullptr, nullptr);
  return output;
}

std::string JsonEscape(const std::wstring& value) {
  const auto utf8 = Narrow(value);
  std::ostringstream output;
  output << '"';
  for (unsigned char ch : utf8) {
    switch (ch) {
      case '"': output << "\\\""; break;
      case '\\': output << "\\\\"; break;
      case '\b': output << "\\b"; break;
      case '\f': output << "\\f"; break;
      case '\n': output << "\\n"; break;
      case '\r': output << "\\r"; break;
      case '\t': output << "\\t"; break;
      default:
        if (ch < 0x20) output << "\\u" << std::hex << std::setw(4) << std::setfill('0')
                             << static_cast<int>(ch) << std::dec;
        else output << static_cast<char>(ch);
    }
  }
  output << '"';
  return output.str();
}

std::string JsonBool(bool value) { return value ? "true" : "false"; }

std::wstring Utf8ToWide(const std::string& value) {
  if (value.empty()) return {};
  const int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0);
  if (length <= 0) return L"<invalid UTF-8 diagnostic>";
  std::wstring output(static_cast<size_t>(length), L'\0');
  MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), output.data(), length);
  return output;
}

std::wstring StageName(uint32_t stage) {
  switch (stage) {
    case 20: return L"device";
    case 30: return L"swapchain";
    case 40: return L"dcomp";
    case 50: return L"media_open";
    case 60: return L"media_open";
    case 70: return L"transfer";
    case 80: return L"present";
    default: return L"helper_error";
  }
}

std::string JsonRect(const RECT& rect) {
  std::ostringstream output;
  output << "{\"left\":" << rect.left << ",\"top\":" << rect.top
         << ",\"right\":" << rect.right << ",\"bottom\":" << rect.bottom << '}';
  return output.str();
}

std::wstring ArgValue(int& index, int argc, wchar_t** argv) {
  if (index + 1 >= argc) return {};
  return argv[++index];
}

bool ParseOptions(int argc, wchar_t** argv, Options& options, std::wstring& error) {
  for (int i = 1; i < argc; ++i) {
    const std::wstring arg = argv[i];
    if (arg == L"--mp4") options.mp4 = ArgValue(i, argc, argv);
    else if (arg == L"--display") options.display = ArgValue(i, argc, argv);
    else if (arg == L"--surface") {
      const auto value = ArgValue(i, argc, argv);
      if (value == L"dcomp") options.surface = SurfaceMode::DComp;
      else if (value == L"layered") options.surface = SurfaceMode::Layered;
      else { error = L"--surface must be dcomp or layered"; return false; }
    } else if (arg == L"--duration-sec") {
      const auto value = ArgValue(i, argc, argv);
      try { options.durationSec = std::stoi(value); } catch (...) { error = L"invalid duration"; return false; }
    } else if (arg == L"--stop-file") options.stopFile = ArgValue(i, argc, argv);
    else if (arg == L"--report-json") options.reportJson = ArgValue(i, argc, argv);
    else if (arg == L"--probe-only") options.probeOnly = true;
    else if (arg == L"--help" || arg == L"-h") {
      std::wcout << L"FocusLabWinLiveSpike.exe --mp4 <path> [--display main|<device>] "
                    L"[--surface dcomp|layered] [--duration-sec n] [--stop-file path] "
                    L"[--report-json path] [--probe-only]\n";
      return false;
    } else { error = L"unknown argument: " + arg; return false; }
  }
  if (!options.probeOnly && options.mp4.empty()) { error = L"--mp4 is required unless --probe-only"; return false; }
  return true;
}

void SetError(Diagnostics& diag, const std::wstring& stage, HRESULT hr,
              const std::wstring& message = {}) {
  if (diag.error.hr != S_OK) return;
  diag.error.stage = stage;
  diag.error.hr = hr;
  diag.error.win32 = GetLastError();
  diag.error.message = message.empty() ? focuslab::native::Win32Message(diag.error.win32) : message;
}

bool FileExists(const std::wstring& path) {
  if (path.empty()) return false;
  const DWORD attrs = GetFileAttributesW(path.c_str());
  return attrs != INVALID_FILE_ATTRIBUTES && !(attrs & FILE_ATTRIBUTE_DIRECTORY);
}

bool ProbeMedia(const std::wstring& path, Diagnostics& diag) {
  if (!FileExists(path)) { SetError(diag, L"media_open", HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)); return false; }
  ComPtr<IMFSourceReader> reader;
  HRESULT hr = MFCreateSourceReaderFromURL(path.c_str(), nullptr, &reader);
  if (FAILED(hr)) { SetError(diag, L"media_open", hr, L"MFCreateSourceReaderFromURL"); return false; }
  ComPtr<IMFMediaType> type;
  hr = reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &type);
  if (SUCCEEDED(hr)) {
    UINT32 width = 0, height = 0;
    if (SUCCEEDED(MFGetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, &width, &height))) {
      diag.videoWidth = width; diag.videoHeight = height;
    }
  }
  PROPVARIANT duration;
  PropVariantInit(&duration);
  hr = reader->GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE,
                                        MF_PD_DURATION, &duration);
  if (SUCCEEDED(hr) && duration.vt == VT_UI8) diag.durationSec = static_cast<double>(duration.uhVal.QuadPart) / 10000000.0;
  PropVariantClear(&duration);
  return true;
}

void ProbeGpu(Diagnostics& diag) {
  ComPtr<IDXGIFactory1> factory;
  if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return;
  for (UINT i = 0;; ++i) {
    ComPtr<IDXGIAdapter1> adapter;
    if (factory->EnumAdapters1(i, &adapter) == DXGI_ERROR_NOT_FOUND) break;
    DXGI_ADAPTER_DESC1 description{};
    if (SUCCEEDED(adapter->GetDesc1(&description)) && !(description.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)) {
      diag.gpuAdapter = description.Description;
      break;
    }
  }
  if (diag.gpuAdapter.empty()) diag.gpuAdapter = L"software/WARP or unavailable";
}

std::string ToJson(const Diagnostics& diag) {
  std::ostringstream out;
  out << "{\n"
      << "  \"osBuild\": " << JsonEscape(diag.osBuild) << ",\n"
      << "  \"progmanExStyle\": " << diag.progmanExStyle << ",\n"
      << "  \"raisedDesktop\": " << JsonBool(diag.raisedDesktop) << ",\n"
      << "  \"surfaceMode\": " << JsonEscape(diag.surfaceMode) << ",\n"
      << "  \"hostHwnd\": " << JsonEscape(focuslab::native::WindowHandle(diag.hostHwnd)) << ",\n"
      << "  \"defViewHwnd\": " << JsonEscape(focuslab::native::WindowHandle(diag.defViewHwnd)) << ",\n"
      << "  \"workerWHwnd\": " << JsonEscape(focuslab::native::WindowHandle(diag.workerWHwnd)) << ",\n"
      << "  \"childHwnd\": " << JsonEscape(focuslab::native::WindowHandle(diag.childHwnd)) << ",\n"
      << "  \"zOrderValid\": " << JsonBool(diag.zOrderValid) << ",\n"
      << "  \"monitorRect\": " << JsonRect(diag.monitorRect) << ",\n"
      << "  \"monitorDevice\": " << JsonEscape(diag.monitorDevice) << ",\n"
      << "  \"dpi\": " << diag.dpi << ",\n"
      << "  \"videoWidth\": " << diag.videoWidth << ",\n"
      << "  \"videoHeight\": " << diag.videoHeight << ",\n"
      << "  \"durationSec\": " << std::fixed << std::setprecision(3) << diag.durationSec << ",\n"
      << "  \"gpuAdapter\": " << JsonEscape(diag.gpuAdapter) << ",\n"
      << "  \"framesPresented\": " << diag.framesPresented << ",\n"
      << "  \"multithreadProtected\": " << JsonBool(diag.multithreadProtected) << ",\n"
      << "  \"firstFrameMs\": " << diag.firstFrameMs << ",\n"
      << "  \"loopCount\": " << diag.loopCount << ",\n"
      << "  \"explorerRebuilds\": " << diag.explorerRebuilds << ",\n"
      << "  \"exitRestored\": " << JsonBool(diag.exitRestored) << ",\n"
      << "  \"exitReason\": " << JsonEscape(diag.exitReason) << ",\n"
      << "  \"errorStage\": " << JsonEscape(diag.error.stage) << ",\n"
      << "  \"errorHresult\": " << JsonEscape(focuslab::native::FormatHresult(diag.error.hr)) << ",\n"
      << "  \"errorWin32\": " << diag.error.win32 << ",\n"
      << "  \"errorMessage\": " << JsonEscape(diag.error.message) << ",\n"
      << "  \"skippedAdapters\": [";
  for (size_t i = 0; i < diag.skippedAdapters.size(); ++i) {
    if (i) out << ','; out << JsonEscape(diag.skippedAdapters[i]);
  }
  out << "]\n}\n";
  return out.str();
}

bool WriteReport(const std::wstring& path, const Diagnostics& diag) {
  if (path.empty()) return true;
  const std::string json = ToJson(diag);
  HANDLE handle = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS,
                              FILE_ATTRIBUTE_NORMAL, nullptr);
  if (handle == INVALID_HANDLE_VALUE) return false;
  DWORD written = 0;
  const BOOL wrote = WriteFile(handle, json.data(), static_cast<DWORD>(json.size()), &written, nullptr);
  FlushFileBuffers(handle);
  CloseHandle(handle);
  return wrote && written == json.size();
}

volatile bool g_rebindRequested = false;
void OnExplorerRebuild() { g_rebindRequested = true; }

}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  int argc = 0;
  wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  Options options;
  std::wstring parseError;
  const bool parsed = ParseOptions(argc, argv, options, parseError);
  if (argv) LocalFree(argv);
  if (!parsed) { if (!parseError.empty()) std::wcerr << parseError << L"\n"; return parseError.empty() ? 0 : 2; }

  Diagnostics diag;
  diag.osBuild = focuslab::native::GetOsBuild();
  diag.surfaceMode = focuslab::native::SurfaceModeName(options.surface);
  const HRESULT comHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  if (FAILED(comHr) && comHr != RPC_E_CHANGED_MODE) { SetError(diag, L"host_create", comHr, L"CoInitializeEx"); WriteReport(options.reportJson, diag); return 3; }
  const HRESULT mfHr = MFStartup(MF_VERSION, MFSTARTUP_FULL);
  if (FAILED(mfHr)) { SetError(diag, L"media_open", mfHr, L"MFStartup"); WriteReport(options.reportJson, diag); CoUninitialize(); return 3; }

  DesktopHost host;
  host.SetRebuildCallback(&OnExplorerRebuild);
  std::vector<MonitorInfo> monitors;
  std::vector<std::wstring> skipped;
  if (!host.EnumerateMonitors(monitors, skipped)) SetError(diag, L"monitor_enum", HRESULT_FROM_WIN32(GetLastError()));
  diag.skippedAdapters = skipped;
  MonitorInfo monitor;
  const bool monitorSelected = host.SelectMonitor(options.display, monitor, skipped);
  if (monitorSelected) {
    diag.monitorRect = monitor.rect; diag.monitorDevice = monitor.device; diag.dpi = monitor.dpi;
  }
  host.Probe(diag, monitor.device.empty() ? nullptr : &monitor);
  diag.skippedAdapters = skipped;
  ProbeGpu(diag);
  diag.surfaceMode = focuslab::native::SurfaceModeName(options.surface);
  if (!monitorSelected) SetError(diag, L"monitor_enum", HRESULT_FROM_WIN32(ERROR_NOT_FOUND), L"requested display not found");
  if (!options.mp4.empty()) ProbeMedia(options.mp4, diag);

  if (options.probeOnly) {
    diag.exitReason = L"probe-only"; diag.exitRestored = true;
    WriteReport(options.reportJson, diag);
    std::cout << ToJson(diag);
    // Headless Actions runners may not expose an interactive Explorer desktop;
    // the report preserves that stage error while probe-only remains a valid
    // diagnostic smoke invocation.
    MFShutdown(); CoUninitialize(); return 0;
  }
  if (diag.error.hr != S_OK || monitor.device.empty()) {
    diag.exitReason = L"initialization-failed"; WriteReport(options.reportJson, diag);
    MFShutdown(); CoUninitialize(); return 4;
  }
  if (!host.Create(monitor, options.surface, diag)) {
    if (diag.error.hr == S_OK) SetError(diag, L"host_mount", HRESULT_FROM_WIN32(GetLastError()));
    host.Destroy(diag); diag.exitReason = L"host-create-failed"; diag.exitRestored = true;
    WriteReport(options.reportJson, diag); MFShutdown(); CoUninitialize(); return 5;
  }

  PlayerConfig config;
  config.hostWindow = host.Window();
  config.width = static_cast<uint32_t>((std::max)(1L, monitor.rect.right - monitor.rect.left));
  config.height = static_cast<uint32_t>((std::max)(1L, monitor.rect.bottom - monitor.rect.top));
  config.surfaceTarget = options.surface == SurfaceMode::DComp ? SurfaceTarget::DComp : SurfaceTarget::Layered;
  MediaPlayer player;
  const ULONGLONG started = GetTickCount64();
  HRESULT playerInit = player.Initialize(config, [&](const PlayerEvent& event) {
    if (event.type == focuslab::native::EventType::FirstFrame && diag.firstFrameMs == 0)
      diag.firstFrameMs = static_cast<uint64_t>(GetTickCount64() - started);
    if (event.type == focuslab::native::EventType::LoadedMetadata || event.type == focuslab::native::EventType::FirstFrame) {
      diag.videoWidth = player.VideoWidth(); diag.videoHeight = player.VideoHeight(); diag.durationSec = player.Duration();
    }
    if (event.type == focuslab::native::EventType::LoopWrap) diag.loopCount = event.loopWrapCount;
    if (event.type == focuslab::native::EventType::Error && diag.error.hr == S_OK) {
      diag.error.stage = StageName(event.stage); diag.error.hr = event.hr; diag.error.message = Utf8ToWide(event.detail);
    }
  });
  if (FAILED(playerInit)) {
    SetError(diag, L"device", playerInit, L"MediaPlayer.Initialize");
    diag.exitReason = L"error";
    host.Destroy(diag);
    diag.exitReason = L"error";
    diag.exitRestored = true;
    WriteReport(options.reportJson, diag);
    MFShutdown(); CoUninitialize(); return 6;
  }
  HRESULT hr = player.Open(options.mp4);
  if (FAILED(hr)) SetError(diag, L"media_open", hr, L"MediaPlayer.Open");
  if (SUCCEEDED(hr)) hr = player.Play();
  if (FAILED(hr)) SetError(diag, L"playback_start", hr, L"MediaPlayer.Play");

  bool running = SUCCEEDED(hr);
  ULONGLONG lastRebindAttempt = 0;
  ULONGLONG unhealthySince = 0;
  bool rebindPending = false;
  const DWORD mainThreadId = GetCurrentThreadId();
  std::atomic<bool> mainExited{false};
  std::thread watchdog;
  if (options.durationSec > 0 || !options.stopFile.empty()) {
    MSG queuePrime{};
    PeekMessageW(&queuePrime, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
    watchdog = std::thread([&, mainThreadId] {
      bool quitPosted = false;
      ULONGLONG quitAt = 0;
      while (!mainExited.load(std::memory_order_acquire)) {
        const ULONGLONG now = GetTickCount64();
        const bool durationExpired = options.durationSec > 0 && now - started > (static_cast<ULONGLONG>(options.durationSec) + 5ULL) * 1000ULL;
        const bool stopExpired = !options.stopFile.empty() && FileExists(options.stopFile);
        if ((durationExpired || stopExpired) && !quitPosted) {
          if (PostThreadMessageW(mainThreadId, WM_QUIT, 0, 0)) { quitPosted = true; quitAt = now; }
        } else if (quitPosted && now - quitAt > 2000ULL && !mainExited.load(std::memory_order_acquire)) {
          Diagnostics forced;
          forced.osBuild = focuslab::native::GetOsBuild();
          forced.surfaceMode = focuslab::native::SurfaceModeName(options.surface);
          forced.exitReason = L"watchdog_timeout";
          forced.error.stage = L"watchdog";
          forced.error.hr = HRESULT_FROM_WIN32(ERROR_TIMEOUT);
          forced.error.win32 = ERROR_TIMEOUT;
          forced.error.message = L"watchdog forced exit after main thread did not stop";
          WriteReport(options.reportJson, forced);
          ExitProcess(7);
        }
        Sleep(100);
      }
    });
  }
  while (running) {
    MSG message;
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
      if (message.message == WM_QUIT) { diag.exitReason = L"quit"; running = false; break; }
      host.Pump(message.message, message.wParam, message.lParam);
      TranslateMessage(&message); DispatchMessageW(&message);
    }
    const HRESULT tickHr = player.Tick();
    if (FAILED(tickHr) && tickHr != S_FALSE && diag.error.hr == S_OK) SetError(diag, L"transfer", tickHr, L"MediaPlayer.Tick");
    const ULONGLONG now = GetTickCount64();
    if ((g_rebindRequested || !host.IsMounted() || rebindPending) && now - lastRebindAttempt >= 250ULL) {
      g_rebindRequested = false;
      lastRebindAttempt = now;
      Diagnostics rebindDiagnostics;
      if (!host.Rebind(rebindDiagnostics)) {
        if (!unhealthySince) unhealthySince = now;
        rebindPending = true;
        if (now - unhealthySince >= 5000ULL) {
          SetError(diag, L"desktop_watchdog", HRESULT_FROM_WIN32(ERROR_TIMEOUT), L"desktop host did not recover within 5 seconds");
          diag.exitReason = L"error"; running = false;
        }
      } else {
        diag.hostHwnd = rebindDiagnostics.hostHwnd; diag.defViewHwnd = rebindDiagnostics.defViewHwnd; diag.workerWHwnd = rebindDiagnostics.workerWHwnd;
        diag.childHwnd = rebindDiagnostics.childHwnd; diag.zOrderValid = rebindDiagnostics.zOrderValid; diag.monitorRect = rebindDiagnostics.monitorRect;
        diag.monitorDevice = rebindDiagnostics.monitorDevice; diag.dpi = rebindDiagnostics.dpi; diag.raisedDesktop = rebindDiagnostics.raisedDesktop;
        diag.progmanExStyle = rebindDiagnostics.progmanExStyle; diag.hierarchy = rebindDiagnostics.hierarchy;
        const HRESULT bindHr = player.BindSurface(host.Window(), options.surface == SurfaceMode::DComp ? SurfaceTarget::DComp : SurfaceTarget::Layered);
        if (FAILED(bindHr)) {
          rebindPending = true;
          if (!unhealthySince) unhealthySince = now;
          if (now - unhealthySince >= 5000ULL) { SetError(diag, L"desktop_watchdog", bindHr, L"MediaPlayer.BindSurface did not recover"); diag.exitReason = L"error"; running = false; }
        } else { unhealthySince = 0; rebindPending = false; ++diag.explorerRebuilds; }
      }
    }
    if (!options.stopFile.empty() && FileExists(options.stopFile)) { diag.exitReason = L"stop-file"; running = false; }
    if (options.durationSec > 0 && GetTickCount64() - started >= static_cast<ULONGLONG>(options.durationSec) * 1000ULL) { diag.exitReason = L"duration"; running = false; }
    if (!player.HasFirstFrame() && GetTickCount64() - started >= 10000ULL) {
      SetError(diag, L"first_frame_timeout", HRESULT_FROM_WIN32(ERROR_TIMEOUT), L"no video frame within 10 seconds");
      diag.exitReason = L"first-frame-timeout"; running = false;
    }
    if (diag.error.hr != S_OK) running = false;
    Sleep(8);
  }
  if (diag.exitReason.empty()) diag.exitReason = L"completed";
  diag.videoWidth = player.VideoWidth(); diag.videoHeight = player.VideoHeight();
  diag.durationSec = player.Duration() > 0 ? player.Duration() : diag.durationSec;
  diag.loopCount = player.LoopWrapCount();
  diag.framesPresented = player.FramesPresented();
  diag.multithreadProtected = player.MultithreadProtected();
  if (!player.GpuAdapter().empty()) diag.gpuAdapter = Utf8ToWide(player.GpuAdapter());
  if (diag.error.hr != S_OK) diag.exitReason = L"error";
  player.Stop();
  player.Shutdown();
  const HWND savedHostHwnd = diag.hostHwnd;
  const HWND savedChildHwnd = diag.childHwnd;
  const std::wstring savedExitReason = diag.exitReason;
  host.Destroy(diag);
  diag.hostHwnd = savedHostHwnd;
  diag.childHwnd = savedChildHwnd;
  diag.exitReason = savedExitReason;
  diag.exitRestored = !IsWindow(savedChildHwnd);
  WriteReport(options.reportJson, diag);
  mainExited.store(true, std::memory_order_release);
  if (watchdog.joinable()) watchdog.join();
  MFShutdown();
  CoUninitialize();
  return diag.error.hr == S_OK ? 0 : 6;
}
