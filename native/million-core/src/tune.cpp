// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#include "million/pitch.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <mutex>

// Moving a voice to other notes, the way the classic studio tuners do it: the
// recording is read a little faster or slower, and whenever that runs ahead or
// behind by one swing of the voice, one whole swing is left out or sung twice.
// Between those places the voice is untouched. A move of more than a semitone or
// two would make the singer sound smaller or bigger that way, so further moves
// go over to laying the swings closer together or further apart at their own
// speed (pitch-synchronous overlap-add). Where nothing is moved, the recording
// comes out exactly as it was.

namespace million {
namespace {
constexpr int kHop = PitchTrack::kHop;
constexpr int kReach = 1700;   // the furthest a cut reaches from its mark, in frames
constexpr int kMargin = 3700;  // how far from its own time a sound can come
float toMidi(float hz) { return 69 + 12 * std::log2(hz / 440); }
double toHz(double midi) { return 440 * std::pow(2.0, (midi - 69) / 12); }

// Smooths in both directions, so nothing comes late. `w` says what counts.
std::vector<float> smooth(const std::vector<float>& x, const std::vector<float>& w, float looks) {
  if (looks < 0.3f) return x;
  const float a = std::exp(-1 / looks);
  std::vector<float> num(x.size()), den(x.size());
  float n = 0, d = 0;
  for (size_t i = 0; i < x.size(); ++i) { n = n * a + x[i] * w[i]; d = d * a + w[i]; num[i] = n; den[i] = d; }
  n = d = 0;
  for (size_t i = x.size(); i-- > 0;) { n = n * a + x[i] * w[i]; d = d * a + w[i]; num[i] += n - x[i] * w[i]; den[i] += d - w[i]; }
  for (size_t i = 0; i < x.size(); ++i) num[i] = den[i] > 1e-6f ? num[i] / den[i] : x[i];
  return num;
}
bool allowed(unsigned notes, int midi) { return notes >> (((midi % 12) + 12) % 12) & 1; }
int nearest(unsigned notes, double midi) {
  int best = int(std::lround(midi)); double far = 99;
  for (int m = int(std::floor(midi)) - 11; m <= int(std::ceil(midi)) + 11; ++m)
    if (allowed(notes, m) && std::fabs(m - midi) < far - 1e-6) { far = std::fabs(m - midi); best = m; }
  return best;
}

// Eight points around a place between two samples.
constexpr int kTaps = 8, kSteps = 256;
struct Between {
  float h[kSteps + 1][kTaps];
  Between() {
    for (int s = 0; s <= kSteps; ++s) {
      double sum = 0;
      for (int k = 0; k < kTaps; ++k) {
        const double t = k - (kTaps / 2 - 1) - double(s) / kSteps, w = std::fabs(t) < kTaps / 2 ? 0.5 + 0.5 * std::cos(M_PI * t / (kTaps / 2)) : 0;
        h[s][k] = float((std::fabs(t) < 1e-9 ? 1 : std::sin(M_PI * t) / (M_PI * t)) * w); sum += h[s][k];
      }
      for (float& v : h[s]) v = float(v / sum);
    }
  }
};
const Between kBetween;
}  // namespace

bool parseTune(const std::string& text, TuneSettings& s) {
  s = {};
  for (size_t at = 0; at < text.size();) {
    const size_t end = std::min(text.find(';', at), text.size()), eq = text.find('=', at);
    if (eq == std::string::npos || eq > end) return false;
    const std::string name = text.substr(at, eq - at), rest = text.substr(eq + 1, end - eq - 1);
    float v[6] = {}; const char* c = rest.c_str();
    for (int i = 0; i < 6 && *c; ++i) { char* stop = nullptr; v[i] = std::strtof(c, &stop); if (stop == c || !std::isfinite(v[i])) return false; c = *stop == ',' ? stop + 1 : stop; }
    if (name == "speed") s.speedMs = std::clamp(v[0], 0.0f, 1000.0f);
    else if (name == "amount") s.amount = std::clamp(v[0], 0.0f, 1.0f);
    else if (name == "humanize") s.humanize = std::clamp(v[0], 0.0f, 1.0f);
    else if (name == "vibrato") s.vibrato = std::clamp(v[0], 0.0f, 200.0f);
    else if (name == "tone") s.tone = std::clamp(v[0], -12.0f, 12.0f);
    else if (name == "notes") s.notes = unsigned(v[0]) & 0xFFF;
    else if (name == "cents") s.cents = std::clamp(v[0], -100.0f, 100.0f);
    else if (name == "hold") s.hold = std::clamp(v[0], 0.0f, 60.0f);
    else if (name == "hum") s.hum = v[0] > 0;
    else if (name == "lead") s.lead = std::clamp(v[0], 0.0f, 2.0f);
    else if (name == "voice" && s.voices.size() < 6) s.voices.push_back({std::clamp(v[0], -24.0f, 24.0f), std::clamp(v[1], 0.0f, 2.0f), std::clamp(v[2], -1.0f, 1.0f), std::clamp(v[3], 0.0f, 60.0f), std::clamp(v[4], -50.0f, 50.0f), std::clamp(v[5], -12.0f, 12.0f)});
    at = end + 1;
  }
  if (!s.notes) s.notes = 0xFFF;
  return true;
}
bool parseEdits(const std::string& text, std::vector<NoteEdit>& out) {
  out.clear();
  const char* c = text.c_str();
  while (*c) {
    double v[3];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || !std::isfinite(x)) return false; c = *stop ? stop + 1 : stop; }
    if (v[1] > v[0]) out.push_back({int64_t(v[0]), int64_t(v[1]), std::clamp(float(v[2]), 0.0f, 127.0f), v[2] < 0});
  }
  return true;
}

bool parseChords(const std::string& text, std::vector<TuneChord>& out) {
  out.clear();
  for (const char* c = text.c_str(); *c;) {
    double v[3];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || !std::isfinite(x)) return false; c = *stop ? stop + 1 : stop; }
    if (!out.empty() && int64_t(v[0]) <= out.back().frame) return false;
    const auto some = [](double x) { const unsigned m = unsigned(std::clamp(x, 0.0, 4095.0)); return m ? m : 0xFFFu; };
    out.push_back({int64_t(v[0]), some(v[1]), some(v[2])});
  }
  return true;
}
bool parseMoves(const std::string& text, std::vector<TuneMove>& out) {
  out.clear();
  const char* c = text.c_str();
  while (*c) {
    double v[9];
    for (double& x : v) { char* stop = nullptr; x = std::strtod(c, &stop); if (stop == c || !std::isfinite(x)) return false; c = *stop ? stop + 1 : stop; }
    if (!out.empty() && int64_t(v[0]) < out.back().frame) return false;
    const auto in = [&](int i, float a, float b) { return std::clamp(float(v[i]), a, b); };
    out.push_back({int64_t(v[0]), in(1, 0, 1000), in(2, 0, 1), in(3, 0, 1), in(4, 0, 200), in(5, -12, 12), in(6, 0, 60), in(7, 0, 4), in(8, 0, 4)});
  }
  return true;
}

TunePlan::TunePlan(std::shared_ptr<const PitchTrack> pitch, const TuneSettings& s, std::vector<NoteEdit> edits, const std::vector<TuneMove>& moves, const std::vector<TuneChord>& chords) : pitch_(std::move(pitch)) {
  const size_t looks = pitch_->hz.size();
  // The notes that are allowed at each look: the same ones all the way, or those of the chord that sounds.
  std::vector<uint16_t> own, rest_;
  if (!chords.empty()) {
    own.assign(looks, uint16_t(s.notes)); rest_ = own;
    size_t k = 0;
    for (size_t h = 0; h < looks; ++h) { const int64_t f = int64_t(h) * kHop; while (k < chords.size() && chords[k].frame <= f) ++k; if (k) { own[h] = uint16_t(chords[k - 1].lead); rest_[h] = uint16_t(chords[k - 1].others); } }
  }
  const auto ownAt = [&](size_t h) { return own.empty() ? s.notes : unsigned(own[h]); };
  const auto restAt = [&](size_t h) { return rest_.empty() ? s.notes : unsigned(rest_[h]); };
  const float off = s.cents / 100;
  in_.assign(looks, 0); out_.assign(looks, 0);
  double tone = std::pow(2.0, double(s.tone) / 12);
  float deepest = s.hold;
  if (!moves.empty()) {
    // Every setting for every look, straight lines in between.
    tone = 1;
    moves_.resize(looks);
    size_t k = 0;
    for (size_t h = 0; h < looks; ++h) {
      const int64_t f = int64_t(h) * kHop;
      while (k + 1 < moves.size() && moves[k + 1].frame <= f) ++k;
      const TuneMove &a = moves[k], &b = moves[std::min(k + 1, moves.size() - 1)];
      const float x = b.frame > a.frame ? std::clamp(float(double(f - a.frame) / double(b.frame - a.frame)), 0.0f, 1.0f) : 0;
      const auto mid = [&](float TuneMove::*v) { return a.*v + (b.*v - a.*v) * x; };
      moves_[h] = {f, mid(&TuneMove::speedMs), mid(&TuneMove::amount), mid(&TuneMove::humanize), mid(&TuneMove::vibrato), mid(&TuneMove::tone), mid(&TuneMove::hold), mid(&TuneMove::others), mid(&TuneMove::own)};
      deepest = std::max(deepest, moves_[h].hold);
    }
  }
  const auto at = [&](size_t h, float TuneMove::*v, float own) { return moves_.empty() ? own : moves_[h].*v; };
  // A late voice and a held swing come from further back.
  for (const TuneVoice& v : s.voices) late_ = std::max(late_, int(v.delayMs * 48) + 1);
  late_ += int(deepest * 48);
  holdFrames_ = double(s.hold) * 48; hum_ = s.hum; lock_ = s.speedMs < 1 || s.hold > 0;
  std::vector<float> weight(looks, 0.0f);
  for (size_t h = 0; h < looks; ++h) if (pitch_->hz[h] > 0) { in_[h] = toMidi(pitch_->hz[h]); weight[h] = 1; }

  // 1. Which note was meant. The whole phrase decides, so a vibrato or a slide
  // does not flicker between two notes: leaving a note has a price. The harder
  // the tuning, the smaller the price, so quick runs come out as steps.
  const auto easy = [&](size_t h) { return std::min(1.0f, at(h, &TuneMove::speedMs, s.speedMs) / 60); };
  constexpr size_t kPause = 12;  // looks. A longer silence starts a new phrase
  std::vector<float> goal(looks, 0.0f);
  const std::vector<float> calm = smooth(in_, weight, 3);
  std::vector<float> cost, next;
  std::vector<int16_t> back;
  for (size_t h = 0; h < looks;) {
    if (!weight[h]) { ++h; continue; }
    size_t e = h, rest = 0;
    for (size_t k = h; k < looks && rest <= kPause; ++k) { if (weight[k]) { e = k + 1; rest = 0; } else ++rest; }
    float under = 1e9f, over = 0;
    for (size_t k = h; k < e; ++k) if (weight[k]) { under = std::min(under, calm[k]); over = std::max(over, calm[k]); }
    const int first = std::max(0, int(under) - 12), kNotes = std::min(127, int(over) + 12) - first + 1;
    back.assign((e - h) * size_t(kNotes), 0);
    next.assign(size_t(kNotes), 0); cost.assign(size_t(kNotes), 0);
    for (int m = 0; m < kNotes; ++m) if (!allowed(ownAt(h), first + m)) cost[size_t(m)] = 1e9f;
    for (size_t k = h; k < e; ++k) {
      const float kLeave = 3.5f + 7.5f * easy(k);
      const unsigned mask = ownAt(k);
      const int cheap = int(std::min_element(cost.begin(), cost.end()) - cost.begin());
      for (int m = 0; m < kNotes; ++m) {
        const bool stay = cost[size_t(m)] <= cost[size_t(cheap)] + kLeave;
        back[(k - h) * size_t(kNotes) + size_t(m)] = int16_t(stay ? m : cheap);
        const float far = weight[k] ? std::min(4.0f, std::fabs(calm[k] - off - float(first + m))) : 0;
        next[size_t(m)] = !allowed(mask, first + m) ? 1e9f : (stay ? cost[size_t(m)] : cost[size_t(cheap)] + kLeave) + far;
      }
      cost.swap(next);
    }
    int m = int(std::min_element(cost.begin(), cost.end()) - cost.begin());
    for (size_t k = e; k-- > h;) { goal[k] = float(first + m); m = back[(k - h) * size_t(kNotes) + size_t(m)]; }
    // A slide touches notes on its way. Too little of one belongs to the
    // note it leads to, or at the end of a phrase to the one before.
    for (size_t a = h; a < e;) {
      const size_t kSliver = size_t(6 + 8 * easy(a));
      size_t b = a; while (b < e && goal[b] == goal[a]) ++b;
      if (b - a < kSliver && b < e) std::fill(goal.begin() + long(a), goal.begin() + long(b), goal[b]);
      else if (b - a < kSliver && a > h) std::fill(goal.begin() + long(a), goal.begin() + long(b), goal[a - 1]);
      a = b;
    }
    h = e;
  }

  // 2. Notes placed by hand win.
  std::vector<int> hand(looks, -1);
  std::vector<char> still(looks, 0);
  for (size_t i = 0; i < edits.size(); ++i)
    for (int64_t h = std::max<int64_t>(0, edits[i].from / kHop); h < std::min<int64_t>(int64_t(looks), (edits[i].to + kHop - 1) / kHop); ++h) hand[size_t(h)] = int(i);
  for (size_t h = 0; h < looks; ++h) if (hand[h] >= 0) { const NoteEdit& e = edits[size_t(hand[h])]; still[h] = e.keep; if (!e.keep) goal[h] = e.note; }

  // 3. The notes, as they are drawn and touched.
  std::vector<float> since(looks, 0.0f), left(looks, 0.0f);  // looks since the note began, and until it ends
  for (size_t h = 0; h < looks;) {
    if (!weight[h]) { ++h; continue; }
    size_t e = h + 1, rest = 0;
    for (size_t k = h + 1; k < looks && rest <= kPause && hand[k] == hand[h]; ++k) { if (!weight[k]) { ++rest; continue; } if (goal[k] != goal[h]) break; e = k + 1; rest = 0; }
    std::vector<float> v; for (size_t k = h; k < e; ++k) if (weight[k]) v.push_back(in_[k] - off);
    std::nth_element(v.begin(), v.begin() + long(v.size() / 2), v.end());
    TunedNote n; n.from = int64_t(h) * kHop; n.to = std::min(pitch_->frames, int64_t(e) * kHop); n.sung = v[v.size() / 2]; n.kept = still[h]; n.edited = hand[h] >= 0; n.note = n.kept ? n.sung : goal[h];
    // The steps of a quick run are heard, but too small for a finger to hold.
    if (e - h >= 14 || n.edited) notes_.push_back(n);
    for (size_t k = h; k < e; ++k) { since[k] = float(k - h); left[k] = float(e - 1 - k); }
    h = e;
  }

  // 4. How far each moment is moved. The way to go is smoothed, not the voice:
  // a slow setting leaves slides and vibrato, and still puts the note in tune.
  const auto looksOf = [&](size_t h) { return at(h, &TuneMove::speedMs, s.speedMs) / 1000 * 48000 / kHop; };
  // As fast as each moment asks for: made for a few speeds, and mixed between the two nearest.
  const auto even = [&](const std::vector<float>& c, float least) {
    if (moves_.empty()) return smooth(c, weight, std::max(least, looksOf(0)));
    static constexpr float kSpeeds[] = {0, 1.5f, 4, 10, 25, 60, 200};
    float most = 0, few = 1e9f;
    for (size_t h = 0; h < looks; ++h) { const float v = std::max(least, looksOf(h)); most = std::max(most, v); few = std::min(few, v); }
    std::vector<float> out(looks, 0.0f), low, high;
    for (size_t i = 0; i + 1 < std::size(kSpeeds); ++i) {
      const float a = kSpeeds[i], b = kSpeeds[i + 1];
      if (few >= b || most < a) continue;
      low = smooth(c, weight, a); high = smooth(c, weight, b);
      for (size_t h = 0; h < looks; ++h) { const float v = std::max(least, looksOf(h)); if (v >= a && v < b) out[h] = low[h] + (high[h] - low[h]) * (v - a) / (b - a); }
    }
    return out;
  };
  bool loosened = s.humanize > 0, shaken = s.vibrato > 0;
  for (auto& m : moves_) { loosened |= m.humanize > 0; shaken |= m.vibrato > 0; }
  const auto way = [&](const std::vector<float>& to) {
    std::vector<float> c(looks, 0.0f);
    for (size_t h = 0; h < looks; ++h) if (weight[h] && !still[h]) c[h] = to[h] + off - in_[h];
    std::vector<float> quick = even(c, 0);
    if (loosened) {
      const std::vector<float> loose = even(c, 40);
      for (size_t h = 0; h < looks; ++h) { const float held = std::clamp((since[h] - 20) / 30, 0.0f, 1.0f) * std::clamp(left[h] / 10, 0.0f, 1.0f); quick[h] += (loose[h] - quick[h]) * at(h, &TuneMove::humanize, s.humanize) * held; }
    }
    for (size_t h = 0; h < looks; ++h) quick[h] = still[h] ? 0 : quick[h] * at(h, &TuneMove::amount, s.amount);
    return quick;
  };
  std::vector<float> shake(looks, 0.0f);
  if (shaken)
    for (size_t h = 0; h < looks; ++h) {
      if (!weight[h] || still[h] || since[h] + left[h] < 100) continue;  // only notes over half a second
      shake[h] = at(h, &TuneMove::vibrato, s.vibrato) / 100 * std::clamp((since[h] - 40) / 50, 0.0f, 1.0f) * std::clamp(left[h] / 16, 0.0f, 1.0f) * float(std::sin(2 * M_PI * 5.6 * (since[h] - 40) * kHop / 48000));
    }
  const std::vector<float> lead = way(goal);
  std::vector<char> same(looks, 0);
  for (size_t h = 0; h < looks; ++h) if (weight[h]) { out_[h] = in_[h] + lead[h] + shake[h]; same[h] = std::fabs(lead[h] + shake[h]) < 0.002f; }
  if (s.lead > 0) lay(out_, same, s.lead, 0, 0, 1, tone, false);

  // 5. The other voices sing the note of the key that lies about as far away.
  for (const TuneVoice& v : s.voices) {
    std::vector<float> to(looks, 0.0f), midi(looks, 0.0f);
    for (size_t h = 0; h < looks; ++h) if (weight[h]) {
      const float from = still[h] ? std::round(in_[h] - off) : goal[h];
      to[h] = std::fabs(v.interval) < 0.5f || std::fabs(std::fmod(v.interval, 12.0f)) < 0.01f ? from + v.interval : float(nearest(restAt(h), from + v.interval - 0.01));
    }
    std::vector<float> c(looks, 0.0f);
    for (size_t h = 0; h < looks; ++h) if (weight[h]) c[h] = to[h] + off - in_[h];
    c = even(c, 3);
    for (size_t h = 0; h < looks; ++h) if (weight[h]) midi[h] = in_[h] + c[h] + 0.6f * shake[h] + v.cents / 100;
    lay(midi, std::vector<char>(looks, 0), v.gain, v.pan, v.delayMs * 48, 0.55f, tone * std::pow(2.0, double(v.tone) / 12), true);
  }
}

std::shared_ptr<const TunePlan> TunePlan::toward(std::shared_ptr<const PitchTrack> pitch, const std::vector<float>& midi) {
  std::shared_ptr<TunePlan> p(new TunePlan());
  p->pitch_ = std::move(pitch);
  const size_t looks = p->pitch_->hz.size();
  p->in_.assign(looks, 0); p->out_.assign(looks, 0);
  std::vector<char> same(looks, 0);
  for (size_t h = 0; h < looks; ++h) if (p->pitch_->hz[h] > 0) { p->in_[h] = toMidi(p->pitch_->hz[h]); p->out_[h] = h < midi.size() && midi[h] > 0 ? midi[h] : p->in_[h]; same[h] = std::fabs(p->out_[h] - p->in_[h]) < 0.002f; }
  p->lay(p->out_, same, 1, 0, 0, 1, 1, false);
  return p;
}

void TunePlan::lay(const std::vector<float>& midi, const std::vector<char>& still, float gain, float pan, double delay, float air, double evenTone, bool other) {
  Part part; part.gain = gain; part.pan = pan;
  const auto& m = pitch_->marks;
  const size_t count = m.size();
  part.grains.reserve(count + count / 4);
  const auto look = [&](double f) { return size_t(std::clamp<int64_t>(int64_t(f) / kHop, 0, int64_t(midi.size()) - 1)); };
  // `ahead` is how far the sound lies from where it was recorded, never more than
  // about half a swing. It is carried over breaths, so nothing jumps where a
  // word begins or ends, and it is given back slowly while no note is heard.
  double ahead = 0, note = 0, last = 1;
  size_t quiet = 1000;  // looks without a note
  for (size_t k = 0; k < count && !midi.empty();) {
    const size_t h = look(m[k]);
    const bool sung = pitch_->voiced(int64_t(m[k]));
    const double gap = k + 1 < count ? m[k + 1] - m[k] : double(kHop), at = m[k] + ahead;
    if (sung && midi[h] > 0) { note = midi[h]; quiet = 0; } else ++quiet;
    double spacing = gap, step = 1;
    float loud = sung ? 1.0f : air;
    size_t from = k;  // the swing that is heard
    const TuneMove* here = moves_.empty() ? nullptr : &moves_[std::min(h, moves_.size() - 1)];
    const double tone = here ? evenTone * std::pow(2.0, double(here->tone) / 12) : evenTone, held = here ? double(here->hold) * 48 : holdFrames_;
    if (here) loud *= other ? here->others : here->own;
    // A machine that is turned down lets the breath go by again.
    if (hum_ && (!here || held > 480) && note > 0 && quiet < 60 && !still[h]) {
      // Everything on the note, also breath.
      spacing = 48000 / toHz(note);
    } else if (sung && midi[h] > 0 && in_[h] > 0 && !still[h]) {
      const double far = double(midi[h]) - in_[h], own = 48000 / toHz(in_[h]);
      spacing = gap / std::pow(2.0, far / 12);
      if ((here ? here->speedMs < 1 || held > 0 : lock_) && std::fabs(gap / own - 1) < 0.12) spacing = 48000 / toHz(midi[h]);
      const double ratio = gap / spacing, keep = std::clamp((std::fabs(far) - 1.5) / 2.0, 0.0, 1.0);
      step = std::pow(ratio, 1 - keep);
      loud *= float(std::pow(std::max(ratio, 1 / ratio), 0.5 * keep));
    } else if (!sung && ahead != 0) {
      const double back = std::clamp(-ahead, -0.04 * gap, 0.04 * gap);
      spacing = gap + back; step = gap / spacing;
      if (std::fabs(ahead + back) < 1e-6) { spacing = gap - ahead; }
    }
    if (held > 0 && (sung || hum_) && !still[h]) {
      const double block = std::floor(m[k] / held) * held;
      while (from > 0 && m[from - 1] >= block && pitch_->voiced(int64_t(m[from - 1])) == sung) --from;
    }
    part.grains.push_back({at + delay, int32_t(from), loud, float(last * tone), float(step * tone)});
    last = step;
    // The next swing is the one recorded nearest to where the sound is now.
    const double next = at + spacing;
    size_t to = k; while (to + 1 < count && std::fabs(m[to + 1] - next) <= std::fabs(m[to] - next)) ++to;
    if (to == count - 1 && to == k) break;
    ahead = next - m[to];
    if (std::fabs(ahead) < 1e-6) ahead = 0;
    k = to;
  }
  parts_.push_back(std::move(part));
}

void TuneReader::hold(WavReader& wav, int64_t from, int64_t to) {
  if (from >= start_ && to <= end_) return;
  const int64_t end = to + 8192;  // some more, so the next blocks find it here
  const size_t ch = size_t(wav.channels());
  std::vector<float> next(size_t(end - from) * ch, 0.0f);
  int64_t known = from;
  if (from >= start_ && from < end_) { std::copy(have_.begin() + long(size_t(from - start_) * ch), have_.begin() + long(size_t(end_ - start_) * ch), next.begin()); known = end_; }
  const int64_t first = std::max<int64_t>(0, known), count = std::min(end, wav.frames()) - first;
  if (count > 0) wav.read(first, next.data() + size_t(first - from) * ch, count);
  have_.swap(next); start_ = from; end_ = end;
}

void TuneReader::read(WavReader& wav, const TunePlan& plan, int64_t from, float* out, int frames) {
  const auto& m = plan.pitch_->marks;
  const int ch = wav.channels();
  std::fill(out, out + frames * 2, 0.0f);
  if (m.empty() || frames <= 0) return;
  norm_.assign(size_t(frames) * 3, 0.0f);
  // A swing may come from a little before or after the place it is laid.
  hold(wav, from - kMargin - plan.late_, from + frames + kMargin);
  for (const auto& part : plan.parts_) {
    float* sum = norm_.data();
    std::fill(norm_.begin(), norm_.end(), 0.0f);
    auto g = std::lower_bound(part.grains.begin(), part.grains.end(), double(from) - kReach, [](const TunePlan::Grain& a, double t) { return a.at < t; });
    for (; g != part.grains.end() && g->at < double(from + frames) + kReach; ++g) {
      const size_t k = size_t(g->mark);
      const double before = std::min(1500.0, k ? m[k] - m[k - 1] : double(kHop)), after = std::min(1500.0, k + 1 < m.size() ? m[k + 1] - m[k] : double(kHop));
      const int64_t a = std::max<int64_t>(from, int64_t(std::ceil(g->at - before / g->before))), b = std::min<int64_t>(from + frames - 1, int64_t(std::floor(g->at + after / g->after)));
      for (int64_t f = a; f <= b; ++f) {
        const double t = double(f) - g->at, u = t * (t < 0 ? g->before : g->after), x = u < 0 ? u / before : u / after;
        const float w = float(0.5 + 0.5 * std::cos(M_PI * x));
        const double place = m[k] + u;
        const int64_t whole = int64_t(std::floor(place)), base = whole - (kTaps / 2 - 1) - start_;
        if (base < 0 || whole + kTaps / 2 + 1 > end_) continue;
        const double between = (place - double(whole)) * kSteps;
        const int step = int(between); const float rest = float(between - step);
        float* o = sum + (f - from) * 3;
        const float *h0 = kBetween.h[step], *h1 = kBetween.h[std::min(step + 1, kSteps)];
        for (int c = 0; c < 2; ++c) {
          if (c == 1 && ch == 1) { o[1] = 0; break; }
          const float* p = &have_[size_t(base * ch + c)];
          float v = 0;
          if (between < 1e-4 || between > kSteps - 1e-4) v = p[(between < 1 ? kTaps / 2 - 1 : kTaps / 2) * ch];
          else for (int t = 0; t < kTaps; ++t) v += p[t * ch] * (h0[t] + (h1[t] - h0[t]) * rest);
          o[c] += v * w * g->gain;
        }
        o[2] += w;
      }
    }
    const float l = part.gain * std::min(1.0f, 1 - part.pan), r = part.gain * std::min(1.0f, 1 + part.pan);
    for (int i = 0; i < frames; ++i) {
      const float* o = sum + i * 3; const float n = 1 / std::max(0.6f, o[2]);
      out[2 * i] += o[0] * n * l;
      out[2 * i + 1] += (ch == 1 ? o[0] : o[1]) * n * r;
    }
  }
}

// The last plans are kept, so pressing play again or cutting a clip in two does
// not work everything out once more.
std::shared_ptr<const TunePlan> planFor(const std::string& pitch, const std::string& tune, const std::string& edits) {
  if (pitch.empty() || tune.empty()) return nullptr;
  struct Kept { std::string pitch, name; std::shared_ptr<const PitchTrack> track; std::shared_ptr<const TunePlan> plan; };
  static std::mutex mutex;
  static std::vector<Kept> kept;  // the newest is last
  const std::string name = pitch + '\n' + tune + '\n' + edits;
  std::shared_ptr<const PitchTrack> track;
  {
    std::lock_guard<std::mutex> lock(mutex);
    for (size_t i = 0; i < kept.size(); ++i) {
      if (kept[i].name == name) { std::rotate(kept.begin() + long(i), kept.begin() + long(i) + 1, kept.end()); return kept.back().plan; }
      if (kept[i].pitch == pitch) track = kept[i].track;
    }
  }
  if (!track) track = loadPitch(pitch);
  TuneSettings s; std::vector<NoteEdit> e; std::vector<TuneMove> m;
  // Notes placed by hand | knobs that move | chords that change.
  std::vector<TuneChord> c;
  const size_t bar = std::min(edits.find('|'), edits.size()), bar2 = bar < edits.size() ? std::min(edits.find('|', bar + 1), edits.size()) : edits.size();
  if (!track || !parseTune(tune, s) || !parseEdits(edits.substr(0, bar), e) || !parseMoves(bar < edits.size() ? edits.substr(bar + 1, bar2 - bar - 1) : "", m) || !parseChords(bar2 < edits.size() ? edits.substr(bar2 + 1) : "", c)) return nullptr;
  auto plan = std::make_shared<const TunePlan>(track, s, std::move(e), m, c);
  std::lock_guard<std::mutex> lock(mutex);
  if (kept.size() >= 24) kept.erase(kept.begin());
  kept.push_back({pitch, name, track, plan});
  return plan;
}

}  // namespace million
