#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Installs the app on a running emulator, starts its self test and checks the
result. An emulator has no real microphone, speaker or audio timing, so only
"does it work" is judged here. "Is it fast enough" needs a real phone."""
import glob, json, os, re, subprocess, sys, time
import xml.etree.ElementTree as ET

PACKAGE = "studio.million.poc"
MUST_PASS = {"Import an MP3 beat", "Import an M4A beat", "Take the sound out of a video", "Record while playing",
             "Save, close and reopen the project", "Rescue a take after a crash", "Export the song as WAV",
             "Export the song as M4A and read it back", "Export the song as MP3 and read it back", "Count in, then record on the beat", "Find the tempo of a beat",
             "Change a clip: pitch, speed, reverse and noise", "Master the song, and hear a turned knob while it plays", "Every Milli effect, and another preset without a gap",
             "Make a cover and put it inside an MP3",
             "Follow a finger while playing, and measure the level", "Export a part in 44.1 kHz, mono and normalised",
             "Takes in rounds, and how loud each track is", "Put a song into one file and bring it back",
             "Lines, groups, a shared echo, and making room for another track", "Sing one line again",
             "Put a double onto the lead", "Time effects, the metronome and the loudness of every second",
             "Our own sounds, and one of them played on keys", "Another song while one plays, and the song while an instrument is open",
             "Automation that lies on its clip, and every movement",
             "Slices, Time Warp, chords and what a mix is made of", "Instruments: a kit, a piano and a synth, in files and under the fingers",
             "The new delays, ready moves and the shapes of a fade",
             "Tune a voice: find the notes, follow the key, sing in harmony"}


def adb(*args, check=True):
    return subprocess.run(["adb", *args], capture_output=True, text=True, check=check).stdout


def find_result(log):
    parts = {}
    for n, of, text in re.findall(r"MILLION_RESULT (\d+)/(\d+) (.*)\|\s*$", log, re.M):
        parts[int(n)] = text
        if len(parts) == int(of):
            return json.loads("".join(parts[k] for k in sorted(parts)))
    return None


def main():
    os.makedirs("build", exist_ok=True)
    # As tall and narrow as the phones people use, with a camera cut into the screen.
    adb("shell", "wm", "size", "720x1600", check=False)
    adb("shell", "wm", "density", "320", check=False)
    print(adb("shell", "cmd", "overlay", "enable", "com.android.internal.display.cutout.emulation.tall", check=False))
    time.sleep(5)
    adb("install", "-r", "-g", sys.argv[1])
    adb("logcat", "-c", check=False)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://selftest", PACKAGE)
    result, log = None, ""
    for _ in range(170):
        time.sleep(5)
        log = adb("logcat", "-d", "-v", "raw", check=False)
        result = find_result(log)
        if result or "FATAL EXCEPTION" in log or "Fatal signal" in log:
            break
    open("build/emulator-log.txt", "w").write(log)
    if not result:
        mine = [l for l in log.splitlines() if re.search(r"MILLION|studio\.million|ReactNative|Exception|\bat [a-z]+\.|Error", l)]
        print("\n".join(mine[:120] + ["..."] + mine[-120:]))
        print("\nThe self test did not finish.")
        return 1
    json.dump(result, open("build/emulator-result.json", "w"), indent=2)
    failed = 0
    for c in result["checks"]:
        needed = c["name"] in MUST_PASS
        failed += needed and not c["pass"]
        print(f"{'PASS' if c['pass'] else 'FAIL'}  {c['name']}{'' if needed else '  (information only here)'}\n      {c['detail']}")
    failed += not MUST_PASS <= {c["name"] for c in result["checks"]}
    failed += not killed_while_recording()
    screenshots()
    pitch()
    tools(); sounds()
    sharing()
    # Near the end, because it leaves a song with eight tracks behind.
    failed += not song_view()
    welcome()
    return 1 if failed or LOST else 0


def shot(name):
    with open(f"build/emulator-{name}.png", "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def bounds(label):
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
    for node in ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node"):
        if label in (node.get("content-desc"), node.get("text")):
            return tuple(map(int, re.findall(r"\d+", node.get("bounds"))))
    print(f"      nothing named {label!r}")
    return (0, 300, 1080, 1500)


UNDER = ("Vocal Align", "Time FX", "Mix Snapshots", "Arranger")  # they stand on a page that goes on under the bar of glass


def find(label):
    """Scrolls down until something with this name can be seen, and is not under a bar."""
    for _ in range(9):
        x0, y0, x1, y1 = bounds(label)
        if (x0, y0, x1, y1) != (0, 300, 1080, 1500) and y1 - y0 > 60 and y0 > 260 and y1 < (1080 if label in UNDER else 1290): return True
        adb("shell", "input", "swipe", "360", "1000", "360", "640", "500"); time.sleep(1.5)
    return False


def named(start):
    """The whole name of the first thing that begins like this."""
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
    return next((n.get("content-desc") for n in ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node") if (n.get("content-desc") or "").startswith(start)), f"nothing begins with {start!r}")


def tap(label, wait=2, last=False):
    """Presses a button by the name a screen reader would say."""
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
    for node in ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node") if not last else reversed(list(ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node"))):
        if label in (node.get("content-desc"), node.get("text")):
            x0, y0, x1, y1 = map(int, re.findall(r"\d+", node.get("bounds")))
            adb("shell", "input", "tap", str((x0 + x1) // 2), str((y0 + y1) // 2))
            time.sleep(wait)
            return True
    print(f"      no button named {label!r}")
    seen = [n.get("content-desc") or n.get("text") for n in ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node")]; print("        there is: " + ", ".join(x for x in seen if x)[:300])
    return False


def killed_while_recording():
    """Kills the app in the middle of a take, as Android does when memory runs
    out. Opened again, it must bring back the song and the take."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://record", PACKAGE)
    time.sleep(14)
    shot("1-recording")
    adb("shell", "am", "force-stop", PACKAGE)
    adb("logcat", "-c", check=False)
    adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1", check=False)
    shot("0-opening")
    for _ in range(15):
        time.sleep(2)
        log = adb("logcat", "-d", "-v", "raw", check=False)
        found = re.search(r"MILLION_SESSION (\{.*?\})", log)
        if found: break
    s = json.loads(found[1]) if found else {}
    ok = bool(s.get("ok") and s.get("song") and s.get("takes") == 1 and s["frames"][0] > 48000)
    print(f"{'PASS' if ok else 'FAIL'}  Killed while recording: the session and the take come back\n      {s or 'no session was opened'}")
    time.sleep(2)
    shot("2-last-session")
    return ok


def screenshots():
    """Pictures of the real screens, and a check that the buttons can be found."""
    tap("Close panel")
    # A tap in the middle of the first track picks the clip that was just recorded.
    x0, y0, x1, y1 = bounds("Timeline with 1 tracks")
    adb("shell", "input", "swipe", str(x0 + (x1 - x0) * 3 // 4), str(y1 - 60), str(x0 + (x1 - x0) // 3), str(y1 - 60), "900")
    time.sleep(3)
    adb("shell", "input", "tap", str((x0 + x1) // 2 - 40), str(y0 + 60))
    time.sleep(1)
    def step(name, label, wait=2, last=False):
        done = tap(label, wait, last)
        if done: shot(name)
        return done
    step("3-clip-menu", "More for this clip"); step("3-clip-gain", "Gain"); step("3-tracks", "Done"); step("3-duplicated", "Duplicate clip")
    step("4-effects", "Effects"); step("4-effects-on", "Clean lead"); step("4-effects-hook", "Hook"); tap("Wide hook"); step("4-chain", "Edit effects", 3); tap("Play", 3); shot("4-chain-playing"); tap("Stop"); step("4-chain-strip", "Mixer"); tap("Mixer", 1); step("4-knob-dots", "Options for Low cut"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    def across(y, x0, x1, hold=0): adb("shell", "input", "swipe", str(x0), str(y), str(x1), str(y), "250"); time.sleep(2)
    def down(y0, y1): adb("shell", "input", "swipe", "360", str(y0), "360", str(y1), "600"); time.sleep(2)
    across(640, 620, 120); shot("4-chain-next"); step("4-chain-comp", "Show Milli Comp"); tap("Add effect"); shot("4-add"); down(1100, 300); down(1100, 300); step("4-chain-heat", "Milli Heat", 3); step("4-chain-help", "What the controls do")
    adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Remove Milli Heat"); step("4-front", "Back"); tap("Wide hook"); shot("4-off-again"); step("4-strip", "Mixer"); step("4-strip-whole-mixer", "Open the whole mixer"); adb("shell", "input", "keyevent", "BACK"); time.sleep(2); shot("4-strip-back"); note("Back returns from the mixer to the effects", bounds("Edit effects") != (0, 300, 1080, 1500)); tap("Hook"); step("4-own-preset", "Make your own preset"); step("4-instruments", "Instruments"); tap("Back"); step("4-tracks", "Close panel")
    step("5-pitch", "Pitch"); step("5-pitch-on", "Pitch correction", 4); step("5-pitch-hard", "Hard Tune", 3); tap("Minor"); step("5-pitch-key-set", "Key of D")
    step("5-pitch-advanced", "Advanced tuning"); step("5-pitch-notes", "Edit notes"); tap("Back to advanced tuning"); tap("Back to pitch correction"); tap("Close panel")
    step("5-mixer", "Mixer"); step("5-mixer-playing", "Play"); tap("Play"); step("5-track-menu", "Options for Vocal"); step("5-track-colour", "Colour"); step("5-track-blue", "Blue"); tap("Options for Vocal"); step("5-track-more", "More"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    step("5-master", "Mastering"); tap("Mastering", 6, True); shot("5-master-on"); step("5-master-warm", "Warm"); tap("Close panel"); tap("Voice"); step("5-tuner", "Tuner", 3); tap("Close panel")
    step("6-lyrics-empty", "Lyrics"); step("6-lyrics-plain", "Write here"); adb("shell", "input", "text", "Just%swords"); time.sleep(1); step("6-lyrics", "Add Verse"); adb("shell", "input", "text", "City%slights"); time.sleep(1)
    step("6-lyrics-second", "Add Chorus")
    note("The keyboard stays open for a new section", "mInputShown=true" in adb("shell", "dumpsys", "input_method", check=False))
    adb("shell", "input", "text", "Carry%sme"); time.sleep(1); shot("6-lyrics-typed")
    step("6-lyrics-label", "Verse 1. Change the label"); tap("Hook", last=True)
    adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    # A finger that slides along the menu opens the place where it lets go.
    a, b = bounds("Lyrics"), bounds("Advanced"); adb("shell", "input", "swipe", str((a[0] + a[2]) // 2), str((a[1] + a[3]) // 2), str((b[0] + b[2]) // 2), str((a[1] + a[3]) // 2), "500"); time.sleep(2); shot("7-advanced")
    note("Sliding along the menu opens Advanced", bounds("Vocal Align") != (0, 300, 1080, 1500))
    step("7-automation", "Automation"); tap("Add a line"); tap("Vocal", last=True); step("7-automation-knobs", "Volume", last=True); lane = bounds("Line of Volume, Vocal. 0 points")
    for x, y in ((420, 50), (520, 100), (600, 50)): adb("shell", "input", "tap", str(x), str(lane[1] + y)); time.sleep(1.5); print("      " + named("Line of Volume"))
    shot("7-automation-points"); note("Taps put points on a line", named("Line of Volume, Vocal.").startswith("Line of Volume, Vocal. 3 points")); tap("Back")
    step("7-routing", "Routing"); tap("Add a group or a shared effect"); step("7-routing-add", "Group", last=True); tap("Add a group or a shared effect"); step("7-routing-shared", "Shared reverb"); tap("Back")
    for x in ("Vocal Align", "Time FX", "Mix Snapshots"): find(x); step("7-" + x.lower().replace(" ", "-"), x); tap("Back")
    tap("Settings"); down(1100, 200); down(1100, 200); step("7-parts", "Song parts"); step("7-parts-verse", "Verse", last=True); tap("Tracks"); a = bounds("Timeline with 1 tracks"); adb("shell", "input", "tap", str((a[0] + a[2]) // 2 + 60), str(a[1] + 60)); time.sleep(1); tap("More for this clip"); step("7-line-again", "Sing one line again", 3); tap("Record. Hold for the ways to record", 7); shot("7-line-recording"); time.sleep(5); shot("7-line-done"); tap("Done"); step("7-mixer-groups", "Mixer"); tap("Mixer")
    step("7-settings", "Settings"); across(1010, 460, 60); shot("7-settings-recording"); note("Swiping a page opens the next one", bounds("Delay fix") != (0, 300, 1080, 1500)); step("7-settings-engine", "Audio Engine", 4); tap("Song"); down(1100, 200); down(1100, 200); shot("7-settings-loop"); step("8-export", "Export")
    tap("Quality: 24-bit, 48 kHz, stereo"); down(1000, 400); shot("8-quality"); down(400, 1000)
    if tap("MP3, Plays everywhere") and tap("Export", 0.4, last=True): shot("8-exporting")
    time.sleep(4)
    step("9-back", "Back"); step("9-leaving", "Leave the studio"); step("10-home", "Save", 0.5, True); time.sleep(2); down(1100, 300); shot("10-home-lower"); tap("Songs"); step("10-song", "Open Automatic test")
    step("10-song-playing", "Play")
    # Android cannot list the buttons while something moves, so the old list still says Play and the same place pauses it.
    tap("Play"); step("10-player", "Open the player. Automatic test")
    # A finger may land on anything in the player and still scroll it. What is
    # off the screen is not in Android's list, so the place of the play button tells how far it went.
    def height(name):
        adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
        found = 0
        for node in ET.fromstring(adb("shell", "cat", "/sdcard/ui.xml")).iter("node"):
            if any((node.get(k) or "").startswith(name) for k in ("content-desc", "text")):
                box = list(map(int, re.findall(r"\d+", node.get("bounds"))))
                # The page under the player is in the list as well. The player comes last.
                if box[3] > box[1]: found = (box[1] + box[3]) // 2
        return found
    def swipe(y, by):
        adb("shell", "input", "swipe", "360", str(y), "360", str(max(130, min(1420, y + by))), "300"); time.sleep(2)
    where = lambda: height("Place in the song")
    line = where(); print(f"      the line of the song is at {line}")
    # Measured from that line: the title is above it, the buttons are below it, and lower still the lyrics begin.
    for n, (words, y) in enumerate((("the cover", line - 450), ("the title", line - 160), ("the place in the song", line), ("the play button", line + 158), ("the lower edge", line + 230))):
        swipe(y, -400); up = where(); shot(f"10-player-lyrics{n}")
        note(f"The player scrolls from {words}, {line} to {up}, touched at {y}", up < line - 100)
        lyrics = height("Lyrics")
        swipe(lyrics + 60 if lyrics else 900, 500); swipe(500, 700)
        note(f"And back from the lyrics, touched at {lyrics + 60}, to {where()}", where() == line)
    background()
    step("10-song-menu", "Options for this song")
    for _ in range(2): adb("shell", "input", "keyevent", "BACK"); time.sleep(1.5)
    step("11-create", "Create"); step("11-account", "Account"); step("11-google", "Sign in with Google", 6); adb("shell", "input", "keyevent", "BACK"); time.sleep(2); shot("11-google-back"); down(1000, 600); step("11-backup", "Share all songs", 5); adb("shell", "input", "keyevent", "BACK"); time.sleep(1); step("11-home", "Home"); tap("Continue", 3); step("11-new-track", "Add track", last=True); step("11-drums", "Drum machine")


def background():
    """The song goes on when the app is left, and the phone's own buttons reach it."""
    state = lambda: (re.search(r"package=" + re.escape(PACKAGE) + r".*?state=PlaybackState \{state=(?:[A-Z]+\()?(\d)", adb("shell", "dumpsys", "media_session", check=False), re.S) or [0, "0"])[1]
    heard = lambda: "      the system says: " + (re.findall(r"PlaybackState \{state=[^,]*, position=\d+", adb("shell", "dumpsys", "media_session", check=False)) or ["nothing"])[0]
    print("      before: " + state())
    if state() != "3": adb("shell", "input", "keyevent", "126"); time.sleep(3)
    print("      playing: " + state()); adb("shell", "input", "keyevent", "HOME"); time.sleep(25)
    note(f"The song plays on outside the app, state {state()}", state() == "3"); print(heard()); time.sleep(3); print(heard())
    adb("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(3); shot("10-outside"); adb("shell", "cmd", "statusbar", "collapse"); time.sleep(1)
    adb("shell", "input", "keyevent", "SLEEP"); time.sleep(45); note(f"And with the screen off, state {state()}", state() == "3")
    adb("shell", "input", "keyevent", "WAKEUP"); time.sleep(2); shot("10-lock-screen"); adb("shell", "wm", "dismiss-keyguard", check=False); time.sleep(1)
    adb("shell", "input", "keyevent", "127"); time.sleep(2); note(f"The phone's pause button reaches it, state {state()}", state() == "2")
    adb("shell", "input", "keyevent", "126"); time.sleep(2); note(f"And its play button, state {state()}", state() == "3")
    adb("shell", "input", "keyevent", "127"); time.sleep(1)
    adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1", check=False); time.sleep(3); shot("10-back-inside")
    fatal = [l for l in adb("logcat", "-d", "-v", "raw", check=False).splitlines() if "FATAL EXCEPTION" in l or "ForegroundService" in l]; print("\n".join(fatal[:10]))


def sharing():
    """Another app shares a sound: it becomes a song. Then that long song is looked at from close up."""
    import math, struct, wave
    for kind, action in (("audio/mpeg", "SEND"), ("audio/x-wav", "SEND"), ("audio/mp4", "SEND"), ("audio/ogg", "SEND"), ("audio/flac", "SEND"), ("video/mp4", "SEND"), ("application/octet-stream", "SEND"), ("audio/mpeg", "SEND_MULTIPLE"), ("application/octet-stream", "VIEW")):
        found = adb("shell", "cmd", "package", "query-activities", "--brief", "-a", f"android.intent.action.{action}", *(["-d", "content://any/1"] if action == "VIEW" else []), "-t", kind, check=False)
        note(f"The share menu lists the app for {kind}, {action}", PACKAGE in found)
    with wave.open("build/shared beat 100bpm.wav", "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000)
        f.writeframes(b"".join(struct.pack("<h", int(12000 * math.exp(-6 * ((i / 8000) % 0.6)) * math.sin(i * 0.4))) for i in range(8000 * 240)))
    adb("push", "build/shared beat 100bpm.wav", "/sdcard/Music/shared beat 100bpm.wav")
    adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary", check=False); time.sleep(4)
    ids = re.findall(r"_id=(\d+)", adb("shell", "content", "query", "--uri", "content://media/external/audio/media", "--projection", "_id:_display_name", check=False))
    print("      sounds on the phone:", ids)
    if not ids: return
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.SEND", "-t", "audio/x-wav", "-d", f"content://media/external/audio/media/{ids[-1]}", "--eu", "android.intent.extra.STREAM", f"content://media/external/audio/media/{ids[-1]}", "--grant-read-uri-permission", "-p", PACKAGE)
    time.sleep(9); shot("13-shared-asks"); note("A sound shared into an open song asks what to do with it", tap("Save", 6, True)); shot("13-shared-name"); note("A shared sound asks for the name of the song", tap("Create", 14, True)); shot("13-shared-in"); note("And is in the studio", bounds("Timeline with 1 tracks") != (0, 300, 1080, 1500))
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://close-up", PACKAGE); time.sleep(9); shot("13-close-up")
    # The same for a whole song in a .million file, tapped in a file app.
    import zipfile
    script = """import { addImport } from './app/src/edit.ts'; import { createProject, serialiseProject } from './app/src/format.ts';
        process.stdout.write(serialiseProject({ ...addImport(createProject('Sent by a friend'), { id: 'a1', file: 'audio/beat.wav', kind: 'import', name: 'beat.wav', channels: 1, frames: 96000, sampleRate: 48000 }), id: 'friend1' }))"""
    song = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True); print(song.stderr[-300:] if song.returncode else "      a song was made")
    with wave.open("build/beat.wav", "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(48000); f.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(i * 0.05))) for i in range(96000)))
    with zipfile.ZipFile("build/friend.million", "w") as z:
        z.writestr("backup.json", json.dumps({"app": "million-studio", "songs": 1})); z.writestr("songs/friend1/project.json", song.stdout); z.write("build/beat.wav", "songs/friend1/audio/beat.wav")
    adb("push", "build/friend.million", "/sdcard/Download/friend.million")
    adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary", check=False); time.sleep(4)
    ids = re.findall(r"_id=(\d+), _display_name=friend\.million", adb("shell", "content", "query", "--uri", "content://media/external/file", "--projection", "_id:_display_name", check=False)); print("      the file on the phone:", ids)
    if ids:
        adb("logcat", "-c", check=False)
        adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-t", "application/octet-stream", "-d", f"content://media/external/file/{ids[-1]}", "--grant-read-uri-permission", "-p", PACKAGE)
        time.sleep(5); tap("Save", 6, True); time.sleep(4); shot("13-million-opened"); note("A .million file opens its song", tap("Studio", 5)); shot("13-million-studio")


def welcome():
    """What somebody sees who opens the app for the first time."""
    adb("shell", "pm", "clear", PACKAGE); adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1", check=False); time.sleep(7); shot("0-welcome")
    note("The first start asks who is here", tap("Artist name", 1)); adb("shell", "input", "text", "Khamillion"); time.sleep(1); adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Singer", 1); tap("Rapper", 1); shot("0-welcome-filled")
    for _ in range(2): adb("shell", "input", "swipe", "300", "1000", "300", "200", "400"); time.sleep(1)
    tap("Next", 2); shot("0-welcome-photo"); tap("Skip for now", 3); shot("0-welcome-home")


def pitch():
    """A made singer in the note editor: find the key, see the notes, move one."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE)
    time.sleep(8)
    tap("Pitch correction", 5)
    shot("12-pitch")
    tap("Advanced tuning", 2); shot("12-pitch-advanced")
    tap("Edit notes", 3)
    shot("12-pitch-notes")
    note("The notes of the made singer are found", tap("8 notes", 0))
    # The first note begins at the line. Its place is read from the row of its name.
    x0, y0, x1, y1 = bounds("C4")
    adb("shell", "input", "swipe", str(340 + 20), str((y0 + y1) // 2), str(340 + 20), str((y0 + y1) // 2 - 110), "900")
    time.sleep(3)
    shot("12-pitch-moved")
    note("A note can be moved by hand", tap("Options for the notes", 1) and tap("Reset all notes", 1))


def tools():
    """The tools of 0.14 with a made singer and a copy of it."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE); time.sleep(8)
    there = lambda label: bounds(label) != (0, 300, 1080, 1500)
    begins = lambda start, wait=2: tap(named(start), wait)
    tap("Close panel"); tap("Mixer"); begins("Options for "); tap("Duplicate", 3); tap("Mixer")
    x0, y0, x1, y1 = bounds("Metronome is off. Hold for its sound"); x, y = str((x0 + x1) // 2), str((y0 + y1) // 2)
    adb("shell", "input", "swipe", x, y, x, y, "800"); time.sleep(2); shot("14-metronome"); note("Holding the metronome opens its sounds", tap("Cowbell", 3)); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    tap("Advanced"); tap("Automation"); tap("Add a line"); time.sleep(1)
    adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Back"); tap("Vocal Align", 3); shot("14-align")
    begins("Align ", 14); shot("14-aligned"); note("A double is put onto the lead", there("Aligned")); tap("Back")
    find("Time FX"); tap("Time FX", 3); note("A time effect is put at the line", tap("Stutter. Put it at the line")); shot("14-time"); box = bounds("Play"); play = lambda: adb("shell", "input", "tap", str((box[0] + box[2]) // 2), str((box[1] + box[3]) // 2)); play(); time.sleep(2); shot("14-time-playing"); play(); time.sleep(2); tap("Back")
    find("Mix Snapshots"); tap("Mix Snapshots"); tap("Keep this mix"); shot("14-mixes"); tap("Back")
    find("Arranger"); tap("Arranger"); tap("New part"); tap("Verse", last=True); tap("New part"); tap("Chorus", last=True); shot("14-arranger"); tap("Back")
    # A line in the song: two points, and the tools of one of them.
    tap("Tracks"); tap(named("Back to where you were")); tap(named("Back to where you were")); tap("Mixer"); begins("Options for "); tap("Automation", 3); lane = bounds(named("Line of "))
    for px, py in ((420, 50), (560, 100)): adb("shell", "input", "tap", str(px), str(lane[1] + py)); time.sleep(1.5)
    adb("shell", "input", "tap", "420", str(lane[1] + 50)); time.sleep(1.5); shot("14-point"); note("A tap on a point opens its tools", there("More for this point"))
    begins("Curve: "); shot("14-curves"); tap("Smooth"); shot("14-curved"); tap("More for this point"); shot("14-point-more"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    tap("Mixer"); tap("Options for the whole song"); tap("Level history", 10); shot("14-levels"); tap("Back")
    tap("Settings"); tap("Recording"); shot("14-recording"); adb("shell", "input", "swipe", "360", "1100", "360", "300", "600"); time.sleep(2); tap("Input level", 5); shot("14-input-level"); tap("Back")


def sounds():
    """What is new in 0.15: our own sounds, a sound on keys, other voices, the mixer of glass, and a song file out of Google Drive."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE); time.sleep(8)
    there = lambda label: bounds(label) != (0, 300, 1080, 1500)
    tap("Close panel"); tap("Voice"); shot("15-voice"); box = bounds(named("Test voice, ")); 
    if box != (0, 300, 1080, 1500): adb("shell", "input", "tap", str((box[0] + box[2]) // 2 + 60), str((box[1] + box[3]) // 2)); time.sleep(1.5)
    shot("15-voice-clip"); note("A clip has its tools in the voice panel", there("Split at the line")); tap("More for this clip"); shot("15-voice-menu"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Close panel")
    tap("Add track"); shot("15-new-track"); tap("Milli Sounds", 3); shot("15-sounds"); tap("Hear Match strike", 3); shot("15-sounds-heard"); note("A sound of our own is laid at the line", tap("Add Match strike at the line", 3))
    tap("Play on Keys", 3); shot("15-keys"); tap("One more bar"); tap(named("Chord F")); shot("15-keys-two"); tap("Listen", 6); note("A phrase on keys goes into the song", tap("Put in the song", 6)); shot("15-keys-put"); tap("Tracks", 3); shot("15-song")
    tap("Mixer", 3); shot("15-mixer"); tap("Mixer")
    tap("Effects", 3); tap("Add effect", 3)
    for x in ("Milli Voice", "Milli Shimmer", "Milli Chop"):
        find(x); tap(x, 4); shot("15-" + x[6:].lower()); tap("Add effect", 3)
    # New in 0.17: the delays, each with its picture, and ready settings that are heard before they are kept.
    def along(name):
        # The groups of effects stand in a row that goes on to the right.
        for _ in range(4):
            if bounds(name) != (0, 300, 1080, 1500) and bounds(name)[2] < 700: return tap(name)
            y = bounds("All"); y = y if y != (0, 300, 1080, 1500) else (0, 300, 0, 360); adb("shell", "input", "swipe", "620", str((y[1] + y[3]) // 2), "260", str((y[1] + y[3]) // 2), "400"); time.sleep(1.5)
        return False
    along("Delay")
    for x in ("Milli Ping Pong", "Milli Tape", "Milli Slap", "Milli Twin", "Milli Taps", "Milli Drift"):
        find(x); tap(x, 4); shot("17-" + x[6:].lower().replace(" ", "-")); last = x; tap("Add effect", 3)
    # New in 0.18: rooms, the crusher and the others, each with its picture.
    for group, names in (("Reverb", ("Milli Room", "Milli Plate", "Milli Hall", "Milli Spring")), ("All", ("Milli Bits", "Milli Rotary", "Milli Ring", "Milli Punch", "Milli Bands"))):
        along(group)
        for x in names: find(x); tap(x, 4); shot("18-" + x[6:].lower()); tap("Remove " + x, 2); tap("Add effect", 3); along(group)
    adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Show " + last, 2); tap("Presets for " + last, 3); shot("17-presets"); tap("Slow tide"); note("A ready setting is put on and kept", tap("Done"))
    tap("Back"); tap("Close panel"); tap("Advanced"); tap("Automation"); tap("Movements", 3); shot("17-moves"); tap("Echo on every other bar", 3); shot("17-moves-on"); note("A ready move draws its line", tap("Done") and there("Goes in")); tap("Tracks")
    # What our own copy in Google Drive looks like when it is opened from there: the song without its sounds.
    script = """import { createProject, serialiseProject } from './app/src/format.ts'; process.stdout.write(serialiseProject({ ...createProject('Out of Drive'), id: 'drive1' }))"""
    open("build/drive.million", "w").write(subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True).stdout)
    adb("push", "build/drive.million", "/sdcard/Download/drive.million"); adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary", check=False); time.sleep(4)
    ids = re.findall(r"_id=(\d+), _display_name=drive\.million", adb("shell", "content", "query", "--uri", "content://media/external/file", "--projection", "_id:_display_name", check=False))
    if ids:
        adb("shell", "am", "force-stop", PACKAGE); adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-t", "application/octet-stream", "-d", f"content://media/external/file/{ids[-1]}", "--grant-read-uri-permission", "-p", PACKAGE); time.sleep(9); shot("15-from-drive")


def fingers():
    """Two fingers that move like a hand, see tools/fingers. Made into something Android can run with the tools of its SDK."""
    sdk = os.environ.get("ANDROID_HOME") or os.environ["ANDROID_SDK_ROOT"]
    newest = lambda what: sorted(glob.glob(f"{sdk}/{what}"), key=lambda x: [int(n) for n in re.findall(r"\d+", x)])[-1]
    jar = newest("platforms/android-*/android.jar"); os.makedirs("build/fingers", exist_ok=True)
    subprocess.run(["javac", "--release", "11", "-cp", jar, "-d", "build/fingers", "tools/fingers/Fingers.java"], check=True)
    subprocess.run([newest("build-tools/*/d8"), "--min-api", "27", "--lib", jar, "--output", "build/fingers.jar", "build/fingers/Fingers.class"], check=True)
    adb("push", "build/fingers.jar", "/data/local/tmp/fingers.jar")


def song_view():
    """Two fingers zoom in and out, hard and many times, while the song plays with eight tracks. Every picture must still be there, and nobody waits."""
    fingers()
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE); time.sleep(8)
    tap("Close panel"); tap("Mixer")
    for _ in range(7): tap(named("Options for "), 1.5); tap("Duplicate", 2)
    # It goes round, so the song does not end before the fingers do.
    tap("Mixer", 2); tap("Loop is off"); shot("16-tracks"); x0, y0, x1, y1 = bounds("Play"); tap("Play", 1); adb("logcat", "-c", check=False)
    hand = subprocess.Popen(["adb", "shell", "CLASSPATH=/data/local/tmp/fingers.jar app_process / Fingers 700 24 500"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    pictures = 0
    while hand.poll() is None and pictures < 40: shot(f"16-zoom-{pictures:02}"); pictures += 1
    print("      " + hand.communicate()[0][-600:].replace("\n", " "))
    time.sleep(3); log = adb("logcat", "-d", "-v", "raw", "-s", "MillionSong", check=False)
    seen = [json.loads(l) for l in log.splitlines() if l.startswith("{")]
    for x in seen: print("      " + json.dumps(x))
    # Names can only be read while nothing moves, so the place of the button is used.
    shot("16-after"); adb("shell", "input", "tap", str((x0 + x1) // 2), str((y0 + y1) // 2)); time.sleep(3); alive = bounds("Play") == (x0, y0, x1, y1); shot("16-stopped")
    zooms, wait, slowest = sum(x["zooms"] for x in seen), max([x["wait"] for x in seen], default=9999), max([x["slowest"] for x in seen], default=9999)
    good = alive and zooms > 60 and wait < 400 and slowest < 120
    print(f"{'PASS' if good else 'FAIL'}  Zoom in and out while eight tracks play: {zooms} steps, the longest wait {wait} ms, the slowest picture {slowest} ms")
    # A tap chooses a part of the song, holding it opens its menu. Parts are laid at the line, so it goes to the start first.
    tap(named("Back to where you were")); tap(named("Back to where you were"))
    tap("Advanced"); find("Arranger"); tap("Arranger"); tap("New part"); tap("Verse", last=True); tap("Back"); tap("Tracks", 3)
    x0, y0, x1, y1 = bounds(named("Song parts")); x, y = "350", str((y0 + y1) // 2)
    adb("shell", "input", "tap", x, y); time.sleep(2); note("A tap on a part opens no menu", bounds("With the music") == (0, 300, 1080, 1500))
    adb("shell", "input", "swipe", x, y, x, y, "900"); time.sleep(2); shot("16-part-menu"); note("Holding a part opens its menu", bounds("With the music") != (0, 300, 1080, 1500)); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    tap("Voice"); tap(named("Microphone: ")); shot("16-microphone"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Mixer"); shot("16-strip"); tap("Mixer"); tap("Close panel")
    tap("Advanced"); find("Time FX"); tap("Time FX", 3); tap("Stutter. Put it at the line"); shot("16-time"); tap(named("Presets for Time FX")); shot("17-time"); tap("Quick stop"); tap("Done"); tap("What is Time FX?"); shot("16-help"); adb("shell", "input", "keyevent", "BACK")
    return good


# A finger on the song has to do something. This once worked everywhere but on a phone.
NEEDED, LOST = {"Taps put points on a line", "A tap on a point opens its tools", "A clip has its tools in the voice panel"}, []


def note(name, ok):
    if not ok and name in NEEDED: LOST.append(name)
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'' if name in NEEDED else '  (information only here)'}")


if __name__ == "__main__":
    sys.exit(main())
