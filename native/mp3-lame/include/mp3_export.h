// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>

namespace million {

struct Mp3Result {
  bool ok = false;
  std::string error;
  std::string encoder;  // for example "LAME 3.100.1"
  int64_t frames = 0, bytes = 0;
};
// Turns a finished 48 kHz WAV into an MP3 with a constant bitrate.
// progress gets 0..1 and may return false to cancel.
Mp3Result encodeMp3(const std::string& wav, const std::string& target, int kbps, const std::string& title,
                    const std::string& cover = {},  // a JPEG file, shown by music players
                    const std::function<bool(float)>& progress = {});

}  // namespace million
