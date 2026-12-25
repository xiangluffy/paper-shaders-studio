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
 Destroy(); if(FAILED(MFStartup(MF_VERSION,MFSTARTUP_FULL))) return false; if(!ValidateMedia(path,resolution)){MFShutdown(); return false;}
 MonitorInfo monitor; monitor.device=std::wstring(display.id.begin(),display.id.end()); monitor.rect={display.left,display.top,display.right,display.bottom}; monitor.work=monitor.rect; monitor.dpi=static_cast<UINT>(display.scale*96.0); monitor.primary=display.isMain;
 desktop_=std::make_unique<DesktopHost>(); Diagnostics diagnostics; if(!desktop_->Create(monitor,SurfaceMode::DComp,diagnostics) && !desktop_->Create(monitor,SurfaceMode::Layered,diagnostics)){desktop_.reset();MFShutdown();return false;}
 PlayerConfig config; config.hostWindow=desktop_->Window(); config.width=static_cast<uint32_t>(display.width); config.height=static_cast<uint32_t>(display.height); config.surfaceTarget=SurfaceTarget::DComp;
 player_=std::make_unique<MediaPlayer>(); if(FAILED(player_->Initialize(config,[](const PlayerEvent&){})) || FAILED(player_->Open(path)) || FAILED(player_->Play())){Destroy();return false;} ticking_.store(true); ticker_=std::thread([this]{while(ticking_.load()){if(player_&&!paused_)player_->Tick();Sleep(8);}}); path_=path; paused_=false; return true;
}
bool MediaHost::Pause(){if(!player_||FAILED(player_->Pause()))return false;paused_=true;return true;} bool MediaHost::Resume(){if(!player_||FAILED(player_->Play()))return false;paused_=false;return true;} bool MediaHost::Stop(){if(!player_)return false;Destroy();return true;} bool MediaHost::Reveal(){return Attached();}
void MediaHost::Destroy(){ticking_.store(false);if(ticker_.joinable())ticker_.join();if(player_){player_->Stop();player_->Shutdown();player_.reset();}desktop_.reset();path_.clear();paused_=false;MFShutdown();}
bool MediaHost::ValidateMedia(const std::wstring& path,const std::string& resolution) const {
 if(path.empty()||!std::filesystem::is_regular_file(path))return false; auto size=std::filesystem::file_size(path); if(size<12||size>kLiveMaxBytes)return false;
 std::ifstream file(path,std::ios::binary); char h[12]{}; file.read(h,12); if(file.gcount()!=12||std::string(h+4,4)!="ftyp")return false;
 if(resolution!="1080p"&&resolution!="4k"&& !resolution.empty()) return false;
 IMFSourceReader* reader=nullptr; if(FAILED(MFCreateSourceReaderFromURL(path.c_str(),nullptr,&reader))||!reader)return false;
 IMFMediaType* type=nullptr; UINT32 width=0,height=0; const bool valid=SUCCEEDED(reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,0,&type))&&type&&SUCCEEDED(MFGetAttributeSize(type,MF_MT_FRAME_SIZE,&width,&height)); if(type)type->Release(); reader->Release();
 if(!valid)return false; return resolution.empty()||(resolution=="1080p"&&width==1920&&height==1080)||(resolution=="4k"&&width==3840&&height==2160);
}
}
