// Renders text with the browser (shaping, kerning and the joins of script fonts come from the
// browser's text engine) into an alpha raster for tracing. Several lines ("\n") lie one below
// the other, centred or aligned left or right; the baseline returned is that of the last line,
// `cap` is the height of a capital letter (px).
import type { GlyphRaster } from '../core/lettering';
import type { FontDef } from './fonts';

const PX = 480; // font size in px: the traced contour is accurate to a few hundredths of the letter height
const MAX_SIDE = 16000;
const LINE = 1.1; // line distance in font sizes

export function rasterizeText(text: string, font: FontDef, spacingPct: number, align: 'left' | 'center' | 'right' = 'center'): GlyphRaster | null {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l);
  if (!lines.length) return null;
  const c = document.createElement('canvas');
  let g = c.getContext('2d', { willReadFrequently: true })!;
  let px = PX;
  const setup = () => {
    g.font = `${px}px "${font.family}"`;
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(spacingPct / 100) * px}px`;
    g.textBaseline = 'alphabetic';
  };
  setup();
  const measure = () => lines.map((l) => g.measureText(l));
  let ms = measure();
  const width = () => Math.ceil(Math.max(...ms.map((m) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight)));
  if (width() + 16 > MAX_SIDE) {
    px = Math.floor((px * (MAX_SIDE - 16)) / width());
    setup();
    ms = measure();
  }
  const pad = 8;
  const ascent = Math.ceil(ms[0].actualBoundingBoxAscent);
  const descent = Math.ceil(ms[ms.length - 1].actualBoundingBoxDescent);
  const step = Math.round(px * LINE);
  c.width = width() + 2 * pad;
  c.height = ascent + descent + step * (lines.length - 1) + 2 * pad;
  if (c.width <= 2 * pad || c.height <= 2 * pad) return null;
  g = c.getContext('2d', { willReadFrequently: true })!; // resizing resets the context state
  setup();
  g.fillStyle = '#000';
  const first = pad + ascent;
  lines.forEach((l, i) => {
    const m = ms[i];
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const free = c.width - 2 * pad - w;
    g.fillText(l, pad + (align === 'left' ? 0 : align === 'right' ? free : free / 2) + m.actualBoundingBoxLeft, first + i * step);
  });
  // height of a capital letter: sets the size of text objects in the editor
  const cap = g.measureText('H').actualBoundingBoxAscent;
  const rgba = g.getImageData(0, 0, c.width, c.height).data;
  const data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3];
  return { width: c.width, height: c.height, data, baseline: first + (lines.length - 1) * step, cap };
}
