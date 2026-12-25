"""Builds every Athr logo file into brand/. Needs: fonttools, skia-pathops, pillow, and Microsoft Edge for PNGs.
Run from the project root: python brand/source/build.py"""
import math,pathlib,re,subprocess,tempfile
import pathops
from PIL import Image
from fontTools.svgLib.path import parse_path
from fontTools.pens.svgPathPen import SVGPathPen
from ribbon import *

COAL,ASH,SMOKE,EMBER,WAX,WAX2,WAX3='#171a1a','#adb6b3','#e4e8e5','#ff7a3d','#f3eee4','#e9e2d4','#ddd4c3'
OUT=pathlib.Path(__file__).resolve().parents[1]

def R(K,w,sg,sig=30,trim=(0,0)):
    # trim: length cut from each end after smoothing, so terminals keep their curvature
    p=smooth(knots(K),sig);a,b=int(trim[0]/4),int(trim[1]/4)
    return ribbon(p[a:len(p)-b],w,sg)
def caret(ax,ay,lx,ly,rx,ry,w0,w1,bow):
    # joined tha dots, handwritten like ٨: two slightly bowed legs sharing one round tip
    leg=lambda x,y,s:ribbon(bez([(x,y),(x+(ax-x)*.42,y+(ay-y)*.26),(ax+s*bow,ay+(y-ay)*.36),(ax,ay)],None),[(0,w0),(.6,(w0+w1)/2+3),(1,w1)],8)
    return leg(lx,ly,-1)+leg(rx,ry,1)
def word():
    alif=R([(628,96),(664,-20),(690,-150),(702,-300),(686,-455),(652,-600),(640,-735),(682,-856),(770,-936),(880,-960)],
           [(0,60),(.30,114),(.62,94),(1,56)],16,45,(100,118))
    tr=R([(440,-420),(482,-335),(510,-220),(504,-95),(424,-20),(330,-54),(262,-144),(184,-190),(104,-134),(68,10),(-4,136),(-112,192),(-240,150),(-320,40)],
         [(0,60),(.17,106),(.35,80),(.50,88),(.71,116),(1,56)],34,26,(84,118))
    ham=[R([(850,-1150),(782,-1206),(720,-1232),(660,-1204),(640,-1138),(674,-1078),(736,-1050),(800,-1050)],[(0,54),(.48,68),(1,54)],14,12,(84,64)),
         R([(886,-1140),(826,-1084),(764,-1046),(690,-1024),(604,-1016),(520,-1024)],[(0,54),(.5,72),(1,54)],10,14,(80,84))]
    return [alif,tr]+ham,caret(360,-742,262,-528,470,-516,60,74,10)
def mark():
    tr=R([(470,-400),(522,-312),(560,-205),(544,-72),(446,-6),(340,-58),(262,-160),(172,-212),(88,-150),(50,0),(-26,120),(-130,156),(-226,106),(-280,10)],
         [(0,84),(.18,134),(.36,112),(.52,120),(.74,146),(1,78)],34,28,(96,100))
    return [tr],caret(326,-800,180,-506,496,-488,90,112,14)
def blob(cx,cy,rx,ry,k,seed,n=220):
    q=[]
    for i in range(n):
        a=2*math.pi*i/n; r=1+k*(.55*math.sin(2*a+seed)+.5*math.sin(3*a+1.7*seed)+.28*math.sin(5*a+.6*seed))
        q.append((cx+rx*r*math.cos(a),cy+ry*r*math.sin(a)))
    m=lambda a,b:((a[0]+b[0])/2,(a[1]+b[1])/2); s=m(q[-1],q[0]); d=f'M{s[0]:.1f} {s[1]:.1f}'
    for i in range(n): e=m(q[i],q[(i+1)%n]); d+=f'Q{q[i][0]:.1f} {q[i][1]:.1f} {e[0]:.1f} {e[1]:.1f}'
    return d+'Z'
LATIN='M28 0 347 -755H353L672 0H551L319 -591L394 -640L132 0ZM221 -272H481L517 -182H190ZM819 -601H921V-417H1033V-338H921V0H819V-338H745V-417H819ZM1144 0V-777H1243V-323L1241 -340Q1263 -381 1306 -408Q1349 -434 1409 -434Q1468 -434 1506 -400Q1544 -365 1545 -309V0H1444V-274Q1443 -306 1425 -326Q1407 -347 1369 -348Q1316 -348 1280 -304Q1245 -259 1245 -191V0ZM1793 -418 1803 -298 1799 -314Q1816 -352 1846 -379Q1877 -406 1910 -420Q1944 -435 1967 -435L1962 -335Q1915 -338 1880 -317Q1844 -296 1824 -261Q1804 -226 1804 -186V0H1703V-418Z'  # Athr in Reem Kufi 400 (OFL), outlined

def union(*ds):
    """merge overlapping shapes into one clean outline (needed for cutting and stamps)"""
    p=pathops.Path()
    for d in ds: parse_path(d,p.getPen(glyphSet=None))
    p.simplify(fix_winding=True,keep_starting_points=False)
    s=SVGPathPen(None,ntos=lambda v:f'{v:.1f}'.rstrip('0').rstrip('.')); p.draw(s); return s.getCommands(),p.bounds

wp,wc=word(); WORD,wb=union(*wp); CARET,cb=union(wc)
mp,mc=mark(); MARK,mb=union(*mp); MCAR,mcb=union(mc)
LAT,lb=union(LATIN)
box=lambda *b:(min(x[0] for x in b),min(x[1] for x in b),max(x[2] for x in b),max(x[3] for x in b))
P=lambda c,d:f'<path fill="{c}" d="{d}"/>'
def save(n,vb,body): (OUT/f'{n}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="أثر" viewBox="{" ".join(f"{v:.0f}" for v in vb)}">{body}</svg>\n',encoding='utf8',newline='\n')
def pad(b,p): return b[0]-p,b[1]-p,b[2]-b[0]+2*p,b[3]-b[1]+2*p

B=box(wb,cb)
for n,a,e in[('logo-on-dark',SMOKE,EMBER),('logo-on-light',COAL,EMBER),('logo-black',COAL,COAL),('logo-white','#ffffff','#ffffff')]:
    save(n,pad(B,70),P(a,WORD)+P(e,CARET))
# Arabic + Athr lockup, Latin centred under the word
s=.30; lx=(B[0]+B[2])/2-(lb[0]+lb[2])/2*s; ly=B[3]+90-lb[1]*s
for n,a,e in[('logo-athr-on-dark',SMOKE,EMBER),('logo-athr-on-light',COAL,EMBER)]:
    save(n,pad((B[0],B[1],B[2],ly),70),P(a,WORD)+P(e,CARET)+f'<g transform="translate({lx:.1f} {ly:.1f}) scale({s})">'+P(a,LAT)+'</g>')
# wax label
h=640; k=h/1484; T=f'<g transform="translate({500-275*k:.1f} {620+520*k:.1f}) scale({k:.4f})">'
L=[(WAX3,455,570,.055,1.0),(WAX2,418,528,.06,1.25),(WAX,378,484,.066,1.5)]
pool=lambda c,rx,ry,q,sd,g=0:P(c,blob(500,625,rx+g,ry+g,q,sd))
edge=blob(500,625,*L[0][1:])
save('label-wax',(0,0,1000,1250),''.join(pool(*l) for l in L)+T+P(COAL,WORD)+P(EMBER,CARET)+'</g>')
save('label-wax-black',(0,0,1000,1250),f'<path fill="none" stroke="{COAL}" stroke-width="10" d="{edge}"/>'+T+P(COAL,WORD+CARET)+'</g>')
# printing: colour runs past the cut line, and the cut line is its own file
save('label-wax-print-bleed',(-80,-60,1160,1370),pool(*L[0],45)+''.join(pool(*l) for l in L)+T+P(COAL,WORD)+P(EMBER,CARET)+'</g>')
save('label-wax-cutline',(-80,-60,1160,1370),f'<path fill="none" stroke="#ff00ff" stroke-width="2" d="{edge}"/>')
M=box(mb,mcb); q=1024*.76/max(M[2]-M[0],M[3]-M[1]); mk=f'<g transform="translate({512-(M[0]+M[2])/2*q:.1f} {512-(M[1]+M[3])/2*q:.1f}) scale({q:.4f})">'
save('icon',(0,0,1024,1024),f'<rect width="1024" height="1024" rx="230" fill="{COAL}"/>'+mk+P(SMOKE,MARK)+P(EMBER,MCAR)+'</g>')
save('icon-square',(0,0,1024,1024),f'<rect width="1024" height="1024" fill="{COAL}"/>'+mk+P(SMOKE,MARK)+P(EMBER,MCAR)+'</g>')

EDGE=r'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
def png(n,h,name=None):
    vb=[float(v) for v in re.search('viewBox="([^"]+)"',(OUT/f'{n}.svg').read_text(encoding='utf8'))[1].split()]
    w=round(h*vb[2]/vb[3])
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
        t=pathlib.Path(t); (t/'p.html').write_text(f'<body style="margin:0;background:transparent"><img src="{(OUT/f"{n}.svg").as_uri()}" style="display:block;width:{w}px;height:{h}px">')
        subprocess.run([EDGE,'--headless=new','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--default-background-color=00000000',f'--user-data-dir={t/"u"}',f'--window-size={max(w,600)},{h}',f'--screenshot={t/"s.png"}',(t/'p.html').as_uri()],capture_output=True,timeout=90)
        im=Image.open(t/'s.png').convert('RGBA').crop((0,0,w,h)); im.load()
    im.save(OUT/'png'/f'{name or n}.png',optimize=True); return im
if __name__=='__main__':
    for n in('logo-on-dark','logo-on-light','logo-black','logo-white','logo-athr-on-dark','logo-athr-on-light','label-wax'): png(n,2000)
    i=png('icon',1024,'icon-1024'); png('icon-square',1080,'profile-1080')
    for z in(512,180,32,16): i.resize((z,z),Image.LANCZOS).save(OUT/'png'/f'icon-{z}.png',optimize=True)
