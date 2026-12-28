#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Proves that the copies in third_party are exactly what their authors
published, by comparing them with a fresh download of the recorded commit."""
import json, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
run = lambda *c, **k: subprocess.run(c, capture_output=True, text=True, **k)
bad = 0
for v in json.load(open(os.path.join(ROOT, "licences", "native.json"), encoding="utf-8"))["vendored"]:
    with tempfile.TemporaryDirectory() as t:
        run("git", "init", "-q", t)
        got = run("git", "-C", t, "fetch", "-q", "--depth", "1", v["url"], v["commit"])
        if got.returncode: print(f"{v['name']}: cannot download {v['commit']}: {got.stderr.strip()}"); bad = 1; continue
        run("git", "-C", t, "checkout", "-q", "FETCH_HEAD")
        diffs = [run("diff", "-r", *[a for x in v.get("leftOut", []) for a in ("-x", x)], os.path.join(t, p), os.path.join(ROOT, v["path"], p)) for p in v["parts"]]
        extra = set(os.listdir(os.path.join(ROOT, v["path"]))) - set(v["parts"])
        ok = not any(d.returncode for d in diffs) and not extra
        print(f"{v['name']} {v['version']}: {'identical to' if ok else 'DIFFERS FROM'} {v['commit'][:12]}")
        if not ok: print("\n".join(d.stdout[:2000] for d in diffs), extra); bad = 1
sys.exit(bad)
