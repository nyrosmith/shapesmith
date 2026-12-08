// Builds the calibration stamp from layout.json: back plate + raised features, mirrored so the
// impression in the dough reads the right way. Writes STL and 3MF and checks the mesh.
// Run: npm run calibration
import Module from 'manifold-3d';
import { readFileSync, writeFileSync } from 'fs';
import { toStl, to3mf } from '../../src/core/export';
import { checkMesh, parseStl } from '../../src/core/validate';
import { weld } from '../../src/core/geometry';

const [layoutPath, outBase, reliefArg, backArg] = process.argv.slice(2);
const RELIEF = Number(reliefArg ?? 2.4); // like the stamp for 6 mm dough
const BACK = Number(backArg ?? 3);
const layout = JSON.parse(readFileSync(layoutPath, 'utf8'));

const wasm = await Module();
wasm.setup();
const { CrossSection: CS, Manifold: M } = wasm;
// dough view (x right, y down) -> stamp seen from above with the relief up. The stamp is pressed
// face down, so its relief is the mirror image: flip x; flipping y only turns image coordinates
// (y down) into world coordinates (y up).
const toStamp = (p: number[][]) => p.map(([x, y]) => [layout.width - x, layout.height - y] as [number, number]);
const outline = new CS([toStamp(layout.outline)], 'EvenOdd');
const feats = CS.union(layout.features.map((f: number[][][]) => new CS(f.map(toStamp), 'EvenOdd')));
const plate = outline.extrude(BACK);
const relief = feats.intersect(outline).extrude(RELIEF + 0.01).translate([0, 0, BACK - 0.01]);
const stamp = M.union([plate, relief]);
const mesh = stamp.getMesh();
const n = mesh.vertProperties.length / mesh.numProp;
const positions = new Float32Array(n * 3);
for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * mesh.numProp + c];
const welded = weld(positions, new Uint32Array(mesh.triVerts));
const stl = toStl([welded]);
const back = parseStl(stl);
const report = checkMesh(back.positions, back.indices, 1);
writeFileSync(outBase + '.stl', stl);
writeFileSync(outBase + '.3mf', to3mf([{ name: 'kalibrierstempel', mesh: welded }]));
console.log(JSON.stringify({ status: stamp.status(), volume: +stamp.volume().toFixed(1), bbox: stamp.boundingBox(), report }));
