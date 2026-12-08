// Fonts for lettering: a few embedded open fonts, the fonts installed on the computer
// (Local Font Access, Chromium) and font files loaded by the user (kept in IndexedDB).
// The browser renders and shapes the text, so no font parser is needed here.
import pacifico from '../assets/fonts/pacifico.woff2?url';
import norican from '../assets/fonts/norican.woff2?url';
import leckerli from '../assets/fonts/leckerli-one.woff2?url';
import cookie from '../assets/fonts/cookie.woff2?url';
import dancing from '../assets/fonts/dancing-script-bold.woff2?url';
import montserrat from '../assets/fonts/montserrat-extrabold.woff2?url';
import playfair from '../assets/fonts/playfair-display-bold.woff2?url';
import titan from '../assets/fonts/titan-one.woff2?url';
import luckiest from '../assets/fonts/luckiest-guy.woff2?url';

export type FontGroup = 'Schreibschrift (verbunden)' | 'Fett & Serif' | 'Eigene Schriften' | 'Installiert';

export interface FontDef {
  id: string;
  label: string;
  group: FontGroup;
  family: string; // CSS family used for rendering
  source?: string | ArrayBuffer; // embedded URL or uploaded bytes; none = installed font
}

const SCRIPT: FontGroup = 'Schreibschrift (verbunden)';
const BOLD: FontGroup = 'Fett & Serif';
const builtin: FontDef[] = [
  { id: 'pacifico', label: 'Pacifico', group: SCRIPT, family: 'kt-pacifico', source: pacifico },
  { id: 'leckerli', label: 'Leckerli One', group: SCRIPT, family: 'kt-leckerli', source: leckerli },
  { id: 'norican', label: 'Norican', group: SCRIPT, family: 'kt-norican', source: norican },
  { id: 'dancing', label: 'Dancing Script', group: SCRIPT, family: 'kt-dancing', source: dancing },
  { id: 'cookie', label: 'Cookie', group: SCRIPT, family: 'kt-cookie', source: cookie },
  { id: 'montserrat', label: 'Montserrat', group: BOLD, family: 'kt-montserrat', source: montserrat },
  { id: 'titan', label: 'Titan One', group: BOLD, family: 'kt-titan', source: titan },
  { id: 'luckiest', label: 'Luckiest Guy', group: BOLD, family: 'kt-luckiest', source: luckiest },
  { id: 'playfair', label: 'Playfair Display', group: BOLD, family: 'kt-playfair', source: playfair },
];
export const DEFAULT_FONT = 'pacifico';

const own: FontDef[] = [];
const installed: FontDef[] = [];
const loading = new Map<string, Promise<void>>();

export const fontList = (): FontDef[] => [...builtin, ...own, ...installed];

/** the font for an id; installed fonts are addressed by family name ("sys:Arial") */
export function fontDef(id: string): FontDef {
  const f = fontList().find((x) => x.id === id);
  if (f) return f;
  if (id.startsWith('sys:')) return { id, label: id.slice(4), group: 'Installiert', family: id.slice(4) };
  return builtin[0];
}

/** makes sure the font can be drawn; resolves to the font actually used */
export async function ensureFont(id: string): Promise<FontDef> {
  const f = fontDef(id);
  if (!f.source) {
    await document.fonts.load(`100px "${f.family}"`).catch(() => undefined);
    return f;
  }
  if (!loading.has(f.id)) {
    const face = new FontFace(f.family, typeof f.source === 'string' ? `url(${f.source})` : f.source);
    loading.set(
      f.id,
      face.load().then((ff) => {
        document.fonts.add(ff);
      }),
    );
  }
  await loading.get(f.id);
  return f;
}

/** preload all embedded and own fonts (for the font list) */
export const ensureAll = () => Promise.all([...builtin, ...own].map((f) => ensureFont(f.id)));

/**
 * Whether an installed font is really there: the browser silently falls back to a default font
 * otherwise. Text drawn with the family must differ from both generic fallbacks.
 */
export function isInstalled(family: string): boolean {
  const g = document.createElement('canvas').getContext('2d')!;
  const sample = 'mmmmmmmmmmlli WQ@#&ÄÖÜ 0123';
  return ['monospace', 'serif'].some((fb) => {
    g.font = `72px ${fb}`;
    const base = g.measureText(sample).width;
    g.font = `72px "${family}", ${fb}`;
    return g.measureText(sample).width !== base;
  });
}

// ---------- installed fonts (Chromium: Local Font Access API) ----------
export const canListInstalled = () => 'queryLocalFonts' in window;

export async function loadInstalled(): Promise<number> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
  if (!q) return 0;
  const fonts = await q();
  const families = [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
  installed.length = 0;
  for (const fam of families) installed.push({ id: `sys:${fam}`, label: fam, group: 'Installiert', family: fam });
  return installed.length;
}

// ---------- own font files, kept in IndexedDB ----------
const DB = 'shapesmith-fonts';
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fonts', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function register(name: string, bytes: ArrayBuffer): FontDef {
  const id = `own:${name}`;
  const existing = own.findIndex((f) => f.id === id);
  if (existing >= 0) own.splice(existing, 1);
  loading.delete(id);
  const def: FontDef = { id, label: name, group: 'Eigene Schriften', family: `kt-own-${own.length}-${name}`, source: bytes };
  own.push(def);
  return def;
}

export async function addFontFile(file: File): Promise<FontDef> {
  const bytes = await file.arrayBuffer();
  const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, '');
  const def = register(name, bytes);
  await ensureFont(def.id); // fails here if the file is no font
  try {
    const d = await db();
    d.transaction('fonts', 'readwrite').objectStore('fonts').put({ id: def.id, name, bytes });
  } catch {
    /* not persistent – still usable in this session */
  }
  return def;
}

/** an own font file (for a project file); null for embedded and installed fonts */
export function ownFont(id: string): { name: string; bytes: ArrayBuffer } | null {
  const f = own.find((x) => x.id === id);
  return f && f.source instanceof ArrayBuffer ? { name: f.label, bytes: f.source } : null;
}
/** a font from a project file: registered and kept like a loaded font file; returns its id */
export async function importFont(name: string, bytes: ArrayBuffer): Promise<string> {
  const def = register(name, bytes);
  await ensureFont(def.id);
  try {
    const d = await db();
    d.transaction('fonts', 'readwrite').objectStore('fonts').put({ id: def.id, name, bytes });
  } catch {
    /* not persistent – still usable in this session */
  }
  return def.id;
}

/** own fonts from earlier sessions */
export async function restoreOwnFonts(): Promise<void> {
  try {
    const d = await db();
    const all: { id: string; name: string; bytes: ArrayBuffer }[] = await new Promise((res, rej) => {
      const r = d.transaction('fonts').objectStore('fonts').getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (const f of all) register(f.name, f.bytes);
  } catch {
    /* IndexedDB unavailable */
  }
}
