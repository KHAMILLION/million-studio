# Project requirements

Set by the project owner on 23 and 28 December 2026. A change that breaks one of these is not accepted, whatever else it improves.

| # | Requirement | How it is kept |
| --- | --- | --- |
| 1 | The Android verification rollout is described as happening during 2027. Nigeria's date is not confirmed. Limited Distribution allows up to 50 authorised devices | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 2 | The 24-hour wait belongs to switching on the advanced flow. ADB installs are not subject to it. A cable without ADB changes nothing | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 3 | Google Play's $25 registration and the Android Developer Console's $25 Full Distribution account are separate things, and nobody needs both | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 4 | No promise that a licence fee can never arise. Exact versions, native code, indirect packages, binaries, fonts, icons and samples are audited, and audited again before every release | `tools/licence_audit.py`, [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) |
| 5 | Real-time audio stays in the C++ engine. JavaScript shows the screen and sends commands | `tools/check_rules.py`, the frozen-screen test |
| 6 | MP3 and M4A are their own pipeline, separate from Oboe, and are tested by content | [ARCHITECTURE.md](ARCHITECTURE.md), engine tests, self test |
| 7 | First import, record, play together, save, reopen and export WAV on the owner's phone. Nothing beyond that starts before it works | [STATUS.md](STATUS.md) |
| 8 | No paid dependency, subscription, cloud service, hardware or commercial licence without the owner's explicit approval | `tools/check_rules.py`, `licences/policy.json`, review |
| 9 | The interface has the same sections in the same places as BandLab, one thing per screen, never everything on one page. Icons, colours, names and artwork are our own | The owner's screenshots, checked screen by screen |
| 10 | Pitch black, no gradients, one brand colour `#66FF00` used the way BandLab uses red. Bright, never washed out. Small controls, so the tracks get the screen | `app/src/ui/theme.ts` |
| 11 | Takes of the same part lie in one group. One is heard, the others are kept and muted | `app/src/edit.ts`, `edit.test.ts` |
| 12 | Press and hold moves a clip: from beat to beat with snap, freely without it. In the mixer it moves a track up or down | `app/src/screens` |
| 13 | A lyrics page with a writing guide | `app/src/guide.ts` |
| 14 | Export in several industry formats, plus stems. No video | Engine tests, self test |
| 15 | If Android closes the app, it opens again where the user stopped, even in the middle of a recording and without saving | `storage.test.ts`, and a test that kills the app on a virtual phone |
| 16 | The owner's logo in green, centred on black with no box, shows each time the app opens, and during an export above a flowing wave that is the progress bar | `app/src/ui/Logo.tsx`, `Working.tsx` |
| 17 | Panels slide down with a finger, and the mixer opens and closes with a swipe | `app/src/ui/slide.tsx` |
| 18 | The bar above the tracks loops a part of the song | Engine test, self test |
| 19 | The user picks the microphone: phone, earphones or USB | Engine test, by hand |
| 20 | A new song is named first, and takes its tempo from the first imported file | `tempo.cpp` and its tests |
| 21 | Settings use names from professional audio software, with radio buttons where one of several is chosen | Review |

| 22 | Finished songs play in their own player: small above the menu, full screen with a tap or a swipe up | `app/src/player.ts`, `screens/Bottom.tsx` |
| 23 | Every version opens with a tap, and can be played, exported and renamed. A cover belongs to the song and all its versions | `storage.test.ts`, the gesture checks |
| 24 | The menu outside the studio is a floating pill | `screens/Bottom.tsx` |
| 25 | A new lyric section is ready to type on at once, and each kind has its own shade of green | `ui/theme.ts`, the gesture checks |
| 26 | The mixer is flat, without outlines, with thin lines | Compared with the owner's screenshot |
| 27 | Clip options hang on their button. What can be turned gets a slider where the record button is | `screens/ClipTool.tsx`, engine tests |
| 28 | Moving through the song flows freely both ways. With snap on, a slow or held move clicks into bars, or finer lines close up. A hard swipe rests anywhere. With snap off, never | `app/src/scroll.ts` and its tests |
| 29 | The studio fills the whole screen. Android's bars come back with a swipe from the edge, and outside the studio | `setFullScreen`, the virtual phone |
| 30 | A song or version repeats at its end. The player never moves on by itself | `player.ts`, the gesture checks |
| 31 | Mixer: an FX switch as big as M and S that slides on and off and opens the effects by a tap, names by double tap, the value above a turned pan knob, track signs that select, a plus under them | `screens/Mixer.tsx`, the gesture checks |
| 32 | A live level meter for the chosen track or the whole song, with a red light for clipping | `ui/Meter.tsx`, engine test |
| 33 | While playing, the song is heard as fast as the finger moves it | `Session::follow`, engine test |
| 34 | Waves stay still while zooming and show the quietest sounds. The small lines and the loop sign stay when zoomed out | `ui/wave.tsx`, `Timeline.tsx`, the preview |
| 35 | Lyrics: a new section keeps the keyboard open, a tap on its label changes it, no guide button, no white Android bar | The virtual phone |
| 36 | A finger scrolls the player wherever it lands. Its page also shows the lyrics and the details of the version | The virtual phone |
| 37 | A new song name does not move the song up in the list | Storage test |
| 38 | Copy turns into paste. An empty place on a track offers paste | The gesture checks |
| 39 | No beginner notes for obvious things, short messages, and a green Autosaved when leaving the studio | The gesture checks |
| 40 | Pitch correction with styles, retune speed, strength, humanize, vibrato, voice tone and harmonies | `native/million-core/src/tune.cpp`, engine tests, the self test on the phone |
| 41 | One key for the whole song in the studio settings. Changing it moves every tuned track to the new key, also while playing | `app/src/tune.ts`, `Engine::setTune`, the gesture checks |
| 42 | Every sung note can be seen and moved by hand, split, left as sung or reset | `screens/Pitch.tsx`, engine tests |
| 43 | In front of pitch correction: the key, one big knob and the styles. Everything else behind a button "Advanced tuning" | `screens/Pitch.tsx`, the gesture checks |
| 44 | No drop-down for the key: all keys in one row, all scales in a row below, in the pitch panel and in the studio settings | `KeyRows` in `screens/Pitch.tsx` |
| 45 | The knob works as in BandLab: low is natural, high is full, heavy autotune | `speedOf` in `app/src/tune.ts`, engine tests |
| 46 | A style stays only if it clearly sounds different from normal tuning | `app/tests/styles.txt`, engine test "every style sounds clearly different" |
| 47 | Without a beat, the first recording gives the song its key, quietly. After everything was deleted, the next recording or beat does it again. When it differs, the singer is asked: keep the key or use the new one | `newKey` and `offerKey` in `app/src/studio.ts`, the gesture checks |
| 48 | With snap on, the song still rests anywhere inside a bar. Only right beside a line it goes onto the line | `app/src/scroll.ts` and its tests |
| 49 | Volume sliders reach 0.1 dB. A slow finger moves them finely, and nothing holds on at 0 dB | `gentle` in `app/src/scroll.ts`, the gesture checks |
| 50 | Move a song over from BandLab | Taken out again on 30 December 2026: not needed |
| 51 | Effects stay simple: a preset and one Blend slider as in BandLab, everything else behind Advanced. Heard while the finger moves | `screens/Effects.tsx`, `Engine::setEffectParams` |
| 52 | A fourth tab, Advanced: everything behind the sound in one place, with one search. Nothing in it is needed for ordinary work | `screens/Advanced.tsx` |
| 53 | Mastering with one knob and a few colours that really differ | `app/src/master.ts`, `app/tests/master.txt`, engine test "every colour and amount" |
| 54 | Singers with a ready beat come first. Drums and instruments come later, under the + button, with sounds of our own | Order of work, 29 December 2026 |
| 55 | Private, for the owner and friends, until it is fully ready | Release plan |
| 56 | Every effect we make is called Milli something and looks like a real unit, with knobs that turn on the picture and a needle that shows what really happens. Our own designs | `art/`, `screens/Effects.tsx`, `ui/Unit.tsx`, `Engine::seen` |
| 57 | Presets have a picture. Tapping one while the song plays is how it is tried | `EffectsPanel`, `Engine::setEffects` |
| 58 | A chain changed by hand is never lost: it is kept in My presets before another one takes its place | `choosePreset` in `app/src/studio.ts` |
| 59 | The usual names on the controls (Threshold, Ratio). What they do is explained only after a tap on the small i | `app/src/effects.ts` |
| 60 | Settings on three short pages, Song, Recording and Engine. Outside the studio the last two are the same pages | `screens/Settings.tsx` |
| 61 | The app does what a finger expects, and says nothing about it: a second tap turns a choice off, menus can be slid along, pages can be swiped, two taps bring a knob back, holding opens the same menu as the dots. The visible button always stays, a gesture means the same everywhere, and nothing hidden can delete anything | `ui/swipe.tsx`, the gesture checks |
| 62 | Not shown before it works: automation, MIDI, routing, other companies' plugins | Release plan |

Also standing: the first release works offline and has no accounts; the project format is documented and names no engine; effects are real sound processing; affordable phones come first; builds are repeatable.

Pitch correction on vocals is part of the first release. It must be real sound processing, tested by measuring the pitch before and after.

A working recorder matters more than a large codebase or an impressive screen.
