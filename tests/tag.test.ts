// Key ring editor: a design of objects (text, shapes, holes, ring) built into one part.
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PNG } from 'pngjs';
import { defaultLetterParams, FRAME_WIDTH, type GlyphRaster } from '../src/core/lettering';
import { buildTag, type TagAsset, type TagResult } from '../src/core/tag';
import { printMotif } from '../src/core/lettering';
import type { MotifShape } from '../src/core/geometry';
import { ellipsePoly, placePt, rectPoly, shapePolys, type Design, type DesignObj, type ShapeObj, type TextObj } from '../src/core/design';
import { toStl } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';

const DIR = join(__dirname, 'fixtures/lettering');
const meta = JSON.parse(readFileSync(join(DIR, 'fixtures.json'), 'utf8')) as Record<string, { text: string; baseline: number }>;
const raster = (name: string): GlyphRaster => {
  const png = PNG.sync.read(readFileSync(join(DIR, `${name}.png`)));
  const data = new Uint8Array(png.width * png.height);
  for (let i = 0; i < data.length; i++) data[i] = png.data[i * 4];
  return { width: png.width, height: png.height, data, baseline: meta[name].baseline };
};

let wasm: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const text = (over: Partial<TextObj> = {}): TextObj => ({ id: 't', type: 'text', text: 'Carmen', font: 'pacifico', spacing: 0, align: 'center', size: 10, x: 0, y: 0, rot: 0, ...over });
const shape = (over: Partial<ShapeObj>): ShapeObj => ({ id: 's', type: 'shape', shape: 'rect', w: 40, h: 20, x: 0, y: 0, rot: 0, op: 'add', ...over });
const run = (objects: DesignObj[], over: Partial<Design> = {}, rasters: Record<string, string> = { t: 'carmen' }, motifs: Record<string, MotifShape> = {}): TagResult =>
  buildTag(wasm, {
    design: { objects, frame: false, thickness: 3.5, ...over },
    assets: [...Object.entries(rasters).map(([id, n]): TagAsset => ({ id, raster: raster(n) })), ...Object.entries(motifs).map(([id, motif]): TagAsset => ({ id, motif }))],
    params: defaultLetterParams,
  });
const area = (q: number[][]) => Math.abs(q.reduce((a, [x, y], i) => a + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * y, 0) / 2);
const zLevels = (r: TagResult) => {
  const zs = new Set<number>();
  const P = r.parts[0].mesh.positions;
  for (let i = 2; i < P.length; i += 3) zs.add(Math.round(P[i] * 100) / 100);
  return [...zs].sort((a, b) => a - b);
};
const valid = (r: TagResult) => {
  const p = r.parts[0];
  const parsed = parseStl(toStl([p.mesh]));
  return checkMesh(parsed.positions, parsed.indices, 1);
};
const cs = (polys: number[][][]) => new wasm.CrossSection(polys as [number, number][][], 'EvenOdd');

describe('key ring editor', () => {
  it('text on a contour that follows it, ring at the left: one valid body', () => {
    const r = run([shape({ id: 'p', shape: 'contour', w: 1, h: 1 }), text(), { id: 'r', type: 'ring', d: 6, x: 0, y: 0, rot: 0, side: 'left' }]);
    expect(r.warnings).toEqual([]);
    expect(r.parts[0].shells).toBe(1);
    expect(valid(r).ok).toBe(true);
    // the ring sits left of the text
    expect((r.tag.updates.r as { x: number }).x).toBeLessThan(-15);
  });

  it('rectangle following the text grows around the text and a hole beside it; the hole does not touch the text', () => {
    const r = run([shape({ id: 'p', auto: true, radius: 4 }), text(), shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut', side: 'left' })], { frame: true });
    expect(r.warnings).toEqual([]);
    const u = r.tag.updates;
    const plate = u.p as { x: number; y: number; w: number; h: number };
    const hole = u.h as { x: number; y: number };
    // hole inside the plate, with a wall
    expect(hole.x - 3).toBeGreaterThan(plate.x - plate.w / 2 + 1.5);
    const base = cs(r.tag.overlay.base);
    // a hole: the centre is not part of the plate
    expect(base.intersect(wasm.CrossSection.circle(1).translate([hole.x, hole.y])).area()).toBeLessThan(0.01);
    expect(valid(r).ok).toBe(true);
    // the frame stands out along the edge
    expect(cs(r.tag.overlay.deco).area()).toBeGreaterThan(FRAME_WIDTH * (plate.w + plate.h) * 1.5);
  });

  it('text fitted into a fixed circle; a hole at the top is placed first and the text keeps clear of it', () => {
    const r = run([shape({ id: 'p', shape: 'ellipse', w: 50, h: 50 }), text({ fit: true, size: 30 }), shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut', side: 'top' })]);
    const t = r.tag.updates.t as { x: number; y: number; size: number };
    expect(t.size).toBeGreaterThan(3);
    expect(t.size).toBeLessThan(30);
    const h = r.tag.updates.h as { x: number; y: number };
    expect(h.y).toBeGreaterThan(12);
    expect(r.warnings.filter((w) => /schneidet|ragt/.test(w))).toEqual([]);
    expect(valid(r).ok).toBe(true);
    expect(r.parts[0].sizeMm[0]).toBeCloseTo(50, 0);
  });

  it('shapes are welded; a cut shape cuts through everything', () => {
    const r = run([shape({ id: 'a', w: 30, h: 20 }), shape({ id: 'b', shape: 'ellipse', w: 20, h: 20, x: 15 }), shape({ id: 'c', shape: 'star', w: 8, h: 8, op: 'cut', x: -8, sides: 5 })], {}, {});
    expect(r.parts[0].shells).toBe(1);
    const base = cs(r.tag.overlay.base);
    // welded: one piece, the area of both minus the star
    expect(base.decompose().length).toBe(1);
    expect(base.area()).toBeLessThan(30 * 20 + Math.PI * 100);
    expect(base.area()).toBeGreaterThan(30 * 20);
    expect(valid(r).ok).toBe(true);
  });

  it('a ring dragged somewhere sits at the nearest edge, flat at plate height', () => {
    const r = run([shape({ id: 'p', w: 40, h: 20 }), { id: 'r', type: 'ring', d: 6, x: 5, y: 30, rot: 0 }], {}, {});
    const u = r.tag.updates.r as { x: number; y: number };
    expect(u.x).toBeCloseTo(5, 0);
    // above the top edge (y = 10) by about the hole radius + clearance
    expect(u.y).toBeGreaterThan(10 + 3);
    expect(u.y).toBeLessThan(10 + 6);
    expect(r.parts[0].shells).toBe(1);
    // nothing raised: the plate (and the ring with it) is the whole thickness
    const zs = r.parts[0].mesh.positions.filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeCloseTo(3.5, 1);
  });

  it('text beside a fixed plate is reported; text away from it is a loose part', () => {
    const r = run([shape({ id: 'p', w: 30, h: 15 }), text({ x: 20 })]);
    expect(r.warnings.join()).toMatch(/ragen über die Platte/);
    const r2 = run([shape({ id: 'p', w: 30, h: 15 }), text({ x: 80 })]);
    expect(r2.warnings.join()).toMatch(/loses Teil/);
  });

  it('rotated text and a hole too near the edge (narrow plate) are reported', () => {
    const r = run([shape({ id: 'p', w: 40, h: 20 }), text({ rot: 90, size: 2 }), shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut', x: 16, y: 0 })]);
    expect(r.warnings.join()).toMatch(/schmäler/);
    const tb = cs(r.tag.overlay.base).bounds();
    expect(tb.max[0] - tb.min[0]).toBeCloseTo(40, 0);
  });

  it('without a plate the text is the part: one body, full thickness, joined by itself or on a line', () => {
    for (const join of ['auto', 'line'] as const) {
      const r = run([text({ join, size: 20 })]);
      expect(r.warnings).toEqual([]);
      expect(r.parts[0].shells).toBe(1);
      expect(r.parts[0].base).toBe('none');
      expect(zLevels(r)).toEqual([0, 3.5]);
      expect(valid(r).ok).toBe(true);
    }
    // a ring needs a plate
    const r = run([text({ size: 20 }), { id: 'r', type: 'ring', d: 6, x: 0, y: 0, rot: 0, side: 'left' }]);
    expect(r.warnings.join()).toMatch(/Öse braucht eine Platte/);
  });

  it('effects: engraved text is sunk into the plate (1.5 mm, at least 1 mm floor), cut text goes through with stencil bridges', () => {
    const plate = shape({ id: 'p', auto: true, radius: 3 });
    const eng = run([plate, text({ op: 'engrave', size: 14 })]);
    expect(eng.warnings).toEqual([]);
    // nothing raised: the plate is the whole 3.5 mm, engraved 1.5 mm deep
    expect(zLevels(eng)).toEqual([0, 2, 3.5]);
    expect(valid(eng).ok).toBe(true);
    // thin plate: at least 1 mm floor stays
    expect(zLevels(run([plate, text({ op: 'engrave', size: 14 })], { thickness: 2 }))).toEqual([0, 1, 2]);
    // stencil: "Carmen" has islands (a, e) – bridged, one body
    const st = run([plate, text({ op: 'cut', size: 14 })], {}, { t: 'carmen' });
    expect(st.parts[0].shells).toBe(1);
    expect(st.parts[0].loose).toBe(0);
    // the bridges are plate: more plate than without them would be possible (islands joined)
    expect(st.tag.overlay.base.length).toBeGreaterThan(0);
    expect(valid(st).ok).toBe(true);
  });

  it('a hole only through the raised level leaves the plate; through all it cuts both', () => {
    const plate = shape({ id: 'p', w: 50, h: 30 });
    const raisedSq = shape({ id: 'q', w: 30, h: 16, op: 'raised' });
    const top = run([plate, raisedSq, shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut', depth: 'top' })], {}, {});
    const all = run([plate, raisedSq, shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut' })], {}, {});
    const centre = (r: TagResult) => cs(r.tag.overlay.base).intersect(wasm.CrossSection.circle(1, 32)).area();
    expect(centre(top)).toBeGreaterThan(3);
    expect(centre(all)).toBeLessThan(0.01);
    expect(top.parts[0].volume).toBeGreaterThan(all.parts[0].volume);
    // nothing raised under it: says so
    expect(run([plate, shape({ id: 'h', shape: 'ellipse', w: 6, h: 6, op: 'cut', depth: 'top' })], {}, {}).warnings.join()).toMatch(/nur Oberschicht/);
  });

  it('stand-up sign: upright and leaning back, on a foot, one body standing on the bed', () => {
    for (const angle of [90, 65]) {
      const r = run([text({ size: 20, join: 'line' })], { stand: { angle }, thickness: 5 });
      expect(r.warnings).toEqual([]);
      const p = r.parts[0];
      expect(p.shells).toBe(1);
      expect(valid(r).ok).toBe(true);
      const P = p.mesh.positions;
      let z0 = Infinity, z1 = -Infinity;
      for (let i = 2; i < P.length; i += 3) {
        z0 = Math.min(z0, P[i]);
        z1 = Math.max(z1, P[i]);
      }
      expect(z0).toBeCloseTo(0, 5);
      // standing: much taller than the 5 mm thickness
      expect(z1).toBeGreaterThan(15);
      expect(r.tag.foot).toBeDefined();
    }
  });

  it('plates that follow the text: the lettering lies on the plate, text stands out by 1.5 mm', () => {
    for (const p of [
      shape({ id: 'p', auto: true, radius: 4 }),
      shape({ id: 'p', auto: true, radius: 30 }),
      shape({ id: 'p', shape: 'ellipse', auto: true }),
      shape({ id: 'p', shape: 'contour', margin: 5 }),
      shape({ id: 'p', shape: 'star', auto: true, sides: 5, w: 1, h: 1 }),
    ]) {
      const r = run([p, text({ size: 12 })]);
      const plate = cs(r.tag.overlay.base);
      const upper = cs(r.parts[0].overlay.text);
      expect(upper.area()).toBeGreaterThan(10);
      // the overlay of the part is in its own frame: compare there
      expect(upper.subtract(cs(r.parts[0].overlay.base)).area()).toBeLessThan(0.05);
      expect(plate.area()).toBeGreaterThan(upper.area());
      expect(r.warnings).toEqual([]);
      expect(valid(r).ok).toBe(true);
      expect(zLevels(r)).toEqual([0, 2, 3.5]);
    }
  }, 60000);

  it('ring at every side: the hole is free and keeps clear of the letters; hole size', () => {
    for (const side of ['left', 'right', 'top'] as const) {
      const r = run([shape({ id: 'p', shape: 'contour' }), text({ text: 'Anna', size: 14 }), { id: 'r', type: 'ring', d: side === 'top' ? 8 : 6, x: 0, y: 0, rot: 0, side }], {}, { t: 'anna' });
      expect(r.parts[0].shells).toBe(1);
      expect(valid(r).ok).toBe(true);
      const { x, y } = r.tag.updates.r as { x: number; y: number };
      const base = r.tag.overlay.base;
      const hole = [...base].sort((u, v) => area(u) - area(v))[0];
      expect(area(hole)).toBeCloseTo(Math.PI * (side === 'top' ? 16 : 9), 0);
      // clearance to the letters: nothing raised within the hole radius + 0.9 mm
      const up = r.tag.overlay.deco; // no frame: empty
      expect(up).toEqual([]);
      const tx = r.tag.objects.t.local!.flat();
      for (const [lx, ly] of tx) expect(Math.hypot(lx - x, ly - y)).toBeGreaterThan((side === 'top' ? 4 : 3) + 0.9);
    }
  }, 60000);

  it('two lines on a contour with the ring in the notch between them: no pocket in the plate', () => {
    const r = run([shape({ id: 'p', shape: 'contour' }), text({ text: 'Anna', size: 15 }), text({ id: 'u', text: 'Carmen', size: 9, y: -18, x: 4 }), { id: 'r', type: 'ring', d: 6, x: 0, y: 0, rot: 0, side: 'left' }], {}, { t: 'anna', u: 'carmen' });
    // outline and the ring hole, nothing else
    expect(r.tag.overlay.base).toHaveLength(2);
    expect(r.parts[0].shells).toBe(1);
  });

  it('text fitted into a symbol: inside with the margin, centred; a narrow shape is reported', () => {
    const diamond: MotifShape = { outline: [[[0, 5], [5, 0], [10, 5], [5, 10]]], details: [], interior: 'none' };
    const r = run([shape({ id: 'p', shape: 'symbol', w: 60, h: 0 }), text({ fit: true, size: 30 })], {}, { t: 'carmen' }, { p: diamond });
    expect((r.tag.updates.p as { h: number }).h).toBeCloseTo(60, 0);
    const plate = cs(r.tag.overlay.base);
    const t = r.tag.updates.t as { x: number; y: number; size: number };
    const textCS = cs(r.tag.objects.t.local!).scale(t.size / (r.tag.objects.t.at as number)).translate([t.x, t.y]);
    expect(textCS.subtract(plate.offset(-defaultLetterParams.plateMargin + 0.3, 'Round')).area()).toBeLessThan(0.05);
    expect(Math.abs(t.x)).toBeLessThan(2);
    expect(valid(r).ok).toBe(true);
    const cross: MotifShape = { outline: [[[4.5, 0], [5.5, 0], [5.5, 4.5], [10, 4.5], [10, 5.5], [5.5, 5.5], [5.5, 10], [4.5, 10], [4.5, 5.5], [0, 5.5], [0, 4.5], [4.5, 4.5]]], details: [], interior: 'none' };
    const r2 = run([shape({ id: 'p', shape: 'symbol', w: 80, h: 0 }), text({ fit: true })], {}, { t: 'carmen' }, { p: cross });
    expect(r2.warnings.join()).toMatch(/wenig Platz/);
  });

  it('an image beside the text on a rectangle: one body, lines raised like the text', () => {
    const png = PNG.sync.read(readFileSync(join(__dirname, 'fixtures/logo/emblem-1200.png')));
    const motif = printMotif(wasm, { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) });
    const r = run(
      [shape({ id: 'p', auto: true, radius: 3 }), text({ x: 12 }), { id: 'i', type: 'image', image: 'x', name: 'Emblem', h: 14, x: -18, y: 0, rot: 0 }, { id: 'r', type: 'ring', d: 6, x: 0, y: 0, rot: 0, side: 'top' }],
      {},
      { t: 'carmen' },
      { i: motif },
    );
    expect(r.parts[0].shells).toBe(1);
    expect(r.parts[0].loose).toBe(0);
    expect(valid(r).ok).toBe(true);
    expect(zLevels(r)).toEqual([0, 2, 3.5]);
    expect(r.tag.objects.i.details!.length).toBeGreaterThan(0);
  });

});

describe('laser SVG of a part', () => {
  const area = (ps: number[][][]) => ps.reduce((a, q) => a + q.reduce((b, [x, y], i) => b + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * y, 0) / 2, 0);
  it('a plate: outline and hole cut, raised and sunk things engraved; no flat part for a stand-up', () => {
    const plate = shape({ id: 'p', shape: 'rect', w: 40, h: 20, op: 'add' });
    const hole = shape({ id: 'h', shape: 'ellipse', w: 4, h: 4, x: -15, op: 'cut' });
    const r = run([plate, hole, shape({ id: 'a', shape: 'rect', w: 6, h: 6, x: 5, op: 'raised' }), shape({ id: 'b', shape: 'rect', w: 6, h: 6, x: -5, op: 'engrave' })]);
    const f = r.tag.flat!;
    expect(f.cut.length).toBe(2);
    expect(area(f.cut)).toBeCloseTo(800 - Math.PI * 4, -0.5);
    expect(Math.abs(area(f.engrave))).toBeCloseTo(72, 0);
    const stand = run([text({ size: 20, join: 'line' })], { stand: { angle: 90 }, thickness: 5 });
    expect(stand.parts.length).toBe(1);
    expect(stand.tag.flat).toBeUndefined();
    // without a plate: the letters are the cut
    const letters = run([text({ size: 20, join: 'line' })]);
    expect(letters.tag.flat!.cut.length).toBeGreaterThan(0);
    expect(letters.tag.flat!.engrave).toEqual([]);
  });
});

describe('QR code', () => {
  it('encodes and decodes the modules (WLAN text round trip), raised on a plate as a valid part', async () => {
    const { qrModules, wifiText, parseWifi } = await import('../src/core/qr');
    const m = qrModules('https://example.com/äöü')!;
    expect(m.length % 4).toBe(1); // 21, 25, 29 …
    expect(m[0].slice(0, 7).every(Boolean)).toBe(true); // finder pattern
    expect(parseWifi(wifiText('Mein;Netz', 'geh:eim'))).toEqual({ ssid: 'Mein;Netz', pass: 'geh:eim' });
    const plate = shape({ id: 'p', shape: 'rect', w: 40, h: 40, op: 'add' });
    const qr = shape({ id: 'q', shape: 'qr', qr: 'https://example.com', w: 30, h: 30, op: 'raised' });
    const r = run([plate, qr]);
    expect(valid(r).ok).toBe(true);
    expect(r.parts[0].shells).toBe(1);
    expect(r.warnings).toEqual([]);
    expect(run([plate, { ...qr, w: 15, h: 15 }]).warnings.some((w) => w.startsWith('QR-Code: die Kästchen'))).toBe(true);
  });
});
