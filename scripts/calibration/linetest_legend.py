"""Legend for the line test (top view of the built part). Usage: python3 linetest_legend.py linetest.json out.png linientest.stl"""
import json, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont
d = json.load(open(sys.argv[1])); k = 11
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
FB = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 16)
PADL, PADT, RING = 230, 60, 9.5
W, H = int((d['width'] + RING) * k) + PADL + 30, int(d['height'] * k) + PADT + 80
im = Image.new('RGB', (W, H), 'white'); g = ImageDraw.Draw(im)
T = lambda x, y: (PADL + (x + RING) * k, PADT + y * k)
PLATE, RAISED, HOLE = (241, 220, 184), (122, 74, 30), (255, 255, 255)
# the real part: top faces of the mesh (plate level and full height); windows stay white
import struct
data = open(sys.argv[3], 'rb').read(); n = struct.unpack('<I', data[80:84])[0]
tris = np.frombuffer(data[84:84 + n * 50], dtype=np.dtype([('n', '<3f4'), ('v', '<9f4'), ('a', '<u2')]))['v'].reshape(-1, 3, 3)
top = tris[:, :, 2].max()
for z, col in [(2.0, PLATE), (top, RAISED)]:
    for t in tris:
        if np.allclose(t[:, 2], z, atol=1e-3):
            g.polygon([T(x, d['height'] - y) for x, y, _ in t], fill=col)
g = ImageDraw.Draw(im)
g.text((20, 16), 'Linientest – Draufsicht (dunkel = erhaben bzw. volle Höhe, weiß = durchbrochen)', font=FB, fill='black')
for name, a, b in d['rows']:
    g.text((20, PADT + (a + b) / 2 * k - 8), name, font=F, fill='black')
g.text((20, PADT + 39 * k - 8), 'Breite / Abstand (mm)', font=F, fill='black')
g.text((20, H - 58), f'Platte 2 mm, Linien 1,5 mm erhaben (wie ein Schlüsselanhänger), Stege volle Höhe 3,5 mm. Öse Ø 6 mm. Größe {d["width"]:g} × {d["height"]:g} mm.', font=F, fill='black')
g.text((20, H - 34), 'Notieren: dünnste saubere Linie, kleinster offener Spalt, dünnster Steg, der beim Drücken nicht bricht – und ob der Schlüsselring durch die Öse passt.', font=F, fill='black')
im.save(sys.argv[2], optimize=True)
