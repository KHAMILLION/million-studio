// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace million {

// Playing with time on a part of a track: a tape that stops, a stutter, half
// speed. Each one only says which place of the sound is heard at which place of
// the song, so playing, looping, scrolling and an export all give the same.
enum class TimeKind { Stop, Start, Stutter, Build, Half, Reverse, Gate, Scratch };
struct TimeFx {
  int64_t start = 0, length = 0;  // in the song
  TimeKind kind = TimeKind::Stop;
  int64_t step = 24000;           // the piece that is repeated, turned or slowed
  float smooth = 0.2f;            // 0 to 1: softer edges, and how a tape slows down
  float mix = 1;
};
/** Reads `start,length,kind,step,smooth,mix;` rows. */
bool parseTimeFx(const std::string& text, std::vector<TimeFx>& out);

// Writes `frames` stereo frames of one effect from `frame` of the song on, all
// inside of it. `dry` gives the untouched sound of any part.
using DrySound = std::function<void(int64_t frame, float* stereo, int frames)>;
class TimeReader {
 public:
  void read(const TimeFx& fx, int64_t frame, float* stereo, int frames, const DrySound& dry);

 private:
  std::vector<float> near_, plain_;
  std::vector<double> at_;
};

}  // namespace million
