#pragma once

#include <string>
#include <vector>

namespace focuslab::native {

struct Display {
  std::string id;
  std::string name;
  int width = 0;
  int height = 0;
  double scale = 1.0;
  bool isMain = false;
  int left = 0;
  int top = 0;
  int right = 0;
  int bottom = 0;
};

class DisplayService final {
 public:
  std::vector<Display> Enumerate() const;
  std::string TopologyRevision() const;
  bool Exists(const std::string& id) const;
};

}  // namespace focuslab::native
