#include "MediaHost.h"

#include "Protocol.h"

#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>

#include <chrono>
#include <filesystem>
#include <fstream>
#include <utility>

#pragma comment(lib, "mfplat.lib")

namespace focuslab::native {

thread_local MediaHost* MediaHost::currentHost_ = nullptr;

MediaHost::~MediaHost() { Destroy(); }

bool MediaHost::Attach(const std::wstring& path, const Display& display, const std::string& resolution) {
  Destroy();
  path_ = path;
  stopRequested_.store(false, std::memory_order_release);
  attached_.store(false, std::memory_order_release);
  paused_.store(false, std::memory_order_release);
  firstFrame_.store(false, std::memory_order_release);
  surfaceTarget_ = SurfaceTarget::DComp;
  auto ready = std::make_shared<std::promise<bool>>();
  auto future = ready->get_future();
  hostThread_ = std::thread(&MediaHost::ThreadMain, this, path, display, resolution, ready);
  if (future.wait_for(std::chrono::seconds(10)) != std::future_status::ready || !future.get()) {
    Destroy();
    return false;
  }
  return Attached();
}

bool MediaHost::Pause() {
  if (!Attached()) return false;
  return Dispatch([this] {
    if (!player_ || FAILED(player_->Pause())) return false;
    paused_.store(true, std::memory_order_release);
    return true;
  });
}

bool MediaHost::Resume() {
  if (!Attached()) return false;
  return Dispatch([this] {
    if (!player_ || FAILED(player_->Play())) return false;
    paused_.store(false, std::memory_order_release);
    return true;
  });
}

bool MediaHost::Stop() {
  const bool hadHost = hostThread_.joinable() || Attached();
  Destroy();
  return hadHost;
}

bool MediaHost::Reveal() {
  if (!Attached()) return false;
  return Dispatch([this] { return desktop_ && desktop_->IsMounted(); });
}

void MediaHost::Destroy() {
  stopRequested_.store(true, std::memory_order_release);
  commandCv_.notify_all();
  const auto threadId = hostWin32ThreadId_.load(std::memory_order_acquire);
  if (threadId != 0) PostThreadMessageW(threadId, WM_QUIT, 0, 0);
  if (hostThread_.joinable() && std::this_thread::get_id() != hostThread_.get_id()) hostThread_.join();
  hostThreadId_ = {};
  hostWin32ThreadId_.store(0, std::memory_order_release);
  attached_.store(false, std::memory_order_release);
  firstFrame_.store(false, std::memory_order_release);
  paused_.store(false, std::memory_order_release);
  surfaceTarget_ = SurfaceTarget::DComp;
  path_.clear();
}

void MediaHost::ThreadMain(std::wstring path, Display display, std::string resolution,
                           std::shared_ptr<std::promise<bool>> ready) {
  hostThreadId_ = std::this_thread::get_id();
  hostWin32ThreadId_ = GetCurrentThreadId();
  MSG bootstrap{};
  PeekMessageW(&bootstrap, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
  bool readyReported = false;
  auto report = [&](bool value) {
    if (!readyReported) {
      readyReported = true;
      try { ready->set_value(value); } catch (...) { }
    }
  };
  const HRESULT comResult = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  const bool comReady = SUCCEEDED(comResult) || comResult == RPC_E_CHANGED_MODE;
  bool mfReady = false;
  if (comReady && SUCCEEDED(MFStartup(MF_VERSION, MFSTARTUP_FULL))) mfReady = true;

  currentHost_ = this;
  bool initialized = false;
  SurfaceMode targetMode = SurfaceMode::DComp;
  if (mfReady && !stopRequested_.load(std::memory_order_acquire) && ValidateMedia(path, resolution)) {
    const auto monitor = ToMonitor(display);
    desktop_ = std::make_unique<DesktopHost>();
    Diagnostics diagnostics;
    if (!desktop_->Create(monitor, SurfaceMode::DComp, diagnostics)) {
      targetMode = SurfaceMode::Layered;
      if (!desktop_->Create(monitor, targetMode, diagnostics)) desktop_.reset();
    }
    if (desktop_) {
      desktop_->SetRebuildCallback(&MediaHost::DesktopRebuildThunk);
      PlayerConfig config;
      config.hostWindow = desktop_->Window();
      config.width = static_cast<uint32_t>(display.width);
      config.height = static_cast<uint32_t>(display.height);
      surfaceTarget_ = targetMode == SurfaceMode::DComp ? SurfaceTarget::DComp : SurfaceTarget::Layered;
      config.surfaceTarget = surfaceTarget_;
      player_ = std::make_unique<MediaPlayer>();
      auto onEvent = [this](const PlayerEvent& event) {
        if (event.type == EventType::FirstFrame) firstFrame_.store(true, std::memory_order_release);
      };
      if (SUCCEEDED(player_->Initialize(config, std::move(onEvent))) &&
          SUCCEEDED(player_->Open(path)) && SUCCEEDED(player_->Play())) initialized = true;
    }
  }

  if (!initialized) {
    report(false);
    if (player_) { player_->Stop(); player_->Shutdown(); player_.reset(); }
    desktop_.reset(); currentHost_ = nullptr;
    if (mfReady) MFShutdown();
    if (comReady && comResult != RPC_E_CHANGED_MODE) CoUninitialize();
    return;
  }

  const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
  while (!firstFrame_.load(std::memory_order_acquire) && !stopRequested_.load(std::memory_order_acquire) &&
         std::chrono::steady_clock::now() < deadline) {
    PumpMessages();
    RunCommands();
    if (player_ && !paused_.load(std::memory_order_acquire)) player_->Tick();
    Sleep(8);
  }
  if (!firstFrame_.load(std::memory_order_acquire) || stopRequested_.load(std::memory_order_acquire)) {
    report(false);
    if (player_) { player_->Stop(); player_->Shutdown(); player_.reset(); }
    desktop_.reset(); currentHost_ = nullptr;
    if (mfReady) MFShutdown();
    if (comReady && comResult != RPC_E_CHANGED_MODE) CoUninitialize();
    return;
  }

  attached_.store(true, std::memory_order_release);
  report(true);
  while (!stopRequested_.load(std::memory_order_acquire)) {
    PumpMessages();
    RunCommands();
    if (player_ && !paused_.load(std::memory_order_acquire)) player_->Tick();
    std::unique_lock lock(commandMutex_);
    commandCv_.wait_for(lock, std::chrono::milliseconds(8), [this] {
      return stopRequested_.load(std::memory_order_acquire) || !commands_.empty();
    });
  }
  attached_.store(false, std::memory_order_release);
  if (player_) { player_->Stop(); player_->Shutdown(); player_.reset(); }
  desktop_.reset(); currentHost_ = nullptr;
  if (mfReady) MFShutdown();
  if (comReady && comResult != RPC_E_CHANGED_MODE) CoUninitialize();
}

bool MediaHost::Dispatch(const std::function<bool()>& action, std::chrono::milliseconds timeout) {
  if (std::this_thread::get_id() == hostThreadId_) return action();
  if (!hostThread_.joinable() || stopRequested_.load(std::memory_order_acquire)) return false;
  auto result = std::make_shared<std::promise<bool>>();
  auto future = result->get_future();
  {
    std::lock_guard lock(commandMutex_);
    if (stopRequested_.load(std::memory_order_acquire)) return false;
    commands_.push_back([action, result] {
      try { result->set_value(action()); } catch (...) { try { result->set_value(false); } catch (...) { } }
    });
  }
  commandCv_.notify_one();
  if (future.wait_for(timeout) != std::future_status::ready) return false;
  return future.get();
}

void MediaHost::PumpMessages() {
  MSG message{};
  while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
    if (message.message == WM_QUIT) { stopRequested_.store(true, std::memory_order_release); continue; }
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
}

void MediaHost::RunCommands() {
  std::deque<Command> pending;
  {
    std::lock_guard lock(commandMutex_);
    pending.swap(commands_);
  }
  for (auto& command : pending) command();
}

void MediaHost::DesktopRebuildThunk() {
  if (currentHost_) currentHost_->RebindDesktop();
}

void MediaHost::RebindDesktop() {
  if (!desktop_ || !player_) return;
  Diagnostics diagnostics;
  if (!desktop_->Rebind(diagnostics)) { attached_.store(false, std::memory_order_release); return; }
  const bool wasPlaying = player_->IsPlaying();
  if (FAILED(player_->BindSurface(desktop_->Window(), surfaceTarget_))) {
    attached_.store(false, std::memory_order_release);
    return;
  }
  if (wasPlaying) player_->Play();
  attached_.store(true, std::memory_order_release);
}

bool MediaHost::ValidateMedia(const std::wstring& path, const std::string& resolution) const {
  if (path.empty() || !std::filesystem::is_regular_file(path)) return false;
  const auto size = std::filesystem::file_size(path);
  if (size < 12 || size > kLiveMaxBytes) return false;
  std::ifstream file(path, std::ios::binary);
  char header[12]{};
  file.read(header, 12);
  if (file.gcount() != 12 || std::string(header + 4, 4) != "ftyp") return false;
  if (resolution != "1080p" && resolution != "4k" && !resolution.empty()) return false;
  IMFSourceReader* reader = nullptr;
  if (FAILED(MFCreateSourceReaderFromURL(path.c_str(), nullptr, &reader)) || !reader) return false;
  IMFMediaType* type = nullptr;
  UINT32 width = 0, height = 0;
  const bool valid = SUCCEEDED(reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &type)) &&
                     type && SUCCEEDED(MFGetAttributeSize(type, MF_MT_FRAME_SIZE, &width, &height));
  if (type) type->Release();
  reader->Release();
  return valid && (resolution.empty() || (resolution == "1080p" && width == 1920 && height == 1080) ||
                   (resolution == "4k" && width == 3840 && height == 2160));
}

MonitorInfo MediaHost::ToMonitor(const Display& display) {
  MonitorInfo monitor;
  monitor.device = std::wstring(display.id.begin(), display.id.end());
  monitor.rect = {display.left, display.top, display.right, display.bottom};
  monitor.work = monitor.rect;
  monitor.dpi = static_cast<UINT>(display.scale * 96.0);
  monitor.primary = display.isMain;
  return monitor;
}

}  // namespace focuslab::native
