// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/media_file.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>

#include "million/import_writer.h"
#include "million/session.h"

#define DR_MP3_IMPLEMENTATION
#define DR_MP3_FLOAT_OUTPUT
#if defined(__GNUC__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wextra"
#endif
#include "dr_mp3.h"
#if defined(__GNUC__)
#pragma GCC diagnostic pop
#endif

namespace million {
namespace {
constexpr int64_t kBlock = 4096;

enum class Kind { Other, Wav, Mp3 };
Kind sniff(const std::string& path) {
  unsigned char h[12] = {};
  std::FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return Kind::Other;
  const size_t n = std::fread(h, 1, sizeof h, f);
  std::fclose(f);
  if (n == 12 && !std::memcmp(h, "RIFF", 4) && !std::memcmp(h + 8, "WAVE", 4)) return Kind::Wav;
  if (n >= 3 && !std::memcmp(h, "ID3", 3)) return Kind::Mp3;
  // An MP3 frame starts with 11 set bits; layer III is bits 01.
  if (n >= 4 && h[0] == 0xFF && (h[1] & 0xE0) == 0xE0 && ((h[1] >> 1) & 3) == 1) return Kind::Mp3;
  return Kind::Other;
}
}  // namespace

FileImport importFile(const std::string& source, const std::string& destination) {
  FileImport r;
  const Kind kind = sniff(source);
  if (kind == Kind::Other) return r;
  std::vector<float> buffer;
  ImportWriter out;
  auto fail = [&](const char* m) { r.handled = true; r.error = m; out.finish(); std::remove(destination.c_str()); return r; };

  if (kind == Kind::Wav) {
    WavReader in;
    std::string why;
    if (!in.open(source, why)) return r;  // a rarer WAV type: the platform may know it
    r.decoder = "wav";
    if (!out.open(destination, in.sampleRate(), in.channels(), in.bits() == 16 ? 16 : 24)) return fail("The audio could not be saved");
    buffer.resize(size_t(kBlock * in.channels()));
    for (int64_t at = 0; at < in.frames();) {
      const int64_t n = in.read(at, buffer.data(), kBlock);
      if (n <= 0) break;
      if (!out.write(buffer.data(), n)) return fail("The audio could not be saved. Storage may be full.");
      at += n;
    }
  } else {
    drmp3 mp3;
    if (!drmp3_init_file(&mp3, source.c_str(), nullptr)) return r;
    struct Close { drmp3* m; ~Close() { drmp3_uninit(m); } } close{&mp3};
    r.decoder = "mp3";
    if (!out.open(destination, int(mp3.sampleRate), int(mp3.channels))) return fail("The audio could not be saved");
    buffer.resize(size_t(kBlock * mp3.channels));
    while (const drmp3_uint64 n = drmp3_read_pcm_frames_f32(&mp3, drmp3_uint64(kBlock), buffer.data()))
      if (!out.write(buffer.data(), int64_t(n))) return fail("The audio could not be saved. Storage may be full.");
  }
  r.handled = true;
  r.channels = out.channels();
  if (!out.finish()) return fail("No sound could be read from this file");
  r.frames = out.frames();
  r.ok = true;
  return r;
}

Alignment alignAudio(const std::string& pathA, const std::string& pathB, int maxLag) {
  Alignment r;
  WavReader a, b;
  if (!a.open(pathA, r.error) || !b.open(pathB, r.error)) return r;
  r.framesA = a.frames(); r.framesB = b.frames();
  auto mono = [](WavReader& w, int64_t from, int64_t count) {
    std::vector<float> x(size_t(count * w.channels())), m(static_cast<size_t>(count));
    const int64_t got = w.read(from, x.data(), count);
    for (int64_t i = 0; i < got; ++i) for (int c = 0; c < w.channels(); ++c) m[size_t(i)] += x[size_t(i * w.channels() + c)];
    return m;
  };
  const int64_t length = std::min<int64_t>(std::min(a.frames(), b.frames()) - 2 * maxLag, kRate);
  if (length < kRate / 10) { r.error = "Too short to compare"; return r; }
  const auto x = mono(a, maxLag, length), y = mono(b, 0, length + 2 * maxLag);
  double ex = 0, ey = 0;
  for (float v : x) ex += double(v) * v;
  for (int64_t i = 0; i < length; ++i) ey += double(y[size_t(i)]) * y[size_t(i)];
  for (int lag = 0; lag <= 2 * maxLag; ++lag) {
    float dot = 0;
    const float* p = &y[size_t(lag)];
    for (int64_t i = 0; i < length; ++i) dot += x[size_t(i)] * p[i];
    const double m = ex > 0 && ey > 1e-12 ? dot / std::sqrt(ex * ey) : 0;
    if (m > r.match) { r.match = m; r.lagFrames = lag - maxLag; }
    if (lag < 2 * maxLag) ey += double(p[length]) * p[length] - double(p[0]) * p[0];
  }
  r.ok = true;
  return r;
}

}  // namespace million
