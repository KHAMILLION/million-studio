// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/instrument.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "million/wav.h"

namespace million {
namespace {
constexpr float kRate = 48000, kPi = 3.14159265358979f;
inline float noteHz(float note) { return 440.0f * std::exp2((note - 69) / 12); }
inline float gainOf(float db) { return db <= -59.5f ? 0.0f : std::pow(10.0f, db / 20); }
/** How much of the way is gone in one sample, for a time in ms. */
inline float pace(float ms) { return 1 - std::exp(-1 / (std::max(0.05f, ms) * 0.001f * kRate)); }
struct Noise { uint32_t s = 22222; float next() noexcept { s = s * 1664525u + 1013904223u; return float(int32_t(s)) / 2147483648.0f; } };

/** Comes up in a straight line, falls to where it is held, and dies away. */
struct Env {
  enum Stage { Off, Attack, Decay, Release } stage = Off;
  float v = 0, up = 0.01f, down = 0.001f, hold = 1, out = 0.001f;
  void set(float a, float d, float s, float r) noexcept { up = 1 / (std::max(0.3f, a) * 0.001f * kRate); down = pace(d / 3); hold = std::clamp(s, 0.0f, 1.0f); out = pace(std::max(2.0f, r) / 4); }
  void on() noexcept { stage = Attack; }
  void off() noexcept { if (stage != Off) stage = Release; }
  float next() noexcept {
    if (stage == Attack) { v += up; if (v >= 1) { v = 1; stage = Decay; } }
    else if (stage == Decay) v += down * (hold - v);
    else if (stage == Release) { v -= out * v; if (v < 2e-4f) { v = 0; stage = Off; } }
    return v;
  }
};
/** A filter that may be moved as fast as one likes. */
struct Svf {
  float a[2] = {}, b[2] = {};
  float g = 0.1f, k = 1, d = 1;
  void tune(float hz, float res) noexcept { g = std::tan(kPi * std::clamp(hz, 20.0f, 19000.0f) / kRate); k = 2 - 1.96f * std::clamp(res, 0.0f, 1.0f); d = 1 / (1 + g * (g + k)); }
  float run(float x, int c, int mode) noexcept { const float v1 = d * (a[c] + g * (x - b[c])), v2 = b[c] + g * v1; a[c] = 2 * v1 - a[c]; b[c] = 2 * v2 - b[c]; return mode == 0 ? v2 : mode == 1 ? v1 : x - k * v1 - v2; }
  void clear() noexcept { a[0] = a[1] = b[0] = b[1] = 0; }
};
inline float blep(float t, float dt) noexcept { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }
/** A sine that is good enough to hear no difference, for a phase from 0 to 1. */
inline float sine(float p) noexcept { p -= std::floor(p); const float x = p * 2 - 1, y = 4 * x * (1 - std::fabs(x)); return -(0.225f * (y * std::fabs(y) - y) + y); }
inline float wave(int kind, float p, float dt, float width, Noise& n) noexcept {
  switch (kind) {
    case 1: return 4 * std::fabs(p - 0.5f) - 1;
    case 2: return 2 * p - 1 - blep(p, dt);
    case 3: { float q = p + 1 - width; q -= std::floor(q); return (p < width ? 1.0f : -1.0f) + blep(p, dt) - blep(q, dt) - (2 * width - 1); }
    case 4: return n.next();
    default: return sine(p);
  }
}
}  // namespace

struct Voices {
  virtual ~Voices() = default;
  virtual void on(int note, float velocity) noexcept = 0;
  virtual void off(int note) noexcept = 0;
  virtual void quiet() noexcept = 0;
  virtual void render(float* out, int n) noexcept = 0;  // adds
  virtual bool silent() const noexcept = 0;
};

namespace {
// ---- Milli Synth, and Milli Bass, which is the same with one voice and other knobs in front ----
class Synth final : public Voices {
 public:
  explicit Synth(const Patch& p) {
    const auto k = [&](const char* key, float rest) { return p.at(key, rest); };
    waveA = int(k("waveA", 2)); waveB = int(k("waveB", 2)); tuneA = k("tuneA", 0); tuneB = k("tuneB", 0); levelA = k("levelA", 1); levelB = k("levelB", 0); width = std::clamp(k("pulse", 0.5f), 0.05f, 0.95f); sub = k("sub", 0); noise = k("noise", 0); fm = k("fm", 0);
    many = std::clamp(int(k("many", 1)), 1, 7); spread = k("spread", 12); wide = k("wide", 0.6f);
    mode = std::clamp(int(k("filter", 0)), 0, 2); steep = k("steep", 1) > 0.5f; cut = std::clamp(k("cut", 6000), 30.0f, 19000.0f); res = k("res", 0.1f); follow = k("follow", 0.3f); cutEnv = k("cutEnv", 0); drive = std::max(0.0f, k("drive", 0));
    a = k("attack", 5); d = k("decay", 300); s = k("sustain", 0.7f); r = k("release", 120); fa = k("fAttack", 3); fd = k("fDecay", 300); fs = k("fSustain", 0.2f); fr = k("fRelease", 200);
    drop = k("drop", 0); dropMs = k("dropMs", 60); lfoHz = k("lfo", 5); lfoPitch = k("lfoPitch", 0); lfoCut = k("lfoCut", 0); lfoLevel = k("lfoLevel", 0); lfoIn = k("lfoIn", 200);
    glide = k("glide", 0); mono = k("mono", 0) > 0.5f; touch = k("touch", 0.5f); level = gainOf(k("level", 0)) * 0.32f;
    int i = 0; for (auto& v : voices) { v.noise.s = uint32_t(9871 * ++i); v.amp.set(a, d, s, r); v.cutter.set(fa, fd, fs, fr); }
  }
  void on(int note, float velocity) noexcept override {
    Voice* v = nullptr; bool tied = false;
    if (mono) { v = &voices[0]; tied = pressed > 0 && v->amp.stage != Env::Off; for (int i = 0; i < pressed; ++i) if (keys[size_t(i)] == note) { for (int j = i; j + 1 < pressed; ++j) keys[size_t(j)] = keys[size_t(j + 1)]; --pressed; break; } if (pressed < int(keys.size())) keys[size_t(pressed++)] = note; }
    else {
      for (auto& x : voices) if (x.amp.stage == Env::Off) { v = &x; break; }
      if (!v) for (auto& x : voices) if (!v || (x.amp.stage == Env::Release) > (v->amp.stage == Env::Release) || ((x.amp.stage == Env::Release) == (v->amp.stage == Env::Release) && x.age < v->age)) v = &x;
    }
    const bool fresh = v->amp.stage == Env::Off;
    v->note = note; v->target = float(note); if (fresh || (glide < 1)) v->pitch = glide >= 1 && last > 0 ? float(last) : float(note);
    if (!tied) {
      v->velocity = 1 - touch + touch * std::clamp(velocity, 0.0f, 1.0f); v->amp.on(); v->cutter.on(); v->fall = drop; v->since = 0; v->age = ++clock;
      if (fresh) { v->cutter.v = 0; v->one.clear(); v->two.clear(); v->lfo = 0; for (int u = 0; u < 7; ++u) { v->pa[u] = many > 1 ? float((u * 37 + 11) % 97) / 97 : 0; v->pb[u] = many > 1 ? float((u * 53 + 29) % 89) / 89 : 0; } v->ps = 0; }
    }
    last = note;
  }
  void off(int note) noexcept override {
    if (mono) {
      for (int i = 0; i < pressed; ++i) if (keys[size_t(i)] == note) { for (int j = i; j + 1 < pressed; ++j) keys[size_t(j)] = keys[size_t(j + 1)]; --pressed; break; }
      if (pressed) { voices[0].note = keys[size_t(pressed - 1)]; voices[0].target = float(voices[0].note); if (glide < 1) voices[0].pitch = voices[0].target; } else if (voices[0].amp.stage != Env::Off) { voices[0].amp.off(); voices[0].cutter.off(); }
      return;
    }
    for (auto& v : voices) if (v.note == note && v.amp.stage != Env::Off && v.amp.stage != Env::Release) { v.amp.off(); v.cutter.off(); }
  }
  void quiet() noexcept override { pressed = 0; for (auto& v : voices) { v.amp.off(); v.cutter.off(); } }
  bool silent() const noexcept override { for (auto& v : voices) if (v.amp.stage != Env::Off) return false; return true; }
  void render(float* out, int n) noexcept override { for (auto& v : voices) if (v.amp.stage != Env::Off) one(v, out, n); }

 private:
  struct Voice { int note = 0; float pitch = 60, target = 60, velocity = 1, fall = 0, lfo = 0, since = 0, ps = 0, pa[7] = {}, pb[7] = {}; int64_t age = 0; Env amp, cutter; Svf one, two; Noise noise; };
  void one(Voice& v, float* out, int n) noexcept {
    const float slide = glide >= 1 ? pace(glide / 3) : 1, falls = pace(dropMs / 3), loud = level / std::sqrt(float(many)) * v.velocity; float left[16], right[16];
    for (int at = 0; at < n; at += 16) {
      const int m = std::min(16, n - at);
      v.lfo += lfoHz * float(m) / kRate; v.lfo -= std::floor(v.lfo); v.since += float(m) / kRate * 1000;
      const float in = lfoIn > 1 ? std::min(1.0f, v.since / lfoIn) : 1, swing = sine(v.lfo) * in, note = v.pitch + v.fall + swing * lfoPitch;
      for (int i = 0; i < m; ++i) { v.pitch += slide * (v.target - v.pitch); v.fall -= falls * v.fall; }
      const float base = noteHz(note), tone = cut * std::exp2(cutEnv * v.cutter.v + follow * (v.pitch - 60) / 12 + lfoCut * swing);
      v.one.tune(tone, res); if (steep) v.two.tune(tone, res * 0.5f);
      float da[7], db[7], gl[7], gr[7];
      for (int u = 0; u < many; ++u) { const float x = many > 1 ? 2 * float(u) / float(many - 1) - 1 : 0, off = std::exp2(x * spread / 1200), side = x * wide * (u % 2 ? 1 : -1); da[u] = std::min(0.45f, base * std::exp2(tuneA / 12) * off / kRate); db[u] = std::min(0.45f, base * std::exp2(tuneB / 12) * (2 - off) / kRate); gl[u] = std::min(1.0f, 1 - side); gr[u] = std::min(1.0f, 1 + side); }
      const float ds = base * 0.5f / kRate, tremble = 1 - lfoLevel * (0.5f - 0.5f * swing);
      for (int i = 0; i < m; ++i) {
        float l = 0, rr = 0;
        for (int u = 0; u < many; ++u) {
          v.pb[u] += db[u]; v.pb[u] -= std::floor(v.pb[u]);
          const float b = levelB > 0 || fm > 0 ? wave(waveB, v.pb[u], db[u], width, v.noise) : 0;
          v.pa[u] += da[u]; v.pa[u] -= std::floor(v.pa[u]);
          float p = v.pa[u]; if (fm > 0) { p += b * fm; p -= std::floor(p); }
          const float x = (levelA > 0 ? levelA * wave(waveA, p, da[u], width, v.noise) : 0) + levelB * b;
          l += x * gl[u]; rr += x * gr[u];
        }
        if (sub > 0) { v.ps += ds; v.ps -= std::floor(v.ps); const float x = sub * sine(v.ps) * std::sqrt(float(many)); l += x; rr += x; }
        if (noise > 0) { const float x = noise * v.noise.next() * std::sqrt(float(many)); l += x; rr += x; }
        left[i] = l; right[i] = rr;
      }
      for (int i = 0; i < m; ++i) {
        float l = left[i], rr = right[i]; const float c = v.cutter.next(), e = v.amp.next(); (void)c;
        if (drive > 0) { const float k = 1 + drive * 7, w = 1 / std::tanh(k * 0.7f); l = std::tanh(l * k * 0.7f) * w; rr = std::tanh(rr * k * 0.7f) * w; }
        l = v.one.run(l, 0, mode); rr = v.one.run(rr, 1, mode);
        if (steep) { l = v.two.run(l, 0, mode); rr = v.two.run(rr, 1, mode); }
        out[2 * (at + i)] += l * e * loud * tremble; out[2 * (at + i) + 1] += rr * e * loud * tremble;
      }
    }
  }
  int waveA, waveB, many, mode; float tuneA, tuneB, levelA, levelB, width, sub, noise, fm, spread, wide, cut, res, follow, cutEnv, drive, a, d, s, r, fa, fd, fs, fr, drop, dropMs, lfoHz, lfoPitch, lfoCut, lfoLevel, lfoIn, glide, touch, level; bool steep, mono;
  std::array<Voice, 14> voices; std::array<int, 16> keys{}; int pressed = 0, last = 0; int64_t clock = 0;
};

// ---- Milli Keys ----
class Keys final : public Voices {
 public:
  explicit Keys(const Patch& p) {
    const auto k = [&](const char* key, float rest) { return p.at(key, rest); };
    model = std::clamp(int(k("model", 0)), 0, 7); bright = std::clamp(k("bright", 0.5f), 0.0f, 1.0f); length = std::clamp(k("length", 0.5f), 0.0f, 1.0f); attack = k("attack", 1); release = k("release", 180); wide = k("wide", 0.5f); shake = k("shake", 0); shakeHz = k("shakeHz", 5); knock = k("knock", 0.4f); touch = k("touch", 0.7f); level = gainOf(k("level", 0)) * 0.3f; drive = k("drive", 0);
    int i = 0; for (auto& v : voices) { v.noise.s = uint32_t(7919 * ++i); }
  }
  void on(int note, float velocity) noexcept override {
    Voice* v = nullptr;
    for (auto& x : voices) if (x.on && x.note == note && x.held) { x.held = false; x.damp = pace(12); }  // the same key again: the old sound makes room
    for (auto& x : voices) if (!x.on) { v = &x; break; }
    if (!v) for (auto& x : voices) if (!v || x.held < v->held || (x.held == v->held && x.age < v->age)) v = &x;
    start(*v, note, std::clamp(velocity, 0.02f, 1.0f));
  }
  void off(int note) noexcept override { for (auto& v : voices) if (v.on && v.held && v.note == note) { v.held = false; v.damp = pace(std::max(8.0f, release) / 4); } }
  void quiet() noexcept override { for (auto& v : voices) if (v.on && v.held) { v.held = false; v.damp = pace(std::max(8.0f, release) / 4); } }
  bool silent() const noexcept override { for (auto& v : voices) if (v.on) return false; return true; }
  void render(float* out, int n) noexcept override {
    bool any = false; for (auto& v : voices) any |= v.on;
    if (!any) return;
    for (int at = 0; at < n; at += 32) {
      const int m = std::min(32, n - at); float mix[64] = {};
      for (auto& v : voices) if (v.on) one(v, mix, m);
      for (int i = 0; i < m; ++i) {
        turn += shakeHz / kRate; turn -= std::floor(turn); const float s = shake * sine(turn);
        float l = mix[2 * i], r = mix[2 * i + 1];
        if (drive > 0) { const float k = 1 + drive * 5; l = std::tanh(l * k) / std::tanh(k) ; r = std::tanh(r * k) / std::tanh(k); }
        out[2 * (at + i)] += l * (1 - 0.7f * std::max(0.0f, s)) * level; out[2 * (at + i) + 1] += r * (1 - 0.7f * std::max(0.0f, -s)) * level;
      }
    }
  }

 private:
  static constexpr int kMost = 32;
  struct Voice { bool on = false, held = false; int note = 60, count = 0; int64_t age = 0; float gate = 1, damp = 0, in = 1, up = 1, hit = 0, hitFall = 0, hz = 440, pc = 0, pm = 0, index = 0, indexFall = 0, body = 0, bodyFall = 0; alignas(16) float re[kMost], im[kMost], c[kMost], s[kMost], l[kMost], r[kMost]; Svf knock; Noise noise; };
  void tone(Voice& v, float hz, float amp, float seconds, float pan, float phase = 0) noexcept {
    if (v.count >= kMost || hz > 17000 || amp < 1e-5f) return;
    const int i = v.count++; const float w = 2 * kPi * hz / kRate, fade = seconds > 0 ? std::exp(-6.9f / (seconds * kRate)) : 1;
    v.re[i] = std::cos(phase); v.im[i] = std::sin(phase); v.c[i] = std::cos(w) * fade; v.s[i] = std::sin(w) * fade; v.l[i] = amp * std::min(1.0f, 1 - pan); v.r[i] = amp * std::min(1.0f, 1 + pan);
  }
  void start(Voice& v, int note, float velocity) noexcept {
    v.on = v.held = true; v.note = note; v.age = ++clock; v.count = 0; v.gate = 1; v.damp = 0; v.hz = noteHz(float(note)); v.pc = v.pm = 0; v.index = v.body = 0;
    v.up = 1 / (std::max(0.4f, attack) * 0.001f * kRate); v.in = 0; v.hit = 0;
    const float loud = 1 - touch + touch * velocity, f = v.hz, longer = std::pow(4.0f, length * 2 - 1), high = float(note - 60) / 12, clear = std::clamp(bright * 0.7f + velocity * 0.5f, 0.05f, 1.2f);
    const auto hammer = [&](float hz, float amount, float ms) { v.knock.clear(); v.knock.tune(hz, 0.2f); v.hit = amount * knock * loud; v.hitFall = pace(ms); };
    switch (model) {
      case 0: {  // A grand: strings that are a little too stiff, two for each note
        const float stiff = 0.00028f * std::exp2(high * 1.1f), whole = 9.0f * std::exp2(-high * 0.85f) * longer;
        for (int n = 1; n <= 16; ++n) { const float fn = f * float(n) * std::sqrt(1 + stiff * float(n * n)), amp = std::fabs(std::sin(kPi * float(n) * 0.118f)) / std::pow(float(n), 1.05f) * std::exp(-float(n - 1) * (0.42f - 0.33f * clear)) * 1.5f * loud, t = whole / (1 + 0.42f * float(n - 1)), side = wide * 0.5f * (n % 2 ? 1.0f : -1.0f) * (n > 1 ? 1.0f : 0.3f); tone(v, fn * 0.99978f, amp * 0.6f, t, side); tone(v, fn * 1.00024f, amp * 0.4f, t * 1.5f, -side, 1.1f * float(n)); }
        hammer(std::clamp(f * 3, 300.0f, 3000.0f), 0.55f, 9); break;
      }
      case 1: v.index = (0.35f + 2.4f * velocity * clear) * std::exp2(-std::max(0.0f, high) * 0.5f); v.indexFall = pace(420 * longer); v.body = 0.95f * loud; v.bodyFall = pace(1700 * longer * std::exp2(-high * 0.6f)); tone(v, f * 14.2f, 0.16f * loud * clear * clear, 0.22f, 0.2f); hammer(900, 0.25f, 6); break;  // Electric: a tine that is hit beside a pickup
      case 2: {  // An organ: nine pipes that never die away
        static const float pipe[] = {0.5f, 1.498f, 1, 2, 2.997f, 4, 5.04f, 5.993f, 8}, pull[] = {0.8f, 0.45f, 1, 0.75f, 0.4f, 0.5f, 0.18f, 0.16f, 0.34f};
        for (int n = 0; n < 9; ++n) { const float up = n < 3 ? 1.0f : std::pow(bright * 1.3f + 0.05f, 0.5f + float(n - 3) * 0.28f); tone(v, f * pipe[n], 0.3f * pull[n] * up * (1 - touch * 0.5f + touch * 0.5f * velocity), 0, wide * 0.5f * (n % 2 ? 1.0f : -1.0f), float(n) * 0.9f); }
        hammer(2600, 0.3f, 3); break;
      }
      case 3: for (int n = 1; n <= 28; ++n) tone(v, f * float(n) * (1 + 0.00006f * float(n * n)), loud * 1.1f * std::fabs(std::sin(kPi * float(n) * 0.19f)) / float(n) * std::exp(-float(n) * (0.16f - 0.135f * std::min(1.0f, clear))), 2.2f * longer * std::exp2(-high * 0.7f) / (1 + 0.2f * float(n)), wide * 0.3f * (n % 2 ? 1.0f : -1.0f)); hammer(3200, 0.6f, 4); break;  // Clav: a short, hard string
      case 4: { static const float at[] = {1, 2.0f, 2.76f, 5.4f, 8.93f, 11.34f}, amp[] = {1, 0.35f, 0.5f, 0.28f, 0.14f, 0.08f}, t[] = {1, 0.8f, 0.55f, 0.3f, 0.18f, 0.12f}; for (int n = 0; n < 6; ++n) tone(v, f * at[n], 0.75f * loud * amp[n] * (n ? 0.3f + clear : 1), 4.5f * longer * t[n], wide * 0.6f * (n % 2 ? 1.0f : -1.0f)); hammer(5000, 0.2f, 3); break; }  // Bells
      case 5: { static const float at[] = {1, 3.93f, 9.2f}, amp[] = {1, 0.3f, 0.14f}, t[] = {1, 0.28f, 0.1f}; for (int n = 0; n < 3; ++n) tone(v, f * at[n], 1.1f * loud * amp[n] * (n ? 0.35f + clear : 1), 1.1f * longer * std::exp2(-high * 0.6f) * t[n], wide * 0.3f * float(n % 2 ? 1 : -1)); hammer(1400, 0.5f, 7); break; }  // Marimba
      case 6: for (int n = 1; n <= 22; ++n) tone(v, f * float(n) * (1 + 0.00003f * float(n * n)), loud * 1.25f * std::fabs(std::sin(kPi * float(n) * 0.36f)) / std::pow(float(n), 1.35f) * std::exp(-float(n) * (0.3f - 0.24f * std::min(1.0f, clear))), 3.4f * longer * std::exp2(-high * 0.6f) / (1 + 0.24f * float(n)), wide * 0.35f * (n % 2 ? 1.0f : -1.0f)); hammer(1700, 0.35f, 6); break;  // A plucked string
      default: { static const float at[] = {1, 3.0f, 5.06f, 6.27f}, amp[] = {1, 0.22f, 0.16f, 0.1f}; for (int n = 0; n < 4; ++n) tone(v, f * 2 * at[n], 0.8f * loud * amp[n] * (n ? 0.3f + clear : 1), 2.2f * longer / (1 + float(n)), wide * 0.5f * float(n % 2 ? 1 : -1)); hammer(4200, 0.3f, 3); break; }  // A music box
    }
  }
  void one(Voice& v, float* mix, int n) noexcept {
    float top = 0;
    for (int i = 0; i < n; ++i) {
      float l = 0, r = 0;
      for (int k = 0; k < v.count; ++k) { const float re = v.re[k] * v.c[k] - v.im[k] * v.s[k], im = v.re[k] * v.s[k] + v.im[k] * v.c[k]; v.re[k] = re; v.im[k] = im; l += im * v.l[k]; r += im * v.r[k]; }
      if (v.body > 1e-5f) { v.pc += v.hz / kRate; v.pc -= std::floor(v.pc); const float x = sine(v.pc + v.index * 0.159f * sine(v.pc)), y = x + 0.22f * x * x - 0.11f; l += y * v.body; r += y * v.body; v.body -= v.bodyFall * v.body; v.index -= v.indexFall * v.index; }
      if (v.hit > 1e-5f) { const float x = v.knock.run(v.noise.next(), 0, 1) * v.hit; l += x; r += x; v.hit -= v.hitFall * v.hit; }
      if (v.in < 1) v.in = std::min(1.0f, v.in + v.up);
      if (!v.held) v.gate -= v.damp * v.gate;
      const float g = v.gate * v.in; l *= g; r *= g; mix[2 * i] += l; mix[2 * i + 1] += r; top = std::max({top, std::fabs(l), std::fabs(r)});
    }
    if (v.in >= 1 && (v.gate < 1e-4f || (top < 2e-5f && model != 2))) v.on = false;
  }
  int model; float bright, length, attack, release, wide, shake, shakeHz, knock, touch, level, drive, turn = 0;
  std::array<Voice, 20> voices{}; int64_t clock = 0;
};

// ---- Milli Sampler and Milli Drums ----
class Sampler final : public Voices {
 public:
  explicit Sampler(const Patch& p) : zones(p.zones) { level = gainOf(p.at("level", 0)); touch = p.at("touch", 0.7f); tune = p.at("tune", 0); mono = p.at("mono", 0) > 0.5f; }
  void on(int note, float velocity) noexcept override {
    for (size_t z = 0; z < zones.size(); ++z) {
      const Zone& q = zones[z];
      if (note < q.low || note > q.high || !q.sound || q.sound->empty()) continue;
      for (auto& v : voices) if (v.zone && (mono || (q.choke && v.zone->choke == q.choke) || (q.low == q.high && v.zone == &q))) { v.out = pace(4); v.leaving = true; }
      Voice* v = nullptr;
      for (auto& x : voices) if (!x.zone) { v = &x; break; }
      if (!v) for (auto& x : voices) if (!v || x.leaving > v->leaving || (x.leaving == v->leaving && x.age < v->age)) v = &x;
      const double frames = double(q.sound->size()) / q.channels, first = q.start * frames, last = std::max(first + 64, double(q.end) * frames);
      *v = Voice{}; v->zone = &q; v->note = note; v->age = ++clock; v->from = first; v->to = last; v->speed = std::exp2((float(note - q.root) + q.tune + tune) / 12); v->at = q.reverse ? last - 1 : first;
      v->gain = q.gain * (1 - touch + touch * std::clamp(velocity, 0.0f, 1.0f)); v->up = 1 / (std::max(0.1f, q.attack) * 0.001f * kRate); v->out = pace(std::max(2.0f, q.release) / 4); v->left = q.hold > 0 ? int64_t(q.hold * 0.001f * kRate) : -1;
      v->dark = q.tone < -0.01f; v->thin = q.tone > 0.01f; v->k = 1 - std::exp(-2 * kPi * std::min(20000.0f, v->dark ? 18000 * std::pow(200.0f / 18000, -q.tone) : 20 * std::pow(300.0f, q.tone)) / kRate);
    }
  }
  void off(int note) noexcept override { for (auto& v : voices) if (v.zone && v.note == note && !(v.zone->low == v.zone->high && !v.zone->loop)) v.leaving = true; }
  void quiet() noexcept override { for (auto& v : voices) if (v.zone) v.leaving = true; }
  bool silent() const noexcept override { for (auto& v : voices) if (v.zone) return false; return true; }
  void render(float* out, int n) noexcept override {
    for (auto& v : voices) {
      if (!v.zone) continue;
      const Zone& q = *v.zone; const auto& x = *q.sound; const int ch = q.channels; const int64_t frames = int64_t(x.size()) / ch; const float left = v.gain * level * std::min(1.0f, 1 - q.pan), right = v.gain * level * std::min(1.0f, 1 + q.pan);
      const auto look = [&](int64_t i, int c) { return i >= 0 && i < frames ? x[size_t(i * ch + std::min(c, ch - 1))] : 0.0f; };
      for (int i = 0; i < n; ++i) {
        const int64_t b = int64_t(std::floor(v.at)); const float t = float(v.at - double(b)); float s[2];
        for (int c = 0; c < 2; ++c) { if (c == 1 && ch == 1) { s[1] = s[0]; break; } const float y0 = look(b - 1, c), y1 = look(b, c), y2 = look(b + 1, c), y3 = look(b + 2, c), c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2 * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2); s[c] = ((c3 * t + c2) * t + c1) * t + y1; }
        if (v.dark || v.thin) for (int c = 0; c < 2; ++c) for (int p = 0; p < 2; ++p) { float& z = v.z[c][p]; z += v.k * (s[c] - z); s[c] = v.dark ? z : s[c] - z; }
        v.env = std::min(1.0f, v.env + v.up);
        if (v.left >= 0 && --v.left < 0) v.leaving = true;
        if (v.leaving) v.gate -= v.out * v.gate;
        // Before it ends there is always a soft edge, however it was cut.
        const double rest = q.loop && !v.leaving ? 1e9 : q.reverse ? v.at - v.from : v.to - v.at; const float edge = rest < 96 ? float(std::max(0.0, rest / 96)) : 1, g = v.env * v.gate * edge;
        out[2 * i] += s[0] * g * left; out[2 * i + 1] += s[1] * g * right;
        v.at += q.reverse ? -v.speed : v.speed;
        if (q.loop && (q.reverse ? v.at < v.from : v.at >= v.to)) { v.at += q.reverse ? v.to - v.from : v.from - v.to; }
        else if (rest <= 0 || v.gate < 2e-4f) { v.zone = nullptr; break; }
      }
    }
  }
 private:
  struct Voice { const Zone* zone = nullptr; int note = 0; int64_t age = 0, left = -1; double at = 0, from = 0, to = 0, speed = 1; float gain = 1, up = 1, out = 0.01f, env = 0, gate = 1, k = 0, z[2][2] = {}; bool leaving = false, dark = false, thin = false; };
  std::vector<Zone> zones; float level, touch, tune; bool mono; std::array<Voice, 32> voices{}; int64_t clock = 0;
};
}  // namespace

// ---- The patch as a text ----

bool loadPatch(const std::string& text, Patch& out, std::string& error) {
  out = {};
  size_t at = 0, line = 0, bytes = 0;
  while (at < text.size()) {
    const size_t end = std::min(text.find('\n', at), text.size()); const std::string row = text.substr(at, end - at); at = end + 1;
    if (line++ == 0) {
      for (const char* c = row.c_str(); *c;) { const char* eq = std::strchr(c, '='); if (!eq) break; char* stop = nullptr; const float v = std::strtof(eq + 1, &stop); if (stop == eq + 1 || !std::isfinite(v)) { error = "This instrument cannot be read"; return false; } out.knobs[std::string(c, size_t(eq - c))] = v; c = *stop == ';' ? stop + 1 : stop; if (stop == c && *c && *c != ';') break; }
      const int kind = int(out.at("kind", 0)); out.kind = kind == 1 ? Patch::Kind::Keys : kind == 2 ? Patch::Kind::Sampler : Patch::Kind::Synth;
      continue;
    }
    if (row.empty()) continue;
    double v[15]; const char* c = row.c_str();
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || *stop != ',' || !std::isfinite(x)) { error = "This instrument cannot be read"; return false; } c = stop + 1; }
    Zone z; z.low = int(v[0]); z.high = int(v[1]); z.root = int(v[2]); z.gain = float(std::clamp(v[3], 0.0, 8.0)); z.pan = float(std::clamp(v[4], -1.0, 1.0)); z.tune = float(std::clamp(v[5], -48.0, 48.0)); z.start = float(std::clamp(v[6], 0.0, 0.99)); z.end = float(std::clamp(v[7], 0.0, 1.0)); z.loop = v[8] > 0; z.reverse = v[9] > 0; z.attack = float(std::max(0.0, v[10])); z.hold = float(std::max(0.0, v[11])); z.release = float(std::max(0.0, v[12])); z.tone = float(std::clamp(v[13], -1.0, 1.0)); z.choke = int(v[14]);
    const std::string name = c;
    if (name.rfind("drum:", 0) == 0) { z.drum = name.substr(5); auto x = drumSound(z.drum); if (x.empty()) { error = "One of the drum sounds is not known"; return false; } z.sound = std::make_shared<const std::vector<float>>(std::move(x)); }
    else {
      z.path = name; for (auto& other : out.zones) if (other.path == name && other.sound) { z.sound = other.sound; z.channels = other.channels; }
      if (!z.sound) {
        WavReader in; if (!in.open(name, error)) return false;
        if (in.sampleRate() != 48000) { error = "Audio must be 48 kHz"; return false; }
        const int64_t frames = std::min<int64_t>(in.frames(), 48000 * 60); std::vector<float> x(size_t(frames * in.channels())); in.read(0, x.data(), frames); bytes += x.size() * 4;
        if (bytes > size_t(160) << 20) { error = "These sounds together are too long for an instrument"; return false; }
        z.channels = in.channels(); z.sound = std::make_shared<const std::vector<float>>(std::move(x));
      }
    }
    out.zones.push_back(std::move(z));
  }
  if (line == 0 || (out.kind == Patch::Kind::Sampler && out.zones.empty())) { error = "This instrument has no sound yet"; return false; }
  return true;
}
bool parseHelp(const std::string& text, Help& out) {
  out = {};
  if (text.empty()) return true;
  double v[8]; const char* c = text.c_str();
  for (int i = 0; i < 8; ++i) { char* stop = nullptr; v[i] = std::strtod(c, &stop); if (stop == c || !std::isfinite(v[i]) || (i < 7 && *stop != ',')) return false; c = i < 7 ? stop + 1 : stop; }
  const unsigned scale = unsigned(std::clamp(v[0], 0.0, 4095.0)); out.scale = scale ? scale : 0xFFF; out.root = ((int(v[1]) % 12) + 12) % 12; out.exact = v[2] > 0; out.arp = std::clamp(int(v[3]), 0, 6); out.rate = std::clamp(v[4], 480.0, 1e7); out.octaves = std::clamp(int(v[5]), 1, 4); out.gate = float(std::clamp(v[6], 0.05, 1.0)); out.swing = float(std::clamp(v[7], 0.0, 1.0));
  if (*c == ':') for (++c; *c && out.chord.size() < 7;) { char* stop = nullptr; const long x = std::strtol(c, &stop, 10); if (stop == c) break; out.chord.push_back(int(x)); c = *stop ? stop + 1 : stop; }
  return true;
}

// ---- Instrument ----

Instrument::Instrument(Patch patch, Help help) : patch_(std::move(patch)), help_(std::move(help)) {
  if (patch_.kind == Patch::Kind::Keys) voices_ = std::make_unique<Keys>(patch_); else if (patch_.kind == Patch::Kind::Sampler) voices_ = std::make_unique<Sampler>(patch_); else voices_ = std::make_unique<Synth>(patch_);
}
Instrument::~Instrument() = default;
bool Instrument::silent() const noexcept { return voices_->silent() && !count_ && !ringingCount_; }

static int inScale(unsigned mask, int note) noexcept { for (int d = 0; d < 12; ++d) { if ((mask >> (((note - d) % 12 + 12) % 12)) & 1) return note - d; if ((mask >> (((note + d) % 12 + 12) % 12)) & 1) return note + d; } return note; }
static int stepUp(unsigned mask, int note, int steps) noexcept { const int way = steps < 0 ? -1 : 1; for (int n = std::abs(steps); n > 0;) { note += way; if (note < 0 || note > 127) return std::clamp(note, 0, 127); if ((mask >> (note % 12)) & 1) --n; } return note; }

void Instrument::sound(int note, float velocity) noexcept { if (note >= 0 && note < 128) voices_->on(note, velocity); }
void Instrument::hush(int note) noexcept { if (note >= 0 && note < 128) voices_->off(note); }
void Instrument::on(int note, float velocity) noexcept {
  if (note < 0 || note > 127) return;
  if (madeCount_[size_t(note)]) off(note);
  const bool drums = patch_.kind == Patch::Kind::Sampler && patch_.at("kit", 0) > 0;
  auto& made = made_[size_t(note)]; int n = 0; const int first = drums ? note : inScale(help_.scale, note); made[size_t(n++)] = int16_t(first);
  if (!drums) for (int c : help_.chord) { const int x = help_.exact ? inScale(help_.scale, first + c) : stepUp(help_.scale, first, c); if (x >= 0 && x < 128 && n < 8) made[size_t(n++)] = int16_t(x); }
  madeCount_[size_t(note)] = int8_t(n);
  if (help_.arp && !drums) {
    const bool begins = count_ == 0;
    for (int i = 0; i < n && count_ < int(held_.size()); ++i) held_[size_t(count_++)] = {made[size_t(i)], velocity, ++order_};
    if (begins) { step_ = 0; running_ = true; untilTick_ = std::max(0.0, untilTick_); if (!ringingCount_) untilTick_ = 0; }
    return;
  }
  for (int i = 0; i < n; ++i) sound(made[size_t(i)], velocity);
}
void Instrument::off(int note) noexcept {
  if (note < 0 || note > 127 || !madeCount_[size_t(note)]) return;
  const auto& made = made_[size_t(note)]; const int n = madeCount_[size_t(note)]; madeCount_[size_t(note)] = 0;
  if (help_.arp && !(patch_.kind == Patch::Kind::Sampler && patch_.at("kit", 0) > 0)) {
    for (int i = 0; i < n; ++i) for (int k = 0; k < count_; ++k) if (held_[size_t(k)].note == made[size_t(i)]) { for (int j = k; j + 1 < count_; ++j) held_[size_t(j)] = held_[size_t(j + 1)]; --count_; break; }
    if (!count_) running_ = false;
    return;
  }
  for (int i = 0; i < n; ++i) {
    // A note that another finger holds as well goes on.
    bool other = false; for (size_t k = 0; k < 128 && !other; ++k) for (int j = 0; j < madeCount_[k]; ++j) other |= made_[k][size_t(j)] == made[size_t(i)];
    if (!other) hush(made[size_t(i)]);
  }
}
void Instrument::quiet() noexcept { madeCount_.fill(0); count_ = 0; running_ = false; for (int i = 0; i < ringingCount_; ++i) hush(ringing_[size_t(i)]); ringingCount_ = 0; voices_->quiet(); }
void Instrument::tick() noexcept {
  for (int i = 0; i < ringingCount_; ++i) hush(ringing_[size_t(i)]);
  ringingCount_ = 0; untilOff_ = -1;
  if (!running_ || !count_) return;
  std::array<Held, 32> list = held_; const int n = count_, all = n * help_.octaves;
  if (help_.arp != 5) std::sort(list.begin(), list.begin() + n, [](const Held& a, const Held& b) { return a.note < b.note; });
  const auto play = [&](int k) { const Held& h = list[size_t(k % n)]; const int note = h.note + 12 * (k / n); if (note < 128 && ringingCount_ < int(ringing_.size())) { ringing_[size_t(ringingCount_++)] = int16_t(note); sound(note, h.velocity * (step_ % 4 ? 0.88f : 1)); } };
  switch (help_.arp) {
    case 2: play(all - 1 - step_ % all); break;
    case 3: { const int round = all > 1 ? 2 * all - 2 : 1, x = step_ % round; play(x < all ? x : round - x); break; }
    case 4: dice_ = dice_ * 1664525u + 1013904223u; play(int((uint64_t(dice_) * uint64_t(all)) >> 32)); break;
    case 6: for (int k = 0; k < n; ++k) play(k + n * (step_ % help_.octaves)); break;
    default: play(step_ % all);
  }
  const bool late = step_ % 2 == 0; const double length = help_.rate * (1 + (late ? 1 : -1) * 0.5 * help_.swing);
  untilOff_ = std::max(64.0, length * help_.gate); ++step_;
}
void Instrument::render(float* out, int frames, int64_t songFrame) noexcept {
  for (int at = 0; at < frames;) {
    int n = frames - at;
    if (help_.arp) {
      if (untilTick_ <= 0.5) {
        if (running_) {
          tick();
          double length = help_.rate * (1 + ((step_ - 1) % 2 == 0 ? 1 : -1) * 0.5 * help_.swing);
          // Beside a playing song the steps fall onto its beats.
          if (songFrame >= 0) { const double two = help_.rate * 2, here = std::fmod(double(songFrame + at), two), turn = help_.rate * (1 + 0.5 * help_.swing); length = here < turn - 240 ? turn - here : two - here; if (length < 240) length += help_.rate; untilOff_ = std::max(64.0, length * help_.gate); }
          untilTick_ = length;
        } else { if (ringingCount_ && untilOff_ < 0) untilOff_ = 1; untilTick_ = 0; }
      }
      if (running_) n = std::min(n, std::max(1, int(std::ceil(untilTick_))));
      if (ringingCount_ && untilOff_ > 0) n = std::min(n, std::max(1, int(std::ceil(untilOff_))));
    }
    voices_->render(out + 2 * at, n); at += n;
    if (help_.arp) { if (running_ || untilTick_ > 0) untilTick_ -= n; if (untilOff_ > 0) { untilOff_ -= n; if (untilOff_ <= 0) { for (int i = 0; i < ringingCount_; ++i) hush(ringing_[size_t(i)]); ringingCount_ = 0; } } }
  }
}

// ---- Notes into a file ----

bool parseNotes(const std::string& text, std::vector<NoteRow>& out) {
  out.clear();
  for (const char* c = text.c_str(); *c;) { double v[4]; for (int i = 0; i < 4; ++i) { char* stop = nullptr; v[i] = std::strtod(c, &stop); if (stop == c || !std::isfinite(v[i]) || *stop != (i < 3 ? ',' : ';')) return false; c = stop + 1; } if (v[0] < 0 || v[1] < 0 || v[2] < 0 || v[2] > 127) return false; out.push_back({int64_t(v[0]), int64_t(v[1]), int(v[2]), float(std::clamp(v[3], 0.0, 1.0))}); }
  return true;
}
Treated renderNotes(const Patch& patch, const Help& help, std::vector<NoteRow> notes, int64_t frames, const std::string& target, const std::function<bool(float)>& progress) {
  Treated r;
  if (frames < 480 || frames > int64_t(48000) * 900) { r.error = "That is outside the range that works"; return r; }
  struct Event { int64_t at; bool on; int note; float velocity; };
  std::vector<Event> events;
  for (const auto& n : notes) if (n.at < frames) { events.push_back({n.at, true, n.note, n.velocity}); events.push_back({std::max(n.at + 48, std::min(frames, n.at + n.length)), false, n.note, 0}); }
  // At the same moment a key goes up before it goes down again.
  std::stable_sort(events.begin(), events.end(), [](const Event& a, const Event& b) { return a.at != b.at ? a.at < b.at : a.on < b.on; });
  Instrument ins(patch, help);
  const std::string part = target + ".part"; WavWriter w;
  if (!w.open(part, 48000, 2, 24)) { r.error = "The sound could not be saved. Storage may be full."; return r; }
  float block[2 * 256]; size_t next = 0; int64_t at = 0, most = frames + 48000 * 6; int calm = 0;
  while (at < most) {
    while (next < events.size() && events[next].at <= at) { const Event& e = events[next++]; if (e.on) ins.on(e.note, e.velocity); else ins.off(e.note); }
    if (at >= frames && next >= events.size() && ins.silent()) { if (++calm > 1) break; }
    int n = 256; if (next < events.size()) n = int(std::clamp<int64_t>(events[next].at - at, 1, n)); if (at < frames) n = int(std::min<int64_t>(n, frames - at));
    std::fill(block, block + 2 * n, 0.0f); ins.render(block, n, help.arp ? at : -1);
    for (int i = 0; i < 2 * n; ++i) { float& x = block[i]; if (std::fabs(x) > 0.8f) x = std::copysign(0.8f + 0.19f * std::tanh((std::fabs(x) - 0.8f) / 0.19f), x); if (at + i / 2 > most - 4800) x *= float(most - at - i / 2) / 4800; }
    if (!w.write(block, n)) { w.close(); std::remove(part.c_str()); r.error = "The sound could not be saved. Storage may be full."; return r; }
    at += n;
    if ((at / 256) % 200 == 0 && progress && !progress(std::min(1.0f, float(double(at) / double(frames))))) { w.close(); std::remove(part.c_str()); r.error = "Cancelled"; return r; }
  }
  if (!w.close() || std::rename(part.c_str(), target.c_str())) { std::remove(part.c_str()); r.error = "The sound could not be saved. Storage may be full."; return r; }
  r.frames = at; r.ok = true;
  return r;
}

// ---- Player ----

Player::~Player() { delete now_; delete next_.load(); delete old_.load(); delete round_; delete nextRound_.load(); delete oldRound_.load(); }
void Player::loop(const std::vector<NoteRow>& notes, int64_t frames, int64_t origin) {
  auto r = std::make_unique<Round>(); r->frames = std::max<int64_t>(480, frames); r->origin = origin;
  for (const auto& n : notes) if (n.at < r->frames) { r->turns.push_back({n.at, true, n.note, n.velocity}); r->turns.push_back({std::min(r->frames - 1, n.at + std::max<int64_t>(48, n.length)), false, n.note, 0}); }
  std::stable_sort(r->turns.begin(), r->turns.end(), [](const Turn& a, const Turn& b) { return a.at != b.at ? a.at < b.at : a.on < b.on; });
  tidy(); ends_.store(false); delete nextRound_.exchange(r.release(), std::memory_order_acq_rel);
}
void Player::stop() { delete nextRound_.exchange(nullptr, std::memory_order_acq_rel); ends_.store(true); }
void Player::rest() noexcept { if (!now_) return; now_->quiet(); float x[512]; for (int i = 0; i < 400 && !now_->silent(); ++i) { std::fill(x, x + 512, 0.0f); now_->render(x, 256, -1); } }
void Player::rounds(float* out, int frames, int64_t songFrame, bool moves) noexcept {
  if (!oldRound_.load(std::memory_order_acquire)) {
    if (Round* next = nextRound_.exchange(nullptr, std::memory_order_acq_rel)) { const bool fresh = !round_; oldRound_.store(round_, std::memory_order_release); round_ = next; now_->quiet(); if (fresh) place_ = 0; }
    else if (round_ && ends_.exchange(false)) { now_->quiet(); oldRound_.store(round_, std::memory_order_release); round_ = nullptr; shown_.store(-1, std::memory_order_relaxed); }
  }
  if (!round_) { now_->render(out, frames, moves ? songFrame : -1); return; }
  const int64_t length = round_->frames;
  if (moves) { int64_t want = (songFrame - round_->origin) % length; if (want < 0) want += length; if (std::llabs(want - place_) > 2 && std::llabs(want - place_) != length) { now_->quiet(); } place_ = want; }
  place_ %= length;
  for (int at = 0; at < frames;) {
    int n = int(std::min<int64_t>(frames - at, length - place_));
    for (const Turn& t : round_->turns) { if (t.at < place_) continue; if (t.at == place_) { if (t.on) now_->on(t.note, t.velocity); else now_->off(t.note); continue; } n = int(std::min<int64_t>(n, t.at - place_)); break; }
    now_->render(out + 2 * at, n, moves ? songFrame + at : -1); at += n; place_ += n; if (place_ >= length) place_ = 0;
  }
  shown_.store(place_, std::memory_order_relaxed);
}
void Player::set(std::unique_ptr<Instrument> x) { tidy(); drop_.store(!x); delete next_.exchange(x.release(), std::memory_order_acq_rel); }
void Player::tidy() { delete old_.exchange(nullptr, std::memory_order_acq_rel); delete oldRound_.exchange(nullptr, std::memory_order_acq_rel); }
void Player::push(Event e) { std::lock_guard<std::mutex> one(writers_); const uint32_t h = head_.load(std::memory_order_relaxed); if (h - tail_.load(std::memory_order_acquire) >= events_.size()) return; events_[h % events_.size()] = e; head_.store(h + 1, std::memory_order_release); }
void Player::press(int note, float velocity) { if (note >= 0 && note < 128) push({1, int8_t(note), std::isfinite(velocity) ? std::clamp(velocity, 0.01f, 1.0f) : 0.8f}); }
void Player::lift(int note) { if (note >= 0 && note < 128) push({0, int8_t(note), 0}); }
void Player::quiet() { push({2, 0, 0}); }
void Player::listen(bool on) { bookTail_.store(bookHead_.load()); writes_.store(on); }
std::string Player::taken() {
  std::string out; char b[64]; uint32_t t = bookTail_.load(std::memory_order_relaxed); const uint32_t h = bookHead_.load(std::memory_order_acquire);
  for (; t != h; ++t) { const Written& w = book_[t % book_.size()]; std::snprintf(b, sizeof b, "%d,%d,%.3f,%lld;", w.on, w.note, double(w.velocity), static_cast<long long>(w.frame)); out += b; }
  bookTail_.store(t, std::memory_order_release);
  return out;
}
void Player::render(float* out, int frames, int64_t songFrame, bool moves) noexcept {
  // The next instrument comes in when the last one has been put away. What still rings is cut: it is another sound now.
  if (!old_.load(std::memory_order_acquire)) { Instrument* next = next_.exchange(nullptr, std::memory_order_acq_rel); if (next) { old_.store(now_, std::memory_order_release); now_ = next; } else if (now_ && drop_.exchange(false)) { old_.store(now_, std::memory_order_release); now_ = nullptr; } }
  uint32_t t = tail_.load(std::memory_order_relaxed); const uint32_t h = head_.load(std::memory_order_acquire);
  for (; t != h; ++t) {
    const Event e = events_[t % events_.size()];
    if (now_) { if (e.kind == 1) now_->on(e.note, e.velocity); else if (e.kind == 0) now_->off(e.note); else now_->quiet(); }
    if (e.kind != 2 && moves && writes_.load(std::memory_order_relaxed)) { const uint32_t k = bookHead_.load(std::memory_order_relaxed); if (k - bookTail_.load(std::memory_order_acquire) < book_.size()) { book_[k % book_.size()] = {e.kind, e.note, e.velocity, songFrame}; bookHead_.store(k + 1, std::memory_order_release); } }
  }
  tail_.store(t, std::memory_order_release);
  if (!now_ || (now_->silent() && !round_ && !nextRound_.load(std::memory_order_relaxed))) return;
  rounds(out, frames, songFrame, moves);
  float top = 0; for (int i = 0; i < 2 * frames; ++i) { float& x = out[i]; if (std::fabs(x) > 0.8f) x = std::copysign(0.8f + 0.19f * std::tanh((std::fabs(x) - 0.8f) / 0.19f), x); top = std::max(top, std::fabs(x)); }
  float was = peak.load(std::memory_order_relaxed); while (top > was && !peak.compare_exchange_weak(was, top, std::memory_order_relaxed)) {}
}

}  // namespace million
