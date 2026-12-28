// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/treat.h"

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdio>
#include <memory>
#include <vector>

#include "million/wav.h"
#include "signalsmith-stretch/signalsmith-stretch.h"

namespace million {
namespace {
constexpr int kBlock = 4096;
using Planes = std::vector<std::vector<float>>;  // one row for each channel
Planes planes(int channels, int frames) { return Planes(size_t(channels), std::vector<float>(size_t(frames), 0.0f)); }

// One piece of a file, forwards or backwards, with silence around it.
class Piece {
 public:
  Piece(WavReader& in, int64_t from, int64_t length, bool reverse) : in_(in), from_(from), length_(length), reverse_(reverse) {}
  int channels() const { return in_.channels(); }
  int64_t length() const { return length_; }
  void read(int64_t at, int n, Planes& out) {
    const int ch = channels();
    for (auto& p : out) std::fill(p.begin(), p.begin() + n, 0.0f);
    const int64_t a = std::max<int64_t>(0, at), b = std::min(length_, at + n);
    if (a >= b) return;
    raw_.assign(size_t((b - a) * ch), 0.0f);
    in_.read(reverse_ ? from_ + length_ - b : from_ + a, raw_.data(), b - a);
    for (int64_t i = 0; i < b - a; ++i) {
      const int64_t k = reverse_ ? b - a - 1 - i : i;
      for (int c = 0; c < ch; ++c) out[size_t(c)][size_t(a - at + i)] = raw_[size_t(k * ch + c)];
    }
  }
 private:
  WavReader& in_;
  int64_t from_, length_;
  bool reverse_;
  std::vector<float> raw_;
};

// Takes steady background noise away: hiss, fans, hum. It first learns how
// loud each pitch is in the quietest moments, then turns down whatever does
// not rise above that.
class Cleaner {
 public:
  static constexpr int kSize = 2048, kHop = 512, kBins = kSize / 2 + 1, kLevels = 140;
  /// Learns from `all`, the whole recording, then cleans `in`, a part of it.
  Cleaner(Piece& in, Piece& all, float amount) : in_(in), amount_(std::clamp(amount, 0.0f, 1.0f)) {
    for (int i = 0; i < kSize; ++i) window_[size_t(i)] = float(std::sqrt(0.5 - 0.5 * std::cos(2 * M_PI * i / kSize)));
    fft_.resize(kSize);
    time_.resize(kSize);
    spectrum_.resize(size_t(kBins));
    const int ch = in.channels();
    noise_.assign(size_t(ch), std::vector<float>(size_t(kBins), 0));
    gain_.assign(size_t(ch), std::vector<float>(size_t(kBins), 1));
    tail_.assign(size_t(ch), std::vector<float>(kSize, 0));
    frame_.assign(size_t(ch), std::vector<float>(kSize, 0));
    learn(all);
  }
  // Must be read from start to end.
  void read(int n, Planes& out) {
    while (int(ready_[0].size()) - used_ < n) step();
    for (size_t c = 0; c < out.size(); ++c) std::copy_n(ready_[c].begin() + used_, n, out[c].begin());
    used_ += n;
    if (used_ > 1 << 16) { for (auto& r : ready_) r.erase(r.begin(), r.begin() + used_); used_ = 0; }
  }

 private:
  void transform(const std::vector<float>& x) {
    for (int i = 0; i < kSize; ++i) time_[size_t(i)] = x[size_t(i)] * window_[size_t(i)];
    fft_.fft(time_.data(), spectrum_.data());
  }
  void learn(Piece& all) {
    const int ch = in_.channels();
    std::vector<std::vector<uint32_t>> count(size_t(ch), std::vector<uint32_t>(size_t(kBins * kLevels), 0));
    std::vector<uint32_t> looks(size_t(ch), 0);
    // A few thousand looks spread over the piece say enough.
    const int64_t hop = std::max<int64_t>(kHop * 2, all.length() / 3000);
    for (int64_t at = 0; at + kSize <= all.length(); at += hop) {
      all.read(at, kSize, frame_);
      for (int c = 0; c < ch; ++c) {
        float top = 0;
        for (float v : frame_[size_t(c)]) top = std::max(top, std::fabs(v));
        if (top < 1e-6f) continue;  // digital silence teaches nothing
        transform(frame_[size_t(c)]);
        ++looks[size_t(c)];
        for (int k = 0; k < kBins; ++k) {
          const float db = 10 * std::log10(std::norm(spectrum_[size_t(k)]) + 1e-14f);
          ++count[size_t(c)][size_t(k * kLevels + std::clamp(int(db) + 100, 0, kLevels - 1))];
        }
      }
    }
    for (int c = 0; c < ch; ++c) {
      std::vector<float> floor(size_t(kBins), 0);
      if (looks[size_t(c)] >= 8)
        for (int k = 0; k < kBins; ++k) {
          uint32_t sum = 0;
          int l = 0;
          for (; l < kLevels; ++l) if ((sum += count[size_t(c)][size_t(k * kLevels + l)]) >= looks[size_t(c)] / 8 + 1) break;
          // One eighth of random noise lies below 0.134 of its average power.
          floor[size_t(k)] = std::pow(10.0f, float(l - 100 + 0.5f) / 10) / 0.134f;
        }
      for (int k = 0; k < kBins; ++k) {  // neighbours agree, so one odd bin does no harm
        float s = 0; int n = 0;
        for (int j = std::max(0, k - 2); j <= std::min(kBins - 1, k + 2); ++j, ++n) s += floor[size_t(j)];
        noise_[size_t(c)][size_t(k)] = s / float(n);
      }
    }
    for (auto& f : frame_) std::fill(f.begin(), f.end(), 0.0f);
    ready_.assign(size_t(ch), {});
    next_.assign(size_t(ch), std::vector<float>(kHop));
    // Prime the overlap, then throw away the part before the first sample.
    for (int i = 0; i < kSize / kHop - 1; ++i) step();
    for (auto& r : ready_) r.clear();
  }
  void step() {
    in_.read(at_, kHop, next_);
    at_ += kHop;
    const float least = std::pow(10.0f, -(6 + 20 * amount_) / 20), strict = 1.5f + 2.5f * amount_;
    std::vector<float> want(size_t(kBins), 1.0f);
    for (size_t c = 0; c < frame_.size(); ++c) {
      auto& f = frame_[c];
      std::copy(f.begin() + kHop, f.end(), f.begin());
      std::copy(next_[c].begin(), next_[c].end(), f.end() - kHop);
      transform(f);
      for (int k = 0; k < kBins; ++k) {
        const float p = std::norm(spectrum_[size_t(k)]), over = p / (noise_[c][size_t(k)] * strict + 1e-14f);
        want[size_t(k)] = std::clamp(over <= 1 ? least : 1 - (1 - least) / (over * over), least, 1.0f);
      }
      for (int k = 0; k < kBins; ++k) {
        const float near = std::max({want[size_t(k)], 0.7f * want[size_t(std::max(0, k - 1))], 0.7f * want[size_t(std::min(kBins - 1, k + 1))]});
        float& g = gain_[c][size_t(k)];
        g += (near > g ? 0.7f : 0.18f) * (near - g);  // opens fast, closes slowly
        spectrum_[size_t(k)] *= g;
      }
      fft_.ifft(spectrum_.data(), time_.data());
      auto& t = tail_[c];
      for (int i = 0; i < kSize; ++i) t[size_t(i)] += time_[size_t(i)] * window_[size_t(i)] / (float(kSize) * 2.0f);
      ready_[c].insert(ready_[c].end(), t.begin(), t.begin() + kHop);
      std::copy(t.begin() + kHop, t.end(), t.begin());
      std::fill(t.end() - kHop, t.end(), 0.0f);
    }
  }

  // The library's transform, with a plain real-signal face.
  struct Transform {
    signalsmith::linear::RealFFT<float> fft;
    void resize(int n) { fft.resize(size_t(n)); half.resize(size_t(n / 2)); }
    std::vector<std::complex<float>> half;
    void fft_(const float* t, std::complex<float>* f, int n) {
      fft.fft(t, half.data());
      std::copy(half.begin(), half.end(), f);
      f[n / 2] = {half[0].imag(), 0};  // the library packs the highest bin beside the lowest
      f[0] = {half[0].real(), 0};
    }
    void ifft_(const std::complex<float>* f, float* t, int n) {
      std::copy(f, f + n / 2, half.begin());
      half[0] = {f[0].real(), f[n / 2].real()};
      fft.ifft(half.data(), t);
    }
  };
  struct Real : Transform {
    void fft(const float* t, std::complex<float>* f) { fft_(t, f, kSize); }
    void ifft(const std::complex<float>* f, float* t) { ifft_(f, t, kSize); }
  } fft_;
  Piece& in_;
  float amount_;
  int64_t at_ = 0;
  int used_ = 0;
  std::vector<float> window_ = std::vector<float>(kSize), time_;
  std::vector<std::complex<float>> spectrum_;
  std::vector<std::vector<float>> noise_, gain_, tail_, ready_;
  Planes frame_, next_;
};
// Makes sound longer or shorter without touching its pitch.
class Stretcher {
 public:
  using Next = std::function<void(int, Planes&)>;
  Stretcher(int channels, double speed, float formants, Next next) : speed_(speed), plain_(std::fabs(speed - 1) < 1e-9 && formants == 1), next_(std::move(next)) {
    if (plain_) return;
    s_.presetDefault(channels, 48000);
    if (formants != 1) { s_.setFormantFactor(formants); s_.setFormantBase(180.0f / 48000); }
    // Give it the first moments ahead of time, so that its output starts
    // exactly with the first sample.
    const int ahead = s_.outputSeekLength(float(speed));
    in_ = planes(channels, std::max(ahead, int(std::ceil(kBlock * speed)) + 1));
    next_(ahead, in_);
    s_.outputSeek(in_, ahead);
  }
  void read(int n, Planes& out) {
    if (plain_) { next_(n, out); return; }
    owed_ += n * speed_;
    const int m = int(owed_);
    owed_ -= m;
    next_(m, in_);
    s_.process(in_, m, out, n);
  }
 private:
  double speed_, owed_ = 0;
  bool plain_;
  Next next_;
  signalsmith::stretch::SignalsmithStretch<float> s_{20261228};  // a fixed seed: the same input always gives the same file
  Planes in_;
};

// Reads sound `ratio` times as fast, with a long filter so that nothing folds
// back into the range people hear.
class Resampler {
 public:
  Resampler(int channels, double ratio, Stretcher& from) : ratio_(ratio), from_(from), plain_(std::fabs(ratio - 1) < 1e-9), in_(planes(channels, kBlock)), kept_(size_t(channels)) {
    cut_ = 0.97 * std::min(1.0, 1 / ratio);
    half_ = int(std::ceil(32 / cut_));
    table_.resize(size_t(half_ * kFine + 2));
    for (size_t i = 0; i < table_.size(); ++i) {
      const double x = double(i) / kFine, u = std::min(1.0, x / half_);
      const double window = 0.42 + 0.5 * std::cos(M_PI * u) + 0.08 * std::cos(2 * M_PI * u);
      table_[i] = float(cut_ * (x == 0 ? 1 : std::sin(M_PI * x * cut_) / (M_PI * x * cut_)) * window);
    }
    for (auto& k : kept_) k.assign(size_t(half_), 0.0f);
    weights_.resize(size_t(half_ * 2));
    start_ = -half_;
  }
  void read(int n, Planes& out) {
    if (plain_) { from_.read(n, out); return; }
    const int64_t last = int64_t(std::floor(double(at_ + n - 1) * ratio_)) + half_ + 1;
    while (start_ + int64_t(kept_[0].size()) <= last) {
      from_.read(kBlock, in_);
      for (size_t c = 0; c < kept_.size(); ++c) kept_[c].insert(kept_[c].end(), in_[c].begin(), in_[c].begin() + kBlock);
    }
    for (int i = 0; i < n; ++i) {
      const double x = double(at_ + i) * ratio_;
      const int64_t base = int64_t(std::floor(x));
      // One set of weights serves every channel. On each side of `x` they lie a
      // whole step of the table apart, so the place between two entries is shared.
      const double part = x - double(base);
      for (int side = 0; side < 2; ++side) {
        const double d = (side ? 1 - part : part) * kFine;
        const int t = int(d);
        const float mix = float(d - t);
        for (int j = 0; j < half_; ++j) {
          const int at = t + j * kFine;
          weights_[size_t(side ? half_ + j : half_ - 1 - j)] = table_[size_t(at)] + mix * (table_[size_t(at + 1)] - table_[size_t(at)]);
        }
      }
      for (size_t c = 0; c < kept_.size(); ++c) {
        const float* k = kept_[c].data() + (base - half_ + 1 - start_);
        float sums[8] = {};
        const int all = half_ * 2;
        int j = 0;
        for (; j + 8 <= all; j += 8) for (int q = 0; q < 8; ++q) sums[q] += k[j + q] * weights_[size_t(j + q)];
        float sum = 0;
        for (; j < all; ++j) sum += k[j] * weights_[size_t(j)];
        for (float v : sums) sum += v;
        out[c][size_t(i)] = sum;
      }
    }
    at_ += n;
    const int64_t need = int64_t(std::floor(double(at_) * ratio_)) - half_, drop = need - start_;
    if (drop > 1 << 15) { for (auto& k : kept_) k.erase(k.begin(), k.begin() + drop); start_ = need; }
  }
 private:
  static constexpr int kFine = 256;
  double ratio_, cut_ = 1;
  Stretcher& from_;
  bool plain_;
  int half_ = 0;
  int64_t start_ = 0, at_ = 0;
  Planes in_;
  std::vector<std::vector<float>> kept_;
  std::vector<float> table_, weights_;
};
}  // namespace

Treated treat(const std::string& source, const std::string& target, int64_t from, int64_t length, const Treatment& t,
              const std::function<bool(float)>& progress) {
  Treated r;
  WavReader in;
  if (!in.open(source, r.error)) return r;
  if (in.sampleRate() != 48000) { r.error = "Audio must be 48 kHz"; return r; }
  from = std::clamp<int64_t>(from, 0, in.frames());
  length = std::min(length, in.frames() - from);
  if (length < 480) { r.error = "This clip is too short for that"; return r; }
  if (!(t.speed >= 0.25 && t.speed <= 4) || !(std::fabs(t.semitones) <= 24)) { r.error = "That is outside the range that works"; return r; }
  const int ch = in.channels();
  Piece piece(in, from, length, t.reverse), all(in, 0, in.frames(), false);
  std::unique_ptr<Cleaner> clean;
  if (t.denoise > 0) clean = std::make_unique<Cleaner>(piece, all, t.denoise);
  int64_t taken = 0;
  auto next = [&](int n, Planes& p) { if (clean) clean->read(n, p); else piece.read(taken, n, p); taken += n; };

  const std::string part = target + ".part";
  WavWriter out;
  if (!out.open(part, 48000, ch, 24)) { r.error = "Cannot create the new audio file"; return r; }
  auto fail = [&](const char* e) { out.close(); std::remove(part.c_str()); r.error = e; return r; };
  const int64_t total = std::max<int64_t>(1, std::llround(double(length) / t.speed));
  std::vector<float> mixed(size_t(kBlock * ch));
  int64_t written = 0;
  auto put = [&](const Planes& p, int n) {
    n = int(std::min<int64_t>(n, total - written));
    if (n <= 0) return true;
    for (int i = 0; i < n; ++i) for (int c = 0; c < ch; ++c) mixed[size_t(i * ch + c)] = p[size_t(c)][size_t(i)];
    written += n;
    return out.write(mixed.data(), n);
  };

  if (t.speed == 1 && t.semitones == 0) {
    Planes p = planes(ch, kBlock);
    while (written < total) {
      next(kBlock, p);
      if (!put(p, kBlock)) return fail("The change could not be saved. Storage may be full.");
      if (progress && !progress(float(double(written) / double(total)))) return fail("Cancelled");
    }
  } else {
    // Pitch is moved by playing faster or slower, which is exact at every
    // pitch, and the length is put right beforehand by stretching time.
    const double ratio = std::pow(2.0, t.semitones / 12);
    Stretcher stretched(ch, t.speed / ratio, t.voice ? float(1 / ratio) : 1.0f, next);
    Resampler moved(ch, ratio, stretched);
    Planes p = planes(ch, kBlock);
    while (written < total) {
      moved.read(kBlock, p);
      if (!put(p, kBlock)) return fail("The change could not be saved. Storage may be full.");
      if (progress && !progress(float(double(written) / double(total)))) return fail("Cancelled");
    }
  }
  r.frames = out.frames();
  if (!out.close() || std::rename(part.c_str(), target.c_str())) { std::remove(part.c_str()); r.error = "The change could not be saved. Storage may be full."; return r; }
  r.ok = true;
  return r;
}

}  // namespace million
