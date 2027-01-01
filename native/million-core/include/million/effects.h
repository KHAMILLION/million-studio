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
  // The same by its place in effectParams(). Safe on the audio thread.
  virtual void set(size_t place, float value) noexcept = 0;
  // Another sound that decides what a compressor or a gate does, for the next process(). Null is its own.
  virtual void listen(const float*) noexcept {}
  // Gives only what it adds, without the sound that goes in: for an effect that
  // many tracks share. False when that makes no sense for this one.
  virtual bool alone(bool) { return false; }
  // How long sound can continue after the input stops, in seconds.
  virtual float tailSeconds() const { return 0.0f; }
  // The most it turned the sound down since the last call, in dB: 0 or less.
  virtual float reduction() noexcept { return 0.0f; }
};

// "million.eq", "million.compressor", "million.delay", "million.reverb",
// "million.limiter", "million.deesser", "million.gate", "million.heat",
// "million.drive", "million.motion", "million.wide", "million.voice",
// "million.muffle", "million.smash", "million.shimmer", "million.stack",
// "million.rattle", "million.chop", "million.backwards", "million.lofi",
// "million.room", "million.plate", "million.hall", "million.spring",
// "million.crush", "million.rotary", "million.ring", "million.punch",
// "million.bands" and the delays of effects_delay.h. The limiter answers 63
// samples late, because it looks ahead.
// Returns null for a type this version does not know.
std::unique_ptr<Effect> makeEffect(const std::string& type);

struct ParamInfo { const char* name; float min, max, initial; };
std::vector<ParamInfo> effectParams(const std::string& type);
// How much of one processor core an effect needs here, 0 to 1. Takes a moment.
double effectCost(const std::string& type);

}  // namespace million
