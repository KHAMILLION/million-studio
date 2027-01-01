// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/align.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <complex>
#include <cstdio>
#include <cstdlib>

#include "fft.h"
#include "million/pitch.h"
#include "million/wav.h"

// 1. Both voices are described a hundred times a second: how loud, and which
//    part of the range of tones is strong. That follows the words, not the note.
//    And where the note goes up or down, for words sung over many notes.
// 2. The cheapest way through both at once says which moment belongs to which
//    (dynamic time warping, Sakoe and Chiba 1978).
// 3. The second voice is played along that way. It stays exactly as recorded
//    as long as it can, and jumps, in quiet places if there are any, only when
//    it has come too far off.

namespace million {
namespace {
constexpr int kHop = 480, kWindow = 2048, kBands = 18, kReach = 60, kFar = 250;  // 0.6 s to each side of where a phrase lies, and that up to 2.5 s away
constexpr int64_t kMargin = 48000;

struct Looks {
  std::vector<std::array<float, kBands>> tone;  // the shape alone, without the loudness
  std::vector<float> db;                        // loudness
  std::vector<char> on;                         // a voice is there
  std::vector<float> turn;                      // how far the note goes up or down here, in semitones
};
Looks lookAt(const std::vector<float>& x) {
  static const auto turn = [] { std::vector<std::complex<float>> t(kWindow / 2); for (size_t i = 0; i < t.size(); ++i) t[i] = std::polar(1.0f, -6.2831853f * float(i) / kWindow); return t; }();
  Looks l;
  const size_t n = x.size() / kHop + 1;
  l.tone.assign(n, {}); l.db.assign(n, -100); l.on.assign(n, 0);
  std::array<int, kBands + 1> edge{};
  for (int b = 0; b <= kBands; ++b) {
    const double low = 1127 * std::log(1 + 150.0 / 700), high = 1127 * std::log(1 + 9000.0 / 700);
    edge[size_t(b)] = std::max(b ? edge[size_t(b - 1)] + 1 : 4, int(700 * (std::exp((low + (high - low) * b / kBands) / 1127) - 1) * kWindow / 48000));
  }
  std::vector<std::complex<float>> f(kWindow);
  for (size_t h = 0; h < n; ++h) {
    double e = 0;
    for (int i = 0; i < kWindow; ++i) {
      const int64_t at = int64_t(h) * kHop - kWindow / 2 + i;
      const float v = at >= 0 && at < int64_t(x.size()) ? x[size_t(at)] : 0;
      // Short in time: the middle 20 ms weigh the most.
      const float w = 0.5f - 0.5f * std::cos(6.2831853f * float(i) / kWindow);
      f[size_t(i)] = v * w * w;
      e += double(v * w * w) * v * w * w;
    }
    l.db[h] = float(10 * std::log10(e / (kWindow * 0.2734) + 1e-12));
    if (l.db[h] < -75) continue;
    fft(f, turn);
    float mean = 0;
    for (int b = 0; b < kBands; ++b) {
      float s = 1e-9f;
      for (int k = edge[size_t(b)]; k < edge[size_t(b + 1)]; ++k) s += std::norm(f[size_t(k)]);
      l.tone[h][size_t(b)] = 10 * std::log10(s / float(edge[size_t(b + 1)] - edge[size_t(b)]));
      mean += l.tone[h][size_t(b)] / kBands;
    }
    // Neighbours agree, so single overtones of a high note do not count as another vowel.
    const auto t = l.tone[h];
    for (int b = 0; b < kBands; ++b) l.tone[h][size_t(b)] = std::max(-25.0f, 0.5f * t[size_t(b)] + 0.25f * (t[size_t(std::max(0, b - 1))] + t[size_t(std::min(kBands - 1, b + 1))]) - mean);
  }
  // Loud means: near the loud moments of this voice.
  std::vector<float> all;
  for (float v : l.db) if (v > -75) all.push_back(v);
  if (!all.empty()) {
    std::nth_element(all.begin(), all.begin() + long(all.size() * 9 / 10), all.end());
    const float top = all[all.size() * 9 / 10];
    for (size_t h = 0; h < n; ++h) { l.on[h] = l.db[h] > std::max(-62.0f, top - 32); l.db[h] = std::max(-45.0f, l.db[h] - top); }
  } else for (float& v : l.db) v = -45;
  // The colour of this voice and its microphone, which says nothing about the words.
  std::array<float, kBands> usual{};
  float count = 0;
  for (size_t h = 0; h < n; ++h) if (l.on[h]) { ++count; for (size_t b = 0; b < kBands; ++b) usual[b] += l.tone[h][b]; }
  if (count > 100) for (size_t h = 0; h < n; ++h) if (l.on[h]) for (size_t b = 0; b < kBands; ++b) l.tone[h][b] -= usual[b] / count;
  return l;
}

float midiOf(float hz) { return 69 + 12 * std::log2(hz / 440); }
// Where one note goes over to the next on the same vowel, nothing else tells.
// A harmony turns with the lead, up or down, whatever its notes are.
void lookForTurns(Looks& l, const PitchTrack& p) {
  constexpr int kSide = 12, kPer = kHop / PitchTrack::kHop;  // 60 ms on each side, about a third of a vibrato
  const int64_t n = int64_t(p.hz.size());
  l.turn.assign(l.db.size(), 0.0f);
  for (size_t h = 0; h < l.turn.size(); ++h) {
    const int64_t at = int64_t(h) * kPer;
    float side[2] = {0, 0}; int count[2] = {0, 0};
    for (int k = 1; k <= kSide; ++k) for (int s = 0; s < 2; ++s) {
      const int64_t j = s ? at + k : at - k;
      if (j >= 0 && j < n && p.hz[size_t(j)] > 0) { side[s] += midiOf(p.hz[size_t(j)]); ++count[s]; }
    }
    if (count[0] < kSide * 2 / 3 || count[1] < kSide * 2 / 3) continue;
    const float d = side[1] / float(count[1]) - side[0] / float(count[0]);
    l.turn[h] = std::fabs(d) > 7 ? 0.0f : std::clamp(d, -2.5f, 2.5f);  // more is an octave heard wrongly
  }
}

float apart(const Looks& a, size_t i, const Looks& b, size_t j) {
  const bool x = i < a.on.size() && a.on[i], y = j < b.on.size() && b.on[j];
  if (!x && !y) return 0.02f;
  const float da = i < a.db.size() ? a.db[i] : -45, db = j < b.db.size() ? b.db[j] : -45;
  const float loud = std::min(1.0f, std::fabs(da - db) / 30);
  if (!x || !y) return 0.55f + 0.45f * loud;
  float s = 0;
  for (int k = 0; k < kBands; ++k) { const float d = a.tone[i][size_t(k)] - b.tone[j][size_t(k)]; s += d * d; }
  // A rise belongs to a rise: that is where a word begins.
  const float ra = i >= 3 ? a.db[i] - a.db[i - 3] : 0, rb = j >= 3 ? b.db[j] - b.db[j - 3] : 0;
  return 0.6f * std::min(1.0f, std::max(0.0f, std::sqrt(s / kBands) - 3) / 9) + 0.2f * loud + 0.35f * std::min(1.0f, std::fabs(ra - rb) / 24) + (a.turn.empty() || b.turn.empty() ? 0.0f : 0.8f * std::min(1.0f, std::fabs(a.turn[i] - b.turn[j]) / 2));
}

bool readMono(const std::string& path, int64_t from, int64_t frames, float gain, float* to, std::string& error) {
  WavReader in;
  if (!in.open(path, error)) return false;
  if (in.sampleRate() != 48000) { error = "Audio must be 48 kHz"; return false; }
  const int ch = in.channels();
  std::vector<float> raw(size_t(4096 * ch));
  for (int64_t at = std::max<int64_t>(0, -from); at < frames;) {
    const int64_t got = in.read(from + at, raw.data(), std::min<int64_t>(4096, frames - at));
    if (got <= 0) break;
    for (int64_t i = 0; i < got; ++i) { float s = 0; for (int c = 0; c < ch; ++c) s += raw[size_t(i * ch + c)]; to[at + i] += gain * s / float(ch); }
    at += got;
  }
  return true;
}
// An even curve through points that count more or less. Where nothing counts it goes straight from one side to the other.
// With `near` above 0, values further apart than that do not blend: a step stays a step.
std::vector<float> through(const std::vector<float>& v, const std::vector<float>& weight, int reach, float near = 0) {
  const size_t n = v.size();
  std::vector<float> sum(n), all(n), out(n);
  for (size_t i = 0; i < n; ++i)
    for (int k = -reach; k <= reach; ++k) {
      const int64_t j = int64_t(i) + k;
      if (j < 0 || j >= int64_t(n)) continue;
      float w = weight[size_t(j)] * float(reach + 1 - std::abs(k)) / float(reach + 1);
      if (near > 0 && weight[i] > 0) w *= std::exp(-std::pow((v[size_t(j)] - v[i]) / near, 2.0f));
      sum[i] += w * v[size_t(j)]; all[i] += w;
    }
  int64_t last = -1;
  for (size_t i = 0; i < n; ++i) {
    if (all[i] < 0.3f) continue;
    out[i] = sum[i] / all[i];
    for (int64_t k = last + 1; k < int64_t(i); ++k) out[size_t(k)] = last < 0 ? out[i] : out[size_t(last)] + (out[i] - out[size_t(last)]) * float(k - last) / float(int64_t(i) - last);
    last = int64_t(i);
  }
  for (size_t k = size_t(last + 1); k < n; ++k) out[k] = last < 0 ? 0 : out[size_t(last)];
  return out;
}
}  // namespace

bool parsePairs(const std::string& text, std::vector<std::pair<int64_t, int64_t>>& out) {
  out.clear();
  for (const char* c = text.c_str(); *c;) {
    double v[2];
    for (int i = 0; i < 2; ++i) { char* stop = nullptr; v[i] = std::strtod(c, &stop); if (stop == c || *stop != (i ? ';' : ',')) return false; c = stop + 1; }
    out.emplace_back(int64_t(v[0]), int64_t(v[1]));
  }
  return true;
}
bool parseGuide(const std::string& text, std::vector<GuideClip>& out) {
  out.clear();
  for (size_t at = 0; at < text.size();) {
    const size_t end = std::min(text.find('\n', at), text.size());
    const std::string row = text.substr(at, end - at);
    GuideClip g;
    const char* c = row.c_str();
    double v[4];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || *stop != ',') return false; c = stop + 1; }
    g.start = int64_t(v[0]); g.source = int64_t(v[1]); g.length = int64_t(v[2]); g.gain = float(v[3]); g.path = c;
    if (g.path.empty() || g.length <= 0) return false;
    out.push_back(std::move(g));
    at = end + 1;
  }
  return !out.empty();
}

Aligned alignVoice(const AlignJob& job, const std::string& target, const std::function<bool(float)>& progress) {
  Aligned r;
  const auto fail = [&](std::string e) { r.ok = false; r.error = std::move(e); return r; };
  const auto step = [&](float x) { return !progress || progress(x); };
  WavReader in;
  if (!in.open(job.voice, r.error)) return r;
  if (in.sampleRate() != 48000) return fail("Audio must be 48 kHz");
  if (job.length < 4800) return fail("This clip is too short for that");
  if (job.length > int64_t(48000) * 60 * 12) return fail("This clip is too long for that");
  // Some of what lies around the clip comes along, so a word can move in from there and the clip can be opened up.
  const int64_t before = std::clamp<int64_t>(job.source, 0, kMargin), after = std::clamp<int64_t>(in.frames() - job.source - job.length, 0, kMargin);
  const int64_t frames = before + job.length + after, first = job.source - before, song = job.start - before;
  const int ch = in.channels();
  r.before = before;

  std::vector<float> guide(size_t(frames), 0.0f), voice(size_t(frames), 0.0f);
  for (const GuideClip& g : job.guide) {
    const int64_t a = std::max(song, g.start), b = std::min(song + frames, g.start + g.length);
    if (a < b && !readMono(g.path, g.source + a - g.start, b - a, g.gain, guide.data() + (a - song), r.error)) return r;
  }
  if (!readMono(job.voice, first, frames, 1, voice.data(), r.error)) return r;
  Looks A = lookAt(guide), B = lookAt(voice);
  if (!step(0.08f)) return fail("Cancelled");
  // The notes of both. Without them the words alone have to do.
  auto own = std::make_shared<PitchTrack>();
  PitchTrack lead;
  bool noted = false;
  {
    const std::string one = target + ".guide", two = target + ".own";
    const auto save = [&](const std::string& p, const std::vector<float>& x) { WavWriter w; return w.open(p, 48000, 1, 24) && w.write(x.data(), int64_t(x.size())) && w.close(); };
    std::string bad;
    noted = save(one, guide) && save(two, voice) && analysePitch(one, lead, bad, [&](float x) { return step(0.08f + 0.17f * x); }) && analysePitch(two, *own, bad, [&](float x) { return step(0.25f + 0.17f * x); });
    std::remove(one.c_str()); std::remove(two.c_str());
    if (!step(0.42f)) return fail("Cancelled");
    if (noted) { lookForTurns(A, lead); lookForTurns(B, *own); }
  }

  // ---- Where each phrase lies, roughly ----
  // Most phrases begin within half a second of the lead. One that came in far
  // too early or late is looked for up to two and a half seconds away, and only
  // believed when it fits there clearly better. A word that was pinned by hand
  // takes its whole phrase along.
  const size_t n = A.db.size(), wide = size_t(2 * kFar + 1);
  std::vector<int> centre(n, 0);  // by looks of the guide
  struct Nail { int64_t i, j; };
  std::vector<Nail> nails;
  for (const auto& p : job.pins) { const Nail x{(p.guide - song + kHop / 2) / kHop, (p.voice - song + kHop / 2) / kHop}; if (x.i >= 0 && x.j >= 0 && x.i < int64_t(n) && x.j < int64_t(n) && std::llabs(x.j - x.i) <= kFar) nails.push_back(x); }
  std::sort(nails.begin(), nails.end(), [](const Nail& a, const Nail& b) { return a.i < b.i; });
  for (size_t k = 1; k < nails.size();) { if (nails[k].i <= nails[k - 1].i || nails[k].j <= nails[k - 1].j) nails.erase(nails.begin() + long(k)); else ++k; }  // words never change places
  {
    struct Phrase { size_t from, to; int off; };
    std::vector<Phrase> phrases;
    for (size_t j = 0; j < B.on.size();) {
      if (!B.on[j]) { ++j; continue; }
      size_t end = j, rest = 0;
      while (end < B.on.size() && rest < 30) { rest = B.on[end] ? 0 : rest + 1; ++end; }
      end -= rest;
      if (end - j >= 18) phrases.push_back({j, end, 0});
      j = end + 1;
    }
    for (Phrase& p : phrases) {
      const auto pinned = std::find_if(nails.begin(), nails.end(), [&](const Nail& x) { return x.j + 15 >= int64_t(p.from) && x.j <= int64_t(p.to) + 15; });
      if (pinned != nails.end()) { p.off = int(pinned->j - pinned->i); continue; }
      const auto cost = [&](int by) { double s = 0; int count = 0; for (size_t j = p.from; j < p.to; j += 3, ++count) { const int64_t i = int64_t(j) - by; s += i < 0 || i >= int64_t(n) ? 1.0 : double(apart(A, size_t(i), B, j)); } return s / std::max(1, count); };
      double near = 1e9, far = 1e9; int at = 0;
      for (int by = -kFar + 10; by <= kFar - 10; by += 2) { const double c = cost(by) + 0.0003 * std::abs(by); if (std::abs(by) <= kReach) near = std::min(near, c); else if (c < far) { far = c; at = by; } }
      if (far < near - 0.1 && far < 0.72 * near) p.off = at;
    }
    // In the pauses between two phrases it goes over from one to the other.
    for (const Phrase& p : phrases) for (int64_t i = int64_t(p.from) - p.off - 12; i < int64_t(p.to) - p.off + 12; ++i) if (i >= 0 && i < int64_t(n)) centre[size_t(i)] = p.off;
    for (const Nail& x : nails) for (int64_t i = x.i - 20; i <= x.i + 20; ++i) if (i >= 0 && i < int64_t(n)) centre[size_t(i)] = int(x.j - x.i);
  }
  std::vector<int> floor_(n), ceil_(n);  // how far the voice may be behind the guide, by looks of the guide
  for (size_t i = 0; i < n; ++i) {
    floor_[i] = centre[i] - kReach; ceil_[i] = centre[i] + kReach;
    for (int k = -260; k <= 260; k += 10) { const int64_t j = int64_t(i) + k; if (j >= 0 && j < int64_t(n)) { floor_[i] = std::min(floor_[i], centre[size_t(j)] - 8); ceil_[i] = std::max(ceil_[i], centre[size_t(j)] + 8); } }
    floor_[i] = std::max(floor_[i], -kFar); ceil_[i] = std::min(ceil_[i], kFar);
  }
  for (const Nail& x : nails) floor_[size_t(x.i)] = ceil_[size_t(x.i)] = int(x.j - x.i);

  // ---- Which moment belongs to which ----
  std::vector<float> cost(wide, 1e9f), next(wide);
  std::vector<uint8_t> came(n * wide, 0);
  const auto quiet = [&](const Looks& l, int64_t i) { return i < 0 || i >= int64_t(l.on.size()) || !l.on[size_t(i)]; };
  for (size_t i = 0; i < n; ++i) {
    std::fill(next.begin(), next.end(), 1e9f);
    for (size_t k = 0; k < wide; ++k) {
      const int by = int(k) - kFar;
      const int64_t j = int64_t(i) + by;
      if (by < floor_[i] || by > ceil_[i] || j < 0 || j >= int64_t(n)) continue;
      // Staying together costs nothing extra. Holding one of them still does, less so in a pause.
      const float off = 0.0012f * float(std::min(90, std::abs(by - centre[i]))), d = apart(A, i, B, size_t(j)) + off;
      float best = i == 0 ? 0.004f * float(std::abs(by)) : cost[k];
      uint8_t way = 0;
      if (k + 1 < wide && i > 0) { const float c = cost[k + 1] + (quiet(B, j) ? 0.03f : 0.16f); if (c < best) { best = c; way = 1; } }   // the voice waits
      if (k > 0) { const float c = next[k - 1] + (quiet(A, int64_t(i)) ? 0.03f : 0.16f); if (c < best) { best = c; way = 2; } }          // the guide waits
      next[k] = best + d; came[i * wide + k] = way;
    }
    cost.swap(next);
    if (i % 512 == 511 && !step(0.42f + 0.25f * float(i) / float(n))) return fail("Cancelled");
  }
  std::vector<float> off(n, 0.0f), weight(n, 0.0f), fit(n, 0.0f);
  {
    size_t i = n - 1, k = size_t(std::min_element(cost.begin(), cost.end()) - cost.begin());
    std::vector<int> count(n, 0);
    while (true) {
      const int64_t j = int64_t(i) + int64_t(k) - kFar;
      const bool both = A.on[i] && !quiet(B, j);
      // Several moments of the voice on one of the guide: their middle.
      off[i] += float(j - int64_t(i)); ++count[i];
      if (both) { fit[i] = std::max(fit[i], std::clamp(1.3f - 1.6f * apart(A, i, B, size_t(j)), 0.0f, 1.0f)); weight[i] = std::max(0.12f, fit[i]); }
      const uint8_t way = came[i * wide + k];
      if (way == 2) { --k; continue; }
      if (i == 0) break;
      --i; if (way == 1) ++k;
    }
    for (size_t h = 0; h < n; ++h) off[h] /= float(std::max(1, count[h]));
  }
  // Two voices that never fit are not forced together.
  float sung = 0, fits = 0;
  for (size_t h = 0; h < n; ++h) { sung += B.on[h] ? 1.0f : 0.0f; fits += fit[h]; }
  r.found = sung > 5 && fits > 0.12f * sung;
  if (!r.found) std::fill(weight.begin(), weight.end(), 0.0f);
  std::vector<float> path = through(off, weight, 5, 3);  // looks, how far the voice is behind the guide
  for (const Nail& x : nails) path[size_t(x.i)] = float(x.j - x.i);
  // What is left alone keeps its time, and its sound.
  std::vector<char> alone(n, 0);
  for (const auto& [from, to] : job.leave) for (size_t h = 0; h < n; ++h) { const int64_t f = song + int64_t(h) * kHop; if (f >= from && f < to) { path[h] = 0; weight[h] = 0; alone[h] = 1; } }
  // Never backwards. The end of a word waits, so that the next one is not begun twice.
  for (size_t h = n - 1; h-- > 0;) path[h] = std::min(path[h], path[h + 1] + 1);
  const float share = std::clamp(job.timing, 0.0f, 1.0f);
  double moved = 0, most = 0, counted = 0;
  for (size_t h = 0; h < n; ++h) if (weight[h] > 0) { const double ms = std::fabs(double(path[h])) * 10 * share; moved += ms * weight[h]; counted += weight[h]; most = std::max(most, ms); }
  r.movedMs = counted > 0 ? moved / counted : 0; r.mostMs = most;

  // ---- The voice, with its pitch taken along where it was asked for ----
  std::vector<float> have(size_t(frames * ch), 0.0f);
  {
    const int64_t got = in.read(first, have.data(), frames);
    if (got < frames) std::fill(have.begin() + long(std::max<int64_t>(0, got) * ch), have.end(), 0.0f);
  }
  if (job.pitch > 0 && r.found && noted) {
    const std::string two = target + ".voice";
    const auto save = [&](const std::string& p, const std::vector<float>& x, int channels) { WavWriter w; return w.open(p, 48000, channels, 24) && w.write(x.data(), int64_t(x.size()) / channels) && w.close(); };
    std::string bad;
    if (save(two, have, ch)) {
      const size_t looks = own->hz.size();
      std::vector<float> far(looks, 0.0f), sure(looks, 0.0f), midi(looks, 0.0f);
      // Where a moment of the voice lies in the guide: the way back through `path`.
      size_t g = 0;
      for (size_t h = 0; h < looks; ++h) {
        const double at = double(h) * PitchTrack::kHop / kHop;
        while (g + 1 < n && double(g + 1) + path[g + 1] <= at) ++g;
        const int64_t look = int64_t((double(g) + std::clamp(at - double(g) - path[g], 0.0, 1.0)) * kHop / PitchTrack::kHop);
        if (own->hz[h] <= 0 || look >= int64_t(lead.hz.size()) || lead.hz[size_t(look)] <= 0) continue;
        float d = midiOf(lead.hz[size_t(look)]) - midiOf(own->hz[h]);
        d -= 12 * std::round(d / 12);  // an octave apart is the same note
        // Further than a semitone is meant: a harmony stays one.
        sure[h] = std::clamp((1.3f - std::fabs(d)) / 0.4f, 0.0f, 1.0f) * std::min(1.0f, weight[g] * 2); far[h] = d;
      }
      const std::vector<float> calm = through(far, sure, 6);
      for (size_t h = 0; h < looks; ++h) if (own->hz[h] > 0) {
        float near = 0; for (int k = -6; k <= 6; ++k) { const int64_t j = int64_t(h) + k; if (j >= 0 && j < int64_t(looks)) near += sure[size_t(j)] / 13; }
        midi[h] = midiOf(own->hz[h]) + std::clamp(calm[h], -1.3f, 1.3f) * std::min(1.0f, near * 1.5f) * std::min(1.0f, job.pitch);
      }
      const auto plan = TunePlan::toward(own, midi);
      WavReader from; TuneReader reader;
      if (from.open(two, bad)) {
        std::vector<float> part(4096 * 2);
        for (int64_t at = 0; at < frames; at += 4096) {
          const int m = int(std::min<int64_t>(4096, frames - at));
          reader.read(from, *plan, at, part.data(), m);
          for (int i = 0; i < m; ++i) for (int c = 0; c < ch; ++c) have[size_t((at + i) * ch + c)] = part[size_t(2 * i + c)];
        }
      }
    }
    std::remove(two.c_str());
    if (!step(0.72f)) return fail("Cancelled");
  }

  // ---- Along the way ----
  std::vector<float> out(size_t(frames * ch), 0.0f), low(size_t(frames), 0.0f);
  for (int64_t i = 0; i < frames; ++i) for (int c = 0; c < ch; ++c) low[size_t(i)] += have[size_t(i * ch + c)] / float(ch);
  const auto wants = [&](int64_t f) { const double h = double(f) / kHop; const size_t a = std::min(n - 1, size_t(h)), b = std::min(n - 1, a + 1); return double(f) + (path[a] + (path[b] - path[a]) * (h - double(a))) * kHop * share; };
  const auto at = [&](int64_t f, int c) { return f >= 0 && f < frames ? have[size_t(f * ch + c)] : 0.0f; };
  const auto mono = [&](int64_t f) { return f >= 0 && f < frames ? low[size_t(f)] : 0.0f; };
  constexpr int kBlock = 240, kFade = 480, kLook = 600, kLike = 720;
  int64_t here = std::llround(wants(0)), old = 0;
  int fade = 0;
  for (int64_t f = 0; f < frames; f += kBlock) {
    const double want = wants(f + kFade / 2) - kFade / 2, wrong = double(here) - want;
    if (fade <= 0 && std::fabs(wrong) > 1) {
      double e = 0; for (int i = 0; i < kFade; i += 4) { const double a = mono(here + i), b = mono(std::llround(want) + i); e += a * a + b * b; }
      const bool still = e < 240 * 1e-5;  // under -50 dB: nobody hears where it is joined
      if (still || std::fabs(wrong) > 288) {
        int64_t best = std::llround(want);
        if (!still) {
          double top = -1e30;
          const int64_t middle = best;
          for (int lag = -kLook; lag <= kLook; lag += 2) {
            double ab = 0, bb = 1e-9;
            for (int i = 0; i < kLike; i += 3) { const double a = mono(here + i), b = mono(middle + lag + i); ab += a * b; bb += b * b; }
            const double like = ab / std::sqrt(bb) * (1 - 0.12 * std::abs(lag) / kLook);
            if (like > top) { top = like; best = middle + lag; }
          }
        }
        // Only when it really comes closer.
        if (best != here && std::fabs(double(best) - want) < std::fabs(wrong)) { old = here; here = best; fade = kFade; }
      }
    }
    const int m = int(std::min<int64_t>(kBlock, frames - f));
    for (int i = 0; i < m; ++i, ++here) {
      const float x = fade > 0 ? float(kFade - fade + 1) / float(kFade + 1) : 1;
      for (int c = 0; c < ch; ++c) out[size_t((f + i) * ch + c)] = x >= 1 ? at(here, c) : at(old, c) + (at(here, c) - at(old, c)) * (0.5f - 0.5f * std::cos(3.14159265f * x));
      if (fade > 0) { --fade; ++old; }
    }
    if ((f / kBlock) % 2048 == 2047 && !step(0.72f + 0.2f * float(f) / float(frames))) return fail("Cancelled");
  }

  // ---- As loud as the guide, word for word ----
  if (job.loudness > 0 && r.found) {
    std::vector<float> now(size_t(frames), 0.0f);
    for (int64_t i = 0; i < frames; ++i) for (int c = 0; c < ch; ++c) now[size_t(i)] += out[size_t(i * ch + c)] / float(ch);
    const auto level = [&](const std::vector<float>& x) { std::vector<float> v(n); for (size_t h = 0; h < n; ++h) { double e = 1e-10; int k = 0; for (int64_t i = int64_t(h) * kHop - 720; i < int64_t(h) * kHop + 720; ++i, ++k) if (i >= 0 && i < frames) e += double(x[size_t(i)]) * x[size_t(i)]; v[h] = float(10 * std::log10(e / 1440)); } return v; };
    const std::vector<float> a = level(guide), b = level(now);
    std::vector<float> gain(n, 0.0f), w(n, 0.0f);
    double mean = 0, all = 1e-9;
    for (size_t h = 0; h < n; ++h) { w[h] = A.on[h] && b[h] > -60 && weight[h] > 0 ? 1.0f : 0.0f; mean += w[h] * (a[h] - b[h]); all += w[h]; }
    mean /= all;  // the voice keeps its own volume as a whole
    for (size_t h = 0; h < n; ++h) gain[h] = std::clamp(float(a[h] - b[h] - mean), -12.0f, 9.0f) * std::min(1.0f, job.loudness);
    // Nothing to compare with: no change.
    for (size_t h = 0; h < n; ++h) if (w[h] <= 0) { gain[h] = 0; w[h] = 0.08f; }
    std::vector<float> even = through(gain, w, 8);
    for (size_t h = 0; h < n; ++h) if (alone[h]) even[h] = 0;
    for (int64_t i = 0; i < frames; ++i) { const double h = double(i) / kHop; const size_t p = std::min(n - 1, size_t(h)), q = std::min(n - 1, p + 1); const float g = std::exp((even[p] + (even[q] - even[p]) * float(h - double(p))) * 0.11512925f); for (int c = 0; c < ch; ++c) out[size_t(i * ch + c)] *= g; }
  }

  const std::string part = target + ".part";
  WavWriter w;
  if (!w.open(part, 48000, ch, 24)) return fail("Cannot create the new audio file");
  if (!w.write(out.data(), frames) || !w.close() || std::rename(part.c_str(), target.c_str())) { w.close(); std::remove(part.c_str()); return fail("The change could not be saved. Storage may be full."); }
  step(1);
  r.frames = frames;
  r.ok = true;
  return r;
}

}  // namespace million
