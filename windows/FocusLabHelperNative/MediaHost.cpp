#include "MediaHost.h"
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include "Protocol.h"
#include <filesystem>
#include <fstream>
#pragma comment(lib, "mfplat.lib")
namespace focuslab::native {
MediaHost::~MediaHost(){Destroy();}
bool MediaHost::Attach(const std::wstring& path,const Display& display,const std::string& resolution){
 Destroy(); if(!ValidateMedia(path,resolution)) return false;
 path_=path; stopRequested_=false; pauseRequested_=false; resumeRequested_=false; attached_=false;
 std::promise<bool> ready; auto result=ready.get_future();
 ticker_=std::thread([this,path,display,resolution,p=std::move(ready)]() mutable {
  CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED); MFStartup(MF_VERSION,MFSTARTUP_FULL);
  MonitorInfo monitor; monitor.device=std::wstring(display.id.begin(),display.id.end()); monitor.rect={display.left,display.top,display.right,display.bottom}; monitor.work=monitor.rect; monitor.dpi=static_cast<UINT>(display.scale*96.0); monitor.primary=display.isMain;
  desktop_=std::make_unique<DesktopHost>(); Diagnostics diagnostics; SurfaceMode mode=SurfaceMode::DComp;
  if(!desktop_->Create(monitor,mode,diagnostics)){ mode=SurfaceMode::Layered; if(!desktop_->Create(monitor,mode,diagnostics)){p.set_value(false);desktop_.reset();MFShutdown();CoUninitialize();return;} }
  desktop_->SetRebuildCallback([this]{ if(desktop_&&player_){Diagnostics d;if(desktop_->Rebind(d)) player_->BindSurface(desktop_->Window(),SurfaceTarget::DComp);} });
  PlayerConfig config; config.hostWindow=desktop_->Window(); config.width=static_cast<uint32_t>(display.width); config.height=static_cast<uint32_t>(display.height); config.surfaceTarget=mode==SurfaceMode::DComp?SurfaceTarget::DComp:SurfaceTarget::Layered;
  player_=std::make_unique<MediaPlayer>(); if(FAILED(player_->Initialize(config,[this,&p](const PlayerEvent& e){if(e.type==EventType::FirstFrame&&!attached_){attached_=true;p.set_value(true);}}))||FAILED(player_->Open(path))||FAILED(player_->Play())){p.set_value(false);player_.reset();desktop_.reset();MFShutdown();CoUninitialize();return;}
  auto started=GetTickCount64(); MSG msg{}; bool signaled=false;
  while(!stopRequested_.load()) { while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);if(desktop_)desktop_->Pump(msg.message,msg.wParam,msg.lParam);} if(pauseRequested_.exchange(false))player_->Pause();if(resumeRequested_.exchange(false))player_->Play();player_->Tick();if(!signaled&&GetTickCount64()-started>10000){p.set_value(false);signaled=true;break;} Sleep(8); }
  player_->Stop();player_->Shutdown();player_.reset();desktop_.reset();attached_=false;MFShutdown();CoUninitialize();
 });
 if(result.wait_for(std::chrono::seconds(11))!=std::future_status::ready){stopRequested_=true; if(ticker_.joinable())ticker_.join();return false;} bool ok=result.get(); if(!ok){stopRequested_=true;if(ticker_.joinable())ticker_.join();} paused_=false; return ok;
}
bool MediaHost::Pause(){if(!Attached())return false;pauseRequested_=true;return true;} bool MediaHost::Resume(){if(!Attached())return false;resumeRequested_=true;return true;} bool MediaHost::Stop(){if(!ticker_.joinable())return false;Destroy();return true;} bool MediaHost::Reveal(){return Attached();}
void MediaHost::Destroy(){stopRequested_=true;pauseRequested_=false;resumeRequested_=false;if(ticker_.joinable())ticker_.join();attached_=false;path_.clear();paused_=false;}
bool MediaHost::ValidateMedia(const std::wstring& path,const std::string& resolution) const {
 if(path.empty()||!std::filesystem::is_regular_file(path))return false; auto size=std::filesystem::file_size(path); if(size<12||size>kLiveMaxBytes)return false;
 std::ifstream file(path,std::ios::binary); char h[12]{}; file.read(h,12); if(file.gcount()!=12||std::string(h+4,4)!="ftyp")return false;
 if(resolution!="1080p"&&resolution!="4k"&& !resolution.empty()) return false;
 IMFSourceReader* reader=nullptr; if(FAILED(MFCreateSourceReaderFromURL(path.c_str(),nullptr,&reader))||!reader)return false;
 IMFMediaType* type=nullptr; UINT32 width=0,height=0; const bool valid=SUCCEEDED(reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,0,&type))&&type&&SUCCEEDED(MFGetAttributeSize(type,MF_MT_FRAME_SIZE,&width,&height)); if(type)type->Release(); reader->Release();
 if(!valid)return false; return resolution.empty()||(resolution=="1080p"&&width==1920&&height==1080)||(resolution=="4k"&&width==3840&&height==2160);
}
}
