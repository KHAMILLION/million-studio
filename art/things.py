# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""The second set of pictures for the presets: one thing each, photographed on
a table or outside. Made like the ones in places.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from places import *
from mathutils import noise
M = lambda n, c, r=.35, metal=0, **k: mat(n + c, c, r, metal, **k)
def table(sky='interior.exr', power=.45, turn=40, cam=(-1.1, -9, 3.0), look=(0, 0, 1.15), lens=78, stop=1.3, top=None, lit='#FFE8CC', back='#A9C8FF', key=520, sharp=(0, -.6, 1.2), exposure=0, rim=260):
    photo(sky, power, turn, cam=cam, look=look, lens=lens, sharp=sharp, stop=stop, exposure=exposure); plane(0, 60, top or wood()); area((-4, -4, 6), (0, 0, 1), 2, key, lit); area((4, 2, 4), (0, 0, 1), 1.4, rim, back)
def clear(c='#FFFFFF', rough_=.02, ior=1.45): return mat('glassy' + c, c, rough_, 0, trans=1, ior=ior)
def paint(c, top='#E9E5DC'): return rough('paint' + c, c, top, .6, .15, .6, .01)
def ringline(r, z, n=72, x=0, y=0): return [(x + r * math.cos(i * 2 * math.pi / n), y + r * math.sin(i * 2 * math.pi / n), z) for i in range(n)]
def warmrow(k=6, z=4.4, c='#FFB35A', y=12): bokeh([(-3.4 + i * 1.35, y, z + .3 * math.sin(i * 2.1), c, 9) for i in range(k)], .24)

def trophy():
    table(turn=80, top=M('blk', '#15110E', .25, coat=.6), look=(0, 0, 1.6), lens=70, sharp=(0, -.8, 2.2)); g = mat('gold', '#F0B93A', .16, 1)
    lathe(0, 0, [(.8, 0, 0), (.8, .5, 0), (.74, .56, 0)], black(), 8); lathe(0, 0, [(.5, .56, 0), (.46, .66, 0), (.16, .84, 0), (.13, 1.2, 0), (.24, 1.3, 0), (.14, 1.42, 0), (.5, 1.66, 0), (.86, 2.1, 0), (1.0, 2.7, 0), (1.06, 3.05, 0), (1.0, 3.05, 0), (.9, 2.6, 0), (.2, 1.9, 0)], g, 128)
    for s in (-1, 1): line([(s * (.98 + .5 * math.sin(t) ** .8), 0, 2.85 - 1.15 * t / math.pi) for t in [math.pi * i / 30 for i in range(31)]], .13, g, round_=True)
    warmrow()
def mug():
    table('courtyard.exr', .8, 60, cam=(-1.4, -9, 3.6), look=(0, 0, 1.0), top=wood('#5A3A22', '#9A6B40', '#C99A66')); c = M('enamel', '#2E6B4F', .22, coat=.7)
    lathe(0, 0, [(.86, 0, 0), (.95, .05, 0), (.98, 1.9, 0), (1.0, 1.96, 0), (.92, 1.96, 0), (.9, 1.7, 0)], c, 128); disc(0, 0, .905, 1.72, M('coffee', '#2A1408', .12, coat=1)); line([(.95 + .62 * math.sin(t), 0, 1.55 - 1.1 * t / math.pi) for t in [math.pi * i / 30 for i in range(31)]], .2, c, round_=True)
    lathe(0, 0, [(.985, .5, 0), (1.0, .55, 0), (.985, .6, 0)], M('cr', '#F3EAD6', .4)); [ball((1.7 + .33 * (i % 2), -1.0 + .5 * (i // 2), .16), .2, M('bean', '#3A1D0D', .35), .6) for i in range(4)]
def lantern():
    table('night.exr', .25, 0, top=rough('stonef', '#2A2C33', '#4A4D57', 2), key=60, rim=90, cam=(-.8, -9, 2.2), look=(0, 0, 1.6)); f = black()
    lathe(0, 0, [(.9, 0, 0), (.9, .18, 0), (.7, .26, 0)], f, 48); lathe(0, 0, [(.72, 2.5, 0), (.9, 2.58, 0), (.35, 3.0, 0), (.2, 3.2, 0), (.05, 3.24, 0)], f, 48); lathe(0, 0, [(.62, .26, 0), (.74, .9, 0), (.7, 1.9, 0), (.6, 2.5, 0)], clear(), 96)
    for k in range(6): a = k * math.pi / 3 + .2; line([(.8 * math.cos(a), .8 * math.sin(a), .2), (.8 * math.cos(a), .8 * math.sin(a), 2.55)], .05, f, round_=True)
    line([(.75 * math.cos(t), 0, 3.0 + .75 * math.sin(t)) for t in [math.pi * i / 30 for i in range(31)]], .05, f, round_=True); lathe(0, 0, [(.26, .26, 0), (.26, 1.0, 0), (.1, 1.02, 0)], M('wax', '#F2E6C8', .5)); ball((0, 0, 1.28), .1, ink('#FFC766', 60), 2.2); light(0, 0, 1.35, .1, '#FFB257', 260)
def bulb():
    table('interior.exr', .18, 200, top=M('blk', '#0E0E10', .2, coat=.6), key=120, rim=160, cam=(0, -9, 1.9), look=(0, 0, 1.75)); b = brass()
    def one():
        lathe(0, 0, [(.34, -1.5, 0), (.34, -.95, 0), (.4, -.9, 0), (.44, -.78, 0)], b, 64, 8); lathe(0, 0, [(.4, -.8, 0), (.46, -.55, 0), (.95, .25, 0), (1.06, .75, 0), (.95, 1.25, 0), (.6, 1.62, 0), (.02, 1.75, 0)], clear(), 96)
        line([(.28 * math.sin(i * .9) * (1 if i % 2 else .4), .1 * math.cos(i), .1 + i * .1) for i in range(12)], .05, ink('#FF9A3D', 90), round_=True); line([(-.12, 0, -.7), (-.16, 0, .15)], .025, b); line([(.12, 0, -.7), (.16, 0, .15)], .025, b)
    put(group(one), (0, 0, 1.5)); light(0, 0, 2.2, .3, '#FFA24D', 120); bokeh([(-2.6, 9, 3.2, '#FF9A3D', 12), (2.7, 10, 4.0, '#FF9A3D', 10), (1.2, 13, 1.2, '#FFC27A', 6)], .3)
def bell():
    table(turn=150, top=M('velvet', '#5B0F1E', .9, bump=.4, bscale=40), cam=(-1.0, -9, 2.6), look=(0, 0, 1.7), lens=68); g = mat('bellg', '#D9A441', .2, 1)
    lathe(0, 0, [(1.35, 0, 0), (1.42, .08, 0), (1.3, .2, 0), (1.06, .6, 0), (.92, 1.3, 0), (.84, 1.8, 0), (.6, 2.12, 0), (.14, 2.2, 0)], g, 128); lathe(0, 0, [(1.0, .78, 0), (1.03, .82, 0), (.99, .86, 0)], g); lathe(0, 0, [(.13, 2.18, 0), (.1, 2.35, 0), (.24, 2.6, 0), (.26, 3.1, 0), (.18, 3.36, 0), (.02, 3.4, 0)], wood('#2A1208', '#5A2A14', '#8A4A26', 9), 64); warmrow()
def oranges():
    table('courtyard.exr', .9, 20, cam=(-1.3, -9, 3.6), look=(0, 0, 1.75), lens=58, top=paint('#2C7FB0', '#4C9CC8'), lit='#FFF2DC'); o = M('orange', '#FF8A12', .4, bump=.5, bscale=30, coat=.3); st = M('stem', '#3E6B22', .7)
    for x, y, z in ((-1.05, .2, .95), (1.05, .3, .95), (0, -1.0, .95), (0, -.1, 2.45)): ball((x, y, z), .98, o, .94); lathe(x + .1, y - .1, [(.1, z + .88, 0), (.02, z + .96, 0)], st, 12)
    for a in (-.5, .8): ball((.25 + .5 * a, -.3, 3.45), .5, M('leaf', '#2E8B2E', .4, coat=.4), .1).rotation_euler = (.3, a * .6, a)
def bongos():
    table('sunset.exr', .9, 120, cam=(-1, -9.5, 4.2), look=(0, 0, 1.1), top=rough('sandb', '#B98C5A', '#D9B07C', 3, .5)); w = wood('#3A1606', '#8A3E16', '#C46A2C', 9, .25); sk = rough('skin', '#D9B98A', '#F1E0C0', 1.6, .15, .5)
    for x, r, h in ((-1.15, 1.02, 1.9), (1.05, .86, 1.9)):
        lathe(x, 0, [(r * .86, 0, 0), (r * .98, h * .6, 0), (r, h, 0)], w, 96); lathe(x, 0, [(r * 1.05, h - .28, 0), (r * 1.08, h - .1, 0), (r * 1.04, h, 0)], chrome()); lathe(x, 0, [(r, h, 0), (r * .96, h + .05, 0), (r * .5, h + .05, 0)], sk)
        for k in range(6): a = k * math.pi / 3 + .3; line([(x + r * 1.07 * math.cos(a), r * 1.07 * math.sin(a), h - .2), (x + r * 1.02 * math.cos(a), r * 1.02 * math.sin(a), .5)], .06, chrome(), round_=True)
    box(-.05, 0, 1.0, .5, .5, .6, w)
def bulbs():
    photo('night.exr', .35, 90, cam=(0, -10, 2), look=(0, 0, 2.2), lens=70, sharp=(0, -1, 2.2), stop=1.0); cols = ('#FFB35A', '#FF5A4D', '#66FF00', '#4DB4FF', '#FFD84D')
    for j, (y, z) in enumerate(((-1, 3.0), (3, 3.9), (8, 5.0), (14, 6.4))):
        pts = [(-5 - y * .35 + i * (10 + y * .7) / 60, y, z - 1.5 * math.sin(math.pi * i / 60) + .2 * j) for i in range(61)]; line(pts, .035, black(), round_=True)
        for i in range(4, 60, 7): x, yy, zz = pts[i]; c = cols[(i + j) % 5]; lathe(x, yy, [(.1, zz - .25, 0), (.1, zz, 0)], black(), 20); ball((x, yy, zz - .42), .21, ink(c, 9), 1.15); light(x, yy, zz - .5, .2, c, 14)
def cactus():
    table('courtyard.exr', .85, 200, cam=(-.8, -9, 2.8), look=(0, 0, 1.75), lens=70, top=paint('#E8A33A', '#F2BC60')); g = M('cact', '#2F8F4E', .55)
    lathe(0, 0, [(.72, 0, 0), (.95, 1.1, 0), (1.05, 1.1, 0), (1.05, 1.35, 0), (.92, 1.35, 0), (.9, 1.2, 0)], M('terra', '#C2562E', .8, bump=.3), 96); disc(0, 0, .92, 1.24, rough('soil', '#2A180E', '#4A2E1A', 9))
    lathe(0, 0, [(.5, 1.2, 1), (.62, 2.0, 1), (.6, 3.0, 1), (.42, 3.5, 1), (.05, 3.66, 0)], g, 200, 11, .16); [lathe(0, 0, [(.02, 0, 0)], g, 8) if 0 else ball((s * .95, 0, z), .3, g, 1.5) for s, z in ((-1, 2.7), (1, 2.35))]; [line([(s * .5, 0, z - .42), (s * .9, 0, z - .35), (s * .95, 0, z)], .36, g, round_=True) for s, z in ((-1, 2.7), (1, 2.35))]
    for k in range(5): a = k * 1.257; ball((.17 * math.cos(a), .17 * math.sin(a), 3.72), .16, M('bloom', '#FF4F9A', .5), .6)
def chess():
    photo('interior.exr', .3, 120, cam=(-1.6, -8.5, 2.6), look=(.15, 0, 1.85), lens=60, sharp=(0, -.5, 2), stop=1.0); a, b = M('sqa', '#1A1A1C', .15, coat=.8), M('sqb', '#E8E2D4', .18, coat=.8)
    for i in range(-6, 7):
        for j in range(-3, 9): box(i * 1.5, j * 1.5, -.1, 1.5, 1.5, .2, a if (i + j) % 2 else b)
    def piece(x, y, m, king):
        h = 3.3 if king else 2.0; lathe(x, y, [(.62, 0, 0), (.64, .12, 0), (.5, .3, 0), (.44, .4, 0), (.25, .7, 0), (.19, h * .58, 0), (.36, h * .64, 0), (.2, h * .68, 0)] + ([(.24, h * .72, 0), (.42, h * .92, 0), (.3, h * .95, 0), (.05, h, 0)] if king else []), m, 96)
        if king: box(x, y, h + .2, .1, .1, .46, m); box(x, y, h + .24, .34, .1, .1, m)
        else: ball((x, y, h * .84), .36, m)
    k = M('ebony', '#0C0C0E', .12, coat=1); w = M('ivoryc', '#F4EBD8', .15, coat=1); piece(0, 0, k, True); [piece(x, y, w, False) for x, y in ((-3, 3), (-1.5, 4.5), (1.5, 3), (3, 6), (0, 7.5))]; area((-4, -3, 6), (0, 0, 1.5), 2, 560, '#FFE9CF'); area((4, 2, 3), (0, 0, 1.5), 1, 420, '#7FA8FF')
def neon():
    photo('#020206', .2, 0, cam=(.6, -9, 1.9), look=(0, 0, 1.75), lens=72, exposure=.4); plane(0, 60, M('wet', '#08080C', .12, coat=1)); box(0, 3, 4, 30, .2, 10, rough('brickw', '#120E14', '#2A2230', 2, .8))
    for r, c, y in ((1.75, '#FF2E88', 1.6), (1.25, '#28D7FF', 1.5), (.78, '#66FF00', 1.4)):
        q = [(r * math.cos(math.pi / 2 + k * 2 * math.pi / 3), y, 1.9 + r * math.sin(math.pi / 2 + k * 2 * math.pi / 3) - .1) for k in range(3)]; line(q, .1, ink(c, 14), closed=True, round_=True); light(0, y - .6, 1.9, .8, c, 60)
def hoop():
    table('sunset.exr', .8, 200, cam=(-1, -9.5, 2.2), look=(0, 0, 1.5), top=rough('court2', '#3A4A6B', '#55688F', 3, .5)); o = M('bball', '#D9641E', .55, bump=.9, bscale=60); R = 1.5; ball((0, 0, R), R, o); k = M('seam', '#1A0F0A', .8)
    def s(): line([(R * 1.004 * math.cos(t), 0, R * 1.004 * math.sin(t)) for t in [i * 2 * math.pi / 90 for i in range(90)]], .045, k, closed=True, round_=True); line([(0, R * 1.004 * math.cos(t), R * 1.004 * math.sin(t)) for t in [i * 2 * math.pi / 90 for i in range(90)]], .045, k, closed=True, round_=True); [line([(sx * R * (.56 + .3 * math.cos(t) ** 2), -R * .82 * math.cos(t) * 1.0, R * .82 * math.sin(t)) for t in [-1.3 + i * 2.6 / 50 for i in range(51)]], .045, k, round_=True) for sx in (-1, 1) if 0]
    put(group(s), (0, 0, R), .25, .35, .5); warmrow(5, 4.6, '#FFD9A0')
def cans():
    table('courtyard.exr', .7, 100, cam=(-1.0, -9, 2.6), look=(0, 0, 1.5), top=rough('conc', '#6D6F72', '#9A9C9F', 2, .5))
    for x, y, c in ((-1.35, .5, '#FF3D7F'), (0, -.4, '#66FF00'), (1.35, .4, '#22A7FF')):
        lathe(x, y, [(.56, 0, 0), (.58, .05, 0), (.58, 2.0, 0), (.55, 2.06, 0), (.32, 2.3, 0), (.3, 2.34, 0)], M('can', c, .22, .2, coat=.6), 96); lathe(x, y, [(.59, .03, 0), (.6, .08, 0), (.58, .12, 0)], chrome()); lathe(x, y, [(.585, 1.2, 0), (.586, 1.6, 0)], M('band', '#F4F4F0', .4)); lathe(x, y, [(.2, 2.32, 0), (.2, 2.62, 0), (.16, 2.68, 0)], M('cap', '#F4F4F0', .5), 40); ball((x, y - .2, 2.52), .035, black())
def vases():
    table('courtyard.exr', .8, 250, cam=(-.6, -9.5, 2.5), look=(0, 0, 1.5), top=paint('#E7D6C4', '#F3E8DA'), lit='#FFF0DF')
    for x, y, c, p in ((-1.35, .4, '#D98E73', [(.5, 0, 0), (.8, .5, 0), (.72, 1.1, 0), (.22, 1.8, 0), (.2, 2.5, 0), (.3, 2.62, 0)]), (.1, -.5, '#F4EFE6', [(.42, 0, 0), (.62, .25, 0), (.68, .7, 0), (.5, 1.15, 0), (.34, 1.3, 0), (.44, 1.42, 0)]), (1.4, .5, '#3F5E5A', [(.4, 0, 0), (.5, .6, 0), (.78, 1.5, 0), (.66, 2.1, 0), (.34, 2.4, 0), (.4, 2.55, 0)])): lathe(x, y, p, M('pot', c, .55, bump=.08, bscale=20), 128)
    for k in range(5): line([(1.4, .5, 2.4), (1.4 + .25 * (k - 2) * .6, .5, 3.2), (1.4 + .5 * (k - 2) * .7, .5 + .1 * k, 3.9 - .12 * abs(k - 2))], .025, M('stalk', '#B89A5E', .8), round_=True); ball((1.4 + .5 * (k - 2) * .7, .5 + .1 * k, 3.95 - .12 * abs(k - 2)), .12, M('pampas', '#E3C896', .95, bump=1, bscale=20), 2.4)
def lava():
    table('interior.exr', .12, 90, cam=(0, -9.5, 2.1), look=(0, 0, 1.95), top=M('blk', '#120A12', .2, coat=.7), key=50, rim=60); m = mat('lavam', '#D4D0CC', .2, 1)
    lathe(0, 0, [(.75, 0, 0), (.38, .7, 0), (.62, 1.1, 0)], m); lathe(0, 0, [(.42, 3.4, 0), (.3, 3.85, 0), (.26, 3.9, 0)], m); lathe(0, 0, [(.6, 1.1, 0), (.68, 1.5, 0), (.42, 3.4, 0)], mat('lavag', '#FF4D9A', .05, trans=1, ior=1.1, emit=.12), 96)
    for x, z, r, sz in ((0, 1.45, .48, .6), (.1, 2.05, .26, 1.3), (-.12, 2.65, .2, 1.1), (.05, 3.1, .13, 1)): ball((x, 0, z), r, ink('#FF7A2E', 5), sz)
    light(0, -.9, 1.6, .5, '#FF3D8A', 45); bokeh([(-2.7, 10, 3.0, '#FF3D8A', 6), (2.8, 11, 4.0, '#8A4DFF', 7), (2.0, 12, 1.0, '#FF7A2E', 4)], .35)
def vinyl():
    table('interior.exr', .45, 200, cam=(-2.0, -7.6, 5.4), look=(.1, .1, .3), lens=66, sharp=(0, -.6, .4), stop=1.6, top=wood()); slab(.2, 0, 5.2, 4.4, .25, 0, .4, M('deck', '#1B1C1F', .3, coat=.5), .06); lathe(-.25, 0, [(1.95, .4, 0), (1.95, .5, 0), (1.9, .53, 0)], chrome()); lathe(-.25, 0, [(1.86, .53, 0), (1.86, .57, 0)], M('wax2', '#0B0B0C', .22, coat=.8), 160)
    for i in range(26): line(ringline(.74 + i * .042, .572, 90, -.25), .012, M('groove', '#2A2A2D', .3, .4), closed=True)
    disc(-.25, 0, .62, .576, M('lbl', '#E8502C', .5)); disc(-.25, 0, .24, .58, M('lbl2', '#F6E7C4', .5)); lathe(-.25, 0, [(.05, .57, 0), (.05, .68, 0)], chrome(), 20); lathe(2.15, 1.5, [(.32, .4, 0), (.32, .7, 0), (.26, .76, 0)], chrome()); line([(2.15, 1.5, .8), (2.05, -.4, .82), (1.35, -1.05, .7)], .08, chrome(), round_=True); box(1.28, -1.12, .66, .2, .34, .12, black(), -.75)
def bubbles():
    photo('courtyard.exr', 1.0, 30, cam=(0, -10, 2), look=(0, 0, 2), lens=62, sharp=(0, -1, 2), stop=1.6); random.seed(8); m, n, l, b = nodes('soap'); b.inputs['Base Color'].default_value = srgb('#FFFFFF'); b.inputs['Roughness'].default_value = .01; b.inputs['Transmission Weight'].default_value = 1; b.inputs['IOR'].default_value = 1.02; b.inputs['Coat Weight'].default_value = 1; b.inputs['Thin Film Thickness'].default_value = 420; b.inputs['Thin Film IOR'].default_value = 1.45
    for x, y, z, r in ((-.5, -1, 2.1, 1.15), (1.35, .4, 3.1, .7), (1.2, -.6, 1.0, .5), (-1.9, 1.5, 3.6, .55), (-1.7, .6, .6, .38), (.5, 2, 4.0, .42), (2.4, 2.5, 2.0, .6)): ball((x, y, z), r, m)
def rocket():
    n, l, bg = photo('#0B1030', .5, 0, cam=(-1.2, -9.5, 1.5), look=(0, 0, 2.1), lens=66); plane(0, 90, rough('moonf', '#4A4C5C', '#7C7F92', 1.2, .9)); w = M('hull', '#F4F2EC', .25, coat=.6); r = M('fin', '#FF4A36', .25, coat=.6); random.seed(3)
    lathe(0, 0, [(.42, .55, 0), (.72, 1.3, 0), (.78, 2.1, 0), (.62, 3.0, 0)], w, 96); lathe(0, 0, [(.63, 2.96, 0), (.4, 3.6, 0), (.03, 4.1, 0)], r, 96); lathe(0, 0, [(.3, .3, 0), (.42, .55, 0)], chrome()); lathe(0, 0, [(.74, 1.3, 0), (.755, 1.38, 0), (.75, 1.46, 0)], r)
    for k in range(3):
        a = -.6 + k * 2.094; put(group(lambda: slab(0, 0, .9, 1.5, .25, -.06, .06, r, .03)), (.85 * math.cos(a), .85 * math.sin(a), .78), math.pi / 2, 0, a)
    put(group(lambda: (lathe(0, 0, [(.3, 0, 0), (.3, .1, 0), (.24, .12, 0)], chrome()), disc(0, 0, .24, .1, M('port', '#22C7FF', .1, coat=1)))), (0, -.7, 2.3), math.pi / 2); [ball((random.uniform(-16, 16), 40, random.uniform(2, 24)), random.uniform(.04, .1), ink('#FFFFFF', 12)) for _ in range(90)]; ball((9, 45, 13), 2.6, ink('#F6D9A0', .9)); sun(3.2, 55, -50, '#FFF2DA'); area((4, -3, 3), (0, 0, 2), 2, 200, '#7FA0FF')
def cherries():
    table('courtyard.exr', .85, 60, cam=(-.6, -9, 2.2), look=(0, 0, 1.85), lens=66, top=paint('#F3C9CF', '#FBDDE1'), lit='#FFF4EA'); c = M('cherry', '#B5081F', .1, coat=1); st = M('cst', '#5E7A2A', .6)
    for x in (-.95, .95): ball((x, 0, .9), .92, c, .95); line([(x, 0, 1.68), (x * .8, 0, 2.3), (x * .3, 0, 3.0), (.1, 0, 3.4)], .065, st, round_=True)
    lf = ball((.75, 0, 3.35), .7, M('leaf', '#3F9A34', .4, coat=.4), .1); lf.rotation_euler = (.9, .35, 0); lf.scale = (1, .55, .08)
def disco():
    photo('city.exr', .9, 100, cam=(0, -9, 2), look=(0, 0, 2.1), lens=66, sharp=(0, -1.3, 2.1), stop=1.0, exposure=.3); m = mat('mirror', '#F2F4F6', .05, 1); R = 1.6; random.seed(5)
    for j in range(1, 22):
        t = math.pi * j / 22; n = max(3, int(44 * math.sin(t)))
        for i in range(n):
            a = 2 * math.pi * i / n; o = slab(0, 0, .215, .215, .01, 0, .03, m, .008, seg=1); N = Vector((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t))); o.location = N * R + Vector((0, 0, 2.1)); o.rotation_euler = (N + Vector((random.uniform(-.05, .05), random.uniform(-.05, .05), 0))).to_track_quat('Z', 'Y').to_euler()
    ball((0, 0, 2.1), R * .99, black()); line([(0, 0, 3.7), (0, 0, 6)], .05, chrome(), round_=True); [spotlight((x, -5, z), (0, 0, 2.1), e, 30, c) for x, z, e, c in ((-5, 4, 1500, '#FF3D9A'), (5, 4, 1500, '#3DA5FF'), (0, 6, 1000, '#FFD24D'))]; bokeh([(-3, 9, 4, '#FF3D9A', 10), (3, 9, 4.3, '#3DA5FF', 10), (-2.6, 11, .8, '#66FF00', 6), (2.5, 11, .6, '#FFD24D', 8)], .3)
def stairs():
    photo('#F0C9A8', .7, 0, cam=(8, -8, 5.0), look=(-.6, 3.2, 2.3), lens=50, exposure=-.1); a = paint('#E8795E', '#F09A7E'); plane(0, 80, a); [box(0, i * .8, (i + 1) * .24, 3.0, .8, (i + 1) * .48, a) for i in range(9)]; box(0, 9.6, 3.5, 3.0, 4, 7.0, a) if 0 else None; box(-2.1, 3, 3.4, 1.0, 8, 6.8, paint('#F7B79A', '#FFC9AE')); ball((.4, 6.2, 5.2), .9, M('sunb', '#FFF3D9', .4)); sun(4.2, 42, 28, '#FFF0DC', 1)
def mushrooms():
    table('forest.exr', .9, 40, cam=(-.8, -9, 2.3), look=(0, 0, 1.4), top=rough('moss', '#1E3A14', '#3F6B26', 5, 1.4, .95, .15), lit='#FFF2D6'); st = M('mst', '#EFE6D2', .7, bump=.3, bscale=12)
    for x, y, k, c in ((-.2, 0, 1.25, '#C7361E'), (1.5, .8, .8, '#D9652E'), (-1.7, .9, .7, '#C7361E')):
        lathe(x, y, [(.3 * k, 0, 0), (.22 * k, .8 * k, 0), (.2 * k, 1.5 * k, 0)], st); lathe(x, y, [(.2 * k, 1.42 * k, 0), (1.0 * k, 1.36 * k, 0), (1.06 * k, 1.5 * k, 0), (.9 * k, 1.95 * k, 0), (.5 * k, 2.25 * k, 0), (.02, 2.35 * k, 0)], M('mcap', c, .25, coat=.5), 96)
        for i in range(9): a = i * 2.4; u = .25 + .08 * i; r = .95 * u; zz = 2.33 - .95 * u ** 2.4; ball((x + k * r * math.cos(a), y + k * r * math.sin(a), k * zz), .1 * k, M('dotm', '#FBF5E8', .7), .4)
def columns():
    photo('#8FB8E0', .9, 0, cam=(0, -13, 1.6), look=(0, 0, 3.2), lens=34, exposure=0); s = rough('marble', '#D8CDB8', '#F2EADB', 1.2, .25, .7, .02); plane(0, 200, s)
    for j in range(7):
        for x in (-2.6, 2.6): y = j * 3.2 - 4; lathe(x, y, [(.72, 0, 0), (.72, .25, 0), (.55, .4, 1), (.47, 5.2, 1), (.7, 5.5, 0), (.75, 5.8, 0)], s, 160, 16, .09)
    for x in (-2.6, 2.6): box(x, 6, 6.1, 1.6, 24, .6, s)
    sun(4.4, 50, 62, '#FFE2B4', .6)
def stones():
    table('sunset.exr', 1.0, 260, cam=(-.6, -9.5, 2.0), look=(0, 0, 1.6), top=M('water', '#1C3A44', .06, coat=1, bump=.05, bscale=3), lit='#FFE0BC'); z = 0
    for i, (r, h, c, d) in enumerate(((1.35, .5, '#5E6468', '#8A9094'), (1.05, .42, '#8C7F70', '#B5A898'), (.82, .36, '#40464A', '#656C70'), (.6, .3, '#B7ADA0', '#D6CDC0'), (.36, .24, '#6A5A50', '#8E7C70'))):
        o = ball((.08 * (-1) ** i, 0, z + h), 1, rough('st' + str(i), c, d, 2.2, .3, .7, .02)); o.scale = (r, r * .9, h); z += h * 1.9
def pins():
    table('interior.exr', .5, 20, cam=(-.7, -9.5, 2.0), look=(0, .6, 1.4), lens=62, top=wood('#8A5A2A', '#C08A4C', '#E0B276', 1.2, .18)); w = M('pin', '#F6F3EC', .12, coat=1); r = M('pinr', '#D5202A', .2, coat=.8)
    for x, y in ((0, 0), (-.85, 1.3), (.85, 1.3), (-1.7, 2.6), (0, 2.6), (1.7, 2.6)):
        lathe(x, y, [(.27, 0, 0), (.38, .3, 0), (.5, .9, 0), (.42, 1.5, 0), (.24, 2.0, 0), (.22, 2.25, 0), (.3, 2.6, 0), (.26, 2.9, 0), (.03, 3.05, 0)], w, 80); [lathe(x, y, [(.243 + .01 * i, zz, 0), (.24 + .01 * i, zz + .08, 0)], r, 64) for i, zz in enumerate((2.0, 2.16))]
    ball((-1.9, -2.2, .9), .9, M('bowl', '#1E2FA8', .08, coat=1))
def pingball():
    table('courtyard.exr', .75, 100, cam=(-.9, -9, 3.4), look=(0, 0, 1.2), top=M('tt', '#0F6B4F', .5)); box(0, 0, .005, .12, 60, .01, ink('#F4F6EE')); wd = M('wd', '#D9A868', .45)
    def bat(c): lathe(0, 0, [(1.25, -.1, 0), (1.25, .1, 0), (1.2, .12, 0)], wd); lathe(0, 0, [(1.2, .1, 0), (1.2, .2, 0), (1.16, .22, 0)], M('rubb', c, .55)); slab(0, -1.75, .46, 1.4, .1, -.14, .14, wd, .05)
    put(group(lambda: bat('#D8321F')), (-.5, .8, 1.9), 1.15, .1, .35); ball((1.35, -.6, 1.9), .36, M('ppb', '#FFB01F', .3, coat=.3))
def plane_():
    photo('#3F8FDB', .8, 0, cam=(-.5, -9, 1.2), look=(.1, 0, 1.9), lens=58, exposure=.05); m = M('paper', '#FFFFFF', .8); me = bpy.data.meshes.new('pp'); v = [(2.4, 0, 0), (-1.8, -1.5, .25), (-1.8, -.18, .1), (-1.6, 0, -.75), (-1.8, .18, .1), (-1.8, 1.5, .25)]; me.from_pydata(v, [], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)]); o = add(me, m, (0, 0, 2)); o.rotation_euler = (.75, -.35, .35); random.seed(4); w = mat('cld', '#FFFFFF', 1)
    for _ in range(0): x, z = random.uniform(-14, 14), random.uniform(-7, -1.5); ball((x, 26 + random.uniform(-4, 4), z + 1.0 * math.sin(x * .5)), random.uniform(1, 2.6), w, .7)
    sun(4.4, 52, -58, '#FFF6E6', 2)
def lighthouse():
    photo('#1C2C60', 1.3, 0, cam=(0, -24, 2.4), look=(0, 0, 5.0), lens=56, exposure=.5); plane(0, 500, M('sea', '#0B1E33', .08, coat=1, bump=.35, bscale=1.3)); r = rough('rock', '#15171C', '#33363E', 1, 1); [ball((x, y, -.3), s, r, .6) for x, y, s in ((0, 0, 3.2), (2.6, .6, 2.0), (-2.5, .4, 1.8))]
    R = lambda z: 1.15 - .05 * z; cols = (M('lw', '#F2EFE8', .5), M('lr', '#C9281E', .5)); [lathe(0, 0, [(R(z), 1.4 + z, 0), (R(z + 1.1), 1.4 + z + 1.1, 0)], cols[int(round(z / 1.1)) % 2], 64) for z in [i * 1.1 for i in range(6)]]; lathe(0, 0, [(1.1, 8.0, 0), (1.1, 8.15, 0)], black()); lathe(0, 0, [(.6, 8.15, 0), (.6, 9.1, 0)], ink('#FFE3A0', 16), 32); lathe(0, 0, [(.8, 9.1, 0), (.1, 9.8, 0)], cols[1], 32)
    fog((60, 30, 26), (0, 6, 12), .012, '#9FB4FF', .6); spotlight((0, -.4, 8.6), (30, -6, 9), 90000, 9, '#FFE3A0', .1, .3); spotlight((0, -.4, 8.6), (-30, 4, 8.2), 90000, 9, '#FFE3A0', .1, .3); light(0, -1.5, 8.6, .4, '#FFE3A0', 200); random.seed(6); [ball((random.uniform(-40, 40), 80, random.uniform(8, 50)), .09, ink('#FFFFFF', 10)) for _ in range(70)]
def cups():
    table('courtyard.exr', .8, 300, cam=(-.9, -9, 4.2), look=(0, 0, .75), lens=45, top=wood('#7A4A2A', '#B47A46', '#DDA86C')); t = mat('tin', '#C9CCCE', .22, 1, brushed=True, bscale=24)
    def can(c): lathe(0, 0, [(.78, 0, 0), (.8, .04, 0), (.8, 1.7, 0), (.83, 1.74, 0), (.78, 1.76, 0), (.75, 1.6, 0), (.75, .2, 0)], t, 96); lathe(0, 0, [(.806, .3, 0), (.806, 1.4, 0)], M('wrap', c, .5)); [lathe(0, 0, [(.803, z, 0), (.82, z + .03, 0), (.803, z + .06, 0)], t) for z in (.16, 1.5)]
    put(group(lambda: can('#E8402C')), (-1.7, -.2, .82), math.pi / 2, 0, -.55); put(group(lambda: can('#2C7FD9')), (1.7, .5, .82), math.pi / 2, 0, .9); random.seed(2); pts = [(-1.25, .5, .8), (-.8, 1.3, .1), (-.2, .3, .04), (.1, -.7, .04), (.55, -.9, .04), (.65, -.1, .04), (.5, .9, .06), (.8, 1.7, .4), (1.1, 1.2, .8)]
    from mathutils.geometry import interpolate_bezier; P = [Vector(p) for p in pts]; out = [q for i in range(len(P) - 1) for q in interpolate_bezier(P[i], P[i] + (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]) / 6, P[i + 1] - (P[min(i + 2, len(P) - 1)] - P[i]) / 6, P[i + 1], 12)]; line([tuple(q) for q in out], .05, M('string', '#F1E7D0', .9), round_=True)
def ripple():
    photo('sunset.exr', .9, 30, cam=(0, -8, 3.0), look=(0, .3, .5), lens=62, sharp=(0, 0, .4), stop=1.8); N = 220; v = []; f = []
    for j in range(N):
        for i in range(N): x, y = (i / (N - 1) - .5) * 16, (j / (N - 1) - .35) * 16; r = math.hypot(x, y); v.append((x, y, .2 * math.cos(r * 4.6) * math.exp(-r * .42) * min(1, r * 1.5 + .2)))
    for j in range(N - 1):
        for i in range(N - 1): a = j * N + i; f.append((a, a + 1, a + N + 1, a + N))
    me = bpy.data.meshes.new('rip'); me.from_pydata(v, [], f); me.update(); m = M('watr', '#0E5A78', .03, coat=1); add(me, m, (0, 0, 0), smooth=True); ball((0, 0, 1.55), .26, clear('#CFEFFF'), 1.15); lathe(0, 0, [(.34, .02, 0), (.13, .22, 0), (.1, .5, 0), (.14, .72, 0), (.02, .86, 0)], m, 48); area((-4, 5, 5), (0, 0, 0), 3, 700, '#FFD9A8')
def dominoes():
    table('interior.exr', .5, 300, cam=(-7.4, -6.2, 3.2), look=(.1, .9, .9), lens=58, sharp=(-.9, -.6, 1), stop=1.8, top=M('dt', '#1E2A4A', .5)); w = M('dom', '#F3EFE4', .16, coat=.9); d = ink('#15161A')
    for i in range(9):
        lean = max(0, .95 - i * .2) if i < 5 else 0
        def one(): slab(0, 0, 1.0, 2.0, .1, -.15, .15, w, .05); bar(0, 0, .8, .03, .151, d); [disc(px, py, .085, .152, d, 24) for px, py in [((-.25, .25, 0, -.25, .25)[q], .5 + (.25, -.25, 0, -.25, .25)[q]) for q in range(1 + i % 5)] + [((-.25, .25, 0)[q], -.5 + (.25, -.25, 0)[q]) for q in range(1 + (i * 2) % 3)]]
        put(group(one), (-1.5 + i * .42 + .1 * lean, -1.8 + i * 1.0, 1.0 * math.cos(lean) + .15 * math.sin(lean)), math.pi / 2 - lean, 0, -.38)
def hourglass():
    table('interior.exr', .5, 10, cam=(-.7, -9, 2.3), look=(0, 0, 1.75), top=wood('#2A1A10', '#5A3A22', '#8A5E38')); b = brass(); g = clear(); s = ink('#F0A840', .55)
    for z in (0, 3.35): lathe(0, 0, [(1.02, z, 0), (1.05, z + .08, 0), (1.02, z + .2, 0)], b)
    for k in range(3): a = k * 2.094 + .5; line([(.9 * math.cos(a), .9 * math.sin(a), .15), (.9 * math.cos(a), .9 * math.sin(a), 3.4)], .09, b, round_=True)
    lathe(0, 0, [(.7, .2, 0), (.76, .6, 0), (.6, 1.2, 0), (.1, 1.75, 0), (.6, 2.35, 0), (.76, 2.95, 0), (.7, 3.35, 0)], g, 96); lathe(0, 0, [(.66, .22, 0), (.68, .5, 0), (.4, .75, 0), (.03, 1.1, 0)], s); lathe(0, 0, [(.05, 1.72, 0), (.5, 2.3, 0), (.58, 2.5, 0), (.2, 2.42, 0)], s); line([(0, 0, 1.75), (0, 0, 1.0)], .035, s, round_=True); warmrow()
def planet():
    photo('#020208', .15, 0, cam=(0, -12, 2.4), look=(0, 0, 0), lens=56); random.seed(7); m, n, l, b = nodes('pl'); tc = new(n, 'TexCoord'); mp = new(n, 'Mapping'); mp.inputs['Scale'].default_value = (.25, .25, 3.4); l.new(tc.outputs['Object'], mp.inputs[0]); t = new(n, 'TexNoise', Scale=1.5, Detail=6, Distortion=.4); l.new(mp.outputs[0], t.inputs['Vector']); r = ramp(n, (.3, '#7A3B5E'), (.5, '#E0875A'), (.7, '#F7D9A0')); l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .8
    def p():
        ball((0, 0, 0), 2.0, m)
        for i in range(40): q = 2.6 + i * .045; line(ringline(q, 0, 128), .03, M('ring' + str(i % 5), ('#E8C79A', '#B98A6A', '#F4E0BC', '#8A6452', '#D9AE82')[i % 5], .8), closed=True)
    put(group(p), (0, 0, 0), .35, .3, 0); sun(5, 62, -58, '#FFF2DC', .5); [ball((random.uniform(-30, 30), 50, random.uniform(-26, 22)), random.uniform(.04, .12), ink('#FFFFFF', 12)) for _ in range(140)]
def crystals():
    photo('#05030C', .3, 0, cam=(0, -9, 1.9), look=(0, 0, 1.5), lens=82, exposure=.4); plane(0, 60, rough('cavef', '#120E1C', '#2C2440', 2, 1)); box(0, 6, 4, 40, 1, 16, rough('cavew', '#0E0A18', '#241C38', 1, 1)); random.seed(11); c = mat('quartz', '#B98CFF', .08, trans=.85, ior=1.5, emit=.1)
    for i in range(17):
        h = random.uniform(.9, 3.3) * (1.1 if i < 5 else .6); a = random.uniform(-.55, .55); w_ = random.uniform(.2, .42); x = random.uniform(-.5, .5) if i < 5 else random.uniform(-2.3, 2.3); put(group(lambda: lathe(0, 0, [(w_ * .8, -.3, 0), (w_, h * .2, 0), (w_, h * .8, 0), (.02, h, 0)], c, 6)), (x, random.uniform(-.6, 1.2), 0), random.uniform(-.25, .25), a + x * .12)
    light(0, .4, .5, .6, '#A04DFF', 900); light(-2.4, -.5, 1.2, .5, '#4D7BFF', 120); area((3, -5, 5), (0, 0, 1), 1.5, 260, '#FFFFFF')
def monster():
    table('courtyard.exr', .6, 90, cam=(-.5, -9, 2.0), look=(0, 0, 1.55), top=paint('#6B3FA8', '#8258C4'), lit='#FFF0E0'); g = M('fur', '#39B54A', .8, bump=1.2, bscale=14); ball((0, 0, 1.5), 1.45, g, 1.04); random.seed(9)
    for i in range(900):
        a, t = random.uniform(0, 2 * math.pi), math.acos(random.uniform(-.9, .98)); N = Vector((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t) * 1.04)); p = N * 1.42 + Vector((0, 0, 1.5))
        if p.y < -1.0 and abs(p.x) < .8 and .8 < p.z < 2.6: continue
        line([tuple(p), tuple(p + N * .22 + Vector((0, 0, -.07)))], .05, g, round_=True)
    ball((0, -1.15, 1.95), .62, M('eye', '#FFFFFF', .05, coat=1)); ball((.03, -1.62, 1.95), .26, M('iris', '#FF8A12', .2, coat=1)); ball((.04, -1.8, 1.96), .13, M('pup', '#050505', .05, coat=1)); ball((0, -1.28, 1.02), .42, M('mouth', '#2A0A18', .6), .42); [lathe(x, -1.62, [(.07, 1.05, 0), (.01, 1.22, 0)], M('tooth', '#FFF8E8', .3), 12) for x in (-.18, .18)]; [put(group(lambda: lathe(0, 0, [(.17, 0, 0), (.02, .6, 0)], M('horn', '#FFD9A0', .4), 24)), (s * .75, 0, 2.7), 0, s * .5) for s in (-1, 1)]
def cubes():
    photo('#0A0A10', .5, 0, cam=(-6, -8, 6.4), look=(0, 0, .6), lens=70, exposure=.1); plane(0, 60, M('cf', '#0E0F14', .3, coat=.5)); random.seed(13); cs = ['#66FF00', '#FF3D7F', '#22C7FF', '#F4F4F0', '#FFB01F', '#3A3D48', '#3A3D48', '#23252E']
    for i in range(-5, 6):
        for j in range(-5, 6):
            c = random.choice(cs); h = random.choice((.3, .5, .8, 1.2, 1.9)) * (1.3 if c not in ('#3A3D48', '#23252E') else .7); o = slab(i * .86, j * .86, .78, .78, .08, 0, h, mat('cu' + c, c, .25, coat=.7, emit=.35 if c not in ('#3A3D48', '#23252E', '#F4F4F0') else 0), .05)
    area((-5, -3, 8), (0, 0, 0), 3, 800, '#FFFFFF'); area((5, 4, 5), (0, 0, 0), 2, 420, '#8FA8FF')
def plates():
    table('courtyard.exr', .7, 110, cam=(-1.0, -9, 3.4), look=(0, 0, 1.45), lens=66, top=paint('#1F4E4A', '#2F6F69')); g = mat('steelp', '#DCE2E6', .12, 1, brushed=True, bscale=30)
    for i, (a, x) in enumerate(((-.16, -.5), (.02, 0), (.2, .55))): put(group(lambda: lathe(0, 0, [(.02, 0, 0), (.95, 0, 0), (1.1, .05, 0), (1.62, .22, 0), (1.66, .25, 0), (1.6, .25, 0), (1.06, .1, 0), (.02, .06, 0)], g, 128)), (x, .5 + .55 * i - .8, 1.62), math.pi / 2 - .16, 0, a)
    for x in (-1.9, 1.9): box(x, 0, .12, .16, 2.4, .24, wood('#2A1208', '#5A2A14', '#8A4A26', 9))
def organ():
    table('interior.exr', .3, 60, cam=(0, -11, 3.2), look=(0, 0, 2.7), lens=66, sharp=(0, 0, 2.4), top=M('blk', '#15110E', .25, coat=.6)); g = mat('tin', '#D9C48A', .2, 1, brushed=True, bscale=20); w = wood('#2A1208', '#5A2A14', '#8A4A26', 9)
    for i in range(-4, 5): h = 5.0 - .42 * abs(i); x = i * .66; lathe(x, 0, [(.08, .75, 0), (.27, 1.35, 0), (.27, h, 0), (.23, h, 0)], g, 48); slab_ = box(x, -.27, 1.62, .3, .05, .2, M('mouthp', '#120C06', .8))
    box(0, 0, .4, 6.4, 1.3, .8, w); box(-3.3, 0, 2.0, .3, .9, 4.0, w); box(3.3, 0, 2.0, .3, .9, 4.0, w); warmrow(6, 5.2)
def springs():
    table('sunset.exr', .8, 150, cam=(-1.0, -9, 2.8), look=(0, 0, 1.5), lens=66, top=paint('#E8522E', '#F27A4E')); c = chrome()
    for x, r, n, h, y in ((-1.15, .72, 7, 2.3, .2), (.55, .9, 9, 3.1, .4), (1.75, .5, 8, 1.5, -.8)): line([(x + r * math.cos(2 * math.pi * i / 36), y + r * math.sin(2 * math.pi * i / 36), .1 + h * i / (36 * n)) for i in range(36 * n + 1)], .16 * r + .05, c, round_=True)
def kettle():
    table('courtyard.exr', .8, 30, cam=(-1.2, -9, 3.0), look=(0, 0, 1.45), lens=68, top=rough('tiles', '#C9D6D2', '#EFF4F0', 1.5, .1)); c = M('kett', '#D93A2B', .16, coat=.9); b = black()
    lathe(0, 0, [(1.15, 0, 0), (1.3, .1, 0), (1.34, .5, 0), (1.12, 1.25, 0), (.7, 1.62, 0), (.62, 1.68, 0)], c, 128); lathe(0, 0, [(.62, 1.68, 0), (.5, 1.84, 0), (.1, 1.94, 0), (.1, 2.04, 0), (.19, 2.14, 0), (.17, 2.28, 0), (.02, 2.32, 0)], b, 64)
    line([(1.15, 0, .7), (1.55, 0, .95), (1.72, 0, 1.45), (1.98, 0, 1.68)], .34, c, round_=True); line([(-1.05 * math.cos(t), 0, 1.42 + 1.35 * math.sin(t)) for t in [math.pi * i / 30 for i in range(31)]], .15, b, round_=True)
def joystick():
    table('interior.exr', .3, 0, cam=(-1.6, -9, 4.0), look=(0, 0, 1.15), lens=68, top=M('blk', '#121016', .2, coat=.6), rim=420, back='#7A5CFF'); body = M('cab', '#2B2F8F', .35, coat=.5)
    slab(0, 0, 4.2, 2.9, .4, 0, .9, body, .12); slab(0, 0, 3.9, 2.6, .32, .9, .95, M('paneln', '#111326', .5), .02); lathe(-.95, .1, [(.55, .95, 0), (.5, 1.05, 0), (.14, 1.12, 0)], black(), 64); line([(-.95, .1, 1.05), (-.72, .1, 2.2)], .2, chrome(), round_=True); ball((-.68, .1, 2.45), .46, M('balltop', '#F22F46', .08, coat=1))
    for x, y, c in ((.55, -.35, '#FFD12E'), (1.35, -.2, '#66FF00'), (.65, .5, '#22C7FF'), (1.45, .62, '#FF5FA2')): lathe(x, y, [(.34, .95, 0), (.34, 1.03, 0), (.28, 1.05, 0)], black(), 64); lathe(x, y, [(.26, 1.0, 0), (.26, 1.16, 0), (.2, 1.2, 0), (.02, 1.19, 0)], mat('btn' + c, c, .15, coat=.9, emit=.5), 64)
    bokeh([(-3, 10, 3.6, '#FF3D7F', 12), (-1.2, 12, 4.4, '#22C7FF', 10), (1.4, 11, 3.9, '#8E5BFF', 12), (3.1, 12, 4.6, '#FFB01F', 8)], .3)
def top():
    table('interior.exr', .5, 70, cam=(-1.0, -9, 3.0), look=(0, 0, 1.25), lens=66); cs = ('#F22F46', '#FFC21A', '#1E9E8A', '#F7F0DF', '#2B4FB8')
    def one():
        prof = [(.03, 0), (.3, .5), (.95, 1.15), (1.35, 1.55), (1.42, 1.75), (1.2, 1.98), (.6, 2.12), (.16, 2.16)]
        for k in range(len(prof) - 1): (a, z), (b, y) = prof[k], prof[k + 1]; lathe(0, 0, [(a, z, 0), (b, y, 0)], mat('tp' + str(k), cs[k % 5], .18, coat=.9), 96)
        lathe(0, 0, [(.16, 2.14, 0), (.12, 2.9, 0), (.2, 2.98, 0), (.18, 3.1, 0), (.02, 3.13, 0)], wood('#5A3A22', '#B98A5A', '#E0B880', 9), 32)
    put(group(one), (0, 0, .02), .1, .16, 0)
T = dict(plates=plates, organ=organ, springs=springs, kettle=kettle, joystick=joystick, top=top, trophy=trophy, mug=mug, lantern=lantern, bulb=bulb, bell=bell, oranges=oranges, bongos=bongos, bulbs=bulbs, cactus=cactus, chess=chess, neon=neon, hoop=hoop, cans=cans, vases=vases, lava=lava, vinyl=vinyl, bubbles=bubbles, rocket=rocket, cherries=cherries, disco=disco, stairs=stairs, mushrooms=mushrooms, columns=columns, stones=stones, pins=pins, pingball=pingball, plane=plane_, lighthouse=lighthouse, cups=cups, ripple=ripple, dominoes=dominoes, hourglass=hourglass, planet=planet, crystals=crystals, monster=monster, cubes=cubes)
if __name__ == '__main__':
    for n in sys.argv[1:] or T:
        reset()
        try: T[n](); go('c_' + n); print('MADE', n, flush=True)
        except Exception as e: print('LOST', n, repr(e), flush=True)
