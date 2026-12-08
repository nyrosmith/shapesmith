import type { CrossSection, Manifold, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import type { BarSeg, Params } from './params';
import { blurredGray, boxBlur, downscale, upscale, fieldFromGray, marchingSquares, otsuThreshold, signedArea, type Loop, type RasterImage } from './trace';
import { analyzeColors, colorEdgeField, faintLineMask } from './color';

export interface MeshData {
  positions: Float32Array; // xyz
  indices: Uint32Array;
}

export interface Part {
  name: string;
  mesh: MeshData;
  status: string; // manifold-3d status
  shells: number;
  volume: number; // mm³
}

export interface Overlay {
  outline: SimplePolygon[];
  details: SimplePolygon[];
  thin: SimplePolygon[];
  bars: SimplePolygon[];
  /** bars as segments in mm (image orientation, unmirrored) – used by the bar editor */
  barSegments: BarSeg[];
  /** imprint parts that are still not connected to the rim (image orientation) */
  loose: SimplePolygon[];
  /** areas added because gaps below the minimum detail size were closed or dots enlarged */
  merged: SimplePolygon[];
  /** details removed because they would be illegible after baking */
  dropped: SimplePolygon[];
}

/** What the automatic mode decided (shown to the user). */
export interface Resolved {
  threshold: number;
  inverted: boolean;
  outlineShape: 'shape' | 'hull' | 'circle' | 'rect';
  interior: 'none' | 'lines' | 'edges';
  closeGaps: number;
  thickened: boolean;
  /** how deep the imprint inside the cutter presses into the dough (mm) */
  impression: number;
  /** distance between blade tip and imprint (mm) */
  imprintDepth: number;
  stampRelief: number;
}

export interface BuildResult {
  resolved: Resolved;
  /** smallest recommended size (mm) and what limits it */
  recommended: Recommendation;
  /** total height of the cutter (grows with the dough thickness) */
  cutterHeight: number;
  /** how the parts were placed on the print bed */
  /** fits: everything at once; eachFits: every part on its own */
  layout: { fits: boolean; eachFits: boolean; bed: [number, number] };
  /** true when the result has an imprint inside the cutter, i.e. bars can be edited */
  barsEditable: boolean;
  parts: Part[];
  overlay: Overlay;
  sizeMm: [number, number];
  warnings: string[];
  info: string[];
}

/** Collects WASM objects so they can be freed after a build. */
export class Scope {
  private items: { delete(): void }[] = [];
  t<T extends { delete(): void }>(x: T): T {
    this.items.push(x);
    return x;
  }
  free() {
    for (const i of this.items) {
      try {
        i.delete();
      } catch {
        /* already freed */
      }
    }
    this.items = [];
  }
}

/**
 * cache: optional store for the size recommendation. It does not depend on the chosen size,
 * so callers can keep one cache per image and skip the (slow) search when only the size changes.
 */
/** 2D shape of a motif in mm (y up): outline (filled) and the interior lines/edges on it */
export interface MotifShape {
  outline: SimplePolygon[];
  details: SimplePolygon[];
  interior: 'none' | 'lines' | 'edges';
}

/**
 * Only the image analysis of the cookie tool – tracing, outline, interior lines, thickening of
 * thin lines – without the baking rules, size recommendation and solids. Used for image parts
 * of other tools (e.g. a logo as key ring). params.size = longest side in mm.
 */
export function analyzeMotif(wasm: ManifoldToplevel, image: RasterImage, params: Params): MotifShape {
  const box: { motif?: MotifShape } = {};
  build(wasm, image, { ...params, autoDetail: false }, undefined, box);
  return box.motif!;
}

export function build(
  wasm: ManifoldToplevel,
  image: RasterImage,
  requested: Params,
  cache?: Map<string, Recommendation>,
  motifOnly?: { motif?: MotifShape },
): BuildResult {
  const { CrossSection: CS, Manifold: M } = wasm;
  // the cutter is high enough for the dough plus room below the flange
  const p: Params = { ...requested, bladeHeight: Math.max(requested.bladeHeight, requested.doughThickness + 5) };
  wasm.setMinCircularEdgeLength(0.4);
  const s = new Scope();
  const warnings: string[] = [];
  const info: string[] = [];

  try {
    // ---------- 1. trace ----------
    // small images (low-res logos) are upscaled first, large ones reduced to the working resolution
    const img = upscale(downscale(image, p.resolution), Math.min(500, p.resolution));
    // blur is specified for a 700 px image; scale it so small images are not washed out
    const blurPx = Math.round((p.blur * Math.max(img.width, img.height)) / 700);
    // automatic: ink = colour distance to the background (works for any background colour);
    // manual: plain brightness, optionally inverted
    const colors = p.autoInvert ? analyzeColors(img) : null;
    let gray: Float32Array;
    if (colors) {
      gray = colors.gray;
      for (let i = 0; i < 3 && blurPx >= 1; i++) gray = boxBlur(gray, img.width, img.height, blurPx);
    } else gray = blurredGray(img, blurPx);
    const threshold = p.autoThreshold ? Math.min(0.9, Math.max(otsuThreshold(gray), colors?.inkCut ?? 0)) : p.threshold;
    const inverted = colors ? colors.darkBackground : p.invertImage;
    const fieldInvert = colors ? false : p.invertImage;
    const loops: Loop[] = marchingSquares(fieldFromGray(gray, threshold, fieldInvert), img.width, img.height).filter(
      (l) => Math.abs(signedArea(l)) > 1,
    );
    if (loops.length === 0) throw new UserError('Im Bild wurde keine Form gefunden.');

    // ink region in pixel space (y down)
    let inkPx = s.t(new CS(loops, 'EvenOdd'));
    inkPx = s.t(inkPx.simplify(0.15));

    // outline (holes filled) in px to find the scale
    const outlinePx = fillHoles(CS, s, inkPx);
    const b = outlinePx.bounds();
    const wPx = b.max[0] - b.min[0];
    const hPx = b.max[1] - b.min[1];
    const k = p.size / Math.max(wPx, hPx); // mm per px
    const cx = (b.min[0] + b.max[0]) / 2;
    const cy = (b.min[1] + b.max[1]) / 2;
    const toMm = (c: CrossSection) => s.t(s.t(c.translate([-cx, -cy])).scale([k, -k]));
    let pxMm = k; // size of one image pixel in mm (updated when the outline is rescaled)

    let ink = toMm(inkPx);
    // hairlines that fade out in a low-res image: follow them and give them an imprintable width
    // (only for small images that were upscaled – in a sharp image thin strokes are drawn as
    // intended, and the soft ends of sharp tips would only get knobs)
    const scale = img.width / image.width;
    if (colors && p.faintLines && p.lineWidth > 0 && scale > 1.2) {
      const strong = new Uint8Array(gray.length);
      for (let i = 0; i < gray.length; i++) strong[i] = gray[i] < threshold ? 1 : 0;
      const mask = faintLineMask(colors, img.width, img.height, strong, scale, Math.round(p.lineWidth / 2 / k));
      const field = new Float32Array(mask.length);
      for (let i = 0; i < mask.length; i++) field[i] = mask[i] - 0.5;
      const lineLoops = marchingSquares(field, img.width, img.height);
      if (lineLoops.length) {
        const centre = toMm(s.t(new CS(lineLoops, 'EvenOdd')));
        // the traced centre line is about one pixel wide
        const lines = s.t(centre.offset(Math.max(0.05, p.lineWidth / 2 - 0.5 * k), 'Round'));
        if (!lines.isEmpty()) {
          ink = s.t(ink.add(lines));
          info.push('Feine Linien im Bild nachgezogen.');
        }
      }
    }
    // drop specks
    if (p.noiseArea > 0) ink = s.t(CS.compose(ink.decompose().map((c) => s.t(c)).filter((c) => c.area() >= p.noiseArea)));
    if (ink.isEmpty()) throw new UserError('Nach dem Entfernen kleiner Flecken bleibt nichts übrig.');

    // borders between different colours inside the motif (e.g. blue chevron on a red shield)
    let colorEdges = s.t(CS.compose([]));
    if (colors && colors.clusters >= 2) {
      const edgeLoops = marchingSquares(colorEdgeField(colors, img.width, img.height), img.width, img.height);
      if (edgeLoops.length) {
        colorEdges = toMm(s.t(s.t(new CS(edgeLoops, 'EvenOdd')).simplify(0.15)));
        colorEdges = s.t(CS.compose(colorEdges.decompose().map((c) => s.t(c)).filter((c) => c.area() >= p.noiseArea)));
      }
    }

    // ---------- 2. outline ----------
    const filled = fillHoles(CS, s, ink);
    const countParts = (c: CrossSection) => c.decompose().map((x) => s.t(x)).length;
    const close = (c: CrossSection, r: number) => (r > 0 ? s.t(s.t(c.offset(r, 'Round')).offset(-r, 'Round')) : c);
    let closeGaps = p.autoCloseGaps ? 0 : p.closeGaps;
    let shape = p.outlineShape;
    const nFilled = countParts(filled);
    if (shape === 'auto') {
      shape = 'shape';
      if (nFilled > 1 && p.autoCloseGaps) {
        // a drawing with a few broken lines: close small gaps until it is one piece
        const r = [0.5, 1, 2, 3].find((r) => countParts(close(filled, r)) === 1);
        if (r !== undefined && nFilled <= 3) closeGaps = r;
        // many separate pieces (logo, lettering): give the cookie a common outline instead
        else if (nFilled > 3) shape = 'hull';
      }
    }
    // closing the gaps between a few parts: keep only what joins two parts (a bridge); what the
    // closing fills along one part only (narrow notches, e.g. between the strokes of a letter)
    // stays open – the outline keeps the shape of the motif
    const bridge = (c: CrossSection, r: number) => {
      const joined = close(c, r);
      const pieces = c.decompose().map((x) => s.t(x));
      const added = s.t(joined.subtract(c)).decompose().map((x) => s.t(x));
      const bridges = added.filter((a) => {
        const near = s.t(a.offset(0.05, 'Round'));
        return pieces.filter((q) => !s.t(near.intersect(q)).isEmpty()).length >= 2;
      });
      return bridges.length ? s.t(CS.union([c, ...bridges])) : joined;
    };
    let outline: CrossSection;
    const m = p.outlineMargin;
    if (shape === 'shape') outline = closeGaps > 0 && p.autoCloseGaps ? bridge(filled, closeGaps) : close(filled, closeGaps);
    else if (shape === 'hull') outline = s.t(s.t(filled.hull()).offset(m, 'Round'));
    else {
      const fb = filled.bounds();
      const mx = (fb.min[0] + fb.max[0]) / 2, my = (fb.min[1] + fb.max[1]) / 2;
      if (shape === 'circle') {
        let r = 0;
        for (const poly of s.t(filled.hull()).toPolygons()) for (const [x, y] of poly) r = Math.max(r, Math.hypot(x - mx, y - my));
        outline = s.t(s.t(CS.circle(r + m, 128)).translate([mx, my]));
      } else {
        const w = fb.max[0] - fb.min[0] + 2 * m, h = fb.max[1] - fb.min[1] + 2 * m;
        const rad = Math.min(w, h) * 0.12;
        const box = s.t(s.t(CS.square([w, h], true)).translate([mx, my]));
        outline = s.t(s.t(box.offset(-rad, 'Round')).offset(rad, 'Round'));
      }
    }
    // the outline may have grown (margin): rescale everything so the cookie has the requested size
    {
      const bb = outline.bounds();
      const f = p.size / Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]);
      const c: [number, number] = [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2];
      const fit = (x: CrossSection) => s.t(s.t(x.translate(c)).scale(f));
      outline = fit(outline);
      ink = fit(ink);
      colorEdges = fit(colorEdges);
      pxMm *= f;
    }
    const synthetic = shape !== 'shape';
    const nOutline = countParts(outline);
    if (nOutline > 1 && p.objectType !== 'stamp')
      info.push(`${nOutline} getrennte Umrisse – es entstehen ${nOutline} Ausstecher auf einer Platte.`);

    const ob = outline.bounds();
    const sizeMm: [number, number] = [ob.max[0] - ob.min[0], ob.max[1] - ob.min[1]];

    // ---------- 3. interior details ----------
    let interior = p.interior;
    if (interior === 'auto') {
      const inkRatio = ink.area() / outline.area();
      // openings: in a generated outline (hull, circle …) everything around the ink; in the shape
      // of the motif only the motif's own holes – not what closing its gaps filled in
      const holes = s.t((synthetic ? outline : fillHoles(CS, s, ink)).subtract(ink)).decompose().map((c) => s.t(c));
      const significantHoles = holes.filter((c) => c.area() >= Math.max(2 * p.noiseArea, outline.area() * 0.002));
      // thin strokes cover little of the shape -> line drawing;
      // solid shape with openings or several colours -> trace edges; otherwise just the outline
      const innerColorEdges = s.t(colorEdges.intersect(s.t(outline.offset(-p.edgeWidth, 'Round')))).area();
      interior = inkRatio < 0.5 ? 'lines' : significantHoles.length || innerColorEdges > outline.area() * 0.002 ? 'edges' : 'none';
    }

    let details = s.t(CS.compose([]));
    if (interior === 'lines') {
      let e = p.outerEdgeRemoval;
      // a generated outline (hull, circle, ...) has no drawn border line to remove
      if (e < 0) e = synthetic ? 0.5 : estimateStroke(ink) * 1.15 + 0.2;
      details = s.t(ink.intersect(s.t(outline.offset(-e, 'Round'))));
    } else if (interior === 'edges') {
      const hw = p.edgeWidth / 2;
      let ring = s.t(s.t(ink.offset(hw, 'Round')).subtract(s.t(ink.offset(-hw, 'Round'))));
      if (!colorEdges.isEmpty()) {
        // traced colour borders are ~3 px wide; widen them to roughly the requested edge width
        const grow = Math.max(0, hw - 1.5 * pxMm);
        ring = s.t(ring.add(grow > 0 ? s.t(colorEdges.offset(grow, 'Round')) : colorEdges));
      }
      details = s.t(ring.intersect(s.t(outline.offset(-p.edgeWidth, 'Round'))));
    }
    if (p.lineThicken !== 0 && !details.isEmpty()) details = s.t(details.offset(p.lineThicken, 'Round'));
    details = s.t(details.simplify(0.02));


    // parts of the interior that are narrower than the minimum wall
    const thinParts = (d: CrossSection, minWall: number) => {
      if (d.isEmpty() || minWall <= 0) return s.t(CS.compose([]));
      const r = minWall / 2 - 0.01;
      const opened = s.t(s.t(d.offset(-r, 'Round')).offset(r, 'Round'));
      const t = s.t(s.t(d.subtract(opened)).offset(-0.02));
      return s.t(CS.compose(t.decompose().map((c) => s.t(c)).filter((c) => c.area() > 0.05)));
    };
    if (motifOnly) {
      // analysis only (see analyzeMotif): thicken lines that are too thin to print and stop here
      if (p.autoThicken && !thinParts(details, p.minWall).isEmpty()) {
        const widen = thinParts(details, p.minWall * 1.2);
        details = s.t(s.t(details.add(s.t(widen.offset(p.minWall * 0.6, 'Round')))).intersect(outline));
      }
      motifOnly.motif = { outline: outline.toPolygons(), details: details.toPolygons(), interior };
      return undefined as unknown as BuildResult;
    }
    // smallest size at which the motif keeps its details and the cookie has no fragile parts
    const recKey = JSON.stringify({ ...requested, size: 0, bars: [], objectType: '', doughThickness: 0, stampRelief: 0 });
    let recommended = cache?.get(recKey);
    if (!recommended) {
      recommended = recommendSize(CS, s, outline, details, p.size, p.minDetail, interior === 'lines');
      cache?.set(recKey, recommended);
    }
    const why = recommended.by === 'outline' ? 'schmale Stellen im Umriss brechen leicht' : 'feine Details laufen beim Backen zu';
    if (recommended.tooFine)
      warnings.push(`Das Motiv ist sehr fein: auch bei ${recommended.size} mm ${why.replace(' leicht', '')} – Motiv vereinfachen oder Verlust in Kauf nehmen.`);
    else if (p.size < recommended.size)
      warnings.push(`Für dieses Motiv werden mindestens ${recommended.size} mm empfohlen – darunter ${why}.`);
    // details that would disappear when baking (dough runs into gaps and small dots under ~3 mm)
    let merged = s.t(CS.compose([]));
    let dropped = s.t(CS.compose([]));
    let detailChanges = { merged: 0, enlarged: 0, dropped: 0 };
    if (p.autoDetail && p.minDetail > 0 && !details.isEmpty()) {
      const r = bakeable(CS, s, details, p.minDetail, outline);
      details = r.details;
      merged = r.merged;
      dropped = r.dropped;
      detailChanges = r.counts;
      const notes: string[] = [];
      if (detailChanges.merged) notes.push(`${detailChanges.merged}× kleine Öffnungen gefüllt`);
      if (detailChanges.enlarged) notes.push(`${detailChanges.enlarged}× kleine Punkte vergrößert`);
      if (detailChanges.dropped) notes.push(`${detailChanges.dropped}× zu feine Details entfernt`);
      if (notes.length) info.push(`Details unter ${p.minDetail} mm laufen beim Backen zu: ${notes.join(', ')}.`);
      if (detailChanges.dropped) info.push('Für mehr Details die Größe erhöhen.');
    }
    // printability: widen ribs thinner than the minimum wall (detected with some margin so
    // borderline sections are included); the rest of the drawing keeps its shape
    let thickened = false;
    if (p.autoThicken && !thinParts(details, p.minWall).isEmpty()) {
      const widen = thinParts(details, p.minWall * 1.2);
      details = s.t(s.t(details.add(s.t(widen.offset(p.minWall * 0.6, 'Round')))).intersect(outline));
      details = s.t(details.simplify(0.02));
      thickened = true;
    }
    const thin = thinParts(details, p.minWall);
    if (!thin.isEmpty())
      warnings.push(`Innenlinien teilweise dünner als ${p.minWall} mm (rot markiert) – sie drucken evtl. nicht.`);

    // ---------- 4. depths from the dough thickness ----------
    // imprint inside the cutter: press about a third into the dough, at least 1.5 mm,
    // but always leave 1 mm below; the stamp relief follows the same thickness
    const t = p.doughThickness;
    const impression = p.autoDepth ? Math.min(Math.max(1.5, t / 3), Math.max(0.5, t - 1)) : Math.max(0, t - p.imprintDepth);
    const imprintDepth = p.autoDepth ? t - impression : p.imprintDepth;
    // a stamp on its own has its relief depth set directly (the dough thickness plays no role);
    // with a cutter it follows the dough thickness like the imprint
    const stampRelief = p.objectType === 'stamp' || !p.autoDepth ? p.stampRelief : Math.min(3, Math.max(1.2, t * 0.4));

    // ---------- 5. solids ----------
    const parts: { name: string; m: Manifold }[] = [];
    let barsCs = s.t(CS.compose([]));
    let barSegs: BarSeg[] = []; // mm, geometry (mirrored) space
    let loose = s.t(CS.compose([]));
    let barsEditable = false;
    const mir = (c: CrossSection) => (p.mirror ? s.t(c.mirror([1, 0])) : c);

    const wantsCutter = p.objectType === 'cutter' || p.objectType === 'cutterStamp';
    const wantsStamp = p.objectType === 'stamp' || p.objectType === 'cutterStamp';

    if (wantsCutter) {
      const O = mir(outline);
      const bt = p.bladeThickness;
      const H = p.bladeHeight;

      // Outer body = blade + support wall + flange as filled shapes. The opening is subtracted
      // once afterwards, so all parts share one clean inner wall.
      const outer: Manifold[] = [];
      const filledOffset = (w: number, h: number) => outer.push(s.t(s.t(O.offset(w, 'Round')).extrude(h)));
      // Wall in full thickness up to the cutting edge, which slopes to the tip width over a
      // fixed height (like a knife: thick back, short bevel); a 45° chamfer joins the flange.
      // No steps in the side wall, the same profile for every size.
      const ch = p.tipWidth < bt ? Math.min(p.chamferHeight, H - p.baseHeight - 0.5) : 0;
      if (ch > 0) outer.push(sweep(M, s, O, [[0, bt], [H - ch, bt], [H, p.tipWidth]]));
      else filledOffset(bt, H);
      if (p.baseHeight > 0 && p.baseWidth > 0) {
        filledOffset(bt + p.baseWidth, p.baseHeight);
        const f = Math.min(1.5, p.baseWidth / 2, Math.max(0, H - ch - p.baseHeight - 0.5));
        if (f >= 0.3) outer.push(sweep(M, s, O, [[0, bt + f], [p.baseHeight, bt + f], [p.baseHeight + f, bt]], 0.08));
      }
      const hole = s.t(s.t(O.extrude(H + 2)).translate([0, 0, -1]));
      const solids: Manifold[] = [s.t(s.t(M.union(outer)).subtract(hole))];

      // imprint
      const hasImprint = p.objectType === 'cutter' && interior !== 'none' && !details.isEmpty();
      const wantsGrid = p.objectType === 'cutter' && p.gridBars;
      // everything at base level (flange, imprint floors); bars must tie it to the blade
      let baseLayer = s.t(s.t(O.offset(bt + p.baseWidth, 'Round')).subtract(O));
      let D = s.t(CS.compose([]));
      if (hasImprint) {
        D = mir(details);
        const hImp = Math.max(p.baseHeight + 0.5, H - imprintDepth);
        if (t < 5)
          info.push('Bei dünnem Teig wird die Prägung im Ausstecher ungenau – „Ausstecher + Stempel“ ist dafür besser geeignet.');
        solids.push(s.t(D.extrude(hImp)));
        // floor connects imprint lines at base level; it reaches into the blade wall so it fuses
        if (!p.edgesOnly && p.imprintBaseWidth > 0) {
          const floor = s.t(s.t(D.offset(p.imprintBaseWidth, 'Round')).intersect(s.t(O.offset(bt / 2))));
          solids.push(s.t(floor.extrude(p.baseHeight)));
          baseLayer = s.t(baseLayer.add(floor));
        } else {
          baseLayer = s.t(baseLayer.add(D));
        }
      }
      if (hasImprint || wantsGrid) {
        barsEditable = true;
        const clip = s.t(O.offset(bt / 2));
        if (p.autoBars) {
          // regular grid (pressing surface and stiffening), then extra bars for anything still loose
          const grid = wantsGrid ? gridBars(CS, s, O, clip, p.gridSpacing, p.barWidth) : { cs: s.t(CS.compose([])), segs: [] };
          const r = hasImprint
            ? connectIslands(CS, s, s.t(baseLayer.add(grid.cs)), D, O, p.barWidth, bt)
            : { cs: s.t(CS.compose([])), segs: [] };
          barsCs = s.t(grid.cs.add(r.cs));
          barSegs = [...grid.segs, ...r.segs];
          if (!grid.cs.isEmpty()) info.push(`Gitter aus Querstegen (alle ${p.gridSpacing} mm) als Druckfläche und Versteifung.`);
          if (!r.cs.isEmpty()) info.push('Lose Innenteile wurden mit zusätzlichen Stegen am Rand verbunden.');
        } else if (p.bars.length) {
          // user-drawn bars (stored in image orientation as fraction of the size)
          const sx = p.mirror ? -p.size : p.size;
          barSegs = p.bars.map((b) => ({ x1: b.x1 * sx, y1: b.y1 * p.size, x2: b.x2 * sx, y2: b.y2 * p.size, w: b.w }));
          barsCs = s.t(s.t(CS.union(barSegs.map((b) => segmentRect(CS, s, b)))).intersect(clip));
        }
        if (!barsCs.isEmpty()) solids.push(s.t(barsCs.extrude(p.baseHeight)));
        // anything at base level that still has no connection to the blade would fall out
        const blade = s.t(s.t(O.offset(bt, 'Round')).subtract(O));
        const looseParts = s.t(baseLayer.add(barsCs)).decompose().map((c) => s.t(c)).filter((c) => s.t(c.intersect(blade)).isEmpty());
        loose = s.t(CS.compose(looseParts));
      }
      parts.push({ name: 'ausstecher', m: s.t(M.union(solids)) });
    }

    if (wantsStamp) {
      const tol = p.objectType === 'cutterStamp' ? p.stampTolerance : 0;
      const S = mir(tol > 0 ? s.t(outline.offset(-tol, 'Round')) : outline);
      let relief = mir(details);
      if (p.stampInvert) relief = s.t(s.t(S.offset(-0.6, 'Round')).subtract(relief));
      relief = s.t(relief.intersect(S));
      if (relief.isEmpty() && !p.stampInvert) {
        // plain silhouette: press a border line just inside the edge instead of a flat plate
        const inset = s.t(S.offset(-1.5, 'Round'));
        relief = s.t(inset.subtract(s.t(inset.offset(-p.edgeWidth, 'Round'))));
        if (!relief.isEmpty()) info.push('Motiv ohne Innenkontur – der Stempel prägt eine Randlinie.');
      }
      const solids: Manifold[] = [s.t(S.extrude(p.stampBack))];
      if (!relief.isEmpty())
        solids.push(s.t(s.t(relief.extrude(stampRelief + p.stampBack / 2)).translate([0, 0, p.stampBack / 2])));
      else warnings.push('Stempel hat keine Innenkontur – es entsteht nur eine glatte Platte.');
      const m = s.t(M.union(solids));
      parts.push({ name: 'stempel', m });
    }

    // ---------- 6. arrange on the print bed ----------
    const layout = arrange(M, s, parts, p.bedWidth, p.bedDepth);
    if (!layout.fits) {
      if (parts.length > 1 && layout.eachFits)
        warnings.push(
          `Ausstecher und Stempel passen nicht gemeinsam auf die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm) – einzeln drucken (STL) oder im Slicer auf zwei Platten verteilen.`,
        );
      else warnings.push(`Größer als die Arbeitsfläche (${p.bedWidth} × ${p.bedDepth} mm) – Größe verringern oder die Arbeitsfläche auf der Startseite anpassen.`);
    }

    // ---------- 7. meshes ----------
    const out: Part[] = parts.map(({ name, m }) => finishMesh(wasm, s, name, m));

    for (const part of out) {
      if (part.status !== 'NoError') warnings.push(`${part.name}: manifold-Status ${part.status}`);
      const expected = part.name === 'ausstecher' ? nOutline : 1;
      if (part.shells > expected)
        warnings.push(`${part.name}: ${part.shells} getrennte Körper – lose Teile fallen beim Drucken heraus.`);
    }

    return {
      resolved: { threshold, inverted, outlineShape: shape, interior, closeGaps, thickened, impression, imprintDepth, stampRelief },
      recommended,
      cutterHeight: p.bladeHeight,
      layout: { fits: layout.fits, eachFits: layout.fits || layout.eachFits, bed: [p.bedWidth, p.bedDepth] },
      barsEditable,
      parts: out,
      overlay: {
        outline: outline.toPolygons(),
        details: details.toPolygons(),
        thin: thin.toPolygons(),
        merged: merged.toPolygons(),
        dropped: dropped.toPolygons(),
        bars: (p.mirror ? s.t(barsCs.mirror([1, 0])) : barsCs).toPolygons(),
        barSegments: barSegs.map((b) => (p.mirror ? { ...b, x1: -b.x1, x2: -b.x2 } : b)),
        loose: (p.mirror ? s.t(loose.mirror([1, 0])) : loose).toPolygons(),
      },
      sizeMm,
      warnings,
      info,
    };
  } finally {
    s.free();
  }
}

/**
 * Turns a manifold into the exported mesh. Clean-up loop:
 *  - simplify(5 µm) collapses slivers and zero-area triangles left by the booleans
 *  - booleans on coplanar faces can leave topologically separate vertices at identical
 *    positions; weld them (as any STL reader would) and re-import into manifold-3d,
 *    which rejects the mesh if the welded result is not a closed 2-manifold
 * Repeats until the exported mesh has neither duplicates nor degenerate triangles.
 */
export function finishMesh(wasm: ManifoldToplevel, s: Scope, name: string, raw: Manifold): Part {
  const M = wasm.Manifold;
  const meshOf = (x: Manifold): MeshData => {
    const mesh = x.getMesh();
    const positions = new Float32Array(mesh.numVert * 3);
    for (let i = 0; i < mesh.numVert; i++)
      for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * mesh.numProp + c];
    return { positions, indices: new Uint32Array(mesh.triVerts) };
  };
  let m = s.t(raw.simplify(0.005));
  let final: { mesh: MeshData; m: Manifold } | null = null;
  for (let pass = 0; pass < 3; pass++) {
    const { positions, indices } = meshOf(m);
    final = { mesh: { positions, indices }, m };
    const welded = weld(positions, indices);
    if (welded.positions.length === positions.length && countDegenerate(welded) === 0) break;
    try {
      const m2 = s.t(new M(new wasm.Mesh({ numProp: 3, vertProperties: welded.positions, triVerts: welded.indices })));
      if (String(m2.status()) !== 'NoError' || m2.isEmpty()) break;
      final = { mesh: welded, m: m2 };
      m = s.t(m2.simplify(0.005));
    } catch {
      break;
    }
  }
  // simplifying can leave a sliver without volume at a seam (e.g. a letter edge): not a body
  const comps = final!.m.decompose().map((x) => s.t(x));
  const real = comps.filter((x) => x.volume() > 1e-4);
  if (real.length && real.length < comps.length) {
    const m3 = s.t(M.compose(real));
    final = { mesh: meshOf(m3), m: m3 };
  }
  return {
    name,
    mesh: final!.mesh,
    status: String(final!.m.status()),
    shells: real.length || comps.length,
    volume: final!.m.volume(),
  };
}

export class UserError extends Error {}

/**
 * Outer wall with a profile that gets thinner upwards: rings [z, wall thickness] from bottom to top
 * (the thickness must not grow upwards). Built as the Minkowski sum of the outline with the
 * solid of revolution of that profile, i.e. the union of convex hulls of the profile placed at
 * consecutive contour vertices. Used for the sloped tip, the support wall running out into the
 * blade and the chamfer at the flange – no steps in the side wall.
 * The inner half is removed later by subtracting the opening, leaving the inner wall vertical.
 */
function sweep(M: ManifoldToplevel['Manifold'], s: Scope, O: CrossSection, rings: [number, number][], tol = 0.03, n = 12): Manifold {
  // polygon circumscribing the circle, so the offset is never smaller than requested
  const k = 1 / Math.cos(Math.PI / n);
  const profile = (x: number, y: number): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (const [z, r] of rings)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        out.push([x + r * k * Math.cos(a), y + r * k * Math.sin(a), z]);
      }
    return out;
  };
  const pieces: Manifold[] = [];
  for (const poly of s.t(O.simplify(tol)).toPolygons()) {
    const pts = poly.map(([x, y]) => profile(x, y));
    for (let i = 0; i < poly.length; i++) pieces.push(s.t(M.hull([...pts[i], ...pts[(i + 1) % poly.length]])));
  }
  return s.t(M.union(pieces));
}

/** Union of the outer contours of all components (holes removed). */
export function fillHoles(CS: ManifoldToplevel['CrossSection'], s: Scope, c: CrossSection): CrossSection {
  const outers: SimplePolygon[] = [];
  for (const comp of c.decompose()) {
    s.t(comp);
    const polys = comp.toPolygons();
    let best = polys[0];
    let bestA = -Infinity;
    for (const poly of polys) {
      const a = Math.abs(signedArea(poly as Loop));
      if (a > bestA) {
        bestA = a;
        best = poly;
      }
    }
    if (best) outers.push(best);
  }
  return s.t(new CS(outers, 'NonZero'));
}

/** Rough stroke width of thin line art: 2·area / perimeter. */
function estimateStroke(c: CrossSection): number {
  let per = 0;
  for (const poly of c.toPolygons()) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
      per += Math.hypot(poly[i][0] - poly[j][0], poly[i][1] - poly[j][1]);
  }
  if (per === 0) return 0.5;
  return Math.min(4, Math.max(0.3, (2 * c.area()) / per));
}

/** Rectangle of width b.w along the segment, with a little overhang at both ends. */
function segmentRect(CS: ManifoldToplevel['CrossSection'], s: Scope, b: BarSeg): CrossSection {
  const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
  const ang = (Math.atan2(b.y2 - b.y1, b.x2 - b.x1) * 180) / Math.PI;
  const r = s.t(s.t(CS.square([len + b.w, b.w])).translate([-b.w / 2, -b.w / 2]));
  return s.t(s.t(r.rotate(ang)).translate([b.x1, b.y1]));
}

/**
 * Connect base-level islands (imprint parts not touching the blade) to the rim.
 * For each island, half-bars from its centre in 16 directions are tried; a bar costs its
 * length plus a heavy penalty for every mm² of other imprint it runs across, so bars prefer
 * short routes through empty space (between letters rather than across them).
 * The cheapest bars are taken first; islands crossed by an earlier bar need no own bar.
 */
function connectIslands(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  baseLayer: CrossSection,
  D: CrossSection,
  O: CrossSection,
  barWidth: number,
  bt: number,
): { cs: CrossSection; segs: BarSeg[] } {
  const blade = s.t(s.t(O.offset(bt, 'Round')).subtract(O));
  const touches = (a: CrossSection, b: CrossSection) => !s.t(a.intersect(b)).isEmpty();
  const floating = baseLayer
    .decompose()
    .map((c) => s.t(c))
    .filter((c) => !touches(c, blade));
  if (!floating.length) return { cs: s.t(CS.compose([])), segs: [] };

  const clip = s.t(O.offset(bt / 2));
  const ob = clip.bounds();
  const reach = Math.hypot(ob.max[0] - ob.min[0], ob.max[1] - ob.min[1]) + 2;
  const DIRS = 16;
  const PENALTY = 5; // length-equivalent mm per mm² of crossed imprint

  type Cand = { island: number; piece: CrossSection; seg: BarSeg; cost: number };
  const best: Cand[] = [];
  floating.forEach((island, idx) => {
    const ib = island.bounds();
    const cx = (ib.min[0] + ib.max[0]) / 2;
    const cy = (ib.min[1] + ib.max[1]) / 2;
    const others = s.t(D.subtract(s.t(island.offset(0.2))));
    let top: Cand | null = null;
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * 2 * Math.PI;
      const dx = Math.cos(a), dy = Math.sin(a);
      const ray = segmentRect(CS, s, { x1: cx, y1: cy, x2: cx + dx * reach, y2: cy + dy * reach, w: barWidth });
      const piece = s
        .t(ray.intersect(clip))
        .decompose()
        .map((c) => s.t(c))
        .find((pc) => touches(pc, island));
      if (!piece) continue;
      // segment extent along the ray
      let tMax = 0;
      for (const poly of piece.toPolygons()) for (const [x, y] of poly) tMax = Math.max(tMax, (x - cx) * dx + (y - cy) * dy);
      const crossed = s.t(piece.intersect(others)).area();
      const cost = tMax + PENALTY * crossed;
      if (!top || cost < top.cost)
        top = { island: idx, piece, cost, seg: { x1: cx, y1: cy, x2: cx + dx * (tMax - hwInset(barWidth)), y2: cy + dy * (tMax - hwInset(barWidth)), w: barWidth } };
    }
    if (top) best.push(top);
  });

  best.sort((a, b) => a.cost - b.cost);
  const connected = new Set<number>();
  const chosen: Cand[] = [];
  for (const c of best) {
    if (connected.has(c.island)) continue;
    chosen.push(c);
    floating.forEach((f, j) => {
      if (j === c.island || touches(c.piece, f)) connected.add(j);
    });
  }
  return { cs: s.t(CS.union(chosen.map((c) => c.piece))), segs: chosen.map((c) => c.seg) };
}

/** segmentRect overhangs by w/2 at the ends; compensate so the stored segment reproduces the bar. */
const hwInset = (w: number) => w / 2;

/** Merge vertices with identical coordinates and drop triangles that collapse. */
export function weld(positions: Float32Array, indices: Uint32Array): MeshData {
  const map = new Map<string, number>();
  const remap = new Uint32Array(positions.length / 3);
  const pos: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const key = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]}`;
    let id = map.get(key);
    if (id === undefined) {
      id = pos.length / 3;
      map.set(key, id);
      pos.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    }
    remap[i] = id;
  }
  const tri: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]], b = remap[indices[t + 1]], c = remap[indices[t + 2]];
    if (a !== b && b !== c && a !== c) tri.push(a, b, c);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(tri) };
}

/** Triangles with (numerically) zero area. */
function countDegenerate({ positions: P, indices: I }: MeshData): number {
  let n = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-12) n++;
  }
  return n;
}

/**
 * Place the parts on a bed of w × d mm (centred on the origin). A single part is centred.
 * Two parts: the first goes into one corner, the second into the opposite corner, trying all
 * 90° rotations of both – opposite corners keep them as far apart as possible, so round or
 * irregular parts that would not fit side by side often fit diagonally. The parts' real
 * footprints (not bounding boxes) are checked for overlap.
 */
function arrange(
  M: ManifoldToplevel['Manifold'],
  s: Scope,
  parts: { name: string; m: Manifold }[],
  w: number,
  d: number,
): { fits: boolean; eachFits: boolean } {
  const MARGIN = 3, GAP = 5;
  const bed = { x0: -w / 2 + MARGIN, y0: -d / 2 + MARGIN, x1: w / 2 - MARGIN, y1: d / 2 - MARGIN };
  const fitsBed = (b: { min: number[]; max: number[] }) =>
    b.max[0] - b.min[0] <= bed.x1 - bed.x0 + 1e-6 && b.max[1] - b.min[1] <= bed.y1 - bed.y0 + 1e-6;
  const rot = (m: Manifold, deg: number) => (deg ? s.t(m.rotate([0, 0, deg])) : m);
  const box = (m: Manifold) => {
    const b = m.boundingBox();
    return { min: [b.min[0], b.min[1]], max: [b.max[0], b.max[1]] };
  };
  // centre every part first
  for (const part of parts) {
    const b = box(part.m);
    part.m = s.t(part.m.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, 0]));
  }
  const eachFits = parts.every((pt) => [0, 90].some((r) => fitsBed(box(rot(pt.m, r)))));
  if (parts.length === 1) {
    if (!fitsBed(box(parts[0].m))) {
      const r = rot(parts[0].m, 90);
      if (fitsBed(box(r))) parts[0].m = r;
    }
    return { fits: fitsBed(box(parts[0].m)), eachFits };
  }

  const [a, b] = parts;
  const W = bed.x1 - bed.x0, D = bed.y1 - bed.y0;
  const footprint = (m: Manifold) => s.t(s.t(m.project()).offset(GAP / 2, 'Round'));
  const overlaps = (ma: Manifold, mb: Manifold) => !s.t(footprint(ma).intersect(footprint(mb))).isEmpty();
  const fitsTogether = (ma: Manifold, mb: Manifold) => {
    const u = box(s.t(M.union([ma, mb])));
    return u.max[0] - u.min[0] <= W + 1e-6 && u.max[1] - u.min[1] <= D + 1e-6;
  };
  const accept = (ma: Manifold, mb: Manifold) => {
    const u = box(s.t(M.union([ma, mb])));
    const c = [-(u.min[0] + u.max[0]) / 2, -(u.min[1] + u.max[1]) / 2, 0] as [number, number, number];
    a.m = s.t(ma.translate(c));
    b.m = s.t(mb.translate(c));
    return { fits: true, eachFits };
  };
  const rotations: [number, number][] = [];
  for (const ra of [0, 90, 180, 270]) for (const rb of [0, 90, 180, 270]) rotations.push([ra, rb]);

  // 1. tidy: side by side, then one above the other
  for (const [ra, rb] of rotations) {
    const ma = rot(a.m, ra), mb = rot(b.m, rb);
    const ba = box(ma), bb = box(mb);
    const side = s.t(mb.translate([ba.max[0] - bb.min[0] + GAP, 0, 0]));
    if (fitsTogether(ma, side) && !overlaps(ma, side)) return accept(ma, side);
    const stack = s.t(mb.translate([0, ba.max[1] - bb.min[1] + GAP, 0]));
    if (fitsTogether(ma, stack) && !overlaps(ma, stack)) return accept(ma, stack);
  }
  // 2. diagonal: opposite corners, then pull together as far as the real footprints allow
  for (const [ra, rb] of rotations) {
    const ma = rot(a.m, ra), mb = rot(b.m, rb);
    const ba = box(ma), bb = box(mb);
    if (!fitsBed(ba) || !fitsBed(bb)) continue;
    const ta = s.t(ma.translate([bed.x0 - ba.min[0], bed.y0 - ba.min[1], 0]));
    const tb = s.t(mb.translate([bed.x1 - bb.max[0], bed.y1 - bb.max[1], 0]));
    if (overlaps(ta, tb)) continue;
    const ca = box(ta), cb = box(tb);
    const dx = (cb.min[0] + cb.max[0]) / 2 - (ca.min[0] + ca.max[0]) / 2;
    const dy = (cb.min[1] + cb.max[1]) / 2 - (ca.min[1] + ca.max[1]) / 2;
    let lo = 0, hi = 1; // fraction of the centre distance b moves towards a
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (overlaps(ta, s.t(tb.translate([-dx * mid, -dy * mid, 0])))) hi = mid;
      else lo = mid;
    }
    return accept(ta, s.t(tb.translate([-dx * lo, -dy * lo, 0])));
  }
  // no common layout: put them side by side (the slicer can split them onto two plates)
  const ba = box(a.m), bb = box(b.m);
  b.m = s.t(b.m.translate([ba.max[0] - bb.min[0] + GAP * 2, 0, 0]));
  return { fits: false, eachFits };
}

/**
 * Make imprint details survive baking. Every part is handled on its own – neighbouring parts
 * (e.g. letters of a word) are never fused, because a solid block is no more legible than a gap:
 *  - enclosed openings inside a part narrower than minDetail are filled (open curves untouched)
 *  - a part whose small openings are larger than the part itself is removed (it would be a blob)
 *  - small dots: >= minDetail/2 are enlarged to minDetail, smaller ones removed; enlarged dots
 *    that then run into each other in groups of three or more (a texture) are removed as well
 */
function bakeable(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  details: CrossSection,
  minDetail: number,
  outline: CrossSection,
): {
  details: CrossSection;
  merged: CrossSection;
  filled: CrossSection;
  dropped: CrossSection;
  counts: { merged: number; enlarged: number; dropped: number };
} {
  const r = minDetail / 2;
  const filledOpenings: CrossSection[] = [];
  const counts = { merged: 0, enlarged: 0, dropped: 0 };
  const keep: CrossSection[] = [];
  const drop: CrossSection[] = [];
  const added: CrossSection[] = [];
  const dots: { orig: CrossSection; grown: CrossSection }[] = [];
  for (const part of details.decompose().map((x) => s.t(x))) {
    const a0 = part.area();
    const b = part.bounds();
    const extent = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]);
    if (extent < minDetail) {
      if (extent >= minDetail / 2) {
        dots.push({ orig: part, grown: s.t(s.t(part.offset((minDetail - extent) / 2, 'Round')).intersect(outline)) });
      } else {
        drop.push(part);
        counts.dropped++;
      }
      continue;
    }
    // enclosed openings (like the inside of an "o") narrower than minDetail fill up when baking;
    // open curves and notches are left alone – a smile stays a line
    const holes = s
      .t(s.t(fillHoles(CS, s, part)).subtract(part))
      .decompose()
      .map((h) => s.t(h))
      .filter((h) => s.t(h.offset(-r + 0.01, 'Round')).isEmpty());
    if (!holes.length) {
      keep.push(part);
      continue;
    }
    const filling = s.t(CS.union(holes));
    if (filling.area() > a0) {
      // mostly openings (e.g. a tiny letter or a mesh): would bake into a blob
      drop.push(part);
      counts.dropped++;
    } else {
      keep.push(s.t(part.add(filling)));
      added.push(filling);
      filledOpenings.push(filling);
      counts.merged++;
    }
  }
  // enlarged dots that run into each other in groups form an illegible texture
  if (dots.length) {
    const groups = s.t(CS.union(dots.map((d) => d.grown))).decompose().map((x) => s.t(x));
    for (const g of groups) {
      const members = dots.filter((d) => !s.t(d.grown.intersect(g)).isEmpty());
      if (members.length >= 3) {
        // one entry for the whole group, so its total size decides whether it is reported
        drop.push(s.t(CS.union(members.map((m) => m.orig))));
      } else
        for (const m of members) {
          keep.push(m.grown);
          added.push(s.t(m.grown.subtract(m.orig)));
          counts.enlarged++;
        }
    }
  }
  // tiny remnants (e.g. bits of the outline line left in a corner) are dropped silently
  counts.dropped = drop.filter((d) => d.area() >= minDetail * minDetail).length;
  return {
    details: s.t(CS.union(keep)),
    merged: s.t(CS.union(added)),
    filled: s.t(CS.union(filledOpenings)),
    dropped: s.t(CS.union(drop)),
    counts,
  };
}

/**
 * Straight bars in both directions every `spacing` mm across the outline, centred on it.
 * Lines closer than a third of the spacing to the outline's edge are skipped (too short to help).
 */
function gridBars(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  O: CrossSection,
  clip: CrossSection,
  spacing: number,
  w: number,
): { cs: CrossSection; segs: BarSeg[] } {
  const b = O.bounds();
  const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
  const segs: BarSeg[] = [];
  const lines = (lo: number, hi: number, c: number) => {
    const out: number[] = [];
    const n = Math.floor((hi - lo) / 2 / spacing + 0.5);
    for (let k = -n; k <= n; k++) {
      const v = c + k * spacing;
      if (v - lo > spacing / 3 && hi - v > spacing / 3) out.push(v);
    }
    return out;
  };
  for (const x of lines(b.min[0], b.max[0], cx)) segs.push({ x1: x, y1: b.min[1] - 1, x2: x, y2: b.max[1] + 1, w });
  for (const y of lines(b.min[1], b.max[1], cy)) segs.push({ x1: b.min[0] - 1, y1: y, x2: b.max[0] + 1, y2: y, w });
  if (!segs.length) return { cs: s.t(CS.compose([])), segs };
  const cs = s.t(s.t(CS.union(segs.map((g) => segmentRect(CS, s, g)))).intersect(clip));
  return { cs, segs };
}

/** Candidate sizes for the recommendation (mm). */
const SIZE_STEPS = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140, 160, 180, 200];
/** share of the imprint (weighted by part size) that may be lost at the recommended size */
const MAX_DETAIL_LOSS = 0.1;
/** gap between two separate imprint parts below which the dough between them runs together (mm) */
const MIN_GAP = 1.5;
/** narrowest part of the outline that does not break off easily (mm) */
const MIN_NECK = 6;
/** share of the outline that may lie in parts narrower than MIN_NECK */
const MAX_NECK_LOSS = 0.04;

/**
 * Smallest size at which the cookie keeps its imprint and has no fragile parts.
 *  - imprint: every part is judged on its own and weighted by its size, so each letter of a
 *    word counts and tiny remnants hardly do. A part is lost if it is smaller than half the
 *    minimum detail, if a quarter of it lies within MIN_GAP of another part, or – for line drawings –
 *    if one of its enclosed openings (the inside of an "o", at least 2 % of the part) would
 *    close up. Lines that are merely too thin to print
 *    are not counted: they are widened automatically and stay recognisable.
 *  - outline: at most a small share of the cookie may lie in parts narrower than MIN_NECK.
 * Both only get better with size, so the steps are searched with bisection.
 */
export function recommendSize(
  CS: ManifoldToplevel['CrossSection'],
  s: Scope,
  outline: CrossSection,
  details: CrossSection,
  size: number,
  minDetail: number,
  countOpenings: boolean,
): Recommendation {
  const at = (c: CrossSection, S: number) => s.t(c.scale(S / size));
  const outlineOk = (S: number) => {
    const o = at(outline, S);
    const r = MIN_NECK / 2;
    const opened = s.t(s.t(o.offset(-r, 'Round')).offset(r, 'Round'));
    return o.area() - opened.area() <= MAX_NECK_LOSS * o.area();
  };
  const parts = details.decompose().map((x) => s.t(x));
  const detailsOk = (S: number) => {
    if (!parts.length) return true;
    const all = at(details, S);
    let total = 0, lost = 0;
    for (const part0 of parts) {
      const part = at(part0, S);
      const b = part.bounds();
      const extent = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]);
      total += extent;
      // too small to show at all
      let fails = extent < minDetail / 2;
      // largely so close to its neighbours that the dough in between runs together (tightly set
      // letters); a single point of contact, e.g. a star tip near a line, does not count
      if (!fails) {
        const others = s.t(all.subtract(s.t(part.offset(0.05, 'Round'))));
        const near = s.t(part.intersect(s.t(others.offset(MIN_GAP, 'Round')))).area();
        fails = near > 0.25 * part.area();
      }
      // an enclosed opening (the inside of an "o") that closes up – line drawings only;
      // pixel-sized flaws of the source image (< 2 % of the part) are ignored
      if (!fails && countOpenings) {
        const filled = s.t(fillHoles(CS, s, part));
        const minHole = 0.02 * filled.area();
        fails = s
          .t(filled.subtract(part))
          .decompose()
          .some((h) => (s.t(h), h.area() >= minHole && s.t(h.offset(-minDetail / 2 + 0.01, 'Round')).isEmpty()));
      }
      if (fails) lost += extent;
    }
    return lost <= MAX_DETAIL_LOSS * total;
  };
  // Infinity: not even the largest step is enough
  const first = (ok: (S: number) => boolean) => {
    let lo = 0, hi = SIZE_STEPS.length - 1;
    if (!ok(SIZE_STEPS[hi])) return Infinity;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ok(SIZE_STEPS[mid])) hi = mid;
      else lo = mid + 1;
    }
    return SIZE_STEPS[lo];
  };
  const forOutline = first(outlineOk);
  const forDetails = first(detailsOk);
  const min = Math.max(forOutline, forDetails);
  const by = min <= SIZE_STEPS[0] ? 'none' : forDetails >= forOutline ? 'details' : 'outline';
  const largest = SIZE_STEPS[SIZE_STEPS.length - 1];
  return Number.isFinite(min) ? { size: min, by, tooFine: false } : { size: largest, by, tooFine: true };
}

/** smallest recommended size; tooFine: even the largest size keeps not enough of the motif */
export interface Recommendation {
  size: number;
  by: 'details' | 'outline' | 'none';
  tooFine: boolean;
}
