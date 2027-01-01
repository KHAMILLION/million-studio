// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/sounds.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>

#include "million/effects.h"
#include "million/wav.h"

namespace million {
const std::vector<std::string> kSounds = {"match", "clock", "alarm", "kick", "clap", "sub", "drop", "whoosh", "riser", "glass", "bell", "ding", "flute", "pluck", "wind", "field"};
namespace {
constexpr double kRate = 48000, kPi = 3.14159265358979323846;

struct Dice {
  uint32_t x;
  double next() { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return double(x) / 4294967296.0; }  // 0 to 1
  double both() { return next() * 2 - 1; }
};
// A filter that may move while it works. Low, band and high at once.
struct Move {
  double a = 0, b = 0, low = 0, band = 0, high = 0;
  void run(double x, double hz, double q) {
    const double g = std::tan(kPi * std::clamp(hz, 10.0, kRate * 0.45) / kRate), k = 1 / q, d = 1 / (1 + g * (g + k)), v3 = x - b, v1 = d * (a + g * v3), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b; low = v2; band = v1; high = x - k * v1 - v2;
  }
};
double hzOf(double midi) { return 440 * std::pow(2, (midi - 69) / 12); }
double soft(double x) { x = std::clamp(x, 0.0, 1.0); return x * x * (3 - 2 * x); }

struct Page {
  std::vector<float> s;  // stereo
  explicit Page(double seconds) : s(size_t(seconds * kRate) * 2, 0.0f) {}
  int64_t frames() const { return int64_t(s.size() / 2); }
  double seconds() const { return double(frames()) / kRate; }
  void add(int64_t i, double v, double pan = 0) { if (i < 0 || i >= frames()) return; s[size_t(2 * i)] += float(v * std::sqrt(0.5 - 0.5 * pan) * 1.41421356); s[size_t(2 * i + 1)] += float(v * std::sqrt(0.5 + 0.5 * pan) * 1.41421356); }
  void through(const char* type, std::initializer_list<std::pair<const char*, float>> with) { auto fx = makeEffect(type); fx->prepare(int(kRate)); for (auto& [n, v] : with) fx->set(n, v); for (int64_t i = 0; i < frames(); i += 512) fx->process(&s[size_t(2 * i)], int(std::min<int64_t>(512, frames() - i))); }
  void finish(double peak, double fadeIn = 0.0005, double fadeOut = 0.01) {
    float top = 1e-9f; for (float v : s) top = std::max(top, std::fabs(v));
    const int64_t a = int64_t(fadeIn * kRate), b = int64_t(fadeOut * kRate), n = frames();
    for (int64_t i = 0; i < n; ++i) { const double g = peak / top * std::min({1.0, a ? double(i) / double(a) : 1.0, b ? double(n - 1 - i) / double(b) : 1.0}); s[size_t(2 * i)] *= float(g); s[size_t(2 * i + 1)] *= float(g); }
  }
};

Page match() {
  // The head is dragged over the box, catches, flares and burns down.
  Page p(1.5); Dice d{77}; Move a, b, c; double grit = 0;
  for (int64_t i = 0; i < p.frames(); ++i) {
    const double t = double(i) / kRate, n = d.both(); if (d.next() < 420 / kRate) grit = 0.4 + d.next(); grit *= 0.9965;
    a.run(n, 3600 + 2500 * soft(t / 0.09), 1.6); const double scratch = a.band * (0.35 + grit) * soft(t / 0.025) * soft((0.13 - t) / 0.03);
    b.run(n, 900 + 2600 * std::exp(-(t - 0.1) * 9), 0.8); const double flare = t < 0.095 ? 0 : b.band * soft((t - 0.095) / 0.012) * (1.5 * std::exp(-(t - 0.1) * 11) + 0.22 * std::exp(-(t - 0.1) * 3.2));
    c.run(n * (d.next() < 60 / kRate ? 40 : 0), 2600, 3); p.add(i, 1.6 * scratch + 1.7 * flare + 0.5 * c.band * std::exp(-t * 2.4) * (t > 0.2), 0.08 * std::sin(t * 9));
  }
  p.through("million.reverb", {{"decaySec", 0.5f}, {"damping", 0.4f}, {"mix", 0.16f}}); p.finish(0.7); return p;
}
Page clock(double beat, int beats) {
  Page p(beat * beats); const int all = beats * 2;
  for (int k = 0; k < all; ++k) {
    const int64_t at = int64_t(double(k) * beat / 2 * kRate); const bool tick = k % 2 == 0; Dice d{uint32_t(400 + k)};
    for (int64_t i = 0; i < 4800; ++i) { const double t = double(i) / kRate; p.add(at + i, (tick ? 1 : 0.72) * (0.8 * d.both() * std::exp(-t * 2600) + std::sin(2 * kPi * (tick ? 2650 : 2080) * t) * std::exp(-t * 190) + 0.55 * std::sin(2 * kPi * (tick ? 4170 : 3390) * t) * std::exp(-t * 330) + 0.3 * std::sin(2 * kPi * (tick ? 610 : 480) * t) * std::exp(-t * 120)), tick ? -0.12 : 0.12); }
  }
  p.through("million.reverb", {{"decaySec", 0.4f}, {"damping", 0.5f}, {"mix", 0.12f}}); p.finish(0.6); return p;
}
Page alarm(double beat, int beats) {
  Page p(beat * beats); const int groups = std::max(1, beats / 2);
  for (int g = 0; g < groups; ++g) for (int k = 0; k < 4; ++k) {
    const int64_t at = int64_t((2 * g + k * 0.25) * beat * kRate), n = int64_t(0.14 * beat * kRate);
    for (int64_t i = 0; i < n; ++i) { const double t = double(i) / kRate, e = std::min({1.0, double(i) / 60, double(n - i) / 60}); double v = 0; for (int h = 1; h < 8; h += 2) v += std::sin(2 * kPi * 2048 * h * t) / h; p.add(at + i, e * v); }
  }
  p.finish(0.5); return p;
}
Page kick() {
  Page p(0.7); double ph = 0; Dice d{9};
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate; ph += (46 + 190 * std::exp(-t * 42)) / kRate; p.add(i, std::sin(2 * kPi * ph) * std::exp(-t * 5.2) + 0.35 * d.both() * std::exp(-t * 900)); }
  p.through("million.smash", {{"push", 0.35f}, {"fuzz", 0.15f}, {"tone", 0.35f}, {"mix", 0.6f}}); p.finish(0.8, 0.0002, 0.06); return p;
}
Page clap() {
  Page p(0.9); Move a[2]; Dice d{31};
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate; double e = 0; for (double at : {0.0, 0.011, 0.023}) if (t >= at) e = std::max(e, std::exp(-(t - at) * 190)); if (t >= 0.033) e = std::max(e, 0.95 * std::exp(-(t - 0.033) * 17)); for (int c = 0; c < 2; ++c) { a[c].run(d.both(), 1450 + 160 * c, 1.3); p.add(i, a[c].band * e, c ? 0.5 : -0.5); } }
  p.through("million.reverb", {{"decaySec", 0.7f}, {"damping", 0.3f}, {"mix", 0.22f}}); p.finish(0.7); return p;
}
// The note of the song in the octave of a sound, or exactly the one that was asked for.
double noteOf(int note, int octave) { return note >= 24 ? note : octave + note; }
double subNote(int note) { return note >= 24 ? note : note >= 4 ? 24 + note : 36 + note; }  // E1 to D#2
Page sub(double beat, int note) {
  Page p(beat * 2); const double hz = hzOf(subNote(note)); double ph = 0;
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate, left = p.seconds() - t; ph += hz * (1 + 0.6 * std::exp(-t * 60)) / kRate; p.add(i, std::tanh(1.7 * std::sin(2 * kPi * ph)) * soft(t / 0.006) * soft(left / 0.06)); }
  p.finish(0.75); return p;
}
Page drop(double beat) {
  Page p(std::clamp(beat * 4, 1.6, 4.0)); double ph = 0; const double all = p.seconds();
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate, x = t / all; ph += (30 + 150 * std::pow(1 - x, 2.6)) / kRate; p.add(i, std::tanh(2.2 * std::sin(2 * kPi * ph)) * soft(t / 0.004) * std::pow(1 - x, 0.8)); }
  p.through("million.smash", {{"push", 0.4f}, {"fuzz", 0.3f}, {"tone", 0.2f}, {"mix", 0.5f}}); p.finish(0.8, 0.0005, 0.1); return p;
}
Page whoosh(double beat, int beats) {
  // Comes closer over the bar and is past just before it ends.
  Page p(beat * beats); Dice d{5}; Move a[2], b[2];
  for (int64_t i = 0; i < p.frames(); ++i) {
    const double x = double(i) / double(p.frames()), e = x < 0.86 ? std::pow(x / 0.86, 3.2) : soft((1 - x) / 0.14), hz = 260 * std::pow(26, x < 0.86 ? x / 0.86 : 1 - 0.7 * (x - 0.86) / 0.14), pan = 1.6 * (soft(x * 0.6) - 0.5);
    for (int c = 0; c < 2; ++c) { const double n = d.both(); a[c].run(n, hz, 1.1); b[c].run(n, hz * 0.3, 0.9); p.s[size_t(2 * i + c)] = float((a[c].band + 0.6 * b[c].band) * e * (1 + (c ? pan : -pan) * 0.7)); }
  }
  p.through("million.reverb", {{"decaySec", 1.2f}, {"damping", 0.4f}, {"mix", 0.2f}}); p.finish(0.7, 0.01, 0.01); return p;
}
Page riser(double beat, int beats, int note) {
  Page p(beat * beats * 2); Dice d{6}; Move a[2], f[2]; double ph[6] = {};
  for (int64_t i = 0; i < p.frames(); ++i) {
    const double x = double(i) / double(p.frames()), up = std::pow(2, 2 * x * x); double saw[2] = {};
    for (int k = 0; k < 6; ++k) { ph[k] += hzOf(noteOf(note, 48)) * up * (1 + 0.006 * (k - 2.5)) / kRate; ph[k] -= std::floor(ph[k]); saw[k % 2] += ph[k] * 2 - 1; }
    for (int c = 0; c < 2; ++c) { a[c].run(d.both(), 400 * std::pow(22, x), 1.4); f[c].run(saw[c] / 3, 300 * std::pow(30, x), 0.9); p.s[size_t(2 * i + c)] = float((0.9 * a[c].band + 0.5 * f[c].low) * (0.05 + 0.95 * x * x) * (1 - 0.45 * x * (0.5 + 0.5 * std::cos(2 * kPi * double(i) / kRate / beat * (x < 0.5 ? 2 : x < 0.75 ? 4 : 8))))); }
  }
  p.through("million.reverb", {{"decaySec", 1.6f}, {"damping", 0.3f}, {"mix", 0.18f}}); p.finish(0.65, 0.05, 0.004); return p;
}
Page glass() {
  Page p(3.6); Dice d{1234}; Move n; double ph = 0;
  for (int64_t i = 0; i < int64_t(1.2 * kRate); ++i) { const double t = double(i) / kRate; ph += (38 + 120 * std::exp(-t * 30)) / kRate; n.run(d.both(), 5200, 0.7); p.add(i, 1.5 * std::sin(2 * kPi * ph) * std::exp(-t * 4.5) + 1.1 * n.high * std::exp(-t * 38)); }
  for (int k = 0; k < 90; ++k) {  // splinters, first many at once, then the last ones on the floor
    const double at = k < 40 ? 0.004 * d.next() : 0.05 + 1.1 * d.next() * d.next(), hz = 1900 * std::pow(5.2, d.next()), fall = 9 + 40 * d.next(), loud = (k < 40 ? 0.17 : 0.11) * (0.4 + d.next()), pan = d.both() * 0.9, bend = 1.4 + 0.5 * d.next();
    for (int64_t i = 0; i < int64_t(6 / fall * kRate); ++i) { const double t = double(i) / kRate; p.add(int64_t(at * kRate) + i, loud * std::exp(-t * fall) * (std::sin(2 * kPi * hz * t) + 0.5 * std::sin(2 * kPi * std::min(hz * bend, 19000.0) * t) * std::exp(-t * fall)), pan); }
  }
  p.through("million.reverb", {{"decaySec", 3.0f}, {"damping", 0.35f}, {"mix", 0.3f}}); p.finish(0.8, 0.0002, 0.4); return p;
}
Page bell(double beat, int note) {
  Page p(beat * 2 + 0.001); const double hz = hzOf(noteOf(note, 72)), part[7] = {0.5, 1, 1.19, 1.5, 2, 2.74, 4.07}, loud[7] = {0.5, 1, 0.55, 0.4, 0.6, 0.35, 0.2}, fall[7] = {1.1, 1.6, 2.1, 2.6, 3.3, 5, 8};
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate; for (int k = 0; k < 7; ++k) p.add(i, loud[k] * std::exp(-t * fall[k]) * std::sin(2 * kPi * hz * part[k] * t), (k % 3 - 1) * 0.4); }
  p.through("million.reverb", {{"decaySec", 2.4f}, {"damping", 0.3f}, {"mix", 0.35f}}); p.finish(0.6, 0.0005, 0.25);
  for (int64_t a = 0, b = p.frames() - 1; a < b; ++a, --b) for (int c = 0; c < 2; ++c) std::swap(p.s[size_t(2 * a + c)], p.s[size_t(2 * b + c)]);
  return p;
}
Page ding(int note) {
  Page p(2.4); const double a = hzOf(noteOf(note, 72));
  for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate; double v = 0; const auto tone = [&](double hz, double at, double g) { if (t < at) return; const double u = t - at, e = soft(u / 0.004) * std::exp(-u * 2.6); v += g * e * (std::sin(2 * kPi * hz * u) + 0.28 * std::sin(4 * kPi * hz * u) * std::exp(-u * 4) + 0.1 * std::sin(6 * kPi * hz * u) * std::exp(-u * 7)); }; tone(a, 0, 1); p.add(i, v); }
  p.through("million.reverb", {{"decaySec", 1.4f}, {"damping", 0.5f}, {"mix", 0.2f}}); p.finish(0.6, 0, 0.3); return p;
}
Page flute(int note) {
  Page p(1.1); const double hz = hzOf(noteOf(note, 72)); double ph = 0; Dice d{17}; Move a, b;
  for (int64_t i = 0; i < p.frames(); ++i) {
    const double t = double(i) / kRate, left = 0.95 - t, e = soft(t / 0.045) * soft(left / 0.12), vib = 0.005 * soft((t - 0.25) / 0.3) * std::sin(2 * kPi * 5.2 * t); ph += hz * (1 - 0.02 * std::exp(-t * 60) + vib) / kRate;
    const double n = d.both(); a.run(n, hz * 2, 3); b.run(n, 4200, 0.8); const double puff = std::exp(-t * 26), v = std::sin(2 * kPi * ph) + 0.32 * std::sin(4 * kPi * ph) * (0.7 + 0.3 * vib * 200) + 0.13 * std::sin(6 * kPi * ph) + 0.04 * std::sin(8 * kPi * ph);
    p.add(i, e * (0.8 * v + 0.22 * a.band * (1 + 2.5 * puff) + 0.05 * b.band * (1 + 6 * puff)));
  }
  p.through("million.reverb", {{"decaySec", 1.1f}, {"damping", 0.45f}, {"mix", 0.16f}}); p.finish(0.6, 0, 0.05); return p;
}
Page pluck(int note) {
  Page p(1.8); const double hz = hzOf(noteOf(note, 60)), full = kRate / hz; const int n = int(full - 0.5); const double part = full - 0.5 - n, ap = (1 - part) / (1 + part); std::vector<double> line(size_t(n), 0.0); Dice d{88}; double last = 0;
  for (double& v : line) { const double x = d.both(); v = 0.5 * (x + last); last = x; }
  double mean = 0; for (double v : line) mean += v / n; for (double& v : line) v -= mean;
  double z = 0, x1 = 0, y1 = 0; int at = 0;
  for (int64_t i = 0; i < p.frames(); ++i) { const double x = line[size_t(at)], low = 0.5 * (x + z); z = x; const double y = ap * low + x1 - ap * y1; x1 = low; y1 = y; line[size_t(at)] = y * 0.9965; at = (at + 1) % n; p.add(i, x); }
  p.through("million.reverb", {{"decaySec", 1.0f}, {"damping", 0.4f}, {"mix", 0.14f}}); p.finish(0.65, 0.0003, 0.2); return p;
}
/** Goes round without a seam: what lies past the end is folded over the beginning. */
Page round_(const Page& long_, double seconds) {
  Page p(seconds); const int64_t n = p.frames(), over = long_.frames() - n;
  for (int64_t i = 0; i < n; ++i) for (int c = 0; c < 2; ++c) { double v = long_.s[size_t(2 * i + c)]; if (i < over) { const double x = double(i) / double(over); v = v * std::sin(x * kPi / 2) + long_.s[size_t(2 * (n + i) + c)] * std::cos(x * kPi / 2); } p.s[size_t(2 * i + c)] = float(v); }
  return p;
}
Page wind(double seconds) {
  Page p(seconds + 2); Dice d{55}; Move a[2], b[2]; double way[3] = {};
  for (int64_t i = 0; i < p.frames(); ++i) {
    if (i % 32 == 0) for (double& w : way) w += 0.00035 * (d.both() * 6 - w);
    const double t = double(i) / kRate, gust = 0.55 + 0.45 * std::sin(2 * kPi * 0.13 * t + 3 * way[0]);
    for (int c = 0; c < 2; ++c) { const double n = d.both(); a[c].run(n, 420 + 260 * gust + 420 * way[1 + c], 2.2); b[c].run(n, 1500 + 900 * gust, 6); p.s[size_t(2 * i + c)] = float((a[c].band + 0.16 * b[c].band * gust) * (0.25 + gust * gust)); }
  }
  Page r = round_(p, seconds); r.finish(0.45, 0, 0); return r;
}
Page field(double seconds) {
  Page p(seconds + 2); Dice d{2024}; Move n[2];
  for (int k = 0; k < 7; ++k) {  // crickets
    const double hz = 3900 + 1500 * d.next(), pan = d.both(), loud = 0.05 + 0.16 * d.next() * d.next(), every = 0.55 + 0.6 * d.next(), rate = 28 + 14 * d.next(), from = d.next();
    for (int64_t i = 0; i < p.frames(); ++i) { const double t = double(i) / kRate + from, u = std::fmod(t, every) / every; if (u > 0.42) continue; const double pulse = std::max(0.0, std::sin(2 * kPi * rate * t)); p.add(i, loud * std::sin(2 * kPi * hz * t) * pulse * pulse * soft(u / 0.05) * soft((0.42 - u) / 0.06), pan); }
  }
  for (int k = 0; k < int(p.seconds() * 1.5); ++k) {  // frogs
    const double at = d.next() * p.seconds(), hz = 190 + 260 * d.next(), pan = d.both() * 0.8, loud = 0.12 + 0.3 * d.next() * d.next(), long_ = 0.12 + 0.22 * d.next(); double ph = 0;
    for (int64_t i = 0; i < int64_t(long_ * kRate); ++i) { const double t = double(i) / kRate, x = t / long_; ph += hz * (1 + 0.18 * std::sin(kPi * x)) / kRate; const double pulse = 0.5 - 0.5 * std::cos(2 * kPi * 46 * t); p.add(int64_t(at * kRate) + i, loud * soft(x / 0.1) * soft((1 - x) / 0.3) * pulse * (std::sin(2 * kPi * ph) + 0.7 * std::sin(6 * kPi * ph) + 0.4 * std::sin(10 * kPi * ph)), pan); }
  }
  for (int64_t i = 0; i < p.frames(); ++i) for (int c = 0; c < 2; ++c) { n[c].run(d.both(), 700, 0.6); p.s[size_t(2 * i + c)] += float(0.05 * n[c].band); }
  Page r = round_(p, seconds); r.through("million.reverb", {{"decaySec", 1.5f}, {"damping", 0.6f}, {"mix", 0.1f}}); r.finish(0.4, 0.003, 0.003); return r;
}
}  // namespace

Treated makeSound(const std::string& name, const std::string& target, double bpm, int beatsPerBar, int note) {
  Treated out;
  const double beat = 60 / std::clamp(bpm, 20.0, 300.0); const int beats = std::clamp(beatsPerBar, 1, 16), n = note >= 24 ? std::min(note, 108) : ((note % 12) + 12) % 12;
  Page p(0);
  if (name == "match") p = match(); else if (name == "clock") p = clock(beat, beats); else if (name == "alarm") p = alarm(beat, beats); else if (name == "kick") p = kick(); else if (name == "clap") p = clap();
  else if (name == "sub") p = sub(beat, n); else if (name == "drop") p = drop(beat); else if (name == "whoosh") p = whoosh(beat, beats); else if (name == "riser") p = riser(beat, beats, n); else if (name == "glass") p = glass();
  else if (name == "bell") p = bell(beat, n); else if (name == "ding") p = ding(n); else if (name == "flute") p = flute(n); else if (name == "pluck") p = pluck(n); else if (name == "wind") p = wind(beat * beats * 4); else if (name == "field") p = field(beat * beats * 4);
  else { out.error = "There is no sound with this name"; return out; }
  WavWriter w;
  if (!w.open(target, int(kRate), 2, 24) || !w.write(p.s.data(), p.frames()) || !w.close()) { std::remove(target.c_str()); out.error = "Could not write the sound"; return out; }
  out.ok = true; out.frames = p.frames(); return out;
}

bool parseHits(const std::string& text, std::vector<Hit>& out) {
  out.clear();
  for (size_t at = 0; at < text.size();) {
    const size_t end = text.find(';', at); if (end == std::string::npos) return false;
    double v[8] = {0, 0, 0, 0, 48, 0, 0, 0}; const int got = std::sscanf(text.substr(at, end - at).c_str(), "%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf", v, v + 1, v + 2, v + 3, v + 4, v + 5, v + 6, v + 7);
    if ((got != 4 && got != 6 && got != 8) || v[0] < 0 || v[1] < 1 || v[4] < 0 || v[5] < 0 || v[7] < 0) return false;
    out.push_back({int64_t(v[0]), int64_t(v[1]), std::clamp(v[2], -24.0, 24.0), float(v[3]), std::min<int64_t>(int64_t(v[4]), kRate * 10), std::min<int64_t>(int64_t(v[5]), kRate * 10), std::clamp(v[6], -24.0, 24.0), std::min<int64_t>(int64_t(v[7]), kRate * 4)}); at = end + 1;
  }
  return !out.empty();
}

Treated playPhrase(const Phrase& p, const std::string& target, const std::function<bool(float)>& progress) {
  Treated out;
  if (p.frames < 1 || p.frames > int64_t(kRate) * 300 || p.length < 480 || p.hits.empty()) { out.error = "There is nothing to play"; return out; }
  std::map<double, std::vector<const Hit*>> notes; int64_t longest = 0;
  for (const Hit& h : p.hits) { notes[h.semitones].push_back(&h); longest = std::max(longest, int64_t(double(h.length + h.out) * (h.slide > 0 ? 1.3 : 1.0))); }
  const int64_t take = std::min(p.length, longest + 4800);
  std::vector<float> mix(size_t(p.frames) * 2, 0.0f), one; const std::string temp = target + ".note"; size_t done = 0;
  // Every note is made once, however often it is played.
  for (const auto& [semis, hits] : notes) {
    Treatment t; t.semitones = semis; t.voice = p.voice;
    const Treated r = treat(p.source, temp, p.from, take, t, [&](float f) { return !progress || progress((float(done) + f) / float(notes.size())); });
    WavReader in; std::string error;
    if (!r.ok || !in.open(temp, error)) { std::remove(temp.c_str()); out.error = r.ok ? error : r.error; return out; }
    const int ch = in.channels(); const int64_t n = in.frames(); one.assign(size_t(n * ch), 0.0f); in.read(0, one.data(), n);
    for (const Hit* h : hits) {
      // A note is held for its length and then rings on for as long as it goes out.
      const int64_t whole = std::min({h->length + h->out, n, p.frames - h->at}), held = h->out > 0 ? std::min(h->length, whole) : whole - std::min<int64_t>(whole / 2, 480), in_ = std::min<int64_t>(h->in, std::max<int64_t>(1, held)), out_ = std::max<int64_t>(1, whole - held);
      const int64_t soft = std::min<int64_t>(whole / 2, 48);  // where the sound itself ends, never with a click
      double spot = 0;
      for (int64_t i = 0; i < whole; ++i) {
        const int64_t a = int64_t(spot); if (a + 1 >= n) break;
        const float f = float(spot - double(a)), up = in_ > 0 ? std::min(1.0f, float(i) / float(in_)) : 1.0f, down = i < held ? 1.0f : 1.0f - float(i - held) / float(out_);
        const float g = h->gain * up * down * down * std::min(1.0f, float(whole - i) / float(std::max<int64_t>(1, soft)));
        for (int c = 0; c < 2; ++c) { const float* x = &one[size_t(a * ch + std::min(c, ch - 1))]; mix[size_t(2 * (h->at + i) + c)] += g * (x[0] + (x[ch] - x[0]) * f); }
        // The glide slows down towards the note, as on a string.
        spot += h->glide > 0 && i < h->glide ? std::pow(2.0, h->slide * std::pow(1.0 - double(i) / double(h->glide), 1.6) / 12) : 1.0;
      }
    }
    ++done;
  }
  std::remove(temp.c_str());
  float top = 0; for (float v : mix) top = std::max(top, std::fabs(v));
  if (top > 0.98f) for (float& v : mix) v *= 0.98f / top;  // a chord may be louder than one note
  WavWriter w;
  if (!w.open(target, int(kRate), 2, 24) || !w.write(mix.data(), p.frames) || !w.close()) { std::remove(target.c_str()); out.error = "Could not write the sound"; return out; }
  out.ok = true; out.frames = p.frames; if (progress) progress(1); return out;
}
}  // namespace million
