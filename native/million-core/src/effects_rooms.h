// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Four places to stand in: a small room, a plate of steel, a great hall and a
// pair of springs. Each is built the way the real thing rings, not one reverb
// with other numbers. Part of effects.cpp, and only read there.

const ParamInfo kPre = {"preMs", 0, 250, 0}, kLowCut = {"lowCutHz", 20, 1000, 120};
const std::vector<ParamInfo> kRoom = {{"size", 0, 1, 0.4f}, {"decaySec", 0.1f, 3, 0.6f}, {"close", 0, 1, 0.5f}, {"damping", 0, 1, 0.45f}, {"mix", 0, 1, 0.25f}, kPre, kLowCut, kDuck};
const std::vector<ParamInfo> kPlate = {{"decaySec", 0.3f, 8, 1.8f}, {"damping", 0, 1, 0.25f}, {"width", 0, 1, 1}, {"mix", 0, 1, 0.22f}, {"preMs", 0, 250, 15}, {"lowCutHz", 20, 1000, 200}, kDuck};
const std::vector<ParamInfo> kHall = {{"size", 0, 1, 0.6f}, {"decaySec", 0.8f, 15, 3}, {"move", 0, 1, 0.35f}, {"damping", 0, 1, 0.45f}, {"mix", 0, 1, 0.2f}, {"preMs", 0, 250, 30}, {"lowCutHz", 20, 1000, 160}, kDuck};
const std::vector<ParamInfo> kSpring = {{"decaySec", 0.5f, 6, 2.2f}, {"bounce", 0, 1, 0.6f}, {"damping", 0, 1, 0.4f}, {"mix", 0, 1, 0.3f}, {"preMs", 0, 250, 0}, {"lowCutHz", 20, 1000, 150}, kDuck};

/** Lets every tone through equally loud, but not at the same moment: one click becomes many. */
struct Smear {
  std::vector<float> v; int at = 0;
  void make(int frames) { v.assign(size_t(std::max(1, frames)), 0.0f); at = 0; }
  void clear() noexcept { std::fill(v.begin(), v.end(), 0.0f); at = 0; }
  float run(float x, float g) noexcept { float& z = v[size_t(at)]; const float y = z - g * x; z = x + g * y; if (++at == int(v.size())) at = 0; return y; }
};

enum class Place { Room, Plate, Hall };
template <Place K>
class Space : public Effect {
 public:
  explicit Space(const std::vector<ParamInfo>& info) : p_(info) {}
  void prepare(int rate) override {
    rate_ = float(rate);
    for (auto& p : pre_) p.make(int(rate_ * 0.26f));
    for (size_t k = 0; k < 8; ++k) { line_[k].make(int(kLong[k] * 0.001f * rate_ * 1.9f) + 64); inner_[k].make(int(kInner[k] * 0.001f * rate_)); }
    for (size_t k = 0; k < 8; ++k) spread_[k].make(int(kSpread[k] * 0.001f * rate_));
    if (K == Place::Room) for (auto& e : early_) e.make(int(rate_ * 0.09f));
    tune(); reset();
  }
  void reset() override {
    for (auto& p : pre_) p.clear();
    for (size_t k = 0; k < 8; ++k) { line_[k].clear(); inner_[k].clear(); spread_[k].clear(); damp_[k] = 0; long_[k] = want_[k]; }
    for (auto& e : early_) e.clear();
    cut_.clear(); waits_.clear(); pre0_ = preWant(); turn_ = 0;
  }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) tune(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); tune(); }
  bool alone(bool on) override { alone_ = on; return true; }
  float tailSeconds() const override { return p_.v[kMix] > 0 ? p_.v[kDecay] + 0.25f : 0; }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[kMix], duck = p_.v[p_.v.size() - 1], low = std::min(0.5f, 2 * kPi * p_.v[p_.v.size() - 2] / rate_), soft = 1 - std::pow(p_.v[kDamp], 0.6f) * (K == Place::Hall ? 0.86f : 0.8f);
    const float g1 = K == Place::Plate ? 0.72f : 0.62f, g2 = K == Place::Plate ? 0.6f : 0.5f, gi = K == Place::Room ? 0.4f : 0.55f, preGoal = preWant();
    const float move = K == Place::Hall ? p_.v[2] * 0.00055f * rate_ : K == Place::Plate ? 0.00009f * rate_ : 0;
    const float wide = K == Place::Plate ? p_.v[2] : 1, close = K == Place::Room ? p_.v[2] : 0, far = K == Place::Room ? std::min(1.0f, 1.6f * (1 - close)) : 1;
    for (int i = 0; i < frames; ++i) {
      const float l = s[2 * i], r = s[2 * i + 1];
      pre0_ += 0.0004f * (preGoal - pre0_);
      pre_[0].push(cut_.high(l, 0, low)); pre_[1].push(cut_.high(r, 1, low));
      const float in[2] = {pre_[0].back(pre0_), pre_[1].back(pre0_)};
      // The first walls: a few clear echoes that tell how big the place is.
      float e[2] = {0, 0};
      if constexpr (K == Place::Room) {
        early_[0].push(in[0]); early_[1].push(in[1]);
        const float big = (0.45f + 1.1f * p_.v[0]) * 0.001f * rate_;
        for (size_t k = 0; k < 7; ++k) { e[0] += kWallGain[k] * (k & 1 ? early_[1] : early_[0]).back(kWallL[k] * big); e[1] += kWallGain[k] * (k & 1 ? early_[0] : early_[1]).back(kWallR[k] * big); }
      }
      // Smeared, so the rest begins dense and has no grain.
      float a = in[0], b = in[1];
      if constexpr (K == Place::Plate) { const float m = 0.5f * (a + b); a = m + 0.5f * (a - m); b = m + 0.5f * (b - m); }
      a = spread_[1].run(spread_[0].run(a, g1), g1); b = spread_[3].run(spread_[2].run(b, g1), g1);
      a = spread_[5].run(spread_[4].run(a, g2), g2); b = spread_[7].run(spread_[6].run(b, g2), g2);
      if (move > 0) { turn_ += (K == Place::Hall ? 0.41f : 0.9f) / rate_; if (turn_ >= 1) turn_ -= 1; }
      float o[8], sum = 0;
      for (size_t k = 0; k < 8; ++k) {
        long_[k] += 0.0003f * (want_[k] - long_[k]);
        float at = long_[k];
        if (move > 0 && k < 4) { const float t = turn_ + 0.25f * float(k), w = t - float(int(t)); at += move * (w < 0.5f ? 16 * w * (0.5f - w) : -16 * (w - 0.5f) * (1 - w)); }
        const float v = line_[k].back(at);
        damp_[k] += soft * (v - damp_[k]);
        o[k] = inner_[k].run(damp_[k], gi) * g_[k];
        sum += o[k];
      }
      sum *= 0.25f;
      float w[2] = {0, 0};
      for (size_t k = 0; k < 8; ++k) { line_[k].push((k & 1 ? b : a) * 0.5f + o[k] - sum); w[k & 1] += (k & 2) ? -o[k] : o[k]; }
      float y[2] = {w[0] * far * kLoud + 0.9f * close * e[0], w[1] * far * kLoud + 0.9f * close * e[1]};
      if (wide < 1) { const float m = 0.5f * (y[0] + y[1]), d = 0.5f * (y[0] - y[1]) * wide; y[0] = m + d; y[1] = m - d; }
      const float g = mix * waits_.run(std::max(std::fabs(l), std::fabs(r)), duck, rate_);
      s[2 * i] = (alone_ ? 0 : l) + g * y[0]; s[2 * i + 1] = (alone_ ? 0 : r) + g * y[1];
    }
  }
 private:
  static constexpr size_t kDecay = K == Place::Plate ? 0 : 1, kDamp = K == Place::Plate ? 1 : 3, kMix = K == Place::Plate ? 3 : 4;
  static constexpr float kLoud = K == Place::Room ? 1.25f : K == Place::Plate ? 1.35f : 1.5f;
  // Milliseconds. None of them fits into another, so no tone is favoured.
  static constexpr float kLong[8] = {K == Place::Room ? 9.3f : K == Place::Plate ? 17.1f : 37.7f, K == Place::Room ? 11.1f : K == Place::Plate ? 20.9f : 43.1f, K == Place::Room ? 13.7f : K == Place::Plate ? 24.3f : 49.9f, K == Place::Room ? 15.9f : K == Place::Plate ? 27.7f : 55.3f,
                                     K == Place::Room ? 18.3f : K == Place::Plate ? 31.9f : 62.1f, K == Place::Room ? 20.9f : K == Place::Plate ? 36.1f : 68.9f, K == Place::Room ? 23.1f : K == Place::Plate ? 41.3f : 76.7f, K == Place::Room ? 26.3f : K == Place::Plate ? 46.7f : 84.1f};
  static constexpr float kInner[8] = {2.3f, 2.9f, 3.7f, 4.3f, 5.3f, 6.1f, 7.3f, 8.9f};
  static constexpr float kSpread[8] = {4.77f, 3.59f, 4.91f, 3.41f, 12.73f, 9.31f, 11.97f, 8.83f};
  static constexpr float kWallL[7] = {5.1f, 9.7f, 14.9f, 21.3f, 29.7f, 38.1f, 49.3f}, kWallR[7] = {6.7f, 8.3f, 17.1f, 19.7f, 32.3f, 36.1f, 53.9f}, kWallGain[7] = {0.9f, 0.62f, 0.7f, 0.5f, 0.46f, 0.36f, 0.28f};
  float preWant() const noexcept { return p_.v[p_.v.size() - 3] * 0.001f * rate_ + 1; }
  void tune() noexcept {
    const float big = K == Place::Room ? 0.5f + 1.3f * p_.v[0] : K == Place::Hall ? 0.6f + 0.8f * p_.v[0] : 1;
    for (size_t k = 0; k < 8; ++k) { want_[k] = kLong[k] * big * 0.001f * rate_; g_[k] = std::pow(10.0f, -3.0f * (want_[k] + kInner[k] * 0.001f * rate_) / (p_.v[kDecay] * rate_)); }
  }
  Params p_; bool alone_ = false; float rate_ = 48000, pre0_ = 1, turn_ = 0;
  Past pre_[2], line_[8], early_[2]; Smear inner_[8], spread_[8]; Pole cut_; Waits waits_;
  float long_[8] = {}, want_[8] = {}, g_[8] = {}, damp_[8] = {};
};

// Two springs for each side. In a spring the deep part of a sound runs ahead of
// the high part, or behind it, and each way back it is torn further apart. That
// is the "boing". Made from a long row of filters that only delay (after
// Välimäki, Parker and Abel, 2010), inside the way the sound runs to and fro.
class Spring : public Effect {
 public:
  void prepare(int rate) override {
    rate_ = float(rate);
    for (auto& p : pre_) p.make(int(rate_ * 0.26f));
    for (auto& c : coil_) { c.way.make(int(rate_ * 0.07f)); c.row.assign(size_t(kStages * kStretch), 0.0f); }
    tune(); reset();
  }
  void reset() override { for (auto& p : pre_) p.clear(); for (auto& c : coil_) { c.way.clear(); std::fill(c.row.begin(), c.row.end(), 0.0f); c.at = 0; c.low = c.low2 = c.back = 0; } cut_.clear(); top_.clear(); waits_.clear(); pre0_ = want(); shake_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) tune(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); tune(); }
  bool alone(bool on) override { alone_ = on; return true; }
  float tailSeconds() const override { return p_.v[3] > 0 ? p_.v[0] + 0.25f : 0; }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[3], duck = p_.v[6], low = std::min(0.5f, 2 * kPi * p_.v[5] / rate_), goal = want(), soft = 0.5f - 0.38f * p_.v[2];
    for (int i = 0; i < frames; ++i) {
      const float l = s[2 * i], r = s[2 * i + 1];
      pre0_ += 0.0004f * (goal - pre0_);
      pre_[0].push(cut_.high(l, 0, low)); pre_[1].push(cut_.high(r, 1, low));
      const float in[2] = {pre_[0].back(pre0_), pre_[1].back(pre0_)};
      shake_ += 1.7f / rate_; if (shake_ >= 1) shake_ -= 1;
      float y[2] = {0, 0};
      for (size_t k = 0; k < 4; ++k) {
        Coil& c = coil_[k];
        const float m = 0.7f * in[k & 1] + 0.3f * in[1 - (k & 1)];
        float x = m + c.g * c.way.back(c.length + 2.2f * std::sin(2 * kPi * (shake_ + 0.25f * float(k))));
        x = torn(c, x);
        c.low += soft * (x - c.low); c.low2 += soft * (c.low - c.low2);
        c.way.push(c.low2 - c.back); c.back += 0.004f * (c.low2 - c.back);
        y[k & 1] += k & 2 ? -c.low2 : c.low2;
      }
      const float g = 1.45f * mix * waits_.run(std::max(std::fabs(l), std::fabs(r)), duck, rate_);
      s[2 * i] = (alone_ ? 0 : l) + g * y[0]; s[2 * i + 1] = (alone_ ? 0 : r) + g * y[1];
    }
  }
 private:
  static constexpr int kStages = 40, kStretch = 4;
  struct Coil { Past way; std::vector<float> row; int at = 0; float low = 0, low2 = 0, back = 0, g = 0, length = 1000; };
  float torn(Coil& c, float x) noexcept {
    const float a = bend_;
    float* z = c.row.data() + c.at;
    for (int k = 0; k < kStages; ++k) { const float old = z[k * kStretch], y = a * x + old; z[k * kStretch] = x - a * y; x = y; }
    if (++c.at == kStretch) c.at = 0;
    return x;
  }
  float want() const noexcept { return p_.v[4] * 0.001f * rate_ + 1; }
  void tune() noexcept {
    static constexpr float kWays[4] = {33.1f, 37.9f, 41.3f, 46.9f};
    bend_ = 0.28f + 0.42f * p_.v[1];
    const float in = float(kStages * kStretch) * (1 - bend_) / (1 + bend_);
    for (size_t k = 0; k < 4; ++k) { coil_[k].length = kWays[k] * 0.001f * rate_; coil_[k].g = -std::min(0.97f, std::pow(10.0f, -3.0f * (coil_[k].length + in) / (p_.v[0] * rate_))); }
  }
  Params p_{kSpring}; bool alone_ = false; float rate_ = 48000, pre0_ = 1, bend_ = 0.5f, shake_ = 0;
  Past pre_[2]; Coil coil_[4]; Pole cut_, top_; Waits waits_;
};
