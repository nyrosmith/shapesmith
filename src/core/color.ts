// Colour analysis for logos and coloured motifs.
// - "ink" is measured as colour distance to the background (CIE Lab), not brightness,
//   so yellow on white or a light motif on a dark background are found as well.
// - Ink pixels are grouped into a few colour clusters; borders between clusters with a
//   sharp colour step become interior edges (gradients and shading are ignored).
import { boxBlur, type RasterImage } from './trace';

export interface ColorAnalysis {
  /** 0..1 per pixel, 0 = clearly ink, 1 = background (same convention as a grayscale image) */
  gray: Float32Array;
  background: [number, number, number]; // Lab
  darkBackground: boolean;
  /** cluster index per pixel, -1 = background */
  labels: Int16Array;
  clusters: number;
  lab: Float32Array;
  /**
   * Gray value below which a pixel counts as ink so that every significant colour cluster is
   * kept (half way between the faintest cluster and the background). Otsu alone is a single
   * global cut and drops a light-grey letter next to dark blue ink.
   */
  inkCut: number;
  /** 0..1 per pixel: how much of its colour cluster covers the pixel (anti-aliasing = partial) */
  coverage: Float32Array;
  /** Lab colours of the motif (the clusters that were kept), largest share first not guaranteed */
  centers: number[][];
}

function srgbToLinear(c: number) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const LIN = new Float32Array(256).map((_, i) => srgbToLinear(i));

/** Lab per pixel; transparent pixels are composited onto white. */
export function toLab(img: RasterImage): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(n * 3);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  for (let i = 0; i < n; i++) {
    const a = img.data[i * 4 + 3] / 255;
    const r = LIN[img.data[i * 4]] * a + (1 - a);
    const g = LIN[img.data[i * 4 + 1]] * a + (1 - a);
    const b = LIN[img.data[i * 4 + 2]] * a + (1 - a);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const fx = f(x), fy = f(y), fz = f(z);
    out[i * 3] = 116 * fy - 16;
    out[i * 3 + 1] = 500 * (fx - fy);
    out[i * 3 + 2] = 200 * (fy - fz);
  }
  return out;
}

/** Lab of a single sRGB colour (0..255) */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const L = toLab({ width: 1, height: 1, data: new Uint8ClampedArray([r, g, b, 255]) });
  return [L[0], L[1], L[2]];
}

/** sRGB (0..255, clamped) of a Lab colour */
export function labToRgb(lab: ArrayLike<number>): [number, number, number] {
  const fy = (lab[0] + 16) / 116;
  const fx = fy + lab[1] / 500;
  const fz = fy - lab[2] / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  const lin = [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ];
  const enc = (c: number) => {
    c = Math.min(1, Math.max(0, c));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  };
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

const dE = (L: Float32Array, i: number, c: ArrayLike<number>) =>
  Math.hypot(L[i * 3] - c[0], L[i * 3 + 1] - c[1], L[i * 3 + 2] - c[2]);

/** Background = median colour of the border pixels; white if the border is not uniform. */
function background(L: Float32Array, w: number, h: number): [number, number, number] {
  const idx: number[] = [];
  for (let x = 0; x < w; x++) idx.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) idx.push(y * w, y * w + w - 1);
  const med = (k: number) => {
    const v = idx.map((i) => L[i * 3 + k]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const bg: [number, number, number] = [med(0), med(1), med(2)];
  // a logo cropped to the edge has no real background on the border -> assume white paper
  const close = idx.filter((i) => dE(L, i, bg) < 15).length / idx.length;
  return close > 0.6 ? bg : [100, 0, 0];
}

/** Deterministic k-means on a sample of ink pixels, then merge similar and drop tiny clusters. */
function cluster(
  L: Float32Array,
  ink: Uint8Array,
  n: number,
  bg: number[],
  flat?: Uint8Array,
): { labels: Int16Array; count: number; centers: number[][] } {
  const labels = new Int16Array(n).fill(-1);
  const inkIdx: number[] = [];
  for (let i = 0; i < n; i++) if (ink[i]) inkIdx.push(i);
  if (!inkIdx.length) return { labels, count: 0, centers: [] };
  // colours are learned from the inside of uniform areas: in a sharp image the anti-aliased
  // borders (blends with the background) can outnumber a small area of its own colour and
  // would pull that colour into a blend cluster; every ink pixel is labelled afterwards
  let pool = flat ? inkIdx.filter((i) => flat[i]) : inkIdx;
  if (pool.length < Math.min(500, inkIdx.length * 0.2)) pool = inkIdx;
  const step = Math.max(1, Math.floor(pool.length / 20000));
  const sample = pool.filter((_, j) => j % step === 0);

  // k-means++ style init, deterministic (farthest point)
  let centers: number[][] = [[L[sample[0] * 3], L[sample[0] * 3 + 1], L[sample[0] * 3 + 2]]];
  for (let k = 1; k < 8; k++) {
    let best = -1, bestD = -1;
    for (const i of sample) {
      const d = Math.min(...centers.map((c) => dE(L, i, c)));
      if (d > bestD) { bestD = d; best = i; }
    }
    if (bestD < 10) break;
    centers.push([L[best * 3], L[best * 3 + 1], L[best * 3 + 2]]);
  }
  const nearest = (i: number) => {
    let b = 0, bd = Infinity;
    centers.forEach((c, k) => { const d = dE(L, i, c); if (d < bd) { bd = d; b = k; } });
    return b;
  };
  for (let it = 0; it < 10; it++) {
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (const i of sample) {
      const k = nearest(i);
      acc[k][0] += L[i * 3]; acc[k][1] += L[i * 3 + 1]; acc[k][2] += L[i * 3 + 2]; acc[k][3]++;
    }
    centers = acc.filter((a) => a[3] > 0).map((a) => [a[0] / a[3], a[1] / a[3], a[2] / a[3]]);
  }
  // merge clusters that are perceptually close
  for (let merged = true; merged; ) {
    merged = false;
    for (let a = 0; a < centers.length && !merged; a++)
      for (let b = a + 1; b < centers.length && !merged; b++)
        if (Math.hypot(...centers[a].map((v, k) => v - centers[b][k])) < 25) {
          centers[a] = centers[a].map((v, k) => (v + centers[b][k]) / 2);
          centers.splice(b, 1);
          merged = true;
        }
  }
  // drop tiny clusters (JPEG noise) and clusters that are only a blend of two others or of a
  // colour and the background – that is what anti-aliased borders look like
  const share = centers.map(() => 0);
  for (const i of sample) share[nearest(i)]++;
  const isBlend = (c: number[], a: number[], b: number[]) => {
    const ab = a.map((v, k) => b[k] - v);
    const len2 = ab.reduce((q, v) => q + v * v, 0);
    if (len2 < 1) return false;
    const t = c.reduce((q, v, k) => q + (v - a[k]) * ab[k], 0) / len2;
    if (t < 0.08 || t > 0.92) return false;
    return Math.hypot(...c.map((v, k) => v - (a[k] + t * ab[k]))) < 10;
  };
  const keep = centers.map((c, k) => {
    if (share[k] / sample.length < 0.015) return false;
    const others = centers.filter((_, j) => j !== k && share[j] >= share[k]);
    for (const a of others) {
      if (isBlend(c, a, bg)) return false;
      for (const b of others) if (a !== b && isBlend(c, a, b)) return false;
    }
    return true;
  });
  centers = centers.filter((_, k) => keep[k]);
  for (const i of inkIdx) labels[i] = nearest(i);
  return { labels, count: centers.length, centers };
}

/**
 * Coverage per pixel: a pixel on an anti-aliased border or a hairline is a mix of the background
 * and one ink colour; its position on the line background -> colour is the share of ink.
 */
function coverageOf(L: Float32Array, n: number, bg: number[], centers: number[][]): Float32Array {
  const cov = new Float32Array(n);
  const us = centers.map((c) => [c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]]);
  const len2 = us.map((u) => u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
  for (let i = 0; i < n; i++) {
    const v0 = L[i * 3] - bg[0], v1 = L[i * 3 + 1] - bg[1], v2 = L[i * 3 + 2] - bg[2];
    let best = 0, bestR = Infinity;
    for (let k = 0; k < us.length; k++) {
      const u = us[k];
      const t = (v0 * u[0] + v1 * u[1] + v2 * u[2]) / len2[k];
      if (t <= 0) continue;
      const r = Math.hypot(v0 - t * u[0], v1 - t * u[1], v2 - t * u[2]);
      if (r < bestR) { bestR = r; best = Math.min(1, t); }
    }
    cov[i] = best;
  }
  return cov;
}

/**
 * Hairlines: strokes that are thinner than about 1.5 source pixels over a longer stretch – in a
 * small logo they fade into anti-aliasing and get lost or break up. A pixel is on a line when its
 * (lightly smoothed) coverage is a local maximum across some direction; the line width there is
 * the coverage summed across. Pieces are kept when they touch solid ink and have a thin stretch of
 * at least `minThin` source pixels – the short thin end of a sharp tip (star, shield point) or a
 * letter corner does not count.
 * `scale` = working pixels per source pixel (> 1 for upscaled small images).
 * Returns a mask of the centre lines (about 1 px wide).
 */
export function faintLineMask(
  a: ColorAnalysis,
  w: number,
  h: number,
  strong: Uint8Array,
  scale = 1,
  prune = 0,
  minCov = 0.15,
  maxWidth = 1.5,
  minThin = 4,
): Uint8Array {
  const t = boxBlur(a.coverage, w, h, 1);
  const thin = new Uint8Array(w * h);
  const dirs = [1, w, w + 1, w - 1];
  const steps = [1, 1, Math.SQRT2, Math.SQRT2];
  const R = Math.max(4, Math.ceil(3 * scale));
  for (let y = 3; y < h - 3; y++)
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      const v = t[i];
      if (v < minCov) continue;
      for (let k = 0; k < 4; k++) {
        const d = dirs[k];
        if (!(v >= t[i - d] && v >= t[i + d] && v - Math.max(t[i - 3 * d], t[i + 3 * d]) >= Math.max(0.06, v * 0.3))) continue;
        // width across the line in source pixels
        let sum = v;
        for (let r = 1; r <= R; r++) {
          const xa = x - r * (k === 1 ? 0 : k === 3 ? -1 : 1), xb = x + r * (k === 1 ? 0 : k === 3 ? -1 : 1);
          const ya = y - r * (k === 0 ? 0 : 1), yb = y + r * (k === 0 ? 0 : 1);
          if (xa >= 0 && xa < w && ya >= 0) sum += t[ya * w + xa];
          if (xb >= 0 && xb < w && yb < h) sum += t[yb * w + xb];
        }
        if ((sum * steps[k]) / scale < maxWidth) thin[i] = 1;
        break;
      }
    }
  // connected thin stretches (8-neighbourhood); thicker parts of the same stroke keep their shape
  const out = new Uint8Array(w * h);
  const seen = new Uint8Array(w * h);
  const nb = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  const stack: number[] = [];
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!thin[s0] || seen[s0]) continue;
    const comp: number[] = [];
    let touches = false, thinCount = 0;
    seen[s0] = 1;
    stack.push(s0);
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      if (strong[i] || nb.some((d) => strong[i + d])) touches = true;
      thinCount++;
      for (const d of nb) {
        const j = i + d;
        if (j >= 0 && j < w * h && thin[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (touches && thinCount / Math.max(1, scale) >= minThin) for (const i of comp) out[i] = 1;
  }
  // shorten line ends that lie inside solid ink by the line's half width, so the widened line
  // ends where the stroke ends instead of adding a round knob (ends in faint ink stay)
  const adjacent = (p: number, q: number) => Math.abs((p % w) - (q % w)) <= 1 && Math.abs(Math.floor(p / w) - Math.floor(q / w)) <= 1;
  for (let it = 0; it < prune; it++) {
    const ends: number[] = [];
    for (let i = w; i < w * h - w; i++) {
      if (!out[i] || !strong[i]) continue;
      const n = nb.map((d) => i + d).filter((j) => out[j]);
      if (n.length <= 1 || (n.length === 2 && adjacent(n[0], n[1]))) ends.push(i);
    }
    if (!ends.length) break;
    for (const i of ends) out[i] = 0;
  }
  return out;
}

/**
 * Typical width (px) of the soft border between the background and a colour: the colour's
 * share t along the line background -> colour is measured per pixel; across a border it goes
 * from 0 to 1, so 1 / |grad t| on the border pixels is the border width. A drawn area has a
 * border of a few pixels, a drop shadow or glow fades out over many.
 */
function borderWidth(L: Float32Array, w: number, h: number, bg: number[], c: number[]): number {
  const n = w * h;
  const u = [c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]];
  const len2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
  const t = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const v0 = L[i * 3] - bg[0], v1 = L[i * 3 + 1] - bg[1], v2 = L[i * 3 + 2] - bg[2];
    const k = (v0 * u[0] + v1 * u[1] + v2 * u[2]) / len2;
    if (Math.hypot(v0 - k * u[0], v1 - k * u[1], v2 - k * u[2]) <= 8) t[i] = k;
  }
  const g: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!(t[i] >= 0.3 && t[i] <= 0.7)) continue;
      const gx = (t[i + 1] - t[i - 1]) / 2, gy = (t[i + w] - t[i - w]) / 2;
      if (Number.isNaN(gx) || Number.isNaN(gy)) continue;
      g.push(Math.hypot(gx, gy));
    }
  if (g.length < 20) return 0; // does not border the background (inner colour): solid
  g.sort((p, q) => p - q);
  return 1 / Math.max(1e-3, g[g.length >> 1]);
}

/** widest soft border (px) for a colour to count as part of the motif (not a shadow or glow) */
const MAX_BORDER = 6;

/** minimum colour distance (ΔE) of a cluster to the background to count as part of the motif */
const MIN_INK_DE = 18;

export function analyzeColors(img: RasterImage): ColorAnalysis {
  const { width: w, height: h } = img;
  const n = w * h;
  const L = toLab(img);
  const bg = background(L, w, h);
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = 1 - Math.min(1, dE(L, i, bg) / 100);
  // provisional ink mask for clustering: clearly different from the background
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = gray[i] < 0.8 ? 1 : 0;
  // light smoothing against JPEG ringing and noise before grouping colours
  const smooth = new Float32Array(n * 3);
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) ch[i] = L[i * 3 + c];
    const b = boxBlur(ch, w, h, 1);
    for (let i = 0; i < n; i++) smooth[i * 3 + c] = b[i];
  }
  // pixels inside a uniform area: colour (unsmoothed) close to all four neighbours
  const flat = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let m = 0;
      for (const j of [i - 1, i + 1, i - w, i + w])
        m = Math.max(m, Math.hypot(L[i * 3] - L[j * 3], L[i * 3 + 1] - L[j * 3 + 1], L[i * 3 + 2] - L[j * 3 + 2]));
      flat[i] = m < 6 ? 1 : 0;
    }
  const { labels, count, centers } = cluster(smooth, ink, n, bg, flat);
  // faintest real colour of the motif (clusters closer than MIN_INK_DE to the background are
  // treated as paper tint / shading, not as part of the motif)
  // a colour of the motif has a solid core and only a narrow soft border; a drop shadow or glow
  // is mostly soft border and is not used to lower the threshold
  const inkCenters = centers.filter((c) => Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) >= MIN_INK_DE && borderWidth(L, w, h, bg, c) <= MAX_BORDER);
  const des = inkCenters.map((c) => Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]));
  const inkCut = des.length ? 1 - Math.min(...des) / 200 : 0;
  const coverage = coverageOf(L, n, bg, inkCenters);
  return { gray, background: bg, darkBackground: bg[0] < 50, labels, clusters: count, lab: smooth, inkCut, coverage, centers };
}

/**
 * Field (> 0 on edges) marking borders between two colour clusters inside the motif,
 * only where the colour actually jumps (soft gradients/shading don't count).
 */
export function colorEdgeField(a: ColorAnalysis, w: number, h: number): Float32Array {
  const L = a.lab;
  const mask = new Float32Array(w * h);
  const mark = (i: number, j: number) => {
    const li = a.labels[i], lj = a.labels[j];
    if (li < 0 || lj < 0 || li === lj) return;
    // compare the colours two pixels apart, so a 2-3 px anti-aliased edge still counts as a jump
    if (Math.hypot(L[i * 3] - L[j * 3], L[i * 3 + 1] - L[j * 3 + 1], L[i * 3 + 2] - L[j * 3 + 2]) < 8) return;
    mask[i] = 1;
    mask[j] = 1;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x + 2 < w) mark(i, i + 2);
      if (y + 2 < h) mark(i, i + 2 * w);
    }
  const f = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = mask[i] - 0.5;
  return f;
}
