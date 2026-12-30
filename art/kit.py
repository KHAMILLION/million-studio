# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import bpy, math, random, sys, os
from mathutils import Vector
F='/usr/share/fonts/truetype/google-fonts/ofl/'
def font(p):
    import glob
    g=sorted(glob.glob(F+p)) or sorted(glob.glob(p))
    return bpy.data.fonts.load(g[0])
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MAT.clear(); SPOTS.clear()
MAT={}
# A picture of a unit comes in two kinds: FULL, to look at in lists, and PLATE,
# without everything that moves. The app draws that on top, and SPOTS says where.
PLATE=False
GLOW=False  # the plate once more, with its lamps and lights at their brightest
SPOTS={}
def spot(kind,**w): SPOTS.setdefault(kind,[]).append(w)
def srgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return [x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c]+[1]
def mat(name,color='#808080',rough=.5,metal=0,bump=0,bscale=60,brushed=False,emit=0,coat=0,trans=0,ior=1.45,wear=0):
    key=(name,color,rough,metal,bump,brushed,emit,coat,trans)
    if key in MAT: return MAT[key]
    m=bpy.data.materials.new(name); m.use_nodes=True
    n=m.node_tree.nodes; l=m.node_tree.links; b=n.get('Principled BSDF')
    b.inputs['Base Color'].default_value=srgb('#050505' if emit>=.5 and name!='face' else color); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.12
    b.inputs['Transmission Weight'].default_value=trans; b.inputs['IOR'].default_value=ior
    if emit: b.inputs['Emission Color'].default_value=srgb(color); b.inputs['Emission Strength'].default_value=emit
    if bump or brushed or wear:
        tc=n.new('ShaderNodeTexCoord'); mp=n.new('ShaderNodeMapping'); l.new(tc.outputs['Object'],mp.inputs[0])
        t=n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=bscale; t.inputs['Detail'].default_value=6
        if brushed: mp.inputs['Scale'].default_value=(.02,3,1)
        l.new(mp.outputs[0],t.inputs['Vector'])
        bp=n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=bump or .08; bp.inputs['Distance'].default_value=.02
        l.new(t.outputs[0],bp.inputs['Height']); l.new(bp.outputs[0],b.inputs['Normal'])
        if brushed:
            r=n.new('ShaderNodeMapRange'); r.inputs[3].default_value=max(.05,rough-.12); r.inputs[4].default_value=rough+.14
            l.new(t.outputs[0],r.inputs[0]); l.new(r.outputs[0],b.inputs['Roughness'])
        else:
            t2=n.new('ShaderNodeTexNoise'); t2.inputs['Scale'].default_value=.7; t2.inputs['Detail'].default_value=8; l.new(tc.outputs['Object'],t2.inputs['Vector'])
            r=n.new('ShaderNodeMapRange'); r.inputs[1].default_value=.3; r.inputs[2].default_value=.7; r.inputs[3].default_value=max(.05,rough-.09); r.inputs[4].default_value=min(1,rough+.12)
            l.new(t2.outputs[0],r.inputs[0]); l.new(r.outputs[0],b.inputs['Roughness'])
    MAT[key]=m; return m
def ink(c,e=0): return mat('ink',c,.6,emit=e)
def add(me,m,loc=(0,0,0),smooth=False,name='o'):
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); o.location=loc
    if m: me.materials.append(m)
    if smooth:
        for p in me.polygons: p.use_smooth=True
    return o
def rr(w,h,r,n=10):
    pts=[]
    for cx,cy,a in ((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
        for i in range(n+1):
            t=math.radians(a+90*i/n); pts.append((cx+r*math.cos(t),cy+r*math.sin(t)))
    return pts
def slab(x,y,w,h,r,z0,z1,m,bev=.03,name='slab',seg=4):
    pts=rr(w,h,max(r,.001)); n=len(pts); v=[(a,b,z0) for a,b in pts]; f=[]
    prev=0; rings=[(0,z1-bev)]+[(bev*(1-math.cos(math.pi/2*i/seg)),z1-bev+bev*math.sin(math.pi/2*i/seg)) for i in range(1,seg+1)]
    for d,z in rings:
        sx=(w-2*d)/w; q=rr(w-2*d,h-2*d,max(r-d,.001)); s=len(v); v+=[(a,b,z) for a,b in q]
        f+=[(prev+i,prev+(i+1)%n,s+(i+1)%n,s+i) for i in range(n)]; prev=s
    f.append(tuple(range(prev,prev+n)))
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); me.update()
    o=add(me,m,(x,y,0))
    for p in me.polygons[:-1]: p.use_smooth=True
    return o
def frame(x,y,w,h,r,t,z0,z1,m,bev=.03):
    """a ring round a window"""
    A=rr(w+2*t,h+2*t,r+t); B=rr(w,h,r); A2=rr(w+2*t-2*bev,h+2*t-2*bev,r+t-bev); B2=rr(w+2*bev,h+2*bev,r+bev); n=len(A)
    v=[(a,b,z0) for a,b in A]+[(a,b,z1-bev) for a,b in A]+[(a,b,z1) for a,b in A2]+[(a,b,z1) for a,b in B2]+[(a,b,z1-bev) for a,b in B]+[(a,b,z0-.4) for a,b in B]
    f=[(k*n+i,k*n+(i+1)%n,(k+1)*n+(i+1)%n,(k+1)*n+i) for k in range(5) for i in range(n)]
    me=bpy.data.meshes.new('frame'); me.from_pydata(v,[],f); me.update(); return add(me,m,(x,y,0))
def lathe(x,y,prof,m,seg=96,flutes=0,amp=0,z=0,sharp=1.0):
    v=[];f=[]
    for r,h,fl in prof:
        for i in range(seg):
            t=2*math.pi*i/seg; k=1
            if fl and flutes: c=math.cos(flutes*t); k=1-amp*(.5+.5*c)**sharp
            v.append((r*k*math.cos(t),r*k*math.sin(t),h))
    for j in range(len(prof)-1):
        for i in range(seg): a=j*seg+i;b=j*seg+(i+1)%seg; f.append((a,b,b+seg,a+seg))
    f.append(tuple(range((len(prof)-1)*seg,len(prof)*seg)))
    me=bpy.data.meshes.new('lathe'); me.from_pydata(v,[],f); me.update(); o=add(me,m,(x,y,z))
    for p in me.polygons: p.use_smooth=True
    me.set_sharp_from_angle(angle=math.radians(38)); return o
def text(s,x,y,size,c,fnt,z=.006,align='CENTER',emit=0,space=1.0,extr=0,m=None):
    cu=bpy.data.curves.new('t','FONT'); cu.body=s; cu.size=size; cu.font=fnt; cu.align_x=align; cu.align_y='CENTER'; cu.space_character=space; cu.extrude=extr
    if extr: cu.bevel_depth=.008
    o=bpy.data.objects.new('t',cu); bpy.context.collection.objects.link(o); o.location=(x,y,z+extr); cu.materials.append(m or ink(c,emit)); return o
def line(pts,w,m,z=.006,closed=False,round_=False):
    """a flat ribbon, or a round wire"""
    cu=bpy.data.curves.new('l','CURVE'); cu.dimensions='3D'; s=cu.splines.new('POLY'); s.points.add(len(pts)-1)
    for p,q in zip(s.points,pts): p.co=(q[0],q[1],(q[2] if len(q)>2 else z),1)
    s.use_cyclic_u=closed; cu.bevel_depth=w/2; cu.bevel_resolution=4; cu.use_fill_caps=True
    o=bpy.data.objects.new('l',cu); bpy.context.collection.objects.link(o); cu.materials.append(m)
    if not round_: o.scale=(1,1,.15); o.location.z=z*.85
    return o
def disc(x,y,r,z,m,seg=64):
    me=bpy.data.meshes.new('d'); me.from_pydata([(r*math.cos(2*math.pi*i/seg),r*math.sin(2*math.pi*i/seg),0) for i in range(seg)],[],[tuple(range(seg))]); return add(me,m,(x,y,z))
def bar(x,y,w,h,z,m,rot=0,d=.004):
    me=bpy.data.meshes.new('b'); a,b=w/2,h/2
    me.from_pydata([(-a,-b,0),(a,-b,0),(a,b,0),(-a,b,0),(-a,-b,d),(a,-b,d),(a,b,d),(-a,b,d)],[],[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]); o=add(me,m,(x,y,z)); o.rotation_euler[2]=rot; return o
def ang(v): return math.radians(225-270*v)
def ticks(x,y,r,c,n=11,l=.13,w=.028,big=True,arc=None,emit=0,lit=None,litc=None,z=.004):
    if lit is not None: spot('ring',x=x,y=y,r=r,l=l,n=n,z=z,color=litc)
    for i in range(n):
        v=i/(n-1); t=ang(v); k=l*(1.5 if big and i in(0,(n-1)//2,n-1) else 1); col=c;e=emit
        if lit is not None and v<=lit+1e-6 and not PLATE: col=litc; e=.95
        bar(x+(r+k/2)*math.cos(t),y+(r+k/2)*math.sin(t),k,w,z,ink(col,e),t)
def knob(x,y,r,v,style='bakelite',cap=None,ptr='#F4F4EE',body=None):
    t=ang(v); c,s=math.cos(t),math.sin(t)
    a,b,z,w={'bakelite':(.58,.985,.735,.055),'metal':(.36,.80,.702,.085),'rubber':(.62 if cap else .43,.89,.668,.085),'cream':(.34,.96,.715,.07)}[style]
    spot('knob',x=x,y=y,r=r,a=a,b=b,z=z,w=w*r,color=ptr)
    if style=='bakelite':
        m=mat('bak',body or '#0B0B0C',.32,coat=.5)
        lathe(x,y,[(r,0,0),(r,.07,0),(r*.97,.10,0),(r*.80,.16,1),(r*.76,.62,1),(r*.72,.70,1),(r*.66,.73,0)],m,240,10,.10)
        if cap: lathe(x,y,[(r*.56,.72,0),(r*.56,.745,0),(r*.53,.76,0)],mat('cap',cap,.28,metal=.9 if cap in('#C9CBCD','#D8B26A','#B87333') else 0,coat=.3))
        if not PLATE: bar(x+c*r*.70,y+s*r*.70,r*.52,r*.055,.735,ink(ptr),t)
        if not PLATE: bar(x+c*r*.9,y+s*r*.9,r*.17,r*.055,.13,ink(ptr),t)
    elif style=='metal':
        m=mat('alu',body or '#C6C8CA',.24,1,brushed=True,bscale=30)
        lathe(x,y,[(r,0,0),(r,.04,0),(r*.96,.07,0),(r*.92,.09,1),(r*.90,.60,1),(r*.86,.66,0),(r*.80,.68,0)],m,260,52,.035)
        lathe(x,y,[(r*.78,.67,0),(r*.78,.69,0),(r*.75,.70,0)],mat('spun',cap or body or '#D2D4D6',.2,1,brushed=True,bscale=24) if not cap else mat('capc',cap,.3,coat=.4))
        if not PLATE: bar(x+c*r*.58,y+s*r*.58,r*.44,r*.085,.702,ink(ptr),t)
    elif style=='rubber':
        m=mat('rub',body or '#17181A',.55)
        lathe(x,y,[(r,0,0),(r*.99,.05,0),(r*.93,.10,1),(r*.86,.55,1),(r*.80,.63,0),(r*.6,.66,0)],m,260,36,.05)
        if cap: lathe(x,y,[(r*.60,.65,0),(r*.60,.675,0),(r*.57,.69,0)],mat('capc',cap,.35,coat=.3))
        if not PLATE: bar(x+c*r*.66,y+s*r*.66,r*.46,r*.085,.668,ink(ptr),t)
    elif style=='cream':
        m=mat('crm',body or '#E9DFC4',.3,coat=.4)
        lathe(x,y,[(r,0,0),(r,.08,0),(r*.96,.11,0),(r*.74,.15,1),(r*.70,.60,1),(r*.62,.70,0),(r*.3,.72,0)],m,240,14,.08)
        if not PLATE: bar(x+c*r*.60,y+s*r*.60,r*.52,r*.07,.715,ink(ptr),t)
        if not PLATE: bar(x+c*r*.87,y+s*r*.87,r*.18,r*.07,.128,ink(ptr),t)
def screw(x,y,r=.17,m=None,a=None):
    m=m or mat('scr','#8E9092',.28,1); lathe(x,y,[(r,0,0),(r,.03,0),(r*.86,.065,0),(r*.5,.08,0)],m,40)
    a=random.uniform(0,3) if a is None else a
    for k in(0,math.pi/2): bar(x,y,r*1.05,r*.2,.079,mat('blk','#050505',.8),a+k)
def led(x,y,r,c,on=True):
    spot('lamp',x=x,y=y,r=r,z=.12,color=c)
    if PLATE: on=False
    lathe(x,y,[(r*1.5,0,0),(r*1.5,.03,0),(r*1.2,.06,0),(r*1.05,.02,0)],mat('bez','#77797B',.25,1),40)
    lathe(x,y,[(r,0,0),(r*.95,.07,0),(r*.7,.13,0),(r*.3,.155,0)],mat('led',c if on else {'#66FF00':'#123305','#FF3B20':'#3A0A05'}.get(c,'#222222'),.25,emit=1.3 if on else 0),32)
    if on: light(x,y,.35,r*2,c,3)
def light(x,y,z,size,c,e):
    d=bpy.data.lights.new('p','POINT'); d.energy=e; d.color=srgb(c)[:3]; d.shadow_soft_size=size; o=bpy.data.objects.new('p',d); bpy.context.collection.objects.link(o); o.location=(x,y,z)
def glass(x,y,w,h,r,z=.12):
    pts=rr(w,h,r); me=bpy.data.meshes.new('g'); me.from_pydata([(a,b,0) for a,b in pts],[],[tuple(range(len(pts)))])
    m=MAT.get('glass')
    if not m:
        m=bpy.data.materials.new('glass'); m.use_nodes=True; n=m.node_tree.nodes; l=m.node_tree.links; n.clear()
        o=n.new('ShaderNodeOutputMaterial'); mx=n.new('ShaderNodeMixShader'); t=n.new('ShaderNodeBsdfTransparent'); g=n.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value=.04; mx.inputs[0].default_value=.055
        l.new(t.outputs[0],mx.inputs[1]); l.new(g.outputs[0],mx.inputs[2]); l.new(mx.outputs[0],o.inputs[0]); MAT['glass']=m
    return add(me,m,(x,y,z))
def footsw(x,y,r=.5):
    m=mat('chr','#D5D7D9',.12,1); lathe(x,y,[(r*1.35,0,0),(r*1.35,.08,0),(r*1.25,.12,0)],m,6); lathe(x,y,[(r,.1,0),(r,.42,0),(r*.92,.55,0),(r*.6,.63,0),(r*.2,.65,0)],m,64)
def toggle(x,y,up=True,s=1):
    m=mat('chr','#D5D7D9',.12,1); lathe(x,y,[(.24*s,0,0),(.24*s,.07*s,0),(.2*s,.1*s,0)],m,6); lathe(x,y,[(.15*s,.08*s,0),(.15*s,.16*s,0)],m,40)
    d=1 if up else -1; line([(x,y,.12*s),(x,y+d*.30*s,.45*s)],.13*s,m,round_=True); bpy.ops.mesh.primitive_uv_sphere_add(radius=.095*s,location=(x,y+d*.31*s,.46*s)); o=bpy.context.object; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth=True
def jewel(x,y,c): led(x,y,.13,c)
def scene(w,h,key=1.0,env=.35):
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=int(os.environ.get('SPP','48')); s.cycles.use_denoising=True; s.cycles.max_bounces=8
    s.render.film_transparent=True; s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    s.view_settings.view_transform='Standard'; s.view_settings.exposure=-.05
    px=float(os.environ.get('PX','90')); s.render.resolution_x=int((w+.3)*px); s.render.resolution_y=int((h+.3)*px)
    wd=bpy.data.worlds.new('w'); s.world=wd; wd.use_nodes=True; n=wd.node_tree.nodes; l=wd.node_tree.links; bg=n['Background']
    tc=n.new('ShaderNodeTexCoord'); g=n.new('ShaderNodeSeparateXYZ'); r=n.new('ShaderNodeValToRGB'); l.new(tc.outputs['Generated'],g.inputs[0]); mr=n.new('ShaderNodeMapRange'); mr.inputs[1].default_value=-1; l.new(g.outputs[1],mr.inputs[0]); l.new(mr.outputs[0],r.inputs[0]); l.new(r.outputs[0],bg.inputs[0])
    r.color_ramp.elements[0].color=(.05,.05,.055,1); r.color_ramp.elements[1].color=(1,1,1.05,1); r.color_ramp.elements[1].position=.95; bg.inputs[1].default_value=env
    def area(loc,size,e,sy=None):
        d=bpy.data.lights.new('a','AREA'); d.energy=e; d.size=size
        if sy: d.shape='RECTANGLE'; d.size_y=sy
        o=bpy.data.objects.new('a',d); bpy.context.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector((0,0,0))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    area((-5,9,9),5,1500*key); area((8,4,10),4,350*key); area((0,-10,7),8,160*key,2)
    c=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(co); s.camera=co; D=46; co.location=(0,-1.6,D); co.rotation_euler=(Vector((0,0,0))-Vector(co.location)).to_track_quat('-Z','Y').to_euler()
    c.sensor_width=36; c.sensor_fit='HORIZONTAL'; c.lens=36*D/(w+.3)
OUT=os.environ.get('OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)),'out')
def go(name):
    bpy.context.scene.render.filepath=f'{OUT}/{name}.png'; bpy.ops.render.render(write_still=True)

def places():
    """Where the spots lie in the finished picture, as shares of its width."""
    from bpy_extras.object_utils import world_to_camera_view as see
    s=bpy.context.scene; bpy.context.view_layer.update(); tall=s.render.resolution_y/s.render.resolution_x
    def at(x,y,z=0): p=see(s,s.camera,Vector((x,y,z))); return [round(p.x,4),round((1-p.y)*tall,4)]
    unit=at(1,0,0)[0]-at(0,0,0)[0]; out={}
    for kind,list_ in SPOTS.items():
        out[kind]=[{**{k:(round(v*unit,4) if k in('r','l','w','h','size') else v) for k,v in o.items() if k not in('x','y','z')},'at':at(o['x'],o['y'],o.get('z',0))} for o in list_]
    return {'tall':round(tall,4),**out}
