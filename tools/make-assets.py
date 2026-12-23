#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Creates the app's own test sounds and icons from nothing but arithmetic,
so there is no doubt about who owns them. ffmpeg is used here only, to make
MP3, M4A and MP4 test files. It is not part of the app."""
import math, os, random, struct, subprocess, sys, tempfile, wave, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "app", "assets")
MEDIA = os.path.join(HERE, "..", "native", "million-core", "tests", "media")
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
        ffmpeg("-i", p, "-codec:a", "libmp3lame", "-b:a", "128k", os.path.join(OUT, "test-beat.mp3"))
        ffmpeg("-i", p, "-codec:a", "aac", "-b:a", "128k", os.path.join(OUT, "test-beat-aac.m4a"))
        ffmpeg("-f", "lavfi", "-i", "color=c=0x101415:s=64x64:r=5:d=8", "-i", p, "-codec:v", "mpeg4", "-codec:a", "aac", "-b:a", "96k", "-shortest",
               os.path.join(OUT, "test-video.mp4"))


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args[:-1], "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", args[-1]], check=True)


def decoder_samples():
    """A two-second sweep in the kinds of MP3 people really have. The engine
    tests make the same sweep themselves and compare."""
    def sweep(rate, channels):
        d = tempfile.mkdtemp()
        p = os.path.join(d, "s.wav")
        with wave.open(p, "wb") as w:
            w.setnchannels(channels); w.setsampwidth(2); w.setframerate(rate)
            for i in range(rate * 2):
                t = i / rate
                v = int(16000 * math.sin(2 * math.pi * (200 * t + 700 * t * t)) * math.sin(math.pi * t / 2))
                w.writeframesraw(struct.pack("<h", v) * channels)
        return p
    os.makedirs(MEDIA, exist_ok=True)
    out = lambda n: os.path.join(MEDIA, n)
    mp3 = ("-codec:a", "libmp3lame")
    ffmpeg("-i", sweep(44100, 2), *mp3, "-b:a", "128k", out("cbr-44100-stereo.mp3"))
    ffmpeg("-i", sweep(48000, 1), *mp3, "-q:a", "4", out("vbr-48000-mono.mp3"))
    ffmpeg("-i", sweep(22050, 1), *mp3, "-b:a", "48k", out("mpeg2-22050-mono.mp3"))
    ffmpeg("-i", sweep(44100, 1), *mp3, "-b:a", "64k", "-write_xing", "0", "-id3v2_version", "0", out("no-header-info.mp3"))
    # A large tag in front, like the cover pictures in downloaded songs.
    body = open(out("cbr-44100-stereo.mp3"), "rb").read()
    if body[:3] == b"ID3":
        body = body[10 + sum((b & 127) << (7 * (3 - i)) for i, b in enumerate(body[6:10])):]
    frame = b"APIC" + struct.pack(">I", 20000) + b"\0\0" + bytes(20000)
    size = len(frame)
    tag = b"ID3\x03\0\0" + bytes((size >> (7 * (3 - i))) & 127 for i in range(4)) + frame
    open(out("cover-picture.mp3"), "wb").write(tag + body)
    open(out("cut-off.mp3"), "wb").write(body[: len(body) // 2 + 13])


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
    decoder_samples()
