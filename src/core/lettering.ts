// Lettering: flat text parts (key rings, standing names, single large characters).
// The browser renders the text (so fonts are shaped exactly as everywhere else, incl. the
// joins of script fonts); here the raster is traced, scaled to millimetres and built.
import type { CrossSection, Manifold, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import { marchingSquares } from './trace';
import { analyzeMotif, fillHoles, finishMesh, Scope, type MotifShape, type Part } from './geometry';
import { defaultParams } from './params';
import type { RasterImage } from './trace';

/** what holds the part together / lets it stand */
/** none: lettering only (joined automatically), line: standing on a narrow line */
export type BaseKind = 'auto' | 'none' | 'line' | 'contour' | 'bar' | 'flat';
export type RingPos = 'left' | 'right' | 'top';
export interface LetterPart {
  id: string;
  kind?: 'text' | 'image' | 'flex' | 'tiles'; // default text; flex = articulated block letters, tiles = letter tiles with hinges (both print in place)
  image?: string; // image parts: id of the image (see ui/images)
  imageName?: string;
  text: string;
  font: string; // font id (see ui/fonts)
  spacing: number; // letter spacing in % of the font size
  sizeMode: 'height' | 'width';
  size: number; // mm, total height or width of the lettering
  thickness: number; // mm, total thickness (lying flat)
  base: BaseKind;
  ring: boolean;
  ringPos: RingPos;
  /** mm, hole of the ring; default LetterParams.holeDiameter */
  hole?: number;
}

export interface LetterParams {
  raise: number; // mm the text stands above a contour plate
  plateMargin: number; // mm contour plate around the text
  holeDiameter: number; // mm, default for parts without their own hole size
  ringWall: number; // mm around the hole
  minWall: number; // mm, thinnest stroke that holds the part together (no plate underneath)
  minLine: number; // mm, thinnest raised line on a plate (only has to print, carries nothing)
  gap: number; // mm between parts on the bed
  bedWidth: number;
  bedDepth: number;
}

export const defaultLetterParams: LetterParams = {
  raise: 1.5,
  plateMargin: 2.5,
  holeDiameter: 6, // a split key ring needs room to turn (4 mm was too small in a test print)
  ringWall: 2.5,
  minWall: 0.8,
  minLine: 0.5, // single extrusion line of a 0.4 nozzle; check with the line test
  gap: 5,
  bedWidth: 250,
  bedDepth: 250,
};

/** alpha raster of the rendered text; baseline = row of the alphabetic baseline */
export interface GlyphRaster {
  width: number;
  height: number;
  data: Uint8Array;
  baseline: number;
  /** px, height of a capital letter at the size rendered */
  cap?: number;
}

export interface LetterJob {
  // tiles and flex parts: one raster per letter plus the reference "H" (sets the letter height)
  parts: {
    part: LetterPart;
    raster: GlyphRaster | null;
    chars?: GlyphRaster[];
    ref?: GlyphRaster;
  }[];
  params: LetterParams;
}

export interface LetterOverlay {
  base: SimplePolygon[]; // plate / bar / ring (lower level or same level)
  text: SimplePolygon[];
  problem: SimplePolygon[]; // loose pieces and too thin strokes
}

export interface LetterPartResult extends Part {
  id: string;
  base: Exclude<BaseKind, 'auto'>; // resolved
  sizeMm: [number, number]; // footprint before placing on the bed
  loose: number; // pieces not connected to the main body
  thin: boolean;
  minSize?: number; // size (same mode as requested) at which no stroke is too thin
  rotated: boolean;
  overlay: LetterOverlay; // part frame: lower-left corner of the footprint at 0,0, as designed (not turned)
}

export interface LetterResult {
  parts: LetterPartResult[];
  skipped: string[]; // ids of parts without text
  fits: boolean;
  bed: [number, number];
  warnings: string[];
}

/**
 * Weak spots: strokes narrower than minWall that matter for printing –
 *  - thin joins (removing them splits the lettering, e.g. a hairline between two letters)
 *  - longer thin flourishes (more than THIN_AREA mm² would be lost)
 * Tapering stroke ends are always thin at the very tip but only get a little shorter, so they
 * are not reported.
 */
const THIN_AREA = 2;
export function weakSpots(CS: ManifoldToplevel['CrossSection'], s: Scope, c: CrossSection, minWall: number): CrossSection {
  const r = minWall / 2 - 0.01;
  const opened = s.t(s.t(c.offset(-r, 'Round')).offset(r, 'Round'));
  const thin = s.t(s.t(c.subtract(opened)).offset(-0.02)).decompose().map((x) => s.t(x)).filter((x) => x.area() > 0.05);
  if (!thin.length) return s.t(CS.compose([]));
  const bodies = opened.decompose().map((x) => s.t(x));
  const weak = thin.filter((t) => {
    if (t.area() > THIN_AREA) return true;
    const near = s.t(t.offset(0.1, 'Round'));
    return bodies.filter((o) => !s.t(near.intersect(o)).isEmpty()).length >= 2;
  });
  return s.t(CS.compose(weak));
}

/** cross-section from polygons; an empty list is an empty shape (the constructor needs at least one) */
export const polys = (CS: ManifoldToplevel['CrossSection'], p: SimplePolygon[]) => (p.length ? new CS(p, 'EvenOdd') : CS.compose([]));

export const parts = (s: Scope, c: CrossSection) => c.decompose().map((x) => s.t(x));

/** pieces apart from the largest one */
export function loosePieces(CS: ManifoldToplevel['CrossSection'], s: Scope, c: CrossSection): CrossSection[] {
  // zero-area slivers are no pieces
  const ps = parts(s, c).filter((x) => x.area() > 0.01).sort((a, b) => b.area() - a.area());
  return ps.slice(1);
}

export function circle(CS: ManifoldToplevel['CrossSection'], s: Scope, x: number, y: number, r: number) {
  return s.t(s.t(CS.circle(r, 64)).translate([x, y]));
}

/** mm, width of the raised frame along the plate */
export const FRAME_WIDTH = 1.2;

/**
 * Ring for a key chain: starts outside the shape on the given side and moves in as far as the
 * hole keeps a clearance to the shape – so the ring overlaps the shape (firm joint) while the
 * hole never cuts into the letters.
 */
export function placeRing(CS: ManifoldToplevel['CrossSection'], s: Scope, shape: CrossSection, pos: RingPos, R: number, holeR: number, clear: number) {
  const b = shape.bounds();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  // u = position along the edge (x for top, y for the sides), t = how far the ring moves in
  const at = (u: number, t: number): [number, number] =>
    pos === 'left' ? [b.min[0] - R + t, u] : pos === 'right' ? [b.max[0] + R - t, u] : [u, b.max[1] + R - t];
  const free = (u: number, t: number) => {
    const [x, y] = at(u, t);
    return s.t(circle(CS, s, x, y, holeR + clear).intersect(shape)).isEmpty();
  };
  const span = pos === 'top' ? b.max[1] - b.min[1] : b.max[0] - b.min[0];
  // coarse scan (the outline may be concave)
  const depth = (u: number) => {
    let ok = 0;
    for (let t = 0; t <= span + 2 * R; t += 0.5) {
      if (!free(u, t)) return { ok, t };
      ok = t;
    }
    return { ok, t: span + 2 * R };
  };
  let u = pos === 'top' ? cx : cy;
  let d = depth(u);
  // in the middle the ring would sink into a gap (horseshoe, crescent): take the place along the
  // edge where it sits highest, nearest to the middle
  if (d.ok > 2 * R) {
    const [lo, hi] = pos === 'top' ? [b.min[0] + R, b.max[0] - R] : [b.min[1] + R, b.max[1] - R];
    const mid = u;
    for (let v = lo; v <= hi; v += 1) {
      const dv = depth(v);
      if (dv.ok < d.ok - 0.25 || (Math.abs(dv.ok - d.ok) <= 0.25 && Math.abs(v - mid) < Math.abs(u - mid))) {
        d = dv;
        u = v;
      }
    }
  }
  // refine
  let lo = d.ok, hi = Math.min(d.t, d.ok + 0.5);
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (free(u, m)) lo = m;
    else hi = m;
  }
  return at(u, lo);
}

/**
 * Ring joined to the shape: hull of the ring and the nearby part of the shape, so the joint is as
 * wide as the ring instead of a tangential touch, then rounded inner corners (fillet radius 60 %
 * of the ring radius) where the joint meets the shape – no blunt edges. The hole is cut out later.
 */
export function ringJoin(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  carrier: CrossSection,
  x: number,
  y: number,
  R: number,
  wall: number,
  /** lettering without a plate: no hull (it would fill loops and bowls of the letters) */
  open = false,
): CrossSection {
  let ring = circle(CS, s, x, y, R);
  const near = s.t(carrier.intersect(circle(CS, s, x, y, R + wall)));
  if (near.isEmpty()) return ring;
  if (!open) ring = s.t(CS.hull([ring, near]));
  const rf = 0.6 * R;
  const all = s.t(carrier.add(ring));
  const closed = s.t(s.t(all.offset(rf, 'Round')).offset(-rf, 'Round'));
  // only the corners at the ring, the rest of the shape keeps its outline
  // (large enough to hold the whole fillet: a clipped fillet leaves an edge)
  let zone = s.t(s.t(closed.subtract(all)).intersect(circle(CS, s, x, y, R + wall + 2 * rf)));
  // open lettering: what the letters' own closing would fill (loops, bowls, narrow gaps) is not a
  // fillet at the ring – keep it free
  const own = open ? s.t(s.t(carrier.offset(rf, 'Round')).offset(-rf, 'Round')) : null;
  if (own) zone = s.t(zone.subtract(own));
  // keep the corners that touch the ring (not slivers between letters nearby)
  const touch = s.t(ring.offset(0.05));
  const fillet = parts(s, zone).filter((f) => f.area() > 0.05 && !s.t(f.intersect(touch)).isEmpty());
  // close hairline gaps between the ring and its fillets
  const joined = s.t(s.t(s.t(CS.union([ring, ...fillet])).offset(0.1, 'Round')).offset(-0.1, 'Round'));
  // tiny pockets left between the joint and the shape would print as pinholes: fill them
  const u = s.t(carrier.add(joined));
  const ownHoles = s.t(fillHoles(CS, s, carrier).subtract(carrier));
  const pockets = parts(s, s.t(s.t(fillHoles(CS, s, u).subtract(u)).intersect(circle(CS, s, x, y, R + wall + 2 * rf))))
    .filter((q) => q.area() < 3)
    // the letters' own counters (e, o, a …) stay open
    .filter((q) => !open || s.t(q.intersect(ownHoles)).area() < 0.5 * q.area());
  return s.t(CS.union([joined, ...pockets]));
}

interface Built {
  solid: Manifold;
  base: Exclude<BaseKind, 'auto'>;
  footprint: CrossSection;
  overlay: { base: CrossSection; text: CrossSection; problem: CrossSection };
  loose: number;
  thin: boolean;
  minSize?: number;
  /** mm, width below which strokes are marked (minLine on a plate, minWall otherwise) */
  limit: number;
  /** articulated letters: one body per letter is intended */
  bodies?: number;
}

/** share of the raised lines of an image that may be too thin to print before it is reported */
const FINE_SHARE = 0.03;

/**
 * Raised lines of an image that are too thin to print: what an opening with the thinnest
 * printable width removes. Sharp corners lose a little at any size; only when more than
 * FINE_SHARE of the line area would be lost is it reported, with the size (same mode as the part)
 * from which it is fine. Unlike weakSpots this share falls steadily with the size.
 */
export function fineLines(CS: ManifoldToplevel['CrossSection'], s: Scope, lines: CrossSection, minWall: number, size: number): { marks: CrossSection; minSize?: number } {
  const empty = s.t(CS.compose([]));
  if (lines.isEmpty()) return { marks: empty };
  const r = minWall / 2 - 0.01;
  const lost = (c: CrossSection) => s.t(c.subtract(s.t(s.t(c.offset(-r, 'Round')).offset(r, 'Round'))));
  const share = (f: number) => {
    const c = f === 1 ? lines : s.t(lines.scale(f));
    return lost(c).area() / Math.max(1e-9, c.area());
  };
  if (share(1) <= FINE_SHARE) return { marks: empty };
  const marks = s.t(CS.compose(parts(s, lost(lines)).filter((x) => x.area() > 0.1)));
  let lo = 1, hi = 8;
  if (share(hi) > FINE_SHARE) return { marks };
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (share(mid) <= FINE_SHARE) hi = mid;
    else lo = mid;
  }
  return { marks, minSize: Math.ceil((size * hi) / 5) * 5 };
}

/** reference size (longest side, mm) at which images are analysed for the lettering tool */
const MOTIF_REF = 100;

/**
 * Image -> outline and raised ink, for printing (not baking): the cookie analysis without its
 * baking rules, without widening thin lines and without tracing edges. It runs once at a reference size; parts scale
 * the result exactly, so a smaller part is the same picture, smaller. Lines that get too thin to
 * print are marked (red) with the size from which they are fine – nothing is thickened.
 */
export function printMotif(wasm: ManifoldToplevel, image: RasterImage): MotifShape {
  // the ink itself stands out (interior "lines"): a symbol with holes keeps its holes, a flat logo
  // its areas – not the edge lines the cookie tool traces around areas for an imprint
  // and the outer line of a line drawing stays (the cookie tool removes it: it becomes the cutting edge)
  return analyzeMotif(wasm, image, { ...defaultParams, objectType: 'stamp', mirror: false, size: MOTIF_REF, autoThicken: false, interior: 'lines', outerEdgeRemoval: 0 });
}

/**
 * Text (one or more lines) inside a plate (heart, circle …): scale k and offset (dx, dy) that put
 * it as large as possible inside the plate minus the margin. All lines keep one size – the
 * largest at which every line, as its box, lies inside; of the positions that work, the one
 * closest to the middle of the free area. Lines are found as bands of pieces that overlap
 * vertically (an i-dot belongs to its line).
 * The test runs on a raster of the free area (prefix sums: "is this box free" in O(1)).
 */
export function fitInPlate(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  text: CrossSection,
  shape: CrossSection,
  margin: number,
): { k: number; dx: number; dy: number; lineH: number } | null {
  const inner = s.t(shape.offset(-margin, 'Round'));
  if (inner.isEmpty() || text.isEmpty()) return null;
  // line boxes of the text (its own frame)
  const tb = text.bounds();
  const bands: [number, number, number, number][] = []; // x0, y0, x1, y1
  for (const b of parts(s, text).map((c) => c.bounds()).sort((a, b) => a.min[1] - b.min[1])) {
    const last = bands[bands.length - 1];
    if (last && b.min[1] < last[3]) {
      last[0] = Math.min(last[0], b.min[0]);
      last[2] = Math.max(last[2], b.max[0]);
      last[3] = Math.max(last[3], b.max[1]);
    } else bands.push([b.min[0], b.min[1], b.max[0], b.max[1]]);
  }
  const tw = tb.max[0] - tb.min[0], th = tb.max[1] - tb.min[1];
  // raster of the free area: 1 = outside
  const ib = inner.bounds();
  const res = Math.max(0.1, Math.max(ib.max[0] - ib.min[0], ib.max[1] - ib.min[1]) / 300);
  const nx = Math.ceil((ib.max[0] - ib.min[0]) / res) + 1, ny = Math.ceil((ib.max[1] - ib.min[1]) / res) + 1;
  const out = new Uint8Array(nx * ny).fill(1);
  const loops = inner.toPolygons();
  for (let j = 0; j < ny; j++) {
    const y = ib.min[1] + (j + 0.5) * res;
    const xs: number[] = [];
    for (const l of loops)
      for (let i = 0; i < l.length; i++) {
        const [x1, y1] = l[i], [x2, y2] = l[(i + 1) % l.length];
        if (y1 <= y !== y2 <= y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      // cells whose whole width lies inside the span
      const a = Math.ceil((xs[q] - ib.min[0]) / res), b = Math.floor((xs[q + 1] - ib.min[0]) / res) - 1;
      for (let i = Math.max(0, a); i <= Math.min(nx - 1, b); i++) out[j * nx + i] = 0;
    }
  }
  // prefix sums of "outside"
  const S = new Int32Array((nx + 1) * (ny + 1));
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) S[(j + 1) * (nx + 1) + i + 1] = out[j * nx + i] + S[j * (nx + 1) + i + 1] + S[(j + 1) * (nx + 1) + i] - S[j * (nx + 1) + i];
  const blocked = (x0: number, y0: number, x1: number, y1: number) => {
    const i0 = Math.floor(x0), j0 = Math.floor(y0), i1 = Math.ceil(x1), j1 = Math.ceil(y1);
    if (i0 < 0 || j0 < 0 || i1 > nx || j1 > ny) return true;
    return S[j1 * (nx + 1) + i1] - S[j0 * (nx + 1) + i1] - S[j1 * (nx + 1) + i0] + S[j0 * (nx + 1) + i0] > 0;
  };
  // positions (lower-left of the text box, in cells) where all line boxes are free at scale k
  const free = (k: number, all = false) => {
    const pos: [number, number][] = [];
    const w = (tw * k) / res, h = (th * k) / res;
    const rel = bands.map(([x0, y0, x1, y1]) => [((x0 - tb.min[0]) * k) / res, ((y0 - tb.min[1]) * k) / res, ((x1 - tb.min[0]) * k) / res, ((y1 - tb.min[1]) * k) / res]);
    for (let j = 0; j + h <= ny; j++)
      for (let i = 0; i + w <= nx; i++)
        if (rel.every(([a, b, c, d]) => !blocked(i + a, j + b, i + c, j + d))) {
          pos.push([i, j]);
          if (!all) return pos;
        }
    return pos;
  };
  let lo = 0, hi = Math.min((ib.max[0] - ib.min[0]) / tw, (ib.max[1] - ib.min[1]) / th);
  if (free(hi).length) lo = hi;
  else
    for (let it = 0; it < 16; it++) {
      const m = (lo + hi) / 2;
      if (free(m).length) lo = m;
      else hi = m;
    }
  const pos = free(lo, true);
  if (!pos.length || lo <= 0) return null;
  // closest to the middle of the free area (centre of its cells)
  let cx = 0, cy = 0, n = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      if (!out[j * nx + i]) {
        cx += i + 0.5;
        cy += j + 0.5;
        n++;
      }
  cx /= n;
  cy /= n;
  const w = (tw * lo) / res, h = (th * lo) / res;
  let best = pos[0], bd = Infinity;
  for (const [i, j] of pos) {
    const d = (i + w / 2 - cx) ** 2 + (j + h / 2 - cy) ** 2;
    if (d < bd) {
      bd = d;
      best = [i, j];
    }
  }
  return { k: lo, dx: ib.min[0] + best[0] * res - tb.min[0] * lo, dy: ib.min[1] + best[1] * res - tb.min[1] * lo, lineH: (th * lo) / bands.length };
}

/** line under lettering: mm at least, and share of the height above the baseline */
const LINE_MIN = 2, LINE_PART = 0.06;

/**
 * Lettering on a line: a narrow line along the baseline holds everything. It reaches into the
 * letters (round bottoms only touch the baseline in a point), at least LINE_MIN wide, round ends;
 * pieces that miss the line get a connecting stroke. Returns the line and the strokes.
 */
export function lineUnder(CS: ManifoldToplevel['CrossSection'], s: Scope, text: CrossSection, baseline: number, minWall: number): CrossSection {
  const tb = text.bounds();
  const height = tb.max[1] - tb.min[1];
  const hb = tb.max[1] - baseline;
  const lw = Math.max(LINE_MIN, LINE_PART * hb);
  const over = Math.max(0.8, 0.03 * hb);
  const y = baseline + over - lw / 2, r = lw / 2;
  const line = s.t(CS.hull([s.t(s.t(CS.circle(r, 32)).translate([tb.min[0] + r, y])), s.t(s.t(CS.circle(r, 32)).translate([tb.max[0] - r, y]))]));
  const hold = s.t(attachLoose(CS, s, s.t(text.add(line)), Math.max(1.5 * minWall, 0.05 * height), 0.12 * height));
  return s.t(hold.subtract(text));
}

/**
 * Lettering without a plate: small separate pieces above a letter (i-/j-dots, umlaut dots) are
 * moved towards the closest point of the letter below until they overlap it by a quarter of their height – they become part
 * of the letter instead of falling off. Larger pieces (words separated by a space) stay loose.
 */
export function lowerDots(CS: ManifoldToplevel['CrossSection'], s: Scope, text: CrossSection): CrossSection {
  const ps = parts(s, text).filter((x) => x.area() > 0.01).sort((a, b) => b.area() - a.area());
  if (ps.length < 2) return text;
  const tb = text.bounds();
  const H = tb.max[1] - tb.min[1];
  const isDot = (d: CrossSection) => {
    const b = d.bounds();
    return b.max[1] - b.min[1] <= 0.3 * H && b.max[0] - b.min[0] <= 0.3 * H && d.area() <= 0.1 * ps[0].area();
  };
  const dots = ps.filter(isDot);
  // dots only go to letters (the two dots of an umlaut must not find each other)
  const letters = s.t(CS.compose(ps.filter((d) => !isDot(d))));
  const out = ps.filter((d) => !isDot(d));
  for (const d of dots) {
    const db = d.bounds();
    const dw = db.max[0] - db.min[0], dh = db.max[1] - db.min[1];
    // move towards the closest point of the letters below until it overlaps by a quarter of its
    // height (a slanted j has its stem beside the dot, not under it)
    const cy = (db.min[1] + db.max[1]) / 2;
    const below = s.t(letters.intersect(s.t(s.t(CS.square([dw * 5, cy - tb.min[1] + 1])).translate([db.min[0] - dw * 2, tb.min[1] - 1]))));
    const c = below.isEmpty() ? null : closest(d, below);
    if (!c || c.d > 3 * Math.max(dw, dh)) {
      out.push(d);
      continue;
    }
    const L = c.d || 1;
    const ux = (c.b[0] - c.a[0]) / L, uy = (c.b[1] - c.a[1]) / L;
    const go = c.d + 0.25 * dh;
    out.push(s.t(d.translate([ux * go, uy * go])));
  }
  return s.t(CS.union(out));
}

/** closest pair of points between the outlines of two shapes (vertex to segment, both ways) */
function closest(a: CrossSection, b: CrossSection): { a: number[]; b: number[]; d: number } | null {
  const pa = a.toPolygons(), pb = b.toPolygons();
  let best: { a: number[]; b: number[]; d: number } | null = null;
  const run = (P: SimplePolygon[], Q: SimplePolygon[], swap: boolean) => {
    for (const q of Q)
      for (let j = 0; j < q.length; j++) {
        const [x1, y1] = q[j], [x2, y2] = q[(j + 1) % q.length];
        const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy || 1e-12;
        for (const poly of P)
          for (const [px, py] of poly) {
            const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L));
            const qx = x1 + t * dx, qy = y1 + t * dy;
            const d = Math.hypot(px - qx, py - qy);
            if (!best || d < best.d) best = swap ? { a: [qx, qy], b: [px, py], d } : { a: [px, py], b: [qx, qy], d };
          }
      }
  };
  run(pa, pb, false);
  run(pb, pa, true);
  return best;
}

/**
 * Short connecting stroke (width w, round ends) between the closest points of two shapes, reaching
 * w into both; null when they are farther apart than max.
 */
export function attach(CS: ManifoldToplevel['CrossSection'], s: Scope, a: CrossSection, b: CrossSection, w: number, max: number): CrossSection | null {
  const c = closest(a, b);
  if (!c || c.d > max) return null;
  const d = c.d;
  const [ux, uy] = d > 1e-6 ? [(c.b[0] - c.a[0]) / d, (c.b[1] - c.a[1]) / d] : [1, 0];
  const r = w / 2;
  const c1 = s.t(s.t(CS.circle(r, 24)).translate([c.a[0] - ux * w, c.a[1] - uy * w]));
  const c2 = s.t(s.t(CS.circle(r, 24)).translate([c.b[0] + ux * w, c.b[1] + uy * w]));
  return s.t(CS.hull([c1, c2]));
}

/** loose pieces get a connecting stroke to the main body when they are close enough */
export function attachLoose(CS: ManifoldToplevel['CrossSection'], s: Scope, c: CrossSection, w: number, max: number): CrossSection {
  const ps = parts(s, c).filter((x) => x.area() > 0.01).sort((a, b) => b.area() - a.area());
  if (ps.length < 2) return c;
  let main = ps[0];
  for (const p of ps.slice(1)) {
    const st = attach(CS, s, main, p, w, max);
    main = s.t(main.add(st ? s.t(p.add(st)) : p));
  }
  return main;
}

/**
 * Lettering without a plate: script capitals (and some letters) stand a little apart from the next
 * letter. Going left to right, everything after such a gap moves left until it overlaps what came
 * before with a firm joint (at least `need` wide) – like a locally tighter letter spacing (up to
 * 30 % of the height; an "a" slides under the bar of a T). Where moving does not help (a gap under a crossbar or inside a letter), a
 * short connecting stroke joins the closest points (up to 12 % of the height). The gaps between
 * words (as many widest gaps as the text has spaces) stay open. The result is scaled back to the original width.
 */
export function joinLetters(CS: ManifoldToplevel['CrossSection'], s: Scope, text: CrossSection, minWall: number, spaces = 0): CrossSection {
  // left to right by the middle of each piece (a j reaches left below the line with its swash)
  const mid = (c: CrossSection) => (c.bounds().min[0] + c.bounds().max[0]) / 2;
  const ps = parts(s, text).filter((x) => x.area() > 0.01).sort((a, b) => mid(a) - mid(b));
  if (ps.length < 2) return text;
  const tb = text.bounds();
  const H = tb.max[1] - tb.min[1], W = tb.max[0] - tb.min[0];
  const need = Math.max(1.5 * minWall, 0.04 * H);
  const maxShift = 0.3 * H, step = Math.max(0.05, H / 400);
  // the widest gaps are the spaces between words: they stay open
  let right = -Infinity;
  const gaps = ps.map((p, i) => {
    const b = p.bounds();
    const g = i ? b.min[0] - right : -Infinity;
    right = Math.max(right, b.max[0]);
    return [g, i];
  });
  const words = new Set(gaps.filter(([g]) => g > 0).sort((a, b) => b[0] - a[0]).slice(0, spaces).map(([, i]) => i));
  const maxBridge = 0.12 * H, bw = Math.max(need, 0.05 * H);
  const joined = (a: CrossSection, b: CrossSection) => !s.t(s.t(a.intersect(b)).offset(-need / 2, 'Round')).isEmpty();
  let cur = ps[0];
  let acc = 0;
  for (let i = 1; i < ps.length; i++) {
    let next = s.t(ps[i].translate([-acc, 0]));
    if (words.has(i)) {
      cur = s.t(cur.add(next));
      continue;
    }
    if (!s.t(cur.intersect(s.t(next.offset(0.01)))).isEmpty() && joined(cur, next)) {
      cur = s.t(cur.add(next));
      continue;
    }
    // move left until the joint is firm; when it only touches or the limit is reached, stay there
    // and add a short connecting stroke between the closest points (also under a crossbar).
    // Only the part of what came before near the piece matters; coarse steps, then fine ones.
    const nb0 = next.bounds();
    const near = s.t(cur.intersect(s.t(s.t(CS.square([nb0.max[0] - nb0.min[0] + 2 * maxShift + 2, H + 2])).translate([nb0.min[0] - maxShift - 1, tb.min[1] - 1]))));
    const state = (dx: number) => {
      const moved = s.t(next.translate([-dx, 0]));
      return joined(near, moved) ? 2 : s.t(near.intersect(moved)).isEmpty() ? 0 : 1; // firm, free, touching
    };
    const coarse = Math.max(step, 0.5);
    let used = maxShift, done = false;
    for (let dx = coarse; dx < maxShift + coarse; dx += coarse) {
      const x = Math.min(dx, maxShift);
      const st0 = state(x);
      if (st0) {
        // refine: the first fine step that touches or holds
        used = x;
        for (let f = x - coarse + step; f < x; f += step) {
          const st1 = state(f);
          if (st1) {
            used = f;
            break;
          }
        }
        done = state(used) === 2;
        break;
      }
    }
    // nothing within reach (or a small piece like a dot): stays in place
    const small = s.t(ps[i]).area() < 0.02 * text.area();
    if (!done && (small || state(used) === 0)) used = 0;
    acc += used;
    next = s.t(next.translate([-used, 0]));
    if (!done) next = s.t(next.add(attach(CS, s, cur, next, bw, maxBridge) ?? s.t(CS.compose([]))));
    cur = s.t(cur.add(next));
  }
  const nb = cur.bounds();
  const k = W / (nb.max[0] - nb.min[0]);
  return k > 1.0001 ? s.t(s.t(s.t(cur.translate([-tb.min[0], -tb.min[1]])).scale([k, k])).translate([tb.min[0], tb.min[1]])) : cur;
}


/**
 * Articulated name ("Gelenk-Anhänger"), modelled on the usual print-in-place name chains: thick
 * block letters (one fixed font) lying face up, side by side, each letter its own body. Hidden
 * below the top of the letters, a hinge joins each pair; its axis runs across the reading
 * direction (along y), so the name curls up and down.
 * Measures in mm for capitals 14 mm high; everything scales with the letter height, the
 * clearances keep a minimum.
 */
export const FLEX = {
  refHeight: 14,
  thickness: 10, // letter thickness
  axisZ: 4, // hinge axis above the bed (= barrel radius: the barrel stands on the bed)
  barrel: 4, // radius of the barrel on the right letter
  barrelHalf: 1, // half width of the barrel (along y)
  cutPlay: 1, // radial play barrel – left letter
  cutPlayY: 0.75, // play beside the barrel (along y)
  pin: 1.05, // radius of the pin (teardrop, tip up)
  pinPlay: 1.05, // radial play pin – hole / groove (loose: the chain wobbles like the usual name chains)
  noseTop: 8, // the joint parts end here; the top 2 mm are only the letters
  band: 3.6, // half height of the joint (along y), centred on the capitals
  gap: 0.8, // distance between the letters
  minPlay: 0.6, // smallest play at small sizes
  font: 'luckiest',
  minSize: 10,
  maxSize: 30,
};

/** traced glyph of one character in mm: baseline at y = 0, ink starting at x = 0 */
function traceGlyph(CS: ManifoldToplevel['CrossSection'], s: Scope, r: GlyphRaster, k: number): CrossSection | null {
  const field = new Float32Array(r.width * r.height);
  for (let i = 0; i < field.length; i++) field[i] = r.data[i] / 255 - 0.5;
  const loops = marchingSquares(field, r.width, r.height).filter((l) => l.length > 2);
  if (!loops.length) return null;
  const px = s.t(s.t(new CS(loops, 'EvenOdd')).simplify(0.1));
  if (px.isEmpty()) return null;
  const b = px.bounds();
  const mm = s.t(s.t(px.translate([-b.min[0], -r.baseline])).scale([k, -k]));
  return s.t(CS.compose(parts(s, mm).filter((c) => c.area() > 0.01)));
}

/** measures of a hinge (mm, see makeHinge) */
interface HingeDims {
  za: number; // axis height = barrel radius
  Rb: number; // barrel radius
  Rc: number; // left part cut back around the barrel
  rp: number; // pin radius
  rg: number; // groove / hole radius
  noseTop: number; // top of the nose block
  hb: number; // half height of the joint (along y)
  hBar: number; // half width of the barrel
  hCut: number; // half width of the cut around the barrel
  yc: number; // middle of the joint (y)
  c2: number; // play in the plan (block / link against the neighbour)
  step: number; // row step when probing the left part
  grooveY: [number, number]; // extent of the groove
}

/**
 * Hinge between a left part L and a right part R, axis along y at x = a, z = za (modelled on the
 * usual print-in-place name chains, measured from one):
 *  - R: a barrel (disc in x-z) in the middle of the band, joined to R, with a hole; and a groove
 *    around the axis (room for the turning nose and pin),
 *  - L: a block up to the axis ending in a 45° nose (prints without support), cut back around
 *    the barrel, and a teardrop pin (tip up) through the hole.
 * Parts in the plan: L and R as cross sections (letters or tiles).
 */
function makeHinge(wasm: ManifoldToplevel, s: Scope, d: HingeDims) {
  const { CrossSection: CS } = wasm;
  const rect = (x0: number, y0: number, x1: number, y1: number) => s.t(s.t(CS.square([x1 - x0, y1 - y0])).translate([x0, y0]));
  const disc = (x: number, y: number, r: number) => s.t(s.t(CS.circle(r, 64)).translate([x, y]));
  const teardrop = (x: number, y: number, r: number) => {
    const pts: [number, number][] = [[x, y + r * Math.SQRT2]];
    for (let i = 0; i <= 48; i++) {
      const t = ((135 + (270 * i) / 48) * Math.PI) / 180;
      pts.push([x + r * Math.cos(t), y + r * Math.sin(t)]);
    }
    return s.t(new CS([pts]));
  };
  // a profile in the x-z plane, extruded from y0 to y1
  const prismY = (xz: CrossSection, y0: number, y1: number) => s.t(s.t(s.t(xz.extrude(y1 - y0)).rotate([90, 0, 0])).translate([0, y1, 0]));
  const prism = (xy: CrossSection, z1: number) => s.t(xy.extrude(z1));
  const band = (h: number) => rect(-1e4, d.yc - h, 1e4, d.yc + h);
  const xRange = (c: CrossSection) => {
    if (c.isEmpty()) return null;
    const b = c.bounds();
    return [b.min[0], b.max[0]] as const;
  };
  const { za, Rb, Rc, rp, rg, noseTop, hb, hBar, hCut, yc, c2 } = d;
  return {
    rect,
    prism,
    xRange,
    band,
    /** axis at the left edge of the right part within the band (h: half height, default the band) */
    axisOf: (R: CrossSection, h = hb) => (xRange(s.t(R.intersect(band(h)))) ?? xRange(R)!)[0],
    /** barrel on R (L: the left neighbour to keep clear of, none for a ring) */
    barrel(a: number, R: CrossSection, L: CrossSection | null) {
      const edge = (xRange(s.t(R.intersect(band(hBar)))) ?? [a, a])[0];
      const cx = Math.max(a + 0.1, edge + 1);
      let plan = rect(a, yc - hBar, cx, yc + hBar);
      if (L) plan = s.t(plan.subtract(s.t(L.offset(c2, 'Round'))));
      const link = s.t(prismY(rect(a, 0, cx, za + Rb), yc - hBar, yc + hBar).intersect(prism(plan, za + Rb)));
      const solid = s.t(prismY(disc(a, za, Rb), yc - hBar, yc + hBar).add(link));
      return { solid, plan: s.t(rect(a - Rb, yc - hBar, a, yc + hBar).add(plan)) };
    },
    /** block with the nose on L up to the axis */
    nose(a: number, L: CrossSection, R: CrossSection) {
      // the block must reach into L on every row of the band (letter L: the stem, not the foot)
      let leftEdge = Infinity;
      for (let y = yc - hb; y <= yc + hb + 1e-6; y += d.step) {
        const row = xRange(s.t(L.intersect(rect(-1e4, y - 0.05, 1e4, y + 0.05))));
        if (row) leftEdge = Math.min(leftEdge, row[1]);
      }
      if (!Number.isFinite(leftEdge)) leftEdge = xRange(L)![1];
      const xmin = Math.min(leftEdge - 3 * d.step, a + rp - za - 0.5);
      const outside = s.t(R.subtract(band(hb)));
      const plan = s.t(rect(xmin, yc - hb, a + rp + 0.01, yc + hb).subtract(s.t(outside.offset(c2, 'Round'))));
      const wedge = s.t(
        new CS([
          [
            [xmin, 0],
            [a + rp - za, 0],
            [a + rp, za],
            [a + rp - (noseTop - za), noseTop],
            [xmin, noseTop],
          ],
        ]),
      );
      return { solid: s.t(prismY(wedge, yc - hb, yc + hb).intersect(prism(plan, noseTop))), plan: s.t(plan.intersect(rect(xmin, -1e4, a + rp, 1e4))) };
    },
    groove: (a: number) => prismY(teardrop(a, za, rg), d.grooveY[0], d.grooveY[1]),
    cut: (a: number) => prismY(disc(a, za, Rc), yc - hCut, yc + hCut),
    pin: (a: number) => prismY(teardrop(a, za, rp), yc - hb, yc + hb),
  };
}

/**
 * Articulated letters: thick block letters (Luckiest Guy) lying face up, side by side, each
 * letter its own body, joined by hinges hidden below the top of the letters. The ring is a barrel
 * with a hole on the left of the first letter.
 */
function buildFlexPart(wasm: ManifoldToplevel, s: Scope, part: LetterPart, chars: GlyphRaster[], ref: GlyphRaster, p: LetterParams): Built | null {
  const { CrossSection: CS, Manifold: M } = wasm;
  const empty = s.t(CS.compose([]));
  const capPx = capHeightPx(ref);
  if (!capPx) return null;
  const H = Math.min(FLEX.maxSize, Math.max(FLEX.minSize, part.size));
  const k = H / capPx;
  const f = H / FLEX.refHeight;
  const play = (v: number) => Math.max(FLEX.minPlay, v * f);
  const T = FLEX.thickness * f;
  const gap = Math.max(FLEX.minPlay, FLEX.gap * f);
  const hiddenTop = T - (FLEX.thickness - FLEX.noseTop) * f;

  // letters: the visible top (traced glyph) and, for letters of several pieces (Ä, Ö, Ü), a
  // hidden bridge below the top that holds the pieces together
  const tops: CrossSection[] = [];
  const bridges: CrossSection[] = [];
  let loose = 0;
  for (const r of chars) {
    const g = traceGlyph(CS, s, r, k);
    if (!g) continue;
    const pieces = (c: CrossSection) => parts(s, c).filter((x) => x.area() > 0.05);
    let bridge = empty;
    if (pieces(g).length > 1) {
      for (const rr of [0.5, 1, 1.5, 2, 3, 4, 6].map((v) => v * f)) {
        const closed = s.t(s.t(g.offset(rr, 'Round')).offset(-rr, 'Round'));
        if (pieces(closed).length > 1) continue;
        // only what joins pieces (the closing also fills small notches elsewhere)
        const gp = pieces(g).map((x) => s.t(x.offset(0.05, 'Round')));
        const joins = (b: CrossSection) => gp.filter((x) => !s.t(x.intersect(b)).isEmpty()).length >= 2;
        bridge = s.t(CS.compose(parts(s, s.t(closed.subtract(g))).filter(joins)));
        break;
      }
      if (bridge.isEmpty()) loose++;
    }
    tops.push(g);
    bridges.push(bridge);
  }
  if (!tops.length) return null;

  // side by side, `gap` apart at the closest point (the font's own spacing would let some pairs
  // touch); a pair may tuck in by at most a quarter of the height (like kerning)
  let prev: CrossSection | null = null;
  for (let i = 0; i < tops.length; i++) {
    const foot = s.t(tops[i].add(bridges[i]));
    const w = foot.bounds().max[0];
    let x = 0;
    if (prev) {
      const pb = prev.bounds().max[0];
      const keep = s.t(prev.offset(gap, 'Round'));
      const free = (t: number) => s.t(keep.intersect(s.t(foot.translate([t, 0])))).isEmpty();
      let hi = pb + gap, lo = Math.max(pb - w, pb - 0.25 * H);
      if (free(lo)) hi = lo;
      else
        for (let it = 0; it < 14; it++) {
          const m = (lo + hi) / 2;
          if (free(m)) hi = m;
          else lo = m;
        }
      x = hi;
    }
    tops[i] = s.t(tops[i].translate([x, 0]));
    bridges[i] = s.t(bridges[i].translate([x, 0]));
    prev = s.t(tops[i].add(bridges[i]));
  }
  const foots = tops.map((t, i) => s.t(t.add(bridges[i])));
  const n = foots.length;
  let yLo = Infinity, yHi = -Infinity;
  for (const g of foots) {
    const b = g.bounds();
    yLo = Math.min(yLo, b.min[1]);
    yHi = Math.max(yHi, b.max[1]);
  }
  const hBar = FLEX.barrelHalf * f;
  const h = makeHinge(wasm, s, {
    za: FLEX.axisZ * f,
    Rb: FLEX.barrel * f,
    Rc: FLEX.barrel * f + play(FLEX.cutPlay),
    rp: FLEX.pin * f,
    rg: FLEX.pin * f + play(FLEX.pinPlay),
    noseTop: FLEX.noseTop * f,
    hb: FLEX.band * f,
    hBar,
    hCut: hBar + play(FLEX.cutPlayY),
    yc: H / 2,
    c2: FLEX.minPlay,
    step: 0.25 * f,
    // along the whole letter (also through feet that reach left of the axis)
    grooveY: [yLo - 1, yHi + 1],
  });

  const axes: number[] = [];
  for (let j = 0; j + 1 < n; j++) axes.push(h.axisOf(foots[j + 1]));

  const bodies: Manifold[] = [];
  const hiddenPlan: CrossSection[] = [];
  for (let i = 0; i < n; i++) {
    const own: Manifold[] = [h.prism(tops[i], T)];
    if (!bridges[i].isEmpty()) {
      own.push(h.prism(bridges[i], hiddenTop));
      hiddenPlan.push(bridges[i]);
    }
    // left of this letter: the barrel of the joint before, or the ring on the first letter (at
    // the middle of its left side: J with the stem, not the hook)
    const aLeft = i > 0 ? axes[i - 1] : part.ring ? h.axisOf(foots[0], hBar) : null;
    if (aLeft !== null) {
      const b = h.barrel(aLeft, foots[i], i > 0 ? foots[i - 1] : null);
      own.push(b.solid);
      hiddenPlan.push(b.plan);
    }
    if (i + 1 < n) {
      const nz = h.nose(axes[i], foots[i], foots[i + 1]);
      own.push(nz.solid);
      hiddenPlan.push(nz.plan);
    }
    let body = s.t(M.union(own));
    if (aLeft !== null) body = s.t(body.subtract(h.groove(aLeft)));
    if (i + 1 < n) body = s.t(s.t(body.subtract(h.cut(axes[i]))).add(h.pin(axes[i])));
    if (body.decompose().length > 1) loose++;
    bodies.push(body);
  }
  const solid = s.t(M.union(bodies));
  const text = s.t(CS.union(tops));
  const base = s.t(s.t(CS.union(hiddenPlan)).subtract(text));
  const thin = weakSpots(CS, s, text, p.minWall);
  return {
    solid,
    base: 'none',
    footprint: s.t(base.add(text)),
    overlay: { base, text, problem: thin },
    loose,
    thin: !thin.isEmpty(),
    limit: p.minWall,
    bodies: n,
  };
}

/** height of the capitals in px, from the reference "H" raster */
function capHeightPx(ref: GlyphRaster): number {
  let top = ref.height, bottom = 0;
  for (let y = 0; y < ref.height; y++)
    for (let x = 0; x < ref.width; x++)
      if (ref.data[y * ref.width + x] > 127) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  return bottom > top ? bottom - top + 1 : 0;
}

/**
 * Letter tiles ("Buchstaben-Kacheln"): like the key ring on a plate, but every letter on its own
 * tile – all tiles the same rounded rectangle, letters raised and centred – joined by the same
 * kind of hinge as the articulated letters, made small enough to fit inside the plate under a
 * closed top (the tiles look like plain plates from above). Fixed measures in mm (TILES).
 */
export const TILES = {
  plate: 5.5, // tile thickness (hinge + closed top)
  axisZ: 2.1, // = barrel radius
  barrel: 2.1,
  barrelHalf: 1,
  cutPlay: 0.5,
  cutPlayY: 0.5,
  pin: 0.85,
  pinPlay: 0.45,
  band: 3, // half height of the joint
  gap: 1, // between the tiles
  marginPct: 12, // free border around the letters, % of the tile height (min 1.8 mm)
  cornerPct: 18, // corner radius, % of the shorter side
  minSize: 14,
  maxSize: 40,
  fonts: ['luckiest', 'montserrat', 'titan', 'playfair'],
};

function buildTilePart(wasm: ManifoldToplevel, s: Scope, part: LetterPart, chars: GlyphRaster[], ref: GlyphRaster, p: LetterParams): Built | null {
  const { CrossSection: CS, Manifold: M } = wasm;
  const capPx = capHeightPx(ref);
  if (!capPx) return null;
  const size = Math.min(TILES.maxSize, Math.max(TILES.minSize, part.size)); // tile height
  const margin = Math.max(1.8, (TILES.marginPct / 100) * size);
  // letters at cap height 1 first: the tallest span (ascenders, descenders) sets the scale
  const glyphs = chars.map((r) => traceGlyph(CS, s, r, 1 / capPx)).filter((g): g is CrossSection => !!g);
  if (!glyphs.length) return null;
  let top = -Infinity, bottom = Infinity, wMax = 0;
  for (const g of glyphs) {
    const b = g.bounds();
    top = Math.max(top, b.max[1]);
    bottom = Math.min(bottom, b.min[1]);
    wMax = Math.max(wMax, b.max[0] - b.min[0]);
  }
  const k = (size - 2 * margin) / (top - bottom);
  const tileH = size;
  const tileW = Math.max(tileH, wMax * k + 2 * margin); // at least square
  const radius = (TILES.cornerPct / 100) * Math.min(tileW, tileH);
  const T = TILES.plate;
  const n = glyphs.length;
  const h = makeHinge(wasm, s, {
    za: TILES.axisZ,
    Rb: TILES.barrel,
    Rc: TILES.barrel + TILES.cutPlay,
    rp: TILES.pin,
    rg: TILES.pin + TILES.pinPlay,
    noseTop: 2 * TILES.axisZ,
    hb: TILES.band,
    hBar: TILES.barrelHalf,
    hCut: TILES.barrelHalf + TILES.cutPlayY,
    yc: tileH / 2,
    c2: 0.5,
    step: 0.25,
    // only along the joint (the tile ends stay closed); the pin ends have this much play
    grooveY: [tileH / 2 - TILES.band - 0.5, tileH / 2 + TILES.band + 0.5],
  });
  const roundRect = (x0: number) =>
    s.t(s.t(s.t(h.rect(x0 + radius, radius, x0 + tileW - radius, tileH - radius)).offset(radius, 'Round', 2, 64)));
  const tiles: CrossSection[] = [];
  const letters: CrossSection[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = i * (tileW + TILES.gap);
    tiles.push(roundRect(x0));
    // letter centred across, on the common baseline
    const g = s.t(glyphs[i].scale(k));
    const b = g.bounds();
    letters.push(s.t(g.translate([x0 + (tileW - (b.max[0] - b.min[0])) / 2 - b.min[0], margin - bottom * k])));
  }
  const axes = tiles.slice(1).map((t) => t.bounds().min[0]);

  // ring on the first tile, joined with radii like on the plain key ring
  const hd = part.hole ?? p.holeDiameter;
  let ring = s.t(CS.compose([]));
  if (part.ring) {
    const R = hd / 2 + p.ringWall;
    const [rx, ry] = placeRing(CS, s, tiles[0], 'left', R, hd / 2, Math.min(1, p.ringWall / 2));
    ring = s.t(s.t(ringJoin(CS, s, tiles[0], rx, ry, R, p.ringWall).subtract(tiles[0])).subtract(s.t(s.t(CS.circle(hd / 2, 64)).translate([rx, ry]))));
  }

  const bodies: Manifold[] = [];
  const hiddenPlan: CrossSection[] = [];
  let loose = 0;
  for (let i = 0; i < n; i++) {
    const own: Manifold[] = [h.prism(tiles[i], T), s.t(h.prism(letters[i], p.raise).translate([0, 0, T]))];
    if (i === 0 && !ring.isEmpty()) own.push(h.prism(ring, T));
    if (i > 0) {
      const b = h.barrel(axes[i - 1], tiles[i], tiles[i - 1]);
      own.push(b.solid);
      hiddenPlan.push(b.plan);
    }
    if (i + 1 < n) {
      const nz = h.nose(axes[i], tiles[i], tiles[i + 1]);
      own.push(nz.solid);
      hiddenPlan.push(nz.plan);
    }
    let body = s.t(M.union(own));
    if (i > 0) body = s.t(body.subtract(h.groove(axes[i - 1])));
    if (i + 1 < n) body = s.t(s.t(body.subtract(h.cut(axes[i]))).add(h.pin(axes[i])));
    if (body.decompose().length > 1) loose++;
    bodies.push(body);
  }
  const solid = s.t(M.union(bodies));
  const text = s.t(CS.union(letters));
  const plates = s.t(CS.union([...tiles, ring]));
  const base = s.t(s.t(CS.union([plates, ...hiddenPlan])).subtract(text));
  const thin = weakSpots(CS, s, text, p.minLine);
  return {
    solid,
    base: 'contour',
    footprint: s.t(base.add(text)),
    overlay: { base, text, problem: thin },
    loose,
    thin: !thin.isEmpty(),
    limit: p.minLine,
    bodies: n,
  };
}

export const partName = (part: LetterPart) => (part.kind === 'image' ? part.imageName || 'Bild' : part.text.trim());


/** Rows of parts (largest first), each rotated by 90° if that is needed to fit the bed. */
function layout(items: { w: number; h: number }[], bedW: number, bedD: number, gap: number) {
  const order = items.map((it, i) => ({ ...it, i })).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const placed: { x: number; y: number; rot: boolean }[] = [];
  let x = 0, y = 0, rowH = 0, usedW = 0;
  for (const it of order) {
    let rot = false;
    let w = it.w, h = it.h;
    // turn only if that makes it fit
    if (w > bedW && h <= bedW && w <= bedD) {
      rot = true;
      [w, h] = [h, w];
    }
    if (x > 0 && x + w > bedW) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    placed[it.i] = { x, y, rot };
    x += w + gap;
    usedW = Math.max(usedW, x - gap);
    rowH = Math.max(rowH, h);
  }
  const usedH = y + rowH;
  return { placed, usedW, usedH, fits: usedW <= bedW + 1e-6 && usedH <= bedD + 1e-6 };
}

export function buildLettering(wasm: ManifoldToplevel, job: LetterJob): LetterResult {
  const s = new Scope();
  try {
    const p = job.params;
    const built: { part: LetterPart; b: Built }[] = [];
    const skipped: string[] = [];
    for (const { part, chars, ref } of job.parts) {
      const b =
        (part.kind === 'flex' || part.kind === 'tiles') && chars?.length && ref
          ? (part.kind === 'flex' ? buildFlexPart : buildTilePart)(wasm, s, part, chars, ref, p)
          : null;
      if (b) built.push({ part, b });
      else skipped.push(part.id);
    }
    // place on the bed: lower-left corner of each footprint at its slot, then centre everything
    const boxes = built.map(({ b }) => {
      const bb = b.footprint.bounds();
      return { w: bb.max[0] - bb.min[0], h: bb.max[1] - bb.min[1], bb };
    });
    const lay = layout(boxes, p.bedWidth, p.bedDepth, p.gap);
    const cx = lay.usedW / 2, cy = lay.usedH / 2;
    const warnings: string[] = [];
    const out: LetterPartResult[] = built.map(({ part, b }, i) => {
      const { bb, w, h } = boxes[i];
      const pl = lay.placed[i];
      // 2D transform: to origin, optional rotation by 90° (counter-clockwise), to the slot
      const local = (c: CrossSection) => s.t(c.translate([-bb.min[0], -bb.min[1]])).toPolygons();
      let m = s.t(b.solid.translate([-bb.min[0], -bb.min[1], 0]));
      if (pl.rot) m = s.t(s.t(m.rotate([0, 0, 90])).translate([h, 0, 0]));
      m = s.t(m.translate([pl.x - cx, pl.y - cy, 0]));
      const name = partName(part);
      const mesh = finishMesh(wasm, s, name || 'teil', m);
      if (b.loose)
        warnings.push(
          part.kind === 'flex' || part.kind === 'tiles'
            ? `„${name}“: ${b.loose} ${b.loose === 1 ? 'Buchstabe hat' : 'Buchstaben haben'} lose Teile (rot) – Text ändern.`
            : b.base === 'none'
              ? `„${name}“: ${b.loose} lose${b.loose === 1 ? 's Teil' : ' Teile'} (rot) – hängt nicht von selbst zusammen: „Auf Linie“ wählen${/\s/.test(name) ? ' (mehrere Wörter)' : ' oder Buchstabenabstand verringern'}.`
              : b.base === 'line'
              ? `„${name}“: ${b.loose} lose${b.loose === 1 ? 's Teil' : ' Teile'} (rot) – berührt die Linie nicht (z. B. Satzzeichen).`
              : `„${name}“: ${b.loose} lose${b.loose === 1 ? 's Teil' : ' Teile'} (rot) – Text ändern oder Buchstabenabstand verringern.`,
        );
      if (b.thin)
        warnings.push(
          `„${name}“: ${part.kind === 'image' ? 'feine Linien oder dünne Stellen' : 'dünne Verbindungen oder Schnörkel'} unter ${String(b.limit).replace('.', ',')} mm (rot) – drucken evtl. nicht sauber oder brechen${b.minSize ? `; ab ${b.minSize} mm ${part.sizeMode === 'width' ? 'Breite' : 'Höhe'} in Ordnung` : ''}.`,
        );

      if (mesh.shells > (b.bodies ?? 1) && !b.loose) warnings.push(`„${name}“: ${mesh.shells} getrennte Körper.`);
      return {
        ...mesh,
        id: part.id,
        base: b.base,
        sizeMm: [w, h],
        loose: b.loose,
        thin: b.thin,
        minSize: b.minSize,
        rotated: pl.rot,
        overlay: { base: local(b.overlay.base), text: local(b.overlay.text), problem: local(b.overlay.problem) },
      };
    });
    if (!lay.fits && out.length) {
      const tooBig = (w: number, h: number) => Math.min(w, h) > Math.min(p.bedWidth, p.bedDepth) || Math.max(w, h) > Math.max(p.bedWidth, p.bedDepth);
      const big = out.filter((_, i) => tooBig(boxes[i].w, boxes[i].h)).map((q) => `„${q.name}“`);
      const single = big.length > 0;
      warnings.push(
        out.length === 1 || single
          ? `${out.length === 1 ? 'Das Teil ist' : big.length === 1 ? `${big[0]} ist` : `${big.join(', ')} sind`} größer als die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm) – Größe verringern oder die Arbeitsfläche auf der Startseite anpassen.`
          : `Die Teile passen nicht gemeinsam auf die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm) – einzeln drucken oder im Slicer auf mehrere Platten verteilen.`,
      );
    }
    return { parts: out, skipped, fits: lay.fits, bed: [p.bedWidth, p.bedDepth], warnings };
  } finally {
    s.free();
  }
}
