#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Creates the app's own test beat and icons from nothing but arithmetic,
so there is no doubt about who owns them. Needs ffmpeg for the MP3 step."""
import math, os, random, struct, subprocess, sys, tempfile, wave, zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "assets")
RATE = 44100


def beat():
    n = RATE * 8
    x = [0.0] * n
    rnd = random.Random(7)

    def add(at, length, f):
        s = int(at * RATE)
        for i in range(min(int(length * RATE), n - s)):
            x[s + i] += f(i / RATE)

    for bar in range(4):
        for step in range(8):
            t = bar * 2 + step * 0.25
            if step in (0, 3, 4):
                add(t, 0.25, lambda u: 0.8 * math.sin(2 * math.pi * (48 * u + 9 * (1 - math.exp(-u * 30)))) * math.exp(-u * 14))
            if step in (2, 6):
                add(t, 0.18, lambda u: 0.35 * (rnd.random() * 2 - 1) * math.exp(-u * 24))
            add(t, 0.05, lambda u: 0.12 * (rnd.random() * 2 - 1) * math.exp(-u * 90))
        note = [55.0, 65.41, 49.0, 58.27][bar]
        add(bar * 2, 1.9, lambda u: 0.22 * math.sin(2 * math.pi * note * u) * min(1, u * 40) * math.exp(-u * 1.2))
    peak = max(abs(v) for v in x)
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "beat.wav")
        with wave.open(p, "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
            w.writeframes(b"".join(struct.pack("<hh", *(int(v / peak * 26000),) * 2) for v in x))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", p, "-map_metadata", "-1", "-codec:a", "libmp3lame", "-b:a", "128k",
                        os.path.join(OUT, "test-beat.mp3")], check=True)


def png(path, size, pixel):
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            rows += bytes(pixel(x, y))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b""))


def icons():
    size = 512
    # Five level bars that rise and fall: one take, seen as a meter.
    heights, colours = [0.18, 0.34, 0.5, 0.3, 0.14], [(92, 194, 165), (92, 194, 165), (240, 178, 60), (92, 194, 165), (92, 194, 165)]
    width, gap = 0.062, 0.034
    left = 0.5 - (5 * width + 4 * gap) / 2

    def cover(x, y):
        for i, h in enumerate(heights):
            cx, r = (left + i * (width + gap) + width / 2) * size, width / 2 * size
            half = h * size / 2 - r
            dy = max(0, abs(y + 0.5 - size / 2) - half)
            d = math.hypot(x + 0.5 - cx, dy) - r
            if d < 0.5:
                return min(1, 0.5 - d), colours[i]
        return 0, (0, 0, 0)

    def on_dark(x, y):
        a, c = cover(x, y)
        return (*(int(b + a * (v - b)) for v, b in zip(c, (16, 20, 21))), 255)

    def clear(x, y):
        a, c = cover(x, y)
        return (*c, int(a * 255))

    png(os.path.join(OUT, "icon.png"), size, on_dark)
    png(os.path.join(OUT, "icon-foreground.png"), size, clear)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    icons()
    beat()
