# Architecture

One rule shapes everything: **the audio thread never waits.** It takes no locks, allocates no memory, and touches no files. If it is late by a few milliseconds, the listener hears a click.

## Layers

| Layer | Language | Knows about |
| --- | --- | --- |
| Screen (`app/src/App.tsx`) | TypeScript | Editing steps and the engine wrapper |
| Project (`format.ts`, `edit.ts`) | TypeScript | Nothing else. No Android, no engine |
| Android module (`app/modules/million-engine`) | Kotlin, C++ | Decoding, files, permissions, passing calls on |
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

### One mixer

Playback and export both use `Session`. A test proves they produce the same samples, so an exported song is the song that was heard.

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
- There is no limiter on the song. Export counts samples that are too loud and says so.
