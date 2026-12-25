#include <winsock2.h>
#include <ws2tcpip.h>

#include "HttpServer.h"

#include <algorithm>
#include <cctype>
#include <charconv>
#include <sstream>
#include <thread>
#include <vector>

#pragma comment(lib, "ws2_32.lib")

namespace focuslab::native {
namespace {
std::string JsonOperation(const Operation& operation) {
  std::string result = "{\"id\":" + JsonString(operation.id) + ",\"kind\":" + JsonString(operation.kind) +
                       ",\"state\":" + JsonString(operation.state) + ",\"createdAt\":" + JsonString(operation.createdAt) +
                       ",\"updatedAt\":" + JsonString(operation.updatedAt);
  if (!operation.errorMessage.empty()) result += ",\"error\":{\"code\":" + JsonString(operation.errorCode) +
      ",\"message\":" + JsonString(operation.errorMessage) + ",\"retryable\":false}";
  if (!operation.topologyRevision.empty()) result += ",\"displayTopologyRevision\":" + JsonString(operation.topologyRevision);
  return result + "}";
}
std::string RequestId() { return NewId(); }
std::string StatusReason(int status) {
  switch (status) {
    case 200: return "OK";
    case 202: return "Accepted";
    case 204: return "No Content";
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    case 409: return "Conflict";
    case 413: return "Payload Too Large";
    case 415: return "Unsupported Media Type";
    case 426: return "Upgrade Required";
    default: return "Internal Server Error";
  }
}
void AddCorsHeaders(HttpResponse& response, const HttpRequest& request) {
  const auto origin = Header(request, "origin");
  if (origin.empty()) return;
  response.headers["Access-Control-Allow-Origin"] = origin;
  response.headers["Access-Control-Allow-Headers"] =
      "Origin, Accept, Authorization, Content-Type, Idempotency-Key, X-FocusLab-Protocol, X-FocusLab-Target, X-FocusLab-Resolution, X-FocusLab-Title, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id, Access-Control-Request-Private-Network";
  response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  response.headers["Access-Control-Expose-Headers"] = "X-FocusLab-Protocol, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id";
  response.headers["Vary"] = "Origin, Access-Control-Request-Headers, Access-Control-Request-Method, Access-Control-Request-Private-Network";
  if (Header(request, "access-control-request-private-network") == "true") response.headers["Access-Control-Allow-Private-Network"] = "true";
}
void AddOperationHeaders(HttpResponse& response, const Operation& operation) {
  if (!operation.id.empty()) response.headers["X-FocusLab-Operation-Id"] = operation.id;
  if (!operation.topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = operation.topologyRevision;
}
}  // namespace

HttpResponse HelperService::Handle(const HttpRequest& request) {
  const auto id = RequestId();
  HttpResponse response;
  response.headers["X-FocusLab-Protocol"] = kProtocol;
  const auto origin = Header(request, "origin");
  if (!IsValidHost(request)) return Error(400, "invalid_host", "Only 127.0.0.1:47321 is accepted", false, id);
  if (!IsAllowedOrigin(origin)) return Error(403, "origin_forbidden", "Origin is not allowed", false, id);
  if (!IsValidProtocol(request)) return Error(426, "protocol_version_unsupported", "Unsupported X-FocusLab-Protocol major version", false, id);
  if (request.method == "OPTIONS") {
    response.status = 204;
    response.reason = "No Content";
    if (!origin.empty()) {
      response.headers["Access-Control-Allow-Origin"] = origin;
      response.headers["Access-Control-Allow-Headers"] = "Origin, Accept, Authorization, Content-Type, Idempotency-Key, X-FocusLab-Protocol, X-FocusLab-Target, X-FocusLab-Resolution, X-FocusLab-Title, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id, Access-Control-Request-Private-Network";
      response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
      if (Header(request, "access-control-request-private-network") == "true") response.headers["Access-Control-Allow-Private-Network"] = "true";
    }
    return response;
  }
  if (request.body.size() > kLiveMaxBytes + 4 * 1024 * 1024) return Error(413, "payload_too_large", "Request body exceeds the helper limit", false, id);
  if (!origin.empty()) response.headers["Access-Control-Allow-Origin"] = origin;
  if (!origin.empty()) {
    response.headers["Access-Control-Allow-Headers"] =
        "Origin, Accept, Authorization, Content-Type, Idempotency-Key, X-FocusLab-Protocol, X-FocusLab-Target, X-FocusLab-Resolution, X-FocusLab-Title, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id, Access-Control-Request-Private-Network";
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    response.headers["Access-Control-Expose-Headers"] = "X-FocusLab-Protocol, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id";
    response.headers["Vary"] = "Origin, Access-Control-Request-Headers, Access-Control-Request-Method, Access-Control-Request-Private-Network";
    if (Header(request, "access-control-request-private-network") == "true") response.headers["Access-Control-Allow-Private-Network"] = "true";
  }

  const auto requestValue = [&](const char* queryKey, const char* headerKey) {
    const auto queryValue = Query(request.target, queryKey);
    return queryValue.empty() ? Header(request, headerKey) : queryValue;
  };

  const auto path = Path(request.target);
  if (request.method == "GET" && path == "/health") {
    response.body = EnvelopeOk(id, "{\"ok\":true,\"protocol\":\"1.0\",\"version\":\"" + std::string(kHelperVersion) +
                                "\",\"platform\":\"win32\",\"paired\":" + (tokens_.IsPaired() ? "true" : "false") + "}");
  } else if (request.method == "POST" && path == "/pair/request") {
    std::string expiry;
    const auto pair = tokens_.CreatePairing(origin.empty() ? "native-local" : origin, &expiry);
    const auto pairingOrigin = origin.empty() ? std::string("native-local") : origin;
    std::thread([this, pair, pairingOrigin] {
      const std::wstring prompt = L"允许 " + std::wstring(pairingOrigin.begin(), pairingOrigin.end()) + L" 控制本机壁纸？";
      const int answer = MessageBoxW(nullptr, prompt.c_str(), L"FocusLab 桌面小助手", MB_ICONQUESTION | MB_YESNO | MB_SETFOREGROUND);
      tokens_.ApprovePairing(pair, pairingOrigin, answer == IDYES);
    }).detach();
    response.body = EnvelopeOk(id, "{\"pairingId\":" + JsonString(pair) + ",\"expiresAt\":" + JsonString(expiry) + "}");
  } else if (request.method == "GET" && path.rfind("/pair/status/", 0) == 0) {
    const auto pairId = PercentDecode(path.substr(13));
    const auto status = tokens_.GetPairingStatus(pairId, origin.empty() ? "native-local" : origin);
    std::string data = "{\"status\":" + JsonString(status.status);
    if (status.hasToken) data += ",\"token\":" + JsonString(status.token);
    if (status.hasExpiry) data += ",\"expiresAt\":" + JsonString(status.expiresAt);
    response.body = EnvelopeOk(id, data + "}");
  } else if (request.method == "POST" && path.rfind("/pair/cancel/", 0) == 0) {
    tokens_.CancelPairing(PercentDecode(path.substr(13)), origin.empty() ? "native-local" : origin);
    response.body = EnvelopeOk(id, "{\"status\":\"denied\"}");
  } else if (request.method == "POST" && (path == "/pair/revoke-all" || path == "/pair/revoke")) {
    if (!Authorize(request, response)) return response;
    tokens_.Revoke(); response.body = EnvelopeOk(id, "{\"revoked\":true}");
  } else if (request.method == "GET" && path == "/status") {
    if (!Authorize(request, response)) return response;
    response.body = EnvelopeOk(id, wallpaper_.StatusJson(tokens_));
  } else if (request.method == "POST" && (path == "/wallpaper/static" || path == "/wallpaper/live" || path == "/wallpaper/fallback-frame")) {
    if (!Authorize(request, response)) return response;
    const auto kind = path == "/wallpaper/live" ? "live" : path == "/wallpaper/fallback-frame" ? "fallback" : "static";
    const auto expectedRevision = Header(request, "x-focuslab-topology-revision");
    if (!expectedRevision.empty() && expectedRevision != wallpaper_.TopologyRevision()) return Error(409, "display_topology_changed", "Display topology changed; refresh status and retry", true, id);
    const auto key = Header(request, "idempotency-key");
    if (const auto previous = wallpaper_.FindIdempotency(key)) {
      response.status = previous->state == "completed" ? 202 : 409;
      response.reason = StatusReason(response.status);
      response.body = previous->state == "failed" ? EnvelopeError(id, previous->errorCode, previous->errorMessage, previous->errorCode == "busy", previous->id) : EnvelopeOk(id, JsonOperation(*previous), previous->id);
      AddOperationHeaders(response, *previous);
      if (previous->topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = wallpaper_.TopologyRevision();
      response.headers["Content-Type"] = "application/json; charset=utf-8";
      response.headers["Cache-Control"] = "no-store";
      response.headers["X-Content-Type-Options"] = "nosniff";
      return response;
    }
    if (request.body.size() > (kind == std::string("live") ? kLiveMaxBytes : kPngMaxBytes)) return Error(413, "payload_too_large", "Media exceeds the size limit", false, id);
    const auto operation = wallpaper_.Apply(kind, request.body, ContentType(request), requestValue("target", "x-focuslab-target"), requestValue("resolution", "x-focuslab-resolution"), requestValue("presetTitle", "x-focuslab-title"), key,
                                            Header(request, "x-focuslab-operation-id"));
    response.status = operation.state == "completed" ? 202 : 409;
    response.reason = StatusReason(response.status);
    response.body = operation.state == "failed" ? EnvelopeError(id, operation.errorCode.empty() ? "helper_error" : operation.errorCode, operation.errorMessage, operation.errorCode == "busy", operation.id)
                                                 : EnvelopeOk(id, JsonOperation(operation), operation.id);
    AddOperationHeaders(response, operation);
    if (operation.topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = wallpaper_.TopologyRevision();
  } else if (request.method == "POST" && path == "/wallpaper/control") {
    if (!Authorize(request, response)) return response;
    const auto action = JsonField(request.body, "action").empty() ? requestValue("action", "x-focuslab-action") : JsonField(request.body, "action");
    const auto bodyTarget = JsonField(request.body, "target");
    const auto operation = wallpaper_.Control(action, bodyTarget.empty() ? requestValue("target", "x-focuslab-target") : bodyTarget, Header(request, "idempotency-key"));
    response.status = operation.state == "failed" ? 409 : 200;
    response.reason = StatusReason(response.status);
    response.body = operation.state == "failed" ? EnvelopeError(id, operation.errorCode.empty() ? "invalid_state" : operation.errorCode, operation.errorMessage, false, operation.id)
                                                 : EnvelopeOk(id, JsonOperation(operation), operation.id);
    AddOperationHeaders(response, operation);
    if (operation.topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = wallpaper_.TopologyRevision();
  } else if (request.method == "GET" && path.rfind("/operations/", 0) == 0) {
    if (!Authorize(request, response)) return response;
    const auto operation = wallpaper_.GetOperation(PercentDecode(path.substr(12)));
    if (!operation) return Error(404, "helper_error", "Operation not found", false, id);
    response.body = EnvelopeOk(id, JsonOperation(*operation), operation->id);
    AddOperationHeaders(response, *operation);
    if (operation->topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = wallpaper_.TopologyRevision();
  } else if (request.method == "POST" && path.rfind("/operations/", 0) == 0 && path.ends_with("/cancel")) {
    if (!Authorize(request, response)) return response;
    const auto operation = wallpaper_.Cancel(PercentDecode(path.substr(12, path.size() - 19)));
    response.body = EnvelopeOk(id, JsonOperation(operation), operation.id);
    AddOperationHeaders(response, operation);
    if (operation.topologyRevision.empty()) response.headers["X-FocusLab-Topology-Revision"] = wallpaper_.TopologyRevision();
  } else {
    return Error(404, "helper_error", "Unknown endpoint", false, id);
  }
  response.headers["Content-Type"] = "application/json; charset=utf-8";
  response.headers["Cache-Control"] = "no-store";
  response.headers["X-Content-Type-Options"] = "nosniff";
  return response;
}

bool HelperService::Authorize(const HttpRequest& request, HttpResponse& response) {
  const auto supplied = Header(request, "authorization");
  const std::string prefix = "Bearer ";
  if (supplied.size() <= prefix.size() || Lower(supplied.substr(0, prefix.size())) != Lower(prefix) ||
      !tokens_.Authenticate(supplied.substr(prefix.size()), Header(request, "origin"))) {
    response = Error(401, "unauthorized", "Pairing token is missing or invalid", false, RequestId());
    AddCorsHeaders(response, request);
    return false;
  }
  return true;
}

HttpResponse HelperService::Error(int status, const std::string& code, const std::string& message, bool retryable,
                                  const std::string& requestId, const std::string& operationId) const {
  HttpResponse response;
  response.status = status;
  response.reason = StatusReason(status);
  response.headers["X-FocusLab-Protocol"] = kProtocol;
  response.headers["Content-Type"] = "application/json; charset=utf-8";
  response.headers["Cache-Control"] = "no-store";
  response.headers["X-Content-Type-Options"] = "nosniff";
  if (!operationId.empty()) response.headers["X-FocusLab-Operation-Id"] = operationId;
  response.body = EnvelopeError(requestId, code, message, retryable, operationId);
  return response;
}

std::string HelperService::Path(const std::string& target) {
  const auto separator = target.find('?');
  return target.substr(0, separator);
}

std::string HelperService::Query(const std::string& target, const std::string& key) {
  const auto separator = target.find('?');
  if (separator == std::string::npos) return {};
  std::string query = target.substr(separator + 1);
  size_t start = 0;
  while (start < query.size()) {
    const auto end = query.find('&', start);
    const auto item = query.substr(start, end == std::string::npos ? std::string::npos : end - start);
    const auto equals = item.find('=');
    if (PercentDecode(item.substr(0, equals)) == key) return PercentDecode(equals == std::string::npos ? std::string{} : item.substr(equals + 1));
    if (end == std::string::npos) break;
    start = end + 1;
  }
  return {};
}

std::string HelperService::JsonField(const std::string& body, const std::string& key) {
  const auto marker = "\"" + key + "\"";
  const auto at = body.find(marker);
  if (at == std::string::npos) return {};
  const auto colon = body.find(':', at + marker.size());
  if (colon == std::string::npos) return {};
  const auto quote = body.find('"', colon + 1);
  if (quote == std::string::npos) return {};
  const auto end = body.find('"', quote + 1);
  return end == std::string::npos ? std::string{} : body.substr(quote + 1, end - quote - 1);
}

std::string HelperService::ContentType(const HttpRequest& request) {
  auto contentType = Lower(Header(request, "content-type"));
  const auto semicolon = contentType.find(';');
  return contentType.substr(0, semicolon);
}

std::string HelperService::PercentDecode(std::string value) {
  for (size_t i = 0; i < value.size(); ++i) {
    if (value[i] == '%' && i + 2 < value.size()) {
      const auto hex = [](char character) -> int {
        if (character >= '0' && character <= '9') return character - '0';
        if (character >= 'a' && character <= 'f') return character - 'a' + 10;
        if (character >= 'A' && character <= 'F') return character - 'A' + 10;
        return -1;
      };
      const int high = hex(value[i + 1]), low = hex(value[i + 2]);
      if (high >= 0 && low >= 0) { value.replace(i, 3, 1, static_cast<char>((high << 4) | low)); }
    } else if (value[i] == '+') value[i] = ' ';
  }
  return value;
}

HttpServer::HttpServer(HelperService& service, uint16_t port) : service_(service), port_(port) {}
HttpServer::~HttpServer() { Stop(); }

bool HttpServer::Start() {
  WSADATA data{};
  if (WSAStartup(MAKEWORD(2, 2), &data) != 0) return false;
  SOCKET socket = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (socket == INVALID_SOCKET) { WSACleanup(); return false; }
  BOOL exclusive = TRUE;
  ::setsockopt(socket, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&exclusive), sizeof(exclusive));
  sockaddr_in address{}; address.sin_family = AF_INET; address.sin_port = htons(port_); inet_pton(AF_INET, kHost, &address.sin_addr);
  if (::bind(socket, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR || ::listen(socket, SOMAXCONN) == SOCKET_ERROR) {
    closesocket(socket); WSACleanup(); return false;
  }
  listener_ = reinterpret_cast<uintptr_t>(socket); listening_ = true; return true;
}

void HttpServer::Run() {
  while (listening_) {
    SOCKET client = accept(reinterpret_cast<SOCKET>(listener_), nullptr, nullptr);
    if (client == INVALID_SOCKET) { if (listening_) continue; break; }
    std::thread([this, client] { Serve(reinterpret_cast<uintptr_t>(client)); }).detach();
  }
}

void HttpServer::Stop() {
  if (!listener_) return;
  listening_ = false;
  closesocket(reinterpret_cast<SOCKET>(listener_));
  listener_ = 0;
  WSACleanup();
}

bool HttpServer::ReadRequest(uintptr_t value, HttpRequest& request) const {
  const SOCKET socket = reinterpret_cast<SOCKET>(value);
  std::string buffer; buffer.reserve(8192); char chunk[8192];
  size_t headerEnd = std::string::npos;
  while (headerEnd == std::string::npos && buffer.size() < 64 * 1024) {
    const int received = recv(socket, chunk, sizeof(chunk), 0);
    if (received <= 0) return false;
    buffer.append(chunk, received); headerEnd = buffer.find("\r\n\r\n");
  }
  if (headerEnd == std::string::npos) return false;
  std::istringstream lines(buffer.substr(0, headerEnd));
  std::string line;
  if (!std::getline(lines, line)) return false;
  if (!line.empty() && line.back() == '\r') line.pop_back();
  std::istringstream first(line); first >> request.method >> request.target;
  while (std::getline(lines, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    const auto colon = line.find(':'); if (colon == std::string::npos) continue;
    auto name = Lower(line.substr(0, colon)); auto valueText = line.substr(colon + 1);
    valueText.erase(valueText.begin(), std::find_if(valueText.begin(), valueText.end(), [](unsigned char c) { return !std::isspace(c); }));
    request.headers[name] = valueText;
  }
  const auto lengthText = Header(request, "content-length");
  size_t contentLength = 0; if (!lengthText.empty()) { try { contentLength = std::stoull(lengthText); } catch (...) { return false; } }
  if (contentLength > kLiveMaxBytes + 4 * 1024 * 1024) return false;
  request.body = buffer.substr(headerEnd + 4);
  while (request.body.size() < contentLength) {
    const int received = recv(socket, chunk, sizeof(chunk), 0); if (received <= 0) return false; request.body.append(chunk, received);
  }
  if (request.body.size() > contentLength) request.body.resize(contentLength);
  return true;
}

void HttpServer::Serve(uintptr_t value) {
  HttpRequest request; HttpResponse response;
  if (ReadRequest(value, request)) response = service_.Handle(request);
  else {
    response.status = 400; response.reason = "Bad Request";
    response.headers["X-FocusLab-Protocol"] = kProtocol;
    response.headers["Content-Type"] = "application/json; charset=utf-8";
    response.headers["Cache-Control"] = "no-store";
    response.headers["X-Content-Type-Options"] = "nosniff";
    response.body = EnvelopeError(NewId(), "helper_error", "Malformed HTTP request", false);
  }
  Send(value, response); closesocket(reinterpret_cast<SOCKET>(value));
}

bool HttpServer::Send(uintptr_t value, const HttpResponse& response) {
  const SOCKET socket = reinterpret_cast<SOCKET>(value);
  std::ostringstream output;
  output << "HTTP/1.1 " << response.status << ' ' << (response.reason.empty() ? StatusReason(response.status) : response.reason) << "\r\n";
  for (const auto& [name, valueText] : response.headers) output << name << ": " << valueText << "\r\n";
  output << "Content-Length: " << response.body.size() << "\r\nConnection: close\r\n\r\n" << response.body;
  const auto text = output.str(); size_t sent = 0;
  while (sent < text.size()) { const int count = send(socket, text.data() + sent, static_cast<int>(text.size() - sent), 0); if (count <= 0) return false; sent += count; }
  return true;
}

}  // namespace focuslab::native
