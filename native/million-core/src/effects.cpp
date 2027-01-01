// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/effects.h"
#include "million/meter.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>

namespace million {
namespace {
constexpr float kPi = 3.14159265358979f;

// One table per effect is the only place its settings are defined.
const std::vector<ParamInfo> kEq = {
    {"lowCutHz", 20, 400, 80}, {"lowGainDb", -18, 18, 0}, {"midHz", 200, 8000, 2500},
    {"midGainDb", -18, 18, 0}, {"midQ", 0.3f, 6, 1}, {"highGainDb", -18, 18, 0},
    {"lowHz", 40, 600, 160}, {"highHz", 2000, 16000, 7000}, {"highCutHz", 1000, 20000, 20000}, {"steep", 0, 1, 0},
    {"aHz", 40, 16000, 300}, {"aDb", -18, 18, 0}, {"aQ", 0.3f, 12, 1}, {"bHz", 40, 16000, 1000}, {"bDb", -18, 18, 0}, {"bQ", 0.3f, 12, 1},
    {"cHz", 40, 16000, 5000}, {"cDb", -18, 18, 0}, {"cQ", 0.3f, 12, 1}, {"listen", 0, 8, 0}};
// What a compressor or a gate listens to: only the part between these two.
const ParamInfo kKeyLow = {"keyLowHz", 20, 2000, 20}, kKeyHigh = {"keyHighHz", 500, 20000, 20000}, kListen = {"listen", 0, 1, 0};
const std::vector<ParamInfo> kComp = {
    {"thresholdDb", -60, 0, -18}, {"ratio", 1, 20, 3}, {"attackMs", 0.1f, 200, 10},
    {"releaseMs", 10, 2000, 120}, {"makeupDb", 0, 24, 3}, {"kneeDb", 0, 24, 6}, {"mix", 0, 1, 1}, kKeyLow, kKeyHigh, kListen};
const std::vector<ParamInfo> kDelay = {
    {"timeMs", 20, 1500, 320}, {"feedback", 0, 0.9f, 0.3f}, {"mix", 0, 1, 0.2f}, {"duck", 0, 1, 0}, {"send", 0, 1, 1}};
const std::vector<ParamInfo> kReverb = {
    {"decaySec", 0.2f, 8, 1.6f}, {"damping", 0, 1, 0.4f}, {"mix", 0, 1, 0.2f}};

const std::vector<ParamInfo> kLimit = {
    {"gainDb", -24, 24, 0}, {"ceilingDb", -12, 0, -1}, {"releaseMs", 10, 1000, 150}, {"truePeak", 0, 1, 0}};
const std::vector<ParamInfo> kDeess = {{"amount", 0, 1, 0.5f}, {"freqHz", 3000, 10000, 6500}, {"rangeDb", 0, 24, 10}, kListen};
const std::vector<ParamInfo> kGate = {{"thresholdDb", -80, 0, -45}, {"holdMs", 0, 1000, 120}, {"releaseMs", 10, 2000, 200}, {"rangeDb", 0, 80, 40}, {"closeDb", 0, 20, 4}, {"attackMs", 0.1f, 100, 0.8f}, kKeyLow, kKeyHigh, kListen};
const std::vector<ParamInfo> kHeat = {{"drive", 0, 1, 0.4f}, {"tone", -1, 1, 0}, {"mix", 0, 1, 0.6f}};
const std::vector<ParamInfo> kDrive = {{"drive", 0, 1, 0.5f}, {"tone", 0, 1, 0.5f}, {"levelDb", -24, 12, 0}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kMotion = {{"kind", 0, 2, 0}, {"rateHz", 0.05f, 8, 0.7f}, {"depth", 0, 1, 0.5f}, {"mix", 0, 1, 0.4f}};
const std::vector<ParamInfo> kWide = {{"width", 0, 2, 1}, {"bassHz", 20, 400, 120}};

struct Params {
  explicit Params(const std::vector<ParamInfo>& i) : info(i) { for (auto& p : info) v.push_back(p.initial); }
  bool set(const std::string& name, float value) {
    for (size_t i = 0; i < info.size(); ++i)
      if (name == info[i].name) {
        if (std::isfinite(value)) v[i] = std::clamp(value, info[i].min, info[i].max);
        return true;
      }
    return false;
  }
  void set(size_t i, float value) noexcept { if (i < info.size() && std::isfinite(value)) v[i] = std::clamp(value, info[i].min, info[i].max); }
  const std::vector<ParamInfo>& info;
  std::vector<float> v;
};

// Second-order filter, transposed direct form II. Coefficients follow the
// widely published "Audio EQ Cookbook" formulas by Robert Bristow-Johnson.
struct Biquad {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  float z1[2] = {}, z2[2] = {};
  void set(double B0, double B1, double B2, double A0, double A1, double A2) {
    b0 = float(B0 / A0); b1 = float(B1 / A0); b2 = float(B2 / A0); a1 = float(A1 / A0); a2 = float(A2 / A0);
  }
  void highpass(double hz, double q, double rate) {
    const double w = 2 * kPi * hz / rate, c = std::cos(w), al = std::sin(w) / (2 * q);
    set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
  }
  void lowpass(double hz, double q, double rate) {
    const double w = 2 * kPi * hz / rate, c = std::cos(w), al = std::sin(w) / (2 * q);
    set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al);
  }
  void bandpass(double hz, double q, double rate) {
    const double w = 2 * kPi * hz / rate, c = std::cos(w), al = std::sin(w) / (2 * q);
    set(al, 0, -al, 1 + al, -2 * c, 1 - al);
  }
  void peak(double hz, double q, double db, double rate) {
    const double A = std::pow(10, db / 40), w = 2 * kPi * hz / rate, c = std::cos(w), al = std::sin(w) / (2 * q);
    set(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
  }
  void shelf(double hz, double db, double rate, bool high) {
    const double A = std::pow(10, db / 40), w = 2 * kPi * hz / rate, c = std::cos(w);
    const double k = 2 * std::sqrt(A) * std::sin(w) / 2 * std::sqrt(2.0), s = high ? -1 : 1;
    set(A * ((A + 1) - s * (A - 1) * c + k), s * 2 * A * ((A - 1) - s * (A + 1) * c),
        A * ((A + 1) - s * (A - 1) * c - k), (A + 1) + s * (A - 1) * c + k,
        -s * 2 * ((A - 1) + s * (A + 1) * c), (A + 1) + s * (A - 1) * c - k);
  }
  float run(float x, int ch) {
    const float y = b0 * x + z1[ch];
    z1[ch] = b1 * x - a1 * y + z2[ch];
    z2[ch] = b2 * x - a2 * y;
    return y;
  }
  void clear() { z1[0] = z1[1] = z2[0] = z2[1] = 0; }
};

// Cuts at both ends, a shelf at both ends, and four bells in between. A band
// that does nothing costs nothing. One band can be heard alone: a bell as what
// lies under it, a cut as what it takes away.
class Eq : public Effect {
 public:
  void prepare(int rate) override { rate_ = rate; for (size_t k = 0; k < kBand; ++k) shape(k); hear(); reset(); }
  void reset() override { for (auto& f : f_) f.clear(); for (auto& f : ear_) f.clear(); }
  bool set(const std::string& n, float v) override {
    for (size_t i = 0; i < p_.info.size(); ++i) if (n == p_.info[i].name) { if (std::isfinite(v)) set(i, v); return true; }
    return false;
  }
  void set(size_t i, float v) noexcept override {
    const bool was = on_[bandOf(i)]; p_.set(i, v);
    if (i == 19) { hear(); return; }
    shape(bandOf(i)); if (!was) for (size_t k = 0; k < kBand; ++k) if (k == bandOf(i) || (bandOf(i) == 0 && k == 8)) f_[k].clear();
    if (p_.v[19] >= 0.5f) hear();
  }
  void process(float* s, int frames) noexcept override {
    for (size_t k = 0; k < kBand; ++k) {
      if (!on_[k]) continue;
      Biquad& f = f_[k];
      for (int i = 0; i < frames * 2; ++i) s[i] = f.run(s[i], i & 1);
    }
    if (p_.v[19] >= 0.5f) for (int i = 0; i < frames * 2; ++i) s[i] = ear_[1].run(ear_[0].run(s[i], i & 1), i & 1);
  }
 private:
  static constexpr size_t kBand = 9;  // low cut, low, mid, high, high cut, three more, and the steep half of the low cut
  static size_t bandOf(size_t i) noexcept { static constexpr size_t kOf[20] = {0, 1, 2, 2, 2, 3, 1, 3, 4, 0, 5, 5, 5, 6, 6, 6, 7, 7, 7, 0}; return kOf[std::min<size_t>(i, 19)]; }
  void shape(size_t k) noexcept {
    const auto bell = [&](size_t hz, size_t db, size_t q) { on_[k] = p_.v[db] != 0; if (on_[k]) f_[k].peak(p_.v[hz], p_.v[q], p_.v[db], rate_); };
    switch (k) {
      case 0: on_[0] = true; on_[8] = p_.v[9] > 0.001f; f_[0].highpass(p_.v[0], 0.7071 - 0.1659 * p_.v[9], rate_); f_[8].highpass(std::max(0.5f, p_.v[0] * p_.v[9] * p_.v[9]), 1.3066, rate_); break;  // the second half comes up from far below
      case 1: on_[1] = p_.v[1] != 0; if (on_[1]) f_[1].shelf(p_.v[6], p_.v[1], rate_, false); break;
      case 2: bell(2, 3, 4); break;
      case 3: on_[3] = p_.v[5] != 0; if (on_[3]) f_[3].shelf(p_.v[7], p_.v[5], rate_, true); break;
      case 4: on_[4] = p_.v[8] < 19900; if (on_[4]) f_[4].lowpass(p_.v[8], 0.7071, rate_); break;
      case 5: bell(10, 11, 12); break;
      case 6: bell(13, 14, 15); break;
      case 7: bell(16, 17, 18); break;
      default: break;
    }
  }
  void hear() noexcept {
    const int band = int(std::lround(p_.v[19]));
    const auto both = [&](auto&& make) { make(ear_[0]); make(ear_[1]); };
    const auto under = [&](size_t hz, size_t q) { both([&](Biquad& f) { f.bandpass(p_.v[hz], std::max(0.5f, p_.v[q] * 0.8f), rate_); }); };
    if (band == 1) both([&](Biquad& f) { f.lowpass(p_.v[0], 0.7071, rate_); });
    else if (band == 2) both([&](Biquad& f) { f.lowpass(p_.v[6], 0.7071, rate_); });
    else if (band == 3) under(2, 4);
    else if (band == 4) both([&](Biquad& f) { f.highpass(p_.v[7], 0.7071, rate_); });
    else if (band == 5) both([&](Biquad& f) { f.highpass(std::min(p_.v[8], 16000.0f), 0.7071, rate_); });
    else if (band == 6) under(10, 12); else if (band == 7) under(13, 15); else if (band == 8) under(16, 18);
  }
  Params p_{kEq};
  double rate_ = 48000;
  std::array<Biquad, kBand> f_;
  std::array<Biquad, 2> ear_;
  std::array<bool, kBand> on_{};
};

/** The part of a sound that a compressor or a gate reacts to. Open at both ends it is the sound itself. */
struct KeyEar {
  Biquad low, high; bool on = false;
  void tune(float from, float to, double rate) { on = from > 21 || to < 19900; low.highpass(from, 0.7071, rate); high.lowpass(std::min(to, 20000.0f), 0.7071, rate); }
  void clear() { low.clear(); high.clear(); }
  float run(float x, int c) noexcept { return high.run(low.run(x, c), c); }
};

// Feed-forward compressor with a soft knee. Both channels share one
// detector, so the stereo image does not move.
class Compressor : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { gainDb_ = 0; ear_.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float T = p_.v[0], slope = 1.0f / p_.v[1] - 1.0f, knee = std::max(0.01f, p_.v[5]), makeup = p_.v[4], mix = p_.v[6];
    const bool only = p_.v[9] >= 0.5f;
    for (int i = 0; i < frames; ++i) {
      const float* d = key_ ? key_ : s;
      float l = d[2 * i], r = d[2 * i + 1];
      if (ear_.on) { l = ear_.run(l, 0); r = ear_.run(r, 1); }
      const float level = 20.0f * std::log10(std::max({std::fabs(l), std::fabs(r), 1e-6f}));
      const float over = level - T;
      float target = 0;
      if (2 * over > knee) target = slope * over;
      else if (2 * over > -knee) target = slope * (over + knee / 2) * (over + knee / 2) / (2 * knee);
      const float c = target < gainDb_ ? attack_ : release_;
      gainDb_ = target + c * (gainDb_ - target);
      const float g = 1 + mix * (std::exp((gainDb_ + makeup) * 0.11512925f) - 1);
      if (only) { s[2 * i] = l; s[2 * i + 1] = r; } else { s[2 * i] *= g; s[2 * i + 1] *= g; }
      most_ = std::min(most_, gainDb_);
    }
  }
  float reduction() noexcept override { const float m = most_; most_ = 0; return m; }
  void listen(const float* key) noexcept override { key_ = key; }
 private:
  const float* key_ = nullptr;
  void update() {
    attack_ = std::exp(-1.0f / (rate_ * p_.v[2] * 0.001f));
    release_ = std::exp(-1.0f / (rate_ * p_.v[3] * 0.001f));
    ear_.tune(p_.v[7], p_.v[8], rate_);
  }
  KeyEar ear_;
  Params p_{kComp};
  float rate_ = 48000, attack_ = 0, release_ = 0, gainDb_ = 0, most_ = 0;
};


// Eight-line feedback delay network. The matrix preserves energy, so the
// decay time is set only by the per-line gains and it cannot run away.
class Reverb : public Effect {
 public:
  void prepare(int rate) override {
    rate_ = float(rate);
    static constexpr int kLen[8] = {1153, 1367, 1559, 1801, 2011, 2239, 2473, 2741};
    for (int i = 0; i < 8; ++i) line_[size_t(i)].assign(size_t(float(kLen[i]) * rate_ / 48000.0f), 0.0f);
    update(); reset();
  }
  void reset() override {
    for (auto& l : line_) std::fill(l.begin(), l.end(), 0.0f);
    at_.fill(0); lp_.fill(0);
  }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  float tailSeconds() const override { return p_.v[2] > 0 ? p_.v[0] : 0; }
  void process(float* s, int frames) noexcept override {
    const float damp = 0.7f * p_.v[1], wet = p_.v[2] * 0.5f;
    for (int i = 0; i < frames; ++i) {
      const float in[2] = {s[2 * i] * 0.5f, s[2 * i + 1] * 0.5f};
      float o[8], sum = 0;
      for (size_t k = 0; k < 8; ++k) {
        const float v = line_[k][size_t(at_[k])];
        lp_[k] = v + damp * (lp_[k] - v);
        o[k] = lp_[k] * g_[k];
        sum += o[k];
      }
      sum *= 0.25f;
      float w[2] = {0, 0};
      for (size_t k = 0; k < 8; ++k) {
        line_[k][size_t(at_[k])] = in[k & 1] + o[k] - sum;
        if (++at_[k] == int(line_[k].size())) at_[k] = 0;
        w[k & 1] += (k & 2) ? -o[k] : o[k];
      }
      if (alone_) s[2 * i] = s[2 * i + 1] = 0;
      s[2 * i] += w[0] * wet; s[2 * i + 1] += w[1] * wet;
    }
  }
  bool alone(bool on) override { alone_ = on; return true; }
 private:
  bool alone_ = false;
  void update() {
    for (size_t k = 0; k < 8; ++k)
      g_[k] = line_[k].empty() ? 0 : std::pow(10.0f, -3.0f * float(line_[k].size()) / (p_.v[0] * rate_));
  }
  Params p_{kReverb};
  float rate_ = 48000;
  std::array<std::vector<float>, 8> line_;
  std::array<int, 8> at_{};
  std::array<float, 8> lp_{}, g_{};
};

// Keeps the whole song below a ceiling. It sees a peak 63 samples before it is
// heard and has turned down by then, evenly, so nothing is ever cut off. With
// True peak it also looks at the wave between the samples, which a phone or a
// streaming service will play and which can be louder than any sample.
class Limiter : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { line_.fill(0); need_.fill(1); way_.fill(1); sum_ = kEven; env_ = 1; at_ = 0; tops_[0].clear(); tops_[1].clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const bool between = p_.v[3] >= 0.5f;
    for (int i = 0; i < frames; ++i) {
      const float l = s[2 * i] * drive_, r = s[2 * i + 1] * drive_;
      float top = std::max(std::fabs(l), std::fabs(r));
      if (between) top = std::max(top, 1.05f * std::max(tops_[0].run(l), tops_[1].run(r)));
      need_[at_] = top > ceiling_ ? ceiling_ / top : 1.0f;
      line_[2 * at_] = l; line_[2 * at_ + 1] = r;
      const float held = *std::min_element(need_.begin(), need_.end());
      env_ = std::min(held, env_ + release_ * (1 - env_));
      // Evenly over a little less than it looks ahead, because the wave between two samples is known six samples late.
      way_[at_] = env_; sum_ += double(env_) - double(way_[(at_ + kAhead - kEven) % kAhead]);
      at_ = (at_ + 1) % kAhead;  // now the oldest one, 63 samples back
      const float g = float(sum_ / kEven);
      least_ = std::min(least_, g);
      s[2 * i] = std::clamp(line_[2 * at_] * g, -ceiling_, ceiling_); s[2 * i + 1] = std::clamp(line_[2 * at_ + 1] * g, -ceiling_, ceiling_);
    }
  }
  float reduction() noexcept override { const float m = 20 * std::log10(std::max(least_, 1e-6f)); least_ = 1; return m; }
 private:
  static constexpr size_t kAhead = 64, kEven = 56;
  TopBetween tops_[2];
  float least_ = 1;
  void update() {
    drive_ = std::pow(10.0f, p_.v[0] / 20); ceiling_ = std::pow(10.0f, p_.v[1] / 20);
    release_ = 1 - std::exp(-1.0f / (rate_ * p_.v[2] * 0.001f));
  }
  Params p_{kLimit};
  float rate_ = 48000, drive_ = 1, ceiling_ = 1, release_ = 0, env_ = 1;
  std::array<float, kAhead * 2> line_{};
  std::array<float, kAhead> need_{}, way_{};
  double sum_ = kEven;
  size_t at_ = 0;
};

float smoothing(float ms, float rate) { return 1 - std::exp(-1.0f / (rate * std::max(0.01f, ms) * 0.001f)); }

// Turns down only the sharp part of a voice, and only while it is sharp. It
// compares the hiss with the whole voice, so quiet and loud singing are treated
// alike. What is not turned down adds up to exactly the sound that came in.
class Deesser : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { split_.clear(); hiss_ = all_ = 0; gain_ = 1; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float amount = p_.v[0], range = p_.v[2], from = -3.0f - 21.0f * amount;
    const bool only = p_.v[3] >= 0.5f;
    for (int i = 0; i < frames; ++i) {
      const float hl = split_.run(s[2 * i], 0), hr = split_.run(s[2 * i + 1], 1);
      const float h = std::max(std::fabs(hl), std::fabs(hr)), a = std::max(std::fabs(s[2 * i]), std::fabs(s[2 * i + 1]));
      hiss_ += (h > hiss_ ? fast_ : slow_) * (h - hiss_);
      all_ += (a > all_ ? fast_ : late_) * (a - all_);
      if (i % 8 == 0) {
        // The voice of the last moment, so an S after a vowel is measured against the vowel.
        const float over = hiss_ < 0.0008f ? -1.0f : 20 * std::log10(hiss_ / std::max(all_, 1e-5f)) - from;
        goal_ = amount <= 0 || over <= 0 ? 1.0f : std::exp(-std::min(range, over * 1.6f) * 0.11512925f);
      }
      gain_ += (goal_ < gain_ ? fast_ * 0.5f : slow_) * (goal_ - gain_);
      const float al = hl * (1 - gain_), ar = hr * (1 - gain_);
      if (only) { s[2 * i] = al; s[2 * i + 1] = ar; } else { s[2 * i] -= al; s[2 * i + 1] -= ar; }
      least_ = std::min(least_, gain_);
    }
  }
  float reduction() noexcept override { const float m = 20 * std::log10(std::max(least_, 1e-6f)); least_ = 1; return m; }
 private:
  void update() { split_.highpass(p_.v[1] * 0.8f, 0.7071, rate_); fast_ = smoothing(0.6f, rate_); slow_ = smoothing(35, rate_); late_ = smoothing(180, rate_); }
  Params p_{kDeess};
  Biquad split_;
  float rate_ = 48000, fast_ = 0, slow_ = 0, late_ = 0, hiss_ = 0, all_ = 0, gain_ = 1, goal_ = 1, least_ = 1;
};

// Closes between the words. It closes a few dB lower than it opens, so a word
// that fades does not flutter.
class Gate : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { level_ = 0; gain_ = floor_; left_ = 0; ear_.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    for (int i = 0; i < frames; ++i) {
      const float* d = key_ ? key_ : s;
      float l = d[2 * i], r = d[2 * i + 1];
      if (ear_.on) { l = ear_.run(l, 0); r = ear_.run(r, 1); }
      const float a = std::max(std::fabs(l), std::fabs(r));
      level_ += (a > level_ ? up_ : down_) * (a - level_);
      if (level_ > open_ || (left_ > 0 && level_ > close_)) left_ = hold_ + 1;
      else if (left_ > 0) --left_;
      const float goal = left_ > 0 ? 1.0f : floor_;
      gain_ += (goal > gain_ ? attack_ : release_) * (goal - gain_);
      if (p_.v[8] >= 0.5f) { s[2 * i] = l; s[2 * i + 1] = r; } else { s[2 * i] *= gain_; s[2 * i + 1] *= gain_; }
      least_ = std::min(least_, gain_);
    }
  }
  float reduction() noexcept override { const float m = 20 * std::log10(std::max(least_, 1e-6f)); least_ = 1; return m; }
  void listen(const float* key) noexcept override { key_ = key; }
 private:
  const float* key_ = nullptr;
  void update() {
    open_ = std::pow(10.0f, p_.v[0] / 20); close_ = open_ * std::pow(10.0f, -p_.v[4] / 20); floor_ = std::pow(10.0f, -p_.v[3] / 20);
    hold_ = int(p_.v[1] * 0.001f * rate_); attack_ = smoothing(p_.v[5], rate_); ear_.tune(p_.v[6], p_.v[7], rate_); release_ = smoothing(p_.v[2] / 3, rate_); up_ = smoothing(0.3f, rate_); down_ = smoothing(12, rate_);
  }
  KeyEar ear_;
  Params p_{kGate};
  float rate_ = 48000, open_ = 0, close_ = 0, floor_ = 0, attack_ = 0, release_ = 0, up_ = 0, down_ = 0, level_ = 0, gain_ = 1, least_ = 1;
  int hold_ = 0, left_ = 0;
};

// Bends a wave without the harsh whistle that bending makes in digital sound:
// each step is the average of the curve between two samples, worked out from
// its integral (Parker, Zavalishin and Le Bivic, 2016).
template <class Curve>
struct Bend {
  double x1[2] = {}, f1[2] = {};
  void clear(double rest = 0) { for (int c = 0; c < 2; ++c) { x1[c] = rest; f1[c] = Curve::sum(rest); } }
  float run(double x, int c) noexcept {
    const double f = Curve::sum(x), d = x - x1[c];
    const double y = std::fabs(d) < 1e-4 ? Curve::at(0.5 * (x + x1[c])) : (f - f1[c]) / d;
    x1[c] = x; f1[c] = f;
    return float(y);
  }
};
struct Tube {
  static double at(double x) { return std::tanh(x); }
  static double sum(double x) { const double a = std::fabs(x); return a + std::log1p(std::exp(-2 * a)) - 0.6931471805599453; }
};
struct Fuzz {  // straight up to a corner, then flat
  static double at(double x) { return std::clamp(x, -1.0, 1.0); }
  static double sum(double x) { const double a = std::fabs(x); return a < 1 ? 0.5 * x * x : a - 0.5; }
};
struct Blocker {  // takes away what is not a wave
  float x1[2] = {}, y1[2] = {};
  float run(float x, int c) { const float y = x - x1[c] + 0.9985f * y1[c]; x1[c] = x; y1[c] = y; return y; }
  void clear() { x1[0] = x1[1] = y1[0] = y1[1] = 0; }
};

// Warm colour, more on one side of the wave than on the other, as in a tube.
class Heat : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { bend_.clear(0.28); dc_.clear(); low_.clear(); high_.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[2];
    for (int i = 0; i < frames * 2; ++i) {
      const int c = i & 1;
      const float w = high_.run(low_.run(dc_.run((bend_.run(s[i] * in_ + 0.28, c) - 0.272905f) * out_, c), c), c);
      s[i] += mix * (w - s[i]);
    }
  }
 private:
  void update() {
    in_ = std::pow(10.0f, (2 + 26 * p_.v[0]) / 20); out_ = std::pow(in_, -0.62f) * 1.05f;
    low_.shelf(220, std::max(0.0f, -p_.v[1]) * 4, rate_, false); high_.shelf(4500, p_.v[1] * (p_.v[1] < 0 ? 9 : 6), rate_, true);
  }
  Params p_{kHeat};
  float rate_ = 48000, in_ = 1, out_ = 1;
  Bend<Tube> bend_; Blocker dc_; Biquad low_, high_;
};

// From crunch to a broken speaker. The deep part is kept out of it, so it does
// not get muddy, and Tone opens the top.
class Drive : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { bend_.clear(); cut_.clear(); top_[0].clear(); top_[1].clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[3];
    for (int i = 0; i < frames * 2; ++i) {
      const int c = i & 1;
      const float w = top_[1].run(top_[0].run(bend_.run(cut_.run(s[i], c) * in_, c), c), c) * out_;
      s[i] += mix * (w - s[i]);
    }
  }
 private:
  void update() {
    in_ = std::pow(10.0f, (6 + 38 * p_.v[0]) / 20); out_ = 0.42f * std::pow(10.0f, (p_.v[2] - 6 * p_.v[0]) / 20);
    cut_.highpass(90 + 160 * p_.v[0], 0.7071, rate_);
    const double hz = 1200 * std::pow(10.0, p_.v[1]), w = 2 * kPi * hz / rate_, c = std::cos(w);
    for (int k = 0; k < 2; ++k) { const double al = std::sin(w) / (2 * (k ? 1.3066 : 0.5412)); top_[k].set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al); }
  }
  Params p_{kDrive};
  float rate_ = 48000, in_ = 1, out_ = 1;
  Bend<Fuzz> bend_; Biquad cut_, top_[2];
};

// Three movements in one box: chorus, flanger and phaser. Left and right move
// against each other, which makes it wide.
class Motion : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); line_.assign(size_t(rate_ * 0.05f) * 2, 0.0f); reset(); }
  void reset() override { std::fill(line_.begin(), line_.end(), 0.0f); at_ = 0; back_[0] = back_[1] = 0; for (auto& a : pass_) a = {}; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const int kind = int(p_.v[0] + 0.5f), size = int(line_.size() / 2);
    const float depth = p_.v[2], mix = p_.v[3], step = p_.v[1] / rate_;
    if (kind != kind_) { kind_ = kind; const float keep = turn_; reset(); turn_ = keep; }
    for (int i = 0; i < frames; ++i) {
      turn_ += step; if (turn_ >= 1) turn_ -= 1;
      for (int c = 0; c < 2; ++c) {
        const float x = s[2 * i + c], wave = std::sin(2 * kPi * (turn_ + 0.25f * float(c)));
        float w;
        if (kind == 2) {
          if (i % 16 == 0) { const float hz = 250 * std::pow(12.0f, 0.5f + 0.5f * wave * depth), t = std::tan(kPi * hz / rate_); a_[c] = (t - 1) / (t + 1); }
          w = x + back_[c] * 0.55f * depth;
          for (int k = 0; k < 6; ++k) { auto& z = pass_[size_t(k * 2 + c)]; const float y = a_[c] * w + z[0]; z[0] = w - a_[c] * y; w = y; }
          back_[c] = std::clamp(w, -4.0f, 4.0f);
          s[2 * i + c] = (alone_ ? 0 : x) + mix * (w - x) * 0.5f;
        } else {
          const float ms = kind == 0 ? 14 + 7 * depth * wave : 0.6f + 5.4f * depth * (0.5f + 0.5f * wave);
          w = tap(ms, c);
          float all = w;
          if (kind == 0) all = 0.7f * (w + tap(21 - 6 * depth * std::sin(2 * kPi * (turn_ * 0.73f + 0.5f * float(c))), c));
          line_[size_t(at_ * 2 + c)] = x + (kind == 1 ? std::clamp(w, -4.0f, 4.0f) * 0.68f : 0.0f);
          s[2 * i + c] = (alone_ ? 0 : x) + mix * (all - 0.35f * x);
        }
      }
      if (++at_ >= size) at_ = 0;
    }
  }
  float tailSeconds() const override { return p_.v[3] > 0 ? 0.1f : 0; }
  bool alone(bool on) override { alone_ = on; return true; }
 private:
  bool alone_ = false;
  float tap(float ms, int c) const noexcept {
    const int size = int(line_.size() / 2);
    float back = std::clamp(ms * 0.001f * rate_, 1.0f, float(size - 3));
    const int whole = int(back); const float f = back - float(whole);
    const auto get = [&](int d) { int k = at_ - d; if (k < 0) k += size; return line_[size_t(k * 2 + c)]; };
    const float a = get(whole - 1 < 1 ? 1 : whole - 1), b = get(whole), d = get(whole + 1), e = get(whole + 2);
    const float c1 = 0.5f * (d - a), c2 = a - 2.5f * b + 2 * d - 0.5f * e, c3 = 0.5f * (e - a) + 1.5f * (b - d);
    return ((c3 * f + c2) * f + c1) * f + b;
  }
  Params p_{kMotion};
  float rate_ = 48000, turn_ = 0, back_[2] = {}, a_[2] = {};
  std::vector<float> line_ = std::vector<float>(4800);
  std::array<std::array<float, 1>, 12> pass_{};
  int at_ = 0, kind_ = -1;
};

// How wide it stands. Below 1 it moves to the middle. Above 1 it also spreads a
// voice that was recorded with one microphone, and all of that vanishes again
// on a phone with one speaker, so nothing gets thin there.
class Wide : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); for (size_t k = 0; k < 3; ++k) line_[k].assign(size_t(rate_ * kMs[k] * 0.001f), 0.0f); update(); reset(); }
  void reset() override { for (auto& l : line_) std::fill(l.begin(), l.end(), 0.0f); at_.fill(0); side_.clear(); soft_.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float w = p_.v[0], more = std::max(0.0f, w - 1) * 0.85f;
    for (int i = 0; i < frames; ++i) {
      const float m = 0.5f * (s[2 * i] + s[2 * i + 1]), d = 0.5f * (s[2 * i] - s[2 * i + 1]);
      float x = m;
      for (size_t k = 0; k < 3; ++k) { float& z = line_[k][size_t(at_[k])]; const float y = z - 0.6f * x; z = x + 0.6f * y; x = y; if (++at_[k] == int(line_[k].size())) at_[k] = 0; }
      const float deep = d - side_.run(d, 0);  // what lies below the bass line goes to the middle
      const float e = (d - deep) * w + soft_.run(x, 0) * more;
      s[2 * i] = m + e; s[2 * i + 1] = m - e;
    }
  }
 private:
  static constexpr float kMs[3] = {5.3f, 8.9f, 13.7f};
  void update() { side_.highpass(p_.v[1], 0.7071, rate_); soft_.highpass(std::max(180.0f, p_.v[1]), 0.7071, rate_); }
  Params p_{kWide};
  float rate_ = 48000;
  std::array<std::vector<float>, 3> line_;
  std::array<int, 3> at_{};
  Biquad side_, soft_;
};
#include "effects_more.h"
#include "effects_delay.h"
#include "effects_rooms.h"
#include "effects_shape.h"

class Delay : public Effect {
 public:
  void prepare(int rate) override {
    rate_ = float(rate);
    line_.assign(size_t(rate_ * 1.6f) * 2, 0.0f);
    update(); reset();
  }
  void reset() override { std::fill(line_.begin(), line_.end(), 0.0f); at_ = 0; lp_[0] = lp_[1] = 0; waits_.clear(); in_ = p_.v[4]; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  float tailSeconds() const override {
    const float fb = p_.v[1], t = p_.v[0] * 0.001f;
    return p_.v[2] <= 0 ? 0 : std::min(8.0f, fb < 0.01f ? t : t * (1 + std::log(0.001f) / std::log(fb)));
  }
  void process(float* s, int frames) noexcept override {
    const int size = int(line_.size() / 2);
    for (int i = 0; i < frames; ++i) {
      int r = at_ - delay_;
      if (r < 0) r += size;
      in_ += 0.004f * (p_.v[4] - in_);
      const float wet = p_.v[2] * (p_.v[3] > 0 ? waits_.run(std::max(std::fabs(s[2 * i]), std::fabs(s[2 * i + 1])), p_.v[3], rate_) : 1);
      for (int c = 0; c < 2; ++c) {
        const float echo = line_[size_t(r * 2 + c)], x = s[2 * i + c];
        lp_[c] += 0.6f * (echo - lp_[c]);  // repeats get gently darker
        line_[size_t(at_ * 2 + c)] = x * in_ + lp_[c] * p_.v[1];
        s[2 * i + c] = (alone_ ? 0 : x) + echo * wet;
      }
      if (++at_ == size) at_ = 0;
    }
  }
  bool alone(bool on) override { alone_ = on; return true; }
 private:
  bool alone_ = false;
  void update() { delay_ = std::max(1, int(p_.v[0] * 0.001f * rate_)); }
  Waits waits_; float in_ = 1;
  Params p_{kDelay};
  float rate_ = 48000, lp_[2] = {};
  std::vector<float> line_;
  int at_ = 0, delay_ = 1;
};

}  // namespace

std::unique_ptr<Effect> makeEffect(const std::string& t) {
  if (t == "million.eq") return std::make_unique<Eq>();
  if (t == "million.compressor") return std::make_unique<Compressor>();
  if (t == "million.delay") return std::make_unique<Delay>();
  if (t == "million.reverb") return std::make_unique<Reverb>();
  if (t == "million.limiter") return std::make_unique<Limiter>();
  if (t == "million.deesser") return std::make_unique<Deesser>();
  if (t == "million.gate") return std::make_unique<Gate>();
  if (t == "million.heat") return std::make_unique<Heat>();
  if (t == "million.drive") return std::make_unique<Drive>();
  if (t == "million.motion") return std::make_unique<Motion>();
  if (t == "million.wide") return std::make_unique<Wide>();
  if (t == "million.voice") return std::make_unique<Voice>();
  if (t == "million.muffle") return std::make_unique<Muffle>();
  if (t == "million.smash") return std::make_unique<Smash>();
  if (t == "million.shimmer") return std::make_unique<Shimmer>();
  if (t == "million.stack") return std::make_unique<Stack>();
  if (t == "million.rattle") return std::make_unique<Rattle>();
  if (t == "million.chop") return std::make_unique<Chop>();
  if (t == "million.backwards") return std::make_unique<Backwards>();
  if (t == "million.lofi") return std::make_unique<Lofi>();
  if (t == "million.pingpong") return std::make_unique<Repeats<Echo::Ping>>(kPing);
  if (t == "million.tape") return std::make_unique<Repeats<Echo::Tape>>(kTape);
  if (t == "million.slap") return std::make_unique<Repeats<Echo::Slap>>(kSlap);
  if (t == "million.twin") return std::make_unique<Repeats<Echo::Twin>>(kTwin);
  if (t == "million.taps") return std::make_unique<Repeats<Echo::Taps>>(kTaps);
  if (t == "million.drift") return std::make_unique<Repeats<Echo::Drift>>(kDrift);
  if (t == "million.room") return std::make_unique<Space<Place::Room>>(kRoom);
  if (t == "million.plate") return std::make_unique<Space<Place::Plate>>(kPlate);
  if (t == "million.hall") return std::make_unique<Space<Place::Hall>>(kHall);
  if (t == "million.spring") return std::make_unique<Spring>();
  if (t == "million.crush") return std::make_unique<Crush>();
  if (t == "million.rotary") return std::make_unique<Rotary>();
  if (t == "million.ring") return std::make_unique<Ring>();
  if (t == "million.punch") return std::make_unique<Punch>();
  if (t == "million.bands") return std::make_unique<Bands>();
  return nullptr;
}

std::vector<ParamInfo> effectParams(const std::string& t) {
  if (t == "million.eq") return kEq;
  if (t == "million.compressor") return kComp;
  if (t == "million.delay") return kDelay;
  if (t == "million.reverb") return kReverb;
  if (t == "million.limiter") return kLimit;
  if (t == "million.deesser") return kDeess;
  if (t == "million.gate") return kGate;
  if (t == "million.heat") return kHeat;
  if (t == "million.drive") return kDrive;
  if (t == "million.motion") return kMotion;
  if (t == "million.wide") return kWide;
  if (t == "million.voice") return kVoice;
  if (t == "million.muffle") return kMuffle;
  if (t == "million.smash") return kSmash;
  if (t == "million.shimmer") return kShimmer;
  if (t == "million.stack") return kStack;
  if (t == "million.rattle") return kRattle;
  if (t == "million.chop") return kChop;
  if (t == "million.backwards") return kBack;
  if (t == "million.lofi") return kLofi;
  if (t == "million.pingpong") return kPing;
  if (t == "million.tape") return kTape;
  if (t == "million.slap") return kSlap;
  if (t == "million.twin") return kTwin;
  if (t == "million.taps") return kTaps;
  if (t == "million.drift") return kDrift;
  if (t == "million.room") return kRoom;
  if (t == "million.plate") return kPlate;
  if (t == "million.hall") return kHall;
  if (t == "million.spring") return kSpring;
  if (t == "million.crush") return kCrush;
  if (t == "million.rotary") return kRotary;
  if (t == "million.ring") return kRing;
  if (t == "million.punch") return kPunch;
  if (t == "million.bands") return kBands;
  return {};
}

double effectCost(const std::string& type) {
  auto fx = makeEffect(type);
  if (!fx) return 0;
  fx->prepare(48000);
  std::vector<float> x(512);
  uint32_t seed = 1;
  double best = 1e9;
  for (int round = 0; round < 5; ++round) {  // the quickest round is the one nobody interrupted
    double spent = 0;
    for (int k = 0; k < 40; ++k) {
      for (float& v : x) { seed = seed * 1664525u + 1013904223u; v = 0.3f * (float(double(seed) / 2147483648.0) - 1); }
      const auto from = std::chrono::steady_clock::now();
      fx->process(x.data(), 256);
      spent += std::chrono::duration<double>(std::chrono::steady_clock::now() - from).count();
    }
    best = std::min(best, spent);
  }
  return best / (40 * 256 / 48000.0);
}

}  // namespace million
