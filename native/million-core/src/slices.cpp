// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/slices.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <complex>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <tuple>

#include "fft.h"
#include "million/wav.h"
#include "signalsmith-stretch/signalsmith-stretch.h"

namespace million {
namespace {
constexpr double kPi = 3.14159265358979323846;

// A piece of a file in memory, one row for each channel.
bool load(const std::string& path, int64_t from, int64_t length, std::vector<std::vector<float>>& out, std::string& error) {
  WavReader in;
  if (!in.open(path, error)) return false;
  if (in.sampleRate() != 48000) { error = "Audio must be 48 kHz"; return false; }
  const int ch = in.channels();
  from = std::max<int64_t>(0, from); length = std::min(length, in.frames() - from);
  if (length < 480) { error = "This clip is too short for that"; return false; }
  if (length > int64_t(48000) * 60 * 12) { error = "This clip is too long for that"; return false; }
  std::vector<float> raw(size_t(length * ch));
  const int64_t got = in.read(from, raw.data(), length);
  out.assign(size_t(ch), std::vector<float>(size_t(length), 0.0f));
  for (int64_t i = 0; i < got; ++i) for (int c = 0; c < ch; ++c) out[size_t(c)][size_t(i)] = raw[size_t(i * ch + c)];
  return true;
}
std::vector<float> mono(const std::vector<std::vector<float>>& x) {
  std::vector<float> m(x[0].size(), 0.0f);
  for (auto& c : x) for (size_t i = 0; i < m.size(); ++i) m[i] += c[i] / float(x.size());
  return m;
}
bool save(const std::string& target, const std::vector<std::vector<float>>& x, Treated& r) {
  const std::string part = target + ".part";
  const size_t ch = x.size(), n = x[0].size();
  std::vector<float> raw(n * ch);
  for (size_t i = 0; i < n; ++i) for (size_t c = 0; c < ch; ++c) raw[i * ch + c] = x[c][i];
  WavWriter w;
  if (!w.open(part, 48000, int(ch), 24) || !w.write(raw.data(), int64_t(n)) || !w.close() || std::rename(part.c_str(), target.c_str())) { std::remove(part.c_str()); r.error = "The change could not be saved. Storage may be full."; return false; }
  r.frames = int64_t(n); r.ok = true;
  return true;
}
}  // namespace

// ---- Hits ----

std::vector<HitFound> findHits(const std::string& path, int64_t from, int64_t length, std::string& error) {
  std::vector<std::vector<float>> x;
  std::vector<HitFound> out;
  if (!load(path, from, length, x, error)) return out;
  const std::vector<float> m = mono(x);
  // Three kinds of sound apart: a hat on top of a long bass is a hit as well.
  constexpr int kHop = 120, kSlow = 8;
  const size_t n = m.size() / kHop;
  std::array<std::vector<float>, 3> db;
  for (auto& d : db) d.assign(n, -90.0f);
  double low = 0, mid = 0, a = 1 - std::exp(-2 * kPi * 180 / 48000), b = 1 - std::exp(-2 * kPi * 2500 / 48000);
  for (size_t h = 0; h < n; ++h) {
    double e[3] = {1e-9, 1e-9, 1e-9};
    for (int i = 0; i < kHop; ++i) { const double v = m[h * kHop + size_t(i)]; low += a * (v - low); mid += b * (v - mid); const double y[3] = {low, mid - low, v - mid}; for (int k = 0; k < 3; ++k) e[k] += y[k] * y[k] / kHop; }
    for (int k = 0; k < 3; ++k) db[size_t(k)][h] = float(10 * std::log10(e[k]));
  }
  // A low note swings slower than one look lasts. Held for a moment, its swing is no hit.
  for (size_t k = 0; k < 3; ++k) { const size_t hold = k == 0 ? 8 : k == 1 ? 6 : 2; const auto raw = db[k]; for (size_t h = 0; h < n; ++h) for (size_t o = 1; o < hold && o <= h; ++o) db[k][h] = std::max(db[k][h], raw[h - o]); }
  float top = -90; for (auto& d : db) for (float v : d) top = std::max(top, v);
  if (top < -70) return out;
  std::vector<float> rise(n, 0.0f);
  for (size_t h = 0; h < n; ++h) for (auto& d : db) {
    // How much louder than the quietest of the last 20 ms, as far as it can be heard at all.
    float least = h ? 0.0f : -90.0f; for (size_t k = 1; k <= kSlow && k <= h; ++k) least = std::min(least, d[h - k]);
    const float floor_ = std::max(least, top - 48), up = std::max(0.0f, d[h] - floor_), loud = std::clamp((d[h] - (top - 42)) / 30, 0.0f, 1.0f);
    rise[h] += std::min(24.0f, up) * loud;
  }
  float most = 1e-6f; for (float v : rise) most = std::max(most, v);
  size_t last = 0; bool any = false;
  constexpr size_t kApart = 20;  // 50 ms: two hits closer than that are one
  for (size_t h = 0; h < n; ++h) {
    if (rise[h] < 0.16f * most || rise[h] < 5) continue;
    bool peak = true;
    for (size_t k = h > 10 ? h - 10 : 0; k < std::min(n, h + 11); ++k) if (rise[k] > rise[h] || (rise[k] == rise[h] && k < h)) { peak = false; break; }
    if (!peak) continue;
    // Back to where it begins: the last quiet moment before the rise.
    size_t s = h; while (s > 0 && h - s < 12 && rise[s - 1] > 0.12f * rise[h] && rise[s - 1] <= rise[s] + 1e-3f) --s;
    int64_t at = int64_t(s) * kHop;
    // And there onto the nearest place where the wave crosses the middle.
    for (int64_t k = at; k > std::max<int64_t>(1, at - 96); --k) if ((m[size_t(k)] >= 0) != (m[size_t(k - 1)] >= 0)) { at = k; break; }
    const float strength = std::min(1.0f, rise[h] / most);
    if (any && h - last < kApart) { if (strength > out.back().strength) { out.back() = {at, strength}; last = h; } continue; }
    out.push_back({at, strength}); last = h; any = true;
  }
  return out;
}

// ---- Slicer ----

bool parseSlices(const std::string& text, std::vector<Slice>& out) {
  out.clear();
  for (const char* c = text.c_str(); *c;) {
    double v[11];
    for (int i = 0; i < 11; ++i) { char* stop = nullptr; v[i] = std::strtod(c, &stop); if (stop == c || !std::isfinite(v[i]) || *stop != (i < 10 ? ',' : ';')) return false; c = stop + 1; }
    if (v[0] < 0 || v[1] < 1 || v[2] < 0 || v[3] < 1 || v[7] < 0 || v[8] < 0) return false;
    out.push_back({int64_t(v[0]), int64_t(v[1]), int64_t(v[2]), int64_t(v[3]), std::clamp(v[4], -24.0, 24.0), float(std::clamp(v[5], 0.0, 8.0)), float(std::clamp(v[6], -1.0, 1.0)), int64_t(v[7]), int64_t(v[8]), float(std::clamp(v[9], -1.0, 1.0)), v[10] > 0});
  }
  return !out.empty();
}
Treated playSlices(const std::string& source, const std::string& target, const std::vector<Slice>& slices, int64_t frames, bool voice, const std::function<bool(float)>& progress) {
  Treated r;
  if (slices.empty() || frames < 480 || frames > int64_t(48000) * 300) { r.error = "There is nothing to play"; return r; }
  std::vector<std::vector<float>> mix(2, std::vector<float>(size_t(frames), 0.0f));
  // The same piece on the same note is made once.
  std::map<std::tuple<int64_t, int64_t, double, bool>, std::vector<const Slice*>> kinds;
  for (auto& s : slices) kinds[{s.from, s.length, s.semitones, s.reverse}].push_back(&s);
  size_t done = 0;
  const std::string temp = target + ".slice";
  for (auto& [key, list] : kinds) {
    std::vector<std::vector<float>> x;
    if (std::get<2>(key) == 0) {
      if (!load(source, std::get<0>(key), std::get<1>(key), x, r.error)) { if (std::get<1>(key) < 480) { r.error.clear(); ++done; continue; } return r; }
      if (std::get<3>(key)) for (auto& c : x) std::reverse(c.begin(), c.end());
    } else {
      Treatment t; t.semitones = std::get<2>(key); t.reverse = std::get<3>(key); t.voice = voice;
      const Treated made = treat(source, temp, std::get<0>(key), std::get<1>(key), t, [&](float f) { return !progress || progress((float(done) + f) / float(kinds.size())); });
      const bool good = made.ok && load(temp, 0, made.frames, x, r.error);
      std::remove(temp.c_str());
      if (!good) { if (!made.ok) r.error = made.error; return r; }
    }
    for (const Slice* s : list) {
      const int64_t n = std::min({int64_t(x[0].size()), s->most, frames - s->at}), in = std::min(s->in, n / 2), out = std::min(std::max<int64_t>(1, s->out), n);
      const float left = s->gain * std::min(1.0f, 1 - s->pan), right = s->gain * std::min(1.0f, 1 + s->pan);
      // Two gentle filters behind each other. At rest the sound is not touched.
      const bool dark = s->filter < -0.01f, thin = s->filter > 0.01f;
      const double hz = dark ? 18000 * std::pow(200.0 / 18000, -double(s->filter)) : 20 * std::pow(6000.0 / 20, double(s->filter)), k = 1 - std::exp(-2 * kPi * std::min(hz, 20000.0) / 48000);
      double z[2][2] = {};
      for (int64_t i = 0; i < n; ++i) {
        const float g = std::min(in > 0 ? std::min(1.0f, float(i) / float(in)) : 1.0f, std::min(1.0f, float(n - i) / float(out)));
        for (size_t c = 0; c < 2; ++c) {
          double v = x[std::min(c, x.size() - 1)][size_t(i)];
          if (dark || thin) for (double& y : z[c]) { y += k * (v - y); v = dark ? y : v - y; }
          mix[c][size_t(s->at + i)] += float(v) * g * (c ? right : left);
        }
      }
    }
    ++done;
    if (progress && !progress(float(done) / float(kinds.size()))) { r.error = "Cancelled"; return r; }
  }
  float top = 0; for (auto& c : mix) for (float v : c) top = std::max(top, std::fabs(v));
  if (top > 0.99f) for (auto& c : mix) for (float& v : c) v *= 0.99f / top;
  save(target, mix, r);
  return r;
}

// ---- Time Warp ----

Treated warp(const Warp& w, const std::string& target, const std::function<bool(float)>& progress) {
  Treated r;
  std::vector<std::vector<float>> x;
  if (!load(w.source, w.from, w.length, x, r.error)) return r;
  auto pins = w.pins;
  const int64_t length = int64_t(x[0].size());
  for (auto& p : pins) p.first = std::clamp<int64_t>(p.first, 0, length);
  if (pins.size() < 2) { r.error = "There is nothing to move"; return r; }
  for (size_t i = 1; i < pins.size(); ++i) if (pins[i].first <= pins[i - 1].first || pins[i].second <= pins[i - 1].second) { r.error = "Two places lie the wrong way round"; return r; }
  const int64_t zero = pins.front().second, total = pins.back().second - zero;
  for (auto& p : pins) p.second -= zero;
  if (total < 480 || total > int64_t(48000) * 60 * 12) { r.error = "That is outside the range that works"; return r; }
  const size_t ch = x.size();
  std::vector<std::vector<float>> out(ch, std::vector<float>(size_t(total), 0.0f));
  // Where in the piece the sound of a moment comes from.
  size_t k = 0;
  const auto from = [&](double f) { while (k + 2 < pins.size() && f >= double(pins[k + 1].second)) ++k; while (k > 0 && f < double(pins[k].second)) --k; const auto &a = pins[k], &b = pins[k + 1]; return double(a.first) + (f - double(a.second)) * double(b.first - a.first) / double(b.second - a.second); };
  const auto look = [&](size_t c, int64_t i) { return i >= 0 && i < length ? x[c][size_t(i)] : 0.0f; };

  if (w.kind == WarpKind::Tape) {
    // Faster is higher, as on a tape. Read between the samples with a short sinc.
    for (int64_t f = 0; f < total; ++f) {
      const double s = from(double(f)), step = std::max(0.02, from(double(f) + 1) - s), cut = std::min(1.0, 1 / step) * 0.96; const int64_t base = int64_t(std::floor(s)); const double part = s - double(base);
      const int half = int(std::ceil(10 / cut));
      double sum = 0, v[2] = {};
      for (int i = 1 - half; i <= half; ++i) { const double d = (double(i) - part) * cut, win = 0.5 + 0.5 * std::cos(kPi * (double(i) - part) / (half + 1)), h = (std::fabs(d) < 1e-9 ? 1 : std::sin(kPi * d) / (kPi * d)) * win; sum += h; for (size_t c = 0; c < ch; ++c) v[c] += h * look(c, base + i); }
      for (size_t c = 0; c < ch; ++c) out[c][size_t(f)] = float(v[c] / sum);
      if (f % 48000 == 0 && progress && !progress(float(double(f) / double(total)))) { r.error = "Cancelled"; return r; }
    }
  } else if (w.kind == WarpKind::Beats) {
    // Every hit stays exactly as it is and is only put somewhere else. What is
    // missing behind it is filled with its own tail, there and back.
    for (size_t i = 0; i + 1 < pins.size(); ++i) {
      const int64_t a = pins[i].first, have = pins[i + 1].first - a, at = pins[i].second, want = pins[i + 1].second - at, fade = std::min<int64_t>(240, want / 4);
      const int64_t turn = std::min<int64_t>(have / 2, 4800), begin = have - turn;
      for (int64_t f = 0; f < want + fade; ++f) {
        if (at + f >= total) break;
        int64_t s = f;
        // Only the last part is turned over and over, softer every time.
        float soft = 1;
        if (f >= have && turn > 240) { const int64_t q = f - have, round = q / turn, rest = q % turn; s = round % 2 == 0 ? have - 1 - rest : begin + rest; soft = std::pow(0.72f, float(q) / float(turn)); }
        else if (f >= have && i + 2 < pins.size()) { s = f; }  // the beginning of the next one, already leaving
        const float g = soft * (f >= want ? 1 - float(f - want + 1) / float(fade + 1) : 1.0f) * (i > 0 && f < fade ? float(f + 1) / float(fade + 1) : 1.0f);
        for (size_t c = 0; c < ch; ++c) out[c][size_t(at + f)] += g * look(c, a + s);
      }
      if (progress && !progress(float(i + 1) / float(pins.size()))) { r.error = "Cancelled"; return r; }
    }
  } else {
    // Stretched without a cut. A voice gets shorter looks, so words stay sharp.
    signalsmith::stretch::SignalsmithStretch<float> s{20270101};
    if (w.kind == WarpKind::Voice) s.configure(int(ch), 48000 * 9 / 100, 48000 * 9 / 400); else s.presetDefault(int(ch), 48000);
    constexpr int kOut = 256;
    std::vector<std::vector<float>> in(ch), part(ch, std::vector<float>(kOut, 0.0f));
    int64_t taken = 0;
    const auto next = [&](int n) { for (size_t c = 0; c < ch; ++c) { in[c].assign(size_t(std::max(1, n)), 0.0f); for (int i = 0; i < n; ++i) in[c][size_t(i)] = look(c, taken + i); } taken += n; };
    const int late = s.outputLatency() + s.inputLatency();
    // The first sound comes out only after some has gone in, so it is asked for the sound that many moments ahead.
    const int ahead = s.outputSeekLength(float((double(pins[1].first - pins[0].first)) / double(pins[1].second - pins[0].second)));
    (void)late;
    next(ahead); s.outputSeek(in, ahead);
    double owed = 0;
    for (int64_t f = 0; f < total; f += kOut) {
      // What goes in now comes out a little later: the speed is that of the moment it comes out at.
      const double a = from(double(f)), b = from(double(std::min<int64_t>(total, f + kOut)));
      owed += b - a; const int n = std::max(0, int(owed)); owed -= n;
      next(n);
      s.process(in, n, part, kOut);
      for (size_t c = 0; c < ch; ++c) for (int i = 0; i < kOut && f + i < total; ++i) out[c][size_t(f + i)] = part[c][size_t(i)];
      if ((f / kOut) % 200 == 0 && progress && !progress(float(double(f) / double(total)))) { r.error = "Cancelled"; return r; }
    }
  }
  save(target, out, r);
  return r;
}

// ---- Chords ----

std::vector<ChordFound> findChords(const std::string& path, int64_t from, double framesPerBeat, int beats, int beatsPerBar, std::string& error, const std::function<bool(float)>& progress) {
  std::vector<ChordFound> out;
  WavReader in;
  if (!in.open(path, error)) return out;
  if (in.sampleRate() != 48000) { error = "Audio must be 48 kHz"; return out; }
  if (beats < 1 || framesPerBeat < 4800) { error = "There is nothing to listen to"; return out; }
  beats = std::min(beats, 4000); beatsPerBar = std::clamp(beatsPerBar, 1, 16);
  constexpr int kDown = 4, kSize = 4096, kStep = 1024; constexpr double kRate = 48000.0 / kDown;
  const int ch = in.channels();
  std::vector<float> low;
  {
    constexpr int kTaps = 32; float h[kTaps]; double sum = 0;
    for (int i = 0; i < kTaps; ++i) { const double t = i - 15.5, c = 0.18; h[i] = float(std::sin(kPi * c * t) / (kPi * t) * (0.5 - 0.5 * std::cos(2 * kPi * (i + 0.5) / kTaps))); sum += h[i]; }
    for (float& v : h) v = float(v / sum);
    const int64_t end = std::min<int64_t>(in.frames(), from + int64_t(framesPerBeat * beats) + 48000);
    std::vector<float> raw(size_t(4096 * ch)), m(kTaps, 0.0f);
    int phase = 0;
    // Silence before the file begins counts as well, so beat one is beat one.
    for (int64_t at = from; at < end; at += 4096) {
      const int n = int(std::min<int64_t>(4096, end - at)); std::fill(raw.begin(), raw.end(), 0.0f);
      if (at + n > 0) { const int64_t a = std::max<int64_t>(0, at); in.read(a, raw.data() + (a - at) * ch, n - (a - at)); }
      const size_t old = m.size();
      for (int i = 0; i < n; ++i) { float s = 0; for (int c = 0; c < ch; ++c) s += raw[size_t(i * ch + c)]; m.push_back(s / float(ch)); }
      for (size_t i = old; i < m.size(); ++i) { if (phase++ % kDown) continue; float s = 0; for (int k = 0; k < kTaps; ++k) s += h[k] * m[i - size_t(k)]; low.push_back(s); }
      m.erase(m.begin(), m.end() - kTaps);
    }
  }
  if (low.size() < kSize) low.resize(kSize, 0.0f);
  std::vector<float> window(kSize), power(kSize / 2);
  std::vector<std::complex<float>> turn(kSize / 2), x(kSize);
  for (int i = 0; i < kSize; ++i) window[size_t(i)] = float(0.5 - 0.5 * std::cos(2 * kPi * i / kSize));
  for (int i = 0; i < kSize / 2; ++i) turn[size_t(i)] = std::polar(1.0f, float(-2 * kPi * i / kSize));
  std::vector<std::array<double, 12>> seen(size_t(beats), std::array<double, 12>{}), deep = seen;
  struct Tone { double midi, weight; int beat; };
  std::vector<Tone> tones;
  double re = 0, im = 0, all = 0;
  for (size_t at = 0; at + kSize <= low.size(); at += kStep) {
    const int beat = int((double(at) + kSize / 2.0) * kDown / framesPerBeat);
    if (beat >= beats) break;
    for (size_t i = 0; i < kSize; ++i) x[i] = low[at + i] * window[i];
    fft(x, turn);
    double loud = 0;
    for (size_t k = 0; k < kSize / 2; ++k) { power[k] = std::abs(x[k]); loud += double(power[k]) * power[k]; }
    if (loud < 1e-3) continue;
    const double scale = 1 / std::sqrt(loud);
    for (int k = int(50 / kRate * kSize); k < int(1600 / kRate * kSize); ++k) {
      const float l = power[size_t(k - 1)], m = power[size_t(k)], n = power[size_t(k + 1)];
      if (m <= l || m < n) continue;
      double around = 0; for (int o = 4; o <= 11; ++o) around += power[size_t(std::max(0, k - o))] + power[size_t(k + o)];
      if (m < 3.5 * around / 16 || m * scale < 0.02) continue;
      const double a = std::log(l + 1e-9), b = std::log(m + 1e-9), c = std::log(n + 1e-9), midi = 69 + 12 * std::log2((k + 0.5 * (a - c) / (a - 2 * b + c)) * kRate / kSize / 440), w = std::sqrt(m * scale);
      tones.push_back({midi, w, beat});
      const double p = 2 * kPi * (midi - std::floor(midi)); re += w * std::cos(p); im += w * std::sin(p); all += w;
    }
    if (progress && (at / kStep) % 64 == 0 && !progress(float(double(at) / double(low.size())))) { error = "Cancelled"; return {}; }
  }
  const double off = all > 0 && std::hypot(re, im) / all > 0.25 ? std::atan2(im, re) / (2 * kPi) : 0;
  for (auto& t : tones) {
    const double p = t.midi - off; const int n = int(std::lround(p)); const double w = t.weight * std::max(0.0, 1 - 2.2 * std::fabs(p - n)); const size_t c = size_t(((n % 12) + 12) % 12);
    // High tones are mostly overtones of the lower ones.
    seen[size_t(t.beat)][c] += w * (p < 76 ? 1 : std::max(0.1, 1 - (p - 76) / 14));
    if (p < 52) deep[size_t(t.beat)][c] += w;
  }
  // How well each chord fits each beat: its three notes, and the lowest sound under it.
  struct Shape { const char* name; double note[12]; };
  static const Shape kShapes[] = {{"", {1, -0.5, -0.1, -0.4, 0.9, -0.1, -0.5, 0.9, -0.3, 0, 0, 0}}, {"m", {1, -0.5, -0.1, 0.9, -0.5, -0.1, -0.4, 0.9, -0.2, -0.3, 0, -0.2}}};
  constexpr int kStates = 25;
  std::vector<std::array<double, kStates>> fit(size_t(beats), std::array<double, kStates>{});
  for (int b = 0; b < beats; ++b) {
    // The beats beside it help a little: a melody note passes, a chord stays.
    std::array<double, 12> v{}, d{};
    double sum = 1e-9, low_ = 1e-9;
    for (int o = -1; o <= 1; ++o) { const int q = b + o; if (q < 0 || q >= beats) continue; const double w = o ? 0.35 : 1; for (size_t i = 0; i < 12; ++i) { v[i] += w * seen[size_t(q)][i]; d[i] += w * deep[size_t(q)][i]; } }
    for (size_t i = 0; i < 12; ++i) { sum += v[i] * v[i]; low_ += d[i] * d[i]; }
    for (int s = 0; s < 24; ++s) { double f = 0; const auto& k = kShapes[s / 12]; for (int i = 0; i < 12; ++i) f += k.note[i] * v[size_t((i + s) % 12)]; fit[size_t(b)][size_t(s)] = f / std::sqrt(sum) / 1.6 + 0.35 * d[size_t(s % 12)] / std::sqrt(low_) + 0.1 * d[size_t((s + 7) % 12)] / std::sqrt(low_); }
    fit[size_t(b)][24] = sum < 0.02 ? 2.0 : 0.25;
  }
  // The most likely way through all of them. A change costs something, least at the start of a bar.
  std::vector<std::array<int, kStates>> came(static_cast<size_t>(beats));
  std::array<double, kStates> best = fit[0];
  for (int b = 1; b < beats; ++b) {
    const int in_ = b % beatsPerBar; const double price = in_ == 0 ? 0.25 : in_ * 2 == beatsPerBar ? 0.5 : 1.0;
    const int top = int(std::max_element(best.begin(), best.end()) - best.begin());
    std::array<double, kStates> now;
    for (int s = 0; s < kStates; ++s) { const bool stay = best[size_t(s)] >= best[size_t(top)] - price; came[size_t(b)][size_t(s)] = stay ? s : top; now[size_t(s)] = fit[size_t(b)][size_t(s)] + (stay ? best[size_t(s)] : best[size_t(top)] - price); }
    best = now;
  }
  std::vector<int> way(size_t(beats), 24);
  way[size_t(beats - 1)] = int(std::max_element(best.begin(), best.end()) - best.begin());
  for (int b = beats - 1; b > 0; --b) way[size_t(b - 1)] = came[size_t(b)][size_t(way[size_t(b)])];
  for (int b = 0; b < beats;) {
    int e = b; while (e < beats && way[size_t(e)] == way[size_t(b)]) ++e;
    ChordFound f; f.beat = b; f.beats = e - b;
    if (way[size_t(b)] < 24) {
      f.root = way[size_t(b)] % 12; const bool minor = way[size_t(b)] >= 12; f.kind = minor ? "m" : "";
      std::array<double, 12> v{}; double own = 1e-9, sure = 0;
      for (int q = b; q < e; ++q) { for (size_t i = 0; i < 12; ++i) v[i] += seen[size_t(q)][i]; double other = -9; for (int s = 0; s < 24; ++s) if (s != way[size_t(b)]) other = std::max(other, fit[size_t(q)][size_t(s)]); sure += fit[size_t(q)][size_t(way[size_t(b)])] - other; }
      const auto at = [&](int i) { return v[size_t((f.root + i) % 12)]; };
      own = (at(0) + at(minor ? 3 : 4) + at(7)) / 3;
      // A seventh that is nearly as clear as the chord itself belongs to it.
      if (at(10) > 0.62 * own && at(10) > at(11)) f.kind += "7"; else if (at(11) > 0.62 * own && !minor) f.kind += "maj7";
      f.sure = float(std::clamp(0.5 + 2 * sure / (e - b), 0.0, 1.0));
    }
    out.push_back(f); b = e;
  }
  return out;
}

}  // namespace million
