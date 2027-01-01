// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include "million/meter.h"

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
  double trueDb = -120; // highest point of the wave, also between the samples
};
Loudness measureLoudness(const std::string& path);

// The same for sound that comes in pieces, stereo at 48 kHz.
class LoudnessOf {
 public:
  void add(const float* stereo, int64_t frames);
  void gap();  // what comes next does not follow what came before
  Loudness result() const;

 private:
  KWeight filter_[2];
  std::vector<double> tenths_, blocks_;
  double sum_ = 0;
  int count_ = 0;
  float top_ = 0, real_ = 0;
  TopBetween between_[2];
};

// The highest sample in a part of a file, 0 to 1 (or above). -1 when it cannot be read.
// With `real` also between the samples.
float peakBetween(const std::string& path, int64_t from, int64_t length, bool real = false);

// The last step of an export: a finished mix in the wanted form. `from` and
// `to` choose a part of it, and 0 for `to` means the end. `normalise` brings
// its loudest sample to -1 dB.
struct FinishSpec { int rate = 48000, channels = 2, bits = 24; int64_t from = 0, to = 0; bool normalise = false; };
struct FinishResult { bool ok = false; std::string error; int64_t frames = 0; double gainDb = 0; };
FinishResult finishWav(const std::string& wav, const std::string& target, const FinishSpec& spec, const std::function<bool(float)>& progress = {});

// Writes a WAV again as AIFF, 16 or 24 bit, sample for sample.
bool wavToAiff(const std::string& wav, const std::string& target, int bits, std::string& error);

}  // namespace million
