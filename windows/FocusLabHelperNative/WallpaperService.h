#pragma once

#include "DisplayService.h"
#include "MediaHost.h"
#include "Protocol.h"
#include "TokenStore.h"

#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace focuslab::native {

struct Operation {
  std::string id;
  std::string kind;
  std::string state;
  std::string createdAt;
  std::string updatedAt;
  std::string errorCode;
  std::string errorMessage;
  std::string target;
  std::string topologyRevision;
};

class WallpaperService final {
 public:
  explicit WallpaperService(std::wstring mediaDirectory = {});
  ~WallpaperService();

  std::string TopologyRevision() const;
  std::string StatusJson(const TokenStore& tokens) const;
  std::optional<Operation> GetOperation(const std::string& id) const;
  std::optional<Operation> FindIdempotency(const std::string& key) const;
  Operation Cancel(const std::string& id);
  Operation Control(const std::string& action, const std::string& target, const std::string& idempotencyKey = {});
  Operation Apply(const std::string& kind, const std::string& body, const std::string& contentType,
                  const std::string& target, const std::string& resolution, const std::string& title,
                  const std::string& idempotencyKey, const std::string& parentOperationId = {});
  void RevokeAndStop();

 private:
  struct Assignment {
    std::string state = "idle";
    std::string mode = "static";
    std::string resolution;
    std::string title;
    std::string operationId;
    std::string lastError;
    std::wstring path;
    std::wstring fallbackPath;
    std::wstring previousStaticPath;
    std::shared_ptr<MediaHost> host;
  };

  Operation NewOperation(const std::string& kind, const std::string& target, const std::string& topology);
  static std::string OperationJson(const Operation& operation);
  static std::string NormalizeTarget(const std::string& target);
  bool SaveMedia(const std::string& body, const std::string& kind, std::wstring& path) const;
  void PruneMedia() const;
  static void RemoveMedia(const std::wstring& path);
  bool ValidatePng(const std::string& body, const std::string& resolution) const;
  bool ValidateMp4(const std::string& body) const;
  std::vector<Display> Resolve(const std::string& target) const;
  static std::wstring ToWide(const std::string& value);
  static std::string ToUtf8(const std::wstring& value);

  mutable std::mutex mutex_;
  DisplayService displays_;
  std::wstring mediaDirectory_;
  std::map<std::string, Operation> operations_;
  std::map<std::string, std::string> idempotency_;
  std::map<std::string, Assignment> assignments_;
  std::string activeOperation_;
  long stateRevision_ = 0;
  std::string updatedAt_ = IsoNow();
};

}  // namespace focuslab::native
