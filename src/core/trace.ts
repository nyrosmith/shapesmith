// Raster image -> closed contour loops (pixel coordinates, y down).
// Marching squares on a blurred grayscale field gives smooth, sub-pixel contours.

export interface RasterImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array; // RGBA
}

export type Pt = [number, number];
export type Loop = Pt[];

export interface TraceOptions {
  threshold: number; // 0..1, pixels darker than this count as "ink"
  blurRadius: number; // px, box-blur passes approximate a gaussian
  invert: boolean;
}

/** Grayscale in 0..1 (0 = black), transparent pixels are composited onto white. */
export function toGray(img: RasterImage): Float32Array {
  const { width, height, data } = img;
  const g = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] / 255;
    const lum = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    g[i] = lum * a + (1 - a);
  }
  return g;
}

export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc * norm;
      const xa = Math.min(w - 1, x + r + 1);
      const xr = Math.max(0, x - r);
      acc += src[y * w + xa] - src[y * w + xr];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * norm;
      const ya = Math.min(h - 1, y + r + 1);
      const yr = Math.max(0, y - r);
      acc += tmp[ya * w + x] - tmp[yr * w + x];
    }
  }
  return out;
}

/** Grayscale with an approximate gaussian blur (three box passes). */
export function blurredGray(img: RasterImage, blurRadius: number): Float32Array {
  let g = toGray(img);
  const r = Math.round(blurRadius);
  for (let i = 0; i < 3 && r >= 1; i++) g = boxBlur(g, img.width, img.height, r);
  return g;
}

/** Otsu's method: threshold that best separates the two gray-value classes. */
export function otsuThreshold(g: Float32Array): number {
  const bins = 256;
  const hist = new Float64Array(bins);
  for (const v of g) hist[Math.min(bins - 1, Math.max(0, Math.floor(v * bins)))]++;
  const total = g.length;
  let sumAll = 0;
  for (let i = 0; i < bins; i++) sumAll += i * hist[i];
  let wB = 0, sumB = 0, best = -1, bestT = 128;
  for (let t = 0; t < bins; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  // clamp: a nearly uniform image would otherwise give an extreme threshold
  return Math.min(0.85, Math.max(0.15, (bestT + 0.5) / bins));
}

/** Mean gray value of the outermost pixel ring – tells whether the background is dark. */
export function borderMean(g: Float32Array, w: number, h: number): number {
  let sum = 0, n = 0;
  for (let x = 0; x < w; x++) { sum += g[x] + g[(h - 1) * w + x]; n += 2; }
  for (let y = 1; y < h - 1; y++) { sum += g[y * w] + g[y * w + w - 1]; n += 2; }
  return sum / n;
}

/** Field > 0 means "inside" (ink). */
export function fieldFromGray(g: Float32Array, threshold: number, invert: boolean): Float32Array {
  const f = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) f[i] = invert ? g[i] - threshold : threshold - g[i];
  return f;
}

/**
 * Marching squares with a padded border (outside), so every contour is closed.
 * Segments are oriented consistently, which makes linking them trivial.
 */
export function marchingSquares(field: Float32Array, w: number, h: number): Loop[] {
  const W = w + 2;
  const H = h + 2;
  const OUT = -1;
  const val = (i: number, j: number): number => {
    // padded coordinates: i in [0, W), j in [0, H)
    const x = i - 1;
    const y = j - 1;
    if (x < 0 || y < 0 || x >= w || y >= h) return OUT;
    return field[y * w + x];
  };
  // pixel center of padded grid point
  const px = (i: number) => i - 1 + 0.5;

  // edge ids: horizontal edge from (i,j) to (i+1,j): 2*(j*W+i); vertical edge (i,j)-(i,j+1): 2*(j*W+i)+1
  const next = new Map<number, number>();
  const pos = new Map<number, Pt>();

  const crossing = (ax: number, ay: number, bx: number, by: number, va: number, vb: number): Pt => {
    const t = va / (va - vb);
    return [px(ax) + (px(bx) - px(ax)) * t, px(ay) + (px(by) - px(ay)) * t];
  };

  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const v = [val(i, j), val(i + 1, j), val(i + 1, j + 1), val(i, j + 1)]; // tl, tr, br, bl (clockwise)
      const ins = v.map((x) => x > 0);
      if (ins[0] === ins[1] && ins[1] === ins[2] && ins[2] === ins[3]) continue;
      const corners: Pt[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const edgeIds = [2 * (j * W + i), 2 * (j * W + i + 1) + 1, 2 * ((j + 1) * W + i), 2 * (j * W + i) + 1];
      const cross: { edge: number; enter: boolean }[] = [];
      for (let k = 0; k < 4; k++) {
        const a = k;
        const b = (k + 1) % 4;
        if (ins[a] !== ins[b]) {
          const e = edgeIds[k];
          if (!pos.has(e)) pos.set(e, crossing(corners[a][0], corners[a][1], corners[b][0], corners[b][1], v[a], v[b]));
          cross.push({ edge: e, enter: !ins[a] && ins[b] });
        }
      }
      const n = cross.length;
      const centerInside = (v[0] + v[1] + v[2] + v[3]) / 4 > 0;
      for (let k = 0; k < n; k++) {
        if (!cross[k].enter) continue;
        // exit crossing to pair with
        const other = n === 2 ? (k + 1) % 2 : centerInside ? (k + 3) % 4 : (k + 1) % 4;
        next.set(cross[other].edge, cross[k].edge);
      }
    }
  }

  const loops: Loop[] = [];
  const visited = new Set<number>();
  for (const start of next.keys()) {
    if (visited.has(start)) continue;
    const loop: Loop = [];
    let e: number | undefined = start;
    while (e !== undefined && !visited.has(e)) {
      visited.add(e);
      loop.push(pos.get(e)!);
      e = next.get(e);
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

export function signedArea(loop: Loop): number {
  let a = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    a += (loop[j][0] - loop[i][0]) * (loop[j][1] + loop[i][1]);
  }
  return a / 2;
}

/** Downscale so the longest side is at most maxSide (nearest-area average). */
export function downscale(img: RasterImage, maxSide: number): RasterImage {
  const s = Math.max(img.width, img.height);
  if (s <= maxSide) return img;
  const f = s / maxSide;
  const w = Math.max(1, Math.round(img.width / f));
  const h = Math.max(1, Math.round(img.height / f));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f);
    const y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) * f)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f);
      const x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) * f)));
      const acc = [0, 0, 0, 0];
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * img.width + xx) * 4;
          for (let c = 0; c < 4; c++) acc[c] += img.data[p + c];
          n++;
        }
      for (let c = 0; c < 4; c++) out[(y * w + x) * 4 + c] = acc[c] / n;
    }
  }
  return { width: w, height: h, data: out };
}

export function traceImage(img: RasterImage, opt: TraceOptions): Loop[] {
  const g = blurredGray(img, opt.blurRadius);
  return marchingSquares(fieldFromGray(g, opt.threshold, opt.invert), img.width, img.height);
}

/** Bilinear upscaling so small images (e.g. a 100 px logo) trace into smooth contours. */
export function upscale(img: RasterImage, minSide: number): RasterImage {
  const s = Math.max(img.width, img.height);
  if (s >= minSide) return img;
  const f = minSide / s;
  const w = Math.round(img.width * f), h = Math.round(img.height * f);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, (y + 0.5) / f - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(img.height - 1, y0 + 1), ty = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, (x + 0.5) / f - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(img.width - 1, x0 + 1), tx = sx - x0;
      for (let c = 0; c < 4; c++) {
        const p = (yy: number, xx: number) => img.data[(yy * img.width + xx) * 4 + c];
        out[(y * w + x) * 4 + c] = (p(y0, x0) * (1 - tx) + p(y0, x1) * tx) * (1 - ty) + (p(y1, x0) * (1 - tx) + p(y1, x1) * tx) * ty;
      }
    }
  }
  return { width: w, height: h, data: out };
}
