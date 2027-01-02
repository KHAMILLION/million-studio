# Million Studio project format, version 0.17.0

This document may be used by anyone, for any program, under CC BY 4.0. The reference implementation is `app/src/format.ts`.

A project is a folder. For sharing it is packed as a zip file ending in `.million`: the project file, its pictures and every sound it needs, but not `before.json`, `discarded.json`, `exports/` or `cache/`. In Google Drive a song stays a folder, because sounds are only sent once, and its project file there is called "Name of the song.million".

| Item | Contents |
| --- | --- |
| `project.json` | The whole song, as UTF-8 JSON |
| `project.json.bak` | The save before it |
| `audio/` | Imported beats and recordings, as WAV at 48 kHz |
| `exports/` | Finished songs. Not part of the project itself |
| `before.json` | The song as it was when the studio was opened, while there are changes nobody has saved or thrown away yet |
| `versions/` | Earlier versions of `project.json`, each as `{ at, note, project }` |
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
| `key` | May be left out. `{ root, scale, notes?, cents? }`. `root` 0 is C. `scale` is `major`, `minor`, `dorian` and so on, or `own` with the allowed notes in `notes`. `cents` is the distance from A = 440 Hz. Every tuned track without a `key` of its own uses it |
| `master` | `{ gainDb, effects, automation }` for the whole song |
| `assets` | Audio files: `{ id, file, kind, name, channels, frames, sampleRate }`. `kind` is `import` or `recording`. `bpm`, its own tempo, may be there. `origin` says how a sound was made from another one: `{ asset, from, length, semitones, speed, reverse, denoise }`, always from a first recording, never from another made sound |
| `cover` | May be left out. A square JPEG inside the project folder. It belongs to the song, so every version shows it |
| `tracks` | See below |
| `lyrics` | List of `{ id, kind, name, text }`, in song order |
| `settings` | Song settings. `loop` is `{ on, start, end }` in frames: the part that repeats while playing. Settings of one phone do not belong here |

### Track

`{ id, type, role, name, gainDb, pan, mute, solo, safe?, instrument?, tune?, effects, effectsOff?, preset?, blend?, automation, blocks?, out?, sends?, clips, takeGroups }`

`type` is `audio`, `midi`, `group` or `shared`. The last two have no clips: other tracks play into a group (`out` is the id of the group), or give a part of themselves to a shared effect (`sends` is a list of `{ to, gainDb }`, taken after volume and side). A group plays into the whole song and may have `sends`. A shared effect gives only what it adds, without the sound that goes in. Groups and shared effects stand behind the other tracks. `role` is `voice`, `beat` or `other`, and decides what belongs in an instrumental or an acapella. `pan` runs from -1 (left) to 1 (right).

### Mastering (`master.finish`)

May be left out. `{ on, color, amount, lufs, mix }`. `color` is `clean`, `warm`, `bright` or `punch`; an unknown one plays as `clean`. `amount` runs from 0 to 1, from gentle to as loud as it goes. `lufs` is how loud the mix was without mastering, and `mix` a sign of that mix, so an app knows when to measure again.

### Effect preset (`preset`)

May be left out. `{ id, edited? }`: the name of the preset the effects of this track come from, and whether something in them was changed by hand since. The effects themselves always stand in `effects`, so a song never needs a preset to be there.

### Key of one track (`key`)

May be left out. The same shape as the `key` of the song. When it is there, this track is tuned to it and not to the key of the song.

### Blend (`blend`)

May be left out, which means 1. From 1, all of the effects as they stand, to 0, the voice as it was recorded. In between, each effect is turned back towards doing nothing: its `mix`, its gains, its ratio, its amount. `effects` always holds the full settings.

### Effects (`effects`)

Any effects in any order, up to 12 on a track. `{ id, type, version, enabled, params, key? }`. `key` is the id of a track that a compressor or a gate listens to instead of its own sound. It hears that track before its effects and volume, and nothing while it is muted..

| Type | Settings |
| --- | --- |
| `million.eq` | `lowCutHz`, `lowGainDb`, `midHz`, `midGainDb`, `midQ`, `highGainDb` |
| `million.compressor` | `thresholdDb`, `ratio`, `kneeDb`, `attackMs`, `releaseMs`, `makeupDb`, `mix` |
| `million.deesser` | `amount`, `freqHz`, `rangeDb` |
| `million.gate` | `thresholdDb`, `holdMs`, `releaseMs`, `rangeDb` |
| `million.heat` | `drive`, `tone` (-1 to 1), `mix` |
| `million.drive` | `drive`, `tone`, `levelDb`, `mix` |
| `million.motion` | `kind` (0 chorus, 1 flanger, 2 phaser), `rateHz`, `depth`, `mix` |
| `million.wide` | `width` (0 to 2), `bassHz` |
| `million.delay` | `timeMs`, `feedback`, `mix` |
| `million.reverb` | `decaySec`, `damping`, `mix` |
| `million.limiter` | `gainDb`, `ceilingDb`, `releaseMs` |

A setting that is missing has its usual value.

### Pitch correction (`tune`)

`{ on, style, level, amount, humanize, vibrato, tone, voices, voicesDb, only?, edits }`

`style` is `classic`, `hard`, `deep`, `duet`, `choir`, `robot` or `high`; an unknown one plays as `classic`. `level` is the one knob, 0 to 1, from untouched to a jump from note to note. The rest is advanced tuning: `amount` and `humanize` run from 0 to 1, `vibrato` is in cents, `tone` in semitones. `voices` are harmonies beside those of the style: `up3`, `up5`, `up8`, `down3`, `down4`, `down8`, `double`. `voicesDb` moves all harmonies, 0 is as the style has them. A track with `only` sings one voice: `lead`, `layer0` and so on for those of the style, or a harmony. `edits` are notes placed by hand, `{ asset, from, to, note }`, in frames and MIDI pitch of the first recording. A `note` of null stays as it was sung. The recording itself is never changed.

### Audio clip

`{ id, type: "audio", asset, startFrame, sourceStartFrame, lengthFrames, gainDb, fadeInFrames, fadeOutFrames, fadeInShape?, fadeOutShape?, group? }`

`startFrame` is the position in the song. `sourceStartFrame` is where playing begins inside the audio file. A fade is `straight` when it has no shape. With `x` as the share of its way from silence, `soft` is `sin(x * pi / 2)`, `slow` is `x * x`, and `smooth` is `x * x * (3 - 2 * x)`.

### Take group

`{ id, startFrame, lengthFrames, gainDb, fadeInFrames, fadeOutFrames, fadeInShape?, fadeOutShape?, takes, parts }`

Several recordings of the same part. A take is `{ id, name, asset, atFrame }`, where `atFrame` is the place in the song of the first sample of its file, and may be negative. A part is `{ startFrame, take }`: from there on, that take is heard until the next part. An empty `take` is silence.

The clips that carry the group's id in `group` are made from it, with a 10 ms crossfade where one take follows another. **A program that does not know take groups can ignore them and still plays the right sound.** A program that changes a group must write its clips again.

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

`{ target, points }`, where a point is `{ frame, value, curve, amount? }`. `curve` says how the line goes on to the next point: `linear`, `hold`, `bend` (`amount` from -1 to 1), `smooth`, `stairs`, `pulse` or `wave` (`amount` is how many). A program that does not know a curve may draw a straight line. `target` is `gainDb`, `pan`, `sends/<track id>`, `effects/<effect id>/<setting>`, `effects/<effect id>/on` (0 or 1), or `tune/<knob>`. Before the first point and after the last one the value stays as it is there. With a line, the resting value of the knob does not count. Between two points the line is straight in the way of the knob: in decibels for the volume, and by ratio for frequencies and times.

### Automation on a clip (`blocks` on a track)

May be left out. A list of `{ id, target, clip, start, length?, points, move?, round?, turn?, off?, link?, name? }`. `clip` is the `id` of a clip or of a take group on the same track. `start` counts in frames from the beginning of that clip, and the `frame` of each point counts from `start`. Both may be negative after the left end of a clip was trimmed. Without `length` the block is as long as its clip, and it is never heard outside of it. With `round`, the points up to that many frames are repeated, beginning `turn` frames inside a round. `off` rests it. Blocks with the same `link` have the same `points`, `move` and `round`.

With `move` the points do not count, and the knob follows `{ wave, beats, depth, from, first, smooth, seed?, steps?, grow? }`: one round of `wave` (`sine`, `triangle`, `square`, `ramp`, `fall`, `pump`, `steps` or `random`) takes `beats`, counted from the beginning of the song, and goes `depth` (0 to 1) of the whole way of the knob, `around`, `below` or `above` the place where the knob stands. `first` is -1 to begin low, 1 to begin high. `smooth` softens jumps. `steps` are eight heights. `grow` is 1 to grow over the block and -1 to die away.

A block is heard over the line of its track. Where a block ends with its clip and the track has no line for that knob, the last value stays until the next clip begins, so that what rings out does not jump. A program that does not know blocks plays the knob where it stands.

### Song part (`parts`)

May be left out. A list of `{ id, name, startFrame, lengthFrames }` in order. Parts never lie on each other, and there may be empty room between them.

### Time effects (`timeFx`)

May be left out. A list of `{ id, track, kind, startFrame, lengthFrames, step, smooth, mix }`. `track` is empty for the whole song. `kind` is `stop`, `start`, `stutter`, `build`, `half`, `reverse`, `gate` or `scratch`, `step` the length of one piece in beats, and `smooth` and `mix` go from 0 to 1. They change what is read of a track between two places, and nothing in the files. On the same track they never lie on each other.

### Mix snapshots (`snapshots`)

May be left out. A list of `{ id, name, at, master, tracks }` with the volume, side, mute, solo, effects and pitch correction of every track at that moment.

### A sound put onto another one (`aligned` on an asset)

`{ asset, from, guide, timing, pitch, loudness }`: the recording it was made from, where in it the new sound begins, the track it follows, and how much of each was taken over.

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
| 0.3.0 | Take groups, lyrics and track roles |
| 0.4.0 | Covers, the tempo of a sound, and how a changed sound was made |
| 0.5.0 | `effectsOff` on a track: all its effects rest, while each keeps its own switch and settings |
| 0.6.0 | `key` of the song, and `tune` on a track: pitch correction |
| 0.7.0 | `style` and `level` in `tune`, in place of `speed`. Older settings go to the nearest style |
| 0.8.0 | `finish` in `master`: mastering. `preset` on a track: where its effects come from and how much of them |
| 0.9.0 | Any effects in any order, six new ones, and one `blend` over all of them in place of `amount` in `preset`. A track with all four old effects switched off becomes a track without effects |
| 0.10.0 | `color` ("#5AA9FF") and `input` ("phone", "earphones", "usb") on a track, and lyrics whose `kind` and `name` are empty. All may be left out |
| 0.11.0 | Tracks of type `group` and `shared`, `out` and `sends` on a track, `key` on an effect, automation of switches, shares and pitch correction, and song `parts`. All may be left out |
| 0.12.0 | A clip may be longer than its sound. It is silent there |
| 0.13.0 | `lengthFrames` on a song part. Older parts go on until the next one, and the last until the song ends. `key` on a track, which may be left out |
| 0.14.0 | `timeFx`, `snapshots`, `safe` on a track (heard while others play alone), `aligned` on an asset, and more kinds of `curve` with an `amount`. All may be left out |
| 0.15.0 | `fadeInShape` and `fadeOutShape` on a clip and a take group. Both may be left out |
| 0.16.0 | Everything here may be left out. `master.automation` is heard. `before` and `off` on a share, `outOff` on a track. `align` on a track: words pinned by hand and places left alone. Snapshots keep ways, lines and a note. `orders`: other orders of the same song. `mods` on a track and on `master`: movements, see `mods.ts`. `chords`: the chords of the song, in beats, and what follows them. `master.finish.suite`: every step of mastering. On an asset: `keys` with its shape, `slices`, `warp` and `part`, which say how a sound was made so it can be opened again |
| 0.17.0 | `blocks` on a track, in a mix snapshot and in an order of the song: automation that lies on a clip. Lines of older songs stay lines |
