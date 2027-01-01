# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Turns the finished pictures in art/out into the small files the app carries.

To make the pictures (Blender as a Python module, `pip install bpy pillow`):
  CP=330 SPP=110 python places.py && CP=330 SPP=64 python things.py
  PX=31 SPP=72 python units.py full && PX=104 SPP=48 python units.py small
  PX=104 SPP=40 python units.py plate && PX=104 SPP=40 python units.py glow
  python publish.py
"""
import glob, json, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TO = os.path.join(HERE, "..", "app", "assets", "units")
os.makedirs(TO, exist_ok=True)
for f in sorted(glob.glob(os.path.join(HERE, "out", "*.png"))):
    name = os.path.basename(f)[:-4]
    if name in ("f_synth", "f_drums"):
        continue  # not in the app before they can be played
    picture = Image.open(f).convert("RGB" if name.startswith("c_") else "RGBA")
    if name.startswith("s_"):
        picture.thumbnail((360, 360))
    picture.save(os.path.join(TO, f"{name}.webp"), quality=86 if name.startswith(("p_", "g_")) else 84, method=6)
spots = json.load(open(os.path.join(HERE, "out", "spots.json")))
with open(os.path.join(HERE, "..", "app", "src", "generated", "spots.json"), "w") as f:
    json.dump(spots, f, separators=(",", ":"))
