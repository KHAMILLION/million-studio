// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

namespace million {

// Streams audio to disk. The header is refreshed regularly, so a crash or a
// flat battery loses at most the last moment of a take, not the whole take.
class WavWriter {
 public:
  WavWriter() = default;
  ~WavWriter() { close(); }
  WavWriter(const WavWriter&) = delete;
  WavWriter& operator=(const WavWriter&) = delete;

  bool open(const std::string& path, int sampleRate, int channels, int bits);
  bool write(const float* interleaved, int64_t frames);
  bool sync();   // makes everything written so far readable
  bool close();  // false if anything failed, for example a full disk
  int64_t frames() const { return frames_; }
  int64_t clippedSamples() const { return clipped_; }

 private:
  bool writeHeader();
  std::FILE* file_ = nullptr;
  int rate_ = 0, channels_ = 0, bits_ = 0;
  int64_t frames_ = 0, sinceSync_ = 0, clipped_ = 0;
  uint32_t dither_ = 0x9E3779B9u;
  bool ok_ = true;
  std::vector<uint8_t> scratch_;
};

class WavReader {
 public:
  WavReader() = default;
  ~WavReader();
  WavReader(const WavReader&) = delete;
  WavReader& operator=(const WavReader&) = delete;

  bool open(const std::string& path, std::string& error);
  int sampleRate() const { return rate_; }
  int channels() const { return channels_; }
  int bits() const { return bits_; }
  int64_t frames() const { return frames_; }
  // Reads from any position. Returns frames read; the rest is not touched.
  int64_t read(int64_t frame, float* interleaved, int64_t count);

 private:
  std::FILE* file_ = nullptr;
  int rate_ = 0, channels_ = 0, bits_ = 0;
  bool float_ = false;
  int64_t dataStart_ = 0, frames_ = 0, cursor_ = -1;
  std::vector<uint8_t> scratch_;
};

}  // namespace million
