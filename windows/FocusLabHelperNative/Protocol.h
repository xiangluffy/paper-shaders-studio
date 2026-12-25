#pragma once

#include <cstdint>
#include <map>
#include <string>

namespace focuslab::native {

inline constexpr char kProtocol[] = "1.0";
inline constexpr char kHelperVersion[] = "1.0.0";
inline constexpr char kHost[] = "127.0.0.1";
inline constexpr uint16_t kPort = 47321;
inline constexpr uint64_t kLiveMaxBytes = 262'144'000;
inline constexpr uint64_t kPngMaxBytes = 64ull * 1024ull * 1024ull;

struct HttpRequest {
  std::string method;
  std::string target;
  std::map<std::string, std::string> headers;
  std::string body;
};

struct HttpResponse {
  int status = 200;
  std::string reason = "OK";
  std::map<std::string, std::string> headers;
  std::string body;
};

struct PairStatus {
  std::string status;
  std::string token;
  std::string expiresAt;
  bool hasToken = false;
  bool hasExpiry = false;
};

std::string Lower(std::string value);
std::string Header(const HttpRequest& request, const std::string& name);
bool IsAllowedOrigin(const std::string& origin);
bool IsValidHost(const HttpRequest& request);
bool IsValidProtocol(const HttpRequest& request);
std::string NewId(const char* prefix = nullptr);
std::string JsonEscape(const std::string& value);
std::string JsonString(const std::string& value);
std::string IsoNow();
std::string EnvelopeOk(const std::string& requestId, const std::string& data,
                       const std::string& operationId = {});
std::string EnvelopeError(const std::string& requestId, const std::string& code,
                          const std::string& message, bool retryable,
                          const std::string& operationId = {});

}  // namespace focuslab::native
