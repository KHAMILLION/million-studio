// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <string>

namespace million {

// Reads audio files with our own code, so the result does not depend on the
// phone. Everything else (M4A, video, Ogg, FLAC) is left to the platform.
struct FileImport {
  bool handled = false;  // false: not a type this function reads, try the platform
  bool ok = false;
  std::string error;
  std::string decoder;   // "wav" or "mp3"
  int64_t frames = 0;    // at 48 kHz
  int channels = 0;
};
FileImport importFile(const std::string& source, const std::string& destination);

// Compares two WAV files by content. Used to prove that decoding and encoding
// really return the same music, and not only a file of the right length.
struct Alignment {
  bool ok = false;
  std::string error;
  double match = 0;      // 1 is identical apart from volume, 0 is unrelated
  int64_t lagFrames = 0; // how much later the second file is
  int64_t framesA = 0, framesB = 0;
};
Alignment alignAudio(const std::string& a, const std::string& b, int maxLagFrames = 4800);

}  // namespace million
