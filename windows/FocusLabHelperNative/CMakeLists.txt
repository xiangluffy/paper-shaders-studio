cmake_minimum_required(VERSION 3.24)
project(FocusLabHelperNative LANGUAGES CXX)

add_executable(FocusLabHelperNative WIN32
  main.cpp
  Protocol.cpp
  TokenStore.cpp
  DisplayService.cpp
  MediaHost.cpp
  WallpaperService.cpp
  HttpServer.cpp
  SelfTest.cpp
  FocusLabHelperNative.rc
  ../native-spike/DesktopHost.cpp
  ../native-spike/MediaPlayer.cpp
  ../native-spike/spike_helpers.cpp
)
target_compile_features(FocusLabHelperNative PRIVATE cxx_std_20)
target_compile_definitions(FocusLabHelperNative PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX _WIN32_WINNT=0x0A00)
target_compile_options(FocusLabHelperNative PRIVATE /W4 /permissive- /EHsc /MT)
target_link_libraries(FocusLabHelperNative PRIVATE ws2_32 bcrypt crypt32 user32 gdi32 shell32 ole32 oleaut32 shlwapi propsys d3d11 dxgi dcomp mfplat mfreadwrite mfuuid)

if (MSVC)
  set_property(TARGET FocusLabHelperNative PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded")
endif()
