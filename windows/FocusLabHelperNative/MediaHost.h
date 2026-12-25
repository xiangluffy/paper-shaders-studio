#pragma once

#include "DisplayService.h"
#include "../native-spike/spike.h"
#include "../native-spike/MediaPlayer.h"

#include <windows.h>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <functional>
#include <future>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

namespace focuslab::native {

// Owns DesktopHost and MediaPlayer on one long-lived STA thread. Media
// Foundation and DirectComposition objects are apartment-affine, so callers
// only submit small commands and never touch those objects directly.
class MediaHost final {
 public:
  MediaHost() = default;
  ~MediaHost();
  MediaHost(const MediaHost&) = delete;
  MediaHost& operator=(const MediaHost&) = delete;

  // Starts the STA host and waits for a decoded first frame (up to 10s).
  bool Attach(const std::wstring& path, const Display& display, const std::string& resolution);
  bool Pause();
  bool Resume();
  bool Stop();
  bool Reveal();
  bool Attached() const noexcept { return attached_.load(std::memory_order_acquire); }
  const std::wstring& Path() const noexcept { return path_; }

 private:
  using Command = std::function<void()>;

  void Destroy();
  void ThreadMain(std::wstring path, Display display, std::string resolution,
                  std::shared_ptr<std::promise<bool>> ready);
  bool Dispatch(const std::function<bool()>& action, std::chrono::milliseconds timeout = std::chrono::milliseconds(5000));
  void PumpMessages();
  void RunCommands();
  void RebindDesktop();
  static void DesktopRebuildThunk();
  bool ValidateMedia(const std::wstring& path, const std::string& resolution) const;
  static MonitorInfo ToMonitor(const Display& display);

  std::unique_ptr<DesktopHost> desktop_;
  std::unique_ptr<MediaPlayer> player_;
  std::wstring path_;
  std::atomic_bool paused_{false};
  std::atomic_bool attached_{false};
  std::atomic_bool stopRequested_{false};
  std::atomic_bool firstFrame_{false};
  SurfaceTarget surfaceTarget_ = SurfaceTarget::DComp;
  std::thread hostThread_;
  std::thread::id hostThreadId_{};
  std::atomic<DWORD> hostWin32ThreadId_{0};
  std::mutex commandMutex_;
  std::condition_variable commandCv_;
  std::deque<Command> commands_;
  static thread_local MediaHost* currentHost_;
};

}  // namespace focuslab::native
