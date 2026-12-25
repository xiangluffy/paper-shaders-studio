#pragma once

#include "Protocol.h"

#include <chrono>
#include <map>
#include <mutex>
#include <optional>
#include <string>

namespace focuslab::native {

// User-scoped pairing storage. The on-disk payload is always encrypted with
// Windows DPAPI and never contains the pairing token in plaintext.
class TokenStore final {
 public:
  explicit TokenStore(std::wstring directory = {});

  bool IsPaired() const;
  bool Authenticate(const std::string& token, const std::string& origin) const;
  std::string CreatePairing(const std::string& origin, std::string* expiresAt = nullptr);
  PairStatus GetPairingStatus(const std::string& pairingId, const std::string& origin);
  bool ApprovePairing(const std::string& pairingId, const std::string& origin, bool approved);
  bool CancelPairing(const std::string& pairingId, const std::string& origin);
  void Revoke();
  const std::wstring& TokenPath() const noexcept { return tokenPath_; }

 private:
  struct Pending {
    std::string id;
    std::string origin;
    std::chrono::system_clock::time_point expires;
    bool approved = false;
    bool delivered = false;
  };

  std::map<std::string, std::string> ReadTokens() const;
  bool WriteTokens(const std::map<std::string, std::string>& tokens) const;
  static std::string RandomToken();
  static std::string ExpiryString(std::chrono::system_clock::time_point value);
  static bool SecureEqual(const std::string& left, const std::string& right);

  mutable std::mutex mutex_;
  Pending pending_{};
  bool hasPending_ = false;
  std::string lastPairingId_;
  std::string lastPairingStatus_;
  std::wstring directory_;
  std::wstring tokenPath_;
};

}  // namespace focuslab::native
