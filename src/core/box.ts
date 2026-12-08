// Laser-cut boxes (CLAUDE.md, product rules): flat pieces from sheet material, laid out on
// the sheet as SVG, plus an assembled 3D preview. Two constructions:
//  - rect:  five panels with finger joints; a lid is a second, shallow open box slipped over the
//           top, lies between the side walls on pins (hinge), or slides in a groove of glued
//           strips over the lowered front wall (slide); compartments are slotted
//           dividers (egg crate), loose inside
//  - round, heart: a base plate with slots and a bent wall (living hinge) whose tabs sit in them;
//           the lid is the same, upside down and a little larger
//  - envelope: a flat sandwich – back, a frame around the pocket, a front whose lid opens on a
//           living hinge near the top (money, vouchers, cards; optionally closed with magnets)
//  - cardholder: a sleeve (back, two frames open at one end, front) with a drawer that slides
//           out; the card lies on the drawer, its grip end is as thick as the sleeve
//  - drawers, roll: a case open at the front (a rect box turned up: its bottom is the back wall);
//           drawers (small boxes with a front plate) on shelves slotted into the sides, or a
//           roll-top: a living-hinge band running up and back in a track in a lining of each side
// Everything that is construction is fixed here; the user chooses size, material and fit.
// Every piece can carry a design of its own (engraving, cut-outs) on its outer face – drawn in
// the editor (core/tag.ts, `design.laser`) and handed in through `BoxJob.art`.
//
// Frame: millimetres, y up. Every piece is cut in its own frame starting at (0, 0) with its outer
// face up (towards the laser, which engraves only from above): pieces whose outer face is
// underneath as they are built are cut mirrored and turned over in the preview.
import type { CrossSection, Manifold, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import { Scope, type MeshData } from './geometry';

export type BoxShape = 'rect' | 'round' | 'heart';
/** cap: slipped over the top · hinge: between the side walls, turning on pins in them · slide: in a groove */
export type BoxLid = 'none' | 'cap' | 'hinge' | 'slide';
/**
 * box: a box (shape, lid, compartments) · envelope, cardholder: flat layered pieces for a card or
 * banknotes · drawers, roll: a case with drawers or a roll-top front (sizes outside)
 */
export type BoxKind = 'box' | 'envelope' | 'cardholder' | 'drawers' | 'roll';

export interface BoxSpec {
  kind: BoxKind;
  shape: BoxShape;
  /** mm: width (x), depth (y), height of the box (without lid); envelope, cardholder: size of the contents (w × d) */
  w: number;
  d: number;
  h: number;
  /** sizes are outside dimensions (default: inside) */
  outside: boolean;
  /** mm, material thickness */
  t: number;
  /** mm, burn correction: every outline grows by fit / 2 (the laser removes about that much) */
  fit: number;
  lid: BoxLid;
  /** mm, inner height of the lid rim */
  lidH: number;
  /** rect: compartments along x and y (1 × 1 = none) */
  cells: [number, number];
  /** envelope: the lid held by magnets (6 × 3 mm, glued into the frame and the lid) */
  magnets: boolean;
  /** drawers: how many, one above the other */
  drawers: number;
}

export const BOX = {
  /** mm per side between box and lid */
  lidPlay: 0.5,
  /** mm between pieces and from the sheet edge */
  spacing: 3,
  edge: 5,
  /** the steps of the fit test (mm) */
  fits: [0, 0.05, 0.1, 0.15, 0.2],
  /** cut-outs keep this far from the edge (× t): the joints stay whole */
  cutMargin: 1.5,
  /** mm, dividers stay this much below the rim */
  dividerDrop: 1,
  /** sliding lid: play of the lid in its groove, sideways and up (mm) */
  slidePlay: [0.3, 0.4] as [number, number],
  /** flex wall: up to this material thickness (mm) */
  flexMaxT: 4,
  /** envelope: clearance around the contents, frame rail, glued strip above the hinge, corner radius, magnet hole (mm) */
  env: { clear: 2, wall: 8, glue: 8, r: 5, magnet: 6.2 },
  /** cardholder: clearance around the card, play of the drawer, rails, grip length, corner radius, thumb hole (mm) */
  card: { clear: 1, play: 0.4, rail: 7, grip: 14, r: 4, thumb: 20 },
  /** drawers: play beside, above and behind a drawer, of its front plate (mm), at most this many */
  drawer: { side: 0.5, top: 1.5, back: 0.5, front: 0.3, max: 6 },
  /** roll-top: play of the band in its track, material in front of / below the track, stiff end with the grip (mm) */
  roll: { play: 0.6, lip: 3, foot: 2, stiff: 14 },
};

/** sliding lid: height of the strip above it (mm) */
const slideRail = (t: number) => Math.max(4, 1.5 * t);
/**
 * outside minus inside (x, y, z) of a box: the walls and the bottom; a hinged lid lies between
 * the walls, a sliding lid in its groove (a lining on each side wall below it, a strip above)
 */
export function boxWalls(sp: BoxSpec): [number, number, number] {
  const t = sp.t;
  if (sp.shape !== 'rect') return [2 * t, 2 * t, t];
  if (sp.lid === 'hinge') return [2 * t, 2 * t, 2 * t];
  if (sp.lid === 'slide') return [4 * t, 2 * t, 2 * t + BOX.slidePlay[1] + slideRail(t)];
  return [2 * t, 2 * t, t];
}

export const defaultBox: BoxSpec = { kind: 'box', magnets: false, drawers: 3, shape: 'rect', w: 100, d: 70, h: 50, outside: false, t: 3, fit: 0.1, lid: 'none', lidH: 15, cells: [1, 1] };

type Pt = [number, number];
type CSx = ManifoldToplevel['CrossSection'];

/** a flat piece: closed cut outlines (outer and holes), open cut lines (flex), engraving */
export interface BoxPiece {
  /** stable id of a piece that can be designed (boden, vorne, deckel …); '' for the others */
  id: string;
  name: string;
  cut: SimplePolygon[];
  lines: Pt[][];
  engrave: SimplePolygon[];
  w: number;
  h: number;
}
export interface Sheet {
  w: number;
  h: number;
  /** pieces in sheet coordinates */
  pieces: (BoxPiece & { x: number; y: number })[];
}
/** a piece to design: its outline seen from outside, centred on 0; cut-outs must stay in `inner` */
export interface BoxFace {
  id: string;
  name: string;
  outline: SimplePolygon[];
  inner: SimplePolygon[];
}
/** a piece's design: engraving and cut-outs in the frame of its face */
export interface BoxArt {
  engrave: SimplePolygon[];
  cut: SimplePolygon[];
  warnings: string[];
}
export interface BoxResult {
  pieces: BoxPiece[];
  sheets: Sheet[];
  faces: BoxFace[];
  /** assembled preview */
  parts: { name: string; mesh: MeshData }[];
  /** mm, outside of the box (with lid) and inside */
  outer: [number, number, number];
  inner: [number, number, number];
  warnings: string[];
  errors: string[];
  check?: { sum: number; union: number; box: number; lid: number };
}

/** where a flat piece goes in the preview: extruded by t, then turned and moved */
interface Place {
  rot?: [number, number, number];
  at: [number, number, number];
  /** direction it moves when the preview is pulled apart */
  out?: [number, number, number];
  /** rect lid: built as an open box, then turned over (plate on top) and moved by this */
  lid?: [number, number, number];
  /** flex wall: the flat band (with its cuts), bent along the middle of the wall; hanging: tabs at the top (lid) */
  bend?: { path: Path; hanging: boolean };
  /** turned about the hinge axis (along x through y, z) by this angle, after placing */
  turn?: { y: number; z: number; deg: number };
  /** only the part below this y turns (a lid on a living hinge); the rest stays */
  split?: number;
  /** case (built as a box open at the top): then turned up about x by rx and moved by at */
  post?: { rx: number; at: [number, number, number] };
  /** roll-top band: laid along a track in the side frame (y, z), from s0 on; its width starts at x0 */
  roll?: { path: Path; s0: number; x0: number };
  /** shade of the wood (neighbouring panels differ, so the finger joints show) */
  tone?: 1 | 2 | 3;
  /** part of the lid (volumes in a check) */
  group?: 'box' | 'lid';
}
/**
 * a piece as built: `cs` in the frame it is placed in; `flip`: its outer face is underneath, so it
 * is cut mirrored (about the vertical axis, or with 'y' about the horizontal one – so the design
 * stands upright where the piece is turned over that way, the lid plate)
 */
interface Flat {
  id: string;
  name: string;
  cs: CrossSection;
  lines?: Pt[][];
  flip?: boolean | 'y';
  /** where cut-outs may go (frame of `cs`); default: the piece less BOX.cutMargin × t */
  inner?: CrossSection;
  /** the face is shown turned by this (degrees), so a design stands upright where the piece is */
  view?: number;
  place?: Place;
  /** cut frame (outer face up), filled in when the pieces are finished */
  cut?: CrossSection;
  engrave?: CrossSection;
}

const rect = (CS: CSx, s: Scope, x0: number, y0: number, x1: number, y1: number) => s.t(s.t(CS.square([x1 - x0, y1 - y0])).translate([x0, y0]));

/** an odd number of finger segments for an edge of this length, about 3 t wide */
export function fingerCount(len: number, t: number): number {
  const target = Math.min(20, Math.max(8, 3 * t));
  let n = Math.max(3, Math.round(len / target));
  if (n % 2 === 0) n += len / n > target ? 1 : -1;
  return Math.max(3, n);
}
const segs = (a: number, b: number, n: number): [number, number][] => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]);
const odd = <T>(xs: T[]) => xs.filter((_, i) => i % 2 === 1);
const even = <T>(xs: T[]) => xs.filter((_, i) => i % 2 === 0);

// ---------- rect: finger-jointed open box ----------
// Outside X × Y × Z, open at the top. Bottom B, front/back F/K (x, z), left/right L/R (y, z).
// Every joint is a prism t × t along an edge, split into an odd number of segments that belong
// alternately to the two panels. The corner cubes at the bottom belong to F/K.
//  F–B (along x): B owns the even segments · L–B (along y): B even · F–L (along z, above the
//  bottom cube): L even.
// Outer faces as built: front and right on top, bottom, back and left underneath (flip).

/** rect box options: lower front/back walls (hinged lid), changes to the side walls and the front */
interface RectOpts {
  front?: number;
  back?: number;
  side?: (c: CrossSection) => CrossSection;
  frontCut?: (c: CrossSection) => CrossSection;
}
/** ids and names of the five panels: bottom, front, back, left, right */
type Five = [string, string, string, string, string];

function rectBox(CS: CSx, s: Scope, X: number, Y: number, Z: number, t: number, ids: Five, names: Five, o: RectOpts = {}): { flats: Flat[]; minSeg: number } {
  const Zf = o.front ?? Z, Zb = o.back ?? Z;
  const nx = fingerCount(X - 2 * t, t), ny = fingerCount(Y - 2 * t, t), nzf = fingerCount(Zf - t, t), nzb = fingerCount(Zb - t, t);
  const sx = segs(t, X - t, nx), sy = segs(t, Y - t, ny), szf = segs(t, Zf, nzf), szb = segs(t, Zb, nzb);
  type R = [number, number, number, number];
  const cut = (w: number, h: number, notches: R[]) => notches.reduce((c, [a, b, cc, d]) => s.t(c.subtract(rect(CS, s, a, b, cc, d))), rect(CS, s, 0, 0, w, h));
  const bottom = cut(X, Y, [
    [0, 0, t, t], [X - t, 0, X, t], [0, Y - t, t, Y], [X - t, Y - t, X, Y],
    ...odd(sx).flatMap(([a, b]): R[] => [[a, 0, b, t], [a, Y - t, b, Y]]),
    ...odd(sy).flatMap(([a, b]): R[] => [[0, a, t, b], [X - t, a, X, b]]),
  ]);
  const wall = (h: number, sz: [number, number][]) => cut(X, h, [
    ...even(sx).map(([a, b]): R => [a, 0, b, t]),
    ...even(sz).flatMap(([a, b]): R[] => [[0, a, t, b], [X - t, a, X, b]]),
  ]);
  let front = wall(Zf, szf);
  const back = wall(Zb, szb);
  if (o.frontCut) front = s.t(o.frontCut(front));
  let side = cut(Y, Z, [
    [0, 0, t, t], [Y - t, 0, Y, t],
    ...even(sy).map(([a, b]): R => [a, 0, b, t]),
    ...odd(szf).map(([a, b]): R => [0, a, t, b]),
    ...odd(szb).map(([a, b]): R => [Y - t, a, Y, b]),
  ]);
  if (o.side) side = s.t(o.side(side));
  const flats: Flat[] = [
    { id: ids[0], name: names[0], cs: bottom, flip: true, place: { at: [0, 0, 0], out: [0, 0, -1], tone: 3 } },
    { id: ids[1], name: names[1], cs: front, place: { rot: [90, 0, 0], at: [0, t, 0], out: [0, -1, 0], tone: 2 } },
    { id: ids[2], name: names[2], cs: back, flip: true, place: { rot: [90, 0, 0], at: [0, Y, 0], out: [0, 1, 0], tone: 2 } },
    { id: ids[3], name: names[3], cs: side, flip: true, place: { rot: [90, 0, 90], at: [0, 0, 0], out: [-1, 0, 0], tone: 1 } },
    { id: ids[4], name: names[4], cs: side, place: { rot: [90, 0, 90], at: [X - t, 0, 0], out: [1, 0, 0], tone: 1 } },
  ];
  const minSeg = Math.min((X - 2 * t) / nx, (Y - 2 * t) / ny, (Zf - t) / nzf, (Zb - t) / nzb);
  return { flats, minSeg };
}

/**
 * Hinged lid (outside X × Y × Z): the lid lies flush at the top between the side walls and turns
 * on two square pins (t × t, part of the lid) in round holes of the side walls. Around the hole
 * the side walls get a round ear above the top; the axis sits so far inside that the ear stays
 * within the back. The back wall is lower by what the lid sweeps behind the axis; the front wall
 * carries the closed lid and has a finger hold.
 */
export function hingeGeometry(t: number, Y: number, Z: number) {
  const r = t / Math.SQRT2 + 0.15; // hole: the square pin turns in it
  const ear = r + 0.8 * t;
  const y = Y - ear, z = Z - t / 2;
  // lowest point the lid end sweeps over the back wall (y ≥ Y − t)
  const reach = Math.hypot(Y - y, t / 2);
  const dy = Y - t - y;
  const sweep = dy >= reach ? z : z - Math.sqrt(reach * reach - dy * dy);
  return { r, ear, y, z, back: Math.min(Z - t, sweep - 0.5) };
}

/** egg-crate dividers inside a rect box (inner xi × yi, height hd, the box wall is t) */
function dividers(CS: CSx, s: Scope, xi: number, yi: number, hd: number, t: number, [cx, cy]: [number, number]): Flat[] {
  const play = 0.25;
  const flats: Flat[] = [];
  const lx = xi - 2 * play, ly = yi - 2 * play;
  const slot = (c: number, y0: number, y1: number) => rect(CS, s, c - t / 2, y0, c + t / 2, y1);
  // along x: slots from the top where the y dividers cross
  let dx = rect(CS, s, 0, 0, lx, hd);
  for (let k = 1; k < cx; k++) dx = s.t(dx.subtract(slot((k * xi) / cx - play, hd / 2, hd + 1)));
  let dy = rect(CS, s, 0, 0, ly, hd);
  for (let j = 1; j < cy; j++) dy = s.t(dy.subtract(slot((j * yi) / cy - play, -1, hd / 2)));
  for (let j = 1; j < cy; j++)
    flats.push({ id: '', name: `Trennwand längs ${j}`, cs: dx, place: { rot: [90, 0, 0], at: [t + play, t + (j * yi) / cy + t / 2, t], out: [0, 0, 1], tone: 3 } });
  for (let k = 1; k < cx; k++)
    flats.push({ id: '', name: `Trennwand quer ${k}`, cs: dy, place: { rot: [90, 0, 90], at: [t + (k * xi) / cx - t / 2, t + play, t], out: [0, 0, 1.6], tone: 2 } });
  return flats;
}

// ---------- round, heart: base plate with slots + bent wall ----------

/** smallest bending radius of the flex wall (inside), mm */
export const minBend = (t: number) => Math.max(6, 2.5 * t);

/**
 * Heart in a w × d box around 0: two round lobes and a rounded tip (hulls of circles), the notch
 * between the lobes rounded with r – everything at least r, so the wall can bend there.
 */
export function heartShape(CS: CSx, s: Scope, w: number, d: number, r: number): CrossSection {
  const R = 0.27 * w;
  const lobeY = d / 2 - R;
  const L = s.t(s.t(CS.circle(R, 96)).translate([-(w / 2 - R), lobeY]));
  const Rr = s.t(s.t(CS.circle(R, 96)).translate([w / 2 - R, lobeY]));
  const rt = Math.min(r, R * 0.6);
  const tip = s.t(s.t(CS.circle(rt, 48)).translate([0, -d / 2 + rt]));
  const raw = s.t(s.t(CS.hull([L, tip])).add(s.t(CS.hull([Rr, tip]))));
  // round the notch (closing), then put it back into the box exactly
  const closed = s.t(s.t(raw.offset(r, 'Round', 2, 48)).offset(-r, 'Round', 2, 48));
  const b = closed.bounds();
  const bw = b.max[0] - b.min[0], bh = b.max[1] - b.min[1];
  return s.t(s.t(closed.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2])).scale([w / bw, d / bh]));
}

/** the outer contour of a shape as a closed polyline, counter-clockwise */
function contour(c: CrossSection): Pt[] {
  const polys = c.toPolygons() as Pt[][];
  let best = polys[0], area = -Infinity;
  for (const p of polys) {
    const a = Math.abs(signed(p));
    if (a > area) (area = a), (best = p);
  }
  return signed(best) < 0 ? [...best].reverse() : best;
}
const signed = (p: Pt[]) => p.reduce((a, [x, y], i) => {
  const [x2, y2] = p[(i + 1) % p.length];
  return a + x * y2 - x2 * y;
}, 0) / 2;

/** closed polyline with arc length: point and unit tangent at s */
class Path {
  readonly len: number;
  private cum: number[] = [0];
  constructor(readonly pts: Pt[]) {
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      this.cum.push(this.cum[i] + Math.hypot(x2 - x1, y2 - y1));
    }
    this.len = this.cum[pts.length];
  }
  at(s: number): { p: Pt; d: Pt } {
    s = ((s % this.len) + this.len) % this.len;
    let lo = 0, hi = this.pts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m - 1;
    }
    const [x1, y1] = this.pts[lo], [x2, y2] = this.pts[(lo + 1) % this.pts.length];
    const l = this.cum[lo + 1] - this.cum[lo] || 1;
    const f = (s - this.cum[lo]) / l;
    return { p: [x1 + (x2 - x1) * f, y1 + (y2 - y1) * f], d: [(x2 - x1) / l, (y2 - y1) / l] };
  }
  /** radius of the circle through the points at s - h, s, s + h (Infinity: straight) */
  radius(s: number, h: number): number {
    const [a, b, c] = [this.at(s - h).p, this.at(s).p, this.at(s + h).p];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
    const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    return cross < 1e-9 ? Infinity : (ab * bc * ca) / (2 * cross);
  }
  /** the same loop, starting at s */
  from(s: number): Path {
    const n = Math.max(64, Math.ceil(this.len / 0.5));
    return new Path(Array.from({ length: n }, (_, i) => this.at(s + (i * this.len) / n).p));
  }
}

interface FlexShell {
  plate: CrossSection;
  band: CrossSection;
  lines: Pt[][];
  bandLen: number;
  bandH: number;
  minRadius: number;
  /** wall ring (outer − inner) for the preview */
  ring: CrossSection;
  outer: CrossSection;
  /** middle of the wall, starting at the seam */
  mid: Path;
}

/**
 * Inner outline I, wall height hw above the plate: the plate (I + 2 t, slots along the middle of
 * the wall), the band (length of the middle line, tabs t deep into the slots, flex cuts).
 * The seam is where the wall is straightest; the tabs keep away from it.
 */
function flexShell(CS: CSx, s: Scope, I: CrossSection, hw: number, t: number): FlexShell {
  const outer = s.t(I.offset(t, 'Round', 2, 96));
  const ring = s.t(outer.subtract(I));
  const mid0 = new Path(contour(s.t(I.offset(t / 2, 'Round', 2, 96))));
  // seam: the straightest place
  let seam = 0, best = -1;
  for (let x = 0; x < mid0.len; x += 1) {
    const r = mid0.radius(x, 6);
    if (r > best) (best = r), (seam = x);
  }
  const mid = mid0.from(seam);
  const L = mid.len;
  let minRadius = Infinity;
  const inner = new Path(contour(I));
  for (let x = 0; x < inner.len; x += 1) minRadius = Math.min(minRadius, inner.radius(x, 2));
  // tabs and their slots
  const n = Math.max(6, Math.round(L / 40));
  const tw = Math.min(L / n / 2, Math.max(6, 2.5 * t));
  const bandH = hw + t;
  let band = rect(CS, s, 0, t, L, bandH);
  let plate = s.t(outer.offset(t, 'Round', 2, 96));
  for (let k = 0; k < n; k++) {
    const sc = ((k + 0.5) * L) / n;
    band = s.t(band.add(rect(CS, s, sc - tw / 2, 0, sc + tw / 2, t + 0.01)));
    const side: Pt[] = [], back: Pt[] = [];
    for (let i = 0; i <= 16; i++) {
      const { p, d } = mid.at(sc - tw / 2 + (tw * i) / 16);
      const nrm: Pt = [d[1], -d[0]];
      side.push([p[0] + nrm[0] * t, p[1] + nrm[1] * t]);
      back.push([p[0] - nrm[0] * t, p[1] - nrm[1] * t]);
    }
    const quad = s.t(new CS([[...side, ...back.reverse()]], 'NonZero'));
    plate = s.t(plate.subtract(s.t(quad.intersect(ring))));
  }
  // living hinge: columns of cuts across the band height, bridges g, shifted every other column
  const lines: Pt[][] = [];
  const p = Math.max(1.5, 0.6 * t), g = Math.max(2, t), e = 6;
  const ya = t + g, yb = bandH - g, H = yb - ya;
  if (H > g) {
    const k = H > 30 ? 2 : 1;
    const c = (H - (k - 1) * g) / k;
    for (let i = 0, x = e; x <= L - e; i++, x += p)
      for (let j = -1; j <= k + 1; j++) {
        const a = Math.max(ya, ya + j * (c + g) - (i % 2) * ((c + g) / 2));
        const b = Math.min(yb, ya + j * (c + g) - (i % 2) * ((c + g) / 2) + c);
        if (b - a > g / 2) lines.push([[x, a], [x, b]]);
      }
  }
  return { plate, band, lines, bandLen: L, bandH, minRadius, ring, outer, mid };
}

/** the cuts of a flex band as narrow slots, to see them in the preview */
function slit(CS: CSx, s: Scope, band: CrossSection, lines: Pt[][]): CrossSection {
  if (!lines.length) return band;
  const w = 0.35;
  const slots = s.t(new CS(lines.map(([[x1, y1], [x2, y2]]) => {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = (-(y2 - y1) / l) * (w / 2), ny = ((x2 - x1) / l) * (w / 2);
    return [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]] as Pt[];
  }), 'NonZero'));
  return s.t(band.subtract(slots));
}

/**
 * The flat band (s along x, height y, thickness z) bent around the wall: x follows the middle of
 * the wall, z goes outwards, y up – or, hanging from a lid plate, down from the top.
 */
function bent(s: Scope, flatBand: Manifold, path: Path, t: number, hanging: boolean, top: number): Manifold {
  // short edges, so the bend is smooth (warp only moves vertices)
  const fine = s.t(flatBand.refineToLength(1.5));
  return s.t(fine.warp((v) => {
    const { p, d } = path.at(v[0]);
    // outwards (the path runs counter-clockwise); hanging turns it over, so it stays a solid
    const off = hanging ? t / 2 - v[2] : v[2] - t / 2;
    const y = v[1];
    v[0] = p[0] + d[1] * off;
    v[1] = p[1] - d[0] * off;
    v[2] = hanging ? top - y : y;
  }));
}

// ---------- envelope and card holder: layered flat pieces ----------

/** rectangle with rounded corners (all four, or only those at x1 with `right`) */
function rrect(CS: CSx, s: Scope, x0: number, y0: number, x1: number, y1: number, r: number, right = false): CrossSection {
  const core = rect(CS, s, x0 + (right ? -r : r), y0 + r, x1 - r, y1 - r);
  const round = s.t(core.offset(r, 'Round', 2, 64));
  return right ? s.t(round.intersect(rect(CS, s, x0, y0, x1 + 1, y1))) : round;
}

/** width of a living hinge that bends a lid about 90° (mm) */
export const hingeWidth = (t: number) => Math.max(10, Math.round(4.4 * t));

/**
 * Living hinge across a piece: rows of cuts along x between y0 and y1 (it bends about x), the
 * bridges of neighbouring rows staggered. Rows run out at the edges, so no bridge sits there.
 */
function hingeRows(x0: number, x1: number, y0: number, y1: number, t: number): Pt[][] {
  const gap = Math.max(1, 0.4 * t), bridge = Math.max(2, t), slitLen = Math.max(10, Math.round(18 * Math.sqrt(t / 3)));
  const P = slitLen + bridge;
  const n = Math.max(2, Math.round((y1 - y0) / gap) + 1), step = (y1 - y0) / (n - 1);
  const lines: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const y = y0 + i * step;
    for (let a = x0 + (i % 2 ? 0.75 : 0.25) * P - P; a < x1; a += P) {
      const b0 = Math.max(x0, a + bridge / 2), b1 = Math.min(x1, a + P - bridge / 2);
      if (b1 - b0 > 1) lines.push([[b0, y], [b1, y]]);
    }
  }
  return lines;
}

interface Layered {
  flats: Flat[];
  outer: [number, number, number];
  inner: [number, number, number];
}

/**
 * Envelope for contents cw × ch (lying flat, as it is put in): back, frame, front. The pocket is
 * open towards the front; the front's lid hangs from a glued strip at the top and opens on a
 * living hinge above the pocket. A notch at the bottom lifts the lid; magnets keep it shut.
 */
function envelope(CS: CSx, s: Scope, cw: number, ch: number, t: number, magnets: boolean, open: number): Layered {
  const { clear, wall, glue, r, magnet } = BOX.env;
  const hw = hingeWidth(t);
  const pw = cw + 2 * clear, ph = ch + 2 * clear;
  const W = pw + 2 * wall;
  const top = Math.max(wall, glue + hw + 2);
  const H = ph + wall + top;
  const hinge0 = H - glue - hw, hinge1 = H - glue;
  const plate = rrect(CS, s, 0, 0, W, H, r);
  const circ = (rr: number, x: number, y: number) => s.t(s.t(CS.circle(rr, 48)).translate([x, y]));
  // a notch for the finger in back and frame: the lid's edge stands over it
  const notch = circ(7, W / 2, -2);
  const mags = magnets ? s.t(CS.union([circ(magnet / 2, W / 4, wall / 2), circ(magnet / 2, (3 * W) / 4, wall / 2)])) : null;
  const pocket = rrect(CS, s, wall, wall, wall + pw, wall + ph, 1.5);
  const back = s.t(plate.subtract(notch));
  let frame = s.t(back.subtract(pocket));
  let front = plate;
  if (mags) {
    frame = s.t(frame.subtract(mags));
    front = s.t(front.subtract(mags));
  }
  const lines = hingeRows(0, W, hinge0, hinge1, t);
  // designs: the lid (not the hinge, not the magnets) and the back over the pocket
  const lid = rect(CS, s, wall / 2, magnets ? wall + 2 : 3, W - wall / 2, hinge0 - 3);
  const turn = { y: (hinge0 + hinge1) / 2, z: 3 * t, deg: -open };
  return {
    flats: [
      { id: 'hinten', name: 'Rückseite', cs: back, flip: true, inner: s.t(pocket.offset(-1, 'Round', 2, 32)), place: { at: [0, 0, 0], out: [0, 0, -1], tone: 3 } },
      { id: '', name: 'Rahmen', cs: frame, place: { at: [0, 0, t], tone: 2 } },
      { id: 'vorne', name: 'Vorderseite', cs: front, lines, inner: lid, place: { at: [0, 0, 2 * t], out: [0, 0, 1], turn, split: turn.y, tone: 1 } },
    ],
    outer: [W, H, 3 * t],
    inner: [pw, ph, t],
  };
}

/**
 * Card holder for a card cw × ch: a sleeve (back, two frames open at the right, front) and a
 * drawer that lies on the back between the frames. Its grip end is the full width; with a plate
 * below and two above it is as thick as the sleeve and closes it. A hole under the card pushes
 * it up. `pull`: mm the drawer is pulled out in the preview.
 */
function cardHolder(CS: CSx, s: Scope, cw: number, ch: number, t: number, pull: number): Layered {
  const { clear, play, rail, grip, r, thumb } = BOX.card;
  const Wd = ch + 2 * clear, Wc = Wd + 2 * play, Lc = cw + 2 * clear;
  const Ws = Wc + 2 * rail, Ls = Lc + rail;
  const sleeve = rrect(CS, s, 0, 0, Ls, Ws, r);
  // the sleeve's corners at the opening are square: the grip closes it
  const body = s.t(sleeve.add(rect(CS, s, Ls - r - 1, 0, Ls, Ws)));
  const channel = rect(CS, s, rail, rail, Ls + 1, rail + Wc);
  const frame = s.t(body.subtract(channel));
  const gripShape = rrect(CS, s, Ls, 0, Ls + grip, Ws, r, true);
  const hole = s.t(s.t(CS.circle(thumb / 2, 64)).translate([rail + play + Lc / 2, Ws / 2]));
  const drawer = s.t(s.t(s.t(rect(CS, s, rail + play, rail + play, Ls + 0.01, rail + play + Wd)).add(gripShape)).subtract(hole));
  const window = rect(CS, s, rail + 1, rail + 1, Ls - 1, Ws - rail - 1);
  return {
    flats: [
      { id: 'hinten', name: 'Rückseite', cs: body, flip: true, inner: window, place: { at: [0, 0, 0], out: [0, 0, -1], tone: 3 } },
      { id: '', name: 'Rahmen 1', cs: frame, place: { at: [0, 0, t], tone: 2 } },
      { id: '', name: 'Rahmen 2', cs: frame, place: { at: [0, 0, 2 * t], tone: 1 } },
      { id: 'vorne', name: 'Vorderseite', cs: body, inner: window, place: { at: [0, 0, 3 * t], out: [0, 0, 1], tone: 3 } },
      { id: '', name: 'Schieber', cs: drawer, place: { at: [pull, 0, t], tone: 1, group: 'lid' } },
      { id: '', name: 'Griff unten', cs: gripShape, place: { at: [pull, 0, 0], out: [0, 0, -1], tone: 2, group: 'lid' } },
      { id: '', name: 'Griff Mitte', cs: gripShape, place: { at: [pull, 0, 2 * t], tone: 3, group: 'lid' } },
      { id: 'griff', name: 'Griff oben', cs: gripShape, place: { at: [pull, 0, 3 * t], out: [0, 0, 1], tone: 2, group: 'lid' } },
    ],
    outer: [Ls + grip, Ws, 4 * t],
    inner: [Lc, Wd, t],
  };
}

// ---------- cases: drawers, roll-top ----------

interface Built {
  flats: Flat[];
  outer: [number, number, number];
  inner: [number, number, number];
  warnings: string[];
}
const move = (f: Flat, by: [number, number, number]): Flat => ({ ...f, place: { ...f.place!, at: [f.place!.at[0] + by[0], f.place!.at[1] + by[1], f.place!.at[2] + by[2]] } });

/**
 * A case X × Y × Z (outside) open at the front: a rect box Z high, Y deep, turned up – its bottom
 * is the back wall, its front and back the bottom and top. `side`: changes to the side walls in
 * their frame (x: height, y: depth from the back).
 */
function caseBox(CS: CSx, s: Scope, X: number, Y: number, Z: number, t: number, side?: (c: CrossSection) => CrossSection): { flats: Flat[]; minSeg: number } {
  const b = rectBox(CS, s, X, Z, Y, t, ['hinten', 'boden', 'oben', 'links', 'rechts'], ['Rückwand', 'Boden', 'Deckplatte', 'Seite links', 'Seite rechts'], side ? { side } : {});
  const post = { rx: 90, at: [0, Y, 0] as [number, number, number] };
  // turned up, the faces would stand on their side: the views put the designs upright again
  const view: Record<string, number> = { oben: 180, links: -90, rechts: 90 };
  return { flats: b.flats.map((f) => ({ ...f, id: f.id === 'boden' ? '' : f.id, view: view[f.id] ?? 0, place: { ...f.place!, post } })), minSeg: b.minSeg };
}

/**
 * Drawers one above the other in a case X × Y × Z: shelves between them with tabs through slots
 * in the side walls; every drawer a small open box with a front plate filling the opening, a
 * finger notch at the top of both. `pull`: mm the top drawer is pulled out in the preview.
 */
function drawerBox(CS: CSx, s: Scope, X: number, Y: number, Z: number, t: number, n: number, pull: number): Built | string {
  const P = BOX.drawer;
  const warnings: string[] = [];
  const hc = (Z - 2 * t - (n - 1) * t) / n;
  if (hc < 3 * t + 6 || X < 10 * t || Y < 10 * t) return `Zu klein für ${n} ${n === 1 ? 'Schublade' : 'Schubladen'} aus ${fmt(t)} mm Material.`;
  const shelfAt = (i: number) => t + (i + 1) * hc + i * t;
  // tabs of the shelves, along the depth (world y)
  const tl = Math.max(8, 0.2 * (Y - t));
  const tabs = [0.28, 0.72].map((f) => [f * (Y - t) - tl / 2, f * (Y - t) + tl / 2] as [number, number]);
  const box = caseBox(CS, s, X, Y, Z, t, (c) => {
    for (let i = 0; i < n - 1; i++) for (const [a, b] of tabs) c = s.t(c.subtract(rect(CS, s, shelfAt(i), Y - b, shelfAt(i) + t, Y - a)));
    return c;
  });
  const flats = [...box.flats];
  if (box.minSeg < 1.5 * t) warnings.push('Die Zinken werden sehr schmal – die Box etwas größer machen.');
  const shelf = s.t(CS.union([rect(CS, s, t, 0, X - t, Y - t), ...tabs.flatMap(([a, b]) => [rect(CS, s, 0, a, t, b), rect(CS, s, X - t, a, X, b)])]));
  for (let i = 0; i < n - 1; i++) flats.push({ id: '', name: `Zwischenboden ${i + 1}`, cs: shelf, place: { at: [0, 0, shelfAt(i)], tone: 3 } });
  const Xd = X - 2 * t - 2 * P.side, Yd = Y - 2 * t - P.back, Zd = hc - P.top;
  const notch = Math.min(10, Zd / 3, Xd / 4);
  const circ = (r: number, x: number, y: number) => s.t(s.t(CS.circle(r, 48)).translate([x, y]));
  for (let i = 0; i < n; i++) {
    const k = n - i; // numbered from the top
    const z0 = t + i * (hc + t);
    const out = i === n - 1 ? pull : 0;
    const d = rectBox(CS, s, Xd, Yd, Zd, t, ['', '', '', '', ''], ['Boden', 'vorne', 'hinten', 'links', 'rechts'].map((x) => `Schublade ${k} ${x}`) as Five, {
      frontCut: (c) => s.t(c.subtract(circ(notch, Xd / 2, Zd))),
    });
    if (d.minSeg < 1.5 * t) warnings.push('Die Zinken der Schubladen werden sehr schmal.');
    for (const f of d.flats) flats.push(move({ ...f, place: { ...f.place!, group: 'lid' } }, [t + P.side, t - out, z0]));
    const hp = hc - 2 * P.front;
    const plate = s.t(rect(CS, s, t + P.front, z0, X - t - P.front, z0 + hp).subtract(circ(notch, X / 2, z0 + hp)));
    flats.push({ id: `lade-${k}`, name: `Schublade ${k}`, cs: plate, place: { rot: [90, 0, 0], at: [0, t - out, 0], out: [0, -1, 0], tone: 1, group: 'lid' } });
  }
  return { flats, outer: [X, Y, Z], inner: [Xd - 2 * t, Yd - 2 * t, Zd - t], warnings };
}

/**
 * Roll-top case X × Y × Z: the front is a band with flex cuts (a living hinge across its length)
 * running in a track in a lining of each side wall – up behind the front, round a bend, back under
 * the top. Pushed up it rolls in under the top. A strip at the top of the front hides the bend; a
 * grip hole in the stiff lower end. `open`: share of the way the preview shows it opened.
 */
function rollBox(CS: CSx, s: Scope, X: number, Y: number, Z: number, t: number, open: number): Built | string {
  const { play, lip, foot, stiff } = BOX.roll;
  const warnings: string[] = [];
  const w = t + play; // the track
  const R = Math.max(15, 2 * minBend(t));
  const yc = Math.max(lip, t) + w / 2, zs = t + foot + w / 2, zt = Z - t - lip - w / 2;
  const yEnd = Y - t - lip - w / 2;
  const Lv = zt - R - zs, arc = (Math.PI * R) / 2, H = yEnd - (yc + R);
  if (Lv < stiff + 15 || H < 10 || X < 10 * t) return `Zu klein für einen Rollladen aus ${fmt(t)} mm Material – mindestens etwa ${fmt(Math.ceil(2 * t + R + stiff + 25))} mm hoch und tief.`;
  // the track: middle line (for the band) and the slot (in the side frame: x = world y, y = world z)
  const pts: Pt[] = [[yc, zs], [yc, zt - R]];
  for (let i = 1; i <= 32; i++) {
    const a = Math.PI - (i / 32) * (Math.PI / 2);
    pts.push([yc + R + R * Math.cos(a), zt - R + R * Math.sin(a)]);
  }
  pts.push([yEnd, zt]);
  const track = new Path(pts);
  const circ = (r: number, x: number, y: number) => s.t(s.t(CS.circle(r, 96)).translate([x, y]));
  const bendRing = s.t(s.t(circ(R + w / 2, yc + R, zt - R).subtract(circ(R - w / 2, yc + R, zt - R))).intersect(rect(CS, s, yc - w, zt - R, yc + R, zt + w)));
  const slot = s.t(CS.union([rect(CS, s, yc - w / 2, zs, yc + w / 2, zt - R), bendRing, rect(CS, s, yc + R, zt - w / 2, yEnd, zt + w / 2), circ(w / 2, yc, zs), circ(w / 2, yEnd, zt)]));
  const lining = s.t(rect(CS, s, 0, t, Y - t, Z - t).subtract(slot));
  const box = caseBox(CS, s, X, Y, Z, t);
  const flats = [...box.flats];
  if (box.minSeg < 1.5 * t) warnings.push('Die Zinken werden sehr schmal – die Box etwas größer machen.');
  const side = (x: number, o: number): Place => ({ rot: [90, 0, 90], at: [x, 0, 0], out: [o, 0, 0], tone: 2 });
  flats.push({ id: '', name: 'Laufschiene links', cs: lining, place: side(t, -0.6) });
  flats.push({ id: '', name: 'Laufschiene rechts', cs: lining, place: side(X - 2 * t, 0.6) });
  // the strip in front of the bend, between the linings
  const z0 = zt - R - 2;
  flats.push({ id: 'vorne', name: 'Blende', cs: rect(CS, s, 2 * t, z0, X - 2 * t, Z - t), place: { rot: [90, 0, 0], at: [0, t, 0], out: [0, -1, 0], tone: 1 } });
  // the band: closed it covers the front up to the bend; it opens as far as the track behind allows
  const Lb = Lv + arc, Wb = X - 2 * t - 2 * (play / 2);
  const travel = Math.min(H - 1, Lv - stiff);
  if (travel < 0.8 * (Lv - stiff)) warnings.push(`Der Rollladen öffnet nur ${Math.round((100 * travel) / Lv)} % – die Box tiefer machen.`);
  const grip = rrect(CS, s, 4, Wb / 2 - Math.min(25, Wb / 4), 4 + 8, Wb / 2 + Math.min(25, Wb / 4), 4);
  const band = s.t(rect(CS, s, 0, 0, Lb, Wb).subtract(grip));
  const lines = hingeRows(0, Wb, stiff, Lb, t).map((l) => l.map(([a, b]) => [b, a] as Pt));
  flats.push({ id: '', name: 'Rollladen', cs: band, lines, place: { at: [0, 0, 0], roll: { path: track, s0: 0.3 + open * travel, x0: t + play / 2 }, tone: 3, group: 'lid' } });
  if (t > BOX.flexMaxT) warnings.push(`Der Rollladen biegt sich nur in Sperrholz oder MDF bis ${fmt(BOX.flexMaxT)} mm.`);
  return { flats, outer: [X, Y, Z], inner: [X - 4 * t, Y - t - (yc + w / 2), zt - w / 2 - t], warnings };
}

/** a roll-top band laid along its track (open path in the side frame), the cs bottom outwards */
function rolled(s: Scope, flatBand: Manifold, path: Path, s0: number, x0: number, t: number): Manifold {
  const fine = s.t(flatBand.refineToLength(1.5));
  return s.t(fine.warp((v) => {
    const { p, d } = path.at(s0 + v[0]);
    const off = t / 2 - v[2];
    const x = x0 + v[1];
    v[0] = x;
    v[1] = p[0] - d[1] * off;
    v[2] = p[1] + d[0] * off;
  }));
}

// ---------- fit test ----------

/** seven-segment digit as bars (engraving labels without fonts), h high, at (x, y) = lower left */
function digit(CS: CSx, s: Scope, n: number, x: number, y: number, h: number): CrossSection {
  const w = h * 0.55, b = h * 0.14;
  const SEG: Record<string, [number, number, number, number]> = {
    a: [0, h - b, w, h], b: [w - b, h / 2, w, h], c: [w - b, 0, w, h / 2], d: [0, 0, w, b],
    e: [0, 0, b, h / 2], f: [0, h / 2, b, h], g: [0, h / 2 - b / 2, w, h / 2 + b / 2],
  };
  const ON = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'][n];
  return s.t(CS.union([...ON].map((k) => {
    const [a, bb, c, d] = SEG[k];
    return rect(CS, s, x + a, y + bb, x + c, y + d);
  })));
}

/**
 * Two equal combs: notches of the material thickness, each cut tighter by one of the fit steps
 * (labelled 1 … 5). Pushed crosswise into each other, the notch that holds snugly gives the fit.
 */
export function fitTest(wasm: ManifoldToplevel, t: number): BoxPiece[] {
  const s = new Scope();
  try {
    const CS = wasm.CrossSection;
    const pitch = Math.max(14, 3 * t + 6), n = BOX.fits.length;
    const W = n * pitch + 6, H = 34, depth = H / 2;
    let comb = rect(CS, s, 0, 0, W, H);
    let marks: CrossSection = s.t(CS.compose([]));
    BOX.fits.forEach((f, i) => {
      const c = 3 + (i + 0.5) * pitch, nw = t - f;
      comb = s.t(comb.subtract(rect(CS, s, c - nw / 2, H - depth, c + nw / 2, H + 1)));
      marks = s.t(marks.add(digit(CS, s, i + 1, c - 1.4, 3, 5)));
    });
    const piece = (name: string): BoxPiece => ({ id: '', name, cut: comb.toPolygons(), lines: [], engrave: marks.toPolygons(), w: W, h: H });
    return [piece('Passungstest A'), piece('Passungstest B')];
  } finally {
    s.free();
  }
}

// ---------- layout on the sheet ----------

function rotatePiece(p: BoxPiece): BoxPiece {
  // 90° counter-clockwise: (x, y) -> (h - y, x)
  const r = ([x, y]: Pt | readonly number[]): Pt => [p.h - y, x];
  return {
    ...p,
    cut: p.cut.map((poly) => poly.map(r)),
    lines: p.lines.map((l) => l.map(r)),
    engrave: p.engrave.map((poly) => poly.map(r)),
    w: p.h,
    h: p.w,
  };
}
const movePiece = (p: BoxPiece, dx: number, dy: number) => {
  const m = ([x, y]: Pt | readonly number[]): Pt => [x + dx, y + dy];
  return { ...p, cut: p.cut.map((poly) => poly.map(m)), lines: p.lines.map((l) => l.map(m)), engrave: p.engrave.map((poly) => poly.map(m)), x: dx, y: dy };
};

/**
 * Shelves from the top left, tallest first; landscape where it fits; every piece goes into the
 * first shelf (of any sheet) with room left, else a new shelf, else a new sheet.
 */
export function layout(pieces: BoxPiece[], sheetW: number, sheetH: number): { sheets: Sheet[]; tooBig: string[] } {
  const free = (w: number, h: number) => w <= sheetW - 2 * BOX.edge && h <= sheetH - 2 * BOX.edge;
  const tooBig: string[] = [];
  const ready: BoxPiece[] = [];
  for (const p of pieces) {
    const land = p.w >= p.h ? p : rotatePiece(p);
    if (free(land.w, land.h)) ready.push(land);
    else if (free(land.h, land.w)) ready.push(rotatePiece(land));
    else tooBig.push(p.name);
  }
  ready.sort((a, b) => b.h - a.h || b.w - a.w);
  const sheets: Sheet[] = [];
  /** y: down from the top edge of the sheet; x: where the next piece goes */
  const shelves: { sheet: Sheet; y: number; h: number; x: number }[] = [];
  const bottom = (sh: Sheet) => Math.max(BOX.edge - BOX.spacing, ...shelves.filter((x) => x.sheet === sh).map((x) => x.y + x.h)) + BOX.spacing;
  for (const p of ready) {
    let shelf = shelves.find((x) => p.h <= x.h && x.x + p.w <= sheetW - BOX.edge);
    if (!shelf) {
      let sheet = sheets[sheets.length - 1];
      if (!sheet || bottom(sheet) + p.h > sheetH - BOX.edge) {
        sheet = { w: sheetW, h: sheetH, pieces: [] };
        sheets.push(sheet);
      }
      shelf = { sheet, y: bottom(sheet), h: p.h, x: BOX.edge };
      shelves.push(shelf);
    }
    // the piece's lower left is at sheetH - y - h
    shelf.sheet.pieces.push(movePiece(p, shelf.x, sheetH - shelf.y - p.h));
    shelf.x += p.w + BOX.spacing;
  }
  return { sheets, tooBig };
}

// ---------- the box ----------

export interface BoxJob {
  spec: BoxSpec;
  sheet: [number, number];
  /** the design of a piece (engraving, cut-outs), asked for every piece that has an id */
  art?: (face: BoxFace) => BoxArt | null;
  /** preview: pieces pulled apart */
  explode?: boolean;
  /** tests: volumes of the assembled solids (sum and union – equal when nothing overlaps) */
  check?: boolean;
  /** hinged lid: opening angle in the preview (degrees; default 70, closed in a check) */
  open?: number;
}

export function buildBox(wasm: ManifoldToplevel, job: BoxJob): BoxResult {
  const s = new Scope();
  try {
    return buildIn(wasm, s, job);
  } finally {
    s.free();
  }
}

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

function buildIn(wasm: ManifoldToplevel, s: Scope, job: BoxJob): BoxResult {
  const CS = wasm.CrossSection, M = wasm.Manifold;
  const sp = job.spec;
  const t = sp.t;
  const warnings: string[] = [];
  const errors: string[] = [];
  const flat: Flat[] = [];
  let outer: [number, number, number], inner: [number, number, number];
  const fail = (msg: string, o: [number, number, number], i: [number, number, number]): BoxResult =>
    ({ pieces: [], sheets: [], faces: [], parts: [], outer: o, inner: i, warnings, errors: [msg] });
  const lidPlay = BOX.lidPlay;

  if (sp.kind === 'envelope' || sp.kind === 'cardholder') {
    const env = sp.kind === 'envelope';
    if (Math.min(sp.w, sp.d) < 20) return fail('Der Inhalt muss mindestens 20 × 20 mm groß sein.', [sp.w, sp.d, 0], [sp.w, sp.d, 0]);
    if (env && t > BOX.flexMaxT) warnings.push(`Das Scharnier biegt sich nur in Sperrholz oder MDF bis ${fmt(BOX.flexMaxT)} mm.`);
    const L = env ? envelope(CS, s, sp.w, sp.d, t, sp.magnets, job.open ?? (job.check ? 0 : 35)) : cardHolder(CS, s, sp.w, sp.d, t, job.check ? 0 : 0.6 * sp.w);
    flat.push(...L.flats);
    outer = L.outer;
    inner = L.inner;
  } else if (sp.kind === 'drawers' || sp.kind === 'roll') {
    const B = sp.kind === 'drawers'
      ? drawerBox(CS, s, sp.w, sp.d, sp.h, t, Math.max(1, Math.min(BOX.drawer.max, Math.round(sp.drawers))), job.check ? 0 : 0.5 * sp.d)
      : rollBox(CS, s, sp.w, sp.d, sp.h, t, job.check ? 0 : (job.open ?? 0.6));
    if (typeof B === 'string') return fail(B, [sp.w, sp.d, sp.h], [sp.w, sp.d, sp.h]);
    flat.push(...B.flats);
    warnings.push(...B.warnings);
    outer = B.outer;
    inner = B.inner;
  } else if (sp.shape === 'rect') {
    const hinged = sp.lid === 'hinge', sliding = sp.lid === 'slide';
    const [sidePlay] = BOX.slidePlay;
    const rail = slideRail(t);
    const [dx, dy, dz] = boxWalls(sp);
    const above = dz - t;
    const X = sp.outside ? sp.w : sp.w + dx;
    const Y = sp.outside ? sp.d : sp.d + dy;
    const Z = sp.outside ? sp.h : sp.h + dz;
    inner = [X - dx, Y - dy, Z - dz];
    if (Math.min(...inner) < 3 * t) return fail(`Zu klein für ${fmt(t)} mm Material – innen mindestens ${fmt(3 * t)} mm in jede Richtung.`, [X, Y, Z], inner);
    const hg = hingeGeometry(t, Y, Z);
    const hold = Math.min(9, (Z - 2 * t) / 2, X / 6);
    const circ = (r: number, x: number, y: number) => s.t(s.t(CS.circle(r, 64)).translate([x, y]));
    const box = rectBox(CS, s, X, Y, Z, t, ['boden', 'vorne', 'hinten', 'links', 'rechts'], ['Boden', 'Wand vorne', 'Wand hinten', 'Seite links', 'Seite rechts'], hinged ? {
      front: Z - t,
      back: hg.back,
      side: (c) => s.t(s.t(c.add(circ(hg.ear, hg.y, hg.z))).subtract(circ(hg.r, hg.y, hg.z))),
      frontCut: (c) => s.t(c.subtract(circ(hold, X / 2, Z - t))),
    } : sliding ? { front: Z - above } : {});
    flat.push(...box.flats);
    if (box.minSeg < 1.5 * t) warnings.push('Die Zinken werden sehr schmal – die Schachtel etwas größer machen.');
    const [cx, cy] = sp.cells;
    if ((cx > 1 || cy > 1) && sliding) warnings.push('Fächer gibt es nicht zusammen mit dem Schiebedeckel.');
    else if (cx > 1 || cy > 1) {
      const cell = Math.min(inner[0] / cx, inner[1] / cy);
      if (cell < 3 * t) warnings.push(`Die Fächer werden sehr klein (${fmt(cell)} mm).`);
      flat.push(...dividers(CS, s, inner[0], inner[1], inner[2] - BOX.dividerDrop, t, [cx, cy]));
    }
    outer = [X, Y, Z];
    if (hinged) {
      // the lid: between the side walls (play on each side), the pins reach through the walls
      const play = 0.3;
      const Wl = X - 2 * play;
      const lidCs = s.t(CS.union([
        rect(CS, s, t, 0, Wl - t, Y),
        rect(CS, s, 0, hg.y - t / 2, t, hg.y + t / 2),
        rect(CS, s, Wl - t, hg.y - t / 2, Wl, hg.y + t / 2),
      ]));
      // the preview shows it open
      const turn = { y: hg.y, z: hg.z, deg: -(job.open ?? (job.check ? 0 : 70)) };
      flat.push({ id: 'deckel', name: 'Deckel', cs: lidCs, place: { at: [play, 0, Z - t], out: [0, 0, 1], turn, tone: 3, group: 'lid' } });
    } else if (sliding) {
      // lining (from the bottom up to the lid) and strip (above it) inside each side wall, in the
      // frame of the side walls (y, z); the lid slides in over the front wall up to the back wall
      const zl = Z - above;
      const lining = rect(CS, s, t, t, Y - t, zl), strip = rect(CS, s, t, Z - rail, Y - t, Z);
      const side = (x: number, o: number): Place => ({ rot: [90, 0, 90], at: [x, 0, 0], out: [o, 0, 0], tone: 2 });
      flat.push({ id: '', name: 'Führung links', cs: lining, place: side(t, -0.6) });
      flat.push({ id: '', name: 'Führung rechts', cs: lining, place: side(X - 2 * t, 0.6) });
      flat.push({ id: '', name: 'Leiste links', cs: strip, place: { ...side(t, -0.6), tone: 3 } });
      flat.push({ id: '', name: 'Leiste rechts', cs: strip, place: { ...side(X - 2 * t, 0.6), tone: 3 } });
      const notch = circ(Math.min(8, X / 8), X / 2, 0);
      const lidCs = s.t(rect(CS, s, t + sidePlay, 0, X - t - sidePlay, Y - t - sidePlay).subtract(notch));
      // the preview shows it pulled out a little
      flat.push({ id: 'deckel', name: 'Deckel', cs: lidCs, place: { at: [0, job.check ? 0 : -0.35 * Y, zl], out: [0, 0, 1], tone: 3, group: 'lid' } });
    } else if (sp.lid === 'cap') {
      const XL = X + 2 * (lidPlay + t), YL = Y + 2 * (lidPlay + t), ZL = sp.lidH + t;
      const lid = rectBox(CS, s, XL, YL, ZL, t, ['deckel', 'deckel-vorne', 'deckel-hinten', 'deckel-links', 'deckel-rechts'], ['Deckel', 'Deckelrand vorne', 'Deckelrand hinten', 'Deckelrand links', 'Deckelrand rechts']);
      // the lid stands beside the box, as it is worn (plate on top)
      const move: [number, number, number] = [X + 20, YL - (lidPlay + t), ZL];
      // the plate is turned over about x with the lid: mirrored about y, its design stands upright
      for (const f of lid.flats) flat.push({ ...f, flip: f.id === 'deckel' ? 'y' : f.flip, place: { ...f.place!, lid: move, group: 'lid' } });
      outer = [XL, YL, Z + t];
    }
  } else {
    if (sp.lid === 'hinge' || sp.lid === 'slide') warnings.push(`${sp.lid === 'hinge' ? 'Ein Scharnier' : 'Einen Schiebedeckel'} gibt es nur bei eckigen Schachteln.`);
    if (t > BOX.flexMaxT) warnings.push(`Die gebogene Wand geht nur mit Sperrholz oder MDF bis ${fmt(BOX.flexMaxT)} mm.`);
    const r = minBend(t);
    const base = (w: number, d: number, rr: number) => (sp.shape === 'heart' ? heartShape(CS, s, w, d, rr) : s.t(s.t(CS.circle(0.5, 180)).scale([w, d])));
    const I = sp.outside ? s.t(base(sp.w, sp.d, r + t).offset(-t, 'Round', 2, 96)) : base(sp.w, sp.d, r);
    const hw = sp.outside ? sp.h - t : sp.h;
    if (hw < 3 * t || Math.min(sp.w, sp.d) < 6 * t + 2 * r) return fail(`Zu klein für ${fmt(t)} mm Material.`, [sp.w, sp.d, sp.h], [sp.w, sp.d, sp.h]);
    const sh = flexShell(CS, s, I, hw, t);
    if (sh.minRadius < r * 0.9) warnings.push(`Die Wand wird an einer Stelle enger als ${fmt(r)} mm gebogen und kann brechen – die Form breiter oder weniger schmal machen.`);
    const ib = I.bounds();
    inner = [ib.max[0] - ib.min[0], ib.max[1] - ib.min[1], hw];
    const ob = sh.outer.bounds();
    outer = [ob.max[0] - ob.min[0], ob.max[1] - ob.min[1], sh.bandH];
    flat.push({ id: 'boden', name: 'Boden', cs: sh.plate, flip: true, place: { at: [0, 0, 0], out: [0, 0, -1], tone: 3 } });
    flat.push({ id: 'wand', name: 'Wand', cs: sh.band, lines: sh.lines, place: { at: [0, 0, 0], bend: { path: sh.mid, hanging: false }, tone: 1 } });
    if (sp.lid === 'cap') {
      const IL = s.t(sh.outer.offset(lidPlay, 'Round', 2, 96));
      const lid = flexShell(CS, s, IL, sp.lidH, t);
      const lb = lid.plate.bounds();
      const dx = ob.max[0] - ob.min[0] + 20 + t;
      // worn: the rim hangs down from the plate (its outer face is underneath as it is built)
      flat.push({ id: 'deckel', name: 'Deckel', cs: lid.plate, place: { at: [dx, 0, sp.lidH], out: [0, 0, 1], tone: 3, group: 'lid' } });
      flat.push({ id: 'deckelrand', name: 'Deckelrand', cs: lid.band, lines: lid.lines, flip: true, place: { at: [dx, 0, 0], bend: { path: lid.mid, hanging: true }, tone: 1, group: 'lid' } });
      outer = [lb.max[0] - lb.min[0], lb.max[1] - lb.min[1], sh.bandH + t];
    }
  }

  // every piece in its cut frame (outer face up), with its design
  const faces: BoxFace[] = [];
  const cutLines = new Map<Flat, Pt[][]>();
  for (const f of flat) {
    const b = f.cs.bounds();
    const mx = b.min[0] + b.max[0], my = b.min[1] + b.max[1];
    const fy = f.flip === 'y', fx = !!f.flip && !fy;
    let c = f.flip ? s.t(s.t(f.cs.scale(fy ? [1, -1] : [-1, 1])).translate(fy ? [0, my] : [mx, 0])) : f.cs;
    cutLines.set(f, (f.lines ?? []).map((l) => l.map(([x, y]) => [fx ? mx - x : x, fy ? my - y : y] as Pt)));
    if (f.id) {
      const cx = mx / 2, cy = my / 2, view = f.view ?? 0;
      const toFace = (x: CrossSection) => s.t(s.t(x.translate([-cx, -cy])).rotate(view)).toPolygons();
      const own = f.inner && (f.flip ? s.t(s.t(f.inner.scale(fy ? [1, -1] : [-1, 1])).translate(fy ? [0, my] : [mx, 0])) : f.inner);
      const face: BoxFace = { id: f.id, name: f.name, outline: toFace(c), inner: toFace(own ? s.t(own.intersect(c)) : s.t(c.offset(-BOX.cutMargin * t, 'Miter', 2))) };
      faces.push(face);
      const art = job.art?.(face);
      if (art) {
        const back = (ps: SimplePolygon[]) => (ps.length ? s.t(s.t(s.t(new CS(ps, 'EvenOdd')).rotate(-view)).translate([cx, cy])) : null);
        const holes = back(art.cut);
        if (holes) c = s.t(c.subtract(holes));
        f.engrave = back(art.engrave) ?? undefined;
        warnings.push(...art.warnings.map((w) => `${f.name}: ${w}`));
      }
    }
    f.cut = c;
  }

  // flat pieces: burn correction, then on the sheets
  const pieces: BoxPiece[] = flat.map((f) => {
    const b = f.cs.bounds();
    const grown = sp.fit ? s.t(f.cut!.offset(sp.fit / 2, 'Miter', 2)) : f.cut!;
    const dx = -b.min[0] + sp.fit / 2, dy = -b.min[1] + sp.fit / 2;
    const mv = (poly: readonly (readonly number[])[]) => poly.map(([x, y]) => [x + dx, y + dy] as Pt);
    return {
      id: f.id,
      name: f.name,
      cut: s.t(grown.translate([dx, dy])).toPolygons(),
      lines: cutLines.get(f)!.map(mv),
      engrave: (f.engrave?.toPolygons() ?? []).map(mv),
      w: b.max[0] - b.min[0] + sp.fit,
      h: b.max[1] - b.min[1] + sp.fit,
    };
  });
  const { sheets, tooBig } = layout(pieces, job.sheet[0], job.sheet[1]);
  if (tooBig.length) errors.push(`Passt nicht auf die Platte (${job.sheet[0]} × ${job.sheet[1]} mm): ${tooBig.join(', ')}. Die Platte größer einstellen oder die Schachtel kleiner machen.`);
  else if (sheets.length > 1) warnings.push(`Braucht ${sheets.length} Platten.`);

  // preview: each piece and its engraving from the cut frame to where it is in the box
  const e = job.explode ? Math.max(12, 0.15 * Math.max(...outer)) : 0;
  const byTone = new Map<string, Manifold[]>();
  const byGroup = new Map<string, Manifold[]>();
  const add = (map: Map<string, Manifold[]>, k: string, m: Manifold) => (map.get(k) ?? map.set(k, []).get(k)!).push(m);
  for (const f of flat) {
    const pl = f.place;
    if (!pl) continue;
    const b = f.cs.bounds();
    const place = (m: Manifold, turn = pl.turn) => {
      if (f.flip === 'y') m = s.t(s.t(m.rotate([180, 0, 0])).translate([0, b.min[1] + b.max[1], t]));
      else if (f.flip) m = s.t(s.t(m.rotate([0, 180, 0])).translate([b.min[0] + b.max[0], 0, t]));
      if (pl.bend) m = bent(s, m, pl.bend.path, t, pl.bend.hanging, b.max[1]);
      if (pl.roll) m = rolled(s, m, pl.roll.path, pl.roll.s0, pl.roll.x0, t);
      if (pl.rot) {
        m = s.t(m.rotate([pl.rot[0], 0, 0]));
        if (pl.rot[2]) m = s.t(m.rotate([0, 0, pl.rot[2]]));
      }
      m = s.t(m.translate(pl.at));
      let o = pl.out ?? [0, 0, 0];
      if (pl.lid) {
        // rect lid: turned over (plate on top) and moved beside the box
        m = s.t(s.t(m.rotate([180, 0, 0])).translate(pl.lid));
        o = [o[0], -o[1], -o[2]];
      }
      if (turn?.deg) m = s.t(s.t(s.t(m.translate([0, -turn.y, -turn.z])).rotate([turn.deg, 0, 0])).translate([0, turn.y, turn.z]));
      m = s.t(m.translate([o[0] * e, o[1] * e, o[2] * e]));
      return pl.post ? s.t(s.t(m.rotate([pl.post.rx, 0, 0])).translate(pl.post.at)) : m;
    };
    const lines = cutLines.get(f)!;
    const flatCs = lines.length && !job.check ? slit(CS, s, f.cut!, lines) : f.cut!;
    // a lid on a living hinge: the part below `split` turns, the rest stays (not for flipped pieces)
    const halves: [(c: CrossSection) => CrossSection, Place['turn']][] = pl.split === undefined
      ? [[(c) => c, pl.turn]]
      : [[(c) => s.t(c.intersect(rect(CS, s, b.min[0] - 1, pl.split!, b.max[0] + 1, b.max[1] + 1))), undefined], [(c) => s.t(c.intersect(rect(CS, s, b.min[0] - 1, b.min[1] - 1, b.max[0] + 1, pl.split!))), pl.turn]];
    for (const [part, turn] of halves) {
      const body = place(s.t(part(flatCs).extrude(t)), turn);
      add(byTone, `holz${pl.tone ?? 1}`, body);
      add(byGroup, pl.group ?? 'box', body);
      if (f.engrave && !job.check) add(byTone, 'gravur', place(s.t(s.t(part(f.engrave).extrude(0.3)).translate([0, 0, t - 0.15])), turn));
    }
  }
  const all = [...byGroup.values()].flat();
  let check: BoxResult['check'];
  if (job.check) {
    const vol = (ms: Manifold[] = []) => (ms.length ? s.t(M.union(ms)).volume() : 0);
    check = { sum: all.reduce((a, m) => a + m.volume(), 0), union: vol(all), box: vol(byGroup.get('box')), lid: vol(byGroup.get('lid')) };
  }
  const parts: { name: string; mesh: MeshData }[] = [];
  if (all.length) {
    // centre the whole thing on the grid
    const bb = s.t(M.compose(all)).boundingBox();
    const sh: [number, number, number] = [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]];
    for (const [k, ms] of byTone) parts.push({ name: k, mesh: meshOf(s.t(s.t(M.compose(ms)).translate(sh))) });
  }
  return { pieces, sheets, faces, parts, outer, inner, warnings, errors, check };
}

const meshOf = (m: Manifold): MeshData => {
  const mesh = m.getMesh();
  const positions = new Float32Array(mesh.numVert * 3);
  for (let i = 0; i < mesh.numVert; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * mesh.numProp + c];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
};

// ---------- SVG ----------

/** what the laser does: length of all cuts (mm, closed and open) and the share of the sheets the pieces cover */
export function sheetStats(sheets: Sheet[]): { cut: number; used: number } {
  let cut = 0, area = 0, total = 0;
  const len = (p: readonly (readonly number[])[], closed: boolean) => {
    let l = 0;
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
      const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
      l += Math.hypot(x2 - x1, y2 - y1);
    }
    return l;
  };
  for (const sh of sheets) {
    total += sh.w * sh.h;
    for (const p of sh.pieces) {
      for (const poly of p.cut) cut += len(poly, true);
      for (const l of p.lines) cut += len(l, false);
      // outlines run one way, holes the other: the signed sum is the piece's area
      area += Math.abs(p.cut.reduce((a, q) => a + q.reduce((b, [x, y], i) => b + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * y, 0) / 2, 0));
    }
  }
  return { cut, used: total ? area / total : 0 };
}

/** a flat part (cut outlines with holes, engraving; y up, any frame) as a piece from (0, 0) */
export function flatPiece(cut: SimplePolygon[], engrave: SimplePolygon[], name: string): BoxPiece {
  const pts = cut.flat();
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
  const w = Math.max(...pts.map((p) => p[0])) - x0, h = Math.max(...pts.map((p) => p[1])) - y0;
  const mv = (ps: SimplePolygon[]) => ps.map((poly) => poly.map(([x, y]) => [x - x0, y - y0] as Pt));
  return { id: '', name, cut: mv(cut), lines: [], engrave: mv(engrave), w, h };
}
/** one flat part as a sheet just its size, `margin` around it */
export function partSheet(cut: SimplePolygon[], engrave: SimplePolygon[], name: string, margin = 2): Sheet {
  const p = flatPiece(cut, engrave, name);
  return { w: p.w + 2 * margin, h: p.h + 2 * margin, pieces: [movePiece(p, margin, margin)] };
}

const n2 = (x: number) => (Math.round(x * 1000) / 1000).toString();
/**
 * One sheet as SVG in mm: cut red hairlines (closed and open), engraving filled black. y up in
 * the model, down in SVG.
 */
export function toSvg(sheet: Sheet): string {
  const Y = (y: number) => n2(sheet.h - y);
  const path = (polys: (readonly (readonly number[])[])[], close: boolean) =>
    polys.map((p) => `M${p.map(([x, y]) => `${n2(x)} ${Y(y)}`).join('L')}${close ? 'Z' : ''}`).join('');
  const cut = sheet.pieces.map((p) => path(p.cut, true)).join('');
  const lines = sheet.pieces.map((p) => path(p.lines, false)).join('');
  const eng = sheet.pieces.map((p) => path(p.engrave, true)).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n2(sheet.w)}mm" height="${n2(sheet.h)}mm" viewBox="0 0 ${n2(sheet.w)} ${n2(sheet.h)}">
${eng ? `<g id="gravur"><path d="${eng}" fill="#000000" fill-rule="evenodd" stroke="none"/></g>\n` : ''}<g id="schnitt" fill="none" stroke="#ff0000" stroke-width="0.1"><path d="${cut}"/>${lines ? `<path d="${lines}"/>` : ''}</g>
</svg>
`;
}
