// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <complex>
#include <utility>
#include <vector>

namespace million {

// In place. The size is a power of two, and `turn` holds the first half of the circle.
inline void fft(std::vector<std::complex<float>>& x, const std::vector<std::complex<float>>& turn) {
  const size_t n = x.size();
  for (size_t i = 1, j = 0; i < n; ++i) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(x[i], x[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1)
    for (size_t i = 0; i < n; i += len)
      for (size_t k = 0, step = n / len; k < len / 2; ++k) {
        const auto a = x[i + k], b = x[i + k + len / 2] * turn[k * step];
        x[i + k] = a + b;
        x[i + k + len / 2] = a - b;
      }
}

}  // namespace million
