# Status

Last updated: 23 December 2026, version 0.1.0.

**The engine has not yet run on a real phone.** Until it has, nothing here says it is good enough for music.

What the words mean:

- **Implemented:** the code exists.
- **Tested on a computer:** automatic tests pass, with a simulated phone where one is needed.
- **Tested on a phone:** someone ran it on real hardware and the result is recorded below.

## Proof of concept

| Feature | Implemented | Tested on a computer | Tested on a phone |
| --- | --- | --- | --- |
| Import WAV, MP3, M4A and video sound | Yes | Rate conversion only. Android's decoders need a phone | No |
| Play many tracks in sync | Yes | Yes, 8 tracks | No |
| Record while playing | Yes | Yes, with known delays of 15, 90 and 300 ms | No |
| Place the take on the beat | Yes | Yes, exact to the sample when the delay is known | No |
| Measure this phone's delay | Yes | Yes, with noise and echo | No |
| Save, reopen and play the project | Yes | Format yes, phone storage no | No |
| Export as WAV | Yes | Yes, identical to playback | No |
| EQ, compressor, delay, reverb | Yes | Yes, by measuring the sound | No |
| Volume, pan, mute, solo | Yes. The screen shows only volume | Yes | No |
| Keep the take if a headset is unplugged | Yes | Yes | No |
| Keep the take if the app crashes | Yes | Yes | No |
| Stop for a phone call | Yes | No | No |
| Performance levels | Yes | Limits only | No |
| Oboe input and output | Yes | Compiles. Not run | No |
| The app screen | Yes | Type-checked and bundled. Not run | No |
| Android build on GitHub | Written | Workflow file checked. Not run | No |

## Saved in projects, but not heard yet

The project format already stores these, and opening and saving never loses them. The engine ignores them, and the app says so.

- MIDI notes and instruments
- Automation
- Effects on the whole song

## Planned

In order: the studio timeline with trim, split, move and undo · choosing between takes · countdown and metronome · recording with the screen off · looping · M4A export · time-stretch, pitch correction and noise reduction · MIDI and instruments · iPhone · desktop and web.

Nothing in this list has been started.

## Pass marks for a real phone

Set before testing, so the result cannot be argued afterwards. All audio is 48 kHz.

| Test | Pass mark | In the app's own test |
| --- | --- | --- |
| Play 8 tracks for 10 minutes | No missed audio, at most one system dropout while starting | Yes, long test |
| Record over a beat | No lost audio | Yes, for 6 seconds. Longer by hand |
| Takes line up | Within 10 ms of the beat, and within 5 ms of each other | By ear and with the delay test |
| Effects | 8 tracks with 4 effects each use under 70% of the time available | Yes |
| Frozen screen | No missed audio while the screen is blocked for 2 seconds | Yes |
| Call, unplugged headset, full storage | No crash, and the take is kept | By hand |

## Real phone results

| Date | Phone | Android | Level | Result | Delay |
| --- | --- | --- | --- | --- | --- |
| | | | | None yet | |
