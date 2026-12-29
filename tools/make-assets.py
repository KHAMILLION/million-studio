#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Creates the app's own test sounds from nothing but arithmetic,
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


def voice():
    """A made singer for the pitch test: pulses of a throat through three
    resonances of a mouth. C D E G, a breath, A G E C, each 35 cents flat."""
    rate, midi, last = 48000, [], 59.65
    for step in (0, 2, 4, 7, None, 9, 7, 4, 0):
        if step is None:
            midi += [0.0] * (rate // 5)
            continue
        for i in range(rate * 6 // 10):
            g = min(1.0, i / 3000)
            midi.append((59.65 + step) * g + last * (1 - g) + (0.3 * math.sin(2 * math.pi * 5.5 * i / rate) if i > 9600 else 0))
        last = 59.65 + step
    rnd, phase, before, x = random.Random(3), 0.0, 0.0, []
    mouth = [[f, math.exp(-math.pi * b / rate), a, 0.0, 0.0] for f, b, a in ((700, 90, 1), (1220, 110, 0.5), (2600, 170, 0.25))]
    for m in midi:
        e = 0.0
        if m:
            phase += 440 * 2 ** ((m - 69) / 12) / rate
            p = phase % 1
            e = 0.5 - 0.5 * math.cos(math.pi * p / 0.4) if p < 0.4 else math.cos(math.pi * (p - 0.4) / 0.4) if p < 0.6 else 0.0
        d, before, o = e - before + (0.002 if m else 0.04) * (rnd.random() - 0.5), e, 0.0
        for r in mouth:
            v = d + 2 * r[1] * math.cos(2 * math.pi * r[0] / rate) * r[3] - r[1] * r[1] * r[4]
            r[3], r[4] = v, r[3]
            o += r[2] * v * (1 - r[1])
        x.append(o)
    peak = max(abs(v) for v in x)
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "voice.wav")
        with wave.open(p, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
            w.writeframes(b"".join(struct.pack("<h", int(v / peak * 16000)) for v in x))
        ffmpeg("-i", p, "-codec:a", "libmp3lame", "-b:a", "96k", os.path.join(OUT, "test-voice.mp3"))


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


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    beat()
    voice()
    decoder_samples()
