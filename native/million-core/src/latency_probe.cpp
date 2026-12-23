// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/latency_probe.h"

#include <cmath>
#include <cstdio>

namespace million {
namespace {
constexpr int kSweepLen = kRate / 20;     // 50 ms
constexpr int kLead = kRate / 2;          // silence while the device settles
constexpr int kGap = kRate * 7 / 10;      // 700 ms between sweeps
constexpr int kMaxLag = kRate * 6 / 10;
constexpr int kTotal = kLead + kGap * LatencyProbe::kSweeps;
}  // namespace

LatencyProbe::LatencyProbe() : sweep_(kSweepLen), recorded_(kTotal) {
  // Phone speakers are weak below 800 Hz, so the sweep stays above it.
  double phase = 0;
  for (int i = 0; i < kSweepLen; ++i) {
    const double x = double(i) / kSweepLen;
    phase += 2 * 3.141592653589793 * (800 + 4200 * x) / kRate;
    sweep_[size_t(i)] = float(0.6 * std::sin(phase) * std::sin(3.141592653589793 * x));
  }
}

void LatencyProbe::process(const float* in, float* out, int frames) noexcept {
  for (int i = 0; i < frames; ++i, ++at_) {
    float s = 0;
    if (at_ >= kLead && at_ < kTotal) {
      const int64_t p = (at_ - kLead) % kGap;
      if (p < kSweepLen) s = sweep_[size_t(p)];
    }
    out[2 * i] = out[2 * i + 1] = s;
    if (at_ < kTotal) recorded_[size_t(at_)] = in ? in[i] : 0.0f;
  }
  if (at_ >= kTotal) done_.store(true);
}

LatencyResult LatencyProbe::analyse() const {
  LatencyResult r;
  double sweepEnergy = 0;
  for (float s : sweep_) sweepEnergy += double(s) * s;
  std::vector<double> found;
  for (int k = 0; k < kSweeps; ++k) {
    const int base = kLead + k * kGap;
    const int lags = std::min(kMaxLag, kTotal - base - kSweepLen);
    double best = 0, energy = 0;
    int bestLag = -1;
    for (int i = 0; i < kSweepLen; ++i) energy += double(recorded_[size_t(base + i)]) * recorded_[size_t(base + i)];
    for (int lag = 0; lag < lags; ++lag) {
      const float* x = &recorded_[size_t(base + lag)];
      if (energy > 1e-7) {
        float dot = 0;
        for (int i = 0; i < kSweepLen; ++i) dot += x[i] * sweep_[size_t(i)];
        const double match = std::fabs(dot) / std::sqrt(energy * sweepEnergy);
        // The first strong match wins, so an echo off a wall is not chosen.
        if (match > best * 1.1) { best = match; bestLag = lag; }
        else if (match > best) { best = match; if (lag - bestLag < 48) bestLag = lag; }
      }
      energy += double(x[kSweepLen]) * x[kSweepLen] - double(x[0]) * x[0];
    }
    if (best > 0.35 && bestLag >= 0) found.push_back(bestLag * 1000.0 / kRate);
  }
  r.found = int(found.size());
  if (r.found < 3) {
    r.message = "The test sound was not heard clearly. Unplug earphones, turn the volume up and try in a quiet room.";
    return r;
  }
  std::sort(found.begin(), found.end());
  r.ms = found[found.size() / 2];
  // Ignore a single stray result when judging consistency.
  std::vector<double> near;
  for (double f : found) if (std::fabs(f - r.ms) < 15) near.push_back(f);
  r.spreadMs = near.back() - near.front();
  r.found = int(near.size());
  r.ok = r.found >= 3;
  if (!r.ok) r.message = "The results did not agree with each other. Try again in a quieter place.";
  return r;
}

}  // namespace million
