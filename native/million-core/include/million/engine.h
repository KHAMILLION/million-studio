// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <array>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "million/analysis.h"
#include "million/audio_device.h"
#include "million/latency_probe.h"
#include "million/pitch.h"
#include "million/session.h"

namespace million {

// Lets one engine run on a 2 GB phone and on a fast one.
struct Performance {
  int maxTracks = 8;
  int bufferBursts = 3;
  int prefetchMs = 1000;
  int recordBits = 24;
};

struct Result {
  bool ok = true;
  std::string error;
  static Result fail(std::string e) { return {false, std::move(e)}; }
};

struct TakeResult : Result {
  std::string path;
  int64_t frames = 0;         // length of the recorded file
  int64_t startFrame = 0;     // song position when recording began
  double reportedDelayMs = -1;  // system's own estimate, or -1 if unknown
  int64_t lostFrames = 0;     // microphone audio that did not reach the file
};

struct ExportResult : Result {
  int64_t frames = 0, clippedSamples = 0;
  float peak = 0;
};

enum class State { Stopped, Playing, Recording, Measuring, Ended, DeviceLost };

struct Status {
  State state = State::Stopped;
  int64_t position = 0;
  float outputPeak = 0, inputPeak = 0;
  int64_t missedFrames = 0;  // our own dropouts: storage was too slow
  int xruns = 0;             // dropouts counted by the system
  float load95 = 0, loadMax = 0;  // share of the available time used, 0..1
  double delayMs = -1;
  bool recordingFailed = false;
  DeviceInfo device;
};

// The control side may be called from any ordinary thread. The audio thread
// only ever runs process(), which takes no locks and allocates no memory.
class Engine : private AudioCallback {
 public:
  explicit Engine(std::unique_ptr<AudioDevice> device, Performance performance = {});
  ~Engine() override;

  Result setPerformance(const Performance& p);  // only while stopped
  Result setSong(const SongSpec& song);         // only while stopped
  Result play(int64_t fromFrame);               // while playing, this seeks
  /** Counts in and goes on behind the end of the song, for somebody who plays an instrument into it. */
  Result playOn(int64_t from, int countInBars);
  // While playing, repeats this part of the song. 0, 0 is off. Used from the
  // next play() on. Recording only loops when it is asked for rounds.
  void setLoop(int64_t from, int64_t to);
  // While playing: the song follows a finger. scrubTo() is cheap and may be
  // called for every movement. play() goes on normally from any place.
  Result scrubStart(int64_t fromFrame);
  void scrubTo(int64_t frame) { scrub_.store(std::max<int64_t>(0, frame)); asked_.store(true); }
  // A finger was laid on the song and may move it in a moment. Everything is
  // made ready beside the sound that plays, so scrubStart() only changes over.
  void scrubReady(int64_t fromFrame);
  // The live meter: of one track, or of the whole song with -1.
  /** Another pitch correction for a track, heard at once while playing. One text of edits for each clip. */
  bool setTune(int track, const std::string& tune, const std::vector<std::string>& edits);
  void setMeter(int track);
  struct Levels { float left = 0, right = 0, loudness = -120; bool over = false; };
  Levels levels();   // the highest since the last call
  void clearOver();  // puts the red light out
  std::vector<float> trackPeaks();  // the highest of every track since the last call, as it is heard
  // Which microphone to open, by the system's own number. 0 lets it choose.
  void setInputDevice(int id);
  // Who sings hears the microphone through the effects of a track, at this volume.
  // 0 is off. Used from the next start on, and turned at once while it runs.
  void setMouth(float gain, int track);
  // The same without the song: only the microphone is heard, until stop().
  Result rehearse();
  /** An instrument under the fingers, through the effects of a track, -1 without any. It is heard while the song rests and while it plays. */
  Result holdInstrument(const std::string& patch, const std::string& help, int track);
  void dropInstrument();
  Player& player() { return *player_; }
  // countInBars clicks first, then the song and the recording start together.
  // With `rounds` the part set by setLoop repeats while the recording goes on.
  Result record(const std::string& path, int64_t fromFrame, int countInBars = 0, bool rounds = false);
  TakeResult stop();  // path is empty unless a take was recorded
  Status status();

  bool setTrackGain(int track, float gain);
  bool setTrackPan(int track, float pan);
  bool setTrackMute(int track, bool on);
  bool setTrackSolo(int track, bool on);
  bool setTrackSafe(int track, bool on);  // still heard while others play alone
  // Other plays with time on a track, heard at once while playing.
  bool setTimes(int track, const std::vector<TimeFx>& times);
  // -1 is the whole song.
  bool setEffectEnabled(int track, int effect, bool on);
  // Another chain on a track, heard at once while playing and without a gap.
  bool setEffects(int track, const std::vector<EffectSpec>& effects, const std::vector<LaneSpec>& lanes = {});
  // Other lines on the knobs of a track, heard at once while playing.
  bool setLanes(int track, const std::vector<LaneSpec>& lanes);
  // While a finger is on a knob its line rests: "gain", "pan", "fx:0:mix". Empty lets go.
  bool hold(int track, const std::string& target);
  // Where a track goes: its group (-1 is the whole song) and its shares of effect tracks.
  bool setRoute(int track, int out, const std::vector<SendSpec>& sends);
  bool setKey(int track, int effect, int other);  // the track a compressor or a gate listens to, or -1
  bool setEffectParams(int track, int effect, const std::vector<std::pair<std::string, float>>& params);
  // Looks at one effect: how far it turns down in dB, the sound that leaves it
  // in 48 bands from 40 Hz to 16 kHz (dB), and its last left and right samples.
  void watchEffect(int track, int effect);  // -2 is nothing
  struct Seen { bool fresh = false; float reduction = 0, peak = 0, in = 0, out = 0; std::array<float, 48> bands{}; std::array<float, 192> sides{}; };
  Seen seen();
  bool setMasterGain(float gain);
  bool setClick(float volume);  // metronome, 0 is off
  void setClickSound(int sound);  // see SongSpec
  // Lets one bar of the metronome be heard while nothing plays. stop() ends it.
  Result hearClick(float volume, double bpm, int beatsPerBar);

  LatencyResult measureDelay();  // blocks for about five seconds

  // The tuner. Opens the microphone until stop() or play(), and nothing is heard.
  Result listenStart();
  Heard listen();  // the note right now

  // How loud the mix is without what lies on the whole song. Listens to a few
  // places of a long song instead of all of it.
  static Loudness measureMix(const SongSpec& song, const std::function<bool(float)>& progress = {}, bool whole = false);  // `whole`: with the effects on the whole song
  /** How a mix is made up: how loud four ranges are against the whole of it in dB, how much lies at the sides, and how far its peaks stand out. */
  struct Tone { bool ok = false; std::string error; double lufs = -70, low = 0, body = 0, clear = 0, air = 0, sides = 0, punch = 0; };
  static Tone measureTone(const SongSpec& song, const std::function<bool(float)>& progress = {}, bool whole = false);

  // How loud every second of the finished song is, and its highest sample.
  struct SongLevels { Loudness whole; std::vector<float> lufs, peakDb; };
  static SongLevels measureLevels(const SongSpec& song, const std::function<bool(float)>& progress = {});

  // Renders faster than real time through the same mixer as playback.
  // progress gets 0..1 and may return false to cancel.
  static ExportResult exportWav(const SongSpec& song, const std::string& path, int bits,
                                const std::function<bool(float)>& progress = {});

 private:
  void process(const float* in, float* out, int frames) noexcept override;
  void deviceLost() noexcept override { lost_.store(true); }
  void diskLoop();
  Result start(int64_t fromFrame, std::unique_ptr<Recorder> recorder, int countInBars = 0, bool rounds = false, bool alone = false, bool past = false);
  void publish(std::unique_ptr<Session> session);
  void retireOld();
  void resetMeters();
  TakeResult stopLocked();
  TrackControls* track(int index);
  std::vector<EffectSpec>* effectsOf(int index);
  // The last sound of the microphone, for the tuner.
  struct Ear { std::array<std::atomic<float>, 8192> sound{}; std::atomic<uint32_t> at{0}; };

  std::unique_ptr<AudioDevice> device_;
  Performance perf_;
  std::mutex mutex_;         // control calls
  std::mutex sessionMutex_;  // sessions_ and recorder_, shared with the disk thread
  std::atomic<int> waiting_{0};

  SongSpec song_;
  std::shared_ptr<MixControls> controls_;
  std::vector<std::unique_ptr<Session>> sessions_;
  std::unique_ptr<Recorder> recorder_;
  std::string takePath_;
  int64_t takeStart_ = 0;
  int64_t loopFrom_ = 0, loopTo_ = 0;
  int inputDevice_ = 0;
  float mouth_ = 0;
  int mouthTrack_ = -1;
  std::shared_ptr<Player> player_ = std::make_shared<Player>(); bool hands_ = false; int handTrack_ = -1;
  std::atomic<int64_t> scrub_{0};
  std::atomic<bool> asked_{false};  // scrubTo() was called before the song followed
  std::unique_ptr<Session> prepared_;
  int64_t preparedAt_ = 0;
  int clickSound_ = 0;
  bool trying_ = false;  // only the metronome is heard, see hearClick()
  uint32_t edits_ = 0;  // counts what a prepared session would not know of
  int meter_ = -1;
  std::pair<int, int> watched_{-2, -1};
  uint32_t seenAt_ = 0;
  double takeDelay_ = -1;
  int64_t lastPosition_ = 0, oldMissed_ = 0;
  bool open_ = false;

  // Hand-over to the audio thread. A session may be deleted only when it is
  // neither current_ nor inUse_.
  std::atomic<Session*> current_{nullptr}, inUse_{nullptr};
  std::atomic<LatencyProbe*> probe_{nullptr};
  std::unique_ptr<Ear> ear_;
  std::atomic<Ear*> hearing_{nullptr};
  std::atomic<bool> lost_{false};
  std::atomic<float> inputPeak_{0};
  std::array<std::atomic<uint32_t>, 64> load_{};  // histogram, 1/32 of the budget each
  std::atomic<float> loadMax_{0};

  std::thread disk_;
  std::atomic<bool> quit_{false};
};

}  // namespace million
