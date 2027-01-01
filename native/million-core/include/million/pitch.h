// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#pragma once
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "million/wav.h"

namespace million {

// ---- What was sung. Worked out once for a recording and kept in a small file. ----

struct PitchTrack {
  static constexpr int kHop = 240;  // a look every 5 ms
  int64_t frames = 0;
  std::vector<float> hz;       // one for each look, 0 where nothing with a pitch is heard
  std::vector<double> marks;   // one in each swing of the voice, the places where it may be cut. Finer than a sample
  bool voiced(int64_t frame) const {
    const auto h = size_t(frame < 0 ? 0 : frame / kHop);
    return h < hz.size() && hz[h] > 0;
  }
};
bool analysePitch(const std::string& wav, PitchTrack& out, std::string& error,
                  const std::function<bool(float)>& progress = {});
/** The note in a short piece of sound that ends right now, for the tuner. `hz` 0 is no note. At least 3400 samples. */
struct Heard { float hz = 0, level = 0, peak = 0; };
Heard hearPitch(const float* mono, int frames);
bool savePitch(const PitchTrack& p, const std::string& path);
std::shared_ptr<const PitchTrack> loadPitch(const std::string& path);

// ---- How it should sound. ----

struct TuneVoice {        // one more voice beside the lead, always in key
  float interval = 4;     // about how many semitones away. The nearest note of the key is sung
  float gain = 0.5f, pan = 0, delayMs = 0, cents = 0;
  float tone = 0;         // semitones, a deeper or brighter singer than the lead
};
struct NoteEdit {         // one note placed by hand, in frames of the recording
  int64_t from = 0, to = 0;
  float note = 60;        // MIDI, 60 is middle C
  bool keep = false;      // leave it as it was sung
};
struct TuneSettings {
  float speedMs = 20;     // 0 jumps from note to note, 200 leaves the natural movement
  float amount = 1;       // 0 to 1
  float humanize = 0;     // 0 to 1, long notes are held less strictly
  float vibrato = 0;      // cents, comes in on long notes
  float tone = 0;         // semitones, deeper or brighter voice at the same pitch
  unsigned notes = 0xFFF; // allowed notes, bit 0 is C
  float cents = 0;        // tuning of the song against A = 440 Hz
  float hold = 0;         // ms, one swing is repeated this long. A voice like a machine
  bool hum = false;       // breath and consonants get the note too, as from a vocoder
  float lead = 1;         // volume of the voice itself, 0 leaves only the other voices
  std::vector<TuneVoice> voices;
};
/** Reads `name=value;` pairs and `voice=interval,gain,pan,delay,cents,tone;`. */
bool parseTune(const std::string& text, TuneSettings& out);
/** Reads `from,to,note;` triples. A note below 0 keeps the sound as it was sung. */
bool parseEdits(const std::string& text, std::vector<NoteEdit>& out);
// The settings at one place of the recording, for knobs that move through the song.
struct TuneMove { int64_t frame = 0; float speedMs = 20, amount = 1, humanize = 0, vibrato = 0, tone = 0, hold = 0, others = 1, own = 1; };  // others: the volume of the other voices, own: of the voice itself
// From here on other notes are allowed: for the voice itself, and for the other voices, which sing the chord.
struct TuneChord { int64_t frame = 0; unsigned lead = 0xFFF, others = 0xFFF; };
/** Reads `frame,lead,others;` rows, in order. */
bool parseChords(const std::string& text, std::vector<TuneChord>& out);
/** Reads `frame,speed,amount,humanize,vibrato,tone,hold,others,own;` rows, in order. */
bool parseMoves(const std::string& text, std::vector<TuneMove>& out);

struct TunedNote {
  int64_t from = 0, to = 0;  // frames of the recording
  float sung = 0;            // MIDI with fractions
  float note = 0;            // where it is taken
  bool edited = false, kept = false;
};

// Everything about one recording with one setting, ready to be played from any
// place. Making it takes a few milliseconds, so a knob can be turned while the
// song plays. It is never changed afterwards, so threads may share it.
class TunePlan {
 public:
  TunePlan(std::shared_ptr<const PitchTrack> pitch, const TuneSettings& s, std::vector<NoteEdit> edits, const std::vector<TuneMove>& moves = {}, const std::vector<TuneChord>& chords = {});
  // The same, but every look has the note it should have. MIDI, 0 leaves it.
  static std::shared_ptr<const TunePlan> toward(std::shared_ptr<const PitchTrack> pitch, const std::vector<float>& midi);
  const PitchTrack& pitch() const { return *pitch_; }
  const std::vector<TunedNote>& notes() const { return notes_; }
  const std::vector<float>& sung() const { return in_; }      // MIDI for each look, 0 is no pitch
  const std::vector<float>& result() const { return out_; }

 private:
  TunePlan() = default;
  friend class TuneReader;
  struct Grain { double at; int32_t mark; float gain, before, after; };  // how fast the swing is read on both sides of its mark
  struct Part { std::vector<Grain> grains; float gain, pan; };
  void lay(const std::vector<float>& midi, const std::vector<char>& still, float gain, float pan, double delay, float air, double tone, bool other);
  std::shared_ptr<const PitchTrack> pitch_;
  std::vector<float> in_, out_;
  std::vector<TunedNote> notes_;
  std::vector<Part> parts_;
  std::vector<TuneMove> moves_;  // one for each look, or none
  double holdFrames_ = 0;
  int late_ = 0;
  bool hum_ = false, lock_ = false;
};

/**
 * The plan for a recording. Empty when the pitch was never looked for, or
 * `tune` is empty. `edits` may go on with `|` and the rows of parseMoves().
 */
std::shared_ptr<const TunePlan> planFor(const std::string& pitch, const std::string& tune, const std::string& edits);

// Reads a recording as a plan wants it to sound. Any part, in any order.
class TuneReader {
 public:
  // Adds nothing: writes `frames` stereo frames, starting at frame `from` of the recording.
  void read(WavReader& wav, const TunePlan& plan, int64_t from, float* stereo, int frames);

 private:
  void hold(WavReader& wav, int64_t from, int64_t to);
  std::vector<float> have_, norm_;
  int64_t start_ = 0, end_ = 0;
};

// ---- The key of a song ----

struct KeyFound {
  bool ok = false;
  std::string error;
  int root = 0;          // 0 is C
  bool minor = false;
  double clarity = 0;    // 0 to 1, how far ahead of the next best key
  double cents = 0;      // how far the song is from A = 440 Hz
};
KeyFound findKey(const std::string& wav);
/** The same from a voice alone. `clarity` is 0 when it does not say, as with speech or rap. */
KeyFound findSungKey(const PitchTrack& sung);

}  // namespace million
