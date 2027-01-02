# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Why can the screen not be read after Advanced was scrolled? Only on a branch of its own."""
import os, subprocess, sys, time
import emulator_test as t
from emulator_test import adb, bounds, shot, tap, PACKAGE

def look(what):
    begun = time.time(); adb("shell", "rm", "-f", "/sdcard/ui.xml", check=False); r = subprocess.run(["adb", "shell", "uiautomator", "dump", "/sdcard/ui.xml"], capture_output=True, text=True)
    print(f"## {what}: {time.time() - begun:.1f}s {(r.stdout + r.stderr).strip()[:200]}")
    ok = "dumped" in r.stdout
    if not ok or what.endswith("!"):
        e = subprocess.run(["adb", "shell", "timeout", "6", "uiautomator", "events"], capture_output=True, text=True).stdout.splitlines(); print(f"   {len(e)} events"); print("\n".join("   " + x[:420] for x in e[:12]))
    shot("diag-" + what.replace(" ", "-").replace("!", ""))
    return ok

os.makedirs("build", exist_ok=True)
adb("shell", "wm", "size", "720x1600", check=False); adb("shell", "wm", "density", "320", check=False); adb("shell", "cmd", "overlay", "enable", "com.android.internal.display.cutout.emulation.tall", check=False); time.sleep(5)
adb("install", "-r", "-g", sys.argv[1]); adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "millionstudio-poc://voice", PACKAGE); time.sleep(25)
look("song!"); tap("Close panel"); tap("Advanced", 3); look("advanced!")
for i in range(6):
    adb("shell", "input", "swipe", "360", "1000", "360", "640", "500"); time.sleep(1.5)
    if not look(f"scrolled {i + 1}"): time.sleep(5); look(f"scrolled {i + 1} later")
    print("   Mix Snapshots at", bounds("Mix Snapshots")) if os.path.exists("build") else None
look("end!"); print(adb("shell", "dumpsys", "gfxinfo", PACKAGE, check=False)[:1500])
t.tools(); t.sounds()
print("\n".join(l for l in adb("logcat", "-d", "-v", "raw", check=False).splitlines() if "FATAL" in l)[:2000])
