import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { build } from '../src/core/geometry';
import { defaultParams, type Params } from '../src/core/params';
import { toStl, to3mf, to3mfSets } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';
import type { RasterImage } from '../src/core/trace';
import { unzipSync } from 'fflate';

type Sdf = (x: number, y: number) => number; // < 0 inside

function raster(w: number, h: number, sdf: Sdf): RasterImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      const v = Math.max(0, Math.min(1, 0.5 + d)) * 255; // anti-aliased
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}

const circle = (cx: number, cy: number, r: number): Sdf => (x, y) => Math.hypot(x - cx, y - cy) - r;
const ringSdf = (cx: number, cy: number, r: number, t: number): Sdf => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - t / 2;
const union = (...f: Sdf[]): Sdf => (x, y) => Math.min(...f.map((g) => g(x, y)));

// line drawing: face with outline ring, two eyes (floating dots) and a mouth arc
const face = raster(
  400,
  400,
  union(ringSdf(200, 200, 170, 8), circle(140, 160, 18), circle(260, 160, 18), (x, y) => {
    const d = Math.abs(Math.hypot(x - 200, y - 200) - 90) - 4;
    return y > 230 ? d : Math.max(d, 230 - y);
  }),
);
// filled silhouette: blob of two circles
const blob = raster(400, 300, union(circle(140, 150, 110), circle(280, 150, 90)));
// two separate shapes
const twoShapes = raster(400, 200, union(circle(100, 100, 70), circle(300, 100, 70)));

let wasm: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

function verify(img: RasterImage, over: Partial<Params>) {
  const p = { ...defaultParams, ...over };
  const res = build(wasm, img, p);
  for (const part of res.parts) {
    expect(part.status).toBe('NoError');
    // direct mesh
    const r1 = checkMesh(part.mesh.positions, part.mesh.indices);
    expect(r1.errors).toEqual([]);
    // round trip through the STL file
    const stl = parseStl(toStl([part.mesh]));
    const r2 = checkMesh(stl.positions, stl.indices);
    expect(r2.errors).toEqual([]);
    expect(r2.shells).toBe(part.shells);
    expect(Math.abs(r2.volume - part.volume) / part.volume).toBeLessThan(1e-3);
  }
  return res;
}

describe('cookie cutter geometry', () => {
  it('plain cutter has expected size and is one body', () => {
    const res = verify(face, { objectType: 'cutter', interior: 'none', size: 80 });
    expect(res.parts).toHaveLength(1);
    expect(res.parts[0].shells).toBe(1);
    expect(Math.max(...res.sizeMm)).toBeCloseTo(80, 1);
    const P = res.parts[0].mesh.positions;
    let zmax = 0, xmax = 0;
    for (let i = 0; i < P.length; i += 3) { zmax = Math.max(zmax, P[i + 2]); xmax = Math.max(xmax, P[i]); }
    expect(zmax).toBeCloseTo(defaultParams.bladeHeight, 2);
    // cookie radius 40 + blade + base width
    expect(xmax).toBeCloseTo(40 + defaultParams.bladeThickness + defaultParams.baseWidth, 0);
  });

  it('imprint cutter connects floating eyes with bars', () => {
    const res = verify(face, { objectType: 'cutter', interior: 'lines' });
    expect(res.parts[0].shells).toBe(1);
    expect(res.overlay.bars.length).toBeGreaterThan(0);
  });

  it('auto bars come back as editable segments and leave nothing loose', () => {
    const res = verify(face, { objectType: 'cutter', interior: 'lines' });
    expect(res.barsEditable).toBe(true);
    expect(res.overlay.barSegments.length).toBeGreaterThan(0);
    expect(res.overlay.loose).toEqual([]);
  });

  it('manual bars: none -> loose parts reported, own bars -> connected', () => {
    const base = { objectType: 'cutter' as const, interior: 'lines' as const, autoBars: false };
    const none = verify(face, { ...base, bars: [] });
    expect(none.overlay.loose.length).toBeGreaterThan(0);
    expect(none.parts[0].shells).toBeGreaterThan(1);
    // eyes sit at y ≈ +0.1 of the size: one horizontal bar through both, plus one through the mouth
    const eyesY = 0.1, w = 3;
    const fixed = verify(face, {
      ...base,
      bars: [
        { x1: -0.6, y1: eyesY, x2: 0.6, y2: eyesY, w },
        { x1: 0, y1: -0.6, x2: 0, y2: 0.6, w },
      ],
    });
    expect(fixed.overlay.loose).toEqual([]);
    expect(fixed.parts[0].shells).toBe(1);
  });

  it('without bars the floating eyes are reported', () => {
    const res = verify(face, { objectType: 'cutter', interior: 'lines', autoBars: false, edgesOnly: true });
    expect(res.parts[0].shells).toBeGreaterThan(1);
    expect(res.warnings.join()).toMatch(/getrennte Körper/);
  });

  it('edge trace on a filled silhouette', () => {
    verify(blob, { objectType: 'cutter', interior: 'edges' });
  });

  it('cutter + stamp produces two separate parts with clearance', () => {
    const res = verify(face, { objectType: 'cutterStamp', interior: 'lines' });
    expect(res.parts.map((p) => p.name)).toEqual(['ausstecher', 'stempel']);
    expect(res.parts[1].shells).toBe(1);
  });

  it('inverted stamp', () => {
    verify(face, { objectType: 'stamp', interior: 'lines', stampInvert: true });
  });

  it('separate shapes give separate cutters, hull joins them', () => {
    const a = verify(twoShapes, { interior: 'none' });
    expect(a.parts[0].shells).toBe(2);
    const b = verify(twoShapes, { interior: 'none', outlineShape: 'hull' });
    expect(b.parts[0].shells).toBe(1);
  });

  it('mirroring flips x', () => {
    const half = raster(300, 200, union(circle(80, 100, 60), (x, y) => Math.max(Math.abs(x - 200) - 40, Math.abs(y - 100) - 20)));
    const a = build(wasm, half, { ...defaultParams, objectType: 'cutter', interior: 'none', mirror: false, baseWidth: 0 });
    const b = build(wasm, half, { ...defaultParams, objectType: 'cutter', interior: 'none', mirror: true, baseWidth: 0 });
    const minX = (m: Float32Array) => { let v = Infinity; for (let i = 0; i < m.length; i += 3) v = Math.min(v, m[i]); return v; };
    const maxX = (m: Float32Array) => { let v = -Infinity; for (let i = 0; i < m.length; i += 3) v = Math.max(v, m[i]); return v; };
    expect(minX(a.parts[0].mesh.positions)).toBeCloseTo(-maxX(b.parts[0].mesh.positions), 3);
  });

  it('3mf contains a model with millimetre units', () => {
    const res = build(wasm, face, { ...defaultParams, objectType: 'cutterStamp' });
    const files = unzipSync(to3mf(res.parts));
    const model = new TextDecoder().decode(files['3D/3dmodel.model']);
    expect(model).toContain('unit="millimeter"');
    expect((model.match(/<object /g) ?? []).length).toBe(2);
  });

  it('3MF sets: a set of several parts is one object of components', () => {
    const res = verify(face, {});
    const [a, b] = res.parts.map((p) => ({ name: p.name, mesh: p.mesh }));
    const model = new TextDecoder().decode(unzipSync(to3mfSets([{ name: 'Anna', parts: [a, b] }, { name: 'Ben', parts: [a] }]))['3D/3dmodel.model']);
    expect((model.match(/<object /g) ?? []).length).toBe(4);
    expect((model.match(/<component /g) ?? []).length).toBe(2);
    expect((model.match(/<item /g) ?? []).length).toBe(2);
  });
});

describe('automatic mode', () => {
  it('detects a line drawing', () => {
    const res = verify(face, {});
    expect(res.resolved.interior).toBe('lines');
    expect(res.resolved.inverted).toBe(false);
  });
  it('detects a plain silhouette', () => {
    expect(verify(blob, {}).resolved.interior).toBe('none');
  });
  it('a silhouette stamp gets a border line instead of a flat plate', () => {
    const res = verify(blob, { objectType: 'stamp' });
    expect(res.warnings).toEqual([]);
    expect(res.info.join()).toMatch(/Randlinie/);
  });
  it('detects a silhouette with openings', () => {
    const holed = raster(400, 300, (x, y) => Math.max(union(circle(140, 150, 110), circle(280, 150, 90))(x, y), -circle(140, 150, 30)(x, y)));
    expect(verify(holed, {}).resolved.interior).toBe('edges');
  });
  it('detects a light motif on dark background', () => {
    const neg = raster(300, 300, circle(150, 150, 100));
    for (let i = 0; i < neg.data.length; i += 4) neg.data[i] = neg.data[i + 1] = neg.data[i + 2] = 255 - neg.data[i];
    const res = verify(neg, { interior: 'none' });
    expect(res.resolved.inverted).toBe(true);
    expect(Math.max(...res.sizeMm)).toBeCloseTo(80, 0);
  });
  it('closes small gaps to get one outline', () => {
    // two halves separated by a 4 px slit (~1 mm at this size)
    const split = raster(320, 320, (x, y) => Math.max(circle(160, 160, 150)(x, y), 2 - Math.abs(x - 160)));
    const res = verify(split, { interior: 'none' });
    expect(res.parts[0].shells).toBe(1);
    expect(res.resolved.closeGaps).toBeGreaterThan(0);
  });
  it('gives a multi-part motif (logo, lettering) a common outline', () => {
    const dots = raster(400, 200, union(...[0, 1, 2, 3, 4, 5].map((i) => circle(40 + i * 64, 100, 22))));
    const res = verify(dots, {});
    expect(res.resolved.outlineShape).toBe('hull');
    expect(res.parts[0].shells).toBe(1);
    expect(Math.max(...res.sizeMm)).toBeCloseTo(80, 1);
  });
  it('widens lines thinner than the minimum wall', () => {
    const fine = raster(400, 400, union(ringSdf(200, 200, 180, 6), ringSdf(200, 200, 80, 2.6)));
    const res = verify(fine, { interior: 'lines', minWall: 0.8 });
    expect(res.resolved.thickened).toBe(true);
    expect(res.overlay.thin).toEqual([]);
  });
});

describe('dough thickness', () => {
  const zs = (P: Float32Array) => { const z = new Set<number>(); for (let i = 2; i < P.length; i += 3) z.add(Math.round(P[i] * 100) / 100); return z; };
  for (const [t, imp] of [[5, 5 / 3], [6, 2], [8, 8 / 3], [3, 1.5]] as const) {
    it(`${t} mm dough: imprint presses ${imp.toFixed(2)} mm`, () => {
      const res = verify(face, { objectType: 'cutter', interior: 'lines', doughThickness: t });
      expect(res.resolved.impression).toBeCloseTo(imp, 5);
      // top of the imprint walls sits that far below the blade tip
      expect(zs(res.parts[0].mesh.positions).has(Math.round((res.cutterHeight - (t - imp)) * 100) / 100)).toBe(true);
    });
  }
  it('thin dough suggests cutter + stamp', () => {
    expect(verify(face, { objectType: 'cutter', interior: 'lines', doughThickness: 4 }).info.join()).toMatch(/Stempel/);
    expect(verify(face, { objectType: 'cutter', interior: 'lines', doughThickness: 6 }).info.join()).not.toMatch(/dünnem Teig/);
  });
  it('stamp relief follows the dough thickness with a cutter, is set directly for a stamp alone', () => {
    expect(verify(face, { objectType: 'cutterStamp', doughThickness: 3 }).resolved.stampRelief).toBeCloseTo(1.2, 5);
    expect(verify(face, { objectType: 'cutterStamp', doughThickness: 6 }).resolved.stampRelief).toBeCloseTo(2.4, 5);
    // stamp alone: the dough thickness has no influence
    expect(verify(face, { objectType: 'stamp', doughThickness: 3 }).resolved.stampRelief).toBeCloseTo(defaultParams.stampRelief, 5);
    const r = verify(face, { objectType: 'stamp', stampRelief: 1.8 });
    expect(r.resolved.stampRelief).toBeCloseTo(1.8, 5);
    let zmax = 0; const P = r.parts[0].mesh.positions; for (let i = 2; i < P.length; i += 3) zmax = Math.max(zmax, P[i]);
    expect(zmax).toBeCloseTo(defaultParams.stampBack + 1.8, 3);
  });
});

describe('large sizes', () => {
  const disc = raster(300, 300, circle(150, 150, 140));
  const bbox = (m: { positions: Float32Array }) => {
    const P = m.positions; const mn = [Infinity, Infinity], mx = [-Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 2; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
    return { mn, mx };
  };
  it('same blade and wall at every size; the height follows the dough', () => {
    const top = (m: { positions: Float32Array }) => {
      let z = 0;
      for (let i = 2; i < m.positions.length; i += 3) z = Math.max(z, m.positions[i]);
      return z;
    };
    for (const size of [40, 120]) {
      const r = verify(disc, { size, objectType: 'cutter', interior: 'none' });
      expect(r.cutterHeight).toBe(defaultParams.bladeHeight);
      expect(top(r.parts[0].mesh)).toBeCloseTo(defaultParams.bladeHeight, 3);
    }
    const thick = verify(disc, { size: 80, objectType: 'cutter', interior: 'none', doughThickness: 10 });
    expect(thick.cutterHeight).toBe(15);
    expect(top(thick.parts[0].mesh)).toBeCloseTo(15, 3);
  });
  it('120 mm round set fits a 250 mm bed diagonally', () => {
    const res = verify(disc, { size: 120, objectType: 'cutterStamp' });
    expect(res.layout.fits).toBe(true);
    const all = res.parts.map((p) => bbox(p.mesh));
    for (const b of all) for (let k = 0; k < 2; k++) { expect(b.mn[k]).toBeGreaterThanOrEqual(-125); expect(b.mx[k]).toBeLessThanOrEqual(125); }
    expect(res.warnings).toEqual([]);
  });
  it('reports when a set does not fit, and when a single part is too big', () => {
    const set = build(wasm, disc, { ...defaultParams, size: 150, objectType: 'cutterStamp' });
    expect(set.layout.fits).toBe(false);
    expect(set.warnings.join()).toMatch(/nicht gemeinsam/);
    const huge = build(wasm, disc, { ...defaultParams, size: 260, objectType: 'cutter' });
    expect(huge.warnings.join()).toMatch(/Größer als die Arbeitsfläche/);
  });
});

describe('details that would disappear when baking', () => {
  // outline ring (≈ 0.23 mm/px at 80 mm), two bars 1.8 mm apart (separate parts, stay apart),
  // a ring with a 2 mm opening (gets filled), a cluster of small squares with sub-mm gaps
  // (illegible texture), a 2.3 mm dot (enlarged) and a large 6 mm dot (unchanged)
  const rect = (x0: number, y0: number, x1: number, y1: number): Sdf => (x, y) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
  const squares: Sdf[] = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) squares.push(rect(220 + i * 12, 240 + j * 12, 228 + i * 12, 248 + j * 12));
  const img = raster(400, 400, union(
    ringSdf(200, 200, 175, 8),
    rect(120, 120, 220, 126), rect(120, 134, 220, 140),
    ...squares,
    circle(140, 260, 5),
    circle(280, 150, 13),
    ringSdf(150, 200, 9, 9),
  ));
  it('closes narrow gaps, enlarges small dots, removes illegible clusters', () => {
    const res = verify(img, { objectType: 'cutter', interior: 'lines' });
    const msg = res.info.join(' ');
    expect(msg).toMatch(/kleine Öffnungen gefüllt/);
    expect(msg).toMatch(/kleine Punkte vergrößert/);
    expect(msg).toMatch(/zu feine Details entfernt/);
    expect(res.overlay.merged.length).toBeGreaterThan(0);
    expect(res.overlay.dropped.length).toBeGreaterThan(0);
    // the two bars 1.8 mm apart are separate parts and must not be fused
    const bars = res.overlay.details.filter((poly) => {
      const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]);
      return Math.max(...xs) - Math.min(...xs) > 15 && Math.min(...ys) > 12 && Math.max(...ys) < 19;
    });
    expect(bars.length).toBe(2);
  });
  it('can be switched off', () => {
    const res = verify(img, { objectType: 'cutter', interior: 'lines', autoDetail: false });
    expect(res.overlay.dropped).toEqual([]);
    expect(res.info.join(' ')).not.toMatch(/Backen/);
  });
});

describe('size recommendation', () => {
  // letters set tightly: 5 blocks 3 px apart inside a ring (≈ 0.5 mm gaps at 60 mm)
  const rect = (x0: number, y0: number, x1: number, y1: number): Sdf => (x, y) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
  const word = raster(400, 400, union(ringSdf(200, 200, 175, 8), ...[0, 1, 2, 3, 4].map((i) => rect(115 + i * 35, 180, 147 + i * 35, 230))));
  it('recommends a larger size for tightly set details and warns below it', () => {
    const res = verify(word, { objectType: 'cutterStamp', interior: 'lines', size: 60 });
    expect(res.recommended.by).toBe('details');
    expect(res.recommended.size).toBeGreaterThan(60);
    expect(res.warnings.join()).toMatch(/mindestens \d+ mm empfohlen/);
    const big = verify(word, { objectType: 'cutterStamp', interior: 'lines', size: res.recommended.size });
    expect(big.warnings.join()).not.toMatch(/empfohlen/);
  });
  it('a plain shape needs no particular size', () => {
    expect(verify(blob, { interior: 'none' }).recommended.by).toBe('none');
  });
  it('narrow parts of the outline set the minimum', () => {
    const star: Sdf = (x, y) => {
      const a = Math.atan2(y - 200, x - 200), r = Math.hypot(x - 200, y - 200);
      return r - (90 + 80 * Math.pow(Math.abs(Math.cos(2.5 * a)), 40));
    };
    const res = verify(raster(400, 400, star), { interior: 'none', size: 60 });
    expect(res.recommended.by).toBe('outline');
    expect(res.recommended.size).toBeGreaterThan(60);
  });
  it('reuses the recommendation from the cache when only the size changes', () => {
    const cache = new Map();
    build(wasm, word, { ...defaultParams, interior: 'lines', size: 60 }, cache);
    expect(cache.size).toBe(1);
    build(wasm, word, { ...defaultParams, interior: 'lines', size: 90 }, cache);
    expect(cache.size).toBe(1);
  });
});

describe('grid bars', () => {
  const disc = raster(300, 300, circle(150, 150, 140));
  it('cutter gets a symmetric grid every 20 mm, editable as segments', () => {
    const res = verify(disc, { objectType: 'cutter', interior: 'none', size: 100 });
    const segs = res.overlay.barSegments;
    const vertical = segs.filter((b) => b.x1 === b.x2).map((b) => b.x1).sort((a, b) => a - b);
    expect(vertical.length).toBe(5); // -40 … 40
    expect(vertical[0]).toBeCloseTo(-40, 1);
    expect(vertical[4]).toBeCloseTo(40, 1);
    expect(res.barsEditable).toBe(true);
    expect(res.parts[0].shells).toBe(1);
  });
  it('replaces most loose-part bars and is off for the set', () => {
    const withGrid = verify(face, { objectType: 'cutter', interior: 'lines' });
    expect(withGrid.overlay.loose).toEqual([]);
    const set = verify(face, { objectType: 'cutterStamp' });
    expect(set.overlay.barSegments).toEqual([]);
  });
  it('can be switched off', () => {
    const res = verify(disc, { objectType: 'cutter', interior: 'none', gridBars: false });
    expect(res.overlay.barSegments).toEqual([]);
  });
});

describe('sloped blade', () => {
  it('tapers linearly from blade thickness to tip width', () => {
    const disc = raster(300, 300, circle(150, 150, 140));
    const p = { objectType: 'cutter' as const, interior: 'none' as const, baseWidth: 0, size: 80, bladeThickness: 1, tipWidth: 0.4, chamferHeight: 4, bladeHeight: 14 };
    const res = verify(disc, p);
    const P = res.parts[0].mesh.positions;
    const maxR = (z: number) => {
      let r = 0;
      for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 2] - z) < 1e-3) r = Math.max(r, Math.hypot(P[i], P[i + 1]));
      return r;
    };
    // the profile polygon circumscribes the circle (12 segments)
    const k = 1 / Math.cos(Math.PI / 12);
    expect(maxR(14) - 40).toBeCloseTo(0.4 * k, 1);
    expect(maxR(10) - 40).toBeCloseTo(1 * k, 1);
    // no intermediate steps: only the two rings define the slope
    const zs = new Set<number>();
    for (let i = 2; i < P.length; i += 3) zs.add(Math.round(P[i] * 1000) / 1000);
    expect([...zs].filter((z) => z > 10.01 && z < 13.99)).toEqual([]);
  });

  it('side wall: full thickness up to the cutting edge, no steps, chamfer at the flange', () => {
    const disc = raster(300, 300, circle(150, 150, 140));
    const res = verify(disc, { objectType: 'cutter', interior: 'none', gridBars: false, size: 80 });
    const P = res.parts[0].mesh.positions;
    const p = defaultParams;
    // outer radii per height (inner wall is at r = 40)
    const byZ = new Map<number, number[]>();
    for (let i = 0; i < P.length; i += 3) {
      const z = Math.round(P[i + 2] * 1000) / 1000, r = Math.hypot(P[i], P[i + 1]) - 40;
      // above the flange, below the flat top of the tip
      if (z > p.baseHeight + 0.01 && z < p.bladeHeight - 0.01 && r > 0.05) (byZ.get(z) ?? byZ.set(z, []).get(z)!).push(r);
    }
    const zs = [...byZ.keys()].sort((a, b) => a - b);
    const k = 1 / Math.cos(Math.PI / 12);
    // a step shows as two outer radii at the same height
    for (const z of zs) {
      const rs = byZ.get(z)!;
      expect(Math.max(...rs) - Math.min(...rs)).toBeLessThan(0.15);
    }
    // per 0.5 mm band: getting thinner upwards, never steeper than 45° (facets of the
    // 8/12-sided profile polygons where the surfaces meet give a few hundredths of jitter)
    const band = new Map<number, number>();
    for (const z of zs) {
      const b = Math.floor(z * 2) / 2;
      band.set(b, Math.max(band.get(b) ?? 0, ...byZ.get(z)!));
    }
    const bs = [...band.keys()].sort((a, b) => a - b);
    for (let i = 1; i < bs.length; i++) {
      const drop = band.get(bs[i - 1])! - band.get(bs[i])!;
      expect(drop).toBeGreaterThan(-0.1);
      expect(drop / (bs[i] - bs[i - 1])).toBeLessThanOrEqual(1.1 * k + 0.12);
    }
    // full wall thickness right up to where the cutting edge starts
    expect(Math.max(...byZ.get(p.bladeHeight - p.chamferHeight)!)).toBeCloseTo(p.bladeThickness * k, 1);
  });
});

describe('randomised shapes', () => {
  // deterministic PRNG
  let seed = Number(process.env.SEED ?? 42);
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const types = ['cutter', 'stamp', 'cutterStamp'] as const;
  const interiors = ['none', 'lines', 'edges'] as const;
  for (let n = 0; n < Number(process.env.FUZZ ?? 24); n++) {
    it(`random #${n}`, () => {
      const parts: Sdf[] = [];
      const count = 2 + Math.floor(rnd() * 5);
      for (let i = 0; i < count; i++) {
        const cx = 60 + rnd() * 180, cy = 60 + rnd() * 180, r = 10 + rnd() * 60;
        parts.push(rnd() < 0.5 ? circle(cx, cy, r) : ringSdf(cx, cy, r, 3 + rnd() * 10));
      }
      const img = raster(300, 300, union(...parts));
      verify(img, {
        objectType: types[n % 3],
        interior: interiors[Math.floor(n / 3) % 3],
        size: 40 + rnd() * 80,
        doughThickness: rnd() < 0.7 ? 6 : 10,
        edgesOnly: rnd() < 0.3,
        blur: Math.floor(rnd() * 3),
        closeGaps: rnd() < 0.3 ? 2 : 0,
      });
    });
  }
});
