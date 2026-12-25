#include "DisplayService.h"

#include <windows.h>

#include <iomanip>
#include <sstream>
#include <string_view>

namespace focuslab::native {
namespace {
struct Context { std::vector<Display>* displays = nullptr; };

BOOL CALLBACK EnumerateMonitor(HMONITOR monitor, HDC, LPRECT, LPARAM data) {
  auto& output = *reinterpret_cast<Context*>(data)->displays;
  MONITORINFOEXW info{};
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(monitor, &info)) return TRUE;
  const auto width = info.rcMonitor.right - info.rcMonitor.left;
  const auto height = info.rcMonitor.bottom - info.rcMonitor.top;
  if (width <= 0 || height <= 0) return TRUE;
  Display display;
  char deviceName[128]{};
  const auto bytes = WideCharToMultiByte(CP_UTF8, 0, info.szDevice, -1, deviceName, static_cast<int>(sizeof(deviceName)), nullptr, nullptr);
  display.id = bytes > 0 ? deviceName : "display";
  display.name = display.id;
  display.width = width;
  display.height = height;
  display.isMain = (info.dwFlags & MONITORINFOF_PRIMARY) != 0;
  display.left = info.rcMonitor.left;
  display.top = info.rcMonitor.top;
  display.right = info.rcMonitor.right;
  display.bottom = info.rcMonitor.bottom;
  output.push_back(std::move(display));
  return TRUE;
}

uint64_t Hash(std::string_view value) {
  uint64_t result = 1469598103934665603ull;
  for (const auto c : value) {
    result ^= static_cast<unsigned char>(c);
    result *= 1099511628211ull;
  }
  return result;
}
}  // namespace

std::vector<Display> DisplayService::Enumerate() const {
  std::vector<Display> displays;
  Context context{&displays};
  EnumDisplayMonitors(nullptr, nullptr, EnumerateMonitor, reinterpret_cast<LPARAM>(&context));
  return displays;
}

std::string DisplayService::TopologyRevision() const {
  std::ostringstream canonical;
  for (const auto& display : Enumerate()) {
    canonical << display.id << ':' << display.left << ',' << display.top << ',' << display.right << ',' << display.bottom
              << ':' << std::fixed << std::setprecision(3) << display.scale << ':' << display.isMain << '|';
  }
  std::ostringstream result;
  result << std::hex << std::setfill('0') << std::setw(16) << Hash(canonical.str());
  return result.str();
}

bool DisplayService::Exists(const std::string& id) const {
  if (id.empty() || id == "all" || id == "main") return true;
  for (const auto& display : Enumerate()) if (display.id == id) return true;
  return false;
}

}  // namespace focuslab::native
