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
| 12 | A chosen clip moves as soon as it is dragged, in time and between tracks; any other is lifted by holding it. From beat to beat with snap, freely without it. In the mixer it moves a track up or down | `app/src/screens` |
| 13 | A lyrics page with a writing guide | `app/src/guide.ts` |
| 14 | Export in several industry formats, plus stems. No video | Engine tests, self test |
| 15 | If Android closes the app, it opens again where the user stopped, even in the middle of a recording and without saving | `storage.test.ts`, and a test that kills the app on a virtual phone |
| 16 | The owner's logo in green, centred on black with no box, shows each time the app opens, and during an export above a flowing wave that is the progress bar | `app/src/ui/Logo.tsx`, `Working.tsx` |
| 17 | Panels slide down with a finger, and the mixer opens and closes with a swipe | `app/src/ui/slide.tsx` |
| 18 | The bar above the tracks loops a part of the song. Without it the whole song repeats | Engine test, self test |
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
| 33 | While playing, the song is heard under the finger. Forwards at its real pitch, backwards like tape | `Session::follow`, engine test |
| 34 | Waves stay still while zooming and show the quietest sounds. The small lines and the loop sign stay when zoomed out | `ui/wave.tsx`, `Timeline.tsx`, the preview |
| 35 | Lyrics: a new section keeps the keyboard open, a tap on its label changes it, no guide button, no white Android bar | The virtual phone |
| 36 | A finger scrolls the player wherever it lands. Its page also shows the lyrics and the details of the version | The virtual phone |
| 37 | A new song name does not move the song up in the list | Storage test |
| 38 | Copy (C) turns into paste (P). An empty place on a track offers paste. Duplicate stands beside them | The gesture checks |
| 39 | No beginner notes for obvious things, short messages, and a green note when leaving the studio (from 0.12.0: Changes saved, or No changes saved) | The gesture checks |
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
| 52 | A fourth tab, Advanced: only tools for professionals. Nothing that is already somewhere else in the studio | `screens/Advanced.tsx` |
| 53 | Mastering with one knob and a few colours that really differ | `app/src/master.ts`, `app/tests/master.txt`, engine test "every colour and amount" |
| 54 | Singers with a ready beat come first. Drums and instruments come later, under the + button, with sounds of our own | Order of work, 29 December 2026 |
| 55 | Private, for the owner and friends, until it is fully ready | Release plan |
| 56 | Every effect we make is called Milli something and looks like a real unit, with knobs that turn on the picture and a needle that shows what really happens. Our own designs | `art/`, `screens/Effects.tsx`, `ui/Unit.tsx`, `Engine::seen` |
| 57 | Presets have a picture. Tapping one while the song plays is how it is tried | `EffectsPanel`, `Engine::setEffects` |
| 58 | A chain changed by hand is never lost: it is kept in My presets before another one takes its place | `choosePreset` in `app/src/studio.ts` |
| 59 | The usual names on the controls (Threshold, Ratio). What they do is explained only after a tap on the small i | `app/src/effects.ts` |
| 60 | Settings on three short pages, Song, Recording and Audio Engine. Outside the studio the last two are the same pages | `screens/Settings.tsx` |
| 61 | The app does what a finger expects, and says nothing about it: a second tap turns a choice off, menus can be slid along, pages can be swiped, two taps bring a knob back, holding opens the same menu as the dots. The visible button always stays, a gesture means the same everywhere, and nothing hidden can delete anything | `ui/swipe.tsx`, the gesture checks |
| 62 | Changed on 30 December 2026: everything planned has its screen and its place already, marked "Later", so the owner can see what is not built yet | `app/src/later.ts`, `screens/Later.tsx` |
| 63 | Back always returns to the exact screen before, with its search and place | `app/src/trail.ts` and its tests |
| 64 | The app opens on Home. Create stays in the middle of the menu | `App.tsx`, `screens/Home.tsx` |
| 65 | + always adds another track and leaves the user where they were | `NewTrack`, the gesture checks |
| 66 | The sign of a track lights up with its own sound, in its colour. Muted, it stays dark | `ui/TrackIcon.tsx`, engine test |
| 67 | Every effect, preset and panel is there for every kind of track | `screens/Effects.tsx` |
| 68 | The button left of Record goes back to where the user last was, at once. Two taps go to the beginning. A green mark shows the place | `toMark`, the gesture checks |
| 69 | The line in the middle steps back while nothing needs it | `Playhead` in `Timeline.tsx` |
| 70 | From Effects, Pitch and Voice the mixer button opens one strip on the left, elsewhere flat above the buttons. Its arrow opens the whole mixer | `TrackStrip` in `Mixer.tsx`, the gesture checks |
| 71 | Every screen shows one main thing, the rest is behind a tap. When it gets crowded, something moves, nothing is squeezed | Review |
| 72 | Nothing in the app is built or changed before the owner writes "go" | Way of working |
| 73 | Automation for volume, left and right, every effect setting and the autotune knobs. The line opens under its track, begins where the song begins, and is drawn in the same way as it is heard. A tap adds a point, a finger moves it, two taps remove it | `app/src/lanes.ts`, `screens/Lines.tsx`, engine tests, `tests/lanes.test.ts` |
| 74 | Moves of any knob can be written while the song plays | `studio.ts` (`write`), the gesture checks |
| 75 | Groups, shared effects, and a compressor or gate that listens to another track | `app/src/routes.ts`, `screens/Routing.tsx`, engine tests |
| 76 | One line can be sung again without touching the rest | `addFix` in `edit.ts`, self test |
| 77 | The parts of a song stand on the ruler | `app/src/sections.ts`, `screens/SongParts.tsx` |
| 78 | Songs in the user's own Google Drive, in a folder that can be seen. On Wi-Fi only, unless the user allows mobile data. Never overwrites a change it has not seen | `app/src/cloud.ts`, `DriveHttp.java`, `tests/cloud.test.ts`, `tools/drive_test.py` |
| 79 | The timeline goes on beyond the last clip, also in an empty song | `FAR` in `studio.ts`, the gesture checks |
| 80 | Clips never lie on each other. What is put down cuts what is under it, and dragging the edge brings the sound back | `cutUnder` in `edit.ts` and its tests |
| 81 | Paste begins exactly at the line. Duplicate stands right behind the clip | Editing tests |
| 82 | Holding an empty place and pulling chooses several clips, to move, copy, merge or delete together | `Timeline.tsx`, the gesture checks |
| 83 | A clip may go on in silence. On export the silent end is left or cut | `cutRemainder`, `exportform.ts` |
| 84 | Nothing is saved without asking: Save, Discard or Back to studio. Discard can be undone | `leaving` in `studio.ts`, the gesture checks |
| 85 | Leaving a changed preset asks too | `leavingRack`, the gesture checks |
| 86 | Undo and redo say what they took back | `Step` in `studio.ts` |
| 87 | The song player goes on outside the app, with a card in the notifications and on the lock screen | `PlayerService.kt`, the virtual phone |
| 88 | Stopping sets the spot for the button beside Record. Two taps go to the beginning, and there it does nothing | `toMark` |
| 89 | At Untouched every autotune style is the voice as recorded, and grows from there | `styleShare` in `tune.ts`, engine test |
| 90 | Lyrics can move by themselves, as fast as the syllables of the line and the tempo ask for | `beatsOf` in `guide.ts` and its tests |
| 91 | A song can leave the app as one `.million` file, and is called that in Google Drive | `storage.ts`, `cloud.ts` |
| 92 | The first start asks for the artist name, what they do and their age group. It stays on the phone | `screens/Welcome.tsx` |
| 93 | Tapping the clock changes what it counts: time, bars, milliseconds or film frames | `ui/time.ts` |
| 94 | Things come in from the top with a short fade | `ui/come.tsx` |
| 95 | A key change counts for one track. Settings, Song changes it for all | `keyOf`, `setKey` in `tune.ts` and their tests |
| 96 | Everything that belongs to a track has the colour of the track | The gesture checks |
| 97 | There is no automatic microphone: Phone or Earphone, and USB only while one is plugged in | `screens/Panels.tsx` |
| 98 | Song parts are moved and made longer like clips, begin beside the last one, and have nothing to do with the loop | `sections.ts`, `tests/edit.test.ts` |
| 99 | Bar lines get finer close up, with a shade every four bars. Things click into the lines that can be seen | `gridLine` in `edit.ts` |
| 100 | The app stands in the share menu of the phone for any sound or video, asks for the name and opens the song | `Incoming.kt`, `received.ts`, the virtual phone |
| 101 | Every song can be shared as a `.million` file, also from the export page, with a line that says what it is. Sending to a friend inside the app is marked Later | `screens/Project.tsx` |
| 102 | The first start takes several occupations, and a photo that can be skipped. The photo can be changed or removed in Account | `screens/Welcome.tsx`, `ui/Avatar.tsx` |
| 103 | A new greeting every time, from more than 1,000 lines written for this app, with the days of the year. For any gender, not childish | `lines.ts`, `greeting.ts` and its tests |
| 104 | Back, and every tab, opens where it was left, without a jump | `ui/keep.tsx`, the gesture checks |
| 105 | A press on the empty side of a track only chooses it. Only FX opens the effects | The gesture checks |
| 106 | Paste, and a mark, never move the screen | The gesture checks |
| 107 | Scrolling back while the song plays is heard in reverse at once, at its own pitch, without a turntable sound | `session.cpp`, the engine test "finger" |
| 108 | Doubles and harmonies are put onto the lead: Timing, Pitch, Loudness | `align.cpp`, `screens/Align.tsx` |
| 109 | Time FX: tape stop, tape start, stutter, build, half speed, backwards, gate, scratch, with Length, Smooth and Mix | `timefx.cpp`, `screens/TimeFx.tsx` |
| 110 | The Account page shows the picture of the Google account. Without one, the first letter | `drive.ts`, `screens/Account.tsx` |
| 111 | A tap on an automation point opens a small menu: curve, value, copy, paste, delete. It never gets in the way of anything else | `DotTools` in `screens/Lines.tsx`, `curves.ts` |
| 112 | A line of automation always stands under its track. There is no option for it | `studio.ts`, `screens/Timeline.tsx` |
| 113 | Holding the metronome button offers four sounds: beep, tick, hi-hat, cowbell. The same choice is in Settings, Recording | `screens/Studio.tsx`, `screens/Settings.tsx` |
| 114 | Mix snapshots, the arranger, input level, level history, sharing a preset and solo safe work | `screens/Mixes.tsx`, `Arranger.tsx`, `Levels.tsx`, `Effects.tsx`, `TrackMenu.tsx` |
| 115 | Effects for voices that should not sound like the room: Voice, Stack, Muffle, Smash, Lo-fi, Shimmer, Backwards, Chop, Rattle, each with its own picture, named settings and ten new presets | `effects_more.h`, `effects.ts`, `art/units.py`, `art/places.py` |
| 116 | Milli Sounds: 16 sounds worked out by the engine in the tempo and on the note of the song | `sounds.cpp`, `sounds.ts`, `screens/Sounds.tsx` |
| 117 | Play on Keys: any clip or sound becomes an instrument, with a chord for every bar and a pattern | `sounds.cpp`, `keys.ts`, `screens/Keys.tsx` |
| 118 | Snapping and the lines of the grid follow how close one looks: whole bars from far, sixteenths near, almost free when very close | `gridLevels`, `snapStep` in `edit.ts`, `screens/Timeline.tsx` |
| 119 | The strip of the loop has numbers and no lines | `screens/Timeline.tsx` |
| 120 | Nothing disappears while two fingers zoom | `useSongMotion` in `ui/song.tsx` |
| 121 | The song and its picture go on behind every panel, tab and page | `studio.ts`, `screens/Timeline.tsx` |
| 122 | Rejoin: pieces of one recording become the whole recording again | `rejoin` in `edit.ts` |
| 123 | Takes are deleted with one button, and cut in 1, 2, 4, 8 or 16 | `screens/Panels.tsx` |
| 124 | The voice panel zooms and has every tool of a clip | `BigLane`, `LaneTools` in `screens/Timeline.tsx` |
| 125 | A tap on a number types it, everywhere | `ui/Num.tsx` |
| 126 | The chosen tab of the studio is our green | `screens/Studio.tsx` |
| 127 | A new song part begins exactly at the line and is one bar long, and its menu opens at once | `sections.ts`, `screens/SongParts.tsx` |
| 128 | An end that is pulled over the other end goes on there: clips, song parts, the loop, time effects | `crossed` in `edit.ts` |
| 129 | A song of ours opens from Google Drive, also one whose sounds lie beside it | `Backup.kt`, `screens/Project.tsx` |
| 130 | The mixer is made of glass, with the colour of every track | `ui/glass.tsx`, `screens/Mixer.tsx` |
| 131 | Zooming never stalls the app: place and zoom are drawn by one native view, and nothing else is drawn again until the fingers let go | `SongCanvas.kt`, `SongPainter.java`, `SongClock.java`, `ui/song.tsx` |
| 132 | Every clip has a bar with the name of its track | `SongPainter.java`, `screens/Timeline.tsx` |
| 133 | The line is our green and leaves light behind while the song runs | `SongPainter.java` |
| 134 | A song part is chosen with a tap, and its menu opens when it is held | `screens/SongParts.tsx`, `sections.ts` |
| 135 | A clip can be moved on every page that shows one, and moves in the song with it | `TrackLane` in `screens/Timeline.tsx` |
| 136 | A menu opens beside the button that was tapped | `Pop` in `ui/parts.tsx` |
| 137 | A small question mark says what an advanced tool does, when to use it, and how | `help.ts`, `ui/HelpMark.tsx` |
| 138 | Time FX on two rows. A tile always adds a new one at the line. Holding one opens its menu: change, put it at, split, copy, paste, duplicate, choose several, delete | `screens/TimeFx.tsx`, `timefx.ts` |
| 139 | Put an effect at the beginning, the end of the vocal, the end of every line, every 4 or 8 bars, or before every chorus | `placeTime` in `timefx.ts` |
| 140 | Forty ready time effects, and length, piece and strength to change | `READY_TIMES` in `timefx.ts` |
| 141 | Delay and Reverb are groups of their own, with six more delays: Ping Pong, Tape, Slap, Twin, Taps (its rhythm is drawn by hand) and Drift | `effects_delay.h`, `effects.ts`, `ui/Unit.tsx`, `art/units.py` |
| 142 | Every delay can wait until a word is over, and has a knob for what goes in, so one word can be sent | `Waits` in `effects_delay.h`, `GUARDS` in `effects.ts` |
| 143 | One Presets button, the same in every tool: groups, search, favourites, heard before it is kept, one's own | `ui/Ready.tsx` |
| 144 | Ready moves for automation: echo on the last words, reverb, filter, volume, left and right, tuning | `MOVES` in `ready.ts` |
| 145 | 251 ready settings for 26 effects, grouped by lead, rap, backing, ad-lib, beat and 808 | `readyfx.ts` |
| 146 | 62 presets for a voice, each with a picture of its own | `effects.ts`, `art/places.py`, `art/things.py` |
| 147 | Ready settings for Mastering, fades, Vocal Align and Play on Keys, quick steps for the gain, and four shapes of a fade | `ready.ts`, `screens/ClipTool.tsx`, `session.cpp` |
| 148 | New songs with tracks, effects, parts and tempo ready: rap, Afrobeats, amapiano, R&B, gospel, podcast | `templates.ts`, `Create` in `screens/Home.tsx` |
| 149 | The app turns with the phone, every screen laid out for both ways | `ui/screen.ts`, `app.json` |
| 150 | Real glass on everything that floats, softer movement, black background as before | `Glass.kt`, `ui/frost.tsx`, `ui/come.tsx` |
| 151 | A finger that rests on the playing song stops the sound until it lets go, and the green line begins under the song parts | `Timeline.tsx`, `ui/song.tsx` |
| 152 | New effects and deeper main ones, true peak, recording tools (items 39 to 50) | `effects_rooms.h`, `effects_shape.h`, `Levels.tsx` |
| 153 | Automation with pens, pieces, shapes and the whole song (51 to 55) | `lanes.ts`, `screens/Lines.tsx` |
| 154 | Routing by dragging, ready set-ups, shares before the volume (56 to 60) | `routes.ts`, `screens/Routing.tsx` |
| 155 | Vocal Align with pins, places left alone and one clip (61 to 64) | `align.cpp`, `align.ts` |
| 156 | Play on Keys by mood, more chords, shape of the sound (65 to 69) | `keys.ts`, `screens/Keys.tsx` |
| 157 | Mix Snapshots compared equally loud, Arranger with orders and structures (70 to 79) | `snapshots.ts`, `arrange.ts` |
| 158 | Slicer (80 to 85) | `slices.cpp`, `slicer.ts`, `screens/Slicer.tsx` |
| 159 | Time Warp (86 to 90) | `slices.cpp`, `warp.ts`, `screens/Warp.tsx` |
| 160 | Modulators (91 to 94) | `mods.ts`, `screens/Mods.tsx` |
| 161 | Chord Track (95 to 98) | `slices.cpp`, `chords.ts`, `screens/Chords.tsx` |
| 162 | Mastering Suite (99 to 104) | `master.ts`, `screens/Suite.tsx` |
| 163 | Instruments, drum machine, piano roll, arpeggio, chords and scale (105 to 109) | `instrument.cpp`, `drums.cpp`, `parts.ts`, `screens/Drums.tsx`, `Roll.tsx`, `Instrument.tsx` |
| 164 | MIDI keyboard over USB (110) | `Midi.kt`, `screens/Midi.tsx` |
| 165 | Sound library with own sounds (111) | `screens/Library.tsx`, `making.ts` |
| 166 | After a finger rested on the song, and with an instrument open, Play, Stop and Record always work (153 to 155) | `setSong` in `engine.cpp`, the queue in `engine.ts`, `reload` in `studio.ts` |
| 167 | Automation lies under its clip as a block and behaves like a clip: tap, hold, drag, pull the ends, split, copy, paste, duplicate, delete, the same menu. It is as long as its clip and goes along with it. A line for the whole track stays possible (128, 129) | `blocks.ts`, `screens/Lines.tsx`, `screens/Moves.tsx` |
| 168 | Ready movements that follow the tempo, also in the studio and not only in Advanced, and a panel that changes speed, depth, shape, first side and softness while they are heard (130 to 133, 142) | `READY_BLOCKS` in `moves.ts`, `MoveTool` and `MovesSheet` in `screens/Moves.tsx` |
| 169 | Bend a line between two points, repeat by pulling the end, linked copies, send to another knob or track, flip, backwards, stronger, calmer, stretch, fewer points, switch off, the knob touched last stands first, save as one's own (134 to 141) | `moves.ts`, `screens/Moves.tsx`, `screens/Lines.tsx` |
| 170 | Glass has a light of its own, so it looks the same over a black page. Tabs, exit, share, ruler, tools, feet of pages and the pages behind them (143 to 147) | `Glass.kt`, `ui/frost.tsx`, `ui/Footed.tsx`, `screens/Studio.tsx` |
| 171 | The mixer is glass over the song: a clear pane in the colour of each track, slim faders in which the sound glows, the chosen one lit, the whole song on a pane of its own (148 to 152) | `screens/Mixer.tsx`, `ui/glass.tsx` |

Also standing: everything works without internet and without an account; the project format is documented and names no engine; effects are real sound processing; affordable phones come first; builds are repeatable.

Pitch correction on vocals is part of the first release. It must be real sound processing, tested by measuring the pitch before and after.

A working recorder matters more than a large codebase or an impressive screen.
