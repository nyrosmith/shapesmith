"""Legend for the calibration stamp (view of the impression in the dough). Usage: python3 legend.py layout.json out.png"""
import json, sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
d = json.load(open(sys.argv[1])); k = 12
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
FB = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 17)
PADL, PADT = 250, 70
W, H = int(d['width'] * k) + PADL + 40, int(d['height'] * k) + PADT + 90
im = Image.new('RGB', (W, H), 'white'); g = ImageDraw.Draw(im)
T = lambda x, y: (PADL + x * k, PADT + y * k)
g.polygon([T(x, y) for x, y in d['outline']], fill=(241, 220, 184))
for f in d['features']:
    a = np.zeros((H, W), bool)
    for p in f:
        t = Image.new('1', (W, H), 0); ImageDraw.Draw(t).polygon([T(x, y) for x, y in p], fill=1); a ^= np.array(t)
    arr = np.array(im); arr[a] = (122, 74, 30); im = Image.fromarray(arr)
g = ImageDraw.Draw(im)
g.text((20, 18), 'Kalibrierstempel – Ansicht des Abdrucks im Teig (dunkel = Vertiefung)', font=FB, fill='black')
V7 = [0.6, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0]; V6 = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0]
feats = d['features']
def bbox(f):
    xs = [x for p in f for x, _ in p]; ys = [y for p in f for _, y in p]; return min(xs), min(ys), max(xs), max(ys)
groups = [('Linien: Breite (mm)', feats[0:7], V7, False), ('Spalten: Abstand (mm)', [feats[i] + feats[i + 1] for i in range(7, 21, 2)], V7, True),
          ('Löcher: Ø (mm)', feats[21:27], V6, False), ('Punkte: Ø (mm)', feats[27:33], V6, False)]
for name, fs, vals, gap in groups:
    y0 = min(bbox(f)[1] for f in fs); y1 = max(bbox(f)[3] for f in fs)
    g.text((20, PADT + (y0 + y1) / 2 * k - 9), name, font=F, fill='black')
    for f, v in zip(fs, vals):
        x0, _, x1, _ = bbox(f)
        if gap:
            xs = sorted({round(x, 2) for p in f for x, _ in p}); x0, x1 = xs[1], xs[2]
        lab = f'{v:g}'.replace('.', ','); tw = g.textlength(lab, font=F)
        g.text((PADL + (x0 + x1) / 2 * k - tw / 2, PADT + y1 * k + 2), lab, font=F, fill=(90, 90, 90))
for i, cap in enumerate((4, 6)):
    fs = feats[33 + 8 * i: 41 + 8 * i]; y0 = min(bbox(f)[1] for f in fs); y1 = max(bbox(f)[3] for f in fs)
    g.text((20, PADT + (y0 + y1) / 2 * k - 9), f'Schrift: {cap} mm hoch', font=F, fill='black')
g.text((20, H - 70), f'Abgeschnittene Ecke = oben links im Teig. Relief 2,4 mm (für 6 mm Teig), Platte 3 mm, Größe {d["width"]:g} × {d["height"]:g} mm.'.replace('.5 mm', ',5 mm'), font=F, fill='black')
g.text((20, H - 45), 'Notieren: kleinste Linie, kleinster Spalt, kleinstes Loch, das in Knetmasse bzw. nach dem Backen noch klar sichtbar ist.', font=F, fill='black')
im.save(sys.argv[2])
