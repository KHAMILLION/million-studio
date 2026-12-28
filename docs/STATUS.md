# Status

Last updated: 28 December 2026, version 0.2.1.

A virtual phone proves that the code runs. It does not prove real microphone, speaker or timing behaviour.

## 1. Tested on a real device

| Date | Phone | Build | What was tested | Result |
| --- | --- | --- | --- | --- |
| 28 December 2026 | Infinix X6728B, the owner's | test-3 (0.1.0) | Installing, opening, importing an M4A file | Works, seen in a screenshot |
| 28 December 2026 | Infinix X6728B, the owner's | test-3 (0.1.0) | Recording | Works, reported by the owner. No measurements yet |

Everything new since 0.2.0 has not been on a real phone yet.

## 2. Implemented, and tested on a computer only

| Feature | Evidence |
| --- | --- |
| Playing 8 tracks in sync, recording on the beat, keeping time after storage stalls | Engine tests |
| Metronome and count-in, made inside the engine | Ticks exact to the sample. Never in an export |
| EQ, compressor, delay, reverb | Measured with test signals |
| Volume, pan, mute, solo | Engine tests |
| WAV export | Identical to playback, sample for sample |
| MP3 export with LAME | Read back with no shift, match above 0.999 |
| AIFF export | Header and samples checked byte by byte |
| Loudness and peak measurement | Matches the reference values of ITU-R BS.1770 |
| MP3 and WAV import | Five real kinds of MP3 match the original sound |
| Takes in groups, picking takes by part, split, trim, copy, move, fades | Editing tests, and 10,000 random edits that always leave a song that can be saved |
| Project format 0.3, with an upgrade from 0.2 and 0.1 | Format tests |
| Export progress across all files and steps, and cancelling | Engine tests, and the computer preview |
| Last session, deleted songs, earlier versions | Storage tests |
| The screens and gestures | A computer preview with a pretend engine: hold and drag, snap, trim, mixer order, undo, and being killed during a recording and while writing |

## 3. Also run on a virtual phone

See the newest release for the result of its own run. The self test covers import, playing, recording, count-in, saving, crash rescue, effects and export to WAV, M4A and MP3. A second test kills the app in the middle of a recording and checks that the session and the take come back.

## 4. Incomplete

| Feature | What is missing |
| --- | --- |
| Everything since 0.2.0 on a real phone | Not tested |
| M4A export | Adds about 43 ms of silence at the start, which the AAC format normally causes. WAV, AIFF and MP3 have none |
| Files picked while Android closes the app | The song comes back, but the file has to be picked again |
| Recording with the screen off or the app in the background | The take is finished and kept, because Android silences the microphone |
| Stopping for a phone call | Never run |
| Performance levels | The numbers are guesses until phones are measured |
| Undo history | Lost when the app closes. The song and its earlier versions are not |
| Signing key | Test builds use the public test key. A private key is needed before the beta |
| MIDI and automation | Saved and preserved, but not heard |

## 5. Planned, not started

**Pitch correction, required for the first release.** Applied to a recorded take by key, scale, amount and speed. The original recording is kept. It is the next piece of work. The Pitch panel says that it is not there yet.

Also planned: FLAC and Opus export · rhymes in the writing guide · looping · time-stretch and noise reduction · hearing yourself while recording · drum pads and instruments · iPhone · desktop and web.

## The first proof

On the owner's own Android phone, by hand:

- [x] Import an instrumental
- [x] Record vocals over it
- [ ] Hear both together, in time
- [ ] Save, close the app, reopen the project and play it
- [ ] Export a WAV and play it in another app

And with the app's own test:

| Test | Pass mark |
| --- | --- |
| Play 8 tracks for 10 minutes | No missed audio, at most one system dropout while starting |
| Record over a beat | No lost audio |
| Takes line up | Within 10 ms of the beat, and within 5 ms of each other |
| 8 tracks with 4 effects each | Under 70% of the time available |
| Screen frozen for 2 seconds | No missed audio, because JavaScript plays no part in the sound |
| M4A in and out, and sound from video | The same music comes back: a match above 95% |
| MP3 out and in | A match above 99%, with no shift |
| Call, unplugged headset, full storage | No crash, and the take is kept. Tested by hand |

These marks were set before testing, so the result cannot be argued afterwards.
