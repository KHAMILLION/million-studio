// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Old computers, turning speakers and bells, and two that shape how loud a
// sound is from moment to moment. Part of effects.cpp, and only read there.

const std::vector<ParamInfo> kCrush = {{"smooth", 0, 1, 0}, {"bits", 1, 16, 8}, {"rateHz", 500, 48000, 12000}, {"tone", 0, 1, 1}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kRotary = {{"speed", 0, 2, 0}, {"depth", 0, 1, 0.6f}, {"drive", 0, 1, 0.25f}, {"horn", 0, 1, 0.5f}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kRing = {{"kind", 0, 2, 0}, {"freqHz", 1, 5000, 220}, {"moveHz", 0.05f, 10, 0.5f}, {"move", 0, 1, 0}, {"spread", 0, 1, 0}, {"mix", 0, 1, 0.5f}};
const std::vector<ParamInfo> kPunch = {{"attackDb", -15, 15, 0}, {"bodyDb", -24, 24, 0}, {"levelDb", -24, 12, 0}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kBands = {{"lowAmt", 0, 1, 0.4f}, {"midAmt", 0, 1, 0.4f}, {"highAmt", 0, 1, 0.4f}, {"lowDb", -18, 12, 0}, {"midDb", -18, 12, 0}, {"highDb", -18, 12, 0}, {"lift", 0, 1, 0.2f}, {"speed", 0, 1, 0.5f}, {"lowHz", 60, 600, 160}, {"highHz", 1000, 10000, 3200}, {"listen", 0, 3, 0}, {"mix", 0, 1, 1}};

// Fewer steps of loudness and fewer pictures a second, like the first samplers
// and game machines. Raw leaves the harsh tones in that this makes, Smooth
// takes most of them out.
class Crush : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); tune(); reset(); }
  void reset() override { held_[0] = held_[1] = 0; turn_ = 1; top_.clear(); for (auto& f : soft_) f.clear(); }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) tune(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); if (i == 2) tune(); }
  void process(float* s, int frames) noexcept override {
    const bool soft = p_.v[0] >= 0.5f;
    const float steps = std::exp2(p_.v[1] - 1), each = std::min(1.0f, p_.v[2] / rate_), mix = p_.v[4];
    const float tone = p_.v[3] >= 0.999f ? 1 : std::min(0.95f, 2 * kPi * 400 * std::pow(40.0f, p_.v[3]) / rate_);
    for (int i = 0; i < frames; ++i) {
      turn_ += each;
      const bool take = turn_ >= 1;
      if (take) turn_ -= 1;
      for (int c = 0; c < 2; ++c) {
        const float x = s[2 * i + c];
        const float in = soft ? soft_[1].run(soft_[0].run(x, c), c) : x;
        // Half a step to the side, so silence stays silent and the quietest sound still moves.
        if (take) held_[c] = p_.v[1] >= 15.99f ? in : std::clamp(std::round(in * steps) / steps, -1.5f, 1.5f);
        float y = held_[c];
        if (soft) y = soft_[3].run(soft_[2].run(y, c), c);
        if (tone < 1) y = top_.low(y, c, tone);
        s[2 * i + c] = x + mix * (y - x);
      }
    }
  }
 private:
  void tune() { for (size_t k = 0; k < 4; ++k) soft_[k].lowpass(std::min(20000.0f, 0.42f * p_.v[2]), k & 1 ? 1.3066 : 0.5412, rate_); }
  Params p_{kCrush}; float rate_ = 48000, held_[2] = {}, turn_ = 1; Pole top_; Biquad soft_[4];
};

// A cabinet with a horn and a drum that turn in front of two microphones. They
// are heavy: after a change of speed the horn needs a second and the drum
// several. Slow, Fast, or standing still.
class Rotary : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); for (auto& p : past_) p.make(int(rate_ * 0.01f)); reset(); }
  void reset() override { for (auto& p : past_) p.clear(); low_[0].clear(); low_[1].clear(); horn_ = 0; drum_ = 0.3f; hornHz_ = kHorn[way()]; drumHz_ = kDrum[way()]; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const size_t w = way();
    const float depth = p_.v[1], push = 1 + 6 * p_.v[2], up = std::min(1.0f, 2 * p_.v[3]), down = std::min(1.0f, 2 - 2 * p_.v[3]), mix = p_.v[4], split = 2 * kPi * 800 / rate_;
    const float hornSlow = 1 / ((kHorn[w] > hornHz_ ? 0.45f : 0.7f) * rate_), drumSlow = 1 / ((kDrum[w] > drumHz_ ? 1.8f : 1.3f) * rate_);
    for (int i = 0; i < frames; ++i) {
      hornHz_ += hornSlow * (kHorn[w] - hornHz_); drumHz_ += drumSlow * (kDrum[w] - drumHz_);
      horn_ += hornHz_ / rate_; if (horn_ >= 1) horn_ -= 1;
      drum_ -= drumHz_ / rate_; if (drum_ < 0) drum_ += 1;
      const float l = s[2 * i], r = s[2 * i + 1], m = 0.5f * (l + r), hot = std::tanh(m * push) / (1 + 0.55f * (push - 1));
      const float deep = low_[1].low(low_[0].low(hot, 0, split), 0, split), high = hot - deep;
      past_[0].push(high); past_[1].push(deep);
      float y[2];
      for (int c = 0; c < 2; ++c) {
        const float a = std::cos(2 * kPi * (horn_ + (c ? 0.27f : 0.0f))), b = std::cos(2 * kPi * (drum_ + (c ? 0.27f : 0.0f)));
        // Nearer is earlier, louder and brighter.
        const float h = past_[0].back(rate_ * (0.0007f - 0.00042f * depth * a)), d = past_[1].back(rate_ * (0.0007f - 0.00016f * depth * b));
        const float dull = low_[2].low(h, c, 0.35f + 0.65f * (1 - depth * 0.5f * (1 - a)));
        y[c] = 1.35f * up * dull * (1 - depth * 0.42f * (1 - a)) + 1.1f * down * d * (1 - depth * 0.24f * (1 - b));
      }
      s[2 * i] = l + mix * (y[0] - l); s[2 * i + 1] = r + mix * (y[1] - r);
    }
  }
 private:
  static constexpr float kHorn[3] = {0.83f, 6.7f, 0}, kDrum[3] = {0.67f, 5.7f, 0};
  size_t way() const noexcept { return size_t(std::lround(p_.v[0])); }
  Params p_{kRotary}; float rate_ = 48000, horn_ = 0, drum_ = 0.3f, hornHz_ = 0.83f, drumHz_ = 0.67f; Past past_[2]; Pole low_[3];
};

// Ring multiplies the sound with a tone, which turns a voice into a bell or a
// robot of the fifties. Up and Down move every part of it by the same number of
// hertz, so nothing fits together any more, or only a hair, like a slow swirl.
class Ring : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); reset(); }
  void reset() override { for (auto& h : half_) h = {}; turn_[0] = turn_[1] = 0; move_ = 0; hz_ = p_.v[1]; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const int kind = int(std::lround(p_.v[0]));
    const float mix = p_.v[5], apart = 1 + 0.06f * p_.v[4], add = p_.v[4] * 0.6f;
    for (int i = 0; i < frames; ++i) {
      hz_ += 0.002f * (p_.v[1] - hz_);
      move_ += p_.v[2] / rate_; if (move_ >= 1) move_ -= 1;
      const float hz = hz_ * (p_.v[3] > 0 ? std::exp2(1.5f * p_.v[3] * std::sin(2 * kPi * move_)) : 1);
      for (int c = 0; c < 2; ++c) {
        float& t = turn_[c];
        t += std::min(0.45f, (c ? hz * apart + add : hz) / rate_); if (t >= 1) t -= 1;
        const float x = s[2 * i + c], si = std::sin(2 * kPi * t), co = std::cos(2 * kPi * t);
        float y;
        if (kind == 0) y = 1.35f * x * si;
        else { float re, im; half_[c].run(x, re, im); y = kind == 1 ? re * co + im * si : re * co - im * si; }
        s[2 * i + c] = x + mix * (y - x);
      }
    }
  }
 private:
  // Two rows of filters whose outputs are a quarter turn apart at every tone (after Olli Niemitalo).
  struct Half {
    float z[2][4][4] = {}, late = 0;
    void run(float x, float& re, float& im) noexcept {
      static constexpr float kA[2][4] = {{0.6923878f, 0.9360654322959f, 0.9882295226860f, 0.9987488452737f}, {0.4021921162426f, 0.8561710882420f, 0.9722909545651f, 0.9952884791278f}};
      float o[2];
      for (int p = 0; p < 2; ++p) {
        float v = x;
        for (int k = 0; k < 4; ++k) { float* q = z[p][k]; const float a = kA[p][k] * kA[p][k], y = a * (v + q[3]) - q[1]; q[1] = q[0]; q[0] = v; q[3] = q[2]; q[2] = y; v = y; }
        o[p] = v;
      }
      re = late; late = o[0]; im = o[1];
    }
  } half_[2];
  Params p_{kRing}; float rate_ = 48000, turn_[2] = {}, move_ = 0, hz_ = 220;
};

// Finds the hits by how fast a sound rises, not by how loud it is, so a quiet
// one is shaped like a loud one. Attack moves the first moment of it, Body what
// rings on afterwards.
class Punch : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); reset(); }
  void reset() override { quick_ = slow_ = held_ = fall_ = 0; gain_ = 0; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const float attack = p_.v[0], body = p_.v[1], level = std::exp(p_.v[2] * 0.11512925f), mix = p_.v[3];
    const float up = ms(0.4f), late = ms(18), down = ms(70), long_ = ms(420), ease = ms(1.2f);
    for (int i = 0; i < frames; ++i) {
      const float a = std::max({std::fabs(s[2 * i]), std::fabs(s[2 * i + 1]), 1e-5f});
      quick_ += (a > quick_ ? up : down) * (a - quick_);
      slow_ += (a > slow_ ? late : down) * (a - slow_);
      held_ += (a > held_ ? up : long_) * (a - held_);
      fall_ += (a > fall_ ? up : down) * (a - fall_);
      // How far the quick look is ahead of the slow one, in dB.
      const float hit = std::clamp(8.685890f * std::log((quick_ + 1e-5f) / (slow_ + 1e-5f)), 0.0f, 14.0f), rest = std::clamp(8.685890f * std::log((held_ + 1e-5f) / (fall_ + 1e-5f)), 0.0f, 20.0f);
      const float want = held_ < 0.0004f ? 0 : attack * std::min(1.0f, hit / 9) + body * std::min(1.0f, rest / 14);
      gain_ += ease * (want - gain_);
      const float g = 1 + mix * (std::exp(gain_ * 0.11512925f) * level - 1);
      s[2 * i] *= g; s[2 * i + 1] *= g;
      most_ = std::min(most_, gain_);
    }
  }
  float reduction() noexcept override { const float m = most_; most_ = 0; return std::min(0.0f, m); }
 private:
  float ms(float t) const noexcept { return 1 - std::exp(-1.0f / (rate_ * t * 0.001f)); }
  Params p_{kPunch}; float rate_ = 48000, quick_ = 0, slow_ = 0, held_ = 0, fall_ = 0, gain_ = 0, most_ = 0;
};

// Deep, middle and high are held on their own, so a kick does not pull the
// voice down with it. Lift brings up what is quiet instead of only turning
// down what is loud. Without any of it, the three add up to the sound that came in.
class Bands : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { for (auto& f : low_) f.clear(); for (auto& f : high_) f.clear(); for (auto& b : band_) b = {}; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); if (i >= 7 && i <= 9) update(); }
  void process(float* s, int frames) noexcept override {
    static constexpr float kFrom[3] = {-24, -27, -34};
    const float lift = p_.v[6], quick = p_.v[7], mix = p_.v[11];
    const int only = int(std::lround(p_.v[10]));
    for (int i = 0; i < frames; ++i) {
      float x[3][2];
      for (int c = 0; c < 2; ++c) {
        const float in = s[2 * i + c], l = low_[1].run(low_[0].run(in, c), c), rest = low_[3].run(low_[2].run(in, c), c);
        // The deep part goes through the second cut as well, so all three are late by the same amount.
        const float h = high_[1].run(high_[0].run(rest, c), c), m = high_[3].run(high_[2].run(rest, c), c), d = high_[5].run(high_[4].run(l, c), c) + high_[7].run(high_[6].run(l, c), c);
        x[0][c] = d; x[1][c] = m; x[2][c] = h;
      }
      float y[2] = {0, 0}, most = 0;
      for (size_t b = 0; b < 3; ++b) {
        Hold& z = band_[b];
        const float a = std::max(std::fabs(x[b][0]), std::fabs(x[b][1])), slower = b == 0 ? 2.0f : b == 1 ? 1.0f : 0.6f;
        const float up = rise_ / slower, down = fall_ / slower;
        z.level += (a > z.level ? up : down) * (a - z.level);
        if ((i & 7) == 0) {
          const float db = 8.685890f * std::log(z.level + 1e-6f), over = db - kFrom[b], amount = p_.v[b];
          float want = over > 0 ? -over * (amount * 0.8f) : 0;
          // Quiet parts come up, but what is nearly silent is left alone.
          if (over < 0) want += lift * std::min(1.0f, amount * 2) * std::min(12.0f, -over * 0.6f) * std::clamp((db + 72) / 14, 0.0f, 1.0f);
          z.goal = want + amount * 7 * (b == 2 ? 0.8f : 1.0f) + p_.v[3 + b];
          z.down = std::min(0.0f, want);
        }
        z.gain += (0.01f + 0.05f * quick) * (z.goal - z.gain);
        const float g = std::exp(z.gain * 0.11512925f);
        if (only == 0 || only == int(b) + 1) { y[0] += x[b][0] * g; y[1] += x[b][1] * g; }
        most = std::min(most, z.down);
      }
      most_ = std::min(most_, most);
      const float blend = only ? 1 : mix;
      for (int c = 0; c < 2; ++c) { const float all = x[0][c] + x[1][c] + x[2][c]; s[2 * i + c] = all + blend * (y[c] - all); }
    }
  }
  float reduction() noexcept override { const float m = most_; most_ = 0; return m; }
 private:
  struct Hold { float level = 0, gain = 0, goal = 0, down = 0; };
  void update() {
    for (int k = 0; k < 2; ++k) { low_[size_t(k)].lowpass(p_.v[8], 0.7071, rate_); low_[size_t(2 + k)].highpass(p_.v[8], 0.7071, rate_); }
    for (int k = 0; k < 2; ++k) { high_[size_t(k)].highpass(p_.v[9], 0.7071, rate_); high_[size_t(2 + k)].lowpass(p_.v[9], 0.7071, rate_); high_[size_t(4 + k)].highpass(p_.v[9], 0.7071, rate_); high_[size_t(6 + k)].lowpass(p_.v[9], 0.7071, rate_); }
    const float q = p_.v[7];
    rise_ = 1 - std::exp(-1.0f / (rate_ * 0.001f * 30 * std::pow(0.05f, q))); fall_ = 1 - std::exp(-1.0f / (rate_ * 0.001f * 360 * std::pow(0.15f, q)));
  }
  Params p_{kBands}; float rate_ = 48000, rise_ = 0, fall_ = 0, most_ = 0;
  std::array<Biquad, 4> low_; std::array<Biquad, 8> high_; std::array<Hold, 3> band_;
};
