// Independent mesh checks on the exported data (not on manifold-3d internals),
// so a bug anywhere between geometry kernel and file writer gets caught.

export interface MeshReport {
  ok: boolean;
  triangles: number;
  vertices: number;
  openEdges: number; // edges used by only one triangle
  nonManifoldEdges: number; // edges used by more than two triangles
  flippedEdges: number; // edge used twice in the same direction -> inconsistent orientation
  degenerate: number; // zero-area triangles
  shells: number;
  volume: number; // signed, must be > 0 (outward normals)
  errors: string[];
}

/** Parse binary STL and weld vertices by exact float32 position. */
export function parseStl(bytes: Uint8Array): { positions: Float32Array; indices: Uint32Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = dv.getUint32(80, true);
  if (bytes.byteLength !== 84 + n * 50) throw new Error(`STL-Größe passt nicht zur Dreieckszahl (${n})`);
  const map = new Map<string, number>();
  const pos: number[] = [];
  const idx = new Uint32Array(n * 3);
  let o = 84;
  for (let t = 0; t < n; t++) {
    o += 12; // normal
    for (let k = 0; k < 3; k++) {
      const x = dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true), z = dv.getFloat32(o + 8, true);
      o += 12;
      const key = `${x},${y},${z}`;
      let id = map.get(key);
      if (id === undefined) {
        id = pos.length / 3;
        map.set(key, id);
        pos.push(x, y, z);
      }
      idx[t * 3 + k] = id;
    }
    o += 2;
  }
  return { positions: new Float32Array(pos), indices: idx };
}

export function checkMesh(positions: Float32Array, indices: Uint32Array, expectedShells?: number): MeshReport {
  const nT = indices.length / 3;
  const nV = positions.length / 3;
  const directed = new Map<number, number>(); // key a*nV+b -> count
  const key = (a: number, b: number) => a * nV + b;
  let degenerate = 0;
  let volume = 0;

  // union-find for shells
  const parent = new Int32Array(nV).map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let t = 0; t < nT; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) directed.set(key(u, v), (directed.get(key(u, v)) ?? 0) + 1);
    unite(a, b);
    unite(b, c);
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
    const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
    const vx = positions[c * 3] - ax, vy = positions[c * 3 + 1] - ay, vz = positions[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (Math.hypot(cx, cy, cz) < 1e-12 || a === b || b === c || a === c) degenerate++;
    // signed volume of tetrahedron with origin
    volume += (ax * (positions[b * 3 + 1] * positions[c * 3 + 2] - positions[b * 3 + 2] * positions[c * 3 + 1]) -
      ay * (positions[b * 3] * positions[c * 3 + 2] - positions[b * 3 + 2] * positions[c * 3]) +
      az * (positions[b * 3] * positions[c * 3 + 1] - positions[b * 3 + 1] * positions[c * 3])) / 6;
  }

  let openEdges = 0, nonManifoldEdges = 0, flippedEdges = 0;
  for (const [k, cnt] of directed) {
    const u = Math.floor(k / nV), v = k % nV;
    const rev = directed.get(key(v, u)) ?? 0;
    if (cnt > 1) flippedEdges++;
    if (rev === 0) openEdges++;
    else if (cnt + rev > 2 && u < v) nonManifoldEdges++;
  }

  const roots = new Set<number>();
  const used = new Uint8Array(nV);
  for (const i of indices) used[i] = 1;
  for (let i = 0; i < nV; i++) if (used[i]) roots.add(find(i));
  const shells = roots.size;

  const errors: string[] = [];
  if (nT === 0) errors.push('Mesh ist leer');
  if (openEdges) errors.push(`${openEdges} offene Kanten (nicht wasserdicht)`);
  if (nonManifoldEdges) errors.push(`${nonManifoldEdges} nicht-mannigfaltige Kanten`);
  if (flippedEdges) errors.push(`${flippedEdges} Kanten mit inkonsistenter Orientierung`);
  if (degenerate) errors.push(`${degenerate} degenerierte Dreiecke`);
  if (volume <= 0) errors.push('Volumen ≤ 0 (Normalen zeigen nach innen)');
  if (expectedShells !== undefined && shells !== expectedShells)
    errors.push(`${shells} Körper statt erwarteter ${expectedShells}`);

  return { ok: errors.length === 0, triangles: nT, vertices: nV, openEdges, nonManifoldEdges, flippedEdges, degenerate, shells, volume, errors };
}
