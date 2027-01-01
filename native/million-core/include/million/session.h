// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "million/instrument.h"
#include "million/effects.h"
#include "million/meter.h"
#include "million/pitch.h"
#include "million/spsc_ring.h"
#include "million/timefx.h"
#include "million/wav.h"

namespace million {

// ---- What to play. Plain data, positions in frames at 48 kHz. ----

struct ClipSpec {
  std::string path;
  int64_t timelineStart = 0;  // where the clip sits in the song
  int64_t sourceStart = 0;    // where it starts inside the audio file
  int64_t length = 0;
  float gain = 1.0f;
  int64_t fadeIn = 0, fadeOut = 0;
  std::string pitch, edits;  // what was sung, and notes placed by hand, see pitch.h
  int inShape = 0, outShape = 0;  // how a fade runs: 0 straight, 1 soft, 2 slow, 3 smooth
};

struct EffectSpec {
  std::string type;
  bool enabled = true;
  std::vector<std::pair<std::string, float>> params;
  int key = -1;  // the track a compressor or a gate listens to, by its place in the song. -1 is its own
};

// A line that moves one knob while the song plays. `target` is "gain" (dB),
// "pan", "send:<place>" (dB), "fx:<place>:<setting>" or "fx:<place>:on".
struct LanePoint { int64_t frame = 0; float value = 0; bool hold = false; };  // hold stays until the next point
struct LaneSpec {
  std::string target;
  std::vector<LanePoint> points;  // in order
};
/** Reads `frame,value,hold;` rows. */
bool parseLane(const std::string& text, std::vector<LanePoint>& out);

struct SendSpec { int to = -1; float gain = 1.0f; bool before = false; };  // `before` the volume of the track, or after it

// Where the sound of a track goes. A group is a track that others play into,
// and an effect track gets a share of others, for one reverb that many use.
enum class TrackKind { Audio, Group, Shared };

struct TrackSpec {
  float gain = 1.0f;
  float pan = 0.0f;  // -1 left, +1 right
  bool mute = false, solo = false;
  bool safe = false;  // still heard while others play alone
  std::vector<ClipSpec> clips;
  std::vector<TimeFx> times;  // in order. Before the effects, so an echo rings on
  std::vector<EffectSpec> effects;
  std::string tune;  // pitch correction, see parseTune. Empty is off
  TrackKind kind = TrackKind::Audio;
  int out = -1;      // the group it plays into, by its place in the song. -1 is the whole song
  std::vector<SendSpec> sends;
  std::vector<LaneSpec> lanes;
};

struct SongSpec {
  float masterGain = 1.0f;
  double bpm = 120;
  int beatsPerBar = 4;
  float click = 0.0f;  // metronome volume, 0 is off. Never part of an export
  int clickSound = 0;  // 0 beep, 1 tick, 2 hi-hat, 3 cowbell
  std::vector<TrackSpec> tracks;
  std::vector<EffectSpec> master;  // on the whole song, before its volume. Rests while recording
  std::vector<LaneSpec> masterLanes;  // its volume ("gain") and its effects, as on a track
  int64_t endFrame() const;
};

constexpr int kRate = 48000;
constexpr int kMaxBlock = 512;
constexpr int kMaxEffects = 16;  // on one track
constexpr size_t kMaxParams = 32;  // of one effect
constexpr int kMaxSends = 8;      // of one track

// ---- Live controls, shared by the screen and the audio thread. ----

// The switches and settings of one chain of effects.
struct ChainControls {
  void take(const std::vector<EffectSpec>& effects);
  std::atomic<bool> on[kMaxEffects] = {};
  std::atomic<float> param[kMaxEffects][kMaxParams] = {};
  std::atomic<int> key[kMaxEffects] = {};
};
struct TrackControls {
  void route(int to, const std::vector<SendSpec>& list);
  // Two of them, so that another chain can begin while the old one fades.
  ChainControls chains[2];
  std::atomic<int> chain{0};  // the one that counts from now on
  std::atomic<float> gain{1.0f}, pan{0.0f};
  std::atomic<bool> mute{false}, solo{false}, safe{false};
  std::atomic<float> peak{0.0f};
  std::atomic<int> out{-1}, sendTo[kMaxSends];
  std::atomic<float> send[kMaxSends];
  std::atomic<bool> before[kMaxSends] = {};
  // The knob a finger is on, see Lane::knob. It wins over its line until it is let go.
  std::atomic<int> held{-1};
};

// What one effect does right now, for its picture: how far it turns down, and
// the sound that leaves it. The audio thread only writes.
struct Watch {
  static constexpr uint32_t kFrames = 4096;
  std::atomic<int> track{-2}, effect{-1};  // -1 is the whole song, -2 is nothing
  std::atomic<float> reduction{0};         // the most since the last look, dB
  std::atomic<float> in{0}, out{0};        // the highest sample before and after it since the last look
  std::array<std::atomic<float>, kFrames * 2> sound{};
  std::atomic<uint32_t> at{0};
};

struct MixControls {
  explicit MixControls(const SongSpec& song);
  std::vector<std::unique_ptr<TrackControls>> tracks;
  TrackControls master;  // only its effects
  std::atomic<float> masterGain{1.0f};
  std::atomic<float> masterPeak{0.0f};
  std::atomic<float> click{0.0f};
  std::atomic<int> clickSound{0};
  std::atomic<float> mouth{0};  // how loud the microphone is heard by who sings, 0 is off
  Meter meter;
  Watch watch;
};

// Writes the microphone to disk while the song plays.
class Recorder {
 public:
  bool open(const std::string& path, int bits);
  void push(const float* mono, int frames) noexcept;  // audio thread
  void drain();                                       // disk thread
  bool finish();                                      // after the audio thread has let go
  int64_t frames() const { return writer_.frames(); }
  int64_t lostFrames() const { return lost_.load(); }
  bool failed() const { return failed_.load(); }

 private:
  SpscRing ring_{kRate * 4};
  WavWriter writer_;
  std::vector<float> scratch_ = std::vector<float>(4096);
  int64_t gap_ = 0;  // audio thread only
  std::atomic<int64_t> lost_{0};
  std::atomic<bool> failed_{false};
};

// One continuous run of the song from a start position. Playback and export
// both use this class, so an exported song is the same mix as the one heard.
class Session {
 public:
  Session(const SongSpec& song, std::shared_ptr<MixControls> controls, int64_t startFrame,
          int prefetchFrames);
  ~Session() { delete newWhole_.load(); delete oldWhole_.load(); }

  // Repeats one part of the song without a gap. Set before open().
  void setLoop(int64_t from, int64_t to) { if (to - from >= kMaxBlock && start_ < to) { loopFrom_ = std::max<int64_t>(0, from); loopTo_ = to; } }

  bool open(std::string& error);  // opens every audio file and checks it
  bool fill();                    // disk thread: true if anything was read
  void process(const float* in, float* out, int frames) noexcept;  // audio thread

  int64_t position() const { return position_.load(std::memory_order_relaxed); }
  int64_t startFrame() const { return start_; }
  int64_t endFrame() const { return end_; }
  bool ended() const { return ended_.load(); }
  int64_t missedFrames() const { return missed_.load(); }

  // Asks for a short fade to silence. faded() becomes true once it is done.
  void requestFadeOut() { fadeRequested_.store(true); }
  bool faded() const { return faded_.load(); }

  // Turns this session into one that follows a finger. The song keeps its pitch:
  // near its own speed it simply plays, slower and faster it is heard in pieces
  // that belong together. Backwards it is the same song, played in reverse.
  // Effects rest meanwhile. Call before open().
  void follow(const std::atomic<int64_t>* target);
  void beginAt(int64_t frame);  // one that was made ready a moment ago begins here. Before publishing

  // Gives the clips of a track another tuning while it plays. It is heard
  // within a tenth of a second, without a gap, and effects run on. Call with
  // the same lock as fill().
  void retune(size_t track, const std::vector<std::shared_ptr<const TunePlan>>& plans);

  // Gives a track other plays with time while it plays, in the same way.
  void retime(size_t track, const std::vector<TimeFx>& times);

  // Gives a track other effects while it plays. The old ones fade into them in
  // 20 ms. False when it cannot be done, and the song has to be loaded again.
  bool rechain(size_t track, const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes);
  // Gives a track other lines while it plays.
  void relane(size_t track, const std::vector<LaneSpec>& lanes);
  void relaneWhole(const std::vector<LaneSpec>& lanes);
  // The number of a knob for TrackControls::held, or -1.
  static int knobOf(const std::string& target, const std::vector<EffectSpec>& effects);

  Recorder* recorder = nullptr;  // set before the session is published
  bool runPastEnd = false;       // recording continues after the last clip
  bool silent = false;           // without the metronome
  // The microphone is heard through the effects, the volume and the side of this track. Set before publishing.
  void hear(int track);
  /** What fingers play on an instrument is heard as well, through the effects of a track, -1 without any. Before it runs. */
  void play(std::shared_ptr<Player> player, int track);
  std::shared_ptr<Player> player;
  // Clicks heard before the song and the recording start. Set before publishing.
  void setCountIn(int64_t frames) { countIn_ = std::max<int64_t>(0, frames); position_.store(start_ - countIn_); }

 private:
  struct Lane {
    int knob = -1;  // 0 gain, 1 pan, 8 + place a send, 64 + 64 * effect + setting, where setting 63 is its switch
    std::vector<LanePoint> points;
    mutable size_t at = 0;  // where it was read last, so the next look is quick
    float value(int64_t frame) const noexcept;
  };
  struct Lanes { std::vector<Lane> mix, fx; int bank = 0; };
  static std::unique_ptr<Lanes> lanesOf(const std::vector<LaneSpec>& lanes, const std::vector<EffectSpec>& effects, int bank);
  // The line of a knob, unless a finger is on it.
  static const Lane* laneOf(const std::vector<Lane>& list, int knob, int held) noexcept;
  struct Clip { ClipSpec spec; WavReader reader; std::shared_ptr<const TunePlan> plan; TuneReader tuner; };
  struct Slot { std::unique_ptr<Effect> effect; float wet = 0; bool idle = true, alone = false; size_t params = 0; float now[kMaxParams] = {}; };
  struct Chain { std::vector<Slot> slots; int bank = 0; bool fresh = true; };
  struct Track {
    explicit Track(size_t size) : rings{std::make_unique<SpscRing>(size), nullptr} {}
    std::vector<std::unique_ptr<Clip>> clips;
    std::vector<TimeFx> times;  // disk thread
    TimeReader timed;
    std::unique_ptr<Chain> effects, leaving;  // audio thread, once published
    int fade = 0;                             // frames until `leaving` has gone
    std::atomic<Chain*> coming{nullptr}, gone{nullptr};
    std::atomic<bool> changing{false};
    ~Track() { delete coming.load(); delete gone.load(); delete newLanes.load(); delete oldLanes.load(); }
    std::unique_ptr<Lanes> lanes;  // audio thread, once published
    std::atomic<Lanes*> newLanes{nullptr}, oldLanes{nullptr};
    TrackKind kind = TrackKind::Audio;
    std::vector<float> sum;   // what others play into this one
    std::vector<float> dry;   // what others listen to
    bool keyed = false;
    int out = -1;             // audio thread
    float way = 1;            // goes to 0 and back when the group changes
    float sendLeft[kMaxSends] = {}, sendRight[kMaxSends] = {};
    // Interleaved stereo. After a new tuning the sound that is still ahead is
    // made again in the second one, and the audio thread changes over at `turn`.
    std::unique_ptr<SpscRing> rings[2];
    int into = 0;                   // disk thread
    bool stale = false;             // disk thread: what lies ahead has to be made again
    int live = 0;                   // audio thread
    std::atomic<int64_t> turn{-1};  // which frame of this run, -1 is none
    int64_t owed = 0;       // samples to skip after a dropout, to stay in time
    float left = 0, right = 0;  // smoothed gains
  };
  static constexpr int kChangeOver = 960;  // 20 ms
  void readTrack(Track& t, int64_t frame, float* stereo, int frames);
  void readClips(Track& t, int64_t frame, float* stereo, int frames);
  void render(Track& t, int64_t at, float* stereo, int frames);  // `at` counts from the start of this run
  int straight(int64_t at, int frames) const;                    // how many of them come without a jump
  void refresh(Track& t);
  void take(Track& t, int64_t at, int frames) noexcept;
  static std::vector<Slot> slots(const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes, float& tail, bool shared = false);
  void run(Chain& chain, const ChainControls& c, float* stereo, int frames, int track, const Lanes* lanes = nullptr, int held = -1) noexcept;
  void mix(size_t track, float* out, int frames) noexcept;
  bool heard(size_t track, bool anySolo) const noexcept;
  void block(const float* in, float* out, int frames) noexcept;
  void mouth(const float* in, float* out, int frames) noexcept;
  void hands(float* out, int frames, int64_t at) noexcept;
  void clicks(int64_t frame, float* out, int frames, float gain) noexcept;
  bool fillAround();                                       // disk thread, while following
  void followed(float* out, int frames) noexcept;          // audio thread, while following

  SongSpec song_;
  std::shared_ptr<MixControls> controls_;
  int64_t start_, end_, filled_ = 0;  // `filled_`: frames made in this run
  int64_t loopFrom_ = 0, loopTo_ = 0;  // loopTo_ is 0 without a loop
  std::vector<std::unique_ptr<Track>> tracks_;
  Chain whole_;  // effects on the whole song
  std::unique_ptr<Lanes> wholeLanes_;  // audio thread, once published
  std::atomic<Lanes*> newWhole_{nullptr}, oldWhole_{nullptr};
  std::unique_ptr<Chain> fingers_; int handTrack_ = -1; float handLeft_ = 0, handRight_ = 0;  // what is played on an instrument, through the track it belongs to
  std::unique_ptr<Chain> mouth_;  // those of the track that is sung on
  int mouthTrack_ = -1;
  float mouthLeft_ = 0, mouthRight_ = 0;
  std::vector<float> diskMix_, diskMono_;
  std::vector<float> scratch_, dry_, old_;
  float master_ = 0, fade_ = 1;
  int64_t countIn_ = 0;  // audio thread only, once published
  bool first_ = true;
  // Sound around the finger, ready to be read in any direction and speed.
  static constexpr int64_t kChunk = 4096, kChunks = 96;  // eight seconds
  const std::atomic<int64_t>* target_ = nullptr;
  std::vector<std::atomic<float>> around_;
  std::vector<std::atomic<int64_t>> holds_;  // which piece of the song each place has
  // Audio thread only, from here to `since_`.
  static constexpr int64_t kNowhere = INT64_MIN;
  double hand_ = 0, speed_ = 0, heard_ = 0, asked_ = 0, back_ = 0;  // `asked_`: where the finger was last, `back_`: how far it has gone the other way since
  int way_ = 1, still_ = 0;                  // where the finger goes, 1 or -1, and how long since it moved
  int64_t voice_ = kNowhere, leaving_ = 0;   // the place that is heard, and the one before the last jump
  int turned_ = 1, left_ = 1;                // the directions these two are read in
  int blend_ = 0, since_ = 0;                // frames left of that change, and since it
  std::atomic<int> heading_{0};              // `way_` for the disk thread, 0 until the finger has moved
  MeterReader meter_;
  int metered_ = -1;
  std::vector<float> measured_;
  int64_t run_ = 0;                   // audio thread: frames played in this run
  std::atomic<int64_t> played_{0};    // the same, for the disk thread
  std::atomic<int64_t> position_, missed_{0};
  std::atomic<bool> ended_{false}, fadeRequested_{false}, faded_{false};
};

}  // namespace million
