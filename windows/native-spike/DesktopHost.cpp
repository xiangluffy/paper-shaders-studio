#include "spike.h"
#include <algorithm>
#include <string_view>

#pragma comment(lib, "user32.lib")

namespace focuslab::native {
namespace {
constexpr UINT kSpawnWorkerW = 0x052C;
constexpr DWORD kChildStyle = WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
constexpr DWORD kBaseExStyle = WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
struct MonitorContext { std::vector<MonitorInfo>* out; std::vector<std::wstring>* skipped; };
std::wstring Trim(const wchar_t* value) { if (!value) return {}; std::wstring result(value); while (!result.empty() && (result.back() == L' ' || result.back() == L'\0')) result.pop_back(); return result; }
bool VirtualName(std::wstring_view value, std::wstring& reason) { for (const auto needle : {L"MuMu", L"GameViewer", L"Virtual Display", L"Virtual Monitor", L"Remote Display"}) if (value.find(needle) != std::wstring_view::npos) { reason = L"virtual/emulator/remote adapter filtered"; return true; } return false; }
bool Descendant(HWND child, HWND ancestor) { for (HWND current = child; current; current = GetParent(current)) if (current == ancestor) return true; return false; }
POINT ParentPoint(HWND parent, LONG x, LONG y) { POINT p{x, y}; if (parent) ScreenToClient(parent, &p); return p; }
}

DesktopHost::~DesktopHost() { Diagnostics d; Destroy(d); if (messageWindow_) DestroyWindow(messageWindow_); if (messageClassRegistered_) UnregisterClassW(L"FocusLab.DesktopHost.Message", GetModuleHandleW(nullptr)); }
DesktopHost* DesktopHost::FromWindow(HWND window) { return reinterpret_cast<DesktopHost*>(GetWindowLongPtrW(window, GWLP_USERDATA)); }
bool DesktopHost::IsMounted() const noexcept {
  return child_ && hostParent_ && defView_ && IsWindow(child_) && IsWindow(hostParent_) && IsWindow(defView_) &&
         GetParent(child_) == hostParent_ && (!raised_ || GetWindow(defView_, GW_HWNDNEXT) == child_);
}

BOOL CALLBACK DesktopHost::MonitorEnumProc(HMONITOR monitor, HDC, LPRECT, LPARAM parameter) {
  auto* context = reinterpret_cast<MonitorContext*>(parameter); MONITORINFOEXW info{}; info.cbSize = sizeof(info); if (!GetMonitorInfoW(monitor, &info)) return TRUE;
  const std::wstring device = Trim(info.szDevice); std::wstring reason; if (VirtualName(device, reason)) { context->skipped->push_back(device + L": " + reason); return TRUE; }
  UINT dpi = 96; using GetDpiForMonitorFn = HRESULT(WINAPI*)(HMONITOR, int, UINT*, UINT*); HMODULE shcore = LoadLibraryW(L"Shcore.dll");
  if (shcore) { const auto getDpi = reinterpret_cast<GetDpiForMonitorFn>(GetProcAddress(shcore, "GetDpiForMonitor")); UINT x = 96, y = 96; if (getDpi && SUCCEEDED(getDpi(monitor, 0, &x, &y)) && x) dpi = x; FreeLibrary(shcore); }
  DEVMODEW mode{}; mode.dmSize = sizeof(mode); MONITORINFOEXW physical = info; if (EnumDisplaySettingsW(device.c_str(), ENUM_CURRENT_SETTINGS, &mode)) { physical.rcMonitor.right = physical.rcMonitor.left + static_cast<LONG>(mode.dmPelsWidth); physical.rcMonitor.bottom = physical.rcMonitor.top + static_cast<LONG>(mode.dmPelsHeight); }
  MonitorInfo output; output.device = device; output.adapter = device; output.rect = physical.rcMonitor; output.work = physical.rcWork; output.dpi = dpi; output.primary = (info.dwFlags & MONITORINFOF_PRIMARY) != 0; context->out->push_back(std::move(output)); return TRUE;
}
bool DesktopHost::IsVirtualAdapter(const std::wstring& adapter, std::wstring& reason) { return VirtualName(adapter, reason); }
bool DesktopHost::EnumerateMonitors(std::vector<MonitorInfo>& output, std::vector<std::wstring>& skipped) {
  output.clear(); skipped.clear(); using SetDpiContextFn = DPI_AWARENESS_CONTEXT(WINAPI*)(DPI_AWARENESS_CONTEXT); const auto setDpi = reinterpret_cast<SetDpiContextFn>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "SetThreadDpiAwarenessContext")); const auto previous = setDpi ? setDpi(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) : nullptr; MonitorContext context{&output, &skipped}; const BOOL success = EnumDisplayMonitors(nullptr, nullptr, &MonitorEnumProc, reinterpret_cast<LPARAM>(&context)); if (setDpi && previous) setDpi(previous); if (!success) return false; std::sort(output.begin(), output.end(), [](const auto& a, const auto& b) { return a.device < b.device; }); return !output.empty();
}
bool DesktopHost::SelectMonitor(const std::wstring& selector, MonitorInfo& output, std::vector<std::wstring>& skipped) { std::vector<MonitorInfo> all; if (!EnumerateMonitors(all, skipped)) return false; const auto selected = (selector.empty() || selector == L"main" || selector == L"all") ? std::find_if(all.begin(), all.end(), [](const auto& monitor) { return monitor.primary; }) : std::find_if(all.begin(), all.end(), [&](const auto& monitor) { return monitor.device == selector; }); if (selected == all.end()) return false; output = *selected; return true; }

bool DesktopHost::ResolveTree(Diagnostics& diagnostics) {
  progman_ = FindWindowW(L"Progman", nullptr); if (!progman_) { diagnostics.error = {L"workerw_locate", E_FAIL, GetLastError(), L"Progman not found"}; return false; }
  diagnostics.progmanExStyle = static_cast<DWORD>(GetWindowLongPtrW(progman_, GWL_EXSTYLE)); DWORD_PTR result = 0; SendMessageTimeoutW(progman_, kSpawnWorkerW, 0x0D, 0x01, SMTO_ABORTIFHUNG, 1000, &result);
  defView_ = FindWindowExW(progman_, nullptr, L"SHELLDLL_DefView", nullptr);
  if (defView_) { raised_ = true; hostParent_ = progman_; worker_ = FindWindowExW(progman_, nullptr, L"WorkerW", nullptr); if (!worker_) worker_ = FindWindowExW(progman_, defView_, L"WorkerW", nullptr); }
  else { raised_ = false; for (HWND current = nullptr; (current = FindWindowExW(nullptr, current, L"WorkerW", nullptr));) { HWND candidate = FindWindowExW(current, nullptr, L"SHELLDLL_DefView", nullptr); if (!candidate) continue; defView_ = candidate; worker_ = FindWindowExW(nullptr, current, L"WorkerW", nullptr); if (!worker_) worker_ = current; hostParent_ = worker_; break; } }
  if (!defView_ || !hostParent_) { diagnostics.error = {L"workerw_locate", E_FAIL, GetLastError(), L"SHELLDLL_DefView/WorkerW not found"}; return false; }
  diagnostics.defViewHwnd = defView_; diagnostics.workerWHwnd = worker_; diagnostics.hostHwnd = hostParent_; diagnostics.raisedDesktop = raised_; diagnostics.hierarchy = {L"Progman=" + WindowHandle(progman_), L"SHELLDLL_DefView=" + WindowHandle(defView_), L"WorkerW=" + WindowHandle(worker_), L"hostParent=" + WindowHandle(hostParent_)}; return true;
}
bool DesktopHost::Probe(Diagnostics& diagnostics, const MonitorInfo* monitor) { diagnostics = Diagnostics{}; diagnostics.osBuild = GetOsBuild(); diagnostics.surfaceMode = SurfaceModeName(mode_); if (!ResolveTree(diagnostics)) return false; if (monitor) { diagnostics.monitorRect = monitor->rect; diagnostics.monitorDevice = monitor->device; diagnostics.dpi = monitor->dpi; } const bool classicTree = IsWindow(defView_) && IsWindow(worker_); diagnostics.zOrderValid = IsWindow(defView_) && IsWindow(hostParent_) && (raised_ ? GetParent(defView_) == progman_ : classicTree); if (!diagnostics.zOrderValid) diagnostics.error = {L"workerw_locate", E_FAIL, ERROR_INVALID_WINDOW_HANDLE, L"desktop hierarchy invalid"}; return diagnostics.zOrderValid; }

bool DesktopHost::CreateMessageWindow() { if (messageWindow_) return true; const auto instance = GetModuleHandleW(nullptr); if (!messageClassRegistered_) { WNDCLASSW windowClass{}; windowClass.lpfnWndProc = MessageProc; windowClass.hInstance = instance; windowClass.lpszClassName = L"FocusLab.DesktopHost.Message"; if (!RegisterClassW(&windowClass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false; messageClassRegistered_ = true; taskbarCreated_ = RegisterWindowMessageW(L"TaskbarCreated"); } messageWindow_ = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, L"FocusLab.DesktopHost.Message", L"FocusLab host rebind", 0, -32000, -32000, 1, 1, nullptr, nullptr, instance, this); return messageWindow_ != nullptr; }
bool DesktopHost::CreateChildWindow(const MonitorInfo& monitor, SurfaceMode mode, Diagnostics& diagnostics) {
  if (!CreateMessageWindow()) { diagnostics.error = {L"host_create", E_FAIL, GetLastError(), L"TaskbarCreated message window failed"}; return false; }
  static bool registered = false; constexpr wchar_t className[] = L"FocusLab.DesktopHost.Surface"; if (!registered) { WNDCLASSW windowClass{}; windowClass.lpfnWndProc = ChildProc; windowClass.hInstance = GetModuleHandleW(nullptr); windowClass.lpszClassName = className; if (!RegisterClassW(&windowClass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false; registered = true; }
  auto fail = [&](const wchar_t* api, DWORD error) { diagnostics.error = {L"host_mount", HRESULT_FROM_WIN32(error ? error : ERROR_FUNCTION_FAILED), error ? error : ERROR_FUNCTION_FAILED, std::wstring(api) + L" failed"}; };
  const DWORD exStyle = kBaseExStyle | WS_EX_LAYERED | (mode == SurfaceMode::DComp ? WS_EX_NOREDIRECTIONBITMAP : 0);
  if (mode == SurfaceMode::Layered) {
    SetLastError(ERROR_SUCCESS);
    child_ = CreateWindowExW(exStyle, className, L"FocusLab desktop media surface", WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
                             0, 0, 1, 1, nullptr, nullptr, GetModuleHandleW(nullptr), this);
    if (!child_) { fail(L"CreateWindowExW(layered popup)", GetLastError()); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetLayeredWindowAttributes(child_, 0, 255, LWA_ALPHA)) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetLayeredWindowAttributes", error); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetParent(child_, hostParent_)) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetParent(layered)", error); return false; }
    SetLastError(ERROR_SUCCESS);
    const LONG_PTR oldStyle = GetWindowLongPtrW(child_, GWL_STYLE);
    if (oldStyle == 0 && GetLastError() != ERROR_SUCCESS) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"GetWindowLongPtrW", error); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetWindowLongPtrW(child_, GWL_STYLE, (oldStyle & ~static_cast<LONG_PTR>(WS_POPUP)) | WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN) && GetLastError() != ERROR_SUCCESS) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetWindowLongPtrW", error); return false; }
  } else {
    SetLastError(ERROR_SUCCESS);
    child_ = CreateWindowExW(exStyle, className, L"FocusLab desktop media surface", WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN, 0, 0, 1, 1, nullptr, nullptr, GetModuleHandleW(nullptr), this);
    if (!child_) { fail(L"CreateWindowExW(dcomp child)", GetLastError()); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetLayeredWindowAttributes(child_, 0, 255, LWA_ALPHA)) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetLayeredWindowAttributes(dcomp)", error); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetParent(child_, hostParent_)) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetParent(dcomp)", error); return false; }
    SetLastError(ERROR_SUCCESS);
    const LONG_PTR oldStyle = GetWindowLongPtrW(child_, GWL_STYLE);
    if (oldStyle == 0 && GetLastError() != ERROR_SUCCESS) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"GetWindowLongPtrW(dcomp)", error); return false; }
    SetLastError(ERROR_SUCCESS);
    if (!SetWindowLongPtrW(child_, GWL_STYLE, (oldStyle & ~static_cast<LONG_PTR>(WS_POPUP)) | WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN) && GetLastError() != ERROR_SUCCESS) { const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetWindowLongPtrW(dcomp)", error); return false; }
  }
  const POINT origin = ParentPoint(hostParent_, monitor.rect.left, monitor.rect.top); const HWND insertAfter = raised_ ? defView_ : HWND_TOP;
  SetLastError(ERROR_SUCCESS);
  if (!SetWindowPos(child_, insertAfter, origin.x, origin.y, monitor.rect.right - monitor.rect.left, monitor.rect.bottom - monitor.rect.top,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW | (mode == SurfaceMode::Layered ? SWP_FRAMECHANGED : 0))) {
    const DWORD error = GetLastError(); DestroyWindow(child_); child_ = nullptr; fail(L"SetWindowPos", error); return false;
  }
  monitor_ = monitor; mode_ = mode; diagnostics.hostHwnd = hostParent_; diagnostics.childHwnd = child_; diagnostics.monitorRect = monitor.rect; diagnostics.monitorDevice = monitor.device; diagnostics.dpi = monitor.dpi; diagnostics.zOrderValid = GetParent(child_) == hostParent_ && (!raised_ || GetWindow(defView_, GW_HWNDNEXT) == child_); if (!diagnostics.zOrderValid) diagnostics.error = {L"host_mount", E_FAIL, GetLastError(), L"host child z-order is not adjacent to SHELLDLL_DefView"}; return diagnostics.zOrderValid;
}
bool DesktopHost::Create(const MonitorInfo& monitor, SurfaceMode mode, Diagnostics& diagnostics) { Destroy(diagnostics); mode_ = mode; return Probe(diagnostics, &monitor) && CreateChildWindow(monitor, mode, diagnostics); }
bool DesktopHost::Rebind(Diagnostics& diagnostics) { if (monitor_.device.empty()) return false; MonitorInfo monitor; std::vector<std::wstring> skipped; if (!SelectMonitor(monitor_.device, monitor, skipped)) { diagnostics.error = {L"rebind-monitor", E_FAIL, ERROR_DEVICE_NOT_CONNECTED, L"selected monitor disappeared; refusing retarget"}; return false; } if (!ResolveTree(diagnostics)) return false; if (!child_ || !IsWindow(child_)) return CreateChildWindow(monitor, mode_, diagnostics); SetParent(child_, hostParent_); const POINT origin = ParentPoint(hostParent_, monitor.rect.left, monitor.rect.top); const HWND insertAfter = raised_ ? defView_ : HWND_TOP; if (!SetWindowPos(child_, insertAfter, origin.x, origin.y, monitor.rect.right - monitor.rect.left, monitor.rect.bottom - monitor.rect.top, SWP_NOACTIVATE | SWP_SHOWWINDOW)) return false; monitor_ = monitor; diagnostics.hostHwnd = hostParent_; diagnostics.defViewHwnd = defView_; diagnostics.workerWHwnd = worker_; diagnostics.childHwnd = child_; diagnostics.monitorRect = monitor.rect; diagnostics.monitorDevice = monitor.device; diagnostics.dpi = monitor.dpi; diagnostics.zOrderValid = GetParent(child_) == hostParent_ && (!raised_ || GetWindow(defView_, GW_HWNDNEXT) == child_); return diagnostics.zOrderValid; }
void DesktopHost::Destroy(Diagnostics& diagnostics) { if (child_) { DestroyWindow(child_); child_ = nullptr; } diagnostics.childHwnd = nullptr; diagnostics.hostHwnd = nullptr; diagnostics.exitRestored = true; diagnostics.exitReason = L"host destroyed"; }
void DesktopHost::Pump(UINT message, WPARAM, LPARAM) { if (message == taskbarCreated_ || message == WM_DISPLAYCHANGE || message == WM_SETTINGCHANGE) if (rebuildCallback_) rebuildCallback_(); }
LRESULT CALLBACK DesktopHost::MessageProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) { if (message == WM_NCCREATE) { const auto* create = reinterpret_cast<CREATESTRUCTW*>(lParam); SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(create->lpCreateParams)); } if (auto* self = FromWindow(window)) self->Pump(message, wParam, lParam); return DefWindowProcW(window, message, wParam, lParam); }
LRESULT CALLBACK DesktopHost::ChildProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) { if (message == WM_NCHITTEST) return HTTRANSPARENT; if (message == WM_MOUSEACTIVATE) return MA_NOACTIVATE; return DefWindowProcW(window, message, wParam, lParam); }
}  // namespace focuslab::native
