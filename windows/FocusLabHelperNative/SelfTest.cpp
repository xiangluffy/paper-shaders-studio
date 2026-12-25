#include "SelfTest.h"

#include "HttpServer.h"
#include "Protocol.h"

#include <windows.h>

#include <filesystem>
#include <iostream>

namespace focuslab::native {
namespace {
bool Check(bool condition, const char* name) {
  if (!condition) std::cerr << "FocusLab native self-test failed: " << name << "\n";
  return condition;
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
  ok &= Check(IsAllowedOrigin("http://localhost:4173"), "allowed localhost origin");
  ok &= Check(!IsAllowedOrigin("https://evil.example"), "reject foreign origin");
  HttpRequest health{"GET", "/health", {{"host", "127.0.0.1:47321"}}, {}};
  ok &= Check(service.Handle(health).status == 200, "health route");
  HttpRequest pair{"POST", "/pair/request", {{"host", "127.0.0.1:47321"}, {"origin", "http://localhost:4173"}, {"content-type", "application/json"}}, "{}"};
  const auto pairResponse = service.Handle(pair);
  ok &= Check(pairResponse.status == 200, "pair request route");
  // The challenge id is deliberately kept internal to the route contract in
  // this smoke test; a direct store test verifies one-time delivery and DPAPI.
  std::string expiry;
  const auto id = tokens.CreatePairing("http://localhost:4173", &expiry);
  ok &= Check(tokens.GetPairingStatus(id, "http://localhost:4173").status == "pending", "pending pairing");
  ok &= Check(tokens.ApprovePairing(id, "http://localhost:4173", true), "approve pairing");
  const auto approved = tokens.GetPairingStatus(id, "http://localhost:4173");
  ok &= Check(approved.status == "approved" && approved.hasToken && approved.token.size() >= 32, "one-time token delivery");
  ok &= Check(tokens.Authenticate(approved.token, "http://localhost:4173"), "token authentication");
  ok &= Check(!tokens.GetPairingStatus(id, "http://localhost:4173").hasToken, "token delivered once");
  tokens.Revoke();
  ok &= Check(!tokens.IsPaired(), "revoke token");
  std::filesystem::remove_all(directory, error);
  if (ok) std::cout << "FocusLab native self-test passed: protocol, DPAPI pairing, HTTP routes, one-time token, revoke.\n";
  return ok ? 0 : 1;
}
}  // namespace focuslab::native
