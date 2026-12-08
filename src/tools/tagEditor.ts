// The editor for key rings, lettering, signs, stencils and stand-up signs:
// text, shapes, symbols, images, holes and the ring on a canvas, each with one effect (plate,
// raised, engraved, through). Select, move, scale, rotate, group, align, undo; the right panel
// shows the part (nothing selected) or the selected element. Templates for the start page.
// The core (core/tag.ts) builds the part; while it computes, the objects are drawn from the
// model at once (their outlines come from the last result), the plate follows.
import { parseWifi, wifiText } from '../core/qr';
import {
  canStretch, capStyleOf, EFFECT_LABEL, laserOp, ellipsePoly, imageOp, newId, objLabel, placePt, polygonPoly, rectPoly, releaseObj, rotateObjects, scaleObjects, shapePolys, starPoly,
  RAISE, textOp, type CapStyle, type Design, type DesignObj, type Effect, type ImageEffect, type RingObj, type ShapeKind, type ShapeObj, type Side, type TextObj,
} from '../core/design';
import { defaultLetterParams, FRAME_WIDTH, type GlyphRaster } from '../core/lettering';
import type { TagResult } from '../core/tag';
import { CAP, CAP_STYLE_LABEL } from '../core/cap';
import { DEFAULT_FONT, ensureFont, fontDef, isInstalled } from '../ui/fonts';
import { fillFontList } from '../ui/fontPicker';
import { imageEntry, showThumb } from '../ui/images';
import { renderImagePicker } from '../ui/imagePicker';
import { rasterizeText } from '../ui/textRaster';
import { resetProjectId } from '../ui/projectId';
import { drawScaleBar } from '../ui/scaleBar';

type Pt = [number, number];
type Box = [number, number, number, number]; // x0, y0, x1, y1

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('de-AT', { maximumFractionDigits: d });
const SCRIPT = 'Schreibschrift (verbunden)';
/** symbols with room for a name of usual length (checked with "Martin" and "Alexander") */
export const SHAPE_SYMBOLS = ['herz', 'stern', 'kleeblatt', 'blume', 'krone', 'haus', 'tanne', 'unendlich'].map((n) => `symbol:${n}`);
const MARGIN = defaultLetterParams.plateMargin;
const WALL = defaultLetterParams.ringWall;

export interface EditorHooks {
  /** the design changed: build again (delay in ms) */
  changed(delay?: number): void;
  /** key of the image in the worker (sent there once), null if missing */
  imageKey(id: string): Promise<string | null>;
  openImageEditor(id: string): void;
  /** legend, status … after a redraw */
  redrawn?(): void;
}

// ---------- templates ----------
export type Template = 'none' | 'contour' | 'rect' | 'oval' | 'circle' | `symbol:${string}`;
const TEMPLATES: [Template, string][] = [
  ['none', 'keine'],
  ['contour', 'Kontur'],
  ['rect', 'Rechteck'],
  ['oval', 'Oval'],
  ['circle', 'Kreis'],
  ...SHAPE_SYMBOLS.map((id) => [id as Template, `${id.slice(7, 8).toUpperCase()}${id.slice(8)}`] as [Template, string]),
];

export function newDesign(text: string): Design {
  return EDITOR_TEMPLATES.name.make(text);
}

// ---------- start templates: a finished design each ----------
const T = (over: Partial<TextObj> & { text: string }): TextObj => ({ id: newId('t'), type: 'text', font: DEFAULT_FONT, spacing: 0, align: 'center', size: 14, x: 0, y: 0, rot: 0, ...over });
const contour = (): ShapeObj => ({ id: newId('p'), type: 'shape', shape: 'contour', auto: true, margin: MARGIN, w: 1, h: 1, x: 0, y: 0, rot: 0, op: 'add' });
export interface EditorTemplate {
  label: string;
  hint: string;
  group: 'anhaenger' | 'schrift' | 'deckel';
  /** small drawing for the start page (classes pl / tx / hole) */
  art: string;
  /** what the first text field asks for (the field gets the focus) */
  make: (text?: string) => Design;
}
export const EDITOR_TEMPLATES: Record<string, EditorTemplate> = {
  name: {
    label: 'Name-Anhänger',
    hint: 'Namen tippen, fertig',
    group: 'anhaenger',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M14 32a10 10 0 0 1 10-10h6c4-8 10-12 18-12h40c12 0 20 8 20 22s-8 22-20 22H48c-8 0-14-4-18-12h-6a10 10 0 0 1-10-10z"/><circle class="hole" cx="22" cy="32" r="4.5"/><text x="70" y="41" class="tx" style="font-family:'kt-pacifico';font-size:26px" text-anchor="middle">Anna</text></svg>`,
    make: (text = 'Anna') => ({ title: 'Anhänger', frame: false, thickness: 3.5, objects: [contour(), T({ text }), { id: newId('r'), type: 'ring', d: defaultLetterParams.holeDiameter, x: 0, y: 0, rot: 0, side: 'left' }] }),
  },
  logo: {
    label: 'Logo-Anhänger',
    hint: 'aus Bild oder Symbol',
    group: 'anhaenger',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M60 6l6 2a6 6 0 0 1 4 6v0c10 3 18 12 18 24 0 13-12 22-28 22S32 51 32 38c0-12 8-21 18-24a6 6 0 0 1 4-6z"/><circle class="hole" cx="60" cy="13" r="3.5"/><path class="tx" d="M60 26l4 9 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1z"/></svg>`,
    make: () => ({ title: 'Anhänger', frame: false, thickness: 3.5, objects: [{ id: newId('i'), type: 'image', image: 'symbol:herz', name: 'Herz', h: 35, x: 0, y: 0, rot: 0 }, { id: newId('r'), type: 'ring', d: defaultLetterParams.holeDiameter, x: 0, y: 0, rot: 0, side: 'top' }] }),
  },
  schriftzug: {
    label: 'Schriftzug',
    hint: 'nur die Schrift, in einem Stück',
    group: 'schrift',
    art: `<svg viewBox="0 0 120 64"><text class="tx" x="60" y="40" text-anchor="middle" style="font-family:'kt-pacifico';font-size:24px">Manfred</text></svg>`,
    make: (text = 'Manfred') => ({ title: 'Schriftzug', frame: false, thickness: 4, objects: [T({ text, size: 20, join: 'auto' })] }),
  },
  schild: {
    label: 'Schild',
    hint: 'mit Rahmen und Löchern',
    group: 'schrift',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="8" y="14" width="104" height="36" rx="5"/><rect x="11" y="17" width="98" height="30" rx="3" fill="none" class="tx-line"/><circle class="hole" cx="18" cy="32" r="3"/><circle class="hole" cx="102" cy="32" r="3"/><text x="60" y="37" class="tx" style="font-family:'kt-titan';font-size:12.5px" text-anchor="middle">Werkstatt</text></svg>`,
    make: (text = 'Werkstatt') => ({
      title: 'Schild', frame: true, thickness: 3,
      objects: [
        { id: newId('p'), type: 'shape', shape: 'rect', auto: true, radius: 4, margin: 6, w: 1, h: 1, x: 0, y: 0, rot: 0, op: 'add' },
        T({ text, font: 'titan', size: 12 }),
        { id: newId('h'), type: 'shape', shape: 'ellipse', w: 4, h: 4, x: 0, y: 0, rot: 0, op: 'cut', side: 'left' },
        { id: newId('h'), type: 'shape', shape: 'ellipse', w: 4, h: 4, x: 0, y: 0, rot: 0, op: 'cut', side: 'right' },
      ],
    }),
  },
  schablone: {
    label: 'Schablone',
    hint: 'Schrift zum Durchsprühen',
    group: 'schrift',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="10" y="12" width="100" height="40" rx="4"/><text x="60" y="42" class="hole" style="font-family:'kt-montserrat';font-size:24px;font-weight:800" text-anchor="middle">ABC</text></svg>`,
    make: (text = 'ABC') => ({
      title: 'Schablone', frame: false, thickness: 1.5,
      objects: [{ id: newId('p'), type: 'shape', shape: 'rect', auto: true, radius: 3, margin: 8, w: 1, h: 1, x: 0, y: 0, rot: 0, op: 'add' }, T({ text, font: 'montserrat', size: 20, op: 'cut' })],
    }),
  },
  aufsteller: {
    label: 'Aufsteller',
    hint: 'auf einem Fuß, senkrecht oder schräg',
    group: 'schrift',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M12 48h96l6 8H6z"/><text x="60" y="48" class="tx" style="font-family:'kt-titan';font-size:26px" text-anchor="middle">OLIVER</text></svg>`,
    make: (text = 'OLIVER') => ({ title: 'Aufsteller', frame: false, thickness: 8, stand: { angle: 90 }, objects: [T({ text, font: 'titan', size: 20 })] }),
  },
  deckel: {
    label: 'Flaschendeckel',
    hint: 'Text oder Logo, eigene Farbe',
    group: 'deckel',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="54" y="0" width="12" height="10"/><path class="pl" d="M60 6a26 26 0 1 1 0 52a26 26 0 1 1 0-52z"/><text x="60" y="36.5" class="tx" style="font-family:'kt-titan';font-size:11.5px" text-anchor="middle">Prost</text></svg>`,
    make: (text = 'Prost') => ({ title: 'Flaschendeckel', frame: false, thickness: 3, cap: { d: CAP.d }, objects: [T({ text, font: 'titan', size: 8, fit: true })] }),
  },
  leer: {
    label: 'Leer beginnen',
    hint: 'alles selbst zeichnen',
    group: 'anhaenger',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="24" y="14" width="72" height="36" rx="10" stroke-dasharray="4 3"/><path class="tx" d="M57 32h6M60 29v6" stroke="currentColor" stroke-width="2"/></svg>`,
    make: () => ({ title: 'Teil', frame: false, thickness: 3.5, objects: [] }),
  },
};
let templateId = 'name';
export const editorTemplate = () => templateId;
/** start over with a template (from the start page) */
export function startTemplate(id: string) {
  const t = EDITOR_TEMPLATES[id];
  if (!t) return false;
  templateId = id;
  loadDesign(t.make());
  resetProjectId('editor');
  return true;
}
/** open a saved design (project file) */
export function loadDesign(d: Design, from = templateId) {
  templateId = from;
  design = d;
  sel = [];
  tag = null;
  past.length = 0;
  future.length = 0;
  userView = false;
  jobKey = '';
}

// ---------- state ----------
let hooks: EditorHooks;
let design: Design = newDesign('Anna');
let sel: string[] = [];
let tag: TagResult['tag'] | null = null;
let active = false;
const past: string[] = [];
const future: string[] = [];
let mergeKey = '';
let mergeAt = 0;
let fontOpen = false;
let pickOpen = false; // image / symbol picker of the selected object
let addOpen = false;
let canvas: HTMLCanvasElement;
let side: HTMLElement;
let tools: HTMLElement;
let addHost: HTMLElement; // left panel: adding (simple: tiles; pro: tool rail and panels)

export const editorDesign = () => design;
const byId = (id: string) => design.objects.find((o) => o.id === id);
const selected = () => sel.map(byId).filter((o): o is DesignObj => !!o);
/** the object and the other members of its group */
const unitIds = (o: DesignObj) => (o.group ? design.objects.filter((q) => q.group === o.group).map((q) => q.id) : [o.id]);
/** objects split into units: a group (its selected members) or a single object */
function unitsOf(objs: DesignObj[]): DesignObj[][] {
  const m = new Map<string, DesignObj[]>();
  for (const o of objs) {
    const k = o.group ?? o.id;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(o);
  }
  return [...m.values()];
}

// ---------- history ----------
const snapshot = () => JSON.stringify(design);
function pushHistory(key = '') {
  const now = Date.now();
  if (key && key === mergeKey && now - mergeAt < 1200) {
    mergeAt = now;
    return;
  }
  mergeKey = key;
  mergeAt = now;
  past.push(snapshot());
  if (past.length > 200) past.shift();
  future.length = 0;
}
/** change the design (one undo step; `key` merges quick repeats, e.g. typing) */
function change(fn: () => void, key = '', opts: { side?: boolean; delay?: number } = {}) {
  pushHistory(key);
  sizeTarget = null;
  fn();
  hooks.changed(opts.delay);
  draw();
  if (opts.side !== false) renderSide();
  updateTools();
}
function undo() {
  if (!past.length) return;
  future.push(snapshot());
  design = JSON.parse(past.pop()!);
  mergeKey = '';
  sel = sel.filter((id) => byId(id));
  hooks.changed(0);
  draw();
  renderSide();
  updateTools();
}
function redo() {
  if (!future.length) return;
  past.push(snapshot());
  design = JSON.parse(future.pop()!);
  mergeKey = '';
  sel = sel.filter((id) => byId(id));
  hooks.changed(0);
  draw();
  renderSide();
  updateTools();
}

// ---------- geometry of the objects (design frame, mm) ----------
const isAutoShape = (o: DesignObj) => o.type === 'shape' && (o.shape === 'contour' || !!o.auto);
const isHole = (o: DesignObj): boolean => o.type === 'shape' && o.op === 'cut' && o.shape === 'ellipse' && Math.abs(o.w - o.h) < 1e-6;
const ringR = (o: RingObj) => o.d / 2 + WALL;

/** full width and height in the object's own frame */
function extent(o: DesignObj): Pt {
  const inf = tag?.objects[o.id];
  if (o.type === 'text') {
    if (inf?.extent && typeof inf.at === 'number') return [(inf.extent[0] * o.size) / inf.at, (inf.extent[1] * o.size) / inf.at];
    const lines = o.text.split('\n');
    return [Math.max(...lines.map((l) => l.length)) * o.size * 0.75 + 1, lines.length * o.size * 1.5];
  }
  if (o.type === 'image') {
    if (inf?.extent && typeof inf.at === 'number') return [(inf.extent[0] * o.h) / inf.at, o.h];
    return [o.h, o.h];
  }
  if (o.type === 'ring') return [2 * ringR(o), 2 * ringR(o)];
  return [o.w, o.h > 0 ? o.h : o.w];
}
function corners(o: DesignObj): Pt[] {
  const [w, h] = extent(o);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as Pt[]).map((p) => placePt(o, p));
}
function aabb(o: DesignObj): Box {
  const c = corners(o);
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const unionBox = (bs: Box[]): Box | null =>
  bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null;
const toLocal = (o: { x: number; y: number; rot: number }, [x, y]: Pt): Pt => {
  const a = (-o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const dx = x - o.x, dy = y - o.y;
  return [dx * c - dy * s, dx * s + dy * c];
};
function pointIn(polys: number[][][], x: number, y: number): boolean {
  let inside = false;
  for (const poly of polys)
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}
/** outline of a shape in its own frame at its current size (symbols: from the last result) */
function shapeLocal(o: ShapeObj): number[][][] | null {
  const own = shapePolys(o);
  if (own) return own;
  const inf = tag?.objects[o.id];
  if (o.shape === 'symbol' && inf?.local && Array.isArray(inf.at)) {
    const [w0, h0] = inf.at;
    const [w, h] = extent(o);
    return inf.local.map((poly) => poly.map(([x, y]) => [(x * w) / w0, (y * h) / h0]));
  }
  return null;
}
/** the plate: the welded shapes as they were last built (box), for aligning */
function plateBox(): Box | null {
  const adds = design.objects.filter((o) => o.type === 'shape' && o.op === 'add');
  const b = unionBox(adds.map(aabb));
  if (b) return b;
  return tag?.bounds ?? null;
}
const frameW = () => (design.frame ? FRAME_WIDTH : 0);

function hit(o: DesignObj, [x, y]: Pt, pad: number): boolean {
  if (o.type === 'ring') return Math.hypot(x - o.x, y - o.y) <= ringR(o) + pad;
  if (o.type === 'shape' && o.shape === 'contour') return !!tag && pointIn(tag.overlay.base, x, y);
  const [lx, ly] = toLocal(o, [x, y]);
  const [w, h] = extent(o);
  if (o.type === 'shape') {
    const poly = shapeLocal(o);
    if (poly) return pointIn(poly, lx, ly) || (Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad && Math.min(w, h) < 4 * pad);
  }
  return Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad;
}
/** what lies on top for clicking: ring, holes, text and images, raised shapes, plate shapes, contour */
const rank = (o: DesignObj) =>
  o.type === 'ring' ? 0 : o.type === 'shape' && o.op === 'cut' ? 1 : o.type === 'text' || o.type === 'image' ? 2 : o.type === 'shape' && o.op === 'raised' ? 3 : o.type === 'shape' && o.shape !== 'contour' ? 4 : 5;
function objectAt(p: Pt, pad: number): DesignObj | null {
  const area = (o: DesignObj) => {
    const [w, h] = extent(o);
    return w * h;
  };
  const list = design.objects.map((o, i) => ({ o, i, a: area(o) })).sort((a, b) => rank(a.o) - rank(b.o) || a.a - b.a || b.i - a.i);
  return list.find(({ o }) => hit(o, p, pad))?.o ?? null;
}

// ---------- grid (always on) ----------
const gridOn = true;
const STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200];
/** grid / ruler steps for the zoom: minor lines at least 8 px apart, major at least 5 minor */
function gridSteps(k: number) {
  const minor = STEPS.find((st) => st * k >= 8) ?? 200;
  const major = STEPS.find((st) => st >= minor * 5 && Number.isInteger(st / minor)) ?? minor * 10;
  return { minor, major };
}

// ---------- view ----------
let view = { k: 4, ox: 0, oy: 0 };
let userView = false; // zoomed or panned by hand: keep it
const X = (x: number) => view.ox + x * view.k;
const Y = (y: number) => view.oy - y * view.k;
const toMm = (sx: number, sy: number): Pt => [(sx - view.ox) / view.k, (view.oy - sy) / view.k];

function contentBox(): Box | null {
  return unionBox([...(tag?.bounds ? [tag.bounds] : []), ...(tag?.foot ? [tag.foot] : []), ...design.objects.filter((o) => !(o.type === 'shape' && o.shape === 'contour')).map(aabb)]);
}
const BOTTOM = 44; // legend
/** top of the drawing area: just below the toolbar (it wraps on narrow screens) */
const toolsBottom = () => {
  const bar = tools?.parentElement?.getBoundingClientRect();
  return bar ? Math.max(40, bar.bottom - canvas.getBoundingClientRect().top + 6) : 64;
};
/** room the toolbar and the ruler take at the top of the canvas */
const topSpace = () => toolsBottom() + 10;
function fitView() {
  const b = contentBox();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!b || W < 50 || H < 50) return;
  const bw = Math.max(10, b[2] - b[0]), bh = Math.max(10, b[3] - b[1]);
  const TOP = topSpace();
  // room for the ruler at the left and the dimensions below and at the right
  const L = 24, R = W - 56, B = H - BOTTOM - 56;
  const k = Math.min(30, (R - L) / bw, (B - TOP) / bh);
  view = { k, ox: (L + R) / 2 - ((b[0] + b[2]) / 2) * k, oy: (TOP + B) / 2 + ((b[1] + b[3]) / 2) * k };
}
/** fit when nothing is set by hand and the content leaves the view or got small in it */
function autoView() {
  if (userView || drag) return;
  const b = contentBox();
  if (!b) return;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const sx0 = X(b[0]), sx1 = X(b[2]), sy0 = Y(b[3]), sy1 = Y(b[1]);
  const TOP = topSpace();
  const outside = sx0 < 4 || sx1 > W - 40 || sy0 < TOP - 6 || sy1 > H - BOTTOM - 36;
  const small = sx1 - sx0 < 0.35 * W && sy1 - sy0 < 0.35 * (H - TOP - BOTTOM);
  if (outside || small) fitView();
}

// ---------- the result ----------
/** the core's decisions (fitted text, plates that follow the content, holes and rings at a side) */
let jobKey = ''; // the design as last sent to the core
export function setResult(t: TagResult['tag'] | null) {
  // the result belongs to the design as it is now (nothing changed since it was sent)
  const current = jobKey === JSON.stringify(design);
  tag = t;
  if (t)
    for (const [id, u] of Object.entries(t.updates)) {
      const o = byId(id);
      if (!o) continue;
      // only what the core owns: a stale result must not undo a drag by hand
      // (a ring always sits where the core put it: at the edge nearest to where it was dragged)
      const owned = (o.type === 'text' || o.type === 'image') ? !!o.fit : o.type === 'ring' ? !drag : o.type === 'shape' ? isAutoShape(o) || !!o.side || (o.shape === 'symbol' && !(o.h > 0)) : false;
      if (owned) Object.assign(o, u);
    }
  // total size typed in: the margins stay in mm, so correct until the part has that size
  if (sizeTarget && current && t?.bounds) {
    const b = t.bounds;
    const now = sizeTarget.axis === 'w' ? b[2] - b[0] : b[3] - b[1];
    if (Math.abs(now - sizeTarget.v) > 0.05 && sizeTarget.tries < 5) {
      sizeTarget.tries++;
      scaleAll(sizeTarget.v / now);
      hooks.changed(0);
    } else sizeTarget = null;
  }
  autoView();
  draw();
  // the size fields appear with the first plate
  if (active && side && !sel.length && !!t?.bounds !== !!side.querySelector('.ed-tw')) renderSide();
  else refreshSide();
}

// ---------- jobs ----------
const rasterCache = new Map<string, GlyphRaster | null>();
type JobAsset = { id: string; raster?: GlyphRaster | null; imageKey?: string };
/** the rasters of the texts and the keys of the images a design needs (also for designs not open here) */
export async function assetsFor(d: Design, imageKey: (id: string) => Promise<string | null | undefined>): Promise<{ assets: JobAsset[]; missing: string[] }> {
  const assets: JobAsset[] = [];
  const missing: string[] = [];
  for (const o of d.objects) {
    if (o.type === 'text') {
      if (!o.text.trim()) continue;
      const font = await ensureFont(o.font);
      if (!font.source && !isInstalled(font.family)) {
        missing.push(`Schrift „${font.label}“ ist auf diesem Rechner nicht installiert`);
        continue;
      }
      const key = `${o.text}\u0000${font.id}\u0000${o.spacing}\u0000${o.align}`;
      if (!rasterCache.has(key)) {
        if (rasterCache.size > 64) rasterCache.clear();
        rasterCache.set(key, rasterizeText(o.text, font, o.spacing, o.align));
      }
      const r = rasterCache.get(key);
      assets.push({ id: o.id, raster: r ? { ...r, data: r.data.slice() } : null });
    } else if (o.type === 'image' || (o.type === 'shape' && o.shape === 'symbol')) {
      const id = o.image;
      const key = id ? await imageKey(id) : null;
      if (key) assets.push({ id: o.id, imageKey: key });
      else missing.push(`Bild „${o.name ?? id}“ nicht gefunden`);
    }
  }
  return { assets, missing };
}
export async function editorJob(): Promise<{ design: Design; assets: JobAsset[]; missing: string[] }> {
  const { assets, missing } = await assetsFor(design, hooks.imageKey);
  jobKey = JSON.stringify(design);
  return { design: structuredClone(design), assets, missing };
}

// ---------- total size ----------
let sizeTarget: { axis: 'w' | 'h'; v: number; tries: number } | null = null;
/** scale the whole design about the middle of the part; what follows a rule keeps following it */
function scaleAll(f: number) {
  const b = tag?.bounds;
  if (!b) return;
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const keep = design.objects.map((o) => ({ fit: 'fit' in o ? o.fit : undefined, side: 'side' in o ? o.side : undefined }));
  scaleObjects(design.objects, design.objects.map((o) => structuredClone(o)), cx, cy, f, f);
  design.objects.forEach((o, i) => {
    if ((o.type === 'text' || o.type === 'image') && keep[i].fit) o.fit = true;
    if ((o.type === 'ring' || o.type === 'shape') && keep[i].side) o.side = keep[i].side;
  });
}
function resizeTo(axis: 'w' | 'h', v: number) {
  const b = tag?.bounds;
  if (!b || !(v > 1)) return;
  const now = axis === 'w' ? b[2] - b[0] : b[3] - b[1];
  change(() => scaleAll(v / now));
  sizeTarget = { axis, v, tries: 0 };
}

// ---------- the selection as one ----------
/** what the selection box, the handles and the number bar act on (not the contour, it follows) */
const targets = () => selected().filter((o) => !(o.type === 'shape' && o.shape === 'contour'));
/** box around the selection (design frame) */
function selBox(): Box | null {
  const ts = targets();
  return unionBox(ts.map(aabb));
}
/** several objects (or one group) get a common frame; a single object its own, turned frame */
const multi = () => targets().length > 1;

// ---------- drawing ----------
interface Handle { x: number; y: number; kind: 'scale' | 'rotate'; sx: number; sy: number; cursor: string; multi?: boolean }
let handles: Handle[] = [];
let guides: { x?: number; y?: number }[] = [];
let hover: string | null = null;

export function draw() {
  if (!active || !canvas) return;
  const dpr = Math.min(2, window.devicePixelRatio);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  const css = getComputedStyle(document.body);
  const col = (n: string) => css.getPropertyValue(n).trim();
  const k = view.k;
  const path = (polys: number[][][]) => {
    const pa = new Path2D();
    for (const poly of polys) {
      poly.forEach(([x, y], j) => (j ? pa.lineTo(X(x), Y(y)) : pa.moveTo(X(x), Y(y))));
      pa.closePath();
    }
    return pa;
  };
  /** local polygons of an object, scaled by f, in screen coordinates */
  const objPath = (o: { x: number; y: number; rot: number }, polys: number[][][], fx = 1, fy = fx) => {
    const a = (o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const pa = new Path2D();
    for (const poly of polys) {
      poly.forEach(([x0, y0], j) => {
        const x = x0 * fx, y = y0 * fy;
        const px = X(o.x + x * c - y * s), py = Y(o.y + x * s + y * c);
        if (j) pa.lineTo(px, py);
        else pa.moveTo(px, py);
      });
      pa.closePath();
    }
    return pa;
  };
  // grid
  if (gridOn) {
    g.save();
    g.beginPath();
    g.rect(0, toolsBottom(), W, H);
    g.clip();
    const { minor, major } = gridSteps(k);
    const [mx0, my1] = toMm(0, 0), [mx1, my0] = toMm(W, H);
    g.lineWidth = 1;
    for (const [step, alpha] of [[minor, 0.07], [major, 0.16]] as const) {
      g.strokeStyle = col('--ink');
      g.globalAlpha = alpha;
      g.beginPath();
      for (let x = Math.ceil(mx0 / step) * step; x <= mx1; x += step) {
        const px = Math.round(X(x)) + 0.5;
        g.moveTo(px, 0);
        g.lineTo(px, H);
      }
      for (let y = Math.ceil(my0 / step) * step; y <= my1; y += step) {
        const py = Math.round(Y(y)) + 0.5;
        g.moveTo(0, py);
        g.lineTo(W, py);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    g.restore();
  }
  // stand-up sign: the foot (front view)
  if (tag?.foot) {
    const [fx0, fy0, fx1, fy1] = tag.foot;
    g.fillStyle = col('--dough');
    g.globalAlpha = 0.55;
    g.fillRect(X(fx0), Y(fy1), (fx1 - fx0) * k, (fy1 - fy0) * k);
    g.globalAlpha = 1;
    g.strokeStyle = col('--muted');
    g.lineWidth = 1;
    g.strokeRect(X(fx0) + 0.5, Y(fy1) + 0.5, (fx1 - fx0) * k, (fy1 - fy0) * k);
  }
  // plate as last built
  if (tag) {
    const base = path(tag.overlay.base);
    g.fillStyle = col('--dough');
    g.fill(base, 'evenodd');
    g.strokeStyle = col('--muted');
    g.lineWidth = 1;
    g.stroke(base);
    g.fillStyle = col('--detail');
    g.fill(path(tag.overlay.deco), 'evenodd');
  }
  // text and images: from the model, at once – raised dark, engraved half, through as an outline
  // (the plate shows the opening)
  for (const o of design.objects) {
    const inf = tag?.objects[o.id];
    if (!inf?.local || typeof inf.at !== 'number') continue;
    let pa: Path2D | null = null;
    let op: string = 'raised';
    if (o.type === 'text') {
      pa = objPath(o, inf.local, o.size / inf.at);
      op = textOp(o);
    } else if (o.type === 'image') {
      const f = o.h / inf.at;
      pa = inf.details?.length ? objPath(o, inf.details, f) : objPath(o, inf.local, f);
      op = imageOp(o) === 'logo' ? 'raised' : imageOp(o);
    }
    if (!pa) continue;
    if (op === 'cut') {
      g.strokeStyle = col('--muted');
      g.lineWidth = 1;
      g.setLineDash([3, 2]);
      g.stroke(pa);
      g.setLineDash([]);
      continue;
    }
    g.fillStyle = col('--detail');
    // laser: engraving is the only thing on the face – fully dark
    g.globalAlpha = op === 'engrave' && !laserMode() ? 0.4 : 1;
    g.fill(pa, 'evenodd');
    g.globalAlpha = 1;
  }
  // engraved shapes: half dark, like engraved text
  for (const o of design.objects) {
    if (o.type !== 'shape' || o.op !== 'engrave') continue;
    const poly = shapeLocal(o);
    if (!poly) continue;
    g.fillStyle = col('--detail');
    g.globalAlpha = 0.4;
    g.fill(objPath(o, poly), 'nonzero');
    g.globalAlpha = 1;
  }
  if (tag?.overlay.problem.length && !drag) {
    const prob = path(tag.overlay.problem);
    g.fillStyle = col('--thin');
    g.fill(prob, 'evenodd');
    g.strokeStyle = col('--thin-edge');
    g.stroke(prob);
  }
  // shapes as outlines (where they are now – the plate follows when built)
  const accent = col('--accent');
  for (const o of design.objects) {
    if (o.type !== 'shape' || o.shape === 'contour') continue;
    const poly = shapeLocal(o);
    if (!poly) continue;
    const isSel = sel.includes(o.id);
    if (!isSel && hover !== o.id && o.op !== 'cut' && !drag) continue;
    g.setLineDash(o.op === 'cut' ? [3, 3] : []);
    g.strokeStyle = isSel || hover === o.id ? accent : col('--muted');
    g.lineWidth = isSel ? 1.5 : 1;
    g.stroke(objPath(o, poly));
    g.setLineDash([]);
  }
  // ring: outline where it is now (dragging)
  for (const o of design.objects) {
    if (o.type !== 'ring' || !(sel.includes(o.id) || hover === o.id)) continue;
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(X(o.x), Y(o.y), ringR(o) * k, 0, 2 * Math.PI);
    g.moveTo(X(o.x) + (o.d / 2) * k, Y(o.y));
    g.arc(X(o.x), Y(o.y), (o.d / 2) * k, 0, 2 * Math.PI);
    g.stroke();
  }
  // hover frame of text and images
  const hv = hover && !sel.includes(hover) ? byId(hover) : null;
  if (hv && (hv.type === 'text' || hv.type === 'image')) {
    g.strokeStyle = accent;
    g.globalAlpha = 0.6;
    g.lineWidth = 1;
    g.stroke(polyPath(corners(hv)));
    g.globalAlpha = 1;
  }
  // selection
  handles = [];
  const ss = selected();
  for (const o of ss) {
    if (o.type === 'ring') continue;
    if (o.type === 'shape' && o.shape === 'contour') {
      if (tag) {
        g.strokeStyle = accent;
        g.lineWidth = 2;
        g.stroke(path(tag.overlay.base));
      }
      continue;
    }
    g.strokeStyle = accent;
    g.setLineDash([5, 4]);
    g.lineWidth = 1.2;
    g.stroke(polyPath(corners(o)));
    g.setLineDash([]);
  }
  const mb = multi() ? selBox() : null;
  if (mb && !(drag && (drag.mode === 'move'))) {
    // common frame of the selection: corners scale, sides stretch (only straight shapes), round handle turns
    const ts = targets();
    const [x0, y0, x1, y1] = mb;
    g.strokeStyle = accent;
    g.lineWidth = 1.2;
    g.strokeRect(X(x0), Y(y1), (x1 - x0) * k, (y1 - y0) * k);
    g.fillStyle = col('--panel');
    g.lineWidth = 1.5;
    const pts: [number, number, string][] = [[-1, -1, 'c'], [1, -1, 'c'], [1, 1, 'c'], [-1, 1, 'c']];
    if (canStretch(ts)) pts.push([0, -1, 'e'], [1, 0, 'e'], [0, 1, 'e'], [-1, 0, 'e']);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2, hh = (y1 - y0) / 2;
    for (const [sx, sy, t] of pts) {
      const x = X(cx + sx * hw), y = Y(cy + sy * hh);
      const r = t === 'c' ? 5 : 4;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
      g.strokeRect(x - r, y - r, 2 * r, 2 * r);
      handles.push({ x, y, kind: 'scale', sx, sy, cursor: cursorFor(0, sx, sy), multi: true });
    }
    const tx = X(cx), ty = Y(y1);
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(tx, ty - 26);
    g.stroke();
    g.beginPath();
    g.arc(tx, ty - 26, 6, 0, 2 * Math.PI);
    g.fill();
    g.stroke();
    handles.push({ x: tx, y: ty - 26, kind: 'rotate', sx: 0, sy: 0, cursor: 'grab', multi: true });
  }
  if (ss.length === 1) {
    const o = ss[0];
    if (o.type !== 'ring' && !(o.type === 'shape' && o.shape === 'contour')) {
      const [w, h] = extent(o);
      const shape = o.type === 'shape';
      const auto = isAutoShape(o);
      const pts: [number, number, string][] = [[-1, -1, 'c'], [1, -1, 'c'], [1, 1, 'c'], [-1, 1, 'c']];
      if (shape && !isHole(o)) pts.push([0, -1, 'e'], [1, 0, 'e'], [0, 1, 'e'], [-1, 0, 'e']);
      g.fillStyle = col('--panel');
      g.strokeStyle = accent;
      g.lineWidth = 1.5;
      for (const [sx, sy, t] of pts) {
        const [px, py] = placePt(o, [(sx * w) / 2, (sy * h) / 2]);
        const x = X(px), y = Y(py);
        const r = t === 'c' ? 5 : 4;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
        g.strokeRect(x - r, y - r, 2 * r, 2 * r);
        handles.push({ x, y, kind: 'scale', sx, sy, cursor: cursorFor(o.rot, sx, sy) });
      }
      if (!auto && !isHole(o)) {
        // rotation: a round handle above the top edge
        const [tx, ty] = placePt(o, [0, h / 2]);
        const a = (o.rot * Math.PI) / 180;
        const x = X(tx) - Math.sin(a) * 26, y = Y(ty) - Math.cos(a) * 26;
        g.beginPath();
        g.moveTo(X(tx), Y(ty));
        g.lineTo(x, y);
        g.stroke();
        g.beginPath();
        g.arc(x, y, 6, 0, 2 * Math.PI);
        g.fill();
        g.stroke();
        handles.push({ x, y, kind: 'rotate', sx: 0, sy: 0, cursor: 'grab' });
      }
    }
  }
  // snap guides
  g.strokeStyle = accent;
  g.lineWidth = 1;
  g.setLineDash([2, 3]);
  for (const gd of guides) {
    g.beginPath();
    if (gd.x !== undefined) {
      g.moveTo(X(gd.x), 0);
      g.lineTo(X(gd.x), H);
    } else if (gd.y !== undefined) {
      g.moveTo(0, Y(gd.y));
      g.lineTo(W, Y(gd.y));
    }
    g.stroke();
  }
  g.setLineDash([]);
  // marquee
  if (drag?.mode === 'marquee') {
    g.strokeStyle = accent;
    g.fillStyle = accent;
    g.globalAlpha = 0.08;
    const { x0, y0, x1, y1 } = drag;
    g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    g.globalAlpha = 1;
    g.setLineDash([4, 3]);
    g.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    g.setLineDash([]);
  }
  // size label while scaling
  if (drag?.mode === 'scale' && ss.length === 1) {
    const o = ss[0];
    const [w, h] = extent(o);
    const label = o.type === 'text' ? `Schriftgröße ${fmt(o.size)} mm` : `${fmt(w)} × ${fmt(h)} mm`;
    tagLabel(g, label, drag.px + 14, drag.py - 14, accent, col('--accent-ink'), W);
  }
  if (drag?.mode === 'rotate' && ss.length === 1) tagLabel(g, `${fmt(ss[0].rot, 0)}°`, drag.px + 14, drag.py - 14, accent, col('--accent-ink'), W);
  if (drag?.mode === 'mscale') {
    const b = selBox();
    if (b) tagLabel(g, `${fmt(b[2] - b[0])} × ${fmt(b[3] - b[1])} mm`, drag.px + 14, drag.py - 14, accent, col('--accent-ink'), W);
  }
  if (drag?.mode === 'mrotate') tagLabel(g, `${fmt(drag.deg, 0)}°`, drag.px + 14, drag.py - 14, accent, col('--accent-ink'), W);
  // the shape being drawn, with its size
  if (drag?.mode === 'create') {
    const bx = drawBox(drag.t, drag.a, drag.b, drag.shift, drag.alt);
    if (drag.t !== 'text' && drag.t !== 'ring') {
      const pa = path(previewPolys(drag.t, bx));
      g.globalAlpha = 0.14;
      g.fillStyle = accent;
      g.fill(pa);
      g.globalAlpha = 1;
      g.setLineDash([5, 4]);
      g.strokeStyle = accent;
      g.lineWidth = 1.5;
      g.stroke(pa);
      g.setLineDash([]);
      const round = drag.t === 'circle' || drag.t === 'hole' || (drag.t === 'ellipse' && Math.abs(bx.w - bx.h) < 0.05);
      tagLabel(g, round ? `Ø ${fmt(bx.w)} mm` : `${fmt(bx.w)} × ${fmt(bx.h)} mm`, drag.px + 14, drag.py + 22, accent, col('--accent-ink'), W);
    }
  }
  // size of the selection, always (not while it is being scaled: the label above shows it)
  if ((!drag || drag.mode === 'move') && !altDown) {
    const b = selBox();
    if (b && targets().length) {
      const single = targets().length === 1 ? targets()[0] : null;
      const [w, h] = single && single.type !== 'ring' ? extent(single) : [b[2] - b[0], b[3] - b[1]];
      const label = single?.type === 'ring' ? `Öse Ø ${fmt(single.d)} mm` : isHole(single ?? ({} as DesignObj)) ? `Ø ${fmt(w)} mm` : `${fmt(w)} × ${fmt(h)} mm`;
      g.font = '600 11.5px system-ui, sans-serif';
      const tw = g.measureText(label).width;
      const lx = Math.min(W - tw - 10, Math.max(6, X((b[0] + b[2]) / 2) - tw / 2)), ly = Math.min(H - BOTTOM - 4, Y(b[1]) + 19);
      g.fillStyle = col('--panel');
      g.globalAlpha = 0.9;
      g.fillRect(lx - 5, ly - 12, tw + 10, 17);
      g.globalAlpha = 1;
      g.fillStyle = accent;
      g.fillText(label, lx, ly);
    }
  }
  // dimensions of the part, like on a drawing: width below, height at the right (a stand-up sign
  // with its foot)
  if (tag?.bounds) {
    const fb = tag.foot;
    const [bx0, by0, bx1, by1] = fb ? [Math.min(tag.bounds[0], fb[0]), fb[1], Math.max(tag.bounds[2], fb[2]), tag.bounds[3]] : tag.bounds;
    const ink = col('--muted');
    dimH(g, X(bx0), X(bx1), Y(by0), Y(by0) + 40, `${fmt(bx1 - bx0)}`, ink, col('--bg'));
    dimV(g, Y(by1), Y(by0), X(bx1), X(bx1) + 30, `${fmt(by1 - by0)}`, ink, col('--bg'));
  }
  // Alt: distances from the selection to the plate edges, or to the object under the mouse
  const sb = altDown && !drag ? selBox() : null;
  if (sb) {
    const other = hover && !sel.includes(hover) ? byId(hover) : null;
    const ob = other ? aabb(other) : tag?.bounds ?? null;
    if (ob) {
      const cyS = Y((Math.max(sb[1], ob[1]) + Math.min(sb[3], ob[3])) / 2);
      const cxS = X((Math.max(sb[0], ob[0]) + Math.min(sb[2], ob[2])) / 2);
      const bg = col('--panel');
      const gap = (a: number, b: number) => `${fmt(Math.abs(b - a))}`;
      if (other) {
        // gaps between the two boxes (where they do not overlap)
        if (ob[0] >= sb[2]) dist(g, X(sb[2]), cyS, X(ob[0]), cyS, gap(sb[2], ob[0]), accent, bg);
        if (ob[2] <= sb[0]) dist(g, X(ob[2]), cyS, X(sb[0]), cyS, gap(ob[2], sb[0]), accent, bg);
        if (ob[1] >= sb[3]) dist(g, cxS, Y(sb[3]), cxS, Y(ob[1]), gap(sb[3], ob[1]), accent, bg);
        if (ob[3] <= sb[1]) dist(g, cxS, Y(ob[3]), cxS, Y(sb[1]), gap(ob[3], sb[1]), accent, bg);
        g.strokeStyle = accent;
        g.setLineDash([3, 3]);
        g.strokeRect(X(ob[0]), Y(ob[3]), (ob[2] - ob[0]) * k, (ob[3] - ob[1]) * k);
        g.setLineDash([]);
      } else {
        const my = Y((sb[1] + sb[3]) / 2), mx = X((sb[0] + sb[2]) / 2);
        dist(g, X(ob[0]), my, X(sb[0]), my, gap(ob[0], sb[0]), accent, bg);
        dist(g, X(sb[2]), my, X(ob[2]), my, gap(sb[2], ob[2]), accent, bg);
        dist(g, mx, Y(ob[3]), mx, Y(sb[3]), gap(sb[3], ob[3]), accent, bg);
        dist(g, mx, Y(sb[1]), mx, Y(ob[1]), gap(ob[1], sb[1]), accent, bg);
      }
    }
  }
  // nothing shows through between the buttons of the toolbar
  g.fillStyle = col('--bg');
  g.fillRect(0, 0, W, toolsBottom());
  drawScaleBar(g, k, W, H);
  hooks.redrawn?.();

  function polyPath(c: Pt[]) {
    const pa = new Path2D();
    c.forEach(([x, y], i) => (i ? pa.lineTo(X(x), Y(y)) : pa.moveTo(X(x), Y(y))));
    pa.closePath();
    return pa;
  }
}

function tagLabel(g: CanvasRenderingContext2D, label: string, x: number, y: number, bg: string, fg: string, W: number) {
  g.font = '600 12.5px system-ui, sans-serif';
  const tw = g.measureText(label).width;
  const lx = Math.min(W - tw - 16, Math.max(8, x)), ly = Math.max(20, y);
  g.fillStyle = bg;
  g.fillRect(lx - 6, ly - 15, tw + 12, 21);
  g.fillStyle = fg;
  g.fillText(label, lx, ly);
}

const arrow = (g: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number) => {
  const L = 6, Wd = 2.5;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x - dx * L - dy * Wd, y - dy * L + dx * Wd);
  g.lineTo(x - dx * L + dy * Wd, y - dy * L - dx * Wd);
  g.closePath();
  g.fill();
};
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, bg: string, rotate = false) {
  g.save();
  g.translate(x, y);
  if (rotate) g.rotate(-Math.PI / 2);
  g.font = '600 11px system-ui, sans-serif';
  const tw = g.measureText(text).width;
  g.fillStyle = bg;
  g.fillRect(-tw / 2 - 3, -7, tw + 6, 14);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, 0.5);
  g.restore();
}
/** horizontal dimension from x0 to x1: extension lines down from yRef to the dimension line at y */
function dimH(g: CanvasRenderingContext2D, x0: number, x1: number, yRef: number, y: number, text: string, ink: string, bg: string) {
  if (x1 - x0 < 4) return;
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x0, yRef + 4);
  g.lineTo(x0, y + 5);
  g.moveTo(x1, yRef + 4);
  g.lineTo(x1, y + 5);
  g.moveTo(x0, y);
  g.lineTo(x1, y);
  g.stroke();
  arrow(g, x0, y, -1, 0);
  arrow(g, x1, y, 1, 0);
  label(g, text, (x0 + x1) / 2, y, ink, bg);
}
function dimV(g: CanvasRenderingContext2D, y0: number, y1: number, xRef: number, x: number, text: string, ink: string, bg: string) {
  if (y1 - y0 < 4) return;
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(xRef + 4, y0);
  g.lineTo(x + 5, y0);
  g.moveTo(xRef + 4, y1);
  g.lineTo(x + 5, y1);
  g.moveTo(x, y0);
  g.lineTo(x, y1);
  g.stroke();
  arrow(g, x, y0, 0, -1);
  arrow(g, x, y1, 0, 1);
  label(g, text, x, (y0 + y1) / 2, ink, bg, true);
}
/** a measured distance between two points on screen (Alt) */
function dist(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, text: string, ink: string, bg: string) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 2) return;
  const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  if (len > 14) {
    arrow(g, x0, y0, -dx, -dy);
    arrow(g, x1, y1, dx, dy);
  }
  label(g, text, (x0 + x1) / 2, (y0 + y1) / 2, ink, bg);
}
/** rulers below the toolbar and at the left, in mm from the origin; the selection is marked */
function cursorFor(rot: number, sx: number, sy: number) {
  // direction of the handle on screen (y down), in 45° steps
  const a = Math.atan2(-sy, sx) * (180 / Math.PI) - rot;
  const step = ((Math.round(a / 45) % 4) + 4) % 4;
  return ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'][step];
}

// ---------- drawing tools: pick, then click (default size) or drag (own size) on the canvas ----------
type DrawTool = 'rect' | 'circle' | 'ellipse' | 'poly' | 'star' | 'heart' | 'hole' | 'text' | 'ring' | 'qr';
let tool: DrawTool | null = null;
const TOOL_LABEL: Record<DrawTool, string> = {
  rect: 'Rechteck', circle: 'Kreis', ellipse: 'Ellipse', poly: 'Vieleck', star: 'Stern', heart: 'Herz', hole: 'Loch', text: 'Text', ring: 'Öse', qr: 'QR-Code',
};
/** default size (mm) for a click without dragging */
const TOOL_SIZE: Partial<Record<DrawTool, Pt>> = { rect: [20, 12], circle: [12, 12], ellipse: [16, 10], poly: [12, 12], star: [12, 12], heart: [12, 10.5], qr: [25, 25], hole: [defaultLetterParams.holeDiameter, defaultLetterParams.holeDiameter] };
/** shapes that keep width = height while drawing (the heart its own proportions) */
const SQUARE: DrawTool[] = ['circle', 'poly', 'star', 'hole', 'qr'];

export function setTool(t: DrawTool | null) {
  tool = t;
  canvas.style.cursor = t ? 'crosshair' : 'default';
  renderAdd();
  draw();
}
/** the box drawn from a to b (mm, y up); Shift: square, Alt: from the centre */
function drawBox(t: DrawTool, a: Pt, b: Pt, shift: boolean, alt: boolean) {
  let w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
  if ((w * view.k < 4 && h * view.k < 4) || t === 'text' || t === 'ring') {
    const d = TOOL_SIZE[t] ?? [10, 10];
    return { cx: a[0], cy: a[1], w: d[0], h: d[1] };
  }
  if (alt) {
    w *= 2;
    h *= 2;
  }
  if (shift || SQUARE.includes(t)) w = h = Math.max(w, h);
  if (t === 'heart') h = w * 0.88;
  const sx = b[0] >= a[0] ? 1 : -1, sy = b[1] >= a[1] ? 1 : -1;
  return alt ? { cx: a[0], cy: a[1], w, h } : { cx: a[0] + (sx * w) / 2, cy: a[1] + (sy * h) / 2, w, h };
}
/** the new object for a tool and a box */
function createFrom(t: DrawTool, bx: { cx: number; cy: number; w: number; h: number }): DesignObj | null {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const base = { x: r2(bx.cx), y: r2(bx.cy), rot: 0 };
  const w = r2(bx.w), h = r2(bx.h);
  const op = newShapeOp(bx.cx, bx.cy, w, h);
  switch (t) {
    case 'rect': return { id: newId('s'), type: 'shape', shape: 'rect', w, h, radius: Math.min(3, Math.min(w, h) / 4), op, ...base };
    case 'circle': case 'ellipse': return { id: newId('s'), type: 'shape', shape: 'ellipse', w, h, op, ...base };
    case 'poly': return { id: newId('s'), type: 'shape', shape: 'polygon', w, h, sides: 6, op, ...base };
    case 'star': return { id: newId('s'), type: 'shape', shape: 'star', w, h, sides: 5, ratio: 0.5, op, ...base };
    case 'heart': return { id: newId('s'), type: 'shape', shape: 'symbol', image: 'symbol:herz', name: 'Herz', w, h: 0, op, ...base };
    case 'hole': return { id: newId('h'), type: 'shape', shape: 'ellipse', w, h: w, op: 'cut', ...base };
    case 'text': {
      const last = [...design.objects].reverse().find((o): o is TextObj => o.type === 'text');
      const font = last?.font ?? DEFAULT_FONT;
      return { id: newId('t'), type: 'text', text: 'Text', font, spacing: 0, align: 'center', size: last ? Math.max(3, Math.round(last.size * 0.6)) : 8, join: newJoin(font), op: laserMode() ? 'engrave' : undefined, ...base };
    }
    case 'ring': return { id: newId('r'), type: 'ring', d: defaultLetterParams.holeDiameter, ...base };
    // raised on a plate (engraved by the laser): welded into the plate it would not show
    case 'qr': return { id: newId('q'), type: 'shape', shape: 'qr', qr: 'https://', w, h: w, op: laserMode() ? 'engrave' : 'raised', ...base };
    default: return null;
  }
}
/** outline of the shape being drawn (design frame), for the preview */
function previewPolys(t: DrawTool, bx: { cx: number; cy: number; w: number; h: number }): number[][][] {
  const o = { x: bx.cx, y: bx.cy, rot: 0 };
  let local: Pt[] = [];
  if (t === 'rect') local = rectPoly(bx.w, bx.h, Math.min(3, Math.min(bx.w, bx.h) / 4));
  else if (t === 'qr') local = rectPoly(bx.w, bx.h, 0);
  else if (t === 'poly') local = polygonPoly(bx.w, bx.h, 6);
  else if (t === 'star') local = starPoly(bx.w, bx.h, 5, 0.5);
  else local = ellipsePoly(bx.w, bx.h, 64);
  return [local.map((p) => placePt(o, p))];
}

// ---------- pointer ----------
type Drag =
  | { mode: 'move'; start: Pt; orig: Map<string, Pt>; moved: boolean; px: number; py: number }
  | { mode: 'scale'; id: string; o0: DesignObj; sx: number; sy: number; free: boolean; px: number; py: number; moved: boolean }
  | { mode: 'rotate'; id: string; rot0: number; a0: number; px: number; py: number; moved: boolean }
  | { mode: 'marquee'; x0: number; y0: number; x1: number; y1: number; add: boolean; px: number; py: number }
  | { mode: 'pan'; sx: number; sy: number; ox: number; oy: number; px: number; py: number }
  | { mode: 'create'; t: DrawTool; a: Pt; b: Pt; shift: boolean; alt: boolean; px: number; py: number }
  | { mode: 'mscale'; box: Box; sx: number; sy: number; ids: string[]; orig: DesignObj[]; free: boolean; px: number; py: number; moved: boolean }
  | { mode: 'mrotate'; c: Pt; a0: number; deg: number; ids: string[]; orig: DesignObj[]; px: number; py: number; moved: boolean };
let drag: Drag | null = null;
let spaceDown = false;
let altDown = false; // Alt held: show distances

const movable = (o: DesignObj) => !isAutoShape(o);
/** aligning moves only what is not placed by a rule (ring or hole at a side, plates that follow) */
const alignable = (o: DesignObj) => movable(o) && !((o.type === 'ring' || o.type === 'shape') && o.side);

function onDown(e: PointerEvent) {
  if (!active) return;
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const p = toMm(sx, sy);
  (document.activeElement as HTMLElement | null)?.blur?.();
  closeMenus();
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
  if (e.button === 2) return; // context menu
  if (e.button === 1 || spaceDown) {
    drag = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy, px: sx, py: sy };
    return;
  }
  if (tool) {
    drag = { mode: 'create', t: tool, a: p, b: p, shift: e.shiftKey, alt: e.altKey, px: sx, py: sy };
    draw();
    return;
  }
  const touch = e.pointerType === 'touch' ? 2 : 1;
  const h = handles.find((q) => Math.abs(q.x - sx) <= 8 * touch && Math.abs(q.y - sy) <= 8 * touch);
  if (h?.multi) {
    const ts = targets();
    const box = selBox()!;
    const ids = ts.map((o) => o.id);
    const orig = ts.map((o) => structuredClone(o));
    if (h.kind === 'rotate') {
      const c: Pt = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      drag = { mode: 'mrotate', c, a0: Math.atan2(p[1] - c[1], p[0] - c[0]), deg: 0, ids, orig, px: sx, py: sy, moved: false };
    } else drag = { mode: 'mscale', box, sx: h.sx, sy: h.sy, ids, orig, free: e.shiftKey, px: sx, py: sy, moved: false };
    return;
  }
  if (h && sel.length === 1) {
    const o = byId(sel[0])!;
    if (h.kind === 'rotate') drag = { mode: 'rotate', id: o.id, rot0: o.rot, a0: Math.atan2(p[1] - o.y, p[0] - o.x), px: sx, py: sy, moved: false };
    else drag = { mode: 'scale', id: o.id, o0: structuredClone(o), sx: h.sx, sy: h.sy, free: e.shiftKey, px: sx, py: sy, moved: false };
    return;
  }
  const o = objectAt(p, 4 / view.k * touch);
  if (o) {
    // a click picks the whole group; a double click (see mount) one object in it
    const unit = unitIds(o);
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      sel = sel.includes(o.id) ? sel.filter((id) => !unit.includes(id)) : [...sel, ...unit.filter((id) => !sel.includes(id))];
      fontOpen = pickOpen = false;
      renderSide();
      draw();
      if (!sel.includes(o.id)) return;
    } else if (!sel.includes(o.id)) {
      sel = unit;
      fontOpen = pickOpen = false;
      renderSide();
    }
    const orig = new Map(selected().filter(movable).map((q) => [q.id, [q.x, q.y] as Pt]));
    drag = { mode: 'move', start: p, orig, moved: false, px: sx, py: sy };
    draw();
    return;
  }
  if (!e.shiftKey && sel.length) {
    sel = [];
    fontOpen = pickOpen = false;
    renderSide();
  }
  drag = { mode: 'marquee', x0: sx, y0: sy, x1: sx, y1: sy, add: e.shiftKey, px: sx, py: sy };
  draw();
}

function onMove(e: PointerEvent) {
  if (!active) return;
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const p = toMm(sx, sy);
  if (!drag) {
    const h = handles.find((q) => Math.abs(q.x - sx) <= 8 && Math.abs(q.y - sy) <= 8);
    const o = h ? null : objectAt(p, 4 / view.k);
    const id = o?.id ?? null;
    canvas.style.cursor = spaceDown ? 'grab' : tool ? 'crosshair' : h ? h.cursor : o ? (movable(o) ? 'move' : 'pointer') : 'default';
    if (id !== hover) {
      hover = id;
      draw();
    }
    return;
  }
  drag.px = sx;
  drag.py = sy;
  if (drag.mode === 'pan') {
    view.ox = drag.ox + sx - drag.sx;
    view.oy = drag.oy + sy - drag.sy;
    userView = true;
    draw();
    return;
  }
  if (drag.mode === 'marquee') {
    drag.x1 = sx;
    drag.y1 = sy;
    draw();
    return;
  }
  if (drag.mode === 'create') {
    drag.b = p;
    drag.shift = e.shiftKey;
    drag.alt = e.altKey;
    draw();
    return;
  }
  if (drag.mode === 'move') {
    if (!drag.orig.size) return;
    let dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) * view.k < 3) return;
    if (!drag.moved) {
      pushHistory();
      drag.moved = true;
    }
    if (e.shiftKey) {
      // straight: only along x or y
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    // snap the selection box to the plate and the other objects
    const ids = [...drag.orig.keys()];
    const objs = ids.map(byId).filter((o): o is DesignObj => !!o);
    objs.forEach((o) => {
      const [x0, y0] = drag!.mode === 'move' ? (drag as { orig: Map<string, Pt> }).orig.get(o.id)! : [o.x, o.y];
      o.x = x0;
      o.y = y0;
    });
    const sb = unionBox(objs.map(aabb))!;
    const snap = e.altKey ? { dx: 0, dy: 0, gx: undefined, gy: undefined } : snapMove(sb, dx, dy, ids);
    // with the grid on: where nothing else snaps, the left and bottom edge go to the grid
    if (gridOn && !e.altKey) {
      const st = gridSteps(view.k).minor;
      if (snap.gx === undefined) snap.dx = Math.round((sb[0] + dx) / st) * st - (sb[0] + dx);
      if (snap.gy === undefined) snap.dy = Math.round((sb[1] + dy) / st) * st - (sb[1] + dy);
    }
    guides = [...(snap.gx !== undefined ? [{ x: snap.gx }] : []), ...(snap.gy !== undefined ? [{ y: snap.gy }] : [])];
    for (const o of objs) {
      o.x += dx + snap.dx;
      o.y += dy + snap.dy;
      release(o);
    }
    hooks.changed(60);
    draw();
    refreshSide();
    return;
  }
  if (drag.mode === 'mscale' || drag.mode === 'mrotate') {
    const objs = drag.ids.map(byId).filter((o): o is DesignObj => !!o);
    if (objs.length !== drag.orig.length) return;
    if (!drag.moved) {
      pushHistory();
      drag.moved = true;
    }
    if (drag.mode === 'mrotate') {
      let a = ((Math.atan2(p[1] - drag.c[1], p[0] - drag.c[0]) - drag.a0) * 180) / Math.PI;
      a = ((((a + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      else if (Math.abs(a - Math.round(a / 90) * 90) < 4) a = Math.round(a / 90) * 90;
      drag.deg = a;
      rotateObjects(objs, drag.orig, drag.c[0], drag.c[1], a);
    } else {
      const [x0, y0, x1, y1] = drag.box;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2, hh = (y1 - y0) / 2;
      // the opposite handle stays in place
      const ax = cx - drag.sx * hw, ay = cy - drag.sy * hh;
      const hx = cx + drag.sx * hw, hy = cy + drag.sy * hh;
      const stretch = canStretch(drag.orig);
      let fx: number, fy: number;
      if (drag.sx !== 0 && drag.sy !== 0 && (!stretch || e.shiftKey === drag.free)) {
        const vx = hx - ax, vy = hy - ay;
        fx = fy = Math.max(0.05, ((p[0] - ax) * vx + (p[1] - ay) * vy) / (vx * vx + vy * vy));
      } else {
        fx = drag.sx !== 0 ? Math.max(0.05, (p[0] - ax) / (hx - ax)) : 1;
        fy = drag.sy !== 0 ? Math.max(0.05, (p[1] - ay) / (hy - ay)) : 1;
      }
      scaleObjects(objs, drag.orig, ax, ay, fx, fy);
    }
    hooks.changed(60);
    draw();
    refreshSide();
    return;
  }
  const o = byId(drag.id);
  if (!o) return;
  if (!drag.moved) {
    pushHistory();
    drag.moved = true;
  }
  if (drag.mode === 'rotate') {
    let a = drag.rot0 + ((Math.atan2(p[1] - o.y, p[0] - o.x) - drag.a0) * 180) / Math.PI;
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    else if (Math.abs(a - Math.round(a / 90) * 90) < 4) a = Math.round(a / 90) * 90;
    a = ((((a + 180) % 360) + 360) % 360) - 180;
    o.rot = Math.round(a * 10) / 10;
    release(o);
  } else if (drag.mode === 'scale') scaleTo(o, drag, p, e.shiftKey !== drag.free);
  hooks.changed(60);
  draw();
  refreshSide();
}

/** an object moved or sized by hand: it no longer follows the core */
function release(o: DesignObj) {
  releaseObj(o);
}

function scaleTo(o: DesignObj, d: Extract<Drag, { mode: 'scale' }>, p: Pt, free: boolean) {
  const o0 = d.o0;
  const [w0, h0] = extent(o0);
  const [lx, ly] = toLocal(o0, p);
  // the opposite handle stays in place
  const ax = (-d.sx * w0) / 2, ay = (-d.sy * h0) / 2;
  const hx = (d.sx * w0) / 2, hy = (d.sy * h0) / 2;
  const isShape = o.type === 'shape';
  const proportional = !isShape || isHole(o) || (d.sx !== 0 && d.sy !== 0 && !free);
  let w = w0, h = h0, cx: number, cy: number;
  if (proportional) {
    const vx = hx - ax, vy = hy - ay;
    let f = ((lx - ax) * vx + (ly - ay) * vy) / (vx * vx + vy * vy);
    f = Math.max(0.05, f);
    // text: whole tenths of a mm for the font size
    if (o.type === 'text' && o0.type === 'text') f = Math.max(1, Math.round(o0.size * f * 10) / 10) / o0.size;
    w = w0 * f;
    h = h0 * f;
    cx = ax * (1 - f);
    cy = ay * (1 - f);
  } else {
    if (d.sx !== 0) w = Math.max(0.5, (lx - ax) * d.sx);
    if (d.sy !== 0) h = Math.max(0.5, (ly - ay) * d.sy);
    cx = d.sx !== 0 ? ax + (d.sx * w) / 2 : 0;
    cy = d.sy !== 0 ? ay + (d.sy * h) / 2 : 0;
  }
  const [x, y] = placePt(o0, [cx, cy]);
  o.x = x;
  o.y = y;
  if (o.type === 'text' && o0.type === 'text') o.size = Math.round(((o0.size * w) / w0) * 100) / 100;
  else if (o.type === 'image') o.h = h;
  else if (o.type === 'shape') {
    o.w = Math.round(w * 100) / 100;
    o.h = Math.round(h * 100) / 100;
  }
  release(o);
}

/** snap the box moved by (dx, dy): its edges and centre to those of the plate and other objects */
function snapMove(b: Box, dx: number, dy: number, ids: string[]) {
  const tol = 6 / view.k;
  const xs: number[] = [], ys: number[] = [];
  // the plate without what is being moved (a shape must not snap to where it was)
  const pb = unionBox(design.objects.filter((o) => o.type === 'shape' && o.op === 'add' && !ids.includes(o.id)).map(aabb));
  if (pb) {
    const m = MARGIN + frameW();
    xs.push(pb[0], (pb[0] + pb[2]) / 2, pb[2], pb[0] + m, pb[2] - m);
    ys.push(pb[1], (pb[1] + pb[3]) / 2, pb[3], pb[1] + m, pb[3] - m);
  }
  for (const o of design.objects) {
    if (ids.includes(o.id) || (o.type === 'shape' && o.shape === 'contour')) continue;
    const a = aabb(o);
    xs.push(a[0], (a[0] + a[2]) / 2, a[2]);
    ys.push(a[1], (a[1] + a[3]) / 2, a[3]);
  }
  const best = (vals: number[], cands: number[]) => {
    let r: { d: number; at: number } | null = null;
    for (const v of vals)
      for (const c of cands) {
        const d = c - v;
        if (Math.abs(d) <= tol && (!r || Math.abs(d) < Math.abs(r.d))) r = { d, at: c };
      }
    return r;
  };
  const bx = best([b[0] + dx, (b[0] + b[2]) / 2 + dx, b[2] + dx], xs);
  const by = best([b[1] + dy, (b[1] + b[3]) / 2 + dy, b[3] + dy], ys);
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, gx: bx?.at, gy: by?.at };
}

function onUp() {
  if (!drag) return;
  const d = drag;
  drag = null;
  guides = [];
  if (d.mode === 'create') {
    const o = createFrom(d.t, drawBox(d.t, d.a, d.b, d.shift, d.alt));
    if (o) addObject(o, o.type === 'shape' && o.op === 'add');
    setTool(null);
    return;
  }
  if (d.mode === 'marquee') {
    const a = toMm(Math.min(d.x0, d.x1), Math.max(d.y0, d.y1)), b = toMm(Math.max(d.x0, d.x1), Math.min(d.y0, d.y1));
    if (Math.abs(d.x1 - d.x0) > 3 || Math.abs(d.y1 - d.y0) > 3) {
      const within = (o: DesignObj) => {
        if (o.type === 'shape' && o.shape === 'contour') return false;
        const q = aabb(o);
        return q[0] >= a[0] && q[2] <= b[0] && q[1] >= a[1] && q[3] <= b[1];
      };
      // a group only when it lies in the frame as a whole
      const inside = design.objects.filter((o) => within(o) && (!o.group || design.objects.filter((q) => q.group === o.group).every(within)));
      // the largest first: with a frame there is no order of clicks, and subtract cuts the second from the first
      const size = (o: DesignObj) => {
        const q = aabb(o);
        return (q[2] - q[0]) * (q[3] - q[1]);
      };
      inside.sort((p, q) => size(q) - size(p));
      sel = d.add ? [...new Set([...sel, ...inside.map((o) => o.id)])] : inside.map((o) => o.id);
      renderSide();
    }
  } else if ((d.mode === 'move' || d.mode === 'scale' || d.mode === 'rotate' || d.mode === 'mscale' || d.mode === 'mrotate') && d.moved) {
    hooks.changed(0);
    renderSide();
  }
  updateTools();
  draw();
}

function onWheel(e: WheelEvent) {
  if (!active) return;
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const [mx, my] = toMm(sx, sy);
  const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
  view.k = Math.min(80, Math.max(0.5, view.k * f));
  view.ox = sx - mx * view.k;
  view.oy = sy + my * view.k;
  userView = true;
  draw();
  updateTools();
}

// ---------- commands ----------
function addObject(o: DesignObj, under = false) {
  change(() => {
    if (under) design.objects.unshift(o);
    else design.objects.push(o);
    sel = [o.id];
    fontOpen = false;
    pickOpen = o.type === 'image' || (o.type === 'shape' && o.shape === 'symbol');
  });
  if (o.type === 'text') {
    const t = side.querySelector<HTMLTextAreaElement>('.ed-text');
    t?.focus();
    t?.select();
  }
}
/** effect of a new shape: on an existing plate it stands out, otherwise it is (part of) the plate */
function newShapeOp(cx: number, cy: number, w: number, h: number): Effect {
  if (laserMode()) return 'engrave';
  if (capMode()) return 'raised';
  const b = hasPlate() ? tag?.bounds ?? plateBox() : null;
  return b && cx - w / 2 >= b[0] && cx + w / 2 <= b[2] && cy - h / 2 >= b[1] && cy + h / 2 <= b[3] ? 'raised' : 'add';
}
/** how new text without a plate holds together: by itself with connected script, else on a line */
const newJoin = (font: string): TextObj['join'] => (hasPlate() ? undefined : fontDef(font).group === SCRIPT ? 'auto' : 'line');
/** a free place for a new object: the middle of the plate, a little below other new things */
function spot(): Pt {
  const b = plateBox() ?? contentBox();
  return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : [0, 0];
}
function addShape(kind: ShapeKind | 'circle') {
  const [x, y] = spot();
  const base = { id: newId('s'), type: 'shape' as const, x, y, rot: 0, op: newShapeOp(x, y, 30, 30) };
  let o: ShapeObj =
    kind === 'circle' ? { ...base, shape: 'ellipse', w: 30, h: 30 }
    : kind === 'rect' ? { ...base, shape: 'rect', w: 40, h: 20, radius: 3 }
    : kind === 'ellipse' ? { ...base, shape: 'ellipse', w: 40, h: 24 }
    : kind === 'polygon' ? { ...base, shape: 'polygon', w: 30, h: 30, sides: 6 }
    : kind === 'star' ? { ...base, shape: 'star', w: 30, h: 30, sides: 5, ratio: 0.5 }
    : { ...base, shape: 'symbol', w: 40, h: 0, image: 'symbol:herz', name: 'Herz' };
  // the lid is small: a third of it
  if (capMode()) o = { ...o, w: (o.w * 10) / 30, h: (o.h * 10) / 30 };
  addObject(o, o.op === 'add');
}
function addText() {
  const [x, y] = spot();
  const last = [...design.objects].reverse().find((o): o is TextObj => o.type === 'text');
  const font = last?.font ?? DEFAULT_FONT;
  addObject({ id: newId('t'), type: 'text', text: 'Text', font, spacing: 0, align: 'center', size: last ? Math.max(3, Math.round(last.size * 0.6)) : 6, x, y: y - (last ? last.size * 1.2 : 0), rot: 0, join: newJoin(font), op: laserMode() ? 'engrave' : undefined });
}
function addHole() {
  addObject({ id: newId('h'), type: 'shape', shape: 'ellipse', w: defaultLetterParams.holeDiameter, h: defaultLetterParams.holeDiameter, x: 0, y: 0, rot: 0, op: 'cut', side: 'left' });
}
function addRing() {
  addObject({ id: newId('r'), type: 'ring', d: defaultLetterParams.holeDiameter, x: 0, y: 0, rot: 0, side: design.objects.some((o) => o.type === 'ring' && o.side === 'left') ? 'right' : 'left' });
}
/** add the image (symbol, example, own image) that was picked in the "Bild …" list */
function addImage(image: string, name: string) {
  // beside the content (on the plate it would cover the text)
  const cb = unionBox(design.objects.filter((o) => o.type === 'text' || o.type === 'image').map(aabb));
  const h = cb ? Math.max(6, Math.min(20, (cb[3] - cb[1]) * 0.8)) : 12;
  const [x, y] = cb && !faceMode() ? [cb[2] + 2 + h / 2, (cb[1] + cb[3]) / 2] : spot();
  // alone it is a logo key ring (outline plate, lines raised); beside other things it stands out
  // (on the lid: always the lines – the lid is the plate)
  addObject({ id: newId('i'), type: 'image', image, name, h, x, y, rot: 0, op: laserMode() ? 'engrave' : design.objects.length || capMode() ? 'raised' : undefined });
}
function removeSelected() {
  if (!sel.length) return;
  change(() => {
    design.objects = design.objects.filter((o) => !sel.includes(o.id));
    sel = [];
  });
}
function duplicate() {
  const ss = selected().filter((o) => !(o.type === 'shape' && o.shape === 'contour'));
  if (!ss.length) return;
  change(() => {
    const groups = new Map<string, string>();
    const copies = ss.map((o) => {
      const c = { ...structuredClone(o), id: newId(o.id.slice(0, 1)) };
      if (c.group) {
        if (!groups.has(c.group)) groups.set(c.group, newId('g'));
        c.group = groups.get(c.group);
      }
      c.x += 5;
      c.y -= 5;
      release(c);
      return c;
    });
    design.objects.push(...copies);
    sel = copies.map((c) => c.id);
  });
}
/** objects that can be in a group: everything placed by hand (not what follows the content) */
const groupable = () => targets().filter(movable);
const canGroup = () => {
  const gs = groupable();
  return gs.length >= 2 && !(gs.every((o) => o.group && o.group === gs[0].group) && unitIds(gs[0]).length === gs.length);
};
const canUngroup = () => selected().some((o) => o.group);
function group() {
  if (!canGroup()) return;
  const gid = newId('g');
  change(() => {
    const gs = groupable();
    for (const o of gs) o.group = gid;
    sel = gs.map((o) => o.id);
  });
}
function ungroup() {
  if (!canUngroup()) return;
  change(() => {
    for (const o of selected()) delete o.group;
  });
}

function nudge(dx: number, dy: number) {
  const ss = selected().filter(movable);
  if (!ss.length) return;
  change(
    () => {
      for (const o of ss) {
        o.x = Math.round((o.x + dx) * 100) / 100;
        o.y = Math.round((o.y + dy) * 100) / 100;
        release(o);
      }
    },
    `nudge:${sel.join()}`,
    { delay: 200 },
  );
}

type AlignHow = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
type Move = { o: DesignObj; dx: number; dy: number };
const moves = (ms: Move[] | null) => (ms ?? []).filter((m) => Math.abs(m.dx) > 0.005 || Math.abs(m.dy) > 0.005);
/**
 * Align: one object to the plate (edges: inside the margin, so text keeps its distance to the
 * edge); several to their common box – or, with one plate shape among them, to that shape.
 */
function alignMoves(how: AlignHow): Move[] {
  const ss = selected();
  const plates = ss.filter((o) => o.type === 'shape' && o.op === 'add');
  const movers = (plates.length === 1 && ss.length > 1 ? ss.filter((o) => o !== plates[0]) : ss).filter(alignable);
  if (!movers.length) return [];
  let ref: Box | null;
  let inset = 0;
  if (ss.length === 1 || unitsOf(ss).length === 1) {
    // one object or one group: to the plate – the plate shapes that are not moved themselves
    const others = design.objects.filter((o) => o.type === 'shape' && o.op === 'add' && !movers.includes(o));
    if (!others.length) return [];
    // a plate that follows the content has nothing to align the content to
    const content = design.objects.filter((o) => o.type === 'text' || o.type === 'image');
    if (others.every(isAutoShape) && content.every((o) => movers.includes(o))) return [];
    const onlyPlates = movers.every((o) => o.type === 'shape' && o.op === 'add');
    return blockTo(movers, unionBox(others.map(aabb))!, onlyPlates ? 0 : MARGIN + frameW(), how);
  }
  if (plates.length === 1) {
    ref = aabb(plates[0]);
    inset = MARGIN + frameW();
  } else ref = unionBox(movers.map(aabb));
  if (!ref) return [];
  // several objects to their box: each on its own (a group as one); one object (or all to the plate): as a block
  const groups = unitsOf(ss).length > 1 && !(plates.length === 1) ? unitsOf(movers) : [movers];
  const out: Move[] = [];
  for (const grp of groups) {
    const b = unionBox(grp.map(aabb))!;
    let dx = 0, dy = 0;
    if (how === 'left') dx = ref[0] + inset - b[0];
    if (how === 'right') dx = ref[2] - inset - b[2];
    if (how === 'hcenter') dx = (ref[0] + ref[2]) / 2 - (b[0] + b[2]) / 2;
    if (how === 'bottom') dy = ref[1] + inset - b[1];
    if (how === 'top') dy = ref[3] - inset - b[3];
    if (how === 'vcenter') dy = (ref[1] + ref[3]) / 2 - (b[1] + b[3]) / 2;
    for (const o of grp) out.push({ o, dx, dy });
  }
  return moves(out);
}
function blockTo(grp: DesignObj[], ref: Box, inset: number, how: AlignHow): Move[] {
  const b = unionBox(grp.map(aabb))!;
  let dx = 0, dy = 0;
  if (how === 'left') dx = ref[0] + inset - b[0];
  if (how === 'right') dx = ref[2] - inset - b[2];
  if (how === 'hcenter') dx = (ref[0] + ref[2]) / 2 - (b[0] + b[2]) / 2;
  if (how === 'bottom') dy = ref[1] + inset - b[1];
  if (how === 'top') dy = ref[3] - inset - b[3];
  if (how === 'vcenter') dy = (ref[1] + ref[3]) / 2 - (b[1] + b[3]) / 2;
  return moves(grp.map((o) => ({ o, dx, dy })));
}
/** equal gaps between three or more objects (a group counts as one) */
function distributeMoves(axis: 'x' | 'y'): Move[] {
  const units = unitsOf(selected().filter(alignable));
  if (units.length < 3) return [];
  const i0 = axis === 'x' ? 0 : 1, i1 = axis === 'x' ? 2 : 3;
  const items = units.map((u) => ({ u, b: unionBox(u.map(aabb))! })).sort((a, b) => a.b[i0] - b.b[i0]);
  const total = items[items.length - 1].b[i1] - items[0].b[i0];
  const sizes = items.reduce((s, it) => s + it.b[i1] - it.b[i0], 0);
  const gap = (total - sizes) / (items.length - 1);
  const out: Move[] = [];
  let at = items[0].b[i1] + gap;
  for (const it of items.slice(1, -1)) {
    const d = at - it.b[i0];
    for (const o of it.u) out.push({ o, dx: axis === 'x' ? d : 0, dy: axis === 'y' ? d : 0 });
    at += it.b[i1] - it.b[i0] + gap;
  }
  return moves(out);
}
function applyMoves(ms: Move[]) {
  if (!ms.length) return;
  change(() => {
    for (const { o, dx, dy } of ms) {
      o.x += dx;
      o.y += dy;
      release(o);
    }
  });
}
const align = (how: AlignHow) => applyMoves(alignMoves(how));
/** "Mittig" (simple mode): both directions at once */
function centerMoves(): Move[] {
  const h = alignMoves('hcenter'), v = alignMoves('vcenter');
  const by = new Map<DesignObj, Move>();
  for (const m of [...h, ...v]) {
    const q = by.get(m.o);
    if (q) {
      q.dx += m.dx;
      q.dy += m.dy;
    } else by.set(m.o, { ...m });
  }
  return [...by.values()];
}
const distribute = (axis: 'x' | 'y') => applyMoves(distributeMoves(axis));


function currentTemplate(): Template | '' {
  const adds = design.objects.filter((o): o is ShapeObj => o.type === 'shape' && o.op === 'add');
  if (!adds.length && !design.objects.some((o) => o.type === 'image' && imageOp(o) === 'logo')) return 'none';
  if (adds.length !== 1) return '';
  const o = adds[0];
  if (o.shape === 'contour') return 'contour';
  if (o.shape === 'rect' && o.auto) return 'rect';
  if (o.shape === 'ellipse' && o.auto) return 'oval';
  if (o.shape === 'ellipse' && Math.abs(o.w - o.h) < 1e-6) return 'circle';
  if (o.shape === 'symbol' && o.image && SHAPE_SYMBOLS.includes(o.image)) return o.image as Template;
  return '';
}
/** the plate from a template; text, images, holes and rings stay */
export function applyTemplate(t: Template) {
  change(() => {
    const keep = design.objects.filter((o) => !(o.type === 'shape' && o.op === 'add'));
    const cb = unionBox(keep.filter((o) => o.type === 'text' || o.type === 'image').map(aabb));
    const [x, y] = cb ? [(cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2] : [0, 0];
    const base = { id: newId('p'), type: 'shape' as const, x, y, rot: 0, op: 'add' as const, margin: MARGIN };
    const fixed = t === 'circle' || t.startsWith('symbol:');
    if (t === 'none') {
      // without a plate: no ring (it needs one), logos stand as a whole, text holds together by itself
      design.objects = keep.filter((o) => o.type !== 'ring');
      for (const o of design.objects) {
        if (o.type === 'image' && imageOp(o) === 'logo') o.op = 'raised';
        if (o.type === 'text') o.fit = false;
      }
      sel = [];
      userView = false;
      return;
    }
    const plate: ShapeObj =
      t === 'contour' ? { ...base, shape: 'contour', auto: true, w: 1, h: 1 }
      : t === 'rect' ? { ...base, shape: 'rect', auto: true, radius: 4, w: 1, h: 1 }
      : t === 'oval' ? { ...base, shape: 'ellipse', auto: true, w: 1, h: 1 }
      : t === 'circle' ? { ...base, shape: 'ellipse', w: 50, h: 50 }
      : { ...base, shape: 'symbol', w: 55, h: 0, image: t, name: TEMPLATES.find(([id]) => id === t)?.[1] };
    for (const o of keep) {
      if (o.type === 'text' || o.type === 'image') o.fit = fixed;
      // ring and hole: on top of a round shape, at the left of a long one
      if (o.type === 'ring' || isHole(o)) (o as RingObj | ShapeObj).side = fixed ? 'top' : ((o as RingObj | ShapeObj).side ?? 'left');
    }
    design.objects = [plate, ...keep];
    sel = [];
    userView = false;
  });
}

// ---------- context menu ----------
let ctx: HTMLElement | null = null;
const ctxOpen = () => !!ctx && !ctx.hidden;
function closeCtx() {
  if (ctx) ctx.hidden = true;
}
const CTX_ITEMS: ([string, string, string] | null)[] = [
  ['dup', 'Verdoppeln', 'Strg+D'],
  ['del', 'Löschen', 'Entf'],
  null,
  ['group', 'Gruppieren', 'Strg+G'],
  ['ungroup', 'Gruppierung aufheben', 'Strg+U'],
  null,
  ['align', '', ''],
  null,
  ['all', 'Alles auswählen', 'Strg+A'],
];
function openCtx(x: number, y: number) {
  if (!ctx) {
    ctx = document.createElement('div');
    ctx.className = 'et-menu ed-ctx';
    ctx.setAttribute('role', 'menu');
    document.body.appendChild(ctx);
    ctx.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
      if (!b || b.disabled) return;
      closeCtx();
      run(b.dataset.a!);
    });
    ctx.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerdown', (e) => {
      if (ctxOpen() && !ctx!.contains(e.target as Node)) closeCtx();
    });
    window.addEventListener('blur', closeCtx);
    window.addEventListener('resize', closeCtx);
  }
  ctx.innerHTML = CTX_ITEMS.map((it) => {
    if (!it) return '<hr>';
    const [a, l, k] = it;
    if (a === 'align')
      return `<div class="ctx-row" title="Ausrichten">${(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'] as const).map((h) => `<button type="button" class="ico" data-a="align:${h}" ${enabled(`align:${h}`) ? '' : 'disabled'} aria-label="Ausrichten">${icon(h)}</button>`).join('')}</div>`;
    return `<button type="button" role="menuitem" data-a="${a}" ${enabled(a) ? '' : 'disabled'}><span>${l}</span><kbd>${k}</kbd></button>`;
  }).join('');
  ctx.hidden = false;
  const r = ctx.getBoundingClientRect();
  ctx.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
  ctx.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
}
function onContext(e: MouseEvent) {
  if (!active) return;
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const o = objectAt(toMm(e.clientX - r.left, e.clientY - r.top), 4 / view.k);
  // right click on an object outside the selection: select it (its group) first
  if (o && !sel.includes(o.id)) {
    sel = unitIds(o);
    fontOpen = pickOpen = false;
    renderSide();
    draw();
  }
  openCtx(e.clientX, e.clientY);
}

// ---------- keyboard ----------
function onKey(e: KeyboardEvent) {
  if (!active || document.querySelector('dialog[open]')) return;
  if (e.key === 'Alt') {
    const was = altDown;
    altDown = e.type === 'keydown';
    // Alt alone would move the focus to the browser menu
    if (canvas.matches(':hover')) e.preventDefault();
    if (was !== altDown) draw();
    return;
  }
  if (e.type === 'keydown' && ctxOpen()) {
    if (e.key === 'Escape') {
      closeCtx();
      return;
    }
  }
  if (e.key === ' ' && !typing(e)) {
    spaceDown = e.type === 'keydown';
    if (canvas.matches(':hover')) e.preventDefault();
    return;
  }
  if (e.type !== 'keydown') return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z' && !typing(e)) {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && e.key.toLowerCase() === 'y' && !typing(e)) {
    e.preventDefault();
    redo();
    return;
  }
  if (typing(e)) {
    // Esc leaves a field of the panel (a second Esc clears the selection)
    if (e.key === 'Escape' && side.contains(e.target as Node)) (e.target as HTMLElement).blur();
    return;
  }
  if (e.key === 'Escape') {
    if (drag) return;
    if (tool) {
      setTool(null);
      return;
    }
    if (addOpen || fontOpen || pickOpen) {
      closeMenus();
      fontOpen = pickOpen = false;
      renderSide();
      return;
    }
    if (sel.length) {
      sel = [];
      renderSide();
      draw();
    }
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    removeSelected();
    return;
  }
  if (mod && e.key.toLowerCase() === 'g') {
    e.preventDefault();
    if (e.shiftKey) ungroup();
    else group();
    return;
  }
  if (mod && e.key.toLowerCase() === 'u') {
    e.preventDefault();
    ungroup();
    return;
  }
  if (mod && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    duplicate();
    return;
  }
  if (mod && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    selectAll();
    return;
  }
  const step = e.shiftKey ? 0.1 : 1;
  const arrows: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (arrows[e.key] && sel.length) {
    e.preventDefault();
    nudge(...arrows[e.key]);
  }
}
/** keys belong to a text or number field (its own undo, arrows, delete) */
const typing = (e: Event) => {
  const t = e.target as HTMLElement;
  return t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(t.type)) || t.isContentEditable;
};

// ---------- toolbar ----------
const ICON: Record<string, string> = {
  left: '<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>',
  hcenter: '<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
  right: '<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>',
  top: '<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>',
  vcenter: '<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
  bottom: '<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>',
  distx: '<path d="M3 4v16M21 4v16"/><rect x="9" y="7" width="6" height="10" rx="1"/>',
  disty: '<path d="M4 3h16M4 21h16"/><rect x="7" y="9" width="10" height="6" rx="1"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  del: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  group: '<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 2.5"/><rect x="6.5" y="6.5" width="6" height="6" rx="1"/><circle cx="15" cy="15" r="3"/>',
  ungroup: '<rect x="3" y="3" width="8" height="8" rx="1"/><circle cx="16.5" cy="16.5" r="4"/><path d="M14 7h7M17.5 3.5v7" opacity=".0"/>',
  grid: '<path d="M3 9h18M3 15h18M9 3v18M15 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/>',
  union: '<path d="M12 6.8A6 6 0 0 1 12 17.2M12 6.8A6 6 0 0 0 12 17.2" stroke-dasharray="2 2.2" opacity=".55"/><path d="M12 6.8A6 6 0 1 0 12 17.2A6 6 0 1 0 12 6.8Z" fill="currentColor" fill-opacity=".22"/>',
  subtract: '<circle cx="15" cy="12" r="6" stroke-dasharray="2 2.2" opacity=".55"/><path d="M12 6.8A6 6 0 1 0 12 17.2A6 6 0 0 1 12 6.8Z" fill="currentColor" fill-opacity=".22"/>',
  intersect: '<circle cx="9" cy="12" r="6" stroke-dasharray="2 2.2" opacity=".55"/><circle cx="15" cy="12" r="6" stroke-dasharray="2 2.2" opacity=".55"/><path d="M12 6.8A6 6 0 0 1 12 17.2A6 6 0 0 1 12 6.8Z" fill="currentColor" fill-opacity=".3"/>',
};
const icon = (n: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

const ALIGN_LABEL: Record<AlignHow, string> = { left: 'Links', hcenter: 'Mittig (waagrecht)', right: 'Rechts', top: 'Oben', vcenter: 'Mittig (senkrecht)', bottom: 'Unten' };
function buildTools() {
  tools.innerHTML = `
    <div class="et-group">
      <button type="button" class="ico" data-a="undo" title="Rückgängig (Strg+Z)">${icon('undo')}</button>
      <button type="button" class="ico" data-a="redo" title="Wiederholen (Strg+Y)">${icon('redo')}</button>
    </div>
    <div class="et-group">
      <button type="button" class="ico" data-a="group" title="Gruppieren (Strg+G) – wird gemeinsam gewählt, verschoben und skaliert">${icon('group')}</button>
      <button type="button" class="ico" data-a="ungroup" title="Gruppierung aufheben (Strg+U)">${icon('ungroup')}</button>
    </div>
    <div class="et-group et-wrap">
      <button type="button" data-a="alignmenu" aria-haspopup="menu" title="Ausrichten und verteilen – ein Element an der Platte, mehrere aneinander">${icon('hcenter')}<span>Ausrichten</span></button>
      <div class="et-menu" role="menu" hidden>
        ${(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'] as const).map((a) => `<button type="button" role="menuitem" data-a="align:${a}">${icon(a)}<span>${ALIGN_LABEL[a]}</span></button>`).join('')}
        <hr>
        <button type="button" role="menuitem" data-a="dist:x">${icon('distx')}<span>Waagrecht verteilen</span></button>
        <button type="button" role="menuitem" data-a="dist:y">${icon('disty')}<span>Senkrecht verteilen</span></button>
      </div>
      <button type="button" data-a="center" title="Auswahl mittig auf die Platte setzen">${icon('vcenter')}<span>Mittig</span></button>
    </div>
    <div class="et-group">
      <button type="button" class="ico" data-a="del" title="Löschen (Entf)">${icon('del')}</button>
      <button type="button" class="ico" data-a="fit" title="Ansicht einpassen">${icon('fit')}</button>
    </div>`;
  tools.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
    if (!b || b.disabled) return;
    const a = b.dataset.a!;
    if (a === 'alignmenu') {
      addOpen = !addOpen;
      if (addOpen) updateTools();
      tools.querySelector<HTMLElement>('.et-menu')!.hidden = !addOpen;
      return;
    }
    closeMenus();
    run(a);
  });
}
/** one command of the toolbar or the context menu */
function run(a: string) {
  if (!enabled(a)) return;
  if (a === 'text') addText();
  else if (a.startsWith('add:')) addShape(a.slice(4) as ShapeKind | 'circle');
  else if (a === 'hole') addHole();
  else if (a === 'ring') addRing();
  else if (a === 'undo') undo();
  else if (a === 'redo') redo();
  else if (a.startsWith('align:')) align(a.slice(6) as AlignHow);
  else if (a === 'dist:x') distribute('x');
  else if (a === 'dist:y') distribute('y');
  else if (a === 'group') group();
  else if (a === 'ungroup') ungroup();
  else if (a === 'dup') duplicate();
  else if (a === 'del') removeSelected();
  else if (a === 'all') selectAll();
  else if (a === 'center') applyMoves(centerMoves());
  else if (a === 'fit') {
    userView = false;
    fitView();
    draw();
    updateTools();
  }
}
/** does the command make sense now? (greyed out otherwise) */
function enabled(a: string): boolean {
  if (a.startsWith('align:')) return alignMoves(a.slice(6) as AlignHow).length > 0;
  switch (a) {
    case 'undo': return past.length > 0;
    case 'redo': return future.length > 0;
    case 'dist:x': return distributeMoves('x').length > 0;
    case 'dist:y': return distributeMoves('y').length > 0;
    case 'group': return canGroup();
    case 'ungroup': return canUngroup();
    case 'dup': return targets().length > 0;
    case 'del': return sel.length > 0;
    case 'center': return centerMoves().length > 0;
    case 'all': return design.objects.some((o) => !(o.type === 'shape' && o.shape === 'contour') && !sel.includes(o.id));
    case 'fit': return userView;
    case 'alignmenu': return ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].some((h) => alignMoves(h as AlignHow).length > 0) || distributeMoves('x').length > 0 || distributeMoves('y').length > 0;
    default: return true;
  }
}
function selectAll() {
  sel = design.objects.filter((o) => !(o.type === 'shape' && o.shape === 'contour')).map((o) => o.id);
  renderSide();
  draw();
}
function closeMenus() {
  addOpen = false;
  const m = tools?.querySelector<HTMLElement>('.et-menu');
  if (m) m.hidden = true;
}
function updateTools() {
  if (!tools) return;
  const set = (a: string, on: boolean) => {
    const b = tools.querySelector<HTMLButtonElement>(`[data-a="${a}"]`);
    if (b) b.disabled = !on;
  };
  tools.querySelectorAll<HTMLButtonElement>('button[data-a]').forEach((b) => {
    const a = b.dataset.a!;
    if (a.startsWith('add:')) return;
    set(a, enabled(a));
  });
  renderNum();
}

// ---------- size and rotation of the selection (right panel) ----------
const anchor: [number, number] = [0, 0]; // sizes change about the middle of the selection
let lockRatio = true;
const LOCK_ON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const LOCK_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>';
const numEl = (c: string) => side.querySelector<HTMLInputElement>(`.ed-size .${c}`)!;
/** what the bar may change for the current selection */
function numInfo() {
  const ts = targets();
  const box = selBox();
  const single = ts.length === 1 ? ts[0] : null;
  return {
    ts,
    box,
    single,
    move: ts.some(movable),
    size: !!box && !(single?.type === 'ring') && (ts.some(movable) || (!!single && single.type === 'shape')),
    rot: !!single ? single.type !== 'ring' && !isHole(single) && movable(single) : ts.some((o) => movable(o)),
    forcedLock: !canStretch(ts) || (!!single && isHole(single)),
  };
}
/** the size section of the panel (B × H, lock, rotation) */
function sizeFields(): string {
  return `<div class="ed-size" role="group" aria-label="Größe und Drehung">
    <label title="Breite">B<input type="number" class="en-w" step="0.5" min="0.5"></label>
    <button type="button" class="en-lock" title="Seitenverhältnis beibehalten"></button>
    <label title="Höhe">H<input type="number" class="en-h" step="0.5" min="0.5"></label>
    <span class="unit">mm</span>
    <label title="Drehung (mehrere Elemente: um diesen Winkel drehen)">∠<input type="number" class="en-rot" step="1"><span class="unit">°</span></label>
  </div>`;
}
function renderNum() {
  if (!side) return;
  const bar = side.querySelector<HTMLElement>('.ed-size');
  if (!bar) return;
  const n = numInfo();
  const focus = document.activeElement;
  const setV = (c: string, v: number | null, on: boolean) => {
    const el = numEl(c);
    el.disabled = !on;
    if (focus === el) return;
    el.value = v === null || !on ? '' : String(Math.round(v * 10) / 10);
  };
  const b = n.box;
  const w = b ? b[2] - b[0] : 0, h = b ? b[3] - b[1] : 0;
  const px = b ? (b[0] + b[2]) / 2 + (anchor[0] * w) / 2 : null, py = b ? (b[1] + b[3]) / 2 + (anchor[1] * h) / 2 : null;
  void px;
  void py;
  setV('en-w', b ? w : null, n.size);
  setV('en-h', b ? h : null, n.size);
  setV('en-rot', n.single ? n.single.rot : 0, n.rot);
  const lock = bar.querySelector<HTMLButtonElement>('.en-lock')!;
  const locked = lockRatio || n.forcedLock;
  lock.innerHTML = locked ? LOCK_ON : LOCK_OFF;
  lock.classList.toggle('on', locked);
  lock.disabled = !n.size || n.forcedLock;
  lock.title = n.forcedLock && n.size ? 'Seitenverhältnis bleibt – Text, Bilder und gedrehte Formen werden nicht verzerrt' : locked ? 'Seitenverhältnis beibehalten (an)' : 'Seitenverhältnis beibehalten (aus)';
}
function wireNum() {
  const bar = side.querySelector<HTMLElement>('.ed-size');
  if (!bar) return;
  bar.querySelector('.en-lock')!.addEventListener('click', () => {
    lockRatio = !lockRatio;
    renderNum();
  });
  for (const c of ['en-w', 'en-h', 'en-rot']) {
    const el = numEl(c);
    el.addEventListener('change', () => {
      const v = Number(el.value.replace(',', '.'));
      if (el.value === '' || !Number.isFinite(v)) return renderNum();
      applyNum(c, v);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') el.blur();
      if (e.key === 'Escape') {
        el.blur();
        renderNum();
      }
    });
  }
}
function applyNum(field: string, v: number) {
  const n = numInfo();
  const b = n.box;
  if (!b) return;
  const w = b[2] - b[0], h = b[3] - b[1];
  const ax = (b[0] + b[2]) / 2 + (anchor[0] * w) / 2, ay = (b[1] + b[3]) / 2 + (anchor[1] * h) / 2;
  change(() => {
    if (field === 'en-x' || field === 'en-y') {
      const dx = field === 'en-x' ? v - ax : 0, dy = field === 'en-y' ? v - ay : 0;
      for (const o of n.ts.filter(movable)) {
        o.x += dx;
        o.y += dy;
        release(o);
      }
    } else if (field === 'en-w' || field === 'en-h') {
      if (v < 0.5) return;
      const s0 = n.single;
      if (s0 && isHole(s0) && s0.type === 'shape') {
        s0.w = s0.h = v;
        return;
      }
      // a single plate that follows the content: set by hand from now on
      if (s0 && s0.type === 'shape' && s0.auto) release(s0);
      const f = field === 'en-w' ? v / w : v / h;
      const locked = lockRatio || n.forcedLock;
      const fx = field === 'en-w' || locked ? f : 1, fy = field === 'en-h' || locked ? f : 1;
      const objs = n.ts;
      scaleObjects(objs, objs.map((o) => structuredClone(o)), ax, ay, fx, fy);
    } else if (field === 'en-rot') {
      if (n.single) {
        n.single.rot = Math.round(((((v + 180) % 360) + 360) % 360 - 180) * 10) / 10;
        release(n.single);
      } else {
        const objs = n.ts;
        rotateObjects(objs, objs.map((o) => structuredClone(o)), (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, v);
      }
    }
  });
}

// ---------- side panel ----------
const opt = (pairs: [string, string][], v: string) => pairs.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
const num = (cls: string, label: string, value: number, min: number, max: number, step: number, unit = 'mm', title = '') =>
  `<div class="lt-row"${title ? ` title="${esc(title)}"` : ''}><span class="lbl">${label}</span><span class="num"><input type="number" class="${cls}" min="${min}" max="${max}" step="${step}" value="${Math.round(value * 100) / 100}" aria-label="${label}"><span class="unit">${unit}</span></span></div>`;

const capMode = () => !!design.cap;
const laserMode = () => !!design.laser;
/** a fixed face (bottle cap, laser piece): no plate to choose, the objects are the content */
const faceMode = () => capMode() || laserMode();
const hasPlate = () => faceMode() || design.objects.some((o) => (o.type === 'shape' && o.op === 'add') || (o.type === 'image' && imageOp(o) === 'logo'));
const partTitle = () => design.title ?? 'Teil';
/** segmented choice: [value, label, why it is off] */
const seg = (cls: string, items: [string, string, string?][], v: string, label = '') =>
  `<span class="seg2 ${cls}" role="group"${label ? ` aria-label="${esc(label)}"` : ''}>${items.map(([k, l, off]) => `<button type="button" data-v="${k}" class="${k === v ? 'on' : ''}" ${off ? `disabled title="${esc(off)}"` : ''}>${esc(l)}</button>`).join('')}</span>`;
const EFFECT_HINT: Record<ImageEffect, string> = {
  add: 'Gehört zur Grundplatte.',
  raised: 'Steht auf der Platte.',
  engrave: 'Wird in die Platte eingesenkt.',
  cut: 'Geht durch alles (Schablone, Durchbruch).',
  logo: 'Der Umriss wird Platte, die Linien stehen erhaben.',
};
const FOOT_TXT = '3 mm hoch, 4 mm Rand';
const LASER_LABEL = { engrave: 'Gravur', cut: 'Durch' } as const;

export function renderSide() {
  if (!active || !side) return;
  const ss = selected();
  const h: string[] = [];
  if (!ss.length) {
    // nothing selected: the part itself
    const tpl = currentTemplate();
    const plate = hasPlate();
    const standing = !!design.stand;
    h.push(`<div class="ed-sec"><div class="ed-title">${esc(partTitle())}</div>`);
    if (design.laser) {
      h.push('</div>');
      h.push('<small class="hint fixed">Außenseite des Teils. Ausschnitte nicht im roten Rand.</small>');
    } else if (design.cap) {
      const c = design.cap;
      h.push('</div>');
      h.push(`<small class="hint fixed">Kreis Ø ${fmt(c.d)} mm – was übersteht, fällt weg.</small>`);
    } else {
    if (standing) {
      const a = design.stand!.angle;
      h.push(`<div class="lt-row"><span class="lbl">Stellung</span>${seg('ed-stand', [['90', 'senkrecht'], ['tilt', 'schräg']], a >= 89.5 ? '90' : 'tilt', 'Stellung')}</div>`);
      if (a < 89.5) h.push(num('ed-angle', 'Winkel', a, 45, 85, 5, '°', 'Neigung zum Tisch – ab 45° ohne Stützen druckbar'));
    } else
      h.push(`<div class="lt-row"><span class="lbl">Platte</span><select class="ed-tpl" aria-label="Grundplatte">${tpl ? '' : '<option value="" selected>eigene Form</option>'}${opt(TEMPLATES.map(([k, l]) => [k, l]), tpl)}</select></div>`);
    if (tag?.bounds)
      h.push(`<div class="ed-total" title="Größe des fertigen Teils – eintippen skaliert alles (Rand, Loch und Öse bleiben gleich)">${num('ed-tw', 'Breite', Math.round((tag.bounds[2] - tag.bounds[0]) * 10) / 10, 5, 400, 0.5) + num('ed-th', 'Höhe', Math.round((tag.bounds[3] - tag.bounds[1]) * 10) / 10, 5, 400, 0.5)}</div>`);
    const raise = design.raise ?? RAISE;
    h.push(num('ed-thick', standing ? 'Tiefe' : 'Dicke', design.thickness, 1, 40, 0.5, 'mm', standing ? 'Wie dick die stehende Schrift ist (von vorne nach hinten)' : 'Gesamtdicke des Teils'));
    if (plate && !standing) {
      h.push(num('ed-raise', 'Erhaben', raise, 0.4, 5, 0.1, 'mm', 'Wie hoch Schrift und erhabene Formen über der Platte stehen – auch die Tiefe von „Vertieft“'));
      h.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="ed-frame" ${design.frame ? 'checked' : ''}><span>Erhabener Rahmen</span></label></div>`);
    }
    h.push('</div>');
    h.push(`<small class="hint fixed">${standing
      ? `Fuß ${FOOT_TXT}, in einem Stück gedruckt.`
      : plate ? `Platte ${fmt(Math.max(0.6, design.thickness - raise))} mm, Erhabenes ${fmt(raise)} mm darüber${design.objects.some((o) => o.type === 'ring') ? ', Öse flach wie die Platte' : ''}.`
      : 'Ohne Platte: die Schrift ist das ganze Teil.'}</small>`);
    }
  } else {
    h.push(`<button type="button" class="link ed-back" title="Auswahl aufheben (Esc)">← ${esc(partTitle())}</button>`);
    h.push('<div class="ed-sec ed-selsec">');
    if (ss.length > 1) {
      h.push(`<div class="ed-title">${ss.length} Elemente</div>`);
      h.push(`<div class="ed-sub">Größe</div>${sizeFields()}`);
    } else h.push(propsOf(ss[0]));
    h.push('</div>');
  }
  // a field being typed in keeps focus and cursor when the panel is drawn again
  const focused = document.activeElement;
  const keep = focused && side.contains(focused) && (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement)
    ? { cls: [...focused.classList].find((c) => c.startsWith('ed-') || c.startsWith('en-')), a: focused.selectionStart, b: focused.selectionEnd }
    : null;
  side.innerHTML = h.join('');
  wireSide(ss.length === 1 ? ss[0] : null);
  wireNum();
  renderNum();
  if (keep?.cls) {
    const el = side.querySelector<HTMLInputElement | HTMLTextAreaElement>(`.${keep.cls}`);
    el?.focus();
    try {
      if (el && keep.a !== null) el.setSelectionRange(keep.a, keep.b);
    } catch {
      /* number fields have no selection */
    }
  }
  renderAdd();
  updateTools();
}

// ---------- left panel: adding (tiles) and the list of elements ----------
type Tile = DrawTool | 'image';
const TICON: Record<Tile, string> = {
  text: '<path d="M5 6h14M12 6v13"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="2"/>',
  poly: '<path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z"/>',
  star: '<path d="M12 3.5l2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.6-4.1 6.1-.6z"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
  hole: '<circle cx="12" cy="12" r="6.5" stroke-dasharray="3 2.5"/>',
  ring: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.5"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 16l5-5 4 4 3-3 5 5"/>',
  qr: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 19h1M19 14h1"/>',
};
const ticon = (t: Tile, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TICON[t]}</svg>`;
const TILES: [Tile, string][] = [['text', 'Text'], ['circle', 'Kreis'], ['rect', 'Rechteck'], ['poly', 'Vieleck'], ['star', 'Stern'], ['heart', 'Herz'], ['hole', 'Loch'], ['ring', 'Öse'], ['qr', 'QR-Code'], ['image', 'Bild …']];
/** the "Bild …" tile: the list of symbols and images is open (nothing is added until one is picked) */
let addPickOpen = false;
/** why a tile cannot be used now ('' = it can) */
const tileOff = (t: Tile) =>
  t !== 'ring' ? '' : design.stand ? 'Ein Aufsteller hat keine Öse – für ein Loch die Kachel „Loch“' : hasPlate() ? '' : 'Eine Öse braucht eine Platte – rechts beim Teil eine Platte wählen, oder ein Loch setzen';
let listOpen = true;

const effectOf = (o: DesignObj): string =>
  laserMode() ? LASER_LABEL[laserOp(o)] : capMode() ? CAP_STYLE_LABEL[capStyleOf(design, o)] : o.type === 'ring' ? 'flach' : o.type === 'text' ? EFFECT_LABEL[textOp(o)] : o.type === 'image' ? EFFECT_LABEL[imageOp(o)] : isHole(o) ? (o.depth === 'top' ? 'Loch oben' : 'Loch') : EFFECT_LABEL[o.op];
function listRows(): { html: string; count: number } {
  const item = (o: DesignObj, sub = false) => `<li${sub ? ' class="sub"' : ''}><button type="button" data-id="${o.id}" class="${sel.includes(o.id) ? 'on' : ''}">${esc(objLabel(o))}<small>${effectOf(o)}</small></button></li>`;
  const ordered = [...design.objects].map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || b.i - a.i).map(({ o }) => o);
  const shown = new Set<string>();
  const rows: string[] = [];
  for (const o of ordered) {
    if (!o.group) {
      rows.push(item(o));
      continue;
    }
    if (shown.has(o.group)) continue;
    shown.add(o.group);
    const members = ordered.filter((q) => q.group === o.group);
    const all = members.every((q) => sel.includes(q.id));
    rows.push(`<li><button type="button" data-group="${o.group}" class="grp${all ? ' on' : ''}" title="Klick wählt die Gruppe, ein Klick auf ein Element darunter nur dieses">Gruppe<small>${members.length} Elemente</small></button></li>`);
    rows.push(...members.map((q) => item(q, true)));
  }
  return { html: rows.join(''), count: design.objects.length };
}
function toolHint(): string {
  if (!tool) return 'Kachel wählen, dann auf die Fläche klicken oder die Form aufziehen.';
  if (tool === 'text') return 'Text: auf die Fläche klicken, wo er hin soll. Esc bricht ab.';
  if (tool === 'ring') return 'Öse: an den Rand klicken – sie setzt sich an die nächste Kante. Esc bricht ab.';
  return `${TOOL_LABEL[tool]}: auf die Fläche klicken oder in deiner Größe aufziehen${SQUARE.includes(tool) ? '' : ' (Umschalt: gleich breit wie hoch)'}. Esc bricht ab.`;
}
export function renderAdd() {
  if (!addHost || !active) return;
  const { html, count } = listRows();
  addHost.className = 'addbar simple';
  addHost.innerHTML = `<div class="add-title">Hinzufügen</div>
    <div class="tiles">${TILES.filter(([t]) => !faceMode() || (t !== 'hole' && t !== 'ring')).map(([t, l]) => {
      const off = tileOff(t);
      const on = tool === t || (t === 'image' && addPickOpen);
      return `<button type="button" data-tool="${t}" class="${on ? 'on' : ''}" ${t === 'image' ? `aria-expanded="${addPickOpen}"` : ''} ${off ? `disabled title="${esc(off)}"` : ''}>${ticon(t)}<span>${l}</span></button>`;
    }).join('')}</div>
    ${addPickOpen ? '<div class="add-pick"></div>' : ''}
    <p class="add-hint">${addPickOpen ? 'Symbol oder Bild wählen – es kommt auf die Fläche.' : toolHint()}</p>
    <button type="button" class="add-title add-toggle" aria-expanded="${listOpen}">${listOpen ? '▾' : '▸'} Elemente (<span class="ed-count">${count}</span>)</button>
    ${listOpen ? `<ul class="ed-list">${html}</ul>` : ''}`;
  const pick = addHost.querySelector<HTMLElement>('.add-pick');
  if (pick)
    renderImagePicker(pick, {
      layout: 'list',
      upload: true,
      onPick: (e) => {
        addPickOpen = false;
        addImage(e.id, e.name);
        // just picked: the list on the right stays closed
        pickOpen = false;
        renderSide();
        renderAdd();
      },
    });
}
function wireAdd() {
  addHost.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const b = el.closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.dataset.tool) {
      const t = b.dataset.tool as Tile;
      if (t === 'image') {
        // open the list (a second click closes it); only picking adds something
        setTool(null);
        addPickOpen = !addPickOpen;
        return renderAdd();
      }
      addPickOpen = false;
      // a second click puts the tool away
      return setTool(tool === t ? null : t);
    }
    if (b.classList.contains('add-toggle')) {
      listOpen = !listOpen;
      return renderAdd();
    }
    if (b.closest('.ed-list')) {
      const add = (e as MouseEvent).shiftKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey;
      // a group row picks the group; an object row only that object (also inside a group)
      const ids = b.dataset.group ? design.objects.filter((o) => o.group === b.dataset.group).map((o) => o.id) : [b.dataset.id!];
      const allIn = ids.every((id) => sel.includes(id));
      sel = add ? (allIn ? sel.filter((x) => !ids.includes(x)) : [...sel, ...ids.filter((id) => !sel.includes(id))]) : ids;
      fontOpen = pickOpen = false;
      renderSide();
      draw();
    }
  });
}

function propsOf(o: DesignObj): string {
  const h: string[] = [];
  const plate = hasPlate();
  const fixedPlate = faceMode() || design.objects.some((q) => q.type === 'shape' && q.op === 'add' && !isAutoShape(q));
  const noPlate = 'Braucht eine Platte – beim Teil (← zurück) eine Platte wählen';
  h.push(`<div class="ed-title">${esc(objLabel(o))}<span class="ed-acts">${o.type === 'shape' && o.shape === 'contour' ? '' : '<button type="button" class="link ed-dup" title="Verdoppeln (Strg+D)">verdoppeln</button>'}<button type="button" class="link ed-del" title="Löschen (Entf)">löschen</button></span></div>`);
  // the effect: what the element does to the part
  const capStyle = capStyleOf(design, o);
  const effect = (items: ImageEffect[], v: ImageEffect) => laserMode() ?
    `<div class="lt-row ed-effect"><span class="lbl">Wirkung</span>${seg('ed-op', [['engrave', LASER_LABEL.engrave], ['cut', LASER_LABEL.cut]], laserOp(o), 'Wirkung')}</div>` : capMode() ?
    `<div class="lt-row ed-effect"><span class="lbl">Wirkung</span>${seg('ed-capstyle', [['flush', CAP_STYLE_LABEL.flush], ['raised', CAP_STYLE_LABEL.raised]], capStyle, 'Wirkung')}</div>
    <small class="hint ed-ophint">${capStyle === 'flush'
      ? `${fmt(CAP.depth)} mm tief, glatt mit dem Deckel.`
      : `${fmt(CAP.depth)} mm erhaben, mit Graben rundherum.`}</small>` :
    `<div class="lt-row ed-effect"><span class="lbl">Wirkung</span>${seg('ed-op', items.map((k): [string, string, string?] => [k, EFFECT_LABEL[k], (k === 'engrave' || k === 'cut') && !plate ? noPlate : undefined]), v, 'Wirkung')}</div>
    <small class="hint ed-ophint">${EFFECT_HINT[v]}</small>`;
  if (o.type === 'text') {
    const f = fontDef(o.font);
    h.push(`<textarea class="lt-text ed-text" rows="${Math.min(4, Math.max(1, o.text.split('\n').length))}" placeholder="Text – Enter für eine neue Zeile" aria-label="Text">${esc(o.text)}</textarea>`);
    h.push(`<div class="lt-row"><span class="lbl">Schrift</span><button type="button" class="lt-font ed-font" aria-expanded="${fontOpen}" style="font-family:'${f.family}'">${esc(f.label)}</button></div><div class="ed-fontlist" ${fontOpen ? '' : 'hidden'}></div>`);
    // without a plate the text is the part: there is nothing to engrave into or cut through
    if (!design.stand && plate) h.push(effect(['raised', 'engrave', 'cut'], textOp(o)));
    // without a plate the letters must hold together
    if (!plate && !design.stand && textOp(o) === 'raised') {
      const script = f.group === SCRIPT;
      const v = o.join === 'line' || !script ? 'line' : 'auto';
      h.push(`<div class="lt-row"><span class="lbl">Verbinden</span>${seg('ed-join', [['auto', 'Automatisch', script ? undefined : 'Nur mit Schreibschrift – andere Schriften hängen nicht von selbst zusammen'], ['line', 'Auf Linie']], v, 'Verbinden')}</div>
        <small class="hint">${v === 'line' ? 'Eine Linie unten hält alles zusammen.' : 'Die Buchstaben werden verbunden.'}</small>`);
    }
    h.push(`<div class="ed-sub">Größe</div>${sizeFields()}`);
    if (o.text.includes('\n')) h.push(`<div class="lt-row"><span class="lbl">Zeilen</span>${seg('ed-align', [['left', 'links'], ['center', 'mittig'], ['right', 'rechts']], o.align)}</div>`);
    if (f.group === SCRIPT) h.push(num('ed-spacing', 'Abstand', o.spacing, -30, 100, 1, '%', 'Abstand zwischen den Buchstaben in % der Schriftgröße'));
    if (fixedPlate) h.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="ed-fit" ${o.fit ? 'checked' : ''}><span>${capMode() ? 'In den Kreis einpassen' : laserMode() ? 'In das Teil einpassen' : 'In die Form einpassen'} (so groß wie möglich)</span></label></div>`);
  } else if (o.type === 'image') {
    const e = imageEntry(o.image);
    h.push(`<div class="lt-row"><span class="lbl">Bild</span><button type="button" class="lt-img ed-pick" aria-expanded="${pickOpen}">${e ? '<img class="lt-thumb" alt="">' : ''}<span>${esc(e ? e.name : `${o.name} (fehlt)`)}</span><span class="lt-caret">▾</span></button></div><div class="ed-picklist" ${pickOpen ? '' : 'hidden'}></div>`);
    if (e) h.push('<div class="lt-row"><span class="lbl"></span><button type="button" class="link ed-imgedit">Bild bearbeiten …</button></div>');
    if (!design.stand) h.push(effect(['logo', 'raised', 'engrave', 'cut'], imageOp(o)));
    h.push(`<div class="ed-sub">Größe</div>${sizeFields()}`);
    if (fixedPlate) h.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="ed-fit" ${o.fit ? 'checked' : ''}><span>${capMode() ? 'In den Kreis einpassen' : laserMode() ? 'In das Teil einpassen' : 'In die Form einpassen'}</span></label></div>`);
  } else if (o.type === 'ring') {
    h.push(num('ed-d', 'Loch Ø', o.d, 2, 15, 0.5, 'mm', '6 mm passt für Schlüsselringe, größer für einen Karabiner'));
    h.push(`<div class="lt-row"><span class="lbl">Position</span><select class="ed-side">${opt([['left', 'links, mittig'], ['top', 'oben, mittig'], ['right', 'rechts, mittig'], ['', 'frei (ziehen)']], o.side ?? '')}</select></div>`);
  } else if (isHole(o)) {
    h.push(num('ed-d', 'Durchmesser', o.w, 1, 60, 0.5));
    if (plate && !design.stand) h.push(`<div class="lt-row"><span class="lbl">Tiefe</span>${seg('ed-depth', [['all', 'durch alles'], ['top', 'nur Oberschicht']], o.depth ?? 'all', 'Tiefe')}</div>`);
    h.push(`<div class="lt-row"><span class="lbl">Position</span><select class="ed-side">${opt([['left', 'links neben dem Inhalt'], ['top', 'oben'], ['right', 'rechts'], ['', 'frei (ziehen)']], o.side ?? '')}</select></div>`);
  } else if (o.type === 'shape') {
    if (o.shape !== 'contour' && !design.stand) h.push(effect(o.shape === 'qr' ? ['raised', 'engrave', 'cut'] : ['add', 'raised', 'engrave', 'cut'], o.op));
    if (o.shape === 'qr') {
      const wifi = parseWifi(o.qr ?? '');
      h.push(`<div class="lt-row"><span class="lbl">Inhalt</span>${seg('ed-qrmode', [['text', 'Link / Text'], ['wifi', 'WLAN']], wifi ? 'wifi' : 'text', 'Inhalt')}</div>`);
      if (wifi)
        h.push(`<input type="text" class="lt-text ed-ssid" value="${esc(wifi.ssid)}" placeholder="Netzwerk" aria-label="Netzwerk" autocomplete="off"><input type="text" class="lt-text ed-pass" value="${esc(wifi.pass)}" placeholder="Passwort" aria-label="Passwort" autocomplete="off">`);
      else h.push(`<textarea class="lt-text ed-qr" rows="2" placeholder="https://…" aria-label="Inhalt des QR-Codes">${esc(o.qr ?? '')}</textarea>`);
    }
    if (o.shape === 'symbol') {
      const e = imageEntry(o.image);
      h.push(`<div class="lt-row"><span class="lbl">Symbol</span><button type="button" class="lt-shape ed-pick" aria-expanded="${pickOpen}">${e ? '<img class="lt-thumb" alt="">' : ''}<span>${esc(e ? e.name : 'wählen')}</span><span class="lt-caret">▾</span></button></div><div class="ed-picklist" ${pickOpen ? '' : 'hidden'}></div>`);
    }
    if (o.shape !== 'contour' && !isAutoShape(o)) h.push(`<div class="ed-sub">Größe</div>${sizeFields()}`);
    if (o.op === 'add' && o.shape !== 'contour' && o.shape !== 'qr' && !faceMode())
      h.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="ed-auto" ${o.auto ? 'checked' : ''}><span>Wächst mit dem Inhalt</span></label></div>`);
    if (isAutoShape(o)) h.push(num('ed-margin', 'Rand', o.margin ?? MARGIN, 0.5, 20, 0.5, 'mm', 'Abstand der Form zu Schrift und Bildern'));
    if (o.shape === 'rect') h.push(num('ed-radius', 'Eckradius', o.radius ?? 0, 0, 100, 0.5));
    if (o.shape === 'polygon' || o.shape === 'star') h.push(`<div class="lt-row"><span class="lbl">Form</span>${seg('ed-pstar', [['polygon', 'Vieleck'], ['star', 'Stern']], o.shape)}</div>`);
    if (o.shape === 'polygon') h.push(num('ed-sides', 'Ecken', o.sides ?? 6, 3, 24, 1, ''));
    if (o.shape === 'star') h.push(num('ed-sides', 'Zacken', o.sides ?? 5, 3, 24, 1, ''), num('ed-ratio', 'Innen', Math.round((o.ratio ?? 0.5) * 100), 10, 90, 5, '%', 'Innerer Radius im Verhältnis zum äußeren'));
  }
  return h.join('');
}

function wireSide(o: DesignObj | null) {
  const on = <T extends HTMLElement>(sel: string, ev: string, fn: (el: T, e: Event) => void) => {
    side.querySelectorAll<T>(sel).forEach((el) => el.addEventListener(ev, (e) => fn(el, e)));
  };
  on<HTMLSelectElement>('.ed-tpl', 'change', (el) => el.value && applyTemplate(el.value as Template));
  on<HTMLInputElement>('.ed-frame', 'change', (el) => change(() => (design.frame = el.checked), '', { side: false }));
  on<HTMLButtonElement>('.ed-stand button', 'click', (el) => change(() => (design.stand = { angle: el.dataset.v === '90' ? 90 : 70 })));
  /** a number of the part: live while typing (valid values), clamped when leaving */
  const partNum = (cls: string, set: (v: number) => void) => {
    const input = side.querySelector<HTMLInputElement>(`.${cls}`);
    if (!input) return;
    const min = Number(input.min), max = Number(input.max);
    input.addEventListener('input', () => {
      const n = Number(input.value.replace(',', '.'));
      if (input.value !== '' && Number.isFinite(n) && n >= min && n <= max) change(() => set(n), cls, { side: false });
    });
    input.addEventListener('change', () => {
      const n = Number(input.value.replace(',', '.'));
      if (!Number.isFinite(n) || input.value === '') return renderSide();
      const v = Math.min(max, Math.max(min, n));
      change(() => set(v), cls);
    });
  };
  partNum('ed-thick', (v) => (design.thickness = v));
  partNum('ed-raise', (v) => (design.raise = v));
  partNum('ed-angle', (v) => (design.stand = { angle: v }));
  for (const [cls, axis] of [['ed-tw', 'w'], ['ed-th', 'h']] as const) {
    const el = side.querySelector<HTMLInputElement>(`.${cls}`);
    el?.addEventListener('change', () => {
      const v = Number(el.value.replace(',', '.'));
      if (Number.isFinite(v) && v >= 5) resizeTo(axis, Math.min(300, v));
      else refreshSide();
    });
    el?.addEventListener('keydown', (e) => e.key === 'Enter' && el.blur());
  }
  on('.ed-back', 'click', () => {
    sel = [];
    fontOpen = pickOpen = false;
    renderSide();
    draw();
  });
  if (!o) return;
  const id = o.id;
  /** number field: live while typing (valid values), clamped when leaving */
  const numIn = (cls: string, set: (v: number) => void) => {
    const input = side.querySelector<HTMLInputElement>(`.${cls}`);
    if (!input) return;
    const min = Number(input.min), max = Number(input.max);
    input.addEventListener('input', () => {
      const n = Number(input.value.replace(',', '.'));
      if (input.value !== '' && Number.isFinite(n) && n >= min && n <= max) change(() => set(n), `${cls}:${id}`, { side: false });
    });
    input.addEventListener('change', () => {
      const n = Number(input.value.replace(',', '.'));
      if (!Number.isFinite(n) || input.value === '') return renderSide();
      const v = Math.min(max, Math.max(min, n));
      input.value = String(v);
      change(() => set(v), `${cls}:${id}`);
    });
  };
  on('.ed-del', 'click', () => removeSelected());
  on('.ed-dup', 'click', () => duplicate());
  numIn('ed-x', (v) => {
    o.x = v;
    release(o);
  });
  numIn('ed-y', (v) => {
    o.y = v;
    release(o);
  });
  numIn('ed-rot', (v) => {
    o.rot = v;
    release(o);
  });
  if (o.type === 'text') {
    on<HTMLTextAreaElement>('.ed-text', 'input', (el) => {
      el.rows = Math.min(4, Math.max(1, el.value.split('\n').length));
      const lines = o.text.includes('\n') !== el.value.includes('\n');
      change(() => (o.text = el.value), `text:${id}`, { side: false });
      // names in the title and the list follow the text
      const label = objLabel(o);
      const title = side.querySelector('.ed-title');
      if (title?.firstChild) title.firstChild.textContent = label;
      const item = side.querySelector(`.ed-list button[data-id="${id}"]`);
      if (item?.firstChild) item.firstChild.textContent = label;
      if (fontOpen) fillFonts(o);
      // the line alignment appears with the second line
      if (lines) {
        const at = el.selectionStart;
        renderSide();
        const t = side.querySelector<HTMLTextAreaElement>('.ed-text');
        t?.focus();
        if (at !== null) t?.setSelectionRange(at, at);
      }
    });
    on('.ed-font', 'click', () => {
      fontOpen = !fontOpen;
      renderSide();
      if (fontOpen) side.querySelector<HTMLElement>('.ed-fontlist button.on')?.scrollIntoView({ block: 'nearest' });
    });
    if (fontOpen) fillFonts(o);
    numIn('ed-spacing', (v) => (o.spacing = v));
    on<HTMLButtonElement>('.ed-join button', 'click', (el) => change(() => (o.join = el.dataset.v as 'auto' | 'line')));
    on<HTMLButtonElement>('.ed-align button', 'click', (el) => change(() => (o.align = el.dataset.v as TextObj['align'])));
  }
  if (o.type === 'text' || o.type === 'image') on<HTMLInputElement>('.ed-fit', 'change', (el) => change(() => (o.fit = el.checked)));
  // the effect (segmented): text, image or shape
  on<HTMLButtonElement>('.ed-capstyle button', 'click', (el) => change(() => {
    if (o.type !== 'ring') o.capStyle = el.dataset.v as CapStyle;
  }));
  on<HTMLButtonElement>('.ed-op button', 'click', (el) => change(() => {
    const v = el.dataset.v as ImageEffect;
    if (o.type === 'text') o.op = v === 'raised' ? undefined : (v as Exclude<Effect, 'add'>);
    else if (o.type === 'image') o.op = v === 'logo' ? undefined : v;
    else if (o.type === 'shape') {
      o.op = v as Effect;
      if (o.op !== 'add') o.auto = false;
    }
  }));
  if (o.type === 'image') {
    numIn('ed-h', (v) => {
      o.h = v;
      o.fit = false;
    });
    on('.ed-imgedit', 'click', () => hooks.openImageEditor(o.image));
  }
  if (o.type === 'image' || (o.type === 'shape' && o.shape === 'symbol')) {
    const thumb = side.querySelector<HTMLImageElement>('.ed-pick img');
    const imgId = o.type === 'image' ? o.image : o.image;
    if (thumb && imgId) showThumb(thumb, imgId);
    on('.ed-pick', 'click', () => {
      pickOpen = !pickOpen;
      renderSide();
    });
    if (pickOpen)
      renderImagePicker(side.querySelector('.ed-picklist')!, {
        layout: 'list',
        upload: true,
        selected: imgId,
        filter: o.type === 'shape' ? (e) => !e.symbol || SHAPE_SYMBOLS.includes(e.id) : undefined,
        onPick: (e) => {
          pickOpen = false;
          change(() => {
            if (o.type === 'image') {
              o.image = e.id;
              o.name = e.name;
            } else if (o.type === 'shape') {
              o.image = e.id;
              o.name = e.name;
              o.h = 0; // proportions of the new image
            }
          });
        },
      });
  }
  if (o.type === 'ring') {
    numIn('ed-d', (v) => (o.d = v));
    on<HTMLSelectElement>('.ed-side', 'change', (el) => change(() => (o.side = (el.value || undefined) as Side | undefined)));
  }
  if (o.type === 'shape') {
    if (o.shape === 'qr') {
      on<HTMLButtonElement>('.ed-qrmode button', 'click', (el) => change(() => (o.qr = el.dataset.v === 'wifi' ? (parseWifi(o.qr ?? '') ? o.qr : wifiText('', '')) : parseWifi(o.qr ?? '') ? 'https://' : o.qr)));
      on<HTMLTextAreaElement>('.ed-qr', 'input', (el) => change(() => (o.qr = el.value), `qr:${id}`, { side: false }));
      const wifiIn = () => change(() => (o.qr = wifiText(side.querySelector<HTMLInputElement>('.ed-ssid')!.value, side.querySelector<HTMLInputElement>('.ed-pass')!.value)), `qr:${id}`, { side: false });
      on('.ed-ssid', 'input', wifiIn);
      on('.ed-pass', 'input', wifiIn);
    }
    if (isHole(o)) {
      numIn('ed-d', (v) => {
        o.w = v;
        o.h = v;
      });
      on<HTMLSelectElement>('.ed-side', 'change', (el) => change(() => (o.side = (el.value || undefined) as Side | undefined)));
    }
    on<HTMLButtonElement>('.ed-depth button', 'click', (el) => change(() => (o.depth = el.dataset.v === 'top' ? 'top' : undefined)));
    on<HTMLInputElement>('.ed-auto', 'change', (el) => change(() => {
      o.auto = el.checked;
      if (o.auto) o.rot = 0;
    }));
    numIn('ed-margin', (v) => (o.margin = v));
    numIn('ed-w', (v) => {
      o.w = v;
      release(o);
    });
    numIn('ed-hh', (v) => {
      o.h = v;
      release(o);
    });
    numIn('ed-radius', (v) => (o.radius = v));
    numIn('ed-sides', (v) => (o.sides = Math.round(v)));
    numIn('ed-ratio', (v) => (o.ratio = v / 100));
    on<HTMLButtonElement>('.ed-pstar button', 'click', (el) => change(() => {
      o.shape = el.dataset.v as 'polygon' | 'star';
      if (o.shape === 'star') {
        o.sides = Math.max(3, Math.min(o.sides ?? 5, 12));
        o.ratio ??= 0.5;
      }
    }));
  }
}

function fillFonts(o: TextObj) {
  const host = side.querySelector<HTMLElement>('.ed-fontlist');
  if (!host) return;
  fillFontList(host, o.text, o.font, (fid) => {
    fontOpen = false;
    change(() => {
      o.font = fid;
      if (fontDef(fid).group !== SCRIPT) o.join = 'line';
    });
    side.querySelector<HTMLElement>('.ed-font')?.focus();
  });
}

/** values changed by dragging or by the core: update the fields (not the one being typed in) */
function refreshSide() {
  if (!active || !side) return;
  renderNum();
  const focus = document.activeElement;
  // size of the part (also while a field of the selection is being typed in)
  for (const [cls, v] of [['ed-tw', tag?.bounds ? tag.bounds[2] - tag.bounds[0] : null], ['ed-th', tag?.bounds ? tag.bounds[3] - tag.bounds[1] : null]] as const) {
    const el = side.querySelector<HTMLInputElement>(`.${cls}`);
    if (el && el !== focus && v !== null) el.value = String(Math.round(v * 10) / 10);
  }
  if (focus && side.contains(focus) && (focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement)) return;
  const o = sel.length === 1 ? byId(sel[0]) : null;
  if (!o) return;
  const setV = (cls: string, v: number | undefined) => {
    const el = side.querySelector<HTMLInputElement>(`.${cls}`);
    if (el && v !== undefined) el.value = String(Math.round(v * 100) / 100);
  };
  setV('ed-x', o.x);
  setV('ed-y', o.y);
  setV('ed-rot', o.rot);
  if (o.type === 'text') setV('ed-size', o.size);
  if (o.type === 'image') setV('ed-h', o.h);
  if (o.type === 'shape' && !isHole(o)) {
    setV('ed-w', o.w);
    setV('ed-hh', o.h);
  }
}

// ---------- entry ----------
let mounted = false;
export function mountEditor(c: HTMLCanvasElement, sideHost: HTMLElement, toolHost: HTMLElement, leftHost: HTMLElement, h: EditorHooks) {
  hooks = h;
  canvas = c;
  side = sideHost;
  tools = toolHost;
  addHost = leftHost;
  if (mounted) return;
  mounted = true;
  buildTools();
  wireAdd();
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', () => {
    if (hover && !drag) {
      hover = null;
      draw();
    }
  });
  canvas.addEventListener('dblclick', (e) => {
    if (!active) return;
    const r = canvas.getBoundingClientRect();
    const o = objectAt(toMm(e.clientX - r.left, e.clientY - r.top), 4 / view.k);
    // in a group: only this object
    if (o && o.group && !(sel.length === 1 && sel[0] === o.id)) {
      sel = [o.id];
      renderSide();
      draw();
    }
    if (o?.type === 'text') {
      sel = [o.id];
      renderSide();
      const t = side.querySelector<HTMLTextAreaElement>('.ed-text');
      t?.focus();
      t?.select();
    }
  });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  // a new window size: fit again (unless zoomed by hand); light/dark: draw in the new colours
  let lastSize = '';
  new ResizeObserver(() => {
    const size = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (!active || size === lastSize) return;
    lastSize = size;
    if (!userView) fitView();
    draw();
  }).observe(canvas);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => draw());
  canvas.addEventListener('contextmenu', onContext);
  window.addEventListener('keydown', onKey);
  window.addEventListener('blur', () => {
    if (altDown) {
      altDown = false;
      draw();
    }
  });
  window.addEventListener('keyup', onKey);
  document.addEventListener('pointerdown', (e) => {
    if (addOpen && !(e.target as HTMLElement).closest('.et-menu-wrap')) closeMenus();
  });
}

if (import.meta.env.DEV) Object.assign(window, { __tagEditor: { design: () => design, tag: () => tag, view: () => view, handles: () => handles } });

export function setEditorActive(on: boolean) {
  active = on;
  tools.hidden = !on;
  if (!on && tool) tool = null;
  if (on) {
    renderAdd();
    renderSide();
    updateTools();
    if (!userView) fitView();
    draw();
  }
}

/** select the first text and put the cursor in its field (when the editor opens) */
export function focusText() {
  const t = design.objects.find((o) => o.type === 'text');
  if (!t) return;
  sel = [t.id];
  renderSide();
  draw();
  const el = side.querySelector<HTMLTextAreaElement>('.ed-text');
  el?.focus();
  el?.select();
}

