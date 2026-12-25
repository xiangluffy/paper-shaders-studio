#include "MediaHost.h"
#include <mfapi.h>
#include "Protocol.h"
#include <filesystem>
#include <fstream>
#pragma comment(lib, "mfplat.lib")
namespace focuslab::native {
MediaHost::~MediaHost(){Destroy();}
bool MediaHost::Attach(const std::wstring& path,const Display& display,const std::string& resolution){
 Destroy(); if(!ValidateMedia(path,resolution)) return false;
 MonitorInfo monitor; monitor.device=std::wstring(display.id.begin(),display.id.end()); monitor.rect={display.left,display.top,display.right,display.bottom}; monitor.work=monitor.rect; monitor.dpi=static_cast<UINT>(display.scale*96.0); monitor.primary=display.isMain;
 desktop_=std::make_unique<DesktopHost>(); Diagnostics diagnostics; if(!desktop_->Create(monitor,SurfaceMode::DComp,diagnostics) && !desktop_->Create(monitor,SurfaceMode::Layered,diagnostics)){desktop_.reset();return false;}
 PlayerConfig config; config.hostWindow=desktop_->Window(); config.width=static_cast<uint32_t>(display.width); config.height=static_cast<uint32_t>(display.height); config.surfaceTarget=SurfaceTarget::DComp;
 player_=std::make_unique<MediaPlayer>(); if(FAILED(MFStartup(MF_VERSION,MFSTARTUP_FULL)) || FAILED(player_->Initialize(config,[](const PlayerEvent&){})) || FAILED(player_->Open(path)) || FAILED(player_->Play())){Destroy();return false;} path_=path; paused_=false; return true;
}
bool MediaHost::Pause(){return player_&&SUCCEEDED(player_->Pause());} bool MediaHost::Resume(){return player_&&SUCCEEDED(player_->Play());} bool MediaHost::Stop(){if(!player_)return false;Destroy();return true;} bool MediaHost::Reveal(){return Attached();}
void MediaHost::Destroy(){if(player_){player_->Stop();player_->Shutdown();player_.reset();} desktop_.reset();path_.clear();paused_=false;MFShutdown();}
bool MediaHost::ValidateMedia(const std::wstring& path,const std::string& resolution) const {if(path.empty()||!std::filesystem::is_regular_file(path))return false;auto size=std::filesystem::file_size(path);if(size<12||size>kLiveMaxBytes)return false;std::ifstream file(path,std::ios::binary);char h[12]{};file.read(h,12);if(file.gcount()!=12||std::string(h+4,4)!="ftyp")return false;return resolution.empty()||resolution=="1080p"||resolution=="4k";}
}
