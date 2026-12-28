// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "support.h"

#include <cstdio>

#include "million/media_file.h"
#include "mp3_export.h"

using namespace million;

// A tune with moving notes, so a shift in time cannot hide.
static std::vector<float> tune(int seconds, int ch) {
  std::vector<float> x(size_t(seconds * 48000 * ch));
  double phase = 0;
  for (int i = 0; i < seconds * 48000; ++i) {
    const double hz = 220 * std::pow(2.0, ((i / 9600) * 7 % 12) / 12.0);
    phase += 2 * M_PI * hz / 48000;
    const double env = std::exp(-double(i % 9600) / 4000);
    for (int c = 0; c < ch; ++c) x[size_t(i * ch + c)] = float(0.5 * env * std::sin(phase * (c ? 1.5 : 1)));
  }
  return x;
}

TEST(roundTrip, "MP3: the encoded song is the same music, in time, at the right size") {
  for (int ch : {1, 2}) for (int kbps : {128, 320}) {
    saveWav(tmp("a.wav"), tune(10, ch), ch, 24);
    const Mp3Result r = encodeMp3(tmp("a.wav"), tmp("a.mp3"), kbps, "Ọmọ mi 🎵");
    if (!r.ok) std::cout << "    " << r.error << "\n";
    CHECK(r.ok); CHECK(r.frames == 480000); CHECK(r.encoder.find("LAME 3.100") == 0);
    NEAR(double(r.bytes) / 10, kbps * 125.0, kbps * 125 * 0.02);
    const FileImport back = importFile(tmp("a.mp3"), tmp("b.wav"));
    CHECK(back.ok); CHECK(back.decoder == "mp3");
    const Alignment a = alignAudio(tmp("a.wav"), tmp("b.wav"));
    CHECK(a.ok); CHECK(a.match > 0.99); NEAR(double(a.lagFrames), 0, 2); NEAR(double(a.framesB), 480000, 2400);
    std::cout << "    " << ch << " channel, " << kbps << " kbps: match " << a.match << ", " << a.lagFrames << " samples late, length " << a.framesB << "\n";
  }
}
TEST(cover, "MP3: the cover picture is inside, byte for byte, and the music still starts on time") {
  saveWav(tmp("c.wav"), tune(3, 2), 2, 24); std::string pic = "\xFF\xD8\xFF"; for (int i = 0; i < 70000; ++i) pic += char(i * 7 % 256);
  { std::FILE* f = std::fopen(tmp("c.jpg").c_str(), "wb"); std::fwrite(pic.data(), 1, pic.size(), f); std::fclose(f); }
  CHECK(encodeMp3(tmp("c.wav"), tmp("c.mp3"), 320, "Song", tmp("c.jpg")).ok); std::string all(200000, 0); { std::FILE* f = std::fopen(tmp("c.mp3").c_str(), "rb"); all.resize(std::fread(&all[0], 1, all.size(), f)); std::fclose(f); }
  const size_t at = all.find("APIC"); CHECK(at != std::string::npos && at < 200); CHECK(all.compare(at + 10, 14, std::string("\0image/jpeg\0\3\0", 14)) == 0); CHECK(all.compare(at + 24, pic.size(), pic) == 0);
  CHECK(importFile(tmp("c.mp3"), tmp("cb.wav")).ok); const Alignment a = alignAudio(tmp("c.wav"), tmp("cb.wav")); CHECK(a.ok && a.match > 0.99); NEAR(double(a.lagFrames), 0, 2);
  CHECK(encodeMp3(tmp("c.wav"), tmp("c2.mp3"), 320, "Song", tmp("nothing.jpg")).ok);  // a missing picture never stops an export
}
TEST(bad, "MP3: problems are reported and leave no broken file") {
  CHECK(!encodeMp3(tmp("none.wav"), tmp("n.mp3"), 320, "").ok);
  saveWav(tmp("a.wav"), tune(1, 2), 2, 16);
  CHECK(!encodeMp3(tmp("a.wav"), "/nowhere/x.mp3", 320, "").ok);
  CHECK(!encodeMp3(tmp("a.wav"), "/dev/full/x.mp3", 320, "").ok);
  std::FILE* f = std::fopen(tmp("n.mp3.part").c_str(), "rb"); CHECK(!f);
}

TEST(progress, "MP3: progress rises to the end, and cancelling leaves nothing behind") {
  saveWav(tmp("p.wav"), tune(5, 2), 2, 16);
  float last = 0; int steps = 0;
  CHECK(encodeMp3(tmp("p.wav"), tmp("p.mp3"), 320, "", "", [&](float f) { CHECK(f > last); last = f; ++steps; return true; }).ok);
  CHECK(last == 1.0f); CHECK(steps > 20);
  const Mp3Result r = encodeMp3(tmp("p.wav"), tmp("stop.mp3"), 320, "", "", [](float f) { return f < 0.5f; });
  CHECK(!r.ok); CHECK(r.error == "Export cancelled");
  for (auto n : {"stop.mp3", "stop.mp3.part"}) { std::FILE* f = std::fopen(tmp(n).c_str(), "rb"); CHECK(!f); }
}

int main() {
  int bad = 0;
  for (auto& t : tests()) { const int before = failures(); std::cout << "  " << t.name << std::endl; t.body(); if (failures() != before) ++bad; }
  std::cout << "\n" << tests().size() - size_t(bad) << " of " << tests().size() << " tests passed\n";
  return bad ? 1 : 0;
}
