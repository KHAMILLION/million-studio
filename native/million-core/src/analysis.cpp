// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/analysis.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>

#include "million/meter.h"
#include "million/wav.h"

namespace million {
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
    peaks.push_back(uint8_t(std::lround(std::sqrt(std::min(1.0f, top)) * 255)));
  }
  return true;
}

void LoudnessOf::add(const float* x, int64_t frames) {
  for (int64_t i = 0; i < frames; ++i) {
    for (int c = 0; c < 2; ++c) { const float v = x[2 * i + c]; top_ = std::max(top_, std::fabs(v)); real_ = std::max(real_, between_[c].run(v)); const double y = filter_[c].run(double(v)); sum_ += y * y; }
    if (++count_ < 4800) continue;
    tenths_.push_back(sum_ / 4800); sum_ = 0; count_ = 0;
    // Blocks of 400 ms, a new one every 100 ms.
    if (const size_t n = tenths_.size(); n >= 4) blocks_.push_back((tenths_[n - 4] + tenths_[n - 3] + tenths_[n - 2] + tenths_[n - 1]) / 4);
  }
}
void LoudnessOf::gap() { filter_[0] = filter_[1] = {}; tenths_.clear(); sum_ = 0; count_ = 0; }
Loudness LoudnessOf::result() const {
  Loudness r;
  auto mean = [&](double gate) {
    double s = 0; size_t n = 0;
    for (double b : blocks_) if (toLufs(b) > gate) { s += b; ++n; }
    return n ? s / double(n) : 0.0;
  };
  const double first = mean(-70);
  if (first > 0) r.lufs = std::max(-70.0, toLufs(mean(std::max(-70.0, toLufs(first) - 10))));
  if (top_ > 0) { r.peakDb = 20 * std::log10(double(top_)); r.trueDb = 20 * std::log10(double(std::max(top_, real_))); }
  r.ok = true;
  return r;
}

Loudness measureLoudness(const std::string& path) {
  Loudness r;
  WavReader in;
  if (!in.open(path, r.error)) return r;
  if (in.sampleRate() != 48000) { r.error = "Loudness is measured at 48 kHz"; return r; }
  const int ch = in.channels();
  LoudnessOf sound;
  std::vector<float> x(size_t(4800 * ch)), both(9600);
  for (int64_t at = 0; at < in.frames(); at += 4800) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4800, in.frames() - at));
    if (got <= 0) break;
    // One channel plays from both speakers.
    for (int64_t i = 0; i < got; ++i) { both[size_t(2 * i)] = x[size_t(i * ch)]; both[size_t(2 * i + 1)] = x[size_t(i * ch + (ch > 1 ? 1 : 0))]; }
    sound.add(both.data(), got);
  }
  return sound.result();
}

float peakBetween(const std::string& path, int64_t from, int64_t length, bool real) {
  WavReader in;
  std::string error;
  if (!in.open(path, error)) return -1;
  std::vector<float> x(size_t(4096 * in.channels()));
  float top = 0;
  TopBetween between[2];
  const int ch = in.channels();
  for (int64_t at = std::max<int64_t>(0, from), end = std::min(in.frames(), from + length); at < end;) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4096, end - at));
    if (got <= 0) return -1;
    for (int64_t i = 0; i < got * ch; ++i) { top = std::max(top, std::fabs(x[size_t(i)])); if (real) top = std::max(top, between[(i % ch) & 1].run(x[size_t(i)])); }
    at += got;
  }
  return top;
}

// ---- The last step of an export ----

namespace {
// 48 to 44.1 kHz: 147 new samples for every 160 old ones, each made from its
// 192 neighbours. Flat to 20 kHz, and nothing folds back below it.
class To441 {
 public:
  static constexpr int kUp = 147, kDown = 160, kTaps = 192;
  To441() : h_(size_t(kUp * kTaps)) {
    const auto bessel = [](double x) { double sum = 1, term = 1; for (int k = 1; k < 60; ++k) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; } return sum; };
    constexpr double kCut = 21025.0 / 24000.0, kBeta = 11.0;  // half way between 20 and 22.05 kHz
    for (int p = 0; p < kUp; ++p) {
      double sum = 0;
      for (int i = 0; i < kTaps; ++i) {
        const double t = double(i - kTaps / 2 + 1) - double(p) / kUp, w = t / (kTaps / 2);
        const double v = std::fabs(w) >= 1 ? 0 : bessel(kBeta * std::sqrt(1 - w * w)) * (t == 0 ? kCut : std::sin(kPi * kCut * t) / (kPi * t));
        h_[size_t(p * kTaps + i)] = v; sum += v;
      }
      for (int i = 0; i < kTaps; ++i) h_[size_t(p * kTaps + i)] /= sum;
    }
  }
  // Where the neighbours of new sample n begin, and the weights for them.
  static int64_t first(int64_t n) { return n * kDown / kUp - kTaps / 2 + 1; }
  const double* weights(int64_t n) const { return &h_[size_t((n * kDown % kUp) * kTaps)]; }
 private:
  static constexpr double kPi = 3.14159265358979323846;
  std::vector<double> h_;
};
}  // namespace

FinishResult finishWav(const std::string& wav, const std::string& target, const FinishSpec& s, const std::function<bool(float)>& progress) {
  FinishResult r;
  auto fail = [&](const char* e) { r.ok = false; r.error = e; return r; };
  WavReader in;
  if (!in.open(wav, r.error)) return r;
  if (in.sampleRate() != 48000 || (s.rate != 48000 && s.rate != 44100) || s.channels < 1 || s.channels > 2) return fail("These export settings are not possible");
  const int64_t from = std::clamp<int64_t>(s.from, 0, in.frames()), to = s.to <= 0 ? in.frames() : std::clamp<int64_t>(s.to, from, in.frames()), length = to - from;
  if (length <= 0) return fail("There is nothing to export here");
  double gain = 1;
  if (s.normalise) {
    const float peak = peakBetween(wav, from, length, true);
    if (peak > 1e-5f) gain = 0.891251 / peak;  // -1 dB
  }
  const int inCh = in.channels(), ch = s.channels;
  const bool slower = s.rate == 44100;
  const int64_t total = slower ? (length * To441::kUp + To441::kDown - 1) / To441::kDown : length;
  std::unique_ptr<To441> filter(slower ? new To441 : nullptr);
  const std::string temp = target + ".part";
  WavWriter out;
  if (!out.open(temp, s.rate, ch, s.bits)) return fail("Cannot create the export file");
  auto drop = [&](const char* e) { out.close(); std::remove(temp.c_str()); return fail(e); };
  constexpr int kBlock = 4096;
  std::vector<float> raw, y(size_t(kBlock * ch));
  for (int64_t at = 0; at < total; at += kBlock) {
    const int64_t n = std::min<int64_t>(kBlock, total - at);
    // What lies outside the chosen part still helps to shape its edges, as it would have at 48 kHz.
    const int64_t a = from + (slower ? To441::first(at) : at), b = from + (slower ? To441::first(at + n - 1) + To441::kTaps : at + n);
    raw.assign(size_t((b - a) * inCh), 0.0f);
    const int64_t a0 = std::max<int64_t>(0, a), b0 = std::min(b, in.frames());
    for (int64_t k = a0; k < b0;) { const int64_t got = in.read(k, &raw[size_t((k - a) * inCh)], b0 - k); if (got <= 0) return drop("The exported song could not be read"); k += got; }
    if (ch < inCh) { for (int64_t i = 0; i < b - a; ++i) raw[size_t(i)] = 0.5f * (raw[size_t(2 * i)] + raw[size_t(2 * i + 1)]); }
    else if (ch > inCh) { raw.resize(size_t((b - a) * 2)); for (int64_t i = b - a - 1; i >= 0; --i) raw[size_t(2 * i + 1)] = raw[size_t(2 * i)] = raw[size_t(i)]; }
    for (int64_t i = 0; i < n; ++i) for (int c = 0; c < ch; ++c) {
      double v = 0;
      if (slower) { const double* w = filter->weights(at + i); const float* x = &raw[size_t((from + To441::first(at + i) - a) * ch + c)]; for (int k = 0; k < To441::kTaps; ++k) v += w[k] * double(x[k * ch]); }
      else v = raw[size_t(i * ch + c)];
      y[size_t(i * ch + c)] = float(v * gain);
    }
    if (!out.write(y.data(), n)) return drop("The export could not be written. Storage may be full.");
    if (progress && (at / kBlock) % 16 == 0 && !progress(float(double(at) / double(total)))) return drop("Export cancelled");
  }
  r.frames = out.frames(); r.gainDb = 20 * std::log10(gain);
  if (!out.close() || std::rename(temp.c_str(), target.c_str())) { std::remove(temp.c_str()); return fail("The export could not be saved. Storage may be full."); }
  if (progress) progress(1.0f);
  r.ok = true;
  return r;
}

bool wavToAiff(const std::string& wav, const std::string& target, int bits, std::string& error) {
  WavReader in;
  if (!in.open(wav, error)) return false;
  if ((bits != 16 && bits != 24) || (in.sampleRate() != 48000 && in.sampleRate() != 44100)) { error = "AIFF export is 44.1 or 48 kHz, 16 or 24 bit"; return false; }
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
  big(0x400E, 2); big(uint32_t(in.sampleRate()) << 16, 4); big(0, 4);  // the rate as an 80-bit number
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
