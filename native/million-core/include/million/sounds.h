// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include "million/treat.h"

namespace million {

// Sounds of our own. Nobody recorded them: every one is worked out when it is
// asked for, in the tempo and on the note of the song.
extern const std::vector<std::string> kSounds;
/** Writes one of kSounds as a stereo file. `note` 0 to 11 is the note of the song, 0 is C. From 24 on it is an exact MIDI note. */
Treated makeSound(const std::string& name, const std::string& target, double bpm, int beatsPerBar, int note);

// A short sound played like an instrument: each hit is the same piece of a
// recording on another note.
struct Hit {
  int64_t at = 0, length = 0;  // frames in the result. The sound is cut there with a soft end
  double semitones = 0;        // from the note it was recorded on
  float gain = 1;
  int64_t in = 48, out = 0;    // how long it comes in, and how long it rings on behind its length. 0: it ends softly inside of it
  double slide = 0;            // it begins this many semitones beside its note and glides there
  int64_t glide = 0;           // frames for that
};
struct Phrase {
  std::string source;
  int64_t from = 0, length = 0;
  bool voice = false;
  int64_t frames = 0;  // length of the result. What rings on longer is let go
  std::vector<Hit> hits;
};
Treated playPhrase(const Phrase& p, const std::string& target, const std::function<bool(float)>& progress = {});
/** Reads `at,length,semitones,gain[,in,out[,slide,glide]];` rows. */
bool parseHits(const std::string& text, std::vector<Hit>& out);

}  // namespace million
