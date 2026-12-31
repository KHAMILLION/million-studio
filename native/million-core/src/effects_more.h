// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Effects for voices that should not sound like the singer in the room: other
// voices, layers, broken speakers, backwards, far away. Part of effects.cpp,
// and only read there.

const std::vector<ParamInfo> kVoice = {{"mode", 0, 2, 0}, {"pitch", -12, 12, 0}, {"formant", -12, 12, 0}, {"drive", 0, 1, 0}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kMuffle = {{"sweep", -1, 1, -0.5f}, {"edge", 0, 1, 0.15f}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kSmash = {{"push", 0, 1, 0.5f}, {"fuzz", 0, 1, 0.5f}, {"tone", 0, 1, 0.6f}, {"levelDb", -24, 12, 0}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kShimmer = {{"decaySec", 0.5f, 12, 4}, {"shine", 0, 1, 0.5f}, {"freeze", 0, 1, 0}, {"mix", 0, 1, 0.35f}};
const std::vector<ParamInfo> kStack = {{"voices", 2, 16, 6}, {"loose", 0, 1, 0.4f}, {"width", 0, 1, 0.9f}, {"mix", 0, 1, 0.6f}};
const std::vector<ParamInfo> kRattle = {{"rateHz", 0.5f, 60, 12}, {"hard", 0, 1, 0.8f}, {"depth", 0, 1, 1}, {"width", 0, 1, 0}};
const std::vector<ParamInfo> kChop = {{"timeMs", 30, 1000, 125}, {"wild", 0, 1, 0.5f}, {"jump", 0, 1, 0.3f}, {"length", 0.1f, 1, 0.6f}, {"mix", 0, 1, 1}};
const std::vector<ParamInfo> kBack = {{"timeMs", 60, 2000, 400}, {"repeat", 0, 0.9f, 0}, {"mix", 0, 1, 0.5f}};
const std::vector<ParamInfo> kLofi = {{"age", 0, 1, 0.5f}, {"wobble", 0, 1, 0.3f}, {"dust", 0, 1, 0.2f}, {"mix", 0, 1, 1}};

struct Dice { uint32_t x = 2463534242u; float next() noexcept { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return float(x) * 2.3283064e-10f; } };  // 0 to 1, the same every time

/** Sound of the last moments, read anywhere between the samples. */
struct Past {
  std::vector<float> v; int at = 0, size = 1;
  void make(int frames) { size = 1; while (size < frames) size <<= 1; v.assign(size_t(size), 0.0f); at = 0; }
  void clear() noexcept { std::fill(v.begin(), v.end(), 0.0f); at = 0; }
  void push(float x) noexcept { v[size_t(at)] = x; at = (at + 1) & (size - 1); }
  float back(int n) const noexcept { return v[size_t((at - 1 - n) & (size - 1))]; }  // 0 is the newest
  float back(float n) const noexcept {
    const int w = int(n); const float f = n - float(w), a = back(std::max(0, w - 1)), b = back(w), c = back(w + 1), d = back(w + 2);
    const float c1 = 0.5f * (c - a), c2 = a - 2.5f * b + 2 * c - 0.5f * d, c3 = 0.5f * (d - a) + 1.5f * (b - c);
    return ((c3 * f + c2) * f + c1) * f + b;
  }
};

// Another voice out of the same one. Each swing of the voice is cut out on its
// own and laid down again closer together or further apart (pitch-synchronous
// overlap and add). The pitch and the size of the throat can go separate ways.
// Mode 0 moves the pitch, 1 puts it on the nearest half tone, 2 holds one note:
// middle C, moved by Pitch.
class Voice : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); in_.make(8192); out_.assign(8192, 0.0f); slow_.assign(size_t(kBuf), 0.0f); reset(); }
  void reset() override { in_.clear(); std::fill(out_.begin(), out_.end(), 0.0f); std::fill(slow_.begin(), slow_.end(), 0.0f); read_ = 0; now_ = 0; next_ = 0; mark_ = 0; period_ = rate_ / 200; heard_ = false; left_ = 0; wait_ = 0; smooth_[0] = smooth_[1] = 0; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  float tailSeconds() const override { return 0.05f; }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[4], push = 1 + 9 * p_.v[3], calm = 1 / std::pow(push, 0.7f);
    const int mask = int(out_.size()) - 1;
    for (int i = 0; i < frames; ++i) {
      const float x = 0.5f * (s[2 * i] + s[2 * i + 1]);
      in_.push(x); ++now_;
      smooth_[0] += 0.28f * (x - smooth_[0]); smooth_[1] += 0.28f * (smooth_[0] - smooth_[1]);
      if (++left_ == 4) { left_ = 0; std::copy(slow_.begin() + 1, slow_.end(), slow_.begin()); slow_.back() = smooth_[1]; if (++wait_ >= 72) { wait_ = 0; look(); } }
      while (next_ <= now_) lay();
      float& o = out_[size_t(read_)]; float y = o; o = 0; read_ = (read_ + 1) & mask;
      if (p_.v[3] > 0) y = std::tanh(y * push) * calm * 1.2f;
      s[2 * i] += mix * (y - s[2 * i]); s[2 * i + 1] += mix * (y - s[2 * i + 1]);
    }
  }
 private:
  static constexpr int kBuf = 640, kLook = 260, kLong = 180, kShort = 11;  // at a quarter of the rate: 65 to 1090 Hz
  void look() noexcept {
    float energy = 0; for (int k = kBuf - kLook; k < kBuf; ++k) energy += slow_[size_t(k)] * slow_[size_t(k)];
    if (energy < 1e-5f * kLook) { heard_ = false; return; }
    float sum = 0, best = 1; int at = 0; float d[kLong + 2];
    d[0] = 1;
    for (int lag = 1; lag <= kLong; ++lag) {
      const float* a = &slow_[size_t(kBuf - kLook)]; const float* b = a - lag; float e = 0;
      for (int k = 0; k < kLook; ++k) { const float q = a[k] - b[k]; e += q * q; }
      sum += e; d[lag] = sum > 0 ? e * float(lag) / sum : 1;
    }
    for (int lag = kShort; lag < kLong; ++lag) if (d[lag] < 0.16f && d[lag] <= d[lag + 1]) { at = lag; best = d[lag]; break; }
    if (!at) for (int lag = kShort; lag < kLong; ++lag) if (d[lag] < best) { best = d[lag]; at = lag; }
    heard_ = at > 0 && best < 0.32f;
    if (!heard_) return;
    const float a = d[at - 1], b = d[at], c = d[at + 1], m = a - 2 * b + c, fine = std::fabs(m) > 1e-9f ? std::clamp(0.5f * (a - c) / m, -0.5f, 0.5f) : 0;
    const float to = 4 * (float(at) + fine);
    period_ = std::fabs(to / period_ - 1) < 0.2f ? period_ + 0.5f * (to - period_) : to;
  }
  void lay() noexcept {
    const float P = heard_ ? period_ : 220.0f, note = 69 + 12 * std::log2(rate_ / P / 440), form = std::pow(2.0f, p_.v[2] / 12);
    const int mode = int(p_.v[0] + 0.5f);
    float step = P;
    if (heard_) {
      const float goal = mode == 2 ? 60 + p_.v[1] : mode == 1 ? std::round(note) + p_.v[1] : note + p_.v[1];
      step = std::clamp(rate_ / (440 * std::pow(2.0f, (goal - 69) / 12)), 24.0f, 1600.0f);
    }
    // The swing that was finished last, found by its highest place.
    const double latest = double(now_) - P - 2;
    if (mark_ < latest - 6 * P || mark_ > latest) mark_ = latest - P;
    while (mark_ + P <= latest) {
      double to = mark_ + P;
      if (heard_) { float top = -1; const int r = std::max(2, int(P * 0.16f)); double best = to; for (int k = -r; k <= r; ++k) { const double q = to + k; if (q > latest) break; const int n = int(double(now_) - 1 - q); if (n < 0) break; const float v = in_.back(n) + 0.6f * (in_.back(n + 1) + in_.back(std::max(0, n - 1))); if (v > top) { top = v; best = q; } } to += 0.5 * (best - to); }
      mark_ = to;
    }
    const float half = P / form; const int n = std::min(int(half), int(out_.size()) / 2 - 2), mask = int(out_.size()) - 1;
    const float gain = std::min(1.7f, step / half), age = float(double(now_) - 1 - mark_);
    for (int k = -n; k <= n; ++k) {
      const float from = age - float(k) * form;
      if (from < 0 || from > float(in_.size - 4)) continue;
      const float w = 0.5f + 0.5f * std::cos(kPi * float(k) / half);
      out_[size_t((read_ + n + k) & mask)] += w * gain * in_.back(from);
    }
    next_ += double(step); if (next_ < double(now_) - 2000) next_ = double(now_);
  }
  Params p_{kVoice};
  float rate_ = 48000, period_ = 240, smooth_[2] = {};
  Past in_; std::vector<float> out_ = std::vector<float>(8192), slow_ = std::vector<float>(size_t(kBuf));
  int64_t now_ = 0; double next_ = 0, mark_ = 0; int read_ = 0, left_ = 0, wait_ = 0; bool heard_ = false;
};

// One knob from under a blanket to open and on to a thin little speaker.
class Muffle : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); reset(); }
  void reset() override { for (auto& c : z_) for (auto& x : c) x = 0; now_ = p_.v[0]; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[2], k0 = 1.85f - 1.6f * p_.v[1];
    for (int i = 0; i < frames; ++i) {
      if (i % 8 == 0) {
        now_ += 0.02f * (p_.v[0] - now_);
        const float x = std::fabs(now_), hz = now_ <= 0 ? 20000 * std::pow(0.0095f, x) : 20 * std::pow(260.0f, x);
        g_ = std::tan(kPi * std::min(hz, rate_ * 0.45f) / rate_); high_ = now_ > 0; open_ = std::min(1.0f, x * 25);
      }
      for (int c = 0; c < 2; ++c) {
        float y = s[2 * i + c];
        for (int n = 0; n < 2; ++n) {  // twice, so it cuts steeply
          const float k = n ? k0 : 1.85f, a1 = 1 / (1 + g_ * (g_ + k)); float *z = &z_[size_t(c)][size_t(2 * n)];
          const float v3 = y - z[1], v1 = a1 * (z[0] + g_ * v3), v2 = z[1] + g_ * v1;
          z[0] = 2 * v1 - z[0]; z[1] = 2 * v2 - z[1];
          y = high_ ? y - k * v1 - v2 : v2;
        }
        s[2 * i + c] += mix * open_ * (y - s[2 * i + c]);
      }
    }
  }
 private:
  Params p_{kMuffle};
  float rate_ = 48000, now_ = -0.5f, g_ = 1, open_ = 0; bool high_ = false;
  std::array<std::array<float, 4>, 2> z_{};
};

// Louder than the equipment can take. First it is squeezed until it pumps, then
// bent more on one side than on the other, then cut off.
class Smash : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); update(); reset(); }
  void reset() override { cut_.clear(); top_.clear(); body_.clear(); dc_.clear(); a_.clear(); b_.clear(0.3); env_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[4], fuzz = p_.v[1];
    for (int i = 0; i < frames; ++i) {
      const float l = cut_.run(s[2 * i], 0), r = cut_.run(s[2 * i + 1], 1), a = std::max(std::fabs(l), std::fabs(r));
      env_ += (a > env_ ? fast_ : slow_) * (a - env_);
      const float g = in_ / (1 + squeeze_ * env_ * in_);
      for (int c = 0; c < 2; ++c) {
        const float x = (c ? r : l) * g;
        const float soft = b_.run(x + 0.3, c) - 0.2913126f, hard = a_.run(x * (1 + 5 * fuzz) + 0.12 * fuzz, c);
        const float y = body_.run(top_.run(dc_.run(soft + fuzz * (hard * 0.8f - soft), c), c), c) * out_;
        s[2 * i + c] += mix * (y - s[2 * i + c]);
      }
    }
  }
 private:
  void update() {
    in_ = std::pow(10.0f, (8 + 30 * p_.v[0]) / 20); squeeze_ = 0.25f + 1.5f * p_.v[0]; out_ = 0.5f * std::pow(10.0f, (p_.v[3] - 3 * p_.v[0]) / 20);
    fast_ = smoothing(0.4f, rate_); slow_ = smoothing(110, rate_); cut_.highpass(70, 0.7071, rate_);
    const double hz = 1500 * std::pow(9.0, p_.v[2]), w = 2 * kPi * hz / rate_, c = std::cos(w), al = std::sin(w) / 1.5; top_.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al); body_.peak(900, 0.8, 4, rate_);
  }
  Params p_{kSmash};
  float rate_ = 48000, in_ = 1, out_ = 1, squeeze_ = 1, env_ = 0, fast_ = 0, slow_ = 0;
  Bend<Fuzz> a_; Bend<Tube> b_; Biquad cut_, top_, body_; Blocker dc_;
};

// A room that climbs: what goes round in it comes back an octave higher.
class Shimmer : public Effect {
 public:
  void prepare(int rate) override {
    rate_ = float(rate); static constexpr int kLen[8] = {1601, 1913, 2267, 2621, 3001, 3391, 3779, 4201};
    for (size_t k = 0; k < 8; ++k) line_[k].assign(size_t(float(kLen[k]) * rate_ / 48000), 0.0f);
    up_.make(int(rate_ * 0.2f)); update(); reset();
  }
  void reset() override { for (auto& l : line_) std::fill(l.begin(), l.end(), 0.0f); at_.fill(0); low_.fill(0); up_.clear(); turn_ = 0; cut_.clear(); hold_ = p_.v[2]; for (auto& d : soften_) d.fill(0); s_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  float tailSeconds() const override { return p_.v[3] > 0 ? std::min(14.0f, p_.v[0] * 1.3f) : 0; }
  bool alone(bool on) override { alone_ = on; return true; }
  void process(float* s, int frames) noexcept override {
    const float wet = p_.v[3], shine = 0.62f * p_.v[1], span = 0.085f * rate_;
    for (int i = 0; i < frames; ++i) {
      hold_ += 0.0006f * ((p_.v[2] > 0.5f ? 1.0f : 0.0f) - hold_);
      // Two readers that run twice as fast and take turns.
      turn_ += 1 / span; if (turn_ >= 1) turn_ -= 1;
      float high = 0; for (int k = 0; k < 2; ++k) { const float t = turn_ + 0.5f * float(k) - (turn_ + 0.5f * float(k) >= 1 ? 1.0f : 0.0f), w = 0.5f - 0.5f * std::cos(2 * kPi * t); high += w * up_.back(2 + (1 - t) * span); }
      float in[2]; for (int c = 0; c < 2; ++c) { float x = s[2 * i + c] * 0.42f * (1 - hold_); for (size_t q = 0; q < 2; ++q) { auto& d = soften_[size_t(c) * 2 + q]; float& z = d[size_t(s_ % (q ? 271 : 419))]; const float y = z - 0.6f * x; z = x + 0.6f * y; x = y; } in[c] = x; }
      ++s_;
      float o[8], sum = 0;
      for (size_t k = 0; k < 8; ++k) { const float v = line_[k][size_t(at_[k])]; low_[k] = v + 0.22f * (1 - hold_) * (low_[k] - v); o[k] = low_[k] * (g_[k] + (0.9998f - g_[k]) * hold_); sum += o[k]; }
      const float back = shine * (1 - hold_) * high; sum *= 0.25f;
      float w[2] = {0, 0};
      for (size_t k = 0; k < 8; ++k) { line_[k][size_t(at_[k])] = in[k & 1] + o[k] - sum + ((k & 4) ? back : -back) * 0.5f; if (++at_[k] == int(line_[k].size())) at_[k] = 0; w[k & 1] += (k & 2) ? -o[k] : o[k]; }
      up_.push(cut_.run(std::clamp(0.5f * (w[0] - w[1]), -2.0f, 2.0f), 0));
      for (int c = 0; c < 2; ++c) s[2 * i + c] = (alone_ ? 0 : s[2 * i + c]) + w[c] * wet * 0.62f;
    }
  }
 private:
  void update() { for (size_t k = 0; k < 8; ++k) g_[k] = line_[k].empty() ? 0 : std::pow(10.0f, -3.0f * float(line_[k].size()) / (p_.v[0] * rate_)); cut_.highpass(260, 0.7071, rate_); }
  Params p_{kShimmer}; bool alone_ = false;
  float rate_ = 48000, turn_ = 0, hold_ = 0; uint32_t s_ = 0;
  std::array<std::vector<float>, 8> line_; std::array<int, 8> at_{}; std::array<float, 8> low_{}, g_{};
  std::array<std::array<float, 419>, 4> soften_{}; Past up_; Biquad cut_;
};

// One take becomes a group: every singer a little late, a little out of tune,
// in a place of their own, and never the same way twice.
class Stack : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); past_[0].make(int(rate_ * 0.12f)); past_[1].make(int(rate_ * 0.12f)); reset(); }
  void reset() override { past_[0].clear(); past_[1].clear(); Dice d; for (size_t k = 0; k < 16; ++k) { turn_[k] = d.next(); speed_[k] = 0.11f + 0.5f * d.next(); late_[k] = d.next(); tone_[k] = 0.35f + 0.5f * d.next(); soft_[k][0] = soft_[k][1] = 0; } cut_.highpass(150, 0.7071, rate_); cut_.clear(); }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  float tailSeconds() const override { return p_.v[3] > 0 ? 0.1f : 0; }
  bool alone(bool on) override { alone_ = on; return true; }
  void process(float* s, int frames) noexcept override {
    const int n = int(p_.v[0] + 0.5f); const float loose = p_.v[1], width = p_.v[2], mix = p_.v[3], gain = mix * 1.35f / std::sqrt(float(n));
    float left[16], right[16];  // the first pair stands closest, the last one outermost
    for (int k = 0; k < n; ++k) { const float pan = (k % 2 ? 1.0f : -1.0f) * width * (0.3f + 0.7f * float(k / 2 + 1) / float((n + 1) / 2)); left[k] = std::sqrt(0.5f - 0.5f * pan); right[k] = std::sqrt(0.5f + 0.5f * pan); }
    for (int i = 0; i < frames; ++i) {
      for (int c = 0; c < 2; ++c) past_[c].push(cut_.run(s[2 * i + c], c));
      float o[2] = {0, 0};
      for (size_t k = 0; k < size_t(n); ++k) {
        turn_[k] += speed_[k] / rate_; if (turn_[k] >= 1) turn_[k] -= 1;
        // A slow wave in the delay is a voice that drifts around its note.
        const float t = turn_[k], wave = t < 0.5f ? 16 * t * (0.5f - t) : -16 * (t - 0.5f) * (1 - t);
        const float ms = 7 + (6 + 34 * loose) * late_[k] + (0.5f + 2.6f * loose) / speed_[k] * 0.35f * (1 + wave), from = std::clamp(ms * 0.001f * rate_, 2.0f, float(past_[0].size - 8));
        const float x = past_[k & 1].back(from); float& z = soft_[k][0]; z += tone_[k] * (x - z);
        o[0] += z * left[k]; o[1] += z * right[k];
      }
      for (int c = 0; c < 2; ++c) s[2 * i + c] = (alone_ ? 0 : s[2 * i + c]) + o[c] * gain;
    }
  }
 private:
  Params p_{kStack}; bool alone_ = false; float rate_ = 48000; Past past_[2]; Biquad cut_;
  std::array<float, 16> turn_{}, speed_{}, late_{}, tone_{}; std::array<std::array<float, 2>, 16> soft_{};
};

// The volume shakes. Slow and round it breathes, fast and hard it rattles.
class Rattle : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); reset(); }
  void reset() override { turn_ = 0; g_[0] = g_[1] = 1; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  void process(float* s, int frames) noexcept override {
    const float hard = p_.v[1], depth = p_.v[2], soft = smoothing(0.25f + 2.5f * (1 - hard), rate_), steep = 1 + 40 * hard * hard;
    for (int i = 0; i < frames; ++i) {
      turn_ += p_.v[0] / rate_; if (turn_ >= 1) turn_ -= 1;
      for (int c = 0; c < 2; ++c) { const float w = std::cos(2 * kPi * (turn_ + 0.5f * p_.v[3] * float(c))), to = 1 - depth * (0.5f - 0.5f * std::clamp(w * steep, -1.0f, 1.0f)); g_[c] += soft * (to - g_[c]); s[2 * i + c] *= g_[c]; }
    }
  }
 private:
  Params p_{kRattle}; float rate_ = 48000, turn_ = 0, g_[2] = {1, 1};
};

// Cuts what is sung into equal pieces and throws them about: out of order, up
// and down by octaves and fifths, each of them short. It counts from the moment
// a voice begins.
class Chop : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); for (auto& p : past_) p.make(int(rate_ * 5)); reset(); }
  void reset() override { for (auto& p : past_) p.clear(); left_ = 0; at_ = 0; env_ = 0; quiet_ = 1 << 20; dice_ = {}; from_ = 0; speed_ = 1; kept_ = 0; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  float tailSeconds() const override { return p_.v[4] > 0 ? p_.v[0] * 0.002f : 0; }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[4]; const int step = std::max(480, int(p_.v[0] * 0.001f * rate_)), long_ = std::max(240, int(float(step) * p_.v[3])), edge = std::min(long_ / 4, int(rate_ * 0.004f));
    for (int i = 0; i < frames; ++i) {
      const float a = std::max(std::fabs(s[2 * i]), std::fabs(s[2 * i + 1])); env_ += (a > env_ ? 0.02f : 0.0002f) * (a - env_);
      if (env_ < 0.004f) ++quiet_; else { if (quiet_ > int(rate_ * 0.15f)) { left_ = 0; kept_ = 0; } quiet_ = 0; }
      for (int c = 0; c < 2; ++c) past_[c].push(s[2 * i + c]);
      if (kept_ < past_[0].size) ++kept_;
      if (left_ <= 0) {
        left_ = step; at_ = 0; speed_ = 1;
        int behind = 0; if (dice_.next() < p_.v[1]) behind = 1 + int(dice_.next() * 7.99f);
        if (dice_.next() < p_.v[2]) { static constexpr float kTo[5] = {2, 2, 1.5f, 0.5f, 4}; speed_ = kTo[int(dice_.next() * 4.99f)]; }
        // A piece that runs faster than the voice comes from far enough back.
        const float need = float(long_) * std::max(0.0f, speed_ - 1) + 4; from_ = std::clamp(float(behind * step) + need, need, std::max(need, float(std::min(kept_, past_[0].size - 8)) - float(step))); 
      }
      const float t = float(at_), w = at_ < long_ ? std::min(1.0f, std::min(t, float(long_ - at_)) / float(std::max(1, edge))) : 0;
      for (int c = 0; c < 2; ++c) { const float y = w > 0 ? w * past_[c].back(std::max(0.0f, from_ + t - t * speed_)) : 0; s[2 * i + c] += mix * (y - s[2 * i + c]); }
      ++at_; --left_;
    }
  }
 private:
  Params p_{kChop}; float rate_ = 48000, env_ = 0, from_ = 0, speed_ = 1; Past past_[2]; int left_ = 0, at_ = 0, quiet_ = 0, kept_ = 0; Dice dice_;
};

// Plays the last moment backwards, again and again. Two readers take turns, so
// there is never a hole.
class Backwards : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); for (auto& p : past_) p.make(int(rate_ * 4.2f)); reset(); }
  void reset() override { for (auto& p : past_) p.clear(); at_ = 0; now_ = p_.v[0] * 0.001f * rate_; }
  bool set(const std::string& n, float v) override { return p_.set(n, v); }
  void set(size_t i, float v) noexcept override { p_.set(i, v); }
  float tailSeconds() const override { const float t = p_.v[0] * 0.002f, f = p_.v[1]; return p_.v[2] <= 0 ? 0 : std::min(10.0f, f < 0.01f ? t : t * (1 + std::log(0.001f) / std::log(f))); }
  bool alone(bool on) override { alone_ = on; return true; }
  void process(float* s, int frames) noexcept override {
    const float mix = p_.v[2], again = p_.v[1];
    for (int i = 0; i < frames; ++i) {
      const float half = 0.5f * now_; if (at_ >= now_) { at_ -= now_; now_ = p_.v[0] * 0.001f * rate_; }
      float y[2] = {0, 0};
      for (int k = 0; k < 2; ++k) { float t = at_ + half * float(k); if (t >= now_) t -= now_; const float w = 0.5f - 0.5f * std::cos(2 * kPi * t / now_); if (w > 0) for (int c = 0; c < 2; ++c) y[c] += w * past_[c].back(1 + 2 * t); }
      for (int c = 0; c < 2; ++c) { const float x = s[2 * i + c]; past_[c].push(x + std::clamp(y[c], -3.0f, 3.0f) * again); s[2 * i + c] = alone_ ? y[c] * mix : x + mix * (y[c] - x * 0.35f); }
      at_ += 1;
    }
  }
 private:
  Params p_{kBack}; bool alone_ = false; float rate_ = 48000, at_ = 0, now_ = 1; Past past_[2];
};

// A cheap microphone, an old tape, a record. The edges of the sound go first.
class Lofi : public Effect {
 public:
  void prepare(int rate) override { rate_ = float(rate); past_[0].make(4096); past_[1].make(4096); update(); reset(); }
  void reset() override { past_[0].clear(); past_[1].clear(); low_.clear(); high_.clear(); top_.clear(); bend_.clear(); slow_ = quick_ = 0; dice_ = {}; tick_ = 0; hiss_ = 0; drift_ = 0; env_ = 0; }
  bool set(const std::string& n, float v) override { const bool ok = p_.set(n, v); if (ok) update(); return ok; }
  void set(size_t i, float v) noexcept override { p_.set(i, v); update(); }
  void process(float* s, int frames) noexcept override {
    const float age = p_.v[0], wob = p_.v[1], dust = p_.v[2], mix = p_.v[3], push = 1 + 3 * age;
    for (int i = 0; i < frames; ++i) {
      slow_ += 0.55f / rate_; if (slow_ >= 1) slow_ -= 1; quick_ += 6.3f / rate_; if (quick_ >= 1) quick_ -= 1;
      if (i % 64 == 0) drift_ += 0.002f * (dice_.next() * 2 - 1 - drift_);
      const float ms = 2 + wob * (9 * (0.5f + 0.5f * std::sin(2 * kPi * slow_ + drift_ * 9)) + 0.28f * (0.5f + 0.5f * std::sin(2 * kPi * quick_)));
      const float white = dice_.next() * 2 - 1; hiss_ += 0.35f * (white - hiss_);
      if (tick_ <= 1e-4f && dice_.next() < dust * 9 / rate_) tick_ = 0.25f + 0.75f * dice_.next();
      tick_ *= 0.90f; const float a = std::max(std::fabs(s[2 * i]), std::fabs(s[2 * i + 1])); env_ += (a > env_ ? 0.01f : 0.00002f) * (a - env_);
      const float noise = std::min(1.0f, env_ * 60) * dust * (0.010f * hiss_ + 0.09f * tick_ * white);  // no noise where nothing plays
      for (int c = 0; c < 2; ++c) {
        past_[c].push(s[2 * i + c]);
        const float x = past_[c].back(ms * 0.001f * rate_) + noise, y = top_.run(high_.run(low_.run(bend_.run(x * push, c) / push * (1 + 0.35f * age), c), c), c);
        s[2 * i + c] += mix * (y - s[2 * i + c]);
      }
    }
  }
 private:
  void update() {
    const float age = p_.v[0]; low_.highpass(30 + 330 * age * age, 0.7071, rate_);
    const auto cut = [&](Biquad& b, double hz, double q) { const double w = 2 * kPi * hz / rate_, c = std::cos(w), al = std::sin(w) / (2 * q); b.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al); };
    const double hz = 16000 * std::pow(0.19, age); cut(high_, hz, 0.5412); cut(top_, hz, 1.1);
  }
  Params p_{kLofi}; float rate_ = 48000, slow_ = 0, quick_ = 0, tick_ = 0, hiss_ = 0, drift_ = 0, env_ = 0; Past past_[2]; Biquad low_, high_, top_; Bend<Tube> bend_; Dice dice_;
};
