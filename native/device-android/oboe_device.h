// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstring>  // Oboe 1.11 headers rely on it

#include <oboe/Oboe.h>

#include <atomic>
#include <memory>
#include <vector>

#include "million/audio_device.h"

namespace million {

// Android sound input and output through Google's Oboe library.
class OboeDevice : public AudioDevice,
                   private oboe::AudioStreamDataCallback,
                   private oboe::AudioStreamErrorCallback {
 public:
  OboeDevice();
  ~OboeDevice() override { close(); }
  bool open(const DeviceConfig& config, AudioCallback* callback, std::string& error) override;
  void close() override;
  DeviceInfo info() const override { return info_; }
  std::optional<double> roundTripLatencyMs() override;
  int xruns() override;
  int64_t inputGaps() const { return gaps_.load(); }

 private:
  oboe::DataCallbackResult onAudioReady(oboe::AudioStream* stream, void* data, int32_t frames) override;
  void onErrorAfterClose(oboe::AudioStream* stream, oboe::Result error) override;
  void readInput(int32_t frames);

  AudioCallback* callback_ = nullptr;
  std::shared_ptr<oboe::AudioStream> out_, in_;
  DeviceInfo info_;

  // Audio thread only.
  std::vector<float> input_, discard_;
  int32_t settle_ = 0, cushion_ = 0;
  int64_t owed_ = 0;
  bool primed_ = false;
  std::atomic<int64_t> gaps_{0};
};

}  // namespace million
