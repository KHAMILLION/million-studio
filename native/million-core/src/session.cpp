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
// Decibels as a factor. The lowest place of a volume line is silence.
float levelOf(float db) { return db <= -59.95f ? 0.0f : std::exp(std::min(db, 24.0f) * 0.11512925f); }
}  // namespace

int64_t SongSpec::endFrame() const {
  int64_t end = 0;
  for (auto& t : tracks) for (auto& c : t.clips) end = std::max(end, c.timelineStart + c.length);
  return end;
}

bool parseLane(const std::string& text, std::vector<LanePoint>& out) {
  out.clear();
  const char* c = text.c_str();
  while (*c) {
    double v[3];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || !std::isfinite(x)) return false; c = *stop ? stop + 1 : stop; }
    if (!out.empty() && int64_t(v[0]) <= out.back().frame) return false;
    out.push_back({int64_t(v[0]), float(v[1]), v[2] > 0});
  }
  return true;
}

void TrackControls::route(int to, const std::vector<SendSpec>& list) {
  for (size_t i = 0; i < size_t(kMaxSends); ++i) {
    // The volume first, so a new one never begins with that of another.
    send[i] = i < list.size() ? list[i].gain : 0.0f;
    before[i] = i < list.size() && list[i].before;
    sendTo[i] = i < list.size() ? list[i].to : -1;
  }
  out = to;
}

MixControls::MixControls(const SongSpec& song) : masterGain(song.masterGain), click(song.click), clickSound(song.clickSound) {
  for (auto& t : song.tracks) {
    auto c = std::make_unique<TrackControls>();
    c->gain = t.gain; c->pan = t.pan; c->mute = t.mute; c->solo = t.solo; c->safe = t.safe;
    c->chains[0].take(t.effects);
    c->route(t.out, t.sends);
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
    key[i] = effects[i].key;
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
    auto t = std::make_unique<Track>(spec.kind == TrackKind::Audio ? size_t(std::max(prefetch, kMaxBlock * 2)) * 2 : 2);
    t->kind = spec.kind; t->out = spec.out; t->times = spec.times;
    (spec.kind == TrackKind::Audio ? t->dry : t->sum).assign(size_t(kMaxBlock) * 2, 0.0f);
    t->effects = std::make_unique<Chain>();
    t->effects->slots = slots(spec.effects, spec.lanes, tail, spec.kind == TrackKind::Shared);
    if (tracks_.size() < controls_->tracks.size()) t->effects->bank = controls_->tracks[tracks_.size()]->chain.load();
    t->lanes = lanesOf(spec.lanes, spec.effects, t->effects->bank);
    tracks_.push_back(std::move(t));
  }
  whole_.slots = slots(song_.master, song_.masterLanes, tail);
  wholeLanes_ = lanesOf(song_.masterLanes, song_.master, 0);
  end_ += int64_t(tail * kRate);  // let echoes and reverb finish
}

// ---- Lines that move a knob ----

float Session::Lane::value(int64_t f) const noexcept {
  const size_t n = points.size();
  if (f <= points[0].frame) return points[0].value;
  if (f >= points[n - 1].frame) return points[n - 1].value;
  if (at + 1 >= n || points[at].frame > f) at = 0;
  if (points[at + 1].frame <= f) {
    // Mostly the next one. After a jump it is looked for.
    if (at + 2 < n && points[at + 2].frame > f) ++at;
    else at = size_t(std::upper_bound(points.begin(), points.end(), f, [](int64_t v, const LanePoint& p) { return v < p.frame; }) - points.begin()) - 1;
  }
  const LanePoint &a = points[at], &b = points[at + 1];
  return a.hold ? a.value : a.value + (b.value - a.value) * float(double(f - a.frame) / double(b.frame - a.frame));
}
int Session::knobOf(const std::string& target, const std::vector<EffectSpec>& effects) {
  if (target == "gain") return 0;
  if (target == "pan") return 1;
  if (target.rfind("send:", 0) == 0) { const int i = std::atoi(target.c_str() + 5); return i < 0 || i >= kMaxSends ? -1 : 8 + i; }
  const size_t colon = target.find(':', 3);
  if (target.rfind("fx:", 0) != 0 || colon == std::string::npos) return -1;
  const int e = std::atoi(target.c_str() + 3);
  if (e < 0 || e >= kMaxEffects || size_t(e) >= effects.size()) return -1;
  const std::string name = target.substr(colon + 1);
  if (name == "on") return 64 + 64 * e + 63;
  const auto info = effectParams(effects[size_t(e)].type);
  for (size_t k = 0; k < info.size() && k < kMaxParams; ++k) if (name == info[k].name) return 64 + 64 * e + int(k);
  return -1;
}
std::unique_ptr<Session::Lanes> Session::lanesOf(const std::vector<LaneSpec>& list, const std::vector<EffectSpec>& effects, int bank) {
  auto out = std::make_unique<Lanes>();
  out->bank = bank;
  for (const LaneSpec& l : list) {
    if (l.points.empty()) continue;
    Lane lane; lane.points = l.points; lane.knob = knobOf(l.target, effects);
    if (lane.knob >= 64 && (lane.knob & 63) < int(kMaxParams)) {
      const ParamInfo info = effectParams(effects[size_t((lane.knob - 64) / 64)].type)[size_t(lane.knob & 63)];
      for (auto& p : lane.points) p.value = std::clamp(p.value, info.min, info.max);
    }
    if (lane.knob >= 0) (lane.knob < 64 ? out->mix : out->fx).push_back(std::move(lane));
  }
  return out;
}
const Session::Lane* Session::laneOf(const std::vector<Lane>& list, int knob, int held) noexcept {
  if (knob == held) return nullptr;
  for (const Lane& l : list) if (l.knob == knob) return &l;
  return nullptr;
}
void Session::relane(size_t track, const std::vector<LaneSpec>& lanes) {
  if (track >= tracks_.size()) return;
  Track& t = *tracks_[track];
  song_.tracks[track].lanes = lanes;
  delete t.oldLanes.exchange(nullptr);
  delete t.newLanes.exchange(lanesOf(lanes, song_.tracks[track].effects, controls_->tracks[track]->chain.load()).release());
  for (auto& h : holds_) h.store(-1);  // while following a finger
}

void Session::relaneWhole(const std::vector<LaneSpec>& lanes) {
  song_.masterLanes = lanes;
  delete oldWhole_.exchange(nullptr);
  delete newWhole_.exchange(lanesOf(lanes, song_.master, 0).release());
}

std::vector<Session::Slot> Session::slots(const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes, float& tail, bool shared) {
  std::vector<Slot> out;
  for (size_t i = 0; i < effects.size() && i < size_t(kMaxEffects); ++i) {
    Slot slot;
    slot.effect = makeEffect(effects[i].type);
    if (slot.effect) {
      for (auto& [name, value] : effects[i].params) slot.effect->set(name, value);
      slot.effect->prepare(kRate);
      // The first one that adds something of its own gives only that. The rest is in the song already.
      if (shared && slot.effect->alone(true)) { slot.alone = true; shared = false; }
      if (effects[i].enabled) tail = std::max(tail, slot.effect->tailSeconds());
      // A line may open an echo further than its knob stands.
      for (const LaneSpec& l : lanes) {
        const std::string mine = "fx:" + std::to_string(i) + ":";
        if (!effects[i].enabled || l.points.empty() || l.target.rfind(mine, 0) != 0 || l.target == mine + "on") continue;
        for (auto& p : effectParams(effects[i].type)) {
          if (l.target != mine + p.name) continue;
          float own = p.initial, most = l.points[0].value;
          for (auto& [name, value] : effects[i].params) if (name == p.name) own = value;
          for (auto& x : l.points) most = std::max(most, x.value);
          slot.effect->set(p.name, most); tail = std::max(tail, slot.effect->tailSeconds()); slot.effect->set(p.name, own);
        }
      }
      slot.params = std::min(kMaxParams, effectParams(effects[i].type).size());
    }
    out.push_back(std::move(slot));
  }
  return out;
}

bool Session::rechain(size_t track, const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes) {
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
  next->slots = slots(effects, lanes, tail, t.kind == TrackKind::Shared);
  next->bank = bank;
  c.chains[bank].take(effects);
  c.chain.store(bank);
  t.changing.store(true);
  song_.tracks[track].effects = effects;
  relane(track, lanes);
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
  if (t.times.empty()) { readClips(t, frame, out, frames); return; }
  const DrySound dry = [&](int64_t from, float* to, int n) { readClips(t, from, to, n); };
  while (frames > 0) {
    int n = frames;
    const TimeFx* on = nullptr;
    for (const TimeFx& f : t.times) {
      if (f.start > frame) { n = int(std::min<int64_t>(n, f.start - frame)); break; }
      if (frame < f.start + f.length) { on = &f; n = int(std::min<int64_t>(n, f.start + f.length - frame)); break; }
    }
    if (on) t.timed.read(*on, frame, out, n, dry); else readClips(t, frame, out, n);
    frame += n; out += n * 2; frames -= n;
  }
}

/** How loud a fade is after a share of its way from silence. */
static float shaped(float x, int shape) noexcept { return shape == 1 ? std::sin(x * 1.5707963f) : shape == 2 ? x * x : shape == 3 ? x * x * (3 - 2 * x) : x; }

void Session::readClips(Track& t, int64_t frame, float* out, int frames) {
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
      if (at < s.fadeIn) g *= shaped(float(at) / float(s.fadeIn), s.inShape);
      if (s.length - at < s.fadeOut) g *= shaped(float(s.length - at) / float(s.fadeOut), s.outShape);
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

void Session::beginAt(int64_t frame) { hand_ = asked_ = double(frame); position_.store(frame); }
void Session::follow(const std::atomic<int64_t>* target) {
  target_ = target;
  hand_ = asked_ = double(start_);
  around_ = std::vector<std::atomic<float>>(size_t(kChunk * kChunks * 2));
  holds_ = std::vector<std::atomic<int64_t>>(size_t(kChunks));
  for (auto& h : holds_) h.store(-1);
}

// Keeps the pieces around the finger ready, more of them on the side it moves to.
bool Session::fillAround() {
  const int64_t here = std::max<int64_t>(0, position_.load(std::memory_order_relaxed)) / kChunk;
  const int way = heading_.load(std::memory_order_relaxed);
  for (int64_t k = 0; k <= 58; ++k) {
    // Close by on both sides first, because a finger may turn around at any moment.
    const int64_t j = k - 2, ahead = k <= 4 ? (k % 2 ? (k + 1) / 2 : -(k / 2)) : j % 4 == 3 ? -(j / 4 + 1) : j - j / 4, piece = here + (way ? way : 1) * ahead;
    if (piece < 0 || piece * kChunk >= end_) continue;
    auto& hold = holds_[size_t(piece % kChunks)];
    if (hold.load(std::memory_order_relaxed) == piece) continue;
    hold.store(-1, std::memory_order_relaxed);
    auto& ctl = *controls_;
    bool anySolo = false;
    for (auto& c : ctl.tracks) anySolo |= c->solo.load(std::memory_order_relaxed);
    std::vector<float> sum(size_t(kChunk * 2), 0.0f);
    const int64_t middle = piece * kChunk + kChunk / 2;
    // Volume and side of a track as they are there, with its lines.
    const auto sides = [&](size_t t, float& l, float& r) {
      const TrackControls& c = *ctl.tracks[t];
      float g = c.gain.load(std::memory_order_relaxed), pan = c.pan.load(std::memory_order_relaxed);
      for (const LaneSpec& x : song_.tracks[t].lanes) {
        if (x.points.empty()) continue;
        Lane lane; lane.points = x.points;
        if (x.target == "gain") g = levelOf(lane.value(middle)); else if (x.target == "pan") pan = lane.value(middle);
      }
      pan = std::clamp(pan, -1.0f, 1.0f);
      l *= g * std::min(1.0f, 1.0f - pan); r *= g * std::min(1.0f, 1.0f + pan);
    };
    for (size_t t = 0; t < tracks_.size(); ++t) {
      if (tracks_[t]->kind != TrackKind::Audio || !heard(t, anySolo)) continue;
      float l = 1, r = 1;
      sides(t, l, r);
      const int out = ctl.tracks[t]->out.load(std::memory_order_relaxed);
      if (out >= 0 && size_t(out) < tracks_.size() && tracks_[size_t(out)]->kind == TrackKind::Group) { if (!heard(size_t(out), anySolo)) continue; sides(size_t(out), l, r); }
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
  const double to = double(target_->load(std::memory_order_relaxed)), moved = to - asked_;
  still_ += frames;
  const bool far = std::fabs(to - hand_) > 6.0 * kRate;
  if (moved != 0) {
    const int side = moved > 0 ? 1 : -1;
    back_ = side == way_ ? 0 : back_ + std::fabs(moved);
    // The finger turned around. The sound turns with it at once, and does not
    // first run on to where the finger was.
    if (back_ > 96 && !far) {
      way_ = side; back_ = 0; hand_ = to;
      speed_ = std::clamp(moved / double(std::max(still_, 480)), -16.0, 16.0);
      heading_.store(way_, std::memory_order_relaxed);
    }
    asked_ = to; still_ = 0;
  }
  // A jump further than sound could follow: start again there.
  if (far) { hand_ = to; speed_ = 0; heard_ = 0; voice_ = kNowhere; blend_ = 0; }
  const Lane* line = wholeLanes_ ? laneOf(wholeLanes_->mix, 0, controls_->master.held.load(std::memory_order_relaxed)) : nullptr;
  const float master = line ? levelOf(line->value(position_.load(std::memory_order_relaxed))) : controls_->masterGain.load(std::memory_order_relaxed);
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
  // without a bump. Each sound is read in its own direction.
  constexpr int kBlend = 480, kSearch = 384, kCompare = 512;
  const auto jump = [&](double finger) {
    int64_t best = std::max<int64_t>(0, int64_t(finger));
    if (!ready(best) || !ready(best + way_ * (kBlend + kSearch))) return;
    if (voice_ != kNowhere) {
      double most = -1e30;
      const int64_t centre = best;
      for (int lag = -kSearch; lag <= kSearch; lag += 4) {
        if (centre + lag < 0) continue;
        double sum = 0, own = 1e-9;
        for (int k = 0; k < kCompare; k += 4) { const double a = look(voice_ + turned_ * k, 0), b = look(centre + lag + way_ * k, 0); sum += a * b; own += b * b; }
        const double like = sum / std::sqrt(own);
        if (like > most) { most = like; best = centre + lag; }
      }
      leaving_ = voice_; left_ = turned_; blend_ = kBlend;
    }
    voice_ = best; turned_ = way_; since_ = 0;
  };
  float peak = 0;
  for (int i = 0; i < frames; ++i) {
    // The sound runs after the finger with about 50 ms, which turns its
    // steps into one smooth movement.
    speed_ += (std::clamp((to - hand_) / 2400.0, -16.0, 16.0) - speed_) / 600.0;
    hand_ += speed_;
    const double quick = std::fabs(speed_);
    const bool going = speed_ * way_ > 0.03;
    if (going) {
      const double off = hand_ - double(voice_);
      // Near the speed of the song it plays on by itself, and only a long way off it comes back to the finger.
      // Otherwise pieces of an eighth of a second, long enough for a syllable; shorter ones when it creeps.
      const bool own = quick > 0.75 && quick < 1.35;
      const int piece = own ? 0 : quick < 0.75 ? 2880 : 6240;
      if (voice_ == kNowhere || heard_ < 0.001) { voice_ = kNowhere; blend_ = 0; jump(hand_); }
      else if (turned_ != way_) jump(hand_);
      else if (blend_ == 0 && (std::fabs(off) > (own ? 9600.0 : 24000.0) || (!own && since_ >= piece && std::fabs(off) > 480))) jump(hand_);
    }
    // Standing still is silence.
    const double want = fading || !going || voice_ == kNowhere ? 0 : std::min(1.0, quick / 0.12);
    heard_ += (want - heard_) / 240.0;
    const float g = float(heard_) * master, old = float(blend_) / kBlend;
    for (int c = 0; c < 2; ++c) {
      float v = 0;
      if (voice_ != kNowhere && heard_ > 0.0005) { v = look(voice_, c) * (1 - old); if (blend_ > 0) v += look(leaving_, c) * old; }
      out[2 * i + c] = v * g;
      peak = std::max(peak, std::fabs(out[2 * i + c]));
    }
    if (voice_ != kNowhere) { voice_ += turned_; ++since_; if (blend_ > 0) { --blend_; leaving_ += left_; } }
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

void Session::retime(size_t track, const std::vector<TimeFx>& times) {
  if (track >= tracks_.size()) return;
  tracks_[track]->times = song_.tracks[track].times = times;
  tracks_[track]->stale = true;
  for (auto& h : holds_) h.store(-1);  // while following a finger
}

// Makes what lies ahead once more, beside the sound that is being played.
void Session::refresh(Track& t) {
  if (t.kind != TrackKind::Audio) return;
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
  // Lines and chains the sound has let go of. While the old line lies here, the next one cannot be taken.
  for (auto& t : tracks_) { delete t->oldLanes.exchange(nullptr); delete t->gone.exchange(nullptr); }
  delete oldWhole_.exchange(nullptr);
  if (target_) return fillAround();
  for (auto& t : tracks_) refresh(*t);
  bool worked = false;
  // A few blocks at a time, so whoever wants to change something gets a turn.
  for (int blocks = 0; blocks < 8; ++blocks) {
    size_t space = size_t(-1);
    for (auto& t : tracks_) if (t->kind == TrackKind::Audio) space = std::min(space, t->rings[t->into]->space());
    if (space == size_t(-1) || space < kMaxBlock * 2) return worked;
    // Up to the end of the loop, or a whole block. The next round carries on
    // from the start of the loop, so the repeat has no gap.
    const int n = straight(filled_, kMaxBlock);
    for (auto& t : tracks_) {
      if (t->kind != TrackKind::Audio) continue;
      render(*t, filled_, diskMix_.data(), n);
      t->rings[t->into]->write(diskMix_.data(), size_t(n) * 2);
    }
    filled_ += n;
    worked = true;
  }
  return worked;
}

void Session::hear(int track) {
  mouthTrack_ = track >= 0 && size_t(track) < tracks_.size() ? track : -1;
  mouth_ = std::make_unique<Chain>();
  if (mouthTrack_ < 0) return;
  float tail = 0;
  mouth_->slots = slots(song_.tracks[size_t(track)].effects, {}, tail);
  mouth_->bank = controls_->tracks[size_t(track)]->chain.load();
}
void Session::play(std::shared_ptr<Player> p, int track) {
  player = std::move(p);
  handTrack_ = track >= 0 && size_t(track) < tracks_.size() ? track : -1;
  fingers_ = std::make_unique<Chain>();
  if (handTrack_ < 0) return;
  float tail = 0;
  fingers_->slots = slots(song_.tracks[size_t(track)].effects, {}, tail);
  fingers_->bank = controls_->tracks[size_t(track)]->chain.load();
}
void Session::hands(float* out, int n, int64_t at) noexcept {
  if (!player || !fingers_) return;
  std::fill(scratch_.begin(), scratch_.begin() + long(n) * 2, 0.0f);
  player->render(scratch_.data(), n, at, !silent);
  float left = player->gain.load(std::memory_order_relaxed), right = left;
  if (handTrack_ >= 0) {
    TrackControls& c = *controls_->tracks[size_t(handTrack_)];
    if (c.chain.load(std::memory_order_relaxed) == fingers_->bank) run(*fingers_, c.chains[fingers_->bank], scratch_.data(), n, -4);
    const float level = c.gain.load(std::memory_order_relaxed), pan = std::clamp(c.pan.load(std::memory_order_relaxed), -1.0f, 1.0f);
    left *= level * std::min(1.0f, 1.0f - pan); right *= level * std::min(1.0f, 1.0f + pan);
  }
  if (first_) { handLeft_ = left; handRight_ = right; }
  for (int i = 0; i < n; ++i) { handLeft_ += 0.003f * (left - handLeft_); handRight_ += 0.003f * (right - handRight_); out[2 * i] += scratch_[size_t(2 * i)] * handLeft_; out[2 * i + 1] += scratch_[size_t(2 * i + 1)] * handRight_; }
}
// Who sings hears the microphone, a little late, as late as the phone is. It is
// never part of the recording.
void Session::mouth(const float* in, float* out, int n) noexcept {
  const float open = controls_->mouth.load(std::memory_order_relaxed);
  if (!mouth_ || (open <= 0 && mouthLeft_ < 1e-5f && mouthRight_ < 1e-5f)) return;
  for (int i = 0; i < n; ++i) scratch_[size_t(2 * i)] = scratch_[size_t(2 * i + 1)] = in ? in[i] : 0.0f;
  float left = open, right = open;
  if (mouthTrack_ >= 0) {
    TrackControls& c = *controls_->tracks[size_t(mouthTrack_)];
    // Another chain came in between: then the voice is heard as it is.
    if (c.chain.load(std::memory_order_relaxed) == mouth_->bank) run(*mouth_, c.chains[mouth_->bank], scratch_.data(), n, -3);
    const float level = c.gain.load(std::memory_order_relaxed), pan = std::clamp(c.pan.load(std::memory_order_relaxed), -1.0f, 1.0f);
    left *= level * std::min(1.0f, 1.0f - pan); right *= level * std::min(1.0f, 1.0f + pan);
  }
  for (int i = 0; i < n; ++i) {
    mouthLeft_ += 0.003f * (left - mouthLeft_); mouthRight_ += 0.003f * (right - mouthRight_);
    out[2 * i] += scratch_[size_t(2 * i)] * mouthLeft_; out[2 * i + 1] += scratch_[size_t(2 * i + 1)] * mouthRight_;
  }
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
      if (!faded_.load(std::memory_order_relaxed)) { mouth(in, out, n); hands(out, n, start_ - countIn_); countIn_ -= n; }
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

// One sample of the metronome, `t` frames after the beat. All of them are made
// here and need no files. The first beat of a bar is higher, or longer.
static double clickAt(int sound, double t, bool first) noexcept {
  constexpr double kTurn = 2 * 3.14159265358979 / kRate;
  if (sound == 1)  // a short wooden tick
    return (std::sin(kTurn * (first ? 2500 : 1900) * t) + 0.5 * std::sin(kTurn * (first ? 4100 : 3150) * t)) * std::exp(-t / 95.0) * std::min(1.0, t / 8);
  if (sound == 2) {  // a hi-hat: noise without its low part, a little open on the first beat
    const auto noise = [](int64_t k) { uint32_t h = uint32_t(k) * 2654435761u; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16; return double(h) / 2147483648.0 - 1; };
    const int64_t k = int64_t(t);
    return 0.3 * (noise(k + 2) - 2 * noise(k + 1) + noise(k)) * std::exp(-t / (first ? 1500.0 : 620.0));
  }
  if (sound == 3) {  // a cowbell: two tones that do not fit
    const double low = kTurn * (first ? 640 : 540) * t, high = kTurn * (first ? 948 : 800) * t;
    double v = 0;
    for (int k = 1; k <= 7; k += 2) v += (std::sin(low * k) + std::sin(high * k)) / k;
    return 0.45 * v * (0.35 * std::exp(-t / 2600.0) + 0.65 * std::exp(-t / 500.0)) * std::min(1.0, t / 16);
  }
  return std::cos(kTurn * (first ? 1760.0 : 1175.0) * t) * std::exp(-t / 260.0);
}
// Heard on every beat of the song.
void Session::clicks(int64_t frame, float* out, int n, float gain) noexcept {
  const double perBeat = kRate * 60.0 / std::clamp(song_.bpm, 20.0, 400.0);
  const int bar = std::max(1, song_.beatsPerBar), sound = controls_->clickSound.load(std::memory_order_relaxed);
  const double longest = sound == 3 ? 9600 : sound == 2 ? 7200 : 1440;
  for (int i = 0; i < n; ++i) {
    // The first sample of beat b is the first one at or after b * perBeat.
    const int64_t f = frame + i, beat = int64_t(std::floor(double(f) / perBeat + 1e-9));
    const double since = double(f) - std::ceil(double(beat) * perBeat - 1e-6);
    if (since < 0 || since > longest) continue;
    const float v = gain * float(clickAt(sound, since, ((beat % bar) + bar) % bar == 0) * std::min(1.0, (longest - since) / 240));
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
void Session::run(Chain& chain, const ChainControls& c, float* x, int n, int track, const Lanes* lanes, int held) noexcept {
  const int64_t place = position_.load(std::memory_order_relaxed);
  if (lanes && lanes->bank != chain.bank) lanes = nullptr;  // they belong to another chain
  std::vector<Slot>& effects = chain.slots;
  const bool fresh = chain.fresh;
  chain.fresh = false;
  const size_t want = size_t(n) * 2;
  Watch& watch = controls_->watch;
  const int seen = watch.track.load(std::memory_order_relaxed) == track ? watch.effect.load(std::memory_order_relaxed) : -1;
  const auto topOf = [&] { float top = 0; for (size_t i = 0; i < want; ++i) top = std::max(top, std::fabs(x[i])); return top; };
  const auto look = [&](size_t e) {
    if (int(e) != seen) return;
    raisePeak(watch.out, topOf());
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
    // The lines on this effect.
    const Lane* line[kMaxParams] = {};
    const Lane* turnedOn = nullptr;
    bool moves = false;
    if (lanes && !lanes->fx.empty()) {
      const int first = 64 + 64 * int(e);
      for (size_t k = 0; k < s.params; ++k) if ((line[k] = laneOf(lanes->fx, first + int(k), held))) moves = true;
      turnedOn = laneOf(lanes->fx, first + 63, held);
    }
    const bool on = c.on[e].load(std::memory_order_relaxed) && (!turnedOn || turnedOn->value(place) >= 0.5f);
    const int key = c.key[e].load(std::memory_order_relaxed);
    const float* other = key >= 0 && size_t(key) < tracks_.size() && tracks_[size_t(key)]->keyed ? tracks_[size_t(key)]->dry.data() : nullptr;
    if (fresh) s.wet = on ? 1.0f : 0.0f;
    // A turned knob moves in steps too small to be heard.
    const auto turn = [&](int frames, int from) {
      bool more = moves;
      const float slow = 1 - std::exp(-float(frames) / 1200.0f), quick = 1 - std::exp(-float(frames) / 200.0f);
      for (size_t k = 0; k < s.params; ++k) {
        const float goal = line[k] ? line[k]->value(place + from + frames) : c.param[e][k].load(std::memory_order_relaxed), near = line[k] ? quick : slow;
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
        s.effect->listen(other ? other + 2 * at : nullptr);
        if (!turn(part, at)) { s.effect->process(sound + 2 * at, n - at); return; }
        s.effect->process(sound + 2 * at, part);
        at += part;
      }
    };
    if (!on && s.wet <= 0) {
      turn(n, 0);
      if (!s.idle) { s.effect->reset(); s.idle = true; }
      if (s.alone) std::fill(x, x + want, 0.0f);
      continue;  // a switched-off effect costs nothing
    }
    s.idle = false;
    if (int(e) == seen) raisePeak(watch.in, topOf());
    if (on && s.wet >= 1) { play(x); look(e); continue; }
    std::copy(x, x + want, dry_.begin());
    play(x);
    const float step = (on ? 1.0f : -1.0f) / 480.0f;
    for (int i = 0; i < n; ++i) {
      s.wet = std::clamp(s.wet + step, 0.0f, 1.0f);
      for (int ch = 0; ch < 2; ++ch) { const float d = s.alone ? 0 : dry_[size_t(2 * i + ch)]; float& v = x[2 * i + ch]; v = d + s.wet * (v - d); }
    }
    look(e);
  }
}

// A track is silent while others play alone, except on the way to one of them.
bool Session::heard(size_t k, bool anySolo) const noexcept {
  const auto& list = controls_->tracks;
  const TrackControls& c = *list[k];
  if (c.mute.load(std::memory_order_relaxed)) return false;
  if (!anySolo || tracks_[k]->kind != TrackKind::Audio || c.solo.load(std::memory_order_relaxed) || c.safe.load(std::memory_order_relaxed)) return true;
  const int out = c.out.load(std::memory_order_relaxed);
  return out >= 0 && size_t(out) < list.size() && list[size_t(out)]->solo.load(std::memory_order_relaxed);
}

// One track: its sound, its effects, its volume, and on to where it goes.
void Session::mix(size_t k, float* whole, int n) noexcept {
  auto& ctl = *controls_;
  Track& t = *tracks_[k];
  TrackControls& c = *ctl.tracks[k];
  const size_t want = size_t(n) * 2;
  if (t.kind != TrackKind::Audio) std::copy(t.sum.begin(), t.sum.begin() + long(want), scratch_.begin());
  else if (t.keyed) std::copy(t.dry.begin(), t.dry.begin() + long(want), scratch_.begin());
  else take(t, run_, n);

  if (!t.oldLanes.load(std::memory_order_acquire))
    if (Lanes* next = t.newLanes.exchange(nullptr, std::memory_order_acquire)) { t.oldLanes.store(t.lanes.release(), std::memory_order_release); t.lanes.reset(next); }
  const Lanes* lanes = t.lanes.get();
  const int held = c.held.load(std::memory_order_relaxed);

  if (!t.leaving)
    if (Chain* next = t.coming.exchange(nullptr, std::memory_order_acquire)) { t.leaving = std::move(t.effects); t.effects.reset(next); t.fade = kChangeOver; }
  if (t.leaving) {
    std::copy(scratch_.begin(), scratch_.begin() + long(want), old_.begin());
    run(*t.leaving, c.chains[t.leaving->bank], old_.data(), n, -3, lanes, held);
    run(*t.effects, c.chains[t.effects->bank], scratch_.data(), n, int(k), lanes, held);
    for (int i = 0; i < n; ++i) {
      const float share = float(t.fade > 0 ? t.fade-- : 0) / float(kChangeOver);
      for (int ch = 0; ch < 2; ++ch) { float& v = scratch_[size_t(2 * i + ch)]; v += share * (old_[size_t(2 * i + ch)] - v); }
    }
    // Given back to be thrown away, because this thread may not do that.
    if (t.fade <= 0 && !t.gone.load(std::memory_order_acquire)) { t.gone.store(t.leaving.release(), std::memory_order_release); t.changing.store(false, std::memory_order_release); }
  } else run(*t.effects, c.chains[t.effects->bank], scratch_.data(), n, int(k), lanes, held);

  bool anySolo = false;
  for (auto& other : ctl.tracks) anySolo |= other->solo.load(std::memory_order_relaxed);
  const bool heardNow = heard(k, anySolo), muted = c.mute.load(std::memory_order_relaxed);
  const Lane *volume = lanes ? laneOf(lanes->mix, 0, held) : nullptr, *place = lanes ? laneOf(lanes->mix, 1, held) : nullptr;
  const int64_t at = position_.load(std::memory_order_relaxed);
  const int measure = ctl.meter.track.load(std::memory_order_relaxed);

  // Where it goes. A new group is reached through a moment of silence.
  const int out = c.out.load(std::memory_order_relaxed);
  if (first_) { t.out = out; t.way = 1; }
  const auto busOf = [&](int to, TrackKind least) -> float* { return to >= 0 && size_t(to) < tracks_.size() && int(tracks_[size_t(to)]->kind) >= int(least) && int(tracks_[size_t(to)]->kind) > int(t.kind) ? tracks_[size_t(to)]->sum.data() : nullptr; };
  // -2 is nowhere: only its shares are heard.
  const auto busFor = [&](int to) -> float* {
    if (to == -2) { std::fill(old_.begin(), old_.begin() + long(want), 0.0f); return old_.data(); }
    float* b = busOf(to, TrackKind::Group);
    return b ? b : whole;
  };
  float* group = busFor(t.out);
  struct Way { float* sum; float level; const Lane* lane; int place; bool open, before; } ways[kMaxSends];
  int count = 0;
  for (int i = 0; i < kMaxSends; ++i) {
    const int to = c.sendTo[i].load(std::memory_order_relaxed);
    float* sum = busOf(to, TrackKind::Shared);
    if (!sum) { t.sendLeft[i] = t.sendRight[i] = 0; continue; }
    ways[count++] = {sum, c.send[i].load(std::memory_order_relaxed), lanes ? laneOf(lanes->mix, 8 + i, held) : nullptr, i,
                     !muted && (heardNow || ctl.tracks[size_t(to)]->solo.load(std::memory_order_relaxed)), c.before[i].load(std::memory_order_relaxed)};
  }

  float peak = 0;
  for (int from = 0; from < n;) {
    const int part = volume || place || count ? std::min(32, n - from) : n;
    const float level = volume ? levelOf(volume->value(at + from + part)) : c.gain.load(std::memory_order_relaxed);
    const float pan = std::clamp(place ? place->value(at + from + part) : c.pan.load(std::memory_order_relaxed), -1.0f, 1.0f);
    // Centre leaves a track at full level; panning turns one side down.
    const float left = level * std::min(1.0f, 1.0f - pan), right = level * std::min(1.0f, 1.0f + pan);
    const float targetL = heardNow ? left : 0, targetR = heardNow ? right : 0;
    if (first_ && from == 0) { t.left = targetL; t.right = targetR; }
    for (int w = 0; w < count; ++w) {
      const Way& way = ways[w];
      const float g = !way.open ? 0 : way.lane ? levelOf(way.lane->value(at + from + part)) : way.level;
      // One that ignores the volume of its track still stands where the track stands.
      const float goL = g * (way.before ? std::min(1.0f, 1.0f - pan) : left), goR = g * (way.before ? std::min(1.0f, 1.0f + pan) : right);
      float &l = t.sendLeft[way.place], &r = t.sendRight[way.place];
      if (first_ && from == 0) { l = goL; r = goR; }
      for (int i = from; i < from + part; ++i) {
        l += 0.005f * (goL - l); r += 0.005f * (goR - r);
        way.sum[2 * i] += scratch_[size_t(2 * i)] * l; way.sum[2 * i + 1] += scratch_[size_t(2 * i + 1)] * r;
      }
    }
    for (int i = from; i < from + part; ++i) {
      t.left += 0.005f * (targetL - t.left);
      t.right += 0.005f * (targetR - t.right);
      const float l = scratch_[size_t(2 * i)] * t.left, r = scratch_[size_t(2 * i + 1)] * t.right;
      peak = std::max({peak, std::fabs(l), std::fabs(r)});
      if (t.out != out || t.way < 1) {
        t.way = std::clamp(t.way + (t.out != out ? -1.0f : 1.0f) / 240.0f, 0.0f, 1.0f);
        if (t.out != out && t.way <= 0) { t.out = out; group = busFor(out); }
      }
      group[2 * i] += l * t.way; group[2 * i + 1] += r * t.way;
      if (int(k) == measure) { measured_[size_t(2 * i)] = l; measured_[size_t(2 * i + 1)] = r; }
    }
    from += part;
  }
  raisePeak(c.peak, peak);
  if (int(k) == measure) meter_.run(ctl.meter, measured_.data(), n);
}

void Session::block(const float* in, float* out, int n) noexcept {
  std::fill(out, out + n * 2, 0.0f);
  if (faded_.load(std::memory_order_relaxed) || ended_.load(std::memory_order_relaxed)) return;
  if (recorder && in) recorder->push(in, n);

  auto& ctl = *controls_;
  // Cleared here as well, because a block of the track before may have ended after the change was asked for.
  const int measure = ctl.meter.track.load(std::memory_order_relaxed);
  if (measure != metered_) { meter_.reset(); metered_ = measure; ctl.meter.clear(); }

  // What somebody listens to is read first, so the order of the tracks does not matter.
  for (auto& t : tracks_) { t->keyed = false; if (t->kind != TrackKind::Audio) std::fill(t->sum.begin(), t->sum.begin() + long(n) * 2, 0.0f); }
  for (size_t k = 0; k < tracks_.size(); ++k) {
    const ChainControls& c = ctl.tracks[k]->chains[tracks_[k]->effects->bank];
    for (size_t e = 0; e < tracks_[k]->effects->slots.size(); ++e) {
      const int key = c.on[e].load(std::memory_order_relaxed) ? c.key[e].load(std::memory_order_relaxed) : -1;
      if (key < 0 || size_t(key) >= tracks_.size() || tracks_[size_t(key)]->kind != TrackKind::Audio || tracks_[size_t(key)]->keyed) continue;
      Track& other = *tracks_[size_t(key)];
      take(other, run_, n);
      other.keyed = true;
      std::copy(scratch_.begin(), scratch_.begin() + long(n) * 2, other.dry.begin());
      // Muted is silent for the listener too. A volume turned down is not.
      if (ctl.tracks[size_t(key)]->mute.load(std::memory_order_relaxed)) std::fill(other.dry.begin(), other.dry.end(), 0.0f);
    }
  }
  for (TrackKind kind : {TrackKind::Audio, TrackKind::Group, TrackKind::Shared})
    for (size_t k = 0; k < tracks_.size(); ++k) if (tracks_[k]->kind == kind) mix(k, out, n);

  mouth(in, out, n);
  hands(out, n, position_.load(std::memory_order_relaxed));

  // While a take is recorded nothing may come late, so the whole song goes without.
  if (!oldWhole_.load(std::memory_order_acquire))
    if (Lanes* next = newWhole_.exchange(nullptr, std::memory_order_acquire)) { oldWhole_.store(wholeLanes_.release(), std::memory_order_release); wholeLanes_.reset(next); }
  const int wholeHeld = ctl.master.held.load(std::memory_order_relaxed);
  if (!recorder && !mouth_) run(whole_, ctl.master.chains[0], out, n, -1, wholeLanes_.get(), wholeHeld);

  const int64_t at = position_.load(std::memory_order_relaxed);
  const Lane* wholeLine = wholeLanes_ ? laneOf(wholeLanes_->mix, 0, wholeHeld) : nullptr;
  float targetMaster = wholeLine ? levelOf(wholeLine->value(at)) : ctl.masterGain.load(std::memory_order_relaxed);
  if (first_) master_ = targetMaster;
  const bool fading = fadeRequested_.load(std::memory_order_relaxed);
  float peak = 0;
  for (int i = 0; i < n; ++i) {
    if (wholeLine && (i & 31) == 31) targetMaster = levelOf(wholeLine->value(at + i + 1));
    master_ += 0.005f * (targetMaster - master_);
    if (fading) fade_ = std::max(0.0f, fade_ - 1.0f / 240.0f);  // 5 ms
    out[2 * i] *= master_ * fade_; out[2 * i + 1] *= master_ * fade_;
    peak = std::max({peak, std::fabs(out[2 * i]), std::fabs(out[2 * i + 1])});
  }
  raisePeak(ctl.masterPeak, peak);
  if (measure < 0) meter_.run(ctl.meter, out, n);
  const float click = ctl.click.load(std::memory_order_relaxed);
  if (click > 0 && !fading && !silent) clicks(at, out, n, click);
  first_ = false;
  run_ += n;
  played_.store(run_, std::memory_order_release);
  const int64_t now = at + n;
  position_.store(now, std::memory_order_relaxed);
  if (fading && fade_ <= 0) faded_.store(true);
  if (!runPastEnd && !loopTo_ && now >= end_) ended_.store(true);
}

}  // namespace million
