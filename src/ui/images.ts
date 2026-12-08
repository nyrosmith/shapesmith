// Image library of each tool (cookie cutter, key rings, standing text – they do not share
// images): examples and the user's own images (kept in IndexedDB), each with an optional
// non-destructive edit (rotate, crop, remove colours, invert). The tool on screen sets the scope
// (setImageScope). Changes are announced with the window event "images:changed".
import type { RasterImage } from '../core/trace';
import { downscale } from '../core/trace';
import { applyEdit, editKey, imageColors, isIdentity, type ImageColors, type ImageEdit } from '../core/imageEdit';
import monogramN from './assets/monogram-n.svg';
import emblem from './assets/emblem.svg';
import emblemText from './assets/emblem-text.svg';
import { gingerbread, heart } from './samples';

export type ImageScope = 'cookie' | 'tag' | 'text' | 'laser';
let scope: ImageScope = 'cookie';
/** the library of this tool from now on */
export const setImageScope = (s: ImageScope) => {
  scope = s;
};
/** key of an image within the current library (edits, caches) */
const sk = (id: string) => `${scope}:${id}`;

export interface ImageEntry {
  id: string;
  name: string;
  url: () => string; // data URL (lazy for drawn examples)
  svg: boolean;
  own?: boolean;
  /** classic shapes for key rings (picker section "Symbole") */
  symbol?: boolean;
  /** libraries it appears in (examples and symbols) */
  scopes?: ImageScope[];
}

export const IMAGES_CHANGED = 'images:changed';
const changed = (id: string) => window.dispatchEvent(new CustomEvent(IMAGES_CHANGED, { detail: { id } }));

let gbUrl = '', heartUrl = '';
export const SAMPLE_IMAGES: ImageEntry[] = [
  // own example drawings (src/ui/assets): a two-piece monogram and a two-colour emblem
  { id: 'sample:monogramm-n', name: 'Monogramm N', url: () => monogramN, svg: true, scopes: ['cookie', 'tag', 'text', 'laser'] },
  { id: 'sample:emblem', name: 'Emblem', url: () => emblem, svg: true, scopes: ['cookie', 'tag', 'text', 'laser'] },
  { id: 'sample:emblem-text', name: 'Emblem + Schrift', url: () => emblemText, svg: true, scopes: ['cookie', 'tag', 'text', 'laser'] },
  { id: 'sample:gingerbread', name: 'Lebkuchenmann', url: () => (gbUrl ||= gingerbread().toDataURL()), svg: false, scopes: ['cookie'] },
  { id: 'sample:heart', name: 'Herz mit Punkt', url: () => (heartUrl ||= heart().toDataURL()), svg: false, scopes: ['cookie'] },
];

// classic symbols, own drawings (src/ui/assets/symbols, black on white)
const SYMBOL_FILES = import.meta.glob('./assets/symbols/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const SYMBOL_NAMES: [string, string][] = [
  ['herz', 'Herz'], ['stern', 'Stern'], ['kleeblatt', 'Kleeblatt'], ['hufeisen', 'Hufeisen'], ['unendlich', 'Unendlich'],
  ['blume', 'Blume'], ['pfote', 'Pfote'], ['krone', 'Krone'], ['haus', 'Haus'], ['anker', 'Anker'],
  ['note', 'Musiknote'], ['fussball', 'Fußball'], ['mond', 'Mond'], ['tanne', 'Tanne'], ['schneeflocke', 'Schneeflocke'],
];
export const SYMBOL_IMAGES: ImageEntry[] = SYMBOL_NAMES.map(([file, name]) => ({
  id: `symbol:${file}`,
  name,
  url: () => SYMBOL_FILES[`./assets/symbols/${file}.svg`],
  svg: true,
  symbol: true,
  scopes: ['tag', 'laser'] as ImageScope[],
}));

const own: (ImageEntry & { scope: ImageScope })[] = [];
/** the images of the current tool */
export const imageList = (): ImageEntry[] => [...SAMPLE_IMAGES, ...SYMBOL_IMAGES].filter((e) => e.scopes?.includes(scope)).concat(own.filter((e) => e.scope === scope));
export const imageEntry = (id: string | undefined) => imageList().find((e) => e.id === id);

// ---------- persistence ----------
const DB = 'shapesmith-images-v2';
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('images', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function register(id: string, name: string, dataUrl: string, sc: ImageScope): ImageEntry {
  const e = { id, name, url: () => dataUrl, svg: dataUrl.startsWith('data:image/svg'), own: true, scope: sc };
  const i = own.findIndex((x) => x.id === id);
  if (i >= 0) own[i] = e;
  else own.push(e);
  return e;
}

async function store(e: { id: string; name: string; dataUrl: string; scope: ImageScope }) {
  try {
    const d = await db();
    d.transaction('images', 'readwrite').objectStore('images').put(e);
  } catch {
    /* not persistent – still usable in this session */
  }
}

async function restore(): Promise<void> {
  try {
    const d = await db();
    const all: { id: string; name: string; dataUrl: string; scope: ImageScope }[] = await new Promise((res, rej) => {
      const r = d.transaction('images').objectStore('images').getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (const e of all) register(e.id, e.name, e.dataUrl, e.scope);
  } catch {
    /* IndexedDB unavailable */
  }
}
let ready: Promise<void> | null = null;
/** own images from earlier sessions; resolves once they are registered */
export const imagesReady = () => (ready ||= restore());

/** adds an image (data URL) to the current library; the same image is only stored once */
export async function addImage(name: string, dataUrl: string): Promise<ImageEntry> {
  await imagesReady();
  const sc = scope;
  const same = own.find((e) => e.scope === sc && e.url() === dataUrl);
  if (same) return same;
  const id = `img:${Math.random().toString(36).slice(2, 10)}`;
  const e = register(id, name, dataUrl, sc);
  await store({ id, name, dataUrl, scope: sc });
  changed(id);
  return e;
}

/** an own image of the current library (for a project file); null for examples and symbols */
export function ownImage(id: string): { name: string; dataUrl: string } | null {
  const e = own.find((x) => x.id === id && x.scope === scope);
  return e ? { name: e.name, dataUrl: e.url() } : null;
}
/**
 * an image from a project file into the current library: the same picture already there is used
 * (its id is returned), otherwise it is stored – under its old id when that is free
 */
export async function importImage(id: string, name: string, dataUrl: string): Promise<string> {
  await imagesReady();
  const sc = scope;
  const same = own.find((e) => e.scope === sc && e.url() === dataUrl);
  if (same) return same.id;
  const nid = own.some((e) => e.id === id) || !id.startsWith('img:') ? `img:${Math.random().toString(36).slice(2, 10)}` : id;
  register(nid, name, dataUrl, sc);
  await store({ id: nid, name, dataUrl, scope: sc });
  changed(nid);
  return nid;
}

export async function addImageFile(file: File): Promise<ImageEntry> {
  const dataUrl: string = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  await decode(dataUrl); // fails here if it is no image
  const name = file.name.replace(/\.[^.]+$/, '');
  return addImage(!name || name === 'image' ? 'Eingefügtes Bild' : name, dataUrl);
}

export async function removeImage(id: string) {
  const i = own.findIndex((e) => e.id === id);
  if (i >= 0) own.splice(i, 1);
  base.delete(id);
  forget(id);
  if (edits[sk(id)]) {
    delete edits[sk(id)];
    saveEdits();
  }
  try {
    const d = await db();
    d.transaction('images', 'readwrite').objectStore('images').delete(id);
  } catch {
    /* ignore */
  }
  changed(id);
}

// ---------- edits ----------
const EDITS_KEY = 'shapesmith.imageEdits.v2'; // key: "<scope>:<image id>"
const edits: Record<string, ImageEdit> = (() => {
  try {
    return JSON.parse(localStorage.getItem(EDITS_KEY) || '{}');
  } catch {
    return {};
  }
})();
function saveEdits() {
  try {
    localStorage.setItem(EDITS_KEY, JSON.stringify(edits));
  } catch {
    /* ignore */
  }
}

export const getEdit = (id: string | undefined): ImageEdit | null => (id && edits[sk(id)]) || null;
export const isEdited = (id: string | undefined) => !isIdentity(getEdit(id));
/** changes whenever the image as the tools see it changes (id + edit) */
export const imageVersion = (id: string) => `${sk(id)}|${editKey(getEdit(id))}`;

/** stores the edit (null or an edit that changes nothing = back to the original) */
export function setEdit(id: string, e: ImageEdit | null) {
  if (!e || isIdentity(e)) delete edits[sk(id)];
  else edits[sk(id)] = e;
  saveEdits();
  forget(id);
  changed(id);
}

// ---------- rasters ----------
const base = new Map<string, RasterImage>();
const edited = new Map<string, { v: string; r: RasterImage }>();
const thumbs = new Map<string, { v: string; url: string }>();
const colors = new Map<string, ImageColors>();
function forget(id: string) {
  edited.delete(sk(id));
  thumbs.delete(sk(id));
}

async function decode(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/**
 * The original image as the tools work with it: vector images rendered at 1200 px, photos capped
 * at 2400 px, transparency on white.
 */
export async function baseRaster(id: string): Promise<RasterImage | null> {
  if (base.has(id)) return base.get(id)!;
  const e = imageEntry(id);
  if (!e) return null;
  const img = await decode(e.url());
  let w = img.naturalWidth || 1000, h = img.naturalHeight || 1000;
  const f = (e.svg ? 1200 : Math.min(Math.max(w, h), 2400)) / Math.max(w, h);
  w = Math.max(1, Math.round(w * f));
  h = Math.max(1, Math.round(h * f));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  const r: RasterImage = { width: w, height: h, data: d.data };
  base.set(id, r);
  return r;
}

/** the image with its edit applied – what the tools build from */
export async function rasterFor(id: string): Promise<RasterImage | null> {
  const v = imageVersion(id);
  const hit = edited.get(sk(id));
  if (hit?.v === v) return hit.r;
  const b = await baseRaster(id);
  if (!b) return null;
  const r = applyEdit(b, getEdit(id));
  edited.set(sk(id), { v, r });
  return r;
}

/** background and colour groups of the original (for the editor) */
export async function colorsFor(id: string): Promise<ImageColors | null> {
  if (colors.has(id)) return colors.get(id)!;
  const b = await baseRaster(id);
  if (!b) return null;
  const c = imageColors(b);
  colors.set(id, c);
  return c;
}

export function rasterToUrl(r: RasterImage): string {
  const c = document.createElement('canvas');
  c.width = r.width;
  c.height = r.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
  return c.toDataURL();
}

/** small preview with the edit applied (the original file for unedited images) */
export async function thumbFor(id: string): Promise<string> {
  const e = imageEntry(id);
  if (!e) return '';
  if (!isEdited(id)) return e.url();
  const v = imageVersion(id);
  const hit = thumbs.get(sk(id));
  if (hit?.v === v) return hit.url;
  const b = await baseRaster(id);
  if (!b) return e.url();
  const url = rasterToUrl(applyEdit(downscale(b, 240), getEdit(id)));
  thumbs.set(sk(id), { v, url });
  return url;
}

/** sets an <img> to the (edited) preview of an image; quick for unedited ones */
export function showThumb(img: HTMLImageElement, id: string | undefined) {
  const e = imageEntry(id);
  if (!e) {
    img.removeAttribute('src');
    return;
  }
  const hit = thumbs.get(sk(e.id));
  img.src = !isEdited(e.id) ? e.url() : hit?.v === imageVersion(e.id) ? hit.url : img.getAttribute('src') || e.url();
  if (isEdited(e.id))
    void thumbFor(e.id).then((u) => {
      if (u) img.src = u;
    });
}
