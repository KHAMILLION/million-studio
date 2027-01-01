# Architecture

One rule shapes everything: **the audio thread never waits.** It takes no locks, allocates no memory, and touches no files. If it is late by a few milliseconds, the listener hears a click.

A second rule follows from it: **JavaScript is never part of the sound.** React Native draws the screen and sends commands such as play, stop, record and set volume. Playing, mixing, effects, recording and writing the take to storage all happen in C++. If the screen freezes or slows down, the sound and the recording carry on. `tools/check_rules.py` refuses audio libraries in JavaScript, and the self test freezes the screen on purpose to prove the point.

## Layers

| Layer | Language | Knows about |
| --- | --- | --- |
| Screens (`app/src/screens`, `app/src/ui`) | TypeScript | The studio |
| Studio (`studio.ts`) | TypeScript | Songs, undo, saving, and commands to the engine |
| Project (`format.ts`, `edit.ts`) | TypeScript | Nothing else. No Android, no engine |
| Android module (`app/modules/million-engine`) | Kotlin, C++ | Android's media tools, files, passing calls on |
| Million Core (`native/million-core`) | C++17 | Nothing else. No Android, no React |
| Device (`native/device-android`) | C++17 | Oboe and Million Core's device interface |

## How the engine works

There are three threads.

- **Audio thread.** Owned by the phone. Runs `Engine::process`, which takes ready audio from each track's buffer, applies effects, mixes, and hands microphone audio to the recorder's buffer.
- **Disk thread.** Fills track buffers ahead of time and writes recordings.
- **Control.** Play, stop, record and settings.

A `Session` is one run of the song from a start point. Seeking or changing the song builds a new session, fills its buffers, and swaps it in with a single atomic step. The old one is deleted only after the audio thread has let go of it.

### One clock

The speaker's callback drives everything, and the microphone is read inside that same callback. Every recorded sample therefore belongs to a known song position. There is no second timer to drift away.

### Staying in time after trouble

If storage stalls, a track misses audio. When it catches up, the late part is skipped, not played late. If microphone audio is lost, the gap is filled with silence. In both cases everything afterwards is still on the beat.

### Recording delay

A singer hears the beat late, and the microphone signal arrives later still. The take is placed by skipping that total delay at its start. The delay comes from the app's own test through the speaker, or from Android's estimate, and the user can move the vocal by hand.

### Pitch correction

1. **Listening, once.** The pitch of a recording is looked for every 5 ms (YIN), and the best path through all looks is chosen as a whole. From both ends of a word the voice is followed outwards for as long as one swing still looks like the next, so the tail of a word is tuned with the word. Every swing gets a mark. The result is a small file in the song's cache folder.
2. **Planning, a few milliseconds.** The key, the knobs and the notes placed by hand become a plan: where each swing of the voice has to lie. A plan is never changed after it is made.
3. **Playing.** The recording is read a little faster or slower, and whenever that runs ahead or behind by one swing of the voice, one whole swing is left out or sung twice. Between those places nothing of the voice is touched, which is why it stays clear. That is the method of the first studio tuner (US patent 5,973,252, expired in 2018). It would make a singer sound smaller or bigger when a note moves far, so beyond a semitone and a half it goes over to laying the swings closer together or further apart at their own speed (pitch-synchronous overlap-add). This happens while audio is read ahead, not in the audio thread, so it cannot cause a dropout.

**The one knob** is the retune speed: 300 ms at the bottom, about 1 ms at the usual place, 0 at the top. The faster it is, the less it costs to leave a note, so quick runs come out as steps. Below about a third, notes also go only part of the way.

**Styles** are plain settings for the same engine (`STYLES` in `app/src/tune.ts`): more singers with their own note, place and voice tone, and for the machine styles one swing held for up to 40 ms, or the note given to breath as well. `app/tests/styles.txt` holds what the app asks for, and an engine test measures that every style sounds clearly different from plain tuning.

When a knob is turned while the song plays, the sound that is still ahead is made again beside the old one, and the audio thread changes over on an exact frame. Playing, scrolling by hand and exporting use the same code, so they sound the same. The code is our own, written from published descriptions.

### Following a finger, and the meter

While the song is moved during playing, the screen only says where the finger is. The engine reads the sound around that place ahead of time and plays it as fast as the place moves, both ways, inside the audio thread. Forwards and backwards the song keeps its pitch: it is made of short pieces that are laid over each other where they fit, and backwards each piece is read from its end. The sound on both sides of the place is read as soon as a finger touches the screen, so going back is heard about 16 ms after the finger turns. The level meter is measured there too: the peak of both sides and the loudness of the last 400 ms (EBU R 128, momentary), of one track after its volume, or of the whole song. The screen reads the numbers twenty times a second.

### Time effects

A time effect only answers one question: which place of the track is heard at this place of the song. That is worked out inside the reader of each track, from the place alone and without a memory, so playing, a loop, a finger on the song and an export all give the same sound. Pieces that meet are faded into each other.

### Putting a double onto the lead

This is done ahead of time and makes a new file. Both voices are looked at in steps of 10 ms: how loud each band of the sound is, where words begin, and where the note goes up or down. The best path between the two, up to 0.6 seconds apart, says where every word belongs. The double is then laid out again in small pieces that keep its own sound, and its notes and loudness can be drawn towards the lead. The path never goes backwards. The recording itself stays as it is.

### The whole song

An equaliser, a compressor and a limiter can lie on the whole song, before its volume. The app works their settings out from one colour, one knob and how loud the mix is, which the engine measures at a few places of the song. The limiter looks 63 samples ahead. While a take is recorded all of this rests, so nothing reaches the singer late.

A turned knob, on a track or on the whole song, goes to the audio thread as plain numbers and gets there in small steps, so it can be heard at once and never clicks.

The song on the screen is drawn by one native view. The app writes down what there is, clips, waves, names and lines, with their places in frames of the song (`ui/scene.ts`), and sends it only when the song changes. Where the song stands and how far it is zoomed in is kept in one native clock (`SongClock.java`), which every picture reads once for each frame (`SongPainter.java`). So moving and zooming need nothing from React Native, all pictures always show the same moment, and a zoom cannot be held up by anything else the app is doing. In a browser `ui/SongCanvas.web.tsx` draws the same.

**Ready settings.** Every tool shows them with the same list, `ui/Ready.tsx`. What a tool offers is plain data (`readyfx.ts`, `ready.ts`, `timefx.ts`), and putting one on is a pure function from the song as it was to the song as it would be. `studio.beginTry` keeps the song as it was, `tryOut` swaps in another version while it plays, and `endTry` keeps it as one step for Undo or brings the old one back. So a new tool needs a list and one function.

Every track has room for two chains of effects. Another preset is built beside the one that plays, and the sound moves over within 20 milliseconds, so trying presets never stops the song. The picture of an open unit is fed by the engine as well: it watches that one effect and reports how far it turned the sound down, how loud each range is and what left and right do. Nothing is measured while no unit is open, and React Native only draws it.

### Pictures

The units and the pictures of the presets are our own. The pictures are made with Blender by `art/places.py` and `art/things.py`, not taken from anywhere. `art/` holds the Blender scripts that make them, and what they make is in `app/assets/units`. The knobs, needles and lamps are separate layers, so the app can move them.

### One mixer

Playback and export both use `Session`. A test proves they produce the same samples, so an exported song is the song that was heard.

### Instruments

An instrument is a text: knobs, and for the sampler a line for each sound (`instrument.h`). The same code plays under a finger and into a file. A touch or a key over USB goes through a queue without locks into the audio callback, so the screen is never part of the sound. A beat or the notes of the piano roll go round inside the engine as well, and a new version takes the place of the old one between two blocks.

What is put in the song is worked out into a sound file, and the clip keeps its notes in `part`. So every tool for clips works on it, a weak phone does not have to play twenty synthesisers at once, and opening the clip brings the notes back.

### Sounds made from sounds

Slices, warped clips and phrases on keys are files too. Each remembers the sound and the plan it was made from. That first sound is never touched, and is kept as long as anything needs it.

### Modulators and chords

A modulator is worked out as a line before the song plays, on top of the line somebody drew. So playing and export are the same. Chords are places in beats. For the tuner they become a third part of its text: from which frame on which notes are allowed, for the voice and for the harmonies.

### Glass

`Under` records what is drawn below into a RenderNode of Android, and every `Frost` above draws that again, blurred. Nothing is photographed and no library is used. Below Android 12 there is no such thing, and the panes are dark instead.

## Media files are a separate pipeline

Oboe plays and records raw sound. It knows nothing about MP3 or M4A. Reading and writing those files is its own pipeline, which never runs while audio must be on time.

| Step | Done by | Same on every phone? | How it is tested |
| --- | --- | --- | --- |
| Read WAV | Our code | Yes | Computer |
| Read MP3 | Our code with dr_mp3 | Yes | Computer, with five kinds of real MP3 |
| Read M4A, video sound, Ogg, FLAC | Android's decoder | No | Self test on each phone |
| Convert to 48 kHz | Our code | Yes | Computer |
| Mix the song to WAV | Million Core | Yes | Computer, identical to playback |
| Change pitch or speed of a clip | Signalsmith Stretch (MIT) for time, our own resampler for pitch. Made once into a new file, so it costs nothing while playing | Yes | Computer, and self test |
| Denoise and reverse | Our own code, in the same step | Yes | Computer, and self test |
| Write MP3 | LAME, a separate LGPL library, from the finished WAV | Yes | Computer, and self test |
| Write AIFF | Our code, from the finished WAV | Yes | Computer |
| Measure loudness | Our code, after ITU-R BS.1770 | Yes | Computer, against the standard's reference values |
| Write M4A | Android's encoder, from the finished WAV | No | Self test on each phone |

Where Android does the work, we do not assume it is right. The self test decodes a known beat, encodes a song and reads it back, then compares the sound itself with the original. A file of the right length with the wrong sound would fail.

M4A has no free decoder or encoder that fits our licence rules, so Android's own is used. If a phone's encoder fails, WAV export still works.

MP3 files that do not state their padding start up to a few hundredths of a second late. This moves the whole beat, so vocals recorded over it are still in time.

## After a crash

Before a take starts, the project is saved and a small note is written beside it. The recording's header is refreshed every second. If the app dies, opening the project finds the note, reads the audio that reached storage, and puts the take back.

The same goes for the whole session. While the studio is open, a small file (`session.json`) says which song is open, where in it the user is, and which tab, panel and track they were using. It is written at most once a second, and at once when the app leaves the screen. Leaving the studio with the back button removes it. If it is still there at the next start, Android closed the app, and the studio opens at that place. If opening it fails twice, the app starts normally and the song waits in the list.

Every edit is written down at once, so a crash loses nothing. Text is written half a second after the last letter. But a change belongs to the song only when the user says so. Before the first change the song as it was goes into `before.json`. On leaving, Save removes that file, and Discard puts it back; what was thrown away stays in `discarded.json` until the next change, so it can be undone. Songs with open changes are not sent to Google Drive.

## Playing outside the app

The song player belongs to an Android service (`PlayerService.kt`) that shows the card in the notifications and on the lock screen, with pause, next, previous and the place in the song. The service holds no sound itself: it asks the engine where it is twice a second and passes the buttons on. It ends when the player is closed, or ten minutes after a pause. Pulling out the earphones pauses. The studio does not play on outside, and a recording ends when the app is left.

## Files from other apps

`app.json` tells Android which files the app takes: any sound, any video, and `.million` files. `Incoming.kt` keeps what was shared until the interface asks, so nothing is lost when the app was closed. The interface decides by name and content whether it is a project or a sound (`received.ts`), asks about a song with open changes first, and then for the name. A file that cannot be read leaves no song behind.

## What is drawn

A clip only draws the part of its wave that can be seen, with some room on both sides. A clip as wide as a whole song close up would be larger than Android can draw, and vanish.

## Adding iPhone later

Write one class that implements `AudioDevice` (`native/million-core/include/million/audio_device.h`) with Core Audio, and one Swift module that offers the same functions as `MillionEngineModule.kt`. The engine, effects, project format, editing steps and most of the screen stay as they are. The tests' `SimDevice` is already a second implementation of that interface, which shows the boundary holds.

Desktop needs another `AudioDevice`. Web needs Million Core compiled to WebAssembly, which has not been tried.

## Affordable phones

| Level | Tracks | Safety buffer | Read ahead | Recording |
| --- | --- | --- | --- | --- |
| Basic | 8 | 6 bursts | 2 seconds | 16-bit |
| Standard | 8 | 3 bursts | 1 second | 24-bit |
| Fast | 16 | 2 bursts | half a second | 24-bit |

The app suggests a level from the phone's memory, and the user can change it. A switched-off effect uses no processing time. Audio is streamed from storage, so a long song needs no more memory than a short one. The numbers are starting points until real phones have been measured.

## Known limits of this version

- A recording larger than 4 GB is not supported. That is over 8 hours.
- Takes stop when the app goes to the background, because Android silences the microphone then.
- Without mastering there is no limiter on the song. Export counts samples that are too loud and says so.
