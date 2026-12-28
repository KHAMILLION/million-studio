// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <optional>
#include <string>

namespace million {

// Everything the engine needs from a platform. Android implements this with
// Oboe. An iPhone version implements it with Core Audio. Nothing else in the
// engine knows which platform it runs on.

struct DeviceConfig {
  int sampleRate = 48000;
  bool input = false;    // open the microphone as well
  int inputDevice = 0;   // the system's number for one microphone, 0 to let it choose
  int bufferBursts = 2;  // larger is safer on slow phones, but adds delay
};

struct DeviceInfo {
  std::string api = "none";
  int sampleRate = 0;
  int framesPerBurst = 0;
  int bufferFrames = 0;
  bool lowLatency = false;
  bool exclusive = false;
  int inputDevice = 0;   // the microphone that was really opened
};

class AudioCallback {
 public:
  virtual ~AudioCallback() = default;
  // Real-time thread. `in` is mono and null when the microphone is closed.
  // `out` is interleaved stereo.
  virtual void process(const float* in, float* out, int frames) noexcept = 0;
  // The device vanished, for example a headset was unplugged.
  virtual void deviceLost() noexcept = 0;
};

class AudioDevice {
 public:
  virtual ~AudioDevice() = default;
  // Opens and starts. No callback runs before this or after close() returns.
  virtual bool open(const DeviceConfig& config, AudioCallback* callback, std::string& error) = 0;
  virtual void close() = 0;
  virtual DeviceInfo info() const = 0;
  // Output plus input delay as reported by the system, if it can tell.
  virtual std::optional<double> roundTripLatencyMs() = 0;
  // Dropouts counted by the system since open().
  virtual int xruns() = 0;
};

}  // namespace million
