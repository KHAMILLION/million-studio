// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Bridge between Kotlin and the engine. Results travel as short JSON texts,
// so neither side needs to know the other's memory layout.
#include <jni.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <memory>
#include <mutex>
#include <string>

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
#include "mp3_export.h"
#include "oboe_device.h"

using namespace million;

namespace {
Engine& engine() {
  // Lives as long as the app process. Never destroyed on purpose: Android may
  // still deliver a late audio callback while the process shuts down.
  static Engine* e = new Engine(std::make_unique<OboeDevice>());
  return *e;
}
std::atomic<float> g_exportProgress{0};
std::atomic<bool> g_exportCancel{false};
std::atomic<int> g_treat{0};
std::atomic<float> g_treatProgress{0}, g_pitchProgress{0};
bool exportStep(float f) { g_exportProgress = f; return !g_exportCancel.load(); }

std::string text(JNIEnv* env, jstring s) {
  if (!s) return {};
  const char* c = env->GetStringUTFChars(s, nullptr);
  std::string out = c ? c : "";
  if (c) env->ReleaseStringUTFChars(s, c);
  return out;
}

class Json {
 public:
  Json& add(const char* k, const std::string& v) {
    key(k); s_ += '"';
    for (char ch : v) {
      if (ch == '"' || ch == '\\') { s_ += '\\'; s_ += ch; }
      else if (static_cast<unsigned char>(ch) < 0x20) s_ += ' ';
      else s_ += ch;
    }
    s_ += '"';
    return *this;
  }
  Json& add(const char* k, const char* v) { return add(k, std::string(v)); }
  Json& add(const char* k, bool v) { key(k); s_ += v ? "true" : "false"; return *this; }
  Json& add(const char* k, int64_t v) { key(k); s_ += std::to_string(v); return *this; }
  Json& add(const char* k, int v) { return add(k, int64_t(v)); }
  Json& add(const char* k, double v) {
    char b[40]; std::snprintf(b, sizeof b, "%.6g", std::isfinite(v) ? v : 0.0);
    for (char* c = b; *c; ++c) if (*c == ',') *c = '.';
    key(k); s_ += b; return *this;
  }
  jstring done(JNIEnv* env) { return env->NewStringUTF((s_ + "}").c_str()); }
 private:
  void key(const char* k) { if (s_.size() > 1) s_ += ','; s_ += '"'; s_ += k; s_ += "\":"; }
  std::string s_ = "{";
};
jstring result(JNIEnv* env, const Result& r) { return Json().add("ok", r.ok).add("error", r.error).done(env); }
const char* name(State s) {
  switch (s) {
    case State::Stopped: return "stopped";
    case State::Playing: return "playing";
    case State::Recording: return "recording";
    case State::Measuring: return "measuring";
    case State::Ended: return "ended";
    case State::DeviceLost: return "deviceLost";
  }
  return "stopped";
}
SongSpec* song(jlong p) { return reinterpret_cast<SongSpec*>(p); }
WavReader* reader(jlong p) { return reinterpret_cast<WavReader*>(p); }
ImportWriter* writer(jlong p) { return reinterpret_cast<ImportWriter*>(p); }
}  // namespace

#define FN(ret, name) extern "C" JNIEXPORT ret JNICALL Java_studio_million_engine_Native_##name

// ---- Building a song ----
FN(jlong, songNew)(JNIEnv*, jobject, jfloat masterGain, jdouble bpm, jint beatsPerBar, jfloat click) {
  auto* s = new SongSpec; s->masterGain = masterGain; s->bpm = bpm; s->beatsPerBar = beatsPerBar; s->click = click;
  return reinterpret_cast<jlong>(s);
}
FN(void, songFree)(JNIEnv*, jobject, jlong p) { delete song(p); }
FN(void, songTrack)(JNIEnv*, jobject, jlong p, jfloat gain, jfloat pan, jboolean mute, jboolean solo) {
  TrackSpec t; t.gain = gain; t.pan = pan; t.mute = mute; t.solo = solo;
  song(p)->tracks.push_back(std::move(t));
}
// `kind`: 0 sound, 1 a group, 2 a shared effect. `lanes` as in setLanes.
FN(void, songRoute)(JNIEnv* env, jobject, jlong p, jint kind, jint out, jstring sends, jstring lanes);
FN(void, songClip)(JNIEnv* env, jobject, jlong p, jstring path, jlong start, jlong sourceStart, jlong length,
                   jfloat gain, jlong fadeIn, jlong fadeOut, jint inShape, jint outShape) {
  song(p)->tracks.back().clips.push_back({text(env, path), start, sourceStart, length, gain, fadeIn, fadeOut, {}, {}, inShape, outShape});
}
FN(void, songEffect)(JNIEnv* env, jobject, jlong p, jstring type, jboolean enabled, jint key) {
  EffectSpec e; e.type = text(env, type); e.enabled = enabled; e.key = key;
  song(p)->tracks.back().effects.push_back(std::move(e));
}
// Still heard while others play alone, and its plays with time, see parseTimeFx.
FN(void, songMore)(JNIEnv* env, jobject, jlong p, jboolean safe, jstring times) { TrackSpec& t = song(p)->tracks.back(); t.safe = safe; parseTimeFx(text(env, times), t.times); }
FN(void, songParam)(JNIEnv* env, jobject, jlong p, jstring key, jfloat value) {
  song(p)->tracks.back().effects.back().params.emplace_back(text(env, key), value);
}
// Effects on the whole song.
FN(void, songMaster)(JNIEnv* env, jobject, jlong p, jstring type, jboolean enabled) {
  EffectSpec e; e.type = text(env, type); e.enabled = enabled;
  song(p)->master.push_back(std::move(e));
}
FN(void, songMasterParam)(JNIEnv* env, jobject, jlong p, jstring key, jfloat value) {
  song(p)->master.back().params.emplace_back(text(env, key), value);
}
// Lines on the whole song.
FN(void, songMasterLanes)(JNIEnv* env, jobject, jlong p, jstring lanes);
// Pitch correction of the last track, and what was sung in its last clip.
FN(void, songTune)(JNIEnv* env, jobject, jlong p, jstring tune) { song(p)->tracks.back().tune = text(env, tune); }
FN(void, songSung)(JNIEnv* env, jobject, jlong p, jstring pitch, jstring edits) {
  ClipSpec& c = song(p)->tracks.back().clips.back(); c.pitch = text(env, pitch); c.edits = text(env, edits);
}

// ---- Engine ----
FN(jstring, setPerformance)(JNIEnv* env, jobject, jint tracks, jint bursts, jint prefetchMs, jint bits) {
  return result(env, engine().setPerformance({tracks, bursts, prefetchMs, bits}));
}
FN(jstring, setSong)(JNIEnv* env, jobject, jlong p) { return result(env, engine().setSong(*song(p))); }
FN(jstring, play)(JNIEnv* env, jobject, jlong from) { return result(env, engine().play(from)); }
FN(jstring, record)(JNIEnv* env, jobject, jstring path, jlong from, jint countInBars, jboolean rounds) {
  return result(env, engine().record(text(env, path), from, countInBars, rounds));
}
FN(jstring, stop)(JNIEnv* env, jobject) {
  const TakeResult t = engine().stop();
  return Json().add("ok", t.ok).add("error", t.error).add("path", t.path).add("frames", t.frames)
      .add("startFrame", t.startFrame).add("delayMs", t.reportedDelayMs).add("lostFrames", t.lostFrames).done(env);
}
FN(jstring, status)(JNIEnv* env, jobject) {
  const Status s = engine().status();
  return Json().add("state", name(s.state)).add("position", s.position)
      .add("outputPeak", double(s.outputPeak)).add("inputPeak", double(s.inputPeak))
      .add("missedFrames", s.missedFrames).add("xruns", s.xruns)
      .add("load95", double(s.load95)).add("loadMax", double(s.loadMax)).add("delayMs", s.delayMs)
      .add("recordingFailed", s.recordingFailed).add("api", s.device.api)
      .add("burst", s.device.framesPerBurst).add("buffer", s.device.bufferFrames)
      .add("lowLatency", s.device.lowLatency).add("exclusive", s.device.exclusive).add("inputDevice", s.device.inputDevice).done(env);
}
FN(void, setMouth)(JNIEnv*, jobject, jfloat gain, jint track) { engine().setMouth(gain, track); }
FN(jstring, rehearse)(JNIEnv* env, jobject) { return result(env, engine().rehearse()); }
FN(jboolean, setEffectEnabled)(JNIEnv*, jobject, jint track, jint effect, jboolean on) { return engine().setEffectEnabled(track, effect, on); }
// `params` as "name=value;name=value;". Track -1 is the whole song.
FN(jboolean, setEffectParams)(JNIEnv* env, jobject, jint track, jint effect, jstring params) {
  std::vector<std::pair<std::string, float>> each; const std::string all = text(env, params);
  for (size_t at = 0; at < all.size();) {
    const size_t end = std::min(all.find(';', at), all.size()), eq = all.find('=', at);
    if (eq == std::string::npos || eq > end) return false;
    each.emplace_back(all.substr(at, eq - at), std::strtof(all.c_str() + eq + 1, nullptr));
    at = end + 1;
  }
  return engine().setEffectParams(track, effect, each);
}
// One line on each line of the text: its knob, a space, then frame,value,hold;
static std::vector<LaneSpec> lanesIn(const std::string& all) {
  std::vector<LaneSpec> out;
  for (size_t at = 0; at < all.size();) {
    const size_t end = std::min(all.find('\n', at), all.size()), gap = all.find(' ', at);
    LaneSpec l;
    if (gap < end && parseLane(all.substr(gap + 1, end - gap - 1), l.points)) { l.target = all.substr(at, gap - at); out.push_back(std::move(l)); }
    at = end + 1;
  }
  return out;
}
// `sends` as "track,gain;track,gain,1;" where 1 ignores the volume of the track
static std::vector<SendSpec> sendsIn(const std::string& all) {
  std::vector<SendSpec> out;
  for (const char* c = all.c_str(); *c;) {
    char* stop = nullptr;
    const long to = std::strtol(c, &stop, 10);
    if (stop == c || *stop != ',') break;
    c = stop + 1;
    const float gain = std::strtof(c, &stop);
    if (stop == c) break;
    const bool before = stop[0] == ',' && stop[1] == '1';
    while (*stop && *stop != ';') ++stop;
    out.push_back({int(to), gain, before});
    c = *stop ? stop + 1 : stop;
  }
  return out;
}
// One effect on each line: type, 1 or 0, the track it listens to or -1, then name=value; name=value;
FN(jboolean, setEffects)(JNIEnv* env, jobject, jint track, jstring lines, jstring lanes) {
  std::vector<EffectSpec> chain; const std::string all = text(env, lines);
  for (size_t at = 0; at < all.size();) {
    const size_t end = std::min(all.find('\n', at), all.size()), type = all.find(' ', at), key = all.find(' ', type + 1);
    if (type == std::string::npos || key == std::string::npos || key + 1 > end) return false;
    EffectSpec e; e.type = all.substr(at, type - at); e.enabled = all[type + 1] == '1'; e.key = std::atoi(all.c_str() + type + 2);
    for (size_t k = key + 1; k < end;) {
      const size_t stop = std::min(all.find(';', k), end), eq = all.find('=', k);
      if (eq == std::string::npos || eq > stop) break;
      e.params.emplace_back(all.substr(k, eq - k), std::strtof(all.c_str() + eq + 1, nullptr));
      k = stop + 1;
    }
    chain.push_back(std::move(e));
    at = end + 1;
  }
  return engine().setEffects(track, chain, lanesIn(text(env, lanes)));
}
FN(void, songRoute)(JNIEnv* env, jobject, jlong p, jint kind, jint out, jstring sends, jstring lanes) {
  TrackSpec& t = song(p)->tracks.back();
  t.kind = kind == 1 ? TrackKind::Group : kind == 2 ? TrackKind::Shared : TrackKind::Audio;
  t.out = out; t.lanes = lanesIn(text(env, lanes));
  t.sends = sendsIn(text(env, sends));
}
FN(void, songMasterLanes)(JNIEnv* env, jobject, jlong p, jstring lanes) { song(p)->masterLanes = lanesIn(text(env, lanes)); }
FN(jboolean, setLanes)(JNIEnv* env, jobject, jint track, jstring lanes) { return engine().setLanes(track, lanesIn(text(env, lanes))); }
FN(jboolean, holdKnob)(JNIEnv* env, jobject, jint track, jstring target) { return engine().hold(track, text(env, target)); }
FN(jboolean, setRoute)(JNIEnv* env, jobject, jint track, jint out, jstring sends) { return engine().setRoute(track, out, sendsIn(text(env, sends))); }
FN(jboolean, setKey)(JNIEnv*, jobject, jint track, jint effect, jint other) { return engine().setKey(track, effect, other); }
FN(void, watchEffect)(JNIEnv*, jobject, jint track, jint effect) { engine().watchEffect(track, effect); }
// Two hex digits for each value: tones from -90 to 0 dB, sides from -1 to 1.
FN(jstring, seen)(JNIEnv* env, jobject) {
  const auto s = engine().seen();
  std::string bands, sides;
  const auto put = [](std::string& to, float share) { static const char kHex[] = "0123456789abcdef"; const int v = std::clamp(int(share * 255.0f + 0.5f), 0, 255); to += kHex[v >> 4]; to += kHex[v & 15]; };
  if (s.fresh) { for (float v : s.bands) put(bands, (v + 90) / 90); for (float v : s.sides) put(sides, (v + 1) / 2); }
  return Json().add("fresh", s.fresh).add("reduction", double(s.reduction)).add("peak", double(s.peak)).add("in", double(s.in)).add("out", double(s.out)).add("bands", bands).add("sides", sides).done(env);
}
FN(jdouble, effectCost)(JNIEnv* env, jobject, jstring type) { return effectCost(text(env, type)); }
FN(jstring, listenStart)(JNIEnv* env, jobject) { return result(env, engine().listenStart()); }
FN(jstring, listen)(JNIEnv* env, jobject) {
  const Heard h = engine().listen();
  return Json().add("hz", double(h.hz)).add("level", double(h.level)).add("peak", double(h.peak)).done(env);
}
FN(jboolean, setTrackGain)(JNIEnv*, jobject, jint track, jfloat gain) { return engine().setTrackGain(track, gain); }
FN(jboolean, setTrackPan)(JNIEnv*, jobject, jint track, jfloat pan) { return engine().setTrackPan(track, pan); }
FN(jboolean, setTrackSolo)(JNIEnv*, jobject, jint track, jboolean on) { return engine().setTrackSolo(track, on); }
FN(jboolean, setTrackSafe)(JNIEnv*, jobject, jint track, jboolean on) { return engine().setTrackSafe(track, on); }
FN(jboolean, setTimes)(JNIEnv* env, jobject, jint track, jstring times) { std::vector<TimeFx> list; return parseTimeFx(text(env, times), list) && engine().setTimes(track, list); }
FN(void, setClickSound)(JNIEnv*, jobject, jint sound) { engine().setClickSound(sound); }
FN(jstring, hearClick)(JNIEnv* env, jobject, jfloat volume, jdouble bpm, jint beatsPerBar) { return result(env, engine().hearClick(volume, bpm, beatsPerBar)); }
FN(void, scrubReady)(JNIEnv*, jobject, jlong from) { engine().scrubReady(from); }
FN(jboolean, setMasterGain)(JNIEnv*, jobject, jfloat gain) { return engine().setMasterGain(gain); }
FN(jboolean, setClick)(JNIEnv*, jobject, jfloat volume) { return engine().setClick(volume); }
FN(void, setLoop)(JNIEnv*, jobject, jlong from, jlong to) { engine().setLoop(from, to); }
FN(jstring, scrubStart)(JNIEnv* env, jobject, jlong from) { return result(env, engine().scrubStart(from)); }
FN(void, scrubTo)(JNIEnv*, jobject, jlong frame) { engine().scrubTo(frame); }
// `edits` has one line for each clip.
FN(jboolean, setTune)(JNIEnv* env, jobject, jint track, jstring tune, jstring edits) {
  std::vector<std::string> each; const std::string all = text(env, edits);
  for (size_t at = 0; at < all.size();) { const size_t end = std::min(all.find('\n', at), all.size()); each.push_back(all.substr(at, end - at)); at = end + 1; }
  return engine().setTune(track, text(env, tune), each);
}
FN(void, setMeter)(JNIEnv*, jobject, jint track) { engine().setMeter(track); }
// Two hex digits for each track, from -60 to 0 dB.
FN(jstring, trackPeaks)(JNIEnv* env, jobject) {
  std::string out;
  for (float v : engine().trackPeaks()) { static const char kHex[] = "0123456789abcdef"; const int n = v <= 0.001f ? 0 : std::clamp(int((20 * std::log10(v) + 60) / 60 * 255 + 0.5f), 0, 255); out += kHex[n >> 4]; out += kHex[n & 15]; }
  return env->NewStringUTF(out.c_str());
}
FN(void, clearOver)(JNIEnv*, jobject) { engine().clearOver(); }
FN(jstring, levels)(JNIEnv* env, jobject) {
  const auto l = engine().levels();
  return Json().add("left", double(l.left)).add("right", double(l.right)).add("loudness", double(l.loudness)).add("over", l.over).done(env);
}
FN(void, setInputDevice)(JNIEnv*, jobject, jint id) { engine().setInputDevice(id); }
FN(jboolean, setTrackMute)(JNIEnv*, jobject, jint track, jboolean on) { return engine().setTrackMute(track, on); }

FN(jstring, measureDelay)(JNIEnv* env, jobject) {
  const LatencyResult r = engine().measureDelay();
  return Json().add("ok", r.ok).add("error", r.message).add("ms", r.ms).add("spreadMs", r.spreadMs).add("found", r.found).done(env);
}

FN(jfloat, exportProgress)(JNIEnv*, jobject) { return g_exportProgress.load(); }
// Called before each step of an export: mixing, then encoding.
FN(void, exportBegin)(JNIEnv*, jobject) { g_exportProgress = 0; g_exportCancel = false; }
FN(jboolean, exportStep)(JNIEnv*, jobject, jfloat share) { return exportStep(share); }
FN(void, exportCancel)(JNIEnv*, jobject) { g_exportCancel.store(true); }
FN(jstring, exportWav)(JNIEnv* env, jobject, jlong p, jstring path, jint bits) {
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  const ExportResult r = Engine::exportWav(*song(p), text(env, path), bits, exportStep);
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames)
      .add("clippedSamples", r.clippedSamples).add("peak", double(r.peak)).done(env);
}

FN(jstring, measureMix)(JNIEnv* env, jobject, jlong p, jboolean whole) {
  const Loudness r = Engine::measureMix(*song(p), exportStep, whole);
  return Json().add("ok", r.ok).add("error", r.error).add("lufs", r.lufs).add("peakDb", r.peakDb).add("trueDb", r.trueDb).done(env);
}

// Loudness and highest sample for every second of the song, as whole numbers of a tenth of a decibel.
FN(jstring, measureLevels)(JNIEnv* env, jobject, jlong p) {
  const auto r = Engine::measureLevels(*song(p), exportStep);
  std::string loud, peak;
  for (float v : r.lufs) loud += std::to_string(int(std::lround(v * 10))) + ",";
  for (float v : r.peakDb) peak += std::to_string(int(std::lround(v * 10))) + ",";
  return Json().add("ok", r.whole.ok).add("error", r.whole.error).add("lufs", r.whole.lufs).add("peakDb", r.whole.peakDb).add("trueDb", r.whole.trueDb).add("loud", loud).add("peak", peak).done(env);
}
// Another voice onto a first one. Shares its progress and its end with treat().
FN(jstring, alignVoice)(JNIEnv* env, jobject, jstring guide, jstring voice, jlongArray place, jfloatArray shares, jstring pins, jstring leave, jstring target) {
  const int mine = ++g_treat;
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  AlignJob job; jlong p[3]; jfloat s[3];
  env->GetLongArrayRegion(place, 0, 3, p); env->GetFloatArrayRegion(shares, 0, 3, s);
  job.voice = text(env, voice); job.start = p[0]; job.source = p[1]; job.length = p[2]; job.timing = s[0]; job.pitch = s[1]; job.loudness = s[2];
  if (!parseGuide(text(env, guide), job.guide)) return Json().add("ok", false).add("error", "There is nothing to follow").done(env);
  std::vector<std::pair<int64_t, int64_t>> pairs;
  if (parsePairs(text(env, pins), pairs)) for (const auto& [g, v] : pairs) job.pins.push_back({g, v});
  parsePairs(text(env, leave), job.leave);
  g_treatProgress = 0;
  const Aligned r = alignVoice(job, text(env, target), [&](float f) { g_treatProgress = f; return g_treat.load() == mine; });
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).add("before", r.before).add("found", r.found).add("moved", r.movedMs).add("most", r.mostMs).done(env);
}

// ---- Files read by our own code ----
FN(jstring, importFile)(JNIEnv* env, jobject, jstring source, jstring destination) {
  const FileImport r = importFile(text(env, source), text(env, destination));
  return Json().add("handled", r.handled).add("ok", r.ok).add("error", r.error).add("decoder", r.decoder)
      .add("frames", r.frames).add("channels", r.channels).done(env);
}
FN(jstring, alignAudio)(JNIEnv* env, jobject, jstring a, jstring b) {
  const Alignment r = alignAudio(text(env, a), text(env, b));
  return Json().add("ok", r.ok).add("error", r.error).add("match", r.match).add("lagFrames", r.lagFrames)
      .add("framesA", r.framesA).add("framesB", r.framesB).done(env);
}
FN(jlong, wavOpen)(JNIEnv* env, jobject, jstring path) {
  auto r = std::make_unique<WavReader>(); std::string error;
  return r->open(text(env, path), error) ? reinterpret_cast<jlong>(r.release()) : 0;
}
FN(jint, wavChannels)(JNIEnv*, jobject, jlong p) { return reader(p)->channels(); }
FN(jint, wavRead)(JNIEnv* env, jobject, jlong p, jlong frame, jobject buffer, jint frames) {
  // Fills the buffer with 16-bit samples for a platform encoder.
  auto* out = static_cast<int16_t*>(env->GetDirectBufferAddress(buffer));
  const int ch = reader(p)->channels();
  if (!out || frames < 0 || env->GetDirectBufferCapacity(buffer) < jlong(frames) * ch * 2) return -1;
  thread_local std::vector<float> f;
  f.resize(size_t(frames) * size_t(ch));
  const int64_t got = reader(p)->read(frame, f.data(), frames);
  for (int64_t i = 0; i < got * ch; ++i) out[i] = int16_t(std::lround(std::clamp(f[size_t(i)], -1.0f, 1.0f) * 32767.0f));
  return jint(got);
}
FN(void, wavClose)(JNIEnv*, jobject, jlong p) { delete reader(p); }

// ---- Looking at a file, and other export formats ----
FN(jstring, peaks)(JNIEnv* env, jobject, jstring path, jint framesPerPeak) {
  std::vector<uint8_t> p; std::string error, hex;
  const bool ok = wavPeaks(text(env, path), framesPerPeak, p, error);
  hex.reserve(p.size() * 2);
  for (uint8_t v : p) { hex += "0123456789abcdef"[v >> 4]; hex += "0123456789abcdef"[v & 15]; }
  return Json().add("ok", ok).add("error", error).add("peaks", hex).done(env);
}
FN(jfloat, peakBetween)(JNIEnv* env, jobject, jstring path, jlong from, jlong length) { return peakBetween(text(env, path), from, length); }
// Changing a clip. A newer request stops the one before it.
FN(jstring, treat)(JNIEnv* env, jobject, jstring source, jstring target, jlong from, jlong length, jdouble semitones, jdouble speed, jboolean reverse, jfloat denoise, jboolean voice) {
  const int mine = ++g_treat;
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  Treatment t; t.semitones = semitones; t.speed = speed; t.reverse = reverse; t.denoise = denoise; t.voice = voice;
  g_treatProgress = 0;
  const Treated r = treat(text(env, source), text(env, target), from, length, t, [&](float f) { g_treatProgress = f; return g_treat.load() == mine; });
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).done(env);
}
// Hits, slices, warp and chords: one way in for everything that reads a sound and answers with a text or a new file.
// It shares its progress and its end with treat().
FN(jstring, craft)(JNIEnv* env, jobject, jstring kind, jstring source, jstring target, jlongArray numbers, jdouble step, jstring list) {
  const std::string what = text(env, kind), from = text(env, source), to = text(env, target), rows = text(env, list);
  jlong n[4] = {}; env->GetLongArrayRegion(numbers, 0, std::min<jsize>(4, env->GetArrayLength(numbers)), n);
  const int mine = ++g_treat;
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  g_treatProgress = 0;
  const auto going = [&](float f) { g_treatProgress = f; return g_treat.load() == mine; };
  const auto answer = [&](const Treated& r) { return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).done(env); };
  const auto fail = [&](const char* why) { return Json().add("ok", false).add("error", why).done(env); };
  if (what == "slices") { std::vector<Slice> s; return parseSlices(rows, s) ? answer(playSlices(from, to, s, n[0], n[1] != 0, going)) : fail("There is nothing to play"); }
  if (what == "warp") { Warp w; w.source = from; w.from = n[0]; w.length = n[1]; w.kind = WarpKind(std::clamp<jlong>(n[2], 0, 3)); return parsePairs(rows, w.pins) ? answer(warp(w, to, going)) : fail("There is nothing to move"); }
  if (what == "notes") {
    // The instrument, what helps the fingers, and the notes, each behind a sign that is in none of them.
    const size_t a = rows.find('\x01'), z = a == std::string::npos ? a : rows.find('\x01', a + 1);
    Patch patch; Help help; std::vector<NoteRow> notes; std::string why;
    if (z == std::string::npos || !loadPatch(rows.substr(0, a), patch, why) || !parseHelp(rows.substr(a + 1, z - a - 1), help) || !parseNotes(rows.substr(z + 1), notes)) return fail(why.empty() ? "These notes cannot be read" : why.c_str());
    return answer(renderNotes(patch, help, std::move(notes), n[0], to, going));
  }
  std::string error, out; char b[96];
  if (what == "hits") for (const auto& h : findHits(from, n[0], n[1], error)) { std::snprintf(b, sizeof b, "%lld,%.3f;", static_cast<long long>(h.at), double(h.strength)); out += b; }
  else if (what == "chords") for (const auto& c : findChords(from, n[0], step, int(n[1]), int(n[2]), error, going)) { std::snprintf(b, sizeof b, "%d,%d,%d,%s,%.2f;", c.beat, c.beats, c.root, c.kind.c_str(), double(c.sure)); out += b; }
  else return fail("Unknown work");
  return Json().add("ok", error.empty()).add("error", error).add("list", out).done(env);
}
// Instruments under the fingers. A key goes straight into the audio callback, from the screen and from a MIDI keyboard alike.
FN(jstring, playOn)(JNIEnv* env, jobject, jlong from, jint bars) { return result(env, engine().playOn(from, bars)); }
FN(jstring, holdInstrument)(JNIEnv* env, jobject, jstring patch, jstring help, jint track) { return result(env, engine().holdInstrument(text(env, patch), text(env, help), track)); }
FN(void, dropInstrument)(JNIEnv*, jobject) { engine().dropInstrument(); }
FN(void, press)(JNIEnv*, jobject, jint note, jfloat velocity) { if (velocity > 0) engine().player().press(note, velocity); else engine().player().lift(note); }
FN(void, liftAll)(JNIEnv*, jobject) { engine().player().quiet(); }
FN(jboolean, loopNotes)(JNIEnv* env, jobject, jstring notes, jlong frames, jlong origin) { std::vector<NoteRow> n; if (!parseNotes(text(env, notes), n)) return false; engine().player().loop(n, frames, origin); return true; }
FN(void, loopStop)(JNIEnv*, jobject) { engine().player().stop(); }
FN(jlong, loopAt)(JNIEnv*, jobject) { return engine().player().at(); }
FN(void, handGain)(JNIEnv*, jobject, jfloat gain) { engine().player().gain = std::clamp(gain, 0.0f, 4.0f); }
FN(void, writeDown)(JNIEnv*, jobject, jboolean on) { engine().player().listen(on); }
FN(jstring, playedNotes)(JNIEnv* env, jobject) { return env->NewStringUTF(engine().player().taken().c_str()); }
FN(jstring, measureTone)(JNIEnv* env, jobject, jlong p, jboolean whole) {
  const auto t = Engine::measureTone(*song(p), exportStep, whole);
  return Json().add("ok", t.ok).add("error", t.error).add("lufs", t.lufs).add("low", t.low).add("body", t.body).add("clear", t.clear).add("air", t.air).add("sides", t.sides).add("punch", t.punch).done(env);
}
// A sound played on keys, worked out into one new file. Shares its progress and its end with treat().
FN(jstring, playPhrase)(JNIEnv* env, jobject, jstring source, jstring target, jlong from, jlong length, jboolean voice, jlong frames, jstring hits) {
  const int mine = ++g_treat;
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  Phrase p; p.source = text(env, source); p.from = from; p.length = length; p.voice = voice; p.frames = frames;
  if (!parseHits(text(env, hits), p.hits)) return Json().add("ok", false).add("error", "There is nothing to play").done(env);
  g_treatProgress = 0;
  const Treated r = playPhrase(p, text(env, target), [&](float f) { g_treatProgress = f; return g_treat.load() == mine; });
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).done(env);
}
FN(jstring, makeSound)(JNIEnv* env, jobject, jstring name, jstring target, jdouble bpm, jint beats, jint note) {
  const Treated r = makeSound(text(env, name), text(env, target), bpm, beats, note);
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).done(env);
}
FN(jfloat, treatProgress)(JNIEnv*, jobject) { return g_treatProgress.load(); }
FN(void, treatCancel)(JNIEnv*, jobject) { ++g_treat; }
FN(jstring, tempo)(JNIEnv* env, jobject, jstring path) {
  const Tempo r = findTempo(text(env, path));
  return Json().add("ok", r.ok).add("error", r.error).add("bpm", r.bpm).add("clarity", r.clarity).add("firstSound", r.firstSound).done(env);
}
// Finds what was sung and keeps it in a small file beside the recording.
FN(jstring, findPitch)(JNIEnv* env, jobject, jstring wav, jstring target) {
  static std::mutex one;
  std::lock_guard<std::mutex> lock(one);
  PitchTrack p; Result r; g_pitchProgress = 0;
  r.ok = analysePitch(text(env, wav), p, r.error, [](float f) { g_pitchProgress = f; return true; });
  if (r.ok && !savePitch(p, text(env, target))) r = Result::fail("The notes could not be saved. Storage may be full.");
  return result(env, r);
}
FN(jfloat, pitchProgress)(JNIEnv*, jobject) { return g_pitchProgress.load(); }
// The notes of a recording for drawing: `from,to,sung,note,flags;` for each, and
// the sung and the tuned line in cents, four hex digits for every 10 ms.
FN(jstring, notes)(JNIEnv* env, jobject, jstring pitch, jstring tune, jstring edits) {
  const auto plan = planFor(text(env, pitch), text(env, tune), text(env, edits));
  if (!plan) return Json().add("ok", false).add("error", "The notes of this recording were not found").done(env);
  std::string list; char b[96];
  for (const TunedNote& n : plan->notes()) {
    std::snprintf(b, sizeof b, "%lld,%lld,%d,%d,%d;", static_cast<long long>(n.from), static_cast<long long>(n.to), int(std::lround(n.sung * 100)), int(std::lround(n.note * 100)), (n.edited ? 1 : 0) | (n.kept ? 2 : 0));
    list += b;
  }
  const auto line = [](const std::vector<float>& v) {
    std::string s; s.reserve(v.size() * 2);
    for (size_t i = 0; i < v.size(); i += 2) { const int c = std::clamp(int(std::lround(v[i] * 100)), 0, 0xFFFF); for (int k = 12; k >= 0; k -= 4) s += "0123456789abcdef"[c >> k & 15]; }
    return s;
  };
  return Json().add("ok", true).add("error", "").add("notes", list).add("sung", line(plan->sung())).add("result", line(plan->result())).done(env);
}
FN(jstring, findKey)(JNIEnv* env, jobject, jstring path) {
  const KeyFound k = findKey(text(env, path));
  return Json().add("ok", k.ok).add("error", k.error).add("root", k.root).add("minor", k.minor).add("clarity", k.clarity).add("cents", k.cents).done(env);
}
FN(jstring, findSungKey)(JNIEnv* env, jobject, jstring pitch) {
  const auto sung = loadPitch(text(env, pitch));
  if (!sung) return Json().add("ok", false).add("error", std::string("The notes of this recording are not known yet")).done(env);
  const KeyFound k = findSungKey(*sung);
  return Json().add("ok", k.ok).add("error", k.error).add("root", k.root).add("minor", k.minor).add("clarity", k.clarity).add("cents", k.cents).done(env);
}
FN(jstring, loudness)(JNIEnv* env, jobject, jstring path) {
  const Loudness r = measureLoudness(text(env, path));
  return Json().add("ok", r.ok).add("error", r.error).add("lufs", r.lufs).add("peakDb", r.peakDb).add("trueDb", r.trueDb).done(env);
}
FN(jstring, finishWav)(JNIEnv* env, jobject, jstring wav, jstring target, jint rate, jint channels, jint bits, jlong from, jlong to, jboolean normalise) {
  FinishSpec s; s.rate = rate; s.channels = channels; s.bits = bits; s.from = from; s.to = to; s.normalise = normalise;
  const FinishResult r = finishWav(text(env, wav), text(env, target), s, exportStep);
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).add("gainDb", r.gainDb).done(env);
}
FN(jstring, encodeAiff)(JNIEnv* env, jobject, jstring wav, jstring target, jint bits) {
  Result r; r.ok = wavToAiff(text(env, wav), text(env, target), bits, r.error);
  return result(env, r);
}
FN(jstring, encodeMp3)(JNIEnv* env, jobject, jstring wav, jstring target, jint kbps, jbyteArray title, jstring cover) {
  std::string name(size_t(env->GetArrayLength(title)), ' ');
  env->GetByteArrayRegion(title, 0, jsize(name.size()), reinterpret_cast<jbyte*>(&name[0]));
  const Mp3Result r = encodeMp3(text(env, wav), text(env, target), kbps, name, text(env, cover), exportStep);
  return Json().add("ok", r.ok).add("error", r.error).add("frames", r.frames).add("bytes", r.bytes).add("encoder", r.encoder).done(env);
}

// ---- Import of audio decoded by the platform ----
FN(jlong, importOpen)(JNIEnv* env, jobject, jstring path, jint rate, jint channels) {
  auto w = std::make_unique<ImportWriter>();
  return w->open(text(env, path), rate, channels) ? reinterpret_cast<jlong>(w.release()) : 0;
}
FN(jboolean, importWrite)(JNIEnv* env, jobject, jlong p, jobject buffer, jint offset, jint bytes, jint channels, jboolean isFloat) {
  const auto* base = static_cast<const uint8_t*>(env->GetDirectBufferAddress(buffer));
  if (!base || bytes < 0 || offset < 0 || env->GetDirectBufferCapacity(buffer) < jlong(offset) + bytes) return false;
  base += offset;
  if (isFloat) return writer(p)->write(reinterpret_cast<const float*>(base), bytes / 4 / channels);
  thread_local std::vector<float> f;
  const auto* s = reinterpret_cast<const int16_t*>(base);
  f.resize(size_t(bytes / 2));
  for (size_t i = 0; i < f.size(); ++i) f[i] = float(s[i]) / 32768.0f;
  return writer(p)->write(f.data(), bytes / 2 / channels);
}
FN(jstring, importClose)(JNIEnv* env, jobject, jlong p) {
  std::unique_ptr<ImportWriter> w(writer(p));
  const bool ok = w->finish();
  return Json().add("ok", ok).add("error", ok ? "" : "No audio could be saved. Storage may be full.")
      .add("frames", w->frames()).add("channels", w->channels()).done(env);
}
FN(jstring, inspectWav)(JNIEnv* env, jobject, jstring path) {
  WavReader r; std::string error;
  const bool ok = r.open(text(env, path), error);
  return Json().add("ok", ok).add("error", error).add("frames", r.frames()).add("channels", r.channels())
      .add("sampleRate", r.sampleRate()).add("bits", r.bits()).done(env);
}
