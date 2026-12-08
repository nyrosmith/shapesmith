"""Layout of the calibration stamp, as seen in the dough (mm, x right, y down).

Writes layout.json: outline polygon and raised features (each a list of polygons, even-odd).
Rows, values always increasing away from the cut corner (top left):
  1 Linien   raised lines -> grooves in the dough            widths
  2 Spalten  gap between two raised bars -> dough ridge      gap widths
  3 Löcher   round hole in a raised square -> dough pillar   diameters
  4 Punkte   raised dots -> small pits                       diameters
  5/6 Schrift "SHAPESMITH" (Ubuntu Medium) with 4 and 6 mm cap height
Usage: python3 layout.py <Ubuntu Medium (woff/ttf)> <out.json>
"""
import json, math, sys
sys.path.insert(0, sys.argv[3] if len(sys.argv) > 3 else '.')
from vlib import Font, glyph_polys

VALUES = [0.6, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0]
HOLES = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0]
W, H, CUT, M = 75.0, 76.5, 8.0, 5.0

def rect(x, y, w, h): return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
def circle(cx, cy, d, n=48): return [(cx + d / 2 * math.cos(2 * math.pi * k / n), cy + d / 2 * math.sin(2 * math.pi * k / n)) for k in range(n)]

features, legend = [], []
y = M + 3
# 1 lines
L = 10; x = (W - (sum(VALUES) + 4.5 * (len(VALUES) - 1))) / 2
for w in VALUES:
    features.append([rect(x, y, w, L)]); x += w + 4.5
legend.append(('Linien (Rille im Teig)', y, VALUES))
y += L + 4
# 2 gaps between bars
B = 2.5; x = (W - (len(VALUES) * (2 * B + 3.0) - 3.0 + sum(VALUES))) / 2
for g in VALUES:
    features.append([rect(x, y, B, L)]); features.append([rect(x + B + g, y, B, L)]); x += 2 * B + g + 3.0
legend.append(('Spalten (Teigsteg)', y, VALUES))
y += L + 4
# 3 holes in squares, 4 dots
S = 7.5; X0 = (W - (len(HOLES) * (S + 3) - 3)) / 2; x = X0
for d in HOLES:
    features.append([rect(x, y, S, S), circle(x + S / 2, y + S / 2, d)]); x += S + 3
legend.append(('Löcher (Teigsäule)', y, HOLES))
y += S + 3.5
x = X0
for d in HOLES:
    features.append([circle(x + S / 2, y + 2.0, d)]); x += S + 3
legend.append(('Punkte (Mulde)', y, HOLES))
y += 4 + 3.5
# 5/6 text
font = Font(sys.argv[1])
for cap in (4.0, 6.0):
    s = cap / font.cap
    adv = [(font.bounds(ch)[2] - font.bounds(ch)[0]) * s + cap * 0.28 for ch in 'SHAPESMITH']
    x = (W - (sum(adv) - cap * 0.28)) / 2
    for ch in 'SHAPESMITH':
        b = font.bounds(ch)
        polys, _ = glyph_polys(font, ch, s, x, y + cap)
        features.append(polys)
        x += (b[2] - b[0]) * s + cap * 0.28
    legend.append((f'Schrift {cap:g} mm', y, []))
    y += cap + 4
assert y <= H - 2, y
outline = [(CUT, 0), (W, 0), (W, H), (0, H), (0, CUT)]
json.dump({'width': W, 'height': H, 'outline': outline, 'features': features, 'legend': legend}, open(sys.argv[2], 'w'))
print('rows end at', round(y, 1), 'mm of', H)
