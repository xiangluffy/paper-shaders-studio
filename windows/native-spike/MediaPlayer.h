#pragma once

// Native Windows media surface spike.  This is deliberately independent of the
// managed helper: the host can bind it to an existing WorkerW/HWND and keep the
// media engine alive while Explorer rebuilds that surface.
#include <windows.h>
#include <mfapi.h>
#include <mfmediaengine.h>
#include <audioclient.h>
#include <d3d11.h>
#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <dcomp.h>
#include <wrl/client.h>

#include <cstdint>
#include <atomic>
#include <functional>
#include <string>

namespace focuslab::native {

enum class SurfaceTarget : uint8_t { DComp, Layered };
enum class EventType : uint8_t {
  CanPlay, LoadedMetadata, Playing, Paused, Ended, TimeUpdate,
  FirstFrame, LoopWrap, SurfaceBound, EngineEvent, Error
};

struct PlayerEvent {
  EventType type{};
  HRESULT hr = S_OK;
  uint32_t stage = 0;
  double currentTime = 0;
  double duration = 0;
  uint64_t loopWrapCount = 0;
  // Stable JSON-friendly diagnostic text.  It never contains a token.
  std::string detail;
};

struct PlayerConfig {
  HWND hostWindow = nullptr;
  uint32_t width = 1920;
  uint32_t height = 1080;
  bool preferHardware = true;
  bool loop = true;
  bool muted = true;
  SurfaceTarget surfaceTarget = SurfaceTarget::DComp;
};

class MediaPlayer final : public IMFMediaEngineNotify {
 public:
  using EventSink = std::function<void(const PlayerEvent&)>;

  MediaPlayer() = default;
  ~MediaPlayer();
  MediaPlayer(const MediaPlayer&) = delete;
  MediaPlayer& operator=(const MediaPlayer&) = delete;

  HRESULT Initialize(const PlayerConfig& config, EventSink sink);
  HRESULT Open(const std::wstring& path);
  HRESULT Play();
  HRESULT Pause();
  HRESULT Stop();
  HRESULT SetMuted(bool muted);
  HRESULT SetLoop(bool loop);
  HRESULT BindSurface(HWND hostWindow, SurfaceTarget target);
  void Shutdown() noexcept;
  // Call from the host message loop.  The first successful transfer emits
  // FirstFrame; subsequent calls emit TimeUpdate and present the swapchain.
  HRESULT Tick();

  bool IsReady() const noexcept { return ready_; }
  bool IsPlaying() const noexcept { return playing_; }
  bool HasFirstFrame() const noexcept { return firstFrame_; }
  uint32_t VideoWidth() const noexcept { return videoWidth_; }
  uint32_t VideoHeight() const noexcept { return videoHeight_; }
  uint64_t FramesPresented() const noexcept { return framesPresented_; }
  bool MultithreadProtected() const noexcept { return multithreadProtected_; }
  std::string GpuAdapter() const { return gpuAdapter_; }
  double CurrentTime() const noexcept { return currentTime_; }
  double Duration() const noexcept { return duration_; }
  uint64_t LoopWrapCount() const noexcept { return loopWrapCount_; }
  HRESULT LastError() const noexcept { return lastError_; }
  std::string Diagnostics() const;

  // IMFMediaEngineNotify. The media engine calls this on its callback thread;
  // state changes are marshalled through the host's normal Tick/COM apartment.
  HRESULT STDMETHODCALLTYPE EventNotify(DWORD event, DWORD_PTR param1,
                                        DWORD param2) override;
  ULONG STDMETHODCALLTYPE AddRef() override;
  ULONG STDMETHODCALLTYPE Release() override;
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** object) override;

 private:
  template <typename T> using ComPtr = Microsoft::WRL::ComPtr<T>;
  HRESULT MakeDevice();
  HRESULT MakeSwapChain();
  HRESULT MakeDComp(HWND hostWindow);
  HRESULT TransferFrame();
  void Notify(EventType type, HRESULT hr = S_OK, uint32_t stage = 0,
              std::string detail = {});
  void Fail(HRESULT hr, uint32_t stage, const char* operation);
  static std::string HrText(HRESULT hr);
  static std::string EventName(DWORD event);

  std::atomic_ulong refs_{1};
  PlayerConfig config_{};
  EventSink sink_;
  std::wstring source_;
  bool initialized_ = false;
  bool ready_ = false;
  bool playing_ = false;
  bool firstFrame_ = false;
  bool loop_ = true;
  bool muted_ = true;
  bool transferPending_ = false;
  bool playRequested_ = false;
  uint32_t videoWidth_ = 0;
  uint32_t videoHeight_ = 0;
  uint64_t framesPresented_ = 0;
  bool multithreadProtected_ = false;
  std::string gpuAdapter_;
  uint64_t loopWrapCount_ = 0;
  double currentTime_ = 0;
  double duration_ = 0;
  HRESULT lastError_ = S_OK;
  uint32_t lastStage_ = 0;
  std::string lastOperation_;

  Microsoft::WRL::ComPtr<IMFMediaEngine> engine_;
  Microsoft::WRL::ComPtr<IMFMediaEngineEx> engineEx_;
  Microsoft::WRL::ComPtr<IMFMediaEngineClassFactory> engineFactory_;
  Microsoft::WRL::ComPtr<IMFDXGIDeviceManager> dxgiManager_;
  Microsoft::WRL::ComPtr<ID3D11Device> d3dDevice_;
  Microsoft::WRL::ComPtr<ID3D11DeviceContext> d3dContext_;
  Microsoft::WRL::ComPtr<IDXGISwapChain1> swapChain_;
  Microsoft::WRL::ComPtr<IDCompositionDevice> dcompDevice_;
  Microsoft::WRL::ComPtr<IDCompositionTarget> dcompTarget_;
  Microsoft::WRL::ComPtr<IDCompositionVisual> dcompVisual_;
};

}  // namespace focuslab::native
