# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""The pictures of the presets, as if photographed: a real thing in a real
place, with the light of that place and a lens that is sharp in one spot.
The light of the rooms and the sky comes from the small panoramas that are
part of Blender (CC0, from Poly Haven)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from units import *
LIGHT = os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world')

def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree
    return m, t.nodes, t.links, t.nodes['Principled BSDF']
def new(n, kind, **k):
    x = n.new('ShaderNode' + kind)
    for a, v in k.items():
        if hasattr(x, a): setattr(x, a, v)
        else: x.inputs[a.replace('_', ' ')].default_value = v
    return x
def ramp(n, *stops):
    r = n.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for q, (p, c) in zip(e, stops): q.position = p; q.color = srgb(c) if isinstance(c, str) else (c, c, c, 1)
    return r
def wood(dark='#3A2012', mid='#7A4A26', light_='#A9713F', planks=1.7, gloss=.38):
    """Boards with grain, worn a little."""
    m, n, l, b = nodes('wood'); tc = new(n, 'TexCoord'); sep = new(n, 'SeparateXYZ'); l.new(tc.outputs['Object'], sep.inputs[0])
    div = new(n, 'Math', operation='DIVIDE'); div.inputs[1].default_value = planks; l.new(sep.outputs[1], div.inputs[0])
    fl = new(n, 'Math', operation='FLOOR'); l.new(div.outputs[0], fl.inputs[0]); fr = new(n, 'Math', operation='FRACT'); l.new(div.outputs[0], fr.inputs[0])
    wn = new(n, 'TexWhiteNoise', noise_dimensions='1D'); l.new(fl.outputs[0], wn.inputs['W'])
    mp = new(n, 'Mapping'); mp.inputs['Scale'].default_value = (.16, 2.2, 1); l.new(tc.outputs['Object'], mp.inputs[0]); ad = new(n, 'VectorMath', operation='ADD'); sc = new(n, 'VectorMath', operation='SCALE'); sc.inputs['Scale'].default_value = 30; l.new(wn.outputs['Color'], sc.inputs[0]); l.new(mp.outputs[0], ad.inputs[0]); l.new(sc.outputs[0], ad.inputs[1])
    g = new(n, 'TexNoise', Scale=2.6, Detail=9, Roughness=.62, Distortion=.6); l.new(ad.outputs[0], g.inputs['Vector'])
    r = ramp(n, (.28, dark), (.5, mid), (.74, light_)); l.new(g.outputs[0], r.inputs[0])
    hue = new(n, 'HueSaturation'); mr = new(n, 'MapRange'); mr.inputs[3].default_value = .72; mr.inputs[4].default_value = 1.15; l.new(wn.outputs['Value'], mr.inputs[0]); l.new(mr.outputs[0], hue.inputs['Value']); l.new(r.outputs[0], hue.inputs['Color'])
    gap = ramp(n, (.0, 0.0), (.012, 1.0), (.988, 1.0), (1.0, 0.0)); l.new(fr.outputs[0], gap.inputs[0]); mix = new(n, 'Mix', data_type='RGBA', blend_type='MULTIPLY'); mix.inputs[0].default_value = .9; l.new(hue.outputs[0], mix.inputs[6]); l.new(gap.outputs[0], mix.inputs[7]); l.new(mix.outputs[2], b.inputs['Base Color'])
    bp = new(n, 'Bump', Strength=.25, Distance=.03); l.new(g.outputs[0], bp.inputs['Height']); l.new(bp.outputs[0], b.inputs['Normal']); rr_ = new(n, 'MapRange'); rr_.inputs[3].default_value = gloss + .2; rr_.inputs[4].default_value = gloss - .08; l.new(g.outputs[0], rr_.inputs[0]); l.new(rr_.outputs[0], b.inputs['Roughness'])
    return m
def rough(name, dark, light_, scale=3, bump=.4, gloss=.85, dist=.06):
    """Stone, sand, plaster, grass from far away: two shades and a grain."""
    m, n, l, b = nodes(name); tc = new(n, 'TexCoord'); a = new(n, 'TexNoise', Scale=scale, Detail=12, Roughness=.65); l.new(tc.outputs['Object'], a.inputs['Vector']); r = ramp(n, (.3, dark), (.7, light_)); l.new(a.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
    f = new(n, 'TexNoise', Scale=scale * 9, Detail=8); l.new(tc.outputs['Object'], f.inputs['Vector']); bp = new(n, 'Bump', Strength=bump, Distance=dist); l.new(f.outputs[0], bp.inputs['Height']); l.new(bp.outputs[0], b.inputs['Normal']); b.inputs['Roughness'].default_value = gloss
    return m
def photo(sky, power=1.0, turn=0, cam=(0, -9, 3), look=(0, 0, 1.2), lens=60, sharp=None, stop=1.4, look_='AgX - Medium High Contrast', exposure=0):
    """The room or sky around everything, and the camera. `sharp`: the point in focus."""
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = int(os.environ.get('SPP', '48')); s.cycles.use_denoising = True; s.cycles.max_bounces = 10; s.cycles.volume_bounces = 2; s.cycles.sample_clamp_indirect = 6; s.cycles.caustics_reflective = False; s.cycles.caustics_refractive = False
    s.render.resolution_x = s.render.resolution_y = int(os.environ.get('CP', '330')); s.render.resolution_percentage = 100; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGB'
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = look_; s.view_settings.exposure = exposure
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; n = w.node_tree.nodes; l = w.node_tree.links; bg = n['Background']; bg.inputs[1].default_value = power
    if sky.endswith('.exr'):
        e = n.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(os.path.join(LIGHT, sky)); mp = n.new('ShaderNodeMapping'); tc = n.new('ShaderNodeTexCoord'); mp.inputs['Rotation'].default_value[2] = math.radians(turn); l.new(tc.outputs['Generated'], mp.inputs[0]); l.new(mp.outputs[0], e.inputs[0]); l.new(e.outputs[0], bg.inputs[0])
    else: bg.inputs[0].default_value = srgb(sky)
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); bpy.context.collection.objects.link(o); s.camera = o; o.location = cam; o.rotation_euler = (Vector(look) - Vector(cam)).to_track_quat('-Z', 'Y').to_euler(); c.lens = lens; c.clip_end = 5000
    if sharp is not None: c.dof.use_dof = True; c.dof.aperture_fstop = stop / 10; c.dof.focus_distance = (Vector(sharp) - Vector(cam)).length
    return n, l, bg
def area(loc, to, size, e, col='#FFFFFF', y=None):
    d = bpy.data.lights.new('a', 'AREA'); d.energy = e; d.size = size; d.color = srgb(col)[:3]
    if y: d.shape = 'RECTANGLE'; d.size_y = y
    o = bpy.data.objects.new('a', d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False; return o
def spotlight(loc, to, e, angle=30, col='#FFFFFF', soft=.1, blend=.4):
    d = bpy.data.lights.new('s', 'SPOT'); d.energy = e; d.spot_size = math.radians(angle); d.spot_blend = blend; d.color = srgb(col)[:3]; d.shadow_soft_size = soft
    o = bpy.data.objects.new('s', d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
def sun(e, rx, rz, col='#FFFFFF', soft=1):
    d = bpy.data.lights.new('sun', 'SUN'); d.energy = e; d.angle = math.radians(soft); d.color = srgb(col)[:3]; o = bpy.data.objects.new('sun', d); bpy.context.collection.objects.link(o); o.rotation_euler = (math.radians(rx), 0, math.radians(rz)); return o
def box(x, y, z, w, d, h, m, rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); o = bpy.context.object; o.scale = (w, d, h); o.rotation_euler[2] = rot
    if m: o.data.materials.append(m)
    return o
def plane(z, size, m, y=0):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, y, z)); o = bpy.context.object; o.data.materials.append(m); return o
def ball(loc, r, m, sz=1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=64, ring_count=32); o = bpy.context.object; o.scale = (1, 1, sz); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o
def fog(size, loc, density, col='#FFFFFF', ani=.4):
    m = bpy.data.materials.new('fog'); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; n.clear(); o = n.new('ShaderNodeOutputMaterial'); v = n.new('ShaderNodeVolumePrincipled'); v.inputs['Density'].default_value = density; v.inputs['Color'].default_value = srgb(col); v.inputs['Anisotropy'].default_value = ani; l.new(v.outputs[0], o.inputs['Volume'])
    return box(*loc, *size, m)
def group(fn):
    a = set(bpy.data.objects); fn(); return [o for o in bpy.data.objects if o not in a and o.parent is None]
def put(objs, loc=(0, 0, 0), rx=0, ry=0, rz=0, k=1):
    e = bpy.data.objects.new('e', None); bpy.context.collection.objects.link(e)
    for o in objs: o.parent = e
    e.location = loc; e.rotation_euler = (rx, ry, rz); e.scale = (k, k, k); return e
chrome = lambda: mat('chrome', '#D9DBDD', .16, 1, wear=1)
brass = lambda: mat('brass', '#C9973F', .24, 1, wear=1)
black = lambda: mat('blackp', '#101112', .38, bump=.12, bscale=90, coat=.2)
def bokeh(pts, r=.16):
    for x, y, z, c, e in pts: ball((x, y, z), r, ink(c, e))

# ---- The places ----

def lead():
    """A studio microphone in its cradle, the room behind it out of focus."""
    photo('interior.exr', .55, 40, cam=(-1.2, -9.5, 2.2), look=(0, 0, 2.05), lens=92, sharp=(0, -.7, 2.4), stop=1.1)
    body = mat('mbody', '#9A9C9E', .34, 1, wear=1); dk = black(); ch = mat('mesh', '#77797C', .38, 1, wear=1)
    lathe(0, 0, [(.62, 0, 0), (.7, .06, 0), (.7, 1.35, 0), (.66, 1.42, 0)], body); lathe(0, 0, [(.72, 1.42, 0), (.72, 1.56, 0)], ch); lathe(0, 0, [(.71, .3, 0), (.715, .32, 0), (.71, .34, 0)], dk)
    sh = [(.68, 1.56), (.72, 1.8), (.72, 2.7), (.66, 3.0), (.48, 3.2), (.02, 3.3)]
    for k in range(40):
        a = k * 2 * math.pi / 40; line([(r * math.cos(a), r * math.sin(a), z) for r, z in sh], .024, ch, round_=True)
    for i in range(26):
        z = 1.6 + i * .064; r = .72
        for (r0, z0), (r1, z1) in zip(sh, sh[1:]):
            if z0 <= z <= z1: r = r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        line([(r * math.cos(t / 56 * 2 * math.pi), r * math.sin(t / 56 * 2 * math.pi), z) for t in range(56)], .02, ch, closed=True, round_=True)
    for a in (0, math.pi): line([(.75 * math.cos(a), -.02, 1.5), (.75 * math.cos(a), -.02, 3.0)], .07, ch, round_=True)
    lathe(0, 0, [(.6, 1.56, 0), (.62, 2.7, 0), (.4, 3.05, 0), (.1, 3.12, 0)], mat('gauze', '#141416', .7, .6)); ball((0, -.3, 2.35), .36, mat('caps', '#B88A3A', .35, 1), 1.25)
    for z in (.35, 1.2): line([(1.12 * math.cos(t / 56 * 2 * math.pi), 1.12 * math.sin(t / 56 * 2 * math.pi), z) for t in range(56)], .07, dk, closed=True, round_=True)
    for k in range(8):
        a = k * math.pi / 4; line([(1.1 * math.cos(a), 1.1 * math.sin(a), .35 if k % 2 else 1.2), (.7 * math.cos(a + .4), .7 * math.sin(a + .4), .78)], .03, mat('elastic', '#1A1A1A', .9), round_=True)
    line([(1.12, 0, .78), (1.7, .3, .6), (2.2, .8, -2)], .13, dk, round_=True)
    bokeh([(-2.6, 9, 3.6, '#FFB35A', 14), (2.4, 11, 1.4, '#66FF00', 4), (3.4, 10, 4.2, '#FFC98A', 9), (-3.6, 12, 1.2, '#7FB4FF', 5), (-.9, 12, 4.7, '#FFB35A', 8)], .17); area((-4, -4, 6), (0, 0, 2), 2, 420, '#FFE2C0'); area((4, 2, 4), (0, 0, 2), 1.4, 380, '#A9C8FF')
def afro():
    """A djembe on red earth, late in the day."""
    photo('sunset.exr', 1.1, 150, cam=(.4, -10, 2.0), look=(.1, 0, 1.85), lens=74, sharp=(0, -1, 2), stop=1.6); plane(0, 200, rough('earth', '#6B2F16', '#B5622F', .8, .9, .95, .12))
    w = wood('#2A0F06', '#7A3315', '#B35A2A', 9, .28); sk = rough('skin', '#D9B98A', '#F1E0C0', 1.6, .15, .5); g = rough('rope', '#C9B68E', '#EADDBB', 8, .4, .9)
    def d():
        lathe(0, 0, [(.86, 0, 0), (.84, .1, 0), (.62, .7, 0), (.5, 1.25, 0), (.56, 1.7, 0), (.95, 2.35, 0), (1.22, 3.0, 0), (1.25, 3.45, 0)], w, 128); lathe(0, 0, [(1.27, 3.2, 0), (1.31, 3.3, 0), (1.27, 3.4, 0)], mat('hoop', '#1C1512', .6)); lathe(0, 0, [(1.27, 3.42, 0), (1.27, 3.5, 0), (1.2, 3.54, 0), (.6, 3.5, 0)], sk)
        for i in range(30):
            a = i * 2 * math.pi / 30; line([(1.31 * math.cos(a), 1.31 * math.sin(a), 3.25), (.99 * math.cos(a + .1), .99 * math.sin(a + .1), 2.3), (.63 * math.cos(a + .2), .63 * math.sin(a + .2), 1.72)], .036, g, round_=True); line([(1.31 * math.cos(a), 1.31 * math.sin(a), 3.25), (.99 * math.cos(a - .1), .99 * math.sin(a - .1), 2.3), (.63 * math.cos(a - .2), .63 * math.sin(a - .2), 1.72)], .036, g, round_=True)
        lathe(0, 0, [(.6, 1.66, 0), (.66, 1.72, 0), (.61, 1.8, 0)], g)
    put(group(d), (0, 0, 0), .04, -.1); sun(3.4, 66, 62, '#FFB273', 2); area((-5, -6, 4), (0, 0, 2), 4, 120, '#BFD2FF')
def rap():
    """Right in front of a stage microphone, close enough to touch it."""
    photo('interior.exr', .16, 90, cam=(-.5, -6.2, 1.75), look=(.05, 0, 1.55), lens=78, sharp=(0, -1, 1.75), stop=1.0); ch = mat('mesh', '#A9ABAE', .3, 1, wear=1); dk = black()
    def mic():
        lathe(0, 0, [(.3, -3.6, 0), (.42, -.4, 0), (.56, -.05, 0)], dk); lathe(0, 0, [(.6, -.08, 0), (.66, 0, 0), (.6, .08, 0)], ch); R = .98
        for k in range(34):
            q = [(R * math.cos(t), R * math.sin(t)) for t in [(-.72 + 2.28 * i / 26) for i in range(27)]]; a = k * 2 * math.pi / 34; line([(x * math.cos(a), x * math.sin(a), .72 + z) for x, z in q], .03, ch, round_=True)
        for i in range(24):
            t = -.7 + 2.2 * i / 24; r = R * math.cos(t); line([(r * math.cos(u / 64 * 2 * math.pi), r * math.sin(u / 64 * 2 * math.pi), .72 + R * math.sin(t)) for u in range(64)], .026, ch, closed=True, round_=True)
        ball((0, 0, .72), .9, mat('foam', '#0C0C0D', .95, bump=.8, bscale=30)); lathe(0, 0, [(1.0, .62, 0), (1.03, .72, 0), (1.0, .82, 0)], ch)
    put(group(mic), (0, 0, .85), .36, .28); spotlight((-4, 5, 6), (0, 0, 1.6), 1700, 40, '#FF3A2E', .4); spotlight((4.5, 4, 5), (0, 0, 1.6), 1300, 40, '#4C7DFF', .4); area((-2.4, -5, 4.6), (0, 0, 1.6), 2.6, 520, '#FFF1E0'); area((3, -5, 1.6), (0, 0, 1.6), 2.4, 160, '#DDE6FF')
    bokeh([(-2.6, 13, 4.0, '#FF4B32', 16), (-1.2, 14, 4.4, '#FF4B32', 16), (.3, 14, 4.5, '#FFE3B8', 14), (1.8, 14, 4.4, '#6E93FF', 14), (3.1, 13, 4.0, '#6E93FF', 14), (-3.2, 13, 1.0, '#FF7A4A', 5), (3.4, 13, .7, '#6E93FF', 5)], .24)
def warm():
    """The valves of an old amplifier, glowing in the dark."""
    photo('interior.exr', .12, 200, cam=(-.8, -9, 2.7), look=(.1, .2, 1.45), lens=76, sharp=(-.2, -.6, 1.7), stop=1.1); plane(0, 60, wood('#1C0D06', '#4A2712', '#74431F'))
    box(0, .7, .35, 6.4, 3.4, .7, mat('chassis', '#8E8478', .3, 1, wear=1)); g = mat('tubeglass', '#FFFFFF', .03, trans=1, ior=1.12); plate = mat('getter', '#3B3C3E', .4, .9)
    for x, y, k in ((-1.5, 0, 1), (.2, 0, 1), (1.9, 0, 1), (-.7, 1.5, 1.15), (1.1, 1.5, 1.15)):
        lathe(x, y, [(.5 * k, .7, 0), (.5 * k, 1.0, 0), (.44 * k, 1.05, 0)], black()); lathe(x, y, [(.38 * k, 1.05, 0), (.47 * k, 1.35, 0), (.47 * k, 2.45 * k, 0), (.36 * k, 2.8 * k, 0), (.12, 2.95 * k, 0), (.02, 3.05 * k, 0)], g)
        for s in (-1, 1): box(x + s * .17 * k, y, 1.85 * k, .05, .36, 1.0, plate)
        for s in (-.07, .07): line([(x + s, y - .05, 1.2), (x + s, y - .05, 2.35 * k)], .045, ink('#FF7A1E', 60), round_=True)
        lathe(x, y, [(.3 * k, 1.18, 0), (.3 * k, 1.22, 0)], plate); lathe(x, y, [(.3 * k, 2.42 * k, 0), (.3 * k, 2.46 * k, 0)], plate); light(x, y - .1, 1.6 * k, .15, '#FF7A28', 46)
    area((-6, -3, 6), (0, 0, 1), 2, 70, '#9FB6D8')
def airy():
    """Above the clouds, in clear air."""
    n, l, bg = photo('#000000', 1, cam=(0, 0, 40), look=(0, 60, 36.5), lens=30, look_='AgX - Medium High Contrast', exposure=1.0)
    r = ramp(n, (.46, '#C4DFF2'), (.56, '#5FA6DC'), (.8, '#1B5FA8')); tc = n.new('ShaderNodeTexCoord'); sp = n.new('ShaderNodeSeparateXYZ'); mr = n.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1; l.new(tc.outputs['Generated'], sp.inputs[0]); l.new(sp.outputs[2], mr.inputs[0]); l.new(mr.outputs[0], r.inputs[0]); l.new(r.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1.15
    m = bpy.data.materials.new('cloud'); m.use_nodes = True; k = m.node_tree.nodes; q = m.node_tree.links; k.clear(); o = k.new('ShaderNodeOutputMaterial'); v = k.new('ShaderNodeVolumePrincipled'); v.inputs['Anisotropy'].default_value = .35; q.new(v.outputs[0], o.inputs['Volume'])
    tc = k.new('ShaderNodeTexCoord'); a = new(k, 'TexNoise', Scale=.022, Detail=10, Roughness=.56); q.new(tc.outputs['Object'], a.inputs['Vector']); h = k.new('ShaderNodeSeparateXYZ'); q.new(tc.outputs['Object'], h.inputs[0]); up = k.new('ShaderNodeMapRange'); up.inputs[1].default_value = -12; up.inputs[2].default_value = 15; up.inputs[3].default_value = .3; up.inputs[4].default_value = -.12; q.new(h.outputs[2], up.inputs[0])
    s = new(k, 'Math', operation='ADD'); q.new(a.outputs[0], s.inputs[0]); q.new(up.outputs[0], s.inputs[1]); d = k.new('ShaderNodeMapRange'); d.inputs[1].default_value = .55; d.inputs[2].default_value = .62; d.inputs[4].default_value = .9; q.new(s.outputs[0], d.inputs[0]); q.new(d.outputs[0], v.inputs['Density'])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 170, 16)); c = bpy.context.object; c.scale = (420, 330, 32); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); c.data.materials.append(m); sun(13, 58, -56, '#FFF3E0', 1); bpy.context.scene.cycles.volume_step_rate = 1.4; bpy.context.scene.cycles.volume_bounces = 9; bpy.context.scene.cycles.max_bounces = 14
def night():
    """Full moon over still water."""
    n, l, bg = photo('#0A1531', 1, cam=(0, 0, 3), look=(0, 60, 9.5), lens=40, exposure=.2); random.seed(4)
    ball((9, 220, 62), 11, ink('#FFF3D2', 2.4)); water = bpy.data.materials.new('sea'); water, k, q, b = nodes('sea'); b.inputs['Base Color'].default_value = srgb('#05101C'); b.inputs['Roughness'].default_value = .09; b.inputs['Specular IOR Level'].default_value = .9; tc = new(k, 'TexCoord'); mp = new(k, 'Mapping'); mp.inputs['Scale'].default_value = (.35, 1.1, 1); q.new(tc.outputs['Object'], mp.inputs[0]); t = new(k, 'TexNoise', Scale=.9, Detail=7, Roughness=.6); q.new(mp.outputs[0], t.inputs['Vector']); bp = new(k, 'Bump', Strength=.5, Distance=.5); q.new(t.outputs[0], bp.inputs['Height']); q.new(bp.outputs[0], b.inputs['Normal'])
    plane(0, 1600, water); hill = rough('hill', '#03060A', '#080D14', .1, .2, 1)
    for x, y, w, h in ((-70, 240, 95, 20), (60, 260, 120, 13), (-20, 290, 150, 26)): o = ball((x, y, -2), 1, hill); o.scale = (w, 20, h)
    for i in range(240): a = random.uniform(-1.1, 1.1); z = random.uniform(.06, 1.0); ball((700 * math.sin(a), 700 * math.cos(a), 700 * z), random.uniform(.5, 1.15), ink('#DDE6FF', random.choice((1.2, 2, 4))))
    for i in range(46): ball((random.uniform(-90, 90), 214, random.uniform(.6, 3.4)), .32, ink(random.choice(('#FFC070', '#FFD9A0', '#FFF0D0')), 16))
    o = light(9, 200, 60, 8, '#FFF0D0', 900000); area((0, -30, 40), (0, 60, 0), 40, 1500, '#5E7BB5')
def adlib():
    """Mountains, one behind the other, each a little fainter than the one before."""
    n, l, bg = photo('#000000', 1, cam=(0, 0, 9), look=(0, 60, 11.2), lens=44, exposure=.1); r = ramp(n, (.5, '#FFE6C4'), (.57, '#F3C6A4'), (.68, '#7FA6C6')); tc = n.new('ShaderNodeTexCoord'); sp = n.new('ShaderNodeSeparateXYZ'); mr = n.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1; l.new(tc.outputs['Generated'], sp.inputs[0]); l.new(sp.outputs[2], mr.inputs[0]); l.new(mr.outputs[0], r.inputs[0]); l.new(r.outputs[0], bg.inputs[0])
    from mathutils import noise
    for i in range(7):
        y0 = 26 * 1.62 ** i; wide = y0 * 1.3; N = 260; D = 26; v = []; f = []; share = i / 6
        for j in range(D):
            for k in range(N):
                x = (k / (N - 1) - .5) * wide; t = j / (D - 1); ridge = noise.fractal(Vector((x / y0 * 5 + i * 7.3, i * 3.1, 0)), 1, 2, 7) * .5 + noise.fractal(Vector((x / y0 * 1.6 + i * 2, i, 5)), 1, 2, 3); top = y0 * (.10 + .035 * i / 2 + .075 * ridge); z = top * (1 - (2 * t - 1) ** 2) + noise.fractal(Vector((x / y0 * 14, t * 4, i)), 1, 2, 5) * y0 * .012; v.append((x, y0 + (t - .5) * y0 * .4, z))
        for j in range(D - 1):
            for k in range(N - 1): a = j * N + k; f.append((a, a + 1, a + N + 1, a + N))
        me = bpy.data.meshes.new('m'); me.from_pydata(v, [], f); me.update(); m = rough(f'm{i}', '#0F1812', '#27331F', 2.5 / y0 * 20, .5, 1, y0 * .006); add(me, m, smooth=True)
        # The air between: every ridge is a little more of the colour of the sky, and more so down in its valley.
        k = m.node_tree.nodes; q = m.node_tree.links; em = new(k, 'Emission'); em.inputs[0].default_value = srgb('#E9BE9C'); em.inputs[1].default_value = .8; mx = new(k, 'MixShader'); tc = new(k, 'TexCoord'); sp = new(k, 'SeparateXYZ'); q.new(tc.outputs['Object'], sp.inputs[0]); mr = new(k, 'MapRange'); mr.inputs[1].default_value = y0 * .01; mr.inputs[2].default_value = y0 * .17; mr.inputs[3].default_value = min(.97, .34 + .62 * share); mr.inputs[4].default_value = .04 + .72 * share; q.new(sp.outputs[2], mr.inputs[0]); q.new(mr.outputs[0], mx.inputs[0]); q.new(k['Principled BSDF'].outputs[0], mx.inputs[1]); q.new(em.outputs[0], mx.inputs[2]); q.new(mx.outputs[0], k['Material Output'].inputs[0])
    sun(4, 70, -48, '#FFD2A0', 1.5); plane(-1, 2000, rough('low', '#2A3428', '#46503C', .02))
def mega():
    """A megaphone on a wall in the street."""
    photo('city.exr', 1.0, 300, cam=(-2.4, -9.4, 2.7), look=(.05, 0, 1.75), lens=78, sharp=(-.5, -1.0, 1.9), stop=1.3); box(0, .6, -.55, 40, 3.4, 1.1, rough('wall', '#6C6A66', '#A5A29B', 1.2, .8, .95)); w = mat('mw', '#EDEBE4', .38, bump=.05, bscale=30, coat=.2); rd = mat('mr', '#B5241A', .34, wear=1, bscale=20, coat=.35); dk = black()
    def m():
        lathe(0, 0, [(.36, -1.3, 0), (.42, -.5, 0), (.6, .3, 0), (.95, 1.15, 0), (1.42, 1.7, 0), (1.5, 1.74, 0), (1.47, 1.8, 0), (1.34, 1.7, 0), (.86, 1.12, 0), (.5, .4, 0), (.2, .1, 0)], w, 128); line([(1.47 * math.cos(t / 96 * 2 * math.pi), 1.47 * math.sin(t / 96 * 2 * math.pi), 1.76) for t in range(96)], .16, rd, closed=True, round_=True); lathe(0, 0, [(.2, .1, 0), (.34, .5, 0), (.3, .9, 0), (.1, .95, 0)], w, 64); lathe(0, 0, [(.5, -1.75, 0), (.54, -1.6, 0), (.52, -1.0, 0), (.42, -.86, 0)], rd, 64); lathe(0, 0, [(.3, -1.9, 0), (.44, -1.86, 0), (.46, -1.74, 0)], dk, 64)
        line([(-.44, 0, -.95), (-1.25, 0, -.85)], .3, rd, round_=True); line([(-1.1, 0, -.86), (-1.5, 0, -.8)], .27, dk, round_=True); line([(-.7, .0, -.72), (-.86, 0, -.6)], .12, dk, round_=True)
    put(group(m), (.1, .3, 1.55), 1.42, 0, .34); area((-5, -6, 7), (0, 0, 1.5), 3, 500, '#FFF0DA'); sun(2.0, 52, -50, '#FFE6C0', 3)
def hook():
    """A road into a wide open plain."""
    n, l, bg = photo('sunrise.exr', 1.15, 95, cam=(0, 0, 2.0), look=(0, 60, 4.2), lens=22, exposure=.1); plane(0, 3000, rough('plain', '#6E5A38', '#B69A62', .12, 1, 1, .4)); box(0, 700, .02, 7, 1500, .04, rough('road', '#2C2D2F', '#45464A', .9, .5, .7))
    for i in range(80): box(0, 5 + i * 9, .045, .16, 3.4, .012, ink('#E9E2CC'))
    for s in (-3.2, 3.2): box(s, 700, .045, .12, 1500, .012, ink('#DAD5C4'))
    for x, y, w, h in ((-420, 1300, 380, 62), (300, 1500, 520, 84), (900, 1300, 400, 50), (-1000, 1400, 450, 70)): o = ball((x, y, -4), 1, rough('far', '#5B5F78', '#7C7E92', .004, .3, 1)); o.scale = (w, 60, h)
    random.seed(5)
    for i in range(420): x = random.choice((-1, 1)) * random.uniform(4.5, 70); y = random.uniform(5, 150); r = random.uniform(.08, .26); ball((x, y, r * .4), r, rough('bush', '#4C4A22', '#8A8240', 3, 1, 1), .7)
    sun(4.2, 78, 60, '#FFC98C', 1.2)
def choir():
    """The nave of a great church, with light through the windows."""
    photo('#FFE7C8', .05, cam=(0, -13, 2.2), look=(0, 14, 6.4), lens=23, exposure=-.75, look_='AgX - High Contrast'); st = rough('stone', '#8C8272', '#CDBFA6', .7, .5, .85); fl = rough('floor', '#5D5243', '#8E8169', .5, .15, .3); plane(0, 200, fl)
    def ribs(y):
        for s in (-1, 1):
            lathe(s * 5.2, y, [(.95, 0, 0), (.95, .3, 0), (.72, .5, 0), (.62, .7, 0), (.62, 7.2, 0), (.8, 7.5, 0), (.9, 7.9, 0)], st, 40)
            for a in range(8): line([(s * 5.2 + .64 * math.cos(a * .785), y + .64 * math.sin(a * .785), .6), (s * 5.2 + .64 * math.cos(a * .785), y + .64 * math.sin(a * .785), 7.4)], .2, st, round_=True)
            line([(s * 5.2, y, 7.7)] + [(s * 5.2 * math.cos(t) - 0, y, 7.7 + 6.2 * math.sin(t)) for t in [i / 16 * 1.5708 for i in range(17)]], .42, st, round_=True)
            line([(s * 5.2 * math.cos(t), y + 5 * (1 - math.cos(t) ** 1), 7.7 + 6.2 * math.sin(t)) for t in [i / 16 * 1.5708 for i in range(17)]], .26, st, round_=True); line([(s * 5.2 * math.cos(t), y - 5 * (1 - math.cos(t) ** 1), 7.7 + 6.2 * math.sin(t)) for t in [i / 16 * 1.5708 for i in range(17)]], .26, st, round_=True)
    for i in range(7): ribs(-6 + i * 5)
    v = []; f = []; N = 24
    for y in (-14, 34):
        for i in range(N + 1): t = math.pi * i / N; v.append((5.4 * math.cos(t), y, 7.7 + 6.45 * math.sin(t)))
    for i in range(N): f.append((i, i + 1, N + 2 + i, N + 1 + i))
    me = bpy.data.meshes.new('vault'); me.from_pydata(v, [], f); me.update(); add(me, st, smooth=True)
    for s in (-1, 1):
        for i in range(8): y = -8.5 + i * 5; box(s * 8.4, y, 1.4, .5, 5, 2.8, st); box(s * 8.4, y, 12, .5, 5, 5, st); box(s * 8.4, y + 2.1, 6, .5, .9, 8, st); box(s * 8.4, y - 2.1, 6, .5, .9, 8, st)
    box(0, 34.3, 8, 18, .5, 18, st); col = ('#FFB24A', '#4C7BFF', '#FF5A5A', '#FFE08A')
    for k in range(3): x = (k - 1) * 2.5; box(x, 33.9, 7 + (2.0 if k == 1 else .8), 1.5, .1, 6.5 if k == 1 else 5, ink(('#7FA2FF', '#FFE3A6', '#7FA2FF')[k], 14))
    for s in (-1, 1):
        for i in range(9): box(s * 2.6, -3 + i * 2.1, .55, 3.0, .5, .12, wood('#1E0F07', '#4A2A15', '#6B4122')); box(s * 2.6, -2.8 + i * 2.1, .95, 3.0, .1, .9, wood('#1E0F07', '#4A2A15', '#6B4122'))
    sun(26, 57, 78, '#FFDDA6', .6); area((-11, 10, 7), (0, 10, 5), 8, 1500, '#FFE2B8', 40); area((0, 30, 9), (0, 0, 4), 5, 1400, '#FFE9C8'); fog((17, 48, 15), (0, 10, 7.3), .009, '#FFF1DC', .5)
def stadium():
    """A full stadium under floodlights, seen from the stand."""
    photo('#060B18', .5, cam=(-16, -86, 37), look=(0, 4, 5), lens=24, exposure=-.55, look_='AgX - High Contrast'); random.seed(9); m, k, q, b = nodes('grass'); tc = new(k, 'TexCoord'); sp = new(k, 'SeparateXYZ'); q.new(tc.outputs['Object'], sp.inputs[0]); w = new(k, 'Math', operation='PINGPONG'); w.inputs[1].default_value = 5; q.new(sp.outputs[0], w.inputs[0]); r = ramp(k, (.49, '#1F5A1B'), (.51, '#2B7422')); dv = new(k, 'Math', operation='DIVIDE'); dv.inputs[1].default_value = 5; q.new(w.outputs[0], dv.inputs[0]); q.new(dv.outputs[0], r.inputs[0]); r.color_ramp.interpolation = 'CONSTANT'; q.new(r.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .9; box(0, 0, 0, 104, 66, .1, m)
    wl = ink('#F2F6EE')
    for x, y, a, b_ in ((0, 33, 104, .4), (0, -33, 104, .4), (-52, 0, .4, 66), (52, 0, .4, 66), (0, 0, .4, 66)): bar(x, y, a, b_, .07, wl)
    line([(9 * math.cos(t / 60 * 2 * math.pi), 9 * math.sin(t / 60 * 2 * math.pi), .08) for t in range(60)], .4, wl, closed=True); plane(-.2, 400, rough('track', '#4A2A22', '#6A3A2E', .2))
    conc = rough('conc', '#3C4048', '#5A5F68', .3, .3, .9); v = []; f = []; N = 120; rows = 30; prof = []
    for j in range(rows): prof += [(j * 1.25, j * .82), (j * 1.25, (j + 1) * .82)]
    for d, z in prof:
        for i in range(N): t = 2 * math.pi * i / N; e = .42; c, s = math.cos(t), math.sin(t); v.append(((64 + d) * math.copysign(abs(c) ** e, c), (44 + d) * math.copysign(abs(s) ** e, s), z + 1.5))
    P = len(prof)
    for j in range(P - 1):
        for i in range(N): a = j * N + i; b2 = j * N + (i + 1) % N; f.append((a, b2, b2 + N, a + N))
    me = bpy.data.meshes.new('stand'); me.from_pydata(v, [], f); me.update(); add(me, conc)
    v = {c: [] for c in ('#E8E8EA', '#C93A34', '#2F5FC4', '#E9C24A', '#1D1F24', '#66FF00', '#C98B62')}
    for n_ in range(26000):
        j = random.randrange(rows); t = random.uniform(0, 2 * math.pi); c, s = math.cos(t), math.sin(t); d = j * 1.25 + .6; v[random.choice(list(v))].append(((64 + d) * math.copysign(abs(c) ** .42, c), (44 + d) * math.copysign(abs(s) ** .42, s), j * .82 + 2.7))
    for c, pts in v.items():
        vv = []; ff = []
        for x, y, z in pts: k0 = len(vv); vv += [(x - .3, y, z - .4), (x + .3, y, z - .4), (x + .22, y + .1, z + .6), (x - .22, y + .1, z + .6), (x, y - .3, z), (x, y + .3, z)]; ff += [(k0, k0 + 1, k0 + 2, k0 + 3), (k0 + 4, k0 + 1, k0 + 2), (k0 + 5, k0, k0 + 3)]
        me = bpy.data.meshes.new('crowd'); me.from_pydata(vv, [], ff); me.update(); add(me, mat('p' + c, c, .9))
    for x in (-88, -34, 34, 88):
        y = 92 if abs(x) < 60 else 62; line([(x, y, 20), (x, y, 47)], 1, conc, round_=True)
        for i in range(5):
            for j in range(3): ball((x - 4 + i * 2, y - .8, 45 + j * 2), .8, ink('#FFFBEA', 34))
        spotlight((x, y, 48), (0, -4, 0), 900000, 80, '#F4F8FF', 2)
    area((0, -90, 60), (0, 10, 0), 60, 60000, '#BFD0FF'); fog((280, 260, 70), (0, 20, 35), .0005, '#DCE8FF', .6)
def dark():
    """An old empty room, with light through one open door."""
    photo('#0A0C12', .05, cam=(-2.6, -11.5, 2.6), look=(.5, 4, 2.4), lens=33, exposure=.4); wall = rough('plaster', '#4B463E', '#7B7467', .6, .7, .95); fl = wood('#15100C', '#3A2C20', '#5A4632', 1.1, .3); plane(0, 60, fl)
    box(-6, 0, 4, .3, 30, 9, wall); box(6.5, 0, 4, .3, 30, 9, wall); box(0, 0, 8.4, 20, 30, .3, wall); box(-2.75, 6, 4, 6.4, .35, 9, wall); box(4.9, 6, 4, 4.4, .35, 9, wall); box(1.55, 6, 7.0, 2.3, .35, 4.2, wall); dw = wood('#1D130C', '#46301F', '#64472E', 5, .4)
    for x in (.42, 2.7): box(x, 5.8, 2.45, .22, .3, 4.95, dw)
    box(1.56, 5.8, 4.98, 2.5, .3, .22, dw); box(3.3, 4.95, 2.4, .12, 2.1, 4.7, dw, .5); box(1.55, 14, 4, 12, .2, 9, ink('#FFD9A0', 3)); area((1.55, 9, 3.4), (.4, -2, .4), 2.4, 1500, '#FFC98A', 4.4); fog((12, 30, 8.2), (.2, 0, 4.1), .035, '#FFE6C8', .6)
    def chair():
        for x, y, h in ((-.6, -.6, 1.4), (.6, -.6, 1.4), (-.6, .6, 3.1), (.6, .6, 3.1)): box(x, y, h / 2, .12, .12, h, dw)
        box(0, 0, 1.45, 1.4, 1.4, .12, dw); box(0, .6, 2.9, 1.3, .1, .35, dw); box(0, .6, 2.3, 1.3, .1, .25, dw)
    put(group(chair), (.1, 1.4, 0), 0, 0, 2.6)
def under():
    """Under the surface of the sea, looking up at the light."""
    n, l, bg = photo('#0A5F86', .42, cam=(0, 0, 0), look=(0, 26, 7.5), lens=24, exposure=.35); r = ramp(n, (.4, '#01202F'), (.55, '#0A668C'), (.8, '#5FD0E6')); tc = n.new('ShaderNodeTexCoord'); sp = n.new('ShaderNodeSeparateXYZ'); mr = n.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1; l.new(tc.outputs['Generated'], sp.inputs[0]); l.new(sp.outputs[2], mr.inputs[0]); l.new(mr.outputs[0], r.inputs[0]); l.new(r.outputs[0], bg.inputs[0])
    m = bpy.data.materials.new('surface'); m.use_nodes = True; k = m.node_tree.nodes; q = m.node_tree.links; k.clear(); o = k.new('ShaderNodeOutputMaterial'); e = k.new('ShaderNodeEmission'); q.new(e.outputs[0], o.inputs[0]); tc = k.new('ShaderNodeTexCoord'); w = new(k, 'TexNoise', Scale=.35, Detail=5); q.new(tc.outputs['Object'], w.inputs['Vector']); add_ = new(k, 'VectorMath', operation='ADD'); sc = new(k, 'VectorMath', operation='SCALE'); sc.inputs['Scale'].default_value = 3.2; q.new(w.outputs['Color'], sc.inputs[0]); q.new(tc.outputs['Object'], add_.inputs[0]); q.new(sc.outputs[0], add_.inputs[1])
    vo = new(k, 'TexVoronoi', feature='DISTANCE_TO_EDGE', Scale=.75); q.new(add_.outputs[0], vo.inputs['Vector']); r = ramp(k, (.0, '#E4FBFF'), (.14, '#5FC4DA'), (.4, '#1B86AA'), (.9, '#0C6186')); q.new(vo.outputs[0], r.inputs[0]); q.new(r.outputs[0], e.inputs[0]); dist = new(k, 'VectorMath', operation='LENGTH'); mp = new(k, 'Mapping'); mp.inputs['Location'].default_value = (0, -9, 0); q.new(tc.outputs['Object'], mp.inputs[0]); q.new(mp.outputs[0], dist.inputs[0]); fall = k.new('ShaderNodeMapRange'); fall.inputs[1].default_value = 0; fall.inputs[2].default_value = 34; fall.inputs[3].default_value = 9; fall.inputs[4].default_value = .35; q.new(dist.outputs['Value'], fall.inputs[0]); q.new(fall.outputs[0], e.inputs[1])
    bpy.ops.mesh.primitive_plane_add(size=300, location=(0, 60, 12)); bpy.context.object.data.materials.append(m); random.seed(3)
    for i in range(16): x = random.uniform(-6, 6); y = random.uniform(8, 20); spotlight((x + 1.5, y + 2, 11.6), (x * 1.5 - 1, y - 3, -14), 42000, random.uniform(3, 8), '#CFF8FF', .1, .8)
    fog((90, 90, 24), (0, 36, -.2), .03, '#7FD8EA', .75); bub = mat('bub', '#FFFFFF', .02, trans=1, ior=.78)
    for i in range(70): t = random.random(); ball((-1.6 + random.gauss(0, .5) + 1.2 * t, 7 + random.uniform(-1, 1), -2.4 + 7.5 * t), random.uniform(.04, .17) * (1 + t), bub)
    s = rough('sandbed', '#2D5A5E', '#5E8D84', .3, .6, 1); plane(-9, 200, s, 60)
def radio():
    """An old radio on a sideboard, in the evening."""
    photo('interior.exr', .5, 120, cam=(-2.2, -9.6, 3.0), look=(.1, 0, 1.55), lens=70, sharp=(-.3, -1.1, 1.6), stop=1.2); plane(0, 60, wood('#23110A', '#5C3119', '#8A5229')); case = wood('#3A1A0B', '#7B3F1C', '#A8632F', 9, .22); cl = rough('cloth', '#7A6440', '#B59A66', 20, 1.2, .95)
    def r():
        slab(0, 0, 5.2, 3.1, .5, -1.6, 0, case, .16); slab(-1.0, .15, 2.5, 2.2, .3, -.1, .05, cl, .02); frame(-1.0, .15, 2.5, 2.2, .3, .07, 0, .09, brass(), .03)
        for i in range(7): bar(-1.9 + i * .3, .15, .045, 2.15, .07, brass(), 0, .05)
        slab(1.3, .62, 1.75, 1.25, .08, -.05, .05, mat('dial', '#FFE2A0', .5, emit=1.5), .02); frame(1.3, .62, 1.75, 1.25, .08, .07, 0, .11, brass(), .03)
        for i in range(12): bar(.55 + i * .137, .85, .018, .16 if i % 3 else .28, .075, ink('#3A2408'))
        for i in range(9): bar(.6 + i * .17, .45, .1, .05, .075, ink('#5A3A14'))
        bar(1.52, .62, .03, 1.12, .085, ink('#C22B12')); knob(.8, -.75, .34, .4, 'bakelite', cap='#D8B26A'); knob(1.8, -.75, .34, .7, 'bakelite', cap='#D8B26A')
        for x in (-2, 2): lathe(x, -1.55, [(.18, -.6, 0), (.18, -.3, 0)], black())
    put(group(r), (0, 0, 1.6), math.pi / 2, 0, .16); line([(1.7, .8, 3.1), (2.9, 1.2, 6.4)], .05, chrome(), round_=True); bokeh([(-3.4, 10, 4.4, '#FFB45E', 26), (3.6, 12, 3.4, '#FFC98A', 9), (1.9, 13, 4.9, '#FFB45E', 7)], .4); area((-5, -4, 6), (0, 0, 1.5), 2, 420, '#FFD9AE'); area((6, 1, 4), (0, 0, 1.5), 1.4, 180, '#9DB8E8')
def phone():
    """A telephone on a desk, with its receiver lying on it."""
    photo('interior.exr', .6, 300, cam=(-2.6, -9.2, 4.3), look=(0, 0, 1.0), lens=72, sharp=(-.2, -1.0, 1.4), stop=1.4); plane(0, 60, wood('#2C170C', '#6A3E20', '#96602F')); bk = mat('bakel', '#0B0B0C', .16, coat=.8, wear=1); ch = chrome(); iv = mat('ivory', '#EFE8D6', .35)
    v = []; f = []; rings = [(1.9, 1.75, 0), (1.92, 1.77, .12), (1.8, 1.62, .3), (1.5, 1.3, .8), (1.22, .98, 1.35), (1.12, .8, 1.6), (1.02, .7, 1.68)]; N = 72
    for a, b, z in rings:
        for i in range(N): t = 2 * math.pi * i / N; c, s = math.cos(t), math.sin(t); v.append((a * math.copysign(abs(c) ** .45, c), b * math.copysign(abs(s) ** .45, s) + z * .22, z))
    for j in range(len(rings) - 1):
        for i in range(N): a = j * N + i; b = j * N + (i + 1) % N; f.append((a, b, b + N, a + N))
    f.append(tuple(range((len(rings) - 1) * N, len(rings) * N))); me = bpy.data.meshes.new('ph'); me.from_pydata(v, [], f); me.update(); o = add(me, bk, smooth=True); sub = o.modifiers.new('s', 'SUBSURF'); sub.levels = sub.render_levels = 2
    def dial():
        lathe(0, 0, [(1.02, 0, 0), (1.05, .06, 0), (1.0, .12, 0), (.95, .12, 0)], ch); lathe(0, 0, [(.95, .06, 0), (.5, .07, 0)], iv); lathe(0, 0, [(.42, .05, 0), (.42, .2, 0), (.36, .24, 0)], iv, 64); wheel = mat('wheel', '#17181A', .2, .3, coat=.6)
        for i in range(10):
            t = math.radians(65 + i * 29); x, y = .69 * math.cos(t), .69 * math.sin(t); lathe(x, y, [(.135, .1, 0), (.135, .16, 0), (.175, .16, 0), (.175, .1, 0)], ch, 40); text(str((i + 1) % 10), x, y, .17, '#151515', font('playfairdisplay/*.ttf') if False else bpy.data.fonts.load('<builtin>'), .075)
        lathe(0, 0, [(.95, .1, 0), (.95, .17, 0), (.89, .17, 0), (.89, .1, 0)], wheel, 96); lathe(0, 0, [(.52, .1, 0), (.52, .17, 0), (.43, .17, 0), (.43, .1, 0)], wheel, 96); line([(.72 * math.cos(-.45), .72 * math.sin(-.45), .16), (.98 * math.cos(-.55), .98 * math.sin(-.55), .2)], .07, ch, round_=True)
    put(group(dial), (0, -1.02, .96), .86); 
    for s in (-1, 1): line([(s * .75, .1, 1.6), (s * .75, .1, 2.0), (s * .75, -.15, 2.12)], .16, bk, round_=True); line([(s * .75, .75, 1.6), (s * .75, .75, 2.0), (s * .75, .95, 2.12)], .16, bk, round_=True)
    def hand():
        line([(-1.75, 0, -.2), (-1.55, 0, .16), (-1.1, 0, .36), (0, 0, .42), (1.1, 0, .36), (1.55, 0, .16), (1.75, 0, -.2)], .42, bk, round_=True)
        for s in (-1, 1): put(group(lambda: lathe(0, 0, [(.62, -.32, 0), (.66, -.22, 0), (.6, .0, 0), (.36, .3, 0), (.2, .36, 0)], bk, 64)), (s * 1.78, 0, -.22), 0, s * .28)
    put(group(hand), (0, .42, 2.28)); line([(-1.9, .5, 1.7)] + [(-2.0 - .5 * math.sin(i / 40 * math.pi) + .1 * math.cos(i * 1.3), .5 + i * .035 + .1 * math.sin(i * 1.3), 1.7 * (1 - i / 40) ** 1.5 + .08) for i in range(41)] , .07, bk, round_=True)
    bokeh([(3.2, 11, 5.2, '#FFC27A', 22), (-3.6, 12, 4.4, '#FFE0B0', 8)], .5); area((-5, -3, 6), (0, 0, 1), 1.8, 520, '#FFE1BC'); area((5, 3, 5), (0, 0, 1), 1.6, 300, '#A8C2F0')
def tape():
    """A cassette on a wooden table, beside its box."""
    photo('courtyard.exr', .8, 60, cam=(-1.6, -7.6, 6.4), look=(.05, .1, .1), lens=74, sharp=(-.2, -.3, .3), stop=1.3); plane(0, 60, wood('#3A2414', '#7E5530', '#B58654')); sh = mat('shell', '#1B1C1E', .32, bump=.08, bscale=60, coat=.15); lab = rough('paper', '#DCCDA8', '#F1E7CC', 1.5, .1, .9); clear = mat('clear', '#FFFFFF', .05, trans=1, ior=1.2)
    def t():
        slab(0, 0, 4.0, 2.55, .16, 0, .42, sh, .05); slab(0, .22, 3.5, 1.62, .1, .3, .435, lab, .005); bar(0, .83, 3.3, .05, .442, ink('#B5241A')); bar(0, .7, 3.3, .05, .442, ink('#E08A1E')); bar(0, .57, 3.3, .05, .442, ink('#E9B93A'))
        for i in range(2): bar(-.1, .98 - i * 0 - .0, 2.7, .012, .442, ink('#8A7B5C'))
        slab(0, .02, 2.35, .78, .36, .3, .45, mat('tw', '#0C0C0D', .3), .01); wh = mat('hub', '#EDE9DE', .4)
        for x in (-.72, .72):
            lathe(x, .02, [(.27, .43, 0), (.27, .49, 0), (.17, .49, 0), (.17, .44, 0)], wh, 40)
            for a in range(6): bar(x + .13 * math.cos(a * 1.047), .02 + .13 * math.sin(a * 1.047), .08, .045, .485, wh, a * 1.047, .02)
        lathe(-.3, .02, [(.32, .44, 0), (.3, .455, 0)], mat('band', '#3A2215', .3), 40); slab(0, -1.02, 2.7, .46, .06, .3, .5, sh, .03)
        for x in (-1.8, 1.8):
            for y in (-1.08, 1.08): screw(x, y, .075).__class__ if False else lathe(x, y, [(.08, .42, 0), (.08, .435, 0), (.05, .44, 0)], chrome(), 24)
    put(group(t), (-.1, -.25, 0), 0, 0, .22); 
    def b(): slab(0, 0, 4.4, 2.9, .06, 0, .62, clear, .02); slab(0, 0, 4.1, 2.6, .02, .1, .3, lab, .01); bar(-1.2, 0, .5, 2.55, .31, ink('#C5582A')); bar(.4, .4, 2.2, .06, .31, ink('#6A5B44')); bar(.4, .1, 1.8, .06, .31, ink('#6A5B44'))
    put(group(b), (2.6, 3.4, 0), 0, 0, -.35); sun(3.4, 48, 118, '#FFDDB0', 2)
def blown():
    """The cone of a loudspeaker, close, under red light."""
    photo('interior.exr', .1, 90, cam=(-1.6, -7.4, 2.4), look=(0, 0, 1.9), lens=62, sharp=(-.5, -.6, 2.2), stop=1.2); box(0, 2.4, 2, 9, 1.6, 9, rough('tolex', '#0D0D0E', '#1B1B1D', 6, 1, .7)); rub = mat('surround', '#0B0B0C', .5, coat=.3)
    def c():
        lathe(0, 0, [(2.35, -.1, 0), (2.35, .16, 0), (2.2, .22, 0), (2.1, .12, 0), (2.1, -2, 0)], mat('ring', '#2A2B2E', .35, .9, wear=1), 128); lathe(0, 0, [(2.1, .08, 0), (2.02, .26, 0), (1.9, .3, 0), (1.78, .22, 0), (1.72, .04, 0), (1.72, -1.9, 0)], rub, 128)
        lathe(0, 0, [(1.72, .04, 0)] + [(1.72 - i * .052, .04 - i * .042 + .012 * (i % 2), 0) for i in range(1, 23)] + [(.56, -.9, 0)], rough('cone', '#3A3128', '#5C4E40', 5, .6, .9), 128); lathe(0, 0, [(.6, -.88, 0), (.56, -.66, 0), (.4, -.5, 0), (.2, -.43, 0), (.02, -.41, 0)], mat('dust', '#141415', .3, coat=.6), 96)
        for i in range(8): t = i * math.pi / 4 + .2; lathe(2.22 * math.cos(t), 2.22 * math.sin(t), [(.09, .2, 0), (.09, .28, 0), (.05, .3, 0)], chrome(), 20)
        for a in (.5, 2.2, 3.9, 5.1): line([(( 1.68 - i * .11) * math.cos(a + .05 * math.sin(i * 1.9)), (1.68 - i * .11) * math.sin(a + .05 * math.sin(i * 1.9)), .06 - i * .088) for i in range(8)], .035, ink('#050404'), round_=True)
    put(group(c), (0, .3, 1.95), math.pi / 2); spotlight((-4, -6, 5), (0, 0, 1.9), 2200, 45, '#FF3524', .3); spotlight((5, -5, 1), (0, 0, 1.9), 900, 50, '#FF9A3A', .3); area((0, -8, 7), (0, 0, 2), 2, 420, '#FFE3CF')
def whisper():
    """Many small candles in the dark."""
    photo('#050507', .3, cam=(0, -9.4, 3.1), look=(0, 0, .75), lens=66, sharp=(-.1, -1.1, .7), stop=.9); plane(0, 60, wood('#120A06', '#2C180D', '#4A2A17')); random.seed(3); wax = mat('wax', '#F3E3C4', .45, coat=.2)
    for r in range(6):
        for i in range(7):
            x = (i - 3) * 1.05 + (.5 if r % 2 else 0) + random.uniform(-.12, .12); y = -1.2 + r * 1.25 + random.uniform(-.1, .1); h = random.uniform(.45, 1.15)
            lathe(x, y, [(.3, 0, 0), (.3, h, 0), (.27, h + .02, 0), (.2, h - .05, 0)], wax, 36); line([(x, y, h - .05), (x + .01, y, h + .1)], .025, ink('#1A0F08'), round_=True)
            lathe(x, y, [(.015, h + .08, 0), (.055, h + .17, 0), (.05, h + .27, 0), (.02, h + .4, 0), (.003, h + .5, 0)], ink('#FFB347', 38), 20); light(x, y - .02, h + .32, .08, '#FF9A3C', 9)
def robot():
    """A tin robot on a shelf."""
    photo('interior.exr', .55, 60, cam=(-1.7, -9.0, 2.6), look=(0, 0, 1.95), lens=74, sharp=(-.2, -.9, 2.5), stop=1.3); plane(0, 60, wood('#2A170D', '#66401F', '#94612F')); tin = mat('tin', '#7FA6B8', .3, .85, wear=1); red = mat('rd', '#C5311F', .35, .3, coat=.5); st = chrome()
    def r():
        slab(0, 1.35, 1.7, 1.7, .2, -.5, .5, tin, .1); slab(0, 2.85, 1.45, 1.05, .22, -.45, .45, tin, .1); slab(0, 2.25, .5, .3, .1, -.2, .2, st, .05)
        for x in (-.34, .34): lathe(x, 2.95, [(.24, .44, 0), (.24, .54, 0), (.18, .56, 0)], st, 40); lathe(x, 2.95, [(.17, .5, 0), (.12, .57, 0), (.02, .6, 0)], ink('#FFC24A', 9), 32)
        slab(0, 2.55, .8, .2, .04, .4, .5, mat('mth', '#101113', .4), .02)
        for i in range(7): bar(-.33 + i * .11, 2.55, .03, .17, .505, st, 0, .02)
        slab(0, 1.5, 1.2, .8, .1, .45, .56, red, .04)
        for i, c in enumerate(('#66FF00', '#FFC24A', '#FF5A3A')): lathe(-.36 + i * .36, 1.65, [(.1, .54, 0), (.1, .6, 0), (.04, .64, 0)], ink(c, 4), 28)
        for i in range(5): bar(-.36 + i * .18, 1.27, .1, .1, .565, mat('btn', '#E9E2D0', .4), 0, .03)
        for s in (-1, 1):
            line([(s * .85, 1.95, 0), (s * 1.18, 1.9, 0), (s * 1.3, 1.2, .1), (s * 1.24, .75, .3)], .3, tin, round_=True); slab(s * 1.24, .62, .42, .3, .08, .1, .5, red, .05); slab(s * .42, .28, .55, .65, .1, -.45, .55, tin, .08); slab(s * .42, .0, .64, .18, .06, -.5, .7, red, .04); lathe(s * .8, 2.85, [(.16, -.16, 0), (.16, .16, 0)], red, 30)
        line([(0, 3.35, 0), (0, 3.85, 0)], .05, st, round_=True)
    put(group(r), (0, 0, .1), math.pi / 2, 0, .2); ball((0, 0, 4.0), .13, red); bokeh([(-3, 9, 4.6, '#7FB4FF', 7), (3, 10, 4.0, '#FFC27A', 12), (2.0, 12, 1.4, '#FF7A4A', 6)], .3); area((-5, -4, 6), (0, 0, 2), 2, 520, '#FFF0DA'); area((5, -2, 4), (0, 0, 2), 1.6, 300, '#8FB8F0')
def muffled():
    """Rain on a window, the city far behind it."""
    photo('#0A1020', .5, cam=(0, -6, 0), look=(0, 0, 0), lens=58, sharp=(0, 0, 0), stop=.8, exposure=.1); random.seed(11); drop = mat('drop', '#FFFFFF', .01, trans=1, ior=1.33)
    cols = ('#FFB35A', '#FF7A3A', '#6E93FF', '#FF4B5A', '#FFE3B8', '#5BE0C8')
    for i in range(46): ball((random.uniform(-5.5, 5.5), random.uniform(13, 22), random.uniform(-4.5, 2.4)), random.uniform(.16, .34), ink(random.choice(cols), random.uniform(5, 18)))
    for i in range(330):
        x, z, r = random.uniform(-2.2, 2.2), random.uniform(-2.2, 2.2), random.choice((.018, .025, .035, .05, .07)); o = ball((x, 0, z), r, drop); o.scale = (1, .5, random.uniform(1, 1.5))
    for i in range(7):
        x = random.uniform(-1.9, 1.9); z = random.uniform(-.2, 1.6); n = random.randint(6, 16)
        for j in range(n): o = ball((x + .02 * math.sin(j), 0, z + j * .12), .02 + .012 * random.random(), drop); o.scale = (1, .5, 1.6)
        o = ball((x, 0, z - .06), .1, drop); o.scale = (.9, .5, 1.3)
    area((0, -5, 5), (0, 0, 0), 3, 60, '#A8C2F0'); area((0, 8, 6), (0, 0, 0), 6, 700, '#FFB980')
def tent():
    """A tent at night with a lamp in it."""
    photo('#0B1330', 1, cam=(-2.0, -12, 1.7), look=(.2, 0, 2.5), lens=40, exposure=.55); random.seed(8); plane(0, 400, rough('grassn', '#1A2A16', '#33482A', 1.5, 1, 1, .2))
    v = [(-2.3, -2, 0), (2.3, -2, 0), (0, -2, 2.9), (-2.3, 3, 0), (2.3, 3, 0), (0, 3, 2.9)]; me = bpy.data.meshes.new('t'); me.from_pydata(v, [], [(0, 2, 5, 3), (1, 4, 5, 2), (3, 5, 4)]); me.update(); cloth, k, q, b = nodes('canvas'); b.inputs['Base Color'].default_value = srgb('#E8822E'); b.inputs['Roughness'].default_value = .8; tr = new(k, 'BsdfTranslucent'); tr.inputs[0].default_value = srgb('#FF9A3C'); mx = new(k, 'MixShader'); mx.inputs[0].default_value = .65; q.new(b.outputs[0], mx.inputs[1]); q.new(tr.outputs[0], mx.inputs[2]); q.new(mx.outputs[0], k['Material Output'].inputs[0]); add(me, cloth)
    me = bpy.data.meshes.new('f'); me.from_pydata([(-2.3, -2, 0), (0, -2, 2.9), (-.9, -2.2, 0), (2.3, -2, 0), (.95, -2.25, 0)], [], [(0, 2, 1), (3, 1, 4)]); me.update(); add(me, cloth)
    light(0, .4, 1.3, .3, '#FFB460', 900); ball((0, .4, 1.25), .13, ink('#FFE0A8', 40)); box(0, .5, .1, 3.2, 3.6, .2, rough('mat', '#3A2A1E', '#5C4630', 4))
    for s in (-1, 1): line([(s * .0, -2, 2.9), (s * 4.2, -4.4, .02)], .025, ink('#8A7B5C'), round_=True)
    for i in range(320): a = random.uniform(-.7, .7); z = random.uniform(.04, .75); ball((700 * math.sin(a), 700 * math.cos(a), 700 * z), random.uniform(.5, 1.3), ink('#DDE6FF', random.choice((1.2, 2, 5))))
    area((-30, -20, 60), (0, 0, 0), 30, 26000, '#8FA8FF'); pine = rough('pine', '#0A1512', '#142420', 1, .5, 1)
    for i in range(46):
        x = random.uniform(-60, 60); y = random.uniform(45, 75); h = random.uniform(9, 19)
        for j in range(6): r = h * .17 * (1 - j / 6.6); lathe(x, y, [(r, h * (.1 + .14 * j), 0), (.05, h * (.1 + .14 * j) + h * .25, 0)], pine, 9)
def aurora():
    """Northern lights over the snow."""
    photo('#04081A', .9, cam=(0, 0, 3), look=(0, 60, 17), lens=24, exposure=.25); random.seed(5); plane(0, 3000, rough('snow', '#5F7FA0', '#C5D8E8', .05, .4, .7, .5))
    for q, (y, x0, h, c1, c2, p_) in enumerate(((240, -20, 105, '#2BFFA0', '#7A5BFF', 5), (300, 35, 135, '#38F0C8', '#C64BFF', 3.5), (210, -90, 85, '#5BFF8A', '#3A7BFF', 4))):
        m = bpy.data.materials.new(f'au{q}'); m.use_nodes = True; k = m.node_tree.nodes; l = m.node_tree.links; k.clear(); o = k.new('ShaderNodeOutputMaterial'); tc = new(k, 'TexCoord'); sp = new(k, 'SeparateXYZ'); l.new(tc.outputs['UV'], sp.inputs[0])
        no = new(k, 'TexNoise', Scale=60, Detail=4); cb = new(k, 'CombineXYZ'); l.new(sp.outputs[0], cb.inputs[0]); l.new(cb.outputs[0], no.inputs['Vector']); a = ramp(k, (0, 0.0), (.08, 1.0), (.35, .42), (1, 0.0)); l.new(sp.outputs[1], a.inputs[0]); col = ramp(k, (.05, c1), (.6, c2)); l.new(sp.outputs[1], col.inputs[0])
        mu = new(k, 'Math', operation='MULTIPLY'); l.new(a.outputs[0], mu.inputs[0]); l.new(no.outputs[0], mu.inputs[1]); em = new(k, 'Emission'); em.inputs[1].default_value = p_; l.new(col.outputs[0], em.inputs[0]); tr = new(k, 'BsdfTransparent'); mx = new(k, 'MixShader'); l.new(mu.outputs[0], mx.inputs[0]); l.new(tr.outputs[0], mx.inputs[1]); l.new(em.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], o.inputs[0])
        v = []; f = []; N = 200
        for i in range(N + 1): t = i / N; x = x0 + (t - .5) * 760; yy = y + 34 * math.sin(t * 9 + q) + 14 * math.sin(t * 23 + q * 2); v += [(x, yy, 26 + 9 * math.sin(t * 6 + q)), (x + 9, yy, 26 + h)]
        for i in range(N): f.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
        me = bpy.data.meshes.new('a'); me.from_pydata(v, [], f); uv = me.uv_layers.new()
        for poly in me.polygons:
            for li in poly.loop_indices: vi = me.loops[li].vertex_index; uv.data[li].uv = ((vi // 2) / N, vi % 2)
        me.update(); add(me, m)
    for i in range(200): a = random.uniform(-1, 1); z = random.uniform(.05, .9); ball((900 * math.sin(a), 900 * math.cos(a), 900 * z), random.uniform(.5, 1.3), ink('#DDE6FF', random.choice((1.2, 2, 4))))
    hill = rough('hillw', '#33506E', '#8FB0CC', .03, .4, 1)
    for x, y, w, h in ((-120, 420, 190, 42), (130, 460, 240, 30), (10, 520, 260, 52)): o = ball((x, y, -3), 1, hill); o.scale = (w, 60, h)
    area((0, 200, 160), (0, 40, 0), 120, 260000, '#4BFFB8')
def clock():
    """An alarm clock beside the bed."""
    photo('interior.exr', .45, 20, cam=(-1.9, -9, 2.7), look=(0, 0, 1.75), lens=74, sharp=(-.2, -.9, 1.9), stop=1.2); plane(0, 60, wood('#3A2012', '#7A4A26', '#A9713F')); red = mat('case', '#C8402A', .3, .2, coat=.6, wear=1); ch = chrome()
    def c():
        lathe(0, 0, [(1.4, -.6, 0), (1.5, -.45, 0), (1.5, .5, 0), (1.42, .6, 0), (1.32, .56, 0), (1.3, .38, 0)], red, 128); lathe(0, 0, [(1.32, .4, 0), (1.32, .41, 0)], mat('dial2', '#F6EFDC', .5), 96)
        for i in range(12): t = math.radians(90 - i * 30); bar(1.12 * math.cos(t), 1.12 * math.sin(t), .2 if i % 3 == 0 else .1, .07 if i % 3 == 0 else .04, .415, ink('#1B1512'), t)
        for a, r, w in ((152, .72, .1), (62, 1.0, .07)): t = math.radians(a); line([(-.18 * math.cos(t), -.18 * math.sin(t), .46), (r * math.cos(t), r * math.sin(t), .46)], w, ink('#1B1512'), round_=True)
        t = math.radians(-70); line([(0, 0, .5), (.95 * math.cos(t), .95 * math.sin(t), .5)], .03, ink('#C8402A'), round_=True); lathe(0, 0, [(.1, .42, 0), (.1, .53, 0), (.04, .55, 0)], ch, 24)
        for s in (-1, 1): line([(s * .72, -1.2, 0), (s * 1.05, -1.75, 0)], .2, ch, round_=True); line([(s * .55, 1.3, 0), (s * .72, 1.68, 0)], .12, ch, round_=True)
        line([(-.0, 1.45, 0), (0, 2.0, 0)], .08, ch, round_=True); line([(-.22, 2.0, 0), (.22, 2.0, 0)], .2, ch, round_=True)
    put(group(c), (0, 0, 1.78), math.pi / 2, 0, .22)
    for s in (-1, 1): o = ball((s * .8, s * .18, 3.52), .55, ch, .62); o.rotation_euler = (0, s * .5, .22)
    bokeh([(-3.2, 10, 4.2, '#FFB45E', 16), (3.4, 12, 4.6, '#FFC98A', 8)], .4); area((-5, -4, 6), (0, 0, 1.6), 2, 460, '#FFE0B8'); area((5, -2, 4), (0, 0, 1.6), 1.6, 220, '#9DB8E8')
def dice():
    """Dice falling on green felt."""
    photo('interior.exr', .4, 200, cam=(-1.4, -9, 4.2), look=(.1, 0, 1.1), lens=74, sharp=(-.4, -.9, 1.2), stop=1.4); plane(0, 60, rough('felt', '#0E3A20', '#17572F', 9, 1.2, 1)); pip = ink('#F6F2E8')
    def die(m, dark):
        slab(0, 0, 1.3, 1.3, .2, -.65, .65, m, .16, seg=8); slab(0, 0, 1.3, 1.3, .2, -.66, -.4, m, .05); P = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, 1), (-1, 1), (1, -1)], 5: [(-1, -1), (1, 1), (-1, 1), (1, -1), (0, 0)], 6: [(-1, -1), (-1, 0), (-1, 1), (1, -1), (1, 0), (1, 1)]}
        d = ink('#101010') if dark else pip
        for n, M in ((5, lambda x, y: (x, y, .655)), (3, lambda x, y: (x, -.655, y)), (6, lambda x, y: (-.655, x, y)), (2, lambda x, y: (.655, x, y))):
            for x, y in P[n]: o = ball(M(x * .34, y * .34), .115, d); a = M(0, 0); o.scale = tuple(.12 if abs(v) > .1 else 1 for v in a)
    red = mat('dred', '#C3201C', .12, coat=1); wh = mat('dwh', '#F3EFE4', .16, coat=1); gr = mat('dgr', '#66FF00', .16, coat=1)
    for m, dk, loc, r in ((red, False, (-1.15, -.5, .66), (0, 0, .5)), (wh, True, (1.1, .5, .66), (0, 0, -.35)), (gr, True, (.1, .3, 2.15), (.7, .5, .4)), (wh, True, (-1.5, 1.7, 3.3), (1.1, .3, .9)), (red, False, (1.9, 2.3, 3.6), (.4, 1.0, .2))): put(group(lambda: die(m, dk)), loc, *r)
    bokeh([(-3.4, 11, 4.6, '#FFC27A', 14), (3.0, 12, 5.2, '#FFB45E', 10), (.4, 13, 5.6, '#66FF00', 4)], .4); area((-3, -3, 8), (0, 0, 1), 2, 620, '#FFF0DA'); area((5, -2, 4), (0, 0, 1), 1.6, 220, '#9DB8E8')
def desert():
    """Dunes at the end of the day."""
    n, l, bg = photo('#000000', 1, cam=(0, 0, 13), look=(0, 60, 13.5), lens=38, exposure=.15); r = ramp(n, (.5, '#FFD9A6'), (.58, '#F0A27A'), (.75, '#6C86B8')); tc = n.new('ShaderNodeTexCoord'); sp = n.new('ShaderNodeSeparateXYZ'); mr = n.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1; l.new(tc.outputs['Generated'], sp.inputs[0]); l.new(sp.outputs[2], mr.inputs[0]); l.new(mr.outputs[0], r.inputs[0]); l.new(r.outputs[0], bg.inputs[0])
    from mathutils import noise
    N = 300; v = []; f = []
    for j in range(N):
        y = 3 + 420 * (j / (N - 1)) ** 2
        for i in range(N):
            x = (i / (N - 1) - .5) * (30 + y * 1.9); a = noise.noise(Vector((x * .016 + 3, y * .02, 0))); b = 1 - abs(noise.noise(Vector((x * .012, y * .017 + 5, 2)))) * 2; v.append((x, y, 26 * max(0, b) ** 2.2 * min(1, y / 60) + 2 * a - 1 + .07 * math.sin(y * 3.2 + 2.2 * math.sin(x * .23) + x * .5) * max(0, 1 - y / 90)))
    for j in range(N - 1):
        for i in range(N - 1): a = j * N + i; f.append((a, a + 1, a + N + 1, a + N))
    me = bpy.data.meshes.new('dunes'); me.from_pydata(v, [], f); me.update(); add(me, rough('sandd', '#CC8646', '#DB9A58', .05, .12, .95, .02), smooth=True); sun(7, 79, 82, '#FFB26B', .6)
def balloon():
    """A balloon that got away."""
    photo('courtyard.exr', 1.0, 150, cam=(0, -11, 1.2), look=(.1, 0, 2.2), lens=66, sharp=(0, -1.2, 2.5), stop=1.8, exposure=.1); n = bpy.context.scene.world.node_tree
    def b(c, loc, k, tilt):
        m = mat('bal' + c, c, .12, coat=1); put(group(lambda: (lathe(0, 0, [(.03, -1.42, 0), (.12, -1.36, 0), (.42, -1.05, 0), (.82, -.55, 0), (1.08, .0, 0), (1.12, .45, 0), (.98, .86, 0), (.66, 1.18, 0), (.3, 1.32, 0), (.02, 1.36, 0)], m, 96), lathe(0, 0, [(.12, -1.52, 0), (.05, -1.42, 0), (.03, -1.4, 0)], m, 32), line([(.0 + .1 * math.sin(i * .45), 0, -1.45 - i * .16) for i in range(30)], .018, ink('#EDEDED'), round_=True))), loc, 0, tilt, 0, k)
    b('#FF3D5E', (0, -.3, 2.55), 1.12, .08); b('#FFC21A', (-2.3, 4, 4.4), 1.0, -.1); b('#22A7FF', (2.6, 5, 3.9), 1.0, .14); sun(3.5, 48, -60, '#FFF0D8', 2); area((-5, -5, 5), (0, 0, 2), 3, 260, '#FFFFFF')
C = dict(blown=blown, whisper=whisper, robot=robot, muffled=muffled, tent=tent, aurora=aurora, clock=clock, dice=dice, desert=desert, balloon=balloon, lead=lead, warm=warm, radio=radio, hook=hook, dark=dark, adlib=adlib, afro=afro, rap=rap, choir=choir, airy=airy, phone=phone, stadium=stadium, tape=tape, under=under, mega=mega, night=night)
if __name__ == '__main__':
    for n in sys.argv[1:] or C:
        reset(); C[n](); go('c_' + n); print('MADE', n, flush=True)
