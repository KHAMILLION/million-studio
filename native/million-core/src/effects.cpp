// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/effects.h"

#include <algorithm>
#include <array>
#include <cmath>

namespace million {
namespace {
constexpr float kPi = 3.14159265358979f;

// One table per effect is the only place its settings are defined.
const std::vector<ParamInfo> kEq = {
    {"lowCutHz", 20, 400, 80}, {"lowGainDb", -18, 18, 0}, {"midHz", 200, 8000, 2500},
    {"midGainDb", -18, 18, 0}, {"midQ", 0.3f, 6, 1}, {"highGainDb", -18, 18, 0}};
const std::vector<ParamInfo> kComp = {
    {"thresholdDb", -60, 0, -18}, {"ratio", 1, 20, 3}, {"attackMs", 0.1f, 200, 10},
    {"releaseMs", 10, 2000, 120}, {"makeupDb", 0, 24, 3}};
const std::vector<ParamInfo> kDelay = {
    {"timeMs", 20, 1500, 320}, {"feedback", 0, 0.9f, 0.3f}, {"mix", 0, 1, 0.2f}};
const std::vector<ParamInfo> kReverb = {
    {"decaySec", 0.2f, 8, 1.6f}, {"damping", 0, 1, 0.4f}, {"mix", 0, 1, 0.2f}};

const std::vector<ParamInfo> kLimit = {
    {"gainDb", -24, 24, 0}, {"ceilingDb", -12, 0, -1}, {"releaseMs", 10, 1000, 150}};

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

class Eq : public Effect {
 public:
  void prepare(int rate) override { rate_ = rate; update(); reset(); }
  void reset() override { for (auto& f : f_) f.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    for (int i = 0; i < frames * 2; ++i) {
      float x = s[i];
      for (auto& f : f_) x = f.run(x, i & 1);
      s[i] = x;
    }
  }
 private:
  void update() {
    f_[0].highpass(p_.v[0], 0.7071, rate_);
    f_[1].shelf(160, p_.v[1], rate_, false);
    f_[2].peak(p_.v[2], p_.v[4], p_.v[3], rate_);
    f_[3].shelf(7000, p_.v[5], rate_, true);
  }
  Params p_{kEq};
  double rate_ = 48000;
  std::array<Biquad, 4> f_;
};

// Feed-forward compressor with a 6 dB soft knee. Both channels share one
// detector, so the stereo image does not move.
class Compressor : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { gainDb_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float T = p_.v[0], slope = 1.0f / p_.v[1] - 1.0f, knee = 6.0f, makeup = p_.v[4];
    for (int i = 0; i < frames; ++i) {
      const float level = 20.0f * std::log10(std::max({std::fabs(s[2 * i]), std::fabs(s[2 * i + 1]), 1e-6f}));
      const float over = level - T;
      float target = 0;
      if (2 * over > knee) target = slope * over;
      else if (2 * over > -knee) target = slope * (over + knee / 2) * (over + knee / 2) / (2 * knee);
      const float c = target < gainDb_ ? attack_ : release_;
      gainDb_ = target + c * (gainDb_ - target);
      const float g = std::exp((gainDb_ + makeup) * 0.11512925f);
      s[2 * i] *= g; s[2 * i + 1] *= g;
    }
  }
 private:
  void update() {
    attack_ = std::exp(-1.0f / (rate_ * p_.v[2] * 0.001f));
    release_ = std::exp(-1.0f / (rate_ * p_.v[3] * 0.001f));
  }
  Params p_{kComp};
  float rate_ = 48000, attack_ = 0, release_ = 0, gainDb_ = 0;
};

class Delay : public Effect {
 public:
  void prepare(int rate) override {
    rate_ = float(rate);
    line_.assign(size_t(rate_ * 1.6f) * 2, 0.0f);
    update(); reset();
  }
  void reset() override { std::fill(line_.begin(), line_.end(), 0.0f); at_ = 0; lp_[0] = lp_[1] = 0; }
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
      for (int c = 0; c < 2; ++c) {
        const float echo = line_[size_t(r * 2 + c)], x = s[2 * i + c];
        lp_[c] += 0.6f * (echo - lp_[c]);  // repeats get gently darker
        line_[size_t(at_ * 2 + c)] = x + lp_[c] * p_.v[1];
        s[2 * i + c] = x + echo * p_.v[2];
      }
      if (++at_ == size) at_ = 0;
    }
  }
 private:
  void update() { delay_ = std::max(1, int(p_.v[0] * 0.001f * rate_)); }
  Params p_{kDelay};
  float rate_ = 48000, lp_[2] = {};
  std::vector<float> line_;
  int at_ = 0, delay_ = 1;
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
      s[2 * i] += w[0] * wet; s[2 * i + 1] += w[1] * wet;
    }
  }
 private:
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
// heard and has turned down by then, evenly, so nothing is ever cut off.
class Limiter : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { line_.fill(0); need_.fill(1); way_.fill(1); sum_ = kAhead; env_ = 1; at_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    for (int i = 0; i < frames; ++i) {
      const float l = s[2 * i] * drive_, r = s[2 * i + 1] * drive_, top = std::max(std::fabs(l), std::fabs(r));
      need_[at_] = top > ceiling_ ? ceiling_ / top : 1.0f;
      line_[2 * at_] = l; line_[2 * at_ + 1] = r;
      const float held = *std::min_element(need_.begin(), need_.end());
      env_ = std::min(held, env_ + release_ * (1 - env_));
      sum_ += double(env_) - double(way_[at_]); way_[at_] = env_;
      at_ = (at_ + 1) % kAhead;  // now the oldest one, 63 samples back
      const float g = float(sum_ / kAhead);
      s[2 * i] = std::clamp(line_[2 * at_] * g, -ceiling_, ceiling_); s[2 * i + 1] = std::clamp(line_[2 * at_ + 1] * g, -ceiling_, ceiling_);
    }
  }
 private:
  static constexpr size_t kAhead = 64;
  void update() {
    drive_ = std::pow(10.0f, p_.v[0] / 20); ceiling_ = std::pow(10.0f, p_.v[1] / 20);
    release_ = 1 - std::exp(-1.0f / (rate_ * p_.v[2] * 0.001f));
  }
  Params p_{kLimit};
  float rate_ = 48000, drive_ = 1, ceiling_ = 1, release_ = 0, env_ = 1;
  std::array<float, kAhead * 2> line_{};
  std::array<float, kAhead> need_{}, way_{};
  double sum_ = kAhead;
  size_t at_ = 0;
};
}  // namespace

std::unique_ptr<Effect> makeEffect(const std::string& t) {
  if (t == "million.eq") return std::make_unique<Eq>();
  if (t == "million.compressor") return std::make_unique<Compressor>();
  if (t == "million.delay") return std::make_unique<Delay>();
  if (t == "million.reverb") return std::make_unique<Reverb>();
  if (t == "million.limiter") return std::make_unique<Limiter>();
  return nullptr;
}

std::vector<ParamInfo> effectParams(const std::string& t) {
  if (t == "million.eq") return kEq;
  if (t == "million.compressor") return kComp;
  if (t == "million.delay") return kDelay;
  if (t == "million.reverb") return kReverb;
  if (t == "million.limiter") return kLimit;
  return {};
}

}  // namespace million
