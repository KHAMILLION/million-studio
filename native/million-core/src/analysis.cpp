// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/analysis.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

#include "million/wav.h"

namespace million {
namespace {
struct Biquad {
  double b0, b1, b2, a1, a2, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  double run(double x) {
    const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  }
};
// The two filters of BS.1770 for 48 kHz, as printed in the standard.
struct KWeight {
  Biquad shelf{1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585};
  Biquad low{1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621};
  double run(double x) { return low.run(shelf.run(x)); }
};
double toLufs(double power) { return power > 0 ? -0.691 + 10 * std::log10(power) : -1000; }
}  // namespace

bool wavPeaks(const std::string& path, int step, std::vector<uint8_t>& peaks, std::string& error) {
  WavReader in;
  if (!in.open(path, error)) return false;
  if (step < 1) { error = "Bad slice length"; return false; }
  const int ch = in.channels();
  std::vector<float> x(size_t(step) * size_t(ch));
  peaks.clear();
  peaks.reserve(size_t(in.frames() / step + 1));
  for (int64_t at = 0; at < in.frames(); at += step) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(step, in.frames() - at));
    if (got <= 0) break;
    float top = 0;
    for (int64_t i = 0; i < got * ch; ++i) top = std::max(top, std::fabs(x[size_t(i)]));
    peaks.push_back(uint8_t(std::lround(std::min(1.0f, top) * 255)));
  }
  return true;
}

Loudness measureLoudness(const std::string& path) {
  Loudness r;
  WavReader in;
  if (!in.open(path, r.error)) return r;
  if (in.sampleRate() != 48000) { r.error = "Loudness is measured at 48 kHz"; return r; }
  const int ch = in.channels();
  KWeight filter[2];
  std::vector<double> tenths;  // power of each 100 ms step
  std::vector<float> x(size_t(4800 * ch));
  float top = 0;
  for (int64_t at = 0; at < in.frames(); at += 4800) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4800, in.frames() - at));
    if (got <= 0) break;
    double sum = 0;
    for (int64_t i = 0; i < got; ++i)
      for (int c = 0; c < std::min(ch, 2); ++c) {
        const float v = x[size_t(i * ch + c)];
        top = std::max(top, std::fabs(v));
        const double y = filter[c].run(v);
        sum += y * y * (ch == 1 ? 2 : 1);  // one channel plays from both speakers
      }
    if (got == 4800) tenths.push_back(sum / 4800);
  }
  // Blocks of 400 ms, a new one every 100 ms.
  std::vector<double> blocks;
  for (size_t i = 0; i + 4 <= tenths.size(); ++i) blocks.push_back((tenths[i] + tenths[i + 1] + tenths[i + 2] + tenths[i + 3]) / 4);
  auto mean = [&](double gate) {
    double s = 0; size_t n = 0;
    for (double b : blocks) if (toLufs(b) > gate) { s += b; ++n; }
    return n ? s / double(n) : 0.0;
  };
  const double first = mean(-70);
  if (first > 0) r.lufs = std::max(-70.0, toLufs(mean(std::max(-70.0, toLufs(first) - 10))));
  if (top > 0) r.peakDb = 20 * std::log10(double(top));
  r.ok = true;
  return r;
}

float peakBetween(const std::string& path, int64_t from, int64_t length) {
  WavReader in;
  std::string error;
  if (!in.open(path, error)) return -1;
  std::vector<float> x(size_t(4096 * in.channels()));
  float top = 0;
  for (int64_t at = std::max<int64_t>(0, from), end = std::min(in.frames(), from + length); at < end;) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4096, end - at));
    if (got <= 0) return -1;
    for (int64_t i = 0; i < got * in.channels(); ++i) top = std::max(top, std::fabs(x[size_t(i)]));
    at += got;
  }
  return top;
}

bool wavToAiff(const std::string& wav, const std::string& target, int bits, std::string& error) {
  WavReader in;
  if (!in.open(wav, error)) return false;
  if ((bits != 16 && bits != 24) || in.sampleRate() != 48000) { error = "AIFF export is 48 kHz, 16 or 24 bit"; return false; }
  const int ch = in.channels(), width = bits / 8;
  const uint64_t bytes = uint64_t(in.frames()) * uint64_t(ch * width);
  if (bytes > 0xFFFFFF00ull) { error = "The song is too long for one AIFF file"; return false; }
  const std::string part = target + ".part";
  std::FILE* out = std::fopen(part.c_str(), "wb");
  if (!out) { error = "Cannot create the AIFF file"; return false; }
  std::vector<uint8_t> h;
  auto tag = [&](const char* t) { h.insert(h.end(), t, t + 4); };
  auto big = [&](uint32_t v, int n) { for (int s = (n - 1) * 8; s >= 0; s -= 8) h.push_back(uint8_t(v >> s)); };
  tag("FORM"); big(uint32_t(46 + bytes + (bytes & 1)), 4); tag("AIFF");
  tag("COMM"); big(18, 4); big(uint32_t(ch), 2); big(uint32_t(in.frames()), 4); big(uint32_t(bits), 2);
  big(0x400E, 2); big(0xBB800000u, 4); big(0, 4);  // 48000 as an 80-bit number
  tag("SSND"); big(uint32_t(bytes + 8), 4); big(0, 4); big(0, 4);
  bool ok = std::fwrite(h.data(), 1, h.size(), out) == h.size();
  std::vector<float> x(size_t(4096 * ch));
  std::vector<uint8_t> raw(x.size() * size_t(width));
  const double full = bits == 16 ? 32768.0 : 8388608.0;
  for (int64_t at = 0; ok && at < in.frames();) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4096, in.frames() - at));
    if (got <= 0) { ok = false; break; }
    size_t k = 0;
    for (int64_t i = 0; i < got * ch; ++i) {
      const int32_t v = int32_t(std::clamp(std::lround(double(x[size_t(i)]) * full), long(-full), long(full - 1)));
      for (int s = (width - 1) * 8; s >= 0; s -= 8) raw[k++] = uint8_t(uint32_t(v) >> s);
    }
    ok = std::fwrite(raw.data(), 1, k, out) == k;
    at += got;
  }
  if (ok && (bytes & 1)) ok = std::fputc(0, out) != EOF;
  ok = (std::fclose(out) == 0) && ok;
  if (!ok || std::rename(part.c_str(), target.c_str())) {
    std::remove(part.c_str());
    error = "The AIFF could not be written. Storage may be full.";
    return false;
  }
  return true;
}

}  // namespace million
