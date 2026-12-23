// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/import_writer.h"

#include <algorithm>
#include <cmath>
#include <numeric>

#include "million/session.h"

namespace million {
namespace {
double bessel(double x) {
  double sum = 1, term = 1;
  for (int k = 1; k < 30; ++k) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; }
  return sum;
}
}  // namespace

bool ImportWriter::open(const std::string& path, int rate, int channels, int bits) {
  if (rate < 8000 || rate > 192000 || channels < 1) return false;
  sourceChannels_ = channels;
  channels_ = std::min(channels, 2);
  const int g = std::gcd(kRate, rate);
  up_ = kRate / g; down_ = rate / g;
  taps_ = 0;
  if (up_ != down_) {
    if (up_ > 1000) return false;  // odd rates would need a huge table
    // A windowed sinc filter. When lowering the rate, it also removes
    // everything the new rate cannot represent.
    const double cutoff = std::min(1.0, double(up_) / down_) * 0.94;
    const int half = int(std::ceil(32 / cutoff));
    taps_ = half * 2;
    filter_.resize(size_t(up_ * taps_));
    for (int p = 0; p < up_; ++p) {
      double sum = 0;
      float* row = &filter_[size_t(p * taps_)];
      for (int t = 0; t < taps_; ++t) {
        const double x = (t - half + 1) - double(p) / up_, w = x / half;
        const double sinc = x == 0 ? cutoff : std::sin(M_PI * x * cutoff) / (M_PI * x);
        const double v = std::fabs(w) >= 1 ? 0 : sinc * bessel(9 * std::sqrt(1 - w * w)) / bessel(9);
        row[t] = float(v); sum += v;
      }
      for (int t = 0; t < taps_; ++t) row[t] = float(row[t] / sum);
    }
    pendingStart_ = -(half - 1);  // silence before the first sample
    pending_.assign(size_t((half - 1) * channels_), 0.0f);
  }
  return wav_.open(path, kRate, channels_, bits);
}

bool ImportWriter::write(const float* in, int64_t frames) {
  if (frames <= 0) return true;
  const size_t at = pending_.size();
  pending_.resize(at + size_t(frames * channels_));
  for (int64_t i = 0; i < frames; ++i)
    for (int c = 0; c < channels_; ++c) pending_[at + size_t(i * channels_ + c)] = in[i * sourceChannels_ + c];
  inputFrames_ += frames;
  return convert(false);
}

bool ImportWriter::convert(bool last) {
  if (!taps_) {
    const bool ok = wav_.write(pending_.data(), int64_t(pending_.size()) / channels_);
    pending_.clear();
    return ok;
  }
  if (last) pending_.resize(pending_.size() + size_t(taps_ * channels_), 0.0f);
  const int64_t have = int64_t(pending_.size()) / channels_, half = taps_ / 2;
  const int64_t total = (inputFrames_ * up_ + down_ - 1) / down_;
  out_.clear();
  while (!last || produced_ < total) {
    const int64_t pos = produced_ * down_, first = pos / up_ - half + 1 - pendingStart_;
    if (first + taps_ > have) break;
    const float* row = &filter_[size_t((pos % up_) * taps_)];
    for (int c = 0; c < channels_; ++c) {
      float sum = 0;
      const float* x = &pending_[size_t(first * channels_ + c)];
      for (int t = 0; t < taps_; ++t) sum += x[t * channels_] * row[t];
      out_.push_back(sum);
    }
    ++produced_;
  }
  const int64_t drop = std::clamp<int64_t>(produced_ * down_ / up_ - half + 1 - pendingStart_, 0, have);
  pending_.erase(pending_.begin(), pending_.begin() + long(drop * channels_));
  pendingStart_ += drop;
  return out_.empty() || wav_.write(out_.data(), int64_t(out_.size()) / channels_);
}

bool ImportWriter::finish() {
  bool ok = inputFrames_ > 0;
  if (ok && taps_) ok = convert(true);
  return wav_.close() && ok;
}

}  // namespace million
