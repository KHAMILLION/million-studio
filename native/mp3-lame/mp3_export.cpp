// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The only file that talks to LAME. LAME itself is under the LGPL and stays a
// separate library (libmp3lame.so), so anyone can replace it with their own.
#include "mp3_export.h"

#include <algorithm>
#include <cstdio>
#include <memory>
#include <vector>

#include "lame.h"
#include "million/wav.h"

namespace million {

Mp3Result encodeMp3(const std::string& wav, const std::string& target, int kbps, const std::string& title, const std::string& cover,
                    const std::function<bool(float)>& progress) {
  Mp3Result r;
  WavReader in;
  if (!in.open(wav, r.error)) return r;
  const int ch = in.channels();
  if (ch > 2) { r.error = "MP3 holds one or two channels only"; return r; }
  std::unique_ptr<lame_global_flags, int (*)(lame_global_flags*)> gf(lame_init(), lame_close);
  if (!gf) { r.error = "The MP3 encoder could not start"; return r; }
  lame_set_in_samplerate(gf.get(), in.sampleRate());
  lame_set_out_samplerate(gf.get(), in.sampleRate());
  lame_set_num_channels(gf.get(), ch);
  lame_set_num_samples(gf.get(), (unsigned long)in.frames());
  lame_set_brate(gf.get(), kbps);
  lame_set_quality(gf.get(), 2);
  lame_set_bWriteVbrTag(gf.get(), 1);  // tells players the exact start and length
  lame_set_write_id3tag_automatic(gf.get(), 0);
  if (lame_init_params(gf.get()) < 0) { r.error = "The MP3 encoder does not accept these settings"; return r; }

  const std::string part = target + ".part";
  std::FILE* out = std::fopen(part.c_str(), "wb+");
  if (!out) { r.error = "Cannot create the MP3 file"; return r; }
  bool ok = true;
  long tagAt = 0;
  auto put = [&](const unsigned char* data, int bytes) {
    if (bytes < 0 || std::fwrite(data, 1, size_t(bytes), out) != size_t(bytes)) ok = false;
  };
  // Song name and cover as ID3v2.3. Text in UTF-16, so every language works.
  std::vector<unsigned char> tag;
  auto frame = [&](const char* id, const std::vector<unsigned char>& data) {
    const uint32_t n = uint32_t(data.size());
    tag.insert(tag.end(), id, id + 4);
    for (int s = 24; s >= 0; s -= 8) tag.push_back((unsigned char)(n >> s & 255));
    tag.insert(tag.end(), {0, 0});
    tag.insert(tag.end(), data.begin(), data.end());
  };
  if (!title.empty()) {
    std::vector<unsigned char> text{1, 0xFF, 0xFE};
    for (size_t i = 0; i < title.size();) {
      const unsigned char c = (unsigned char)title[i];
      const int extra = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : c >= 0xC0 ? 1 : 0;
      uint32_t cp = extra ? c & (0x3F >> extra) : c;
      for (int k = 1; k <= extra && i + size_t(k) < title.size(); ++k) cp = (cp << 6) | ((unsigned char)title[i + size_t(k)] & 0x3F);
      i += size_t(extra) + 1;
      auto unit = [&](uint32_t u) { text.push_back((unsigned char)(u & 0xFF)); text.push_back((unsigned char)(u >> 8 & 0xFF)); };
      if (cp >= 0x10000) { cp -= 0x10000; unit(0xD800 + (cp >> 10)); unit(0xDC00 + (cp & 0x3FF)); } else unit(cp);
    }
    frame("TIT2", text);
  }
  if (std::FILE* f = cover.empty() ? nullptr : std::fopen(cover.c_str(), "rb")) {
    std::vector<unsigned char> pic{0};  // plain text, "image/jpeg", front cover, no description
    for (const char* c = "image/jpeg"; *c; ++c) pic.push_back((unsigned char)*c);
    pic.insert(pic.end(), {0, 3, 0});
    const size_t before = pic.size();
    unsigned char b[8192];
    for (size_t n; pic.size() < 8u << 20 && (n = std::fread(b, 1, sizeof b, f)) > 0;) pic.insert(pic.end(), b, b + n);
    std::fclose(f);
    if (pic.size() > before) frame("APIC", pic);
  }
  if (!tag.empty()) {
    const size_t n = tag.size();
    const unsigned char head[10] = {'I', 'D', '3', 3, 0, 0, (unsigned char)(n >> 21 & 127), (unsigned char)(n >> 14 & 127), (unsigned char)(n >> 7 & 127), (unsigned char)(n & 127)};
    put(head, 10);
    put(tag.data(), int(n));
    tagAt = 10 + long(n);
  }

  constexpr int kBlock = 4608;
  std::vector<float> pcm(size_t(kBlock * ch));
  std::vector<unsigned char> mp3(size_t(kBlock * 5 / 4 + 7200));
  for (int64_t at = 0; ok && at < in.frames();) {
    const int64_t got = in.read(at, pcm.data(), kBlock);
    if (got <= 0) { r.error = "The exported song could not be read"; ok = false; break; }
    for (auto& x : pcm) x = std::clamp(x, -1.0f, 1.0f);
    put(mp3.data(), ch == 2 ? lame_encode_buffer_interleaved_ieee_float(gf.get(), pcm.data(), int(got), mp3.data(), int(mp3.size()))
                            : lame_encode_buffer_ieee_float(gf.get(), pcm.data(), pcm.data(), int(got), mp3.data(), int(mp3.size())));
    at += got;
    r.frames = at;
    if (progress && !progress(float(double(at) / double(in.frames())))) { r.error = "Export cancelled"; ok = false; }
  }
  if (ok) put(mp3.data(), lame_encode_flush(gf.get(), mp3.data(), int(mp3.size())));
  if (ok) {
    std::fflush(out);
    std::fseek(out, 0, SEEK_END);
    r.bytes = std::ftell(out);
    const size_t n = lame_get_lametag_frame(gf.get(), mp3.data(), mp3.size());
    if (n > 0 && n <= mp3.size() && std::fseek(out, tagAt, SEEK_SET) == 0) put(mp3.data(), int(n));
  }
  ok = (std::fclose(out) == 0) && ok;
  if (!ok || std::rename(part.c_str(), target.c_str())) {
    std::remove(part.c_str());
    if (r.error.empty()) r.error = "The MP3 could not be written. Storage may be full.";
    return r;
  }
  r.encoder = std::string("LAME ") + get_lame_short_version();
  r.ok = true;
  return r;
}

}  // namespace million
