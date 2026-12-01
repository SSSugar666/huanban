"""Render the code-drawn brand mark at Windows shell icon sizes (Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / 'assets'
scale = 4
im = Image.new('RGBA', (256 * scale, 256 * scale))
d = ImageDraw.Draw(im)
ink, paper = '#18191B', '#F4F4F0'
def rect(box, radius, fill):
    d.rounded_rectangle(tuple(x * scale for x in box), radius * scale, fill)
def circle(cx, cy, r, fill):
    d.ellipse(tuple(x * scale for x in (cx-r, cy-r, cx+r, cy+r)), fill)
rect((8, 8, 248, 248), 58, ink)
rect((38.5, 40.5, 190.5, 165.5), 27.5, paper)
rect((47.5, 49.5, 181.5, 156.5), 18.5, ink)
rect((57, 71, 226, 215), 34, ink)
rect((64, 78, 219, 208), 27, paper)
for points in [[(99,119),(125,143),(99,167)],[(144,167),(176,167)]]:
    d.line([(x*scale,y*scale) for x,y in points], fill=ink, width=11*scale, joint='curve')
    for x,y in points: circle(x,y,5.5,ink)
im = im.resize((256, 256), Image.Resampling.LANCZOS)
im.save(root / 'huanban.png')
im.save(root / 'huanban.ico', sizes=[(n,n) for n in (16,20,24,32,40,48,64,128,256)])
