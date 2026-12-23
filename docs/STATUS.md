# Status

Last updated: 23 December 2026, version 0.1.0.

**Nothing has been tested on a real device yet.** The first installable app, [test-3](https://github.com/KHAMILLION/million-studio/releases/tag/test-3), was built on 23 December 2026. It has passed its own test on a virtual Android 11 phone. A virtual phone proves that the code runs. It does not prove real microphone, speaker or timing behaviour.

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

## 3. Implemented, and also run on a virtual phone

Two runs in a row passed all 11 checks.

| Feature | Result |
| --- | --- |
| Oboe sound input and output | 8 tracks with 32 effects, no missed audio |
| Sound while the screen is frozen for 2 seconds | No missed audio |
| Recording while playing | No lost audio |
| Saving, reopening, and putting a take back after a crash | Works |
| M4A import, and sound from video | The same music: 99% match or better |
| M4A export | The same music. Read back, it starts 42.7 ms late, see below |
| Building the app on GitHub | Works, with a direct download |
| Licence audit of the real app | 448 npm packages, 108 Android libraries and all 35 binaries and sounds. No problems |

## 4. Incomplete

| Feature | What is missing |
| --- | --- |
| Everything above on a real phone | Not tested |
| M4A export | Adds about 43 ms of silence at the start, which the AAC format normally causes. WAV has none. To be improved in the finishing stage |
| Pressing the buttons by hand | Only the automatic test has run |
| Stopping for a phone call | Never run |
| Performance levels | The numbers are guesses until phones are measured |
| Signing key | Test builds use the public test key. A private key is needed before the beta |
| MIDI and automation | Saved and preserved, but not heard |

## 5. Planned, not started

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
