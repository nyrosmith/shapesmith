// Bottle cap: the design on the lid of the body, as a part of its own.
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PNG } from 'pngjs';
import { defaultLetterParams, type GlyphRaster } from '../src/core/lettering';
import { buildTag, type TagResult } from '../src/core/tag';
import { CAP, type CapMesh } from '../src/core/cap';
import { CAP_BODY, capMesh } from '../src/core/capBody';
import type { DesignObj, ShapeObj, TextObj } from '../src/core/design';
import { to3mf, toStl } from '../src/core/export';
import { checkMesh, parseStl } from '../src/core/validate';
import { unzipSync, strFromU8 } from 'fflate';

const DIR = join(__dirname, 'fixtures/lettering');
const meta = JSON.parse(readFileSync(join(DIR, 'fixtures.json'), 'utf8')) as Record<string, { text: string; baseline: number }>;
const raster = (name: string): GlyphRaster => {
  const png = PNG.sync.read(readFileSync(join(DIR, `${name}.png`)));
  const data = new Uint8Array(png.width * png.height);
  for (let i = 0; i < data.length; i++) data[i] = png.data[i * 4];
  return { width: png.width, height: png.height, data, baseline: meta[name].baseline };
};

let wasm: Awaited<ReturnType<typeof Module>>;
let body: CapMesh;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
  body = capMesh(wasm);
});

const text = (over: Partial<TextObj> = {}): TextObj => ({ id: 't', type: 'text', text: 'Carmen', font: 'pacifico', spacing: 0, align: 'center', size: 6, x: 0, y: 0, rot: 0, ...over });
const run = (objects: DesignObj[]): TagResult =>
  buildTag(wasm, {
    design: { objects, frame: false, thickness: 3, cap: { d: CAP.d } },
    assets: [{ id: 't', raster: raster('carmen') }],
    params: defaultLetterParams,
    capBody: body,
  });
const valid = (p: TagResult['parts'][number], shells: number) => {
  const parsed = parseStl(toStl([p.mesh]));
  return checkMesh(parsed.positions, parsed.indices, shells);
};
const zRange = (p: TagResult['parts'][number]) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < p.mesh.positions.length; i += 3) (lo = Math.min(lo, p.mesh.positions[i])), (hi = Math.max(hi, p.mesh.positions[i]));
  return [lo, hi];
};

describe('bottle cap', () => {
  it('the body: three print-in-place pieces, lid centre at 0, hinge towards +y', () => {
    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: body.vert, triVerts: body.tri }));
    expect(String(m.status())).toBe('NoError');
    expect(m.decompose().length).toBe(3);
    const b = m.boundingBox();
    expect(b.min[2]).toBeCloseTo(0, 2);
    expect(b.min[1]).toBeGreaterThan(-23); // the tab
    expect(b.max[1]).toBeGreaterThan(60); // hinge and clip ring
    // the flat bed face of the lid holds the circle of the design
    const face = m.slice(0.05);
    const disc = wasm.CrossSection.circle(CAP.d / 2 + 0.5, 90);
    expect(disc.subtract(face).area()).toBeLessThan(0.01);
  });

  it('the body fits the bottle: lid cavity, clip ring and hinge play at their fit dimensions', () => {
    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: body.vert, triVerts: body.tri }));
    const [lid, , ring] = m.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    // lid: [plug, wall] radius of the cavity over the height (the wall alone above the plug)
    const cavity = (z: number) =>
      lid.slice(z).toPolygons().map((p) => p.reduce((a, [x, y]) => a + Math.hypot(x, y), 0) / p.length).filter((r) => r < 16).sort((a, b) => a - b);
    const expected: [number, number[]][] = [
      [2, [9.24, 11.94]], [2.4, [8.53, 12.51]], [2.8, [7.92, 12.88]], [3.5, [13.26]], [4.5, [13.45]], [5.55, [13.27]], [5.95, [13.53]],
    ];
    for (const [z, rs] of expected) cavity(z).forEach((r, i) => expect(r).toBeCloseTo(rs[i], 1));
    // clip ring: inner circle around the neck, centred 64.34 from the lid centre
    const pts = ring.slice(3).toPolygons()[0].filter(([x, y]) => Math.hypot(x, y - CAP_BODY.ring.y) < CAP_BODY.ring.rIn + 0.05);
    expect(pts.length).toBeGreaterThan(50);
    for (const [x, y] of pts) expect(Math.hypot(x, y - 64.34)).toBeCloseTo(12.4, 1);
    // hinge: pins and sockets around both pivots with 0.22 mm play
    const { pivots, pinR, play } = CAP_BODY.hinge;
    expect(pivots).toEqual([21.93, 43.6]);
    expect(play).toBeCloseTo(0.22, 3);
    expect(pinR).toBeCloseTo(1.8, 3);
  });

  it('flush: two parts, the logo sunk into the bed face, the face stays flat', () => {
    const r = run([text({ fit: true, size: 20 })]);
    expect(r.warnings).toEqual([]);
    expect(r.parts.map((p) => p.name)).toEqual(['Deckel', 'Logo']);
    const [deckel, logo] = r.parts;
    expect(valid(deckel, 3).ok).toBe(true);
    expect(valid(logo, logo.shells).ok).toBe(true);
    expect(zRange(logo)[0]).toBeCloseTo(0, 3);
    expect(zRange(logo)[1]).toBeCloseTo(CAP.depth, 3);
    expect(zRange(deckel)[0]).toBeCloseTo(0, 2);
    // body + logo = the full lid: the logo fills exactly the pocket
    const B = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: deckel.mesh.positions, triVerts: deckel.mesh.indices }));
    const L = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: logo.mesh.positions, triVerts: logo.mesh.indices }));
    expect(B.intersect(L).volume()).toBeLessThan(0.05);
    // fitted into the circle
    expect((r.tag.updates.t as { size: number }).size).toBeGreaterThan(4);
  });

  it('raised: a moat around the content is recessed, the content stays on the bed', () => {
    const sq: ShapeObj = { id: 's', type: 'shape', shape: 'rect', w: 6, h: 6, x: -6, y: 0, rot: 0, op: 'raised', capStyle: 'raised' };
    const flat: ShapeObj = { ...sq, id: 'f', x: 6, capStyle: 'flush' };
    const r = run([sq, flat]);
    expect(r.warnings).toEqual([]);
    const [deckel, logo] = r.parts;
    expect(valid(deckel, 3).ok).toBe(true);
    expect(valid(logo, logo.shells).ok).toBe(true);
    const B = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: deckel.mesh.positions, triVerts: deckel.mesh.indices }));
    const L = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: logo.mesh.positions, triVerts: logo.mesh.indices }));
    expect(L.boundingBox().max[2]).toBeCloseTo(CAP.depth, 3);
    expect(B.intersect(L).volume()).toBeLessThan(0.05);
    // the bed face of the body has a pocket of both squares plus the moat around the raised one
    const bb = B.boundingBox();
    const cx = (bb.min[0] + bb.max[0]) / 2, cy = bb.min[1] - CAP_BODY.lid.tabEnd;
    const lid = wasm.CrossSection.circle(CAP.d / 2 - 0.1, 90).translate([cx, cy]);
    const pocket = lid.subtract(B.slice(0.05)).area();
    const moat = (6 + 2 * CAP.moat) ** 2 - (4 - Math.PI) * CAP.moat ** 2 - 36;
    expect(pocket).toBeCloseTo(2 * 36 + moat, 0);
  });


  it('shapes are shown in the preview', () => {
    const sq: ShapeObj = { id: 's', type: 'shape', shape: 'rect', w: 6, h: 6, x: 0, y: 0, rot: 0, op: 'raised' };
    expect(run([sq]).tag.overlay.deco.length).toBeGreaterThan(0);
  });

  it('content beyond the circle is cut off and marked', () => {
    const r = run([text({ size: 16 })]);
    expect(r.warnings.some((w) => w.includes('Deckelrand'))).toBe(true);
    expect(r.tag.overlay.problem.length).toBeGreaterThan(0);
    const logo = r.parts[1];
    const L = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: logo.mesh.positions, triVerts: logo.mesh.indices }));
    const b = L.boundingBox();
    expect(b.max[0] - b.min[0]).toBeLessThanOrEqual(CAP.d + 0.01);
  });

  it('empty: only the body, with a hint', () => {
    const r = run([]);
    expect(r.parts.map((p) => p.name)).toEqual(['Deckel']);
    expect(r.warnings[0]).toContain('Noch leer');
  });

  it('mirrored onto the bed: seen from outside the design reads the right way', () => {
    // a shape on the right of the design lies at -x on the bed (seen from above)
    const sq: ShapeObj = { id: 's', type: 'shape', shape: 'rect', w: 4, h: 4, x: 8, y: 0, rot: 0, op: 'raised' };
    const r = run([sq]);
    const logo = r.parts[1], deckel = r.parts[0];
    const L = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: logo.mesh.positions, triVerts: logo.mesh.indices }));
    const B = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: deckel.mesh.positions, triVerts: deckel.mesh.indices }));
    const bb = B.boundingBox();
    const cx = (bb.min[0] + bb.max[0]) / 2;
    const lb = L.boundingBox();
    expect((lb.min[0] + lb.max[0]) / 2).toBeCloseTo(cx - 8, 1);
  });

  it('3MF: one object of two parts', () => {
    const r = run([text({ fit: true, size: 20 })]);
    const files = unzipSync(to3mf(r.parts.map((p) => ({ name: p.name, mesh: p.mesh })), 'Flaschendeckel'));
    const xml = strFromU8(files['3D/3dmodel.model']);
    expect(xml.match(/<item /g)!.length).toBe(1);
    expect(xml).toContain('<components><component objectid="1"/><component objectid="2"/></components>');
  });
});
