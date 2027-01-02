# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""The look on a new Android: glass needs Android 12, and the bent edge 13.
Takes pictures, turns the phone on its side, and counts frames that came late
while the song plays under glass. A virtual phone draws without a graphics
chip, so the numbers only compare glass with no glass."""
import os, re, sys, time
from emulator_test import adb, bounds, note, shot, tap, LOST, PACKAGE

def frames(name):
    adb("shell", "dumpsys", "gfxinfo", PACKAGE, "reset", check=False); time.sleep(8)
    t = adb("shell", "dumpsys", "gfxinfo", PACKAGE, check=False)
    print(f"      {name}: " + ", ".join(" ".join(x.split()) for x in re.findall(r"^(?:Total frames rendered|Janky frames|50th percentile|90th percentile|50th gpu percentile|90th gpu percentile): .*$", t, re.M)))

def find(name):
    """Pulls a long page up until something is on it."""
    for _ in range(8):
        b = bounds(name)
        if b != (0, 300, 1080, 1500) and b[3] < 1350: return
        adb("shell", "input", "swipe", "360", "1150", "360", "650", "400"); time.sleep(1.5)

def main():
    os.makedirs("build", exist_ok=True)
    adb("shell", "wm", "size", "720x1600", check=False); adb("shell", "wm", "density", "320", check=False); time.sleep(5)
    # Android's own word about full screen would lie over everything.
    adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed", check=False)
    adb("install", "-r", "-g", sys.argv[1]); adb("logcat", "-c", check=False)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE); time.sleep(25)
    shot("look-0"); tap("Got it", 2); tap("Close panel", 3); shot("look-1-song"); tap("Play", 3); shot("look-2-playing"); frames("playing under glass")
    x = bounds("Timeline with 2 tracks"); x = x if x != (0, 300, 1080, 1500) else bounds("Timeline with 1 tracks")
    # A finger that rests on the song stops everything that plays, and it goes on afterwards.
    tap("Stop", 1); adb("shell", "input", "tap", str((x[0] + x[2]) // 2 + 90), str(x[1] + 60)); time.sleep(2); shot("look-3-clip")
    if tap("More for this clip", 3): shot("look-4-menu"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1)
    tap("Mixer", 3); shot("look-5-mixer"); tap("Options for Whole song", 2); shot("look-6-mixer-menu"); adb("shell", "input", "keyevent", "BACK"); time.sleep(1); tap("Mixer", 2)
    # While something moves the screen cannot be read, so the same place is tapped again.
    r = bounds("Record. Hold for the ways to record"); red = (str((r[0] + r[2]) // 2), str((r[1] + r[3]) // 2)); adb("shell", "input", "tap", *red); time.sleep(7); shot("look-7-recording"); adb("shell", "input", "tap", *red); time.sleep(5); tap("Close panel", 2)
    adb("shell", "settings", "put", "system", "accelerometer_rotation", "0"); adb("shell", "settings", "put", "system", "user_rotation", "1"); time.sleep(5); shot("look-8-sideways")
    note("The app turns with the phone", bounds("Leave the studio")[1] < 200)
    tap("Mixer", 3); shot("look-9-sideways-mixer"); tap("Mixer", 2); tap("Advanced", 3); shot("look-10-sideways-advanced"); tap("Automation", 3); shot("look-11-sideways-automation")
    adb("shell", "settings", "put", "system", "user_rotation", "0"); time.sleep(4); shot("look-12-upright"); note("And back", bounds("Automation") != (0, 300, 1080, 1500))
    # Movements: chosen from the list, turned in their panel, and seen under their clip.
    tap("Movements", 4); shot("look-30-movements"); tap("Echo on every other bar", 2); tap("Done", 3); shot("look-31-automation-page"); tap("Done", 2)
    tap("Tracks", 3); shot("look-32-song-with-blocks")
    tap("Mixer", 3); shot("look-33-mixer"); q = bounds("Play"); play = (str((q[0] + q[2]) // 2), str((q[1] + q[3]) // 2)); adb("shell", "input", "tap", *play); time.sleep(3); shot("look-34-mixer-playing"); frames("mixer of glass while playing"); adb("shell", "input", "tap", *play); time.sleep(3); tap("Mixer", 2)
    tap("Settings", 3); shot("look-35-settings"); tap("Lyrics", 3); shot("look-36-lyrics"); tap("Advanced", 3); tap("Routing", 3); shot("look-13-routing"); tap("Presets for Routing", 3); shot("look-14-presets"); tap("One reverb for all voices", 2); tap("Done", 2); shot("look-15-map")
    # The large tools of 0.18, as Android draws them.
    # A clip is chosen first, for they work on one. They come in the order of the page, which keeps its place.
    tap("Tracks", 3); x = bounds("Timeline with 1 tracks"); adb("shell", "input", "tap", str((x[0] + x[2]) // 2 + 90), str(x[1] + 60)); time.sleep(2); tap("Advanced", 3)
    for name in ("Time Warp", "Modulators", "Chord Track", "Mastering Suite", "Slicer"):
        find(name); tap(name, 7); shot(f"look-20-{name.lower().replace(' ', '-')}")
        if name in ("Time Warp", "Slicer"): note(f"{name} opens with the chosen clip", bounds("To the song") == (0, 300, 1080, 1500))
        tap("Back", 2)
    tap("Tracks", 2); tap("Add track", 3); shot("look-21-new-track"); tap("Drum machine", 4); shot("look-22-drums"); tap("Play", 4); shot("look-22-drums-playing"); frames("drum machine going round"); tap("Pads", 3); shot("look-22-pads")
    tap("Back", 2); tap("Add track", 3); tap("Instrument", 4); shot("look-23-instrument"); k = bounds("Keys from C3"); adb("shell", "input", "swipe", str(k[0] + 60), str(k[3] - 40), str(k[2] - 60), str(k[3] - 40), "900"); shot("look-23-played"); tap("Notes", 4); shot("look-24-roll")
    tap("Presets for Piano roll", 3); tap("Afro stabs", 2); tap("Done", 2); shot("look-24-roll-notes"); tap("Put in the song", 5); tap("Tracks", 3); shot("look-25-song")
    tap("Leave the studio", 4); shot("look-16-leaving"); tap("Save", 4, True); shot("look-17-home"); tap("Songs", 3); shot("look-18-songs")
    crashed = [l for l in adb("logcat", "-d", "-v", "raw", check=False).splitlines() if "FATAL EXCEPTION" in l or "Fatal signal" in l]; print("\n".join(crashed[:10]))
    note("Nothing crashed", not crashed)
    return 1 if LOST or crashed else 0

if __name__ == "__main__": sys.exit(main())
