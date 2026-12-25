#pragma once

#include <windows.h>
#include <cstdint>
#include <string>
#include <vector>
#include <functional>

namespace focuslab::native {

enum class SurfaceMode { DComp, Layered };

struct Options {
  std::wstring mp4;
  std::wstring display = L"main";
  SurfaceMode surface = SurfaceMode::DComp;
  int durationSec = 0;
  std::wstring stopFile;
  std::wstring reportJson;
  bool probeOnly = false;
};

struct MonitorInfo {
  std::wstring device;
  std::wstring adapter;
  RECT rect{};
  RECT work{};
  UINT dpi = 96;
  bool primary = false;
  bool skipped = false;
  std::wstring skipReason;
};

struct ErrorInfo {
  std::wstring stage;
  HRESULT hr = S_OK;
  DWORD win32 = ERROR_SUCCESS;
  std::wstring message;
};

struct Diagnostics {
  std::wstring osBuild;
  DWORD progmanExStyle = 0;
  bool raisedDesktop = false;
  std::wstring surfaceMode = L"dcomp";
  HWND hostHwnd = nullptr;
  HWND defViewHwnd = nullptr;
  HWND workerWHwnd = nullptr;
  HWND childHwnd = nullptr;
  bool zOrderValid = false;
  RECT monitorRect{};
  std::wstring monitorDevice;
  UINT dpi = 96;
  uint32_t videoWidth = 0;
  uint32_t videoHeight = 0;
  double durationSec = 0;
  std::wstring gpuAdapter;
  uint64_t framesPresented = 0;
  bool multithreadProtected = false;
  uint64_t firstFrameMs = 0;
  uint64_t loopCount = 0;
  uint64_t explorerRebuilds = 0;
  bool exitRestored = false;
  std::wstring exitReason;
  ErrorInfo error;
  std::vector<std::wstring> skippedAdapters;
  std::vector<std::wstring> hierarchy;
};

const wchar_t* SurfaceModeName(SurfaceMode mode) noexcept;
std::wstring FormatHresult(HRESULT hr);
std::wstring Win32Message(DWORD error);
std::wstring WindowClass(HWND hwnd);
std::wstring WindowHandle(HWND hwnd);
std::wstring GetOsBuild();

class DesktopHost final {
 public:
  using RebuildCallback = std::function<void()>;
  DesktopHost() = default;
  ~DesktopHost();
  DesktopHost(const DesktopHost&) = delete;
  DesktopHost& operator=(const DesktopHost&) = delete;

  bool EnumerateMonitors(std::vector<MonitorInfo>& out, std::vector<std::wstring>& skipped);
  bool SelectMonitor(const std::wstring& selector, MonitorInfo& out,
                     std::vector<std::wstring>& skipped);
  bool Probe(Diagnostics& diag, const MonitorInfo* monitor = nullptr);
  bool Create(const MonitorInfo& monitor, SurfaceMode mode, Diagnostics& diag);
  bool Rebind(Diagnostics& diag);
  void Destroy(Diagnostics& diag);
  HWND Window() const noexcept { return child_; }
  bool IsMounted() const noexcept;
  void SetRebuildCallback(RebuildCallback callback) noexcept { rebuildCallback_ = callback; }
  void Pump(UINT message, WPARAM wParam, LPARAM lParam);

 private:
  bool ResolveTree(Diagnostics& diag);
  bool CreateMessageWindow();
  bool CreateChildWindow(const MonitorInfo& monitor, SurfaceMode mode, Diagnostics& diag);
  static LRESULT CALLBACK ChildProc(HWND, UINT, WPARAM, LPARAM);
  static LRESULT CALLBACK MessageProc(HWND, UINT, WPARAM, LPARAM);
  static BOOL CALLBACK MonitorEnumProc(HMONITOR, HDC, LPRECT, LPARAM);
  static bool IsVirtualAdapter(const std::wstring& adapter, std::wstring& reason);
  static DesktopHost* FromWindow(HWND hwnd);

  HWND progman_ = nullptr;
  HWND defView_ = nullptr;
  HWND worker_ = nullptr;
  HWND hostParent_ = nullptr;
  HWND child_ = nullptr;
  HWND messageWindow_ = nullptr;
  MonitorInfo monitor_{};
  SurfaceMode mode_ = SurfaceMode::DComp;
  RebuildCallback rebuildCallback_ = nullptr;
  bool raised_ = false;
  bool messageClassRegistered_ = false;
  UINT taskbarCreated_ = 0;
};

}  // namespace focuslab::native
