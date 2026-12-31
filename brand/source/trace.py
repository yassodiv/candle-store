"""Traces the candle maker's logo picture into clean outlines: brand/source/letters.json.
Needs: potracer, numpy, pillow. Run once: python brand/source/trace.py path/to/picture.jpeg (1024 x 1024)"""
import json,pathlib,sys
import numpy as np, potrace
from PIL import Image,ImageFilter
Z=6  # traced on an enlarged copy, so edges follow the grey pixels between letter and background
im=Image.open(sys.argv[1]).convert('RGB'); assert im.size==(1024,1024)
a=np.asarray(im.resize((1024*Z,1024*Z),Image.BICUBIC).filter(ImageFilter.GaussianBlur(Z*.7))).astype(int); r,g,b=a[...,0],a[...,1],a[...,2]
y,x=np.mgrid[0:1024*Z,0:1024*Z]/Z
flame=(x>522)&(x<598)&(y>322)&(y<419)
tag=(x>430)&(x<805)&(y>783)&(y<858)
def out(m,size):
    d=''
    f=lambda p:f'{p.x/Z:.2f} {p.y/Z:.2f}'
    for c in potrace.Bitmap(~m).trace(turdsize=size*Z*Z,alphamax=1.1,opttolerance=Z*.5):
        d+=f'M{f(c.start_point)}'
        for s in c.segments: d+=f'L{f(s.c)}L{f(s.end_point)}' if s.is_corner else f'C{f(s.c1)} {f(s.c2)} {f(s.end_point)}'
        d+='Z'
    return d
# letters are cream (green stays high); the pattern lines are pink and stay well below
json.dump({'word':out((r>190)&(g>165)&(b>140)&~flame&~tag,60),'tagline':out((r>190)&(g>150)&(b>130)&tag,3),
  'fire':out(flame&(r>150),60),'fire2':out(flame&(g>140),20),'fire3':out(flame&(g>195),10)},
  open(pathlib.Path(__file__).with_name('letters.json'),'w'),indent=0)
