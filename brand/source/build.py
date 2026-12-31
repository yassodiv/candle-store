"""Builds every Athr logo file into brand/. Needs: fonttools, skia-pathops, pillow, and Microsoft Edge for PNGs.
The letters come from the candle maker's picture, traced by trace.py into letters.json.
Run from the project root: python brand/source/build.py"""
import json,pathlib,re,subprocess,tempfile
import pathops
from PIL import Image
from fontTools.svgLib.path import parse_path
from fontTools.pens.svgPathPen import SVGPathPen

COAL,CREAM,WINE,LINE='#171a1a','#f1ead8','#4a1a26','#b87f7a'
FLAMES='#ec521c','#f98822','#fdce5e'
HERE=pathlib.Path(__file__).resolve().parent; OUT=HERE.parent
D=json.loads((HERE/'letters.json').read_text(encoding='utf8'))
LATIN='M28 0 347 -755H353L672 0H551L319 -591L394 -640L132 0ZM221 -272H481L517 -182H190ZM819 -601H921V-417H1033V-338H921V0H819V-338H745V-417H819ZM1144 0V-777H1243V-323L1241 -340Q1263 -381 1306 -408Q1349 -434 1409 -434Q1468 -434 1506 -400Q1544 -365 1545 -309V0H1444V-274Q1443 -306 1425 -326Q1407 -347 1369 -348Q1316 -348 1280 -304Q1245 -259 1245 -191V0ZM1793 -418 1803 -298 1799 -314Q1816 -352 1846 -379Q1877 -406 1910 -420Q1944 -435 1967 -435L1962 -335Q1915 -338 1880 -317Q1844 -296 1824 -261Q1804 -226 1804 -186V0H1703V-418Z'  # Athr in Reem Kufi 400 (OFL), outlined

def union(*ds):
    """merge overlapping shapes into one clean outline (needed for cutting and stamps)"""
    p=pathops.Path()
    for d in ds: parse_path(d,p.getPen(glyphSet=None))
    p.simplify(fix_winding=True,keep_starting_points=False)
    s=SVGPathPen(None,ntos=lambda v:f'{v:.1f}'.rstrip('0').rstrip('.')); p.draw(s); return s.getCommands(),p.bounds

WORD,wb=union(D['word']); TAG,tb=union(D['tagline']); FIRE=[union(D[k]) for k in('fire','fire2','fire3')]; cb=FIRE[0][1]
LAT,lb=union(LATIN)
box=lambda *b:(min(x[0] for x in b),min(x[1] for x in b),max(x[2] for x in b),max(x[3] for x in b))
P=lambda c,d:f'<path fill="{c}" d="{d}"/>'
def save(n,vb,body): (OUT/f'{n}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="أثر" viewBox="{" ".join(f"{v:.0f}" for v in vb)}">{body}</svg>\n',encoding='utf8',newline='\n')
def pad(b,p): return b[0]-p,b[1]-p,b[2]-b[0]+2*p,b[3]-b[1]+2*p
fire=lambda one=None:P(one,FIRE[0][0]) if one else ''.join(P(c,f[0]) for c,f in zip(FLAMES,FIRE))
def fit(b,cx,cy,h):
    """transform that centres box b on (cx,cy) with height h"""
    k=h/(b[3]-b[1]); return f'<g transform="translate({cx-(b[0]+b[2])/2*k:.1f} {cy-(b[1]+b[3])/2*k:.1f}) scale({k:.4f})">'

B=box(wb,cb)
for n,a,e in[('logo-on-dark',CREAM,None),('logo-on-light',COAL,None),('logo-black',COAL,COAL),('logo-white','#ffffff','#ffffff')]:
    save(n,pad(B,16),P(a,WORD)+fire(e))
    save(n.replace('logo','logo-tagline'),pad(B,16),P(a,WORD+TAG)+fire(e))
# Arabic + Athr lockup, Latin centred under the word
s=.13; lx=(B[0]+B[2])/2-(lb[0]+lb[2])/2*s; ly=B[3]+34-lb[1]*s
for n,a in[('logo-athr-on-dark',CREAM),('logo-athr-on-light',COAL)]:
    save(n,pad((B[0],B[1],B[2],ly),16),P(a,WORD)+fire()+f'<g transform="translate({lx:.1f} {ly:.1f}) scale({s})">'+P(a,LAT)+'</g>')
# sticker: 4 x 5 on wine red. Printing: colour runs past the cut line, and the cut line is its own file
rect=lambda x,y,w,h,r,f:f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" {f}/>'
frame=lambda c:rect(44,44,912,1162,44,f'fill="none" stroke="{c}" stroke-width="5"'); T=fit(B,500,625,960)
full=P(CREAM,WORD+TAG)+fire()+'</g>'
save('label',(0,0,1000,1250),rect(0,0,1000,1250,80,f'fill="{WINE}"')+frame(LINE)+T+full)
save('label-black',(0,0,1000,1250),rect(5,5,990,1240,76,f'fill="none" stroke="{COAL}" stroke-width="10"')+T+P(COAL,WORD+TAG+FIRE[0][0])+'</g>')
save('label-print-bleed',(-80,-60,1160,1370),rect(-80,-60,1160,1370,0,f'fill="{WINE}"')+frame(LINE)+T+full)
save('label-cutline',(-80,-60,1160,1370),rect(0,0,1000,1250,80,'fill="none" stroke="#ff00ff" stroke-width="2"'))
# icon: the flame over the three dots, the only part that survives 16 px
dots=pathops.Path()
for c in D['word'].split('Z')[:-1]:
    q=pathops.Path(); parse_path(c+'Z',q.getPen(glyphSet=None)); x0,y0,x1,y1=q.bounds
    if 515<x0 and x1<602 and 420<y0 and y1<505: q.draw(dots.getPen(glyphSet=None))
g=SVGPathPen(None,ntos=lambda v:f'{v:.1f}'); dots.draw(g); DOTS=g.getCommands(); ib=box(cb,dots.bounds)
save('icon',(0,0,1024,1024),rect(0,0,1024,1024,230,f'fill="{WINE}"')+fit(ib,512,512,800)+P(CREAM,DOTS)+fire()+'</g>')
save('icon-square',(0,0,1024,1024),rect(0,0,1024,1024,0,f'fill="{WINE}"')+fit(B,512,512,820)+P(CREAM,WORD)+fire()+'</g>')

EDGE=r'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
def png(n,h,name=None):
    vb=[float(v) for v in re.search('viewBox="([^"]+)"',(OUT/f'{n}.svg').read_text(encoding='utf8'))[1].split()]
    w=round(h*vb[2]/vb[3])
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
        t=pathlib.Path(t); (t/'p.html').write_text(f'<body style="margin:0;background:transparent"><img src="{(OUT/f"{n}.svg").as_uri()}" style="display:block;width:{w}px;height:{h}px">')
        subprocess.run([EDGE,'--headless=new','--force-high-performance-gpu','--hide-scrollbars','--allow-file-access-from-files','--default-background-color=00000000',f'--user-data-dir={t/"u"}',f'--window-size={max(w,600)},{h}',f'--screenshot={t/"s.png"}',(t/'p.html').as_uri()],capture_output=True,timeout=90)
        im=Image.open(t/'s.png').convert('RGBA').crop((0,0,w,h)); im.load()
    im.save(OUT/'png'/f'{name or n}.png',optimize=True); return im
if __name__=='__main__':
    for n in('logo-on-dark','logo-on-light','logo-black','logo-white','logo-tagline-on-dark','logo-tagline-on-light','logo-athr-on-dark','logo-athr-on-light','label'): png(n,2000)
    i=png('icon',1024,'icon-1024'); png('icon-square',1080)
    for z in(512,180,32,16): i.resize((z,z),Image.LANCZOS).save(OUT/'png'/f'icon-{z}.png',optimize=True)
    # profile picture: the maker's own picture with its lotus pattern
    Image.open(HERE/'maker.jpeg').resize((1080,1080),Image.LANCZOS).save(OUT/'png'/'profile-1080.png',optimize=True)
