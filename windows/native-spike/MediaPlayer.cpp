#include "MediaPlayer.h"

#include <oleauto.h>
#include <mferror.h>
#include <sstream>
#include <utility>
#include <windows.h>

namespace focuslab::native {
namespace {
using Microsoft::WRL::ComPtr;

constexpr uint32_t kStageMfStartup = 10;
constexpr uint32_t kStageDevice = 20;
constexpr uint32_t kStageSwapChain = 30;
constexpr uint32_t kStageDComp = 40;
constexpr uint32_t kStageEngine = 50;
constexpr uint32_t kStageSource = 60;
constexpr uint32_t kStageTransfer = 70;
constexpr uint32_t kStagePresent = 80;

}  // namespace

MediaPlayer::~MediaPlayer() {
  Shutdown();
}

void MediaPlayer::Shutdown() noexcept {
  if (engine_) {
    engine_->Shutdown();
    engine_.Reset();
  }
  engineEx_.Reset();
  engineFactory_.Reset();
  dcompVisual_.Reset();
  dcompTarget_.Reset();
  dcompDevice_.Reset();
  swapChain_.Reset();
  d3dContext_.Reset();
  d3dDevice_.Reset();
  dxgiManager_.Reset();
  initialized_ = false;
}

HRESULT MediaPlayer::Initialize(const PlayerConfig& config, EventSink sink) {
  config_ = config;
  sink_ = std::move(sink);
  loop_ = config.loop;
  muted_ = config.muted;
  HRESULT hr = S_OK;
  initialized_ = true;
  if (FAILED(hr = MakeDevice())) return hr;
  if (FAILED(hr = MakeSwapChain())) return hr;
  if (config.surfaceTarget == SurfaceTarget::DComp && FAILED(hr = MakeDComp(config.hostWindow))) return hr;

  ComPtr<IMFAttributes> attrs;
  if (FAILED(hr = MFCreateAttributes(&attrs, 12))) {
    Fail(hr, kStageEngine, "MFCreateAttributes");
    return hr;
  }
  attrs->SetUnknown(MF_MEDIA_ENGINE_CALLBACK, this);
  attrs->SetUnknown(MF_MEDIA_ENGINE_DXGI_MANAGER, dxgiManager_.Get());
  attrs->SetUINT32(MF_MEDIA_ENGINE_AUDIO_CATEGORY, AudioCategory_GameMedia);
  attrs->SetUINT32(MF_MEDIA_ENGINE_CONTENT_PROTECTION_FLAGS, 0);
  attrs->SetUINT32(MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT,
                   static_cast<UINT32>(DXGI_FORMAT_B8G8R8A8_UNORM));
  hr = CoCreateInstance(CLSID_MFMediaEngineClassFactory, nullptr,
                        CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&engineFactory_));
  if (FAILED(hr)) {
    Fail(hr, kStageEngine, "CoCreateInstance(MFMediaEngineClassFactory)");
    return hr;
  }
  // CreateInstance's first argument is an MF_MEDIA_ENGINE_CREATEFLAGS value;
  // zero selects the frame-server callback path on Windows 10/11.
  hr = engineFactory_->CreateInstance(0, attrs.Get(), &engine_);
  if (FAILED(hr)) {
    Fail(hr, kStageEngine, "IMFMediaEngineClassFactory::CreateInstance");
    return hr;
  }
  hr = engine_.As(&engineEx_);
  if (FAILED(hr)) {
    Fail(hr, kStageEngine, "QueryInterface(IMFMediaEngineEx)");
    return hr;
  }
  engine_->SetAutoPlay(FALSE);
  engine_->SetLoop(loop_);
  engine_->SetMuted(muted_);
  playRequested_ = false;
  ready_ = true;
  Notify(EventType::SurfaceBound, S_OK, kStageDComp, "surface-ready");
  return S_OK;
}

HRESULT MediaPlayer::MakeDevice() {
  UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
  const D3D_FEATURE_LEVEL levels[] = {D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0,
                                      D3D_FEATURE_LEVEL_10_1};
  D3D_FEATURE_LEVEL selected{};
  HRESULT hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags,
                                 levels, ARRAYSIZE(levels), D3D11_SDK_VERSION,
                                 &d3dDevice_, &selected, &d3dContext_);
  if (FAILED(hr) || !config_.preferHardware) {
    // WARP is a diagnostic fallback, never silently reported as hardware.
    hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, flags,
                           levels, ARRAYSIZE(levels), D3D11_SDK_VERSION,
                           &d3dDevice_, &selected, &d3dContext_);
    if (FAILED(hr)) {
      // Some WARP revisions reject VIDEO_SUPPORT even though composition is
      // available; retain BGRA and report the fallback through diagnostics.
      hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr,
                             D3D11_CREATE_DEVICE_BGRA_SUPPORT, levels,
                             ARRAYSIZE(levels), D3D11_SDK_VERSION,
                             &d3dDevice_, &selected, &d3dContext_);
    }
    if (SUCCEEDED(hr)) Notify(EventType::Error, S_FALSE, kStageDevice, "using-warp-fallback");
  }
  if (FAILED(hr)) { Fail(hr, kStageDevice, "D3D11CreateDevice"); return hr; }
  ComPtr<ID3D11Multithread> multithread;
  if (SUCCEEDED(d3dDevice_.As(&multithread))) {
    multithread->SetMultithreadProtected(TRUE);
    multithreadProtected_ = multithread->GetMultithreadProtected() == TRUE;
  }
  ComPtr<IDXGIDevice> dxgiDevice;
  if (FAILED(hr = d3dDevice_.As(&dxgiDevice))) { Fail(hr, kStageDevice, "QueryInterface(IDXGIDevice)"); return hr; }
  UINT resetToken = 0;
  hr = MFCreateDXGIDeviceManager(&resetToken, &dxgiManager_);
  if (FAILED(hr)) { Fail(hr, kStageDevice, "MFCreateDXGIDeviceManager"); return hr; }
  hr = dxgiManager_->ResetDevice(d3dDevice_.Get(), resetToken);
  if (FAILED(hr)) { Fail(hr, kStageDevice, "IMFDXGIDeviceManager::ResetDevice"); return hr; }
  ComPtr<IDXGIAdapter> baseAdapter;
  if (SUCCEEDED(dxgiDevice->GetAdapter(&baseAdapter))) {
    ComPtr<IDXGIAdapter1> adapter;
    baseAdapter.As(&adapter);
    if (!adapter) return S_OK;
    DXGI_ADAPTER_DESC1 description{};
    if (SUCCEEDED(adapter->GetDesc1(&description))) {
      int length = WideCharToMultiByte(CP_UTF8, 0, description.Description, -1, nullptr, 0, nullptr, nullptr);
      gpuAdapter_.assign(static_cast<size_t>((length > 0 ? length : 1) - 1), '\0');
      if (length > 1) WideCharToMultiByte(CP_UTF8, 0, description.Description, -1, gpuAdapter_.data(), length - 1, nullptr, nullptr);
    }
  }
  return S_OK;
}

HRESULT MediaPlayer::MakeSwapChain() {
  ComPtr<IDXGIDevice> dxgiDevice;
  HRESULT hr = d3dDevice_.As(&dxgiDevice);
  if (FAILED(hr)) { Fail(hr, kStageSwapChain, "QueryInterface(IDXGIDevice)"); return hr; }
  ComPtr<IDXGIAdapter> baseAdapter;
  if (FAILED(hr = dxgiDevice->GetAdapter(&baseAdapter))) { Fail(hr, kStageSwapChain, "GetAdapter"); return hr; }
  ComPtr<IDXGIAdapter1> adapter;
  if (FAILED(hr = baseAdapter.As(&adapter))) { Fail(hr, kStageSwapChain, "QueryInterface(IDXGIAdapter1)"); return hr; }
  ComPtr<IDXGIFactory2> factory;
  if (FAILED(hr = adapter->GetParent(IID_PPV_ARGS(&factory)))) { Fail(hr, kStageSwapChain, "GetParent(IDXGIFactory2)"); return hr; }
  DXGI_SWAP_CHAIN_DESC1 desc{};
  desc.Width = config_.width; desc.Height = config_.height;
  desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
  desc.Stereo = FALSE; desc.SampleDesc.Count = 1; desc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
  desc.BufferCount = 2; desc.Scaling = DXGI_SCALING_STRETCH;
  if (config_.surfaceTarget == SurfaceTarget::Layered) {
    desc.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;
    desc.AlphaMode = DXGI_ALPHA_MODE_UNSPECIFIED;
    hr = factory->CreateSwapChainForHwnd(d3dDevice_.Get(), config_.hostWindow, &desc, nullptr, nullptr, &swapChain_);
  } else {
    desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
    desc.AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED;
    hr = factory->CreateSwapChainForComposition(d3dDevice_.Get(), &desc, nullptr, &swapChain_);
  }
  if (FAILED(hr)) { Fail(hr, kStageSwapChain, config_.surfaceTarget == SurfaceTarget::Layered ? "CreateSwapChainForHwnd" : "CreateSwapChainForComposition"); return hr; }
  return S_OK;
}

HRESULT MediaPlayer::MakeDComp(HWND hostWindow) {
  if (!hostWindow) { Fail(E_INVALIDARG, kStageDComp, "DComp host HWND is null"); return E_INVALIDARG; }
  ComPtr<IDXGIDevice> dxgiDevice;
  HRESULT hr = d3dDevice_.As(&dxgiDevice);
  if (FAILED(hr)) { Fail(hr, kStageDComp, "QueryInterface(IDXGIDevice)"); return hr; }
  hr = DCompositionCreateDevice(dxgiDevice.Get(), IID_PPV_ARGS(&dcompDevice_));
  if (FAILED(hr)) { Fail(hr, kStageDComp, "DCompositionCreateDevice"); return hr; }
  hr = dcompDevice_->CreateTargetForHwnd(hostWindow, TRUE, &dcompTarget_);
  if (FAILED(hr)) { Fail(hr, kStageDComp, "CreateTargetForHwnd"); return hr; }
  hr = dcompDevice_->CreateVisual(&dcompVisual_);
  if (FAILED(hr)) { Fail(hr, kStageDComp, "CreateVisual"); return hr; }
  if (FAILED(hr = dcompVisual_->SetContent(swapChain_.Get()))) { Fail(hr, kStageDComp, "Visual::SetContent"); return hr; }
  if (FAILED(hr = dcompTarget_->SetRoot(dcompVisual_.Get()))) { Fail(hr, kStageDComp, "Target::SetRoot"); return hr; }
  hr = dcompDevice_->Commit();
  if (FAILED(hr)) { Fail(hr, kStageDComp, "DComp::Commit"); return hr; }
  return S_OK;
}

HRESULT MediaPlayer::Open(const std::wstring& path) {
  if (!engine_) return E_UNEXPECTED;
  if (path.empty()) return E_INVALIDARG;
  source_ = path;
  BSTR source = SysAllocString(path.c_str());
  if (!source) return E_OUTOFMEMORY;
  HRESULT hr = engine_->SetSource(source);
  SysFreeString(source);
  if (FAILED(hr)) { Fail(hr, kStageSource, "IMFMediaEngine::SetSource"); return hr; }
  ready_ = false; firstFrame_ = false; playing_ = false; currentTime_ = 0; duration_ = 0; loopWrapCount_ = 0;
  playRequested_ = false; videoWidth_ = 0; videoHeight_ = 0; framesPresented_ = 0;
  transferPending_ = true;
  return S_OK;
}

HRESULT MediaPlayer::Play() {
  if (!engine_) return E_UNEXPECTED;
  HRESULT hr = engine_->Play();
  if (FAILED(hr)) { Fail(hr, kStageSource, "IMFMediaEngine::Play"); return hr; }
  playRequested_ = true; playing_ = true; Notify(EventType::Playing); return S_OK;
}

HRESULT MediaPlayer::Pause() {
  if (!engine_) return E_UNEXPECTED;
  HRESULT hr = engine_->Pause();
  if (FAILED(hr)) { Fail(hr, kStageSource, "IMFMediaEngine::Pause"); return hr; }
  playing_ = false; Notify(EventType::Paused); return S_OK;
}

HRESULT MediaPlayer::Stop() {
  if (!engine_) return E_UNEXPECTED;
  HRESULT hr = engine_->Pause();
  if (SUCCEEDED(hr)) hr = engine_->SetCurrentTime(0);
  playing_ = false; playRequested_ = false; firstFrame_ = false; transferPending_ = false;
  if (FAILED(hr)) Fail(hr, kStageSource, "IMFMediaEngine::Stop");
  return hr;
}

HRESULT MediaPlayer::SetMuted(bool muted) {
  muted_ = muted;
  return engine_ ? engine_->SetMuted(muted ? TRUE : FALSE) : E_UNEXPECTED;
}

HRESULT MediaPlayer::SetLoop(bool loop) {
  loop_ = loop;
  return engine_ ? engine_->SetLoop(loop ? TRUE : FALSE) : E_UNEXPECTED;
}

HRESULT MediaPlayer::BindSurface(HWND hostWindow, SurfaceTarget target) {
  if (!d3dDevice_) return E_UNEXPECTED;
  dcompVisual_.Reset(); dcompTarget_.Reset(); dcompDevice_.Reset(); swapChain_.Reset();
  config_.hostWindow = hostWindow;
  config_.surfaceTarget = target;
  HRESULT hr = MakeSwapChain();
  if (FAILED(hr)) { Fail(hr, kStageSwapChain, target == SurfaceTarget::Layered ? "BindSurface/CreateSwapChainForHwnd" : "BindSurface/CreateSwapChainForComposition"); return hr; }
  if (target == SurfaceTarget::DComp) {
    hr = MakeDComp(hostWindow);
    if (FAILED(hr)) { Fail(hr, kStageDComp, "BindSurface/CreateTargetForHwnd"); return hr; }
  }
  Notify(EventType::SurfaceBound, S_OK, kStageDComp, "surface-rebound");
  return S_OK;
}

HRESULT MediaPlayer::TransferFrame() {
  ComPtr<ID3D11Texture2D> backBuffer;
  HRESULT hr = swapChain_->GetBuffer(0, IID_PPV_ARGS(&backBuffer));
  if (FAILED(hr)) { Fail(hr, kStageTransfer, "SwapChain::GetBuffer"); return hr; }
  // Cover crop: trim the wider axis around the center, preserving aspect ratio
  // instead of stretching a 16:9 source onto an arbitrary monitor rectangle.
  MFVideoNormalizedRect source{0, 0, 1, 1};
  DWORD nativeWidth = 0, nativeHeight = 0;
  if (SUCCEEDED(engineEx_->GetNativeVideoSize(&nativeWidth, &nativeHeight)) && nativeWidth && nativeHeight) {
    const double sourceAspect = static_cast<double>(nativeWidth) / nativeHeight;
    const double targetAspect = static_cast<double>(config_.width) / config_.height;
    if (sourceAspect > targetAspect) {
      const float crop = static_cast<float>(1.0 - targetAspect / sourceAspect) * 0.5f;
      source.left = crop; source.right = 1.0f - crop;
    } else if (sourceAspect < targetAspect) {
      const float crop = static_cast<float>(1.0 - sourceAspect / targetAspect) * 0.5f;
      source.top = crop; source.bottom = 1.0f - crop;
    }
  }
  RECT destination{0, 0, static_cast<LONG>(config_.width), static_cast<LONG>(config_.height)};
  MFARGB border{0, 0, 0, 255};
  hr = engineEx_->TransferVideoFrame(backBuffer.Get(), &source, &destination, &border);
  if (FAILED(hr)) {
    if (hr == DXGI_ERROR_DEVICE_REMOVED || hr == DXGI_ERROR_DEVICE_RESET) {
      const HRESULT reason = d3dDevice_->GetDeviceRemovedReason();
      Fail(hr, kStageTransfer, (std::string("IMFMediaEngineEx::TransferVideoFrame (deviceRemovedReason=") + HrText(reason) + ")").c_str());
    } else Fail(hr, kStageTransfer, "IMFMediaEngineEx::TransferVideoFrame");
    return hr;
  }
  hr = swapChain_->Present(0, 0);
  if (FAILED(hr)) {
    if (hr == DXGI_ERROR_DEVICE_REMOVED || hr == DXGI_ERROR_DEVICE_RESET) {
      const HRESULT reason = d3dDevice_->GetDeviceRemovedReason();
      Fail(hr, kStagePresent, (std::string("SwapChain::Present (deviceRemovedReason=") + HrText(reason) + ")").c_str());
    } else Fail(hr, kStagePresent, "SwapChain::Present");
    return hr;
  }
  ++framesPresented_;
  if (!firstFrame_) { firstFrame_ = true; Notify(EventType::FirstFrame, S_OK, kStageTransfer, "frame-transferred"); }
  return S_OK;
}

HRESULT MediaPlayer::Tick() {
  if (!engine_ || !engineEx_) return E_UNEXPECTED;
  LONGLONG pts = 0;
  const HRESULT tick = engine_->OnVideoStreamTick(&pts);
  if (tick != S_OK) return S_FALSE;
  const double now = engine_->GetCurrentTime();
  const double duration = engine_->GetDuration();
  if (duration_ > 0 && now + 0.05 < currentTime_) { ++loopWrapCount_; Notify(EventType::LoopWrap); }
  currentTime_ = now; duration_ = duration;
  HRESULT hr = TransferFrame();
  if (hr == MF_E_NO_VIDEO_SAMPLE_AVAILABLE) return S_FALSE;
  if (SUCCEEDED(hr)) Notify(EventType::TimeUpdate);
  return hr;
}

HRESULT STDMETHODCALLTYPE MediaPlayer::EventNotify(DWORD event, DWORD_PTR param1, DWORD param2) {
  (void)param1;
  switch (event) {
    case MF_MEDIA_ENGINE_EVENT_CANPLAY:
      ready_ = true; transferPending_ = true;
      if (playRequested_) { const HRESULT playHr = engine_->Play(); if (SUCCEEDED(playHr)) playing_ = true; }
      Notify(EventType::CanPlay); break;
    case MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA:
      { DWORD width = 0, height = 0; engineEx_->GetNativeVideoSize(&width, &height); videoWidth_ = width; videoHeight_ = height; duration_ = engine_->GetDuration(); Notify(EventType::LoadedMetadata); break; }
    case MF_MEDIA_ENGINE_EVENT_PLAY: playing_ = true; Notify(EventType::Playing); break;
    case MF_MEDIA_ENGINE_EVENT_PAUSE: playing_ = false; Notify(EventType::Paused); break;
    case MF_MEDIA_ENGINE_EVENT_ENDED: playing_ = false; Notify(EventType::Ended); break;
    case MF_MEDIA_ENGINE_EVENT_TIMEUPDATE: Notify(EventType::TimeUpdate); break;
    case MF_MEDIA_ENGINE_EVENT_ERROR: {
      // The engine supplies its native error in one of the callback params
      // depending on SDK revision; preserve whichever nonzero HRESULT arrived.
      const HRESULT error = static_cast<HRESULT>(param2 ? param2 : param1);
      Fail(error == S_OK ? E_FAIL : error, kStageSource, "IMFMediaEngine event error");
      break;
    }
    // Preserve every MF event for the host diagnostics rather than silently
    // collapsing unknown/stalled/waiting events into a successful state.
    default: Notify(EventType::EngineEvent, S_OK, 0, EventName(event)); break;
  }
  return S_OK;
}

ULONG STDMETHODCALLTYPE MediaPlayer::AddRef() { return ++refs_; }
ULONG STDMETHODCALLTYPE MediaPlayer::Release() {
  ULONG result = --refs_;
  if (!result) delete this;
  return result;
}
HRESULT STDMETHODCALLTYPE MediaPlayer::QueryInterface(REFIID riid, void** object) {
  if (!object) return E_POINTER;
  *object = nullptr;
  if (riid == __uuidof(IUnknown) || riid == __uuidof(IMFMediaEngineNotify)) {
    *object = static_cast<IMFMediaEngineNotify*>(this); AddRef(); return S_OK;
  }
  return E_NOINTERFACE;
}

void MediaPlayer::Notify(EventType type, HRESULT hr, uint32_t stage, std::string detail) {
  if (!sink_) return;
  PlayerEvent event{type, hr, stage, currentTime_, duration_, loopWrapCount_, std::move(detail)};
  sink_(event);
}

void MediaPlayer::Fail(HRESULT hr, uint32_t stage, const char* operation) {
  lastError_ = hr; lastStage_ = stage; lastOperation_ = operation ? operation : "unknown";
  Notify(EventType::Error, hr, stage, lastOperation_ + ": " + HrText(hr));
}

std::string MediaPlayer::HrText(HRESULT hr) {
  wchar_t* message = nullptr;
  const DWORD flags = FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS;
  const DWORD length = FormatMessageW(flags, nullptr, static_cast<DWORD>(hr), 0,
                                      reinterpret_cast<wchar_t*>(&message), 0, nullptr);
  int utf8Length = message ? WideCharToMultiByte(CP_UTF8, 0, message, static_cast<int>(length), nullptr, 0, nullptr, nullptr) : 0;
  std::string text(static_cast<size_t>(utf8Length), '\0');
  if (utf8Length) WideCharToMultiByte(CP_UTF8, 0, message, static_cast<int>(length), text.data(), utf8Length, nullptr, nullptr);
  if (!length) text = "unknown HRESULT";
  if (message) LocalFree(message);
  while (!text.empty() && (text.back() == '\r' || text.back() == '\n')) text.pop_back();
  return text;
}

std::string MediaPlayer::EventName(DWORD event) {
  switch (event) {
    case MF_MEDIA_ENGINE_EVENT_CANPLAY: return "canplay";
    case MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA: return "loadedmetadata";
    case MF_MEDIA_ENGINE_EVENT_PLAY: return "play";
    case MF_MEDIA_ENGINE_EVENT_PAUSE: return "pause";
    case MF_MEDIA_ENGINE_EVENT_ENDED: return "ended";
    case MF_MEDIA_ENGINE_EVENT_TIMEUPDATE: return "timeupdate";
    case MF_MEDIA_ENGINE_EVENT_ERROR: return "error";
    default: return "unknown";
  }
}

std::string MediaPlayer::Diagnostics() const {
  std::ostringstream out;
  out << "ready=" << (ready_ ? "true" : "false")
      << ";playing=" << (playing_ ? "true" : "false")
      << ";firstFrame=" << (firstFrame_ ? "true" : "false")
      << ";muted=" << (muted_ ? "true" : "false")
      << ";loop=" << (loop_ ? "true" : "false")
      << ";currentTime=" << currentTime_ << ";duration=" << duration_
      << ";loopWrapCount=" << loopWrapCount_
      << ";lastStage=" << lastStage_ << ";lastHRESULT=0x" << std::hex
      << static_cast<unsigned long>(lastError_) << ";lastOperation=" << lastOperation_;
  return out.str();
}

}  // namespace focuslab::native
