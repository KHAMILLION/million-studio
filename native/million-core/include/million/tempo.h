// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <string>

namespace million {

// Finds how fast a piece of music is, in beats per minute.
struct Tempo {
  bool ok = false;       // the file could be read
  std::string error;
  double bpm = 0;        // 0 when no steady beat was found
  double clarity = 0;    // 0 to 1: how regular the beat is
  int64_t firstSound = 0;  // where the sound begins, after silence at the start
};
Tempo findTempo(const std::string& wav);

}  // namespace million
