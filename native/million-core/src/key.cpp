// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/pitch.h"

#include <algorithm>
#include <cmath>

#include "fft.h"

// The key of a song. Every clear tone in it is counted by its note, low and
// middle tones most, and the picture is compared with what the 24 keys look like.

namespace million {
namespace {
constexpr int kDown = 4, kSize = 8192, kStep = 6144;  // 1.5 Hz fine, at 12 kHz
constexpr double kRate = 12000;
// How much each note of a key is used (Albrecht and Shanahan 2013, measured on many pieces).
constexpr double kMajor[12] = {0.238, 0.006, 0.111, 0.006, 0.137, 0.094, 0.016, 0.214, 0.009, 0.080, 0.008, 0.081};
constexpr double kMinor[12] = {0.220, 0.006, 0.104, 0.123, 0.019, 0.103, 0.012, 0.214, 0.062, 0.022, 0.061, 0.052};
double match(const double* seen, const double* key, int root) {
  double ms = 0, mk = 0, sk = 0, ss = 0, kk = 0;
  for (int i = 0; i < 12; ++i) { ms += seen[i] / 12; mk += key[i] / 12; }
  for (int i = 0; i < 12; ++i) { const double a = seen[(i + root) % 12] - ms, b = key[i] - mk; sk += a * b; ss += a * a; kk += b * b; }
  return ss > 0 ? sk / std::sqrt(ss * kk) : 0;
}
}  // namespace

KeyFound findKey(const std::string& path) {
  KeyFound r;
  WavReader in;
  if (!in.open(path, r.error)) return r;
  if (in.sampleRate() != 48000) { r.error = "Audio must be 48 kHz"; return r; }
  r.ok = true;
  const int ch = in.channels();
  const int64_t total = std::min<int64_t>(in.frames(), int64_t(48000) * 240);  // four minutes say enough
  std::vector<float> low;
  low.reserve(size_t(total / kDown) + 8);
  {
    // Averages of nine with a soft shape keep the high sounds out.
    constexpr int kTaps = 32; float h[kTaps]; double sum = 0;
    for (int i = 0; i < kTaps; ++i) { const double t = i - 15.5, c = 0.18; h[i] = float(std::sin(M_PI * c * t) / (M_PI * t) * (0.5 - 0.5 * std::cos(2 * M_PI * (i + 0.5) / kTaps))); sum += h[i]; }
    for (float& v : h) v = float(v / sum);
    std::vector<float> raw(size_t(4096 * ch)), mono(kTaps, 0.0f);
    int phase = 0;
    for (int64_t at = 0; at < total;) {
      const int64_t got = in.read(at, raw.data(), std::min<int64_t>(4096, total - at));
      if (got <= 0) break;
      const size_t old = mono.size();
      for (int64_t i = 0; i < got; ++i) { float s = 0; for (int c = 0; c < ch; ++c) s += raw[size_t(i * ch + c)]; mono.push_back(s / float(ch)); }
      for (size_t i = old; i < mono.size(); ++i) {
        if (phase++ % kDown) continue;
        float s = 0; for (int k = 0; k < kTaps; ++k) s += h[k] * mono[i - size_t(k)];
        low.push_back(s);
      }
      mono.erase(mono.begin(), mono.end() - kTaps);
      at += got;
    }
  }
  std::vector<float> window(kSize), power(kSize / 2);
  std::vector<std::complex<float>> turn(kSize / 2), x(kSize);
  for (int i = 0; i < kSize; ++i) window[size_t(i)] = float(0.5 - 0.5 * std::cos(2 * M_PI * i / kSize));
  for (int i = 0; i < kSize / 2; ++i) turn[size_t(i)] = std::polar(1.0f, float(-2 * M_PI * i / kSize));
  struct Tone { double midi, weight; };
  std::vector<Tone> tones;
  if (low.size() < kSize) low.resize(kSize, 0.0f);
  for (size_t at = 0; at + kSize <= low.size(); at += kStep) {
    for (size_t i = 0; i < kSize; ++i) x[i] = low[at + i] * window[i];
    fft(x, turn);
    double loud = 0;
    for (size_t k = 0; k < kSize / 2; ++k) { power[k] = std::abs(x[k]); loud += double(power[k]) * power[k]; }
    if (loud < 1e-3) continue;
    const double scale = 1 / std::sqrt(loud);
    for (int k = int(50 / kRate * kSize); k < int(1500 / kRate * kSize); ++k) {
      const float l = power[size_t(k - 1)], m = power[size_t(k)], n = power[size_t(k + 1)];
      if (m <= l || m < n) continue;
      // Tones stand out from what is around them. Drums and noise do not.
      double around = 0; for (int o = 5; o <= 14; ++o) around += power[size_t(std::max(0, k - o))] + power[size_t(k + o)];
      if (m < 5 * around / 20 || m * scale < 0.02) continue;
      const double a = std::log(l + 1e-9), b = std::log(m + 1e-9), c = std::log(n + 1e-9), hz = (k + 0.5 * (a - c) / (a - 2 * b + c)) * kRate / kSize;
      const double midi = 69 + 12 * std::log2(hz / 440);
      tones.push_back({midi, std::sqrt(m * scale) * (midi < 76 ? 1.0 : std::max(0.15, 1 - (midi - 76) / 16))});
    }
  }
  // Is the whole song a little higher or lower than usual?
  double re = 0, im = 0, all = 0;
  for (auto& t : tones) { const double p = 2 * M_PI * (t.midi - std::floor(t.midi)); re += t.weight * std::cos(p); im += t.weight * std::sin(p); all += t.weight; }
  if (all <= 0) return r;
  r.cents = std::hypot(re, im) / all > 0.25 ? 100 * std::atan2(im, re) / (2 * M_PI) : 0;
  double seen[12] = {};
  for (auto& t : tones) {
    const double p = t.midi - r.cents / 100; const int n = int(std::lround(p));
    seen[((n % 12) + 12) % 12] += t.weight * std::max(0.0, 1 - 2.2 * std::fabs(p - n));
  }
  double best = -2, second = -2;
  for (int k = 0; k < 24; ++k) {
    const double m = match(seen, k < 12 ? kMajor : kMinor, k % 12);
    if (m > best) { second = best; best = m; r.root = k % 12; r.minor = k >= 12; } else second = std::max(second, m);
  }
  r.clarity = best < 0.35 ? 0 : std::clamp((best - second) * 8, 0.0, 1.0);
  return r;
}

// A voice alone says less than a beat: no chords, no bass, and between the notes
// it slides. So the held notes count, by how long they are held. Somebody who
// speaks or raps gets no key instead of a wrong one.
KeyFound findSungKey(const PitchTrack& sung) {
  KeyFound r;
  r.ok = true;
  TuneSettings plain; plain.speedMs = 60;
  const TunePlan plan(std::shared_ptr<const PitchTrack>(&sung, [](const PitchTrack*) {}), plain, {});
  struct Held { double midi, weight; };
  std::vector<Held> notes;
  double re = 0, im = 0, all = 0;
  for (const TunedNote& n : plan.notes()) {
    const double long_ = double(n.to - n.from) / 48000;
    if (long_ < 0.09) continue;
    const double w = std::min(1.2, long_);
    notes.push_back({n.sung, w}); all += w; re += w * std::cos(2 * M_PI * double(n.sung)); im += w * std::sin(2 * M_PI * double(n.sung));
  }
  if (notes.size() < 8 || all < 4) return r;
  const double off = std::hypot(re, im) / all > 0.3 ? std::atan2(im, re) / (2 * M_PI) : 0;  // a little flat or sharp all the way
  r.cents = off * 100;
  double seen[12] = {};
  for (const Held& h : notes) {
    // Between two notes it could be either.
    const double p = h.midi - off, low = std::floor(p), share = std::clamp((p - low - 0.2) / 0.6, 0.0, 1.0);
    const int n = int(low); seen[((n % 12) + 12) % 12] += h.weight * (1 - share) / all; seen[(((n + 1) % 12) + 12) % 12] += h.weight * share / all;
  }
  // A melody ends its lines at home, and what it holds long matters. The share
  // of the voice that lies on the notes of a key says whether it is one at all.
  static constexpr int kSteps[7] = {0, 2, 4, 5, 7, 9, 11};
  double score[24], inside[12] = {};
  for (int f = 0; f < 12; ++f) for (int d : kSteps) inside[f] += seen[(f + d) % 12];
  const auto family = [](int k) { return k < 12 ? k : (k + 3) % 12; };  // major and its relative minor have the same notes
  int best = 0;
  for (int k = 0; k < 24; ++k) { score[k] = 0.5 * match(seen, k < 12 ? kMajor : kMinor, k % 12) + 2 * inside[family(k)]; if (score[k] > score[best]) best = k; }
  double other = -9; for (int k = 0; k < 24; ++k) if (family(k) != family(best)) other = std::max(other, score[k]);
  r.root = best % 12; r.minor = best >= 12;
  const int kinds = int(std::count_if(seen, seen + 12, [](double v) { return v > 0.04; }));
  r.clarity = kinds < 4 || inside[family(best)] < 0.86 ? 0 : std::clamp(0.1 + (score[best] - other) * 2, 0.0, 1.0);
  return r;
}

}  // namespace million
