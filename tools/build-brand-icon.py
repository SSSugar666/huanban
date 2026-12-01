"""Convert the approved mascot artwork to Windows ICO (Pillow)."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1] / 'assets'
im = Image.open(root / 'huanban.png').convert('RGBA')
# Mechanical format conversion only: preserve original artwork and alpha.
im.thumbnail((256, 256), Image.Resampling.LANCZOS)
canvas = Image.new('RGBA', (256, 256))
canvas.alpha_composite(im, ((256-im.width)//2, (256-im.height)//2))
canvas.save(root / 'huanban.ico', sizes=[(n,n) for n in (16,20,24,32,40,48,64,128,256)])
canvas.save(root.parent / '.build' / 'brand-icon-preview.png')
