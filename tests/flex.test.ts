// Articulated block letters (print in place): per-letter rasters of Luckiest Guy at 480 px like
// src/ui/textRaster.ts (tests/fixtures/flex, glyph in the alpha channel).
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PNG } from 'pngjs';
import { buildLettering, defaultLetterParams, FLEX, TILES, type GlyphRaster, type LetterPart } from '../src/core/lettering';
import { toStl } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';

const DIR = join(__dirname, 'fixtures/flex');
const meta = JSON.parse(readFileSync(join(DIR, 'fixtures.json'), 'utf8')) as Record<string, { file: string; baseline: number }>;
const raster = (ch: string): GlyphRaster => {
  const png = PNG.sync.read(readFileSync(join(DIR, meta[ch].file)));
  const data = new Uint8Array(png.width * png.height);
  for (let i = 0; i < data.length; i++) data[i] = png.data[i * 4 + 3]; // glyph in the alpha channel
  return { width: png.width, height: png.height, data, baseline: meta[ch].baseline };
};

let wasm: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const flex = (text: string, over: Partial<LetterPart> = {}) =>
  buildLettering(wasm, {
    parts: [{
      part: { id: 'f', kind: 'flex', text, font: FLEX.font, spacing: 0, sizeMode: 'height', size: 14, thickness: 10, base: 'none', ring: true, ringPos: 'left', ...over },
      raster: null,
      chars: [...text].map(raster),
      ref: raster('H'),
    }],
    params: defaultLetterParams,
  });
const valid = (p: { mesh: { positions: Float32Array; indices: Uint32Array }; shells: number }) => {
  const parsed = parseStl(toStl([p.mesh]));
  return checkMesh(parsed.positions, parsed.indices, p.shells);
};

describe('articulated letters', () => {
  it('one separate body per letter (nothing fused), valid mesh, ring on the first letter', () => {
    for (const name of ['ANNA', 'LUKAS', 'TIM', 'ÄNNE']) {
      const r = flex(name);
      const p = r.parts[0];
      expect(p.shells).toBe(name.length);
      const v = valid(p);
      expect(v.ok).toBe(true);
      expect(p.loose).toBe(0);
      expect(r.warnings.join()).not.toMatch(/getrennte Körper/);
    }
  });

  it('letter height follows the size; thickness and joints scale with it', () => {
    const zmax = (p: { mesh: { positions: Float32Array } }) => p.mesh.positions.reduce((m, v, i) => (i % 3 === 2 ? Math.max(m, v) : m), 0);
    const p = flex('LIAM', { ring: false }).parts[0];
    expect(p.sizeMm[1]).toBeGreaterThan(13.5);
    expect(p.sizeMm[1]).toBeLessThan(15.5);
    expect(zmax(p)).toBeCloseTo(FLEX.thickness, 2);
    const big = flex('LIAM', { ring: false, size: 21 }).parts[0];
    expect(zmax(big)).toBeCloseTo(FLEX.thickness * 1.5, 2);
    expect(big.shells).toBe(4);
    expect(valid(big).ok).toBe(true);
  });

  it('the joints stay below the top of the letters', () => {
    // above the joints a cut through the part shows exactly the letters (overlay text)
    const p = flex('LIAM').parts[0];
    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices }));
    const area = (z: number) => m.slice(z).area();
    const letters = new wasm.CrossSection(p.overlay.text, 'EvenOdd').area();
    expect(area(FLEX.thickness - 0.5) / letters).toBeCloseTo(1, 2);
    expect(area(2) / letters).not.toBeCloseTo(1, 2); // the joints are in the lower part
  });
});

const tiles = (text: string, over: Partial<LetterPart> = {}) =>
  buildLettering(wasm, {
    parts: [{
      part: { id: 't', kind: 'tiles', text, font: 'luckiest', spacing: 0, sizeMode: 'height', size: 16, thickness: TILES.plate, base: 'contour', ring: true, ringPos: 'left', ...over },
      raster: null,
      chars: [...text].map(raster),
      ref: raster('H'),
    }],
    params: defaultLetterParams,
  });

describe('letter tiles', () => {
  it('one tile per letter, all the same size, valid mesh, ring on the first tile', () => {
    for (const name of ['ANNA', 'LIAM', 'JÜRGEN']) {
      const r = tiles(name);
      const p = r.parts[0];
      expect(p.shells).toBe(name.length);
      expect(valid(p).ok).toBe(true);
      expect(p.loose).toBe(0);
      expect(r.warnings).toEqual([]);
      expect(p.sizeMm[1]).toBeCloseTo(16, 3);
    }
  });

  it('the hinges stay inside the closed plate; letters raised on top', () => {
    const p = tiles('LIAM', { ring: false }).parts[0];
    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices }));
    const top = m.slice(TILES.plate - 0.3);
    // just under the top: four plain rounded tiles (no holes, nothing between them)
    expect(top.decompose().length).toBe(4);
    expect(top.numContour()).toBe(4);
    const zmax = p.mesh.positions.reduce((mx, v, i) => (i % 3 === 2 ? Math.max(mx, v) : mx), 0);
    expect(zmax).toBeCloseTo(TILES.plate + defaultLetterParams.raise, 3);
  });
});

