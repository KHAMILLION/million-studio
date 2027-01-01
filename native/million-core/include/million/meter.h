// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <array>
#include <atomic>
#include <cmath>

namespace million {

// How sound is heard: less bass, a little more treble. From ITU-R BS.1770, at 48 kHz.
struct KWeight {
  double a1 = 0, a2 = 0, b1 = 0, b2 = 0;
  double run(double x) {
    double y = 1.53512485958697 * x + a1;
    a1 = -2.69169618940638 * x + 1.69065929318241 * y + a2;
    a2 = 1.19839281085285 * x - 0.73248077421585 * y;
    const double z = y + b1;
    b1 = -2 * y + 1.99004745483398 * z + b2;
    b2 = y - 0.99007225036621 * z;
    return z;
  }
};
inline double toLufs(double power) { return power > 0 ? -0.691 + 10 * std::log10(power) : -120; }

// The highest point of the wave around a sample, also between the samples: three
// more points are worked out between every two, as ITU-R BS.1770 does it. The
// answer belongs to the sound about six samples ago.
struct TopBetween {
  float past[12] = {}; int at = 0;
  void clear() noexcept { for (float& x : past) x = 0; at = 0; }
  float run(float x) noexcept {
    // A windowed sinc, a quarter, a half and three quarters of the way to the next sample.
    static const struct Table { float c[3][12]; Table() { for (int p = 0; p < 3; ++p) { double sum = 0; for (int k = 0; k < 12; ++k) { const double t = k - 5.5 + (0.5 - 0.25 * (p + 1)), y = 3.14159265358979 * t, w = 0.5 + 0.5 * std::cos(3.14159265358979 * t / 6.0); c[p][k] = float((std::fabs(t) < 1e-9 ? 1 : std::sin(y) / y) * w); sum += double(c[p][k]); } for (float& v : c[p]) v = float(double(v) / sum); } } } table;
    past[at] = x; at = (at + 1) % 12;
    float top = 0;
    for (const auto& c : table.c) { float y = 0; for (int k = 0; k < 12; ++k) { int j = at + k; if (j >= 12) j -= 12; y += c[k] * past[j]; } top = std::fmax(top, std::fabs(y)); }
    return top;
  }
};

// The live meter of one track or of the whole song. The audio thread writes,
// the screen reads. Loudness is the "momentary" one of EBU R 128: the last
// 400 ms, renewed every 100 ms.
struct Meter {
  std::atomic<int> track{-1};  // which track is measured, -1 is the whole song
  std::atomic<float> left{0}, right{0}, loudness{-120};
  std::atomic<bool> over{false};  // touched full scale; stays on until it is reset
  void clear() noexcept { left = 0; right = 0; loudness = -120; over = false; }
};
class MeterReader {  // lives on the audio thread
 public:
  void run(Meter& m, const float* stereo, int frames) noexcept {
    float top[2] = {0, 0};
    for (int i = 0; i < frames; ++i) {
      for (size_t c = 0; c < 2; ++c) {
        const float v = stereo[size_t(i) * 2 + c];
        top[c] = std::fmax(top[c], std::fabs(v));
        const double y = filter_[c].run(double(v));
        sum_ += y * y;
      }
      if (++count_ == 4800) {
        tenths_[at_++ % 4] = sum_ / 4800;
        m.loudness.store(float(toLufs((tenths_[0] + tenths_[1] + tenths_[2] + tenths_[3]) / 4)), std::memory_order_relaxed);
        sum_ = 0; count_ = 0;
      }
    }
    if (top[0] > m.left.load(std::memory_order_relaxed)) m.left.store(top[0], std::memory_order_relaxed);
    if (top[1] > m.right.load(std::memory_order_relaxed)) m.right.store(top[1], std::memory_order_relaxed);
    if (std::fmax(top[0], top[1]) >= 0.99997f) m.over.store(true, std::memory_order_relaxed);
  }
  void reset() noexcept { *this = MeterReader(); }

 private:
  std::array<KWeight, 2> filter_{};
  std::array<double, 4> tenths_{};
  double sum_ = 0;
  int count_ = 0;
  size_t at_ = 0;
};

}  // namespace million
