// Images in the editor (logo key ring and images on a plate): the motif comes from the cookie
// tool's analysis without its baking rules (printMotif) and is the same picture at any size.
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PNG } from 'pngjs';
import { defaultLetterParams, printMotif } from '../src/core/lettering';
import { buildTag, type TagResult } from '../src/core/tag';
import type { MotifShape } from '../src/core/geometry';
import type { DesignObj, ImageObj } from '../src/core/design';
import { toStl } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';

let wasm: Awaited<ReturnType<typeof Module>>;
let emblemMotif: MotifShape;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
  const png = PNG.sync.read(readFileSync(join(__dirname, 'fixtures/logo/emblem-1200.png')));
  emblemMotif = printMotif(wasm, { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) });
});

const img = (over: Partial<ImageObj> = {}): ImageObj => ({ id: 'i', type: 'image', image: 'emblem', name: 'Emblem', h: 50, x: 0, y: 0, rot: 0, ...over });
const ring = (side: 'top' | 'left' = 'top'): DesignObj => ({ id: 'r', type: 'ring', d: 6, x: 0, y: 0, rot: 0, side });
const run = (objects: DesignObj[], motif: MotifShape = emblemMotif, thickness = 4): TagResult =>
  buildTag(wasm, { design: { objects, frame: false, thickness }, assets: [{ id: 'i', motif }], params: defaultLetterParams });
const valid = (r: TagResult) => {
  const parsed = parseStl(toStl([r.parts[0].mesh]));
  return checkMesh(parsed.positions, parsed.indices, 1);
};
const zLevels = (r: TagResult) => {
  const zs = new Set<number>();
  const P = r.parts[0].mesh.positions;
  for (let i = 2; i < P.length; i += 3) zs.add(Math.round(P[i] * 100) / 100);
  return [...zs].sort((a, b) => a - b);
};
const area = (polys: number[][][]) => Math.abs(polys.reduce((a, q) => a + q.reduce((b, [x, y], i) => b + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * y, 0) / 2, 0));

describe('images in the editor', () => {
  it('the analysis gives an outline and raised interior lines', () => {
    expect(emblemMotif.outline.length).toBeGreaterThan(0);
    expect(emblemMotif.details.length).toBeGreaterThan(0);
  });

  it('logo key ring: plate from the outline, lines raised, one body, ring on top', () => {
    const r = run([img(), ring()]);
    expect(r.parts[0].shells).toBe(1);
    expect(r.parts[0].loose).toBe(0);
    expect(valid(r).ok).toBe(true);
    expect(zLevels(r)).toEqual([0, 2.5, 4]);
  });

  it('effects: raised on a plate, engraved, and cut through (a stencil of the motif)', () => {
    const plate: DesignObj = { id: 'p', type: 'shape', shape: 'rect', auto: true, radius: 3, w: 1, h: 1, x: 0, y: 0, rot: 0, op: 'add' };
    for (const op of ['raised', 'engrave', 'cut'] as const) {
      const r = run([plate, img({ op })]);
      expect(r.parts[0].shells).toBe(1);
      expect(valid(r).ok).toBe(true);
    }
  });

  it('the image scales exactly: same picture at any size, fine lines only reported', () => {
    const big = run([img({ h: 60 })]), small = run([img({ h: 15 })]);
    // raised lines: (15/60)² of the area – nothing is thickened
    expect(area(small.parts[0].overlay.text) / area(big.parts[0].overlay.text)).toBeCloseTo(1 / 16, 2);
    // raised lines on the plate only have to print: limit 0.5 mm
    expect(small.warnings.join()).toMatch(/Feine Linien im Bild unter 0,5 mm.*ab \d+ mm Bildhöhe/);
    expect(run([img({ h: 40 })]).warnings.join()).not.toMatch(/Feine Linien/);
  });

  it('symbols: a silhouette without lines works, holes stay holes', () => {
    const sq: MotifShape = { outline: [[[0, 0], [10, 0], [10, 10], [0, 10]]], details: [], interior: 'none' } as unknown as MotifShape;
    const r = run([img({ h: 30 }), ring()], sq);
    expect(r.parts[0].shells).toBe(1);
    expect(valid(r).ok).toBe(true);
    // a black ring (like the eye of an anchor): the ink is raised, the hole stays
    const W = 400, data = new Uint8ClampedArray(W * W * 4);
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - 200, y - 200);
        const v = d > 120 && d < 170 ? 0 : 255;
        data.set([v, v, v, 255], (y * W + x) * 4);
      }
    const m = printMotif(wasm, { width: W, height: W, data });
    const ratio = area(m.details as number[][][]) / area(m.outline as number[][][]);
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(0.6);
  });

  it('an image whose motif is missing is left out', () => {
    const r = buildTag(wasm, { design: { objects: [img()], frame: false, thickness: 4 }, assets: [], params: defaultLetterParams });
    expect(r.parts).toHaveLength(0);
  });
});
