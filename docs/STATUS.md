# Status

Last updated: 2 January 2027, version 0.19.0.

A virtual phone proves that the code runs. It does not prove real microphone, speaker or timing behaviour.

## 1. Tested on a real device

| Date | Phone | Build | What was tested | Result |
| --- | --- | --- | --- | --- |
| 28 December 2026 | Infinix X6728B, the owner's | test-3 (0.1.0) | Installing, opening, importing an M4A file | Works, seen in a screenshot |
| 28 December 2026 | Infinix X6728B, the owner's | test-3 (0.1.0) | Recording | Works, reported by the owner. No measurements yet |
| 28 December 2026 | Infinix X6728B, Android 15, 3.7 GB | test-6 (0.2.1) | The app's own engine test, 15 seconds a step, wired earphones | **All 13 checks passed.** See below |
| 31 December 2026 | Infinix X6728B, the owner's | test-37 (0.13.0) 
| Measured on the Infinix X6728B, level Balanced | Result |
| --- | --- |
| 8 tracks | No missed audio, 1 system dropout, 6% load |
| 8 tracks with 32 effects | No missed audio, 1 system dropout, 56% load. The limit is 70% |
| Screen frozen for 2 seconds | No missed audio, 1 system dropout |
| Recording while playing | 24-bit, nothing lost, system delay estimate 94.2 ms |
| Export | WAV, M4A and MP3 read back as the same music |

The 1 dropout is within the pass mark, which allows one while starting. The ten-minute test has not been run. The owner uses test-9 (0.4.0) on this phone and reported what to change by hand, which is what 0.5.0 answers. The engine test has not been run on it again.

## 2. Implemented, and tested on a computer only

| Feature | Evidence |
| --- | --- |
| Playing many tracks in sync (12, 24 or 32, by performance level), recording on the beat, keeping time after storage stalls | Engine tests |
| Looping a part of the song | No gap, no drift between tracks over many rounds |
| The whole song repeating at its end | The same loop, over the whole song |
| Takes in rounds: with the loop on, the marked part comes round while recording, and every round is a take | Engine test, editing tests, preview. A round cut short is kept but not the one heard |
| Finding the tempo of an import | 35 of 37 made beats exact, 2 at half or double. Right on test music, and none claimed for speech |
| Choosing the microphone | Engine test for the request. Needs a real phone to prove |
| Seven delays that wait for the voice, and let one word in | Engine tests: every repeat comes when it should and on its side, at least 20 dB quieter while somebody sings, back within 3 dB behind the word, never runs away, and no click when it is turned. Nobody has listened to them yet |
| 251 ready settings and 62 presets | Engine tests listen to each one: none is silent, broken or far too loud. How they sound to a person is not judged |
| Ready moves, time effects, fades, masters and songs to start from | App tests: each one makes a song that can be saved, opened and played. Last words are found by loudness, so very noisy recordings may fool it |
| Transpose and time-stretch of a clip | Pitch exact, beats stay in place within 15 ms, a voice keeps its character. A song of three minutes takes a computer a few seconds; a phone will need longer |
| Denoise | Hiss 8 to 21 dB quieter depending on the setting, the voice unchanged within 0.6 dB, no shift in time |
| Reverse and Normalize | Exact to the sample |
| Changing a clip again and again, also with takes, cuts and trims | 480 random steps never lose the place in the recording. It is always made from the first recording |
| Gliding through the song and where it rests | Tests for every rule: equally light both ways, a hard swipe rests anywhere, a careful move clicks into a line |
| Hearing the song under a finger | Engine test: forwards the pitch stays exact at half, normal, three and eight times the speed. At normal speed 99% of it is the song itself without a jump, at three times it is made of whole pieces. Backwards it is the song in reverse at its own pitch, heard 16 ms after the finger turns, and forwards again after 20 ms |
| The level of every track, for the signs that light up | Engine test |
| Export in 16, 24 or 32 bit, 44.1 or 48 kHz, mono, a part of the song, normalised | Engine test, self test |
| Songs in one file and back again | Self test on the virtual phone, storage in the preview |
| Track colours, types and microphones, clips on a track of their own, duplicating, versions by hand | Editing tests, preview |
| Level meter of one track or the whole song, with a red light for clipping | Matches the reference tone of EBU Tech 3341 |
| Copying a clip and pasting it on any track, the switch for all effects of a track | Editing tests |
| The song player, covers, versions that open, export and take a name | Storage tests, and the computer preview |
| Cover inside an MP3 | Byte for byte, and the music still starts on time |
| Finding the notes of a voice | Made voices from low to high, with slides and vibrato: within 2 cents in the middle, no wrong octaves. Checked against Praat, a tool of voice research, on real voices: four short recordings of singers and three of speech |
| Pitch correction, live in the engine | Flat singing lands within 4 cents of the key, in seven keys and tunings. With nothing to change, the recording comes out the same to the sample. On the real voices, tuned as hard as it goes, nothing of the high sounds is lost (within 0.1 dB, where 0.6.0 lost 0.5 to 1 dB) and no word begins or ends with a jump. **How it sounds is judged by ear on the owner's phone, not by these numbers** |
| Voice styles | Each is 6 dB or more away from plain tuning across the sound, at about the same volume. Duet and Choir are also wide |
| A new key or knob while playing | Heard within 0.1 seconds in the engine, without a gap, also in a loop. The new sound is exactly what an export gives |
| Harmonies in key, voice tone, vibrato, notes placed by hand | Measured on the exported sound |
| Finding the key of a song | 24 made songs with chords, melody and drums: 18 right, and 6 as the relative key, which has the same notes. **Not tried on real music yet** |
| Finding the key from a voice alone | 24 made melodies out of tune by up to 30 cents: the found key holds every note of all 24. 24 made pieces of speech: none was taken for singing. **Not tried on real songs yet** |
| Metronome and count-in, made inside the engine | Ticks exact to the sample. Never in an export |
| EQ, compressor, delay, reverb | Measured with test signals |
| Turning an effect while the song plays, on a track or the whole song | Heard within a tenth of a second, no click |
| Six new effects: de-esser, gate, heat, dirt, motion, wide | Measured: the de-esser takes 7 dB off an S and leaves a vowel alone. Heat and Dirt add no false tones above -43 dB. **How they sound is not judged yet** |
| Nine more effects (0.15): Voice, Stack, Muffle, Smash, Lo-fi, Shimmer, Backwards, Chop, Rattle | Engine tests. Voice lands within 2 cents of the note asked for from an octave down to an octave up, the throat moves without the pitch, Robot holds one note. Muffle takes more than 60 dB away on its side. Shimmer brings the octave up and never runs away. **How they sound is not judged yet, and nobody listened to them here** |
| Our own sounds, 16 of them, made by calculation (0.15) | Engine tests: level, no lean, clean ends, in the tempo and on the note. Seen as spectrograms. **Not listened to** |
| Play on Keys (0.15): one sound on other notes, chords and patterns | Engine test: every note where it belongs and exact, self test, preview |
| Rejoin, ends that cross over, snapping that gets finer the closer you look (0.15) | Editing tests, preview |
| A song file of our own backup opened out of Google Drive (0.15) | Preview, virtual phone. Not tried with a real Google Drive |
| The song drawn by one native view (0.16): zooming, moving and playing | Preview: not one thing in the app is drawn again while two fingers zoom. The drawing code is run on a computer as well. On the virtual phone: twelve hard zooms while eight tracks play, which a release must pass. **Zooming on the owner's phone is the real proof** |
| Song parts that are split, copied, pasted, doubled and merged (0.16) | Editing tests, preview |
| Clips moved in Time FX and Vocal Align (0.16) | Preview |
| Eight new effects and deeper main ones (0.18): Room, Plate, Hall, Spring, Bits, Rotary, Ring, Punch and Bands, an EQ with more bands, true peak in every limiter | Engine tests with test signals. **Not listened to** |
| Turning the phone: every screen laid out for both ways | Preview at 800 x 360, and an Android 15 virtual phone |
| Glass: bars, menus, sheets and messages blur what is behind them | Own code for Android 12 and newer, seen on an Android 15 virtual phone. Older phones get dark panes. **How fast it is on the owner's phone is not measured**, and it can be switched off in Settings, Audio Engine |
| A finger that rests on the playing song makes it silent until it lets go | Preview, editing tests |
| Drawing lines with a finger, moving, copying and shaping a piece of a line, lines for the whole song (0.18) | Editing tests, engine tests, preview |
| Ways dragged on the map, sends before the volume, pinned words in Vocal Align, two mixes compared equally loud, several orders of a song, empty bars (0.18) | Editing tests, engine tests, preview |
| Slicer (0.18) | Engine test: every hit of a made loop found within 2.3 ms, pieces come out as they were to the sample. **Not tried on real music** |
| Time Warp (0.18) | Engine test: marks land within 14 ms for Voice, 18 ms for Song, 4 ms for Beats and Tape, and only Tape changes the note |
| Modulators (0.18) | Tests: in time, always the same, one small line for the engine however fast they go. Playing and export use the same line |
| Chord Track (0.18) | Engine test with one made beat: all eight chords right, with their sevenths. The tuner and harmonies follow. **Real beats will be harder, and the chords can be changed by hand** |
| Mastering Suite (0.18) | Tests for order, switches and suggestions. The loudness after the steps is measured and not guessed. The wishes for each kind of music are our own estimates, not measured from released songs |
| Milli Synth, Bass, Keys, Sampler and Drums (0.18) | Engine tests: every wave and model plays the right note, 20 notes at once stay clean, 41 drums are all different, pads choke each other. **Nobody has listened to them** |
| Playing live, the arpeggio, a beat that goes round (0.18) | Engine tests: in time to the sample, also beside the song. The delay between finger and sound on a real phone is not measured |
| Writing down what is played (0.18) | Engine test and preview. 46 ms are taken off for the way from finger to speaker, which is a guess |
| Keys over USB (0.18) | Written and compiled. **Never tried with a real keyboard** |
| Sound library with own sounds (0.18) | Preview |
| Play and Record after a finger rested on the song, and while an instrument is open (0.19) | The fault was reported from the owner's phone and shown in the real engine on a computer. Engine test, a walk with 26 holds and a sound engine that answers late, and a step of the self test. **Not confirmed on the owner's phone yet** |
| Automation that lies on its clip: moving, trimming, cutting, copying, merging, other orders of the song, mix snapshots (0.19) | 320 random changes of clips: every word keeps the automation it had. Preview by finger, self test |
| 30 ready movements that follow the tempo (0.19) | Tests: each one stays inside its knob and fits any clip. The self test changes between all of them while a song plays. How they sound is not judged |
| The mixer as glass over the song, bars of glass over song and pages (0.19) | Preview, pictures of a virtual Android 15. **How smooth it runs needs the owner's phone.** While the mixer covers the song, the song under it is not drawn |
| Exchanging a whole chain of effects while the song plays | No gap and no click, in the engine tests |
| What the needle, bars and lamps on a unit show | Compared with the real change of the sound in the engine tests |
| Blend, chains of one's own, moving and removing effects | Editing tests, and the computer preview |
| Automation of volume, left and right, shares, every effect setting and switch | Engine tests: the line is followed to a tenth of a decibel, steps do not click, playing is the same as the export, also in a loop. Changed while playing without a gap |
| Many quick changes of a line | Engine test: the last one is always heard. Until 0.11.0 it could wait until the next touch |
| Automation of the autotune knobs | Engine test: the same voice is free before a point and on the note after it. An even line sounds the same to the sample as a still knob |
| Error messages say our own words, without names of functions | Tests. Until test build 36 the technical text of Android stood in front of them |
| Groups and shared effects | Engine tests: volumes add up exactly, solo is heard all the way, another way while playing does not click. A shared reverb, echo or chorus gives exactly what it would add on the track itself |
| A compressor or gate that listens to another track | Engine test: the bass goes down with the kick, whichever track comes first |
| Finding the lines of a voice by its pauses, singing one again | Editing tests, preview, self test |
| Song parts with a beginning and an end: moved, made longer, cut by another | Editing tests, preview |
| A key for each track, or for all | Tuning tests, preview |
| Waves that stay at every zoom and place, also in clips of many pieces | Preview, at four zooms and four places |
| Sounds and `.million` files shared into the app, one or several at once | Tests for the names and kinds, preview, and a shared sound on the virtual phone. Not tried from WhatsApp or a file app on a real phone |
| Greetings: 1,029 lines, none twice until all that fit were seen, with days of the year | Greeting tests |
| Photo of the artist | Preview. Picking a real photo needs a real phone to prove |
| Cover drawn for a song without a picture, on the lock screen | Written, looked at on the virtual phone |
| Clips that cut what is under them, clips longer than their sound, merging, choosing several with a frame | Editing tests, engine test for the silent end, preview |
| Save, Discard and Undo of a discard | Preview, storage tests. A crash loses nothing either way |
| Autotune styles that fade to nothing | Engine test: at Untouched no difference to the recorded voice is measured in any style, at a tenth of the knob it differs by 1.7 to 2.9 dB, and it grows from there |
| Lyrics that move by themselves | Tests for the counting. How right it feels is not judged yet |
| Vocal Align | Engine tests with made voices: words that were 68 ms off are 3 ms off (the worst 13), pitch goes from 35 cents to 0, loudness from 3 dB to under 0.1. A harmony keeps its own notes. Notes sung in one breath on one vowel go from 100 ms off to 5. On real voices that were bent by hand, 26 to 90 ms became 4 to 12. **Not tried on two real takes of a singer yet** |
| Time FX | Engine tests for all eight kinds: no clicks, playing is the same as the export, a change is heard after 90 ms without a gap |
| Four sounds of the metronome | Engine test. They are made by calculation, so there are no samples in the app |
| Loudness of every second, solo safe | Engine tests |
| Curves between points of a line | Tests: never outside the limits of the knob, and the engine follows them in small pieces |
| Mix snapshots, moving, repeating and taking out whole parts of the song | Editing tests, preview |
| Sharing a preset in a file | Preview |
| The picture of the Google account | Tested against a stand-in for Google. It never takes a picture from another address |
| Songs in Google Drive: what goes where | Tests with a pretend Drive and two pretend phones: installing again, changes on both, a lost connection, erasing. **Not looked at with the real Google Drive yet** |
| Sending and bringing files | Tested against a stand-in that cuts the line, is busy, refuses keys and damages files |
| Limiter and mastering | Peaks never pass -1 dB. Every colour lands within 1.2 dB of its loudness up to streaming level; louder settings give 1 to 2 dB less than asked, on one made song. The four colours differ by more than 1.2 dB somewhere in the sound. Rests while a take is recorded. Adds 1.3 ms to the whole song when it is on |
| Tuner | Made voices within 5 cents, nothing for noise. Needs a real phone to prove |
| Volume, pan, mute, solo | Engine tests |
| WAV export | Identical to playback, sample for sample |
| MP3 export with LAME | Read back with no shift, match above 0.999 |
| AIFF export | Header and samples checked byte by byte |
| Loudness and peak measurement | Matches the reference values of ITU-R BS.1770 |
| MP3 and WAV import | Five real kinds of MP3 match the original sound |
| Takes in groups, picking takes by part, split, trim, copy, move, fades | Editing tests, and 10,000 random edits that always leave a song that can be saved |
| Project format 0.17, with an upgrade from 0.16, 0.15, 0.14, 0.13, 0.12, 0.11, 0.10, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2 and 0.1 | Format tests |
| Export progress across all files and steps, and cancelling | Engine tests, and the computer preview |
| Last session, deleted songs, earlier versions | Storage tests |
| The screens and gestures | A computer preview with a pretend engine: hold and drag, snap, trim, mixer order, undo, and being killed during a recording and while writing |

## 3. Also run on a virtual phone

See the newest release for the result of its own run. A release is only made when the self test passes. The virtual phone also swipes through the player from five places, and checks that the keyboard stays open for a new lyric section. The self test covers import, playing, recording, count-in, saving, crash rescue, clip changes, covers, effects and export to WAV, M4A and MP3. A second test kills the app in the middle of a recording and checks that the session and the take come back.

## 4. Incomplete

| Feature | What is missing |
| --- | --- |
| Everything new in 0.5.0 to 0.19.0 on a real phone | Not measured |
| Signing in with Google | Written the way Android offers it, without any library of Google. It needs a phone with a Google account, so it has never run. The owner's phone will be the first |
| Songs in Google Drive while the app is closed | Not there. It goes on when the app is opened again, from where it stopped |
| Clip changes, covers and tempo finding from 0.3.0 and 0.4.0 on a real phone | Not measured. The engine test covers them |
| The song player outside the app | Written and tried on the virtual phone only. Some phones stop apps in the background to save power, which only a real phone can show |
| Cover in M4A files | Not there. MP3 has it |
| Limiter on a single track | Makes that track 1.3 milliseconds late, which cannot be heard |
| M4A export | Adds about 43 ms of silence at the start, which the AAC format normally causes. WAV, AIFF and MP3 have none |
| Files picked while Android closes the app | The song comes back, but the file has to be picked again |
| Recording with the screen off or the app in the background | The take is finished and kept, because Android silences the microphone |
| Stopping for a phone call | Never run |
| Performance levels | The numbers are guesses until phones are measured |
| Undo history | Lost when the app closes. The song and its earlier versions are not |
| Signing key | Test builds use the public test key. A private key is needed before the beta |
| Vocal Align with words more than 0.6 seconds apart | They stay where they are. Move the clip closer first |
| MIDI files | Cannot be opened or written yet. Notes made in the app are kept with their clip |
| MIDI keyboards over Bluetooth | Not there, only USB |
| Playing an instrument through its track's effects while the song plays | The effects of another track are taken over with the next start |
| Phrases from Play on Keys and sliced clips when the tempo changes | They stay as they are until they are opened and changed. Beats, notes and warped clips follow by themselves |

## 5. Planned, not started

No screen in the app is only a picture any more. These are only named: freezing a track, tempo and time signature changes inside a song, searching for anything in the app, lyrics that follow the song in the player, sending a song to a friend inside the app, sound packs and friends.

Also planned: FLAC and Opus export · MIDI files · iPhone · desktop and web.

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
