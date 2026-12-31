// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/timefx.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>

namespace million {
namespace {
constexpr int kPart = 128;      // so many frames are worked out at a time
constexpr int kRead = 512;      // the most that is asked for at once
constexpr int64_t kLeast = 240; // 5 ms, the shortest piece

struct Piece { int64_t begin, length, before; };  // `before`: how long the piece in front of it was, 0 for the first
Piece pieceAt(const TimeFx& f, int64_t step, int64_t x) {
  if (f.kind == TimeKind::Stop || f.kind == TimeKind::Start) return {0, f.length, 0};
  if (f.kind == TimeKind::Build) {
    // Twice as fast after the half of what is left, up to an eighth.
    int64_t from = 0, left = f.length, size = step, before = 0;
    for (int turn = 0; turn < 3 && x >= from + left / 2; ++turn) {
      const int64_t half = left / 2;
      before = size; from += half; left -= half; size = std::max(kLeast, size / 2);
    }
    const int64_t k = (x - from) / size;
    return {from + k * size, size, k ? size : before};
  }
  const int64_t k = x / step;
  return {k * step, step, k ? step : 0};
}
// Which place of the sound is heard, counted from the start of the effect.
double placeOf(const TimeFx& f, const Piece& p, double x) {
  switch (f.kind) {
    case TimeKind::Stop: { const double c = 0.6 + 1.9 * f.smooth, u = std::min(1.0, x / double(f.length)); return double(f.length) / (c + 1) * (1 - std::pow(1 - u, c + 1)); }
    case TimeKind::Start: { const double c = 0.6 + 1.9 * f.smooth, u = std::min(1.0, x / double(f.length)); return double(f.length) * (1 - (1 - std::pow(u, c + 1)) / (c + 1)); }
    case TimeKind::Stutter: case TimeKind::Build: return x;
    case TimeKind::Half: return double(p.begin) + x / 2;
    case TimeKind::Reverse: return double(p.begin + p.length - 1) - x;
    case TimeKind::Scratch: return double(p.begin) + double(p.length) / 5 * (1 - std::cos(4 * M_PI * x / double(p.length)));
    default: return double(p.begin) + x;
  }
}
// The volume at a place: a tape that hardly turns is quiet, and a gate opens and closes.
double levelAt(const TimeFx& f, const Piece& p, double x, double edge) {
  const double u = std::min(1.0, x / double(p.length));
  if (f.kind == TimeKind::Stop) return std::min(1.0, std::pow(1 - u, 0.6 + 1.9 * f.smooth) / 0.15);
  if (f.kind == TimeKind::Start) return std::min(1.0, std::pow(u, 0.6 + 1.9 * f.smooth) / 0.15);
  if (f.kind == TimeKind::Gate) { const double open = double(p.length) / 2; return x < edge ? x / edge : x < open ? 1 : std::max(0.0, 1 - (x - open) / edge); }
  return 1;
}
}  // namespace

bool parseTimeFx(const std::string& text, std::vector<TimeFx>& out) {
  out.clear();
  const char* c = text.c_str();
  while (*c) {
    double v[6];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || !std::isfinite(x)) return false; c = *stop ? stop + 1 : stop; }
    if (v[0] < 0 || v[1] < double(kLeast) || v[2] < 0 || v[2] > 7) return false;
    out.push_back({int64_t(v[0]), int64_t(v[1]), TimeKind(int(v[2])), int64_t(v[3]), std::clamp(float(v[4]), 0.0f, 1.0f), std::clamp(float(v[5]), 0.0f, 1.0f)});
  }
  std::stable_sort(out.begin(), out.end(), [](const TimeFx& a, const TimeFx& b) { return a.start < b.start; });
  return true;
}

void TimeReader::read(const TimeFx& f, int64_t frame, float* out, int frames, const DrySound& dry) {
  const int64_t step = std::clamp<int64_t>(f.step, kLeast, std::max(kLeast, f.length));
  plain_.resize(kPart * 2);
  at_.resize(kPart);
  // One reading of the sound: places in at_, mixed into `to`.
  const auto play = [&](int n, const float* gain, float* to) {
    double low = 1e18, high = -1e18;
    for (int i = 0; i < n; ++i) if (gain[i] > 0) { low = std::min(low, at_[size_t(i)]); high = std::max(high, at_[size_t(i)]); }
    if (low > high) return;
    const int64_t first = int64_t(std::floor(low)) - 4, count = int64_t(std::floor(high)) + 6 - first;
    near_.assign(size_t(count) * 2, 0.0f);
    for (int64_t k = 0; k < count; k += kRead) {
      const int part = int(std::min<int64_t>(kRead, count - k));
      const int64_t from = f.start + first + k, skip = std::clamp<int64_t>(-from, 0, part);
      if (skip < part) dry(from + skip, near_.data() + (k + skip) * 2, int(part - skip));
    }
    for (int i = 0; i < n; ++i) {
      if (gain[i] <= 0) continue;
      const double here = at_[size_t(i)], speed = std::fabs(i + 1 < n ? at_[size_t(i) + 1] - here : i ? here - at_[size_t(i) - 1] : 1);
      // Faster than it was recorded: the places in between count as well, or high tones would fold back.
      const int looks = speed > 1.1 ? std::min(4, int(std::ceil(speed))) : 1;
      for (int c = 0; c < 2; ++c) {
        double sum = 0;
        for (int q = 0; q < looks; ++q) {
          const double x = std::clamp(here + (looks > 1 ? ((q + 0.5) / looks - 0.5) * speed : 0) - double(first), 1.0, double(count) - 3);
          const int64_t k = int64_t(std::floor(x));
          const double t = x - double(k);
          const float* s = near_.data() + (k - 1) * 2 + c;
          if (t < 1e-9) { sum += s[2]; continue; }
          const double a = s[0], b = s[2], d = s[4], e = s[6];
          sum += b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
        }
        to[2 * i + c] += gain[i] * float(sum / looks);
      }
    }
  };
  for (int done = 0; done < frames;) {
    float* to = out + done * 2;
    const int64_t x0 = frame + done - f.start;
    // Never over the border of two pieces, where the place jumps.
    const Piece here = pieceAt(f, step, x0);
    const int n = int(std::min<int64_t>(std::min(kPart, frames - done), here.begin + here.length - x0));
    float one[kPart], two[kPart], wet[kPart];
    double old[kPart];
    bool both = false, all = f.mix >= 1;
    for (int i = 0; i < n; ++i) {
      const int64_t x = x0 + i;
      const Piece p = pieceAt(f, step, x);
      const bool tape = f.kind == TimeKind::Stop || f.kind == TimeKind::Start;
      const double edge = std::min(double(p.length) / 3, tape ? 96.0 : 96 + 1920.0 * f.smooth), since = double(x - p.begin);
      // From one piece to the next, the old one runs on for a moment while it fades.
      const double in = p.before > 0 && since < edge && f.kind != TimeKind::Gate ? (since + 1) / (edge + 1) : 1;
      at_[size_t(i)] = placeOf(f, p, since);
      one[i] = float(in * levelAt(f, p, since, edge));
      two[i] = float(1 - in);
      old[i] = 0;
      if (in < 1) { both = true; const Piece q = pieceAt(f, step, p.begin - 1); old[i] = placeOf(f, q, double(x - q.begin)); }
      // The way into the effect and out of it.
      const double left = double(f.length - 1 - x), way = std::min({1.0, (double(x) + 1) / (edge + 1), (left + 1) / (edge + 1)});
      wet[i] = float(way) * f.mix;
      all = all && wet[i] >= 1;
    }
    std::fill(to, to + n * 2, 0.0f);
    play(n, one, to);
    if (both) { std::copy(old, old + n, at_.begin()); play(n, two, to); }
    if (!all) {
      dry(frame + done, plain_.data(), n);
      for (int i = 0; i < n; ++i) for (int c = 0; c < 2; ++c) { float& v = to[2 * i + c]; const float d = plain_[size_t(2 * i + c)]; v = d + wet[i] * (v - d); }
    }
    done += n;
  }
}

}  // namespace million
