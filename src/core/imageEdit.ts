// Non-destructive image preparation: rotate, crop, remove colours, invert.
// The original image is never changed; an edit is a small description that is applied
// whenever the image is used (pure functions on RGBA rasters, no canvas – testable in node).
import { analyzeColors, labToRgb, toLab } from './color';
import { downscale, type RasterImage } from './trace';

export interface ImageEdit {
  /** clockwise quarter turns 0..3 */
  quarter: number;
  /** fine rotation in degrees, clockwise, -45..45 */
  angle: number;
  /** x, y, w, h as a fraction of the rotated image; null = whole image */
  crop: [number, number, number, number] | null;
  invert: boolean;
  /** Lab colours of the motif (detected, plus colours picked in the image) */
  palette: number[][];
  /** Lab colour of the background; never removed */
  background: number[];
  /** indices into palette */
  removed: number[];
}

export interface ImageColors {
  palette: number[][];
  background: number[];
}

/** colours of an image: background and the colour groups of the motif, dark first */
export function imageColors(img: RasterImage): ImageColors {
  const a = analyzeColors(downscale(img, 600));
  const palette = [...a.centers].sort((p, q) => p[0] - q[0]).map((c) => c.map((v) => Math.round(v * 10) / 10));
  return { palette, background: a.background.map((v) => Math.round(v * 10) / 10) };
}

export function emptyEdit(colors: ImageColors): ImageEdit {
  return { quarter: 0, angle: 0, crop: null, invert: false, palette: colors.palette.map((c) => [...c]), background: [...colors.background], removed: [] };
}

const fullCrop = (c: ImageEdit['crop']) => !c || (c[0] <= 0.0005 && c[1] <= 0.0005 && c[2] >= 0.999 && c[3] >= 0.999);

/** true when the edit changes nothing */
export function isIdentity(e: ImageEdit | null | undefined): boolean {
  return !e || (e.quarter % 4 === 0 && !e.angle && fullCrop(e.crop) && !e.invert && !e.removed.length);
}

/** short key that changes whenever the result of the edit changes (for caches) */
export function editKey(e: ImageEdit | null | undefined): string {
  if (isIdentity(e)) return '0';
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const s = JSON.stringify([
    e!.quarter % 4,
    r(e!.angle),
    fullCrop(e!.crop) ? 0 : e!.crop!.map(r),
    e!.invert,
    e!.removed.length ? [e!.removed.slice().sort((a, b) => a - b), e!.palette] : 0,
    e!.background,
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** size of the image after rotating by quarter turns plus a fine angle (bounding box) */
export function rotatedSize(w: number, h: number, quarter: number, angle: number): [number, number] {
  const t = ((quarter % 4) * 90 + angle) * (Math.PI / 180);
  const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  return [Math.max(1, Math.round(w * c + h * s)), Math.max(1, Math.round(w * s + h * c))];
}

/**
 * Rotates clockwise; the canvas grows to the bounding box and the new corners get `fill`.
 * Quarter turns without a fine angle are exact (no resampling).
 */
export function rotate(img: RasterImage, quarter: number, angle: number, fill: [number, number, number]): RasterImage {
  const q = ((quarter % 4) + 4) % 4;
  const { width: w, height: h, data } = img;
  if (!angle) {
    if (!q) return img;
    const W = q === 2 ? w : h, H = q === 2 ? h : w;
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [X, Y] = q === 1 ? [h - 1 - y, x] : q === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
        const s = (y * w + x) * 4, d = (Y * W + X) * 4;
        out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
      }
    return { width: W, height: H, data: out };
  }
  const t = (q * 90 + angle) * (Math.PI / 180);
  const cos = Math.cos(t), sin = Math.sin(t);
  const [W, H] = rotatedSize(w, h, q, angle);
  const out = new Uint8ClampedArray(W * H * 4);
  const cx = w / 2, cy = h / 2, CX = W / 2, CY = H / 2;
  const px = [0, 0, 0, 0];
  const at = (x: number, y: number, k: number) => (x < 0 || y < 0 || x >= w || y >= h ? (k < 3 ? fill[k] : 255) : data[(y * w + x) * 4 + k]);
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < W; X++) {
      // inverse mapping (pixel centres), y points down so this turns clockwise on screen
      const dx = X + 0.5 - CX, dy = Y + 0.5 - CY;
      const sx = dx * cos + dy * sin + cx - 0.5;
      const sy = -dx * sin + dy * cos + cy - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const fx = sx - x0, fy = sy - y0;
      for (let k = 0; k < 4; k++)
        px[k] =
          (at(x0, y0, k) * (1 - fx) + at(x0 + 1, y0, k) * fx) * (1 - fy) +
          (at(x0, y0 + 1, k) * (1 - fx) + at(x0 + 1, y0 + 1, k) * fx) * fy;
      const d = (Y * W + X) * 4;
      out[d] = px[0]; out[d + 1] = px[1]; out[d + 2] = px[2]; out[d + 3] = px[3];
    }
  return { width: W, height: H, data: out };
}

/** pixel rectangle of a normalised crop, at least 1 px */
export function cropRect(w: number, h: number, c: [number, number, number, number]): [number, number, number, number] {
  const x0 = Math.min(w - 1, Math.max(0, Math.round(c[0] * w)));
  const y0 = Math.min(h - 1, Math.max(0, Math.round(c[1] * h)));
  const x1 = Math.min(w, Math.max(x0 + 1, Math.round((c[0] + c[2]) * w)));
  const y1 = Math.min(h, Math.max(y0 + 1, Math.round((c[1] + c[3]) * h)));
  return [x0, y0, x1 - x0, y1 - y0];
}

export function crop(img: RasterImage, c: [number, number, number, number]): RasterImage {
  const [x0, y0, W, H] = cropRect(img.width, img.height, c);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) out.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + W) * 4), y * W * 4);
  return { width: W, height: H, data: out };
}

/**
 * Removes colours. Every pixel is seen as a mix of two colours – the background and a motif colour
 * (anti-aliased border) or two motif colours (border between them) – taken from the nearest such
 * line in Lab. Each removed end of that line is replaced by the background, so borders stay smooth:
 * a pixel half red / half white becomes white, half red / half blue becomes half white / half blue.
 * With `transparent` the removed share becomes transparent instead (for showing it in the editor).
 */
export function removeColors(img: RasterImage, edit: Pick<ImageEdit, 'palette' | 'background' | 'removed'>, transparent = false): RasterImage {
  const removed = new Set(edit.removed.filter((i) => i >= 0 && i < edit.palette.length));
  if (!removed.size) return img;
  const n = img.width * img.height;
  const L = toLab(img);
  const cols = [edit.background, ...edit.palette]; // index 0 = background
  const rgb = cols.map((c) => labToRgb(c));
  const gone = cols.map((_, i) => i > 0 && removed.has(i - 1));
  // segments: background -> colour, colour -> colour
  const segs: [number, number][] = [];
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) segs.push([i, j]);
  const seg = segs.map(([i, j]) => {
    const a = cols[i], b = cols[j];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return { i, j, a, u, len2: Math.max(1e-6, u[0] * u[0] + u[1] * u[1] + u[2] * u[2]) };
  });
  const out = new Uint8ClampedArray(img.data);
  for (let p = 0; p < n; p++) {
    const l0 = L[p * 3], l1 = L[p * 3 + 1], l2 = L[p * 3 + 2];
    let best = 0, bestD = Infinity, bestT = 0;
    for (let s = 0; s < seg.length; s++) {
      const { a, u, len2 } = seg[s];
      const v0 = l0 - a[0], v1 = l1 - a[1], v2 = l2 - a[2];
      let t = (v0 * u[0] + v1 * u[1] + v2 * u[2]) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = (v0 - t * u[0]) ** 2 + (v1 - t * u[1]) ** 2 + (v2 - t * u[2]) ** 2;
      if (d < bestD) { bestD = d; best = s; bestT = t; }
    }
    const { i, j } = seg[best];
    // share of each end that is removed
    const wi = gone[i] ? 1 - bestT : 0, wj = gone[j] ? bestT : 0;
    if (!wi && !wj) continue;
    const o = p * 4;
    for (let k = 0; k < 3; k++) {
      // move the removed share of the pixel to the background colour
      let v = img.data[o + k] + wi * (rgb[0][k] - rgb[i][k]) + wj * (rgb[0][k] - rgb[j][k]);
      if (transparent && wi + wj >= 0.999) v = rgb[0][k];
      out[o + k] = v;
    }
    if (transparent) out[o + 3] = Math.round(img.data[o + 3] * (1 - (wi + wj)));
  }
  return { width: img.width, height: img.height, data: out };
}

export function invert(img: RasterImage): RasterImage {
  const out = new Uint8ClampedArray(img.data);
  for (let p = 0; p < out.length; p += 4) {
    out[p] = 255 - out[p];
    out[p + 1] = 255 - out[p + 1];
    out[p + 2] = 255 - out[p + 2];
  }
  return { width: img.width, height: img.height, data: out };
}

/**
 * Applies an edit: rotate -> crop -> remove colours -> invert.
 * `withCrop: false` keeps the whole rotated image (the editor draws the crop frame on top).
 */
export function applyEdit(img: RasterImage, e: ImageEdit | null | undefined, opt: { withCrop?: boolean; transparent?: boolean } = {}): RasterImage {
  if (isIdentity(e)) return img;
  const edit = e!;
  let r = rotate(img, edit.quarter, edit.angle, labToRgb(edit.background));
  if ((opt.withCrop ?? true) && !fullCrop(edit.crop)) r = crop(r, edit.crop!);
  r = removeColors(r, edit, opt.transparent);
  if (edit.invert) r = invert(r);
  return r;
}

/** distance (ΔE) of a colour to the background -> colour line, from 30 % of the way on */
function lineDist(lab: number[], bg: number[], c: number[]): number {
  const u = [c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]];
  const len2 = Math.max(1e-6, u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
  const v = [lab[0] - bg[0], lab[1] - bg[1], lab[2] - bg[2]];
  const t = Math.min(1, Math.max(0.3, (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / len2));
  return Math.hypot(v[0] - t * u[0], v[1] - t * u[1], v[2] - t * u[2]);
}

/**
 * Which colour of the palette a clicked colour belongs to: -1 = background,
 * palette.length = a colour that is not in the palette yet (the caller adds it).
 */
export function pickColor(lab: number[], edit: Pick<ImageEdit, 'palette' | 'background'>): number {
  const bg = edit.background;
  if (Math.hypot(lab[0] - bg[0], lab[1] - bg[1], lab[2] - bg[2]) < 12) return -1;
  let best = -1, bestD = Infinity;
  edit.palette.forEach((c, i) => {
    const d = lineDist(lab, bg, c);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best >= 0 && bestD < 18 ? best : edit.palette.length;
}

/** median Lab colour around a pixel (3 × 3), robust against anti-aliasing */
export function colorAt(img: RasterImage, x: number, y: number): number[] {
  const px: number[][] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(img.width - 1, Math.max(0, Math.round(x) + dx));
      const yy = Math.min(img.height - 1, Math.max(0, Math.round(y) + dy));
      const o = (yy * img.width + xx) * 4;
      px.push([img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]);
    }
  const L = toLab({ width: 9, height: 1, data: new Uint8ClampedArray(px.flat()) });
  const med = (k: number) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => L[i * 3 + k]).sort((a, b) => a - b)[4];
  return [med(0), med(1), med(2)].map((v) => Math.round(v * 10) / 10);
}
