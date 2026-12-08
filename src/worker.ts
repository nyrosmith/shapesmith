// Runs tracing, geometry and STL validation off the main thread.
import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { build, UserError, type BuildResult, type MotifShape, type Recommendation } from './core/geometry';
import { buildLettering, defaultLetterParams, printMotif, type GlyphRaster, type LetterJob, type LetterParams, type LetterResult } from './core/lettering';
import { buildTag, type TagResult } from './core/tag';
import { capMesh } from './core/capBody';
import type { Design } from './core/design';
import type { Params } from './core/params';
import type { RasterImage } from './core/trace';
import { toStl } from './core/export';
import { checkMesh, parseStl, type MeshReport } from './core/validate';
import { buildBox, fitTest, layout, type BoxJob, type BoxPiece, type BoxResult, type Sheet } from './core/box';

type TagAssetMsg = { id: string; raster?: GlyphRaster | null; imageKey?: string };
export type WorkerRequest =
  | { type: 'image'; image: RasterImage }
  | { type: 'build'; id: number; params: Params }
  | { type: 'letters'; id: number; job: LetterJob }
  | { type: 'letterImage'; key: string; image: RasterImage }
  // editor: rasters of the text objects, images by key (sent with letterImage)
  | { type: 'tag'; id: number; design: Design; assets: { id: string; raster?: GlyphRaster | null; imageKey?: string }[]; params: LetterParams }
  // laser box: the design of each piece (editor objects, rasters and image keys like 'tag')
  | { type: 'box'; id: number; job: Omit<BoxJob, 'art'>; faces: Record<string, { design: Design; assets: TagAssetMsg[] }> }
  | { type: 'boxTest'; id: number; t: number; sheet: [number, number] };

export type WorkerResponse =
  | { type: 'result'; id: number; result: BuildResult; reports: MeshReport[]; ms: number }
  | { type: 'error'; id: number; message: string; user: boolean }
  | { type: 'letters'; id: number; result: LetterResult; reports: MeshReport[]; ms: number }
  | { type: 'tag'; id: number; result: TagResult; reports: MeshReport[]; ms: number }
  | { type: 'lettersError'; id: number; message: string }
  | { type: 'box'; id: number; result: BoxResult; ms: number }
  | { type: 'boxTest'; id: number; pieces: BoxPiece[]; sheets: Sheet[] }
  | { type: 'boxError'; id: number; message: string };

/** validate exactly what will be written: encode as STL, parse it back, check topology */
const check = (parts: { mesh: { positions: Float32Array; indices: Uint32Array }; shells: number }[]) =>
  parts.map((p) => {
    const parsed = parseStl(toStl([p.mesh]));
    return checkMesh(parsed.positions, parsed.indices, p.shells);
  });
const buffers = (parts: { mesh: { positions: Float32Array; indices: Uint32Array } }[]) =>
  parts.flatMap((p) => [p.mesh.positions.buffer, p.mesh.indices.buffer]) as Transferable[];

let image: RasterImage | null = null;
// images of the editor, sent once per image, and their analysed motifs
const letterImages = new Map<string, RasterImage>();
const motifCache = new Map<string, MotifShape>();

/**
 * Motif of an image for the lettering tool: analysed once at a reference size and then only
 * scaled – a smaller part is the same picture, smaller (no cookie or thickening rules).
 */
function motifFor(wasm: ManifoldToplevel, key: string): MotifShape | null {
  const img = letterImages.get(key);
  if (!img) return null;
  let m = motifCache.get(key);
  if (!m) {
    m = printMotif(wasm, img);
    if (motifCache.size > 40) motifCache.clear();
    motifCache.set(key, m);
  }
  return m;
}
// size recommendations for the current image (independent of the chosen size)
const recCache = new Map<string, Recommendation>();
const ready: Promise<ManifoldToplevel> = Module({ locateFile: () => wasmUrl }).then((w) => {
  w.setup();
  return w;
});

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'image') {
    image = msg.image;
    recCache.clear();
    return;
  }
  if (msg.type === 'letterImage') {
    // key = "<image id>|<edit>": an edited version replaces the older ones of the same image
    const id = msg.key.split('|')[0] + '|';
    for (const k of [...letterImages.keys()]) if (k.startsWith(id)) letterImages.delete(k);
    for (const k of [...motifCache.keys()]) if (k.startsWith(id)) motifCache.delete(k);
    letterImages.set(msg.key, msg.image);
    return;
  }
  const wasm = await ready;
  if (msg.type === 'tag') {
    const t0 = performance.now();
    try {
      const assets = msg.assets.map((a) => ({ id: a.id, raster: a.raster, motif: a.imageKey ? motifFor(wasm, a.imageKey) : undefined }));
      const capBody = msg.design.cap ? capMesh(wasm) : undefined;
      const result = buildTag(wasm, { design: msg.design, assets, params: msg.params, capBody });
      post({ type: 'tag', id: msg.id, result, reports: check(result.parts), ms: Math.round(performance.now() - t0) }, buffers(result.parts));
    } catch (err) {
      post({ type: 'lettersError', id: msg.id, message: (err as Error).message });
    }
    return;
  }
  if (msg.type === 'box') {
    const t0 = performance.now();
    try {
      const art: BoxJob['art'] = (face) => {
        const f = msg.faces[face.id];
        if (!f?.design.objects.length) return null;
        const assets = f.assets.map((a) => ({ id: a.id, raster: a.raster, motif: a.imageKey ? motifFor(wasm, a.imageKey) : undefined }));
        const r = buildTag(wasm, { design: { ...f.design, laser: { outline: face.outline, inner: face.inner } }, assets, params: defaultLetterParams });
        return { engrave: r.tag.laser?.engrave ?? [], cut: r.tag.laser?.cut ?? [], warnings: r.warnings };
      };
      const result = buildBox(wasm, { ...msg.job, art });
      post({ type: 'box', id: msg.id, result, ms: Math.round(performance.now() - t0) }, result.parts.flatMap((p) => [p.mesh.positions.buffer, p.mesh.indices.buffer]) as Transferable[]);
    } catch (err) {
      post({ type: 'boxError', id: msg.id, message: (err as Error).message });
    }
    return;
  }
  if (msg.type === 'boxTest') {
    const pieces = fitTest(wasm, msg.t);
    post({ type: 'boxTest', id: msg.id, pieces, sheets: layout(pieces, msg.sheet[0], msg.sheet[1]).sheets });
    return;
  }
  if (msg.type === 'letters') {
    const t0 = performance.now();
    try {
      const result = buildLettering(wasm, msg.job);
      post({ type: 'letters', id: msg.id, result, reports: check(result.parts), ms: Math.round(performance.now() - t0) }, buffers(result.parts));
    } catch (err) {
      post({ type: 'lettersError', id: msg.id, message: (err as Error).message });
    }
    return;
  }
  if (!image) return;
  const t0 = performance.now();
  try {
    const result = build(wasm, image, msg.params, recCache);
    post({ type: 'result', id: msg.id, result, reports: check(result.parts), ms: Math.round(performance.now() - t0) }, buffers(result.parts));
  } catch (err) {
    post({ type: 'error', id: msg.id, message: (err as Error).message, user: err instanceof UserError });
  }
};
