"""Layout of the line test for printed parts (key rings, image parts), seen from above
(mm, x right, y down). Plate 2 mm, features raised 1.5 mm – like a key ring.
Columns = widths in mm (labelled underneath); rows:
  1 Linien   raised lines on the plate                     -> finest printable raised line
  2 Spalten  gap between two raised bars                   -> finest gap that stays open
  3 Stege    full-height rib across a window in the plate  -> thinnest join that holds (no plate)
Usage: python3 linetest.py <font.woff2> <out.json>
"""
import json, sys
sys.path.insert(0, sys.argv[3] if len(sys.argv) > 3 else '.')
from vlib import Font, glyph_polys

VALUES = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.0]
PITCH, W, H = 10.0, 80.0, 44.0
def rect(x, y, w, h): return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]

x0 = (W - PITCH * (len(VALUES) - 1)) / 2
cols = [x0 + i * PITCH for i in range(len(VALUES))]
lines, gaps, windows, ribs, labels = [], [], [], [], []
for cx, w in zip(cols, VALUES):
    lines.append([rect(cx - w / 2, 4, w, 12)])
    gaps.append([rect(cx - w / 2 - 2, 19, 2, 8)])
    gaps.append([rect(cx + w / 2, 19, 2, 8)])
    windows.append([rect(cx - 3, 30, 6, 4)])
    ribs.append([rect(cx - w / 2, 29.6, w, 4.8)])
font = Font(sys.argv[1])
cap = 3.0; s = cap / font.cap; track = cap * 0.08
for cx, w in zip(cols, VALUES):
    txt = f'{w:.1f}'.replace('.', ',')
    adv = [(font.bounds(ch)[2] - font.bounds(ch)[0]) * s for ch in txt]
    x = cx - (sum(adv) + track * (len(txt) - 1)) / 2
    polys = []
    for ch, a in zip(txt, adv):
        p, _ = glyph_polys(font, ch, s, x, 37 + cap)
        polys += p
        x += a + track
    labels.append(polys)
json.dump({'width': W, 'height': H, 'values': VALUES, 'lines': lines, 'gaps': gaps, 'windows': windows, 'ribs': ribs, 'labels': labels,
           'rows': [['Linien: Breite (mm)', 4, 16], ['Spalten: Abstand (mm)', 19, 27], ['Stege über Fenster (mm)', 29.6, 34.4]]}, open(sys.argv[2], 'w'))
print('ok')
