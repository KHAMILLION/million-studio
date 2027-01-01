// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace million {

// Puts a second voice onto the first one, word for word: a double, a harmony,
// ad-libs that follow the lead. The result is a new file. Nothing that was
// recorded is changed.
struct GuideClip { std::string path; int64_t start = 0, source = 0, length = 0; float gain = 1; };  // `start` in the song
struct AlignJob {
  std::vector<GuideClip> guide;
  std::string voice;                       // the file to move
  int64_t start = 0, source = 0, length = 0;  // the clip of it, `start` in the song
  float timing = 1, pitch = 0, loudness = 0;  // 0 to 1, how much of each is taken over
  struct Pin { int64_t guide = 0, voice = 0; };  // this moment of the voice belongs to that one of the guide, both in the song
  std::vector<Pin> pins;
  std::vector<std::pair<int64_t, int64_t>> leave;  // from, to in the song: nothing is changed here
};
struct Aligned {
  bool ok = false;
  std::string error;
  int64_t frames = 0;   // of the new file
  int64_t before = 0;   // so many of them lie in front of the clip, so it can be opened up later
  double movedMs = 0;   // how far the words were moved, on average
  double mostMs = 0;
  bool found = false;   // false when the two have nothing in common, and nothing was moved
};
/** Reads `guide,voice;` and `from,to;` pairs. */
bool parsePairs(const std::string& text, std::vector<std::pair<int64_t, int64_t>>& out);
/** Reads `start,source,length,gain,path` lines. */
bool parseGuide(const std::string& text, std::vector<GuideClip>& out);
Aligned alignVoice(const AlignJob& job, const std::string& target, const std::function<bool(float)>& progress = {});

}  // namespace million
