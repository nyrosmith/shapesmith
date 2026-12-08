// Low-res raster of the sample emblem (200 px, globe drawn with hairlines): the light-grey "A" in "SAM" sits next to dark blue ink.
// A single global Otsu cut drops it; the cluster-aware ink cut must keep it.
import Module from 'manifold-3d';
import { beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { PNG } from 'pngjs';
import { analyzeColors } from '../src/core/color';
import { build } from '../src/core/geometry';
import { defaultParams } from '../src/core/params';
import { upscale, type RasterImage } from '../src/core/trace';

const png = PNG.sync.read(readFileSync(__dirname + '/fixtures/logo/emblem.png'));
const logo: RasterImage = { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };

let wasm: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

it('keeps the light-grey letter as ink', () => {
  const img = upscale(logo, 500);
  const c = analyzeColors(img);
  const f = img.width / logo.width;
  // grey pixels of the "A" (the source image is 200 px, grey is RGB ~160-170)
  let ink = 0, grey = 0;
  for (let y = 0; y < logo.height; y++)
    for (let x = 0; x < logo.width; x++) {
      const i = (y * logo.width + x) * 4;
      const [r, g, b] = [logo.data[i], logo.data[i + 1], logo.data[i + 2]];
      if (Math.abs(r - g) > 6 || Math.abs(g - b) > 6 || r < 150 || r > 180) continue;
      grey++;
      const j = Math.round((y + 0.5) * f - 0.5) * img.width + Math.round((x + 0.5) * f - 0.5);
      if (c.gray[j] < c.inkCut) ink++;
    }
  expect(grey).toBeGreaterThan(100);
  expect(ink / grey).toBeGreaterThan(0.95);
});

it('builds the logo with the grey letter included', () => {
  const r = build(wasm, logo, { ...defaultParams, objectType: 'cutterStamp' });
  expect(r.resolved.threshold).toBeGreaterThan(0.8);
  expect(r.parts.length).toBe(2);
});

it('follows the hairlines of the globe and leaves solid letters alone', () => {
  const on = build(wasm, logo, { ...defaultParams, objectType: 'stamp', size: 120 });
  const off = build(wasm, logo, { ...defaultParams, objectType: 'stamp', size: 120, faintLines: false });
  expect(on.info.join(' ')).toMatch(/Feine Linien/);
  expect(off.info.join(' ')).not.toMatch(/Feine Linien/);
  // the followed lines add a little to the relief, not a fattening of the whole lettering
  const area = (polys: [number, number][][]) =>
    Math.abs(polys.reduce((a, p) => a + p.reduce((q, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return q + x * y2 - x2 * y; }, 0) / 2, 0));
  const gain = area(on.overlay.details as never) / area(off.overlay.details as never);
  expect(gain).toBeGreaterThan(1.002);
  expect(gain).toBeLessThan(1.05);
});

// the emblem with lettering, rendered at 1200 px (the demo uses the SVG itself)
const svgPng = PNG.sync.read(readFileSync(__dirname + '/fixtures/logo/emblem-text-1200.png'));
const vectorLogo: RasterImage = { width: svgPng.width, height: svgPng.height, data: new Uint8ClampedArray(svgPng.data) };

it('keeps the grey letter of the sharp vector logo as its own colour', () => {
  // many anti-aliased blue/white border pixels must not swallow the small grey area
  const c = analyzeColors(vectorLogo);
  expect(c.clusters).toBe(2);
  expect(c.inkCut).toBeGreaterThan(0.8);
  const r = build(wasm, vectorLogo, { ...defaultParams, objectType: 'cutterStamp' });
  expect(r.resolved.threshold).toBeGreaterThan(0.8);
});

it('does not take a soft drop shadow for a colour of the motif', () => {
  const p = PNG.sync.read(readFileSync(__dirname + '/fixtures/crests/07_verlauf_schatten.png'));
  const c = analyzeColors({ width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) });
  // the shadow (light grey, ~22 ΔE) would lower the cut to ~0.89
  expect(c.inkCut).toBeLessThan(0.8);
});

// The monogram N (src/ui/assets/monogram-n.svg, rendered at 1200 px like the tool does): two
// pieces – the left stem with the diagonal, and the right stem – with a narrow gap at the foot.
// The outline bridges that gap (one cookie), but keeps the narrow notches between the strokes
// open, and the letter counts as a plain silhouette (no imprint lines along the notches).
const nPng = PNG.sync.read(readFileSync(__dirname + '/fixtures/monogram/n-1200.png'));
const nImg: RasterImage = { width: nPng.width, height: nPng.height, data: new Uint8ClampedArray(nPng.data) };
const inside = (polys: number[][][], x: number, y: number) => {
  let c = false;
  for (const q of polys) for (let i = 0, j = q.length - 1; i < q.length; j = i++) if (q[i][1] > y !== q[j][1] > y && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c;
  return c;
};

it('monogram N: one cookie, notches stay open, plain silhouette', () => {
  for (const size of [80, 120]) {
    const r = build(wasm, nImg, { ...defaultParams, objectType: 'cutterStamp', size });
    expect(r.resolved.interior).toBe('none');
    expect(r.overlay.details.length).toBe(0);
    expect(r.parts.map((p) => p.shells)).toEqual([1, 1]);
    // SVG units (the N is 325 × 290 there) -> mm of the outline (centred, y up)
    const k = size / 325;
    const at = (u: number, v: number): [number, number] => [(u - 162.5) * k, -(v - 145) * k];
    const o = r.overlay.outline as unknown as number[][][];
    expect(inside(o, ...at(60, 95))).toBe(false); // notch between the left stem and the diagonal
    expect(inside(o, ...at(267, 280))).toBe(true); // gap at the foot: bridged
    expect(inside(o, ...at(26, 150))).toBe(true); // left stem
  }
});
