// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <utility>
#include <vector>

#include "million/treat.h"

namespace million {

// ---- Where a sound is hit ----
struct HitFound { int64_t at = 0; float strength = 0; };  // frames from the start of the piece, 0 to 1
/** Every moment where something new begins: a drum, a word, a chord. In order, the clearest have 1. */
std::vector<HitFound> findHits(const std::string& path, int64_t from, int64_t length, std::string& error);

// ---- Slicer: pieces of one sound in a new order ----
struct Slice {
  int64_t from = 0, length = 0;  // in the source
  int64_t at = 0, most = 0;      // where it is played, and how long at most
  double semitones = 0;
  float gain = 1, pan = 0;
  int64_t in = 48, out = 240;    // frames to come in and to go out
  float filter = 0;              // below 0 the high sounds go, above 0 the low ones
  bool reverse = false;
};
/** Reads `from,length,at,most,semitones,gain,pan,in,out,filter,reverse;` rows. */
bool parseSlices(const std::string& text, std::vector<Slice>& out);
Treated playSlices(const std::string& source, const std::string& target, const std::vector<Slice>& slices, int64_t frames, bool voice, const std::function<bool(float)>& progress = {});

// ---- Time Warp: places of a sound pulled to other moments ----
enum class WarpKind { Voice, Beats, Song, Tape };
struct Warp {
  std::string source;
  int64_t from = 0, length = 0;
  std::vector<std::pair<int64_t, int64_t>> pins;  // a place in the piece, and where it is heard. In order, with both ends
  WarpKind kind = WarpKind::Voice;
};
Treated warp(const Warp& w, const std::string& target, const std::function<bool(float)>& progress = {});

// ---- The chords of a beat ----
struct ChordFound { int beat = 0, beats = 1, root = -1; std::string kind; float sure = 0; };  // root -1: none is heard
/** One chord for every beat, and neighbours that are the same joined. `from` is beat one. */
std::vector<ChordFound> findChords(const std::string& path, int64_t from, double framesPerBeat, int beats, int beatsPerBar, std::string& error, const std::function<bool(float)>& progress = {});

}  // namespace million
