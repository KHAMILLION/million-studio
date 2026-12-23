// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <vector>

#include "million/audio_device.h"
#include "million/session.h"

namespace million {

// Plays five short sweeps and finds them again in the microphone signal. The
// result is the real delay a singer's take will have on this phone, with
// this headset or speaker.
struct LatencyResult {
  bool ok = false;
  double ms = 0;        // median of the five
  double spreadMs = 0;  // largest minus smallest; small means trustworthy
  int found = 0;        // how many of the five were heard clearly
  std::string message;
};

class LatencyProbe {
 public:
  LatencyProbe();
  void process(const float* in, float* out, int frames) noexcept;
  bool done() const { return done_.load(); }
  LatencyResult analyse() const;
  static constexpr int kSweeps = 5;

 private:
  std::vector<float> sweep_, recorded_;
  int64_t at_ = 0;
  std::atomic<bool> done_{false};
};

}  // namespace million
