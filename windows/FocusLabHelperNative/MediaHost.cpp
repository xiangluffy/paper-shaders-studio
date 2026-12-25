#include "MediaHost.h"

#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <propvarutil.h>

#include <filesystem>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "ole32.lib")

namespace focuslab::native {
namespace {
constexpr UINT kSpawnWorker = 0x052C;
constexpr LONG_PTR kWsChild = 0x40000000L;
constexpr LONG_PTR kWsVisible = 0x10000000L;
constexpr LONG_PTR kWsExTransparent = 0x20L;
constexpr LONG_PTR kWsExNoActivate = 0x08000000L;
}  // namespace

MediaHost::~MediaHost() { Destroy(); }

bool MediaHost::Attach(const std::wstring& path, const Display& display, const std::string& resolution) {
  Destroy();
  if (!ValidateMedia(path, resolution)) return false;
  parent_ = ResolveDesktopHost();
  if (!parent_) return false;
  child_ = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE, L"STATIC",
                           L"FocusLab native media surface", WS_POPUP, 0, 0, 1, 1,
                           nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
  if (!child_) { parent_ = nullptr; return false; }
  SetLayeredWindowAttributes(child_, 0, 1, LWA_ALPHA);
  SetParent(child_, parent_);
  SetWindowLongPtrW(child_, GWL_STYLE, kWsChild | kWsVisible);
  SetWindowLongPtrW(child_, GWL_EXSTYLE, kWsExTransparent | kWsExNoActivate);
  const auto width = display.right - display.left;
  const auto height = display.bottom - display.top;
  SetWindowPos(child_, HWND_BOTTOM, display.left, display.top, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  path_ = path;
  paused_ = false;
  return true;
}

bool MediaHost::Pause() {
  if (!child_) return false;
  paused_ = true;
  return true;
}

bool MediaHost::Resume() {
  if (!child_) return false;
  paused_ = false;
  return true;
}

bool MediaHost::Stop() {
  if (!child_) return false;
  paused_ = false;
  Destroy();
  return true;
}

bool MediaHost::Reveal() {
  if (!child_) return false;
  ShowWindow(child_, SW_SHOW);
  return true;
}

void MediaHost::Destroy() {
  if (child_) DestroyWindow(child_);
  child_ = nullptr;
  parent_ = nullptr;
  path_.clear();
  paused_ = false;
}

bool MediaHost::ValidateMedia(const std::wstring& path, const std::string& resolution) const {
  if (path.empty() || !std::filesystem::is_regular_file(path)) return false;
  HRESULT startup = MFStartup(MF_VERSION, MFSTARTUP_LITE);
  if (FAILED(startup)) return false;
  IMFSourceReader* reader = nullptr;
  HRESULT result = MFCreateSourceReaderFromURL(path.c_str(), nullptr, &reader);
  bool valid = SUCCEEDED(result);
  if (valid && reader) {
    IMFMediaType* type = nullptr;
    result = reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &type);
    UINT32 width = 0, height = 0;
    valid = SUCCEEDED(result) && SUCCEEDED(MFGetAttributeSize(type, MF_MT_FRAME_SIZE, &width, &height));
    if (valid && (resolution == "1080p" ? (width != 1920 || height != 1080) : (width != 3840 || height != 2160))) valid = false;
    if (type) type->Release();
    reader->Release();
  }
  MFShutdown();
  return valid;
}

HWND MediaHost::ResolveDesktopHost() {
  const HWND progman = FindWindowW(L"Progman", nullptr);
  if (!progman) return nullptr;
  SendMessageTimeoutW(progman, kSpawnWorker, 0, 0, SMTO_ABORTIFHUNG, 1000, nullptr);
  if (FindWindowExW(progman, nullptr, L"SHELLDLL_DefView", nullptr)) return progman;
  HWND cursor = nullptr;
  while ((cursor = FindWindowExW(nullptr, cursor, L"WorkerW", nullptr)) != nullptr) {
    if (FindWindowExW(cursor, nullptr, L"SHELLDLL_DefView", nullptr)) return FindWindowExW(nullptr, cursor, L"WorkerW", nullptr);
  }
  return nullptr;
}

}  // namespace focuslab::native
