// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/wav.h"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace million {
namespace {
void put16(uint8_t* p, uint32_t v) { p[0] = v & 255; p[1] = (v >> 8) & 255; }
void put32(uint8_t* p, uint32_t v) { put16(p, v & 0xFFFF); put16(p + 2, v >> 16); }
uint32_t get16(const uint8_t* p) { return p[0] | (p[1] << 8); }
uint32_t get32(const uint8_t* p) { return get16(p) | (get16(p + 2) << 16); }
constexpr int kHeader = 44;
}  // namespace

bool WavWriter::open(const std::string& path, int sampleRate, int channels, int bits) {
  close();
  if (bits != 16 && bits != 24 && bits != 32) return false;
  file_ = std::fopen(path.c_str(), "wb+");
  if (!file_) return false;
  rate_ = sampleRate; channels_ = channels; bits_ = bits;
  frames_ = sinceSync_ = clipped_ = 0;
  ok_ = true;
  return writeHeader();
}

bool WavWriter::writeHeader() {
  const int bytes = bits_ / 8;
  const uint64_t data = uint64_t(frames_) * channels_ * bytes;
  const uint32_t size = uint32_t(std::min<uint64_t>(data, 0xFFFFFFFFu - kHeader));
  uint8_t h[kHeader];
  std::memcpy(h, "RIFF", 4); put32(h + 4, size + kHeader - 8);
  std::memcpy(h + 8, "WAVEfmt ", 8); put32(h + 16, 16);
  put16(h + 20, bits_ == 32 ? 3 : 1); put16(h + 22, channels_);
  put32(h + 24, rate_); put32(h + 28, rate_ * channels_ * bytes);
  put16(h + 32, channels_ * bytes); put16(h + 34, bits_);
  std::memcpy(h + 36, "data", 4); put32(h + 40, size);
  if (fseeko(file_, 0, SEEK_SET) || std::fwrite(h, 1, kHeader, file_) != kHeader ||
      fseeko(file_, 0, SEEK_END)) ok_ = false;
  return ok_;
}

bool WavWriter::write(const float* in, int64_t frames) {
  if (!file_ || !ok_) return false;
  const int bytes = bits_ / 8;
  const size_t n = size_t(frames) * channels_;
  scratch_.resize(n * bytes);
  uint8_t* p = scratch_.data();
  for (size_t i = 0; i < n; ++i, p += bytes) {
    float x = in[i];
    if (!(x == x)) x = 0.0f;  // never let a NaN reach a file
    if (bits_ == 32) { std::memcpy(p, &x, 4); continue; }
    if (x > 1.0f || x < -1.0f) { ++clipped_; x = std::clamp(x, -1.0f, 1.0f); }
    if (bits_ == 16) {
      // Triangular dither from a fixed seed, so exports are repeatable.
      // Digital silence stays silent.
      double d = 0;
      if (x != 0.0f) {
        auto next = [this] { dither_ = dither_ * 1664525u + 1013904223u; return dither_ / 4294967296.0; };
        d = next() - next();
      }
      const int v = std::clamp(int(std::lround(x * 32767.0 + d)), -32768, 32767);
      put16(p, uint32_t(v) & 0xFFFF);
    } else {
      const int v = std::clamp(int(std::lround(double(x) * 8388607.0)), -8388608, 8388607);
      put16(p, uint32_t(v) & 0xFFFF); p[2] = uint8_t(uint32_t(v) >> 16);
    }
  }
  if (!scratch_.empty() && std::fwrite(scratch_.data(), 1, scratch_.size(), file_) != scratch_.size()) { ok_ = false; return false; }
  frames_ += frames;
  sinceSync_ += frames;
  if (sinceSync_ >= rate_) return sync();
  return true;
}

bool WavWriter::sync() {
  if (!file_) return false;
  sinceSync_ = 0;
  if (!writeHeader() || std::fflush(file_)) ok_ = false;
  return ok_;
}

bool WavWriter::close() {
  if (!file_) return ok_;
  sync();
  if (std::fclose(file_)) ok_ = false;
  file_ = nullptr;
  return ok_;
}

WavReader::~WavReader() { if (file_) std::fclose(file_); }

bool WavReader::open(const std::string& path, std::string& error) {
  if (file_) { std::fclose(file_); file_ = nullptr; }
  auto fail = [&](const char* m) { error = std::string(m) + ": " + path; return false; };
  file_ = std::fopen(path.c_str(), "rb");
  if (!file_) return fail("Cannot open audio file");
  fseeko(file_, 0, SEEK_END);
  const int64_t size = ftello(file_);
  uint8_t h[40];
  fseeko(file_, 0, SEEK_SET);
  if (std::fread(h, 1, 12, file_) != 12 || std::memcmp(h, "RIFF", 4) || std::memcmp(h + 8, "WAVE", 4))
    return fail("Not a WAV file");
  bool haveFmt = false;
  for (int64_t at = 12; at + 8 <= size;) {
    fseeko(file_, at, SEEK_SET);
    if (std::fread(h, 1, 8, file_) != 8) break;
    int64_t len = get32(h + 4);
    at += 8;
    if (!std::memcmp(h, "fmt ", 4)) {
      const size_t want = size_t(std::min<int64_t>(len, 40));
      if (want < 16 || std::fread(h, 1, want, file_) != want) return fail("Damaged WAV header");
      uint32_t tag = get16(h);
      if (tag == 0xFFFE && want >= 26) tag = get16(h + 24);
      channels_ = int(get16(h + 2)); rate_ = int(get32(h + 4)); bits_ = int(get16(h + 14));
      float_ = tag == 3;
      const bool ok = (tag == 1 && (bits_ == 16 || bits_ == 24)) || (tag == 3 && bits_ == 32);
      if (!ok || channels_ < 1 || channels_ > 2 || rate_ < 8000 || rate_ > 192000)
        return fail("Unsupported WAV type");
      haveFmt = true;
    } else if (!std::memcmp(h, "data", 4)) {
      if (!haveFmt) return fail("Damaged WAV file");
      // An interrupted recording can have a stale length. Trust the file.
      const bool toEnd = len == 0 || at + len > size;
      const int64_t frameBytes = channels_ * bits_ / 8;
      dataStart_ = at;
      frames_ = (toEnd ? size - at : len) / frameBytes;
      cursor_ = -1;
      return true;
    }
    at += len + (len & 1);
  }
  return fail("WAV file has no audio");
}

int64_t WavReader::read(int64_t frame, float* out, int64_t count) {
  if (!file_ || frame < 0 || frame >= frames_) return 0;
  count = std::min(count, frames_ - frame);
  const int bytes = bits_ / 8;
  const int64_t frameBytes = channels_ * bytes;
  if (cursor_ != frame && fseeko(file_, dataStart_ + frame * frameBytes, SEEK_SET)) return 0;
  scratch_.resize(size_t(count * frameBytes));
  count = int64_t(std::fread(scratch_.data(), size_t(frameBytes), size_t(count), file_));
  cursor_ = frame + count;
  const uint8_t* p = scratch_.data();
  for (int64_t i = 0; i < count * channels_; ++i, p += bytes) {
    if (float_) { std::memcpy(&out[i], p, 4); if (!std::isfinite(out[i])) out[i] = 0; }
    else if (bits_ == 16) out[i] = int16_t(get16(p)) / 32767.0f;
    else out[i] = float((int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24) >> 8) / 8388607.0);
  }
  return count;
}

}  // namespace million
