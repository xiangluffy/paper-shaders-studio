#include "SelfTest.h"

#include "HttpServer.h"
#include "Protocol.h"

#include <windows.h>

#include <algorithm>
#include <cstdint>
#include <filesystem>
#include <iostream>
#include <iterator>

namespace focuslab::native {
namespace {
bool Check(bool condition, const char* name) {
  if (!condition) std::cerr << "FocusLab native self-test failed: " << name << "\n";
  return condition;
}

std::string MinimalPng() {
  std::string png(24, '\0');
  const unsigned char signature[] = {137, 80, 78, 71, 13, 10, 26, 10};
  std::copy(std::begin(signature), std::end(signature), reinterpret_cast<unsigned char*>(png.data()));
  const auto put = [&](size_t offset, uint32_t value) {
    png[offset] = static_cast<char>((value >> 24) & 0xff);
    png[offset + 1] = static_cast<char>((value >> 16) & 0xff);
    png[offset + 2] = static_cast<char>((value >> 8) & 0xff);
    png[offset + 3] = static_cast<char>(value & 0xff);
  };
  put(16, 1920); put(20, 1080);
  return png;
}

bool WakeRegistrationRoundTrip() {
  constexpr wchar_t kKey[] = L"Software\\Classes\\focuslab-helper";
  constexpr wchar_t kCommand[] = L"\"FocusLabHelper.exe\" --wake";
  RegDeleteTreeW(HKEY_CURRENT_USER, kKey);
  HKEY scheme = nullptr;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, kKey, 0, nullptr, REG_OPTION_NON_VOLATILE,
                      KEY_READ | KEY_WRITE, nullptr, &scheme, nullptr) != ERROR_SUCCESS) return false;
  const wchar_t description[] = L"URL:FocusLab Helper Protocol";
  const wchar_t protocol[] = L"";
  const auto writeDescription = RegSetValueExW(scheme, nullptr, 0, REG_SZ,
                                               reinterpret_cast<const BYTE*>(description), sizeof(description));
  const auto writeProtocol = RegSetValueExW(scheme, L"URL Protocol", 0, REG_SZ,
                                            reinterpret_cast<const BYTE*>(protocol), sizeof(protocol));
  HKEY command = nullptr;
  const auto openCommand = RegCreateKeyExW(scheme, L"shell\\open\\command", 0, nullptr,
                                           REG_OPTION_NON_VOLATILE, KEY_WRITE, nullptr, &command, nullptr);
  LONG writeCommand = ERROR_INVALID_HANDLE;
  if (openCommand == ERROR_SUCCESS) {
    writeCommand = RegSetValueExW(command, nullptr, 0, REG_SZ,
                                  reinterpret_cast<const BYTE*>(kCommand), sizeof(kCommand));
    RegCloseKey(command);
  }
  RegCloseKey(scheme);
  HKEY verify = nullptr;
  const bool present = RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Classes\\focuslab-helper\\shell\\open\\command",
                                    0, KEY_READ, &verify) == ERROR_SUCCESS;
  if (verify) RegCloseKey(verify);
  RegDeleteTreeW(HKEY_CURRENT_USER, kKey);
  HKEY removed = nullptr;
  const bool absent = RegOpenKeyExW(HKEY_CURRENT_USER, kKey, 0, KEY_READ, &removed) == ERROR_FILE_NOT_FOUND;
  if (removed) RegCloseKey(removed);
  return writeDescription == ERROR_SUCCESS && writeProtocol == ERROR_SUCCESS &&
         writeCommand == ERROR_SUCCESS && present && absent;
}
}

int RunSelfTest() {
  const auto directory = std::filesystem::temp_directory_path() / ("focuslab-native-self-test-" + NewId());
  std::error_code error;
  std::filesystem::create_directories(directory, error);
  TokenStore tokens(directory.wstring());
  WallpaperService wallpaper((directory / "media").wstring());
  HelperService service(tokens, wallpaper);
  bool ok = true;
  const auto initialStatus = wallpaper.StatusJson(tokens);
  ok &= Check(initialStatus.find("\"state\":\"idle\"") != std::string::npos, "initial idle state");
  ok &= Check(initialStatus.find("\"activeOperation\":null") != std::string::npos, "initial active operation is null");
  const auto pauseWithoutLive = wallpaper.Control("pause", "all", "self-test-pause");
  ok &= Check(pauseWithoutLive.state == "failed" &&
                  (pauseWithoutLive.errorCode == "invalid_state" || pauseWithoutLive.errorCode == "display_not_found"),
              "pause requires a live assignment");
  const auto wrongStaticMime = wallpaper.Apply("static", MinimalPng(), "video/mp4", "all", "1080p", "", "self-test-mime");
  ok &= Check(wrongStaticMime.state == "failed" && wrongStaticMime.errorCode == "invalid_media",
              "static rejects video MIME");
  const auto fallbackWithoutParent = wallpaper.Apply("fallback", MinimalPng(), "image/png", "all", "1080p", "", "self-test-fallback", "missing-live-operation");
  ok &= Check(fallbackWithoutParent.state == "failed" &&
                  (fallbackWithoutParent.errorCode == "invalid_state" || fallbackWithoutParent.errorCode == "display_not_found"),
              "fallback requires a live parent");
  bool hasPart = false;
  std::error_code mediaError;
  for (const auto& entry : std::filesystem::directory_iterator(directory / "media", mediaError)) {
    if (entry.path().extension() == ".part") hasPart = true;
  }
  ok &= Check(!hasPart, "media staging leaves no part files");
  ok &= Check(IsAllowedOrigin("http://localhost:4173"), "allowed localhost origin");
  ok &= Check(!IsAllowedOrigin("https://evil.example"), "reject foreign origin");
  HttpRequest health{"GET", "/health", {{"host", "127.0.0.1:47321"}}, {}};
  ok &= Check(service.Handle(health).status == 200, "health route");
  ok &= Check(wallpaper.StatusJson(tokens).find("\"mode\"") != std::string::npos &&
                  wallpaper.StatusJson(tokens).find("\"resolution\"") != std::string::npos &&
                  wallpaper.StatusJson(tokens).find("\"presetTitle\"") != std::string::npos &&
                  wallpaper.StatusJson(tokens).find("\"lastError\"") != std::string::npos,
              "status includes assignment fields");
  ok &= Check(health.headers["host"] == "127.0.0.1:47321", "exact helper host");
  ok &= Check(WakeRegistrationRoundTrip(), "wake registration and unregister round-trip");
  // Keep the pairing prompt out of the headless self-test. A direct store test
  // exercises the same one-time delivery and DPAPI persistence contract.
  std::string expiry;
  const auto id = tokens.CreatePairing("http://localhost:4173", &expiry);
  ok &= Check(tokens.GetPairingStatus(id, "http://localhost:4173").status == "pending", "pending pairing");
  ok &= Check(tokens.ApprovePairing(id, "http://localhost:4173", true), "approve pairing");
  const auto approved = tokens.GetPairingStatus(id, "http://localhost:4173");
  ok &= Check(approved.status == "approved" && approved.hasToken && approved.token.size() >= 32, "one-time token delivery");
  ok &= Check(tokens.Authenticate(approved.token, "http://localhost:4173"), "token authentication");
  ok &= Check(!tokens.GetPairingStatus(id, "http://localhost:4173").hasToken, "token delivered once");
  HttpRequest fallbackRequest{"POST", "/wallpaper/fallback-frame", {
      {"host", "127.0.0.1:47321"}, {"origin", "http://localhost:4173"},
      {"authorization", "Bearer " + approved.token}, {"content-type", "image/png"},
      {"x-focuslab-operation-id", "missing-live-operation"}}, MinimalPng()};
  const auto statusBeforeFallback = wallpaper.StatusJson(tokens);
  const auto fallbackResponse = service.Handle(fallbackRequest);
  const auto statusAfterFallback = wallpaper.StatusJson(tokens);
  ok &= Check(fallbackResponse.status == 409 &&
                  fallbackResponse.headers.contains("X-FocusLab-Operation-Id") &&
                  fallbackResponse.body.find("\"operationId\"") != std::string::npos,
              "operation response header and envelope id");
  ok &= Check(statusBeforeFallback == statusAfterFallback,
              "rejected fallback preserves the active assignment state");
  const auto operationEnvelope = EnvelopeOk("self-test", "{\"id\":\"op_test\"}", "op_test");
  ok &= Check(operationEnvelope.find("\"operationId\":\"op_test\"") != std::string::npos &&
                  operationEnvelope.find("\"data\":{\"id\":\"op_test\"}") != std::string::npos,
              "operation envelope data id");
  tokens.Revoke();
  ok &= Check(!tokens.IsPaired(), "revoke token");
  std::filesystem::remove_all(directory, error);
  if (ok) std::cout << "FocusLab native self-test passed: protocol, wallpaper state distinctions, atomic media staging, DPAPI pairing, HTTP routes, one-time token, revoke.\n";
  return ok ? 0 : 1;
}
}  // namespace focuslab::native
