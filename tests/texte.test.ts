// Lettering without a plate (editor): every connected script font with each
// pair of neighbouring small letters, the dots and umlauts and each capital followed by "a"
// (rasters from Chromium: scripts/texte/make-fixtures.mjs) must come out as one body – joined
// automatically or on a line.
import Module from 'manifold-3d';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PNG } from 'pngjs';
import { defaultLetterParams, type GlyphRaster } from '../src/core/lettering';
import { buildTag } from '../src/core/tag';
import { toStl } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';

const DIR = join(__dirname, 'fixtures/texte');
const meta = JSON.parse(readFileSync(join(DIR, 'fixtures.json'), 'utf8')) as Record<string, { font: string; text: string; baseline: number }>;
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

const build = (name: string, base: 'none' | 'line') => {
  const r = buildTag(wasm, {
    design: { objects: [{ id: 't', type: 'text', text: meta[name].text, font: meta[name].font, spacing: 0, align: 'center', size: 20, x: 0, y: 0, rot: 0, join: base === 'line' ? 'line' : 'auto' }], frame: false, thickness: 4 },
    assets: [{ id: 't', raster: raster(name) }],
    params: defaultLetterParams,
  });
  return r.parts[0];
};
const names = Object.keys(meta);

// contact sheet of every case (test-results/texte-<mode>.svg) to look at the results
type Overlay = { base: number[][][]; text: number[][][]; problem: number[][][] };
const sheet: Record<string, [string, Overlay, [number, number]][]> = { none: [], line: [] };
afterAll(() => {
  mkdirSync(join(__dirname, '../test-results'), { recursive: true });
  for (const [mode, cells] of Object.entries(sheet)) {
    if (!cells.length) continue;
    const S = Number(process.env.SHEET_SCALE ?? 1), CW = 160 * S, CH = 110 * S, COLS = Math.round(10 / S);
    const d = (ps: number[][][], k: number, h: number) => ps.map((q) => 'M' + q.map(([x, y]) => `${(x * k).toFixed(1)},${((h - y) * k).toFixed(1)}`).join('L') + 'Z').join('');
    const g = cells.map(([name, o, [w, h]], i) => {
      const k = Math.min((CW - 10) / w, (CH - 24 * S) / h);
      return `<g transform="translate(${(i % COLS) * CW + 5},${Math.floor(i / COLS) * CH + 5})"><text y="10" font-size="${9 * S}" fill="#666">${name}</text><g transform="translate(0,${14 * S})"><path d="${d(o.text, k, h)}" fill="#6b3f1d" fill-rule="nonzero"/><path d="${d(o.base, k, h)}" fill="#e2b46a" fill-rule="nonzero"/><path d="${d(o.problem, k, h)}" fill="#d33" fill-rule="nonzero"/></g></g>`;
    });
    writeFileSync(join(__dirname, `../test-results/texte-${mode}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * CW}" height="${Math.ceil(cells.length / COLS) * CH}" style="background:#f4efe8">${g.join('')}</svg>`);
  }
});

describe.each(['none', 'line'] as const)('Texte %s', (base) => {
  it.each(names)('%s', (name) => {
    const p = build(name, base);
    sheet[base].push([`${name} ${meta[name].text}`, p.overlay, p.sizeMm]);
    const parsed = parseStl(toStl([p.mesh]));
    const check = checkMesh(parsed.positions, parsed.indices, 1);
    expect({ text: meta[name].text, loose: p.loose, shells: p.shells, ok: check.ok }).toEqual({ text: meta[name].text, loose: 0, shells: 1, ok: true });
  });
});
