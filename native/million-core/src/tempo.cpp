// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/tempo.h"

#include <algorithm>
#include <cmath>
#include <complex>
#include <vector>

#include "million/wav.h"

namespace million {
namespace {
constexpr int kSize = 1024, kHop = 480;  // one look every 10 ms
constexpr double kLooks = 100;           // looks per second
constexpr int kBands = 24;
constexpr int kParts = 3;                // low, middle and high, so a kick never passes for a snare
constexpr double kPi = 3.14159265358979323846;

void fft(std::vector<std::complex<float>>& x, const std::vector<std::complex<float>>& turn) {
  const size_t n = x.size();
  for (size_t i = 1, j = 0; i < n; ++i) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(x[i], x[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1)
    for (size_t i = 0; i < n; i += len)
      for (size_t k = 0, step = n / len; k < len / 2; ++k) {
        const auto a = x[i + k], b = x[i + k + len / 2] * turn[k * step];
        x[i + k] = a + b;
        x[i + k + len / 2] = a - b;
      }
}

// How much new sound starts at each moment, for low, middle and high sounds.
std::vector<std::vector<float>> onsets(WavReader& in, int64_t from, int64_t count) {
  const int ch = in.channels();
  std::vector<float> window(kSize), raw(size_t(kHop * ch)), mono(kSize, 0.0f);
  std::vector<std::vector<float>> all(kParts);
  std::vector<std::complex<float>> turn(kSize / 2), x(kSize);
  for (int i = 0; i < kSize; ++i) window[size_t(i)] = float(0.5 - 0.5 * std::cos(2 * kPi * i / kSize));
  for (int i = 0; i < kSize / 2; ++i) turn[size_t(i)] = std::polar(1.0f, float(-2 * kPi * i / kSize));
  int edge[kBands + 1];
  for (int b = 0; b <= kBands; ++b) {  // narrow bands low down, wide ones high up
    const double mel = b * 2595 * std::log10(1 + 12000.0 / 700) / kBands;
    edge[b] = std::max(b ? edge[b - 1] + 1 : 1, int(700 * (std::pow(10, mel / 2595) - 1) * kSize / 48000));
  }
  float last[kBands] = {};
  for (int64_t at = from; at < from + count; at += kHop) {
    const int64_t got = in.read(at, raw.data(), kHop);
    if (got < kHop) break;
    std::copy(mono.begin() + kHop, mono.end(), mono.begin());
    for (int i = 0; i < kHop; ++i) {
      float s = 0;
      for (int c = 0; c < ch; ++c) s += raw[size_t(i * ch + c)];
      mono[size_t(kSize - kHop + i)] = s / float(ch);
    }
    for (int i = 0; i < kSize; ++i) x[size_t(i)] = mono[size_t(i)] * window[size_t(i)];
    fft(x, turn);
    float flux[kParts] = {};
    for (int b = 0; b < kBands; ++b) {
      float e = 0;
      for (int k = edge[b]; k < edge[b + 1] && k < kSize / 2; ++k) e += std::norm(x[size_t(k)]);
      const float l = std::log1p(3.0f * std::sqrt(e));
      flux[b < 3 ? 0 : b < 14 ? 1 : 2] += std::max(0.0f, l - last[b]);
      last[b] = l;
    }
    for (int p = 0; p < kParts; ++p) all[size_t(p)].push_back(flux[p]);
  }
  for (auto& out : all) {
    // Compare with the neighbourhood, so a loud chorus does not outweigh the rest.
    std::vector<double> sum(out.size() + 1, 0);
    for (size_t i = 0; i < out.size(); ++i) sum[i + 1] = sum[i] + out[i];
    std::vector<float> clean(out.size());
    for (size_t i = 0; i < out.size(); ++i) {
      const size_t a = i > 40 ? i - 40 : 0, b = std::min(out.size(), i + 41);
      clean[i] = std::max(0.0f, out[i] - float((sum[b] - sum[a]) / double(b - a)));
    }
    double mean = 0;
    for (float v : clean) mean += v;
    mean /= double(std::max<size_t>(1, clean.size()));
    for (float& v : clean) v -= float(mean);
    // A little width, or a beat that falls between two looks would seem to miss itself.
    for (size_t i = 0; i < clean.size(); ++i) out[i] = 0.5f * clean[i] + 0.25f * ((i ? clean[i - 1] : 0) + (i + 1 < clean.size() ? clean[i + 1] : 0));
  }
  return all;
}
}  // namespace

Tempo findTempo(const std::string& wav) {
  Tempo r;
  WavReader in;
  if (!in.open(wav, r.error)) return r;
  if (in.sampleRate() != 48000) { r.error = "The tempo is measured at 48 kHz"; return r; }
  r.ok = true;

  // The start of the sound, found against its own loudest moment.
  const int ch = in.channels();
  std::vector<float> x(size_t(4800 * ch));
  float top = 0;
  const int64_t early = std::min<int64_t>(in.frames(), 48000 * 30);
  for (int64_t at = 0; at < early; at += 4800) { const int64_t got = in.read(at, x.data(), std::min<int64_t>(4800, early - at)); for (int64_t i = 0; i < got * ch; ++i) top = std::max(top, std::fabs(x[size_t(i)])); }
  if (top < 1e-4f) return r;
  bool found = false;
  for (int64_t at = 0; at < early && !found; at += 4800) {
    const int64_t got = in.read(at, x.data(), std::min<int64_t>(4800, early - at));
    for (int64_t i = 0; i < got * ch && !found; ++i) if (std::fabs(x[size_t(i)]) > top * 0.03f) { r.firstSound = at + i / ch; found = true; }
  }

  // Two minutes are plenty. Long songs often begin quietly, so skip a little.
  const int64_t want = 48000 * 120, from = in.frames() > want + 48000 * 30 ? 48000 * 15 : r.firstSound;
  const auto parts = onsets(in, from, std::min(want, in.frames() - from));
  const int n = int(parts[0].size());
  if (n < 300) return r;  // under three seconds there is nothing to measure

  const int longest = std::min(n / 2, int(kLooks * 60 / 55 * 8) + 2);
  std::vector<double> same(size_t(longest) + 1);
  for (int lag = 0; lag <= longest; ++lag) {
    double s = 0;
    for (auto& e : parts) for (int i = 0; i + lag < n; ++i) s += double(e[size_t(i)]) * e[size_t(i + lag)];
    same[size_t(lag)] = s / (n - lag);
  }
  if (same[0] <= 0) return r;
  auto echo = [&](double lag) {  // best match near this distance
    if (lag >= longest) return 0.0;
    const int a = std::max(1, int(std::floor(lag - 0.7))), b = std::min(longest, int(std::ceil(lag + 0.7)));
    double m = -1;
    for (int k = a; k <= b; ++k) m = std::max(m, same[size_t(k)]);
    return m / same[0];
  };
  // Four beats count most: in nearly all songs a bar resembles the next one.
  double best = 0, score = -1;
  for (double bpm = 55; bpm <= 200; bpm += 0.5) {
    const double beat = kLooks * 60 / bpm;
    double s = 0, w = 0;
    for (int k : {1, 2, 4, 8}) if (k * beat < longest) { const double g = k == 1 ? 0.7 : k == 2 ? 0.9 : k == 4 ? 1.4 : 0.8; s += g * echo(k * beat); w += g; }
    if (!w) continue;
    const double octaves = std::log2(bpm / 112);
    s = s / w * std::exp(-0.5 * octaves * octaves / (0.8 * 0.8));
    if (s > score) { score = s; best = bpm; }
  }
  // Busy patterns can look right at two thirds or one and a half times the
  // speed. There, four beats do not make a bar, and that gives them away.
  for (double other : {best * 1.5, best / 1.5}) {
    const double b = kLooks * 60 / best, o = kLooks * 60 / other;
    if (other >= 55 && other <= 200 && 4 * o < longest && echo(4 * o) > echo(4 * b) + 0.1 && echo(o) > echo(b) * 0.6 && echo(2 * o) > echo(2 * b) * 0.8) { best = other; break; }
  }
  const double beat = kLooks * 60 / best;
  std::vector<float> e(parts[0]);
  for (int p = 1; p < kParts; ++p) for (size_t i = 0; i < e.size(); ++i) e[i] += parts[size_t(p)][i];
  r.clarity = std::clamp(std::max(echo(beat), (echo(beat) + echo(2 * beat) + echo(4 * beat)) / 3), 0.0, 1.0);
  if (r.clarity < 0.12) return r;

  // The exact value: how well a steady pulse of this speed fits the whole piece.
  auto pulse = [&](double bpm) {
    double all = 0;
    for (int h : {1, 2, 4}) {
      const std::complex<double> step = std::polar(1.0, -2 * kPi * h * bpm / 60 / kLooks);
      std::complex<double> t = 1, sum = 0;
      for (int i = 0; i < n; ++i) { sum += double(e[size_t(i)]) * t; t *= step; if ((i & 1023) == 1023) t /= std::abs(t); }
      all += std::abs(sum);
    }
    return all;
  };
  double exact = best, fit = -1;
  for (double b = best * 0.988; b <= best * 1.012; b += 0.05) if (const double p = pulse(b); p > fit) { fit = p; exact = b; }
  for (double b = exact - 0.05; b <= exact + 0.05; b += 0.01) if (const double p = pulse(b); p > fit) { fit = p; exact = b; }
  // Producers nearly always pick a whole number, so prefer it when it fits as well.
  const double whole = std::round(exact);
  if (std::fabs(whole - exact) < 0.6 && pulse(whole) > fit * 0.97) exact = whole;
  r.bpm = std::round(exact * 10) / 10;
  return r;
}

}  // namespace million
