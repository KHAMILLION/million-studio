// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/engine.h"

#include <chrono>
#include <cmath>
#include <complex>
#include <cstdio>

#include "fft.h"

namespace million {
using Clock = std::chrono::steady_clock;

Engine::Engine(std::unique_ptr<AudioDevice> device, Performance p) : device_(std::move(device)), perf_(p) {
  controls_ = std::make_shared<MixControls>(song_);
  disk_ = std::thread([this] { diskLoop(); });
}

Engine::~Engine() {
  stop();
  quit_.store(true);
  disk_.join();
}

// ---- Audio thread ----

void Engine::process(const float* in, float* out, int frames) noexcept {
  const auto begin = Clock::now();
  if (in) {
    float peak = 0;
    for (int i = 0; i < frames; ++i) peak = std::max(peak, std::fabs(in[i]));
    if (peak > inputPeak_.load(std::memory_order_relaxed)) inputPeak_.store(peak, std::memory_order_relaxed);
  }
  if (LatencyProbe* p = probe_.load(std::memory_order_acquire)) {
    p->process(in, out, frames);
    return;
  }
  if (Ear* e = hearing_.load(std::memory_order_acquire)) {
    const uint32_t at = e->at.load(std::memory_order_relaxed);
    for (int i = 0; i < frames; ++i) e->sound[(at + uint32_t(i)) % e->sound.size()].store(in ? in[i] : 0.0f, std::memory_order_relaxed);
    e->at.store(at + uint32_t(frames), std::memory_order_release);
    std::fill(out, out + frames * 2, 0.0f);
    return;
  }
  // Announce the session before using it, then check it is still the current
  // one. This is what makes it safe for another thread to delete old ones.
  Session* s = current_.load();
  for (;;) {
    inUse_.store(s);
    Session* again = current_.load();
    if (again == s) break;
    s = again;
  }
  if (s) s->process(in, out, frames);
  else std::fill(out, out + frames * 2, 0.0f);
  inUse_.store(nullptr);

  const double spent = std::chrono::duration<double>(Clock::now() - begin).count();
  const float load = float(spent * kRate / frames);
  load_[size_t(std::min(63, int(load * 32)))].fetch_add(1, std::memory_order_relaxed);
  if (load > loadMax_.load(std::memory_order_relaxed)) loadMax_.store(load, std::memory_order_relaxed);
}

// ---- Disk thread ----

void Engine::diskLoop() {
  while (!quit_.load()) {
    bool worked = false;
    {
      std::lock_guard<std::mutex> lock(sessionMutex_);
      retireOld();
      if (Session* s = current_.load()) worked = s->fill();
      if (recorder_) recorder_->drain();
    }
    if (!worked) std::this_thread::sleep_for(std::chrono::milliseconds(5));
    else if (waiting_.load() > 0) std::this_thread::sleep_for(std::chrono::microseconds(300));
  }
}

void Engine::retireOld() {
  for (size_t i = 0; i < sessions_.size();) {
    Session* s = sessions_[i].get();
    if (s != current_.load() && s != inUse_.load()) {
      oldMissed_ += s->missedFrames();
      sessions_.erase(sessions_.begin() + long(i));
    } else ++i;
  }
}

// ---- Control ----

void Engine::publish(std::unique_ptr<Session> session) {
  std::lock_guard<std::mutex> lock(sessionMutex_);
  Session* s = session.get();
  if (session) sessions_.push_back(std::move(session));
  current_.store(s);
}

void Engine::resetMeters() {
  for (auto& b : load_) b.store(0);
  loadMax_.store(0);
  inputPeak_.store(0);
  std::lock_guard<std::mutex> lock(sessionMutex_);
  oldMissed_ = 0;
}

Result Engine::setPerformance(const Performance& p) {
  std::lock_guard<std::mutex> lock(mutex_);
  // Keys that are held ready, or a song that still sounds, end here. Only a take is never cut short.
  if (recorder_) return Result::fail("Stop recording first");
  if (open_) stopLocked();
  perf_ = p;
  return {};
}

Result Engine::setSong(const SongSpec& song) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (recorder_) return Result::fail("Stop recording first");
  const auto groups = std::count_if(song.tracks.begin(), song.tracks.end(), [](const TrackSpec& t) { return t.kind != TrackKind::Audio; });
  if (groups > 16) return Result::fail("That is too many groups");
  if (int(song.tracks.size() - size_t(groups)) > perf_.maxTracks)
    return Result::fail("This performance level allows " + std::to_string(perf_.maxTracks) + " tracks");
  // What sounds belongs to the old song, or to keys under a finger. It ends here, so no state can refuse the new one.
  if (open_) stopLocked();
  song_ = song;
  song_.clickSound = clickSound_;
  ++edits_;
  controls_ = std::make_shared<MixControls>(song_);
  controls_->meter.track = meter_;
  controls_->watch.track = watched_.first; controls_->watch.effect = watched_.second; seenAt_ = 0;
  return {};
}

Result Engine::start(int64_t from, std::unique_ptr<Recorder> recorder, int countInBars, bool rounds, bool alone, bool past) {
  if (ear_) stopLocked();
  trying_ = false;
  prepared_.reset();
  asked_.store(false);
  SongSpec bare;
  if (alone) { bare = song_; for (TrackSpec& t : bare.tracks) { t.clips.clear(); t.times.clear(); t.lanes.clear(); } }
  auto session = std::make_unique<Session>(alone ? bare : song_, controls_, std::max<int64_t>(0, from),
                                           perf_.prefetchMs * kRate / 1000);
  Result r;
  if (!alone && (!recorder || rounds) && loopTo_ > loopFrom_) session->setLoop(loopFrom_, loopTo_);
  if (!session->open(r.error)) { r.ok = false; return r; }
  while (session->fill()) {}  // ready before the first callback, so the start is clean
  const bool recording = recorder != nullptr;
  if (mouth_ > 0) { controls_->mouth = mouth_; session->hear(mouthTrack_); }
  session->play(player_, handTrack_);
  if (!open_) {
    resetMeters();
    lost_.store(false);
    DeviceConfig cfg;
    cfg.input = recording || mouth_ > 0;
    cfg.inputDevice = inputDevice_;
    cfg.bufferBursts = perf_.bufferBursts;
    if (!device_->open(cfg, this, r.error)) { r.ok = false; return r; }
    open_ = true;
  }
  if (recording) {
    // Let the microphone settle, so the take starts with real audio and the
    // system's delay estimate is based on running streams.
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    takeDelay_ = device_->roundTripLatencyMs().value_or(-1);
    takeStart_ = session->startFrame();
    session->recorder = recorder.get();
    session->runPastEnd = true;
    session->setCountIn(int64_t(countInBars * std::max(1, song_.beatsPerBar) * kRate * 60.0 / std::clamp(song_.bpm, 20.0, 400.0)));
    std::lock_guard<std::mutex> lock(sessionMutex_);
    recorder_ = std::move(recorder);
  }
  if (alone) session->runPastEnd = session->silent = true;
  if (past) { session->runPastEnd = true; session->setCountIn(int64_t(countInBars * std::max(1, song_.beatsPerBar) * kRate * 60.0 / std::clamp(song_.bpm, 20.0, 400.0))); }
  publish(std::move(session));
  return r;
}

void Engine::setLoop(int64_t from, int64_t to) {
  std::lock_guard<std::mutex> lock(mutex_);
  loopFrom_ = std::max<int64_t>(0, from);
  loopTo_ = to > loopFrom_ ? to : 0;
}
void Engine::setInputDevice(int id) {
  std::lock_guard<std::mutex> lock(mutex_);
  inputDevice_ = std::max(0, id);
}

void Engine::setMouth(float gain, int track) {
  std::lock_guard<std::mutex> lock(mutex_);
  mouth_ = std::isfinite(gain) ? std::clamp(gain, 0.0f, 2.0f) : 0.0f; mouthTrack_ = track;
  controls_->mouth = mouth_;
}
// ---- Instruments under the fingers ----
Result Engine::holdInstrument(const std::string& patch, const std::string& help, int track) {
  Patch p; Help h; Result r;
  if (!loadPatch(patch, p, r.error)) { r.ok = false; return r; }
  if (!parseHelp(help, h)) return Result::fail("This arpeggio cannot be read");
  player_->set(std::make_unique<Instrument>(std::move(p), std::move(h)));
  std::lock_guard<std::mutex> lock(mutex_);
  const bool same = hands_ && handTrack_ == track;
  hands_ = true; handTrack_ = track;
  // A song that plays goes on, and takes the effects of another track with its next start.
  // Else the way to the speaker is opened now, so the first key sounds at once.
  if (open_ && (!trying_ || same)) return r;
  r = start(0, nullptr, 0, false, true);
  trying_ = r.ok;
  return r;
}
void Engine::dropInstrument() {
  player_->quiet(); player_->listen(false);
  std::lock_guard<std::mutex> lock(mutex_);
  hands_ = false; handTrack_ = -1;
  if (open_ && trying_ && !recorder_) stopLocked();
  player_->set(nullptr); player_->tidy();
}
Result Engine::rehearse() {
  std::lock_guard<std::mutex> lock(mutex_);
  if (recorder_) return Result::fail("Stop recording first");
  if (mouth_ <= 0) return Result::fail("Hearing yourself is off");
  if (open_) stopLocked();
  Result r = start(0, nullptr, 0, false, true);
  trying_ = r.ok;
  return r;
}

Result Engine::play(int64_t from) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (recorder_) return Result::fail("Stop recording first");
  return start(from, nullptr);
}

Result Engine::playOn(int64_t from, int countInBars) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (recorder_) return Result::fail("Stop recording first");
  if (open_) stopLocked();
  return start(from, nullptr, std::clamp(countInBars, 0, 4), false, false, true);
}

void Engine::scrubReady(int64_t from) {
  from = std::max<int64_t>(0, from);
  std::unique_ptr<Session> session;
  uint32_t edits = 0;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!open_ || recorder_ || trying_) return;
    edits = edits_;
    session = std::make_unique<Session>(song_, controls_, from, kMaxBlock * 2);
  }
  session->follow(&scrub_);
  std::string error;
  if (!session->open(error)) return;
  for (int i = 0; i < 6; ++i) session->fill();  // the sound close by on both sides
  std::lock_guard<std::mutex> lock(mutex_);
  if (!open_ || recorder_ || trying_ || edits != edits_) return;
  prepared_ = std::move(session);
  preparedAt_ = from;
}

Result Engine::scrubStart(int64_t from) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (!open_ || recorder_ || trying_) return Result::fail("Only a playing song can follow a finger");
  from = std::max<int64_t>(0, from);
  auto session = std::move(prepared_);
  Result r;
  if (session && std::llabs(from - preparedAt_) < kRate / 2) session->beginAt(from);
  else {
    session = std::make_unique<Session>(song_, controls_, from, kMaxBlock * 2);
    session->follow(&scrub_);
    if (!session->open(r.error)) { r.ok = false; return r; }
    for (int i = 0; i < 6; ++i) session->fill();
  }
  if (!asked_.exchange(false)) scrub_.store(from);  // the finger may be further already
  publish(std::move(session));
  return r;
}

bool Engine::setTune(int t, const std::string& tune, const std::vector<std::string>& edits) {
  std::vector<std::string> pitch;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!track(t) || edits.size() != song_.tracks[size_t(t)].clips.size()) return false;
    TrackSpec& spec = song_.tracks[size_t(t)];
    spec.tune = tune;
    ++edits_;
    for (size_t i = 0; i < edits.size(); ++i) { spec.clips[i].edits = edits[i]; pitch.push_back(spec.clips[i].pitch); }
    if (!open_) return true;
  }
  // Worked out without a lock, so nothing on the screen or in the sound waits for it.
  std::vector<std::shared_ptr<const TunePlan>> plans;
  for (size_t i = 0; i < pitch.size(); ++i) plans.push_back(planFor(pitch[i], tune, edits[i]));
  std::lock_guard<std::mutex> lock(mutex_);
  if (size_t(t) >= song_.tracks.size() || song_.tracks[size_t(t)].tune != tune) return true;  // something newer came in between
  waiting_.fetch_add(1);  // reading ahead steps aside for a moment
  std::lock_guard<std::mutex> inner(sessionMutex_);
  waiting_.fetch_sub(1);
  if (Session* s = current_.load()) s->retune(size_t(t), plans);
  return true;
}

void Engine::setMeter(int track) {
  std::lock_guard<std::mutex> lock(mutex_);
  meter_ = track;
  Meter& m = controls_->meter;
  m.track = track; m.left = 0; m.right = 0; m.loudness = -120; m.over = false;
}
Engine::Levels Engine::levels() {
  std::lock_guard<std::mutex> lock(mutex_);
  Meter& m = controls_->meter;
  return {m.left.exchange(0), m.right.exchange(0), m.loudness.load(), m.over.load()};
}
std::vector<float> Engine::trackPeaks() {
  std::lock_guard<std::mutex> lock(mutex_);
  std::vector<float> out;
  if (controls_) for (auto& t : controls_->tracks) out.push_back(t->peak.exchange(0));
  return out;
}
void Engine::clearOver() {
  std::lock_guard<std::mutex> lock(mutex_);
  controls_->meter.over = false;
}

Result Engine::record(const std::string& path, int64_t from, int countInBars, bool rounds) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (open_) stopLocked();
  auto recorder = std::make_unique<Recorder>();
  if (!recorder->open(path, perf_.recordBits)) return Result::fail("Cannot create the recording file. Is storage full?");
  Result r = start(from, std::move(recorder), std::clamp(countInBars, 0, 4), rounds);
  if (r.ok) takePath_ = path;
  else std::remove(path.c_str());
  return r;
}

TakeResult Engine::stop() {
  std::lock_guard<std::mutex> lock(mutex_);
  return stopLocked();
}

TakeResult Engine::stopLocked() {
  TakeResult take;
  prepared_.reset();
  if (!open_) return take;
  if (Session* s = current_.load()) {
    s->requestFadeOut();
    for (int i = 0; i < 60 && !s->faded() && !s->ended() && !lost_.load(); ++i)
      std::this_thread::sleep_for(std::chrono::milliseconds(2));
    if (!trying_) lastPosition_ = s->position();
  }
  trying_ = false;
  // By now the estimate rests on the whole take, so it beats the first one.
  if (recorder_ && !lost_.load()) takeDelay_ = device_->roundTripLatencyMs().value_or(takeDelay_);
  device_->close();  // no callback runs after this
  open_ = false;
  player_->rest();
  hearing_.store(nullptr);
  ear_.reset();
  publish(nullptr);
  std::lock_guard<std::mutex> lock(sessionMutex_);
  retireOld();
  if (recorder_) {
    take.ok = recorder_->finish();
    if (!take.ok) take.error = "The take could not be saved completely. Storage may be full.";
    take.path = takePath_;
    take.frames = recorder_->frames();
    take.startFrame = takeStart_;
    take.reportedDelayMs = takeDelay_;
    take.lostFrames = recorder_->lostFrames();
    recorder_.reset();
    takePath_.clear();
  }
  return take;
}

Status Engine::status() {
  std::lock_guard<std::mutex> lock(mutex_);
  Status st;
  st.position = lastPosition_;
  if (open_) {
    std::lock_guard<std::mutex> inner(sessionMutex_);
    st.state = probe_.load() || ear_ ? State::Measuring : recorder_ ? State::Recording : State::Playing;
    if (Session* s = current_.load()) {
      if (!trying_) st.position = lastPosition_ = s->position();
      if (s->ended()) st.state = State::Ended;
      st.missedFrames = s->missedFrames();
    }
    if (recorder_) st.recordingFailed = recorder_->failed();
    if (lost_.load()) st.state = State::DeviceLost;
    st.xruns = device_->xruns();
    st.delayMs = device_->roundTripLatencyMs().value_or(-1);
    st.device = device_->info();
  }
  {
    std::lock_guard<std::mutex> inner(sessionMutex_);
    st.missedFrames += oldMissed_;
  }
  st.outputPeak = controls_->masterPeak.exchange(0);
  st.inputPeak = inputPeak_.exchange(0);
  uint64_t total = 0, sum = 0;
  for (auto& b : load_) total += b.load();
  for (size_t i = 0; i < load_.size() && total; ++i)
    if ((sum += load_[i].load()) >= (total * 95 + 99) / 100) { st.load95 = float(i + 1) / 32; break; }
  st.loadMax = loadMax_.load();
  return st;
}

TrackControls* Engine::track(int i) {
  return i >= 0 && size_t(i) < controls_->tracks.size() ? controls_->tracks[size_t(i)].get() : nullptr;
}
bool Engine::setTrackGain(int t, float g) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (!c || !std::isfinite(g)) return false;
  song_.tracks[size_t(t)].gain = std::clamp(g, 0.0f, 4.0f);
  c->gain = song_.tracks[size_t(t)].gain;
  return true;
}
bool Engine::setTrackPan(int t, float p) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (!c || !std::isfinite(p)) return false;
  c->pan = song_.tracks[size_t(t)].pan = std::clamp(p, -1.0f, 1.0f);
  return true;
}
bool Engine::setTrackMute(int t, bool on) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (c) c->mute = song_.tracks[size_t(t)].mute = on;
  return c;
}
bool Engine::setTrackSolo(int t, bool on) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (c) c->solo = song_.tracks[size_t(t)].solo = on;
  return c;
}
bool Engine::setTrackSafe(int t, bool on) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (c) c->safe = song_.tracks[size_t(t)].safe = on;
  return c;
}
bool Engine::setTimes(int t, const std::vector<TimeFx>& times) {
  std::lock_guard<std::mutex> l(mutex_);
  if (!track(t)) return false;
  song_.tracks[size_t(t)].times = times;
  ++edits_;
  if (!open_) return true;
  waiting_.fetch_add(1);
  std::lock_guard<std::mutex> inner(sessionMutex_);
  waiting_.fetch_sub(1);
  if (Session* s = current_.load()) s->retime(size_t(t), times);
  return true;
}
std::vector<EffectSpec>* Engine::effectsOf(int t) {
  return t == -1 ? &song_.master : track(t) ? &song_.tracks[size_t(t)].effects : nullptr;
}
bool Engine::setEffectEnabled(int t, int e, bool on) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* list = effectsOf(t);
  if (!list || e < 0 || e >= kMaxEffects || size_t(e) >= list->size()) return false;
  TrackControls& c = t == -1 ? controls_->master : *track(t);
  c.chains[c.chain.load()].on[e] = (*list)[size_t(e)].enabled = on;
  return true;
}
bool Engine::setEffects(int t, const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes) {
  // A change that is still fading in is through after a moment.
  for (int tries = 0; tries < 40; ++tries) {
    {
      std::lock_guard<std::mutex> l(mutex_);
      if (!track(t)) return false;
      if (!open_ || trying_) { song_.tracks[size_t(t)].effects = effects; song_.tracks[size_t(t)].lanes = lanes; TrackControls& c = *track(t); c.chains[c.chain.load()].take(effects); return true; }
      waiting_.fetch_add(1);
      bool done = false, playing = false;
      {
        std::lock_guard<std::mutex> inner(sessionMutex_);
        if (Session* s = current_.load()) { playing = true; done = s->rechain(size_t(t), effects, lanes); }
      }
      waiting_.fetch_sub(1);
      if (done) { ++edits_; song_.tracks[size_t(t)].effects = effects; song_.tracks[size_t(t)].lanes = lanes; return true; }
      if (!playing) return false;
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(3));
  }
  return false;
}
bool Engine::setLanes(int t, const std::vector<LaneSpec>& lanes) {
  std::lock_guard<std::mutex> l(mutex_);
  if (t != -1 && !track(t)) return false;
  (t == -1 ? song_.masterLanes : song_.tracks[size_t(t)].lanes) = lanes;
  ++edits_;
  if (!open_) return true;
  waiting_.fetch_add(1);
  std::lock_guard<std::mutex> inner(sessionMutex_);
  waiting_.fetch_sub(1);
  if (Session* s = current_.load()) { if (t == -1) s->relaneWhole(lanes); else s->relane(size_t(t), lanes); }
  return true;
}
bool Engine::hold(int t, const std::string& target) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = t == -1 ? &controls_->master : track(t);
  if (c) c->held = target.empty() ? -1 : Session::knobOf(target, *effectsOf(t));
  return c;
}
bool Engine::setRoute(int t, int out, const std::vector<SendSpec>& sends) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* c = track(t);
  if (!c || sends.size() > size_t(kMaxSends)) return false;
  for (auto& s : sends) if (!std::isfinite(s.gain)) return false;
  song_.tracks[size_t(t)].out = out; song_.tracks[size_t(t)].sends = sends;
  c->route(out, sends);
  return true;
}
bool Engine::setKey(int t, int e, int other) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* list = effectsOf(t);
  if (t < 0 || !list || e < 0 || e >= kMaxEffects || size_t(e) >= list->size()) return false;
  TrackControls& c = *track(t);
  c.chains[c.chain.load()].key[e] = (*list)[size_t(e)].key = other;
  return true;
}
bool Engine::setEffectParams(int t, int e, const std::vector<std::pair<std::string, float>>& params) {
  std::lock_guard<std::mutex> l(mutex_);
  auto* list = effectsOf(t);
  if (!list || e < 0 || e >= kMaxEffects || size_t(e) >= list->size()) return false;
  EffectSpec& spec = (*list)[size_t(e)];
  TrackControls& all = t == -1 ? controls_->master : *track(t);
  ChainControls& c = all.chains[all.chain.load()];
  const auto info = effectParams(spec.type);
  for (const auto& [name, value] : params) {
    if (!std::isfinite(value)) return false;
    auto old = std::find_if(spec.params.begin(), spec.params.end(), [&](const auto& x) { return x.first == name; });
    if (old == spec.params.end()) spec.params.emplace_back(name, value); else old->second = value;
    for (size_t k = 0; k < info.size() && k < kMaxParams; ++k) if (name == info[k].name) c.param[e][k] = std::clamp(value, info[k].min, info[k].max);
  }
  return true;
}
void Engine::watchEffect(int t, int e) {
  std::lock_guard<std::mutex> l(mutex_);
  watched_ = {t, e};
  controls_->watch.track = t; controls_->watch.effect = e; controls_->watch.reduction = 0;
}
Engine::Seen Engine::seen() {
  constexpr size_t kSize = 2048;
  Seen out;
  std::vector<std::complex<float>> x(kSize);
  {
    std::lock_guard<std::mutex> l(mutex_);
    Watch& w = controls_->watch;
    out.reduction = w.reduction.exchange(0); out.in = w.in.exchange(0); out.out = w.out.exchange(0);
    const uint32_t end = w.at.load(std::memory_order_acquire);
    if (end == seenAt_ || end < kSize) return out;
    seenAt_ = end; out.fresh = true;
    for (size_t i = 0; i < kSize; ++i) {
      const size_t from = size_t((end - uint32_t(kSize) + uint32_t(i)) % Watch::kFrames) * 2;
      const float a = w.sound[from].load(std::memory_order_relaxed), b = w.sound[from + 1].load(std::memory_order_relaxed);
      out.peak = std::max({out.peak, std::fabs(a), std::fabs(b)});
      x[i] = 0.5f * (a + b) * (0.5f - 0.5f * std::cos(6.2831853f * float(i) / float(kSize)));
      if (i % 16 == 0 && i >= kSize - 96 * 16) { const size_t k = (i - (kSize - 96 * 16)) / 16; out.sides[2 * k] = a; out.sides[2 * k + 1] = b; }
    }
  }
  static const auto turn = [] { std::vector<std::complex<float>> t(kSize / 2); for (size_t i = 0; i < t.size(); ++i) t[i] = std::polar(1.0f, -6.2831853f * float(i) / float(kSize)); return t; }();
  fft(x, turn);
  for (size_t b = 0; b < out.bands.size(); ++b) {
    const auto place = [&](double k) { return 40 * std::pow(400.0, k / double(out.bands.size())) * double(kSize) / kRate; };
    const double lo = place(double(b)), hi = std::max(place(double(b) + 1), lo + 1);
    float top = 0;
    for (size_t k = size_t(lo); k <= size_t(hi) && k < kSize / 2; ++k) top = std::max(top, std::abs(x[k]));
    out.bands[b] = 20 * std::log10(std::max(1e-6f, top * 4 / float(kSize)));
  }
  return out;
}
bool Engine::setMasterGain(float g) {
  std::lock_guard<std::mutex> l(mutex_);
  if (!std::isfinite(g)) return false;
  controls_->masterGain = song_.masterGain = std::clamp(g, 0.0f, 4.0f);
  return true;
}

bool Engine::setClick(float v) {
  std::lock_guard<std::mutex> l(mutex_);
  if (!std::isfinite(v)) return false;
  controls_->click = song_.click = std::clamp(v, 0.0f, 1.0f);
  return true;
}

void Engine::setClickSound(int sound) {
  std::lock_guard<std::mutex> l(mutex_);
  clickSound_ = song_.clickSound = std::clamp(sound, 0, 3);
  controls_->clickSound = clickSound_;
}
Result Engine::hearClick(float volume, double bpm, int beatsPerBar) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (open_ && !trying_) return Result::fail("Something plays already");
  // A song with nothing in it, and one bar counted in.
  SongSpec empty;
  empty.bpm = std::isfinite(bpm) ? std::clamp(bpm, 20.0, 400.0) : 120; empty.beatsPerBar = std::clamp(beatsPerBar, 1, 16);
  empty.click = std::clamp(volume, 0.0f, 1.0f); empty.clickSound = clickSound_;
  auto session = std::make_unique<Session>(empty, std::make_shared<MixControls>(empty), 0, kMaxBlock * 2);
  Result r;
  if (!session->open(r.error)) { r.ok = false; return r; }
  session->setCountIn(int64_t(empty.beatsPerBar * kRate * 60.0 / empty.bpm));
  if (!open_) {
    resetMeters();
    lost_.store(false);
    DeviceConfig cfg;
    cfg.bufferBursts = perf_.bufferBursts;
    if (!device_->open(cfg, this, r.error)) { r.ok = false; return r; }
    open_ = trying_ = true;
  }
  publish(std::move(session));
  return r;
}

Result Engine::listenStart() {
  std::lock_guard<std::mutex> lock(mutex_);
  if (recorder_) return Result::fail("Stop recording first");
  if (open_) stopLocked();
  resetMeters();
  lost_.store(false);
  ear_ = std::make_unique<Ear>();
  hearing_.store(ear_.get());
  DeviceConfig cfg;
  cfg.input = true;
  cfg.inputDevice = inputDevice_;
  cfg.bufferBursts = perf_.bufferBursts;
  Result r;
  if (!device_->open(cfg, this, r.error)) { r.ok = false; hearing_.store(nullptr); ear_.reset(); return r; }
  open_ = true;
  return r;
}
Heard Engine::listen() {
  std::vector<float> x(4096);
  {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!ear_) return {};
    const uint32_t end = ear_->at.load(std::memory_order_acquire);
    if (end < x.size()) return {};
    for (size_t i = 0; i < x.size(); ++i) x[i] = ear_->sound[(end - uint32_t(x.size()) + uint32_t(i)) % ear_->sound.size()].load(std::memory_order_relaxed);
  }
  return hearPitch(x.data(), int(x.size()));
}

Loudness Engine::measureMix(const SongSpec& song, const std::function<bool(float)>& progress, bool whole) {
  SongSpec bare = song;
  bare.masterLanes.clear(); if (!whole) bare.master.clear();
  bare.masterGain = 1; bare.click = 0;
  Loudness bad;
  const int64_t end = bare.endFrame(), piece = kRate * 5, settle = kRate / 2;
  if (end <= 0) { bad.error = "There is nothing to measure yet"; return bad; }
  const int places = end > piece * 8 ? 7 : 1;
  LoudnessOf sound;
  std::vector<float> x(kMaxBlock * 2);
  for (int k = 0; k < places; ++k) {
    const int64_t at = places == 1 ? 0 : int64_t((k + 0.5) / places * double(end)) - piece / 2, first = std::max<int64_t>(0, at - settle), last = places == 1 ? end : at + piece;
    Session session(bare, std::make_shared<MixControls>(bare), first, kMaxBlock * 8);
    if (!session.open(bad.error)) return bad;
    for (int64_t f = first; f < last; f += kMaxBlock) {
      while (session.fill()) {}
      session.process(nullptr, x.data(), kMaxBlock);
      if (f >= at) sound.add(x.data(), kMaxBlock);
    }
    sound.gap();
    if (progress && !progress(float(k + 1) / float(places))) { bad.error = "Cancelled"; return bad; }
  }
  return sound.result();
}

Engine::Tone Engine::measureTone(const SongSpec& song, const std::function<bool(float)>& progress, bool all) {
  Tone t;
  SongSpec bare = song;
  bare.masterLanes.clear(); if (!all) bare.master.clear();
  bare.masterGain = 1; bare.click = 0;
  const int64_t end = bare.endFrame(), piece = kRate * 6, settle = kRate / 2;
  if (end <= 0) { t.error = "There is nothing to measure yet"; return t; }
  const int places = end > piece * 8 ? 7 : 1;
  LoudnessOf sound;
  std::vector<float> x(kMaxBlock * 2);
  double low = 0, mid = 0, high = 0, e[4] = {}, side = 0, middle = 0, whole = 0; float top = 0;
  const auto share = [](double hz) { return 1 - std::exp(-2 * 3.14159265358979 * hz / kRate); };
  const double a = share(130), b = share(1800), c = share(7000);
  for (int k = 0; k < places; ++k) {
    const int64_t at = places == 1 ? 0 : int64_t((k + 0.5) / places * double(end)) - piece / 2, first = std::max<int64_t>(0, at - settle), last = places == 1 ? end : at + piece;
    Session session(bare, std::make_shared<MixControls>(bare), first, kMaxBlock * 8);
    if (!session.open(t.error)) return t;
    for (int64_t f = first; f < last; f += kMaxBlock) {
      while (session.fill()) {}
      session.process(nullptr, x.data(), kMaxBlock);
      if (f < at) continue;
      sound.add(x.data(), kMaxBlock);
      for (int i = 0; i < kMaxBlock; ++i) {
        const double l = x[size_t(2 * i)], r = x[size_t(2 * i + 1)], m = (l + r) / 2, s = (l - r) / 2;
        low += a * (m - low); mid += b * (m - mid); high += c * (m - high);
        e[0] += low * low; e[1] += (mid - low) * (mid - low); e[2] += (high - mid) * (high - mid); e[3] += (m - high) * (m - high);
        middle += m * m; side += s * s; whole += (l * l + r * r) / 2; top = std::max({top, std::fabs(float(l)), std::fabs(float(r))});
      }
    }
    sound.gap();
    if (progress && !progress(float(k + 1) / float(places))) { t.error = "Cancelled"; return t; }
  }
  const Loudness loud = sound.result();
  double sum = 1e-12; for (double v : e) sum += v;
  const auto db = [&](double v) { return 10 * std::log10(v / sum + 1e-9); };
  t.ok = loud.ok; t.error = loud.error; t.lufs = loud.lufs; t.low = db(e[0]); t.body = db(e[1]); t.clear = db(e[2]); t.air = db(e[3]);
  t.sides = 10 * std::log10((side + 1e-12) / (middle + 1e-12)); t.punch = 20 * std::log10(std::max(1e-6f, top)) - 10 * std::log10(whole / std::max<double>(1, double(places == 1 ? end : piece * places)) + 1e-12);
  return t;
}

Engine::SongLevels Engine::measureLevels(const SongSpec& song, const std::function<bool(float)>& progress) {
  SongLevels out;
  SongSpec all = song;
  all.click = 0;
  Session session(all, std::make_shared<MixControls>(all), 0, kMaxBlock * 8);
  const int64_t end = all.endFrame();
  if (end <= 0) { out.whole.error = "There is nothing to measure yet"; return out; }
  if (!session.open(out.whole.error)) return out;
  LoudnessOf sound;
  KWeight heard[2];
  std::vector<float> x(480 * 2);
  double sum = 0;
  float top = 0;
  TopBetween between[2];
  int count = 0;
  for (int64_t f = 0; f < end; f += 480) {
    while (session.fill()) {}
    session.process(nullptr, x.data(), 480);
    sound.add(x.data(), 480);
    for (size_t i = 0; i < 480; ++i) for (size_t c = 0; c < 2; ++c) { const float v = x[2 * i + c]; top = std::max({top, std::fabs(v), between[c].run(v)}); const double y = heard[c].run(double(v)); sum += y * y; }
    if ((count += 480) >= kRate || f + 480 >= end) {
      out.lufs.push_back(float(std::max(-70.0, toLufs(sum / count)))); out.peakDb.push_back(20 * std::log10(std::max(1e-5f, top)));
      sum = 0; top = 0; count = 0;
      if (progress && !progress(float(double(f) / double(end)))) { out.whole.error = "Cancelled"; return out; }
    }
  }
  out.whole = sound.result();
  return out;
}

LatencyResult Engine::measureDelay() {
  std::lock_guard<std::mutex> lock(mutex_);
  LatencyResult r;
  if (open_) stopLocked();
  resetMeters();
  lost_.store(false);
  auto probe = std::make_unique<LatencyProbe>();
  probe_.store(probe.get());
  DeviceConfig cfg;
  cfg.input = true;
  cfg.bufferBursts = perf_.bufferBursts;
  if (!device_->open(cfg, this, r.message)) { probe_.store(nullptr); return r; }
  for (int i = 0; i < 800 && !probe->done() && !lost_.load(); ++i)
    std::this_thread::sleep_for(std::chrono::milliseconds(10));
  device_->close();
  probe_.store(nullptr);
  if (!probe->done()) { r.message = "The audio device stopped during the test."; return r; }
  return probe->analyse();
}

ExportResult Engine::exportWav(const SongSpec& song, const std::string& path, int bits,
                               const std::function<bool(float)>& progress) {
  ExportResult r;
  auto controls = std::make_shared<MixControls>(song);
  controls->click = 0;
  Session session(song, controls, 0, kMaxBlock * 8);
  auto fail = [&](std::string e) { r.ok = false; r.error = std::move(e); return r; };
  if (!session.open(r.error)) { r.ok = false; return r; }
  if (session.endFrame() <= 0) return fail("There is nothing to export yet");
  // Write beside the target and rename, so a failed export never leaves a
  // broken file under the real name.
  const std::string temp = path + ".part";
  WavWriter out;
  if (!out.open(temp, kRate, 2, bits)) return fail("Cannot create the export file");
  std::vector<float> buffer(kMaxBlock * 2);
  const int64_t end = session.endFrame();
  int step = 0;
  for (int64_t at = 0; at < end; at += kMaxBlock) {
    while (session.fill()) {}
    session.process(nullptr, buffer.data(), kMaxBlock);
    if (!out.write(buffer.data(), std::min<int64_t>(kMaxBlock, end - at))) {
      out.close(); std::remove(temp.c_str());
      return fail("The export could not be written. Storage may be full.");
    }
    if (progress && ++step % 64 == 0 && !progress(float(double(at) / double(end)))) {
      out.close(); std::remove(temp.c_str());
      return fail("Export cancelled");
    }
  }
  r.frames = out.frames();
  r.clippedSamples = out.clippedSamples();
  r.peak = controls->masterPeak.load();
  if (!out.close() || std::rename(temp.c_str(), path.c_str())) {
    std::remove(temp.c_str());
    return fail("The export could not be saved. Storage may be full.");
  }
  if (progress) progress(1.0f);
  return r;
}

}  // namespace million
