// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/session.h"

#include <cmath>

#if defined(__SSE2__)
#include <xmmintrin.h>
#endif

namespace million {
namespace {
// Very small numbers make some processors extremely slow. Effects tails are
// full of them, so they are treated as zero while audio is processed.
class FlushTinyNumbers {
 public:
#if defined(__SSE2__)
  FlushTinyNumbers() : old_(_mm_getcsr()) { _mm_setcsr(old_ | 0x8040); }
  ~FlushTinyNumbers() { _mm_setcsr(old_); }
 private:
  unsigned old_;
#elif defined(__aarch64__)
  FlushTinyNumbers() { asm volatile("mrs %0, fpcr" : "=r"(old_)); asm volatile("msr fpcr, %0" :: "r"(old_ | (1ull << 24))); }
  ~FlushTinyNumbers() { asm volatile("msr fpcr, %0" :: "r"(old_)); }
 private:
  uint64_t old_;
#elif defined(__arm__)
  FlushTinyNumbers() { asm volatile("vmrs %0, fpscr" : "=r"(old_)); asm volatile("vmsr fpscr, %0" :: "r"(old_ | (1u << 24))); }
  ~FlushTinyNumbers() { asm volatile("vmsr fpscr, %0" :: "r"(old_)); }
 private:
  uint32_t old_;
#else
  FlushTinyNumbers() {}
#endif
};

void raisePeak(std::atomic<float>& peak, float v) {
  if (v > peak.load(std::memory_order_relaxed)) peak.store(v, std::memory_order_relaxed);
}
}  // namespace

int64_t SongSpec::endFrame() const {
  int64_t end = 0;
  for (auto& t : tracks) for (auto& c : t.clips) end = std::max(end, c.timelineStart + c.length);
  return end;
}

MixControls::MixControls(const SongSpec& song) : masterGain(song.masterGain), click(song.click) {
  for (auto& t : song.tracks) {
    auto c = std::make_unique<TrackControls>();
    c->gain = t.gain; c->pan = t.pan; c->mute = t.mute; c->solo = t.solo;
    c->chains[0].take(t.effects);
    tracks.push_back(std::move(c));
  }
  master.chains[0].take(song.master);
}
void ChainControls::take(const std::vector<EffectSpec>& effects) {
  for (size_t i = 0; i < effects.size() && i < size_t(kMaxEffects); ++i) {
    const auto info = effectParams(effects[i].type);
    for (size_t k = 0; k < info.size() && k < kMaxParams; ++k) {
      float v = info[k].initial;
      for (auto& [name, value] : effects[i].params) if (name == info[k].name && std::isfinite(value)) v = std::clamp(value, info[k].min, info[k].max);
      param[i][k] = v;
    }
    on[i] = effects[i].enabled;
  }
}

bool Recorder::open(const std::string& path, int bits) { return writer_.open(path, kRate, 1, bits); }
void Recorder::push(const float* mono, int frames) noexcept {
  // If storage stalls for seconds, some audio is lost. The gap is filled with
  // silence, so everything after it is still in time with the song.
  static constexpr float kSilence[kMaxBlock] = {};
  while (gap_ > 0) {
    const size_t n = ring_.write(kSilence, size_t(std::min<int64_t>(gap_, kMaxBlock)));
    if (!n) break;
    gap_ -= int64_t(n);
  }
  const size_t done = gap_ ? 0 : ring_.write(mono, size_t(frames));
  if (done < size_t(frames)) {
    gap_ += frames - int64_t(done);
    lost_.fetch_add(frames - int64_t(done));
  }
}
void Recorder::drain() {
  while (size_t n = ring_.read(scratch_.data(), scratch_.size()))
    if (!writer_.write(scratch_.data(), int64_t(n))) failed_.store(true);
}
bool Recorder::finish() {
  drain();
  if (!writer_.close()) failed_.store(true);
  return !failed_.load();
}

Session::Session(const SongSpec& song, std::shared_ptr<MixControls> controls, int64_t startFrame, int prefetch)
    : song_(song), controls_(std::move(controls)), start_(startFrame), end_(song.endFrame()),
      diskMix_(kMaxBlock * 2), diskMono_(kMaxBlock * 2),
      scratch_(kMaxBlock * 2), dry_(kMaxBlock * 2), old_(kMaxBlock * 2), measured_(kMaxBlock * 2), position_(startFrame) {
  float tail = 0;
  for (auto& spec : song_.tracks) {
    auto t = std::make_unique<Track>(size_t(std::max(prefetch, kMaxBlock * 2)) * 2);
    t->effects = std::make_unique<Chain>();
    t->effects->slots = slots(spec.effects, tail);
    if (tracks_.size() < controls_->tracks.size()) t->effects->bank = controls_->tracks[tracks_.size()]->chain.load();
    tracks_.push_back(std::move(t));
  }
  whole_.slots = slots(song_.master, tail);
  end_ += int64_t(tail * kRate);  // let echoes and reverb finish
}
std::vector<Session::Slot> Session::slots(const std::vector<EffectSpec>& effects, float& tail) {
  std::vector<Slot> out;
  for (size_t i = 0; i < effects.size() && i < size_t(kMaxEffects); ++i) {
    Slot slot;
    slot.effect = makeEffect(effects[i].type);
    if (slot.effect) {
      for (auto& [name, value] : effects[i].params) slot.effect->set(name, value);
      slot.effect->prepare(kRate);
      if (effects[i].enabled) tail = std::max(tail, slot.effect->tailSeconds());
      slot.params = std::min(kMaxParams, effectParams(effects[i].type).size());
    }
    out.push_back(std::move(slot));
  }
  return out;
}

bool Session::rechain(size_t track, const std::vector<EffectSpec>& effects) {
  if (track >= tracks_.size() || target_) return false;
  Track& t = *tracks_[track];
  TrackControls& c = *controls_->tracks[track];
  delete t.gone.exchange(nullptr);
  // One that nobody has begun with yet is simply replaced. Otherwise the last change has to be through.
  Chain* waiting = t.coming.exchange(nullptr);
  const int bank = waiting ? waiting->bank : 1 - c.chain.load();
  if (!waiting && t.changing.load()) return false;
  delete waiting;
  float tail = 0;
  auto next = std::make_unique<Chain>();
  next->slots = slots(effects, tail);
  next->bank = bank;
  c.chains[bank].take(effects);
  c.chain.store(bank);
  t.changing.store(true);
  t.coming.store(next.release(), std::memory_order_release);
  return true;
}

bool Session::open(std::string& error) {
  for (size_t i = 0; i < tracks_.size(); ++i)
    for (auto& spec : song_.tracks[i].clips) {
      auto clip = std::make_unique<Clip>();
      clip->spec = spec;
      if (!clip->reader.open(spec.path, error)) return false;
      if (clip->reader.sampleRate() != kRate) { error = "Audio must be 48 kHz: " + spec.path; return false; }
      if (!song_.tracks[i].tune.empty()) clip->plan = planFor(spec.pitch, song_.tracks[i].tune, spec.edits);
      tracks_[i]->clips.push_back(std::move(clip));
    }
  return true;
}

void Session::readTrack(Track& t, int64_t frame, float* out, int frames) {
  std::fill(out, out + frames * 2, 0.0f);
  for (auto& c : t.clips) {
    const ClipSpec& s = c->spec;
    const int64_t from = std::max(frame, s.timelineStart);
    const int64_t to = std::min(frame + frames, s.timelineStart + s.length);
    if (from >= to) continue;
    const int64_t inClip = from - s.timelineStart;
    int64_t source = s.sourceStart + inClip, skip = 0;
    const auto level = [&](int64_t at) {
      float g = s.gain;
      if (at < s.fadeIn) g *= float(at) / float(s.fadeIn);
      if (s.length - at < s.fadeOut) g *= float(s.length - at) / float(s.fadeOut);
      return g;
    };
    if (c->plan) {
      c->tuner.read(c->reader, *c->plan, source, diskMono_.data(), int(to - from));
      float* o = out + (from - frame) * 2;
      for (int64_t i = 0; i < to - from; ++i) { const float g = level(inClip + i); o[2 * i] += diskMono_[size_t(2 * i)] * g; o[2 * i + 1] += diskMono_[size_t(2 * i + 1)] * g; }
      continue;
    }
    if (source < 0) { skip = std::min(-source, to - from); source = 0; }
    const int ch = c->reader.channels();
    const int64_t got = c->reader.read(source, diskMono_.data(), to - from - skip);
    float* o = out + (from + skip - frame) * 2;
    for (int64_t i = 0; i < got; ++i) {
      const float g = level(inClip + skip + i);
      o[2 * i] += diskMono_[size_t(i * ch)] * g;
      o[2 * i + 1] += diskMono_[size_t(i * ch + ch - 1)] * g;
    }
  }
}

void Session::follow(const std::atomic<int64_t>* target) {
  target_ = target;
  hand_ = double(start_);
  around_ = std::vector<std::atomic<float>>(size_t(kChunk * kChunks * 2));
  holds_ = std::vector<std::atomic<int64_t>>(size_t(kChunks));
  for (auto& h : holds_) h.store(-1);
}

// Keeps the pieces around the finger ready, more of them on the side it moves to.
bool Session::fillAround() {
  const int64_t at = position_.load(std::memory_order_relaxed), to = target_->load(std::memory_order_relaxed), here = std::max<int64_t>(0, at) / kChunk, way = to >= at ? 1 : -1;
  for (int64_t k = 0; k <= 56; ++k) {
    const int64_t ahead = k % 4 == 3 ? -(k / 4 + 1) : k - k / 4, piece = here + way * ahead;
    if (piece < 0 || piece * kChunk >= end_) continue;
    auto& hold = holds_[size_t(piece % kChunks)];
    if (hold.load(std::memory_order_relaxed) == piece) continue;
    hold.store(-1, std::memory_order_relaxed);
    auto& ctl = *controls_;
    bool anySolo = false;
    for (auto& c : ctl.tracks) anySolo |= c->solo.load(std::memory_order_relaxed);
    std::vector<float> sum(size_t(kChunk * 2), 0.0f);
    for (size_t t = 0; t < tracks_.size(); ++t) {
      TrackControls& c = *ctl.tracks[t];
      if (c.mute.load(std::memory_order_relaxed) || (anySolo && !c.solo.load(std::memory_order_relaxed))) continue;
      const float g = c.gain.load(std::memory_order_relaxed), pan = std::clamp(c.pan.load(std::memory_order_relaxed), -1.0f, 1.0f), l = g * std::min(1.0f, 1.0f - pan), r = g * std::min(1.0f, 1.0f + pan);
      for (int64_t f = 0; f < kChunk; f += kMaxBlock) {
        readTrack(*tracks_[t], piece * kChunk + f, diskMix_.data(), kMaxBlock);
        for (size_t i = 0; i < size_t(kMaxBlock); ++i) { sum[(size_t(f) + i) * 2] += diskMix_[2 * i] * l; sum[(size_t(f) + i) * 2 + 1] += diskMix_[2 * i + 1] * r; }
      }
    }
    std::atomic<float>* place = &around_[size_t(piece % kChunks * kChunk * 2)];
    for (size_t i = 0; i < sum.size(); ++i) place[i].store(sum[i], std::memory_order_relaxed);
    hold.store(piece, std::memory_order_release);
    return true;  // one piece at a time, so the newest place of the finger always counts
  }
  return false;
}

void Session::followed(float* out, int frames) noexcept {
  const double to = double(target_->load(std::memory_order_relaxed));
  // A jump further than sound could follow: start again there.
  if (std::fabs(to - hand_) > 6.0 * kRate) { hand_ = to; speed_ = 0; heard_ = 0; voice_ = -1; blend_ = 0; forward_ = 0; }
  const float master = controls_->masterGain.load(std::memory_order_relaxed);
  const bool fading = fadeRequested_.load(std::memory_order_relaxed);
  int64_t had = -1;
  const std::atomic<float>* place = nullptr;
  auto look = [&](int64_t f, int ch) -> float {
    if (f < 0) return 0;
    const int64_t piece = f / kChunk;
    if (piece != had) {
      had = piece;
      place = holds_[size_t(piece % kChunks)].load(std::memory_order_acquire) == piece ? &around_[size_t(piece % kChunks * kChunk * 2)] : nullptr;
    }
    return place ? place[size_t((f % kChunk) * 2 + ch)].load(std::memory_order_relaxed) : 0;
  };
  const auto ready = [&](int64_t f) { const int64_t piece = std::max<int64_t>(0, f) / kChunk; return piece * kChunk >= end_ || holds_[size_t(piece % kChunks)].load(std::memory_order_acquire) == piece; };
  // Moves the place that is heard to where the finger is. It looks a little
  // around for the spot where both sounds swing alike, so a held note goes on
  // without a bump.
  constexpr int kBlend = 480, kSearch = 384, kCompare = 512;
  const auto jump = [&](double finger) {
    int64_t best = std::max<int64_t>(0, int64_t(finger));
    if (!ready(best) || !ready(best + kBlend + kSearch)) return;
    if (voice_ >= 0) {
      double most = -1e30;
      const int64_t centre = best;
      for (int lag = -kSearch; lag <= kSearch; lag += 4) {
        if (centre + lag < 0) continue;
        double sum = 0, own = 1e-9;
        for (int k = 0; k < kCompare; k += 4) { const double a = look(voice_ + k, 0), b = look(centre + lag + k, 0); sum += a * b; own += b * b; }
        const double like = sum / std::sqrt(own);
        if (like > most) { most = like; best = centre + lag; }
      }
      leaving_ = voice_; blend_ = kBlend;
    }
    voice_ = best; since_ = 0;
  };
  float peak = 0;
  for (int i = 0; i < frames; ++i) {
    // The sound runs after the finger with about 50 ms, which turns its
    // steps into one smooth movement.
    speed_ += (std::clamp((to - hand_) / 2400.0, -16.0, 16.0) - speed_) / 600.0;
    hand_ += speed_;
    const double quick = std::fabs(speed_);
    const bool ahead = speed_ > 0.03;
    if (ahead) {
      const double off = hand_ - double(voice_);
      // Near the speed of the song it plays on by itself, and only a long way off it comes back to the finger.
      // Otherwise pieces of an eighth of a second, long enough for a syllable; shorter ones when it creeps.
      const bool own = quick > 0.75 && quick < 1.35;
      const int piece = own ? 0 : quick < 0.75 ? 2880 : 6240;
      if (voice_ < 0 || forward_ < 0.001) { voice_ = -1; jump(hand_); }
      else if (blend_ == 0 && (std::fabs(off) > (own ? 9600.0 : 24000.0) || (!own && since_ >= piece && std::fabs(off) > 480))) jump(hand_);
    }
    forward_ += ((ahead && voice_ >= 0 ? 1.0 : 0.0) - forward_) / 240.0;
    // Standing still is silence. Tape gets a little quieter when it runs very fast.
    const double want = fading ? 0 : ahead ? std::min(1.0, quick / 0.12) : std::min(1.0, quick / 0.06) / std::sqrt(std::max(1.0, quick / 2));
    heard_ += (want - heard_) / 240.0;
    const int64_t f = int64_t(std::floor(hand_));
    const float x = float(hand_ - double(f)), g = float(heard_) * master, w = float(forward_), old = float(blend_) / kBlend;
    for (int c = 0; c < 2; ++c) {
      const float a = look(f, c), b = look(f + 1, c);
      float v = (a + (b - a) * x) * (1 - w);
      if (voice_ >= 0 && w > 0.0005f) { float song = look(voice_, c) * (1 - old); if (blend_ > 0) song += look(leaving_, c) * old; v += song * w; }
      out[2 * i + c] = v * g;
      peak = std::max(peak, std::fabs(out[2 * i + c]));
    }
    if (voice_ >= 0) { ++voice_; ++since_; if (blend_ > 0) { --blend_; ++leaving_; } }
  }
  raisePeak(controls_->masterPeak, peak);
  position_.store(int64_t(hand_), std::memory_order_relaxed);
  if (fading && heard_ < 0.01) faded_.store(true);
}

int Session::straight(int64_t at, int frames) const {
  if (!loopTo_) return frames;
  const int64_t f = start_ + at, left = f < loopTo_ ? loopTo_ - f : (loopTo_ - loopFrom_) - (f - loopTo_) % (loopTo_ - loopFrom_);
  return int(std::min<int64_t>(frames, left));
}

void Session::render(Track& t, int64_t at, float* out, int n) {
  int64_t frame = start_ + at;
  const bool again = loopTo_ && frame >= loopTo_;
  if (again) frame = loopFrom_ + (frame - loopTo_) % (loopTo_ - loopFrom_);
  readTrack(t, frame, out, n);
  if (!loopTo_) return;
  constexpr int kSeam = 48;  // one millisecond of fade on each side of the seam, against a click
  for (int i = 0; i < n; ++i) {
    const int64_t left = loopTo_ - 1 - (frame + i), since = frame + i - loopFrom_;
    float g = left < kSeam ? float(left) / kSeam : 1.0f;
    if (again && since < kSeam) g = std::min(g, float(since) / kSeam);
    out[2 * i] *= g; out[2 * i + 1] *= g;
  }
}

void Session::retune(size_t track, const std::vector<std::shared_ptr<const TunePlan>>& plans) {
  if (track >= tracks_.size() || plans.size() != tracks_[track]->clips.size()) return;
  for (size_t i = 0; i < plans.size(); ++i) tracks_[track]->clips[i]->plan = plans[i];
  tracks_[track]->stale = true;
  for (auto& h : holds_) h.store(-1);  // while following a finger
}

// Makes what lies ahead once more, beside the sound that is being played.
void Session::refresh(Track& t) {
  if (!t.stale || t.turn.load(std::memory_order_acquire) >= 0) return;  // the last change has to be through first
  t.stale = false;
  const int64_t from = std::min(filled_, played_.load(std::memory_order_acquire) + 4096);
  if (from >= filled_) return;
  const int next = 1 - t.into;
  if (!t.rings[next]) t.rings[next] = std::make_unique<SpscRing>(t.rings[t.into]->capacity());
  SpscRing& ring = *t.rings[next];
  ring.read(nullptr, ring.available());
  for (int64_t at = from; at < filled_;) {
    const int n = straight(at, int(std::min<int64_t>(kMaxBlock, filled_ - at)));
    render(t, at, diskMix_.data(), n);
    ring.write(diskMix_.data(), size_t(n) * 2);
    at += n;
  }
  t.into = next;
  t.turn.store(from, std::memory_order_release);
}

bool Session::fill() {
  if (target_) return fillAround();
  for (auto& t : tracks_) refresh(*t);
  bool worked = false;
  // A few blocks at a time, so whoever wants to change something gets a turn.
  for (int blocks = 0; blocks < 8; ++blocks) {
    size_t space = size_t(-1);
    for (auto& t : tracks_) space = std::min(space, t->rings[t->into]->space());
    if (tracks_.empty() || space < kMaxBlock * 2) return worked;
    // Up to the end of the loop, or a whole block. The next round carries on
    // from the start of the loop, so the repeat has no gap.
    const int n = straight(filled_, kMaxBlock);
    for (auto& t : tracks_) {
      render(*t, filled_, diskMix_.data(), n);
      t->rings[t->into]->write(diskMix_.data(), size_t(n) * 2);
    }
    filled_ += n;
    worked = true;
  }
  return worked;
}

void Session::process(const float* in, float* out, int frames) noexcept {
  FlushTinyNumbers guard;
  if (target_) { followed(out, frames); return; }
  while (frames > 0) {
    int n = std::min(frames, kMaxBlock);
    if (countIn_ > 0) {
      n = int(std::min<int64_t>(n, countIn_));
      std::fill(out, out + n * 2, 0.0f);
      if (fadeRequested_.load(std::memory_order_relaxed)) faded_.store(true);
      else clicks(start_ - countIn_, out, n, std::max(0.35f, controls_->click.load(std::memory_order_relaxed)));
      if (!faded_.load(std::memory_order_relaxed)) countIn_ -= n;
      position_.store(start_ - countIn_, std::memory_order_relaxed);
    } else {
      if (loopTo_) n = int(std::min<int64_t>(n, loopTo_ - position_.load(std::memory_order_relaxed)));
      block(in, out, n);
      if (loopTo_ && position_.load(std::memory_order_relaxed) >= loopTo_) position_.store(loopFrom_, std::memory_order_relaxed);
    }
    if (in) in += n;
    out += n * 2;
    frames -= n;
  }
}

// A short tick on every beat of the song, higher on the first beat of a bar.
void Session::clicks(int64_t frame, float* out, int n, float gain) noexcept {
  const double perBeat = kRate * 60.0 / std::clamp(song_.bpm, 20.0, 400.0);
  const int bar = std::max(1, song_.beatsPerBar);
  for (int i = 0; i < n; ++i) {
    // The first sample of beat b is the first one at or after b * perBeat.
    const int64_t f = frame + i, beat = int64_t(std::floor(double(f) / perBeat + 1e-9));
    const double since = double(f) - std::ceil(double(beat) * perBeat - 1e-6);
    if (since < 0 || since > 1440) continue;
    const bool first = ((beat % bar) + bar) % bar == 0;
    const double hz = first ? 1760.0 : 1175.0;
    const float v = gain * float(std::cos(2 * 3.14159265358979 * hz * since / kRate) * std::exp(-since / 260.0));
    out[2 * i] += v; out[2 * i + 1] += v;
  }
}

// The next frames of a track, into scratch_.
void Session::take(Track& t, int64_t at, int n) noexcept {
  const auto read = [&](SpscRing& ring, float* to, size_t want) {
    // After a dropout the late audio is thrown away, not played late.
    // Otherwise this track would run behind the others from then on.
    if (t.owed) t.owed -= int64_t(ring.read(nullptr, size_t(t.owed)));
    const size_t got = t.owed ? 0 : ring.read(to, want);
    std::fill(to + got, to + want, 0.0f);
    t.owed += int64_t(want - got);
    return want - got;
  };
  const size_t want = size_t(n) * 2;
  size_t missed = read(*t.rings[t.live], scratch_.data(), want);
  const int64_t turn = t.turn.load(std::memory_order_acquire);
  if (turn >= 0 && at + n > turn) {
    const size_t keep = size_t(std::max<int64_t>(0, turn - at)) * 2, blend = std::min<size_t>(want - keep, 480);
    const bool had = missed == 0;
    t.owed = std::max<int64_t>(0, at - turn) * 2;
    missed = read(*t.rings[1 - t.live], dry_.data(), want - keep);
    for (size_t i = 0; i < want - keep; ++i) {
      const float x = had && i < blend ? float(i / 2 + 1) / float(blend / 2 + 1) : 1.0f;
      scratch_[keep + i] += (dry_[i] - scratch_[keep + i]) * x;
    }
    t.live = 1 - t.live;
    t.turn.store(-1, std::memory_order_release);
  }
  if (missed) missed_.fetch_add(int64_t(missed) / 2, std::memory_order_relaxed);
}

// One effect after the other. A switch fades over 10 ms and a turned knob gets
// to its new place within a tenth of a second, so neither of them clicks.
void Session::run(Chain& chain, const ChainControls& c, float* x, int n, int track) noexcept {
  std::vector<Slot>& effects = chain.slots;
  const bool fresh = chain.fresh;
  chain.fresh = false;
  const size_t want = size_t(n) * 2;
  Watch& watch = controls_->watch;
  const int seen = watch.track.load(std::memory_order_relaxed) == track ? watch.effect.load(std::memory_order_relaxed) : -1;
  const auto look = [&](size_t e) {
    if (int(e) != seen) return;
    const float down = effects[e].effect->reduction();
    float old = watch.reduction.load(std::memory_order_relaxed);
    while (down < old && !watch.reduction.compare_exchange_weak(old, down, std::memory_order_relaxed)) {}
    uint32_t at = watch.at.load(std::memory_order_relaxed);
    for (int i = 0; i < n; ++i, ++at) for (uint32_t ch = 0; ch < 2; ++ch) watch.sound[(at % Watch::kFrames) * 2 + ch].store(x[2 * i + int(ch)], std::memory_order_relaxed);
    watch.at.store(at, std::memory_order_release);
  };
  for (size_t e = 0; e < effects.size(); ++e) {
    Slot& s = effects[e];
    if (!s.effect) continue;
    const bool on = c.on[e].load(std::memory_order_relaxed);
    if (fresh) s.wet = on ? 1.0f : 0.0f;
    // A turned knob moves in steps too small to be heard.
    const auto turn = [&](int frames) {
      bool more = false;
      const float near = 1 - std::exp(-float(frames) / 1200.0f);
      for (size_t k = 0; k < s.params; ++k) {
        const float goal = c.param[e][k].load(std::memory_order_relaxed);
        if (s.now[k] == goal) continue;
        const bool there = fresh || s.wet <= 0 || std::fabs(goal - s.now[k]) < 1e-3f * std::max(0.05f, std::fabs(goal));
        s.now[k] = there ? goal : s.now[k] + near * (goal - s.now[k]);
        s.effect->set(k, s.now[k]);
        more |= !there;
      }
      return more;
    };
    const auto play = [&](float* sound) {
      for (int at = 0; at < n;) {
        const int part = std::min(32, n - at);
        if (!turn(part)) { s.effect->process(sound + 2 * at, n - at); return; }
        s.effect->process(sound + 2 * at, part);
        at += part;
      }
    };
    if (!on && s.wet <= 0) {
      turn(n);
      if (!s.idle) { s.effect->reset(); s.idle = true; }
      continue;  // a switched-off effect costs nothing
    }
    s.idle = false;
    if (on && s.wet >= 1) { play(x); look(e); continue; }
    std::copy(x, x + want, dry_.begin());
    play(x);
    const float step = (on ? 1.0f : -1.0f) / 480.0f;
    for (int i = 0; i < n; ++i) {
      s.wet = std::clamp(s.wet + step, 0.0f, 1.0f);
      for (int ch = 0; ch < 2; ++ch) { const float d = dry_[size_t(2 * i + ch)]; float& v = x[2 * i + ch]; v = d + s.wet * (v - d); }
    }
    look(e);
  }
}

void Session::block(const float* in, float* out, int n) noexcept {
  std::fill(out, out + n * 2, 0.0f);
  if (faded_.load(std::memory_order_relaxed) || ended_.load(std::memory_order_relaxed)) return;
  if (recorder && in) recorder->push(in, n);

  auto& ctl = *controls_;
  bool anySolo = false;
  for (auto& c : ctl.tracks) anySolo |= c->solo.load(std::memory_order_relaxed);

  const int measure = ctl.meter.track.load(std::memory_order_relaxed);
  // Cleared here as well, because a block of the track before may have ended after the change was asked for.
  if (measure != metered_) { meter_.reset(); metered_ = measure; ctl.meter.clear(); }
  for (size_t k = 0; k < tracks_.size(); ++k) {
    Track& t = *tracks_[k];
    TrackControls& c = *ctl.tracks[k];
    take(t, run_, n);

    if (!t.leaving)
      if (Chain* next = t.coming.exchange(nullptr, std::memory_order_acquire)) { t.leaving = std::move(t.effects); t.effects.reset(next); t.fade = kChangeOver; }
    if (t.leaving) {
      std::copy(scratch_.begin(), scratch_.begin() + long(n) * 2, old_.begin());
      run(*t.leaving, c.chains[t.leaving->bank], old_.data(), n, -3);
      run(*t.effects, c.chains[t.effects->bank], scratch_.data(), n, int(k));
      for (int i = 0; i < n; ++i) {
        const float share = float(t.fade > 0 ? t.fade-- : 0) / float(kChangeOver);
        for (int ch = 0; ch < 2; ++ch) { float& v = scratch_[size_t(2 * i + ch)]; v += share * (old_[size_t(2 * i + ch)] - v); }
      }
      // Given back to be thrown away, because this thread may not do that.
      if (t.fade <= 0 && !t.gone.load(std::memory_order_acquire)) { t.gone.store(t.leaving.release(), std::memory_order_release); t.changing.store(false, std::memory_order_release); }
    } else run(*t.effects, c.chains[t.effects->bank], scratch_.data(), n, int(k));

    const bool silent = c.mute.load(std::memory_order_relaxed) ||
                        (anySolo && !c.solo.load(std::memory_order_relaxed));
    const float g = silent ? 0.0f : c.gain.load(std::memory_order_relaxed);
    const float pan = std::clamp(c.pan.load(std::memory_order_relaxed), -1.0f, 1.0f);
    // Centre leaves a track at full level; panning turns one side down.
    const float targetL = g * std::min(1.0f, 1.0f - pan), targetR = g * std::min(1.0f, 1.0f + pan);
    if (first_) { t.left = targetL; t.right = targetR; }
    float peak = 0;
    for (int i = 0; i < n; ++i) {
      t.left += 0.005f * (targetL - t.left);
      t.right += 0.005f * (targetR - t.right);
      const float l = scratch_[size_t(2 * i)] * t.left, r = scratch_[size_t(2 * i + 1)] * t.right;
      peak = std::max({peak, std::fabs(l), std::fabs(r)});
      out[2 * i] += l; out[2 * i + 1] += r;
      if (int(k) == measure) { measured_[size_t(2 * i)] = l; measured_[size_t(2 * i + 1)] = r; }
    }
    raisePeak(c.peak, peak);
    if (int(k) == measure) meter_.run(ctl.meter, measured_.data(), n);
  }

  // While a take is recorded nothing may come late, so the whole song goes without.
  if (!recorder) run(whole_, ctl.master.chains[0], out, n, -1);

  const float targetMaster = ctl.masterGain.load(std::memory_order_relaxed);
  if (first_) master_ = targetMaster;
  const bool fading = fadeRequested_.load(std::memory_order_relaxed);
  const int64_t at = position_.load(std::memory_order_relaxed);
  float peak = 0;
  for (int i = 0; i < n; ++i) {
    master_ += 0.005f * (targetMaster - master_);
    if (fading) fade_ = std::max(0.0f, fade_ - 1.0f / 240.0f);  // 5 ms
    out[2 * i] *= master_ * fade_; out[2 * i + 1] *= master_ * fade_;
    peak = std::max({peak, std::fabs(out[2 * i]), std::fabs(out[2 * i + 1])});
  }
  raisePeak(ctl.masterPeak, peak);
  if (measure < 0) meter_.run(ctl.meter, out, n);
  const float click = ctl.click.load(std::memory_order_relaxed);
  if (click > 0 && !fading) clicks(at, out, n, click);
  first_ = false;
  run_ += n;
  played_.store(run_, std::memory_order_release);
  const int64_t now = at + n;
  position_.store(now, std::memory_order_relaxed);
  if (fading && fade_ <= 0) faded_.store(true);
  if (!runPastEnd && !loopTo_ && now >= end_) ended_.store(true);
}

}  // namespace million
