# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Tries the app's Google Drive code against a stand-in on this computer.
It loses connections, refuses keys and damages files, as the real world does.
What this cannot show is the sign-in itself, which needs a phone."""
import hashlib, http.server, json, os, re, subprocess, sys, tempfile, threading, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
work = tempfile.mkdtemp()
files, uploads, mood, seen = {}, {}, {"cut": 0, "busy": 0, "slow": False, "spoil": False}, []

class Drive(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def handle(self):
        try: super().handle()
        except OSError: pass
    def answer(self, status, body=b"", **h):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        for k, v in h.items(): self.send_header(k.replace("_", "-"), v)
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def go(self):
        method = self.headers.get("X-HTTP-Method-Override", self.command); size = int(self.headers.get("Content-Length") or 0); seen.append((method, self.path))
        up = re.match(r"/session/(\w+)", self.path)
        if up:
            u = uploads.get(up[1])
            if not u: return self.answer(404, {"error": {"message": "gone"}})
            r = self.headers["Content-Range"]
            if r.startswith("bytes */"):
                if u.get("id"): return self.answer(200, files[u["id"]]["about"])
                return self.answer(308, **({"Range": f"bytes=0-{len(u['data'])-1}"} if u["data"] else {}))
            if mood["slow"]: time.sleep(0.5)
            if mood["cut"]:
                mood["cut"] -= 1; part = self.rfile.read(300000); u["data"] += part[:262144]; self.close_connection = True; self.connection.close(); return
            data = self.rfile.read(size)
            if mood["busy"]: mood["busy"] -= 1; return self.answer(503)
            first, last, whole = map(int, re.match(r"bytes (\d+)-(\d+)/(\d+)", r).groups()); assert first == len(u["data"]), (first, len(u["data"])); u["data"] += data
            if len(u["data"]) < whole: return self.answer(308, Range=f"bytes=0-{len(u['data'])-1}")
            i = u["to"] or f"f{len(files)}"; body = u["data"][:-1] + b"x" if mood["spoil"] else u["data"]
            files[i] = {"data": body, "meta": {**files.get(i, {}).get("meta", {}), **u["meta"]}, "about": {"id": i, "md5Checksum": hashlib.md5(body).hexdigest(), "size": str(len(body))}}; u["id"] = i
            return self.answer(200, files[i]["about"])
        body = self.rfile.read(size)
        if self.path.startswith("/face"): assert not self.headers.get("Authorization"); return self.answer(200, b"JPEG" * 500)
        if self.path.startswith("/drive/v3/about") and self.headers.get("Authorization") == "Bearer good": return self.answer(200, {"user": {"photoLink": mood["face"]}} if mood["face"] else {"user": {}})
        if self.headers.get("Authorization") != "Bearer good": return self.answer(401, {"error": {"errors": [{"reason": "authError"}], "message": "Invalid Credentials"}})
        if self.path.startswith("/upload/"):
            i = f"s{len(uploads)}"; to = re.match(r"/upload/drive/v3/files/(\w+)", self.path); uploads[i] = {"data": b"", "meta": json.loads(body), "to": to and to[1]}
            assert (method == "PATCH") == bool(to), method
            return self.answer(200, Location=f"http://127.0.0.1:{port}/session/{i}")
        one = re.match(r"/drive/v3/files/(\w+)\?alt=media", self.path)
        if one: return self.answer(200, files[one[1]]["data"]) if one[1] in files else self.answer(404, {"error": {"errors": [{"reason": "notFound"}], "message": "File not found"}})
        return self.answer(200, {"method": method, "sent": json.loads(body) if body else None})
    do_GET = do_POST = do_PUT = do_DELETE = go

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Drive); port = server.server_port
threading.Thread(target=server.serve_forever, daemon=True).start()
subprocess.run(["javac", "-d", work, f"{ROOT}/app/modules/million-engine/android/src/main/java/studio/million/engine/DriveHttp.java", f"{ROOT}/tools/DriveTest.java"], check=True)
def app(*a):
    r = subprocess.run(["java", "-Dhttp.proxyHost=", "-Djava.net.useSystemProxies=false", "-cp", work, "studio.million.engine.DriveTest", f"http://127.0.0.1:{port}", *a], capture_output=True, text=True, timeout=120, env={k: v for k, v in os.environ.items() if "JAVA" not in k}); app.err = r.stderr; return r.stdout
bad = 0
def check(name, good, detail=""):
    global bad; bad += not good; print(("ok   " if good else "FAIL ") + name, "" if good else detail)

small, big = f"{work}/small.json", f"{work}/big.wav"
open(small, "wb").write(b'{"a":1}'); data = os.urandom(9_500_000); open(big, "wb").write(data)
check("a question and its answer", json.loads(app("call", "good", "POST", "/drive/v3/files", '{"name":"Jesu ẹ"}'))["sent"]["name"] == "Jesu ẹ")
check("a change", json.loads(app("call", "good", "PATCH", "/drive/v3/files/f0", "{}"))["method"] == "PATCH")
check("an old key is refused, and said so", app("call", "old", "GET", "/drive/v3/files?q=1") == "REFUSED 401 authError")
check("nothing but Drive can be asked", "PROBLEM Not a question" in app("call", "good", "GET", "/oauth2/v3/userinfo") and "PROBLEM Not an address" in app("send", "good", small, "", "{}", "http://example.com/session/s0"))
r = json.loads(app("send", "good", small, "", '{"name":"project.json"}')); check("a small file", files[r["id"]]["data"] == b'{"a":1}' and files[r["id"]]["meta"]["name"] == "project.json")
r = json.loads(app("send", "good", big, "", "{}")); check("a big file in pieces", files[r["id"]]["data"] == data)
r2 = json.loads(app("send", "good", small, r["id"], '{"name":"new"}')); check("another content for the same file", r2["id"] == r["id"] and files[r["id"]]["data"] == b'{"a":1}')
mood["cut"] = 2; r = app("send", "good", big, "", "{}"); check("the line is cut twice", r.startswith("{") and files[json.loads(r)["id"]]["data"] == data, r)
mood["busy"] = 1; r = app("send", "good", big, "", "{}"); check("Drive is busy for a moment", r.startswith("{") and files[json.loads(r)["id"]]["data"] == data, r)
mood["face"] = f"http://127.0.0.1:{port}/face/a=s64"; r = app("face", "good", f"{work}/me.jpg"); check("the picture of the account, without the key", r == "true" and open(f"{work}/me.jpg", "rb").read() == b"JPEG" * 500 and seen[-1][1] == "/face/a=s240-c", r)
mood["face"] = "http://example.com/a.jpg"; check("a picture from anywhere else is not fetched", "PROBLEM Not a picture" in app("face", "good", f"{work}/no.jpg")); mood["face"] = ""; check("an account without a picture", app("face", "good", f"{work}/no.jpg") == "false" and not os.path.exists(f"{work}/no.jpg"))
mood["slow"] = True; r = app("stop", "good", big); mood["slow"] = False; check("it stops when it is told to", r == "PROBLEM Stopped", r)
uploads["old"] = {"data": data[:4 << 20], "meta": {}, "to": None}; n = len(uploads); r = app("send", "good", big, "", "{}", f"http://127.0.0.1:{port}/session/old"); check("it carries on where an earlier try ended", files[json.loads(r)["id"]]["data"] == data and len(uploads) == n, r)
r = app("send", "good", big, "", "{}", f"http://127.0.0.1:{port}/session/lost"); check("an earlier try that Drive forgot begins again", files[json.loads(r)["id"]]["data"] == data, r)
mood["spoil"] = True; r = app("send", "good", small, "", "{}"); mood["spoil"] = False; check("a damaged copy is noticed", "not the same" in r, r)
i = json.loads(app("send", "good", big, "", "{}"))["id"]; out = f"{work}/back.wav"
check("a file comes back", app("get", "good", i, out, hashlib.md5(data).hexdigest()) == hashlib.md5(data).hexdigest() and open(out, "rb").read() == data); os.remove(out)
r = app("get", "good", i, out, "0" * 32); check("a damaged file never gets its name", "PROBLEM" in r and not os.path.exists(out) and not os.path.exists(out + ".part"), r)
check("a file that is not there", app("get", "good", "nope", out, "") == "REFUSED 404 notFound")
print("all good" if not bad else f"{bad} problems"); sys.exit(bool(bad))
