// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstring>
#include <vector>

namespace million {

// Single-producer, single-consumer ring of floats. Never locks or allocates
// after construction, so either side may be the real-time audio thread.
class SpscRing {
 public:
  explicit SpscRing(size_t minCapacity) {
    size_t c = 1;
    while (c < minCapacity) c <<= 1;
    data_.assign(c, 0.0f);
    mask_ = c - 1;
  }
  size_t capacity() const { return mask_ + 1; }
  size_t available() const {
    return write_.load(std::memory_order_acquire) - read_.load(std::memory_order_acquire);
  }
  size_t space() const { return capacity() - available(); }

  size_t write(const float* src, size_t n) {
    const size_t w = write_.load(std::memory_order_relaxed);
    n = std::min(n, capacity() - (w - read_.load(std::memory_order_acquire)));
    const size_t at = w & mask_, first = std::min(n, capacity() - at);
    if (n) {
      std::memcpy(&data_[at], src, first * sizeof(float));
      std::memcpy(data_.data(), src + first, (n - first) * sizeof(float));
    }
    write_.store(w + n, std::memory_order_release);
    return n;
  }
  // dst may be null, which discards.
  size_t read(float* dst, size_t n) {
    const size_t r = read_.load(std::memory_order_relaxed);
    n = std::min(n, write_.load(std::memory_order_acquire) - r);
    const size_t at = r & mask_, first = std::min(n, capacity() - at);
    if (dst && n) {
      std::memcpy(dst, &data_[at], first * sizeof(float));
      std::memcpy(dst + first, data_.data(), (n - first) * sizeof(float));
    }
    read_.store(r + n, std::memory_order_release);
    return n;
  }

 private:
  std::vector<float> data_;
  size_t mask_ = 0;
  alignas(64) std::atomic<size_t> write_{0};
  alignas(64) std::atomic<size_t> read_{0};
};

}  // namespace million
