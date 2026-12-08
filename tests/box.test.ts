// Laser-cut boxes: the pieces fit together (no overlap, no gap), flex walls match their plates.
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTag } from '../src/core/tag';
import { defaultLetterParams } from '../src/core/lettering';
import type { ShapeObj } from '../src/core/design';
import { BOX, buildBox, defaultBox, fingerCount, fitTest, layout, toSvg, type BoxSpec } from '../src/core/box';

let wasm: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const run = (over: Partial<BoxSpec> = {}, sheet: [number, number] = [600, 400]) =>
  buildBox(wasm, { spec: { ...defaultBox, fit: 0, ...over }, sheet, check: true });

describe('box: rect with finger joints', () => {
  it('odd finger counts, at least three', () => {
    for (const len of [10, 20, 37, 90, 250]) {
      const n = fingerCount(len, 3);
      expect(n % 2).toBe(1);
      expect(n).toBeGreaterThanOrEqual(3);
    }
  });

  it('the five panels fill the walls exactly: no overlap, no gap', () => {
    for (const [w, d, h, t] of [[100, 70, 50, 3], [40, 40, 25, 4], [180, 60, 90, 6]]) {
      const r = run({ w, d, h, t });
      expect(r.errors).toEqual([]);
      const X = w + 2 * t, Y = d + 2 * t, Z = h + t;
      const shell = X * Y * Z - w * d * h;
      expect(r.check!.sum).toBeCloseTo(shell, 0);
      expect(r.check!.union).toBeCloseTo(shell, 0);
      expect(r.outer).toEqual([X, Y, Z]);
      expect(r.pieces.length).toBe(5);
      for (const p of r.pieces) expect(p.cut.length).toBe(1); // one outline, no loose bits
    }
  });

  it('outside sizes', () => {
    const r = run({ w: 100, d: 70, h: 50, outside: true });
    expect(r.outer).toEqual([100, 70, 50]);
    expect(r.inner).toEqual([94, 64, 47]);
  });

  it('lid: slips over the box with play, its panels fit as well', () => {
    const t = 3;
    const r = run({ w: 100, d: 70, h: 50, t, lid: 'cap', lidH: 15 });
    expect(r.pieces.length).toBe(10);
    const XL = 106 + 2 * (BOX.lidPlay + t), YL = 76 + 2 * (BOX.lidPlay + t), ZL = 15 + t;
    const ix = 106 + 2 * BOX.lidPlay, iy = 76 + 2 * BOX.lidPlay;
    expect(r.check!.lid).toBeCloseTo(XL * YL * ZL - ix * iy * 15, 0);
    expect(r.check!.sum).toBeCloseTo(r.check!.union, 0);
  });

  it('hinged lid: pins in the holes, nothing overlaps, it opens without touching the walls', () => {
    for (const t of [3, 4, 6]) {
      const spec = { w: 100, d: 70, h: 40, t, lid: 'hinge' as const };
      const r = run(spec);
      expect(r.errors).toEqual([]);
      expect(r.pieces.map((p) => p.name)).toEqual(['Boden', 'Wand vorne', 'Wand hinten', 'Seite links', 'Seite rechts', 'Deckel']);
      expect(r.inner).toEqual([100, 70, 40]);
      expect(r.outer).toEqual([100 + 2 * t, 70 + 2 * t, 40 + 2 * t]);
      for (const open of [0, 30, 60, 95]) {
        const c = buildBox(wasm, { spec: { ...defaultBox, fit: 0, ...spec }, sheet: [600, 400], check: true, open }).check!;
        expect(c.union).toBeCloseTo(c.sum, 0);
      }
      // the side walls: one outline with the hole, and the ear above the top
      const side = r.pieces[3];
      expect(side.cut.length).toBe(2);
      expect(side.h).toBeGreaterThan(40 + 2 * t);
    }
  });

  it('compartments: crossing dividers, inside the box', () => {
    const r = run({ w: 120, d: 80, h: 40, cells: [3, 2] });
    expect(r.pieces.filter((p) => p.name.startsWith('Trennwand')).length).toBe(3);
    // dividers cross each other in slots and sit inside: nothing overlaps
    expect(r.check!.sum).toBeCloseTo(r.check!.union, 0);
  });

  it('burn correction: outlines grow by fit / 2', () => {
    const a = buildBox(wasm, { spec: { ...defaultBox, fit: 0 }, sheet: [600, 400] });
    const b = buildBox(wasm, { spec: { ...defaultBox, fit: 0.2 }, sheet: [600, 400] });
    expect(b.pieces[0].w).toBeCloseTo(a.pieces[0].w + 0.2, 5);
  });

  it('too small for the material: an error, nothing to cut', () => {
    const r = run({ w: 8, d: 8, h: 8, t: 4 });
    expect(r.errors.length).toBe(1);
    expect(r.sheets.length).toBe(0);
  });
});

describe('box: flex wall (heart, round)', () => {
  for (const shape of ['heart', 'round'] as const)
    it(`${shape}: band as long as the middle of the wall, tabs in slots`, () => {
      const r = run({ shape, w: 100, d: 90, h: 40, t: 3 });
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
      const [plate, band] = r.pieces;
      expect(band.lines.length).toBeGreaterThan(50);
      // band height: wall + tabs
      expect(band.h).toBeCloseTo(43, 3);
      // plate: outline + one slot per tab
      const tabs = band.cut[0].filter(([, y]) => Math.abs(y) < 1e-6).length / 2;
      expect(plate.cut.length - 1).toBe(tabs);
      expect(r.inner[0]).toBeCloseTo(100, 0);
    });

  it('lid for a heart: plate and rim larger than the box', () => {
    const r = run({ shape: 'heart', w: 100, d: 90, h: 40, lid: 'cap', lidH: 12 });
    expect(r.pieces.map((p) => p.name)).toEqual(['Boden', 'Wand', 'Deckel', 'Deckelrand']);
    expect(r.pieces[3].w).toBeGreaterThan(r.pieces[1].w + 2 * Math.PI * 3);
  });

  it('thick material: a warning', () => {
    expect(run({ shape: 'round', t: 6, w: 120, d: 120 }).warnings.some((w) => w.includes('Sperrholz'))).toBe(true);
  });
});

describe('box: sheet, engraving, SVG', () => {
  it('pieces stay on the sheet and do not overlap', () => {
    const r = run({ w: 150, d: 100, h: 60, lid: 'cap' }, [300, 300]);
    expect(r.errors).toEqual([]);
    expect(r.sheets.length).toBeGreaterThan(1);
    for (const sh of r.sheets) {
      const boxes = sh.pieces.map((p) => [p.x, p.y, p.x + p.w, p.y + p.h]);
      for (const [x0, y0, x1, y1] of boxes) {
        expect(x0).toBeGreaterThanOrEqual(BOX.edge - 1e-6);
        expect(y0).toBeGreaterThanOrEqual(BOX.edge - 1e-6);
        expect(x1).toBeLessThanOrEqual(sh.w - BOX.edge + 1e-6);
        expect(y1).toBeLessThanOrEqual(sh.h - BOX.edge + 1e-6);
      }
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i], boxes[j]];
          expect(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]).toBe(true);
        }
    }
  });

  it('a piece larger than the sheet: an error', () => {
    expect(run({ w: 300, d: 200, h: 50 }, [200, 200]).errors[0]).toContain('Passt nicht');
  });

  const square = (x: number, y: number, r = 3) => [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]] as [number, number][][];
  /** the engraving of one piece in the assembled preview: its box */
  const engravedAt = (spec: Partial<BoxSpec>, id: string, x = 20, y = 0) => {
    const r = buildBox(wasm, { spec: { ...defaultBox, ...spec }, sheet: [600, 400], art: (f) => (f.id === id ? { engrave: square(x, y), cut: [], warnings: [] } : null) });
    const g = r.parts.find((p) => p.name === 'gravur')!;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.mesh.positions.length; i++) (lo[i % 3] = Math.min(lo[i % 3], g.mesh.positions[i])), (hi[i % 3] = Math.max(hi[i % 3], g.mesh.positions[i]));
    return { lo, hi, c: lo.map((v, i) => (v + hi[i]) / 2), r };
  };

  it('every piece can be designed: faces with an outline and an inner part for cut-outs', () => {
    const r = run({ lid: 'cap' });
    expect(r.faces.map((f) => f.id)).toEqual(['boden', 'vorne', 'hinten', 'links', 'rechts', 'deckel', 'deckel-vorne', 'deckel-hinten', 'deckel-links', 'deckel-rechts']);
    for (const f of r.faces) {
      const xs = f.outline.flat().map(([x]) => x);
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 5); // centred
      expect(f.inner.length).toBeGreaterThan(0);
    }
    expect(run({ shape: 'heart', w: 100, d: 90, lid: 'cap' }).faces.map((f) => f.id)).toEqual(['boden', 'wand', 'deckel', 'deckelrand']);
  });

  it('engraving on the outer face, reading the right way from outside', () => {
    // box 106 × 76 × 53 outside, centred: front at y = -38, right at x = +53
    const front = engravedAt({}, 'vorne');
    expect(front.lo[1]).toBeLessThan(-37.5);
    expect(front.c[0]).toBeCloseTo(20, 0); // seen from the front: right is +x
    const back = engravedAt({}, 'hinten');
    expect(back.hi[1]).toBeGreaterThan(37.5);
    expect(back.c[0]).toBeCloseTo(-20, 0); // seen from behind: right is -x
    const left = engravedAt({}, 'links');
    expect(left.lo[0]).toBeLessThan(-52.5);
    expect(left.c[1]).toBeCloseTo(-20, 0);
    const right = engravedAt({}, 'rechts');
    expect(right.hi[0]).toBeGreaterThan(52.5);
    expect(right.c[1]).toBeCloseTo(20, 0);
    const bottom = engravedAt({}, 'boden');
    expect(bottom.lo[2]).toBeLessThan(0);
    // on the sheet the outer face is up: the design reads as drawn (only the outline is mirrored)
    const bp = bottom.r.pieces.find((p) => p.id === 'boden')!;
    const ex = bp.engrave[0].map(([x]) => x);
    expect((Math.min(...ex) + Math.max(...ex)) / 2).toBeCloseTo(bp.w / 2 + 20, 0);
    // lids (standing beside the box, rim 15 + 3 mm high): on top
    // seen from above, upright: right is +x, up (towards the back) is +y
    for (const spec of [{ lid: 'cap' as const }, { shape: 'heart' as const, w: 100, d: 90, lid: 'cap' as const }]) {
      const g = engravedAt(spec, 'deckel');
      expect(g.lo[2]).toBeGreaterThan(17.5);
      expect(g.hi[2]).toBeGreaterThan(18);
      // moved right and back in the design: right and back on the lid (not turned, not mirrored)
      const a1 = engravedAt(spec, 'deckel', 20, 10).c, a2 = engravedAt(spec, 'deckel', -20, -10).c;
      expect(a1[0] - a2[0]).toBeCloseTo(40, 0);
      expect(a1[1] - a2[1]).toBeCloseTo(20, 0);
    }
    expect(engravedAt({ lid: 'hinge' }, 'deckel').hi[2]).toBeGreaterThan(20);
  });

  it('cut-outs become holes in the piece (burn correction makes them smaller)', () => {
    const r = buildBox(wasm, { spec: { ...defaultBox, fit: 0.2 }, sheet: [600, 400], art: (f) => (f.id === 'vorne' ? { engrave: [], cut: square(0, 0, 5), warnings: ['x'] } : null) });
    const front = r.pieces.find((p) => p.id === 'vorne')!;
    expect(front.cut.length).toBe(2);
    const hole = front.cut.find((p) => Math.max(...p.map(([x]) => x)) - Math.min(...p.map(([x]) => x)) < 20)!;
    const xs = hole.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(9.8, 3);
    expect(r.warnings).toContain('Wand vorne: x');
  });

  it('SVG in mm: cut red, engraving black', () => {
    const r = buildBox(wasm, { spec: { ...defaultBox, shape: 'heart', w: 80, d: 70 }, sheet: [600, 400] });
    const svg = toSvg(r.sheets[0]);
    expect(svg).toContain('width="600mm"');
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).not.toContain('NaN');
  });

  it('fit test: two combs with five notches, labelled', () => {
    const p = fitTest(wasm, 3);
    expect(p.length).toBe(2);
    expect(p[0].engrave.length).toBeGreaterThanOrEqual(5);
    const { sheets } = layout(p, 300, 200);
    expect(sheets.length).toBe(1);
  });
});

describe('box: a piece in the editor (design.laser)', () => {
  it('engraved and cut-out objects, clipped: cut-outs stay out of the joints', () => {
    const face = run({}).faces.find((f) => f.id === 'vorne')!;
    const sq = (id: string, x: number, op: ShapeObj['op'], w = 10): ShapeObj => ({ id, type: 'shape', shape: 'rect', w, h: w, x, y: 0, rot: 0, op });
    const tag = (objects: ShapeObj[]) => buildTag(wasm, { design: { objects, frame: false, thickness: 3, laser: { outline: face.outline, inner: face.inner } }, assets: [], params: defaultLetterParams });
    const r = tag([sq('a', -20, 'engrave'), sq('b', 20, 'cut')]);
    expect(r.warnings).toEqual([]);
    expect(r.parts).toEqual([]);
    expect(r.tag.laser!.engrave.length).toBe(1);
    expect(r.tag.laser!.cut.length).toBe(1);
    // the face shows the hole
    expect(r.tag.overlay.base.length).toBe(2);
    // a cut-out at the edge: only its inner part, marked
    const edge = tag([sq('c', 50, 'cut', 12)]);
    expect(edge.warnings[0]).toContain('Zinken');
    expect(edge.tag.overlay.problem.length).toBeGreaterThan(0);
    const xs = edge.tag.laser!.cut.flat().map(([x]) => x);
    expect(Math.max(...xs)).toBeLessThanOrEqual(53 - BOX.cutMargin * 3 + 0.01);
  });
});

describe('envelope and card holder', () => {
  const area = (polys: (readonly (readonly number[])[])[]) =>
    Math.abs(polys.reduce((a, p) => a + p.reduce((b, [x, y], i) => b + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2, 0));

  it('envelope: three layers, the pocket fits the contents, a living hinge in the front', () => {
    for (const [w, d, t, magnets] of [[153, 77, 3, false], [85.6, 54, 3, true], [210, 99, 2, false]] as const) {
      const r = run({ kind: 'envelope', w, d, t, magnets });
      expect(r.errors).toEqual([]);
      expect(r.pieces.map((p) => p.name)).toEqual(['Rückseite', 'Rahmen', 'Vorderseite']);
      expect(r.inner[0]).toBeGreaterThanOrEqual(w);
      expect(r.inner[1]).toBeGreaterThanOrEqual(d);
      expect(r.outer[2]).toBeCloseTo(3 * t);
      // layered: nothing overlaps (sum = union)
      expect(r.check!.union).toBeCloseTo(r.check!.sum, 0);
      const front = r.pieces.find((p) => p.id === 'vorne')!;
      expect(front.lines.length).toBeGreaterThan(20);
      for (const l of front.lines) for (const [x] of l) expect(x).toBeGreaterThanOrEqual(-1e-6), expect(x).toBeLessThanOrEqual(front.w + 1e-6);
      // magnets: two holes in the frame and the front
      const holes = (id: string) => r.pieces.find((p) => p.name === id)!.cut.length;
      expect(holes('Vorderseite')).toBe(magnets ? 3 : 1);
      expect(holes('Rahmen')).toBe(magnets ? 4 : 2);
      expect(r.faces.map((f) => f.id)).toEqual(['hinten', 'vorne']);
    }
  });

  it('envelope: cut-outs stay on the lid, away from the hinge', () => {
    const r = run({ kind: 'envelope', w: 153, d: 77 });
    const f = r.faces.find((x) => x.id === 'vorne')!;
    const top = Math.max(...f.inner.flat().map((p) => p[1]));
    const hingeBottom = Math.min(...r.pieces.find((p) => p.id === 'vorne')!.lines.flat().map((p) => p[1])) - r.pieces[2].h / 2;
    expect(top).toBeLessThan(hingeBottom);
  });

  it('card holder: sleeve and drawer fill the stack without overlap; the drawer fits the card', () => {
    for (const t of [2, 3, 4]) {
      const r = run({ kind: 'cardholder', w: 85.6, d: 54, t });
      expect(r.errors).toEqual([]);
      expect(r.pieces.length).toBe(8);
      expect(r.check!.union).toBeCloseTo(r.check!.sum, 0);
      expect(r.outer[2]).toBeCloseTo(4 * t);
      expect(r.inner[0]).toBeGreaterThanOrEqual(85.6);
      expect(r.inner[1]).toBeGreaterThanOrEqual(54);
      expect(r.faces.map((f) => f.id)).toEqual(['hinten', 'vorne', 'griff']);
      // the drawer (with its thumb hole) is narrower than the channel in the frames
      const drawer = r.pieces.find((p) => p.name === 'Schieber')!;
      expect(drawer.cut.length).toBe(2);
      expect(area(drawer.cut)).toBeGreaterThan(0);
    }
  });

  it('too small contents are refused', () => {
    expect(run({ kind: 'cardholder', w: 10, d: 54 }).errors.length).toBe(1);
  });
});

describe('sliding lid', () => {
  it('lid, linings and strips fill the box without overlap; the lid slides out over the front wall', () => {
    for (const [w, d, h, t] of [[120, 80, 30, 3], [60, 50, 25, 4], [200, 150, 60, 6]]) {
      const r = run({ w, d, h, t, lid: 'slide' });
      expect(r.errors).toEqual([]);
      expect(r.check!.union).toBeCloseTo(r.check!.sum, 0);
      expect(r.pieces.length).toBe(10);
      r.inner.forEach((v, i) => expect(v).toBeCloseTo([w, d, h][i], 6));
      const front = r.pieces.find((p) => p.id === 'vorne')!, side = r.pieces.find((p) => p.id === 'links')!;
      // the front wall ends where the lid lies: the lid's thickness, the play and the strip lower
      expect(side.h - front.h).toBeCloseTo(t + BOX.slidePlay[1] + Math.max(4, 1.5 * t), 1);
      for (const p of r.pieces) expect(p.cut.length).toBe(1);
    }
  });

  it('no compartments with a sliding lid', () => {
    const r = run({ lid: 'slide', cells: [2, 2] });
    expect(r.pieces.length).toBe(10);
    expect(r.warnings.some((x) => x.includes('Fächer'))).toBe(true);
  });
});

describe('cases: drawers and roll-top', () => {
  const square = (x: number, y: number, r = 3) => [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]] as [number, number][][];
  const engraved = (spec: Partial<BoxSpec>, id: string, x: number, y: number) => {
    const r = buildBox(wasm, { spec: { ...defaultBox, ...spec }, sheet: [800, 600], open: 0, art: (f) => (f.id === id ? { engrave: square(x, y), cut: [], warnings: [] } : null) });
    const g = r.parts.find((p) => p.name === 'gravur')!;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.mesh.positions.length; i++) (lo[i % 3] = Math.min(lo[i % 3], g.mesh.positions[i])), (hi[i % 3] = Math.max(hi[i % 3], g.mesh.positions[i]));
    return lo.map((v, i) => (v + hi[i]) / 2);
  };

  it('drawer box: case, shelves and drawers do not overlap; one piece each', () => {
    for (const [n, t] of [[1, 3], [3, 3], [4, 4]]) {
      const r = run({ kind: 'drawers', w: 160, d: 120, h: 140, t, drawers: n }, [800, 600]);
      expect(r.errors).toEqual([]);
      expect(r.check!.union).toBeCloseTo(r.check!.sum, 0);
      expect(r.pieces.length).toBe(5 + (n - 1) + 6 * n);
      // one piece each; the sides with two slots per shelf
      for (const p of r.pieces) expect(p.cut.length).toBe(p.name.startsWith('Seite') ? 1 + 2 * (n - 1) : 1);
      expect(r.faces.map((f) => f.id)).toEqual(['hinten', 'oben', 'links', 'rechts', ...Array.from({ length: n }, (_, i) => `lade-${n - i}`)]);
    }
  });

  it('roll-top: band in its track, nothing overlaps, closed and open', () => {
    for (const t of [3, 4]) {
      const r = run({ kind: 'roll', w: 160, d: 140, h: 120, t }, [800, 600]);
      expect(r.errors).toEqual([]);
      expect(r.check!.union).toBeCloseTo(r.check!.sum, 0);
      const band = r.pieces.find((p) => p.name === 'Rollladen')!;
      expect(band.lines.length).toBeGreaterThan(40);
      expect(r.pieces.find((p) => p.name === 'Laufschiene links')!.cut.length).toBe(2); // with the track
    }
    const open = buildBox(wasm, { spec: { ...defaultBox, kind: 'roll', w: 160, d: 140, h: 120, fit: 0 }, sheet: [800, 600], check: true, open: 1 }).check!;
    expect(open.union).toBeCloseTo(open.sum, 0);
    expect(run({ kind: 'roll', w: 160, d: 40, h: 40 }).errors.length).toBe(1);
  });

  it('designs stand upright on the case, seen from outside', () => {
    // 160 × 120 × 140, centred: right in a design is right as seen, up is up (or back on the top)
    const spec = { kind: 'drawers' as const, w: 160, d: 120, h: 140, drawers: 2 };
    const d = (id: string) => [engraved(spec, id, 20, 0), engraved(spec, id, 0, 20), engraved(spec, id, 0, 0)];
    const [rx, ux, o] = d('rechts');
    expect(rx[1] - o[1]).toBeCloseTo(20, 0); // seen from the right: right is towards the back (+y)
    expect(ux[2] - o[2]).toBeCloseTo(20, 0);
    const [lx, lu, lo] = d('links');
    expect(lx[1] - lo[1]).toBeCloseTo(-20, 0);
    expect(lu[2] - lo[2]).toBeCloseTo(20, 0);
    const [tx, tu, to] = d('oben');
    expect(tx[0] - to[0]).toBeCloseTo(20, 0);
    expect(tu[1] - to[1]).toBeCloseTo(20, 0); // up = towards the back
    const [bx, bu, bo] = d('hinten');
    expect(bx[0] - bo[0]).toBeCloseTo(-20, 0); // seen from behind
    expect(bu[2] - bo[2]).toBeCloseTo(20, 0);
    const [fx, fu, fo] = d('lade-1');
    expect(fx[0] - fo[0]).toBeCloseTo(20, 0);
    expect(fu[2] - fo[2]).toBeCloseTo(20, 0);
  });
});

describe('use of the sheets', () => {
  it('cut length and coverage of a square piece with a hole', async () => {
    const { sheetStats, flatPiece } = await import('../src/core/box');
    const sq = (x: number, y: number, s: number, cw = true) => {
      const p: [number, number][] = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
      return cw ? p : p.reverse();
    };
    const p = flatPiece([sq(0, 0, 50), sq(20, 20, 10, false)], [], 'x');
    const st = sheetStats([{ w: 100, h: 100, pieces: [{ ...p, x: 0, y: 0 }] }]);
    expect(st.cut).toBeCloseTo(240, 6);
    expect(st.used).toBeCloseTo((2500 - 100) / 10000, 6);
  });
});
