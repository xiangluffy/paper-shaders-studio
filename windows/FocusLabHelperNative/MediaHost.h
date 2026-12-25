#pragma once

#include "DisplayService.h"
#include "../native-spike/spike.h"
#include "../native-spike/MediaPlayer.h"

#include <windows.h>

#include <string>
#include <memory>
#include <thread>
#include <atomic>

namespace focuslab::native {

// Small native host seam used by the operation service. It validates an MP4
// through Media Foundation and owns a WorkerW child surface. Frame presentation
// is intentionally isolated behind this class so the media engine can evolve
// without changing the HTTP protocol.
class MediaHost final {
 public:
  MediaHost() = default;
  ~MediaHost();
  MediaHost(const MediaHost&) = delete;
  MediaHost& operator=(const MediaHost&) = delete;

  bool Attach(const std::wstring& path, const Display& display, const std::string& resolution);
  bool Pause();
  bool Resume();
  bool Stop();
  bool Reveal();
  bool Attached() const noexcept { return desktop_ && desktop_->IsMounted(); }
  const std::wstring& Path() const noexcept { return path_; }

 private:
  void Destroy();
  bool ValidateMedia(const std::wstring& path, const std::string& resolution) const;
  static HWND ResolveDesktopHost();

  std::unique_ptr<DesktopHost> desktop_;
  std::unique_ptr<MediaPlayer> player_;
  std::wstring path_;
  std::atomic_bool paused_{false};
  std::atomic_bool ticking_{false};
  std::thread ticker_;
};

}  // namespace focuslab::native
