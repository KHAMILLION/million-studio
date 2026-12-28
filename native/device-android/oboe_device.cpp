// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "oboe_device.h"

#include <algorithm>

namespace million {
namespace {
constexpr int32_t kChunk = 4096;
}

OboeDevice::OboeDevice() : input_(kChunk), discard_(kChunk) {}

bool OboeDevice::open(const DeviceConfig& c, AudioCallback* callback, std::string& error) {
  close();
  callback_ = callback;
  auto fail = [&](const char* what, oboe::Result r) {
    error = std::string(what) + " (" + oboe::convertToText(r) + ")";
    close();
    return false;
  };

  oboe::AudioStreamBuilder out;
  out.setDirection(oboe::Direction::Output)
      ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
      ->setSharingMode(oboe::SharingMode::Exclusive)  // Oboe falls back to shared
      ->setFormat(oboe::AudioFormat::Float)
      ->setFormatConversionAllowed(true)
      ->setChannelCount(oboe::ChannelCount::Stereo)
      ->setChannelConversionAllowed(true)
      ->setSampleRate(c.sampleRate)
      ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::Medium)
      ->setUsage(oboe::Usage::Media)
      ->setContentType(oboe::ContentType::Music)
      ->setDataCallback(this)
      ->setErrorCallback(this);
  oboe::Result r = out.openStream(out_);
  if (r != oboe::Result::OK) return fail("The speaker could not be opened", r);

  const int32_t burst = std::max(1, out_->getFramesPerBurst());
  out_->setBufferSizeInFrames(burst * std::max(1, c.bufferBursts));

  if (c.input) {
    oboe::AudioStreamBuilder in;
    in.setDirection(oboe::Direction::Input)
        ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
        ->setSharingMode(oboe::SharingMode::Exclusive)
        ->setFormat(oboe::AudioFormat::Float)
        ->setFormatConversionAllowed(true)
        ->setChannelCount(oboe::ChannelCount::Mono)
        ->setChannelConversionAllowed(true)
        ->setSampleRate(c.sampleRate)
        ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::Medium)
        // Chosen because phones add the least automatic volume and noise
        // processing to this input, which matters for singing.
        ->setInputPreset(oboe::InputPreset::VoiceRecognition)
        ->setBufferCapacityInFrames(std::max(burst * 8, c.sampleRate / 10))
        ->setErrorCallback(this);
    if (c.inputDevice > 0) in.setDeviceId(c.inputDevice);
    r = in.openStream(in_);
    if (r != oboe::Result::OK && c.inputDevice > 0) {  // it was just unplugged: use any other
      in.setDeviceId(oboe::kUnspecified);
      r = in.openStream(in_);
    }
    if (r != oboe::Result::OK) return fail("The microphone could not be opened", r);
    settle_ = c.sampleRate / 10;
    cushion_ = std::max(1, in_->getFramesPerBurst());
    primed_ = false;
    owed_ = 0;
    gaps_ = 0;
    r = in_->requestStart();
    if (r != oboe::Result::OK) return fail("The microphone could not be started", r);
  }

  info_.inputDevice = in_ ? in_->getDeviceId() : 0;
  info_.api = oboe::convertToText(out_->getAudioApi());
  info_.sampleRate = out_->getSampleRate();
  info_.framesPerBurst = burst;
  info_.bufferFrames = out_->getBufferSizeInFrames();
  info_.lowLatency = out_->getPerformanceMode() == oboe::PerformanceMode::LowLatency;
  info_.exclusive = out_->getSharingMode() == oboe::SharingMode::Exclusive;
  r = out_->requestStart();
  if (r != oboe::Result::OK) return fail("The speaker could not be started", r);
  return true;
}

void OboeDevice::close() {
  // Output first: its callback is what reads the input stream.
  if (out_) { out_->stop(); out_->close(); }
  if (in_) { in_->stop(); in_->close(); }
  out_.reset();
  in_.reset();
}

// The speaker's clock drives everything, and the microphone is read in the
// same callback. That ties every recorded sample to a song position.
void OboeDevice::readInput(int32_t frames) {
  std::fill(input_.begin(), input_.begin() + frames, 0.0f);
  auto read = [this](float* to, int32_t n) {
    auto r = in_->read(to, n, 0);
    return r ? r.value() : 0;
  };
  if (settle_ > 0) {  // throw away what piled up while starting
    settle_ -= frames;
    while (read(discard_.data(), kChunk) > 0) {}
    return;
  }
  const int32_t ready = in_->getAvailableFrames().value();
  if (!primed_) {  // then keep one burst in hand against small delays
    if (ready < frames + cushion_) return;
    primed_ = true;
  }
  if (owed_ > 0) {  // late audio is skipped, so the take stays in time
    const int32_t skip = int32_t(std::min<int64_t>({owed_, std::max(0, ready - frames), int64_t(kChunk)}));
    if (skip > 0) owed_ -= read(discard_.data(), skip);
  }
  const int32_t got = read(input_.data(), frames);
  if (got < frames) {
    owed_ += frames - got;
    gaps_ += frames - got;
  }
}

oboe::DataCallbackResult OboeDevice::onAudioReady(oboe::AudioStream*, void* data, int32_t frames) {
  float* out = static_cast<float*>(data);
  while (frames > 0) {
    const int32_t n = std::min(frames, kChunk);
    if (in_) readInput(n);
    callback_->process(in_ ? input_.data() : nullptr, out, n);
    out += n * 2;
    frames -= n;
  }
  return oboe::DataCallbackResult::Continue;
}

void OboeDevice::onErrorAfterClose(oboe::AudioStream*, oboe::Result) {
  if (callback_) callback_->deviceLost();
}

std::optional<double> OboeDevice::roundTripLatencyMs() {
  if (!out_ || !in_) return std::nullopt;
  auto o = out_->calculateLatencyMillis();
  auto i = in_->calculateLatencyMillis();
  if (!o || !i) return std::nullopt;
  const double ms = o.value() + i.value();
  return ms > 0 && ms < 1000 ? std::optional<double>(ms) : std::nullopt;
}

int OboeDevice::xruns() {
  if (!out_) return 0;
  auto r = out_->getXRunCount();
  return r ? r.value() : 0;
}

}  // namespace million
