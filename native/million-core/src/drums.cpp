// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include <algorithm>
#include <cmath>
#include <functional>
#include <map>

#include "million/instrument.h"

// Our own drums. Every one is worked out from waves and noise, so nothing of
// anybody else's is in here. They are made once, when a kit is opened.

namespace million {
namespace {
constexpr double kRate = 48000, kTwoPi = 6.283185307179586;
using Sound = std::vector<float>;
struct Noise { uint32_t s; explicit Noise(uint32_t seed) : s(seed) {} double operator()() { s = s * 1664525u + 1013904223u; return double(s) / 2147483648.0 - 1; } };
/** Two poles: what it lets through is chosen with `mode`, 0 low, 1 band, 2 high. */
struct Filter { double a = 0, b = 0; double run(double x, double hz, double q, int mode) { const double g = std::tan(3.14159265358979 * std::min(hz, 20000.0) / kRate), k = 1 / q, d = 1 / (1 + g * (g + k)), v1 = d * (a + g * (x - b)), v2 = b + g * v1; a = 2 * v1 - a; b = 2 * v2 - b; return mode == 0 ? v2 : mode == 1 ? v1 * k : x - k * v1 - v2; } };
Sound make(double seconds, const std::function<double(double)>& f) { Sound x(size_t(seconds * kRate)); const size_t end = std::min<size_t>(x.size(), 480); for (size_t i = 0; i < x.size(); ++i) x[i] = float(f(double(i) / kRate)); for (size_t i = 0; i < end; ++i) x[x.size() - 1 - i] *= float(i) / float(end); return x; }
Sound level(Sound x, float top) { float m = 1e-6f; for (float v : x) m = std::max(m, std::fabs(v)); for (float& v : x) v *= top / m; return x; }
double soft(double x) { return std::tanh(x); }

/** A skin: a tone that falls from `from` to `to`, with a click on top. */
Sound kick(double from, double to, double fall, double ring, double click, double drive, double seconds) {
  double phase = 0; Noise n(3); Filter f;
  return level(make(seconds, [&](double t) { const double hz = to + (from - to) * std::exp(-t * fall); phase += kTwoPi * hz / kRate; return soft(drive * (std::sin(phase) * std::exp(-t * ring) + click * f.run(n(), 3200, 0.8, 1) * std::exp(-t * 260))); }), 0.95f);
}
Sound snare(double hz, double tone, double ring, double bright, double hiss, double seconds, uint32_t seed) {
  Noise n(seed); Filter low, high; double a = 0, b = 0;
  return level(make(seconds, [&](double t) { const double bend = 1 + 0.35 * std::exp(-t * 60); a += kTwoPi * hz * bend / kRate; b += kTwoPi * hz * 1.58 * bend / kRate; const double body = (std::sin(a) + 0.5 * std::sin(b)) * std::exp(-t * ring) * tone, wires = high.run(low.run(n(), bright, 0.7, 0), 700, 0.7, 2) * std::exp(-t * hiss) * (1 - 0.5 * std::exp(-t * 400)); return soft(1.5 * (body + wires)); }), 0.9f);
}
Sound clap(double spread, double ring, double hz, double seconds, uint32_t seed) {
  Noise n(seed); Filter f, g;
  return level(make(seconds, [&](double t) { double e = 0; for (int k = 0; k < 4; ++k) { const double at = t - k * spread; if (at >= 0) e += std::exp(-at * (k == 3 ? ring : 320)) * (k == 3 ? 0.9 : 0.75); } return soft(1.6 * g.run(f.run(n(), hz, 1.1, 1), 500, 0.7, 2) * e); }), 0.9f);
}
/** Six square tones that do not fit each other, and the noise around them: metal. */
Sound metal(double base, double ring, double highpass, double share, double seconds, uint32_t seed, double attack = 0) {
  static const double ratio[] = {2, 3, 4.16, 5.43, 6.79, 8.21}; Noise n(seed); Filter f, g; double phase[6] = {};
  return level(make(seconds, [&](double t) { double m = 0; for (int i = 0; i < 6; ++i) { phase[i] += base * ratio[i] / kRate; phase[i] -= std::floor(phase[i]); m += phase[i] < 0.5 ? 1 : -1; } const double x = f.run(g.run(m / 6 * (1 - share) + n() * share, highpass, 0.8, 2), highpass * 1.15, 0.8, 2), in = attack > 0 ? std::min(1.0, t / attack) : 1; return x * std::exp(-t * ring) * in; }), 0.7f);
}
/** Wood, skin and bells: a few tones that die away, each at its own speed. */
Sound modes(std::vector<std::array<double, 3>> tones, double knock, double knockHz, double seconds, uint32_t seed, double bend = 0, double bendFall = 30) {
  Noise n(seed); Filter f; std::vector<double> phase(tones.size(), 0);
  return level(make(seconds, [&](double t) { double x = knock * f.run(n(), knockHz, 1, 1) * std::exp(-t * 180); const double b = 1 + bend * std::exp(-t * bendFall); for (size_t i = 0; i < tones.size(); ++i) { phase[i] += kTwoPi * tones[i][0] * b / kRate; x += std::sin(phase[i]) * tones[i][1] * std::exp(-t * tones[i][2]); } return soft(x * 1.2); }), 0.85f);
}
/** Beads: many small knocks that swell and fade. */
Sound beads(double hz, double rise, double fall, double grain, double seconds, uint32_t seed) {
  Noise n(seed); Filter f; double e = 0;
  return level(make(seconds, [&](double t) { if (n() > 1 - grain) e = 1; e *= 0.994; const double shape = t < rise ? t / rise : std::exp(-(t - rise) * fall); return f.run(n() * (0.35 + 0.65 * e), hz, 1.3, 1) * shape; }), 0.6f);
}
const std::map<std::string, std::function<Sound()>>& all() {
  static const std::map<std::string, std::function<Sound()>> list = {
    {"kick", [] { return kick(190, 52, 38, 9, 0.35, 1.5, 0.45); }}, {"kick-deep", [] { return kick(130, 43, 24, 3.2, 0.12, 1.6, 1.3); }}, {"kick-hard", [] { return kick(320, 56, 55, 13, 0.7, 3.2, 0.35); }}, {"kick-soft", [] { return kick(120, 58, 30, 12, 0.08, 1, 0.4); }}, {"kick-house", [] { return kick(260, 49, 46, 7.5, 0.5, 2, 0.5); }},
    {"808", [] { return kick(160, 46, 40, 1.5, 0.15, 2.4, 2.4); }},
    {"snare", [] { return snare(185, 0.8, 24, 9000, 19, 0.35, 5); }}, {"snare-fat", [] { return snare(150, 1.1, 17, 6500, 13, 0.45, 9); }}, {"snare-tight", [] { return snare(240, 0.7, 42, 11000, 38, 0.2, 13); }}, {"snare-trap", [] { return snare(210, 0.45, 30, 14000, 15, 0.4, 17); }}, {"brush", [] { return beads(4200, 0.02, 14, 0.3, 0.35, 21); }},
    {"clap", [] { return clap(0.011, 20, 1500, 0.4, 25); }}, {"clap-tight", [] { return clap(0.007, 42, 1900, 0.22, 29); }}, {"snap", [] { return modes({{{2350, 0.5, 90}}, {{3400, 0.3, 120}}}, 1.3, 2600, 0.18, 33); }},
    {"hat", [] { return metal(540, 62, 7800, 0.5, 0.12, 37); }}, {"hat-tight", [] { return metal(610, 120, 9000, 0.4, 0.07, 41); }}, {"hat-open", [] { return metal(540, 8.5, 7200, 0.5, 0.6, 45); }}, {"hat-pedal", [] { return metal(480, 40, 6000, 0.65, 0.16, 49, 0.006); }}, {"ride", [] { return metal(430, 3.4, 5200, 0.25, 1.4, 53); }}, {"crash", [] { return metal(390, 2.1, 4200, 0.72, 2.2, 57); }},
    {"shaker", [] { return beads(7800, 0.03, 32, 0.12, 0.16, 61); }}, {"shekere", [] { return beads(5200, 0.045, 17, 0.05, 0.34, 65); }}, {"tambourine", [] { return metal(880, 17, 6800, 0.3, 0.3, 69); }},
    {"rim", [] { return modes({{{1680, 1, 75}}, {{480, 0.6, 60}}}, 0.7, 2500, 0.14, 73); }}, {"wood", [] { return modes({{{820, 1, 42}}, {{2240, 0.35, 70}}}, 0.3, 1800, 0.2, 77); }}, {"clave", [] { return modes({{{2500, 1, 38}}}, 0.15, 3000, 0.18, 81); }},
    {"cowbell", [] { return modes({{{560, 1, 9}}, {{845, 0.9, 11}}, {{1690, 0.25, 20}}}, 0.25, 1500, 0.4, 85); }}, {"agogo-high", [] { return modes({{{1180, 1, 8}}, {{1775, 0.45, 12}}, {{3100, 0.25, 20}}}, 0.2, 3000, 0.5, 89); }}, {"agogo-low", [] { return modes({{{790, 1, 7}}, {{1190, 0.45, 11}}, {{2080, 0.25, 18}}}, 0.2, 2200, 0.55, 93); }},
    {"conga-high", [] { return modes({{{330, 1, 13}}, {{520, 0.35, 24}}, {{980, 0.12, 40}}}, 0.55, 1400, 0.4, 97, 0.1); }}, {"conga-low", [] { return modes({{{205, 1, 9}}, {{325, 0.35, 18}}, {{610, 0.12, 30}}}, 0.45, 900, 0.5, 101, 0.1); }}, {"conga-slap", [] { return modes({{{390, 0.5, 45}}, {{1500, 0.3, 60}}}, 1.3, 2400, 0.16, 105); }},
    {"tom-high", [] { return modes({{{190, 1, 8}}, {{290, 0.3, 16}}}, 0.4, 1200, 0.5, 109, 0.5, 26); }}, {"tom-low", [] { return modes({{{95, 1, 6}}, {{148, 0.3, 12}}}, 0.35, 700, 0.7, 113, 0.5, 22); }},
    {"log", [] { return modes({{{98, 1, 5.5}}, {{196, 0.55, 9}}, {{392, 0.22, 22}}, {{588, 0.1, 34}}}, 0.25, 900, 0.8, 117, 0.9, 46); }},
    // Squeezed while it rings: the tone climbs and falls again.
    {"talking", [] { double phase = 0; Noise n(121); Filter f; return level(make(0.55, [&](double t) { const double hz = 165 + 95 * std::sin(std::min(1.0, t / 0.34) * 3.14159) * std::min(1.0, t / 0.05); phase += kTwoPi * hz / kRate; return soft(1.3 * (std::sin(phase) + 0.28 * std::sin(phase * 1.59)) * std::exp(-t * 7.5) + 0.5 * f.run(n(), 1200, 1, 1) * std::exp(-t * 150)); }), 0.85f); }},
    {"bata", [] { return modes({{{262, 1, 19}}, {{405, 0.5, 26}}, {{690, 0.2, 45}}}, 0.9, 1700, 0.3, 125, 0.25, 50); }}, {"udu", [] { return modes({{{112, 1, 8}}, {{236, 0.3, 30}}}, 0.15, 500, 0.5, 129, -0.35, 14); }},
    {"blip", [] { return modes({{{1046, 1, 30}}, {{2093, 0.25, 50}}}, 0, 1000, 0.2, 133, 0.6, 90); }}, {"zap", [] { double phase = 0; return level(make(0.25, [&](double t) { phase += kTwoPi * (180 + 2600 * std::exp(-t * 42)) / kRate; return std::sin(phase) * std::exp(-t * 15); }), 0.7f); }}, {"vinyl", [] { return beads(2600, 0.004, 9, 0.004, 0.5, 137); }},
  };
  return list;
}
}  // namespace

std::vector<float> drumSound(const std::string& name) { const auto i = all().find(name); return i == all().end() ? std::vector<float>{} : i->second(); }

}  // namespace million
