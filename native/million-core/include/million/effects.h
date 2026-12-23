// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <memory>
#include <string>
#include <vector>

namespace million {

// A real-time effect on interleaved stereo. process() never allocates.
class Effect {
 public:
  virtual ~Effect() = default;
  virtual void prepare(int sampleRate) = 0;
  virtual void reset() = 0;
  virtual void process(float* stereo, int frames) noexcept = 0;
  // Settings are in real units (dB, Hz, ms). Returns false for unknown names.
  virtual bool set(const std::string& name, float value) = 0;
  // How long sound can continue after the input stops, in seconds.
  virtual float tailSeconds() const { return 0.0f; }
};

// "million.eq", "million.compressor", "million.delay", "million.reverb".
// Returns null for a type this version does not know.
std::unique_ptr<Effect> makeEffect(const std::string& type);

struct ParamInfo { const char* name; float min, max, initial; };
std::vector<ParamInfo> effectParams(const std::string& type);

}  // namespace million
