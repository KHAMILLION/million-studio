# Million Studio project format, version 0.2.0

This document may be used by anyone, for any program, under CC BY 4.0. The reference implementation is `app/src/format.ts`.

A project is a folder. For sharing it will be packed as a zip file ending in `.million` (planned).

| Item | Contents |
| --- | --- |
| `project.json` | The whole song, as UTF-8 JSON |
| `project.json.bak` | The save before it |
| `audio/` | Imported beats and recordings, as WAV at 48 kHz |
| `exports/` | Finished songs. Not part of the project itself |
| `cache/` | Anything that can be rebuilt. Always safe to delete |

## project.json

| Field | Meaning |
| --- | --- |
| `format` | Always `million-studio-project` |
| `formatVersion` | `major.minor.patch` |
| `id`, `title`, `createdAt`, `modifiedAt` | Identity. Times are ISO 8601 in UTC |
| `sampleRate` | Always 48000 |
| `ticksPerBeat` | Musical resolution, normally 960 |
| `tempoMap` | List of `{ tick, bpm }`. The first is at tick 0 |
| `timeSignatures` | List of `{ tick, numerator, denominator }` |
| `master` | `{ gainDb, effects, automation }` for the whole song |
| `assets` | Audio files: `{ id, file, kind, name, channels, frames, sampleRate }`. `kind` is `import` or `recording` |
| `tracks` | See below |
| `settings` | Song settings such as the metronome. Settings of one phone do not belong here |

### Track

`{ id, type, name, gainDb, pan, mute, solo, instrument?, effects, automation, clips }`

`type` is `audio` or `midi`. `pan` runs from -1 (left) to 1 (right).

### Audio clip

`{ id, type: "audio", asset, startFrame, sourceStartFrame, lengthFrames, gainDb, fadeInFrames, fadeOutFrames }`

`startFrame` is the position in the song. `sourceStartFrame` is where playing begins inside the audio file.

### MIDI clip

`{ id, type: "midi", startTick, lengthTicks, notes, controls }`

A note is `{ tick, lengthTicks, pitch, velocity }`, with ticks counted from the start of the clip. A control is `{ tick, controller, value }`.

### Effect

`{ id, type, version, enabled, params }`

| Type | Settings |
| --- | --- |
| `million.eq` | `lowCutHz`, `lowGainDb`, `midHz`, `midGainDb`, `midQ`, `highGainDb` |
| `million.compressor` | `thresholdDb`, `ratio`, `attackMs`, `releaseMs`, `makeupDb` |
| `million.delay` | `timeMs`, `feedback`, `mix` |
| `million.reverb` | `decaySec`, `damping`, `mix` |

### Automation

`{ target, points }`, where a point is `{ frame, value, curve }` and `curve` is `linear` or `hold`. `target` is `gainDb`, `pan`, or `effects/<effect id>/<setting>`.

## Rules for programs

1. **Name no engine.** Nothing outside `cache/` may depend on one audio engine.
2. **Use real units:** decibels, hertz, milliseconds, frames, ticks.
3. **Never change original audio.** Edits only point into it.
4. **Keep what you do not understand,** and write it back unchanged.
5. **Open older versions** through tested upgrade steps. Never edit a released step.
6. **Refuse a higher major version.** Open a higher minor version with a warning.
7. **A missing effect must not block a song.** Play without it and say so.
8. **Stay inside the folder.** Refuse any `file` that is absolute or contains `..`.
9. **Save in one step:** write a temporary file, then rename it.

Sound is placed in frames and notes in ticks. A vocal must stay exactly where it was sung, while notes should follow a change of tempo.

## Versions

| Version | Change |
| --- | --- |
| 0.1.0 | Draft in the planning document. Upgraded automatically |
| 0.2.0 | MIDI, automation, master, settings, ids everywhere, frames for audio positions |
