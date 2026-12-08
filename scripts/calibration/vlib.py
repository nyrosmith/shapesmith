import numpy as np
from PIL import Image, ImageDraw
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

class FlatPen(BasePen):
    def __init__(self, gs=None, steps=8):
        super().__init__(gs); self.polys = []; self.cur = None; self.steps = steps
    def _moveTo(self, p): self.cur = [p]; self.polys.append(self.cur)
    def _lineTo(self, p): self.cur.append(p)
    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur[-1]
        for i in range(1, self.steps + 1):
            t = i / self.steps; u = 1 - t
            self.cur.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
    def _qCurveToOne(self, p1, p2):
        p0 = self.cur[-1]
        for i in range(1, self.steps + 1):
            t = i / self.steps; u = 1 - t
            self.cur.append((u*u*p0[0]+2*u*t*p1[0]+t*t*p2[0], u*u*p0[1]+2*u*t*p1[1]+t*t*p2[1]))
    def _closePath(self): pass
    def _endPath(self): pass

def raster(polys, size=200, ss=8):
    """even-odd rasterisation of polygons (image coords) -> coverage map size x size"""
    S = size * ss
    acc = np.zeros((S, S), bool)
    for p in polys:
        if len(p) < 3: continue
        im = Image.new('1', (S, S), 0)
        ImageDraw.Draw(im).polygon([(x * ss, y * ss) for x, y in p], fill=1)
        acc ^= np.array(im)
    return acc.reshape(size, ss, size, ss).mean(axis=(1, 3))

class Font:
    def __init__(self, path):
        self.f = TTFont(path); self.gs = self.f.getGlyphSet(); self.cmap = self.f.getBestCmap()
        os2 = self.f['OS/2']; self.cap = getattr(os2, 'sCapHeight', 0) or 700
    def glyph(self, ch):
        return self.gs[self.cmap[ord(ch)]]
    def bounds(self, ch):
        from fontTools.pens.boundsPen import BoundsPen
        bp = BoundsPen(self.gs); self.glyph(ch).draw(bp); return bp.bounds
    def place(self, ch, x0, y0, x1, y1):
        """transform so the glyph's ink bbox maps onto (x0,y0)-(x1,y1) in image coords; returns (polys, svgpath)"""
        bx0, by0, bx1, by1 = self.bounds(ch)
        sx = (x1 - x0) / (bx1 - bx0); sy = (y1 - y0) / (by1 - by0)
        T = (sx, 0, 0, -sy, x0 - bx0 * sx, y1 + by0 * sy)
        fp = FlatPen(self.gs); self.glyph(ch).draw(TransformPen(fp, T))
        sp = SVGPathPen(self.gs); self.glyph(ch).draw(TransformPen(sp, T))
        return fp.polys, sp.getCommands()

def raster_win(polys, x0, y0, w, h, ss=8):
    """coverage of polygons inside window [x0,x0+w) x [y0,y0+h) (integer px), even-odd"""
    acc = np.zeros((h * ss, w * ss), bool)
    for p in polys:
        if len(p) < 3: continue
        im = Image.new('1', (w * ss, h * ss), 0)
        ImageDraw.Draw(im).polygon([((x - x0) * ss, (y - y0) * ss) for x, y in p], fill=1)
        acc ^= np.array(im)
    return acc.reshape(h, ss, w, ss).mean(axis=(1, 3))

def glyph_polys(font, ch, s, x, base):
    """glyph scaled by s (px per font unit), ink-left at x, baseline at y=base"""
    bx0 = font.bounds(ch)[0]
    T = (s, 0, 0, -s, x - bx0 * s, base)
    fp = FlatPen(font.gs); font.glyph(ch).draw(TransformPen(fp, T))
    sp = SVGPathPen(font.gs); font.glyph(ch).draw(TransformPen(sp, T))
    return fp.polys, sp.getCommands()
