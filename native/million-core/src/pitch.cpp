// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/pitch.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

// Finding the pitch of a voice. Each look compares the sound with itself a
// little later (YIN, de Cheveigne and Kawahara 2002). The best path through
// all looks is chosen as a whole, so one unclear moment does not jump an octave.

namespace million {
namespace {
constexpr int kDown = 4, kLowRate = 48000 / kDown;       // the search runs at 12 kHz
constexpr int kShort = 8, kLong = kLowRate / 62;         // 1500 Hz down to 62 Hz
constexpr int kWindow = 300;                             // 25 ms
constexpr int kChoices = 5;
struct Choice { float lag, cost; };

std::vector<float> lowered(const std::vector<float>& x) {
  // A gentle filter before leaving out samples, so high sounds do not fold down.
  constexpr int kTaps = 48;
  float h[kTaps]; double sum = 0;
  for (int i = 0; i < kTaps; ++i) {
    const double t = i - (kTaps - 1) / 2.0, c = 2 * 2600.0 / 48000;
    h[i] = float((t == 0 ? c : std::sin(M_PI * c * t) / (M_PI * t)) * (0.5 - 0.5 * std::cos(2 * M_PI * (i + 0.5) / kTaps)));
    sum += h[i];
  }
  for (float& v : h) v = float(v / sum);
  std::vector<float> y(x.size() / kDown + 1, 0.0f);
  for (size_t i = 0; i < y.size(); ++i) {
    const int64_t at = int64_t(i) * kDown - kTaps / 2;
    float s = 0;
    for (int k = 0; k < kTaps; ++k) { const int64_t j = at + k; if (j >= 0 && j < int64_t(x.size())) s += h[k] * x[size_t(j)]; }
    y[i] = s;
  }
  return y;
}

// How alike two stretches are, 1 is the same.
float alike(const float* a, const float* b, int n) {
  // Eight sums side by side, which a processor can work out at the same time.
  float ab[8] = {}, aa[8] = {}, bb[8] = {};
  int i = 0;
  for (; i + 8 <= n; i += 8) for (int k = 0; k < 8; ++k) { ab[k] += a[i + k] * b[i + k]; aa[k] += a[i + k] * a[i + k]; bb[k] += b[i + k] * b[i + k]; }
  for (; i < n; ++i) { ab[0] += a[i] * b[i]; aa[0] += a[i] * a[i]; bb[0] += b[i] * b[i]; }
  float x = 0, y = 1e-12f, z = 1e-12f;
  for (int k = 0; k < 8; ++k) { x += ab[k]; y += aa[k]; z += bb[k]; }
  return x / std::sqrt(y * z);
}
float apart(const float* a, const float* b, int n) {  // `n` is a multiple of four
  float s[4] = {};
  for (int i = 0; i < n; i += 4) for (int k = 0; k < 4; ++k) { const float v = a[i + k] - b[i + k]; s[k] += v * v; }
  return s[0] + s[1] + s[2] + s[3];
}
}  // namespace

Heard hearPitch(const float* mono, int frames) {
  Heard r;
  const std::vector<float> x(mono, mono + frames), low = lowered(x);
  constexpr int kLook = 420;  // 35 ms, calmer than for a recording
  if (int(low.size()) < kLook + 2 * kLong) return r;
  double e = 0; for (float v : x) { e += double(v) * v; r.peak = std::max(r.peak, std::abs(v)); }
  r.level = float(std::sqrt(e / double(frames)));
  if (r.level < 1e-3f) return r;
  std::vector<float> n(size_t(kLong + 2), 1.0f);
  double sum = 0;
  const int c = int(low.size()) / 2;
  for (int lag = 1; lag <= kLong + 1; ++lag) {
    const float* a = &low[size_t(c - (kLook + lag) / 2)];
    const float s = apart(a, a + lag, kLook);
    sum += s; n[size_t(lag)] = sum > 0 ? float(s * lag / sum) : 1.0f;
  }
  // The first deep place is the note, a later one its octave below.
  float deepest = 1; for (int lag = kShort; lag <= kLong; ++lag) deepest = std::min(deepest, n[size_t(lag)]);
  if (deepest > 0.3f) return r;
  int best = 0;
  for (int lag = kShort; lag <= kLong && !best; ++lag) if (n[size_t(lag)] < deepest + 0.08f && n[size_t(lag)] <= n[size_t(lag - 1)] && n[size_t(lag)] < n[size_t(lag + 1)]) best = lag;
  if (!best) return r;
  // Exactly, at the full rate.
  const int w = std::min(1900, frames - best * kDown - 12), lo = best * kDown - 6, hi = best * kDown + 6;
  float score[13] = {}; int top = 0;
  for (int lag = lo; lag <= hi; ++lag) { const int a = (frames - w - lag) / 2; score[lag - lo] = alike(&x[size_t(a)], &x[size_t(a + lag)], w); if (score[lag - lo] > score[top]) top = lag - lo; }
  float place = float(lo + top);
  if (top > 0 && top < 12) { const float l = score[top - 1], m = score[top], q = score[top + 1], bend = l - 2 * m + q; if (bend < -1e-12f) place += std::clamp(0.5f * (l - q) / bend, -0.5f, 0.5f); }
  r.hz = 48000 / place;
  return r;
}

bool analysePitch(const std::string& path, PitchTrack& out, std::string& error, const std::function<bool(float)>& progress) {
  out = {};
  WavReader wav;
  if (!wav.open(path, error)) return false;
  if (wav.sampleRate() != 48000) { error = "Audio must be 48 kHz"; return false; }
  const int64_t frames = wav.frames();
  if (frames > int64_t(48000) * 60 * 30) { error = "This recording is too long to tune"; return false; }
  std::vector<float> x(size_t(frames), 0.0f);
  {
    const int ch = wav.channels();
    std::vector<float> raw(size_t(4096 * ch));
    for (int64_t at = 0; at < frames;) {
      const int64_t got = wav.read(at, raw.data(), std::min<int64_t>(4096, frames - at));
      if (got <= 0) break;
      for (int64_t i = 0; i < got; ++i) { float s = 0; for (int c = 0; c < ch; ++c) s += raw[size_t(i * ch + c)]; x[size_t(at + i)] = s / float(ch); }
      at += got;
    }
  }
  const std::vector<float> low = lowered(x);
  const size_t looks = size_t(frames / PitchTrack::kHop);
  std::vector<std::vector<Choice>> choices(looks);
  std::vector<float> loud(looks, 0.0f);
  float loudest = 0;
  auto at = [&](int64_t i) { return i >= 0 && i < int64_t(low.size()) ? low[size_t(i)] : 0.0f; };

  std::vector<float> part(size_t(kWindow + 2 * kLong + 8)), n(size_t(kLong + 2));
  for (size_t h = 0; h < looks; ++h) {
    if (progress && h % 400 == 0 && !progress(0.8f * float(h) / float(looks))) { error = "Cancelled"; return false; }
    const int64_t mid = int64_t(h) * PitchTrack::kHop / kDown + PitchTrack::kHop / kDown / 2, first = mid - int64_t(part.size()) / 2;
    float e = 0;
    for (size_t i = 0; i < part.size(); ++i) { part[i] = at(first + int64_t(i)); if (std::llabs(first + int64_t(i) - mid) < kWindow / 2) e += part[i] * part[i]; }
    loud[h] = std::sqrt(e / kWindow);
    loudest = std::max(loudest, loud[h]);
    if (loud[h] < 3e-4f) continue;  // -70 dB: nothing to find
    const int c = int(part.size()) / 2;
    double sum = 0;
    n[0] = 1;
    for (int lag = 1; lag <= kLong + 1; ++lag) {
      // Both stretches lie evenly around the moment, so the answer is not late.
      const float *a = &part[size_t(c - (kWindow + lag) / 2)], *b = a + lag;
      const float s = apart(a, b, kWindow);
      sum += s;
      n[size_t(lag)] = sum > 0 ? float(s * lag / sum) : 1.0f;
    }
    std::vector<Choice> found;
    for (int lag = kShort; lag <= kLong; ++lag) {
      const float m = n[size_t(lag)], l = n[size_t(lag - 1)], r = n[size_t(lag + 1)];
      if (m >= 0.7f || m > l || m >= r) continue;
      const float bend = l - 2 * m + r, shift = bend > 1e-9f ? 0.5f * (l - r) / bend : 0;
      found.push_back({float(lag) + std::clamp(shift, -0.5f, 0.5f), std::max(0.0f, m - 0.125f * (l - r) * shift * 2)});
    }
    std::sort(found.begin(), found.end(), [](const Choice& p, const Choice& q) { return p.cost + 0.0006f * p.lag < q.cost + 0.0006f * q.lag; });
    if (found.size() > kChoices) found.resize(kChoices);
    choices[h] = found;
  }

  // The cheapest path. The last place of each look means: no pitch here.
  std::vector<std::vector<float>> cost(looks);
  std::vector<std::vector<int>> back(looks);
  for (size_t h = 0; h < looks; ++h) {
    const size_t k = choices[h].size();
    cost[h].assign(k + 1, 0); back[h].assign(k + 1, 0);
    const bool quiet = loud[h] < loudest * 0.006f;
    for (size_t i = 0; i <= k; ++i) {
      const float own = i == k ? (quiet ? 0.02f : 0.45f) : choices[h][i].cost + 0.0005f * choices[h][i].lag + (quiet ? 0.5f : 0);
      if (!h) { cost[h][i] = own; continue; }
      float best = 1e30f; int from = 0;
      const size_t before = choices[h - 1].size();
      for (size_t j = 0; j <= before; ++j) {
        float move = 0;
        if ((i == k) != (j == before)) move = 0.22f;
        else if (i != k) { const float o = std::fabs(std::log2(choices[h][i].lag / choices[h - 1][j].lag)); move = std::min(1.6f, 3.0f * o); }
        const float c = cost[h - 1][j] + move;
        if (c < best) { best = c; from = int(j); }
      }
      cost[h][i] = best + own; back[h][i] = from;
    }
  }
  out.frames = frames;
  out.hz.assign(looks, 0.0f);
  std::vector<float> doubt(looks, 0.0f);
  if (looks) {
    int i = int(std::min_element(cost.back().begin(), cost.back().end()) - cost.back().begin());
    for (size_t h = looks; h-- > 0;) {
      if (i < int(choices[h].size())) { out.hz[h] = float(kLowRate) / choices[h][size_t(i)].lag; doubt[h] = choices[h][size_t(i)].cost; }
      i = back[h][size_t(i)];
    }
  }
  // Anything shorter than 50 ms is a click or a consonant, and so is a little
  // more of it when the swings hardly look alike.
  for (size_t h = 0; h < looks;) {
    if (out.hz[h] <= 0) { ++h; continue; }
    // A leap of more than three semitones begins something else. As the voice
    // sets in, a moment of breath can look like another note.
    size_t e = h + 1; while (e < looks && out.hz[e] > 0 && std::fabs(std::log2(out.hz[e] / out.hz[e - 1])) < 0.26f) ++e;
    float unsure = 0; for (size_t k = h; k < e; ++k) unsure += doubt[k] / float(e - h);
    if (e - h < 10 || (e - h < 24 && unsure > 0.22f)) std::fill(out.hz.begin() + long(h), out.hz.begin() + long(e), 0.0f);
    h = e;
  }
  // The voice does not stop where the search gives up. Follow it outwards from
  // both ends of every stretch for as long as one swing still looks like the
  // next, so the tail of a word is tuned together with the word.
  const auto follow = [&](size_t h, float lag, float& found) {
    const int c = int(h) * PitchTrack::kHop / kDown + PitchTrack::kHop / kDown / 2;
    float best = 0; int at0 = 0;
    const int lo = std::max(kShort, int(lag * 0.93f)), hi = std::min(kLong, int(std::ceil(lag * 1.07f)));
    float s[64] = {};
    const int n2 = std::max(120, int(lag * 1.6f));
    for (int l = lo; l <= hi && l - lo < 64; ++l) {
      const int a = c - (n2 + l) / 2;
      if (a < 0 || a + l + n2 >= int(low.size())) return false;
      s[l - lo] = alike(&low[size_t(a)], &low[size_t(a + l)], n2);
      if (s[l - lo] > best) { best = s[l - lo]; at0 = l; }
    }
    if (best < 0.62f) return false;
    found = float(at0);
    if (at0 > lo && at0 < hi) { const float l = s[at0 - lo - 1], m = s[at0 - lo], r = s[at0 - lo + 1], bend = l - 2 * m + r; if (bend < -1e-9f) found += std::clamp(0.5f * (l - r) / bend, -0.5f, 0.5f); }
    return true;
  };
  constexpr size_t kTail = 30;  // looks, 150 ms at most
  const std::vector<float> sure(out.hz);
  for (size_t h = 0; h < looks; ++h) {
    if (sure[h] <= 0) continue;
    for (int way : {-1, 1}) {
      const int64_t first = int64_t(h) + way;
      if (first >= 0 && first < int64_t(looks) && sure[size_t(first)] > 0) continue;
      float lag = float(kLowRate) / sure[h];
      for (int64_t k = first; k >= 0 && k < int64_t(looks) && size_t(std::llabs(k - int64_t(h))) <= kTail && out.hz[size_t(k)] <= 0 && loud[size_t(k)] > loudest * 0.004f; k += way) {
        float next = lag;
        if (!follow(size_t(k), lag, next)) break;
        lag = next; out.hz[size_t(k)] = float(kLowRate) / lag;
      }
    }
  }
  if (progress && !progress(0.85f)) { error = "Cancelled"; return false; }

  // Now exactly, at the full rate: a cent of error is one sample in 1700.
  std::vector<float> fine(out.hz);
  for (size_t h = 0; h < looks; ++h) {
    if (out.hz[h] <= 0) continue;
    const float lag0 = 48000 / out.hz[h];
    const int64_t mid = int64_t(h) * PitchTrack::kHop + PitchTrack::kHop / 2;
    const int w = std::max(960, int(lag0 * 2)), lo = int(lag0) - 5, hi = int(lag0) + 6;
    float score[14] = {}; int best = -1;
    for (int lag = lo; lag <= hi; ++lag) {
      const int64_t a = mid - (w + lag) / 2;
      if (a < 0 || a + lag + w >= frames) continue;
      score[lag - lo] = alike(&x[size_t(a)], &x[size_t(a + lag)], w);
      if (best < 0 || score[lag - lo] > score[best]) best = lag - lo;
    }
    if (best <= 0 || best >= hi - lo || score[best - 1] == 0 || score[best + 1] == 0) continue;
    const float l = score[best - 1], m = score[best], r = score[best + 1], bend = l - 2 * m + r;
    fine[h] = 48000 / (float(lo + best) + (bend < -1e-12f ? std::clamp(0.5f * (l - r) / bend, -0.5f, 0.5f) : 0));
  }
  // One wild value among its neighbours is taken out.
  for (size_t h = 0; h < looks; ++h) {
    if (fine[h] <= 0) continue;
    float v[5]; int k = 0;
    for (int o = -2; o <= 2; ++o) { const int64_t j = int64_t(h) + o; if (j >= 0 && j < int64_t(looks) && fine[size_t(j)] > 0) v[k++] = fine[size_t(j)]; }
    std::sort(v, v + k);
    out.hz[h] = std::fabs(std::log2(fine[h] / v[k / 2])) > 0.03f ? v[k / 2] : fine[h];
  }

  // One mark in every swing of the voice, always at the same point of it.
  const auto period = [&](int64_t f) { const size_t h = size_t(std::clamp<int64_t>(f / PitchTrack::kHop, 0, int64_t(looks) - 1)); return 48000 / std::max(50.0f, out.hz[h]); };
  int64_t done = 0;
  const auto plain = [&](int64_t to) { for (int64_t f = done; f < to; f += PitchTrack::kHop) out.marks.push_back(double(f)); };
  for (size_t h = 0; h < looks;) {
    if (out.hz[h] <= 0) { ++h; continue; }
    size_t e = h; while (e < looks && out.hz[e] > 0) ++e;
    const int64_t from = int64_t(h) * PitchTrack::kHop, to = std::min(frames, int64_t(e) * PitchTrack::kHop);
    // Start in the loudest place, at its highest point, and walk both ways.
    size_t top = h; for (size_t k = h; k < e; ++k) if (loud[k] > loud[top]) top = k;
    const int64_t mid = int64_t(top) * PitchTrack::kHop + PitchTrack::kHop / 2;
    const float p0 = period(mid);
    int64_t seed = std::clamp<int64_t>(mid, from, to - 1);
    for (int64_t f = std::max(from, mid - int64_t(p0 / 2)); f < std::min(to, mid + int64_t(p0 / 2)); ++f) if (std::fabs(x[size_t(f)]) > std::fabs(x[size_t(seed)])) seed = f;
    const float side = x[size_t(seed)] < 0 ? -1.0f : 1.0f;
    std::vector<double> run{double(seed)};
    for (int way : {1, -1}) {
      int64_t m = seed;
      double exact = double(seed);  // `m` is the whole sample next to it
      for (;;) {
        const float p = period(std::clamp<int64_t>(m + way * int64_t(period(m) / 2), from, to - 1));
        const int half = std::max(24, int(p * 0.6f)), reach = std::clamp(int(p * 0.12f), 3, 78);
        int64_t best = m + way * int64_t(std::lround(p));
        if (best < from || best >= to) break;
        float most = -10, high = 1e-9f;
        for (int64_t c = best - reach; c <= best + reach; ++c) if (c >= 0 && c < frames) high = std::max(high, std::fabs(x[size_t(c)]));
        const int64_t middle = best;
        float around[160];
        for (int64_t c = middle - reach; c <= middle + reach; ++c) {
          around[c - middle + reach] = -10;
          if (c - half < 0 || c + half >= frames || m - half < 0 || m + half >= frames) continue;
          const float same = alike(&x[size_t(m - half)], &x[size_t(c - half)], 2 * half), s = same + 0.12f * side * x[size_t(c)] / high;
          around[c - middle + reach] = same;
          if (s > most) { most = s; best = c; }
        }
        if (best < from || best >= to || (way > 0 ? best <= m : best >= m)) break;
        const int64_t i = best - middle + reach;
        double part = 0;
        if (i > 0 && i < 2 * reach && around[i - 1] > -5 && around[i + 1] > -5) {
          const double bend = double(around[i - 1]) - 2.0 * around[i] + around[i + 1];
          if (bend < -1e-12) part = std::clamp(0.5 * (double(around[i - 1]) - around[i + 1]) / bend, -1.0, 1.0);
        }
        exact += double(best - m) + part;
        if (way > 0 ? exact <= double(m) + 8 : exact >= double(m) - 8) break;
        run.push_back(exact);
        m = std::lround(exact);
      }
    }
    std::sort(run.begin(), run.end());
    plain(int64_t(run.front()) - PitchTrack::kHop / 2);
    out.marks.insert(out.marks.end(), run.begin(), run.end());
    done = int64_t(run.back()) + PitchTrack::kHop;
    h = e;
    if (progress && !progress(0.85f + 0.15f * float(e) / float(looks))) { error = "Cancelled"; return false; }
  }
  plain(frames);
  return true;
}

namespace { constexpr char kMagic[8] = {'M', 'P', 'I', 'T', 'C', 'H', '0', '3'}; }
bool savePitch(const PitchTrack& p, const std::string& path) {
  const std::string temp = path + ".part";
  FILE* f = std::fopen(temp.c_str(), "wb");
  if (!f) return false;
  const int64_t head[3] = {p.frames, int64_t(p.hz.size()), int64_t(p.marks.size())};
  bool ok = std::fwrite(kMagic, 1, 8, f) == 8 && std::fwrite(head, 8, 3, f) == 3 && std::fwrite(p.hz.data(), 4, p.hz.size(), f) == p.hz.size() && std::fwrite(p.marks.data(), 8, p.marks.size(), f) == p.marks.size();
  ok = std::fclose(f) == 0 && ok;
  if (!ok || std::rename(temp.c_str(), path.c_str())) { std::remove(temp.c_str()); return false; }
  return true;
}
std::shared_ptr<const PitchTrack> loadPitch(const std::string& path) {
  FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return nullptr;
  auto p = std::make_shared<PitchTrack>();
  char magic[8]; int64_t head[3] = {};
  bool ok = std::fread(magic, 1, 8, f) == 8 && !std::memcmp(magic, kMagic, 8) && std::fread(head, 8, 3, f) == 3 && head[0] >= 0 && head[1] >= 0 && head[1] <= head[0] / PitchTrack::kHop + 1 && head[2] >= 0 && head[2] <= head[0] / 20 + 16;
  if (ok) {
    p->frames = head[0]; p->hz.resize(size_t(head[1])); p->marks.resize(size_t(head[2]));
    ok = std::fread(p->hz.data(), 4, p->hz.size(), f) == p->hz.size() && std::fread(p->marks.data(), 8, p->marks.size(), f) == p->marks.size();
    for (size_t i = 0; ok && i < p->marks.size(); ++i) ok = p->marks[i] >= 0 && p->marks[i] < p->frames && (!i || p->marks[i] > p->marks[i - 1]);
    for (float& v : p->hz) if (!(v >= 0 && v < 3000)) v = 0;
  }
  std::fclose(f);
  return ok ? p : nullptr;
}

}  // namespace million
