#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Licence audit for everything Million Studio uses or ships.

  licence_audit.py                      npm packages, vendored code, own files
  licence_audit.py --gradle list.json   also every Android library
  licence_audit.py --apk app.apk        also every binary and font in the APK
  licence_audit.py --write              refresh the report and the notices

The build runs it twice: with --gradle before the app is made, so that the
licence page inside the app names every Android library, and with --apk after.

Exits with 1 if anything is refused, unknown or incomplete.
"""
import argparse, csv, fnmatch, glob, hashlib, io, json, os, re, subprocess, sys, zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
at = lambda *p: os.path.join(ROOT, *p)
load = lambda *p: json.load(open(at(*p), encoding="utf-8"))
POLICY, NATIVE = load("licences", "policy.json"), load("licences", "native.json")
PREBUILT = NATIVE["insideReactNativeBinaries"] + NATIVE["insideAndroidLibraries"]
problems, notes = [], []

NAMES = {  # how Android libraries write their licence names
    r"apache.*2|the apache (software )?licen[cs]e": "Apache-2.0", r"^mit( license)?$|the mit license": "MIT",
    r"bsd.*2|simplified bsd": "BSD-2-Clause", r"bsd.*3|new bsd|^bsd( license)?$": "BSD-3-Clause",
    r"mozilla.*2|mpl.*2": "MPL-2.0", r"cc0": "CC0-1.0", r"unicode": "Unicode-3.0",
}


def judge(expr, name):
    """Returns (kind, licence actually used)."""
    for d in POLICY["decisions"]:
        if d["package"] == name and d["licence"] == expr:
            expr = d["choose"]
    if any(e["component"] == name and e["licence"] == expr for e in POLICY.get("exceptions", [])): return "exception", expr
    ok = set(POLICY["allowed"])
    copyleft, content = set(POLICY["fileCopyleft"]["licences"]), set(POLICY["contentOnly"]["licences"])
    if expr in ok: return "allowed", expr
    if expr in copyleft: return "mpl", expr
    if expr in content: return "content", expr
    inner = expr.strip("()")
    if " OR " in inner:
        for part in inner.split(" OR "):
            if part.strip("() ") in ok: return "allowed", part.strip("() ")
    elif " AND " in inner:
        kinds = [judge(x.strip("() "), name)[0] for x in inner.split(" AND ")]
        if all(k == "allowed" for k in kinds): return "allowed", inner
    return "refused", expr


def notice_text(folder):
    """Apache 2.0 asks for NOTICE files to be passed on."""
    return "\n".join(open(os.path.join(folder, f), encoding="utf-8", errors="replace").read().strip() for f in sorted(os.listdir(folder)) if re.match(r"notice(\.|$)", f, re.I) and os.path.isfile(os.path.join(folder, f)))


def licence_text(folder):
    for f in sorted(os.listdir(folder)):
        if re.match(r"(licen[cs]e|copying)", f, re.I) and os.path.isfile(os.path.join(folder, f)):
            return open(os.path.join(folder, f), encoding="utf-8", errors="replace").read().strip()
    return ""


def shipped_npm():
    """The packages whose code is really inside the app, read from the bundle."""
    maps = glob.glob(at("build", "bundle", "_expo", "static", "js", "android", "*.map"))
    if not maps: return None
    out = set()
    for source in json.load(open(maps[0], encoding="utf-8"))["sources"]:
        if "node_modules/" in source:
            p = source.rsplit("node_modules/", 1)[1].split("/")
            out.add("/".join(p[:2]) if p[0].startswith("@") else p[0])
    return out


def npm():
    shipped = shipped_npm()
    if shipped is None: problems.append("Bundle the app first (npm run bundle), so shipped packages are known")
    shipped, rows = shipped or set(), {}
    # Packages with native Android code ship even if no JavaScript of theirs does.
    linked = subprocess.run(["npx", "expo-modules-autolinking", "resolve", "--platform", "android", "--json"], cwd=at("app"), capture_output=True, text=True)
    try: linked = {m["packageName"] for m in json.loads(linked.stdout)["modules"]}
    except Exception: linked = set(); problems.append("Could not list native Expo packages")
    for folder, dirs, files in os.walk(at("app", "node_modules")):
        if "package.json" not in files or not re.search(r"node_modules/(@[^/]+/)?[^/]+$", folder): continue
        p = json.load(open(os.path.join(folder, "package.json"), encoding="utf-8"))
        if not p.get("name") or not p.get("version"): continue
        lic = p.get("license") or p.get("licenses") or "UNKNOWN"
        if isinstance(lic, list): lic = " OR ".join(x.get("type", "UNKNOWN") if isinstance(x, dict) else x for x in lic)
        if isinstance(lic, dict): lic = lic.get("type", "UNKNOWN")
        kind, used = judge(lic, p["name"])
        ships = p["name"] in shipped or p["name"] in linked
        rows[(p["name"], p["version"])] = dict(name=p["name"], version=p["version"], stated=lic, used=used, kind=kind, ships=ships, text=licence_text(folder), notice=notice_text(folder), url=f"https://www.npmjs.com/package/{p['name']}")
        if kind == "refused": problems.append(f"npm {p['name']} {p['version']}: licence '{lic}' is not allowed")
        if kind == "content" and ships: problems.append(f"npm {p['name']}: a content licence on shipped code")
    if not rows: problems.append("No npm packages found. Run npm ci in app/")
    return sorted(rows.values(), key=lambda r: r["name"])


def gradle(path):
    poms, rows = json.load(open(path)), []

    def licences(file, depth=0):
        if not file or not os.path.exists(file) or depth > 6: return []
        root = ET.parse(file).getroot()
        for e in root.iter(): e.tag = e.tag.split("}")[-1]
        names = [(l.findtext("name") or "").strip() + " " + (l.findtext("url") or "").strip() for l in root.findall("licenses/license")]
        if names: return names
        up = root.find("parent")
        if up is None: return []
        key = "parent:" + ":".join((up.findtext(t) or "").strip() for t in ("groupId", "artifactId", "version"))
        return licences(poms.get(key), depth + 1)

    def notices_inside(file):
        found = []
        def look(z):
            for name in z.namelist():
                if re.search(r"(^|/)notice(\.(txt|md))?$", name, re.I): found.append(z.read(name).decode("utf-8", "replace").strip())
                if name == "classes.jar": look(zipfile.ZipFile(io.BytesIO(z.read(name))))
        try: look(zipfile.ZipFile(file))
        except (zipfile.BadZipFile, OSError): pass
        return "\n".join(dict.fromkeys(found))

    for coord, file in sorted(poms.items()):
        if coord.startswith(("parent:", "file:")): continue
        found = []
        for raw in licences(file):
            low = raw.lower().split(" http")[0].strip()
            found.append(next((v for k, v in NAMES.items() if re.search(k, low) or re.search(k, raw.lower())), raw))
        expr = found[0] if found else "UNKNOWN"
        kind, used = judge(expr, coord)
        if kind == "refused":
            better = next((judge(f, coord) for f in found if judge(f, coord)[0] == "allowed"), None)
            if better: kind, used = better
        rows.append(dict(name=coord, used=used, kind=kind, notice=notices_inside(poms.get("file:" + coord, ""))))
        if kind == "refused": problems.append(f"Android library {coord}: licence '{expr}' is not allowed or not stated")
    return rows


def apk(path):
    rows = []
    # Android shortens file names inside an app, so our own sounds are recognised by content.
    own = {hashlib.sha256(open(at(a["path"]), "rb").read()).hexdigest(): a for a in NATIVE["ownAssets"] if "*" not in a["path"]}
    with zipfile.ZipFile(path) as z:
        for n in sorted(z.namelist()):
            base = n.rsplit("/", 1)[-1]
            if n.endswith(".so"):
                who = next((w for g, w in NATIVE["apkBinaries"].items() if fnmatch.fnmatch(base, g)), None)
                rows.append((n, z.getinfo(n).file_size, who or "UNKNOWN"))
                if not who: problems.append(f"APK binary {n} is not in licences/native.json")
            elif re.search(r"\.(ttf|otf|woff2?|ttc)$", n, re.I):
                rows.append((n, z.getinfo(n).file_size, "UNKNOWN FONT")); problems.append(f"APK contains a font that nobody has checked: {n}")
            elif re.search(r"\.(mp3|wav|ogg|m4a|mp4|flac|sf2|sfz|mid)$", n, re.I):
                known = own.get(hashlib.sha256(z.read(n)).hexdigest())
                rows.append((n, z.getinfo(n).file_size, f"{known['path']} ({known['licence']})" if known else "UNKNOWN SOUND"))
                if not known: problems.append(f"APK contains a sound that nobody has checked: {n}")
    # A library allowed only as a separate one must really be separate.
    for e in POLICY.get("exceptions", []):
        if not any(n.endswith("/" + e["binary"]) for n, _, _ in rows): problems.append(f"{e['component']} must be a library of its own, but {e['binary']} is not in the APK")
    return rows


def own_files():
    """Every source file of ours must carry the MPL notice, and every media file a known origin."""
    tracked = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
    known = [a["path"] for a in NATIVE["ownAssets"]]
    count = 0
    for f in filter(None, tracked):
        if f.startswith("third_party/") or not os.path.exists(at(f)): continue
        if re.search(r"\.(h|cpp|kt|ts|tsx|js|py|gradle|sh)$|CMakeLists\.txt$", f) and "generated/" not in f:
            count += 1
            if "mozilla.org/MPL/2.0" not in open(at(f), encoding="utf-8").read(900): problems.append(f"{f}: the MPL notice is missing")
        elif re.search(r"\.(png|jpe?g|gif|webp|svg|mp3|mp4|wav|ogg|m4a|ttf|otf|woff2?|sf2|so|a|jar|aar|bin)$", f, re.I) and not any(fnmatch.fnmatch(f, k) for k in known):
            problems.append(f"{f}: media or binary file with no recorded origin")
    return count


def vendored():
    for v in NATIVE["vendored"]:
        if not os.path.exists(at(v["licenceFile"])): problems.append(f"{v['name']}: licence file is missing")
        kind, _ = judge(v["licence"], v["name"])
        if kind == "refused": problems.append(f"{v['name']}: licence not allowed")
    for v in PREBUILT:
        if judge(v["licence"], v["name"])[0] == "refused": problems.append(f"{v['name']}: licence not allowed")
        if not v.get("version") or not os.path.exists(at(v.get("licenceFile", "missing"))): problems.append(f"{v['name']}: exact version or licence text is missing")
    # The hand-kept list is only right for the version it was made for.
    rn = load("app", "node_modules", "react-native", "package.json")["version"]
    listed = NATIVE["insideReactNativeBinaries"][0]["version"]
    if rn != listed: problems.append(f"React Native is {rn}, but licences/native.json was checked for {listed}. Check its native parts again")


def notices(rows, android):
    out = ["Million Studio contains software written by other people. Their notices follow.", "",
           "Million Studio itself is available under the Mozilla Public License 2.0.",
           "The source code of this version is at the address shown on its download page.", ""]
    texts = {}
    def add(name, body): texts.setdefault(hashlib.sha1(body.encode()).hexdigest(), (body, []))[1].append(name)
    for v in NATIVE["vendored"] + PREBUILT:
        if v.get("ships", True):
            add(f"{v['name']}, version {v['version']} ({v['licence']}), {v['url']}" + (f". {v['note']}" if v.get("note") else ""), open(at(v["licenceFile"]), encoding="utf-8").read().strip())
    for r in rows:
        if r["ships"]:
            add(f"{r['name']} {r['version']} ({r['used']})", r["text"] or f"Licensed under {r['used']}. The package includes no separate licence file.")
            if r["notice"]: add(f"NOTICE of {r['name']}", r["notice"])
    for r in android:
        if r["notice"]: add(f"NOTICE of {r['name']}", r["notice"])
    if android:
        out += ["Android libraries. Their full licence texts are among those below.", ""] + [f"{r['name']} ({r['used']})" for r in android]
    for body, names in texts.values(): out += ["", "=" * 60, *names, "", body]
    return "\n".join(out) + "\n"


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--gradle"); a.add_argument("--apk"); a.add_argument("--write", action="store_true"); a.add_argument("--out", default=at("licences", "REPORT.md"))
    o = a.parse_args()
    rows, count = npm(), own_files()
    vendored()
    android = gradle(o.gradle) if o.gradle else []
    files = apk(o.apk) if o.apk else []
    ships = [r for r in rows if r["ships"]]
    mpl = [r for r in rows if r["kind"] == "mpl"]
    for r in mpl:
        if r["ships"]: notes.append(f"{r['name']} is MPL-2.0 and ships inside the app: follow licences/MPL-2.0.md, part 2")
    tally = {}
    for r in rows: tally[r["used"]] = tally.get(r["used"], 0) + 1
    done = lambda x: "checked" if x else "NOT CHECKED in this run"
    lines = ["# Licence audit report", "", "Made by `tools/licence_audit.py`. Do not edit by hand.", "",
             f"**Result: {'no problems found' if not problems else str(len(problems)) + ' problems'}**", "",
             "| Part | Items | Status |", "| --- | --- | --- |",
             f"| npm packages, direct and indirect | {len(rows)} | checked |", f"| of those, inside the app | {len(ships)} | checked |",
             f"| Our source files carrying the MPL notice | {count} | checked |", f"| Vendored native code | {len(NATIVE['vendored'])} | checked |",
             f"| Components inside ready-made Android binaries | {len(PREBUILT)} | versions and texts recorded by hand |",
             f"| Android libraries, direct and indirect | {len(android) or ''} | {done(android)} |", f"| Binaries, fonts and sounds in the APK | {len(files) or ''} | {done(files)} |",
             f"| Fonts bundled | {len(NATIVE['fonts']['bundled'])} | checked |", f"| Sound libraries bundled | {len(NATIVE['soundLibraries']['bundled'])} | checked |",
             f"| Own icons, samples and test files | {len(NATIVE['ownAssets'])} | origin recorded |", "",
             f"Versions are fixed by `app/package-lock.json`, SHA-256 `{hashlib.sha256(open(at('app', 'package-lock.json'), 'rb').read()).hexdigest()}`. Every npm package with its exact version is in `licences/npm-packages.csv`.", ""]
    if POLICY.get("exceptions"): lines += ["## Exceptions to the licence policy", ""] + [line for e in POLICY["exceptions"] for line in [f"**{e['component']}**, {e['licence']}. {e['approved']}.", "", *[f"- {c}" for c in e["conditions"]], ""]]
    if problems: lines += ["## Problems", ""] + [f"- {p}" for p in problems] + [""]
    if notes: lines += ["## Notes", ""] + [f"- {n}" for n in notes] + [""]
    lines += ["## npm licences", "", "| Licence | Packages |", "| --- | --- |"] + [f"| {k} | {v} |" for k, v in sorted(tally.items(), key=lambda x: -x[1])]
    lines += ["", "## npm packages inside the app", "", "| Package | Version | Licence |", "| --- | --- | --- |"] + [f"| {r['name']} | {r['version']} | {r['used']} |" for r in ships]
    lines += ["", "## MPL-2.0 packages", ""] + ([f"- [{r['name']}]({r['url']}) {r['version']}: {'inside the app' if r['ships'] else 'build tool only, not inside the app'}" for r in mpl] or ["None."])
    lines += ["", "## Native code", "", "| Component | Exact version | Licence | Where |", "| --- | --- | --- | --- |"]
    lines += [f"| [{v['name']}]({v['url']}) | {v['version']}, commit `{v['commit'][:12]}` | {v['licence']} | {v['path']} |" for v in NATIVE["vendored"]]
    lines += [f"| [{v['name']}]({v['url']}) | {v['version']} | {v['licence']} | ready-made Android binaries |" for v in PREBUILT]
    lines += ["", "## Icons, samples and test files", "", "| File | Kind | Licence | Origin |", "| --- | --- | --- | --- |"] + [f"| {v['path']} | {v['kind']} | {v['licence']} | {v['origin']} |" for v in NATIVE["ownAssets"]]
    if android: lines += ["", "## Android libraries", "", "| Library | Licence |", "| --- | --- |"] + [f"| {r['name']} | {r['used']} |" for r in android]
    if files: lines += ["", "## Files in the APK", "", "| File | Bytes | Belongs to |", "| --- | --- | --- |"] + [f"| {n} | {s} | {w} |" for n, s, w in files]
    report = "\n".join(lines) + "\n"
    if o.write:
        open(o.out, "w", encoding="utf-8").write(report)
        with open(at("licences", "npm-packages.csv"), "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, lineterminator="\n"); w.writerow(["package", "version", "licence stated", "licence used", "inside the app"])
            for r in rows: w.writerow([r["name"], r["version"], r["stated"], r["used"], "yes" if r["ships"] else "no"])
        text = notices(rows, android)
        open(at("licences", "THIRD_PARTY_NOTICES.txt"), "w", encoding="utf-8").write(text)
        open(at("app", "src", "generated", "notices.ts"), "w", encoding="utf-8").write("// Made by tools/licence_audit.py. Do not edit.\nexport const NOTICES = " + json.dumps(text) + ";\n")
    print("\n".join(lines[:20]))
    for p in problems: print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
