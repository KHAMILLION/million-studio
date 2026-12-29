// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace million {

// The shape of a sound for drawing: the loudest sample in each slice, 0..255.
// It is the square root of the level, so that breaths and whispers are kept too.
bool wavPeaks(const std::string& path, int framesPerPeak, std::vector<uint8_t>& peaks, std::string& error);

// Loudness as streaming services measure it (ITU-R BS.1770-4, gated).
struct Loudness {
  bool ok = false;
  std::string error;
  double lufs = -70;    // -70 means silence
  double peakDb = -120; // highest sample
};
Loudness measureLoudness(const std::string& path);

// The highest sample in a part of a file, 0 to 1 (or above). -1 when it cannot be read.
float peakBetween(const std::string& path, int64_t from, int64_t length);

// Writes a WAV again as AIFF, 16 or 24 bit, sample for sample.
bool wavToAiff(const std::string& wav, const std::string& target, int bits, std::string& error);

}  // namespace million
