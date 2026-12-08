import { strToU8, zipSync } from 'fflate';
import type { MeshData } from './geometry';

/** Binary STL (little endian, millimetres). */
export function toStl(meshes: MeshData[], header = 'shapesmith'): Uint8Array {
  const nTri = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
  const buf = new ArrayBuffer(84 + nTri * 50);
  const dv = new DataView(buf);
  const h = strToU8(header.padEnd(80, ' ').slice(0, 80));
  new Uint8Array(buf).set(h, 0);
  dv.setUint32(80, nTri, true);
  let o = 84;
  for (const { positions: P, indices: I } of meshes) {
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (const v of [nx, ny, nz]) { dv.setFloat32(o, v, true); o += 4; }
      for (const idx of [a, b, c])
        for (let k = 0; k < 3; k++) { dv.setFloat32(o, P[idx + k], true); o += 4; }
      dv.setUint16(o, 0, true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

/** 3MF in millimetres, one object per part; with `assembly`, one object made of them (the slicer gives each its filament) */
export function to3mf(parts: { name: string; mesh: MeshData }[], assembly?: string): Uint8Array {
  return to3mfSets(assembly ? [{ name: assembly, parts }] : parts.map((p) => ({ name: p.name, parts: [p] })));
}

/** 3MF with one object per set (a set of several parts: one object made of them, e.g. a series of caps) */
export function to3mfSets(sets: { name: string; parts: { name: string; mesh: MeshData }[] }[]): Uint8Array {
  // full float32 precision: rounding could merge distinct vertices in readers that weld
  const fmt = (x: number) => x.toPrecision(9).replace(/\.?0+$/, "");
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const mesh = (id: number, name: string, m: MeshData) => {
    const P = m.positions;
    const verts: string[] = [];
    for (let v = 0; v < P.length; v += 3) verts.push(`<vertex x="${fmt(P[v])}" y="${fmt(P[v + 1])}" z="${fmt(P[v + 2])}"/>`);
    const tris: string[] = [];
    const I = m.indices;
    for (let t = 0; t < I.length; t += 3) tris.push(`<triangle v1="${I[t]}" v2="${I[t + 1]}" v3="${I[t + 2]}"/>`);
    return `<object id="${id}" name="${esc(name)}" type="model"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`;
  };
  let next = 1;
  const objects: string[] = [];
  const items: number[] = [];
  for (const set of sets) {
    if (set.parts.length === 1) {
      objects.push(mesh(next, set.name, set.parts[0].mesh));
      items.push(next++);
      continue;
    }
    const ids = set.parts.map((p) => {
      objects.push(mesh(next, p.name, p.mesh));
      return next++;
    });
    objects.push(`<object id="${next}" name="${esc(set.name)}" type="model"><components>${ids.map((i) => `<component objectid="${i}"/>`).join('')}</components></object>`);
    items.push(next++);
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources>${objects.join('')}</resources>
<build>${items.map((i) => `<item objectid="${i}"/>`).join('')}</build>
</model>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;
  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    '3D/3dmodel.model': strToU8(model),
  });
}
