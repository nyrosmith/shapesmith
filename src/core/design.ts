// Free design of a flat part (key ring, lettering, sign, stencil, stand-up sign): objects on at
// most two levels – the plate and the raised level above it. Every object has
// one effect: plate (welded into the plate), raised (stands on it), engraved (sunk into the plate)
// or through (cut through everything). Equal effects merge by themselves – there are no boolean
// tools. Without a plate the raised level is the whole part.
//
// Frame: millimetres, y up, rotation in degrees counter-clockwise; every object is placed by its
// centre (x, y).

import { qrPolys } from './qr';

export type ShapeKind = 'rect' | 'ellipse' | 'polygon' | 'star' | 'symbol' | 'contour' | 'qr';
export type Side = 'left' | 'top' | 'right';
/** bottle cap, per object: flush with the lid, or standing out of a recessed moat around it */
export type CapStyle = 'flush' | 'raised';

/**
 * plate · raised · engraved (sunk into the plate) · through (cut through everything)
 */
export type Effect = 'add' | 'raised' | 'engrave' | 'cut';
/** images also: the outline is plate, the lines are raised (logo key ring) */
export type ImageEffect = Effect | 'logo';
export const EFFECT_LABEL: Record<ImageEffect, string> = { add: 'Platte', raised: 'Erhaben', engrave: 'Vertieft', cut: 'Durch', logo: 'Logo-Platte' };

interface ObjBase {
  id: string;
  x: number;
  y: number;
  rot: number;
  /** objects with the same group id are selected, moved and scaled together (one level, no nesting) */
  group?: string;
}

export interface TextObj extends ObjBase {
  type: 'text';
  text: string; // "\n" = new line
  font: string;
  spacing: number; // letter spacing, % of the font size
  align: 'left' | 'center' | 'right'; // lines within the field
  size: number; // mm, height of a capital letter
  /** fitted into the plate (as large as possible) until moved or scaled by hand */
  fit?: boolean;
  /** raised (default), engraved or cut through (stencil) */
  op?: Exclude<Effect, 'add'>;
  /** without a plate: how the letters hold together – by themselves (connected script) or on a line */
  join?: 'auto' | 'line';
  /** bottle cap: flush (default) or raised */
  capStyle?: CapStyle;
}

export interface ImageObj extends ObjBase {
  type: 'image';
  image: string; // id (ui/images)
  name: string;
  h: number; // mm, height of the outline
  fit?: boolean;
  /** logo (default: outline plate, lines raised), or the motif as a whole raised, engraved or cut */
  op?: ImageEffect;
  /** bottle cap: flush (default) or raised */
  capStyle?: CapStyle;
}

export interface ShapeObj extends ObjBase {
  type: 'shape';
  shape: ShapeKind;
  w: number;
  h: number;
  /** rect: corner radius (mm) */
  radius?: number;
  /** polygon: sides; star: points */
  sides?: number;
  /** star: inner radius / outer radius */
  ratio?: number;
  /** qr: the text (link, WLAN login …) encoded; the dark modules are the shape */
  qr?: string;
  /** symbol: image whose outline is the shape */
  image?: string;
  name?: string;
  op: Effect;
  /** cut: through everything (default) or only the raised level (the plate stays) */
  depth?: 'all' | 'top';
  /** follows the content (text, images): grows around it with `margin` until resized by hand; contour always */
  auto?: boolean;
  margin?: number;
  /** cut circles (holes): placed beside the content on this side until moved by hand */
  side?: Side;
  /** bottle cap: flush (default) or raised */
  capStyle?: CapStyle;
}

/** ring for a key chain at the edge of the plate, flat at plate height */
export interface RingObj extends ObjBase {
  type: 'ring';
  d: number; // mm, hole
  /** placed at the middle of this side until moved by hand */
  side?: Side;
}

export type DesignObj = TextObj | ImageObj | ShapeObj | RingObj;

export interface Design {
  /** what the part is called (Anhänger, Schriftzug, Schild, Schablone, Aufsteller): title and file name */
  title?: string;
  objects: DesignObj[]; // drawing order: later ones on top
  frame: boolean; // raised frame along the edge of the plate (and around holes)
  thickness: number; // mm in total
  /** mm, height of the raised level above the plate (and depth of engraving); default 1.5 */
  raise?: number;
  /** stand-up sign: the design is the front view, stood up at this angle (90 = upright) on a foot */
  stand?: { angle: number };
  /**
   * bottle cap (src/core/cap.ts): the design is the outside of the lid – a fixed circle of this
   * diameter (mm) the content must stay in. The content is a part of its own (another colour);
   * each object is flush with the lid or raised (`capStyle`, default flush).
   */
  cap?: { d: number };
  /**
   * laser: the design is the outer face of a flat piece (a box panel, core/box.ts) – a fixed
   * outline (centred on 0); objects are engraved, or cut out (only inside `inner`, away from the
   * joints). Nothing else of the part is built.
   */
  laser?: { outline: number[][][]; inner: number[][][] };
}

/** default height of the raised level */
export const RAISE = 1.5;
export const textOp = (o: TextObj) => o.op ?? 'raised';
export const imageOp = (o: ImageObj) => o.op ?? 'logo';
/** laser: cut out or engraved (everything that is not cut) */
export const laserOp = (o: DesignObj): 'engrave' | 'cut' => ((o.type === 'text' ? textOp(o) : o.type === 'image' ? imageOp(o) : o.type === 'shape' ? o.op : '') === 'cut' ? 'cut' : 'engrave');
export const capStyleOf = (d: Design, o: DesignObj): CapStyle => ('capStyle' in o && o.capStyle) || 'flush';

export const SHAPE_LABEL: Record<ShapeKind, string> = {
  rect: 'Rechteck',
  ellipse: 'Ellipse',
  polygon: 'Vieleck',
  star: 'Stern',
  symbol: 'Symbol',
  contour: 'Kontur',
  qr: 'QR-Code',
};

export const objLabel = (o: DesignObj): string =>
  o.type === 'text' ? `Text „${o.text.split('\n')[0].slice(0, 16)}${o.text.length > 16 || o.text.includes('\n') ? '…' : ''}“`
  : o.type === 'image' ? `Bild „${o.name}“`
  : o.type === 'ring' ? 'Öse'
  : o.op === 'cut' && o.shape === 'ellipse' && Math.abs(o.w - o.h) < 1e-6 ? 'Loch'
  : o.shape === 'ellipse' && Math.abs(o.w - o.h) < 1e-6 ? 'Kreis'
  : `${SHAPE_LABEL[o.shape]}${o.shape === 'symbol' && o.name ? ` „${o.name}“` : ''}`;

// ---------- primitive outlines (centred at 0, not rotated) ----------
type Pt = [number, number];

export function rectPoly(w: number, h: number, r = 0): Pt[] {
  r = Math.max(0, Math.min(r, w / 2 - 1e-6, h / 2 - 1e-6));
  if (r < 0.01)
    return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const pts: Pt[] = [];
  const n = Math.max(6, Math.ceil(r * 3));
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(w / 2 - r, -h / 2 + r, -Math.PI / 2);
  corner(w / 2 - r, h / 2 - r, 0);
  corner(-w / 2 + r, h / 2 - r, Math.PI / 2);
  corner(-w / 2 + r, -h / 2 + r, Math.PI);
  return pts;
}

export const ellipsePoly = (w: number, h: number, n = 128): Pt[] =>
  Array.from({ length: n }, (_, i) => [(w / 2) * Math.cos((i / n) * 2 * Math.PI), (h / 2) * Math.sin((i / n) * 2 * Math.PI)] as Pt);

/** points on alternating radii, first point up; stretched to fill w × h */
function radial(radii: number[], w: number, h: number): Pt[] {
  const n = radii.length;
  const raw = radii.map((r, i) => [r * Math.cos(Math.PI / 2 + (i / n) * 2 * Math.PI), r * Math.sin(Math.PI / 2 + (i / n) * 2 * Math.PI)] as Pt);
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return raw.map(([x, y]) => [((x - x0) / (x1 - x0) - 0.5) * w, ((y - y0) / (y1 - y0) - 0.5) * h] as Pt);
}

export const polygonPoly = (w: number, h: number, sides = 6): Pt[] => radial(Array(Math.max(3, Math.round(sides))).fill(1), w, h);

export const starPoly = (w: number, h: number, points = 5, ratio = 0.5): Pt[] =>
  radial(Array.from({ length: 2 * Math.max(3, Math.round(points)) }, (_, i) => (i % 2 ? Math.max(0.05, Math.min(0.95, ratio)) : 1)), w, h);

/** outline of a primitive shape; null for symbol and contour (they need geometry from the core) */
export function primitivePoly(o: ShapeObj): Pt[] | null {
  switch (o.shape) {
    case 'rect': return rectPoly(o.w, o.h, o.radius ?? 0);
    case 'ellipse': return ellipsePoly(o.w, o.h);
    case 'polygon': return polygonPoly(o.w, o.h, o.sides ?? 6);
    case 'star': return starPoly(o.w, o.h, o.sides ?? 5, o.ratio ?? 0.5);
    default: return null;
  }
}

/** outlines of a shape in its own frame (holes run the other way: fill rule NonZero); null for symbol and contour */
export function shapePolys(o: ShapeObj): Pt[][] | null {
  if (o.shape === 'qr') return qrPolys(o.qr ?? '', o.w, o.h);
  const p = primitivePoly(o);
  return p ? [p] : null;
}

/** local -> design frame */
export function placePt(o: { x: number; y: number; rot: number }, [x, y]: Pt, scale = 1): Pt {
  const a = (o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [o.x + (x * c - y * s) * scale, o.y + (x * s + y * c) * scale];
}

let seq = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

// ---------- transforming several objects at once (selection, group) ----------
/** a hole for a key ring: keeps its diameter when the selection is scaled */
export const isHoleObj = (o: DesignObj): boolean => o.type === 'shape' && o.op === 'cut' && o.shape === 'ellipse' && Math.abs(o.w - o.h) < 1e-6;
/** objects that follow the content (contour, plates that grow): never transformed by hand */
export const followsContent = (o: DesignObj): boolean => o.type === 'shape' && (o.shape === 'contour' || !!o.auto);
const near90 = (rot: number) => {
  const r = ((rot % 180) + 180) % 180;
  return r < 0.01 || Math.abs(r - 180) < 0.01 ? 0 : Math.abs(r - 90) < 0.01 ? 90 : null;
};
/**
 * Can these objects be stretched (scaled differently in x and y)? Only shapes standing straight
 * (0/90/180/270°) – text and images keep their proportions, a turned shape would shear. Holes and
 * rings only move, so they do not count.
 */
export function canStretch(objs: DesignObj[]): boolean {
  return objs.every((o) => followsContent(o) || o.type === 'ring' || isHoleObj(o) || (o.type === 'shape' && near90(o.rot) !== null));
}
/** the object no longer follows the core: placed or sized by hand */
export function releaseObj(o: DesignObj) {
  if (o.type === 'text' || o.type === 'image') o.fit = false;
  if ((o.type === 'ring' || o.type === 'shape') && o.side) o.side = undefined;
  if (o.type === 'shape' && o.auto) o.auto = false;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
/**
 * Scale objects (as they were: `orig`) about the anchor (ax, ay) by fx, fy into `objs`.
 * Positions scale; text and images by one factor (fx); shapes in their own axes; holes and rings
 * keep their size (the key ring stays the same); objects that follow the content are left alone.
 */
export function scaleObjects(objs: DesignObj[], orig: DesignObj[], ax: number, ay: number, fx: number, fy: number) {
  objs.forEach((o, i) => {
    const o0 = orig[i];
    if (followsContent(o0)) return;
    o.x = ax + (o0.x - ax) * fx;
    o.y = ay + (o0.y - ay) * fy;
    if (o.type === 'text' && o0.type === 'text') o.size = r2(o0.size * fx);
    else if (o.type === 'image' && o0.type === 'image') o.h = r2(o0.h * fx);
    else if (o.type === 'shape' && o0.type === 'shape' && !isHoleObj(o0)) {
      const q = near90(o0.rot);
      const [kw, kh] = q === 0 ? [fx, fy] : q === 90 ? [fy, fx] : [fx, fx];
      o.w = r2(o0.w * kw);
      if (o0.h > 0) o.h = r2(o0.h * kh);
    }
    releaseObj(o);
  });
}
/** turn objects (as they were: `orig`) by `deg` about (cx, cy); holes and rings only move */
export function rotateObjects(objs: DesignObj[], orig: DesignObj[], cx: number, cy: number, deg: number) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  objs.forEach((o, i) => {
    const o0 = orig[i];
    if (followsContent(o0)) return;
    const dx = o0.x - cx, dy = o0.y - cy;
    o.x = cx + dx * c - dy * s;
    o.y = cy + dx * s + dy * c;
    if (o.type !== 'ring' && !isHoleObj(o0)) o.rot = Math.round((((((o0.rot + deg + 180) % 360) + 360) % 360) - 180) * 10) / 10;
    releaseObj(o);
  });
}
