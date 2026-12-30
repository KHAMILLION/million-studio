# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import os, sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from units import *
def cs(bg,key=1,env=.5,cam=(0,-9,5.5),look=(0,0,1.1),lens=62,floor=True):
    scene(5,5,.001,env); s=bpy.context.scene; s.render.film_transparent=False; s.render.resolution_x=s.render.resolution_y=int(os.environ.get('CP','300'))
    m=mat('bg',bg,.65)
    # a studio sweep: floor and wall in one curve
    pts=[(-14,0)]+[(3+2.5*math.sin(math.pi/2*i/16),2.5-2.5*math.cos(math.pi/2*i/16)) for i in range(17)]+[(5.5,16)]
    v=[];f=[]
    for y,z in pts: v+=[(-25,y,z),(25,y,z)]
    for i in range(len(pts)-1): f.append((2*i,2*i+1,2*i+3,2*i+2))
    if floor:
        me=bpy.data.meshes.new('sweep'); me.from_pydata(v,[],f); me.update(); add(me,m,smooth=True)
    c=s.camera; c.location=cam; c.rotation_euler=(Vector(look)-Vector(cam)).to_track_quat('-Z','Y').to_euler(); c.data.lens=lens
    def area(loc,size,e,col=(1,1,1)):
        d=bpy.data.lights.new('a','AREA'); d.energy=e*key; d.size=size; d.color=col; o=bpy.data.objects.new('a',d); bpy.context.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector((0,0,1))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    area((-5,-3,7),3,620); area((5,-2,3),2,170)
def sph(loc,r,m,sz=1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r,location=loc,segments=48,ring_count=24); o=bpy.context.object; o.scale=(1,1,sz); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth=True
    return o
def tilt(objs,rx=0,ry=0,rz=0,loc=(0,0,0)):
    e=bpy.data.objects.new('e',None); bpy.context.collection.objects.link(e)
    for o in objs: o.parent=e
    e.rotation_euler=(rx,ry,rz); e.location=loc
def grab(fn):
    a=set(bpy.data.objects); fn(); return [o for o in bpy.data.objects if o not in a and o.type!='EMPTY']
chrome=lambda:mat('chrome','#E4E6E8',.12,1)
def lead():
    cs('#8FC7E8',look=(0,0,1.7),lens=78); ch=chrome(); dk=mat('mbody','#1C1F22',.35,.6)
    def mic():
        lathe(0,0,[(.55,-1.9,0),(.62,-1.8,0),(.62,-.1,0),(.68,-.05,0),(.68,.05,0),(.60,.1,0)],dk); lathe(0,0,[(.7,-.02,0),(.7,.12,0)],mat('gold','#E0B25A',.2,1))
        sh=[(0.62,.1),(.74,.45),(.78,.9),(.72,1.3),(.5,1.62),(.15,1.75)]
        for k in range(26):
            a=k*2*math.pi/26; line([(r*math.cos(a+z*.0),r*math.sin(a),z) for r,z in sh],.035,ch,round_=True)
        for i in range(15):
            z=.15+i*.105; r=.62
            for (r0,z0),(r1,z1) in zip(sh,sh[1:]):
                if z0<=z<=z1: r=r0+(r1-r0)*(z-z0)/(z1-z0)
            line([(r*math.cos(t/48*2*math.pi),r*math.sin(t/48*2*math.pi),z) for t in range(48)],.03,ch,closed=True,round_=True)
        sph((0,0,.8),.5,mat('caps','#C9A04C',.4,.7),1.2)
    tilt(grab(mic),.1,.42,0,(0,0,1.75))
def warm():
    cs('#B4470C',.45,.25,cam=(0,-9,2.6),look=(0,0,1.75)); 
    lathe(0,0,[(1,0,0),(1,.5,0),(.85,.62,0)],mat('base','#1A1412',.35,coat=.5)); lathe(0,0,[(1.02,.1,0),(1.02,.2,0)],mat('gold','#E0B25A',.2,1))
    for q in(-.2,.2): line([(q,0,.9),(q,0,2.7)],.09,ink('#FF7A1F',22),round_=True)
    line([(-.2,0,2.7),(.2,0,2.7)],.09,ink('#FF7A1F',22),round_=True)
    for z in(.95,2.85): lathe(0,0,[(.6,z,0),(.6,z+.06,0)],mat('mica2','#D9CDBE',.4))
    for a in range(6): line([(.52*math.cos(a*1.047),.52*math.sin(a*1.047),.9),(.52*math.cos(a*1.047),.52*math.sin(a*1.047),2.9)],.035,chrome(),round_=True)
    glass(50,50,1,1,.1); lathe(0,0,[(.85,.6,0),(.95,1.0,0),(.95,2.9,0),(.8,3.4,0),(.4,3.7,0),(.1,3.95,0),(.02,4.0,0)],MAT['glass']); light(0,-.1,1.8,.3,'#FF7A1F',260)
def radio():
    cs('#E8B21E')
    def r():
        slab(0,0,4.0,2.6,.35,-1.3,0,mat('rb','#F3ECDA',.35,coat=.4),.12); 
        lathe(-.85,0,[(.95,0,0),(.95,.05,0),(.9,.08,0)],mat('gm','#2A2420',.5))
        for i in range(-6,7):
            for j in range(-6,7):
                if i*i+j*j<38: disc(-.85+i*.135,j*.135,.045,.085,ink('#0A0807'),12)
        knob(1.05,-.45,.55,.65,'bakelite',cap='#E2602C'); slab(1.05,.65,1.5,.55,.08,0,.02,mat('dl','#FFE7A0',.4,emit=.5),.005); bar(1.2,.65,.04,.5,.03,ink('#D8380F'))
        for i in range(8): bar(.45+i*.17,.55,.02,.16,.03,ink('#4A3A20'))
        line([(1.6,1.2,-.9),(2.9,3.6,-1.2)],.06,chrome(),round_=True)
    tilt(grab(r),math.pi/2-.1,0,.38,(0,-.1,1.35))
def hook():
    cs('#1A0633',.25,.2,cam=(0,-10,3),look=(0,0,1.9))
    for i in range(11):
        a=math.radians(20+i*14); c=('#FF3D9A','#C04DFF','#7A5CFF')[i%3]; x,z=math.cos(a),math.sin(a); line([(x*.9,.6,.5+z*.9),(x*4.4,.6,.5+z*4.4)],.16,ink(c,3),round_=True)
    sph((0,.3,.75),.8,chrome())
def dark():
    cs('#2B3A66',.10,.10,cam=(-1.5,-10,3.2),look=(0,0,1.7))
    me=bpy.data.meshes.new('door'); me.from_pydata([(-.85,2.4,0),(.85,2.4,0),(.85,2.4,3.4),(-.85,2.4,3.4)],[],[(0,1,2,3)]); add(me,ink('#FFB45E',1.6))
    d=bpy.data.lights.new('a','AREA'); d.energy=420; d.shape='RECTANGLE'; d.size=1.7; d.size_y=3.4; d.color=(1,.6,.3); o=bpy.data.objects.new('a',d); bpy.context.collection.objects.link(o); o.location=(0,2.3,1.7); o.rotation_euler=(math.pi/2,0,math.pi); o.visible_camera=False
    sil=mat('sil','#05060A',.9); lathe(.1,.9,[(.34,0,0),(.26,.9,0),(.36,1.35,0),(.34,1.75,0),(.12,1.9,0)],sil,32); sph((.1,.9,2.15),.23,sil,1.15)
def adlib():
    cs('#0E5A52',.8,.45,cam=(-4.6,-8.6,3.4),look=(.75,.2,1.55),lens=58)
    for i in range(7):
        c=('#FFFFFF','#CFF5E9','#9BE8D2','#66D6B8','#3FBF9C','#249A7C','#167561')[i]; r=1.5-.12*i; o=grab(lambda:line([(r*math.cos(t/72*2*math.pi),r*math.sin(t/72*2*math.pi),0) for t in range(72)],.2-.015*i,mat('ring'+c,c,.3,coat=.5),closed=True,round_=True)); tilt(o,math.pi/2,0,0,(i*.34,-2+i*.95,1.62))
def afro():
    cs('#C2521D'); w=mat('drum','#8A2F16',.35,bump=.3,bscale=5,coat=.4); sk=mat('skin','#F0DDB8',.55); g=mat('strg','#F6E7C6',.6)
    def d():
        lathe(0,0,[(1.15,-1.7,0),(1.1,-1.5,0),(.55,-.4,0),(.45,0,0),(.55,.4,0),(1.1,1.5,0),(1.15,1.7,0)],w)
        for s in(-1,1): lathe(0,0,sorted([(1.22,s*1.55,0),(1.22,s*1.8,0)],key=lambda p:p[1]),mat('hoop','#3A1608',.5)); 
        lathe(0,0,[(1.16,1.78,0),(1.14,1.85,0),(.9,1.86,0)],sk)
        for i in range(28):
            a=i*2*math.pi/28; line([(1.24*math.cos(a),1.24*math.sin(a),-1.6),(.72*math.cos(a+.06),.72*math.sin(a+.06),0),(1.24*math.cos(a+.12),1.24*math.sin(a+.12),1.6)],.035,g,round_=True)
        lathe(0,0,[(.76,-.1,0),(.80,0,0),(.76,.1,0)],mat('belt','#F0B32E',.5))
    tilt(grab(d),.25,.95,0,(0,0,1.55))
def rap():
    cs('#D61F1F'); 
    def sp():
        slab(0,0,3.3,3.3,.3,-1.2,0,mat('cab','#111112',.55,bump=.5,bscale=40),.1)
        lathe(0,0,[(1.45,0,0),(1.45,.12,0),(1.3,.14,0),(1.22,.10,0)],chrome()); lathe(0,0,[(1.24,.1,0),(1.16,.24,0),(1.02,.2,0),(.4,-.0,0)],mat('cone','#262628',.6)); lathe(0,0,[(.45,.02,0),(.42,.18,0),(.3,.28,0),(.1,.31,0)],mat('gold','#E0B25A',.2,1))
        for a in range(4): screw(1.38*math.cos(a*math.pi/2+.785)*1.02,1.38*math.sin(a*math.pi/2+.785)*1.02,.09)
    tilt(grab(sp),math.pi/2-.12,0,-.45,(0,0,1.7))
def choir():
    cs('#4B2A8C',.35,.25,cam=(0,-10,2.6),look=(0,0,2.0))
    for i in range(6):
        k=1-i*.13; w,h=1.75*k,2.0*k; y=-1.5+i*.8; c=('#F3E7FF','#D9BFFF','#BE96FF','#A06DFF','#8450EA','#6B3BC8')[i]; p=[(-w,0),(-w,h)]+[(-w*math.cos(t/30*math.pi),h+w*math.sin(t/30*math.pi)) for t in range(31)]+[(w,h),(w,0)]; o=grab(lambda:line([(a,b,0) for a,b in p],.22*k,mat('arch'+c,c,.35,coat=.4),round_=True)); tilt(o,math.pi/2,0,0,(0,y,0))
    light(0,3.2,1.6,.6,'#FFD9F0',500)
def airy():
    cs('#F2A7B8',1.0,.6,look=(0,0,1.6)); m=mat('cloud','#FFFFFF',.8)
    for x,y,z,r in((-1.0,0,1.3,.75),(-.2,.1,1.7,.95),(.75,0,1.45,.8),(.1,-.4,1.15,.75),(1.35,.1,1.15,.5),(-1.6,.1,1.05,.5)): sph((x,y,z),r,m)
def phone():
    cs('#1F6FD6'); m=mat('hand','#F4F1E8',.28,coat=.5); 
    def h():
        line([(1.5*math.cos(math.radians(20+i*14)),1.5*math.sin(math.radians(20+i*14))*.75,0) for i in range(11)],.52,m,round_=True)
        for s in(-1,1):
            o=grab(lambda:lathe(0,0,[(.3,0,0),(.62,.35,0),(.66,.6,0),(.6,.68,0),(.5,.66,0)],m,48)); e=bpy.data.objects.new('e',None); bpy.context.collection.objects.link(e)
            for q in o: q.parent=e
            e.location=(s*1.42,.42,0); e.rotation_euler=(math.pi/2,0,s*.12); EX.append(e)
    global EX; EX=[]; o=grab(h); o=[q for q in o if q.parent is None]+EX; tilt(o,math.pi/2,.35,0,(0,0,1.0))
def stadium():
    cs('#0B2D4A',.35,.25,cam=(0,-10,2.4),look=(0,0,2.1))
    for x in(-1.55,1.55):
        line([(x,.6,0),(x,.6,2.9)],.12,mat('mast','#8FA3B5',.35,.8),round_=True)
        def bank():
            slab(0,0,1.9,1.2,.08,-.15,0,mat('bank','#20303F',.4,.6),.03)
            for i in range(4):
                for j in range(3): disc(-.69+i*.46,-.37+j*.37,.15,.02,ink('#FFF3C9',3),24)
        tilt(grab(bank),math.pi/2,0,-.22*(1 if x>0 else -1),(x*.95,.45,3.2)); light(x*.9,-.4,3.1,.5,'#FFF1C4',160)
def tape():
    cs('#EFE3C8',look=(0,0,1.45))
    def t():
        slab(0,0,3.9,2.5,.2,-.45,0,mat('tb','#23262A',.4),.07); slab(0,.2,3.4,1.5,.12,0,.03,mat('tl','#E2602C',.5),.01); slab(0,.12,2.0,.72,.3,.02,.05,mat('tw','#111214',.3),.01)
        for x in(-.68,.68): lathe(x,.12,[(.27,.04,0),(.27,.09,0),(.16,.09,0),(.16,.05,0)],mat('hub','#F4F1E8',.4),40)
        slab(0,-1.0,2.4,.4,.05,0,.06,mat('tf','#2D3136',.4),.02)
        for x in(-1.7,1.7):
            for y in(-1.05,1.05): screw(x,y,.09)
    tilt(grab(t),math.pi/2-.25,0,.3,(0,0,1.45))
def under():
    cs('#0A5C8C',.5,.5,look=(0,0,1.7)); random.seed(12); m=mat('bub','#CFF4FF',.05,trans=1,ior=1.12,coat=1)
    for x,y,z,r in((-.3,0,1.6,.85),(.95,.2,2.5,.5),(-1.35,.3,2.55,.42),(.85,-.3,1.0,.38),(-1.2,-.3,.9,.28),(.2,.1,3.1,.26),(1.6,.3,1.6,.24),(-1.75,.5,1.7,.2)): sph((x,y,z),r,m)
    light(-2,1,5,1.5,'#7FE8FF',300)
def mega():
    cs('#F28A1C'); w=mat('mw','#F7F3EA',.35,coat=.4)
    def m():
        lathe(0,0,[(.34,-1.3,0),(.4,-.5,0),(.62,.3,0),(1.35,1.35,0),(1.45,1.4,0),(1.42,1.46,0),(1.28,1.38,0),(.55,.4,0),(.3,.1,0)],w,72); lathe(0,0,[(.46,-1.5,0),(.5,-1.2,0),(.42,-1.0,0)],mat('mr','#D8380F',.35,coat=.4),48); lathe(0,0,[(1.36,1.3,0),(1.5,1.4,0),(1.44,1.48,0)],mat('mr','#D8380F',.35,coat=.4),72)
        line([(-.5,0,-.6),(-1.05,0,-.75),(-1.05,0,-.25),(-.5,0,-.1)],.16,mat('mr','#D8380F',.35,coat=.4),round_=True)
    tilt(grab(m),1.15,.0,.85,(0,.2,1.65))
def night():
    cs('#141A45',.22,.25,cam=(0,-10,2.4),look=(0,0,1.9))
    sph((.75,1.5,2.75),.72,ink('#FFF0C2',1.3)); light(.75,.2,2.75,.8,'#FFE9B0',90)
    for x,y,r,c in((-1.9,.6,1.7,'#2C3A86'),(1.7,.2,1.5,'#222E70'),(-.2,-.6,1.25,'#182156')): sph((x,y,-.35),r,mat('hill'+c,c,.8))
C=dict(lead=lead,warm=warm,radio=radio,hook=hook,dark=dark,adlib=adlib,afro=afro,rap=rap,choir=choir,airy=airy,phone=phone,stadium=stadium,tape=tape,under=under,mega=mega,night=night)
if __name__=='__main__':
    for n in sys.argv[1:] or C: reset(); C[n](); go('c_'+n)
