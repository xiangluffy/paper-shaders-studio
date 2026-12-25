#pragma once

#include "TokenStore.h"
#include "WallpaperService.h"

#include <atomic>
#include <cstdint>
#include <string>

namespace focuslab::native {

class HelperService final {
 public:
  HelperService(TokenStore& tokens, WallpaperService& wallpaper) : tokens_(tokens), wallpaper_(wallpaper) {}
  HttpResponse Handle(const HttpRequest& request);

 private:
  bool Authorize(const HttpRequest& request, HttpResponse& response);
  HttpResponse Error(int status, const std::string& code, const std::string& message, bool retryable,
                    const std::string& requestId, const std::string& operationId = {}) const;
  static std::string Path(const std::string& target);
  static std::string Query(const std::string& target, const std::string& key);
  static std::string JsonField(const std::string& body, const std::string& key);
  static std::string ContentType(const HttpRequest& request);
  static std::string PercentDecode(std::string value);

  TokenStore& tokens_;
  WallpaperService& wallpaper_;
};

class HttpServer final {
 public:
  HttpServer(HelperService& service, uint16_t port = kPort);
  ~HttpServer();
  bool Start();
  void Run();
  void Stop();
  bool Running() const noexcept { return listening_; }

 private:
  bool ReadRequest(uintptr_t socket, HttpRequest& request) const;
  void Serve(uintptr_t socket);
  static bool Send(uintptr_t socket, const HttpResponse& response);

  HelperService& service_;
  uint16_t port_;
  uintptr_t listener_ = 0;
  std::atomic_bool listening_{false};
};

}  // namespace focuslab::native
