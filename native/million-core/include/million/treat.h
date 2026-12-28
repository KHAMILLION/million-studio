// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>

namespace million {

// Lasting changes to a recording: pitch, speed, direction and noise. They are
// worked out once into a new file, so they cost nothing while playing. The
// original is only read.
struct Treatment {
  double semitones = 0;   // -24 to 24
  double speed = 1;       // 0.25 to 4. 2 is twice as fast, at the same pitch
  bool reverse = false;
  float denoise = 0;      // 0 to 1
  bool voice = false;     // keep the character of a voice when its pitch changes
};
struct Treated {
  bool ok = false;
  std::string error;
  int64_t frames = 0;
};
// Reads `length` frames from `from`. The result has length / speed frames.
Treated treat(const std::string& source, const std::string& target, int64_t from, int64_t length,
              const Treatment& t, const std::function<bool(float)>& progress = {});

}  // namespace million
