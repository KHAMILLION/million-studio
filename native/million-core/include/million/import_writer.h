// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <string>
#include <vector>

#include "million/wav.h"

namespace million {

// Turns decoded audio of any common rate into a 48 kHz project file.
// The platform decodes MP3, M4A and so on; everything after that is here.
class ImportWriter {
 public:
  // sourceChannels may be more than 2; only the front pair is used.
  bool open(const std::string& path, int sourceRate, int sourceChannels, int bits = 16);
  bool write(const float* interleaved, int64_t frames);
  bool finish();  // false if nothing was written or storage failed
  int64_t frames() const { return wav_.frames(); }
  int channels() const { return channels_; }

 private:
  bool convert(bool last);
  WavWriter wav_;
  int sourceChannels_ = 0, channels_ = 0;
  int up_ = 1, down_ = 1, taps_ = 0;  // output rate / input rate = up / down
  std::vector<float> filter_;         // one row of taps for each output phase
  std::vector<float> pending_, out_;
  int64_t inputFrames_ = 0, pendingStart_ = 0, produced_ = 0;
};

}  // namespace million
