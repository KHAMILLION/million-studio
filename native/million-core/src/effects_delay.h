// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Everything that repeats. All of them can wait for the voice, so the repeats
// do not stand in its way, and have a setting for how much goes in: turned down,
// nothing new is repeated, but what is inside still rings out. Part of
// effects.cpp, and only read there.

/** Listens whether somebody sings, loud or quiet, and holds the repeats down until a word is over. */
struct Waits {
  float env = 0, most = 0, g = 1; int hold = 0;
  void clear() noexcept { env = most = 0; g = 1; hold = 0; }
  float run(float level, float amount, float rate) noexcept {
    env += (level > env ? 0.02f : 1.0f / (0.06f * rate)) * (level - env);
    most = std::max(env, most * (1 - 0.25f / rate));
    if (env > std::max(0.16f * most, 0.002f)) hold = int(0.05f * rate); else if (hold > 0) --hold;
    const float want = hold > 0 ? 1 - amount : 1;
    g += (want - g) / ((want < g ? 0.012f : 0.14f) * rate);
    return g;
  }
};
/** One pole that lets the low or the high part through. */
struct Pole { float z[2] = {}; float low(float x, int c, float k) noexcept { return z[c] += k * (x - z[c]); } float high(float x, int c, float k) noexcept { return x - low(x, c, k); } void clear() noexcept { z[0] = z[1] = 0; } };

const ParamInfo kDuck = {"duck", 0, 1, 0}, kSend = {"send", 0, 1, 1};
const std::vector<ParamInfo> kPing = {{"timeMs", 20, 1500, 320}, {"feedback", 0, 0.9f, 0.45f}, {"width", 0, 1, 1}, {"mix", 0, 1, 0.3f}, kDuck, kSend};
const std::vector<ParamInfo> kTape = {{"timeMs", 20, 1500, 380}, {"feedback", 0, 0.95f, 0.45f}, {"wobble", 0, 1, 0.3f}, {"warmth", 0, 1, 0.5f}, {"mix", 0, 1, 0.3f}, kDuck, kSend};
const std::vector<ParamInfo> kSlap = {{"timeMs", 30, 250, 110}, {"thick", 0, 1, 0.4f}, {"tone", 0, 1, 0.5f}, {"mix", 0, 1, 0.35f}, kDuck, kSend};
const std::vector<ParamInfo> kTwin = {{"timeMs", 20, 1500, 320}, {"time2Ms", 20, 1500, 480}, {"feedback", 0, 0.9f, 0.3f}, {"mix", 0, 1, 0.3f}, kDuck, kSend};
const std::vector<ParamInfo> kTaps = {{"timeMs", 30, 750, 144}, {"tap1", 0, 1, 0}, {"tap2", 0, 1, 0}, {"tap3", 0, 1, 0.9f}, {"tap4", 0, 1, 0}, {"tap5", 0, 1, 0}, {"tap6", 0, 1, 0.6f}, {"tap7", 0, 1, 0}, {"tap8", 0, 1, 0.4f}, {"feedback", 0, 0.9f, 0}, {"width", 0, 1, 0.6f}, {"mix", 0, 1, 0.4f}, kDuck, kSend};
const std::vector<ParamInfo> kDrift = {{"timeMs", 20, 1500, 320}, {"feedback", 0, 0.95f, 0.6f}, {"rateHz", 0.05f, 4, 0.3f}, {"depth", 0, 1, 0.7f}, {"mix", 0, 1, 0.4f}, kDuck, kSend};

enum class Echo { Ping, Tape, Slap, Twin, Taps, Drift };
template <Echo K>
class Repeats : public Effect {
 public:
  explicit Repeats(const std::vector<ParamInfo>& info) : p_(info), n_(info.size()) {}
  void prepare(int rate) override { rate_ = float(rate); for (auto& p : past_) p.make(int(rate_ * (K == Echo::Taps ? 6.1f : K == Echo::Slap ? 0.5f : 1.7f))); reset(); }
  void reset() override { for (auto& p : past_) p.clear(); waits_.clear(); top_.clear(); low_.clear(); bend_.clear(); slow_ = quick_ = 0; in_ = p_.v[n_ - 1]; time_[0] = length(0); time_[1] = length(1); svf_[0][0] = svf_[0][1] = svf_[1][0] = svf_[1][1] = 0; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  bool alone(bool on) override { alone_ = on; return true; }
  float tailSeconds() const override {
    if (p_.v[n_ - 3] <= 0) return 0;
    if (K == Echo::Slap) return p_.v[0] * 0.0016f;
    const float t = K == Echo::Taps ? p_.v[0] * 0.008f : K == Echo::Twin ? std::max(p_.v[0], p_.v[1]) * 0.001f : p_.v[0] * 0.001f, f = again();
    return std::min(10.0f, f < 0.01f ? t : t * (1 + std::log(0.001f) / std::log(f)));
  }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[n_ - 3], duck = p_.v[n_ - 2], send = p_.v[n_ - 1], fb = again();
    const float want[2] = {length(0), length(1)};
    for (int i = 0; i < frames; ++i) {
      for (int c = 0; c < 2; ++c) time_[c] += 0.0006f * (want[c] - time_[c]);
      in_ += 0.004f * (send - in_);
      const float l = s[2 * i], r = s[2 * i + 1], x[2] = {l * in_, r * in_};
      float y[2];
      if constexpr (K == Echo::Ping) {
        const float a = past_[0].back(time_[0]), b = past_[1].back(time_[0]), side = 0.5f + 0.5f * p_.v[2];
        past_[0].push(0.5f * (x[0] + x[1]) + fb * top_.low(b, 0, 0.55f)); past_[1].push(fb * top_.low(a, 1, 0.55f));
        y[0] = 1.3f * (a * side + b * (1 - side)); y[1] = 1.3f * (b * side + a * (1 - side));
      } else if constexpr (K == Echo::Tape) {
        slow_ += 0.7f / rate_; if (slow_ >= 1) slow_ -= 1;
        quick_ += 5.9f / rate_; if (quick_ >= 1) quick_ -= 1;
        const float wob = p_.v[2], warm = p_.v[3], bend = wob * rate_ * (0.0022f * std::sin(2 * kPi * slow_) + 0.00012f * std::sin(2 * kPi * quick_)), push = 1 + 3 * warm, soft = 0.62f - 0.42f * warm;
        for (int c = 0; c < 2; ++c) {
          const float t = past_[c].back(std::max(2.0f, time_[0] + bend));
          y[c] = low_.high(top_.low(std::tanh(t * push) / push * (1 + 0.3f * warm), c, soft), c, 0.018f);
          past_[c].push(x[c] + fb * y[c]);
        }
      } else if constexpr (K == Echo::Slap) {
        slow_ += 0.9f / rate_; if (slow_ >= 1) slow_ -= 1;
        const float thick = p_.v[1], soft = 0.16f + 0.8f * p_.v[2], m = rate_ * 0.0006f * thick * std::sin(2 * kPi * slow_);
        for (int c = 0; c < 2; ++c) { const float way = c ? -m : m; y[c] = low_.high(top_.low(past_[c].back(time_[0] + way) + thick * 0.7f * past_[c].back(time_[0] * (c ? 1.33f : 1.21f) - way), c, soft), c, 0.02f); past_[c].push(x[c]); }
      } else if constexpr (K == Echo::Twin) {
        for (int c = 0; c < 2; ++c) { y[c] = past_[c].back(time_[c]); past_[c].push(0.5f * (x[0] + x[1]) + 0.5f * (x[c] - x[1 - c]) * 0.5f + fb * top_.low(y[c], c, 0.55f)); y[c] *= 1.2f; }
      } else if constexpr (K == Echo::Taps) {
        y[0] = y[1] = 0;
        const float wide = p_.v[10];
        for (int k = 0; k < 8; ++k) { const float g = tap_[k] += 0.002f * (p_.v[size_t(k + 1)] - tap_[k]); if (g < 1e-4f) continue; const float at = time_[0] * float(k + 1), left = k & 1 ? 1 - wide : 1, right = k & 1 ? 1 : 1 - wide; y[0] += g * left * past_[0].back(at); y[1] += g * right * past_[1].back(at); }
        for (int c = 0; c < 2; ++c) past_[c].push(0.75f * x[c] + 0.25f * x[1 - c] + fb * past_[c].back(time_[0] * 8));
      } else {
        slow_ += p_.v[2] / rate_; if (slow_ >= 1) slow_ -= 1;
        const float depth = p_.v[3], up = 0.5f + 0.5f * std::sin(2 * kPi * slow_ - kPi / 2), hz = 420 * std::exp2(4.2f * (1 - depth + depth * up)), f = std::min(0.9f, 2 * std::sin(kPi * std::min(hz, rate_ * 0.16f) / rate_));
        for (int c = 0; c < 2; ++c) {
          const float t = past_[c].back(time_[0]); auto& z = svf_[c];
          z[0] += f * z[1]; const float h = t - z[0] - 0.55f * z[1]; z[1] += f * h;  // a soft peak where it is
          y[c] = z[0] + 0.35f * z[1];
          past_[c].push(x[c] + fb * std::tanh(y[c]));
        }
      }
      const float g = mix * waits_.run(std::max(std::fabs(l), std::fabs(r)), duck, rate_);
      s[2 * i] = (alone_ ? 0 : l) + g * y[0]; s[2 * i + 1] = (alone_ ? 0 : r) + g * y[1];
    }
  }
 private:
  float length(int c) const noexcept { return p_.v[K == Echo::Twin && c ? 1 : 0] * 0.001f * rate_; }
  float again() const noexcept { return K == Echo::Slap ? 0 : K == Echo::Taps ? p_.v[9] : K == Echo::Twin ? p_.v[2] : p_.v[1]; }
  Params p_; size_t n_; bool alone_ = false; float rate_ = 48000, in_ = 1, time_[2] = {1, 1}, slow_ = 0, quick_ = 0, tap_[8] = {}, svf_[2][2] = {};
  Past past_[2]; Waits waits_; Pole top_, low_, bend_;
};
