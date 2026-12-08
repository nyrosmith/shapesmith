// Platform setting: what material costs – for the use and price shown with every part (makers who
// sell need it for their prices). Filament per kg, a laser sheet (of the size set on the box page).
const KEY = 'shapesmith.costs.v1';
export const COSTS_CHANGED = 'costs:changed';

export interface Costs {
  /** € per kg of filament */
  filament: number;
  /** € per laser sheet */
  sheet: number;
}
export const DEFAULT_COSTS: Costs = { filament: 25, sheet: 3 };
/** g/cm³ (PLA; PETG 1.27, so near enough) */
const DENSITY = 1.24;

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(10000, v) : d);

export function costs(): Costs {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c) return { filament: num(c.filament, DEFAULT_COSTS.filament), sheet: num(c.sheet, DEFAULT_COSTS.sheet) };
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULT_COSTS };
}
export function setCosts(c: Costs) {
  const v = { filament: num(c.filament, DEFAULT_COSTS.filament), sheet: num(c.sheet, DEFAULT_COSTS.sheet) };
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(COSTS_CHANGED, { detail: v }));
}

const euro = (v: number) => v.toLocaleString('de-AT', { style: 'currency', currency: 'EUR' });
/**
 * printed: grams of filament and their price, counted solid (the slicer's infill makes it a little
 * less – small parts are mostly walls anyway)
 */
export function printUse(volumeMm3: number): string {
  const g = (volumeMm3 / 1000) * DENSITY;
  return `≈ ${g < 10 ? g.toLocaleString('de-AT', { maximumFractionDigits: 1 }) : Math.round(g)} g (${euro((g / 1000) * costs().filament)})`;
}
/** lasered: the price of the sheets */
export const sheetPrice = (sheets: number) => euro(sheets * costs().sheet);
