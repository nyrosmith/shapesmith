// Test page for `npm run check:matrix` (scripts/matrix/run.mjs): builds one case exactly like the
// key ring editor does with its templates – the browser renders the text, the core builds the
// part – and returns what the script checks plus a preview image. Runs on the main thread (no
// worker) to keep it simple.
import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { defaultLetterParams, printMotif } from '../../src/core/lettering';
import { buildTag } from '../../src/core/tag';
import type { Design, DesignObj } from '../../src/core/design';
import type { MotifShape } from '../../src/core/geometry';
import { toStl } from '../../src/core/export';
import { checkMesh, parseStl } from '../../src/core/validate';
import { rasterizeText } from '../../src/ui/textRaster';
import { ensureFont, fontList } from '../../src/ui/fonts';
import { baseRaster, setImageScope } from '../../src/ui/images';

/** plate shape, optionally with "+hole" (hole in the plate instead of a ring) and "+frame" */
export type Variant = string;
export interface Case {
  font: string; // font id
  text: string; // "\n" = new line
  variant: Variant;
  size?: number; // mm, capital letter height, default 12
}

let wasm: ManifoldToplevel;
const ready = Module({ locateFile: () => wasmUrl }).then((w) => {
  w.setup();
  wasm = w;
});
const motifs = new Map<string, MotifShape>();

async function shape(id: string): Promise<MotifShape> {
  if (!motifs.has(id)) {
    setImageScope('tag');
    const r = await baseRaster(id);
    if (!r) throw new Error(`Bild ${id} fehlt`);
    motifs.set(id, printMotif(wasm, r));
  }
  return motifs.get(id)!;
}

/** the design as the editor's templates set it up */
function designFor(c: Case): Design {
  const [shape, ...flags] = c.variant.split('+');
  const fixed = shape === 'circle' || shape === 'heart';
  const side = fixed ? 'top' : 'left';
  const base = { x: 0, y: 0, rot: 0, op: 'add' as const, margin: defaultLetterParams.plateMargin };
  const plate: DesignObj =
    shape === 'rect' ? { ...base, id: 'p', type: 'shape', shape: 'rect', auto: true, radius: 4, w: 1, h: 1 }
    : shape === 'rect30' ? { ...base, id: 'p', type: 'shape', shape: 'rect', auto: true, radius: 30, w: 1, h: 1 }
    : shape === 'oval' ? { ...base, id: 'p', type: 'shape', shape: 'ellipse', auto: true, w: 1, h: 1 }
    : shape === 'circle' ? { ...base, id: 'p', type: 'shape', shape: 'ellipse', w: 50, h: 50 }
    : shape === 'heart' ? { ...base, id: 'p', type: 'shape', shape: 'symbol', image: 'symbol:herz', name: 'Herz', w: 55, h: 0 }
    : { ...base, id: 'p', type: 'shape', shape: 'contour', auto: true, w: 1, h: 1 };
  const d = defaultLetterParams.holeDiameter;
  const hang: DesignObj = flags.includes('hole')
    ? { id: 'h', type: 'shape', shape: 'ellipse', w: d, h: d, x: 0, y: 0, rot: 0, op: 'cut', side }
    : { id: 'r', type: 'ring', d, x: 0, y: 0, rot: 0, side };
  return {
    objects: [plate, { id: 't', type: 'text', text: c.text, font: c.font, spacing: 0, align: 'center', size: c.size ?? 12, x: 0, y: 0, rot: 0, fit: fixed }, hang],
    frame: flags.includes('frame'),
    thickness: 3.5,
  };
}

function draw(overlay: { base: number[][][]; text: number[][][]; problem: number[][][] }, w: number, h: number): string {
  const W = 520, pad = 16;
  const k = Math.min((W - 2 * pad) / w, 260 / h);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Math.ceil(h * k + 2 * pad);
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4efe8';
  g.fillRect(0, 0, c.width, c.height);
  const ox = (W - w * k) / 2;
  const path = (polys: number[][][]) => {
    const p = new Path2D();
    for (const poly of polys) {
      poly.forEach(([x, y], i) => (i ? p.lineTo(ox + x * k, pad + (h - y) * k) : p.moveTo(ox + x * k, pad + (h - y) * k)));
      p.closePath();
    }
    return p;
  };
  const base = path(overlay.base);
  g.fillStyle = '#f1dcb8';
  g.fill(base, 'evenodd');
  g.strokeStyle = '#8a7f73';
  g.stroke(base);
  g.fillStyle = '#6b3f1d';
  g.fill(path(overlay.text), 'evenodd');
  const prob = path(overlay.problem);
  g.fillStyle = '#d63b2f';
  g.fill(prob, 'evenodd');
  return c.toDataURL('image/png');
}

async function runCase(c: Case) {
  await ready;
  const t0 = performance.now();
  const design = designFor(c);
  const font = await ensureFont(c.font);
  const raster = rasterizeText(c.text, font, 0);
  if (!raster) throw new Error('kein Text');
  const assets = [{ id: 't', raster }, ...(c.variant.startsWith('heart') ? [{ id: 'p', motif: await shape('symbol:herz') }] : [])];
  const r = buildTag(wasm, { design, assets, params: defaultLetterParams });
  const p = r.parts[0];
  if (!p) return { error: `nichts erzeugt: ${r.warnings.join(' ')}`, ms: Math.round(performance.now() - t0) };
  const parsed = parseStl(toStl([p.mesh]));
  const mesh = checkMesh(parsed.positions, parsed.indices); // bodies are judged by the script
  // how much of the lettering is not on the plate (variants with a plate)
  let offPlate = 0;
  {
    const text = new wasm.CrossSection(p.overlay.text, 'EvenOdd');
    const plate = new wasm.CrossSection(p.overlay.base, 'EvenOdd');
    const off = text.subtract(plate);
    offPlate = text.area() > 0 ? off.area() / text.area() : 0;
    [text, plate, off].forEach((x) => x.delete());
  }
  // line height: the text overlay of a one-line name, else divided by the lines
  const lines = c.text.split('\n').length;
  const tb = p.overlay.text.flat();
  const ys = tb.map(([, y]) => y);
  const lineHeight = (Math.max(...ys) - Math.min(...ys)) / lines;
  return {
    sizeMm: p.sizeMm,
    shells: p.shells,
    meshOk: mesh.ok,
    meshErrors: mesh.errors,
    loose: p.loose,
    thin: p.thin,
    lineHeight,
    offPlate,
    warnings: r.warnings,
    image: draw(p.overlay as unknown as { base: number[][][]; text: number[][][]; problem: number[][][] }, p.sizeMm[0], p.sizeMm[1]),
    ms: Math.round(performance.now() - t0),
  };
}

const fonts = () => fontList().filter((f) => !!f.source && f.group !== 'Eigene Schriften').map((f) => ({ id: f.id, label: f.label, group: f.group }));

Object.assign(window, { runCase, fonts, matrixReady: ready.then(() => true) });
