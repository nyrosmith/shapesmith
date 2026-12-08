// Image preparation: rotate, crop, remove colours, invert (pure raster functions).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { PNG } from 'pngjs';
import { labToRgb, rgbToLab } from '../src/core/color';
import { applyEdit, colorAt, editKey, emptyEdit, imageColors, isIdentity, pickColor, removeColors, rotate, rotatedSize, type ImageEdit } from '../src/core/imageEdit';
import type { RasterImage } from '../src/core/trace';

const W = 120, H = 80;
/** white image, blue square left, red square right with a soft (anti-aliased) border */
function sample(): RasterImage {
  const d = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x: number, y: number, c: number[], a: number) => {
    const o = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) d[o + k] = Math.round(d[o + k] * (1 - a) + c[k] * a);
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (x >= 10 && x < 50 && y >= 20 && y < 60) put(x, y, [30, 60, 160], 1);
      // red square 70..110 with a 2 px soft border
      const dx = Math.max(70 - x, x - 109, 0), dy = Math.max(20 - y, y - 59, 0);
      const dist = Math.max(dx, dy);
      if (dist < 3) put(x, y, [210, 40, 40], dist === 0 ? 1 : dist === 1 ? 0.6 : 0.25);
    }
  return { width: W, height: H, data: d };
}
const px = (img: RasterImage, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const near = (a: number[], b: number[], tol = 6) => a.slice(0, 3).every((v, k) => Math.abs(v - b[k]) <= tol);

describe('colours', () => {
  it('Lab <-> RGB round trip', () => {
    for (const c of [[255, 255, 255], [0, 0, 0], [30, 60, 160], [210, 40, 40], [160, 165, 170]]) {
      expect(near(labToRgb(rgbToLab(c[0], c[1], c[2])), c, 1)).toBe(true);
    }
  });

  it('finds the background and both colours', () => {
    const c = imageColors(sample());
    expect(c.palette.length).toBe(2);
    expect(c.background[0]).toBeGreaterThan(98);
    const rgb = c.palette.map((p) => labToRgb(p));
    expect(rgb.some((p) => near(p, [30, 60, 160], 12))).toBe(true);
    expect(rgb.some((p) => near(p, [210, 40, 40], 12))).toBe(true);
  });
});

describe('remove colours', () => {
  const img = sample();
  const colors = imageColors(img);
  const red = colors.palette.findIndex((p) => labToRgb(p)[0] > 150);
  const edit: ImageEdit = { ...emptyEdit(colors), removed: [red] };

  it('removes the red square including its soft border, keeps blue', () => {
    const r = removeColors(img, edit);
    for (const [x, y] of [[90, 40], [70, 20], [68, 40], [69, 40], [110, 59]]) expect(near(px(r, x, y), [255, 255, 255], 8)).toBe(true);
    expect(near(px(r, 30, 40), [30, 60, 160], 2)).toBe(true);
    expect(near(px(r, 5, 5), [255, 255, 255], 0)).toBe(true);
  });

  it('shows removed parts as transparent in the editor', () => {
    const r = removeColors(img, edit, true);
    expect(px(r, 90, 40)[3]).toBe(0);
    expect(px(r, 30, 40)[3]).toBe(255);
    expect(px(r, 5, 5)[3]).toBe(255);
  });

  it('click picks the colour group, background is not pickable', () => {
    expect(pickColor(colorAt(img, 90, 40), edit)).toBe(red);
    expect(pickColor(colorAt(img, 5, 5), edit)).toBe(-1);
    // a colour that is not in the palette -> new entry
    expect(pickColor(rgbToLab(40, 170, 60), edit)).toBe(edit.palette.length);
  });
});

describe('geometry', () => {
  const img = sample();
  const fill: [number, number, number] = [255, 255, 255];

  it('quarter turns are exact', () => {
    const r = rotate(img, 1, 0, fill);
    expect([r.width, r.height]).toEqual([H, W]);
    // top-left goes to top-right on a clockwise turn
    expect(px(r, H - 1 - 30, 10)).toEqual(px(img, 10, 30));
    const back = rotate(rotate(r, 1, 0, fill), 2, 0, fill);
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });

  it('free rotation grows the canvas and fills the corners with the background', () => {
    const r = rotate(img, 0, 30, [250, 240, 230]);
    expect([r.width, r.height]).toEqual(rotatedSize(W, H, 0, 30));
    expect(r.width).toBeGreaterThan(W);
    expect(near(px(r, 0, 0), [250, 240, 230], 1)).toBe(true);
  });

  it('crop, invert and the edit key', () => {
    const colors = imageColors(img);
    const e: ImageEdit = { ...emptyEdit(colors), crop: [0, 0, 0.5, 1], invert: true };
    const r = applyEdit(img, e);
    expect([r.width, r.height]).toEqual([60, 80]);
    expect(near(px(r, 30, 40), [225, 195, 95], 2)).toBe(true);
    expect(near(px(r, 5, 5), [0, 0, 0], 0)).toBe(true);
    expect(isIdentity(emptyEdit(colors))).toBe(true);
    expect(editKey(emptyEdit(colors))).toBe('0');
    expect(editKey(e)).not.toBe('0');
    expect(editKey({ ...e, angle: 2 })).not.toBe(editKey(e));
    expect(editKey({ ...e })).toBe(editKey(e));
    expect(applyEdit(img, emptyEdit(colors))).toBe(img);
  });
});

it('real logo: removing the grey colour group leaves less ink', () => {
  const png = PNG.sync.read(readFileSync(__dirname + '/fixtures/logo/emblem-1200.png'));
  const img: RasterImage = { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
  const colors = imageColors(img);
  expect(colors.palette.length).toBeGreaterThanOrEqual(1);
  const dark = (r: RasterImage) => {
    let n = 0;
    for (let i = 0; i < r.data.length; i += 4) if (r.data[i] + r.data[i + 1] + r.data[i + 2] < 600) n++;
    return n;
  };
  const before = dark(img);
  const all = removeColors(img, { ...emptyEdit(colors), removed: colors.palette.map((_, i) => i) });
  expect(dark(all)).toBeLessThan(before * 0.02);
});
