// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "million/audio_device.h"
#include "million/wav.h"

// A pretend phone. It runs the engine's callback on its own thread, and can
// feed the speaker back into the microphone after a known delay, so the true
// answer to every timing test is known.
class SimDevice : public million::AudioDevice {
 public:
  struct Options {
    double speed = 20;        // times faster than real time
    int burst = 192;
    int loopDelay = 0;        // frames from speaker to microphone, 0 = no loop
    float loopGain = 0.5f, noise = 0;
    int echoDelay = 0;        // a second, weaker path, like a wall
    bool reportLatency = true;
    int loseAfterCallbacks = -1;
    size_t reserveSeconds = 20;
  };
  explicit SimDevice(Options o) : o_(o) {}
  ~SimDevice() override { close(); }

  bool open(const million::DeviceConfig& c, million::AudioCallback* cb, std::string& error) override {
    if (refuse) { error = "Microphone is in use"; return false; }
    config = c;
    running_ = true;
    captured.clear();
    played = 0;
    captured.reserve(o_.reserveSeconds * 96000);
    thread_ = std::thread([this, cb] { run(cb); });
    return true;
  }
  void close() override { running_ = false; if (thread_.joinable()) thread_.join(); }
  million::DeviceInfo info() const override { return {"sim", 48000, o_.burst, o_.burst * 2, true, true}; }
  std::optional<double> roundTripLatencyMs() override {
    if (!o_.reportLatency) return std::nullopt;
    return o_.loopDelay / 48.0;
  }
  int xruns() override { return 0; }

  std::vector<float> captured;  // everything sent to the speaker; read after close()
  million::DeviceConfig config;
  bool refuse = false;
  std::atomic<bool> pauseClock{false};
  std::atomic<int64_t> played{0};  // frames sent to the speaker so far; safe to read while running

 private:
  void run(million::AudioCallback* cb) {
    std::vector<float> out(size_t(o_.burst) * 2), in(size_t(o_.burst));
    uint32_t seed = 1;
    int calls = 0;
    auto next = std::chrono::steady_clock::now();
    while (running_) {
      if (pauseClock) { std::this_thread::sleep_for(std::chrono::milliseconds(1)); next = std::chrono::steady_clock::now(); continue; }
      const int64_t base = int64_t(captured.size() / 2);
      for (int i = 0; i < o_.burst; ++i) {
        float x = 0;
        auto tap = [&](int d, float g) { const int64_t f = base + i - d; if (d > 0 && f >= 0 && f < base) x += captured[size_t(2 * f)] * g; };
        tap(o_.loopDelay, o_.loopGain);
        tap(o_.echoDelay, o_.loopGain * 0.6f);
        seed = seed * 1664525u + 1013904223u;
        in[size_t(i)] = x + o_.noise * float(double(seed) / 2147483648.0 - 1.0);
      }
      cb->process(config.input ? in.data() : nullptr, out.data(), o_.burst);
      captured.insert(captured.end(), out.begin(), out.end());
      played += o_.burst;
      if (++calls == o_.loseAfterCallbacks) { cb->deviceLost(); while (running_) std::this_thread::sleep_for(std::chrono::milliseconds(1)); return; }
      next += std::chrono::nanoseconds(int64_t(1e9 * o_.burst / 48000 / o_.speed));
      const auto now = std::chrono::steady_clock::now();
      if (now > next + std::chrono::milliseconds(2)) next = now;  // a real phone never races to catch up
      std::this_thread::sleep_until(next);
    }
  }
  Options o_;
  std::thread thread_;
  std::atomic<bool> running_{false};
};

// ---- A very small test runner ----
struct Test { const char* name; std::function<void()> body; };
inline std::vector<Test>& tests() { static std::vector<Test> t; return t; }
inline int& failures() { static int f = 0; return f; }
struct AddTest { AddTest(const char* n, std::function<void()> b) { tests().push_back({n, std::move(b)}); } };
#define TEST(id, name) static void id(); static AddTest add_##id(name, id); static void id()
#define CHECK(c) do { if (!(c)) { ++failures(); std::cout << "    FAILED line " << __LINE__ << ": " #c "\n"; } } while (0)
#define NEAR(a, b, tol) do { const double va = (a), vb = (b); if (!(std::fabs(va - vb) <= (tol))) { ++failures(); \
  std::cout << "    FAILED line " << __LINE__ << ": " #a " = " << va << ", expected " << vb << " +/- " << (tol) << "\n"; } } while (0)

inline std::string tmp(const std::string& n) {
  static const std::string dir = [] { char t[] = "/tmp/million-XXXXXX"; return std::string(mkdtemp(t)); }();
  return dir + "/" + n;
}
inline void saveWav(const std::string& p, const std::vector<float>& x, int ch, int bits = 32) {
  million::WavWriter w;
  if (!w.open(p, 48000, ch, bits) || !w.write(x.data(), int64_t(x.size()) / ch) || !w.close()) { std::cout << "cannot write " << p << "\n"; std::exit(2); }
}
inline std::vector<float> loadWav(const std::string& p, int* ch = nullptr) {
  million::WavReader r; std::string e;
  if (!r.open(p, e)) { std::cout << "    " << e << "\n"; ++failures(); return {}; }
  std::vector<float> x(size_t(r.frames() * r.channels()));
  r.read(0, x.data(), r.frames());
  if (ch) *ch = r.channels();
  return x;
}
