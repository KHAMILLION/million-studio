# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import os, sys, json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *
import glob
def ff(n):
    g=[p for p in glob.glob('/root/**/*.ttf',recursive=True)+glob.glob('/usr/share/fonts/**/*.[to]tf',recursive=True)+glob.glob('/mnt/**/*.ttf',recursive=True)+glob.glob('/opt/**/*.ttf',recursive=True) if os.path.basename(p).startswith(n)]
    if not g: raise SystemExit('no font '+n)
    return bpy.data.fonts.load(sorted(g,key=len)[0])
W,H=10,8
def body(m,r=.35,depth=-1.2,bev=.09,w=W,h=H): return slab(0,0,w,h,r,depth,0,m,bev,seg=8)
def screws(m=None,ix=.42,iy=.42,w=W,h=H,r=.16):
    for a in(-1,1):
        for b in(-1,1): screw(a*(w/2-ix),b*(h/2-iy),r,m)
def window(x,y,w,h,r,back,rim,t=.12,z1=.12,depth=-.3,zb=.012):
    """a hole with a lit bottom, faked by a raised rim round a dark floor"""
    slab(x,y,w,h,r,-.1,zb,back,.004); return frame(x,y,w,h,r,t,0,z1,rim,.04)
def eq():
    bd=ff('SmoochSans'); random.seed(3)
    body(mat('graph','#4A4F53',.4,.9,brushed=True,bscale=28)); screws()
    window(0,1.35,8.7,3.9,.22,mat('scrn','#020604',.35),mat('rim','#08090A',.3,.6,coat=.4),.16,.2)
    gd=ink('#1B5A10',.35)
    for i in range(1,9): bar(-4.35+i*.967,1.35,.012,3.7,.016,gd)
    for j in range(1,5): bar(0,-.6+j*.78,8.5,.012,.016,gd)
    spot('screen',x=-4.35,y=3.3,z=.02,w=8.7,h=3.9)
    if not kit.PLATE:
        # the sound behind the curve
        for i in range(64):
            x=-4.15+i*8.3/63; a=max(.06,(1.9*math.exp(-((i-14)/11)**2)+1.35*math.exp(-((i-33)/9)**2)+.8*math.exp(-((i-50)/8)**2))*random.uniform(.55,1)); bar(x,-.52+a/2,.075,a,.018,ink('#2E9A0C',.55))
        def g(x,c,w,h): return h*math.exp(-((x-c)/w)**2)
        f=lambda x:1.35-1.9/(1+math.exp((x+3.65)*5))+g(x,-1.9,.75,-.75)+g(x,1.15,.9,.95)+.55/(1+math.exp(-(x-3)*3))
        line([(x/40,f(x/40),.05) for x in range(-170,171)],.075,ink('#66FF00',1),round_=True)
        for x in(-3.3,-1.9,1.15,3.6):
            lathe(x,f(x),[(.2,.05,0),(.2,.07,0)],ink('#FFFFFF',1),40); disc(x,f(x),.12,.075,ink('#0B2A03'))
    glass(0,1.35,8.7,3.9,.22)
    for x,v,n,c in((-3.45,.3,'LOW CUT','#66FF00'),(-1.15,.36,'LOW','#66FF00'),(1.15,.68,'MID','#66FF00'),(3.45,.6,'HIGH','#66FF00')):
        ticks(x,-2.35,.80,'#C9CDC6',11,.1,.024); knob(x,-2.35,.68,v,'metal',ptr='#0B0C0B',cap='#23262A'if 0 else None); text(n,x,-3.52,.33,'#E7EAE4',bd,space=1.12)
    text('MILLI EQ',-4.3,3.62,.36,'#F2F4EF',bd,align='LEFT',space=1.1); led(4.2,3.62,.09,'#66FF00')
def comp():
    bd=ff('Gloock'); sm=ff('InstrumentSans')
    body(mat('champ','#CFC9BC',.3,1,brushed=True,bscale=30)); screws()
    blk=mat('rimb','#0D0D0E',.28,coat=.6)
    window(0,1.35,6.3,3.6,.3,mat('face','#FFD98A',.6,emit=.55),blk,.26,.34)
    k='#241A10'; cx,cy,R=0,-.95,3.15
    A=lambda v:math.radians(140-100*v)
    line([(cx+R*math.cos(A(i/60)),cy+R*math.sin(A(i/60))) for i in range(43)],.04,ink(k),.02)
    line([(cx+R*math.cos(A(i/60)),cy+R*math.sin(A(i/60))) for i in range(42,61)],.09,ink('#C3260E'),.022)
    for i,t in enumerate(('20','10','7','5','3','1','0','3')):
        v=(0,.2,.32,.43,.55,.68,.76,1)[i]; t0=A(v); c=ink('#C3260E' if v>.7 else k); bar(cx+(R+.13)*math.cos(t0),cy+(R+.13)*math.sin(t0),.26,.035,.02,c,t0); text(t,cx+(R+.47)*math.cos(t0),cy+(R+.47)*math.sin(t0),.31,'#C3260E' if v>.7 else k,sm,.02)
    text('GAIN REDUCTION',0,1.0,.24,k,sm,.02,space=1.15)
    spot('needle',x=cx,y=cy,z=.16,r=R,a=.9)
    t=A(.52)
    if not kit.PLATE: line([(cx+.9*math.cos(t),cy+.9*math.sin(t),.16),(cx+(R+.12)*math.cos(t),cy+(R+.12)*math.sin(t),.16)],.045,mat('ndl','#1A0E08',.4),round_=True)
    slab(0,-.32,2.1,.5,.2,.012,.3,blk,.08); light(0,2.6,1.2,1.2,'#FFC46B',30); glass(0,1.35,6.3,3.6,.3,.26)
    for x,r,v,n in((-3.55,.92,.62,'THRESHOLD'),(3.55,.92,.45,'GAIN')):
        ticks(x,-2.2,r*1.1,k,11,.13,.03); knob(x,-2.2,r,v,'bakelite',cap='#C9CBCD'); text(n,x,-3.62,.27,k,sm,space=1.12)
    for x,v,n in((-1.3,.35,'ATTACK'),(0,.5,'RELEASE'),(1.3,.4,'RATIO')):
        ticks(x,-2.2,.52,k,7,.06,.02); knob(x,-2.2,.43,v,'bakelite'); text(n,x,-3.05,.2,k,sm,space=1.08)
    text('Milli Comp',0,-3.6,.46,k,bd); led(-4.1,3.1,.12,'#66FF00'); toggle(4.1,2.95,True,.95)
def space():
    bd=ff('PoiretOne'); sm=ff('Outfit'); random.seed(5)
    body(mat('navy','#28357E',.4,.2,bump=.12,bscale=120,coat=.55)); screws()
    br=mat('brass','#E3BC6E',.34,.8)
    window(0,1.1,8.5,3.55,.9,mat('dk','#07050F',.7),br,.14,.26)
    sp=mat('spring','#D8D4E8',.16,1)
    for j,y in enumerate((2.1,1.1,.1)):
        n=46+j*7; L=6.9; pts=[]
        for i in range(n*16+1):
            u=i/(n*16); a=2*math.pi*n*u; pts.append((-L/2+L*u,y+.27*math.cos(a)+.05*math.sin(u*9+j*2),.32+.27*math.sin(a)))
        line(pts,.055,sp,round_=True)
        for x in(-3.75,3.75): lathe(x,y,[(.16,0,0),(.16,.42,0),(.12,.46,0)],br,24)
    for x,c,e in((-2.8,'#8A4DFF',26),(0,'#4D7BFF',22),(2.8,'#C04DFF',26)): light(x,1.35,.12,.5,c,e*2.2 if kit.GLOW else e if not kit.PLATE else e*.25)
    glass(0,1.1,8.5,3.55,.9,.7)
    for x,v,n in((-3.3,.6,'SIZE'),(0,.42,'DAMPING'),(3.3,.35,'AMOUNT')):
        ticks(x,-2.25,.92,'#E9D9B0',11,.11,.024); knob(x,-2.25,.78,v,'cream',body='#EFE6D0',ptr='#141B52'); text(n,x,-3.52,.25,'#F1E6C8',sm,space=1.2)
    text('Milli Space',-4.0,3.42,.62,'#F1E6C8',bd,align='LEFT'); led(4.15,3.62,.09,'#66FF00')
def reel(x,y,a):
    al=mat('alu2','#C9CBCD',.2,1,brushed=True,bscale=20)
    lathe(x,y,[(.5,.1,0),(.5,.24,0),(.44,.27,0)],al,64)
    for k in range(3):
        t=a+k*2*math.pi/3; slab(x+.95*math.cos(t),y+.95*math.sin(t),1.0,.34,.12,.16,.2,al,.015).rotation_euler[2]=t
    line([(x+1.42*math.cos(i/60*2*math.pi),y+1.42*math.sin(i/60*2*math.pi),.2) for i in range(60)],.09,al,closed=True,round_=True); lathe(x,y,[(.12,.2,0),(.12,.34,0),(.08,.36,0)],mat('dk3','#111111',.4),24)
def echo():
    bd=ff('EricaOne'); sm=ff('Outfit')
    body(mat('sage','#7E9A7A',.48,bump=.1,bscale=140,coat=.25)); screws()
    window(0,1.2,8.6,3.45,.35,mat('dk2','#15130F',.55),mat('ivy','#EFE7D2',.35,coat=.4),.16,.22)
    al=mat('alu2','#C9CBCD',.2,1,brushed=True,bscale=20); tp=mat('tape','#3A2216',.32,coat=.3)
    for x,r,a in((-2.55,1.0,.3),(2.55,1.28,.9)):
        lathe(x,1.35,[(r,.02,0),(r,.16,0)],tp,96); lathe(x,1.35,[(.5,.1,0),(.5,.24,0),(.44,.27,0)],al,64)
        spot('reel',x=x,y=1.35,z=.2,r=1.5)
        if not kit.PLATE: reel(x,1.35,a)
    line([(-3.4,.8,.12),(-2.4,-.13,.12),(-1.0,-.23,.12),(1.0,-.23,.12),(2.6,-.15,.12),(3.75,.85,.12)],.07,tp,round_=True)
    for x in(-1,-.33,.33,1): slab(x,-.09,.42,.52,.06,.01,.3,al,.04)
    light(0,2.6,2.2,2,'#FFD9A0',30); glass(0,1.2,8.6,3.45,.35,.45)
    for x,v,n in((-3.3,.38,'TIME'),(0,.45,'REPEATS'),(3.3,.34,'AMOUNT')):
        ticks(x,-2.2,.95,'#22301F',11,.11,.028); knob(x,-2.2,.82,v,'bakelite',cap='#E2602C'); text(n,x,-3.5,.27,'#1B2718',sm,space=1.15)
    text('milli echo',-4.0,3.42,.52,'#F5EFDC',bd,align='LEFT'); led(4.15,3.62,.09,'#66FF00')
def deess():
    bd=ff('Outfit'); 
    body(mat('ivory','#ECECE8',.3,bump=.05,bscale=150,coat=.5),1.1); 
    window(0,2.55,7.4,.95,.47,mat('dk4','#06090A',.4),mat('grey','#C9CCCB',.3,.6),.08,.12)
    for i in range(26):
        x=-3.35+i*.268; on=8<i<19 and not kit.PLATE; spot('bar',x=x,y=2.55,z=.03,w=.15,h=.5,color='#00D9FF'); bar(x,2.55,.15,.5 if on else .5,.03,ink('#00D9FF' if on else '#123038',1 if on else 0))
    glass(0,2.55,7.4,.95,.47)
    ticks(0,-.6,1.95,'#20282A',21,.16,.03,lit=.55,litc='#00B8E0'); knob(0,-.6,1.72,.55,'rubber',body='#1A1C1E',cap='#ECECE8',ptr='#00D9FF')
    for x,v,n in((-3.65,.6,'FREQ'),(3.65,.4,'RANGE')):
        ticks(x,-.9,.68,'#20282A',7,.08,.022); knob(x,-.9,.56,v,'rubber',body='#1A1C1E',ptr='#00D9FF'); text(n,x,-1.95,.24,'#20282A',bd,space=1.12)
    text('milli de-ess',0,-3.3,.52,'#20282A',bd); led(3.95,-3.15,.1,'#66FF00')
def gate():
    bd=ff('BigShoulders'); o=-.42
    body(mat('gun','#6B737B',.42,.8,bump=.1,bscale=90)); screws()
    slab(0,o,9.1,6.0,.2,0,.05,mat('pan','#15181B',.5,bump=.08,bscale=120),.03)
    for j,(x,v,n) in enumerate(((-3.3,.62,'THRESHOLD'),(-1.45,.3,'HOLD'),(.4,.45,'RELEASE'))):
        slab(x,o+.35,.22,4.5,.1,.05,.07,mat('slot','#000000',.8),.01)
        for i in range(11): bar(x-.46,o-1.75+i*.42,.24,.026,.052,ink('#A9B0B7')); bar(x+.46,o-1.75+i*.42,.24,.026,.052,ink('#A9B0B7'))
        y=o-1.75+v*4.2; spot('fader',x=x,y=o-1.75,z=.42,h=4.2)
        if not kit.PLATE: slab(x,y,.82,1.2,.1,.06,.42,mat('fad','#D9DCDE',.25,1,brushed=True,bscale=20),.12); bar(x,y,.82,.09,.421,ink('#F5C400'))
        text(n,x,o-2.5,.36,'#FFFFFF',bd,.055,space=1.1)
    window(2.95,o,2.05,5.2,.12,mat('dk5','#050505',.5),mat('blk2','#0A0A0B',.3,coat=.5),.08,.16,zb=.062)
    for i in range(18):
        on=i<11 and not kit.PLATE; c=('#66FF00' if i<10 else '#F5C400' if i<15 else '#FF3B20')
        spot('bar',x=2.95,y=o-2.3+i*.27,z=.1,w=1.62,h=.18,color=c)
        for s in(-.45,.45): slab(2.95+s,o-2.3+i*.27,.72,.18,.04,.062,.1,mat('sg'+c,c,.3,emit=.9) if on else mat('sgo'+c,{'#66FF00':'#0F2606','#F5C400':'#2A2305','#FF3B20':'#2A0B06'}[c],.3),.02)
    text('MILLI GATE',-4.0,3.28,.66,'#FFFFFF',bd,align='LEFT',space=1.05); led(4.0,3.28,.12,'#66FF00')
def heat():
    bd=ff('Boldonse'); sm=ff('InstrumentSans'); random.seed(2)
    body(mat('tolex','#4A2E22',.6,bump=.8,bscale=26),.6)
    cop=mat('cop','#E08B52',.3,.85)
    frame(0,0,9.0,7.0,.35,.06,0,.09,cop,.03)
    fil=ink('#FF7A1F',26) if not kit.PLATE or kit.GLOW else mat('cold','#7A3A1C',.5,emit=.45)
    window(0,1.5,8.2,3.5,.3,mat('dk6','#1A0B06',.8),cop,.12,.2)
    for x in(-2.6,0,2.6):
        lathe(x,.0,[(.72,0,0),(.72,.3,0),(.6,.36,0)],mat('sock','#26211E',.4),48)
        slab(x,1.5,.62,1.75,.12,.18,.42,mat('plate','#4A443F',.35,.9),.04)
        for q in(-.13,.13): line([(x+q,.75,.5),(x+q,2.25,.5)],.055,fil,round_=True)
        line([(x-.13,2.25,.5),(x+.13,2.25,.5)],.055,fil,round_=True)
        slab(x,2.62,.9,.16,.05,.2,.5,mat('mica','#8A8178',.4,.5),.03); light(x,1.4,.75,.3,'#FF6A1A',42 if not kit.PLATE or kit.GLOW else 5)
        me=bpy.data.meshes.new('t'); 
        prof=[(.02,3.15),(.2,3.12),(.34,2.98),(.62,2.8),(.78,2.5),(.8,1.6),(.78,.6),(.66,.22)]; v=[];f=[];n=40
        for r,y in prof:
            for i in range(n): a=2*math.pi*i/n; v.append((x+r*math.cos(a),y,.8+r*math.sin(a)*.7))
        for j in range(len(prof)-1):
            for i in range(n): a=j*n+i;b=j*n+(i+1)%n; f.append((a,b,b+n,a+n))
        me.from_pydata(v,[],f); me.update(); glass(50,50,1,1,.1); o=add(me,MAT['glass']); [setattr(p,'use_smooth',True) for p in me.polygons]
    for x,v,n in((-3.2,.66,'HEAT'),(0,.4,'TONE'),(3.2,.5,'AMOUNT')):
        ticks(x,-2.25,.8,'#FFC79C',11,.11,.026); knob(x,-2.25,.7,v,'bakelite',cap='#B87333'); text(n,x,-3.24,.23,'#FFC79C',sm,space=1.2)
    text('MILLI HEAT',0,-.98,.36,'#FFC79C',bd,space=1.05); led(3.95,-.95,.1,'#66FF00')
def motion():
    bd=ff('Tektur'); sm=ff('Outfit')
    body(mat('teal','#0FA5A0',.3,.25,bump=.06,bscale=140,coat=.7),.7,w=8.2); screws(w=8.2,ix=.55,iy=.55)
    for x,v,n in((-2.4,.4,'SPEED'),(0,.62,'DEPTH'),(2.4,.45,'AMOUNT')):
        ticks(x,2.0,.9,'#063B3A',11,.1,.03); knob(x,2.0,.78,v,'cream',body='#F4F1E6',ptr='#063B3A'); text(n,x,.78,.27,'#052E2D',sm,space=1.12)
    for k in range(5): line([(-3.3+i/20,-.35-.0*k+(.42-.075*k)*math.sin(i/20*2.1+k*.55),.012) for i in range(133)],.075,ink(('#F4F1E6','#BDF3EF','#7FE3DE','#0A6B69','#063B3A')[k]),.012)
    text('MILLI MOTION',0,-1.35,.62,'#F4F1E6',bd); footsw(0,-2.65,.52)
    for x,n,on in((-2.6,'CHORUS',True),(-1.5,'FLANGE',False),(1.5,'PHASE',False)): led(x,-2.55,.12,'#66FF00',on); text(n,x,-3.0,.19,'#052E2D',sm)
    led(2.6,-2.55,.12,'#FF3B20',False); text('ON',2.6,-3.0,.19,'#052E2D',sm)
def dirt():
    bd=ff('ArchivoBlack'); sm=ff('InstrumentSans')
    body(mat('red','#D8380F',.38,.2,bump=.16,bscale=110,coat=.45),.35,w=8.2); screws(w=8.2,ix=.5,iy=.5)
    slab(0,-2.05,7.2,3.1,.3,0,.07,mat('rubpad','#111111',.75,bump=.5,bscale=40),.04)
    for i in range(9): slab(0,-3.25+i*.3,6.7,.13,.05,.06,.13,mat('rubpad2','#191919',.7),.03)
    for x,v,n in((-2.4,.72,'DRIVE'),(0,.5,'TONE'),(2.4,.55,'LEVEL')):
        ticks(x,2.1,.92,'#1A0703',11,.12,.034); knob(x,2.1,.8,v,'bakelite',cap='#C9CBCD'); text(n,x,.85,.29,'#1A0703',sm,space=1.1)
    text('MILLI DIRT',0,.1,.82,'#FFF3E6',bd); led(3.25,.1,.12,'#66FF00')
def limit():
    bd=ff('Jura'); 
    body(mat('steel','#26303D',.34,.9,brushed=True,bscale=30)); screws()
    window(0,1.7,8.6,2.9,.2,mat('dk7','#04070A',.4),mat('rim7','#0A0D11',.3,.6,coat=.4),.14,.18)
    for row,(y,k) in enumerate(((2.35,31),(1.45,28))):
        for i in range(38):
            on=i<k and not kit.PLATE; c='#66FF00' if i<27 else '#F5C400' if i<33 else '#FF3B20'
            spot('bar',x=-3.95+i*.2135,y=y,z=.04,w=.14,h=.62,color=c)
            slab(-3.95+i*.2135,y,.14,.62,.03,.012,.04,mat('l'+c,c,.3,emit=.9) if on else mat('lo'+c,{'#66FF00':'#0D2106','#F5C400':'#292105','#FF3B20':'#2A0B06'}[c],.3),.015)
    for i,t in enumerate(('-48','-36','-24','-12','-6','0')): text(t,-3.7+i*1.5,.68,.26,'#8FA0B3',bd,.02)
    glass(0,1.7,8.6,2.9,.2)
    ticks(0,-2.05,1.42,'#C7D3E0',21,.13,.028,lit=.6,litc='#66FF00'); knob(0,-2.05,1.24,.6,'metal',ptr='#10151B')
    for x,v,n in((-3.2,.8,'CEILING'),(3.2,.3,'RELEASE')): ticks(x,-1.95,.74,'#C7D3E0',9,.09,.022); knob(x,-1.95,.62,v,'metal',ptr='#10151B'); text(n,x,-3.1,.28,'#DDE6EF',bd,space=1.1)
    text('MILLI LIMIT',-4.25,3.62,.4,'#EDF3F8',bd,align='LEFT',space=1.15); led(4.15,3.62,.09,'#66FF00')
def wide():
    bd=ff('NationalPark'); random.seed(8)
    body(mat('plum','#4A1E78',.34,.35,bump=.06,bscale=140,coat=.6)); screws()
    lathe(-1.9,.2,[(2.75,0,0),(2.75,.16,0),(2.6,.24,0),(2.42,.22,0),(2.38,.03,0)],mat('chr','#D5D7D9',.14,1),96); disc(-1.9,.2,2.4,.034,mat('crt','#050108',.3))
    for r in(.8,1.6): line([(-1.9+r*math.cos(i/50*2*math.pi),.2+r*math.sin(i/50*2*math.pi)) for i in range(50)],.016,ink('#6B3BA8',.5),.04,True)
    for a in(0,45,90,135): bar(-1.9,.2,4.6,.014,.04,ink('#6B3BA8',.5),math.radians(a))
    pts=[]
    for i in range(900):
        t=i*.09; a=1.75*math.sin(t*1.0+.3)*(.55+.45*math.sin(t*.071)); b=1.15*math.sin(t*1.49+1.1)*(.5+.5*math.cos(t*.053)); pts.append((-1.9+(b-a*.12),.2+a,.06))
    spot('scope',x=-1.9,y=.2,z=.06,r=2.1)
    if not kit.PLATE: line(pts,.02,ink('#F08CFF',1),round_=True)
    ticks(3.05,1.25,1.3,'#E6D2FF',11,.13,.03,lit=.7,litc='#66FF00'); knob(3.05,1.25,1.12,.7,'metal',ptr='#2B0F48'); text('WIDTH',3.05,-.45,.34,'#F1E6FF',bd,space=1.1)
    ticks(3.05,-1.75,.62,'#E6D2FF',7,.08,.022); knob(3.05,-1.75,.52,.4,'metal',ptr='#2B0F48'); text('BASS MONO',3.05,-2.72,.24,'#F1E6FF',bd)
    text('Milli Wide',-4.3,-3.45,.56,'#F1E6FF',bd,align='LEFT'); led(4.15,3.5,.1,'#66FF00')
def tune():
    bd=ff('InterDisplay-Black'); 
    body(mat('blkg','#262A27',.3,.5,coat=.6),.8); 
    tl=mat('rng','#1A1D1A',.3,.8); lathe(0,.75,[(2.95,0,0),(2.95,.05,0),(2.88,.09,0)],tl,128)
    ticks(0,.75,2.25,'#2C5A12',55,.38,.075,False,lit=.88,litc='#66FF00',z=.1); knob(0,.75,1.95,.88,'rubber',body='#151716',cap='#0C0D0D',ptr='#66FF00')
    for i in range(7):
        on=i in(0,2,4,5); slab(-3.6+i*1.2,-3.0,1.08,1.35,.12,0,.12,mat('kw'+str(on),'#F3F5F0' if on else '#8B8F89',.25,coat=.5),.05)
        if on: slab(-3.6+i*1.2,-3.38,.5,.1,.04,.12,.14,ink('#66FF00',1),.005)
    for i in(0,1,3,4,5): slab(-3.0+i*1.2,-2.72,.66,.82,.09,0,.26,mat('kb','#0A0A0A',.25,coat=.7),.06)
    text('milli tune',-4.2,3.35,.44,'#FFFFFF',ff('Outfit'),align='LEFT'); led(4.1,3.35,.1,'#66FF00')
def synth():
    bd=ff('Tektur'); sm=ff('Outfit'); wd=mat('wood','#7A4320',.42,bump=.35,bscale=5,coat=.4)
    slab(0,0,W,H,.3,-1.2,-.02,wd,.09,seg=8); slab(0,0,8.9,H-.14,.12,-.6,.03,mat('blks','#1D2022',.45,.5,bump=.06,bscale=140),.05)
    window(-2.35,2.05,3.6,2.4,.12,mat('scrs','#030803',.4),mat('rims','#08090A',.3,.6,coat=.4),.12,.16)
    for k,(a,c) in enumerate(((.75,'#66FF00'),(.5,'#2F8400'),(.28,'#1B4D05'))): line([(-3.95+i*.04,2.05+a*math.sin(i*.157+k*.7)*(1 if (i*.157)%6.28<3.14 else .55),.05+.01*(3-k)) for i in range(81)],.055,ink(c,1),round_=True)
    for i,(x,n,v,c) in enumerate(((.55,'CUTOFF',.72,'#66FF00'),(2.05,'RESO',.24,'#66FF00'),(3.55,'DRIVE',.35,'#66FF00'))): ticks(x,2.5,.6,'#DDE2DC',9,.09,.022); knob(x,2.5,.5,v,'rubber',body='#101112',cap='#3E4540',ptr='#66FF00'); text(n,x,1.62,.22,'#EDEFEA',sm,.035)
    for i,(x,n,v) in enumerate(((.55,'ATTACK',.48),(2.05,'RELEASE',.8),(3.55,'LFO',.3))): ticks(x,.75,.5,'#DDE2DC',9,.08,.02); knob(x,.75,.4,v,'rubber',body='#101112',cap='#3E4540',ptr='#FFFFFF'); text(n,x,.0,.22,'#EDEFEA',sm,.035)
    text('MILLI SYNTH',-4.15,.3,.42,'#FFFFFF',bd,.035,align='LEFT'); led(4.05,3.45,.09,'#66FF00')
    for i in range(10): slab(-3.96+i*.88,-2.15,.83,3.1,.08,0,.3 if i!=4 else .2,mat('wk','#F6F6F0',.22,coat=.6),.05)
    for i in(0,1,3,4,5,7,8): slab(-3.52+i*.88,-1.5,.5,1.8,.06,0,.62,mat('bk','#0B0B0C',.25,coat=.7),.07)
def drums():
    bd=ff('Anton'); sm=ff('Outfit')
    body(mat('chalk','#D9D6CC',.42,bump=.07,bscale=140,coat=.3),.45); screws(ix=.36,iy=.36,r=.13)
    lit={0,5,6,10,15}; col={0:'#66FF00',5:'#66FF00',6:'#FFFFFF',10:'#FF6A2B',15:'#66FF00'}
    for i in range(16):
        x=-1.15+(i%4)*1.45; y=2.45-(i//4)*1.45; slab(x,y,1.32,1.32,.16,0,.03,mat('well','#1B1B1A',.6),.01); on=i in lit
        slab(x,y,1.16,1.16,.15,.02,.3,mat('pd'+str(i),col.get(i,'#4A4C4B'),.5,emit=.75 if on else 0),.08)
    for j,(n,v) in enumerate((('KICK',.6),('SNARE',.45),('HATS',.3))): y=2.0-j*1.8; ticks(-3.45,y,.58,'#22221F',9,.07,.022); knob(-3.45,y,.48,v,'bakelite',cap='#E2602C'); text(n,-3.45,y-.84,.24,'#22221F',sm,space=1.1)
    text('MILLI DRUMS',-4.35,-3.3,.56,'#1B1B19',bd,align='LEFT',space=1.03); led(-4.1,3.3,.1,'#66FF00')
def voice():
    bd=ff('YoungSerif'); sm=ff('Outfit')
    body(mat('coral','#FF5A76',.3,.1,bump=.05,bscale=150,coat=.7),1.2); screws(ix=.75,iy=.75)
    slab(0,1.05,8.4,3.75,1.0,0,.05,mat('cor2','#7E1030',.45,coat=.4),.03)
    for j in range(7):  # a mouth of sound
        a=1.5-.235*j; line([(-3.6+i*.06,1.05+a*math.sin(math.pi*i/120)*(1+.18*math.sin(i*.42+j)),.09) for i in range(121)],.05,ink(('#FFD5DC','#FFB3C0','#FF8FA3')[j%3]),.09); line([(-3.6+i*.06,1.05-a*math.sin(math.pi*i/120)*(1+.18*math.sin(i*.42+j+1)),.09) for i in range(121)],.05,ink(('#FFD5DC','#FFB3C0','#FF8FA3')[j%3]),.09)
    for x,v,n in((-1.75,.62,'PITCH'),(1.75,.42,'THROAT')): lathe(x,1.05,[(1.42,.04,0),(1.42,.12,0),(1.36,.15,0)],mat('cor3','#FFE9EC',.35,coat=.5),96); ticks(x,1.05,1.1,'#7E1030',13,.14,.035,z=.16); knob(x,1.05,.98,v,'cream',body='#FFF3F0',ptr='#7E1030'); text(n,x,-1.2,.32,'#4A0519',sm,space=1.15)
    for x,v,n in((1.05,.25,'DRIVE'),(3.2,.9,'AMOUNT')): ticks(x,-2.35,.7,'#7E1030',9,.09,.026); knob(x,-2.35,.6,v,'cream',body='#FFF3F0',ptr='#7E1030'); text(n,x,-3.4,.23,'#4A0519',sm,space=1.12)
    text('Milli Voice',-4.1,-2.45,.72,'#FFF3F0',bd,align='LEFT'); led(-3.9,-3.3,.1,'#66FF00')
def muffle():
    bd=ff('Outfit'); random.seed(4); body(mat('denim','#2F4C86',.85,bump=1.0,bscale=38),.9)
    st=mat('stitch','#F0A24A',.6)  # sewn all the way round
    for w,h,r in((9.35,7.35,.65),(9.05,7.05,.55)):
        q=rr(w,h,r,14); pts=[]
        for i in range(len(q)):
            a,b=Vector(q[i]),Vector(q[(i+1)%len(q)]); n=max(1,int((b-a).length/.06)); pts+=[a+(b-a)*k/n for k in range(n)]
        for i in range(0,len(pts)-3,6): line([(p.x,p.y,.03) for p in pts[i:i+4]],.055,st,round_=True)
    lathe(0,.55,[(2.62,-.02,0),(2.62,.1,0),(2.5,.17,0)],mat('lth','#7A4526',.6,bump=.5,bscale=30),120)
    ticks(0,.55,2.12,'#F4E3C8',41,.24,.045,z=.18); knob(0,.55,1.88,.24,'rubber',body='#131B2E',cap='#20304F',ptr='#F0A24A')
    for x,v,n in((-3.7,.3,'EDGE'),(3.7,.95,'AMOUNT')): ticks(x,-2.2,.62,'#F4E3C8',7,.08,.026,z=.03); knob(x,-2.2,.52,v,'rubber',body='#131B2E',ptr='#F0A24A'); text(n,x,-1.25,.24,'#F4E3C8',bd,.04,space=1.12)
    text('DARK',-2.3,-1.72,.26,'#F4E3C8',bd,.04); text('THIN',2.3,-1.72,.26,'#F4E3C8',bd,.04)
    slab(0,-2.95,3.6,.72,.1,0,.06,mat('patch','#7A4526',.6,bump=.5,bscale=30),.03); text('milli muffle',0,-2.95,.42,'#F4E3C8',bd,.07); led(3.9,3.0,.1,'#66FF00')
def smash():
    bd=ff('ArchivoBlack'); sm=ff('ArchivoBlack'); yel=mat('yel','#FFC21A',.42,.1,bump=.25,bscale=80,coat=.35); blk=mat('haz','#101010',.5,bump=.2,bscale=80)
    body(yel,.2); screws()
    for y in(3.2,):
        slab(0,y,8.3,.8,.02,0,.05,blk,.01)
        for i in range(8): o=bar(-3.72+i*1.02,y,.42,.98,.051,yel,-.6)
    slab(0,3.86,9.6,.24,.02,0,.06,yel,.01); slab(0,2.55,9.6,.27,.02,0,.06,yel,.01)
    text('MILLI SMASH',0,1.55,1.0,'#101010',bd,space=.96)
    r=random.Random(9); x,y=-4.6,.75; pts=[(x,y)]
    while x<4.6: x+=r.uniform(.3,.75); y=.72+r.uniform(-.25,.25); pts.append((x,y))
    line([(a,b,.012) for a,b in pts],.05,ink('#101010'))
    for i in range(2,len(pts)-2,3): a,b=pts[i]; line([(a,b,.012),(a+r.uniform(-.3,.3),b-.35,.012)],.03,ink('#101010'))
    for x,v,n in((-3.45,.7,'PUSH'),(-1.15,.6,'FUZZ'),(1.15,.5,'TONE'),(3.45,.5,'LEVEL')): ticks(x,-1.5,1.02,'#101010',11,.15,.05); knob(x,-1.5,.88,v,'bakelite',cap='#C9CBCD',ptr='#FFC21A'); text(n,x,-3.0,.36,'#101010',sm,space=1.05)
    led(4.3,1.55,.12,'#66FF00')
def shimmer():
    bd=ff('Italiana'); sm=ff('Outfit'); body(mat('pearl','#E9E4F4',.16,.35,bump=.04,bscale=150,coat=1),1.0)
    window(0,.95,8.6,3.6,.9,mat('nite','#04030E',.5),mat('rimp','#C9BFE6',.15,1),.1,.2)
    r=random.Random(12)
    for k in range(16):  # northern lights
        u=k/15; c=('#5BFFD0','#58D6FF','#8A8CFF','#D88BFF','#FF9BDD')[min(4,int(u*5))]; line([(-4.1+i*.0686,.0+1.7*u+.42*math.sin(i*.05+k*.33)+.2*math.sin(i*.13+k*.7),.03+.004*k) for i in range(121)],.05+.05*u,ink(c,.55+.4*u),.03)
    for i in range(70): disc(r.uniform(-4.1,4.1),r.uniform(-.6,2.5),r.uniform(.012,.035),.04,ink('#FFFFFF',1),12)
    glass(0,.95,8.6,3.6,.9)
    for x,v,n in((-3.1,.6,'SIZE'),(0,.55,'SHINE'),(3.1,.4,'AMOUNT')): ticks(x,-2.05,.95,'#5D4F86',21,.1,.02); knob(x,-2.05,.82,v,'metal',body='#D9D0EE',ptr='#4B3B78'); text(n,x,-3.3,.24,'#4B3B78',sm,space=1.25)
    text('Milli Shimmer',-4.0,3.42,.56,'#4B3B78',bd,align='LEFT'); led(4.0,3.42,.09,'#66FF00')
def stack():
    bd=ff('Outfit'); body(mat('clay','#C6532E',.5,bump=.18,bscale=60,coat=.2),.5); screws()
    slab(0,1.05,8.8,4.3,.35,0,.05,mat('stage','#3A150B',.55),.03); sk=['#FFD9A8','#F2A65A','#8C4A2B','#5B2C1A','#F6E7D2']; r=random.Random(6)
    for row,n in enumerate((4,5,7)):  # sixteen singers, three steps
        R=1.55+1.05*row
        for i in range(n):
            a=math.radians(28+124*(i+.5)/n); x=R*1.18*math.cos(a); y=-.72+R*.98*math.sin(a); c=sk[r.randrange(5)]; z=.1+.16*row
            lathe(x,y,[(.42,z-.1,0),(.42,z+.12,0),(.3,z+.24,0)],mat('robe'+str(row),('#66FF00','#2FA84A','#0F5D33')[row],.4,coat=.4),48); lathe(x,y+.12,[(.22,z+.2,0),(.22,z+.42,0),(.12,z+.52,0)],mat('hd'+c,c,.45,coat=.3),40)
    for x,v,n in((-3.4,.35,'VOICES'),(-1.13,.4,'LOOSE'),(1.13,.9,'WIDTH'),(3.4,.6,'AMOUNT')): ticks(x,-2.35,.8,'#FFE8D6',11,.1,.028); knob(x,-2.35,.68,v,'bakelite',cap='#F2A65A'); text(n,x,-3.46,.25,'#FFE8D6',bd,space=1.12)
    text('milli stack',-4.1,2.85,.5,'#FFE8D6',ff('Outfit'),.06,align='LEFT'); led(3.95,2.8,.1,'#66FF00')
def rattle():
    bd=ff('Gloock'); sm=ff('Outfit'); body(mat('sand','#B8A06A',.55,bump=.3,bscale=50),.6); screws()
    for row in range(5):  # the skin of a snake
        for i in range(13):
            x=-4.5+i*.75+(.375 if row%2 else 0); y=2.95-row*.62
            if abs(x)>4.45: continue
            c=('#3B3A1E','#6E6A34','#D9C88E')[(i+row*2)%3]; o=slab(0,0,.56,.56,.09,.01,.12,mat('sc'+c,c,.32,coat=.6),.06); o.location=(x,y,0); o.rotation_euler[2]=math.pi/4; o.scale=(1.25,.8,1)
    text('Milli Rattle',0,-.45,.74,'#2A2911',bd)
    for x,v,n in((-3.05,.6,'SPEED'),(0,.8,'HARDNESS'),(3.05,.9,'DEPTH')): ticks(x,-2.1,.95,'#2A2911',11,.13,.034); knob(x,-2.1,.82,v,'bakelite',body='#23220F',cap='#D9C88E'); text(n,x,-3.42,.27,'#2A2911',sm,space=1.14)
    led(4.1,-.45,.11,'#66FF00')
def chop():
    bd=ff('BigShoulders'); body(mat('ink2','#17181D',.4,.5,bump=.08,bscale=120),.25); screws(); r=random.Random(21); cols=['#66FF00','#FF3D7F','#22C7FF','#FFB01F','#8E5BFF','#F4F4F0']
    slab(0,1.3,9.0,4.0,.2,0,.04,mat('wl2','#08080A',.7),.01)
    for i in range(16):
        k=r.randrange(4); c=cols[r.randrange(6)]; x=-4.12+i*.55
        for j in range(4): on=j==k or r.random()<.12; slab(x,2.62-j*.88,.42,.72,.08,.02,.2 if on else .1,mat('tile'+c if on else 'tileo',c if on else '#22242B',.35,coat=.6,emit=.2 if on else 0),.05)
    for x,v,n in((-3.45,.4,'TIME'),(-1.15,.5,'WILD'),(1.15,.35,'JUMP'),(3.45,.6,'LENGTH')): ticks(x,-1.95,.82,'#C9CDD6',11,.1,.026); knob(x,-1.95,.7,v,'metal',ptr='#15161A'); text(n,x,-3.0,.34,'#F2F4F8',bd,space=1.12)
    text('MILLI CHOP',0,-3.55,.4,'#F2F4F8',bd,space=1.3); led(4.2,-3.55,.1,'#66FF00')
def backwards():
    bd=ff('Tektur'); sm=ff('Outfit'); body(mat('mid','#0E1D4A',.3,.3,bump=.06,bscale=140,coat=.7),.5); screws()
    for i in range(6):  # arrows that point back
        x=3.5-i*1.32; t=(i+1)/6; line([(x+.62,2.95,.03),(x-.55,1.25,.03),(x+.62,-.45,.03)],.3,mat('ar'+str(i),['#1B2C63','#3B3A78','#7A4470','#C25A4C','#F0772F','#FFA22E'][i],.35,coat=.5,emit=.12*t),round_=False)
    o=text('MILLI',-.35,-1.12,.5,'#FFFFFF',bd,align='RIGHT'); m=text('BACKWARDS',.0,-1.12,.5,'#FFA22E',bd,align='LEFT'); 
    for x,v,n in((-3.0,.5,'TIME'),(0,.3,'REPEATS'),(3.0,.6,'AMOUNT')): ticks(x,-2.45,.8,'#C9D3F5',11,.1,.026); knob(x,-2.45,.68,v,'cream',body='#F5F1E8',ptr='#0E1D4A'); text(n,x,-3.55,.24,'#DDE4FA',sm,space=1.15)
    led(4.2,-1.12,.1,'#66FF00')
def lofi():
    bd=ff('EricaOne'); sm=ff('InstrumentSans'); body(mat('wood2','#6B3A1E',.45,bump=.3,bscale=5,coat=.4),.7); slab(0,.02,9.2,7.2,.45,0,.08,mat('bei','#E4D6B4',.55,bump=.12,bscale=140),.05)
    slab(-1.7,1.35,5.2,3.7,.3,.05,.1,mat('cl','#8C7A55',.9,bump=1.2,bscale=22),.02)
    for i in range(11): slab(-1.7,2.95-i*.32,5.0,.13,.06,.1,.24,mat('slat','#3B2A1C',.4,coat=.4),.04)
    lathe(2.75,1.6,[(1.3,.08,0),(1.3,.18,0),(1.2,.22,0),(1.14,.12,0)],mat('br2','#CFA760',.3,.9),80); disc(2.75,1.6,1.14,.125,mat('face','#FFE3A6',.6,emit=.5)); 
    for i in range(17): t=math.radians(200-220*i/16); bar(2.75+.92*math.cos(t),1.6+.92*math.sin(t),.2 if i%4==0 else .12,.03,.13,ink('#4A2A12'),t)
    for i,t in enumerate(('30','60','90','20')): a=math.radians(200-220*i/3); text(t,2.75+.62*math.cos(a),1.6+.62*math.sin(a),.2,'#4A2A12',sm,.13)
    t=math.radians(75); line([(2.75-.2*math.cos(t),1.6-.2*math.sin(t),.17),(2.75+1.0*math.cos(t),1.6+1.0*math.sin(t),.17)],.04,mat('hand','#C3260E',.4),round_=True); lathe(2.75,1.6,[(.12,.12,0),(.12,.24,0),(.06,.26,0)],mat('br2','#CFA760',.3,.9),24)
    text('milli lo-fi',2.75,-.35,.46,'#3B2A1C',bd,.09)
    for x,v,n in((-3.4,.6,'AGE'),(-1.13,.35,'WOBBLE'),(1.13,.3,'DUST'),(3.4,.9,'AMOUNT')): ticks(x,-1.95,.78,'#3B2A1C',11,.1,.028,z=.09); lathe(x,-1.95,[(.7,.06,0),(.7,.09,0)],mat('cl2','#CDBB92',.6),48); knob(x,-1.95,.66,v,'bakelite',body='#4A2A18',cap='#CFA760'); text(n,x,-3.05,.25,'#3B2A1C',sm,.09,space=1.12)
    led(4.1,-.35,.1,'#66FF00')
def pingpong():
    bd=ff('BigShoulders'); body(mat('ply','#C98A4B',.42,bump=.15,bscale=40,coat=.35),.45); screws()
    slab(0,1.05,9.1,4.3,.12,0,.07,mat('court','#0E5A43',.5,bump=.1,bscale=150,coat=.2),.02); wl=ink('#F4F6EE')
    for y in(3.06,-.96): bar(0,y,8.8,.06,.072,wl)
    for x in(-4.37,4.37): bar(x,1.05,.06,4.08,.072,wl)
    bar(-2.3,1.05,4.1,.03,.072,wl); bar(2.3,1.05,4.1,.03,.072,wl)
    for x,s,c in((-3.35,1,'#D8321F'),(3.35,-1,'#17181B')):  # two bats
        lathe(x,1.25,[(.86,.1,0),(.86,.2,0),(.82,.23,0)],mat('wd','#D9A868',.5),80); lathe(x,1.25,[(.8,.22,0),(.8,.27,0),(.77,.285,0)],mat('bat'+c,c,.62),80)
        slab(x-.16*s,.02,.34,.95,.08,.1,.24,mat('wd','#D9A868',.5),.04).rotation_euler[2]=-.13*s
    for i in range(23): bar(-.11+.01*i,1.05,.004,4.3,.35,ink('#F4F6EE')) if i%11==0 else None
    for i in range(20): bar(0,-.95+i*.21,.22,.018,.34,ink('#DDE2DA'))
    spot('ball',x=-2.2,y=1.25,z=.5,w=4.4,r=.2)
    if not kit.PLATE:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.21,location=(1.35,1.75,.55)); o=bpy.context.object; o.data.materials.append(mat('pp','#FFB01F',.35,coat=.3)); [setattr(p,'use_smooth',True) for p in o.data.polygons]
        for i,x in enumerate((.85,.45,.1)): disc(x,1.75+.0*i,.12-.03*i,.4,ink('#FFB01F',.3),24)
    for x,v,n in((-3.45,.4,'TIME'),(-1.15,.5,'REPEATS'),(1.15,.95,'WIDTH'),(3.45,.35,'AMOUNT')): ticks(x,-2.2,.78,'#3A210C',11,.1,.03); knob(x,-2.2,.66,v,'bakelite',cap='#FFB01F'); text(n,x,-3.25,.32,'#3A210C',bd,space=1.1)
    text('MILLI PING PONG',0,-3.68,.3,'#3A210C',bd,space=1.3); led(4.2,-3.55,.1,'#66FF00')
def tape():
    bd=ff('YoungSerif'); sm=ff('Outfit'); body(mat('cream2','#EFE3C8',.42,bump=.1,bscale=140,coat=.3),.7)
    for i,c in enumerate(('#7A2E2A','#C9502C','#E8912D','#F0C24B')): bar(0,-.98-i*.13,10.0,.13,.004,ink(c))
    sh=mat('shell','#1C1D20',.32,coat=.5); slab(0,1.45,7.6,4.1,.28,0,.34,sh,.06)
    slab(0,1.75,6.7,2.7,.2,.1,.36,mat('lab','#F3ECDC',.7),.01)
    for i,c in enumerate(('#C9502C','#E8912D','#F0C24B')): bar(0,2.86-i*.14,6.7,.13,.362,ink(c))
    text('milli tape',-3.0,2.2,.44,'#2A2320',bd,.365,align='LEFT'); text('60',3.0,2.2,.34,'#C9502C',bd,.365,align='RIGHT')
    slab(0,1.2,4.9,1.35,.6,.2,.38,mat('win','#0A0A0B',.25,coat=.6),.02)
    for x,r in((-1.55,.62),(1.55,.5)):
        lathe(x,1.2,[(r,.37,0),(r,.4,0)],mat('tp2','#4A2A18',.35,coat=.3),80); spot('reel',x=x,y=1.2,z=.45,r=.42)
        if not kit.PLATE: hub(x,1.2,.3)
    slab(0,-.3,4.6,.52,.1,.3,.42,sh,.03)
    for x in(-1.6,1.6): lathe(x,-.3,[(.12,.42,0),(.12,.44,0)],mat('hole','#000000',.9),24)
    for x in(-3.45,3.45):
        for y in(-.25,3.2): lathe(x,y,[(.12,.34,0),(.11,.37,0),(.05,.38,0)],mat('scr','#8E9092',.28,1),24)
    for x,v,n in((-3.45,.4,'TIME'),(-1.15,.5,'REPEATS'),(1.15,.35,'WOBBLE'),(3.45,.35,'AMOUNT')): ticks(x,-2.4,.75,'#2A2320',11,.1,.028); knob(x,-2.4,.63,v,'bakelite',cap='#E8912D'); text(n,x,-3.45,.24,'#2A2320',sm,space=1.14)
    led(4.35,3.3,.1,'#66FF00')
def hub(x,y,a):
    w=mat('hubw','#F4F1E8',.35,coat=.4); lathe(x,y,[(.42,.3,0),(.42,.46,0),(.31,.47,0),(.3,.36,0)],w,48)
    for k in range(6):
        t=a+k*math.pi/3; slab(x+.25*math.cos(t),y+.25*math.sin(t),.14,.075,.02,.36,.46,w,.01).rotation_euler[2]=t
def slap():
    bd=ff('EricaOne'); sm=ff('Outfit'); body(mat('mint','#8FD6CF',.28,.1,bump=.04,bscale=150,coat=.8),.8); ch=mat('chr','#D5D7D9',.1,1)
    slab(0,-2.3,9.4,3.0,.55,0,.05,mat('crm2','#F7F0DF',.35,coat=.6),.03)
    for y in(-.72,-.52): slab(0,y,9.5,.08,.04,0,.12,ch,.03)
    cols=('#FF4F7B','#FFB03A','#F7F0DF','#2FB6A8','#FF4F7B')  # arches, like a jukebox
    for i in range(5):
        r=3.15-i*.5; pts=[(r*1.15*math.cos(t),-.3+r*math.sin(t),.1+.03*i) for t in[math.pi*k/60 for k in range(61)]]; line(pts,.3,mat('arc'+str(i),cols[i],.3,coat=.7,emit=.22),round_=True)
        q=r-.24; line([(q*1.15*math.cos(t),-.3+q*math.sin(t),.13+.03*i) for t in[math.pi*k/60 for k in range(61)]],.05,ch,round_=True)
    text('milli',-4.25,3.25,.42,'#0E4F4A',bd,align='LEFT'); text('slap',0,.16,.95,'#FFFFFF',bd,.16)
    for x,v,n in((-3.4,.45,'TIME'),(-1.13,.4,'THICK'),(1.13,.5,'TONE'),(3.4,.4,'AMOUNT')): ticks(x,-2.1,.78,'#0E4F4A',11,.1,.03,z=.055); knob(x,-2.1,.66,v,'cream',body='#FF4F7B',ptr='#FFFFFF'); text(n,x,-3.2,.25,'#0E4F4A',sm,.055,space=1.14)
    led(4.2,3.25,.1,'#66FF00')
def twin():
    bd=ff('Outfit'); body(mat('wht','#F1F1EE',.3,bump=.04,bscale=150,coat=.6),.7); blk=mat('blk3','#121316',.3,coat=.6)
    slab(2.47,0,4.86,7.82,.62,-.1,.012,blk,.01); bar(.3,0,.52,7.82,.006,blk)
    for x,c,p,l in((-2.45,'#15161A','#F1F1EE','#15161A'),(2.45,'#F1F1EE','#15161A','#F1F1EE')):
        lathe(x,1.1,[(2.02,.012,0),(2.02,.09,0),(1.94,.12,0)],mat('dish'+c,c,.32,coat=.5),120); ticks(x,1.1,1.56,p,25,.2,.035,z=.13); knob(x,1.1,1.34,.42 if x<0 else .6,'rubber',body=c,cap=c,ptr='#66FF00')
    for x,c,n in((-2.45,'#15161A','LEFT'),(2.45,'#F1F1EE','RIGHT')): text(n,x,-1.35,.28,c,bd,.02,space=1.3)
    for x,v,n,c,b,p in((-2.45,.35,'REPEATS','#15161A','#15161A','#F1F1EE'),(2.45,.35,'AMOUNT','#F1F1EE','#F1F1EE','#15161A')): ticks(x,-2.5,.66,c,9,.09,.026,z=.02); knob(x,-2.5,.55,v,'rubber',body=b,ptr=p); text(n,x,-3.48,.22,c,bd,.02,space=1.14)
    text('milli',-.14,-3.48,.4,'#15161A',bd,.02,align='RIGHT'); text('twin',.16,-3.48,.4,'#F1F1EE',bd,.02,align='LEFT'); led(4.35,3.4,.09,'#66FF00')
def taps():
    bd=ff('Tektur'); sm=ff('Outfit'); body(mat('peri','#5B6CFF',.34,.15,bump=.06,bscale=140,coat=.55)); screws()
    window(0,1.15,8.7,4.0,.25,mat('scrn2','#04050C',.4),mat('rim2','#DDE1FF',.3,.4,coat=.5),.14,.2)
    spot('screen',x=-4.35,y=3.15,z=.02,w=8.7,h=4.0)
    if not kit.PLATE:
        for i,v in enumerate((.12,.35,.95,.2,.5,.72,.12,.4)):
            x=-3.8+i*1.086; slab(x,-.7+1.7*v,.74,3.4*v,.1,.01,.05,mat('tap'+str(i),'#FFFFFF' if i==2 else '#9AA6FF',.4,emit=.75),.02)
    glass(0,1.15,8.7,4.0,.25)
    for x,v,n in((-3.1,.35,'STEP'),(0,.6,'WIDTH'),(3.1,.4,'AMOUNT')): ticks(x,-2.2,.84,'#E6E9FF',11,.11,.028); knob(x,-2.2,.72,v,'cream',body='#F4F5FF',ptr='#2B38B8'); text(n,x,-3.3,.25,'#FFFFFF',sm,space=1.15)
    text('MILLI TAPS',0,-3.72,.26,'#FFFFFF',bd,space=1.25); led(4.15,-3.5,.1,'#66FF00')
def drift():
    bd=ff('PoiretOne'); sm=ff('Outfit'); body(mat('driftw','#D9C4A0',.55,bump=.45,bscale=14,coat=.15),.6); screws()
    window(0,1.15,8.7,4.0,1.0,mat('sky2','#F4B58A',.9,emit=.5),mat('brs','#8C6B43',.35,.7),.16,.24)
    disc(1.9,2.05,.62,.02,ink('#FFF0D2',1))
    for k,c in enumerate(('#E98E6C','#C9625E','#8E4A68','#55406E','#2C3560','#141D3C')):  # waves, one behind the other
        y0=1.95-k*.52; A=.24-.012*k; f=.62+.13*k; top=[(-4.3+i*.1075,y0+A*math.sin(f*(-4.3+i*.1075)+k*1.7)+.08*math.sin(1.9*f*(-4.3+i*.1075)+k)) for i in range(81)]
        def e(x): a=abs(x)-3.35; return -.85 if a<=0 else -.85+(.95-math.sqrt(max(0,.95*.95-a*a)))
        v=[(x,y,0) for x,y in top]+[(x,min(e(x),y),0) for x,y in reversed(top)]; me=bpy.data.meshes.new('wv'); me.from_pydata(v,[],[(i,i+1,160-i,161-i) for i in range(80)]); add(me,ink(c,.55),(0,0,.03+.022*k))
    glass(0,1.15,8.7,4.0,1.0,.22)
    for x,v,n in((-3.45,.4,'TIME'),(-1.15,.6,'REPEATS'),(1.15,.65,'DEPTH'),(3.45,.4,'AMOUNT')): ticks(x,-2.1,.78,'#3D2C17',11,.1,.026); knob(x,-2.1,.66,v,'bakelite',body='#2C3560',cap='#F4B58A'); text(n,x,-3.12,.25,'#3D2C17',sm,space=1.14)
    text('Milli Drift',0,-3.62,.42,'#3D2C17',bd,space=1.1); led(4.2,-3.55,.1,'#66FF00')
def poly(pts,c,z,e=0,m=None):
    me=bpy.data.meshes.new('poly'); me.from_pydata([(x,y,0) for x,y in pts],[],[tuple(range(len(pts)))]); return add(me,m or ink(c,e),(0,0,z))
def room():
    bd=ff('NationalPark'); sm=ff('Outfit'); body(mat('olive','#8C9A5B',.45,bump=.1,bscale=140,coat=.35),.6); screws()
    window(0,1.2,8.6,3.9,.16,mat('wallb','#E8D9B8',.8),mat('oak','#9A6A3A',.5,bump=.3,bscale=8),.18,.24)
    L,R,T,B=-4.3,4.3,3.15,-.75; l,r,t,b=-1.95,1.95,2.5,.35  # a small room, looked into from the front
    poly([(L,T),(l,t),(l,b),(L,B)],'#CDBB92',.03); poly([(R,T),(r,t),(r,b),(R,B)],'#D9C8A0',.03); poly([(L,T),(R,T),(r,t),(l,t)],'#F4E9D0',.03); poly([(L,B),(R,B),(r,b),(l,b)],'#A4703C',.03)
    for i in range(1,8): u=i/8; bar(0,0,.001,.001,.03,ink('#7D5228')); line([(L+(R-L)*u,B,.036),(l+(r-l)*u,b,.036)],.03,ink('#7D5228'),.036)
    for i in range(3): x=-1.25+i*1.25; slab(x,1.5,.92,1.25,.05,.03,.1,mat('foam'+str(i),('#D8622E','#2F6F63','#E0A92E')[i],.85,bump=.9,bscale=40),.02)
    for s in(-1,1):
        for k in range(2): u,w=.18+.4*k,.28; x0,x1=s*(1.95+2.35*(1-u-w)),s*(1.95+2.35*(1-u)); f=lambda x:(abs(x)-1.95)/2.35; poly([(x0,2.2+.35*f(x0)),(x1,2.2+.35*f(x1)),(x1,.75-.62*f(x1)),(x0,.75-.62*f(x0))],('#2F6F63','#D8622E')[k],.045)
    line([(0,2.9,.06),(0,2.62,.06)],.03,ink('#3A2A18'),.06); disc(0,2.5,.2,.07,ink('#FFF1C4',1)); light(0,2.3,1.2,.8,'#FFD890',26)
    glass(0,1.2,8.6,3.9,.16,.3)
    for x,v,n in((-3.45,.4,'SIZE'),(-1.15,.45,'LENGTH'),(1.15,.55,'CLOSE'),(3.45,.3,'AMOUNT')): ticks(x,-2.15,.78,'#2C3315',11,.1,.03); knob(x,-2.15,.66,v,'bakelite',body='#33401C',cap='#E8D9B8'); text(n,x,-3.2,.27,'#2C3315',bd,space=1.1)
    text('milli room',0,-3.66,.36,'#2C3315',bd); led(4.2,-3.55,.1,'#66FF00')
def plate():
    bd=ff('Jura'); body(mat('bott','#0F3B36',.34,.3,bump=.08,bscale=130,coat=.55)); screws()
    window(0,1.15,8.8,4.05,.2,mat('dk9','#050B0A',.7),mat('rimg','#C9A85C',.3,.85),.12,.2)
    slab(0,1.15,6.9,2.75,.06,.3,.38,mat('sheet','#DDE2E4',.16,1,brushed=True,bscale=34),.02)  # a sheet of steel that hangs in a frame
    w=mat('wire','#E9D9A8',.25,.9)
    for sx in(-1,1):
        for sy in(-1,1):
            x0,y0,x1,y1=sx*3.3,1.15+sy*1.25,sx*4.15,1.15+sy*1.8; n=9; d=Vector((x1-x0,y1-y0)); q=Vector((-d.y,d.x)).normalized(); pts=[]
            for i in range(n*12+1): u=i/(n*12); a=2*math.pi*n*u; p=Vector((x0,y0))+d*u+q*.1*math.cos(a); pts.append((p.x,p.y,.4+.1*math.sin(a)))
            line(pts,.03,w,round_=True); lathe(x0,y0,[(.13,.38,0),(.13,.46,0),(.07,.48,0)],w,24)
    for i in range(3): line([(.0+(.5+.42*i)*math.cos(k/48*2*math.pi),1.15+(.5+.42*i)*math.sin(k/48*2*math.pi),.386) for k in range(49)],.022,ink('#8FA3A6'),.386)
    lathe(0,1.15,[(.3,.38,0),(.3,.52,0),(.2,.6,0)],mat('mag','#101413',.3,coat=.5),40)
    for x,v,n in((-3.1,.5,'LENGTH'),(0,.35,'DAMPING'),(3.1,.35,'AMOUNT')): ticks(x,-2.2,.9,'#E9D9A8',21,.1,.024); knob(x,-2.2,.77,v,'metal',ptr='#0F3B36'); text(n,x,-3.34,.27,'#F3E7C4',bd,space=1.15)
    text('MILLI PLATE',0,-3.74,.26,'#F3E7C4',bd,space=1.35); led(4.2,-3.5,.1,'#66FF00')
def hall():
    bd=ff('Italiana'); sm=ff('Outfit'); body(mat('burg','#5A1026',.32,.25,bump=.06,bscale=140,coat=.7)); screws()
    window(0,1.15,8.7,4.0,.95,mat('deep','#12030A',.8),mat('brass','#E3BC6E',.34,.8),.14,.24)
    for k in range(10):  # arches, one behind the other, towards a light
        z=.74**k; c=('#F2CF86','#E2B669','#CB9450','#AF7743','#935D3B','#784738','#8A5A3A','#A9783F','#CDA054','#F0CB80')[k]
        for s in(-1,1): line([(s*3.9*z,1.0-1.75*z,.1-.01*k),(s*3.9*z,1.0+.35*z,.1-.01*k)]+[(s*3.9*z*math.cos(a),1.0+.35*z+1.5*z*math.sin(a),.1-.01*k) for a in[math.pi/2*i/20 for i in range(21)]],.16*z+.01,ink(c,.5),.1-.01*k)
        poly([(-3.9*z,1.0-1.75*z),(3.9*z,1.0-1.75*z),(3.9*z*.9,1.0-1.6*z),(-3.9*z*.9,1.0-1.6*z)],c,.05-.004*k,.25)
    disc(0,1.06,.2,.12,ink('#FFF3D0',1)); light(0,1.1,.8,.4,'#FFD58A',18); glass(0,1.15,8.7,4.0,.95)
    for x,v,n in((-3.45,.6,'SIZE'),(-1.15,.5,'LENGTH'),(1.15,.35,'MOVE'),(3.45,.3,'AMOUNT')): ticks(x,-2.15,.8,'#F2CF86',11,.1,.024); knob(x,-2.15,.68,v,'cream',body='#F4E6CF',ptr='#5A1026'); text(n,x,-3.2,.24,'#F8E3BC',sm,space=1.2)
    text('Milli Hall',0,-3.64,.44,'#F8E3BC',bd); led(4.2,-3.55,.1,'#66FF00')
def spring():
    bd=ff('EricaOne'); sm=ff('Outfit'); body(mat('surf','#4FB4E8',.26,.15,bump=.04,bscale=150,coat=.85),.7)
    for y,h,c in((3.15,.34,'#FFFFFF'),(2.7,.16,'#FF5A36'),(-.72,.16,'#FF5A36')): bar(0,y,10,h,.004,ink(c))
    slab(0,.98,9.1,2.7,.5,0,.06,mat('tray','#123A52',.5,coat=.4),.03); sp=mat('chr','#D5D7D9',.1,1)
    for y,n,a in((1.62,15,.5),(.36,19,.42)):  # two fat coils
        pts=[]
        for i in range(n*26+1): u=i/(n*26); t=2*math.pi*n*u; pts.append((-3.75+7.5*u,y+a*math.cos(t),.62+a*.9*math.sin(t)))
        line(pts,.085,sp,round_=True)
        for x in(-4.05,4.05): lathe(x,y,[(.24,.06,0),(.24,.6,0),(.16,.66,0)],mat('post','#FF5A36',.35,coat=.6),32)
    text('milli spring',-4.3,3.52,.5,'#0D2C40',bd,align='LEFT')
    for x,v,n in((-3.1,.5,'LENGTH'),(0,.65,'BOUNCE'),(3.1,.4,'AMOUNT')): ticks(x,-2.15,.94,'#0D2C40',11,.12,.032); knob(x,-2.15,.8,v,'cream',body='#FFFFFF',ptr='#FF5A36'); text(n,x,-3.38,.27,'#0D2C40',sm,space=1.16)
    led(4.3,3.5,.1,'#66FF00')
def crush():
    bd=ff('Silkscreen') if any('Silkscreen' in p for p in glob.glob('/root/**/*.ttf',recursive=True)+glob.glob('/mnt/**/*.ttf',recursive=True)) else ff('Tektur'); sm=ff('Tektur'); body(mat('lil','#B9B4CC',.5,bump=.1,bscale=170,coat=.15),.55)
    slab(0,1.05,9.0,4.5,.35,0,.05,mat('dpl','#3B3656',.4,coat=.5),.03)
    window(0,1.15,7.4,3.6,.08,mat('lcd','#A9C24A',.7,emit=.25),mat('rim8','#1E1B2E',.4,coat=.4),.12,.16,zb=.062)
    px=.2; dark=ink('#26350C'); mid=ink('#5E7A22')
    wave=[0,1,2,4,6,7,7,6,4,2,1,0,-1,-2,-4,-6,-7,-7,-6,-4,-2,-1]
    for i in range(36):
        x=-3.5+i*px; v=int(round(wave[i%22]*.62))
        for j in range(abs(v)+1): yy=1.15+(j if v>=0 else -j)*px; bar(x,yy,px*.86,px*.86,.08,dark if j==abs(v) else mid)
    for x,y in((-3.5,2.75),(-3.3,2.75),(-3.1,2.75),(3.1,2.75),(3.3,2.55),(3.5,2.75),(3.1,2.35),(3.5,2.35),(3.3,2.95)): bar(x,y,px*.86,px*.86,.08,dark)
    glass(0,1.15,7.4,3.6,.08)
    for x,v,n,c in((-3.45,.5,'BITS','#E0325C'),(-1.15,.6,'RATE','#E0325C'),(1.15,.9,'TONE','#5B57C9'),(3.45,.9,'AMOUNT','#5B57C9')): ticks(x,-2.25,.78,'#3B3656',9,.12,.05); knob(x,-2.25,.64,v,'rubber',body=c,cap=c,ptr='#FFFFFF'); text(n,x,-3.34,.28,'#2B2741',sm,space=1.08)
    text('MILLI BITS',0,-3.72,.28,'#2B2741',sm,space=1.3); led(4.2,-3.6,.1,'#66FF00')
def horn(x0,y0,a0):  # a horn with two mouths
    hw=mat('hornm','#1B1B1C',.28,coat=.7)
    for a in(a0,a0+math.pi):
        for i in range(14): u=i/13; q=.14+.5*u**2.2; x,y=x0+1.12*u*math.cos(a),y0+1.12*u*math.sin(a); lathe(x,y,[(q,.12+.25*u,0),(q,.2+.25*u,0),(q*.9,.22+.25*u,0)],hw if i<13 else mat('hornr','#D9B36A',.3,.8),40)
    lathe(x0,y0,[(.34,.2,0),(.34,.62,0),(.22,.68,0)],mat('br2','#CFA760',.3,.9),40)
def drum(x0,y0,a):  # a drum with a scoop
    lathe(x0,y0,[(1.62,.03,0),(1.62,.3,0),(1.56,.33,0)],mat('drumw','#B98A52',.6,bump=.2,bscale=12),96); poly([(x0+1.45*math.cos(a+q),y0+1.45*math.sin(a+q)) for q in[-.9+1.8*i/24 for i in range(25)]]+[(x0+.35*math.cos(a+q),y0+.35*math.sin(a+q)) for q in[.9-1.8*i/24 for i in range(25)]],'#0B0705',.345); lathe(x0,y0,[(.3,.33,0),(.3,.5,0),(.2,.55,0)],mat('br2','#CFA760',.3,.9),40)
def rotary():
    bd=ff('Gloock'); sm=ff('Outfit'); body(mat('walnut','#4B2413',.4,bump=.35,bscale=5,coat=.5),.35); br=mat('br2','#CFA760',.3,.9)
    frame(0,0,9.3,7.3,.25,.06,0,.06,br,.02)
    for x,R in((-2.25,1.9),(2.25,1.9)): lathe(x,1.25,[(R+.16,0,0),(R+.16,.16,0),(R,.2,0),(R-.03,.02,0)],br,120); disc(x,1.25,R,.015,mat('cave','#0B0705',.9))
    for x in(-2.25,2.25): spot('reel',x=x,y=1.25,z=.4,r=1.62)
    if not kit.PLATE: horn(-2.25,1.25,.5); drum(2.25,1.25,0)
    for x,v,n in((-3.35,.6,'DEPTH'),(-1.12,.3,'DRIVE'),(1.12,.5,'HORN'),(3.35,.9,'AMOUNT')): ticks(x,-1.98,.76,'#E9CF9A',11,.1,.026); knob(x,-1.98,.64,v,'cream',body='#F3E6CC',ptr='#4B2413'); text(n,x,-2.98,.24,'#F3DFB4',sm,space=1.15)
    text('Milli Rotary',0,-3.4,.4,'#F3DFB4',bd); led(4.05,-3.28,.1,'#66FF00')
def ring():
    bd=ff('Tektur'); sm=ff('Outfit'); body(mat('onyx','#121218',.28,.4,bump=.04,bscale=150,coat=.8)); screws()
    slab(0,1.15,8.9,4.1,.3,0,.04,mat('pit2','#050509',.6),.01)
    for x,c in((-1.25,'#FF7A2F'),(1.25,'#19D3E8')):  # two rows of rings that cut through each other
        for k in range(1,19):
            r=.2*k; pts=[(x+r*math.cos(t),1.15+r*math.sin(t)) for t in[2*math.pi*i/160 for i in range(161)]]; seg=[]
            for q in pts+[(99,99)]:
                if abs(q[0])<4.35 and -.8<q[1]<3.1: seg.append((q[0],q[1],.085+.006*(x>0)))
                else:
                    if len(seg)>3: line(seg,.055,ink(c,.95-.03*k),round_=True)
                    seg=[]
    for x,v,n,c in((-3.45,.5,'TONE','#FF7A2F'),(-1.15,.3,'MOVE','#FF7A2F'),(1.15,.35,'SPREAD','#19D3E8'),(3.45,.5,'AMOUNT','#19D3E8')): ticks(x,-2.2,.78,'#8E92A8',11,.1,.026); knob(x,-2.2,.66,v,'rubber',body='#22232C',cap='#2F313D',ptr=c); text(n,x,-3.24,.24,'#E6E8F4',sm,space=1.2)
    text('MILLI RING',0,-3.66,.3,'#E6E8F4',bd,space=1.3); led(4.2,-3.55,.1,'#66FF00')
def punch():
    bd=ff('ArchivoBlack'); body(mat('card','#F6EFE2',.5,bump=.06,bscale=150,coat=.25),.35); screws(ix=.36,iy=.36,r=.13)
    r=random.Random(3)
    def star(x,y,R,q,n,c,z,tw=0): poly([(x+(R if i%2==0 else q)*(1.38 if 1 else 1)*(1+r.uniform(-.1,.1))*math.cos(math.pi*i/n+tw),y+(R if i%2==0 else q)*(1+r.uniform(-.1,.1))*math.sin(math.pi*i/n+tw)) for i in range(2*n)],c,z)
    star(0,1.55,2.35,1.5,13,'#111111',.006); star(0,1.55,2.15,1.35,13,'#F2331D',.012); star(0,1.55,1.75,1.05,13,'#FFC21A',.018,.1)
    o=text('MILLI',-.0,2.28,.5,'#111111',bd,.03); text('PUNCH',0,1.25,1.25,'#111111',bd,.03,space=.95); text('PUNCH',-.06,1.33,1.25,'#FFFFFF',bd,.04,space=.95)
    for x,R,v,n in((-3.1,1.05,.68,'ATTACK'),(0,1.05,.4,'BODY'),(3.1,.84,.5,'LEVEL')): ticks(x,-2.0,R*1.14,'#111111',11,.16,.05); knob(x,-2.0,R,v,'bakelite',body='#161616',cap='#F2331D'if x<1 else '#FFC21A'); text(n,x,-3.5,.36,'#111111',bd,space=1.02)
    led(4.35,-3.5,.11,'#66FF00')
def bands():
    bd=ff('BigShoulders'); body(mat('slate','#2B2F36',.4,.5,bump=.08,bscale=120,coat=.2)); screws()
    window(0,1.35,8.8,3.7,.14,mat('dk11','#050608',.5),mat('rim9','#0B0C0E',.3,.6,coat=.4),.12,.18); cols=('#3D7BFF','#66FF00','#FFB01F')
    spot('screen',x=-4.4,y=3.2,z=.02,w=8.8,h=3.7)
    r=random.Random(8)
    for k in range(3):
        x0=-4.3+2.9*k
        for i in range(0 if kit.PLATE else 13):
            x=x0+.13+i*.221; a=(.9+.75*math.sin(i*.5+k*1.3)+.35*r.random())*(1.15-.12*k); n=max(1,int(a/.16))
            for j in range(n): slab(x,-.3+j*.17,.17,.13,.03,.012,.05,mat('seg'+str(k),cols[k],.35,emit=.85 if j<n-2 else .35),.01)
        if k: bar(x0-.02,1.35,.03,3.5,.05,ink('#6B7280'))
    glass(0,1.35,8.8,3.7,.14)
    for x,v,n,c in((-3.45,.55,'LOW',cols[0]),(-1.15,.45,'MIDDLE',cols[1]),(1.15,.5,'HIGH',cols[2]),(3.45,.25,'LIFT','#FFFFFF')): ticks(x,-2.1,.84,'#C9CDD6',13,.11,.028,lit=v,litc=c); knob(x,-2.1,.7,v,'rubber',body='#15171A',cap='#23262B',ptr=c); text(n,x,-3.2,.36,'#F2F4F8',bd,space=1.1)
    text('MILLI BANDS',0,-3.68,.36,'#F2F4F8',bd,space=1.25); led(4.2,-3.55,.1,'#66FF00')
ALL=dict(synth=synth,drums=drums,eq=eq,comp=comp,space=space,echo=echo,deess=deess,gate=gate,heat=heat,motion=motion,dirt=dirt,limit=limit,wide=wide,tune=tune,voice=voice,muffle=muffle,smash=smash,shimmer=shimmer,stack=stack,rattle=rattle,chop=chop,backwards=backwards,lofi=lofi,pingpong=pingpong,tape=tape,slap=slap,twin=twin,taps=taps,drift=drift,room=room,plate=plate,hall=hall,spring=spring,crush=crush,rotary=rotary,ring=ring,punch=punch,bands=bands)
def fader():
    slab(0,0,.82,1.2,.1,.06,.42,mat('fad','#D9DCDE',.25,1,brushed=True,bscale=20),.12); bar(0,0,.82,.09,.421,ink('#F5C400'))
SMALL=dict(horn=(lambda:horn(0,0,0),3.4,3.4),drum=(lambda:drum(0,0,0),3.4,3.4),hub=(lambda:hub(0,0,.3),.95,.95),reel=(lambda:reel(0,0,.3),3.1,3.1),fader=(fader,1.1,1.5))

if __name__=='__main__':
    what=sys.argv[1]  # full, plate, glow or small
    kit.PLATE=what in('plate','glow'); kit.GLOW=what=='glow'; spots={}
    for n in sys.argv[2:] or (SMALL if what=='small' else ('heat','space') if what=='glow' else [x for x in ALL if what=='full' or x not in('synth','drums','tune')]):
        reset()
        if what=='small': f,w,h=SMALL[n]; scene(w,h); f(); go('s_'+n)
        else:
            scene(W,H); ALL[n]()
            if kit.PLATE: spots[n]=places()
            go(({'plate':'p_','glow':'g_','full':'f_'}[what])+n)
    if what=='plate':
        f=os.path.join(kit.OUT,'spots.json'); old=json.load(open(f)) if os.path.exists(f) else {}; json.dump({**old,**spots},open(f,'w'))
