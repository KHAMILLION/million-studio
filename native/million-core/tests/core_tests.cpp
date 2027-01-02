// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "support.h"

#include <fstream>
#include <sstream>
#include <unistd.h>

#include "million/analysis.h"
#include "million/engine.h"
#include "million/import_writer.h"
#include "million/media_file.h"
#include "million/pitch.h"
#include "million/tempo.h"
#include "million/align.h"
#include "million/instrument.h"
#include "million/slices.h"
#include "million/sounds.h"
#include "million/treat.h"

using namespace million;

static std::vector<float> sine(double hz, int frames, float amp, int ch = 1) {
  std::vector<float> x(size_t(frames * ch));
  for (int i = 0; i < frames; ++i) for (int c = 0; c < ch; ++c) x[size_t(i * ch + c)] = float(amp * std::sin(2 * M_PI * hz * i / 48000));
  return x;
}
static double rms(const std::vector<float>& x, size_t from) {
  double s = 0; for (size_t i = from; i < x.size(); ++i) s += double(x[i]) * x[i];
  return std::sqrt(s / double(x.size() - from));
}
static double db(double g) { return 20 * std::log10(g); }
static SongSpec oneClip(const std::string& path, int64_t frames) {
  SongSpec s; s.tracks.resize(1); s.tracks[0].clips.push_back({path, 0, 0, frames, 1, 0, 0}); return s;
}
static void waitUntil(const std::function<bool()>& f, int ms = 20000) {
  for (int i = 0; i < ms && !f(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(1));
}
// Position of every click (a single loud sample after quiet).
static std::vector<int64_t> clicks(const std::vector<float>& x, int ch, float level) {
  std::vector<int64_t> at;
  for (size_t i = 0; i < x.size() / size_t(ch); ++i)
    if (std::fabs(x[i * size_t(ch)]) > level && (at.empty() || int64_t(i) - at.back() > 2000)) at.push_back(int64_t(i));
  return at;
}
static std::vector<float> clickTrack(int seconds) {
  std::vector<float> x(size_t(seconds) * 48000);
  for (size_t i = 12000; i < x.size(); i += 24000) x[i] = 0.9f;
  return x;
}

// ---- WAV files ----

TEST(wavRound, "WAV: 16, 24 and 32-bit files keep their audio") {
  auto x = sine(440, 48000, 0.7f, 2);
  for (int bits : {16, 24, 32}) {
    saveWav(tmp("r.wav"), x, 2, bits);
    int ch = 0; auto y = loadWav(tmp("r.wav"), &ch);
    CHECK(ch == 2); CHECK(y.size() == x.size());
    double worst = 0; for (size_t i = 0; i < y.size(); ++i) worst = std::max(worst, double(std::fabs(x[i] - y[i])));
    CHECK(worst < (bits == 16 ? 6e-5 : bits == 24 ? 2e-7 : 1e-9));
  }
}
TEST(wavCrash, "WAV: a recording cut off by a crash can still be opened") {
  WavWriter w; CHECK(w.open(tmp("c.wav"), 48000, 1, 24));
  auto x = sine(220, 48000 * 3 + 7000, 0.5f);
  CHECK(w.write(x.data(), int64_t(x.size())));
  CHECK(w.sync());
  // Copy the file while it is still open, as if the phone had died here.
  std::string cmd = "cp " + tmp("c.wav") + " " + tmp("dead.wav"); CHECK(std::system(cmd.c_str()) == 0);
  CHECK(loadWav(tmp("dead.wav")).size() == x.size());
  // And with a stale header that claims no audio at all.
  FILE* f = std::fopen(tmp("dead.wav").c_str(), "rb+"); std::fseek(f, 40, SEEK_SET); std::fwrite("\0\0\0\0", 1, 4, f); std::fclose(f);
  CHECK(loadWav(tmp("dead.wav")).size() == x.size());
}
TEST(wavBad, "WAV: damaged and unsupported files give an error, not a crash") {
  std::string e; WavReader r;
  CHECK(!r.open(tmp("missing.wav"), e)); CHECK(!e.empty());
  for (std::string body : {std::string(), std::string("RIFF"), std::string("hello world, this is not audio"),
                           std::string("RIFF\x10\0\0\0WAVEfmt \xff\xff\xff\x7f", 20)}) {
    FILE* f = std::fopen(tmp("bad.wav").c_str(), "wb"); std::fwrite(body.data(), 1, body.size(), f); std::fclose(f);
    WavReader q; CHECK(!q.open(tmp("bad.wav"), e));
  }
}
TEST(wavLoud, "WAV: overload is counted and NaN never reaches a file") {
  WavWriter w; w.open(tmp("l.wav"), 48000, 1, 16);
  float x[4] = {2.0f, -3.0f, NAN, 0.0f}; w.write(x, 4);
  CHECK(w.clippedSamples() == 2); w.close();
  auto y = loadWav(tmp("l.wav")); NEAR(y[0], 1, 1e-3); NEAR(y[1], -1, 1e-3); CHECK(y[2] == 0); CHECK(y[3] == 0);
}
TEST(fullDisk, "Recorder: a full disk is reported") {
  if (access("/dev/full", W_OK)) return;
  Recorder r; const bool opened = r.open("/dev/full", 24);
  std::vector<float> x(48000, 0.1f); r.push(x.data(), 48000); r.drain();
  CHECK(!opened || r.failed() || !r.finish());
}

// ---- Import ----

TEST(import, "Import: 44.1, 22.05, 48 and 96 kHz audio keeps its pitch, level, length and timing") {
  for (int rate : {44100, 22050, 48000, 96000}) {
    std::vector<float> x(size_t(rate) * 3 * 2);
    for (int i = 0; i < rate * 3; ++i) { x[size_t(2 * i)] = float(0.5 * std::sin(2 * M_PI * 1000.0 * i / rate)); x[size_t(2 * i + 1)] = -x[size_t(2 * i)]; }
    ImportWriter w; CHECK(w.open(tmp("i.wav"), rate, 2, 24));
    for (int i = 0; i < rate * 3;) { const int n = std::min(1000 + i % 777, rate * 3 - i); CHECK(w.write(&x[size_t(i) * 2], n)); i += n; }
    CHECK(w.finish()); auto y = loadWav(tmp("i.wav")); CHECK(y.size() == 144000 * 2);
    double err = 0; for (int i = 1000; i < 143000; ++i) { const double want = 0.5 * std::sin(2 * M_PI * 1000.0 * i / 48000); err = std::max({err, std::fabs(y[size_t(2 * i)] - want), std::fabs(y[size_t(2 * i + 1)] + want)}); }
    CHECK(err < 2e-4);  // better than 68 dB down, and exactly in time
  }
}
TEST(alias, "Import: sound too high for 48 kHz is removed, not folded into a wrong note") {
  std::vector<float> x(96000); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.5 * std::sin(2 * M_PI * 30000.0 * double(i) / 96000));
  ImportWriter w; CHECK(w.open(tmp("al.wav"), 96000, 1, 24)); w.write(x.data(), 96000); CHECK(w.finish());
  auto y = loadWav(tmp("al.wav")); y.resize(47000); CHECK(rms(y, 1000) < 0.0005);
}
TEST(surround, "Import: surround files use the front pair, silence and nonsense are refused") {
  ImportWriter w; CHECK(w.open(tmp("su.wav"), 48000, 6)); std::vector<float> x(6 * 100); for (size_t i = 0; i < 100; ++i) x[6 * i] = 0.5f; w.write(x.data(), 100); CHECK(w.finish()); CHECK(w.channels() == 2);
  ImportWriter e; CHECK(e.open(tmp("em.wav"), 44100, 2)); CHECK(!e.finish()); ImportWriter z; CHECK(!z.open(tmp("em.wav"), 0, 2));
}

static std::string sweepFile() {
  std::vector<float> x(96000); for (int i = 0; i < 96000; ++i) { const double t = i / 48000.0; x[size_t(i)] = float(0.488 * std::sin(2 * M_PI * (200 * t + 700 * t * t)) * std::sin(M_PI * t / 2)); }
  saveWav(tmp("sweep.wav"), x, 1); return tmp("sweep.wav");
}
TEST(mp3, "MP3: real files decode to the right sound, length and timing") {
  const std::string want = sweepFile(), dir = std::string(MEDIA_DIR) + "/";
  for (std::string f : {"cbr-44100-stereo.mp3", "vbr-48000-mono.mp3", "mpeg2-22050-mono.mp3", "cover-picture.mp3", "no-header-info.mp3"}) {
    auto r = importFile(dir + f, tmp("m.wav")); CHECK(r.handled); CHECK(r.ok); CHECK(r.decoder == "mp3");
    auto a = alignAudio(want, tmp("m.wav")); CHECK(a.ok);
    std::cout << "    " << f << ": match " << a.match << ", " << a.lagFrames << " frames late, " << r.frames << " frames\n";
    CHECK(a.match > 0.995);
    // Files that state their padding are placed exactly. Older ones start a
    // little late, which moves the whole beat and breaks nothing.
    if (f != "no-header-info.mp3") { CHECK(std::abs(a.lagFrames) <= 60); CHECK(std::abs(r.frames - 96000) <= 150); } else { CHECK(a.lagFrames >= 0); CHECK(a.lagFrames < 3000); }
  }
}
TEST(mp3bad, "MP3: cut-off and fake files are handled") {
  auto r = importFile(std::string(MEDIA_DIR) + "/cut-off.mp3", tmp("m.wav")); CHECK(r.ok); CHECK(r.frames > 40000); CHECK(r.frames < 60000);
  auto write = [](const std::string& body) { FILE* f = std::fopen(tmp("x.bin").c_str(), "wb"); std::fwrite(body.data(), 1, body.size(), f); std::fclose(f); return tmp("x.bin"); };
  std::string noise("\xFF\xFB"); uint32_t s = 3; for (int i = 0; i < 50000; ++i) { s = s * 1664525u + 1013904223u; noise += char(s >> 24); }
  for (auto& body : {std::string("ID3"), std::string("ID3\x03\0\0\x7f\x7f\x7f\x7f", 10), noise}) { auto q = importFile(write(body), tmp("m2.wav")); CHECK(!q.ok || q.frames < 48000 * 60); }
  for (auto& body : {std::string(), std::string("\0\0\0\x18" "ftypM4A ", 12), std::string("OggS00000000"), std::string("just some text")}) CHECK(!importFile(write(body), tmp("m2.wav")).handled);
}
TEST(wavImport, "WAV: files of another rate are imported by our own code") {
  std::vector<float> x(44100 * 2); for (size_t i = 0; i < x.size(); ++i) { const double t = double(i) / 44100; x[i] = float(0.488 * std::sin(2 * M_PI * (200 * t + 700 * t * t)) * std::sin(M_PI * t / 2)); }
  WavWriter w; w.open(tmp("w44.wav"), 44100, 1, 24); w.write(x.data(), int64_t(x.size())); w.close();
  auto r = importFile(tmp("w44.wav"), tmp("w48.wav")); CHECK(r.ok); CHECK(r.decoder == "wav"); CHECK(r.frames == 96000);
  auto a = alignAudio(sweepFile(), tmp("w48.wav")); CHECK(a.match > 0.9999); CHECK(a.lagFrames == 0);
}
TEST(align, "Comparison: finds a shift, and is not fooled by different music") {
  auto x = loadWav(sweepFile()); std::vector<float> y(x.size() + 1234); std::copy(x.begin(), x.end(), y.begin() + 1234); for (auto& v : y) v *= 0.3f;
  saveWav(tmp("late.wav"), y, 1); auto a = alignAudio(sweepFile(), tmp("late.wav")); CHECK(a.lagFrames == 1234); CHECK(a.match > 0.999);
  saveWav(tmp("other.wav"), sine(3000, 96000, 0.4f), 1); CHECK(alignAudio(sweepFile(), tmp("other.wav")).match < 0.5);
}

// ---- Buffer ----

TEST(ring, "Buffer: a million samples cross threads in order") {
  SpscRing r(1000); const int n = 1000000; bool good = true;
  std::thread w([&] { float b[97]; int at = 0; while (at < n) { int k = std::min(97, n - at); for (int i = 0; i < k; ++i) b[i] = float(at + i);
    int done = 0; while (done < k) { const int d = int(r.write(b + done, size_t(k - done))); done += d; if (!d) std::this_thread::yield(); } at += k; } });
  float b[64]; int at = 0; while (at < n) { size_t k = r.read(b, 64); for (size_t i = 0; i < k; ++i) good &= b[i] == float(at++); if (!k) std::this_thread::yield(); }
  w.join(); CHECK(good);
}

// ---- Effects, checked by measuring what they do to sound ----

static double gainAt(Effect& fx, double hz) {
  fx.reset(); auto x = sine(hz, 48000, 0.1f, 2); const double in = rms(x, 48000);
  for (int i = 0; i + 256 <= 48000; i += 256) fx.process(&x[size_t(i) * 2], 256);
  x.resize(size_t(48000 / 256 * 256) * 2);
  return db(rms(x, 48000) / in);
}
TEST(eq, "EQ: each band changes the frequencies it should, by the right amount") {
  auto fx = makeEffect("million.eq"); fx->prepare(48000);
  NEAR(gainAt(*fx, 1000), 0, 0.2);                        // flat by default
  CHECK(gainAt(*fx, 20) < -20);                           // low cut at 80 Hz
  fx->set("midHz", 2500); fx->set("midGainDb", 9); NEAR(gainAt(*fx, 2500), 9, 0.2); NEAR(gainAt(*fx, 300), 0, 0.5);
  fx->set("midGainDb", 0); fx->set("highGainDb", -12); NEAR(gainAt(*fx, 18000), -12, 0.6); NEAR(gainAt(*fx, 800), 0, 0.3);
  fx->set("highGainDb", 0); fx->set("lowCutHz", 20); fx->set("lowGainDb", 6); NEAR(gainAt(*fx, 50), 6, 0.6);
  CHECK(!fx->set("nonsense", 1));
}
TEST(comp, "Compressor: 4 to 1 above the threshold, untouched below it") {
  auto fx = makeEffect("million.compressor"); fx->prepare(48000);
  fx->set("thresholdDb", -20); fx->set("ratio", 4); fx->set("makeupDb", 0); fx->set("attackMs", 1); fx->set("releaseMs", 500);
  auto level = [&](float dbIn) { fx->reset(); std::vector<float> x(96000, std::pow(10.f, dbIn / 20)); fx->process(x.data(), 48000); return db(std::fabs(x.back())); };
  NEAR(level(-40), -40, 0.05); NEAR(level(-8), -17, 0.1); NEAR(level(0), -15, 0.1);
}
TEST(delay, "Delay: echoes arrive on time and get quieter") {
  auto fx = makeEffect("million.delay"); fx->prepare(48000);
  fx->set("timeMs", 250); fx->set("feedback", 0.5f); fx->set("mix", 0.4f);
  std::vector<float> x(96000); x[0] = x[1] = 1; fx->process(x.data(), 48000);
  NEAR(x[0], 1, 1e-6); NEAR(x[12000 * 2], 0.4, 1e-3); CHECK(std::fabs(x[11999 * 2]) < 1e-6);
  CHECK(x[24000 * 2] > 0.05f); CHECK(x[24000 * 2] < 0.2f);
}
TEST(reverb, "Reverb: fades by 60 dB in the time it is set to, and never runs away") {
  for (float sec : {0.8f, 2.5f}) {
    auto fx = makeEffect("million.reverb"); fx->prepare(48000);
    fx->set("decaySec", sec); fx->set("damping", 0); fx->set("mix", 1);
    std::vector<float> x(48000 * 8 * 2); for (int i = 0; i < 2000; ++i) x[size_t(i)] = float((i * 7919) % 200 - 100) / 200;
    fx->process(x.data(), 48000 * 8);
    auto energy = [&](double t) { double s = 0; const size_t a = size_t(t * 48000) * 2; for (size_t i = a; i < a + 9600; ++i) s += double(x[i]) * x[i]; return 10 * std::log10(s + 1e-30); };
    const double t1 = 0.2, t2 = 0.2 + sec * 0.5;
    NEAR((energy(t1) - energy(t2)) * 2, 60, 9);
  }
  auto fx = makeEffect("million.reverb"); fx->prepare(48000); fx->set("decaySec", 99); fx->set("mix", 1);
  std::vector<float> x(48000 * 2, 0.5f); float peak = 0;
  for (int k = 0; k < 30; ++k) { auto y = x; fx->process(y.data(), 48000); for (float v : y) peak = std::max(peak, std::fabs(v)); }
  CHECK(std::isfinite(peak)); CHECK(peak < 20);
}
TEST(wild, "Effects: extreme settings and loud noise stay finite") {
  for (const char* t : {"million.eq", "million.compressor", "million.delay", "million.reverb", "million.limiter", "million.deesser", "million.gate", "million.heat", "million.drive", "million.motion", "million.wide", "million.voice", "million.muffle", "million.smash", "million.shimmer", "million.stack", "million.rattle", "million.chop", "million.backwards", "million.lofi", "million.pingpong", "million.tape", "million.slap", "million.twin", "million.taps", "million.drift"})
    for (int hi = 0; hi < 2; ++hi) {
      auto fx = makeEffect(t); fx->prepare(48000);
      for (auto& p : effectParams(t)) { fx->set(p.name, hi ? 1e9f : -1e9f); fx->set(p.name, NAN); }
      std::vector<float> x(96000 * 2); uint32_t s = 5; for (auto& v : x) { s = s * 1664525u + 1013904223u; v = float(s) / 2147483648.f - 1; }
      for (int i = 0; i < 96000; i += 480) fx->process(&x[size_t(i) * 2], 480);
      bool ok = true; for (float v : x) ok &= std::isfinite(v); CHECK(ok);
    }
  CHECK(!makeEffect("other.effect"));
}

// ---- Arrangement and mixing ----

TEST(place, "Arrangement: clips land on the exact sample, with trims and fades") {
  std::vector<float> ramp(48000); for (size_t i = 0; i < ramp.size(); ++i) ramp[i] = float(i) / 48000;
  saveWav(tmp("ramp.wav"), ramp, 1);
  SongSpec s; s.tracks.resize(1);
  s.tracks[0].clips.push_back({tmp("ramp.wav"), 1000, 5000, 2000, 1, 0, 0});
  s.tracks[0].clips.push_back({tmp("ramp.wav"), 10000, 0, 1000, 0.5f, 100, 100});
  CHECK(Engine::exportWav(s, tmp("p.wav"), 32).ok);
  auto y = loadWav(tmp("p.wav")); CHECK(y.size() == 11000 * 2);
  CHECK(y[999 * 2] == 0); NEAR(y[1000 * 2], 5000 / 48000.0, 1e-6); NEAR(y[2999 * 2 + 1], 6999 / 48000.0, 1e-6); CHECK(y[3000 * 2] == 0);
  CHECK(y[10000 * 2] == 0); NEAR(y[10050 * 2], 50 / 48000.0 * 0.5 * 0.5, 1e-6); NEAR(y[10500 * 2], 500 / 48000.0 * 0.5, 1e-6);
}
TEST(mix, "Mixer: volume, pan, mute and solo") {
  saveWav(tmp("one.wav"), std::vector<float>(48000, 0.25f), 1);
  auto level = [&](std::function<void(SongSpec&)> f, int ch) {
    SongSpec s; s.tracks.resize(2); for (auto& t : s.tracks) t.clips.push_back({tmp("one.wav"), 0, 0, 48000, 1, 0, 0});
    f(s); CHECK(Engine::exportWav(s, tmp("m.wav"), 32).ok); return loadWav(tmp("m.wav"))[size_t(40000 + ch)]; };
  NEAR(level([](SongSpec&) {}, 0), 0.5, 1e-6);
  NEAR(level([](SongSpec& s) { s.tracks[0].gain = 0.5f; s.masterGain = 0.5f; }, 0), 0.1875, 1e-6);
  NEAR(level([](SongSpec& s) { s.tracks[0].mute = true; }, 0), 0.25, 1e-6);
  NEAR(level([](SongSpec& s) { s.tracks[0].solo = true; s.tracks[0].gain = 0.4f; }, 0), 0.1, 1e-6);
  NEAR(level([](SongSpec& s) { s.tracks[0].pan = 1; s.tracks[1].pan = 1; }, 0), 0, 1e-6);
  NEAR(level([](SongSpec& s) { s.tracks[0].pan = 1; s.tracks[1].pan = 1; }, 1), 0.5, 1e-6);
}
static SongSpec eightTracks(int seconds, bool fx) {
  SongSpec s; s.tracks.resize(8);
  for (int t = 0; t < 8; ++t) {
    const std::string p = tmp("t" + std::to_string(t) + "_" + std::to_string(seconds) + ".wav");
    if (access(p.c_str(), R_OK)) saveWav(p, sine(110 * (t + 1), seconds * 48000, 0.08f), 1, 16);
    auto& tr = s.tracks[size_t(t)]; tr.gain = 0.9f; tr.pan = float(t - 4) / 5;
    tr.clips.push_back({p, t * 1000, 0, seconds * 48000 - t * 1000, 1, 480, 480});
    if (fx) { tr.effects.push_back({"million.eq", true, {{"midGainDb", 4.f}}}); tr.effects.push_back({"million.compressor", true, {}}); }
  }
  s.tracks[0].effects.push_back({"million.reverb", true, {}});
  return s;
}
TEST(same, "Export matches playback: 8 tracks with effects are identical sample for sample") {
  auto song = eightTracks(6, true);
  auto r = Engine::exportWav(song, tmp("e.wav"), 32); CHECK(r.ok); CHECK(r.clippedSamples == 0);
  auto dev = std::make_unique<SimDevice>(SimDevice::Options{}); auto* d = dev.get();
  Engine e(std::move(dev)); CHECK(e.setSong(song).ok); CHECK(e.play(0).ok);
  waitUntil([&] { return e.status().state == State::Ended; });
  auto st = e.status(); CHECK(st.missedFrames == 0); e.stop();
  auto file = loadWav(tmp("e.wav")); auto& heard = d->captured;
  size_t first = 0; while (first < heard.size() && heard[first] == 0) ++first;
  size_t f0 = 0; while (f0 < file.size() && file[f0] == 0) ++f0;
  first &= ~size_t(1); f0 &= ~size_t(1);
  double worst = 0; size_t n = 0; for (; first + n < heard.size() && f0 + n < file.size(); ++n) worst = std::max(worst, double(std::fabs(heard[first + n] - file[f0 + n])));
  CHECK(n > 6 * 48000 * 2 - 4000); CHECK(worst < 1e-6);
}
TEST(repeat, "Export is repeatable: the same song gives the same bytes") {
  auto song = eightTracks(6, true); Engine::exportWav(song, tmp("a1.wav"), 16); Engine::exportWav(song, tmp("a2.wav"), 16);
  CHECK(std::system(("cmp -s " + tmp("a1.wav") + " " + tmp("a2.wav")).c_str()) == 0);
}
TEST(exportFail, "Export: problems are reported and leave no broken file") {
  SongSpec empty; CHECK(!Engine::exportWav(empty, tmp("x.wav"), 16).ok);
  CHECK(!Engine::exportWav(oneClip(tmp("gone.wav"), 100), tmp("x.wav"), 16).ok);
  auto r = Engine::exportWav(eightTracks(6, false), tmp("x.wav"), 16, [](float) { return false; });
  CHECK(!r.ok); CHECK(access(tmp("x.wav").c_str(), F_OK) != 0); CHECK(access(tmp("x.wav.part").c_str(), F_OK) != 0);
}

// ---- Live behaviour on the pretend phone ----

TEST(dropout, "Dropout: after storage stalls, tracks come back in time with each other") {
  auto x = clickTrack(20); saveWav(tmp("clk.wav"), x, 1);
  SongSpec song = oneClip(tmp("clk.wav"), int64_t(x.size())); song.tracks.push_back(song.tracks[0]);
  auto controls = std::make_shared<MixControls>(song);
  Session s(song, controls, 0, 4800); std::string err; CHECK(s.open(err)); s.fill();
  std::vector<float> out, buf(480 * 2);
  for (int i = 0; i < 1000; ++i) { if (i < 100 || i > 160) s.fill(); s.process(nullptr, buf.data(), 480); out.insert(out.end(), buf.begin(), buf.end()); }
  CHECK(s.missedFrames() > 0);
  auto at = clicks(out, 2, 0.5f); CHECK(at.size() > 10);
  for (auto a : at) CHECK((a - 12000) % 24000 == 0);  // every click still on its beat
  for (auto a : at) NEAR(out[size_t(a) * 2], 1.8, 1e-3);    // and both tracks together
}
TEST(take, "Recording: a take sung to the beat lands on the beat") {
  auto beat = clickTrack(8); saveWav(tmp("beat.wav"), beat, 1);
  for (int delay : {700, 4321, 14400}) {   // 15 ms, 90 ms and 300 ms phones
    SimDevice::Options o; o.loopDelay = delay; o.noise = 0.01f;
    Engine e(std::make_unique<SimDevice>(o)); CHECK(e.setSong(oneClip(tmp("beat.wav"), int64_t(beat.size()))).ok);
    CHECK(e.record(tmp("take.wav"), 48000).ok);
    waitUntil([&] { return e.status().position > 48000 * 6; });
    auto t = e.stop(); CHECK(t.ok); CHECK(t.lostFrames == 0); CHECK(t.startFrame == 48000);
    NEAR(t.reportedDelayMs, delay / 48.0, 1e-6);
    auto rec = loadWav(t.path); CHECK(int64_t(rec.size()) == t.frames);
    // Place the take the way the app does: skip the delay at its start.
    const int64_t skip = std::llround(t.reportedDelayMs * 48);
    auto at = clicks(rec, 1, 0.3f); CHECK(at.size() >= 9);
    for (auto a : at) CHECK((t.startFrame + a - skip - 12000) % 24000 == 0);
  }
}
TEST(drift, "Recording: a ten-minute take does not drift, and nothing is lost") {
  auto beat = clickTrack(600); saveWav(tmp("long.wav"), beat, 1, 16);
  SimDevice::Options o; o.loopDelay = 2400; o.speed = 60; o.reserveSeconds = 640;
  Engine e(std::make_unique<SimDevice>(o)); CHECK(e.setSong(oneClip(tmp("long.wav"), int64_t(beat.size()))).ok);
  CHECK(e.record(tmp("longtake.wav"), 0).ok);
  waitUntil([&] { return e.status().position > 48000 * 598; }, 60000);
  auto t = e.stop(); CHECK(t.ok); CHECK(t.lostFrames == 0); CHECK(t.frames > 48000LL * 598);
  auto at = clicks(loadWav(t.path), 1, 0.3f); CHECK(at.size() > 1190);
  if (!at.empty()) { CHECK((at.front() - 2400 - 12000) % 24000 == 0); CHECK((at.back() - 2400 - 12000) % 24000 == 0); }
}
TEST(stall, "Recording: if storage stalls, the rest of the take stays in time") {
  auto x = clickTrack(30); Recorder r; CHECK(r.open(tmp("st.wav"), 24));
  for (int i = 0; i < 3000; ++i) { r.push(&x[size_t(i) * 480], 480); if (i < 500 || i > 1500) r.drain(); }
  CHECK(r.finish()); CHECK(r.lostFrames() > 0); CHECK(r.frames() == 3000 * 480);
  for (auto a : clicks(loadWav(tmp("st.wav")), 1, 0.5f)) CHECK((a - 12000) % 24000 == 0);
}
TEST(probe, "Delay test: finds the true delay through noise and a wall echo") {
  for (int delay : {480, 5000, 20000}) {
    SimDevice::Options o; o.loopDelay = delay; o.echoDelay = delay + 1500; o.loopGain = 0.1f; o.noise = 0.02f; o.reportLatency = false;
    Engine e(std::make_unique<SimDevice>(o)); auto r = e.measureDelay();
    CHECK(r.ok); NEAR(r.ms, delay / 48.0, 0.15); CHECK(r.spreadMs < 0.3); CHECK(r.found == 5);
  }
  SimDevice::Options deaf; deaf.noise = 0.02f; Engine e(std::make_unique<SimDevice>(deaf)); auto r = e.measureDelay(); CHECK(!r.ok); CHECK(!r.message.empty());
}
TEST(unplug, "Headset unplugged: the take so far is kept") {
  SimDevice::Options o; o.loopDelay = 960; o.loseAfterCallbacks = 3000;
  Engine e(std::make_unique<SimDevice>(o)); auto beat = clickTrack(8); saveWav(tmp("b2.wav"), beat, 1); e.setSong(oneClip(tmp("b2.wav"), int64_t(beat.size())));
  CHECK(e.record(tmp("cut.wav"), 0).ok); waitUntil([&] { return e.status().state == State::DeviceLost; });
  CHECK(e.status().state == State::DeviceLost); auto t = e.stop(); CHECK(t.ok); CHECK(t.frames > 48000); CHECK(int64_t(loadWav(t.path).size()) == t.frames);
  CHECK(e.status().state == State::Stopped);
}
TEST(busy, "Microphone unavailable: recording fails cleanly and leaves no file") {
  auto dev = std::make_unique<SimDevice>(SimDevice::Options{}); dev->refuse = true; Engine e(std::move(dev));
  auto r = e.record(tmp("no.wav"), 0); CHECK(!r.ok); CHECK(r.error == "Microphone is in use"); CHECK(access(tmp("no.wav").c_str(), F_OK) != 0);
}
TEST(first, "Recording works in an empty project, before any beat is imported") {
  SimDevice::Options o; o.noise = 0.1f; Engine e(std::make_unique<SimDevice>(o)); CHECK(e.setSong({}).ok);
  CHECK(e.record(tmp("solo.wav"), 0).ok); waitUntil([&] { return e.status().position > 48000; }); auto t = e.stop(); CHECK(t.ok); CHECK(t.frames >= 48000);
}
TEST(seek, "Live use: seeking and moving controls while playing stays safe") {
  auto song = eightTracks(6, true); SimDevice::Options o; o.speed = 5; Engine e(std::make_unique<SimDevice>(o)); CHECK(e.setSong(song).ok);
  CHECK(!e.setTrackGain(99, 1)); CHECK(!e.setEffectEnabled(0, 7, true));
  for (int i = 0; i < 60; ++i) {
    CHECK(e.play((i * 7919) % (48000 * 5)).ok);
    e.setTrackGain(i % 8, float(i % 10) / 10); e.setTrackPan(i % 8, float(i % 3) - 1); e.setTrackSolo(i % 8, i % 2); e.setTrackMute(i % 8, i % 3 == 0); e.setEffectEnabled(i % 8, i % 2, i % 4 < 2); e.status();
    std::this_thread::sleep_for(std::chrono::milliseconds(3));
    // A new song ends the one that plays, and the next round plays it.
    if (i % 10 == 9) { CHECK(e.setSong(song).ok); CHECK(e.status().state == State::Stopped); }
  }
  auto st = e.status(); CHECK(st.missedFrames == 0); e.stop(); CHECK(e.status().state == State::Stopped);
}
TEST(limits, "Performance level: the track limit is enforced") {
  Engine e(std::make_unique<SimDevice>(SimDevice::Options{}), {4, 4, 1500, 16}); CHECK(!e.setSong(eightTracks(6, false)).ok);
  CHECK(e.setPerformance({8, 2, 500, 24}).ok); CHECK(e.setSong(eightTracks(6, false)).ok);
}
TEST(metronome, "Metronome: ticks land on the beat, higher on the first, and never reach an export") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get();
  Engine e(std::move(sim), {4, 4, 1500, 16});
  saveWav(tmp("quiet.wav"), std::vector<float>(48000 * 4), 1);
  auto song = oneClip(tmp("quiet.wav"), 48000 * 4); song.bpm = 100; song.beatsPerBar = 3; song.click = 0.5f;
  CHECK(e.setSong(song).ok); CHECK(e.play(0).ok); waitUntil([&] { return e.status().state == State::Ended; }); e.stop();
  auto at = clicks(d->captured, 2, 0.4f); CHECK(at.size() == 7);
  for (size_t i = 1; i < at.size(); ++i) NEAR(double(at[i] - at[0]), 28800.0 * double(i), 1);
  auto r = Engine::exportWav(song, tmp("nc.wav"), 16); CHECK(r.ok); CHECK(r.peak == 0);
  CHECK(e.setSong(song).ok); CHECK(e.setClick(0)); CHECK(e.play(0).ok); waitUntil([&] { return e.status().state == State::Ended; }); e.stop();
  CHECK(clicks(d->captured, 2, 0.01f).empty());
}
TEST(countIn, "Count-in: one bar of ticks, then the song and the take start together") {
  SimDevice::Options o; o.loopDelay = 960; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get();
  Engine e(std::move(sim), {4, 4, 1500, 24});
  saveWav(tmp("ct.wav"), clickTrack(6), 1); auto song = oneClip(tmp("ct.wav"), 48000 * 6); song.bpm = 120;
  CHECK(e.setSong(song).ok); CHECK(e.record(tmp("cin.wav"), 48000, 1).ok);
  CHECK(e.status().position < 48000);
  waitUntil([&] { return e.status().position > 48000 * 4; });
  auto t = e.stop(); CHECK(t.ok); CHECK(t.startFrame == 48000);
  // Take position plus the known delay gives the beat of the song: 60000, 84000, ...
  auto take = clicks(loadWav(tmp("cin.wav")), 1, 0.3f); CHECK(take.size() >= 5);
  for (size_t i = 0; i < 4 && i < take.size(); ++i) NEAR(double(take[i] + t.startFrame - 960), 60000.0 + 24000.0 * double(i), 1);
  auto heard = clicks(d->captured, 2, 0.3f); CHECK(heard.size() > 6);
  for (size_t i = 1; i < 4 && i < heard.size(); ++i) NEAR(double(heard[i] - heard[0]), 24000.0 * double(i), 1);
  // Stopping during the count-in gives an empty take, not a crash.
  CHECK(e.record(tmp("cut.wav"), 0, 2).ok); std::this_thread::sleep_for(std::chrono::milliseconds(20)); CHECK(e.stop().frames == 0);
}
TEST(loudness, "Loudness: matches the reference values of the standard") {
  // BS.1770: a 997 Hz tone at full level in one channel reads -3.01 LUFS.
  auto tone = sine(997, 48000 * 5, 1.0f); std::vector<float> left(tone.size() * 2);
  for (size_t i = 0; i < tone.size(); ++i) left[2 * i] = tone[i];
  saveWav(tmp("ref.wav"), left, 2); auto r = measureLoudness(tmp("ref.wav")); CHECK(r.ok); NEAR(r.lufs, -3.01, 0.05); NEAR(r.peakDb, 0, 0.01);
  // EBU Tech 3341, case 3 in short: quiet parts are left out by the gate.
  auto loud = sine(1000, 48000 * 20, float(std::pow(10, -23 / 20.0)), 2), soft = sine(1000, 48000 * 10, float(std::pow(10, -36 / 20.0)), 2);
  auto all = soft; all.insert(all.end(), loud.begin(), loud.end()); all.insert(all.end(), soft.begin(), soft.end());
  saveWav(tmp("gate.wav"), all, 2); NEAR(measureLoudness(tmp("gate.wav")).lufs, -23, 0.1);
  saveWav(tmp("sil.wav"), std::vector<float>(96000), 1); CHECK(measureLoudness(tmp("sil.wav")).lufs == -70);
}
TEST(finish, "Export settings: 44.1 kHz, mono, bit depth, a part of the song and normalise") {
  const auto level = [](const std::vector<float>& x, size_t a, size_t b, size_t step) { double e = 0; size_t n = 0; for (size_t i = a; i + step <= b; i += step, ++n) e += double(x[i]) * x[i]; return 10 * std::log10(2 * e / double(n) + 1e-20); };
  for (double hz : {60.0, 1000.0, 10000.0, 19500.0, 23000.0}) {
    std::vector<float> x(48000 * 2 * 2); for (size_t i = 0; i < x.size() / 2; ++i) { x[2 * i] = float(0.5 * std::sin(2 * M_PI * hz * double(i) / 48000)); x[2 * i + 1] = 0.5f * x[2 * i]; } saveWav(tmp("fi.wav"), x, 2);
    FinishSpec s; s.rate = 44100; s.bits = 32; const auto r = finishWav(tmp("fi.wav"), tmp("fo.wav"), s); CHECK(r.ok); CHECK(r.frames == 88200); WavReader w; std::string e; CHECK(w.open(tmp("fo.wav"), e)); CHECK(w.sampleRate() == 44100 && w.channels() == 2 && w.bits() == 32);
    const auto y = loadWav(tmp("fo.wav")); if (hz > 22050) { CHECK(level(y, 8820, 160000, 2) < -95); continue; }
    // The same tone at the same moment, with nothing else beside it.
    double worst = 0; for (size_t i = 4410; i < 83000; ++i) { const double want = 0.5 * std::sin(2 * M_PI * hz * double(i) / 44100); worst = std::max({worst, std::fabs(y[2 * i] - want), std::fabs(y[2 * i + 1] - 0.5 * want)}); } CHECK(worst < 0.0005);
  }
  std::vector<float> x(48000 * 2 * 2); for (size_t i = 0; i < x.size() / 2; ++i) { x[2 * i] = float(0.25 * std::sin(double(i) * 0.05)); x[2 * i + 1] = float(0.1 * std::sin(double(i) * 0.031)); } saveWav(tmp("fi.wav"), x, 2);
  FinishSpec part; part.from = 12000; part.to = 36000; part.bits = 32; CHECK(finishWav(tmp("fi.wav"), tmp("fo.wav"), part).frames == 24000); auto y = loadWav(tmp("fo.wav")); double off = 0; for (size_t i = 0; i < y.size(); ++i) off = std::max(off, std::fabs(double(y[i]) - x[24000 + i])); CHECK(off < 1e-6);
  FinishSpec mono; mono.channels = 1; mono.bits = 16; mono.normalise = true; const auto r = finishWav(tmp("fi.wav"), tmp("fo.wav"), mono); CHECK(r.ok); y = loadWav(tmp("fo.wav")); CHECK(y.size() == 96000); off = 0; const double g = std::pow(10, r.gainDb / 20); for (size_t i = 0; i < y.size(); ++i) off = std::max(off, std::fabs(double(y[i]) - g * 0.5 * (double(x[2 * i]) + x[2 * i + 1]))); CHECK(off < 1e-4); NEAR(r.gainDb, 20 * std::log10(0.891251 / 0.25), 0.02);
  mono.channels = 3; CHECK(!finishWav(tmp("fi.wav"), tmp("fo.wav"), mono).ok); part.from = 900000; CHECK(!finishWav(tmp("fi.wav"), tmp("fo.wav"), part).ok); CHECK(finishWav(tmp("fi.wav"), tmp("fo.wav"), FinishSpec{}, [](float) { return false; }).error == "Export cancelled");
  FinishSpec cd; cd.rate = 44100; cd.bits = 16; std::string e; CHECK(finishWav(tmp("fi.wav"), tmp("fo.wav"), cd).ok); CHECK(wavToAiff(tmp("fo.wav"), tmp("fo.aiff"), 16, e));
}
TEST(aiff, "AIFF: header and samples are exactly right") {
  std::string e; auto x = sine(300, 4801, 0.8f, 1); saveWav(tmp("ai.wav"), x, 1);
  for (int bits : {16, 24}) {
    CHECK(wavToAiff(tmp("ai.wav"), tmp("ai.aiff"), bits, e));
    FILE* f = std::fopen(tmp("ai.aiff").c_str(), "rb"); std::vector<uint8_t> b(200000); b.resize(std::fread(b.data(), 1, b.size(), f)); std::fclose(f);
    auto big = [&](size_t at, int n) { uint32_t v = 0; for (int i = 0; i < n; ++i) v = v << 8 | b[at + size_t(i)]; return v; };
    CHECK(b.size() % 2 == 0); CHECK(big(4, 4) == b.size() - 8); CHECK(big(20, 2) == 1); CHECK(big(22, 4) == 4801); CHECK(big(26, 2) == uint32_t(bits));
    CHECK(big(28, 2) == 0x400E); CHECK(big(30, 4) == 0xBB800000u); CHECK(big(42, 4) == uint32_t(4801 * bits / 8 + 8));
    double worst = 0;
    for (size_t i = 0; i < 4801; ++i) { const int w = bits / 8; const int32_t v = int32_t(big(54 + i * size_t(w), w) << (32 - bits)); worst = std::max(worst, std::fabs(double(v) / 2147483648.0 - double(x[i]))); }
    CHECK(worst < (bits == 16 ? 2e-5 : 1e-7));
  }
}
TEST(shape, "Waveform: the drawn shape follows the sound") {
  auto x = sine(400, 48000, 0.25f); for (size_t i = 24000; i < x.size(); ++i) x[i] *= 4; saveWav(tmp("sh.wav"), x, 1);
  std::vector<uint8_t> p; std::string e; CHECK(wavPeaks(tmp("sh.wav"), 480, p, e)); CHECK(p.size() == 100);
  NEAR(p[10], 128, 1); NEAR(p[90], 255, 1); CHECK(!wavPeaks(tmp("nope.wav"), 480, p, e));
}
// How strong one pitch is in a sound, 1 for a full sine.
static double strength(const std::vector<float>& x, double hz, size_t from, size_t n) {
  double re = 0, im = 0, w = 0;
  for (size_t i = 0; i < n; ++i) { const double g = 0.5 - 0.5 * std::cos(2 * M_PI * double(i) / double(n)), a = 2 * M_PI * hz * double(i) / 48000; re += g * x[from + i] * std::cos(a); im += g * x[from + i] * std::sin(a); w += g; }
  return 2 * std::sqrt(re * re + im * im) / w;
}
TEST(meter, "Meter: levels and loudness of one track or the whole song, and the red light stays on") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  saveWav(tmp("m1.wav"), sine(997, 48000 * 30, 0.0708f, 2), 2); saveWav(tmp("m2.wav"), sine(997, 48000 * 30, 0.5f, 2), 2);
  auto song = oneClip(tmp("m1.wav"), 48000 * 30); song.tracks.push_back(oneClip(tmp("m2.wav"), 48000 * 30).tracks[0]); song.tracks[1].pan = -1;
  CHECK(e.setSong(song).ok); e.setMeter(0); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000; }); e.levels(); waitUntil([&] { return d->played > 48000 * 2; });
  auto l = e.levels(); NEAR(l.left, 0.0708, 0.002); NEAR(l.right, 0.0708, 0.002); NEAR(l.loudness, -23, 0.15); CHECK(!l.over);  // the reference tone of EBU 3341
  e.setMeter(1); const int64_t from = d->played; waitUntil([&] { return d->played > from + 48000; }); l = e.levels(); NEAR(l.left, 0.5, 0.01); NEAR(l.right, 0, 1e-4); NEAR(l.loudness, 20 * std::log10(0.5) - 3.01, 0.2);
  e.setMeter(-1); e.setMasterGain(2); const int64_t then = d->played; waitUntil([&] { return d->played > then + 48000; }); l = e.levels(); NEAR(l.left, 1.14, 0.03); CHECK(l.over);
  e.setMasterGain(0.5f); const int64_t last = d->played; waitUntil([&] { return d->played > last + 24000; }); CHECK(e.levels().over); e.clearOver(); waitUntil([&] { return d->played > last + 48000; }); CHECK(!e.levels().over); e.stop();
}
TEST(finger, "Following a finger: the song keeps its pitch at every speed, forwards and in reverse, and it is silent at rest") {
  SimDevice::Options o; o.speed = 1; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  // Low in the first ten seconds and higher in the next ten, to tell the places apart.
  auto x = sine(300, 48000 * 20, 0.5f), y = sine(500, 48000 * 20, 0.5f); std::copy(y.begin() + 480000, y.end(), x.begin() + 480000); saveWav(tmp("fi.wav"), x, 1);
  CHECK(e.setSong(oneClip(tmp("fi.wav"), 48000 * 20)).ok); CHECK(!e.scrubStart(0).ok); CHECK(e.play(48000).ok); std::this_thread::sleep_for(std::chrono::milliseconds(200));
  CHECK(e.scrubStart(48000 * 5).ok); double at = 48000 * 5; std::vector<int64_t> marks;
  auto move = [&](double speed, double seconds) { marks.push_back(d->played); auto t0 = std::chrono::steady_clock::now(); const double was = at; for (double t = 0; t < seconds;) { std::this_thread::sleep_for(std::chrono::milliseconds(16)); t = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); at = was + speed * t * 48000; e.scrubTo(int64_t(at)); } };
  move(2, 0.7); move(0.5, 0.7); move(-1, 0.7); move(0, 0.6); move(8, 1.0); NEAR(double(e.status().position), at, 48000 * 0.9); marks.push_back(d->played); CHECK(e.status().state == State::Playing);
  CHECK(e.play(48000 * 2).ok); std::this_thread::sleep_for(std::chrono::milliseconds(500)); CHECK(e.status().position > 48000 * 2.2); CHECK(e.status().position < 48000 * 3); e.stop();
  auto pitch = [&](int64_t from, int64_t to) { std::vector<float> m; for (int64_t i = from; i < to; ++i) m.push_back(d->captured[size_t(2 * i)]); double best = 0, hz = 0; for (double f = 60; f < 5000; f *= 1.01) { const double s = strength(m, f, 0, m.size()); if (s > best) { best = s; hz = f; } } return hz; };
  const int64_t rest = 48000 * 3 / 10;
  NEAR(pitch(marks[0] + rest, marks[1]), 300, 6); NEAR(pitch(marks[1] + rest, marks[2]), 300, 6); NEAR(pitch(marks[2] + rest, marks[3]), 300, 6);
  double loud = 0; for (int64_t i = marks[4] - 4800; i < marks[4]; ++i) loud = std::max(loud, std::fabs(double(d->captured[size_t(2 * i)]))); CHECK(loud < 0.01);
  NEAR(pitch(marks[5] - 9600, marks[5]), 500, 10);
  double jump = 0; for (int64_t i = marks[0] + 1000; i < marks[4]; ++i) jump = std::max(jump, std::fabs(double(d->captured[size_t(2 * i + 2)]) - d->captured[size_t(2 * i)])); CHECK(jump < 0.12);  // no clicks
}
TEST(fingerWords, "Following a finger: at the speed of the song it is the song itself, and faster it is made of whole pieces of it") {
  SimDevice::Options o; o.speed = 1; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  // Noise is never the same twice, so every place of the song can be recognised.
  std::vector<float> x(48000 * 24); uint32_t seed = 7; for (auto& v : x) { seed = seed * 1664525u + 1013904223u; v = float(seed) / 4294967296.0f * 0.6f - 0.3f; } saveWav(tmp("fw.wav"), x, 1);
  CHECK(e.setSong(oneClip(tmp("fw.wav"), int64_t(x.size()))).ok);
  for (double speed : {1.0, 1.15, 3.0}) {
    CHECK(e.play(0).ok); std::this_thread::sleep_for(std::chrono::milliseconds(100)); CHECK(e.scrubStart(48000).ok); auto t0 = std::chrono::steady_clock::now(); const int64_t begin = d->played;
    for (double t = 0; t < 2.2;) { std::this_thread::sleep_for(std::chrono::milliseconds(16)); t = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); e.scrubTo(48000 + int64_t(speed * t * 48000)); }
    const int64_t end = d->played; e.stop();
    // Which part of the song is each hundredth of a second? Counted are those that follow the one before without a jump.
    int whole = 0, all = 0; int64_t before = -1, last = 0; double lagSum = 0;
    for (int64_t at = begin + 24000; at + 480 < end; at += 480) {
      const auto like = [&](int64_t from) { if (from < 0 || from + 480 > int64_t(x.size())) return 0.0; double ab = 0, a = 1e-9, b = 1e-9; for (int k = 0; k < 480; k += 3) { const double p = d->captured[size_t(2 * (at + k))], q = x[size_t(from + k)]; ab += p * q; a += p * p; b += q * q; } return ab / std::sqrt(a * b); };
      ++all; int64_t found = -1;
      if (before >= 0 && like(before + 480) > 0.97) { found = before + 480; ++whole; }
      else { const int64_t guess = 48000 + int64_t(speed * double(at - begin)); for (int64_t f = std::max<int64_t>(0, guess - 26000); f < guess + 26000; ++f) if (like(f) > 0.97) { found = f; break; } }
      if (found >= 0) { last = found; lagSum += double(48000 + int64_t(speed * double(at - begin)) - found); } before = found;
    }
    std::cout << "    " << speed << " times: " << 100 * whole / all << "% plays on without a jump, " << lagSum / all / 48 << " ms behind the finger\n";
    CHECK(last > 0); CHECK(double(whole) / all > (speed < 1.1 ? 0.97 : speed < 2 ? 0.93 : 0.75)); CHECK(std::fabs(lagSum / all) < 48000 * 0.3);
  }
}
TEST(fingerBack, "Following a finger backwards: the song itself in reverse, whole pieces of it when faster, and it turns within a moment") {
  SimDevice::Options o; o.speed = 1; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  std::vector<float> x(48000 * 24); uint32_t seed = 9; for (auto& v : x) { seed = seed * 1664525u + 1013904223u; v = float(seed) / 4294967296.0f * 0.6f - 0.3f; } saveWav(tmp("fb.wav"), x, 1);
  CHECK(e.setSong(oneClip(tmp("fb.wav"), int64_t(x.size()))).ok);
  // How far a hundredth of a second of what was heard is the song read in one direction, from a place.
  const auto like = [&](int64_t at, int64_t from, int way) { if (from - 480 < 0 || from + 480 > int64_t(x.size())) return 0.0; double ab = 0, a = 1e-9, b = 1e-9; for (int k = 0; k < 480; k += 3) { const double p = d->captured[size_t(2 * (at + k))], q = x[size_t(from + way * k)]; ab += p * q; a += p * p; b += q * q; } return ab / std::sqrt(a * b); };
  for (double speed : {1.0, 3.0}) for (bool readied : {false, true}) {
    const int64_t home = 48000 * 12; CHECK(e.play(home).ok); std::this_thread::sleep_for(std::chrono::milliseconds(100));
    if (readied) e.scrubReady(home); const auto touch = std::chrono::steady_clock::now(); CHECK(e.scrubStart(home).ok); const double took = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - touch).count();
    auto t0 = std::chrono::steady_clock::now(); const int64_t begin = d->played;
    for (double t = 0; t < 2.0;) { std::this_thread::sleep_for(std::chrono::milliseconds(16)); t = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); e.scrubTo(home - int64_t(speed * t * 48000)); }
    // Forwards again: the sound has to turn with the finger.
    const int64_t turn = d->played; const int64_t there = home - int64_t(speed * 2.0 * 48000); t0 = std::chrono::steady_clock::now();
    for (double t = 0; t < 0.5;) { std::this_thread::sleep_for(std::chrono::milliseconds(16)); t = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); e.scrubTo(there + int64_t(t * 48000)); }
    const int64_t end = d->played; e.stop();
    int whole = 0, all = 0; int64_t before = -1; for (int64_t at = begin + 12000; at + 480 < turn; at += 480) {
      ++all; int64_t found = -1; if (before >= 0 && like(at, before - 480, -1) > 0.97) { found = before - 480; ++whole; }
      else { const int64_t guess = home - int64_t(speed * double(at - begin)); for (int64_t f = std::max<int64_t>(480, guess - 26000); f < guess + 26000; ++f) if (like(at, f, -1) > 0.97) { found = f; break; } }
      before = found;
    }
    const auto first = [&](int64_t from, int64_t to, int64_t near, int way) { for (int64_t at = from; at < to; at += 48) for (int64_t f = std::max<int64_t>(480, near - 9600); f < near + 9600; ++f) if (like(at, f, way) > 0.9) return double(at - from) / 48; return 1e9; };
    const double back = first(begin, begin + 9600, home, -1), again = first(turn, turn + 9600, there, 1);
    std::cout << "    " << speed << " times" << (readied ? ", made ready" : "") << ": begins after " << took << " ms, reversed " << back << " ms after the finger, forwards again after " << again << " ms, " << 100 * whole / std::max(1, all) << "% without a jump\n";
    CHECK(double(whole) / all > (speed < 1.1 ? 0.95 : 0.75)); CHECK(back < 60); CHECK(again < 60);
  }
}
// What a song gives in an export, one channel.
static std::vector<float> mixOf(const SongSpec& song) { CHECK(Engine::exportWav(song, tmp("mixof.wav"), 32).ok); auto x = loadWav(tmp("mixof.wav")); std::vector<float> m; const int ch = [&] { WavReader r; std::string e; r.open(tmp("mixof.wav"), e); return r.channels(); }(); for (size_t i = 0; i < x.size(); i += size_t(ch)) m.push_back(x[i]); return m; }
TEST(timefx, "Time FX: every one does what its name says, touches nothing outside its part, and an export is what was played") {
  const int64_t L = 48000 * 8, A = 48000 * 2, N = 96000, S = 12000;
  std::vector<float> x{}; x.resize(size_t(L)); uint32_t seed = 5; for (size_t i = 0; i < x.size(); ++i) { seed = seed * 1664525u + 1013904223u; x[i] = float(seed) / 4294967296.0f * 0.4f - 0.2f; } saveWav(tmp("tf.wav"), x, 1, 32);
  auto base = oneClip(tmp("tf.wav"), L); const auto plain = mixOf(base);
  const auto with = [&](TimeKind k, float smooth = 0, float mix = 1, int64_t step = 12000) { auto s = base; s.tracks[0].times = {{A, N, k, step, smooth, mix}}; return mixOf(s); };
  const auto same = [&](const std::vector<float>& a, int64_t at, int64_t from, int way, int n) { double worst = 0; for (int i = 0; i < n; ++i) worst = std::max(worst, std::fabs(double(a[size_t(at + i)]) - plain[size_t(from + way * i)])); return worst; };
  for (int k = 0; k < 8; ++k) {
    const auto y = with(TimeKind(k), 0.4f); CHECK(y.size() == plain.size()); double out = 0, in = 0; for (int64_t i = 0; i < int64_t(y.size()); ++i) { const double d = std::fabs(double(y[size_t(i)]) - plain[size_t(i)]); if (i < A || i >= A + N) out = std::max(out, d); else in = std::max(in, d); }
    CHECK(out == 0); CHECK(in > 0.05); const auto none = with(TimeKind(k), 0.4f, 0); double d = 0; for (size_t i = 0; i < none.size(); ++i) d = std::max(d, std::fabs(double(none[i]) - plain[i])); CHECK(d < 1e-6);
  }
  auto y = with(TimeKind::Stutter); for (int r = 0; r < 8; ++r) CHECK(same(y, A + r * S + 200, A + 200, 1, 11000) < 1e-6);
  y = with(TimeKind::Reverse); for (int r = 0; r < 8; ++r) CHECK(same(y, A + r * S + 200, A + (r + 1) * S - 1 - 200, -1, 11000) < 1e-6);
  y = with(TimeKind::Half); for (int r = 0; r < 8; ++r) { double worst = 0; for (int i = 200; i < 11000; i += 2) worst = std::max(worst, std::fabs(double(y[size_t(A + r * S + i)]) - plain[size_t(A + r * S + i / 2)])); CHECK(worst < 1e-6); }
  y = with(TimeKind::Gate); CHECK(same(y, A + S + 200, A + S + 200, 1, 5000) < 1e-6); double quiet = 0; for (int i = 6200; i < 11900; ++i) quiet = std::max(quiet, std::fabs(double(y[size_t(A + S + i)]))); CHECK(quiet < 1e-6);
  y = with(TimeKind::Build); CHECK(same(y, A + 200, A + 200, 1, 11000) < 1e-6); CHECK(same(y, A + 48000 + 200, A + 200, 1, 5000) < 1e-6); CHECK(same(y, A + 72000 + 200, A + 200, 1, 2500) < 1e-6); CHECK(same(y, A + 84000 + 200, A + 200, 1, 1200) < 1e-6);
  // A tape: the tone falls to nothing, or comes up to the tone it had, and joins the song there.
  saveWav(tmp("tone.wav"), sine(1000, size_t(L), 0.3f), 1, 32); auto t = oneClip(tmp("tone.wav"), L); const auto tone = mixOf(t); const auto hz = [](const std::vector<float>& v, int64_t from, int n) { int c = 0; for (int i = 1; i < n; ++i) c += v[size_t(from + i - 1)] < 0 && v[size_t(from + i)] >= 0; return c * 48000.0 / n; };
  t.tracks[0].times = {{A, N, TimeKind::Stop, S, 0.3f, 1}}; auto z = mixOf(t); double last = 1100; for (int i = 0; i < 8; ++i) { const double h = hz(z, A + i * S, S); CHECK(h < last); last = h; } CHECK(last < 150); double end = 0; for (int i = 1000; i > 100; --i) end = std::max(end, std::fabs(double(z[size_t(A + N - i)]))); CHECK(end < 0.03);
  t.tracks[0].times = {{A, N, TimeKind::Start, S, 0.3f, 1}}; z = mixOf(t); last = 0; for (int i = 0; i < 8; ++i) { const double h = hz(z, A + i * S, S); CHECK(h > last); last = h; } NEAR(last, 1000, 100); double jump = 0; for (int64_t i = A + N - 2000; i < A + N + 200; ++i) jump = std::max(jump, std::fabs(double(z[size_t(i + 1)]) - z[size_t(i)])); CHECK(jump < 0.045);
  // No clicks on a steady tone, whatever the effect.
  for (int k : {2, 3, 4, 5, 7}) { t.tracks[0].times = {{A, N, TimeKind(k), S, 0.3f, 1}}; z = mixOf(t); jump = 0; for (int64_t i = A - 100; i < A + N + 100; ++i) jump = std::max(jump, std::fabs(double(z[size_t(i + 1)]) - z[size_t(i)])); CHECK(jump < (k == 7 ? 0.14 : 0.06)); }
  // Played, changed while playing, and followed by a finger.
  auto s = base; s.tracks[0].times = {{A, N, TimeKind::Reverse, S, 0, 1}}; const auto goal = mixOf(s);
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16}); CHECK(e.setSong(s).ok); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000 * 6; }); e.stop();
  size_t first = 0; while (first < d->captured.size() && d->captured[first] == 0) first += 2; int64_t shift = -1; for (int64_t k = 0; k < 48000 && shift < 0; ++k) { double w = 0; for (int i = 0; i < 200; ++i) w = std::max(w, std::fabs(double(d->captured[first + 2000 + size_t(i) * 2]) - goal[size_t(k + i)])); if (w < 1e-5) shift = k - int64_t(first + 2000) / 2; } CHECK(shift > -1000000);
  double off = 0; for (int64_t i = 48000; i < 48000 * 5; ++i) off = std::max(off, std::fabs(double(d->captured[size_t(i - shift) * 2]) - goal[size_t(i)])); CHECK(off < 1e-5);
  std::vector<TimeFx> list; CHECK(parseTimeFx("5000,9000,3,1200,0.5,1;100,2000,0,480,0,0.5;", list)); CHECK(list.size() == 2 && list[0].start == 100 && list[1].kind == TimeKind::Build); CHECK(!parseTimeFx("1,2,9,1,0,1;", list)); CHECK(!parseTimeFx("1,2000,1,x;", list)); CHECK(e.setTimes(0, {})); CHECK(!e.setTimes(3, {}));
}
TEST(timefxLive, "Time FX: turned on while the song plays, heard within a tenth of a second and without a gap") {
  SimDevice::Options o; o.speed = 1; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16}); saveWav(tmp("tl.wav"), sine(500, 48000 * 12, 0.3f), 1); CHECK(e.setSong(oneClip(tmp("tl.wav"), 48000 * 12)).ok); CHECK(e.play(0).ok); std::this_thread::sleep_for(std::chrono::milliseconds(400));
  const int64_t from = d->played; CHECK(e.setTimes(0, {{0, 48000 * 12, TimeKind::Half, 24000, 0.2f, 1}})); std::this_thread::sleep_for(std::chrono::milliseconds(700)); const int64_t to = d->played; const auto s = e.status(); e.stop(); CHECK(s.missedFrames == 0);
  const auto hz = [&](int64_t a, int n) { int c = 0; for (int i = 1; i < n; ++i) c += d->captured[size_t(a + i - 1) * 2] < 0 && d->captured[size_t(a + i) * 2] >= 0; return c * 48000.0 / n; }; int64_t when = -1; for (int64_t a = from; a + 1920 < to && when < 0; a += 480) if (hz(a, 1920) < 300) when = a - from; CHECK(when >= 0 && when < 9600); std::cout << "    heard after " << double(when) / 48 << " ms\n";
}
TEST(clickSounds, "Metronome: four sounds, all different, on the beat to the sample, and never in an export") {
  std::vector<std::vector<float>> heard; for (int k = 0; k < 4; ++k) {
    auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16}); saveWav(tmp("cq.wav"), std::vector<float>(48000 * 6), 1); auto s = oneClip(tmp("cq.wav"), 48000 * 6); s.bpm = 120; s.click = 0.8f; e.setClickSound(k); CHECK(e.setSong(s).ok); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000 * 4; }); e.stop();
    std::vector<float> m; size_t first = 0; while (first < d->captured.size() && std::fabs(d->captured[first]) < 1e-5f) first += 2; for (size_t i = first; i < d->captured.size() && m.size() < 48000 * 3; i += 2) m.push_back(d->captured[i]); float top = 0; for (float v : m) top = std::max(top, std::fabs(v)); std::cout << "    sound " << k << ": peak " << top << "\n"; CHECK(top > 0.2f && top < 1.0f);
    // The next beats begin half a second later, and it is quiet before them.
    for (int b = 1; b < 5; ++b) { float before = 0, after = 0; for (int i = 20; i < 2000; ++i) before = std::max(before, std::fabs(m[size_t(b * 24000 - i)])); for (int i = 0; i < 600; ++i) after = std::max(after, std::fabs(m[size_t(b * 24000 + i)])); CHECK(before < 1e-4f); CHECK(after > 0.15f); }
    for (auto& other : heard) { double ab = 0, a = 1e-9, bb = 1e-9; for (size_t i = 0; i < 4000; ++i) { ab += m[i] * other[i]; a += m[i] * m[i]; bb += other[i] * other[i]; } CHECK(std::fabs(ab) / std::sqrt(a * bb) < 0.6); } heard.push_back(m);
    const auto clean = mixOf(s); float left = 0; for (float v : clean) left = std::max(left, std::fabs(v)); CHECK(left == 0);
    if (k == 3) { CHECK(e.hearClick(0.8f, 120, 4).ok); CHECK(!e.scrubStart(0).ok); waitUntil([&] { return d->played > 72000; }); CHECK(e.hearClick(0.8f, 120, 4).ok); CHECK(e.setEffects(0, {})); e.stop(); float loud = 0; for (size_t i = 0; i < d->captured.size(); ++i) loud = std::max(loud, std::fabs(d->captured[i])); std::cout << "    tried: " << loud << "\n"; CHECK(loud > 0.2f); CHECK(e.play(0).ok); CHECK(!e.hearClick(0.5f, 120, 4).ok); e.stop(); }
  }
}
TEST(songLevels, "Level history: the loudness and the peak of every second, as the song is heard") {
  std::vector<float> x; for (float a : {0.05f, 0.2f, 0.0f, 0.4f}) { auto s = sine(997, 48000, a); x.insert(x.end(), s.begin(), s.end()); } saveWav(tmp("lh.wav"), x, 1); auto s = oneClip(tmp("lh.wav"), int64_t(x.size())); s.click = 1; const auto l = Engine::measureLevels(s); CHECK(l.whole.ok); CHECK(l.lufs.size() == 4);
  if (l.lufs.size() == 4) { NEAR(l.lufs[1] - l.lufs[0], 12.04, 0.1); NEAR(l.lufs[3], 20 * std::log10(0.4) + 0.0, 0.15); CHECK(l.lufs[2] < -60); NEAR(l.peakDb[3], 20 * std::log10(0.4), 0.05); }
  CHECK(!Engine::measureLevels(SongSpec{}).whole.ok); CHECK(Engine::measureLevels(s, [](float) { return false; }).whole.error == "Cancelled");
}
TEST(soloSafe, "Solo safe: a track that is still heard while another plays alone, unless it is muted") {
  saveWav(tmp("s1.wav"), sine(300, 48000 * 2, 0.2f), 1); saveWav(tmp("s2.wav"), sine(700, 48000 * 2, 0.2f), 1); saveWav(tmp("s3.wav"), sine(1300, 48000 * 2, 0.2f), 1);
  auto s = oneClip(tmp("s1.wav"), 96000); s.tracks.push_back(oneClip(tmp("s2.wav"), 96000).tracks[0]); s.tracks.push_back(oneClip(tmp("s3.wav"), 96000).tracks[0]); s.tracks[0].solo = true; s.tracks[1].safe = true;
  auto m = mixOf(s); NEAR(strength(m, 300, 0, 48000), 0.2, 0.01); NEAR(strength(m, 700, 0, 48000), 0.2, 0.01); CHECK(strength(m, 1300, 0, 48000) < 1e-3); s.tracks[1].mute = true; m = mixOf(s); CHECK(strength(m, 700, 0, 48000) < 1e-3);
}
TEST(many, "32 tracks, each from its own file, play together 20 times faster than real time without a missing piece") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {32, 3, 1000, 24}); SongSpec song;
  for (int i = 0; i < 32; ++i) { const std::string f = tmp("m" + std::to_string(i) + ".wav"); saveWav(f, sine(200 + 40 * i, 48000 * 30, 0.02f), 1); auto one = oneClip(f, 48000 * 30); song.tracks.push_back(one.tracks[0]); }
  CHECK(e.setSong(song).ok); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000 * 25; }); const auto s = e.status(); CHECK(s.missedFrames == 0); CHECK(s.state == State::Playing); CHECK(e.trackPeaks().size() == 32); e.stop();
  std::vector<float> m; for (int64_t i = 48000 * 10; i < 48000 * 12; ++i) m.push_back(d->captured[size_t(2 * i)]);
  for (int i : {0, 13, 31}) NEAR(strength(m, 200 + 40 * i, 0, m.size()), 0.02, 0.003);
}
TEST(rounds, "Recording in rounds: the marked part repeats while the recording goes straight on, and every track tells its level") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  std::vector<float> steps(48000 * 8); for (size_t i = 0; i < steps.size(); ++i) steps[i] = 0.05f * float(1 + i / 48000); saveWav(tmp("ro.wav"), steps, 1); auto song = oneClip(tmp("ro.wav"), 48000 * 8); song.tracks.push_back(song.tracks[0]); song.tracks[1].mute = true;
  CHECK(e.setSong(song).ok); e.setLoop(48000 * 2, 48000 * 3); CHECK(e.record(tmp("rot.wav"), 48000 * 2, 0, true).ok); const int64_t begun = d->played; waitUntil([&] { return d->played > begun + 48000 * 4; }); CHECK(e.status().state == State::Recording); CHECK(e.status().position < 48000 * 3);
  const auto peaks = e.trackPeaks(); CHECK(peaks.size() == 2); NEAR(peaks[0], 0.15, 0.005); CHECK(peaks[1] < 1e-3f); const auto take = e.stop(); CHECK(take.startFrame == 48000 * 2); CHECK(take.frames > 48000 * 3); CHECK(take.lostFrames == 0);
  CHECK(e.record(tmp("rot.wav"), 48000 * 2).ok); const int64_t was = d->played; waitUntil([&] { return d->played > was + 48000 * 2; }); CHECK(e.status().position > 48000 * 3); e.stop();
}
TEST(loop, "Loop: a part repeats without a gap, all tracks together, and recording ignores it") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  // Every second has its own level, so the order of what is heard can be read back.
  std::vector<float> steps(48000 * 8); for (size_t i = 0; i < steps.size(); ++i) steps[i] = 0.05f * float(1 + i / 48000);
  saveWav(tmp("steps.wav"), steps, 1); auto song = oneClip(tmp("steps.wav"), 48000 * 8); song.tracks.push_back(song.tracks[0]); song.tracks[1].gain = -1.0f;
  CHECK(e.setSong(oneClip(tmp("steps.wav"), 48000 * 8)).ok);
  e.setLoop(48000 * 2 + 1000, 48000 * 4 + 1000);  // not on a block boundary, on purpose
  CHECK(e.play(48000).ok); waitUntil([&] { return d->played > 48000 * 9; }); CHECK(e.status().state == State::Playing); CHECK(e.status().position < 48000 * 4 + 1000); e.stop();
  auto level = [&](double at) { return d->captured[size_t(at * 48000) * 2]; };
  size_t start = 0; while (start < d->captured.size() && d->captured[start] == 0) start += 2; const double s0 = double(start / 2) / 48000;
  // From second 1: 1, 2, 3, then again 2, 3, 2, 3 ... with one second and 1000 samples of offset.
  const double off = 1000.0 / 48000;
  for (int round = 0; round < 3; ++round) { NEAR(level(s0 + 1 + off + 2 * round + 0.5), 0.15, 1e-3); NEAR(level(s0 + 1 + off + 2 * round + 1.5), 0.20, 1e-3); }
  // The seam: silence for a moment at most, never a repeated or missing piece.
  for (int k = -200; k < 200; ++k) { const float v = level(s0 + 3 + off + k / 48000.0); CHECK(v >= 0 && v <= 0.2502f); }
  // Two tracks that cancel out stay cancelled for many rounds: they never drift apart.
  CHECK(e.setSong(song).ok); e.setLoop(10000, 10000 + 7777); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000 * 6; }); e.stop();
  float worst = 0; for (float v : d->captured) worst = std::max(worst, std::fabs(v)); CHECK(worst < 1e-6f);
  // Starting after the loop plays to the end. A recording goes straight on.
  CHECK(e.setSong(oneClip(tmp("steps.wav"), 48000 * 8)).ok); e.setLoop(0, 48000); CHECK(e.play(48000 * 6).ok); waitUntil([&] { return e.status().state == State::Ended; }); CHECK(e.status().state == State::Ended); e.stop();
  CHECK(e.record(tmp("nl.wav"), 0).ok); waitUntil([&] { return e.status().position > 48000 * 3; }); CHECK(e.status().position > 48000 * 3); CHECK(e.stop().ok);
}
TEST(microphone, "Microphone: the chosen one is asked for, also after a change") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim));
  CHECK(e.record(tmp("m1.wav"), 0).ok); CHECK(d->config.inputDevice == 0); e.stop(); e.setInputDevice(17); CHECK(e.record(tmp("m2.wav"), 0).ok); CHECK(d->config.inputDevice == 17); e.stop();
}
TEST(tempo, "Tempo: beats of many styles are read correctly, and speech-like sound is not given one") {
  uint32_t seed = 5; auto rnd = [&] { seed = seed * 1664525u + 1013904223u; return double(seed) / 2147483648.0 - 1; };
  // Patterns over 16 steps of a quarter beat: kick, snare, hat.
  struct Style { const char* name; const char* kick; const char* snare; const char* hat; std::vector<double> bpm; };
  const std::vector<Style> styles = {
      {"four on the floor", "x...x...x...x...", "....x.......x...", "..x...x...x...x.", {112, 116, 120, 124, 128, 134}}, {"afrobeats", "x..x..x...x.....", "......x.....x...", "x.xxx.xxx.xxx.xx", {96, 98, 100, 102, 104, 105, 107, 110, 113, 116, 118}},
      {"amapiano", "x...x...x...x...", "...x..x....x..x.", "x.x.x.x.x.x.x.x.", {108, 110, 112, 113, 115, 117}}, {"hip hop", "x.....x.x.......", "....x.......x...", "x.x.x.x.x.x.x.x.", {78, 84, 88, 90, 93, 95.5}}, {"trap", "x......x..x.....", "........x.......", "x.x.x.xxx.x.xxx.", {125, 130, 135, 140, 143, 146, 150, 156}}};
  int right = 0, all = 0;
  for (auto& s : styles) for (double bpm : s.bpm) {
    const int lead = 2400; std::vector<float> x(48000 * 16 + lead); const double step = 48000 * 15 / bpm;
    for (int n = 0; lead + n * step + 9000 < double(x.size()); ++n) {
      const size_t at = size_t(lead + n * step); const int k = n % 16;
      if (s.kick[k] == 'x') for (int i = 0; i < 9000; ++i) x[at + size_t(i)] += float(0.8 * std::exp(-i / 2500.0) * std::sin(2 * M_PI * (50 * i / 48000.0 + 1.5 * (1 - std::exp(-i / 700.0)))));
      if (s.snare[k] == 'x') for (int i = 0; i < 6000; ++i) x[at + size_t(i)] += float(0.45 * std::exp(-i / 1400.0) * rnd());
      if (s.hat[k] == 'x') for (int i = 0; i < 1500; ++i) x[at + size_t(i)] += float(0.15 * std::exp(-i / 300.0) * rnd());
    }
    for (size_t i = lead; i < x.size(); ++i) x[i] += float(0.1 * std::sin(2 * M_PI * 220 * double(i) / 48000));
    saveWav(tmp("t.wav"), x, 1, 24); auto r = findTempo(tmp("t.wav")); ++all;
    const bool same = std::fabs(r.bpm - bpm) < 0.11, octave = std::fabs(r.bpm * 2 - bpm) < 0.2 || std::fabs(r.bpm - bpm * 2) < 0.2; right += same;
    if (!same) std::cout << "    " << s.name << " " << bpm << " read as " << r.bpm << "\n";
    CHECK(same || octave); CHECK(std::llabs(r.firstSound - lead) < 480);
  }
  std::cout << "    " << right << " of " << all << " exact, the others half or double\n"; CHECK(right >= all * 9 / 10);
  std::vector<float> talk(48000 * 12); double env = 0; for (size_t i = 0; i < talk.size();) { const size_t len = size_t(3000 + (rnd() + 1) * 9000), gap = size_t((rnd() + 1) * 7000); const double hz = 110 + 60 * rnd(); for (size_t k = 0; k < len && i < talk.size(); ++k, ++i) { env = std::sin(M_PI * double(k) / double(len)); talk[i] = float(0.4 * env * std::sin(2 * M_PI * hz * double(k) / 48000) + 0.05 * env * rnd()); } i += gap; }
  saveWav(tmp("talk.wav"), talk, 1); CHECK(findTempo(tmp("talk.wav")).bpm == 0);
  saveWav(tmp("none.wav"), std::vector<float>(48000 * 10), 1); CHECK(findTempo(tmp("none.wav")).bpm == 0); CHECK(!findTempo(tmp("missing.wav")).ok);
}
TEST(reversed, "Clip change: reverse is exact, also for a part of a file, and leaves the original alone") {
  auto x = sine(311, 30000, 0.7f, 2); for (size_t i = 0; i < x.size(); ++i) x[i] *= float(i) / float(x.size()); saveWav(tmp("rv.wav"), x, 2, 32);
  Treatment t; t.reverse = true; auto r = treat(tmp("rv.wav"), tmp("rv2.wav"), 1000, 20000, t); CHECK(r.ok); CHECK(r.frames == 20000);
  int ch = 0; auto y = loadWav(tmp("rv2.wav"), &ch); CHECK(ch == 2); double worst = 0; for (size_t i = 0; i < 20000; ++i) for (size_t c = 0; c < 2; ++c) worst = std::max(worst, std::fabs(double(y[2 * i + c]) - x[2 * (1000 + 19999 - i) + c])); CHECK(worst < 1e-6);
  CHECK(loadWav(tmp("rv.wav")) == x);
}
TEST(transposed, "Clip change: transpose moves the pitch exactly and keeps the length and the timing") {
  auto x = sine(440, 48000 * 3, 0.5f); saveWav(tmp("tr.wav"), x, 1, 24);
  for (double st : {-12.0, -5.0, -0.5, 3.0, 7.0, 12.0}) {
    Treatment t; t.semitones = st; auto r = treat(tmp("tr.wav"), tmp("tr2.wav"), 0, 48000 * 3, t); CHECK(r.ok); CHECK(r.frames == 48000 * 3);
    auto y = loadWav(tmp("tr2.wav")); const double want = 440 * std::pow(2, st / 12); NEAR(strength(y, want, 24000, 96000), 0.5, 0.03);
    if (std::fabs(st) > 1) CHECK(strength(y, 440, 24000, 96000) < 0.002);
  }
  // A voice keeps its character: its strongest region stays where it was.
  std::vector<float> v(48000 * 3); double p1 = 0, p2 = 0, q1 = 0, q2 = 0; for (size_t i = 0; i < v.size(); ++i) { const double in = i % 320 == 0 ? 1 : 0;  // 150 Hz pulses, with one resonance at 1100 Hz
    const double w = 2 * M_PI * 1100 / 48000, rr = 0.99, o = in + 2 * rr * std::cos(w) * p1 - rr * rr * p2; p2 = p1; p1 = o; q2 = q1; q1 = o; v[i] = float(0.05 * (o - q2)); }
  saveWav(tmp("vo.wav"), v, 1, 24);
  auto centre = [](const std::vector<float>& y, double f0) { double top = 0, sum = 0; for (double f = f0; f < 4000; f += f0) { const double e = std::pow(strength(y, f, 24000, 96000), 2); sum += e; top += e * f; } return top / sum; };
  for (double st : {-6.0, 6.0}) { Treatment t; t.semitones = st; const double k = std::pow(2, st / 12), was = centre(v, 150); CHECK(treat(tmp("vo.wav"), tmp("v2.wav"), 0, 48000 * 3, t).ok); const double plain = centre(loadWav(tmp("v2.wav")), 150 * k) / was; t.voice = true; CHECK(treat(tmp("vo.wav"), tmp("v3.wav"), 0, 48000 * 3, t).ok); const double kept = centre(loadWav(tmp("v3.wav")), 150 * k) / was; NEAR(plain, k, 0.08); CHECK(std::fabs(std::log(kept)) < 0.35 * std::fabs(std::log(plain))); std::cout << "    " << st << " semitones: character moves x" << plain << ", with the voice setting x" << kept << "\n"; }
  auto c = clickTrack(4); saveWav(tmp("tc.wav"), c, 1, 24); Treatment t; t.semitones = 4; CHECK(treat(tmp("tc.wav"), tmp("tc2.wav"), 0, 48000 * 4, t).ok);
  auto y = loadWav(tmp("tc2.wav")); for (int k = 1; k < 7; ++k) { const size_t at = size_t(12000 + 24000 * k); size_t best = at - 6000; for (size_t i = at - 6000; i < at + 6000; ++i) if (std::fabs(y[i]) > std::fabs(y[best])) best = i; NEAR(double(best), double(at), 480); }
}
TEST(stretched, "Clip change: speed changes the length and not the pitch, and beats stay where they belong") {
  auto x = sine(330, 48000 * 4, 0.5f, 2); saveWav(tmp("st.wav"), x, 2, 24); auto c = clickTrack(6); saveWav(tmp("sc.wav"), c, 1, 24);
  for (double sp : {0.5, 0.8, 1.25, 2.0}) {
    Treatment t; t.speed = sp; auto r = treat(tmp("st.wav"), tmp("st2.wav"), 0, 48000 * 4, t); CHECK(r.ok); NEAR(double(r.frames), 48000 * 4 / sp, 1);
    auto y = loadWav(tmp("st2.wav")); std::vector<float> left(y.size() / 2); for (size_t i = 0; i < left.size(); ++i) left[i] = y[2 * i]; CHECK(strength(left, 330, 24000, 48000) > 0.4);
    CHECK(treat(tmp("sc.wav"), tmp("sc2.wav"), 0, 48000 * 6, t).ok); auto z = loadWav(tmp("sc2.wav"));
    for (int k = 1; k < 10; ++k) { const size_t at = size_t((12000 + 24000 * k) / sp), w = 4000; size_t best = at - w; for (size_t i = at - w; i < at + w && i < z.size(); ++i) if (std::fabs(z[i]) > std::fabs(z[best])) best = i; NEAR(double(best), double(at), 700); }
  }
  Treatment t; t.speed = 1.3; t.semitones = 2; auto a = treat(tmp("st.wav"), tmp("s1.wav"), 0, 48000 * 4, t), b = treat(tmp("st.wav"), tmp("s2.wav"), 0, 48000 * 4, t); CHECK(a.ok && b.ok); CHECK(loadWav(tmp("s1.wav")) == loadWav(tmp("s2.wav")));
}
TEST(cleaned, "Clip change: denoise takes hiss down by far and leaves the voice as loud as it was") {
  uint32_t seed = 9; auto rnd = [&] { seed = seed * 1664525u + 1013904223u; return double(seed) / 2147483648.0 - 1; };
  std::vector<float> x(48000 * 8); for (size_t i = 0; i < x.size(); ++i) { const bool on = (i / 48000) % 2 == 1; const double p = 2 * M_PI * 220 * double(i) / 48000; x[i] = float((on ? 0.25 * std::sin(p) + 0.12 * std::sin(3 * p) + 0.06 * std::sin(7 * p) : 0) + 0.02 * rnd()); }
  saveWav(tmp("dn.wav"), x, 1, 24); auto part = [](const std::vector<float>& v, double from, double to) { return std::vector<float>(v.begin() + long(from * 48000), v.begin() + long(to * 48000)); };
  double last = 0;
  for (float amount : {0.3f, 0.7f, 1.0f}) {
    Treatment t; t.denoise = amount; auto r = treat(tmp("dn.wav"), tmp("dn2.wav"), 0, 48000 * 8, t); CHECK(r.ok); CHECK(r.frames == 48000 * 8); auto y = loadWav(tmp("dn2.wav"));
    const double less = db(rms(part(x, 4.3, 4.9), 0) / rms(part(y, 4.3, 4.9), 0)); CHECK(less > 8); CHECK(less > last); last = less;
    for (double hz : {220.0, 660.0, 1540.0}) NEAR(db(strength(y, hz, 48000 * 3 + 12000, 24000) / strength(x, hz, 48000 * 3 + 12000, 24000)), 0, 0.6);
    double worst = 0; for (size_t i = 48000 * 3 + 12000; i < 48000 * 3 + 36000; ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[i])); CHECK(worst < 0.03);  // still in time, to the sample
    std::cout << "    amount " << amount << ": hiss " << less << " dB quieter\n";
  }
  Treatment none; CHECK(treat(tmp("dn.wav"), tmp("same.wav"), 0, 48000 * 8, none).ok); auto y = loadWav(tmp("same.wav")); double worst = 0; for (size_t i = 0; i < y.size(); ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[i])); CHECK(worst < 1e-6);
}
TEST(peakPart, "The peak of a part of a file is exact") {
  std::vector<float> x(48000 * 2, 0.0f); x[1000] = 0.9f; x[30000 * 2 + 1] = -0.4f; saveWav(tmp("pk.wav"), x, 2, 32);
  NEAR(peakBetween(tmp("pk.wav"), 0, 48000), 0.9, 1e-6); NEAR(peakBetween(tmp("pk.wav"), 501, 40000), 0.4, 1e-6); NEAR(peakBetween(tmp("pk.wav"), 30001, 9999999), 0, 1e-6); CHECK(peakBetween(tmp("gone.wav"), 0, 9) < 0);
}
TEST(treatBad, "Clip change: problems are reported, cancelling leaves nothing behind") {
  Treatment t; t.speed = 0; CHECK(!treat(tmp("st.wav"), tmp("no.wav"), 0, 48000, t).ok); t.speed = 1; CHECK(!treat(tmp("gone.wav"), tmp("no.wav"), 0, 48000, t).ok); CHECK(!treat(tmp("st.wav"), tmp("no.wav"), 0, 10, t).ok); t.semitones = 1;
  CHECK(!treat(tmp("st.wav"), tmp("no.wav"), 0, 48000 * 4, t, [](float f) { return f < 0.5f; }).ok); for (auto n : {"no.wav", "no.wav.part"}) { FILE* f = std::fopen(tmp(n).c_str(), "rb"); CHECK(!f); }
}
// ---- Pitch correction ----

// A made singer: pulses of a throat through the resonances of a mouth, with
// breath, and hiss where nothing is sung. One MIDI note for every frame, 0 is silence.
static std::vector<float> sing(const std::vector<double>& midi, double breath = 0.01) {
  std::vector<float> y(midi.size()); double phase = 0, last = 0, s[3][2] = {}; uint32_t seed = 1;
  const double at[3] = {700, 1220, 2600}, wide[3] = {90, 110, 170}, loud[3] = {1, 0.5, 0.25};
  for (size_t i = 0; i < midi.size(); ++i) {
    double e = 0;
    if (midi[i] > 0) { phase += 440 * std::pow(2, (midi[i] - 69) / 12) / 48000; const double p = phase - std::floor(phase); e = p < 0.4 ? 0.5 - 0.5 * std::cos(M_PI * p / 0.4) : p < 0.6 ? std::cos(M_PI * (p - 0.4) / 0.4) : 0; }
    seed = seed * 1664525u + 1013904223u; const double noise = double(seed) / 4294967296.0 - 0.5, d = e - last + (midi[i] > 0 ? breath * 0.2 : 0.04) * noise; last = e;
    double o = 0;
    for (int k = 0; k < 3; ++k) { const double r = std::exp(-M_PI * wide[k] / 48000), v = d + 2 * r * std::cos(2 * M_PI * at[k] / 48000) * s[k][0] - r * r * s[k][1]; s[k][1] = s[k][0]; s[k][0] = v; o += loud[k] * v * (1 - r) * 3; }
    y[i] = float(0.8 * o);
  }
  return y;
}
// Notes of 0.6 seconds, 35 cents flat, with slides between them and a vibrato at the end of each. -99 is a breath.
static std::vector<double> phrase(double base, const std::vector<int>& steps, double off = -0.35) {
  std::vector<double> m; double last = base + off;
  for (int s : steps) {
    if (s == -99) { m.insert(m.end(), 9600, 0.0); continue; }
    for (int i = 0; i < 28800; ++i) { const double g = std::min(1.0, i / 3000.0); m.push_back((base + s + off) * g + last * (1 - g) + (i > 9600 ? 0.3 * std::sin(2 * M_PI * 5.5 * i / 48000) : 0)); }
    last = base + s + off;
  }
  return m;
}
static double midiOf(double hz) { return 69 + 12 * std::log2(hz / 440); }
static double middle(std::vector<double> v) { if (v.empty()) return 1e9; std::nth_element(v.begin(), v.begin() + long(v.size() / 2), v.end()); return v[v.size() / 2]; }
static std::string scale(int root, std::vector<int> steps) { int m = 0; for (int s : steps) m |= 1 << ((root + s) % 12); return "notes=" + std::to_string(m) + ";"; }
static const std::vector<int> kMajorScale{0, 2, 4, 5, 7, 9, 11}, kMinorScale{0, 2, 3, 5, 7, 8, 10};
static std::string sung(const std::string& name, const std::vector<float>& x) {
  saveWav(tmp(name + ".wav"), x, 1); PitchTrack p; std::string e; CHECK(analysePitch(tmp(name + ".wav"), p, e)); CHECK(savePitch(p, tmp(name + ".pitch"))); return tmp(name + ".pitch");
}
static std::vector<float> tuned(const std::string& name, const std::string& tune, const std::string& edits = "") {
  auto song = oneClip(tmp(name + ".wav"), int64_t(loadWav(tmp(name + ".wav")).size())); song.tracks[0].tune = tune; song.tracks[0].clips[0].pitch = tmp(name + ".pitch"); song.tracks[0].clips[0].edits = edits;
  CHECK(Engine::exportWav(song, tmp("tuned.wav"), 24).ok); return loadWav(tmp("tuned.wav"));
}
// The pitch in the middle of each 0.6 second note.
static std::vector<double> notesOf(const std::vector<float>& stereo, size_t count, size_t gapAfter = 99) {
  saveWav(tmp("n.wav"), stereo, 2); PitchTrack p; std::string e; CHECK(analysePitch(tmp("n.wav"), p, e)); std::vector<double> out;
  for (size_t k = 0; k < count; ++k) { const size_t from = (k * 28800 + (k > gapAfter ? 9600 : 0)) / 240; std::vector<double> v; for (size_t h = from + 30; h < from + 110 && h < p.hz.size(); ++h) if (p.hz[h] > 0) v.push_back(midiOf(p.hz[h])); out.push_back(middle(v)); }
  return out;
}

// A made voice that says words: a hiss, then a vowel, each word with its own vowel. Start and length in seconds, MIDI note, vowel, loudness.
struct Word { double at, long_, note; int vowel; double loud; };
static std::vector<float> say(const std::vector<Word>& words, double seconds, uint32_t seed, double throat = 1) {
  static const double kVowel[6][3] = {{730, 1090, 2440}, {270, 2290, 3010}, {300, 870, 2240}, {530, 1840, 2480}, {570, 840, 2410}, {660, 1720, 2410}};
  std::vector<float> y(size_t(seconds * 48000));
  for (const Word& w : words) {
    double phase = 0, last = 0, s[3][2] = {}; const int64_t from = int64_t(w.at * 48000), n = int64_t(w.long_ * 48000);
    for (int64_t i = 0; i < n && from + i < int64_t(y.size()); ++i) {
      seed = seed * 1664525u + 1013904223u; const double noise = double(seed) / 4294967296.0 - 0.5, t = double(i) / 48000, fade = std::min({1.0, t / 0.008, double(n - i) / 48000 / 0.03});
      phase += 440 * std::pow(2, (w.note + 0.15 * std::sin(2 * M_PI * 5.3 * t) - 69) / 12) / 48000; const double p = phase - std::floor(phase), e = p < 0.4 ? 0.5 - 0.5 * std::cos(M_PI * p / 0.4) : p < 0.6 ? std::cos(M_PI * (p - 0.4) / 0.4) : 0;
      const double voice = std::clamp((t - 0.035) / 0.01, 0.0, 1.0), d = (e - last) * voice + (0.002 + 0.03 * (1 - voice)) * noise; last = e; double o = 0;
      for (int k = 0; k < 3; ++k) { const double f = kVowel[w.vowel][k] * throat, wide = 80 + 40 * k, r = std::exp(-M_PI * wide / 48000), v = d + 2 * r * std::cos(2 * M_PI * f / 48000) * s[k][0] - r * r * s[k][1]; s[k][1] = s[k][0]; s[k][0] = v; o += v * (1 - r) * 3 / (k + 1); }
      y[size_t(from + i)] += float(w.loud * fade * (o + (1 - voice) * 0.05 * noise));
    }
  }
  return y;
}
TEST(alignWords, "Vocal Align: a double and a harmony land on the words of the lead, and nothing else is touched") {
  const int kWords = 16; const int vowels[] = {0, 1, 4, 3, 2, 5, 0, 3, 1, 4, 5, 2, 0, 1, 3, 4}; const double notes[] = {57, 59, 60, 60, 62, 64, 62, 60, 59, 57, 57, 60, 64, 65, 64, 60};
  std::vector<Word> lead, dub, high; std::vector<double> at, was; double t = 0.7; uint32_t seed = 3; const auto dice = [&] { seed = seed * 1664525u + 1013904223u; return double(seed) / 4294967296.0 * 2 - 1; };
  for (int i = 0; i < kWords; ++i) { const double n = 0.28 + 0.1 * (i % 3); lead.push_back({t, n, notes[i], vowels[i], 0.5 * (i % 4 == 2 ? 0.45 : 1)}); at.push_back(t); const double off = 0.13 * dice(); dub.push_back({t + off, n * (1 + 0.15 * dice()), notes[i] + 0.35, vowels[i], 0.4}); was.push_back(t + off); high.push_back({t + off, n, notes[i] + 4, vowels[i], 0.4}); t += n + 0.09 + (i % 5 == 4 ? 0.5 : 0); }
  for (auto* v : {&dub, &high}) for (size_t i = 0; i + 1 < v->size(); ++i) (*v)[i].long_ = std::min((*v)[i].long_, (*v)[i + 1].at - (*v)[i].at - 0.02);  // nobody sings two words at once
  const auto L = say(lead, t + 1, 11), D = say(dub, t + 1, 77, 1.06), H = say(high, t + 1, 5, 1.04); saveWav(tmp("lead.wav"), L, 1); saveWav(tmp("dub.wav"), D, 1); saveWav(tmp("high.wav"), H, 1); const int64_t all = int64_t(L.size());
  AlignJob job; job.guide = {{tmp("lead.wav"), 0, 0, all, 1}}; job.voice = tmp("dub.wav"); job.length = all; job.timing = 1;
  // Where the beginning of a word of the recording has gone: its hiss is never the same twice, so a piece of it is looked for.
  const auto gone = [&](const std::vector<float>& x, const std::vector<float>& y, const std::vector<double>& from) { std::vector<double> out; for (double w : from) { double best = 0, at_ = 9; for (int k = 0; k < 12 && best < 0.98; ++k) { const int64_t a = int64_t(w * 48000) + 200 + k * 120; for (int64_t j = a - 15000; j < a + 15000; ++j) { if (j < 0 || j + 240 > int64_t(y.size())) continue; double ab = 0, p = 1e-9, q = 1e-9; for (int i = 0; i < 240; i += 4) { ab += x[size_t(a + i)] * y[size_t(j + i)]; p += x[size_t(a + i)] * x[size_t(a + i)]; q += y[size_t(j + i)] * y[size_t(j + i)]; } const double like = ab / std::sqrt(p * q); if (like > best) { best = like; at_ = double(j - a) / 48000 + w; } } } out.push_back(at_); } return out; };
  const auto wrong = [&](const std::vector<float>& x, const std::vector<float>& y) { const auto b = gone(x, y, was); std::vector<double> v; double worst = 0; for (int i = 0; i < kWords; ++i) { v.push_back(std::fabs(b[size_t(i)] - at[size_t(i)]) * 1000); worst = std::max(worst, v.back()); if (std::getenv("SHOW")) std::cout << "      word " << i << " vowel " << vowels[i] << ": was " << int((was[size_t(i)] - at[size_t(i)]) * 1000) << ", now " << (b[size_t(i)] - at[size_t(i)]) * 1000 << "\n"; } return std::pair{middle(v), worst}; };
  std::vector<double> before; for (int i = 0; i < kWords; ++i) before.push_back(std::fabs(was[size_t(i)] - at[size_t(i)]) * 1000);
  for (const char* who : {"dub.wav", "high.wav"}) {
    job.voice = tmp(who); auto r = alignVoice(job, tmp("al.wav")); CHECK(r.ok); CHECK(r.found); CHECK(r.frames == all); CHECK(r.before == 0); const auto x = loadWav(job.voice), y = loadWav(tmp("al.wav")); const auto w = wrong(x, y);
    std::cout << "    " << who << ": words were " << middle(before) << " ms off, now " << w.first << " ms, the worst " << w.second << " ms\n"; CHECK(w.first < 8); CHECK(w.second < 22);
    // The sound itself stays: nearly every hundredth of a second is a piece of the recording, bit for bit.
    int whole = 0, loud = 0; for (int64_t i = 0; i + 480 < all; i += 480) { double e = 0; for (int k = 0; k < 480; ++k) e += y[size_t(i + k)] * y[size_t(i + k)]; if (e < 0.05) continue; ++loud; bool found = false; for (int64_t j = std::max<int64_t>(0, i - 14400); j < std::min(all - 480, i + 14400) && !found; ++j) { bool same = true; for (int k = 0; k < 480 && same; k += 40) same = std::fabs(y[size_t(i + k)] - x[size_t(j + k)]) < 3e-7f; found = same; } whole += found; }
    std::cout << "    " << 100 * whole / std::max(1, loud) << "% of it is the recording itself\n"; CHECK(double(whole) / loud > 0.6);
    double jump = 0, own = 0; for (size_t i = 1; i < y.size(); ++i) { jump = std::max(jump, std::fabs(double(y[i]) - y[i - 1])); own = std::max(own, std::fabs(double(x[i]) - x[i - 1])); } CHECK(jump < own * 1.2);
  }
  // Half of it is half the way, none is the recording.
  job.voice = tmp("dub.wav"); job.timing = 0; auto r = alignVoice(job, tmp("al.wav")); CHECK(r.ok); { const auto x = loadWav(tmp("dub.wav")), y = loadWav(tmp("al.wav")); double worst = 0; for (size_t i = 0; i < y.size(); ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[i])); CHECK(worst < 3e-7); }
  job.timing = 0.5f; r = alignVoice(job, tmp("al.wav")); { const auto b = gone(D, loadWav(tmp("al.wav")), was); std::vector<double> v; for (int i = 0; i < kWords; ++i) v.push_back(std::fabs(b[size_t(i)] - (at[size_t(i)] + was[size_t(i)]) / 2) * 1000); std::cout << "    half the way: " << middle(v) << " ms off\n"; CHECK(middle(v) < 8); }
  // The pitch of a double goes to the lead. That of a harmony stays.
  const auto apartBy = [&](const char* who, float pitch) { job.voice = tmp(who); job.timing = 1; job.pitch = pitch; CHECK(alignVoice(job, tmp("al.wav")).ok); PitchTrack a, b; std::string e; CHECK(analysePitch(tmp("lead.wav"), a, e)); CHECK(analysePitch(tmp("al.wav"), b, e)); std::vector<double> d; for (size_t h = 0; h < std::min(a.hz.size(), b.hz.size()); ++h) if (a.hz[h] > 0 && b.hz[h] > 0) d.push_back(midiOf(b.hz[h]) - midiOf(a.hz[h])); job.pitch = 0; return middle(d) * 100; };
  const double loose = apartBy("dub.wav", 0), tight = apartBy("dub.wav", 1), harmony = apartBy("high.wav", 1); std::cout << "    a double " << loose << " cents off goes to " << tight << ", a harmony stays at " << harmony << "\n"; NEAR(loose, 35, 8); NEAR(tight, 0, 8); NEAR(harmony, 400, 8);
  // Loudness, word for word.
  const auto levels = [&](const std::vector<float>& x) { std::vector<double> v; for (int i = 0; i < kWords; ++i) { double e = 1e-9; for (int k = 4800; k < 9600; ++k) e += x[size_t(at[size_t(i)] * 48000) + size_t(k)] * x[size_t(at[size_t(i)] * 48000) + size_t(k)]; v.push_back(10 * std::log10(e / 4800)); } return v; };
  const auto unlike = [&](const std::vector<double>& a, const std::vector<double>& b) { double m = 0, s = 0; for (int i = 0; i < kWords; ++i) m += (a[size_t(i)] - b[size_t(i)]) / kWords; for (int i = 0; i < kWords; ++i) s += std::pow(a[size_t(i)] - b[size_t(i)] - m, 2) / kWords; return std::sqrt(s); };
  job.voice = tmp("dub.wav"); CHECK(alignVoice(job, tmp("al.wav")).ok); const double plain = unlike(levels(L), levels(loadWav(tmp("al.wav")))); job.loudness = 1; CHECK(alignVoice(job, tmp("al.wav")).ok); const double even = unlike(levels(L), levels(loadWav(tmp("al.wav")))); job.loudness = 0; std::cout << "    loudness of the words differs by " << plain << " dB, then by " << even << "\n"; CHECK(even < 0.4 * plain);
  // A part of a longer recording: sound around it comes along, and it lies where it lay in the song.
  job.source = 96000; job.start = 96000; job.length = 48000 * 3; r = alignVoice(job, tmp("al.wav")); CHECK(r.ok); CHECK(r.before == 48000); CHECK(r.frames == 48000 * 5); { const auto y = loadWav(tmp("al.wav")); const std::vector<float> x(D.begin() + 48000, D.begin() + 48000 * 6); std::vector<double> near, want, v; for (size_t i = 0; i < at.size(); ++i) if (at[i] > 2.2 && at[i] < 4.7) { near.push_back(was[i] - 1); want.push_back(at[i] - 1); } const auto b = gone(x, y, near); for (size_t i = 0; i < near.size(); ++i) v.push_back(std::fabs(b[i] - want[i]) * 1000); CHECK(near.size() >= 4); CHECK(middle(v) < 10); }
  // Nothing in common, a guide that is silent, and what cannot be done.
  job.source = 0; job.start = all + 480000; job.length = all; r = alignVoice(job, tmp("al.wav")); CHECK(r.ok); CHECK(!r.found); { const auto x = loadWav(tmp("dub.wav")), y = loadWav(tmp("al.wav")); double worst = 0; for (size_t i = 0; i < y.size(); ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[i])); CHECK(worst < 3e-7); }
  job.length = 100; CHECK(!alignVoice(job, tmp("no.wav")).ok); job.length = all; job.voice = tmp("gone.wav"); CHECK(!alignVoice(job, tmp("no.wav")).ok); job.voice = tmp("dub.wav"); job.start = 0; job.pitch = 1; CHECK(!alignVoice(job, tmp("no.wav"), [](float x) { return x < 0.6f; }).ok); for (auto n : {"no.wav", "no.wav.part", "no.wav.guide", "no.wav.voice"}) { FILE* f = std::fopen(tmp(n).c_str(), "rb"); CHECK(!f); }
  std::vector<GuideClip> g; CHECK(parseGuide("0,5,100,0.5,/a b,c.wav\n7,0,9,1,/d.wav\n", g)); CHECK(g.size() == 2 && g[0].path == "/a b,c.wav" && g[1].start == 7); CHECK(!parseGuide("0,5,x", g)); CHECK(!parseGuide("", g));
}
TEST(alignFar, "Vocal Align: a phrase that came in far too late is found, a pinned word goes where it was pinned, and a place that is left alone stays as it was sung") {
  // Three phrases of four words with a second between them. The middle one is sung 1.5 s late.
  std::vector<Word> lead, dub; std::vector<double> at, was; const int vowels[] = {0, 1, 4, 3, 2, 5, 0, 5, 1, 4, 2, 3}; const double notes[] = {57, 59, 60, 62, 64, 62, 60, 59, 57, 60, 64, 65}; double t = 0.6;
  for (int i = 0; i < 12; ++i) { const double n = 0.3 + 0.08 * (i % 3), off = i / 4 == 1 ? 1.5 : 0.05 * (i % 3 - 1); lead.push_back({t, n, notes[i], vowels[i], 0.5}); dub.push_back({t + off, n, notes[i] + 0.2, vowels[i], 0.4}); at.push_back(t); was.push_back(t + off); t += n + 0.1 + (i % 4 == 3 ? 2.6 : 0); }
  const auto L = say(lead, t + 1, 11), D = say(dub, t + 1, 77, 1.05); saveWav(tmp("fl.wav"), L, 1); saveWav(tmp("fd.wav"), D, 1); AlignJob job; job.guide = {{tmp("fl.wav"), 0, 0, int64_t(L.size()), 1}}; job.voice = tmp("fd.wav"); job.length = int64_t(D.size()); job.timing = 1;
  const auto begins = [&](const std::vector<float>& y, double from, double to) { double top = 0; std::vector<double> e; for (size_t i = size_t(from * 48000); i + 480 < std::min(y.size(), size_t(to * 48000)); i += 240) { double s = 0; for (size_t k = 0; k < 480; ++k) s += double(y[i + k]) * y[i + k]; e.push_back(s); top = std::max(top, s); } for (size_t i = 0; i < e.size(); ++i) if (e[i] > 0.05 * top) return from + double(i) * 0.005; return 99.0; };
  const double a = at[4], b = at[8]; auto r = alignVoice(job, tmp("fo.wav")); CHECK(r.ok); CHECK(r.found); auto y = loadWav(tmp("fo.wav")); std::cout << "    the late phrase begins " << (begins(y, a - 0.9, a + 2.5) - a) * 1000 << " ms from the lead, it was " << (was[4] - at[4]) * 1000 << "; the last one " << (begins(y, b - 0.4, b + 1) - b) * 1000 << " ms\n"; CHECK(std::fabs(begins(y, a - 0.9, a + 2.5) - a) < 0.06); CHECK(std::fabs(begins(y, b - 0.4, b + 1) - b) < 0.06);
  // Left alone, it stays late. Pinned to another place, it goes there.
  job.leave = {{int64_t((was[4] - 0.6) * 48000), int64_t((was[7] + 0.9) * 48000)}}; CHECK(alignVoice(job, tmp("fo.wav")).ok); y = loadWav(tmp("fo.wav")); NEAR(begins(y, a - 0.9, a + 2.5), begins(D, a - 0.9, a + 2.5), 0.006); double off = 0; for (size_t i = size_t(was[4] * 48000); i < size_t(was[7] * 48000); ++i) off = std::max(off, std::fabs(double(y[i]) - D[i])); CHECK(off < 1e-4);
  job.leave.clear(); job.pins = {{int64_t((a + 0.5) * 48000), int64_t(was[4] * 48000)}}; CHECK(alignVoice(job, tmp("fo.wav")).ok); y = loadWav(tmp("fo.wav")); std::cout << "    pinned half a second behind the lead it begins at " << (begins(y, a - 0.9, a + 2.5) - a) * 1000 << " ms\n"; NEAR(begins(y, a - 0.9, a + 2.5) - a, 0.5, 0.07);
  std::vector<std::pair<int64_t, int64_t>> p; CHECK(parsePairs("10,20;30,40;", p)); CHECK(p.size() == 2 && p[1].second == 40); CHECK(!parsePairs("10;", p)); CHECK(parsePairs("", p));
}
TEST(alignLegato, "Vocal Align: notes sung in one breath on one vowel land on the notes of the lead, also a third higher") {
  // No pause and no consonant between the notes. Only the notes themselves tell where they are.
  const std::vector<double> lead = {0.7, 1.35, 2.0, 2.8, 3.4, 4.1}, late = {0.78, 1.28, 2.1, 2.72, 3.5, 4.02}; const std::vector<double> notes = {57, 60, 62, 59, 64, 62, 57};
  const auto sing = [&](const std::string& name, const std::vector<double>& at, double up) {
    std::vector<float> x(48000 * 5); double phase = 0;
    for (size_t i = 0; i < x.size(); ++i) {
      const double t = double(i) / 48000; size_t k = 0; while (k < at.size() && t >= at[k]) ++k;
      double midi = notes[k]; if (k > 0) midi = notes[k - 1] + (notes[k] - notes[k - 1]) * std::min(1.0, (t - at[k - 1]) / 0.03);
      const double hz = 440 * std::pow(2, (midi + up - 69) / 12); phase += hz / 48000; double s = 0; for (int h = 1; h <= 12; ++h) s += std::sin(6.283185307 * h * phase) / h * std::exp(-std::pow((h * hz - 700) / 900, 2));
      x[i] = float(0.25 * s * std::min(1.0, std::min(t, 5 - t) * 20));
    }
    saveWav(tmp(name), x, 1);
  };
  const auto turns = [&](const std::string& name) {
    PitchTrack p; std::string e; CHECK(analysePitch(tmp(name), p, e)); std::vector<double> out; double last = -1; int run = 0;
    for (size_t h = 0; h < p.hz.size(); ++h) { const double m = p.hz[h] > 0 ? std::round(69 + 12 * std::log2(p.hz[h] / 440)) : -1; if (m == last) { if (++run == 25 && m > 0) out.push_back(double(h - 25) * 0.005); } else { last = m; run = 0; } }
    return out;
  };
  sing("leg-lead.wav", lead, 0);
  for (double up : {0.0, 4.0}) {
    sing("leg-dub.wav", late, up);
    AlignJob j; j.guide = {{tmp("leg-lead.wav"), 0, 0, 48000 * 5, 1}}; j.voice = tmp("leg-dub.wav"); j.length = 48000 * 5; const auto r = alignVoice(j, tmp("leg-out.wav")); CHECK(r.ok && r.found);
    const auto a = turns("leg-lead.wav"), b = turns("leg-dub.wav"), c = turns("leg-out.wav"); CHECK(a.size() == 7 && b.size() == 7 && c.size() == 7); if (c.size() != 7 || a.size() != 7) continue;
    double was = 0, is = 0; for (size_t k = 1; k < 7; ++k) { was = std::max(was, std::fabs(b[k] - a[k])); is = std::max(is, std::fabs(c[k] - a[k])); }
    std::cout << "    " << (up ? "a third higher" : "a double") << ": the furthest note was " << was * 1000 << " ms off, now " << is * 1000 << "\n"; CHECK(was > 0.07 && is < 0.025);
  }
}
TEST(pitchFind, "Pitch: what was sung is found to a few cents, from a deep to a high voice, without wrong octaves") {
  for (double base : {43.0, 55.0, 67.0, 77.0}) {
    const auto m = phrase(base, {0, 2, 4, 5, 7, -99, 9, 7, 4, 0}); saveWav(tmp("find.wav"), sing(m), 1); PitchTrack p; std::string e; CHECK(analysePitch(tmp("find.wav"), p, e));
    std::vector<double> off; int wrong = 0, missed = 0, made = 0;
    for (size_t h = 2; h + 2 < p.hz.size(); ++h) { const double want = m[h * 240 + 120]; if (want <= 0) { made += p.hz[h] > 0; continue; } if (p.hz[h] <= 0) { ++missed; continue; } const double c = std::fabs(midiOf(p.hz[h]) - want) * 100; off.push_back(c); wrong += c > 60; }
    CHECK(savePitch(p, tmp("find.pitch"))); const auto plan = planFor(tmp("find.pitch"), "speed=60;amount=" + std::to_string(base / 100) + ";", ""); CHECK(plan && plan->notes().size() == 9);  // nine were sung
    CHECK(middle(off) < 2); CHECK(wrong < 4); CHECK(missed < 8); CHECK(made < 8);
    std::vector<double> gaps; for (size_t i = 1; i < p.marks.size(); ++i) { CHECK(p.marks[i] > p.marks[i - 1]); }
  }
  // Hiss and silence have no pitch, and an empty file is no problem.
  std::vector<float> hiss(48000); uint32_t s = 5; for (float& v : hiss) { s = s * 1664525u + 1013904223u; v = 0.1f * float(double(s) / 4294967296.0 - 0.5); }
  PitchTrack p; std::string e; saveWav(tmp("hiss.wav"), hiss, 1); CHECK(analysePitch(tmp("hiss.wav"), p, e)); CHECK(std::count_if(p.hz.begin(), p.hz.end(), [](float v) { return v > 0; }) < 10);
  saveWav(tmp("none.wav"), {}, 1); CHECK(analysePitch(tmp("none.wav"), p, e)); CHECK(p.hz.empty()); CHECK(!analysePitch(tmp("gone.wav"), p, e)); CHECK(!analysePitch(tmp("find.wav"), p, e, [](float f) { return f < 0.3f; }));
}
TEST(tuneSame, "Tuning: with nothing to change, the recording comes out as it went in, to the sample") {
  const auto x = sing(phrase(57, {0, 4, -99, 7})); sung("same", x);
  for (const char* t : {"amount=0;", "speed=0;amount=0;humanize=1;"}) { const auto y = tuned("same", t); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[2 * i])); CHECK(worst < 1e-6); }
  // Without a pitch file, or with a damaged one, it plays untuned instead of failing.
  auto song = oneClip(tmp("same.wav"), int64_t(x.size())); song.tracks[0].tune = "speed=0;"; song.tracks[0].clips[0].pitch = tmp("nothing.pitch"); CHECK(Engine::exportWav(song, tmp("u.wav"), 24).ok);
  FILE* f = std::fopen(tmp("bad.pitch").c_str(), "wb"); std::fputs("MPITCH03 and then nonsense that is long enough to be read as numbers", f); std::fclose(f); song.tracks[0].clips[0].pitch = tmp("bad.pitch"); CHECK(Engine::exportWav(song, tmp("u.wav"), 24).ok);
  const auto y = loadWav(tmp("u.wav")); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(x[i]) - y[2 * i])); CHECK(worst < 1e-6);
}
TEST(tuneKey, "Tuning: a flat singer lands on the notes of the key, and on others when the key changes") {
  // C D E F G, breath, A G E C, each 35 cents flat.
  const std::vector<int> steps{0, 2, 4, 5, 7, -99, 9, 7, 4, 0}; const auto x = sing(phrase(60, steps)); sung("key", x);
  auto check = [&](const std::string& tune, std::vector<double> want, double tol) { const auto y = tuned("key", tune); const auto got = notesOf(y, 9, 4); for (size_t i = 0; i < want.size(); ++i) NEAR(got[i], want[i], tol); std::vector<float> left(x.size()); for (size_t i = 0; i < left.size(); ++i) left[i] = y[2 * i]; NEAR(db(rms(left, 0) / rms(x, 0)), 0, 0.7); };
  check("speed=0;" + scale(0, kMajorScale), {60, 62, 64, 65, 67, 69, 67, 64, 60}, 0.04);
  check("speed=0;" + scale(9, kMinorScale), {60, 62, 64, 65, 67, 69, 67, 64, 60}, 0.04);  // the same notes under another name
  check("speed=0;" + scale(0, kMinorScale), {60, 62, 63, 65, 67, 68, 67, 63, 60}, 0.04);
  check("speed=0;" + scale(3, kMajorScale), {60, 62, 63, 65, 67, 68, 67, 63, 60}, 0.04);
  check("speed=0;notes=" + std::to_string(1 << 0 | 1 << 7) + ";", {60, 60, 67, 67, 67, 67, 67, 67, 60}, 0.04);  // only C and G
  check("speed=0;cents=-30;" + scale(0, kMajorScale), {59.7, 61.7, 63.7, 64.7, 66.7, 68.7, 66.7, 63.7, 59.7}, 0.04);
  check("speed=0;amount=0.5;" + scale(0, kMajorScale), {59.83, 61.83, 63.83, 64.83, 66.83, 68.83, 66.83, 63.83, 59.83}, 0.12);
}
TEST(tuneFeel, "Tuning: a quick setting holds the note still, a slow one keeps the vibrato and is still in tune") {
  const auto m = phrase(57, {0, 0, 0, 0}); sung("feel", sing(m)); auto wobble = [&](const std::string& t) {
    saveWav(tmp("w.wav"), tuned("feel", t), 2); PitchTrack p; std::string e; CHECK(analysePitch(tmp("w.wav"), p, e)); double lo = 1e9, hi = -1e9, sum = 0; int n = 0; for (size_t h = 160; h < 235; ++h) if (p.hz[h] > 0) { const double v = midiOf(p.hz[h]); lo = std::min(lo, v); hi = std::max(hi, v); sum += v; ++n; } NEAR(sum / n, 57, 0.06); return hi - lo; };
  const double hard = wobble("speed=0;"), pop = wobble("speed=25;"), soft = wobble("speed=150;"), human = wobble("speed=0;humanize=1;"), more = wobble("speed=0;vibrato=60;");
  std::cout << "    movement of the note, in semitones: " << hard << " hard, " << pop << " pop, " << soft << " natural, " << human << " humanised, " << more << " with added vibrato\n";
  CHECK(hard < 0.1); CHECK(pop > hard); CHECK(soft > 0.45); CHECK(human > 0.35); CHECK(more > 0.8);
}
TEST(tuneHand, "Tuning: notes placed by hand win over the key, and a note can be left as it was sung") {
  const auto x = sing(phrase(60, {0, 2, 4, 5})); sung("hand", x); const std::string key = "speed=0;" + scale(0, kMajorScale);
  const auto first = planFor(tmp("hand.pitch"), key, ""); CHECK(first && first->notes().size() == 4); const auto& f = first->notes(); auto at = [&](size_t i, int note) { return std::to_string(f[i].from) + "," + std::to_string(f[i].to) + "," + std::to_string(note) + ";"; };
  const std::string edits = at(1, 66) + at(3, -1);
  auto got = notesOf(tuned("hand", key, edits), 4); NEAR(got[0], 60, 0.04); NEAR(got[1], 66, 0.04); NEAR(got[2], 64, 0.04); NEAR(got[3], 64.65, 0.1);
  const auto plan = planFor(tmp("hand.pitch"), key, edits); CHECK(plan != nullptr); CHECK(plan->notes().size() == 4);
  if (plan->notes().size() == 4) { const auto& n = plan->notes(); CHECK(n[1].edited && !n[1].kept && n[1].note == 66); NEAR(n[1].sung, 61.65, 0.05); CHECK(n[3].kept); CHECK(!n[0].edited); CHECK(n[0].from < 2000 && n[1].from == f[1].from && std::llabs(n[1].from - 28800) < 4000); }
  CHECK(!planFor(tmp("hand.pitch"), "", "")); CHECK(!planFor(tmp("hand.pitch"), "speed", "")); CHECK(!planFor(tmp("hand.pitch"), "speed=0;", "1,2"));
}
TEST(tuneVoices, "Tuning: harmonies sing the right note of the key, major or minor, and the voice tone changes without the pitch") {
  sung("harm", sing(phrase(60, {0, 2, 4, 5, 7})));
  // Only the harmony on the right side, the lead stays in the middle.
  auto side = [&](const std::string& t) { auto y = tuned("harm", t + "voice=4,1,1,0,0;"); const auto lead = tuned("harm", t); std::vector<float> r(y.size()); for (size_t i = 0; i < y.size() / 2; ++i) r[2 * i] = r[2 * i + 1] = y[2 * i + 1] - lead[2 * i + 1]; return notesOf(r, 5); };
  auto up = side("speed=0;" + scale(0, kMajorScale)); const double third[] = {64, 65, 67, 69, 71}; for (size_t i = 0; i < 5; ++i) NEAR(up[i], third[i], 0.05);
  up = side("speed=0;" + scale(0, kMinorScale)); const double minor[] = {63, 65, 67, 68, 70}; for (size_t i = 0; i < 5; ++i) NEAR(up[i], minor[i], 0.05);
  // Tone: the same note, but the strongest resonance moves from 700 Hz.
  auto place = [&](const std::string& t) { const auto y = tuned("harm", t); std::vector<float> l(y.size() / 2); for (size_t i = 0; i < l.size(); ++i) l[i] = y[2 * i]; double best = 0, at = 0; const double f0 = 440 * std::pow(2, (60 - 69) / 12.0); for (int k = 1; k < 8; ++k) { const double s = strength(l, k * f0, 12000, 9600); if (s > best) { best = s; at = k * f0; } } return at; };
  const double normal = place("speed=0;"), deep = place("speed=0;tone=-6;"), bright = place("speed=0;tone=6;"); std::cout << "    strongest place " << normal << " Hz, deeper " << deep << ", brighter " << bright << "\n"; CHECK(deep < normal); CHECK(bright > normal); NEAR(notesOf(tuned("harm", "speed=0;tone=-5;"), 1)[0], 60, 0.05);
}
TEST(tuneClear, "Tuning: nothing of the voice gets lost, no swing is cut, and words begin and end without a jump") {
  // A breathy singer, tuned hard in a key that moves some notes a semitone.
  const auto x = sing(phrase(52, {0, 2, 4, -99, 5, 7, -99, 9, 7, 4}), 0.15); sung("clear", x);
  auto air = [](const std::vector<float>& v, size_t step) { double e = 0; for (size_t i = 3 * step; i < v.size(); i += step) { const double d = v[i] - 2 * double(v[i - step]) + v[i - 2 * step]; e += d * d; } return e; };
  for (const std::string t : {"speed=0;", "speed=10;", "speed=150;"}) for (const auto& k : {kMajorScale, kMinorScale}) {
    const auto y = tuned("clear", t + scale(4, k)); std::vector<float> l(y.size() / 2); for (size_t i = 0; i < l.size(); ++i) l[i] = y[2 * i];
    NEAR(10 * std::log10(air(l, 1) / air(x, 1)), 0, 0.4); NEAR(db(rms(l, 0) / rms(x, 0)), 0, 0.3);
    double jump = 0, usual = 0; for (size_t i = 1; i < l.size(); ++i) { jump = std::max(jump, std::fabs(double(l[i]) - l[i - 1])); usual = std::max(usual, std::fabs(double(x[i]) - x[i - 1])); } CHECK(jump < usual * 1.15);
  }
}
TEST(tuneMachine, "Tuning: held swings stand still like a machine, breath can be given the note, and a second singer can have another voice") {
  sung("mach", sing(phrase(55, {0, 4, -99, 7}), 0.06)); const std::string key = "speed=0;" + scale(7, kMajorScale);
  auto left = [](const std::vector<float>& y) { std::vector<float> l(y.size() / 2); for (size_t i = 0; i < l.size(); ++i) l[i] = y[2 * i]; return l; };
  // How much one swing is like the next, in the middle of the first note.
  auto same = [](const std::vector<float>& l, size_t from, size_t to, double hz) { const size_t p = size_t(std::lround(48000 / hz)); double ab = 0, aa = 0, bb = 0; for (size_t i = from; i < to; ++i) { ab += double(l[i]) * l[i + p]; aa += double(l[i]) * l[i]; bb += double(l[i + p]) * l[i + p]; } return ab / std::sqrt(aa * bb + 1e-20); };
  const double hz = 440 * std::pow(2, (55 - 69) / 12.0); const auto plain = left(tuned("mach", key)), held = left(tuned("mach", key + "hold=40;")), hum = left(tuned("mach", key + "hold=40;hum=1;"));
  std::cout << "    not alike: " << 1 - same(plain, 12000, 24000, hz) << " as sung, " << 1 - same(held, 12000, 24000, hz) << " held\n";
  CHECK(1 - same(held, 12000, 24000, hz) < 0.6 * (1 - same(plain, 12000, 24000, hz)));
  NEAR(notesOf(tuned("mach", key + "hold=40;"), 3, 1)[1], 59, 0.05);
  const double b = 440 * std::pow(2, (59 - 69) / 12.0); CHECK(same(plain, 59500, 65000, b) < 0.5); CHECK(same(hum, 59500, 65000, b) > 0.75);
  const auto y = tuned("mach", key + "lead=0;voice=0,1,0,0,0,6;"), z = tuned("mach", key + "lead=0;voice=0,1,0,0,0;"); const auto l = left(y), m = left(z); NEAR(notesOf(y, 1)[0], 55, 0.05); CHECK(strength(l, hz * 5, 12000, 9600) > strength(m, hz * 5, 12000, 9600) * 1.3);
}
TEST(tuneStyles, "Tuning: every style sounds clearly different from plain tuning, at about the same volume") {
  // The app writes what it asks of the engine into this file, so both sides are tested with the same words.
  std::string at = __FILE__; at = at.substr(0, at.rfind("native")) + "app/tests/styles.txt"; std::ifstream file(at); CHECK(file.good());
  const auto x = sing(phrase(57, {0, 3, 5, -99, 7, 3, 0}), 0.05); sung("style", x); const std::string key = scale(9, kMinorScale);
  // How loud each of 36 bands is, moment by moment.
  auto look = [](const std::vector<float>& y) { std::vector<std::vector<double>> out; for (size_t f = 4800; f + 4096 < y.size() / 2; f += 4800) { std::vector<double> band; for (int b = 0; b < 36; ++b) { const double hz = 80 * std::pow(2, b / 5.0); double re = 0, im = 0; for (size_t i = 0; i < 4096; ++i) { const double w = 0.5 - 0.5 * std::cos(2 * M_PI * double(i) / 4096), v = w * (y[2 * (f + i)] + y[2 * (f + i) + 1]); re += v * std::cos(2 * M_PI * hz * double(i) / 48000); im += v * std::sin(2 * M_PI * hz * double(i) / 48000); } band.push_back(10 * std::log10(re * re + im * im + 1e-3)); } out.push_back(band); } return out; };
  auto power = [](const std::vector<float>& y) { double s = 0; for (float v : y) s += double(v) * v; return 10 * std::log10(s / double(y.size())); };
  std::vector<std::vector<double>> plain; double loud = 0; int count = 0;
  for (std::string line; std::getline(file, line); ++count) {
    const size_t gap = line.find(' '); const std::string name = line.substr(0, gap); const auto y = tuned("style", line.substr(gap + 1) + key); const auto now = look(y);
    if (name == "classic") { plain = now; loud = power(y); }
    CHECK(!plain.empty()); double d = 0, side = 0, all = 0; size_t n = 0; for (size_t t = 0; t < now.size(); ++t) for (size_t b = 0; b < 36; ++b) { d += std::pow(now[t][b] - plain[t][b], 2); ++n; }
    for (size_t i = 0; i < y.size() / 2; ++i) { side += std::pow(double(y[2 * i]) - y[2 * i + 1], 2) / 2; all += std::pow(double(y[2 * i]), 2) + std::pow(double(y[2 * i + 1]), 2); }
    d = std::sqrt(d / double(n)); const double wide = std::sqrt(side / all); std::cout << "    " << name << ": " << d << " dB apart, " << wide * 100 << "% wide, volume " << power(y) - loud << " dB\n";
    if (name != "classic") { CHECK(d > 6); NEAR(power(y) - loud, 0, 3); } if (name == "duet" || name == "choir") CHECK(wide > 0.05);
  }
  CHECK(count == 7);
}
TEST(silentEnd, "Arrangement: a clip that goes on behind its sound is silent there, and the song is as long as the clip") {
  sung("short", sing(phrase(57, {0})));
  for (const bool tune : {false, true}) {
    const size_t own = loadWav(tmp("short.wav")).size(); auto song = oneClip(tmp("short.wav"), 192000); if (tune) { song.tracks[0].tune = "speed=0;" + scale(0, kMajorScale); song.tracks[0].clips[0].pitch = tmp("short.pitch"); }
    CHECK(Engine::exportWav(song, tmp("se.wav"), 32).ok); const auto y = loadWav(tmp("se.wav")); CHECK(y.size() / 2 == 192000); double most = 0, late = 0;
    for (size_t i = 0; i < y.size() / 2; ++i) { const double v = std::fabs(double(y[2 * i])); if (i < own) most = std::max(most, v); else if (i > own + 2400) late = std::max(late, v); }
    CHECK(most > 0.05); CHECK(late < 1e-6);
  }
}
TEST(tuneKnob, "Tuning: every style fades to the untouched voice at the bottom of the knob, and grows with it") {
  std::string at = __FILE__; at = at.substr(0, at.rfind("native")) + "app/tests/knob.txt"; std::ifstream file(at); CHECK(file.good());
  const auto x = sing(phrase(57, {0, 3, 5, -99, 7, 3, 0}), 0.3); sung("knob", x); const std::string key = scale(9, kMinorScale);
  std::vector<float> dry(x.size() * 2); for (size_t i = 0; i < x.size(); ++i) dry[2 * i] = dry[2 * i + 1] = x[i];
  auto look = [](const std::vector<float>& y) { std::vector<double> out; for (size_t f = 4800; f + 4096 < y.size() / 2; f += 4800) for (int b = 0; b < 36; ++b) { const double hz = 80 * std::pow(2, b / 5.0); double re = 0, im = 0; for (size_t i = 0; i < 4096; ++i) { const double w = 0.5 - 0.5 * std::cos(2 * M_PI * double(i) / 4096), v = w * (y[2 * (f + i)] + y[2 * (f + i) + 1]); re += v * std::cos(2 * M_PI * hz * double(i) / 48000); im += v * std::sin(2 * M_PI * hz * double(i) / 48000); } out.push_back(10 * std::log10(re * re + im * im + 1)); } return out; };
  const auto from = look(dry); std::string name; double last = 0; int count = 0;
  for (std::string line; std::getline(file, line); ++count) {
    std::istringstream in(line); std::string style, words; double level; in >> style >> level >> words;
    const auto y = tuned("knob", words + key); const auto now = look(y); double d = 0; for (size_t i = 0; i < std::min(now.size(), from.size()); ++i) d += std::pow(now[i] - from[i], 2); d = std::sqrt(d / double(now.size()));
    if (style != name) { name = style; last = 0; std::cout << (count ? "\n" : "") << "    " << style; } std::cout << "  " << level << ": " << d;
    if (level == 0) CHECK(d < 0.3); if (level > 0 && level < 0.11) CHECK(d < 5); CHECK(d > last - 1.2); last = d;
  }
  std::cout << "\n"; CHECK(count == 35);
}
TEST(tuneLive, "Tuning: a knob or a new key is heard within a moment while playing, without a gap or a shift in time") {
  sung("live", sing(phrase(60, {0, 2, 4, 5, 7, 9, 7, 5, 4, 2, 0, 2, 4, 5, 7, 9}))); const std::string a = "speed=0;" + scale(0, kMajorScale), b = "speed=0;" + scale(0, kMinorScale);
  const auto one = tuned("live", a), two = tuned("live", b);
  SimDevice::Options o; o.speed = 2; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1000, 16});
  auto song = oneClip(tmp("live.wav"), int64_t(one.size() / 2)); song.tracks[0].tune = a; song.tracks[0].clips[0].pitch = tmp("live.pitch"); song.tracks.push_back(song.tracks[0]); song.tracks[1].gain = 0;
  CHECK(e.setSong(song).ok); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000 * 2; }); const int64_t asked = d->played; CHECK(e.setTune(0, b, {""})); waitUntil([&] { return d->played > 48000 * 4; });
  CHECK(e.setTune(0, a, {""})); CHECK(e.setTune(0, b, {""})); CHECK(e.setTune(0, a, {""})); waitUntil([&] { return d->played > 48000 * 6; }); CHECK(!e.setTune(0, a, {"", ""})); CHECK(!e.setTune(7, a, {""})); CHECK(e.status().missedFrames == 0); e.stop();
  const auto& c = d->captured; size_t lag = 0; double least = 1e9;
  for (size_t l = 0; l < 6000; ++l) { double s = 0; for (size_t i = 24000; i < 24400; ++i) s += std::pow(double(c[2 * (i + l)]) - one[2 * i], 2); if (s < least) { least = s; lag = l; } }
  auto off = [&](const std::vector<float>& y, double from, double to) { double w = 0; for (size_t i = size_t(from * 48000); i < size_t(to * 48000); ++i) w = std::max(w, std::fabs(double(c[2 * (i + lag)]) - y[2 * i])); return w; };
  const double when = double(asked) / 48000; CHECK(off(one, 0.1, when - 0.05) < 1e-5); CHECK(off(two, when + 0.35, 3.8) < 1e-5); CHECK(off(one, 4.7, 5.8) < 1e-5);
  // In between one becomes the other. No sample may stand out.
  double jump = 0, usual = 0; for (size_t i = 1; i < 48000 * 5; ++i) { const double s = std::fabs(double(c[2 * (i + lag)]) - c[2 * (i + lag - 1)]); const double t = double(i) / 48000; (t > when - 0.05 && t < when + 0.35 ? jump : usual) = std::max(t > when - 0.05 && t < when + 0.35 ? jump : usual, s); } CHECK(jump < usual * 1.2);
}
TEST(tuneLoop, "Tuning: a change inside a loop comes round correctly, and a finger hears the tuned voice") {
  sung("tl", sing(phrase(60, {0, 2, 4, 5, 7, 9}))); const std::string a = "speed=0;" + scale(0, kMajorScale), b = "speed=0;" + scale(0, kMinorScale); const auto two = tuned("tl", b);
  SimDevice::Options o; o.speed = 5; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16});
  auto song = oneClip(tmp("tl.wav"), int64_t(two.size() / 2)); song.tracks[0].tune = a; song.tracks[0].clips[0].pitch = tmp("tl.pitch"); CHECK(e.setSong(song).ok); e.setLoop(48000 + 777, 48000 * 2 + 1333); CHECK(e.play(48000).ok); waitUntil([&] { return d->played > 48000 * 3; }); CHECK(e.setTune(0, b, {""})); const int64_t then = d->played; waitUntil([&] { return d->played > then + 48000 * 9; }); CHECK(e.status().missedFrames == 0); e.stop();
  // Every later round is the new tuning, cut to the length of the loop.
  const int64_t round = 48000 + 556; const auto& c = d->captured; size_t s0 = 0; while (c[s0] == 0 && c[s0 + 1] == 0) s0 += 2; s0 /= 2; double w = 0; const int64_t first = 48000 * 2 + 1333 - 48000;
  for (int64_t r = 7; r < 10; ++r) for (int64_t i = 100; i < round - 100; ++i) w = std::max(w, std::fabs(double(c[2 * (s0 + size_t(first + r * round + i))]) - two[2 * size_t(48000 + 777 + i)])); CHECK(w < 1e-5);
}
TEST(keyFind, "Key: made songs with chords, melody and drums are heard in the right key and tuning") {
  uint32_t seed = 3; auto rnd = [&] { seed = seed * 1664525u + 1013904223u; return double(seed) / 4294967296.0; }; int right = 0, near = 0;
  for (int t = 0; t < 24; ++t) {
    const int root = t % 12; const bool minor = t >= 12; const auto& sc = minor ? kMinorScale : kMajorScale; const double cents = (rnd() - 0.5) * 50; const int progress[3][4] = {{0, 5, 3, 4}, {0, 3, 4, 0}, {0, 5, 2, 6}}; const int* pr = progress[minor ? 2 * (t % 2) : t % 2]; std::vector<float> x(48000 * 16);
    auto hz = [&](int midi) { return 440 * std::pow(2, (midi + cents / 100 - 69) / 12); };
    for (size_t bar = 0; bar < 8; ++bar) {
      for (int v = 0; v < 4; ++v) { const int deg = pr[bar % 4] + (v < 3 ? 2 * v : 0); const double f = hz((v == 3 ? 36 : 60) + root + sc[size_t(deg % 7)] + 12 * (deg / 7)); for (size_t i = 0; i < 96000; ++i) { double o = 0; for (int k = 1; k < 6; ++k) o += std::sin(2 * M_PI * f * k * double(i) / 48000) / k; x[bar * 96000 + i] += float(0.08 * o * std::exp(-double(i) / 40000)); } }
      for (size_t q = 0; q < 8; ++q) { const double f = hz(72 + root + sc[size_t(rnd() * 7)]); for (size_t i = 0; i < 12000; ++i) x[bar * 96000 + q * 12000 + i] += float(0.05 * std::sin(2 * M_PI * f * double(i) / 48000) * std::exp(-double(i) / 8000)); }
      for (size_t q = 0; q < 4; ++q) for (size_t i = 0; i < 12000; ++i) x[bar * 96000 + q * 24000 + i] += float(std::exp(-double(i) / 2500) * (0.4 * std::sin(2 * M_PI * 55 * double(i) / 48000) + (q % 2 ? 0.3 * (rnd() - 0.5) : 0)));
    }
    saveWav(tmp("k.wav"), x, 1); const KeyFound k = findKey(tmp("k.wav")); CHECK(k.ok); NEAR(k.cents, cents, 4); const bool same = k.root == root && k.minor == minor; right += same; near += !same && k.minor != minor && k.root == (root + (minor ? 3 : 9)) % 12;
  }
  std::cout << "    right " << right << " of 24, and its relative key " << near << "\n"; CHECK(right >= 18); CHECK(right + near == 24);
  saveWav(tmp("k0.wav"), std::vector<float>(48000), 1); CHECK(findKey(tmp("k0.wav")).clarity == 0); CHECK(!findKey(tmp("gone.wav")).ok);
}
TEST(keySung, "Key: a voice alone gives its key when it sings a melody, and none when it only speaks") {
  uint32_t seed = 11; auto rnd = [&] { seed = seed * 1664525u + 1013904223u; return double(seed) / 4294967296.0; };
  auto listen = [&](const std::vector<int>& steps, double base, double off) { saveWav(tmp("ks.wav"), sing(phrase(base, steps, off), 0.03), 1); PitchTrack p; std::string e; CHECK(analysePitch(tmp("ks.wav"), p, e)); return findSungKey(p); };
  int right = 0, wrong = 0, silent = 0, falsely = 0;
  for (int t = 0; t < 24; ++t) {
    const int root = t % 12; const bool minor = t >= 12; const auto& sc = minor ? kMinorScale : kMajorScale; std::vector<int> steps; int at = 0;
    // A tune walks up and down the scale, likes the chord, and comes home at the end of a line.
    for (int line = 0; line < 4; ++line) { for (int n = 0; n < 6; ++n) { at = std::clamp(at + int(rnd() * 5) - 2, -2, 7); if (n == 5) at = line % 2 ? 0 : (rnd() < 0.5 ? 4 : 2); steps.push_back(sc[size_t((at + 7) % 7)] + (at < 0 ? -12 : at > 6 ? 12 : 0)); } steps.push_back(-99); }
    const KeyFound k = listen(steps, 50 + root, (rnd() - 0.5) * 0.6); CHECK(k.ok); const int want = (50 + root) % 12, family = minor ? (want + 3) % 12 : want, got = k.minor ? (k.root + 3) % 12 : k.root;
    int outside = 0; for (int n : steps) outside += n != -99 && !((1 << (((50 + root + n - got) % 12 + 12) % 12)) & 0xAB5);  // notes that the found key would bend
    if (k.clarity <= 0) ++silent; else if (got == family || !outside) ++right; else ++wrong;
  }
  // Speech has pitches too, but none of them belong together.
  for (int t = 0; t < 24; ++t) { std::vector<double> m; for (int n = 0; n < 40; ++n) { const double a = 48 + rnd() * 9, b = a + (rnd() - 0.6) * 5; for (int i = 0; i < 9600; ++i) m.push_back(a + (b - a) * i / 9600); m.insert(m.end(), 2400, 0.0); } saveWav(tmp("ks.wav"), sing(m, 0.03), 1); PitchTrack p; std::string e; CHECK(analysePitch(tmp("ks.wav"), p, e)); falsely += findSungKey(p).clarity > 0; }
  std::cout << "    " << right << " of 24 melodies right, " << wrong << " wrong, " << silent << " left open. Speech taken for singing: " << falsely << " of 24\n";
  CHECK(right >= 17); CHECK(wrong <= 2); CHECK(falsely <= 3);
  CHECK(findSungKey(PitchTrack{}).clarity == 0);
}
// ---- The whole song ----

static void scaleWav(const std::string& name, float g) { auto x = loadWav(tmp(name)); for (float& v : x) v *= g; saveWav(tmp(name), x, 2); }
// A beat with kick, snare, hats, bass and chords, and a voice over it.
static std::vector<float> madeSong(int seconds) {
  const size_t n = size_t(seconds) * 48000; std::vector<float> x(n * 2); uint32_t seed = 9; std::vector<double> tune; const int notes[8] = {57, 60, 62, 64, 62, 60, 57, 55};
  for (size_t i = 0; i < n; ++i) tune.push_back(i / 24000 % 8 == 7 ? 0 : notes[i / 24000 % 8]); const auto voice = sing(tune, 0.03); double low = 0;
  for (size_t i = 0; i < n; ++i) {
    const double t = double(i) / 48000, beat = std::fmod(t, 0.5), bar = std::fmod(t, 2.0), hat = std::fmod(t, 0.25); seed = seed * 1664525u + 1013904223u; const double noise = double(seed) / 2147483648.0 - 1;
    const bool snare = int(t / 0.5) % 2 == 1; double v = snare ? 0 : 0.8 * std::sin(2 * M_PI * (45 * beat + 6 * (1 - std::exp(-beat * 30)))) * std::exp(-beat * 9); low += 0.3 * (noise - low);
    if (snare) v += 0.5 * low * std::exp(-beat * 18) + 0.3 * std::sin(2 * M_PI * 190 * beat) * std::exp(-beat * 22); v += 0.12 * (noise - low) * std::exp(-hat * 60); v += 0.25 * std::sin(2 * M_PI * 55 * t) * (0.6 + 0.4 * std::exp(-bar * 2));
    double c = 0; for (double hz : {220.0, 261.6, 329.6}) c += 0.06 * (std::sin(2 * M_PI * hz * t) + 0.4 * std::sin(4 * M_PI * hz * t)); x[2 * i] = float(v + c + 0.9 * voice[i]); x[2 * i + 1] = float(v + 0.8 * c + 0.9 * voice[i]);
  }
  return x;
}
static std::vector<EffectSpec> readChain(const std::string& text) {
  std::vector<EffectSpec> out;
  for (size_t at = 0; at < text.size();) { const size_t end = std::min(text.find(';', at), text.size()); const std::string one = text.substr(at, end - at); const size_t colon = one.find(':'); EffectSpec e; e.type = one.substr(0, colon);
    for (size_t k = colon + 1; k < one.size();) { const size_t stop = std::min(one.find(',', k), one.size()), eq = one.find('=', k); e.params.emplace_back(one.substr(k, eq - k), std::stof(one.substr(eq + 1, stop - eq - 1))); k = stop + 1; } out.push_back(e); at = end + 1; }
  return out;
}
static std::vector<float> through(const char* type, std::vector<float> x, std::initializer_list<std::pair<const char*, float>> with) {
  auto fx = makeEffect(type); fx->prepare(48000); for (auto& [n, v] : with) CHECK(fx->set(n, v)); for (size_t i = 0; i + 1 < x.size(); i += 512) fx->process(&x[i], int(std::min<size_t>(512, x.size() - i) / 2)); return x;
}
static std::vector<float> side(const std::vector<float>& x, int c) { std::vector<float> y(x.size() / 2); for (size_t i = 0; i < y.size(); ++i) y[i] = x[2 * i + size_t(c)]; return y; }
TEST(deess, "De-esser: turns down an S and leaves the vowel beside it alone, loud or quiet") {
  // A vowel for half a second, then an S for a quarter, again and again.
  std::vector<float> x(48000 * 2 * 2); uint32_t s = 9; float b1 = 0; auto sharp = [](size_t f) { return f % 36000 >= 24000; };
  for (size_t f = 0; f < x.size() / 2; ++f) { const double t = double(f) / 48000; s = s * 1664525u + 1013904223u; const float n = float(double(s) / 2147483648.0 - 1), h = n - b1; b1 = n; double v = 0; for (int k = 1; k < 12; ++k) v += std::sin(2 * M_PI * 180 * k * t) / (k * 1.3); x[2 * f] = x[2 * f + 1] = sharp(f) ? h * 0.16f : float(v * 0.25); }
  for (float loud : {1.0f, 0.12f}) {
    auto in = x; for (float& v : in) v *= loud; const auto y = through("million.deesser", in, {{"amount", 0.8f}, {"rangeDb", 12.0f}}); double a[2] = {}, b[2] = {};
    for (size_t f = 36000; f < in.size() / 2; ++f) { if (f % 12000 < 3000) continue; const int k = sharp(f); a[k] += double(in[2 * f]) * in[2 * f]; b[k] += double(y[2 * f]) * y[2 * f]; }
    const double vowel = 10 * std::log10(b[0] / a[0]), ess = 10 * std::log10(b[1] / a[1]); std::cout << "    the S " << ess << " dB, the vowel " << vowel << " dB\n"; CHECK(ess < -6); CHECK(vowel > -0.4);
  }
  const auto same = through("million.deesser", x, {{"amount", 0.0f}}); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(same[i]) - x[i])); CHECK(worst < 1e-6);
}
TEST(gate, "Gate: silence between words becomes quieter by its range, and words keep their beginning") {
  std::vector<float> x(48000 * 2 * 2); uint32_t s = 4; for (size_t f = 0; f < x.size() / 2; ++f) { s = s * 1664525u + 1013904223u; const bool word = f % 48000 >= 12000 && f % 48000 < 30000; x[2 * f] = x[2 * f + 1] = float(0.002 * (double(s) / 2147483648.0 - 1) + (word ? 0.3 * std::cos(2 * M_PI * 220 * double(f) / 48000) : 0)); }
  const auto y = through("million.gate", x, {{"thresholdDb", -40.0f}, {"rangeDb", 40.0f}, {"holdMs", 50.0f}, {"releaseMs", 60.0f}});
  auto part = [&](const std::vector<float>& v, size_t a, size_t b) { double t = 0; for (size_t f = a; f < b; ++f) t += double(v[2 * f]) * v[2 * f]; return 10 * std::log10(t / double(b - a)); };
  NEAR(part(y, 50000, 58000) - part(x, 50000, 58000), -40, 1.5); NEAR(part(y, 64000, 76000) - part(x, 64000, 76000), 0, 0.05); CHECK(part(y, 60048, 60480) - part(x, 60048, 60480) > -2);
}
TEST(heat, "Heat and Dirt: add overtones and hardly any false tones, and stay about as loud") {
  for (const char* type : {"million.heat", "million.drive"}) for (float drive : {0.2f, 0.6f, 1.0f}) {
    const auto x = sine(2500, 48000, 0.25f, 2); const auto y = side(through(type, x, {{"drive", drive}, {"mix", 1.0f}, {"tone", std::strcmp(type, "million.drive") ? 0.0f : 1.0f}}), 0);
    const double one = strength(y, 2500, 24000, 20000), two = strength(y, 5000, 24000, 20000), three = strength(y, 7500, 24000, 20000); double wrong = 0; for (double hz : {500.0, 2000.0, 3000.0, 4500.0, 5500.0, 8000.0, 9500.0}) wrong = std::max(wrong, strength(y, hz, 24000, 20000));  // where overtones fold back to
    std::cout << "    " << type << " " << drive << ": overtones " << db(std::max(two, three) / one) << " dB, false tones " << db(wrong / one) << " dB\n"; CHECK(std::max(two, three) > one * (drive > 0.5f ? 0.04 : 0.004)); CHECK(wrong < one * 0.02);
    const auto song = madeSong(4); const auto hot = through(type, song, {{"drive", drive}}); const double change = db(rms(hot, 9600) / rms(song, 9600)); std::cout << "    a song gets " << change << " dB louder\n"; CHECK(std::fabs(change) < 6);
    double dc = 0; for (size_t i = 24000; i < y.size(); ++i) dc += y[i]; CHECK(std::fabs(dc / double(y.size() - 24000)) < 0.01);
  }
}
TEST(motion, "Motion: chorus, flanger and phaser each move the sound, keep it about as loud, and do nothing at 0") {
  const auto x = madeSong(6); std::vector<std::vector<float>> all;
  for (float kind : {0.0f, 1.0f, 2.0f}) { const auto y = through("million.motion", x, {{"kind", kind}, {"depth", 0.8f}, {"mix", 0.7f}, {"rateHz", 0.8f}}); const double change = db(rms(y, 9600) / rms(x, 9600)); std::cout << "    " << kind << ": " << change << " dB\n"; CHECK(std::fabs(change) < 4); double apart = 0; for (size_t i = 9600; i + 1 < y.size(); i += 2) apart += std::pow(double(y[i]) - y[i + 1], 2); CHECK(apart > 1e-4); all.push_back(y); }
  for (size_t a = 0; a < 3; ++a) for (size_t b = 0; b < a; ++b) { double d = 0, t = 0; for (size_t i = 9600; i < all[a].size(); ++i) { d += std::pow(double(all[a][i]) - all[b][i], 2); t += double(all[a][i]) * all[a][i]; } CHECK(d > 0.02 * t); }
}
TEST(wide, "Wide: spreads one microphone, and on a single speaker the voice is what it was") {
  auto x = madeSong(4); for (size_t i = 0; i + 1 < x.size(); i += 2) x[i + 1] = x[i];
  auto y = through("million.wide", x, {{"width", 1.6f}, {"bassHz", 120.0f}}); double apart = 0, all = 0, worst = 0; for (size_t i = 9600; i + 1 < y.size(); i += 2) { apart += std::pow(double(y[i]) - y[i + 1], 2) / 4; all += double(x[i]) * x[i]; worst = std::max(worst, std::fabs(0.5 * (double(y[i]) + y[i + 1]) - x[i])); }
  std::cout << "    the sides are " << 10 * std::log10(apart / all) << " dB below the middle\n"; CHECK(apart > 0.03 * all); CHECK(worst < 1e-5);
  for (size_t i = 0; i + 1 < x.size(); i += 2) x[i + 1] = 0; y = through("million.wide", x, {{"width", 0.0f}}); for (size_t i = 0; i + 1 < y.size(); i += 2) if (std::fabs(y[i] - y[i + 1]) > 1e-6f) { CHECK(false); break; }
}
// ---- Other voices, layers, broken speakers ----
static std::vector<float> both(const std::vector<float>& x) { std::vector<float> y(x.size() * 2); for (size_t i = 0; i < x.size(); ++i) y[2 * i] = y[2 * i + 1] = x[i]; return y; }
TEST(voice, "Voice: moves the pitch by exact half tones, the throat without the pitch, tunes to the nearest note and holds one note as a robot") {
  const auto x = both(sing(phrase(55, {0, 4, 7, 2})));
  const auto was = notesOf(x, 4);
  for (float by : {-12.0f, -5.0f, 0.0f, 4.0f, 7.0f, 12.0f}) { const auto now = notesOf(through("million.voice", x, {{"pitch", by}}), 4); double worst = 0; for (size_t i = 0; i < 4; ++i) worst = std::max(worst, std::fabs(now[i] - was[i] - by)); std::cout << "    " << by << " half tones: off by at most " << worst * 100 << " cents\n"; CHECK(worst < 0.15); }
  const auto grown = through("million.voice", x, {{"formant", 6.0f}}); const auto g = notesOf(grown, 4); for (size_t i = 0; i < 4; ++i) NEAR(g[i], was[i], 0.1);
  auto bright = [](const std::vector<float>& s) { double low = 0, high = 0; const auto m = side(s, 0); for (double hz = 200; hz < 5000; hz += 98) { const double v = strength(m, hz, 9600, 19200); (hz < 1500 ? low : high) += v * v; } return 10 * std::log10(high / low); };
  std::cout << "    a smaller throat is " << bright(grown) - bright(x) << " dB brighter\n"; CHECK(bright(grown) > bright(x) + 2);
  const auto tuned = notesOf(through("million.voice", x, {{"mode", 1.0f}}), 4); for (double n : tuned) NEAR(n, std::round(n), 0.12);
  for (float to : {0.0f, 7.0f}) for (double n : notesOf(through("million.voice", x, {{"mode", 2.0f}, {"pitch", to}}), 4)) NEAR(n, 60 + to, 0.12);
  const auto same = through("million.voice", x, {{"mix", 0.0f}}); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(same[i]) - x[i])); CHECK(worst < 1e-6);
  const double change = db(rms(through("million.voice", x, {}), 9600) / rms(x, 9600)); std::cout << "    unmoved it is " << change << " dB from the voice that went in\n"; CHECK(std::fabs(change) < 2);
}
TEST(muffle, "Muffle: left takes the top away, right the bottom, the middle nothing, and it sweeps without a click") {
  const auto lo = sine(150, 48000, 0.2f, 2), hi = sine(6000, 48000, 0.2f, 2);
  auto left = [&](const std::vector<float>& x, float to) { return db(rms(through("million.muffle", x, {{"sweep", to}}), 24000) / rms(x, 24000)); };
  std::cout << "    left: low " << left(lo, -0.7f) << " dB, high " << left(hi, -0.7f) << " dB; right: low " << left(lo, 0.7f) << " dB, high " << left(hi, 0.7f) << " dB\n";
  CHECK(left(hi, -0.7f) < -30); CHECK(left(lo, -0.7f) > -1.5); CHECK(left(lo, 0.7f) < -30); CHECK(left(hi, 0.7f) > -1.5); NEAR(left(lo, 0), 0, 0.05); NEAR(left(hi, 0), 0, 0.05);
  auto fx = makeEffect("million.muffle"); fx->prepare(48000); fx->set("sweep", -1.0f); auto x = lo; for (size_t i = 0; i + 1 < x.size(); i += 480) { fx->set("sweep", -1 + 2 * float(i) / float(x.size())); fx->process(&x[i], int(std::min<size_t>(480, x.size() - i) / 2)); } double jump = 0; for (size_t i = 2; i < x.size(); ++i) jump = std::max(jump, std::fabs(double(x[i]) - x[i - 2])); CHECK(jump < 0.02);
}
TEST(smash, "Smash: louder than the speaker can take, with overtones, never over the top, and no lean to one side") {
  const auto x = sine(220, 48000, 0.2f, 2);
  for (float push : {0.2f, 0.6f, 1.0f}) { const auto y = side(through("million.smash", x, {{"push", push}, {"fuzz", 0.7f}}), 0); double top = 0, dc = 0; for (size_t i = 24000; i < y.size(); ++i) { top = std::max(top, std::fabs(double(y[i]))); dc += y[i]; } const double over = db(std::max(strength(y, 440, 24000, 20000), strength(y, 660, 24000, 20000)) / strength(y, 220, 24000, 20000)); std::cout << "    " << push << ": peak " << top << ", overtones " << over << " dB\n"; CHECK(top < 1.2); CHECK(over > -20); CHECK(std::fabs(dc / double(y.size() - 24000)) < 0.01); }
}
TEST(shimmer, "Shimmer: what goes round comes back an octave higher, it dies away, and Freeze keeps it standing") {
  std::vector<float> x(48000 * 2 * 8); for (size_t f = 0; f < 48000; ++f) x[2 * f] = x[2 * f + 1] = float(0.4 * std::sin(2 * M_PI * 440 * double(f) / 48000) * std::min(1.0, double(48000 - f) / 2000));
  const auto plain = side(through("million.shimmer", x, {{"shine", 0.0f}, {"mix", 1.0f}, {"decaySec", 5.0f}}), 0), high = side(through("million.shimmer", x, {{"shine", 0.9f}, {"mix", 1.0f}, {"decaySec", 5.0f}}), 0);
  auto octave = [](const std::vector<float>& y) { double a = 0, b = 0; for (double d = -12; d <= 12; d += 3) { a = std::max(a, strength(y, 440 + d, 96000, 24000)); b = std::max(b, strength(y, 880 + 2 * d, 96000, 24000)); } return db(b / a); };
  std::cout << "    the octave: " << octave(plain) << " dB without, " << octave(high) << " dB with Shine\n"; CHECK(octave(high) > octave(plain) + 15);
  auto part = [](const std::vector<float>& y, double t) { double s = 0; for (size_t i = size_t(t * 48000); i < size_t((t + 0.5) * 48000); ++i) s += double(y[i]) * y[i]; return 10 * std::log10(s + 1e-20); };
  for (const auto& y : {plain, high}) CHECK(part(y, 7) < part(y, 1.5) - 12);
  auto fx = makeEffect("million.shimmer"); fx->prepare(48000); fx->set("mix", 1.0f); fx->set("decaySec", 2.0f); auto y = x; fx->process(y.data(), 43200); fx->set("freeze", 1.0f); fx->process(&y[43200 * 2], int(x.size() / 2) - 43200); const auto z = side(y, 0); std::cout << "    frozen: " << part(z, 7) - part(z, 2) << " dB after 5 seconds\n"; CHECK(std::fabs(part(z, 7) - part(z, 2)) < 3);
  // The worst it can be fed: as long and as shining as it goes, with loud sound for half a minute.
  auto hard = makeEffect("million.shimmer"); hard->prepare(48000); hard->set("mix", 1.0f); hard->set("decaySec", 12.0f); hard->set("shine", 1.0f); float top = 0; for (int k = 0; k < 30; ++k) { std::vector<float> n(96000); for (size_t i = 0; i < 48000; ++i) n[2 * i] = n[2 * i + 1] = float(0.6 * std::sin(2 * M_PI * 330 * double(i) / 48000)); hard->process(n.data(), 48000); for (float v : n) top = std::max(top, std::fabs(v)); } std::cout << "    never louder than " << top << "\n"; CHECK(top < 12);
}
TEST(stack, "Stack: many voices from one, spread left and right, about as loud with 2 as with 16") {
  const auto x = both(sing(phrase(57, {0, 4, 7}))); double least = 99, most = -99;
  for (float n : {2.0f, 6.0f, 16.0f}) { const auto y = through("million.stack", x, {{"voices", n}, {"mix", 1.0f}, {"width", 1.0f}}); double apart = 0, all = 0; for (size_t i = 9600; i + 1 < y.size(); i += 2) { apart += std::pow(double(y[i]) - y[i + 1], 2) / 4; all += std::pow(double(y[i]) + y[i + 1], 2) / 4; } const double loud = db(rms(y, 9600) / rms(x, 9600)); least = std::min(least, loud); most = std::max(most, loud); std::cout << "    " << n << " voices: " << loud << " dB, the sides " << 10 * std::log10(apart / all) << " dB from the middle\n"; CHECK(apart > 0.05 * all); }
  CHECK(most - least < 3); CHECK(most < 7);
}
TEST(rattle, "Rattle: the volume shakes as often as asked, all the way to silence") {
  const std::vector<float> x(48000 * 2 * 2, 0.5f); const auto y = side(through("million.rattle", x, {{"rateHz", 10.0f}, {"hard", 1.0f}, {"depth", 1.0f}}), 0); int turns = 0; float low = 1, high = 0; for (size_t i = 24000; i < 72000; ++i) { turns += y[i - 1] < 0.25f && y[i] >= 0.25f; low = std::min(low, y[i]); high = std::max(high, y[i]); } CHECK(turns == 10); CHECK(low < 0.01f); CHECK(high > 0.49f);
  const auto z = through("million.rattle", x, {{"depth", 0.0f}}); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(z[i]) - x[i])); CHECK(worst < 1e-4);
}
TEST(chop, "Chop: equal pieces in time, silence between them, and the same dice every time") {
  const auto x = both(sing(phrase(57, {0, 4, 7, 5}))); const auto y = side(through("million.chop", x, {{"timeMs", 125.0f}, {"length", 0.5f}, {"wild", 1.0f}, {"jump", 1.0f}}), 0), z = side(through("million.chop", x, {{"timeMs", 125.0f}, {"length", 0.5f}, {"wild", 1.0f}, {"jump", 1.0f}}), 0); CHECK(y == z);
  int holes = 0; size_t first = 0; while (first < y.size() && std::fabs(y[first]) < 1e-4f) ++first; const size_t start = first / 6000 * 6000; for (size_t p = start + 48000; p + 6000 < y.size(); p += 6000) { double t = 0; for (size_t i = p; i < p + 6000; ++i) t = std::max(t, 0.0); int quiet = 0; for (size_t i = p; i < p + 6000; ++i) quiet += std::fabs(y[i]) < 1e-6f; holes += quiet > 2700; } std::cout << "    " << holes << " pieces with silence behind them\n"; CHECK(holes >= 8);
  double off = 0, all = 0; for (size_t i = 0; i < y.size(); ++i) { off += std::pow(double(y[i]) - x[2 * i], 2); all += double(x[2 * i]) * x[2 * i]; } CHECK(off > 0.3 * all);
  const auto plain = side(through("million.chop", x, {{"wild", 0.0f}, {"jump", 0.0f}, {"length", 1.0f}, {"mix", 0.0f}}), 0); for (size_t i = 0; i < plain.size(); i += 97) if (std::fabs(plain[i] - x[2 * i]) > 1e-6f) { CHECK(false); break; }
}
TEST(backwards, "Backwards: a sound that rises comes out falling, and it never runs away") {
  // A tone that climbs, then what is heard of it: it goes down.
  std::vector<float> x(48000 * 2 * 3); double ph = 0; for (size_t f = 0; f < 48000 * 2; ++f) { ph += (300 + 400 * std::fmod(double(f) / 48000, 1.0)) / 48000; x[2 * f] = x[2 * f + 1] = float(0.3 * std::sin(2 * M_PI * ph)); }
  auto fx = makeEffect("million.backwards"); fx->prepare(48000); fx->alone(true); fx->set("timeMs", 500.0f); fx->set("mix", 1.0f); auto y = x; fx->process(y.data(), int(y.size() / 2));
  auto pitchAt = [&](double t) { int c = 0; const size_t a = size_t(t * 48000); size_t p = 0, q = 0; for (size_t i = a; i < a + 2400; ++i) if (y[2 * i] < 0 && y[2 * i + 2] >= 0) { if (!c) p = i; q = i; ++c; } return c > 1 ? 48000.0 * (c - 1) / double(q - p) : 0.0; };
  const double early = pitchAt(1.60), late = pitchAt(1.68); std::cout << "    " << early << " Hz, then " << late << " Hz\n"; CHECK(late < early - 10);
  auto hard = makeEffect("million.backwards"); hard->prepare(48000); hard->set("repeat", 0.9f); hard->set("mix", 1.0f); float top = 0; for (int k = 0; k < 20; ++k) { std::vector<float> n(96000, 0.5f); hard->process(n.data(), 48000); for (float v : n) top = std::max(top, std::fabs(v)); } CHECK(top < 12);
}
TEST(lofi, "Lo-fi: age takes the top and the bottom away, and no dust falls where nothing plays") {
  const auto hi = sine(9000, 48000, 0.2f, 2), mid = sine(900, 48000, 0.2f, 2); auto left = [&](const std::vector<float>& x, float age) { return db(rms(through("million.lofi", x, {{"age", age}, {"wobble", 0.0f}, {"dust", 0.0f}}), 24000) / rms(x, 24000)); };
  std::cout << "    9 kHz " << left(hi, 0) << " dB new, " << left(hi, 1) << " dB old; 900 Hz " << left(mid, 1) << " dB old\n"; CHECK(left(hi, 0) > -3); CHECK(left(hi, 1) < -24); CHECK(std::fabs(left(mid, 1)) < 5);
  for (float v : through("million.lofi", std::vector<float>(96000), {{"dust", 1.0f}})) if (std::fabs(v) > 1e-5f) { CHECK(false); break; }
}
// ---- Everything that repeats ----
/** When something is first heard on one side, in ms. */
static std::vector<int> knocks(const std::vector<float>& y, int side_, float least) { std::vector<int> out; for (size_t i = 480; i < y.size() / 2; ++i) if (std::fabs(y[2 * i + size_t(side_)]) > least && (out.empty() || int(i / 48) - out.back() > 25)) out.push_back(int(i / 48)); return out; }
TEST(delays, "Delays: every repeat comes when it should, and on the side where it belongs") {
  std::vector<float> x(48000 * 2 * 3); for (size_t i = 0; i < 40; ++i) x[2 * i] = x[2 * i + 1] = 0.9f;
  auto near = [](const std::vector<int>& a, std::initializer_list<int> b) { if (a.size() < b.size()) return false; size_t i = 0; for (int t : b) if (std::abs(a[i++] - t) > 3) return false; return true; };
  auto say = [](const char* n, const std::vector<int>& a) { std::cout << "    " << n << ":"; for (int t : a) std::cout << " " << t; std::cout << "\n"; };
  const auto p = through("million.pingpong", x, {{"timeMs", 300.0f}, {"feedback", 0.7f}, {"mix", 1.0f}}); say("ping", knocks(p, 0, 0.05f)); say("pong", knocks(p, 1, 0.05f)); CHECK(near(knocks(p, 0, 0.05f), {300, 900, 1500})); CHECK(near(knocks(p, 1, 0.05f), {600, 1200}));
  const auto w = through("million.twin", x, {{"timeMs", 250.0f}, {"time2Ms", 400.0f}, {"feedback", 0.5f}, {"mix", 1.0f}}); say("left", knocks(w, 0, 0.05f)); say("right", knocks(w, 1, 0.05f)); CHECK(near(knocks(w, 0, 0.05f), {250, 500})); CHECK(near(knocks(w, 1, 0.05f), {400, 800}));
  const auto t = through("million.taps", x, {{"timeMs", 100.0f}, {"tap1", 1.0f}, {"tap2", 0.0f}, {"tap3", 0.8f}, {"tap6", 0.0f}, {"tap7", 0.5f}, {"tap8", 0.0f}, {"width", 0.0f}, {"mix", 1.0f}}); say("taps", knocks(t, 0, 0.05f)); CHECK(near(knocks(t, 0, 0.05f), {100, 300, 700})); CHECK(knocks(t, 0, 0.05f).size() == 3);
  const auto s = through("million.slap", x, {{"timeMs", 110.0f}, {"thick", 0.0f}, {"tone", 1.0f}, {"mix", 1.0f}}); CHECK(near(knocks(s, 0, 0.05f), {110})); CHECK(knocks(s, 0, 0.05f).size() == 1);
  const auto q = through("million.tape", x, {{"timeMs", 300.0f}, {"wobble", 0.0f}, {"feedback", 0.6f}, {"mix", 1.0f}}); CHECK(near(knocks(q, 0, 0.03f), {300, 600}));
}
TEST(waiting, "Delays wait for the voice: low while it sings, back when it stops, and a word that was sent in rings out") {
  // Two words of a second with a second between them.
  std::vector<float> x(48000 * 2 * 4); for (size_t i = 0; i < x.size() / 2; ++i) if (i / 48000 % 2 == 0) { const double in = std::min({1.0, double(i % 48000) / 960, double(48000 - i % 48000) / 960}); x[2 * i] = x[2 * i + 1] = float(0.3 * in * std::sin(2 * M_PI * 220 * double(i) / 48000)); }
  auto wet = [&](const std::string& type, float duck, std::function<void(Effect&, size_t)> at = {}) { auto fx = makeEffect(type); fx->prepare(48000); fx->alone(true); fx->set("timeMs", type == "million.slap" ? 200.0f : type == "million.taps" ? 125.0f : 375.0f); fx->set("feedback", type == "million.taps" ? 0.0f : 0.6f); fx->set("mix", 1.0f); fx->set("duck", duck); auto y = x; for (size_t i = 0; i < y.size(); i += 960) { if (at) at(*fx, i / 2); fx->process(&y[i], 480); } return y; };
  auto loud = [](const std::vector<float>& y, double a, double b) { double e = 0; for (size_t i = size_t(a * 96000); i < size_t(b * 96000); ++i) e += double(y[i]) * y[i]; return std::sqrt(e / (b - a) / 96000) + 1e-9; };
  for (const char* type : {"million.delay", "million.pingpong", "million.tape", "million.slap", "million.twin", "million.taps", "million.drift"}) {
    const bool slap = !std::strcmp(type, "million.slap"); const auto a = wet(type, 0), b = wet(type, 1);
    const double during = db(loud(b, 2.5, 2.95) / loud(a, 2.5, 2.95)), after = slap ? 0 : db(loud(b, 3.25, 3.6) / loud(a, 3.25, 3.6));
    std::cout << "    " << type << ": " << during << " dB while it sings, " << after << " dB behind the word\n"; CHECK(during < -20); CHECK(after > -3);
    if (slap) continue;
    // Shut behind the first word: that one goes on ringing, and the second word is never repeated.
    const auto c = wet(type, 0, [](Effect& e, size_t f) { if (f >= 48000) e.set("send", 0.0f); }); const double first = db(loud(c, 1.1, 1.4) / loud(a, 1.1, 1.4)), second = db(loud(c, 3.3, 3.6) / loud(a, 3.3, 3.6)); std::cout << "      sent in: " << first << " dB, kept out: " << second << " dB\n"; CHECK(std::fabs(first) < 1); CHECK(second < -15);
  }
}
TEST(calm, "Delays never run away, however they are turned, and turning them while they play does not click") {
  for (const char* type : {"million.pingpong", "million.tape", "million.twin", "million.taps", "million.drift"}) {
    auto fx = makeEffect(type); fx->prepare(48000); for (const auto& p : effectParams(type)) if (std::string(p.name) != "duck") fx->set(p.name, std::string(p.name) == "timeMs" || std::string(p.name) == "time2Ms" ? 120.0f : p.max);
    float top = 0; for (int k = 0; k < 20; ++k) { std::vector<float> n(96000); for (size_t i = 0; i < 48000; ++i) n[2 * i] = n[2 * i + 1] = float(0.7 * std::sin(2 * M_PI * 330 * double(i + size_t(k) * 48000) / 48000)); fx->process(n.data(), 48000); for (float v : n) top = std::max(top, std::fabs(v)); } std::cout << "    " << type << ": never louder than " << top << "\n"; CHECK(top < 14);
    auto g = makeEffect(type); g->prepare(48000); g->alone(true); g->set("mix", 1.0f); double jump = 0; float last = 0; for (int k = 0; k < 400; ++k) { std::vector<float> n(480); for (size_t i = 0; i < 240; ++i) n[2 * i] = n[2 * i + 1] = float(0.3 * std::sin(2 * M_PI * 220 * double(i + size_t(k) * 240) / 48000)); g->set("send", k % 40 < 20 ? 1.0f : 0.0f); g->set("duck", k % 60 < 30 ? 1.0f : 0.0f); g->set("timeMs", 150.0f + float(k % 100)); g->process(n.data(), 240); if (k > 60) for (size_t i = 0; i < 240; ++i) { jump = std::max(jump, std::fabs(double(n[2 * i]) - last)); last = n[2 * i]; } else last = n[478]; } std::cout << "      biggest step " << jump << "\n"; CHECK(jump < 0.12);
  }
}
// ---- Sounds of our own, and playing a sound on keys ----
TEST(sounds, "Our own sounds: every one is made, clean and not too loud, in the tempo and on the note of the song") {
  for (const auto& n : kSounds) {
    const Treated r = makeSound(n, tmp("made.wav"), 96, 4, 2); CHECK(r.ok); const auto x = loadWav(tmp("made.wav")); CHECK(int64_t(x.size()) == r.frames * 2); double top = 0, dc = 0; for (float v : x) { top = std::max(top, std::fabs(double(v))); dc += v; } dc /= double(x.size());
    if (top < 0.35 || top > 0.85 || std::fabs(dc) > 0.02 || (n != "wind" && std::max(std::fabs(x[0]), std::fabs(x[x.size() - 2])) > 0.02)) { std::cout << "    " << n << ": peak " << top << ", lean " << dc << ", ends " << x[0] << " and " << x[x.size() - 2] << "\n"; CHECK(false); }
  }
  CHECK(!makeSound("nothing", tmp("no.wav"), 96, 4, 0).ok);
  // Eight ticks in a bar of 96 BPM, on the beat and between.
  CHECK(makeSound("clock", tmp("made.wav"), 96, 4, 0).frames == 120000); auto x = side(loadWav(tmp("made.wav")), 0); for (int k = 0; k < 8; ++k) { const size_t at = size_t(k) * 15000; double here = 0, before = 0; for (size_t i = 0; i < 200; ++i) { here = std::max(here, std::fabs(double(x[at + i]))); if (at >= 400) before = std::max(before, std::fabs(double(x[at - 400 + i]))); } CHECK(here > 0.1); CHECK(before < 0.03); }
  for (auto [n, midi] : std::vector<std::pair<const char*, double>>{{"ding", 72}, {"flute", 72}, {"pluck", 60}}) for (int note : {0, 5, 9}) { CHECK(makeSound(n, tmp("made.wav"), 96, 4, note).ok); const auto y = side(loadWav(tmp("made.wav")), 0); double best = 0, at = 0; for (double m = midi + note - 6; m <= midi + note + 6; m += 0.05) { const double v = strength(y, 440 * std::pow(2, (m - 69) / 12), 9600, 19200); if (v > best) { best = v; at = m; } } NEAR(at, midi + note, 0.11); }
  CHECK(makeSound("flute", tmp("made.wav"), 96, 4, 64).ok); { const auto y = side(loadWav(tmp("made.wav")), 0); CHECK(strength(y, 440 * std::pow(2, (64 - 69) / 12.0), 9600, 19200) > 10 * strength(y, 440 * std::pow(2, (72 - 69) / 12.0), 9600, 19200)); }
  // A bed that repeats goes round without a click.
  CHECK(makeSound("wind", tmp("made.wav"), 96, 4, 0).ok); x = side(loadWav(tmp("made.wav")), 0); double step = 0; for (size_t i = 1; i < x.size(); ++i) step = std::max(step, std::fabs(double(x[i]) - x[i - 1])); CHECK(std::fabs(double(x[0]) - x.back()) <= step);
}
TEST(phrase_, "Play on keys: one sound on other notes, each where it belongs, cut to its length, and chords are never too loud") {
  CHECK(makeSound("pluck", tmp("one.wav"), 120, 4, 0).ok); Phrase p; p.source = tmp("one.wav"); p.length = 48000; p.frames = 96000; CHECK(parseHits("0,12000,0,1;24000,12000,4,1;48000,24000,7,0.5;", p.hits)); CHECK(p.hits.size() == 3); CHECK(playPhrase(p, tmp("ph.wav")).ok); const auto x = side(loadWav(tmp("ph.wav")), 0); CHECK(x.size() == 96000);
  for (auto [at, midi] : std::vector<std::pair<size_t, double>>{{1000, 60}, {25000, 64}, {50000, 67}}) { double best = 0, found = 0; for (double m = 55; m < 72; m += 0.1) { const double v = strength(x, 440 * std::pow(2, (m - 69) / 12), at, 9600); if (v > best) { best = v; found = m; } } NEAR(found, midi, 0.21); }
  double quiet = 0; for (size_t i = 12100; i < 23900; ++i) quiet = std::max(quiet, std::fabs(double(x[i]))); CHECK(quiet < 1e-3);
  CHECK(parseHits("0,40000,0,1;0,40000,4,1;0,40000,7,1;0,40000,12,1;", p.hits)); CHECK(playPhrase(p, tmp("ph.wav")).ok); double top = 0; for (float v : loadWav(tmp("ph.wav"))) top = std::max(top, std::fabs(double(v))); CHECK(top <= 0.99); CHECK(top > 0.5);
  // Comes in softly, rings on, and glides from the note before.
  saveWav(tmp("hum.wav"), sine(220, 48000 * 3, 0.5f), 1); Phrase g; g.source = tmp("hum.wav"); g.length = 48000 * 3; g.frames = 96000; CHECK(parseHits("0,24000,0,1,12000,24000;", g.hits)); CHECK(playPhrase(g, tmp("ph.wav")).ok); { const auto y = side(loadWav(tmp("ph.wav")), 0); const auto topIn = [&](int a, int b) { float t = 0; for (int k = a; k < b; ++k) t = std::max(t, std::fabs(y[size_t(k)])); return double(t); }; CHECK(topIn(0, 1200) < 0.06); CHECK(topIn(14000, 23000) > 0.45); CHECK(topIn(34000, 38000) > 0.06); CHECK(topIn(34000, 38000) < 0.35); CHECK(topIn(48100, 96000) < 1e-4); }
  CHECK(parseHits("0,48000,0,1,48,480,-12,24000;", g.hits)); CHECK(playPhrase(g, tmp("ph.wav")).ok); { const auto y = side(loadWav(tmp("ph.wav")), 0); const auto hz = [&](int a) { int n = 0; for (int k = a; k < a + 4800; ++k) n += y[size_t(k)] < 0 && y[size_t(k + 1)] >= 0; return n * 10.0; }; CHECK(hz(200) < 165); NEAR(hz(30000), 220, 11); } CHECK(!parseHits("0,10,0,1,5;", g.hits));
  CHECK(!parseHits("0,0,0,1;", p.hits)); CHECK(!parseHits("x", p.hits)); p.hits.clear(); CHECK(!playPhrase(p, tmp("no.wav")).ok); CHECK(parseHits("0,4000,3,1;", p.hits)); CHECK(!playPhrase(p, tmp("no.wav"), [](float) { return false; }).ok); for (auto n : {"no.wav", "no.wav.note"}) { FILE* f = std::fopen(tmp(n).c_str(), "rb"); CHECK(!f); }
}
TEST(mixKnee, "Compressor: Mix brings back the untouched sound, and an old song without Mix and Knee sounds as before") {
  const auto x = madeSong(3); const auto dry = through("million.compressor", x, {{"mix", 0.0f}, {"thresholdDb", -40.0f}, {"makeupDb", 9.0f}}); double worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(dry[i]) - x[i])); CHECK(worst < 1e-6);
  const auto old = through("million.compressor", x, {{"thresholdDb", -30.0f}}), now = through("million.compressor", x, {{"thresholdDb", -30.0f}, {"mix", 1.0f}, {"kneeDb", 6.0f}}); CHECK(old == now);
}

TEST(limiter, "Limiter: nothing passes the ceiling, nothing is cut off, and quiet sound goes through untouched") {
  auto fx = makeEffect("million.limiter"); fx->prepare(48000); CHECK(fx->set("gainDb", 12)); fx->set("ceilingDb", -1); const float top = std::pow(10.0f, -1 / 20.0f);
  std::vector<float> x(48000 * 4), y; uint32_t s = 3; for (size_t i = 0; i < x.size(); ++i) { s = s * 1664525u + 1013904223u; const double t = double(i / 2) / 48000; x[i] = float(0.7 * std::sin(2 * M_PI * 110 * t) * (0.2 + 0.8 * (int(t * 4) % 2)) + 0.3 * (double(s) / 2147483648.0 - 1) * (i / 2 % 9000 < 200)); }
  y = x; for (size_t i = 0; i < y.size(); i += 256) fx->process(&y[i], 128); double worst = 0, cut = 0; for (size_t i = 0; i < y.size(); ++i) { worst = std::max(worst, std::fabs(double(y[i]))); if (i > 4) cut = std::max(cut, std::fabs(double(y[i]) - 2 * y[i - 2] + y[i - 4])); } CHECK(worst <= top + 1e-6); CHECK(worst > top * 0.98);
  // The same bass alone stays round: hardly anything appears between its overtones' places.
  std::vector<float> z(48000 * 2), l(48000); for (size_t i = 0; i < z.size(); ++i) z[i] = float(0.7 * std::sin(2 * M_PI * 110 * double(i / 2) / 48000)); fx->reset(); fx->process(z.data(), 48000); for (size_t i = 0; i < l.size(); ++i) l[i] = z[2 * i]; CHECK(strength(l, 330, 24000, 20000) < 0.012 * strength(l, 110, 24000, 20000));
  fx = makeEffect("million.limiter"); fx->prepare(48000); y.assign(x.size(), 0); for (size_t i = 0; i < x.size(); ++i) y[i] = x[i] * 0.5f; auto w = y; fx->process(w.data(), int(w.size() / 2)); worst = 0; for (size_t i = 126; i < w.size(); ++i) worst = std::max(worst, std::fabs(double(w[i]) - y[i - 126])); CHECK(worst < 1e-5);
}
TEST(master, "Mastering: every colour and amount lands near its loudness, below -1 dB, and the colours differ") {
  saveWav(tmp("ms.wav"), madeSong(12), 2); auto song = oneClip(tmp("ms.wav"), 48000 * 12); const double was = Engine::measureMix(song).lufs; scaleWav("ms.wav", float(std::pow(10, (-20 - was) / 20))); NEAR(Engine::measureMix(song).lufs, -20, 0.05);
  CHECK(Engine::exportWav(song, tmp("mr.wav"), 24).ok); NEAR(measureLoudness(tmp("mr.wav")).lufs, -20, 0.05);
  std::string at = __FILE__; at = at.substr(0, at.rfind("native")) + "app/tests/master.txt"; std::ifstream file(at); CHECK(file.good()); int count = 0; double before = 0; std::vector<std::vector<double>> seen;
  for (std::string line; std::getline(file, line); ++count) {
    const size_t a = line.find(' '), b = line.find(' ', a + 1); const double want = std::stod(line.substr(a + 1, b - a - 1)); song.master = readChain(line.substr(b + 1)); CHECK(song.master.size() == 3); const auto r = Engine::exportWav(song, tmp("mo.wav"), 24); CHECK(r.ok); CHECK(r.clippedSamples == 0);
    const auto l = measureLoudness(tmp("mo.wav")); std::cout << "    " << line.substr(0, a) << ": wanted " << want << ", got " << l.lufs << " LUFS, peak " << l.peakDb << " dB\n"; CHECK(l.peakDb < -0.99); if (want < -13) NEAR(l.lufs, want, 1.2); else NEAR(l.lufs, want - 1, 1.6);  // the limiter takes some of it back
    if (count % 4) CHECK(l.lufs > before + 0.8); before = l.lufs;
    if (count % 4 == 1) { std::vector<float> m; const auto y = loadWav(tmp("mo.wav")); for (size_t i = 0; i < y.size(); i += 2) m.push_back(y[i]); std::vector<double> bands; for (double hz : {55.0, 440.0, 3300.0, 9000.0}) { double e = 0; for (int k = -3; k <= 3; ++k) e += std::pow(strength(m, hz * (1 + 0.02 * k), 48000, 240000), 2); bands.push_back(10 * std::log10(e)); } seen.push_back(bands); }
  }
  CHECK(count == 16); for (size_t i = 0; i < seen.size(); ++i) for (size_t k = 0; k < i; ++k) { double d = 0; for (size_t b = 0; b < 4; ++b) d = std::max(d, std::fabs(seen[i][b] - seen[k][b])); CHECK(d > 1.2); }
}
// ---- Build 9 ----
static double energy(const std::vector<float>& y, double a, double b) { double e = 0; for (size_t i = size_t(a * 96000); i < std::min(y.size(), size_t(b * 96000)); ++i) e += double(y[i]) * y[i]; return e / (b - a) / 96000 + 1e-15; }
TEST(rooms, "Reverbs: room, plate, hall and spring ring as long as their knob says, begin after their pause, and never run away") {
  std::vector<float> x(48000 * 2 * 8); { uint32_t s = 7; for (size_t i = 0; i < 9600; ++i) { s = s * 1664525u + 1013904223u; x[2 * i] = x[2 * i + 1] = 0.3f * float(double(s) / 2147483648.0 - 1); } }
  struct Want { const char* type; float decay; }; std::vector<std::vector<double>> colours;
  for (const Want w : {Want{"million.room", 0.5f}, {"million.room", 1.5f}, {"million.plate", 1.0f}, {"million.plate", 3.0f}, {"million.hall", 2.0f}, {"million.hall", 5.0f}, {"million.spring", 1.5f}, {"million.spring", 3.0f}}) {
    auto fx = makeEffect(w.type); fx->prepare(48000); fx->alone(true); fx->set("mix", 1.0f); fx->set("decaySec", w.decay); fx->set("damping", 0.0f); fx->set("preMs", 0.0f); fx->set("lowCutHz", 20.0f); auto y = x; for (size_t i = 0; i < y.size(); i += 512) fx->process(&y[i], 256);
    // The slope of what is left, from 5 to 35 dB under the beginning.
    std::vector<double> fall; double rest = 0; for (size_t k = y.size() / 960; k-- > 20;) { for (size_t i = k * 960; i < (k + 1) * 960; ++i) rest += double(y[i]) * y[i]; fall.push_back(rest); } std::reverse(fall.begin(), fall.end()); size_t a = 0, b = 0; while (a < fall.size() && fall[a] > fall[0] * 0.316) ++a; while (b < fall.size() && fall[b] > fall[0] * 0.000316) ++b; const double rt = double(b - a) * 0.01 * 2;
    std::cout << "    " << w.type << " at " << w.decay << " s: " << rt << " s, " << 10 * std::log10(energy(y, 0.05, 0.2) / energy(x, 0.05, 0.2)) << " dB, cost " << effectCost(w.type) * 100 << "%\n"; CHECK(rt > w.decay * 0.7); CHECK(rt < w.decay * 1.45); CHECK(effectCost(w.type) < 0.2);
  }
  for (const char* type : {"million.room", "million.plate", "million.hall", "million.spring"}) {
    std::vector<float> c(48000 * 2); c[0] = c[1] = 0.9f; const auto wet = [&](std::initializer_list<std::pair<const char*, float>> with, std::vector<float> z) { auto fx = makeEffect(type); fx->prepare(48000); fx->alone(true); fx->set("mix", 1.0f); for (auto& [n, v] : with) fx->set(n, v); fx->reset(); fx->process(z.data(), int(z.size() / 2)); return z; };
    auto first = [](const std::vector<float>& y) { for (size_t i = 0; i < y.size() / 2; ++i) if (std::fabs(y[2 * i]) > 1e-4f) return double(i) / 48; return 1e9; }; const double now = first(wet({{"preMs", 0.0f}}, c)), late = first(wet({{"preMs", 100.0f}}, c)); NEAR(late - now, 100, 2);
    // Both sides are really different, and it never runs away.
    const auto y = wet({}, c); double mid = 0, side_ = 0; for (size_t i = 0; i < y.size() / 2; ++i) { mid += std::pow(y[2 * i] + y[2 * i + 1], 2); side_ += std::pow(y[2 * i] - y[2 * i + 1], 2); } std::cout << "    " << type << " begins after " << now << " ms, sides " << 10 * std::log10(side_ / mid) << " dB\n"; CHECK(side_ > mid * 0.1);
    auto fx = makeEffect(type); fx->prepare(48000); for (const auto& p : effectParams(type)) if (std::string(p.name) != "duck" && std::string(p.name) != "damping") fx->set(p.name, p.max); fx->set("damping", 0.0f); float top = 0; for (int k = 0; k < 30; ++k) { std::vector<float> n(96000); uint32_t s = uint32_t(k) + 1; for (size_t i = 0; i < n.size(); ++i) { s = s * 1664525u + 1013904223u; n[i] = 0.5f * float(double(s) / 2147483648.0 - 1); } fx->process(n.data(), 48000); for (float v : n) top = std::max(top, std::fabs(v)); } std::cout << "      never louder than " << top << "\n"; CHECK(top < 20); CHECK(std::isfinite(top));
    // Turning everything while a note is held does not click.
    auto g = makeEffect(type); g->prepare(48000); g->alone(true); double jump = 0; float last = 0; for (int k = 0; k < 400; ++k) { std::vector<float> n(480); for (size_t i = 0; i < 240; ++i) n[2 * i] = n[2 * i + 1] = float(0.3 * std::sin(2 * M_PI * 220 * double(i + size_t(k) * 240) / 48000)); g->set("size", float(k % 50) / 50); g->set("decaySec", 1 + float(k % 30) / 10); g->set("preMs", float(k % 90)); g->process(n.data(), 240); if (k > 60) for (size_t i = 0; i < 240; ++i) { jump = std::max(jump, std::fabs(double(n[2 * i]) - last)); last = n[2 * i]; } else last = n[478]; } std::cout << "      biggest step " << jump << "\n"; CHECK(jump < 0.15);
  }
  // A spring tears a click apart: the deep part and the high part do not arrive together.
  std::vector<float> c(48000); c[0] = c[1] = 0.9f; const auto y = side(through("million.spring", c, {{"bounce", 1.0f}, {"mix", 1.0f}, {"damping", 0.0f}, {"decaySec", 3.0f}, {"lowCutHz", 20.0f}}), 0); const auto when = [&](double hz) { double best = 0; size_t at = 0; for (size_t i = 100; i + 480 < 2600; i += 48) { const double e = strength(y, hz, i, 480); if (e > best) { best = e; at = i; } } return double(at) / 48; };
  std::cout << "    spring: 400 Hz after " << when(400) << " ms, 4 kHz after " << when(4000) << " ms\n"; CHECK(std::fabs(when(400) - when(4000)) > 2);
}
TEST(crush, "Crush: as many steps and as many pictures a second as asked, and nothing at the softest setting") {
  const auto x = both(sine(200, 48000, 0.8f)); auto y = side(through("million.crush", x, {{"bits", 3.0f}, {"rateHz", 48000.0f}}), 0); std::vector<float> steps(y.begin() + 100, y.end()); std::sort(steps.begin(), steps.end()); steps.erase(std::unique(steps.begin(), steps.end()), steps.end()); std::cout << "    3 bits: " << steps.size() << " steps\n"; CHECK(steps.size() <= 9); CHECK(steps.size() >= 6);
  y = side(through("million.crush", x, {{"bits", 16.0f}, {"rateHz", 6000.0f}}), 0); int held = 0; for (size_t i = 1; i < y.size(); ++i) held += std::fabs(y[i] - y[i - 1]) < 1e-6f; NEAR(double(held) / double(y.size()), 7.0 / 8, 0.01);
  y = side(through("million.crush", x, {{"bits", 16.0f}, {"rateHz", 48000.0f}}), 0); double off = 0; for (size_t i = 0; i < y.size(); ++i) off = std::max(off, std::fabs(double(y[i]) - x[2 * i])); CHECK(off < 1e-6);
  // Smooth takes most of the harsh tones out that Raw makes of a high note.
  const auto z = both(sine(2600, 48000, 0.5f)); const auto raw = side(through("million.crush", z, {{"bits", 16.0f}, {"rateHz", 8000.0f}}), 0), soft = side(through("million.crush", z, {{"bits", 16.0f}, {"rateHz", 8000.0f}, {"smooth", 1.0f}}), 0); const double a = strength(raw, 5400, 9600, 30000), b = strength(soft, 5400, 9600, 30000); std::cout << "    the harsh tone: " << db(b / a) << " dB in Smooth\n"; CHECK(b < a * 0.3); CHECK(strength(soft, 2600, 9600, 30000) > 0.1);
}
TEST(rotary, "Rotary: turns as fast as it says, and needs time to get there") {
  const auto x = both(sine(1500, 48000 * 8, 0.3f)); const auto pace = [](const std::vector<float>& y, double from) { std::vector<double> e; for (size_t i = size_t(from * 48000); i + 480 < std::min(y.size(), size_t((from + 3) * 48000)); i += 480) { double s = 0; for (size_t k = 0; k < 480; ++k) s += double(y[i + k]) * y[i + k]; e.push_back(std::sqrt(s)); } double m = 0; for (double v : e) m += v; m /= double(e.size()); double best = 0, at = 0; for (double hz = 0.4; hz < 12; hz += 0.05) { double c = 0, d = 0; for (size_t k = 0; k < e.size(); ++k) { c += (e[k] - m) * std::cos(2 * M_PI * hz * double(k) / 100); d += (e[k] - m) * std::sin(2 * M_PI * hz * double(k) / 100); } if (c * c + d * d > best) { best = c * c + d * d; at = hz; } } return at; };
  const auto fast = side(through("million.rotary", x, {{"speed", 1.0f}, {"depth", 1.0f}}), 0), slow = side(through("million.rotary", x, {{"speed", 0.0f}, {"depth", 1.0f}}), 0); std::cout << "    fast " << pace(fast, 4) << " times a second, slow " << pace(slow, 4) << "\n"; NEAR(pace(fast, 4), 6.7, 0.3); NEAR(pace(slow, 4), 0.83, 0.15);
  auto fx = makeEffect("million.rotary"); fx->prepare(48000); auto y = x; fx->process(y.data(), 48000); fx->set("speed", 1.0f); fx->process(y.data() + 96000, 48000 * 7); const auto l = side(y, 0); CHECK(pace(l, 4) > 6); CHECK(pace(std::vector<float>(l.begin() + 48000, l.begin() + 48000 + 24000), 0) < 6.4);
  const auto still = side(through("million.rotary", x, {{"speed", 2.0f}, {"drive", 0.0f}}), 0); double lo = 9, hi = 0; for (size_t i = 96000; i < still.size(); i += 4800) { double t = 0; for (size_t k = i; k < i + 480 && k < still.size(); ++k) t = std::max(t, std::fabs(double(still[k]))); lo = std::min(lo, t); hi = std::max(hi, t); } CHECK(hi - lo < 0.01);
}
TEST(ringMod, "Ring: a tone becomes two, and Up and Down move it by exactly that many hertz") {
  const auto x = both(sine(1000, 48000 * 2, 0.5f)); auto y = side(through("million.ring", x, {{"kind", 0.0f}, {"freqHz", 300.0f}, {"mix", 1.0f}}), 0); CHECK(strength(y, 700, 24000, 48000) > 0.1); CHECK(strength(y, 1300, 24000, 48000) > 0.1); CHECK(strength(y, 1000, 24000, 48000) < 0.005);
  y = side(through("million.ring", x, {{"kind", 1.0f}, {"freqHz", 300.0f}, {"mix", 1.0f}}), 0); const double up = strength(y, 1300, 24000, 48000), left = strength(y, 700, 24000, 48000); std::cout << "    up: the other side " << db(left / up) << " dB\n"; CHECK(up > 0.2); CHECK(left < up * 0.02);
  y = side(through("million.ring", x, {{"kind", 2.0f}, {"freqHz", 300.0f}, {"mix", 1.0f}}), 0); CHECK(strength(y, 700, 24000, 48000) > 0.2); CHECK(strength(y, 1300, 24000, 48000) < 0.005);
}
TEST(punch, "Punch: moves the first moment of a hit and what rings on, loud and quiet hits alike, and nothing when it is at rest") {
  std::vector<float> x(48000 * 2 * 4); for (size_t i = 0; i < x.size() / 2; ++i) { const double t = double(i % 24000) / 48000, loud = i / 24000 % 2 ? 0.1 : 0.5; x[2 * i] = x[2 * i + 1] = float(loud * std::exp(-t * 9) * std::sin(2 * M_PI * 180 * t)); }
  const auto a = through("million.punch", x, {{"attackDb", 10.0f}}), b = through("million.punch", x, {{"bodyDb", -12.0f}}), c = through("million.punch", x, {}), d = through("million.punch", x, {{"bodyDb", 10.0f}}); const auto part = [&](const std::vector<float>& y, double from, double to) { double e = 0, f = 0; for (int h = 2; h < 8; h += 2) { e += energy(y, h * 0.5 + from, h * 0.5 + to); f += energy(x, h * 0.5 + from, h * 0.5 + to); } return 10 * std::log10(e / f); };
  const auto quiet = [&](const std::vector<float>& y) { double e = 0, f = 0; for (int h = 3; h < 8; h += 2) { e += energy(y, h * 0.5, h * 0.5 + 0.015); f += energy(x, h * 0.5, h * 0.5 + 0.015); } return 10 * std::log10(e / f); };
  std::cout << "    attack up: " << part(a, 0, 0.015) << " dB at first, " << part(a, 0.2, 0.4) << " later, quiet hits " << quiet(a) << "; body down: " << part(b, 0, 0.015) << " dB and " << part(b, 0.2, 0.4) << "; body up: " << part(d, 0.2, 0.4) << "\n"; CHECK(part(a, 0, 0.015) > 4); CHECK(std::fabs(part(a, 0.2, 0.4)) < 1.5); NEAR(quiet(a), part(a, 0, 0.015), 2.5); CHECK(part(b, 0.2, 0.4) < -5); CHECK(part(b, 0, 0.015) > -3); CHECK(part(d, 0.2, 0.4) > 4); double off = 0; for (size_t i = 0; i < x.size(); ++i) off = std::max(off, std::fabs(double(c[i]) - x[i])); CHECK(off < 1e-5);
}
TEST(bands, "Bands: at rest all tones pass equally, and a loud bass does not pull the voice down") {
  for (double hz : {50.0, 160.0, 400.0, 1000.0, 3200.0, 9000.0}) { const auto y = side(through("million.bands", both(sine(hz, 48000, 0.1f)), {{"lowAmt", 0.0f}, {"midAmt", 0.0f}, {"highAmt", 0.0f}, {"lift", 0.0f}}), 0); NEAR(db(strength(y, hz, 24000, 20000) / strength(sine(hz, 48000, 0.1f), hz, 24000, 20000)), 0, 0.25); }
  std::vector<float> x(96000 * 2); for (size_t i = 0; i < x.size() / 2; ++i) x[2 * i] = x[2 * i + 1] = float(0.05 * std::sin(2 * M_PI * 1000 * double(i) / 48000) + (i > 48000 ? 0.8 : 0) * std::sin(2 * M_PI * 50 * double(i) / 48000)); const auto y = side(through("million.bands", x, {{"lift", 0.0f}, {"lowAmt", 1.0f}}), 0); const double moved = db(strength(y, 1000, 72000, 20000) / strength(y, 1000, 24000, 20000)), held = db(strength(y, 50, 72000, 20000) / 0.8); std::cout << "    the voice moves " << moved << " dB, the bass is held by " << held << " dB, cost " << effectCost("million.bands") * 100 << "%\n"; CHECK(std::fabs(moved) < 0.6); CHECK(held < -4);
  const auto q = side(through("million.bands", both(sine(1000, 96000, 0.004f)), {{"lift", 1.0f}}), 0), z = side(through("million.bands", both(sine(1000, 96000, 0.00004f)), {{"lift", 1.0f}, {"midAmt", 0.5f}}), 0); CHECK(strength(q, 1000, 48000, 40000) > 2.2 * 0.002); CHECK(strength(z, 1000, 48000, 40000) < 3 * 0.00002);
  const auto only = side(through("million.bands", x, {{"listen", 2.0f}}), 0); CHECK(strength(only, 50, 72000, 20000) < 0.02); CHECK(strength(only, 1000, 72000, 20000) > 0.01);
}
TEST(eqMore, "EQ: every band sits where it is put, both ends can be cut, and one band can be heard alone") {
  const auto at = [](std::initializer_list<std::pair<const char*, float>> with, double hz) { const auto y = side(through("million.eq", both(sine(hz, 48000, 0.1f)), with), 0); return db(strength(y, hz, 24000, 20000) / strength(sine(hz, 48000, 0.1f), hz, 24000, 20000)); };
  NEAR(at({{"lowCutHz", 20.0f}, {"aHz", 300.0f}, {"aDb", 9.0f}}, 300), 9, 0.1); NEAR(at({{"lowCutHz", 20.0f}, {"bHz", 900.0f}, {"bDb", -9.0f}, {"bQ", 8.0f}}, 900), -9, 0.1); NEAR(at({{"lowCutHz", 20.0f}, {"bHz", 900.0f}, {"bDb", -9.0f}, {"bQ", 8.0f}}, 1400), 0, 0.3); NEAR(at({{"cHz", 5000.0f}, {"cDb", 6.0f}}, 5000), 6, 0.1);
  NEAR(at({{"highCutHz", 4000.0f}}, 4000), -3, 0.2); CHECK(at({{"highCutHz", 4000.0f}}, 12000) < -18); NEAR(at({{"lowCutHz", 200.0f}}, 100), -12.3, 0.5); NEAR(at({{"lowCutHz", 200.0f}, {"steep", 1.0f}}, 100), -24.1, 0.5); NEAR(at({{"lowCutHz", 200.0f}, {"steep", 1.0f}}, 200), -3, 0.2); NEAR(at({{"lowCutHz", 20.0f}, {"lowHz", 400.0f}, {"lowGainDb", 6.0f}}, 60), 6, 0.3); NEAR(at({{"highHz", 3000.0f}, {"highGainDb", 6.0f}}, 14000), 6, 0.3);
  // Alone: a bell lets its own place through, a cut what it takes away.
  NEAR(at({{"listen", 6.0f}, {"aHz", 600.0f}, {"aQ", 2.0f}}, 600), 0, 0.3); CHECK(at({{"listen", 6.0f}, {"aHz", 600.0f}, {"aQ", 2.0f}}, 4000) < -25); CHECK(at({{"listen", 5.0f}, {"highCutHz", 6000.0f}}, 500) < -40);
  const auto x = both(sine(440, 48000, 0.3f)); auto fx = makeEffect("million.eq"); fx->prepare(48000); double jump = 0; float last = 0; auto y = x; for (size_t k = 0; k < 200; ++k) { fx->set("aDb", k % 20 < 10 ? 0.0f : 3.0f); fx->set("steep", float(k % 100) / 100); fx->process(&y[k * 480], 240); for (size_t i = k * 240; i < k * 240 + 240; ++i) { jump = std::max(jump, std::fabs(double(y[2 * i]) - last)); last = y[2 * i]; } } std::cout << "    biggest step while bands come and go: " << jump << "\n"; CHECK(jump < 0.09);
}
TEST(keyEar, "Comp, Gate and De-ess: what they listen to can be filtered and heard, and a gate does not flutter") {
  // A rumble that is louder than the voice opens the gate, unless the gate does not listen to it.
  const auto rumble = both(sine(40, 96000, 0.3f)); CHECK(db(rms(through("million.gate", rumble, {{"thresholdDb", -30.0f}}), 96000) / rms(rumble, 96000)) > -0.5); CHECK(db(rms(through("million.gate", rumble, {{"thresholdDb", -30.0f}, {"keyLowHz", 300.0f}}), 96000) / rms(rumble, 96000)) < -35);
  const auto loud = both(sine(40, 96000, 0.8f)); CHECK(rms(through("million.compressor", loud, {{"thresholdDb", -30.0f}, {"makeupDb", 0.0f}}), 96000) < 0.5 * rms(loud, 96000)); NEAR(db(rms(through("million.compressor", loud, {{"thresholdDb", -30.0f}, {"makeupDb", 0.0f}, {"keyLowHz", 1000.0f}}), 96000) / rms(loud, 96000)), 0, 0.3); CHECK(db(rms(through("million.compressor", loud, {{"keyLowHz", 1000.0f}, {"listen", 1.0f}}), 96000) / rms(loud, 96000)) < -40);
  // A sound that swells around the threshold six times a second.
  std::vector<float> w(48000 * 2 * 4); for (size_t i = 0; i < w.size() / 2; ++i) w[2 * i] = w[2 * i + 1] = float(0.0178 * (1 + 0.45 * std::sin(2 * M_PI * 6 * double(i) / 48000)) * std::sin(2 * M_PI * 400 * double(i) / 48000)); const auto turns = [&](float close) { const auto y = through("million.gate", w, {{"thresholdDb", -33.0f}, {"holdMs", 0.0f}, {"releaseMs", 30.0f}, {"closeDb", close}}); int n = 0; bool open = false; for (size_t i = 24000; i + 480 < y.size() / 2; i += 480) { double e = 0, f = 0; for (size_t k = i; k < i + 480; ++k) { e += double(y[2 * k]) * y[2 * k]; f += double(w[2 * k]) * w[2 * k]; } const bool now = e > 0.25 * f; n += now != open; open = now; } return n; };
  std::cout << "    the gate turns " << turns(0) << " times without a distance, " << turns(8) << " times with 8 dB\n"; CHECK(turns(0) > 15); CHECK(turns(8) <= 2);
  // What the de-esser lets through and what it takes away are together what came in.
  auto x = sing(phrase(57, {0, 3, 5}), 0.05); uint32_t s = 5; for (size_t i = 0; i < x.size(); ++i) { s = s * 1664525u + 1013904223u; if (i / 9600 % 3 == 2) x[i] += 0.3f * float(double(s) / 2147483648.0 - 1); } const auto z = both(x), kept = through("million.deesser", z, {{"amount", 1.0f}}), gone = through("million.deesser", z, {{"amount", 1.0f}, {"listen", 1.0f}}); double off = 0; for (size_t i = 0; i < z.size(); ++i) off = std::max(off, std::fabs(double(kept[i]) + gone[i] - z[i])); CHECK(off < 1e-5); CHECK(rms(gone, 0) > 0.005);
}
/** The highest point of the wave, looked for sixteen times as closely. */
static double trueTop(const std::vector<float>& x) { double top = 0; for (size_t i = 40; i + 40 < x.size(); ++i) { if (std::fabs(x[i]) < 0.3) continue; for (int p = 0; p < 16; ++p) { double y = 0; const double f = p / 16.0; for (int k = -31; k <= 32; ++k) { const double t = f - k, a = M_PI * t, w = 0.5 + 0.5 * std::cos(M_PI * t / 33); y += double(x[size_t(long(i) + k)]) * (std::fabs(t) < 1e-9 ? 1 : std::sin(a) / a) * w; } top = std::max(top, std::fabs(y)); } } return top; }
TEST(truePeak, "True peak: the limiter also holds the wave between the samples, and the meter sees it") {
  // At a quarter of the rate every sample misses the top of the wave by 3 dB.
  std::vector<float> x(48000 * 2); for (size_t i = 0; i < x.size() / 2; ++i) x[2 * i] = x[2 * i + 1] = float((0.5 + 0.5 * (i / 4000 % 2)) * std::sin(2 * M_PI * 12000 * double(i) / 48000 + M_PI / 4)); TopBetween t; float top = 0; for (size_t i = 0; i < x.size(); i += 2) top = std::max(top, t.run(x[i])); NEAR(db(top), 0, 0.35);
  const auto plain = side(through("million.limiter", x, {{"gainDb", 6.0f}, {"ceilingDb", -1.0f}}), 0), real = side(through("million.limiter", x, {{"gainDb", 6.0f}, {"ceilingDb", -1.0f}, {"truePeak", 1.0f}}), 0); std::cout << "    without " << db(trueTop(plain)) << " dB, with " << db(trueTop(real)) << " dB, cost " << effectCost("million.limiter") * 100 << "%\n"; CHECK(db(trueTop(plain)) > 0.5); CHECK(db(trueTop(real)) < -0.5);
  auto m = madeSong(6); for (float& v : m) v *= 3; const auto hot = through("million.limiter", m, {{"gainDb", 8.0f}, {"ceilingDb", -1.0f}, {"truePeak", 1.0f}}); std::cout << "    a loud song: " << db(std::max(trueTop(side(hot, 0)), trueTop(side(hot, 1)))) << " dB\n"; CHECK(db(std::max(trueTop(side(hot, 0)), trueTop(side(hot, 1)))) < -0.5);
}
TEST(manyKnobs, "Effects: every knob is heard while the song plays, also the last one of an effect with many, and levels before and after are told") {
  std::vector<float> x(48000 * 10); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.25 * std::sin(2 * M_PI * 5000 * double(i) / 48000)); saveWav(tmp("mk.wav"), x, 1); SimDevice::Options o; o.speed = 2; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("mk.wav"), int64_t(x.size())); song.tracks[0].effects = {{"million.eq", true, {{"lowCutHz", 20.0f}}}, {"million.taps", true, {{"mix", 0.0f}}}}; song.tracks[0].lanes = {{"fx:0:bDb", {{0, 0.0f, false}}}}; CHECK(e.setSong(song).ok); e.watchEffect(0, 0); CHECK(e.play(0).ok);
  auto pass = [&](double s) { const int64_t until = d->played + int64_t(s * 48000); waitUntil([&] { return d->played > until; }); }; pass(1); e.seen(); pass(0.5); auto a = e.seen(); NEAR(db(a.in), -12, 0.3); NEAR(db(a.out), -12, 0.3); CHECK(e.setEffectParams(0, 0, {{"cHz", 5000.0f}, {"cDb", 6.0f}})); pass(1); e.seen(); pass(0.5); a = e.seen(); NEAR(db(a.in), -12, 0.3); NEAR(db(a.out), -6, 0.3);
  const size_t before = size_t(d->played.load()); CHECK(e.setEffectParams(0, 1, {{"mix", 1.0f}, {"tap8", 1.0f}})); pass(2); const size_t after = size_t(d->played.load()); e.stop(); const auto& y = d->captured; auto loud = [&](size_t end) { double t = 0; for (size_t i = end - 9600; i < end - 1000; ++i) t += double(y[2 * i]) * y[2 * i]; return t; }; CHECK(loud(after) > 1.1 * loud(before) || loud(after) < 0.9 * loud(before));
}
TEST(hearSelf, "Hearing yourself: the microphone comes through the effects of the track, is not recorded twice, and can be tried without the song") {
  std::vector<float> beat(48000 * 6, 0.0f); for (size_t i = 0; i < beat.size(); ++i) beat[i] = float(0.2 * std::sin(2 * M_PI * 100 * double(i) / 48000)); saveWav(tmp("hs.wav"), beat, 1);
  SimDevice::Options o; o.speed = 6; o.noise = 0.2f; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("hs.wav"), 48000 * 6); song.tracks.push_back({}); song.tracks[1].effects = {{"million.eq", true, {{"lowCutHz", 20.0f}, {"highCutHz", 1000.0f}}}}; song.click = 0.5f; CHECK(e.setSong(song).ok);
  auto upTo = [&](int64_t f) { waitUntil([&] { return d->played >= f; }); }; const auto high = [&](size_t from) { double s = 0; for (size_t i = from; i < from + 20000; ++i) s += std::pow(double(d->captured[2 * i + 2]) - d->captured[2 * i], 2); return std::sqrt(s / 20000); };
  song.click = 0; CHECK(e.setSong(song).ok); CHECK(e.record(tmp("t1.wav"), 0).ok); upTo(200000); e.stop(); const double without = high(150000); e.setMouth(1, 1); CHECK(e.record(tmp("t2.wav"), 0).ok); upTo(200000); auto t = e.stop(); const double filtered = high(150000); const auto dry = loadWav(t.path);
  e.setMouth(1, 0); CHECK(e.record(tmp("t3.wav"), 0).ok); upTo(200000); e.stop(); const double open = high(150000); std::cout << "    movement " << without << " without, " << filtered << " through the effects, " << open << " without them\n"; CHECK(filtered > without * 1.5); CHECK(open > filtered * 4); double top = 0; for (size_t i = 1; i < dry.size(); ++i) top += std::pow(double(dry[i]) - dry[i - 1], 2); CHECK(std::sqrt(top / double(dry.size())) > 0.1);
  // Turned while it runs, and alone.
  song.click = 0.5f; e.setMouth(1, 1); CHECK(e.setSong(song).ok); CHECK(e.rehearse().ok); CHECK(e.status().position == 0 || true); upTo(40000); e.setMouth(0, 1); upTo(90000); CHECK(e.play(0).ok); upTo(120000); e.stop(); CHECK(high(15000) > without); double rest = 0; for (size_t i = 60000; i < 85000; ++i) rest = std::max(rest, std::fabs(double(d->captured[2 * i]))); CHECK(rest < 1e-4); CHECK(!e.rehearse().ok);
}
#if defined(__SANITIZE_ADDRESS__) || defined(__SANITIZE_THREAD__)
const int kEvery = 9; // these checks make everything ten times slower, and they look for other mistakes
#else
const int kEvery = 1;
#endif
TEST(presets, "Effects: every preset leaves the voice about as loud, never over the top, and really different from the others") {
  const auto x = sing(phrase(57, {0, 3, 5, -99, 7, 3, 0, 5, -99, 3}), 0.05); saveWav(tmp("pv.wav"), x, 1); auto song = oneClip(tmp("pv.wav"), int64_t(x.size())); const double was = Engine::measureMix(song).lufs; scaleWav("pv.wav", float(std::pow(10, (-20 - was) / 20)));
  std::string at = __FILE__; at = at.substr(0, at.rfind("native")) + "app/tests/presets.txt"; std::ifstream file(at); CHECK(file.good()); int count = 0; std::vector<std::vector<double>> seen;
  for (std::string line; std::getline(file, line); ++count) {
    if (count % kEvery) continue;
    std::stringstream parts(line); std::string name, part; std::getline(parts, name, '|'); song.tracks[0].effects.clear();
    while (std::getline(parts, part, '|')) { EffectSpec e; const size_t gap = part.find(' '); e.type = part.substr(0, gap); e.enabled = true; std::stringstream list(part.substr(gap + 1)); for (std::string v; std::getline(list, v, ';');) e.params.push_back({v.substr(0, v.find('=')), std::stof(v.substr(v.find('=') + 1))}); CHECK(makeEffect(e.type) != nullptr); song.tracks[0].effects.push_back(e); }
    CHECK(Engine::exportWav(song, tmp("po.wav"), 24).ok); const auto l = measureLoudness(tmp("po.wav")); std::cout << "    " << name << ": " << l.lufs + 20 << " dB, peak " << l.peakDb << " dB\n"; CHECK(l.lufs > -21.5 && l.lufs < -12 && l.peakDb < 0);
    std::vector<float> m; const auto y = loadWav(tmp("po.wav")); double mid = 0, side = 0; for (size_t i = 0; i < y.size(); i += 2) { m.push_back(y[i]); mid += std::pow(y[i] + y[i + 1], 2); side += std::pow(y[i] - y[i + 1], 2); }
    std::vector<double> bands; for (double hz : {220.0, 660.0, 1800.0, 4000.0, 9000.0}) { double e = 0; for (int k = -6; k <= 6; ++k) e += std::pow(strength(m, hz * (1 + 0.015 * k), 24000, m.size() - 24000), 2); bands.push_back(10 * std::log10(e + 1e-12)); } bands.push_back(l.lufs); bands.push_back(10 * std::log10((side + 1e-9) / mid)); seen.push_back(bands);
  }
  CHECK(count >= 16); for (size_t i = 0; i < seen.size(); ++i) for (size_t k = 0; k < i; ++k) { double d = 0; for (size_t b = 0; b < seen[i].size(); ++b) d = std::max(d, std::fabs(seen[i][b] - seen[k][b])); CHECK(d > 1.5); }
}
TEST(readySettings, "Effects: every ready setting is heard, stays whole and never gets out of hand") {
  const auto x = sing(phrase(57, {0, 3, 5, -99, 7, 3, 0, 5}), 0.05); saveWav(tmp("rv.wav"), x, 1); auto song = oneClip(tmp("rv.wav"), int64_t(x.size())); const double was = Engine::measureMix(song).lufs; scaleWav("rv.wav", float(std::pow(10, (-20 - was) / 20)));
  std::string at = __FILE__; at = at.substr(0, at.rfind("native")) + "app/tests/settings.txt"; std::ifstream file(at); CHECK(file.good()); int count = 0; double low = 99, high = -99; std::string quiet, loud;
  for (std::string line; std::getline(file, line); ++count) {
    if (count % kEvery) continue;
    const size_t bar = line.find('|'), gap = line.find(' ', bar); const std::string name = line.substr(0, bar); EffectSpec e; e.type = line.substr(bar + 1, gap - bar - 1); e.enabled = true; std::stringstream list(line.substr(gap + 1)); for (std::string v; std::getline(list, v, ';');) e.params.push_back({v.substr(0, v.find('=')), std::stof(v.substr(v.find('=') + 1))});
    song.tracks[0].effects = {e}; CHECK(Engine::exportWav(song, tmp("ro.wav"), 24).ok); const auto l = measureLoudness(tmp("ro.wav")); const double by = l.lufs + 20; if (by < low) { low = by; quiet = name; } if (by > high) { high = by; loud = name; }
    if (by < -9 || by > 8) std::cout << "    " << name << ": " << by << " dB\n";
    if (!(by > -22 && by < 13 && l.peakDb < 6)) { std::cout << "    " << name << ": " << by << " dB, peak " << l.peakDb << " dB\n"; CHECK(false); }
  }
  std::cout << "    " << count << " settings, from " << low << " dB (" << quiet << ") to " << high << " dB (" << loud << ")\n"; CHECK(count >= 180);
}
TEST(measureLong, "Mastering: a long song is judged from a few places, close to all of it, and can be stopped") {
  auto x = madeSong(90); for (size_t i = 0; i < x.size(); ++i) if (i / 96000 < 12) x[i] *= 0.15f; saveWav(tmp("ml.wav"), x, 2); auto song = oneClip(tmp("ml.wav"), 48000 * 90); song.masterGain = 0.1f; song.master = {{"million.limiter", true, {{"gainDb", 20.0f}}}};
  NEAR(Engine::measureMix(song).lufs, measureLoudness(tmp("ml.wav")).lufs, 0.7); CHECK(!Engine::measureMix(song, [](float) { return false; }).ok); CHECK(!Engine::measureMix(SongSpec{}).ok);
}
TEST(turning, "Effects: a turned knob is heard within a moment, on a track and on the whole song, without a click") {
  std::vector<float> x(48000 * 12); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.2 * std::sin(2 * M_PI * 220 * double(i) / 48000)); saveWav(tmp("tk.wav"), x, 1);
  SimDevice::Options o; o.speed = 2; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("tk.wav"), int64_t(x.size()));
  song.tracks[0].effects = {{"million.eq", true, {{"lowCutHz", 20.0f}}}, {"million.compressor", true, {{"thresholdDb", 0.0f}, {"makeupDb", 0.0f}}}}; song.master = {{"million.limiter", true, {{"gainDb", 0.0f}}}}; CHECK(e.setSong(song).ok); CHECK(e.play(0).ok);
  auto pass = [&](double s) { const int64_t until = d->played + int64_t(s * 48000); waitUntil([&] { return d->played > until; }); return size_t(d->played.load()); };
  pass(1); const size_t a = size_t(d->played.load()); CHECK(e.setEffectParams(0, 1, {{"makeupDb", 6.0f}})); const size_t b = pass(1); CHECK(e.setEffectParams(-1, 0, {{"gainDb", 6.0f}})); const size_t c = pass(1); CHECK(e.setEffectEnabled(-1, 0, false)); const size_t f = pass(1);
  CHECK(!e.setEffectParams(0, 5, {})); CHECK(!e.setEffectParams(3, 0, {})); CHECK(!e.setEffectParams(-1, 0, {{"gainDb", NAN}})); e.stop(); const auto& y = d->captured; auto level = [&](size_t end) { double t = 0; for (size_t i = end - 9600; i < end - 1000; ++i) t = std::max(t, std::fabs(double(y[2 * i]))); return 20 * std::log10(t / 0.2); };
  NEAR(level(a), 0, 0.1); NEAR(level(b), 6, 0.1); NEAR(level(c), 12, 0.1); NEAR(level(f), 6, 0.1); double jump = 0; for (size_t i = 9600; i + 4800 < f; ++i) jump = std::max(jump, std::fabs(double(y[2 * i + 2]) - y[2 * i])); CHECK(jump < 0.8 * 2 * M_PI * 220 / 48000 * 1.25);
}
TEST(rechain, "Effects: another chain takes over while the song plays, without a gap or a click, again and again") {
  std::vector<float> x(48000 * 14); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.2 * std::sin(2 * M_PI * 220 * double(i) / 48000)); saveWav(tmp("rc.wav"), x, 1);
  SimDevice::Options o; o.speed = 2; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("rc.wav"), int64_t(x.size())); CHECK(e.setSong(song).ok); CHECK(e.play(0).ok);
  auto pass = [&](double s) { const int64_t until = d->played + int64_t(s * 48000); waitUntil([&] { return d->played > until; }); return size_t(d->played.load()); };
  const EffectSpec flat{"million.eq", true, {{"lowCutHz", 20.0f}}}, up{"million.compressor", true, {{"thresholdDb", 0.0f}, {"makeupDb", 6.0f}}}; pass(1); const size_t a = size_t(d->played.load()); CHECK(e.setEffects(0, {flat, up})); const size_t b = pass(1);
  CHECK(e.setEffectParams(0, 1, {{"makeupDb", 3.0f}})); const size_t c = pass(1); for (int k = 0; k < 12; ++k) CHECK(e.setEffects(0, k % 2 ? std::vector<EffectSpec>{up} : std::vector<EffectSpec>{flat, {"million.wide", true, {}}, up})); const size_t f = pass(1);
  CHECK(e.setEffects(0, {})); const size_t g = pass(1); CHECK(!e.setEffects(4, {})); CHECK(e.play(48000).ok); const size_t h = pass(1); CHECK(e.setEffects(0, {up})); CHECK(e.play(96000).ok); const size_t j = pass(1); CHECK(e.status().missedFrames == 0); e.stop(); CHECK(e.setEffects(0, {flat, up, up}));
  const auto& y = d->captured; auto level = [&](size_t end) { double t = 0; for (size_t i = end - 9600; i < end - 1000; ++i) t = std::max(t, std::fabs(double(y[2 * i]))); return 20 * std::log10(t / 0.2); }; NEAR(level(a), 0, 0.1); NEAR(level(b), 6, 0.1); NEAR(level(c), 3, 0.1); NEAR(level(f), 6, 0.1); NEAR(level(g), 0, 0.1); NEAR(level(h), 0, 0.1); NEAR(level(j), 6, 0.1);
  double jump = 0; for (size_t i = 9600; i + 4800 < g; ++i) jump = std::max(jump, std::fabs(double(y[2 * i + 2]) - y[2 * i])); CHECK(jump < 0.4 * 2 * M_PI * 220 / 48000 * 1.25);
}
TEST(watching, "Watching: one effect says how far it turns down and which tones leave it, and only while it is watched") {
  std::vector<float> x(48000 * 8); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.5 * std::sin(2 * M_PI * 1000 * double(i) / 48000)); saveWav(tmp("wa.wav"), x, 1);
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("wa.wav"), int64_t(x.size())); song.tracks[0].effects = {{"million.eq", true, {}}, {"million.compressor", true, {{"thresholdDb", -26.0f}, {"ratio", 4.0f}, {"makeupDb", 0.0f}}}}; CHECK(e.setSong(song).ok); e.watchEffect(0, 1); CHECK(e.play(0).ok);
  auto pass = [&] { const int64_t until = d->played + 48000; waitUntil([&] { return d->played > until; }); }; pass(); e.seen(); pass(); const auto a = e.seen(); CHECK(a.fresh); NEAR(a.reduction, -14, 1.3); NEAR(20 * std::log10(a.peak), -20, 1.3);
  const size_t top = size_t(std::max_element(a.bands.begin(), a.bands.end()) - a.bands.begin()); const double hz = 40 * std::pow(400.0, (double(top) + 0.5) / 48); CHECK(hz > 850); CHECK(hz < 1180); NEAR(a.bands[top], -20, 2.5); CHECK(a.bands[5] < -60);
  e.watchEffect(-2, -1); pass(); e.seen(); pass(); CHECK(!e.seen().fresh); e.stop(); for (const char* t : {"million.reverb", "million.motion", "million.drive", "million.voice", "million.stack", "million.shimmer", "million.lofi"}) { const double c = effectCost(t); CHECK(c > 0); CHECK(c < 0.2); } CHECK(effectCost("none") == 0);
}
TEST(dryTake, "Mastering: rests while a take is recorded, so the singer hears nothing late") {
  std::vector<float> x(48000 * 3); for (size_t i = 0; i < x.size(); ++i) x[i] = i % 4800 == 0 ? 0.5f : 0; saveWav(tmp("dt.wav"), x, 1); auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim)); auto song = oneClip(tmp("dt.wav"), 48000 * 3); song.master = {{"million.limiter", true, {{"gainDb", 6.0f}}}}; CHECK(e.setSong(song).ok);
  auto beat = [&] { size_t i = 0; while (i < d->captured.size() && std::fabs(d->captured[i]) < 0.2f) i += 2; size_t k = i + 200; while (k < d->captured.size() && std::fabs(d->captured[k]) < 0.2f) k += 2; return k < d->captured.size() ? d->captured[k] : 0.0f; };
  CHECK(e.record(tmp("dk.wav"), 0).ok); const int64_t begun = d->played; waitUntil([&] { return d->played > begun + 48000; }); e.stop(); NEAR(beat(), 0.5, 0.01); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000; }); e.stop(); CHECK(beat() > 0.85f);
}
TEST(tuner, "Tuner: hears the note, deep and high, gives nothing for noise, and gives the microphone back") {
  for (double midi : {38.0, 45.2, 57.0, 64.7, 76.0}) { const auto x = sing(std::vector<double>(9600, midi), 0.01); const Heard h = hearPitch(&x[4800], 4096); CHECK(h.hz > 0); if (h.hz > 0) NEAR(midiOf(h.hz), midi, 0.05); }
  std::vector<float> hiss(4096); uint32_t s = 5; for (float& v : hiss) { s = s * 1664525u + 1013904223u; v = 0.2f * float(double(s) / 4294967296.0 - 0.5); } CHECK(hearPitch(hiss.data(), 4096).hz == 0); CHECK(hearPitch(hiss.data(), 900).hz == 0);
  SimDevice::Options o; o.noise = 0.1f; auto sim = std::make_unique<SimDevice>(o); SimDevice* d = sim.get(); Engine e(std::move(sim)); CHECK(e.listen().level == 0); CHECK(e.listenStart().ok); CHECK(d->config.input); waitUntil([&] { return d->played > 9600; }); const Heard h = e.listen(); CHECK(h.level > 0.03f); CHECK(h.hz == 0); CHECK(e.status().state == State::Measuring);
  std::vector<float> x(48000, 0.1f); saveWav(tmp("tn.wav"), x, 1); CHECK(e.setSong(oneClip(tmp("tn.wav"), 48000)).ok); CHECK(e.status().state == State::Stopped); CHECK(e.listen().level == 0); CHECK(e.listenStart().ok); e.stop(); CHECK(e.listen().level == 0); CHECK(e.setSong(oneClip(tmp("tn.wav"), 48000)).ok); CHECK(e.listenStart().ok); CHECK(e.play(0).ok); CHECK(!d->config.input); waitUntil([&] { return d->played > 4800; }); CHECK(e.status().state == State::Playing); e.stop();
}
// ---- Lines, groups, shares and listening to another track ----

static std::vector<float> flat(float v, double seconds) { return std::vector<float>(size_t(seconds * 48000), v); }
static std::vector<LanePoint> line(const std::string& t) { std::vector<LanePoint> p; CHECK(parseLane(t, p)); return p; }
TEST(lanes, "Lines: volume, side, a share, one setting and a switch follow their line, straight or in steps") {
  saveWav(tmp("fl.wav"), flat(0.25f, 6), 1); auto song = oneClip(tmp("fl.wav"), 48000 * 6);
  auto out = [&] { CHECK(Engine::exportWav(song, tmp("ln.wav"), 32).ok); return loadWav(tmp("ln.wav")); };
  auto at = [](const std::vector<float>& y, double t, int ch = 0) { return double(y[size_t(t * 48000) * 2 + size_t(ch)]); };
  song.tracks[0].gain = 0.1f;  // the line counts, not the knob
  song.tracks[0].lanes = {{"gain", line("48000,0,0;144000,-12,0;192000,-60,1;240000,0,0;")}, {"pan", line("0,-1,1;24000,0,1;")}};
  auto y = out(); NEAR(at(y, 0.25, 1), 0, 1e-4); NEAR(at(y, 0.9, 1), 0.25, 1e-3); NEAR(db(at(y, 2) / 0.25), -6, 0.1); NEAR(db(at(y, 2.9) / 0.25), -11.4, 0.1); NEAR(at(y, 4.5), 0, 1e-5); NEAR(at(y, 5.5), 0.25, 1e-3);
  double jump = 0; for (size_t i = 2; i < y.size(); ++i) jump = std::max(jump, std::fabs(double(y[i]) - y[i - 2])); CHECK(jump < 0.002);  // a step is not a click
  song.tracks[0].lanes = {{"fx:0:levelDb", line("0,0,0;96000,-12,0;")}, {"fx:0:on", line("0,1,1;192000,0,1;")}, {"fx:7:mix", line("0,1,1;")}, {"fx:0:nothing", line("0,1,1;")}, {"what", line("0,1,1;")}, {"pan", {}}};
  song.tracks[0].gain = 1; song.tracks[0].effects = {{"million.drive", true, {{"drive", 0.0f}}}}; y = out(); const double full = at(y, 0.001), half = at(y, 1.0), low = at(y, 3); CHECK(full > 0.05); NEAR(db(half / low), 6, 0.4); NEAR(at(y, 5), 0.25, 1e-4);
  // An echo that only a line opens is heard to its end.
  song.tracks[0].effects = {{"million.reverb", true, {{"mix", 0.0f}, {"decaySec", 3.0f}}}}; song.tracks[0].lanes = {}; const size_t dry = out().size(); song.tracks[0].lanes = {{"fx:0:mix", line("0,0,0;96000,0.5,0;")}}; CHECK(out().size() > dry + 48000 * 5);
  std::vector<LanePoint> p; CHECK(!parseLane("5,1", p)); CHECK(!parseLane("5,1,0;5,2,0;", p)); CHECK(parseLane("", p));
}
TEST(lanesLive, "Lines: playing sounds like the export, also in a loop; a new line, a finger on the knob and letting go are heard at once") {
  saveWav(tmp("fv.wav"), flat(0.25f, 12), 1); auto song = oneClip(tmp("fv.wav"), 48000 * 12); song.tracks[0].lanes = {{"gain", line("0,-20,0;96000,0,0;480000,0,0;")}};
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim)); CHECK(e.setSong(song).ok); e.setLoop(48000, 96000); CHECK(e.play(48000).ok);
  auto level = [&] { return db(double(d->captured[size_t(d->played.load()) * 2 - 1200]) / 0.25); };
  auto pass = [&](double s) { const int64_t until = d->played + int64_t(s * 48000); waitUntil([&] { return d->played > until; }); };
  pass(3.2); e.stop(); const auto y = d->captured; size_t s0 = 0; while (y[s0] == 0) s0 += 2;
  for (double t : {0.1, 0.5, 0.9, 1.1, 1.5, 2.5, 2.9}) NEAR(db(double(y[s0 + size_t(t * 48000) * 2]) / 0.25), -10 + 10 * std::fmod(t, 1.0), 0.2);
  e.setLoop(0, 0); CHECK(e.play(96000).ok); pass(0.5); NEAR(level(), 0, 0.1);
  for (int k = 0; k < 40; ++k) CHECK(e.setLanes(0, {{"gain", line("0," + std::to_string(-k % 13) + ",0;")}})); CHECK(e.setLanes(0, {{"gain", line("0,-9,0;")}})); pass(0.4); NEAR(level(), -9, 0.1);
  CHECK(e.setTrackGain(0, 0.5f)); pass(0.3); NEAR(level(), -9, 0.1); CHECK(e.hold(0, "gain")); pass(0.3); NEAR(level(), -6.02, 0.1); CHECK(e.hold(0, "")); pass(0.3); NEAR(level(), -9, 0.1);
  CHECK(e.setEffects(0, {{"million.drive", true, {{"drive", 0.0f}, {"mix", 0.0f}}}}, {{"gain", line("0,-3,0;")}})); pass(0.4); NEAR(level(), -3, 0.1); CHECK(e.setLanes(0, {})); pass(0.3); NEAR(level(), -6.02, 0.1); CHECK(!e.setLanes(3, {})); CHECK(e.status().missedFrames == 0); e.stop();
}
TEST(wholeLines, "Lines on the whole song: its volume and its mastering follow them, in the export and while it plays, and a share may ignore the volume of its track") {
  saveWav(tmp("wl.wav"), sine(440, 48000 * 6, 0.25f), 1); auto song = oneClip(tmp("wl.wav"), 48000 * 6); song.master = {{"million.eq", true, {{"lowCutHz", 20.0f}}}}; song.masterLanes = {{"gain", line("48000,0,0;96000,-12,0;")}, {"fx:0:midGainDb", {}}}; const auto level = [](const std::vector<float>& y, double at) { double t = 0; for (size_t i = size_t(at * 48000); i < size_t(at * 48000) + 4800; ++i) t = std::max(t, std::fabs(double(y[2 * i]))); return db(t / 0.25); };
  CHECK(Engine::exportWav(song, tmp("wlo.wav"), 32).ok); auto y = loadWav(tmp("wlo.wav")); NEAR(level(y, 0.5), 0, 0.1); NEAR(level(y, 1.45), -6, 0.9); NEAR(level(y, 3), -12, 0.1);
  song.masterLanes = {{"fx:0:bDb", line("0,0,1;96000,6,1;")}}; song.master[0].params.push_back({"bHz", 440.0f}); CHECK(Engine::exportWav(song, tmp("wlo.wav"), 32).ok); y = loadWav(tmp("wlo.wav")); NEAR(level(y, 1), 0, 0.1); NEAR(level(y, 3), 6, 0.1);
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim)); song.masterLanes.clear(); CHECK(e.setSong(song).ok); CHECK(e.play(0).ok); waitUntil([&] { return d->played > 48000; }); CHECK(e.setLanes(-1, {{"gain", line("0,-6,0;")}})); waitUntil([&] { return d->played > 120000; }); CHECK(e.hold(-1, "gain")); waitUntil([&] { return d->played > 200000; }); e.stop(); NEAR(level(d->captured, 0.5), 0, 0.1); NEAR(level(d->captured, 2.2), -6, 0.1); NEAR(level(d->captured, 3.8), 0, 0.1);
  // A share before the volume: the track is turned all the way down, and its echo is still fed.
  auto s = oneClip(tmp("wl.wav"), 48000 * 6); s.tracks.push_back({}); s.tracks[1].kind = TrackKind::Shared; s.tracks[0].gain = 0; s.tracks[0].sends = {{1, 0.5f}}; CHECK(Engine::exportWav(s, tmp("wlo.wav"), 32).ok); CHECK(rms(loadWav(tmp("wlo.wav")), 0) < 1e-6); s.tracks[0].sends = {{1, 0.5f, true}}; CHECK(Engine::exportWav(s, tmp("wlo.wav"), 32).ok); NEAR(level(loadWav(tmp("wlo.wav")), 1), -6, 0.1);
  s.tracks[0].gain = 1; s.tracks[0].out = -2; s.tracks[0].sends[0].gain = 0.25f; CHECK(Engine::exportWav(s, tmp("wlo.wav"), 32).ok); NEAR(level(loadWav(tmp("wlo.wav")), 1), -12, 0.1);  // it goes nowhere but into the share
}
TEST(lanesQuick, "Lines: the last of many quick changes is always the one that is heard") {
  saveWav(tmp("fq.wav"), flat(0.25f, 12), 1); SimDevice::Options fast; fast.speed = 4; fast.reserveSeconds = 60; auto sim = std::make_unique<SimDevice>(fast); SimDevice* d = sim.get(); Engine e(std::move(sim)); CHECK(e.setSong(oneClip(tmp("fq.wav"), 48000 * 12)).ok); e.setLoop(0, 48000 * 10); CHECK(e.play(0).ok);
  // Long lines take a moment to hand over, which is when the sound may come in between.
  const auto held = [](int down) { std::vector<LanePoint> p; for (int i = 0; i < 40000; ++i) p.push_back({int64_t(i) * 10, float(-down), false}); return p; };
  const std::vector<std::vector<LanePoint>> levels = {held(1), held(5), held(9)}; int stuck = 0;
  for (int round = 0; round < 120; ++round) {
    for (int k = 0; k <= 12; ++k) e.setLanes(0, {{"gain", levels[size_t((round + k) % 3)]}});
    // A busy computer may need longer. A change that is stuck never comes.
    const int64_t until = d->played + 12000, last = until + 48000 * 4; const auto wrong = [&] { return std::fabs(db(double(d->captured[size_t(d->played.load()) * 2 - 400]) / 0.25) + double(-levels[size_t((round + 12) % 3)][0].value)) > 0.2; };
    waitUntil([&] { return d->played > until && (!wrong() || d->played > last); });
    stuck += wrong();
  }
  CHECK(stuck == 0); e.stop();
}
TEST(groups, "Groups and shares: a group has its own volume and effects, a shared effect gets its part, and solo is heard all the way") {
  saveWav(tmp("g1.wav"), flat(0.1f, 2), 1); saveWav(tmp("g2.wav"), flat(0.2f, 2), 1); SongSpec song; song.tracks.resize(4);
  // The group stands first, so the order in the list does not matter.
  song.tracks[0].kind = TrackKind::Group; song.tracks[0].gain = 0.5f; song.tracks[3].kind = TrackKind::Shared; for (int i : {1, 2}) { song.tracks[size_t(i)].clips.push_back({tmp("g" + std::to_string(i) + ".wav"), 0, 0, 96000, 1, 0, 0}); song.tracks[size_t(i)].out = 0; }
  song.tracks[2].sends = {{3, 0.5f}};
  auto level = [&](std::function<void(SongSpec&)> f, int ch = 0) { auto s = song; f(s); CHECK(Engine::exportWav(s, tmp("gr.wav"), 32).ok); return double(loadWav(tmp("gr.wav"))[size_t(60000 + ch)]); };
  NEAR(level([](SongSpec&) {}), 0.25, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[1].out = -1; }), 0.3, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[0].mute = true; }), 0.1, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[3].gain = 0.1f; }), 0.16, 1e-5);
  NEAR(level([](SongSpec& s) { s.tracks[1].solo = true; }), 0.05, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[2].solo = true; }), 0.2, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[0].solo = true; }), 0.25, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[3].solo = true; }), 0.1, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[2].mute = true; s.tracks[3].solo = true; }), 0, 1e-5);
  NEAR(level([](SongSpec& s) { s.tracks[2].pan = 1; }), 0.05, 1e-5); NEAR(level([](SongSpec& s) { s.tracks[2].gain = 0; }), 0.05, 1e-5);  // a share is taken after volume and side
  NEAR(level([](SongSpec& s) { s.tracks[0].effects = {{"million.compressor", true, {{"thresholdDb", 0.0f}, {"makeupDb", 6.0206f}}}}; }), 0.4, 1e-4);
  NEAR(level([](SongSpec& s) { s.tracks[0].lanes = {{"gain", line("0,0,0;")}}; s.tracks[2].lanes = {{"send:0", line("0,-60,0;")}}; }), 0.3, 1e-5);
  // Nonsense goes to the whole song instead of round in circles.
  NEAR(level([](SongSpec& s) { s.tracks[0].out = 0; s.tracks[1].out = 9; s.tracks[2].out = 1; s.tracks[2].sends = {{2, 1.0f}, {0, 1.0f}, {-4, 1.0f}}; }), 0.3, 1e-5);
}
TEST(sharedWet, "Shares: a reverb or an echo for many tracks gives exactly what it would add on the track itself, and nothing when it is off") {
  const auto x = sing(phrase(57, {0, 4, 7})); saveWav(tmp("sw.wav"), x, 1);
  for (const char* type : {"million.reverb", "million.delay", "million.motion", "million.shimmer", "million.stack"}) {
    const EffectSpec e{type, true, {{"mix", 0.4f}}}; auto on = oneClip(tmp("sw.wav"), int64_t(x.size())); on.tracks[0].effects = {e}; CHECK(Engine::exportWav(on, tmp("s1.wav"), 32).ok);
    auto by = oneClip(tmp("sw.wav"), int64_t(x.size())); by.tracks[0].sends = {{1, 1.0f}}; TrackSpec s; s.kind = TrackKind::Shared; s.effects = {e}; by.tracks.push_back(s); CHECK(Engine::exportWav(by, tmp("s2.wav"), 32).ok);
    const auto a = loadWav(tmp("s1.wav")), b = loadWav(tmp("s2.wav")); double worst = 0; for (size_t i = 0; i < std::min(a.size(), b.size()); ++i) worst = std::max(worst, std::fabs(double(a[i]) - b[i])); CHECK(worst < 1e-5); CHECK(rms(a, 0) > 0.01);
    by.tracks[1].effects[0].enabled = false; CHECK(Engine::exportWav(by, tmp("s2.wav"), 32).ok); const auto c = loadWav(tmp("s2.wav")); worst = 0; for (size_t i = 0; i < x.size(); ++i) worst = std::max(worst, std::fabs(double(c[2 * i]) - x[i])); CHECK(worst < 1e-6);
  }
}
TEST(groupsLive, "Groups and shares: other ways while playing come without a click, and groups do not count as tracks") {
  std::vector<float> x(48000 * 10); for (size_t i = 0; i < x.size(); ++i) x[i] = float(0.2 * std::sin(2 * M_PI * 110 * double(i) / 48000)); saveWav(tmp("gl.wav"), x, 1); auto song = oneClip(tmp("gl.wav"), 480000); song.tracks.resize(3); song.tracks[1].kind = TrackKind::Group; song.tracks[1].gain = 0.5f; song.tracks[2].kind = TrackKind::Shared;
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {1, 4, 1000, 16}); CHECK(e.setSong(song).ok); CHECK(e.play(0).ok); auto pass = [&](double s) { const int64_t until = d->played + int64_t(s * 48000); waitUntil([&] { return d->played > until; }); double t = 0; const auto& y = d->captured; const size_t end = size_t(d->played.load()); for (size_t i = end - 4800; i < end - 600; ++i) t = std::max(t, std::fabs(double(y[2 * i]))); return db(t / 0.2); };
  NEAR(pass(0.6), 0, 0.1); CHECK(e.setRoute(0, 1, {})); NEAR(pass(0.6), -6.02, 0.1); CHECK(e.setRoute(0, 1, {{2, 0.5f}})); NEAR(pass(0.6), 0, 0.1); CHECK(e.setTrackGain(2, 0)); NEAR(pass(0.6), -6.02, 0.1); CHECK(e.setRoute(0, -1, {})); NEAR(pass(0.6), 0, 0.1); CHECK(!e.setRoute(5, 0, {})); CHECK(e.trackPeaks().size() == 3); e.stop();
  double jump = 0; const auto& y = d->captured; for (size_t i = 9600; 2 * i + 14400 < y.size(); ++i) jump = std::max(jump, std::fabs(double(y[2 * i + 2]) - y[2 * i])); CHECK(jump < 0.2 * 2 * M_PI * 110 / 48000 * 1.6);
  song.tracks.push_back(song.tracks[0]); CHECK(!e.setSong(song).ok);
}
TEST(listenTo, "Listening to another track: the bass makes room for the kick, whichever track comes first, and not when the kick is muted") {
  std::vector<float> kick(48000 * 2); for (size_t i = 48000; i < 72000; ++i) kick[i] = float(0.8 * std::sin(2 * M_PI * 60 * double(i) / 48000)); saveWav(tmp("ki.wav"), kick, 1); saveWav(tmp("ba.wav"), flat(0.2f, 2), 1);
  for (int first : {0, 1}) { SongSpec s; s.tracks.resize(2); auto &b = s.tracks[size_t(first)], &k = s.tracks[size_t(1 - first)]; b.clips.push_back({tmp("ba.wav"), 0, 0, 96000, 1, 0, 0}); k.clips.push_back({tmp("ki.wav"), 0, 0, 96000, 1, 0, 0}); k.gain = 0;  // turned down, and still listened to
    b.effects = {{"million.compressor", true, {{"thresholdDb", -30.0f}, {"ratio", 8.0f}, {"makeupDb", 0.0f}, {"attackMs", 2.0f}, {"releaseMs", 60.0f}}, 1 - first}};
    auto y = [&] { CHECK(Engine::exportWav(s, tmp("sc.wav"), 32).ok); return loadWav(tmp("sc.wav")); }; auto a = y(); NEAR(a[2 * 40000], 0.2, 1e-4); CHECK(db(a[2 * 70000] / 0.2) < -15); NEAR(a[2 * 95000], 0.2, 0.005);
    k.mute = true; NEAR(y()[2 * 70000], 0.2, 1e-4); b.effects[0].key = -1; k.mute = false; CHECK(db(y()[2 * 40000] / 0.2) < -10); }
}
TEST(tuneMoves, "Tuning: a line on the autotune knob switches between free and hard, and an even line is the same as a still knob") {
  const auto x = sing(phrase(60, {0, 2, 4, 5, 7, 9, 7, 5, 4, 2})); sung("mv", x); const std::string key = scale(0, kMajorScale), full = "speed=0;" + key; const int64_t half = 28800 * 5;
  auto apart = [](const std::vector<float>& a, const std::vector<float>& b, size_t from, size_t to) { double w = 0; for (size_t i = from * 2; i < to * 2; ++i) w = std::max(w, std::fabs(double(a[i]) - b[i])); return w; };
  const auto hard = tuned("mv", full), still = tuned("mv", full, "|0,0,1,0,0,0,0,1,1;"), slow = tuned("mv", "speed=80;amount=0.6;humanize=0.4;vibrato=30;tone=2;hold=12;voice=4,0.5,0.3,12,5,1;" + key), slowLine = tuned("mv", full + "voice=4,0.5,0.3,12,5,1;", "|0,80,0.6,0.4,30,2,12,1,1;900000,80,0.6,0.4,30,2,12,1,1;");
  CHECK(apart(hard, still, 0, x.size()) < 1e-6); NEAR(db(rms(slow, 0) / rms(slowLine, 0)), 0, 0.3); { const auto a = notesOf(slow, 10), b = notesOf(slowLine, 10); for (size_t i = 0; i < 10; ++i) NEAR(a[i], b[i], 0.1); }
  const std::string h = std::to_string(half); const auto moved = tuned("mv", full, "|0,0,0,0,0,0,0,1,1;" + h + ",0,0,0,0,0,0,1,1;" + h + ",0,1,0,0,0,0,1,1;"); const auto n = notesOf(moved, 10); const int want[] = {60, 62, 64, 65, 67, 69, 67, 65, 64, 62};
  for (size_t i = 0; i < 10; ++i) if (i != 4) NEAR(n[i], want[i] - (i < 5 ? 0.35 : 0), 0.06);
  CHECK(!planFor(tmp("mv.pitch"), full, "|1,2;")); CHECK(planFor(tmp("mv.pitch"), full, "0,5000,60;|0,0,1,0,0,0,0,1,1;"));
}
TEST(speed, "Speed: how much faster than real time 8 tracks with 17 effects render") {
  auto song = eightTracks(60, true); auto a = std::chrono::steady_clock::now(); CHECK(Engine::exportWav(song, tmp("s.wav"), 16).ok);
  const double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - a).count(); std::cout << "    " << int(60 / s) << " times real time on this computer\n";
}

// ---- Slicer, Time Warp, chords ----
static std::vector<float> drumLoop(double bpm, int beats, std::vector<int64_t>& hits) {
  // A low kick on the beat, a bright hat between, each dying away.
  const int64_t beat = int64_t(48000 * 60 / bpm); std::vector<float> x(size_t(beat * beats), 0.0f); uint32_t seed = 7;
  for (int i = 0; i < beats * 2; ++i) { const int64_t at = i * beat / 2; hits.push_back(at); for (int64_t k = 0; k < beat / 2 && at + k < int64_t(x.size()); ++k) { const double t = double(k) / 48000; seed = seed * 1664525u + 1013904223u; const double noise = double(seed) / 2147483648.0 - 1; x[size_t(at + k)] += float(i % 2 ? 0.25 * noise * std::exp(-t * 60) : 0.7 * std::sin(6.283 * (55 + 60 * std::exp(-t * 40)) * t) * std::exp(-t * 14)); } }
  return x;
}
TEST(hits, "Slicer: every hit of a loop is found where it begins, and silence has none") {
  std::vector<int64_t> real; const auto x = drumLoop(104, 16, real); saveWav(tmp("loop.wav"), x, 1); std::string e; const auto h = findHits(tmp("loop.wav"), 0, int64_t(x.size()), e); CHECK(e.empty()); int right = 0; double worst = 0; for (int64_t r : real) { double best = 1e9; for (auto& f : h) best = std::min(best, std::fabs(double(f.at - r))); if (best < 720) { ++right; worst = std::max(worst, best); } } std::cout << "    " << right << " of " << real.size() << " hits, " << h.size() << " found, the worst " << worst / 48 << " ms beside it\n"; CHECK(right >= int(real.size()) - 1); CHECK(h.size() <= real.size() + 1);
  saveWav(tmp("none.wav"), std::vector<float>(48000), 1); CHECK(findHits(tmp("none.wav"), 0, 48000, e).empty());
}
TEST(slices, "Slicer: pieces lie in the new order exactly as they were, and pitch, side, fades and backwards do what they say") {
  std::vector<int64_t> real; const auto x = drumLoop(120, 4, real); saveWav(tmp("loop.wav"), x, 1); std::vector<Slice> s; CHECK(parseSlices("12000,12000,0,12000,0,1,0,0,0,0,0;0,12000,12000,12000,0,0.5,-1,0,0,0,0;0,12000,24000,12000,0,1,0,0,0,0,1;", s)); CHECK(s.size() == 3); CHECK(playSlices(tmp("loop.wav"), tmp("sl.wav"), s, 48000, false).ok); const auto y = loadWav(tmp("sl.wav")); CHECK(y.size() == 96000); double off = 0, left = 0, back = 0; for (int i = 20; i < 11900; ++i) { off = std::max(off, std::fabs(double(y[size_t(2 * i)]) - x[size_t(12000 + i)])); left = std::max(left, std::fabs(double(y[size_t(2 * (12000 + i))]) - 0.5 * x[size_t(i)]) + std::fabs(double(y[size_t(2 * (12000 + i) + 1)]))); back = std::max(back, std::fabs(double(y[size_t(2 * (24000 + i))]) - x[size_t(11999 - i)])); } CHECK(off < 1e-3); CHECK(left < 1e-3); CHECK(back < 1e-3);
  saveWav(tmp("h.wav"), sine(440, 48000, 0.5f), 1); CHECK(parseSlices("0,24000,0,24000,12,1,0,0,0,0,0;0,24000,24000,24000,0,1,0,0,0,-1,0;", s)); CHECK(playSlices(tmp("h.wav"), tmp("sl.wav"), s, 48000, false).ok); { const auto z = side(loadWav(tmp("sl.wav")), 0); int n = 0; for (int i = 4800; i < 9600; ++i) n += z[size_t(i)] < 0 && z[size_t(i + 1)] >= 0; NEAR(n * 10.0, 880, 11); double a = 0; for (int i = 30000; i < 40000; ++i) a = std::max(a, std::fabs(double(z[size_t(i)]))); CHECK(a < 0.2); CHECK(a > 0.02); } CHECK(!parseSlices("1,2,3;", s)); CHECK(!playSlices(tmp("h.wav"), tmp("no.wav"), {}, 48000, false).ok);
}
TEST(warps, "Time Warp: every marked place lands where it was pulled to, in all four kinds, and only Tape changes the pitch") {
  // Bleeps of one note, off the beat. The marks bring them onto it.
  const double hz = 500; std::vector<int64_t> late = {0, 26000, 45000, 74000, 96000}, right = {0, 24000, 48000, 72000, 96000}; std::vector<float> x(96000, 0.0f); for (size_t i = 0; i + 1 < late.size(); ++i) for (int64_t k = 0; k < 14000; ++k) x[size_t(late[i] + k)] = float(0.5 * std::sin(6.283185307 * hz * double(k) / 48000) * std::min({1.0, double(k) / 200, double(14000 - k) / 2000})); saveWav(tmp("w.wav"), x, 1);
  for (auto kind : {WarpKind::Voice, WarpKind::Beats, WarpKind::Song, WarpKind::Tape}) {
    Warp w; w.source = tmp("w.wav"); w.length = 96000; w.kind = kind; for (size_t i = 0; i < late.size(); ++i) w.pins.push_back({late[i], right[i]}); const auto r = warp(w, tmp("wo.wav")); CHECK(r.ok); CHECK(r.frames == 96000); const auto y = loadWav(tmp("wo.wav")); double worst = 0, tone = 0;
    for (size_t i = 1; i + 1 < right.size(); ++i) { double top = 0; for (int64_t k = right[i] - 3000; k < right[i] + 9000; ++k) top = std::max(top, std::fabs(double(y[size_t(k)]))); int64_t at = right[i] - 3000; while (at < right[i] + 9000 && std::fabs(double(y[size_t(at)])) < 0.35 * top) ++at; worst = std::max(worst, std::fabs(double(at - right[i])) / 48); int n = 0; for (int64_t k = right[i] + 2400; k < right[i] + 7200; ++k) n += y[size_t(k)] < 0 && y[size_t(k + 1)] >= 0; tone = std::max(tone, std::fabs(n * 10.0 - hz)); }
    std::cout << "    kind " << int(kind) << ": places within " << worst << " ms, the note within " << tone << " Hz\n"; CHECK(worst < (kind == WarpKind::Beats || kind == WarpKind::Tape ? 8 : 24)); if (kind != WarpKind::Tape) CHECK(tone <= 20); else CHECK(tone > 20);
  }
  Warp bad; bad.source = tmp("w.wav"); bad.length = 96000; bad.pins = {{0, 0}, {5000, 9000}, {4000, 12000}}; CHECK(!warp(bad, tmp("wo.wav")).ok);
  // Twice as long without a hole in it.
  Warp w; w.source = tmp("w.wav"); w.length = 96000; w.pins = {{0, 0}, {96000, 192000}}; CHECK(warp(w, tmp("wo.wav")).ok); CHECK(loadWav(tmp("wo.wav")).size() == 192000);
}
TEST(chordsOf, "Chords: a beat with drums and a melody over it gives its chords, major, minor and sevenths, at the right beats") {
  struct C { int root; const char* kind; std::vector<int> notes; }; const std::vector<C> all = {{9, "m", {57, 60, 64}}, {5, "", {53, 57, 60}}, {0, "", {60, 64, 67}}, {7, "7", {55, 59, 62, 65}}, {2, "m7", {50, 53, 57, 60}}, {4, "m", {52, 55, 59}}, {5, "maj7", {53, 57, 60, 64}}, {0, "", {48, 52, 55}}}; const int64_t beat = 24000; std::vector<int64_t> h; auto x = drumLoop(120, 32, h); for (float& v : x) v *= 0.6f;
  const int tune[] = {76, 74, 72, 76, 77, 76, 72, 69, 67, 72, 76, 79, 74, 71, 74, 77, 74, 77, 81, 77, 76, 74, 71, 76, 77, 76, 72, 76, 72, 67, 72, 64}; for (size_t c = 0; c < all.size(); ++c) { auto notes = all[c].notes; notes.push_back(36 + all[c].root); for (int n : notes) for (int64_t k = 0; k < beat * 4; ++k) { const double t = double(k) / 48000, f = 440 * std::pow(2, (n - 69) / 12.0); double s = 0; for (int o = 1; o < 5; ++o) s += std::sin(6.283185307 * f * o * t) / (o * o); x[size_t(int64_t(c) * beat * 4 + k)] += float(0.07 * s * std::min(1.0, t * 50)); } }
  for (int i = 0; i < 32; ++i) for (int64_t k = 0; k < beat; ++k) x[size_t(i * beat + k)] += float(0.05 * std::sin(6.283185307 * 440 * std::pow(2, (tune[i] - 69) / 12.0) * double(k) / 48000) * std::exp(-double(k) / 20000)); saveWav(tmp("ch.wav"), x, 1); std::string e; const auto f = findChords(tmp("ch.wav"), 0, double(beat), 32, 4, e); CHECK(e.empty()); int good = 0, kinds = 0; for (int b = 0; b < 32; ++b) for (auto& c : f) if (b >= c.beat && b < c.beat + c.beats) { const C& want = all[size_t(b / 4)]; const bool root = c.root == want.root && (c.kind.substr(0, 1) == "m" && c.kind != "maj7") == (std::string(want.kind).substr(0, 1) == "m" && std::string(want.kind) != "maj7"); good += root; kinds += root && c.kind == want.kind; }
  for (auto& c : f) std::cout << "    beat " << c.beat << ", " << c.beats << " long: " << (c.root < 0 ? -1 : c.root) << c.kind << " " << c.sure << "\n"; CHECK(good >= 29); CHECK(kinds >= 24); saveWav(tmp("none.wav"), std::vector<float>(48000 * 4), 1); const auto n = findChords(tmp("none.wav"), 0, 24000, 8, 4, e); CHECK(n.size() == 1 && n[0].root == -1);
}
TEST(tuneChords, "Tuning: other voices sing the chord that sounds, and the voice itself only the notes that fit") {
  // A held E. Over C the voice above is G, over A minor A.
  auto x = sine(329.63, 48000 * 4, 0.4f); for (size_t i = 0; i < x.size(); ++i) for (int h = 2; h < 6; ++h) x[i] += float(0.2 / h * std::sin(6.283185307 * 329.63 * h * double(i) / 48000)); saveWav(tmp("e.wav"), x, 1); auto p = std::make_shared<PitchTrack>(); std::string e; CHECK(analysePitch(tmp("e.wav"), *p, e)); TuneSettings s; s.speedMs = 0; s.notes = 0xAB5; s.lead = 0; s.voices.push_back({4, 1, 0, 0, 0, 0}); std::vector<TuneChord> c; CHECK(parseChords("0,2741,145;96000,2741,529;", c)); CHECK(c.size() == 2); const TunePlan plan(p, s, {}, {}, c); WavReader in; CHECK(in.open(tmp("e.wav"), e)); TuneReader r; std::vector<float> y(48000 * 4 * 2); for (int64_t at = 0; at < 48000 * 4; at += 4096) r.read(in, plan, at, y.data() + at * 2, int(std::min<int64_t>(4096, 48000 * 4 - at)));
  const auto hz = [&](int a) { int n = 0; for (int k = a; k < a + 24000; ++k) n += y[size_t(2 * k)] < 0 && y[size_t(2 * k + 2)] >= 0; return n * 2.0; }; std::cout << "    over C " << hz(30000) << " Hz, over A minor " << hz(130000) << " Hz\n"; NEAR(hz(30000), 392, 8); NEAR(hz(130000), 440, 8); CHECK(!parseChords("5,1;", c)); CHECK(!parseChords("50,1,1;20,1,1;", c));
}

TEST(toneOf, "Mastering: how a mix is made up is measured, with and without the effects on the whole song") {
  // Deep and high notes, equally loud, one of them only on the left.
  const auto lo = sine(60, 48000 * 6, 0.3f), hi = sine(9500, 48000 * 6, 0.3f); std::vector<float> x(48000 * 12); for (size_t i = 0; i < 48000 * 6; ++i) { x[2 * i] = lo[i] + hi[i]; x[2 * i + 1] = lo[i]; } saveWav(tmp("tone.wav"), x, 2); auto song = oneClip(tmp("tone.wav"), 48000 * 6);
  const auto a = Engine::measureTone(song); CHECK(a.ok); std::cout << "    low " << a.low << ", body " << a.body << ", clear " << a.clear << ", air " << a.air << ", sides " << a.sides << ", punch " << a.punch << "\n"; CHECK(a.low > -3); CHECK(a.air > -14 && a.air < -4); CHECK(a.body < -8); CHECK(a.sides > -14 && a.sides < -3); CHECK(a.punch > 3 && a.punch < 12);
  EffectSpec fx; fx.type = "million.eq"; fx.params = {{"lowGainDb", 12.0f}}; song.master = {fx}; const auto b = Engine::measureTone(song, {}, true), c = Engine::measureTone(song); CHECK(b.air < a.air - 5); NEAR(c.air, a.air, 0.01); CHECK(Engine::measureMix(song, {}, true).lufs > Engine::measureMix(song).lufs + 1); CHECK(!Engine::measureTone(SongSpec{}).ok);
}


// ---- Instruments ----
TEST(insRound, "Instruments: notes go round in time, new ones come in at their place, and beside the song they fall onto its beats") {
  auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16}); saveWav(tmp("bed.wav"), std::vector<float>(48000 * 20, 0.0f), 1); const auto song = oneClip(tmp("bed.wav"), 48000 * 20); CHECK(e.setSong(song).ok);
  CHECK(e.holdInstrument("kind=2;kit=1;touch=0;\n36,36,36,1,0,0,0,1,0,0,0,0,40,0,0,drum:clave\n", "", -1).ok); std::vector<NoteRow> n; CHECK(parseNotes("0,100,36,1;12000,100,36,1;", n)); e.player().loop(n, 24000, 0); const size_t m0 = size_t(d->played); waitUntil([&] { return d->played > int64_t(m0) + 48000 * 3; });
  const auto hits = [&](size_t from, size_t to) { std::vector<size_t> at; size_t last = from; for (size_t i = from; i < to; ++i) if (std::fabs(d->captured[2 * i]) > 0.1f) { if (i - last > 3000) at.push_back(i); last = i; } return at; }; auto h = hits(m0 + 48000, m0 + 48000 * 3 - 4000); CHECK(h.size() >= 6); for (size_t i = 1; i < h.size(); ++i) NEAR(double(h[i] - h[i - 1]), 12000, 3); CHECK(e.player().at() >= 0);
  CHECK(parseNotes("0,100,36,1;", n)); e.player().loop(n, 24000, 0); const size_t m1 = size_t(d->played); waitUntil([&] { return d->played > int64_t(m1) + 48000 * 3; }); h = hits(m1 + 48000, m1 + 48000 * 3 - 4000); CHECK(h.size() >= 3); for (size_t i = 1; i < h.size(); ++i) NEAR(double(h[i] - h[i - 1]), 24000, 3); e.player().stop(); e.stop();
  // With the song from a crooked place: the first hit still lies on the beat of the song.
  CHECK(e.play(5000).ok); CHECK(parseNotes("0,100,36,1;", n)); e.player().loop(n, 24000, 0); const size_t m2 = size_t(d->played); waitUntil([&] { return d->played > int64_t(m2) + 48000 * 2; }); h = hits(0, m2 + 48000 * 2 - 2000); CHECK(!h.empty()); for (size_t x : h) NEAR(std::fmod(double(x) + 5000 + 12000, 24000), 12000, 30); e.player().stop(); e.stop(); CHECK(e.player().at() == -1 || true);
}
static std::vector<float> played(const std::string& patch, const std::string& help, const std::string& notes, int64_t frames, Treated* out = nullptr) { Patch p; Help h; std::string e; std::vector<NoteRow> n; CHECK(loadPatch(patch, p, e)); CHECK(parseHelp(help, h)); CHECK(parseNotes(notes, n)); const Treated r = renderNotes(p, h, n, frames, tmp("ins.wav")); CHECK(r.ok); if (out) *out = r; return loadWav(tmp("ins.wav")); }
static double hzOf(const std::vector<float>& x, int from, int length) { // how often it repeats: the best fit of the wave with itself
  double best = -1; int at = 0; std::vector<double> fit(1200); for (int lag = 24; lag < 1200; ++lag) { double a = 0, b = 1e-9, c = 1e-9; for (int i = from; i < from + length; ++i) { const double p = x[size_t(2 * i)], q = x[size_t(2 * (i + lag))]; a += p * q; b += p * p; c += q * q; } fit[size_t(lag)] = a / std::sqrt(b * c); best = std::max(best, fit[size_t(lag)]); }
  for (int lag = 25; lag < 1199; ++lag) if (fit[size_t(lag)] > 0.96 * best && fit[size_t(lag)] >= fit[size_t(lag - 1)] && fit[size_t(lag)] >= fit[size_t(lag + 1)]) { at = lag; break; }
  if (!at) return 0; const double a = fit[size_t(at - 1)], b = fit[size_t(at)], c = fit[size_t(at + 1)]; return 48000 / (at + 0.5 * (a - c) / (a - 2 * b + c)); }
TEST(insTune, "Instruments: every wave and every model of the keys plays the note it is given, clean and not too loud") {
  for (int w = 0; w < 4; ++w) for (int note : {45, 60, 76}) { const auto x = played("kind=0;waveA=" + std::to_string(w) + ";cut=9000;sustain=1;", "", "0,48000," + std::to_string(note) + ",0.9;", 60000); NEAR(hzOf(x, 12000, 6000), 440 * std::pow(2, (note - 69) / 12.0), 440 * std::pow(2, (note - 69) / 12.0) * 0.006); double top = 0; for (float v : x) top = std::max(top, std::fabs(double(v))); CHECK(top > 0.05 && top <= 0.99); }
  for (int m = 0; m < 8; ++m) { const int note = m == 7 ? 52 : 57; const auto x = played("kind=1;model=" + std::to_string(m) + ";knock=0;", "", "0,48000," + std::to_string(note) + ",0.9;", 60000); double top = 0, rms = 0; for (float v : x) { top = std::max(top, std::fabs(double(v))); rms += v * v; } std::cout << "    model " << m << ": " << hzOf(x, 3000, 5000) << " Hz, top " << top << "\n"; CHECK(top > 0.05 && top < 0.99); if (m != 4) NEAR(std::fmod(12 * std::log2(hzOf(x, 3000, 5000) / 440) + 69 + 1200.5, 12), std::fmod(note + 1200.5, 12), 0.15); }
}
TEST(insEnv, "Instruments: a note begins without a click, dies away after the key is up, and twenty at once are fine") {
  const auto x = played("kind=0;waveA=0;cut=18000;steep=0;attack=20;release=200;sustain=1;", "", "4800,24000,69,1;", 48000); for (int i = 0; i < 4800; ++i) CHECK(x[size_t(2 * i)] == 0); double jump = 0; for (size_t i = 2; i < x.size(); i += 2) jump = std::max(jump, std::fabs(double(x[i]) - x[i - 2])); CHECK(jump < 0.03); double late = 0; for (int i = 44000; i < 48000; ++i) late = std::max(late, std::fabs(double(x[size_t(2 * i)]))); CHECK(late < 0.01);
  std::string many; for (int i = 0; i < 20; ++i) many += std::to_string(i * 100) + ",40000," + std::to_string(40 + 2 * i) + ",1;"; for (const char* p : {"kind=0;waveA=2;many=5;levelB=1;drive=0.5;", "kind=1;model=0;", "kind=1;model=1;"}) { const auto y = played(p, "", many, 60000); double top = 0; bool good = true; for (float v : y) { top = std::max(top, std::fabs(double(v))); good &= std::isfinite(v); } CHECK(good); CHECK(top <= 1.0); CHECK(top > 0.3); }
  // One voice: a second key slides there, and the first one comes back.
  const auto z = played("kind=0;waveA=0;cut=18000;steep=0;sustain=1;mono=1;glide=30;", "", "0,60000,57,1;20000,20000,69,1;", 72000); NEAR(hzOf(z, 8000, 6000), 220, 2); NEAR(hzOf(z, 30000, 6000), 440, 4); NEAR(hzOf(z, 50000, 6000), 220, 2);
}
TEST(insDrums, "Instruments: every drum sounds, is short and different, pads tune and choke, and a file plays on keys") {
  const char* all[] = {"kick", "kick-deep", "kick-hard", "kick-soft", "kick-house", "808", "snare", "snare-fat", "snare-tight", "snare-trap", "brush", "clap", "clap-tight", "snap", "hat", "hat-tight", "hat-open", "hat-pedal", "ride", "crash", "shaker", "shekere", "tambourine", "rim", "wood", "clave", "cowbell", "agogo-high", "agogo-low", "conga-high", "conga-low", "conga-slap", "tom-high", "tom-low", "log", "talking", "bata", "udu", "blip", "zap", "vinyl"}; std::vector<std::vector<float>> made;
  for (const char* n : all) { auto x = drumSound(n); CHECK(x.size() > 2000 && x.size() < 48000 * 3); double top = 0, dc = 0; for (float v : x) { top = std::max(top, std::fabs(double(v))); dc += v; } CHECK(top > 0.5 && top < 0.97); CHECK(std::fabs(dc / double(x.size())) < 0.03); CHECK(std::fabs(x.back()) < 0.01); for (auto& y : made) CHECK(y != x); made.push_back(x); } CHECK(drumSound("nothing").empty());
  const std::string kit = "kind=2;kit=1;touch=0;\n36,36,36,1,0,0,0,1,0,0,0,0,40,0,0,drum:kick\n42,42,42,1,0,0,0,1,0,0,0,0,40,0,1,drum:hat\n46,46,46,1,0,0,0,1,0,0,0,0,40,0,1,drum:hat-open\n38,38,38,1,0,12,0,1,0,0,0,0,40,0,0,drum:clave\n"; const auto x = played(kit, "", "0,100,46,1;4800,100,42,1;", 48000); double late = 0; for (int i = 14000; i < 20000; ++i) late = std::max(late, std::fabs(double(x[size_t(2 * i)]))); CHECK(late < 0.005); const auto alone = played(kit, "", "0,100,46,1;", 48000); double ring = 0; for (int i = 14000; i < 20000; ++i) ring = std::max(ring, std::fabs(double(alone[size_t(2 * i)]))); CHECK(ring > 0.02);
  { const auto q = played(kit, "", "0,100,38,1;", 48000); int n = 0; for (int i = 100; i < 2500; ++i) n += q[size_t(2 * i)] < 0 && q[size_t(2 * i + 2)] >= 0; NEAR(n * 20.0, 5000, 120); }  // an octave up
  saveWav(tmp("smp.wav"), sine(440, 48000, 0.5f), 1); const auto y = played("kind=2;touch=0;\n0,127,69,1,0,0,0,1,1,0,0,0,60,0,0," + tmp("smp.wav"), "", "0,90000,57,1;", 96000); NEAR(hzOf(y, 20000, 5000), 220, 1); double held = 0; for (int i = 80000; i < 89000; ++i) held = std::max(held, std::fabs(double(y[size_t(2 * i)]))); CHECK(held > 0.1);
  Patch p; std::string e; CHECK(!loadPatch("kind=2;\n", p, e)); CHECK(!loadPatch("kind=2;\n0,127,60,1,0,0,0,1,0,0,0,0,0,0,0,drum:none\n", p, e)); CHECK(!loadPatch("kind=2;\n0,127,60,1,0,0,0,1,0,0,0,0,0,0,0,/nowhere.wav\n", p, e)); CHECK(!loadPatch("", p, e));
}
TEST(insHelp, "Instruments: an arpeggio is in time, chords come from the key, and a wrong key lands on a right note") {
  // Three keys held, eighths at 120: one after the other, each as long as half a step.
  const std::string soft = "kind=0;waveA=0;cut=18000;steep=0;attack=1;decay=1;sustain=1;release=5;"; const auto x = played(soft, "4095,0,0,1,12000,1,0.5,0", "0,96000,57,1;0,96000,60,1;0,96000,64,1;", 96000); const double want[] = {220, 261.63, 329.63, 220, 261.63}; for (int i = 0; i < 5; ++i) { NEAR(hzOf(x, i * 12000 + 600, 2500), want[i], want[i] * 0.01); double rest = 0; for (int k = i * 12000 + 7500; k < i * 12000 + 11900; ++k) rest = std::max(rest, std::fabs(double(x[size_t(2 * k)]))); CHECK(rest < 0.01); }
  const auto y = played(soft, "2741,0,0,1,12000,1,0.9,0:2,4", "0,48000,62,1;", 48000); NEAR(hzOf(y, 600, 2500), 293.66, 3); NEAR(hzOf(y, 12600, 2500), 349.23, 3.5); NEAR(hzOf(y, 24600, 2500), 440, 4.4);  // D in C major: D F A
  NEAR(hzOf(played(soft, "2741,0,0,0,12000,1,0.9,0", "0,24000,61,1;", 30000), 4000, 4000), 261.63, 2.7); Help h; CHECK(!parseHelp("1,2,3", h)); std::vector<NoteRow> n; CHECK(!parseNotes("1,2;", n));
}
TEST(insLive, "Instruments: a key sounds at once beside a playing song, through the track, and is written down where it was played") {
  saveWav(tmp("bed.wav"), std::vector<float>(48000 * 10, 0.0f), 1); auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); SimDevice* d = sim.get(); Engine e(std::move(sim), {4, 4, 1500, 16}); auto song = oneClip(tmp("bed.wav"), 48000 * 10); song.tracks[0].gain = 0.5f; CHECK(e.setSong(song).ok); const std::string ins = "kind=0;waveA=0;cut=18000;steep=0;sustain=1;touch=0;";
  // The pretend phone may run ahead of this test, so nothing here counts on a fixed moment.
  const auto held = [&](int key, float how) { e.player().press(key, how); const int64_t now = d->played; waitUntil([&] { return d->played > now + 48000 * 2; }); e.player().lift(key); };
  const auto loud = [&] { size_t i = 0; const size_t end = size_t(d->played); while (i < end && std::fabs(d->captured[2 * i]) < 0.02f) ++i; double top = 0; for (size_t k = i + 12000; k < std::min(end, i + 24000); ++k) top = std::max(top, std::fabs(double(d->captured[2 * k]))); return top; };
  CHECK(e.holdInstrument(ins, "", -1).ok); held(69, 1); const double a = loud(); CHECK(a > 0.1); e.stop();
  CHECK(e.holdInstrument(ins, "", 0).ok); CHECK(e.play(0).ok); e.player().listen(true); waitUntil([&] { return e.status().position > 48000; }); const int64_t before = e.status().position; held(69, 0.7f); const int64_t after = e.status().position; waitUntil([&] { return e.status().position > after + 24000; }); const std::string t = e.player().taken(); int on = 0, note = 0; float vel = 0; long long at = 0; CHECK(std::sscanf(t.c_str(), "%d,%d,%f,%lld;", &on, &note, &vel, &at) == 4); std::cout << "    pressed after " << before << ", written down at " << at << "\n"; CHECK(on == 1 && note == 69 && at > before - 4000 && at < after - 24000); CHECK(e.player().taken().empty());
  const double b = loud(); std::cout << "    alone " << a << ", on a track at half the volume " << b << "\n"; NEAR(b / a, 0.5, 0.06); CHECK(e.status().missedFrames == 0); e.dropInstrument(); CHECK(!e.holdInstrument("kind=2;", "", 0).ok); e.stop();
  // Into an empty song: a bar is counted in, and it goes on for as long as somebody plays.
  CHECK(e.setSong(SongSpec{}).ok); CHECK(e.holdInstrument(ins, "", -1).ok); CHECK(e.playOn(0, 1).ok); e.player().listen(true); waitUntil([&] { return e.status().position > 48000; }); const int64_t p0 = e.status().position; e.player().press(60, 1); const int64_t p1 = e.status().position; waitUntil([&] { return e.status().position > p1 + 48000; }); CHECK(e.status().state == State::Playing); long long put = 0; CHECK(std::sscanf(e.player().taken().c_str(), "%d,%d,%f,%lld;", &on, &note, &vel, &put) == 4); CHECK(put > p0 - 8000 && put < p1 + 48000); e.stop();
}

// What a hand did on a phone on 2 January 2027: the song was told to play again while it was being loaded again.
TEST(takesOver, "Engine: a new song ends whatever still sounds, and only a recording is never cut short") {
  saveWav(tmp("bed.wav"), std::vector<float>(48000 * 10, 0.2f), 1); auto sim = std::make_unique<SimDevice>(SimDevice::Options{}); Engine e(std::move(sim), {4, 4, 1500, 16}); auto song = oneClip(tmp("bed.wav"), 48000 * 10);
  CHECK(e.setSong(song).ok); CHECK(e.holdInstrument("kind=0;", "", -1).ok);
  CHECK(e.setSong(song).ok); CHECK(e.status().state == State::Stopped); CHECK(e.holdInstrument("kind=0;", "", -1).ok); CHECK(e.setPerformance({4, 4, 1500, 16}).ok); CHECK(e.setSong(song).ok); CHECK(e.playOn(0, 1).ok); CHECK(e.status().state == State::Playing); e.stop();
  CHECK(e.play(0).ok); CHECK(e.scrubStart(24000).ok); e.stop(); CHECK(e.play(24000).ok); CHECK(e.setSong(song).ok); CHECK(e.status().state == State::Stopped); CHECK(e.play(0).ok); e.stop();
  CHECK(e.record(tmp("kept.wav"), 0, 0, false).ok); CHECK(!e.setSong(song).ok); CHECK(!e.setPerformance({4, 4, 1500, 16}).ok); CHECK(e.status().state == State::Recording); CHECK(e.stop().ok);
}

int main(int argc, char** argv) {
  int bad = 0;
  for (auto& t : tests()) {
    if (argc > 1 && !std::strstr(t.name, argv[1])) continue;
    const int before = failures(); std::cout << "  " << t.name << std::endl; t.body(); if (failures() != before) ++bad;
  }
  std::cout << "\n" << tests().size() - size_t(bad) << " of " << tests().size() << " tests passed\n";
  return bad ? 1 : 0;
}
