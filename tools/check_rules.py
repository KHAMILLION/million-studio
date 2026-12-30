#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Guards the project's promises that a careless change could break.
See docs/REQUIREMENTS.md."""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
read = lambda p: open(p, encoding="utf-8").read()
problems = []

# Real-time audio belongs to the C++ engine. JavaScript only sends commands.
AUDIO_JS = r"expo-audio|expo-av|expo-video|react-native-audio-api|react-native-track-player|react-native-sound|AudioContext|AudioWorklet|new Audio\("
package = json.loads(read("app/package.json"))
for name in package["dependencies"]:
    if re.search(AUDIO_JS, name): problems.append(f"package.json: {name} would play or record sound from JavaScript")
for f in glob.glob("app/src/**/*.ts*", recursive=True) + ["app/index.ts"]:
    if "generated" in f: continue
    text = read(f)
    if re.search(AUDIO_JS, text): problems.append(f"{f}: uses an audio library in JavaScript")
    if re.search(r"\bfetch\(|XMLHttpRequest|WebSocket|https?://(?!mozilla\.org/MPL)", text): problems.append(f"{f}: uses the internet, but only DriveHttp.java may")

# The audio thread must not wait. These would make it wait.
core = read("native/million-core/src/session.cpp")
for part in re.findall(r"void (?:Session::(?:process|block|mix|run|take|followed|clicks)|Recorder::push)\([^)]*\)[^{]*noexcept \{.*?\n\}", core, re.S) or problems.append("audio thread functions not found") or []:
    part = re.sub(r"//.*", "", part)
    for word in ("mutex", "lock_guard", "new ", "malloc", "push_back", "resize", "fopen", "fwrite", "fread", "cout", "sleep"):
        if word in part: problems.append(f"session.cpp: '{word}' in code that runs on the audio thread")

# Zero budget: only machines that are free for public repositories.
for f in glob.glob(".github/workflows/*.yml"):
    for m in re.findall(r"runs-on:\s*(\S+)", read(f)):
        if m not in ("ubuntu-24.04", "ubuntu-latest", "macos-15", "macos-latest"): problems.append(f"{f}: '{m}' may cost money")

# Exact versions only, so a build today and next year use the same code.
for name, version in package["dependencies"].items():
    if not re.fullmatch(r"\d+\.\d+\.\d+", version): problems.append(f"package.json: {name} must have an exact version, not '{version}'")
for f in glob.glob(".github/workflows/*.yml"):
    for m in re.findall(r"uses:\s*(\S+)", read(f)):
        if not re.search(r"@[0-9a-f]{40}$", m): problems.append(f"{f}: {m} is not fixed to an exact commit")

blocked = json.loads(read("app/app.json"))["expo"]["android"]["blockedPermissions"]
if "android.permission.GET_ACCOUNTS" not in blocked: problems.append("app.json: the list of accounts must stay closed to the app")
# The internet is only for the user's own Google Drive, in one file, with one address.
for f in glob.glob("app/modules/**/*.kt", recursive=True) + glob.glob("app/modules/**/*.java", recursive=True) + glob.glob("app/modules/**/*.cpp", recursive=True) + glob.glob("native/million-core/src/*.cpp"):
    if "node_modules" in f or "/build/" in f: continue
    text, home = read(f), f.endswith("DriveHttp.java")
    if not home and re.search(r"HttpURLConnection|java\.net\.|okhttp|WebView|Socket\(", text): problems.append(f"{f}: uses the internet outside DriveHttp.java")
    hosts = set(re.findall(r"https?://([\w.-]+)", text)) - {"mozilla.org"}
    if hosts - {"www.googleapis.com"}: problems.append(f"{f}: talks to {', '.join(sorted(hosts))}")

# Android ignores the file ending and punctuation, so asset names must differ without them.
seen = {}
for f in sorted(glob.glob("app/assets/*")):
    key = re.sub(r"[^a-z0-9]", "", os.path.splitext(os.path.basename(f))[0].lower())
    if key in seen: problems.append(f"{f}: has the same Android name as {seen[key]}")
    seen[key] = f

for p in problems: print("PROBLEM:", p)
print("Project rules: " + ("broken" if problems else "all kept"))
sys.exit(1 if problems else 0)
