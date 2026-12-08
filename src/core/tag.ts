// A flat part from a free design (see design.ts): the objects are traced or
// generated and placed; by their effect they make the plate, the raised level, engravings and cuts
// through. Without a plate the raised level is the part (text holds together by itself or on a
// line). A stand-up sign is stood up on a foot. The result is checked like every other part.
import type { CrossSection, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import { marchingSquares } from './trace';
import { fillHoles, finishMesh, Scope, type MotifShape } from './geometry';
import { CAP, capParts, type CapMesh } from './cap';
import type { Manifold } from 'manifold-3d';
import {
  attachLoose, circle, fineLines, fitInPlate, FRAME_WIDTH, joinLetters, lineUnder, loosePieces, lowerDots, parts, placeRing, polys, ringJoin, weakSpots,
  type GlyphRaster, type LetterParams, type LetterPartResult, type LetterResult,
} from './lettering';
import { qrModules } from './qr';
import { capStyleOf, imageOp, laserOp, RAISE, shapePolys, textOp, type Design, type DesignObj, type ImageObj, type RingObj, type ShapeObj, type Side, type TextObj } from './design';

export interface TagAsset {
  id: string;
  raster?: GlyphRaster | null; // text
  motif?: MotifShape | null; // image, symbol
}

export interface TagJob {
  design: Design;
  assets: TagAsset[];
  params: LetterParams;
  /** bottle cap: the body (src/core/cap.ts), needed when the design has `cap` */
  capBody?: CapMesh;
}

/** what the editor needs to draw the objects without waiting for the next result */
export interface TagObjInfo {
  /** outline in the object's own frame (centred, not rotated) at the size it was built with */
  local?: SimplePolygon[];
  /** images: raised lines (local frame) */
  details?: SimplePolygon[];
  /** size it was built with: text = size, image = h, symbol = [w, h] */
  at?: number | [number, number];
  /** local extent (w, h) at that size */
  extent?: [number, number];
}

export interface TagResult extends LetterResult {
  tag: {
    objects: Record<string, TagObjInfo>;
    /** positions and sizes the core decided (fitted text, auto plates, holes and rings beside the content) */
    updates: Record<string, Partial<DesignObj>>;
    /** design frame */
    overlay: { base: SimplePolygon[]; deco: SimplePolygon[]; problem: SimplePolygon[] };
    /** design frame, footprint of the part */
    bounds: [number, number, number, number] | null;
    /** stand-up sign: the foot in the design frame (front view): x0, y0, x1, y1 */
    foot?: [number, number, number, number];
    /** bottle cap: the parts lie with the outside of the lid on the bed (the viewer turns them over) */
    cap?: boolean;
    /** laser: engraving and cut-outs in the design frame (clipped to the face) */
    laser?: { engrave: SimplePolygon[]; cut: SimplePolygon[] };
    /**
     * the same part cut from sheet material (design frame): the outline and its holes cut,
     * everything on it engraved – raised or sunk alike. Not for stand-up signs.
     */
    flat?: { cut: SimplePolygon[]; engrave: SimplePolygon[] };
  };
}

type CSx = ManifoldToplevel['CrossSection'];

/** stand-up sign: height of the foot and how far it reaches beyond the part (mm) */
const FOOT_H = 3, FOOT_OVER = 4;

/** text raster -> outline in mm, centred on its ink box; size = height of a capital letter; baseline of the last line */
export function traceText(CS: CSx, s: Scope, r: GlyphRaster, size: number): { c: CrossSection; baseline: number } | null {
  const field = new Float32Array(r.width * r.height);
  for (let i = 0; i < field.length; i++) field[i] = r.data[i] / 255 - 0.5;
  const loops = marchingSquares(field, r.width, r.height).filter((l) => l.length > 2);
  if (!loops.length) return null;
  const px = s.t(s.t(new CS(loops, 'EvenOdd')).simplify(0.1));
  if (px.isEmpty()) return null;
  const b = px.bounds();
  const cap = r.cap && r.cap > 0 ? r.cap : 0.7 * (b.max[1] - b.min[1]);
  const k = size / cap;
  const cy = (b.min[1] + b.max[1]) / 2;
  const mm = s.t(s.t(px.translate([-(b.min[0] + b.max[0]) / 2, -cy])).scale([k, -k]));
  return { c: s.t(CS.compose(parts(s, mm).filter((c) => c.area() > 0.01))), baseline: (cy - r.baseline) * k };
}

/** shape scaled into a w × h box around 0 */
function boxed(s: Scope, c: CrossSection, w: number, h: number): CrossSection {
  const b = c.bounds();
  const bw = b.max[0] - b.min[0], bh = b.max[1] - b.min[1];
  return s.t(s.t(c.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2])).scale([w / bw, h / bh]));
}

const place = (s: Scope, c: CrossSection, o: { x: number; y: number; rot: number }) =>
  s.t(s.t(o.rot ? s.t(c.rotate(o.rot)) : c).translate([o.x, o.y]));

function pointIn(polysList: SimplePolygon[], x: number, y: number): boolean {
  let inside = false;
  for (const poly of polysList)
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/**
 * Ring dragged to (qx, qy): to the nearest point of the plate edge, then outwards just as far as
 * the hole keeps its clearance to the plate.
 */
function ringAt(CS: CSx, s: Scope, plate: CrossSection, qx: number, qy: number, holeR: number, clear: number): [number, number] {
  const ps = plate.toPolygons();
  let best = { d: Infinity, x: qx, y: qy, nx: -1, ny: 0 };
  for (const poly of ps)
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((qx - x1) * dx + (qy - y1) * dy) / L2));
      const x = x1 + t * dx, y = y1 + t * dy;
      const d = Math.hypot(qx - x, qy - y);
      if (d < best.d) {
        const L = Math.sqrt(L2);
        best = { d, x, y, nx: dy / L, ny: -dx / L };
      }
    }
  if (!Number.isFinite(best.d)) return [qx, qy];
  // outward normal: the side that is not inside the plate
  let { nx, ny } = best;
  if (pointIn(ps, best.x + nx * 0.05, best.y + ny * 0.05)) [nx, ny] = [-nx, -ny];
  const free = (t: number) => s.t(circle(CS, s, best.x + nx * t, best.y + ny * t, holeR + clear).intersect(plate)).isEmpty();
  let lo = 0, hi = holeR + clear;
  while (!free(hi) && hi < 100) hi *= 1.5;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (free(m)) hi = m;
    else lo = m;
  }
  return [best.x + nx * hi, best.y + ny * hi];
}

/** centre of a hole beside the content box, on the given side */
function besideContent(b: { min: number[]; max: number[] }, side: Side, r: number, gap: number): [number, number] {
  return side === 'top' ? [(b.min[0] + b.max[0]) / 2, b.max[1] + gap + r]
    : side === 'right' ? [b.max[0] + gap + r, (b.min[1] + b.max[1]) / 2]
    : [b.min[0] - gap - r, (b.min[1] + b.max[1]) / 2];
}

/** centre of a hole inside a given plate, as near to the side as the wall allows, away from `keep` */
function holeIn(CS: CSx, s: Scope, plate: CrossSection, keep: CrossSection, side: Side, r: number, wall: number, frameW: number): [number, number] | null {
  const inner = s.t(plate.offset(-(r + wall + frameW), 'Round'));
  const free = keep.isEmpty() ? inner : s.t(inner.subtract(s.t(keep.offset(r + Math.max(1.5, 0.6 * wall) + frameW, 'Round'))));
  if (free.isEmpty()) return null;
  const b = plate.bounds();
  const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
  let best: [number, number] | null = null, bs = Infinity;
  for (const poly of free.toPolygons())
    for (const [x, y] of poly) {
      const sc = side === 'top' ? b.max[1] - y + 0.5 * Math.abs(x - cx) : side === 'right' ? b.max[0] - x + 0.5 * Math.abs(y - cy) : x - b.min[0] + 0.5 * Math.abs(y - cy);
      if (sc < bs) {
        bs = sc;
        best = [x, y];
      }
    }
  return best;
}

const bbox = (c: CrossSection): [number, number, number, number] => {
  const b = c.bounds();
  return [b.min[0], b.min[1], b.max[0], b.max[1]];
};

/**
 * Stencil: every island of the plate (the inside of A, O, e) gets a straight bar to the rest –
 * horizontal or vertical from its middle, whichever reaches the plate soonest, like the bridges of
 * a stencil font. An island whose middle lies outside it gets a short stroke at the closest place.
 */
function stencilBridges(CS: CSx, s: Scope, plate: CrossSection, bw: number): CrossSection {
  const ps = parts(s, plate).filter((x) => x.area() > 0.01).sort((a, b) => b.area() - a.area());
  if (ps.length < 2) return plate;
  let main = ps[0];
  // islands nearest to the plate first: an island inside an island (a dot in an O) joins later
  for (const island of ps.slice(1)) {
    const b = island.bounds();
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
    const L = 1000;
    let best: { bar: CrossSection; reach: number } | null = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const box = (x0: number, y0: number, x1: number, y1: number) =>
        s.t(s.t(CS.square([Math.abs(x1 - x0), Math.abs(y1 - y0)])).translate([Math.min(x0, x1), Math.min(y0, y1)]));
      const strip = dx ? box(cx, cy - bw / 2, cx + dx * L, cy + bw / 2) : box(cx - bw / 2, cy, cx + bw / 2, cy + dy * L);
      const hit = s.t(strip.intersect(main));
      if (hit.isEmpty()) continue;
      const hb = hit.bounds();
      const reach = dx > 0 ? hb.min[0] - cx : dx < 0 ? cx - hb.max[0] : dy > 0 ? hb.min[1] - cy : cy - hb.max[1];
      if (best && reach >= best.reach) continue;
      const end = reach + bw; // into the plate by the width of the bar
      best = { reach, bar: dx ? box(cx, cy - bw / 2, cx + dx * end, cy + bw / 2) : box(cx - bw / 2, cy, cx + bw / 2, cy + dy * end) };
    }
    const bar = best && !s.t(best.bar.intersect(island)).isEmpty() ? best.bar : null;
    const joined = bar ? s.t(CS.union([main, island, bar])) : attachLoose(CS, s, s.t(main.add(island)), bw, 1000);
    main = joined;
  }
  return main;
}

export function buildTag(wasm: ManifoldToplevel, job: TagJob): TagResult {
  const { CrossSection: CS } = wasm;
  const s = new Scope();
  const p = job.params;
  const d = job.design;
  const asset = new Map(job.assets.map((a) => [a.id, a]));
  const empty = s.t(CS.compose([]));
  const union = (cs: CrossSection[]) => (cs.length ? s.t(CS.union(cs)) : empty);
  const info: Record<string, TagObjInfo> = {};
  const updates: Record<string, Partial<DesignObj>> = {};
  const warnings: string[] = [];
  try {
    const frameW = d.frame ? FRAME_WIDTH : 0;
    const wall = p.ringWall;

    // ---------- the plate: is there one? (decides how text is built) ----------
    const shapes = d.objects.filter((o): o is ShapeObj => o.type === 'shape');
    const adds = shapes.filter((o) => o.op === 'add');
    const hasPlate = !!d.cap || !!d.laser || adds.length > 0 || d.objects.some((o) => o.type === 'image' && imageOp(o) === 'logo');
    const tTotal = d.thickness;
    const raise = d.raise ?? RAISE;

    // ---------- objects in their own frame ----------
    const local = new Map<string, { outline: CrossSection; raised: CrossSection }>();
    const baselines = new Map<string, number>();
    for (const o of d.objects) {
      if (o.type === 'text') {
        const r = asset.get(o.id)?.raster;
        const tr = r && o.text.trim() ? traceText(CS, s, r, o.size) : null;
        if (!tr || tr.c.isEmpty()) continue;
        let c = tr.c;
        // without a plate the letters hold together by themselves (connected script) or on a line
        // (a stand-up sign: the foot holds the letters, only the dots go onto their letters)
        if (!hasPlate && textOp(o) === 'raised') {
          c = lowerDots(CS, s, c);
          if (d.stand) {
            /* the foot holds them */
          } else if (o.join === 'line') c = s.t(c.add(lineUnder(CS, s, c, tr.baseline, p.minWall)));
          else c = joinLetters(CS, s, c, p.minWall, (o.text.trim().match(/\s+/g) ?? []).length);
          // joining may change the extent: centre again (the size stays that of the letters)
          const cb = c.bounds();
          const dx = -(cb.min[0] + cb.max[0]) / 2, dy = -(cb.min[1] + cb.max[1]) / 2;
          c = s.t(c.translate([dx, dy]));
          baselines.set(o.id, tr.baseline + dy);
        } else baselines.set(o.id, tr.baseline);
        local.set(o.id, { outline: c, raised: c });
        const b = c.bounds();
        info[o.id] = { local: c.toPolygons(), at: o.size, extent: [b.max[0] - b.min[0], b.max[1] - b.min[1]] };
      } else if (o.type === 'image') {
        const m = asset.get(o.id)?.motif;
        const ol = m ? s.t(polys(CS, m.outline)) : empty;
        if (ol.isEmpty()) continue;
        const b = ol.bounds();
        const k = o.h / (b.max[1] - b.min[1]);
        const fit = (c: CrossSection) => s.t(s.t(c.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2])).scale(k));
        const outline = fit(ol);
        let det = s.t(fit(s.t(polys(CS, m!.details))).intersect(outline));
        // small raised bits right at the edge are remnants of the motif's outer line (tiny compared
        // with the motif; real details near the edge are many times larger) – both limits scale
        const ob = outline.bounds();
        const bandW = Math.max(1, 0.025 * Math.max(ob.max[0] - ob.min[0], ob.max[1] - ob.min[1]));
        const band = s.t(outline.subtract(s.t(outline.offset(-bandW, 'Round'))));
        const tiny = 0.0025 * outline.area();
        det = s.t(CS.compose(parts(s, det).filter((x) => x.area() >= tiny || s.t(x.intersect(band)).isEmpty())));
        // the ink of the motif: its lines, or a silhouette without lines as a whole
        const raised = det.isEmpty() ? outline : det;
        local.set(o.id, { outline, raised });
        info[o.id] = { local: outline.toPolygons(), details: det.toPolygons(), at: o.h, extent: [(b.max[0] - b.min[0]) * k, o.h] };
      } else if (o.type === 'shape' && o.shape === 'symbol') {
        const m = asset.get(o.id)?.motif;
        const ol = m ? fillHoles(CS, s, s.t(polys(CS, m.outline))) : empty;
        if (ol.isEmpty()) continue;
        // height 0: in the proportions of the image
        const b0 = ol.bounds();
        const h = o.h > 0 ? o.h : (o.w * (b0.max[1] - b0.min[1])) / (b0.max[0] - b0.min[0]);
        if (!(o.h > 0)) updates[o.id] = { h };
        const c = boxed(s, ol, o.w, h);
        local.set(o.id, { outline: c, raised: c });
        info[o.id] = { local: c.toPolygons(), at: [o.w, h], extent: [o.w, h] };
      } else if (o.type === 'shape' && o.shape !== 'contour') {
        const ps = shapePolys(o);
        const c = ps ? s.t(new CS(ps, 'NonZero')) : empty;
        if (c.isEmpty()) continue;
        local.set(o.id, { outline: c, raised: c });
      }
    }
    const placed = (o: DesignObj, which: 'outline' | 'raised' = 'outline') => {
      const l = local.get(o.id);
      return l ? place(s, l[which], o) : empty;
    };
    const texts = d.objects.filter((o): o is TextObj => o.type === 'text' && local.has(o.id));
    const images = d.objects.filter((o): o is ImageObj => o.type === 'image' && local.has(o.id));
    const rings = d.objects.filter((o): o is RingObj => o.type === 'ring');
    const isAuto = (o: ShapeObj) => o.shape === 'contour' || !!o.auto;
    const fixedPlate = d.cap ? circle(CS, s, 0, 0, d.cap.d / 2) : d.laser ? s.t(polys(CS, d.laser.inner as SimplePolygon[])) : union(adds.filter((o) => !isAuto(o)).map((o) => placed(o)));
    const isHole = (o: ShapeObj) => o.op === 'cut';
    const cutsFixed = shapes.filter((o) => isHole(o) && !o.side);
    const cutsSide = shapes.filter((o) => isHole(o) && o.side);
    const margin0 = p.plateMargin;

    // ---------- holes at a side of a given plate (heart, circle …): first, the text fits around them ----------
    const pos = new Map<string, { x: number; y: number }>();
    const at = (o: DesignObj) => ({ ...o, ...pos.get(o.id) });
    const nonFit = () => union([...texts.filter((o) => !o.fit), ...images.filter((o) => !o.fit)].map((o) => placed(at(o))));
    let holeFallback = false;
    if (!fixedPlate.isEmpty())
      for (const o of cutsSide) {
        const r = Math.max(o.w, o.h) / 2;
        const c = holeIn(CS, s, fixedPlate, nonFit(), o.side!, r, wall, frameW);
        if (c) pos.set(o.id, { x: c[0], y: c[1] });
        else holeFallback = true;
      }
    const cutAt = (o: ShapeObj) => placed(at(o));

    // ---------- text and images fitted into a given plate ----------
    let cramped: number | undefined;
    const fitting = [...texts, ...images].filter((o) => o.fit);
    if (fitting.length && !fixedPlate.isEmpty()) {
      const keepOut = union([...cutsFixed, ...cutsSide].map((o) => s.t(cutAt(o).offset(wall, 'Round'))));
      const region = keepOut.isEmpty() ? fixedPlate : s.t(fixedPlate.subtract(keepOut));
      // the non-fitted objects stay where they are; the fitted ones keep clear of them
      const others = nonFit();
      const room = others.isEmpty() ? region : s.t(region.subtract(s.t(others.offset(margin0, 'Round'))));
      const block = union(fitting.map((o) => placed(o)));
      const fit = fitInPlate(CS, s, block, room, margin0 + frameW);
      if (fit) {
        for (const o of fitting) {
          const u = { x: o.x * fit.k + fit.dx, y: o.y * fit.k + fit.dy };
          pos.set(o.id, u);
          updates[o.id] = o.type === 'text' ? { ...u, size: o.size * fit.k } : { ...u, h: o.h * fit.k };
          local.set(o.id, { outline: s.t(local.get(o.id)!.outline.scale(fit.k)), raised: s.t(local.get(o.id)!.raised.scale(fit.k)) });
          if (baselines.has(o.id)) baselines.set(o.id, baselines.get(o.id)! * fit.k);
        }
        const pb = fixedPlate.bounds();
        if (fit.lineH < 0.15 * Math.min(pb.max[0] - pb.min[0], pb.max[1] - pb.min[1])) cramped = fit.lineH;
      }
    }

    // ---------- content by effect ----------
    const byOp = <T extends DesignObj>(list: T[], op: (o: T) => string, want: string, which: 'outline' | 'raised' = 'outline') =>
      union(list.filter((o) => op(o) === want).map((o) => placed(at(o), which)));
    const tOp = (o: TextObj) => textOp(o), iOp = (o: ImageObj) => imageOp(o), sOp = (o: ShapeObj) => o.op;
    const textRaised = byOp(texts, tOp, 'raised');
    const textEngr = byOp(texts, tOp, 'engrave');
    const textCut = byOp(texts, tOp, 'cut');
    const imageLogo = byOp(images, iOp, 'logo');
    const imageRaised = union([byOp(images, iOp, 'logo', 'raised'), byOp(images, iOp, 'raised', 'raised')]);
    const imageEngr = byOp(images, iOp, 'engrave', 'raised');
    const imageCut = byOp(images, iOp, 'cut', 'raised');
    const solidShapes = shapes.filter((o) => local.has(o.id));
    const raisedShapes = byOp(solidShapes, sOp, 'raised');
    const engrShapes = byOp(solidShapes, sOp, 'engrave');
    // everything the plate has to carry or surround
    const content = union([textRaised, textEngr, textCut, imageLogo, images.length ? union(images.map((o) => placed(at(o)))) : empty, raisedShapes, engrShapes]);
    if (d.cap) return capResult();
    if (d.laser) return laserResult();

    /** laser: engraved or cut out, clipped to the face (cut-outs to its inner part) */
    function laserResult(): TagResult {
      const face = s.t(polys(CS, d.laser!.outline as SimplePolygon[]));
      const inner = fixedPlate;
      const objs: DesignObj[] = [...texts, ...images, ...solidShapes];
      const shapeOf = (o: DesignObj) => (o.type === 'image' ? placed(at(o), 'raised') : placed(at(o)));
      const cutAll = union(objs.filter((o) => laserOp(o) === 'cut').map(shapeOf));
      const engAll = union(objs.filter((o) => laserOp(o) === 'engrave').map(shapeOf));
      const cut = s.t(cutAll.intersect(inner));
      const engrave = s.t(s.t(engAll.intersect(face)).subtract(cut));
      const problems: CrossSection[] = [];
      const offCut = s.t(cutAll.subtract(inner));
      if (offCut.area() > 0.01) {
        warnings.push('Ein Ausschnitt reicht an den Rand oder in die Zinken (rot) – dort wird er weggelassen.');
        problems.push(offCut);
      }
      const offEng = s.t(engAll.subtract(face));
      if (offEng.area() > 0.01) {
        warnings.push('Die Gravur ragt über das Teil hinaus (rot) – wird abgeschnitten.');
        problems.push(offEng);
      }
      if (cramped !== undefined) warnings.push(`Wenig Platz – die Schrift wird nur ${String(Math.round(cramped * 10) / 10).replace('.', ',')} mm hoch.`);
      // engraved shapes are not drawn from the model: show them as built
      const shapesShown = s.t(s.t(union(solidShapes.filter((o) => laserOp(o) === 'engrave').map((o) => placed(at(o)))).intersect(face)).subtract(cut));
      return {
        parts: [],
        skipped: [],
        fits: true,
        bed: [p.bedWidth, p.bedDepth],
        warnings,
        tag: {
          objects: info,
          updates,
          overlay: { base: s.t(face.subtract(cut)).toPolygons(), deco: shapesShown.toPolygons(), problem: union(problems).toPolygons() },
          bounds: bbox(face),
          laser: { engrave: engrave.toPolygons(), cut: cut.toPolygons() },
        },
      };
    }

    /** bottle cap: everything is content (text, the lines of images, shapes), clipped to the circle */
    function capResult(): TagResult {
      const cap = d.cap!;
      const R = cap.d / 2;
      const disc = fixedPlate;
      const shapesIn = solidShapes.filter((o) => o.op !== 'cut');
      const outline = (o: DesignObj) => (o.type === 'image' ? placed(at(o), 'raised') : placed(at(o)));
      const objs: DesignObj[] = [...texts, ...images, ...shapesIn];
      const all = union(objs.map(outline));
      const clean = (c: CrossSection) => s.t(CS.compose(parts(s, c).filter((x) => x.area() > 0.01)));
      const inside = clean(s.t(all.intersect(disc)));
      const raisedIn = s.t(union(objs.filter((o) => capStyleOf(d, o) === 'raised').map(outline)).intersect(disc));
      // shapes are not drawn from the model: show them as built
      const shapesShown = s.t(union(shapesIn.map((o) => placed(at(o)))).intersect(disc));
      const problems: CrossSection[] = [];
      const off = s.t(all.subtract(disc));
      if (off.area() > 0.01) {
        warnings.push('Ragt über den Deckelrand (rot) – wird abgeschnitten. Kleiner machen oder zur Mitte schieben.');
        problems.push(off);
      }
      if (inside.isEmpty()) warnings.push('Noch leer – links Text, ein Symbol oder ein Bild hinzufügen.');
      // thin strokes: they only have to print (the lid carries them)
      const limit = p.minLine;
      let textMin: number | undefined;
      for (const o of texts) {
        const thin = weakSpots(CS, s, placed(at(o)), limit);
        if (thin.isEmpty()) continue;
        problems.push(thin);
        const size = (updates[o.id] as Partial<TextObj> | undefined)?.size ?? o.size;
        textMin = Math.max(textMin ?? 0, size);
      }
      if (textMin !== undefined) warnings.push(`Dünne Stellen in der Schrift unter ${String(limit).replace('.', ',')} mm (rot) – drucken evtl. nicht sauber; größer machen oder eine kräftigere Schrift wählen.`);
      let imageThin = false;
      for (const o of images) {
        if (!(info[o.id]?.details?.length)) continue;
        const h = (updates[o.id] as Partial<ImageObj> | undefined)?.h ?? o.h;
        const f = fineLines(CS, s, placed(at(o), 'raised'), limit, h);
        if (f.marks.isEmpty()) continue;
        imageThin = true;
        problems.push(f.marks);
      }
      if (imageThin) warnings.push(`Feine Linien im Bild unter ${String(limit).replace('.', ',')} mm (rot) – drucken evtl. nicht sauber.`);
      if (cramped !== undefined) warnings.push(`Wenig Platz – die Schrift wird nur ${String(Math.round(cramped * 10) / 10).replace('.', ',')} mm hoch.`);
      const problem = union(problems);
      const result: TagResult = {
        parts: [],
        skipped: [],
        fits: true,
        bed: [p.bedWidth, p.bedDepth],
        warnings,
        tag: {
          objects: info,
          updates,
          overlay: { base: disc.toPolygons(), deco: shapesShown.toPolygons(), problem: problem.toPolygons() },
          bounds: bbox(disc),
          cap: true,
        },
      };
      if (!job.capBody) {
        warnings.push('Der Flaschendeckel wird noch geladen …');
        return result;
      }
      const { body, logo } = capParts(wasm, s, job.capBody, inside, raisedIn, cap.d);
      // both parts keep their common position: they are one object in the slicer
      const bb = body.boundingBox();
      const shift: [number, number, number] = [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, 0];
      const w = bb.max[0] - bb.min[0], h = bb.max[1] - bb.min[1];
      const local0 = (c: CrossSection) => s.t(c.translate([R, R])).toPolygons();
      const mk = (name: string, m: Manifold, base: 'contour' | 'none'): LetterPartResult => {
        const mesh = finishMesh(wasm, s, name, s.t(m.translate(shift)));
        return { ...mesh, id: name, base, sizeMm: [w, h], loose: 0, thin: problems.length > 0, minSize: undefined, rotated: false, overlay: { base: local0(disc), text: local0(inside), problem: local0(problem) } };
      };
      result.parts = [mk('Deckel', body, 'contour')];
      if (!inside.isEmpty()) result.parts.push(mk('Logo', logo, 'none'));
      result.fits = (w <= p.bedWidth && h <= p.bedDepth) || (h <= p.bedWidth && w <= p.bedDepth);
      if (!result.fits) warnings.push(`Der Deckel ist größer als die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm).`);
      return result;
    }

    // holes at a side, without a given plate: beside the content, the plate grows around them
    if (fixedPlate.isEmpty() && !content.isEmpty()) {
      const cb = content.bounds();
      const gap = Math.max(1.5, 0.6 * wall) + frameW;
      for (const o of cutsSide) {
        const [x, y] = besideContent(cb, o.side!, Math.max(o.w, o.h) / 2, gap);
        pos.set(o.id, { x, y });
      }
    }
    for (const o of cutsSide) if (pos.has(o.id)) updates[o.id] = { ...pos.get(o.id) };
    const cutsAll = union([...cutsFixed, ...cutsSide].filter((o) => o.depth !== 'top').map(cutAt));
    const cutsTop = union([...cutsFixed, ...cutsSide].filter((o) => o.depth === 'top').map(cutAt));

    // ---------- shapes that follow the content ----------
    const need = union([content, ...[...cutsFixed, ...cutsSide].map((o) => s.t(cutAt(o).offset(0.5, 'Round')))]);
    const autoPlates: CrossSection[] = [];
    if (!need.isEmpty()) {
      const nb = need.bounds();
      const ncx = (nb.min[0] + nb.max[0]) / 2, ncy = (nb.min[1] + nb.max[1]) / 2;
      const nw = nb.max[0] - nb.min[0], nh = nb.max[1] - nb.min[1];
      for (const o of adds.filter(isAuto)) {
        const m = (o.margin ?? margin0) + frameW;
        const want = s.t(need.offset(m, 'Round'));
        const fits = (c: CrossSection) => s.t(want.subtract(c)).area() < 0.01;
        let c: CrossSection;
        if (o.shape === 'contour') {
          // along the content; gaps (between words, lines) close until it is one piece
          let k = want;
          for (const r of [1, 2, 4, 8, 16, 32]) {
            if (parts(s, k).length <= 1) break;
            k = s.t(s.t(want.offset(r, 'Round')).offset(-r, 'Round'));
          }
          c = fillHoles(CS, s, k);
        } else if (o.shape === 'ellipse') {
          // the ellipse of the same proportions through the corners of the box, plus the margin
          const a = (nw / 2) * Math.SQRT2 + m, b = (nh / 2) * Math.SQRT2 + m;
          c = s.t(s.t(s.t(CS.circle(1, 128)).scale([a, b])).translate([ncx, ncy]));
        } else {
          // grows (rectangle: by the same amount on all sides; others: in their proportions) until everything fits
          const gen = (w: number, h: number) => {
            const l = o.shape === 'symbol' ? local.get(o.id) : undefined;
            const base = l ? boxed(s, l.outline, w, h) : s.t(new CS(shapePolys({ ...o, w, h })!, 'NonZero'));
            return s.t(base.translate([ncx, ncy]));
          };
          const ext = info[o.id]?.extent;
          const aspect = ext ? ext[0] / ext[1] : o.w / o.h || 1;
          const dims = (t: number): [number, number] =>
            o.shape === 'rect' ? [nw + 2 * m + 2 * t, nh + 2 * m + 2 * t] : [Math.max(nw + 2 * m, (nh + 2 * m) * aspect) * (1 + t), (Math.max(nw + 2 * m, (nh + 2 * m) * aspect) / aspect) * (1 + t)];
          if (o.shape === 'symbol' && !local.has(o.id)) continue;
          let lo = 0, hi = o.shape === 'rect' ? 1 : 0.25;
          if (fits(gen(...dims(0)))) hi = 0;
          else {
            while (!fits(gen(...dims(hi))) && hi < 200) hi *= 2;
            for (let i = 0; i < 14; i++) {
              const mid = (lo + hi) / 2;
              if (fits(gen(...dims(mid)))) hi = mid;
              else lo = mid;
            }
          }
          c = gen(...dims(hi));
        }
        autoPlates.push(c);
        const [x0, y0, x1, y1] = bbox(c);
        updates[o.id] = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
      }
    }

    // ---------- the plate: welded shapes and logo outlines, minus everything that goes through ----------
    const through = union([cutsAll, textCut, imageCut]);
    const welded = union([fixedPlate, ...autoPlates, imageLogo]);
    let plate = through.isEmpty() ? welded : s.t(welded.subtract(through));
    // stencil: islands of the plate (the inside of A, O, e) get a bridge at the narrowest place
    const stencil = union([textCut, imageCut]);
    if (!plate.isEmpty() && !stencil.isEmpty() && parts(s, plate).length > 1) {
      const sizes = texts.filter((o) => textOp(o) === 'cut').map((o) => (updates[o.id] as Partial<TextObj> | undefined)?.size ?? o.size);
      const bw = Math.max(1.5 * p.minWall, 0.12 * (sizes.length ? Math.min(...sizes) : 10));
      const joined = stencilBridges(CS, s, plate, bw);
      plate = joined;
    }

    // ---------- rings (only with a plate: without one the ring melts into the first letter) ----------
    const ringDiscs: CrossSection[] = [];
    const ringHoles: CrossSection[] = [];
    for (const o of rings) {
      if (plate.isEmpty()) break;
      const R = o.d / 2 + wall;
      const clear = Math.min(1, wall / 2);
      const [x, y] = o.side ? placeRing(CS, s, plate, o.side, R, o.d / 2, clear) : ringAt(CS, s, plate, o.x, o.y, o.d / 2, clear);
      updates[o.id] = { x, y };
      ringDiscs.push(ringJoin(CS, s, plate, x, y, R, wall));
      ringHoles.push(circle(CS, s, x, y, o.d / 2));
    }
    if (rings.length && plate.isEmpty()) warnings.push('Eine Öse braucht eine Platte – Platte wählen (rechts beim Teil) oder statt der Öse ein Loch setzen.');
    const holes = union([cutsAll, ...ringHoles]);

    // ---------- frame: along the plate and around its holes (not along the ring: it stays flat) ----------
    const frame = frameW && !plate.isEmpty() ? s.t(plate.subtract(s.t(plate.offset(-frameW, 'Round')))) : empty;

    // ---------- levels ----------
    const close = (c: CrossSection) => s.t(s.t(c.offset(0.1, 'Round')).offset(-0.1, 'Round'));
    const clean = (c: CrossSection) => s.t(CS.compose(parts(s, c).filter((x) => x.area() > 0.01)));
    // the join of a ring that sits in a notch of the plate (between two lines) can close a pocket
    // against the plate: fill what the plate itself did not have as a hole
    let joinedPlate = union([plate, ...ringDiscs]);
    if (ringDiscs.length) {
      const pockets = s.t(fillHoles(CS, s, joinedPlate).subtract(joinedPlate));
      const own = s.t(s.t(fillHoles(CS, s, plate).subtract(plate)).offset(0.05));
      const add = parts(s, s.t(pockets.subtract(own))).filter((x) => x.area() > 0.01);
      if (add.length) joinedPlate = union([joinedPlate, ...add]);
    }
    const allThrough = union([through, ...ringHoles]);
    const lower = clean(s.t(close(joinedPlate).subtract(holes)));
    const raisedAll = union([textRaised, imageRaised, frame, raisedShapes]);
    const upperCut = union([allThrough, cutsTop]);
    const upper = clean(s.t(raisedAll.subtract(upperCut)));
    const engraved = lower.isEmpty() ? empty : clean(s.t(s.t(union([textEngr, imageEngr, engrShapes]).intersect(lower)).subtract(upper)));
    // drawn darker on the plate: frame and raised shapes (the stencil bridges are plate: in `lower`)
    const deco = clean(s.t(union([frame, raisedShapes]).subtract(upperCut)));

    // ---------- checks ----------
    const problems: CrossSection[] = [];
    if (lower.isEmpty() && upper.isEmpty()) warnings.push('Noch leer – links Text oder eine Form hinzufügen.');
    if (lower.isEmpty() && !union([textEngr, imageEngr, engrShapes, textCut, imageCut]).isEmpty())
      warnings.push('„Vertieft“ und „Durch“ brauchen eine Platte – Platte wählen (rechts beim Teil).');
    // raised parts beside the plate
    if (!lower.isEmpty() && !upper.isEmpty()) {
      const off = s.t(upper.subtract(s.t(lower.offset(0.05))));
      if (off.area() > 0.002 * upper.area()) {
        warnings.push('Schrift oder erhabene Teile ragen über die Platte – größer machen, verschieben oder die Form an den Inhalt koppeln.');
        problems.push(off);
      }
    }
    // holes in the lettering
    if (!textRaised.isEmpty() && !holes.isEmpty() && s.t(textRaised.intersect(holes)).area() > 0.05) warnings.push('Ein Loch schneidet in die Schrift.');
    if (!cutsTop.isEmpty() && s.t(cutsTop.intersect(raisedAll)).isEmpty()) warnings.push('Ein Loch „nur Oberschicht“ liegt auf keiner erhabenen Stelle und wirkt nicht.');
    // thin strokes of the letters: on a plate they only have to print, without one they carry the part
    const limit = lower.isEmpty() ? p.minWall : p.minLine;
    let textMin: number | undefined;
    let textThin = false;
    for (const o of texts) {
      if (textOp(o) === 'cut') continue;
      const c = placed(at(o));
      const thin = weakSpots(CS, s, c, limit);
      if (thin.isEmpty()) continue;
      textThin = true;
      problems.push(thin);
      let lo = 1, hi = 4;
      const ok = (f: number) => weakSpots(CS, s, s.t(c.scale(f)), limit).isEmpty();
      if (ok(hi)) {
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (ok(mid)) hi = mid;
          else lo = mid;
        }
        const size = (updates[o.id] as Partial<TextObj> | undefined)?.size ?? o.size;
        textMin = Math.max(textMin ?? 0, Math.ceil(size * hi * 2) / 2);
      }
    }
    // fine lines of images: an image is the same picture at any size; lines that get too thin to
    // print are marked, with the height from which they are fine (nothing is thickened)
    let imageMin: number | undefined;
    let imageThin = false;
    for (const o of images) {
      if (imageOp(o) === 'cut' || !(info[o.id]?.details?.length)) continue;
      const h = (updates[o.id] as Partial<ImageObj> | undefined)?.h ?? o.h;
      const f = fineLines(CS, s, placed(at(o), 'raised'), limit, h);
      if (f.marks.isEmpty()) continue;
      imageThin = true;
      problems.push(f.marks);
      if (f.minSize) imageMin = Math.max(imageMin ?? 0, f.minSize);
    }
    if (imageThin)
      warnings.push(`Feine Linien im Bild unter ${String(limit).replace('.', ',')} mm (rot) – drucken evtl. nicht sauber${imageMin ? `; ab ${imageMin} mm Bildhöhe in Ordnung` : ''}.`);
    if (textThin)
      warnings.push(`Dünne Verbindungen oder Schnörkel unter ${String(limit).replace('.', ',')} mm (rot) – drucken evtl. nicht sauber${textMin ? `; ab ${String(textMin).replace('.', ',')} mm Schriftgröße in Ordnung` : ''}.`);
    // narrow places of the plate that break: a thin wall between a hole and the edge, or a thin
    // neck between two parts (the tip of a star or a sharp corner is thin too, but holds)
    const nr = 0.75 * p.minWall - 0.01;
    let narrow = empty;
    if (!lower.isEmpty() && stencil.isEmpty()) {
      const opened = s.t(s.t(lower.offset(-nr, 'Round')).offset(nr, 'Round'));
      const thinParts = parts(s, s.t(lower.subtract(opened))).filter((x) => x.area() > 0.05);
      if (thinParts.length) {
        const filled = fillHoles(CS, s, lower);
        const holesIn = s.t(filled.subtract(lower));
        const bodies = parts(s, opened);
        narrow = union(
          thinParts.filter((t) => {
            const near = s.t(t.offset(0.1, 'Round'));
            const wall = !s.t(near.intersect(holesIn)).isEmpty() && !s.t(near.subtract(filled)).isEmpty();
            return wall || bodies.filter((b) => !s.t(near.intersect(b)).isEmpty()).length >= 2;
          }),
        );
      }
    }
    if (!narrow.isEmpty()) {
      warnings.push(`Die Platte ist an manchen Stellen schmäler als ${String(Math.round(15 * p.minWall) / 10).replace('.', ',')} mm (rot) – bricht leicht.`);
      problems.push(narrow);
    }
    // QR codes: a printed module under about 1 mm (a nozzle's few lines) does not scan reliably
    for (const o of d.objects) {
      if (o.type !== 'shape' || o.shape !== 'qr') continue;
      const m = qrModules(o.qr ?? '');
      if (!m) warnings.push('QR-Code: kein Inhalt, oder zu lang für einen QR-Code.');
      else if (Math.min(o.w, o.h) / m.length < 1)
        warnings.push(`QR-Code: die Kästchen sind nur ${String(Math.round((Math.min(o.w, o.h) / m.length) * 10) / 10).replace('.', ',')} mm groß – ab ${m.length} mm Breite liest ihn jedes Handy sicher.`);
    }
    if (holeFallback) warnings.push('Für ein Loch ist in der Form kein Platz – es bleibt, wo es war. Größer machen oder das Loch selbst platzieren.');
    if (cramped !== undefined) warnings.push(`In dieser Form bleibt wenig Platz – die Schrift wird nur ${String(Math.round(cramped * 10) / 10).replace('.', ',')} mm hoch.`);

    const footprint = union([lower, upper]);
    // a stand-up sign: the foot holds everything that reaches down to it
    const standing = !!d.stand && !footprint.isEmpty();
    const loose = footprint.isEmpty() || standing ? [] : loosePieces(CS, s, footprint);
    if (loose.length) {
      warnings.push(
        lower.isEmpty()
          ? `${loose.length} lose${loose.length === 1 ? 's Teil' : ' Teile'} (rot) – hängt nicht von selbst zusammen: beim Text „Auf Linie“ wählen${texts.some((o) => /\s/.test(o.text.trim())) ? ' (mehrere Wörter)' : ''} oder eine Platte wählen.`
          : `${loose.length} lose${loose.length === 1 ? 's Teil' : ' Teile'} (rot) – auf die Platte schieben oder die Platte größer machen.`,
      );
      problems.push(...loose);
    }
    const problem = union(problems);
    const result: TagResult = {
      parts: [],
      skipped: [],
      fits: true,
      bed: [p.bedWidth, p.bedDepth],
      warnings,
      tag: {
        objects: info,
        updates,
        overlay: { base: lower.toPolygons(), deco: deco.toPolygons(), problem: problem.toPolygons() },
        bounds: footprint.isEmpty() ? null : bbox(footprint),
      },
    };
    if (footprint.isEmpty()) return result;
    if (!standing)
      result.tag.flat = lower.isEmpty()
        ? { cut: upper.toPolygons(), engrave: [] }
        : { cut: lower.toPolygons(), engrave: s.t(union([upper, engraved]).intersect(lower)).toPolygons() };

    // ---------- solid (lying: plate on the bed, raised level on top) ----------
    let solid: Manifold;
    if (lower.isEmpty()) solid = s.t(upper.extrude(tTotal));
    else {
      // nothing raised (a stencil, an engraved sign): the plate is the whole thickness
      const tPlate = upper.isEmpty() ? tTotal : Math.max(0.6, tTotal - raise);
      solid = s.t(lower.extrude(tPlate));
      if (!engraved.isEmpty()) {
        const depth = Math.min(raise, tPlate - 1);
        if (depth > 0.2) solid = s.t(solid.subtract(s.t(s.t(engraved.extrude(depth + 0.01)).translate([0, 0, tPlate - depth]))));
        else warnings.push('Die Platte ist zu dünn für „Vertieft“ – Dicke erhöhen.');
      }
      if (!upper.isEmpty()) solid = s.t(solid.add(s.t(s.t(upper.extrude(tTotal - tPlate)).translate([0, 0, tPlate]))));
    }

    // ---------- stand-up sign: stand the part up (front = top face) on a foot ----------
    if (standing) {
      const fb = footprint.bounds();
      const H = fb.max[1] - fb.min[1];
      // the line it stands on: the baseline of the lowest text without a plate, else the bottom
      let yb = fb.min[1];
      if (lower.isEmpty()) {
        const bl = texts.filter((o) => textOp(o) === 'raised' && Math.abs(o.rot) < 0.01).map((o) => at(o).y + baselines.get(o.id)!);
        if (bl.length) yb = Math.min(...bl);
      }
      const angle = Math.max(45, Math.min(90, d.stand!.angle));
      const over = Math.max(0.8, 0.03 * H);
      const sink = over + tTotal * Math.cos((angle * Math.PI) / 180);
      const footH = FOOT_H;
      // design y -> up, the top face to the front; leaning back by 90° - angle
      let st = s.t(s.t(solid.translate([0, -yb, 0])).rotate([angle, 0, 0]));
      st = s.t(st.translate([0, 0, footH - sink]));
      const sb = st.boundingBox();
      // nothing below the bed
      const big = 1000;
      st = s.t(st.intersect(s.t(wasm.Manifold.cube([big, big, big]).translate([-big / 2, -big / 2, 0]))));
      const ov = FOOT_OVER;
      const fx0 = sb.min[0] - ov, fx1 = sb.max[0] + ov, fy0 = sb.min[1] - ov, fy1 = sb.max[1] + ov;
      const r = Math.min(3, (fy1 - fy0) / 2 - 0.01);
      const footCS = s.t(s.t(s.t(CS.square([fx1 - fx0, fy1 - fy0])).translate([fx0, fy0])).offset(-r, 'Round'));
      const foot = s.t(s.t(footCS.offset(r, 'Round')).extrude(footH));
      solid = s.t(st.add(foot));
      result.tag.foot = [fx0, yb + sink - footH, fx1, yb + sink];
    }

    const sb3 = solid.boundingBox();
    const w = sb3.max[0] - sb3.min[0], h = sb3.max[1] - sb3.min[1];
    const m = s.t(solid.translate([-(sb3.min[0] + sb3.max[0]) / 2, -(sb3.min[1] + sb3.max[1]) / 2, -sb3.min[2]]));
    const [x0, y0] = bbox(footprint);
    const name = texts.map((o) => o.text.trim().split('\n')[0]).find((x) => x) ?? (lower.isEmpty() ? 'schriftzug' : 'anhaenger');
    const mesh = finishMesh(wasm, s, name, m);
    if (mesh.shells > 1 && !loose.length) warnings.push(`${mesh.shells} getrennte Körper.`);
    const local0 = (c: CrossSection) => s.t(c.translate([-x0, -y0])).toPolygons();
    const part: LetterPartResult = {
      ...mesh,
      id: 'tag',
      base: lower.isEmpty() ? 'none' : 'contour',
      // lying: the footprint; standing: width and height of the sign with its foot
      sizeMm: standing ? [w, sb3.max[2] - sb3.min[2]] : [w, h],
      loose: loose.length,
      thin: problems.length > 0,
      minSize: textMin,
      rotated: false,
      overlay: { base: local0(lower), text: local0(upper), problem: local0(problem) },
    };
    result.parts = [part];
    result.fits = (w <= p.bedWidth && h <= p.bedDepth) || (h <= p.bedWidth && w <= p.bedDepth);
    if (!result.fits) warnings.push(`Das Teil ist größer als die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm) – kleiner machen oder die Arbeitsfläche in den Einstellungen anpassen.`);
    return result;
  } finally {
    s.free();
  }
}
