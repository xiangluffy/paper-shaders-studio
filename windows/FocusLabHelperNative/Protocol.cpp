#include "Protocol.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdlib>
#include <ctime>
#include <iomanip>
#include <random>
#include <sstream>

namespace focuslab::native {
namespace {
std::string Hex(uint64_t value) {
  std::ostringstream out;
  out << std::hex << std::setfill('0') << std::setw(16) << value;
  return out.str();
}
}  // namespace

std::string Lower(std::string value) {
  std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return value;
}

std::string Header(const HttpRequest& request, const std::string& name) {
  const auto it = request.headers.find(Lower(name));
  return it == request.headers.end() ? std::string{} : it->second;
}

bool IsAllowedOrigin(const std::string& origin) {
  if (origin.empty()) return true;
  if (origin == "https://focuslab.cv" || origin == "https://www.focuslab.cv") return true;
  // Browser Origins always include an explicit port for the local development
  // exceptions. Reject user-info, paths, queries, and an implicit port.
  const auto scheme = origin.find("://");
  if (scheme == std::string::npos || Lower(origin.substr(0, scheme)) != "http") return false;
  const auto authorityStart = scheme + 3;
  const auto slash = origin.find('/', authorityStart);
  const auto authority = origin.substr(authorityStart, slash == std::string::npos ? std::string::npos : slash - authorityStart);
  if (authority.empty() || authority.find('@') != std::string::npos || authority.find(':') == std::string::npos) return false;
  const auto colon = authority.rfind(':');
  const auto host = Lower(authority.substr(0, colon));
  const auto port = authority.substr(colon + 1);
  if (host != "127.0.0.1" && host != "localhost") return false;
  if (port.empty() || !std::all_of(port.begin(), port.end(), [](unsigned char c) { return std::isdigit(c) != 0; })) return false;
  const auto numericPort = std::strtoul(port.c_str(), nullptr, 10);
  if (numericPort < 1 || numericPort > 65535) return false;
  return slash == std::string::npos || origin.substr(slash) == "/";
}

bool IsValidHost(const HttpRequest& request) {
  auto host = Lower(Header(request, "host"));
  if (host.empty()) return false;
  return host == std::string(kHost) + ":" + std::to_string(kPort);
}

bool IsValidProtocol(const HttpRequest& request) {
  const auto value = Header(request, "x-focuslab-protocol");
  if (value.empty()) return true;
  const auto dot = value.find('.');
  const auto major = value.substr(0, dot);
  return major == "1";
}

std::string NewId(const char* prefix) {
  static thread_local std::mt19937_64 generator(std::random_device{}());
  std::ostringstream out;
  if (prefix && *prefix) out << prefix;
  out << std::hex << generator() << generator();
  return out.str();
}

std::string JsonEscape(const std::string& value) {
  std::ostringstream out;
  for (unsigned char c : value) {
    switch (c) {
      case '"': out << "\\\""; break;
      case '\\': out << "\\\\"; break;
      case '\b': out << "\\b"; break;
      case '\f': out << "\\f"; break;
      case '\n': out << "\\n"; break;
      case '\r': out << "\\r"; break;
      case '\t': out << "\\t"; break;
      default:
        if (c < 0x20) out << "\\u" << std::hex << std::setw(4) << std::setfill('0') << static_cast<int>(c) << std::dec;
        else out << static_cast<char>(c);
    }
  }
  return out.str();
}

std::string JsonString(const std::string& value) { return "\"" + JsonEscape(value) + "\""; }

std::string IsoNow() {
  const auto now = std::chrono::system_clock::now();
  const auto time = std::chrono::system_clock::to_time_t(now);
  std::tm utc{};
#ifdef _WIN32
  gmtime_s(&utc, &time);
#else
  gmtime_r(&time, &utc);
#endif
  std::ostringstream out;
  out << std::put_time(&utc, "%Y-%m-%dT%H:%M:%SZ");
  return out.str();
}

std::string EnvelopeOk(const std::string& requestId, const std::string& data,
                       const std::string& operationId) {
  std::ostringstream out;
  out << "{\"ok\":true,\"requestId\":" << JsonString(requestId);
  if (!operationId.empty()) out << ",\"operationId\":" << JsonString(operationId);
  out << ",\"data\":" << (data.empty() ? "null" : data) << "}";
  return out.str();
}

std::string EnvelopeError(const std::string& requestId, const std::string& code,
                          const std::string& message, bool retryable,
                          const std::string& operationId) {
  std::ostringstream out;
  out << "{\"ok\":false,\"requestId\":" << JsonString(requestId);
  if (!operationId.empty()) out << ",\"operationId\":" << JsonString(operationId);
  out << ",\"error\":{\"code\":" << JsonString(code)
      << ",\"message\":" << JsonString(message)
      << ",\"retryable\":" << (retryable ? "true" : "false")
      << ",\"requestId\":" << JsonString(requestId) << "}}";
  return out.str();
}

}  // namespace focuslab::native
