#include "WallpaperService.h"

#include <windows.h>

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <optional>
#include <set>
#include <utility>
#include <vector>

namespace focuslab::native {
namespace {
std::string JsonOperation(const Operation& operation) {
  std::string result = "{\"id\":" + JsonString(operation.id) + ",\"kind\":" + JsonString(operation.kind) +
                       ",\"state\":" + JsonString(operation.state) + ",\"createdAt\":" + JsonString(operation.createdAt) +
                       ",\"updatedAt\":" + JsonString(operation.updatedAt);
  if (!operation.errorMessage.empty()) {
    result += ",\"error\":{\"code\":" + JsonString(operation.errorCode) + ",\"message\":" +
              JsonString(operation.errorMessage) + ",\"retryable\":false}";
  }
  if (!operation.topologyRevision.empty()) result += ",\"displayTopologyRevision\":" + JsonString(operation.topologyRevision);
  return result + "}";
}

bool IsTerminal(const std::string& state) {
  return state == "completed" || state == "failed" || state == "cancelled";
}

std::wstring CurrentDesktopPath() {
  wchar_t path[MAX_PATH]{};
  return SystemParametersInfoW(SPI_GETDESKWALLPAPER, MAX_PATH, path, 0) && path[0] != L'\0' ? path : L"";
}

bool SetDesktopPath(const std::wstring& path) {
  return !path.empty() && SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, const_cast<wchar_t*>(path.c_str()),
                                                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE) != FALSE;
}

}  // namespace

WallpaperService::WallpaperService(std::wstring mediaDirectory) {
  if (mediaDirectory.empty()) {
    wchar_t path[MAX_PATH]{};
    const auto length = GetEnvironmentVariableW(L"LOCALAPPDATA", path, MAX_PATH);
    mediaDirectory = length && length < MAX_PATH ? std::wstring(path, length) + L"\\FocusLabHelperNative\\media"
                                                  : L".\\FocusLabHelperNative\\media";
  }
  mediaDirectory_ = std::move(mediaDirectory);
  std::error_code error;
  std::filesystem::create_directories(mediaDirectory_, error);
  // A process crash can leave upload staging files behind. They are never valid
  // wallpaper media and must not be picked up by the retention pass.
  for (const auto& entry : std::filesystem::directory_iterator(mediaDirectory_, error)) {
    if (error) break;
    if (entry.is_regular_file(error) && entry.path().extension() == L".part") std::filesystem::remove(entry.path(), error);
  }
}

WallpaperService::~WallpaperService() { RevokeAndStop(); }

std::string WallpaperService::TopologyRevision() const { return displays_.TopologyRevision(); }

std::string WallpaperService::StatusJson(const TokenStore& tokens) const {
  std::lock_guard lock(mutex_);
  const auto displays = displays_.Enumerate();
  std::string state = "idle";
  if (!activeOperation_.empty()) {
    const auto operation = operations_.find(activeOperation_);
    if (operation != operations_.end() && !IsTerminal(operation->second.state)) {
      state = operation->second.state == "applying" ? "applying" : "uploading";
    }
  }
  for (const auto& [id, assignment] : assignments_) if (!assignment.lastError.empty()) state = "error";
  if (state != "error") for (const auto& [id, assignment] : assignments_) if (assignment.state == "running") state = "running";
  if (state != "error" && state != "running") for (const auto& [id, assignment] : assignments_) if (assignment.state == "paused") state = "paused";
  std::string result = "{\"protocol\":\"1.0\",\"version\":\"" + std::string(kHelperVersion) +
                       "\",\"platform\":\"win32\",\"paired\":" + (tokens.IsPaired() ? "true" : "false") +
                       ",\"state\":" + JsonString(state) + ",\"stateRevision\":" + std::to_string(stateRevision_) +
                       ",\"displayTopologyRevision\":" + JsonString(TopologyRevision()) + ",\"updatedAt\":" + JsonString(updatedAt_) +
                       ",\"displays\":[";
  for (size_t index = 0; index < displays.size(); ++index) {
    if (index) result += ',';
    const auto& display = displays[index];
    const auto found = assignments_.find(display.id);
    const auto stateValue = found == assignments_.end() ? "idle" : found->second.state;
    result += "{\"id\":" + JsonString(display.id) + ",\"name\":" + JsonString(display.name) +
              ",\"width\":" + std::to_string(display.width) + ",\"height\":" + std::to_string(display.height) +
              ",\"scale\":" + std::to_string(display.scale) + ",\"isMain\":" + (display.isMain ? "true" : "false") +
              ",\"state\":" + JsonString(stateValue) + ",\"mode\":" +
              JsonString(found == assignments_.end() ? "static" : found->second.mode) +
              ",\"resolution\":" + JsonString(found == assignments_.end() ? "" : found->second.resolution) +
              ",\"presetTitle\":" + JsonString(found == assignments_.end() ? "" : found->second.title) +
              ",\"lastError\":";
    if (found != assignments_.end()) {
      const auto& assignment = found->second;
      result += assignment.lastError.empty() ? "null" : JsonString(assignment.lastError);
    } else {
      result += "null";
    }
    result += "}";
  }
  result += "],\"activeOperation\":" + (activeOperation_.empty() ? "null" : JsonString(activeOperation_)) + "}";
  return result;
}

std::optional<Operation> WallpaperService::GetOperation(const std::string& id) const {
  std::lock_guard lock(mutex_);
  const auto it = operations_.find(id);
  return it == operations_.end() ? std::nullopt : std::optional<Operation>(it->second);
}

std::optional<Operation> WallpaperService::FindIdempotency(const std::string& key) const {
  std::lock_guard lock(mutex_);
  const auto it = idempotency_.find(key);
  if (it == idempotency_.end()) return std::nullopt;
  const auto operation = operations_.find(it->second);
  return operation == operations_.end() ? std::nullopt : std::optional<Operation>(operation->second);
}

Operation WallpaperService::Cancel(const std::string& id) {
  std::lock_guard lock(mutex_);
  auto it = operations_.find(id);
  if (it == operations_.end()) return Operation{id, "", "failed", IsoNow(), IsoNow(), "invalid_state", "Operation not found"};
  if (it->second.state != "completed" && it->second.state != "failed" && it->second.state != "cancelled") {
    it->second.state = "cancelled";
    it->second.updatedAt = IsoNow();
    if (activeOperation_ == id) activeOperation_.clear();
    ++stateRevision_;
    updatedAt_ = it->second.updatedAt;
  }
  return it->second;
}

Operation WallpaperService::Control(const std::string& action, const std::string& target, const std::string& idempotencyKey) {
  std::unique_lock lock(mutex_);
  if (!idempotencyKey.empty()) {
    const auto previous = idempotency_.find(idempotencyKey);
    if (previous != idempotency_.end()) return operations_[previous->second];
  }
  Operation operation{NewId("op_"), "control", "completed", IsoNow(), IsoNow()};
  if (action != "pause" && action != "resume" && action != "stop") {
    operation.state = "failed"; operation.errorCode = "invalid_state"; operation.errorMessage = "Unknown control action";
    operations_[operation.id] = operation;
    if (!idempotencyKey.empty()) idempotency_[idempotencyKey] = operation.id;
    return operation;
  }
  const auto selected = Resolve(target);
  if (selected.empty()) {
    operation.state = "failed"; operation.errorCode = "display_not_found";
    operation.errorMessage = "The selected display is no longer present";
  }
  for (const auto& display : selected) {
    auto it = assignments_.find(display.id);
    if (it == assignments_.end() || it->second.mode != "live" ||
        (action != "stop" && (!it->second.host || !it->second.host->Attached()))) {
      if (action != "stop") { operation.state = "failed"; operation.errorCode = "invalid_state"; operation.errorMessage = "The selected display has no live wallpaper"; break; }
      continue;
    }
    if (!it->second.host) {
      it->second.state = "idle";
      it->second.mode = "static";
      it->second.operationId.clear();
      it->second.lastError.clear();
      continue;
    }
    const auto host = it->second.host;
    if (action == "pause") {
      lock.unlock();
      const bool paused = host->Pause();
      lock.lock();
      it = assignments_.find(display.id);
      if (!paused || it == assignments_.end()) { operation.state = "failed"; operation.errorCode = "helper_error"; operation.errorMessage = "The live wallpaper could not be paused"; break; }
      it->second.state = "paused";
    } else if (action == "resume") {
      lock.unlock();
      const bool resumed = host->Resume();
      lock.lock();
      it = assignments_.find(display.id);
      if (!resumed || it == assignments_.end()) { operation.state = "failed"; operation.errorCode = "helper_error"; operation.errorMessage = "The live wallpaper could not be resumed"; break; }
      it->second.state = "running"; it->second.lastError.clear();
    } else {
      const auto restore = !it->second.fallbackPath.empty() ? it->second.fallbackPath :
                           !it->second.previousStaticPath.empty() ? it->second.previousStaticPath : std::wstring{};
      lock.unlock();
      host->Stop();
      const bool restored = restore.empty() || SetDesktopPath(restore);
      lock.lock();
      it = assignments_.find(display.id);
      if (it == assignments_.end()) continue;
      auto& assignment = it->second;
      assignment.host.reset();
      if (!restored) {
        assignment.state = "error"; assignment.lastError = "The fallback wallpaper could not be restored.";
        operation.state = "failed"; operation.errorCode = "helper_error"; operation.errorMessage = assignment.lastError; break;
      }
      assignment.path = restore; assignment.fallbackPath.clear(); assignment.previousStaticPath.clear();
      assignment.state = "idle"; assignment.mode = "static"; assignment.operationId.clear(); assignment.lastError.clear();
    }
  }
  operations_[operation.id] = operation;
  if (!idempotencyKey.empty()) idempotency_[idempotencyKey] = operation.id;
  ++stateRevision_; updatedAt_ = operation.updatedAt;
  if (operation.state == "completed") PruneMedia();
  return operation;
}

Operation WallpaperService::Apply(const std::string& kind, const std::string& body, const std::string& contentType,
                                  const std::string& target, const std::string& resolution, const std::string& title,
                                  const std::string& idempotencyKey, const std::string& parentOperationId) {
  std::unique_lock lock(mutex_);
  if (!idempotencyKey.empty()) {
    const auto previous = idempotency_.find(idempotencyKey);
    if (previous != idempotency_.end()) return operations_[previous->second];
  }
  const auto operationKind = kind == "fallback" ? "fallback-frame" : kind;
  if (!activeOperation_.empty()) return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "busy", "Another wallpaper operation is still active"};
  const auto expectedType = kind == "live" ? "video/mp4" : "image/png";
  if (contentType != expectedType) return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "invalid_media", "Raw PNG or MP4 with its exact MIME is required"};
  if ((kind == "live" && !ValidateMp4(body)) || (kind != "live" && !ValidatePng(body, resolution)))
    return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "invalid_media", "The media payload is invalid"};
  const auto selected = Resolve(target);
  if (selected.empty()) return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "display_not_found", "The selected display is no longer present"};
  if (kind == "fallback") {
    const auto parent = operations_.find(parentOperationId);
    if (parent == operations_.end() || parent->second.kind != "live" || parent->second.state != "completed" ||
        parent->second.target != (target.empty() ? "all" : target)) {
      return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "invalid_state",
                       "Fallback frame requires the matching completed live operation"};
    }
    for (const auto& display : selected) {
      const auto assignment = assignments_.find(display.id);
      if (assignment == assignments_.end() || assignment->second.mode != "live" || !assignment->second.host ||
          !assignment->second.host->Attached() || assignment->second.operationId != parentOperationId) {
        return Operation{NewId("op_"), operationKind, "failed", IsoNow(), IsoNow(), "invalid_state",
                         "The live wallpaper was replaced on a selected display"};
      }
    }
  }
  const auto topology = TopologyRevision();
  auto operation = NewOperation(operationKind, target.empty() ? "all" : target, topology);
  if (idempotencyKey.empty() == false) idempotency_[idempotencyKey] = operation.id;
  if (body.size() > (kind == "live" ? kLiveMaxBytes : kPngMaxBytes)) {
    operation.state = "failed"; operation.errorCode = "payload_too_large"; operation.errorMessage = "Media exceeds the size limit";
  } else {
    std::wstring path;
    if (!SaveMedia(body, kind, path)) { operation.state = "failed"; operation.errorCode = "helper_error"; operation.errorMessage = "Media could not be staged"; }
    else {
      bool success = true;
      for (const auto& display : selected) {
        if (kind == "live") {
          auto host = std::make_shared<MediaHost>();
          // DesktopHost and MediaPlayer are apartment-affine. Do not hold the
          // service mutex while waiting for their STA thread to create a host
          // and decode the first frame; teardown/rebuild callbacks must remain
          // free to complete independently.
          lock.unlock();
          success = host->Attach(path, display, resolution.empty() ? "4k" : resolution) && host->Reveal();
          lock.lock();
          if (success) {
            auto& assignment = assignments_[display.id];
            const auto previousStatic = assignment.mode == "static" && !assignment.path.empty() ? assignment.path :
                                        !assignment.previousStaticPath.empty() ? assignment.previousStaticPath : CurrentDesktopPath();
            const auto previousHost = assignment.host;
            assignment.host = std::move(host); assignment.state = "running"; assignment.mode = "live";
            assignment.operationId = operation.id; assignment.lastError.clear(); assignment.fallbackPath.clear();
            assignment.previousStaticPath = previousStatic;
            assignment.path = path; assignment.resolution = resolution.empty() ? "4k" : resolution; assignment.title = title;
            if (previousHost) {
              lock.unlock();
              previousHost->Stop();
              lock.lock();
            }
          }
        } else if (kind == "fallback") {
          // Keep the live host running while the static fallback frame is
          // placed underneath it. The assignment remains running/paused and
          // mode=live until the parent operation is explicitly stopped.
          lock.unlock();
          const bool fallbackSet = SetDesktopPath(path);
          lock.lock();
          success = fallbackSet;
          if (success) assignments_[display.id].fallbackPath = path;
        } else {
          auto& assignment = assignments_[display.id];
          const auto previousHost = assignment.host;
          lock.unlock();
          if (previousHost) previousHost->Stop();
          success = SetDesktopPath(path);
          lock.lock();
          auto current = assignments_.find(display.id);
          if (current == assignments_.end()) {
            success = false;
          } else {
            auto& currentAssignment = current->second;
            currentAssignment.host.reset();
            if (success) {
              currentAssignment.state = "idle"; currentAssignment.mode = "static"; currentAssignment.operationId = operation.id;
              currentAssignment.lastError.clear(); currentAssignment.fallbackPath.clear(); currentAssignment.previousStaticPath.clear();
              currentAssignment.path = path; currentAssignment.resolution = resolution; currentAssignment.title = title;
            }
          }
        }
        if (!success) break;
      }
      if (success) operation.state = "completed";
      else { operation.state = "failed"; operation.errorCode = "helper_error"; operation.errorMessage = "Windows rejected the desktop surface"; }
      if (!success) RemoveMedia(path);
    }
  }
  operation.updatedAt = IsoNow();
  operations_[operation.id] = operation;
  activeOperation_.clear();
  ++stateRevision_; updatedAt_ = operation.updatedAt;
  if (operation.state == "completed") PruneMedia();
  return operation;
}

void WallpaperService::RevokeAndStop() {
  std::vector<std::shared_ptr<MediaHost>> hosts;
  {
    std::lock_guard lock(mutex_);
    for (auto& [id, assignment] : assignments_) if (assignment.host) hosts.push_back(std::move(assignment.host));
    assignments_.clear();
  }
  for (const auto& host : hosts) if (host) host->Stop();
}

Operation WallpaperService::NewOperation(const std::string& kind, const std::string& target, const std::string& topology) {
  Operation operation{NewId("op_"), kind, "uploading", IsoNow(), IsoNow(), {}, {}, target, topology};
  operations_[operation.id] = operation;
  activeOperation_ = operation.id;
  ++stateRevision_; updatedAt_ = operation.updatedAt;
  return operation;
}

bool WallpaperService::SaveMedia(const std::string& body, const std::string& kind, std::wstring& path) const {
  const auto name = ToWide(NewId()) + (kind == "live" ? L".mp4" : L".png");
  const auto destination = mediaDirectory_ + L"\\" + name;
  const auto staging = destination + L".part";
  std::ofstream file(staging, std::ios::binary | std::ios::trunc);
  if (!file) return false;
  file.write(body.data(), static_cast<std::streamsize>(body.size()));
  file.flush();
  const bool written = file.good();
  file.close();
  if (!written) { RemoveMedia(staging); return false; }
  // Rename on the same volume is atomic. The final extension is only exposed
  // after the complete payload has been flushed and closed.
  if (!MoveFileExW(staging.c_str(), destination.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
    RemoveMedia(staging); return false;
  }
  path = destination;
  return true;
}

void WallpaperService::RemoveMedia(const std::wstring& path) {
  if (!path.empty()) DeleteFileW(path.c_str());
}

void WallpaperService::PruneMedia() const {
  std::error_code error;
  std::set<std::wstring> retained;
  for (const auto& [id, assignment] : assignments_) {
    if (!assignment.path.empty()) retained.insert(assignment.path);
    if (!assignment.fallbackPath.empty()) retained.insert(assignment.fallbackPath);
    if (!assignment.previousStaticPath.empty()) retained.insert(assignment.previousStaticPath);
  }
  struct Candidate { std::filesystem::path path; std::filesystem::file_time_type time; };
  std::vector<Candidate> candidates;
  for (const auto& entry : std::filesystem::directory_iterator(mediaDirectory_, error)) {
    if (error) break;
    if (!entry.is_regular_file(error)) continue;
    const auto path = entry.path();
    if (path.extension() == L".part") { std::filesystem::remove(path, error); continue; }
    if (path.extension() != L".png" && path.extension() != L".mp4") continue;
    if (retained.contains(path.wstring())) continue;
    candidates.push_back({path, entry.last_write_time(error)});
  }
  std::sort(candidates.begin(), candidates.end(), [](const Candidate& left, const Candidate& right) { return left.time > right.time; });
  // Keep a small recovery window for media that is no longer assigned. This
  // protects a just-completed operation while bounding the private cache.
  for (size_t index = 2; index < candidates.size(); ++index) std::filesystem::remove(candidates[index].path, error);
}

bool WallpaperService::ValidatePng(const std::string& body, const std::string& resolution) const {
  static constexpr unsigned char signature[] = {137, 80, 78, 71, 13, 10, 26, 10};
  if (body.size() < 24 || !std::equal(std::begin(signature), std::end(signature), reinterpret_cast<const unsigned char*>(body.data()))) return false;
  const auto read = [&](size_t offset) { return (static_cast<uint32_t>(static_cast<unsigned char>(body[offset])) << 24) |
      (static_cast<uint32_t>(static_cast<unsigned char>(body[offset + 1])) << 16) |
      (static_cast<uint32_t>(static_cast<unsigned char>(body[offset + 2])) << 8) | static_cast<unsigned char>(body[offset + 3]); };
  const auto width = read(16), height = read(20);
  return (width == 1920 && height == 1080 && (resolution.empty() || resolution == "1080p")) ||
         (width == 3840 && height == 2160 && (resolution.empty() || resolution == "4k"));
}

bool WallpaperService::ValidateMp4(const std::string& body) const {
  return body.size() >= 12 && body.compare(4, 4, "ftyp") == 0;
}

std::vector<Display> WallpaperService::Resolve(const std::string& target) const {
  const auto all = displays_.Enumerate();
  if (target.empty() || target == "all") return all;
  if (target == "main") {
    for (const auto& display : all) if (display.isMain) return {display};
    return {};
  }
  for (const auto& display : all) if (display.id == target) return {display};
  return {};
}

std::wstring WallpaperService::ToWide(const std::string& value) {
  if (value.empty()) return {};
  const auto size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0);
  std::wstring result(static_cast<size_t>(size), L'\0');
  MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size);
  return result;
}

std::string WallpaperService::ToUtf8(const std::wstring& value) {
  if (value.empty()) return {};
  const auto size = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
  std::string result(static_cast<size_t>(size), '\0');
  WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr);
  return result;
}

}  // namespace focuslab::native
