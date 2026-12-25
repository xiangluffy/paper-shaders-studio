#include "TokenStore.h"

#include <windows.h>
#include <bcrypt.h>
#include <wincrypt.h>

#include <algorithm>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <vector>

#pragma comment(lib, "bcrypt.lib")
#pragma comment(lib, "crypt32.lib")

namespace focuslab::native {
namespace {
struct Blob {
  DWORD size = 0;
  BYTE* data = nullptr;
};

bool Protect(const std::vector<BYTE>& plain, std::vector<BYTE>& encrypted) {
  Blob input{static_cast<DWORD>(plain.size()), const_cast<BYTE*>(plain.data())};
  Blob output{};
  if (!CryptProtectData(reinterpret_cast<DATA_BLOB*>(&input), L"FocusLab Helper pairing token",
                        nullptr, nullptr, nullptr, 0, reinterpret_cast<DATA_BLOB*>(&output))) return false;
  encrypted.assign(output.data, output.data + output.size);
  LocalFree(output.data);
  return true;
}

bool Unprotect(const std::vector<BYTE>& encrypted, std::vector<BYTE>& plain) {
  Blob input{static_cast<DWORD>(encrypted.size()), const_cast<BYTE*>(encrypted.data())};
  Blob output{};
  if (!CryptUnprotectData(reinterpret_cast<DATA_BLOB*>(&input), nullptr, nullptr, nullptr, nullptr, 0,
                          reinterpret_cast<DATA_BLOB*>(&output))) return false;
  plain.assign(output.data, output.data + output.size);
  LocalFree(output.data);
  return true;
}

void PushU32(std::vector<BYTE>& output, uint32_t value) {
  output.push_back(static_cast<BYTE>(value));
  output.push_back(static_cast<BYTE>(value >> 8));
  output.push_back(static_cast<BYTE>(value >> 16));
  output.push_back(static_cast<BYTE>(value >> 24));
}

bool ReadU32(const std::vector<BYTE>& data, size_t& offset, uint32_t& value) {
  if (offset + 4 > data.size()) return false;
  value = static_cast<uint32_t>(data[offset]) | (static_cast<uint32_t>(data[offset + 1]) << 8) |
          (static_cast<uint32_t>(data[offset + 2]) << 16) | (static_cast<uint32_t>(data[offset + 3]) << 24);
  offset += 4;
  return true;
}

void PushString(std::vector<BYTE>& output, const std::string& value) {
  PushU32(output, static_cast<uint32_t>(value.size()));
  output.insert(output.end(), value.begin(), value.end());
}

bool ReadString(const std::vector<BYTE>& data, size_t& offset, std::string& value) {
  uint32_t size = 0;
  if (!ReadU32(data, offset, size) || size > 4096 || offset + size > data.size()) return false;
  value.assign(reinterpret_cast<const char*>(data.data() + offset), size);
  offset += size;
  return true;
}
}  // namespace

TokenStore::TokenStore(std::wstring directory) {
  if (directory.empty()) {
    wchar_t path[MAX_PATH]{};
    const auto length = GetEnvironmentVariableW(L"LOCALAPPDATA", path, MAX_PATH);
    directory = length && length < MAX_PATH ? std::wstring(path, length) + L"\\FocusLabHelperNative"
                                            : L".\\FocusLabHelperNative";
  }
  directory_ = std::move(directory);
  tokenPath_ = directory_ + L"\\pair-token.dpapi";
  std::error_code error;
  std::filesystem::create_directories(directory_, error);
}

bool TokenStore::IsPaired() const {
  std::lock_guard lock(mutex_);
  return !ReadTokens().empty();
}

bool TokenStore::Authenticate(const std::string& token, const std::string& origin) const {
  if (token.empty()) return false;
  std::lock_guard lock(mutex_);
  const auto tokens = ReadTokens();
  if (!origin.empty()) {
    const auto it = tokens.find(origin);
    return it != tokens.end() && SecureEqual(it->second, token);
  }
  return std::any_of(tokens.begin(), tokens.end(), [&](const auto& item) { return SecureEqual(item.second, token); });
}

std::string TokenStore::CreatePairing(const std::string& origin, std::string* expiresAt) {
  std::lock_guard lock(mutex_);
  pending_ = Pending{NewId("pair_"), origin, std::chrono::system_clock::now() + std::chrono::seconds(120), false, false};
  hasPending_ = true;
  lastPairingId_.clear();
  lastPairingStatus_.clear();
  if (expiresAt) *expiresAt = ExpiryString(pending_.expires);
  return pending_.id;
}

PairStatus TokenStore::GetPairingStatus(const std::string& pairingId, const std::string& origin) {
  std::lock_guard lock(mutex_);
  PairStatus result{};
  result.status = "expired";
  if (!hasPending_ || !SecureEqual(pending_.id, pairingId) || pending_.origin != origin) {
    if (lastPairingId_ == pairingId && !lastPairingStatus_.empty()) result.status = lastPairingStatus_;
    return result;
  }
  if (std::chrono::system_clock::now() >= pending_.expires) {
    lastPairingId_ = pending_.id;
    lastPairingStatus_ = "expired";
    hasPending_ = false;
    return result;
  }
  result.status = pending_.approved ? "approved" : "pending";
  result.expiresAt = ExpiryString(pending_.expires);
  result.hasExpiry = true;
  if (pending_.approved && !pending_.delivered) {
    const auto token = RandomToken();
    auto tokens = ReadTokens();
    tokens[origin] = token;
    if (!WriteTokens(tokens)) {
      result.status = "expired";
      result.hasExpiry = false;
      return result;
    }
    result.token = token;
    result.hasToken = true;
    pending_.delivered = true;
    lastPairingId_ = pending_.id;
    lastPairingStatus_ = "approved";
  }
  return result;
}

bool TokenStore::ApprovePairing(const std::string& pairingId, const std::string& origin, bool approved) {
  std::lock_guard lock(mutex_);
  if (!hasPending_ || !SecureEqual(pending_.id, pairingId) || pending_.origin != origin ||
      std::chrono::system_clock::now() >= pending_.expires) {
    if (hasPending_ && pending_.id == pairingId) {
      lastPairingId_ = pairingId;
      lastPairingStatus_ = "expired";
      hasPending_ = false;
    }
    return false;
  }
  if (!approved) {
    lastPairingId_ = pairingId;
    lastPairingStatus_ = "denied";
    hasPending_ = false;
  } else {
    pending_.approved = true;
  }
  return true;
}

bool TokenStore::CancelPairing(const std::string& pairingId, const std::string& origin) {
  std::lock_guard lock(mutex_);
  if (!hasPending_ || pending_.id != pairingId || pending_.origin != origin) return false;
  lastPairingId_ = pairingId;
  lastPairingStatus_ = "denied";
  hasPending_ = false;
  return true;
}

void TokenStore::Revoke() {
  std::lock_guard lock(mutex_);
  hasPending_ = false;
  lastPairingId_.clear();
  lastPairingStatus_.clear();
  DeleteFileW(tokenPath_.c_str());
}

std::map<std::string, std::string> TokenStore::ReadTokens() const {
  std::ifstream file(tokenPath_, std::ios::binary);
  if (!file) return {};
  const std::vector<BYTE> encrypted((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
  std::vector<BYTE> plain;
  if (encrypted.empty() || !Unprotect(encrypted, plain) || plain.size() < 8) return {};
  size_t offset = 0;
  uint32_t magic = 0, count = 0;
  if (!ReadU32(plain, offset, magic) || !ReadU32(plain, offset, count) || magic != 0x314C5046u || count > 64) return {};
  std::map<std::string, std::string> result;
  for (uint32_t i = 0; i < count; ++i) {
    std::string origin, token;
    if (!ReadString(plain, offset, origin) || !ReadString(plain, offset, token)) return {};
    result.emplace(std::move(origin), std::move(token));
  }
  return result;
}

bool TokenStore::WriteTokens(const std::map<std::string, std::string>& tokens) const {
  std::vector<BYTE> plain;
  PushU32(plain, 0x314C5046u);
  PushU32(plain, static_cast<uint32_t>(tokens.size()));
  for (const auto& [origin, token] : tokens) {
    PushString(plain, origin);
    PushString(plain, token);
  }
  std::vector<BYTE> encrypted;
  if (!Protect(plain, encrypted)) return false;
  std::error_code error;
  std::filesystem::create_directories(directory_, error);
  const auto temporaryId = NewId();
  const auto temporary = tokenPath_ + L"." + std::wstring(temporaryId.begin(), temporaryId.end()) + L".tmp";
  {
    std::ofstream file(temporary, std::ios::binary | std::ios::trunc);
    if (!file) return false;
    file.write(reinterpret_cast<const char*>(encrypted.data()), static_cast<std::streamsize>(encrypted.size()));
    if (!file.good()) return false;
  }
  return MoveFileExW(temporary.c_str(), tokenPath_.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != FALSE;
}

std::string TokenStore::RandomToken() {
  std::vector<BYTE> bytes(32);
  if (BCryptGenRandom(nullptr, bytes.data(), static_cast<ULONG>(bytes.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) != 0) return {};
  static constexpr char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string result;
  result.reserve(44);
  for (size_t i = 0; i < bytes.size(); i += 3) {
    const uint32_t chunk = (static_cast<uint32_t>(bytes[i]) << 16) |
                           (static_cast<uint32_t>(i + 1 < bytes.size() ? bytes[i + 1] : 0) << 8) |
                           (i + 2 < bytes.size() ? bytes[i + 2] : 0);
    result.push_back(alphabet[(chunk >> 18) & 63]);
    result.push_back(alphabet[(chunk >> 12) & 63]);
    result.push_back(i + 1 < bytes.size() ? alphabet[(chunk >> 6) & 63] : '=');
    result.push_back(i + 2 < bytes.size() ? alphabet[chunk & 63] : '=');
  }
  return result;
}

std::string TokenStore::ExpiryString(std::chrono::system_clock::time_point value) {
  const auto time = std::chrono::system_clock::to_time_t(value);
  std::tm utc{};
  gmtime_s(&utc, &time);
  char buffer[32]{};
  std::strftime(buffer, sizeof(buffer), "%Y-%m-%dT%H:%M:%SZ", &utc);
  return buffer;
}

bool TokenStore::SecureEqual(const std::string& left, const std::string& right) {
  if (left.size() != right.size()) return false;
  unsigned char difference = 0;
  for (size_t i = 0; i < left.size(); ++i) difference |= static_cast<unsigned char>(left[i] ^ right[i]);
  return difference == 0;
}

}  // namespace focuslab::native
