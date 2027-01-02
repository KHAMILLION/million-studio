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
tap("Close panel"); tap("Advanced", 3)
step7 = ("Vocal Align", "Time FX", "Mix Snapshots")
for x in step7: print("found", x, t.find(x), bounds(x)); tap(x); print("   open:", tap("Back"))
t.tools(); t.sounds()
