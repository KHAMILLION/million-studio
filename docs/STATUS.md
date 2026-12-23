# Status

Last updated: 23 December 2026, version 0.1.0.

**Nothing has been tested on a real device yet.** The code is at https://github.com/KHAMILLION/million-studio, but no APK has been built. The code has passed automatic tests on a computer, with a simulated phone.

## 1. Tested on a real device

Nothing yet.

| Date | Phone | Android | Level | What was tested | Result |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## 2. Implemented, and tested on a computer only

| Feature | Evidence |
| --- | --- |
| Playing 8 tracks in sync | Engine tests |
| Recording while playing, with the take placed on the beat | Exact to the sample for known delays of 15, 90 and 300 ms, and over ten minutes |
| Measuring a phone's delay | Correct through noise and an echo |
| Keeping time after storage stalls | Engine tests, for playing and recording |
| Keeping a take when a headset is unplugged | Engine test |
| Putting a take back after a crash | Storage test |
| EQ, compressor, delay, reverb | Measured with test signals |
| Volume, pan, mute, solo | Engine tests. The test screen shows only volume |
| WAV export | Identical to playback, sample for sample |
| MP3 import, with our own decoder | Five real kinds of MP3 match the original sound. Broken files are handled |
| WAV import, and changing the sample rate | Engine tests |
| Project format, with MIDI, effects, automation and settings | Format tests |

## 3. Implemented, but incomplete or never run

| Feature | What is missing |
| --- | --- |
| Oboe sound input and output | Compiles. Never run |
| M4A import, and sound from video | Uses Android's decoders. Type-checked. Never run |
| M4A export | Uses Android's encoder. Type-checked. Never run |
| The test screen and buttons | Type-checked and bundled. Never run |
| Stopping for a phone call | Never run |
| Performance levels | The numbers are guesses until phones are measured |
| Building the APK on GitHub | The workflow is written and its syntax checked. Never run |
| Licence audit of Android libraries and the finished APK | The tool is tested on made-up examples. It needs a real build |
| MIDI and automation | Saved and preserved, but not heard |

## 4. Planned, not started

**Pitch correction, required for the first release.** Applied to a recorded take by key, scale, amount and speed. The original recording is kept. It comes straight after proper recording and before the timeline.

Also planned: the studio timeline with trim, split, move and undo · choosing between takes · countdown and metronome · recording with the screen off · looping · time-stretch and noise reduction · MIDI playback and instruments · iPhone · desktop and web.

**None of this starts before the first proof below has passed.**

MP3 export is not planned. The free MP3 encoders we know of use the LGPL, which our licence rules refuse. M4A does the same job. The owner can change that rule.

## The first proof

On the owner's own Android phone, by hand:

- [ ] Import an instrumental
- [ ] Record vocals over it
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
| Call, unplugged headset, full storage | No crash, and the take is kept. Tested by hand |

These marks were set before testing, so the result cannot be argued afterwards.
