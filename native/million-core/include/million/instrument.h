// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <array>
#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "million/treat.h"

namespace million {

/**
 * Instruments: a synthesiser, keys, and a sampler that is a drum machine as
 * well. One and the same code plays under a finger and into a file, so what was
 * played is what stays.
 *
 * A patch is a text. The first line has the knobs, `key=value;`. Every further
 * line is a sound of the sampler, see Zone.
 */
struct Zone {
  int low = 0, high = 127, root = 60;
  float gain = 1, pan = 0, tune = 0;              // tune in half tones
  float start = 0, end = 1;                       // the part that is played, 0 to 1
  bool loop = false, reverse = false;
  float attack = 1, hold = 0, release = 40;       // ms. hold 0: to the end of the sound, whatever the finger does
  float tone = 0;                                 // below 0 darker, above 0 thinner
  int choke = 0;                                  // sounds with the same number end each other, 0 none
  std::string drum;                               // one of our own sounds, or else
  std::string path;                               // a file
  std::shared_ptr<const std::vector<float>> sound; int channels = 1;
};
struct Patch {
  enum class Kind { Synth, Keys, Sampler } kind = Kind::Synth;
  std::map<std::string, float> knobs;
  std::vector<Zone> zones;
  float at(const char* key, float rest) const { const auto i = knobs.find(key); return i == knobs.end() ? rest : i->second; }
};
/** Reads the text and makes or loads every sound in it. */
bool loadPatch(const std::string& text, Patch& out, std::string& error);

/** What helps the fingers: notes of the scale only, chords from one key, and an arpeggio. */
struct Help {
  unsigned scale = 0xFFF; int root = 0;
  std::vector<int> chord;      // further notes: steps of the scale, or half tones when `exact`
  bool exact = false;
  int arp = 0;                 // 0 off, 1 up, 2 down, 3 there and back, 4 random, 5 as played, 6 together
  double rate = 6000;          // frames of a step
  int octaves = 1;
  float gate = 0.8f, swing = 0;
};
/** `scale,root,exact,arp,rate,octaves,gate,swing:chord,chord,...` */
bool parseHelp(const std::string& text, Help& out);

/** One of our own drum sounds, mono. Empty: there is none of that name. */
std::vector<float> drumSound(const std::string& name);

struct Voices;
/** An instrument with its helpers. Nothing in render() waits or allocates. */
class Instrument {
 public:
  explicit Instrument(Patch patch, Help help = {});
  ~Instrument();
  void on(int note, float velocity) noexcept;
  void off(int note) noexcept;
  void quiet() noexcept;  // every finger up
  /** Adds its sound. `beat`: frames from the last step of an arpeggio's clock, so it lands on the beat of a playing song, or less than 0. */
  void render(float* stereo, int frames, int64_t songFrame = -1) noexcept;
  bool silent() const noexcept;
 private:
  void sound(int note, float velocity) noexcept;
  void hush(int note) noexcept;
  void tick() noexcept;
  Patch patch_; Help help_;
  std::unique_ptr<Voices> voices_;
  struct Held { int note; float velocity; int64_t order; };
  std::array<Held, 32> held_{}; int count_ = 0; int64_t order_ = 0;
  std::array<std::array<int16_t, 8>, 128> made_{}; std::array<int8_t, 128> madeCount_{};  // what each finger set off
  std::array<int16_t, 16> ringing_{}; int ringingCount_ = 0;
  double untilTick_ = 0, untilOff_ = -1; int step_ = 0; uint32_t dice_ = 77; bool running_ = false;
};

// ---- Notes into a file ----
struct NoteRow { int64_t at = 0, length = 0; int note = 60; float velocity = 0.8f; };
/** Reads `at,length,note,velocity;` rows. */
bool parseNotes(const std::string& text, std::vector<NoteRow>& out);
Treated renderNotes(const Patch& patch, const Help& help, std::vector<NoteRow> notes, int64_t frames, const std::string& target, const std::function<bool(float)>& progress = {});

// ---- Under the fingers ----
/** Takes touches and keys from any thread and plays them in the audio callback. */
class Player {
 public:
  ~Player();
  void set(std::unique_ptr<Instrument> next);   // any thread but the audio thread. nullptr takes it away
  void press(int note, float velocity), lift(int note), quiet();
  void render(float* stereo, int frames, int64_t songFrame, bool moves) noexcept;  // audio thread
  void rest() noexcept;  // no callback runs: what still rang is over
  void tidy();  // frees what is no longer played
  void listen(bool on);  // writes down what is played
  /** `1 or 0,note,velocity,frame;` for everything since the last call. */
  std::string taken();
  /** Plays these notes round and round, `frames` long, until stop(). New ones come in at once and at the same place.
   *  `origin`: where in the song the round begins. While the song plays the round goes along with it. */
  void loop(const std::vector<NoteRow>& notes, int64_t frames, int64_t origin);
  void stop();
  /** Where in the round it is, or -1. */
  int64_t at() const { return shown_.load(std::memory_order_relaxed); }
  std::atomic<float> gain{1};
  std::atomic<float> peak{0};
 private:
  struct Event { int8_t kind = 0; int8_t note = 0; float velocity = 0; };
  struct Written { int8_t on = 0, note = 0; float velocity = 0; int64_t frame = 0; };
  void push(Event e);
  std::array<Event, 256> events_{}; std::atomic<uint32_t> head_{0}, tail_{0}; std::mutex writers_;
  std::array<Written, 1024> book_{}; std::atomic<uint32_t> bookHead_{0}, bookTail_{0}; std::atomic<bool> writes_{false};
  struct Turn { int64_t at; bool on; int note; float velocity; };
  struct Round { std::vector<Turn> turns; int64_t frames = 0, origin = 0; };
  Round* round_ = nullptr; std::atomic<Round*> nextRound_{nullptr}, oldRound_{nullptr}; std::atomic<bool> ends_{false}; std::atomic<int64_t> shown_{-1}; int64_t place_ = 0; bool sync_ = false;
  void rounds(float* stereo, int frames, int64_t songFrame, bool moves) noexcept;
  Instrument* now_ = nullptr; std::atomic<Instrument*> next_{nullptr}, old_{nullptr}; std::atomic<bool> drop_{false};
};

}  // namespace million
