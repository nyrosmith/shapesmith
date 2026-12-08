// Builds the line test (key ring style) from linetest.json: 2 mm plate with a ring (Ø 6, like the
// key rings), raised lines and gaps (+1.5 mm), windows through the plate bridged by full-height
// ribs. Writes STL and 3MF and checks the mesh.
// Run: npm run calibration
import Module from 'manifold-3d';
import { readFileSync, writeFileSync } from 'fs';
import { toStl, to3mf } from '../../src/core/export';
import { checkMesh, parseStl } from '../../src/core/validate';
import { finishMesh, Scope } from '../../src/core/geometry';
import { defaultLetterParams, ringJoin } from '../../src/core/lettering';

const [layoutPath, outBase] = process.argv.slice(2);
const PLATE = 2, TOP = 3.5;
const d = JSON.parse(readFileSync(layoutPath, 'utf8'));
const wasm = await Module();
wasm.setup();
const { CrossSection: CS, Manifold: M } = wasm;
const s = new Scope();
// layout: y down -> world: y up
const up = (polys: number[][][]) => polys.map((p) => p.map(([x, y]) => [x, d.height - y] as [number, number]));
// glyphs may have overlapping contours (fonts built from variable fonts): non-zero fill
const cs = (groups: number[][][][], fill: 'EvenOdd' | 'NonZero' = 'EvenOdd') => s.t(CS.union(groups.map((g) => s.t(new CS(up(g), fill)))));
const r = 4;
const plate = s.t(s.t(s.t(CS.square([d.width, d.height])).offset(-r, 'Round')).offset(r, 'Round'));
const hd = defaultLetterParams.holeDiameter, wall = defaultLetterParams.ringWall, R = hd / 2 + wall;
const cx = -R + 1.5, cy = d.height / 2;
const ring = ringJoin(CS, s, plate, cx, cy, R, wall);
const hole = s.t(s.t(CS.circle(hd / 2, 64)).translate([cx, cy]));
const windows = cs(d.windows);
const base = s.t(s.t(s.t(plate.add(ring)).subtract(hole)).subtract(windows));
const raised = s.t(CS.union([cs(d.lines), cs(d.gaps), cs(d.labels, 'NonZero')]));
const ribs = s.t(cs(d.ribs).intersect(s.t(windows.offset(0.4))));
const part = s.t(M.union([s.t(base.extrude(PLATE)), s.t(s.t(raised.extrude(TOP - PLATE + 0.01)).translate([0, 0, PLATE - 0.01])), s.t(ribs.extrude(TOP))]));
// same clean-up as the app (simplify, weld, re-import), so the mesh is checked like any part
const welded = finishMesh(wasm, s, 'linientest', part).mesh;
const stl = toStl([welded]);
const back = parseStl(stl);
const report = checkMesh(back.positions, back.indices, 1);
writeFileSync(outBase + '.stl', stl);
writeFileSync(outBase + '.3mf', to3mf([{ name: 'linientest', mesh: welded }]));
console.log(JSON.stringify({ status: part.status(), shells: part.decompose().length, bbox: part.boundingBox(), report: { ok: report.ok, errors: report.errors } }));
s.free();
if (process.env.DBG) {
  const P = back.positions, I = back.indices, cnt = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const kk = key(I[t + k], I[t + (k + 1) % 3]); cnt.set(kk, (cnt.get(kk) ?? 0) + 1); }
  for (const [k, c] of cnt) if (c !== 2) { const [a] = k.split('_').map(Number); console.log(c, P[a * 3].toFixed(2), P[a * 3 + 1].toFixed(2), P[a * 3 + 2].toFixed(2)); }
}
