// The laser box page (#box-app): shape, size, material, lid and compartments – the pieces laid
// out on the sheet (2D) or assembled (3D), downloaded as SVG. Every piece can be designed in the
// editor (tagEditor.ts, `design.laser`): click it on the sheet or in the list of pieces.
// The construction is core/box.ts; this page keeps the choices and shows the result.
import { send, listen } from '../workerClient';
import type { WorkerResponse } from '../worker';
import { BOX, boxWalls, defaultBox, sheetStats, toSvg, type BoxLid, type BoxResult, type BoxShape, type BoxSpec, type Sheet } from '../core/box';
import { fileSafe } from '../core/project';
import type { Design, DesignObj } from '../core/design';
import { ensureAll, restoreOwnFonts } from '../ui/fonts';
import { Viewer } from '../ui/viewer';
import { KRAMURI_CHANGED, sendButton } from '../ui/kramuri';
import { resetProjectId } from '../ui/projectId';
import { imagesReady, imageVersion, rasterFor, setImageScope, IMAGES_CHANGED } from '../ui/images';
import { drawScaleBar } from '../ui/scaleBar';
import { assetsFor } from './tagEditor';
import { COSTS_CHANGED, sheetPrice } from '../ui/costs';
import { zipSync, strToU8 } from 'fflate';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number, d = 1) => n.toLocaleString('de-AT', { maximumFractionDigits: d });

// ---------- state ----------
/** what is kept: the box and the design of every piece (editor objects, by piece id) */
export interface BoxState {
  spec: BoxSpec;
  faces: Record<string, { objects: DesignObj[] }>;
}

const KEY = 'shapesmith.box.v1';
const SHEET_KEY = 'shapesmith.laserSheet.v1';
const DEFAULT_SHEET: [number, number] = [400, 300];

/** a text or a symbol fitted onto a piece, engraved */
const textObj = (text: string, font = 'titan'): DesignObj => ({ id: 't1', type: 'text', text, font, spacing: 0, align: 'center', size: 10, x: 0, y: 0, rot: 0, fit: true, op: 'engrave' });
const imageObj = (image: string, name: string): DesignObj => ({ id: 'i1', type: 'image', image, name, h: 30, x: 0, y: 0, rot: 0, fit: true, op: 'engrave' });

/** a stored state on top of the defaults (fields added since keep their default) */
const normalise = (raw: { spec?: Partial<BoxSpec>; faces?: BoxState['faces'] }): BoxState => ({ spec: { ...defaultBox, ...raw.spec }, faces: { ...raw.faces } });
function load(): BoxState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw?.spec) return normalise(raw);
  } catch {
    /* storage unavailable */
  }
  return { spec: { ...defaultBox }, faces: {} };
}
let state: BoxState = load();
let sheet: [number, number] = loadSheet();
/** the laser sheet set on the box page (also for a series of laser parts) */
export const laserSheet = (): [number, number] => [...sheet];
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* only a convenience */
  }
}
function loadSheet(): [number, number] {
  try {
    const v = JSON.parse(localStorage.getItem(SHEET_KEY) || 'null');
    if (Array.isArray(v) && v.every((x) => typeof x === 'number' && x >= 50)) return [v[0], v[1]];
  } catch {
    /* storage unavailable */
  }
  return [...DEFAULT_SHEET];
}
function saveSheet() {
  try {
    localStorage.setItem(SHEET_KEY, JSON.stringify(sheet));
  } catch {
    /* ignore */
  }
}

// ---------- templates (start page) ----------
type Tpl = 'offen' | 'deckel' | 'scharnier' | 'schiebe' | 'faecher' | 'spardose' | 'tablett' | 'herz' | 'rund' | 'schubladen' | 'rollladen' | 'kuvert' | 'kartenhalter';
const BOX_ART = `<svg viewBox="0 0 120 64"><path class="pl" d="M30 22l30-10 30 10v24l-30 10-30-10z"/><path d="M30 22l30 10 30-10M60 32v24" fill="none" class="tx-line"/><path class="tx-line" fill="none" d="M36 24v4h4v4h-4v4h4v4h-4v4"/></svg>`;
export const BOX_TEMPLATES: Record<Tpl, { label: string; hint: string; art: string; spec: Partial<BoxSpec>; faces?: () => BoxState['faces'] }> = {
  offen: { label: 'Offene Schachtel', hint: 'mit Fingerzinken', art: BOX_ART, spec: { shape: 'rect', w: 100, d: 70, h: 50, lid: 'none', cells: [1, 1] } },
  deckel: {
    label: 'Schachtel mit Deckel',
    hint: 'zum Überstülpen',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M30 30l30-10 30 10v18l-30 10-30-10z"/><path class="pl" d="M27 22l33-11 33 11v6l-33 11-33-11z"/><text x="60" y="27" class="tx" text-anchor="middle" transform="rotate(-2 60 25)" style="font-family:'kt-titan';font-size:7px">Lena</text></svg>`,
    spec: { shape: 'rect', w: 120, d: 80, h: 50, lid: 'cap', lidH: 15, cells: [1, 1] },
    faces: () => ({ deckel: { objects: [textObj('Lena')] } }),
  },
  scharnier: {
    label: 'Schachtel mit Scharnier',
    hint: 'Klappdeckel ohne Beschläge',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M30 30l30-10 30 10v18l-30 10-30-10z"/><path class="pl" d="M60 20l30 10-8-24-30-4z"/><circle cx="86" cy="27" r="2.6" class="hole"/><path d="M30 30l30 10 30-10M60 40v18" fill="none" class="tx-line"/></svg>`,
    spec: { shape: 'rect', w: 120, d: 80, h: 40, lid: 'hinge', cells: [1, 1] },
  },
  schiebe: {
    label: 'Schachtel mit Schiebedeckel',
    hint: 'Deckel gleitet in einer Nut',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M30 30l30-10 30 10v18l-30 10-30-10z"/><path class="pl" d="M22 32l30-10 30 10-30 10z"/><path d="M60 40v18M30 30v0" fill="none" class="tx-line"/><text x="52" y="35" class="tx" text-anchor="middle" style="font-family:'kt-titan';font-size:6px">Tee</text></svg>`,
    spec: { shape: 'rect', w: 120, d: 80, h: 30, lid: 'slide', cells: [1, 1] },
    faces: () => ({ deckel: { objects: [textObj('Tee')] } }),
  },
  faecher: {
    label: 'Schachtel mit Fächern',
    hint: 'mit Trennwänden',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M20 24l40-12 40 12v20l-40 12-40-12z"/><path d="M20 24l40 12 40-12M47 16l40 12M33 20l40 12M60 36v20" fill="none" class="tx-line"/></svg>`,
    spec: { shape: 'rect', w: 150, d: 100, h: 40, lid: 'none', cells: [3, 2] },
  },
  spardose: {
    label: 'Spardose',
    hint: 'Schlitz im Deckel',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M30 30l30-10 30 10v18l-30 10-30-10z"/><path class="pl" d="M27 22l33-11 33 11v6l-33 11-33-11z"/><path d="M50 19l18 6" stroke-width="3" stroke-linecap="round" class="tx-line"/></svg>`,
    spec: { shape: 'rect', w: 100, d: 70, h: 70, lid: 'cap', lidH: 15, cells: [1, 1] },
    faces: () => ({
      deckel: { objects: [
        { id: 's1', type: 'shape', shape: 'rect', w: 50, h: 4, radius: 2, x: 0, y: 12, rot: 0, op: 'cut' },
        { ...textObj('Sparschwein'), fit: false, size: 9, y: -10 },
      ] },
    }),
  },
  tablett: {
    label: 'Tablett',
    hint: 'niedrig, mit Grifflöchern',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M14 30l46-14 46 14v10l-46 14-46-14z"/><path d="M14 30l46 14 46-14M60 44v10" fill="none" class="tx-line"/><rect x="24" y="35" width="10" height="3" rx="1.5" class="hole" transform="rotate(17 29 36)"/></svg>`,
    spec: { shape: 'rect', w: 220, d: 150, h: 40, lid: 'none', cells: [1, 1] },
    // grip holes near the top of the side walls (the face is centred on the wall: 43 mm high); one sheet 400 × 300
    faces: () => Object.fromEntries((['links', 'rechts'] as const).map((id) => [id, { objects: [{ id: 'g1', type: 'shape', shape: 'rect', w: 70, h: 18, radius: 9, x: 0, y: 6, rot: 0, op: 'cut' } as DesignObj] }])),
  },
  herz: {
    label: 'Herz-Schachtel',
    hint: 'gebogene Wand, mit Deckel',
    art: `<svg viewBox="0 0 120 64"><path class="pl" d="M60 56C38 42 30 32 30 22a12 12 0 0 1 30-6 12 12 0 0 1 30 6c0 10-8 20-30 34z"/><path class="tx" d="M60 38c-6-4-9-7-9-10a4 4 0 0 1 9-2 4 4 0 0 1 9 2c0 3-3 6-9 10z"/></svg>`,
    spec: { shape: 'heart', w: 110, d: 100, h: 45, lid: 'cap', lidH: 15, cells: [1, 1] },
    faces: () => ({ deckel: { objects: [imageObj('symbol:herz', 'Herz')] } }),
  },
  rund: {
    label: 'Runde Dose',
    hint: 'Kreis oder Oval',
    art: `<svg viewBox="0 0 120 64"><ellipse class="pl" cx="60" cy="40" rx="30" ry="12"/><path class="pl" d="M30 26v14a30 12 0 0 0 60 0V26"/><ellipse class="pl" cx="60" cy="26" rx="30" ry="12"/></svg>`,
    spec: { shape: 'round', w: 90, d: 90, h: 50, lid: 'cap', lidH: 15, cells: [1, 1] },
  },
  schubladen: {
    label: 'Schubladen-Box',
    hint: 'Gehäuse mit Schubladen',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="36" y="6" width="48" height="52" rx="2"/><rect class="pl" x="40" y="10" width="40" height="13"/><rect class="pl" x="40" y="26" width="40" height="13"/><rect class="pl" x="40" y="42" width="40" height="12"/><path d="M56 10a4 4 0 0 0 8 0M56 26a4 4 0 0 0 8 0M56 42a4 4 0 0 0 8 0" class="tx-line" fill="none"/></svg>`,
    spec: { kind: 'drawers', w: 160, d: 120, h: 120, drawers: 3 },
  },
  rollladen: {
    label: 'Rollladen-Box',
    hint: 'Front rollt nach oben weg',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="32" y="6" width="56" height="52" rx="2"/><rect class="pl" x="36" y="10" width="48" height="8"/><path d="M36 22h48M36 26h48M36 30h48M36 34h48M36 38h48" class="tx-line"/><rect x="52" y="44" width="16" height="4" rx="2" class="hole"/></svg>`,
    spec: { kind: 'roll', w: 160, d: 140, h: 120 },
    faces: () => ({ vorne: { objects: [textObj('Werkzeug')] } }),
  },
  kuvert: {
    label: 'Geld-Kuvert',
    hint: 'für Geldscheine und Gutscheine',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="22" y="10" width="76" height="46" rx="4"/><path class="tx-line" fill="none" d="M24 20h72M24 22h72M24 24h72"/><text x="60" y="44" class="tx" text-anchor="middle" style="font-family:'kt-titan';font-size:9px">Alles Gute</text></svg>`,
    spec: { kind: 'envelope', w: 153, d: 77, magnets: false },
    faces: () => ({ vorne: { objects: [textObj('Alles Gute')] } }),
  },
  kartenhalter: {
    label: 'Geschenkkarten-Halter',
    hint: 'mit Schublade',
    art: `<svg viewBox="0 0 120 64"><rect class="pl" x="40" y="18" width="62" height="36" rx="3"/><rect class="pl" x="16" y="12" width="64" height="38" rx="3"/><text x="48" y="35" class="tx" text-anchor="middle" style="font-family:'kt-titan';font-size:8px">Für dich</text></svg>`,
    spec: { kind: 'cardholder', w: 85.6, d: 54 },
    faces: () => ({ vorne: { objects: [textObj('Für dich')] } }),
  },
};
export const BOX_START = (Object.keys(BOX_TEMPLATES) as Tpl[]).map((k) => ({ id: k, route: `#/schachtel/${k}`, ...BOX_TEMPLATES[k] }));

// ---------- building ----------
let result: BoxResult | null = null;
let viewer: Viewer;
let reqId = 0, busy = false, dirty = false;
let timer: number | undefined;
let lastMs = 0;
let explode = false;
const sentImages = new Map<string, string>();

function schedule(delay = 200) {
  clearTimeout(timer);
  timer = window.setTimeout(request, delay);
}

async function imageKey(id: string): Promise<string | null> {
  const raster = await rasterFor(id).catch(() => null);
  if (!raster) return null;
  const version = imageVersion(id);
  if (sentImages.get(id) !== version) {
    send({ type: 'letterImage', key: version, image: { ...raster, data: raster.data.slice() } });
    sentImages.set(id, version);
  }
  return version;
}

async function request() {
  if (busy) {
    dirty = true;
    return;
  }
  busy = true;
  dirty = false;
  $('#box-busy').hidden = false;
  try {
    await fontsReady;
    const faces: Record<string, { design: Design; assets: Awaited<ReturnType<typeof assetsFor>>['assets'] }> = {};
    missing = [];
    for (const [id, f] of Object.entries(state.faces)) {
      if (!f.objects.length) continue;
      const design = faceDesign(f);
      const a = await assetsFor(design, imageKey);
      missing.push(...a.missing);
      faces[id] = { design, assets: a.assets };
    }
    send({ type: 'box', id: ++reqId, job: { spec: state.spec, sheet, explode }, faces });
  } catch (err) {
    busy = false;
    $('#box-busy').hidden = true;
    $('#box-status').innerHTML = `<ul><li class="err">${esc((err as Error).message)}</li></ul>`;
  }
}
let missing: string[] = [];
let fontsReady: Promise<unknown> = Promise.resolve();
/** the stored objects of a piece as an editor design (the outline comes with each build) */
const faceDesign = (f: { objects: DesignObj[] }, title = ''): Design => ({ title, objects: structuredClone(f.objects), frame: false, thickness: state.spec.t });

function onWorker(msg: WorkerResponse) {
  if (msg.type === 'boxTest') {
    downloadSheets(msg.sheets, `passungstest-${fmtFile(state.spec.t)}mm`);
    return;
  }
  if (msg.type !== 'box' && msg.type !== 'boxError') return;
  busy = false;
  if (dirty) {
    request();
    return;
  }
  if (msg.id !== reqId) return;
  $('#box-busy').hidden = true;
  if (msg.type === 'boxError') {
    result = null;
    $('#box-status').innerHTML = `<ul><li class="err">Fehler bei der Berechnung: ${esc(msg.message)}</li></ul>`;
  } else {
    const before = result?.faces.map((f) => f.id).join() ?? '';
    result = msg.result;
    lastMs = msg.ms;
    if (result.faces.map((f) => f.id).join() !== before) renderSide();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    // the grid is the sheet: what is cut, not what stands on it
    viewer.show(result.parts.map((p) => ({ ...p, status: '', shells: 1, volume: 0 })), dark ? 0x5a5650 : 0xb8b0a4, sheet, dark);
    showStatus();
  }
  draw();
  updateDownloads();
}

// ---------- status and downloads ----------
export const kindLabel = (sp: BoxSpec) =>
  sp.kind === 'envelope' ? 'Kuvert' : sp.kind === 'cardholder' ? 'Kartenhalter' : sp.kind === 'drawers' ? 'Schubladen-Box' : sp.kind === 'roll' ? 'Rollladen-Box' : sp.shape === 'heart' ? 'Herz-Schachtel' : sp.shape === 'round' ? 'Dose' : 'Schachtel';
const kind = () => kindLabel(state.spec);
type FlatKind = 'envelope' | 'cardholder';
/** envelope, card holder: sized by their contents */
const layered = () => state.spec.kind === 'envelope' || state.spec.kind === 'cardholder';
export const boxKind = kind;

function showStatus() {
  if (!result) return;
  const r = result;
  const ok = !r.errors.length && r.sheets.length > 0;
  const [X, Y, Z] = r.outer;
  const stats = sheetStats(r.sheets);
  const sum = ok
    ? `<div class="sum ok">Bereit zum Lasern <span class="meta">· außen ${fmt(X)} × ${fmt(Y)} × ${fmt(Z)} mm · ${r.pieces.length} Teile · ${r.sheets.length === 1 ? '1 Platte' : `${r.sheets.length} Platten`} (${sheetPrice(r.sheets.length)})</span></div>`
    : `<div class="sum err">${esc(r.errors[0] ?? 'Nichts zu erzeugen')}</div>`;
  const items = [...r.errors.slice(1).map((w) => `<li class="err">${esc(w)}</li>`), ...[...missing, ...r.warnings].map((w) => `<li class="warn">${esc(w)}</li>`)];
  const more = [
    `<li class="meta">${layered() ? 'Platz für den Inhalt' : 'innen'} ${fmt(r.inner[0])} × ${fmt(r.inner[1])} × ${fmt(r.inner[2])} mm</li>`,
    `<li class="meta">Schnittlänge ${fmt(stats.cut / 1000, 1)} m · Platten zu ${Math.round(stats.used * 100)} % genutzt</li>`,
    `<li class="meta">SVG in mm: Schnitt rot (Haarlinie), Gravur schwarz gefüllt</li>`,
    `<li class="meta">berechnet in ${lastMs} ms</li>`,
  ];
  $('#box-status').innerHTML = sum + (items.length ? `<ul>${items.join('')}</ul>` : '') + `<details><summary>Details</summary><ul>${more.join('')}</ul></details>`;
}

const fmtFile = (n: number) => String(n).replace('.', ',');
function download(data: Uint8Array | string, filename: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** one sheet: an SVG; several: a ZIP with one SVG per sheet */
function downloadSheets(sheets: Sheet[], name: string) {
  if (sheets.length === 1) download(toSvg(sheets[0]), `${name}.svg`, 'image/svg+xml');
  else download(zipSync(Object.fromEntries(sheets.map((s, i) => [`${name}-platte${i + 1}.svg`, strToU8(toSvg(s))]))), `${name}.zip`, 'application/zip');
}
const boxName = () => {
  const [w, d, h] = [state.spec.w, state.spec.d, state.spec.h].map((x) => Math.round(x));
  return fileSafe(layered() ? `${kind()}-${w}x${d}` : `${kind()}-${w}x${d}x${h}`);
};
function updateDownloads() {
  const host = $('#box-downloads');
  host.innerHTML = '';
  if (!result || result.errors.length || !result.sheets.length) return;
  const b = document.createElement('button');
  b.className = 'primary';
  b.textContent = result.sheets.length > 1 ? `Herunterladen (${result.sheets.length} SVG als ZIP)` : 'Herunterladen (SVG)';
  b.title = 'Für LightBurn, LaserGRBL, xTool Creative Space, Inkscape – Einheit mm';
  b.onclick = () => downloadSheets(result!.sheets, boxName());
  host.appendChild(b);
  // Kramuri gets one SVG per sheet (it shows SVGs, not ZIP contents)
  const send = sendButton('schachtel', () => {
    if (!result) return null;
    const name = boxName();
    const files = result.sheets.map((s, i) => ({ name: result!.sheets.length > 1 ? `${name}-platte${i + 1}.svg` : `${name}.svg`, data: toSvg(s), type: 'image/svg+xml' }));
    return { files, cover: viewer.snapshot(), tags: ['shapesmith', 'laser', 'schachtel'] };
  });
  if (send) host.appendChild(send);
}

// ---------- 2D: the sheets ----------
/** pieces on the canvas (screen px) – clicked to design them */
let hits: { id: string; x0: number; y0: number; x1: number; y1: number; area: number }[] = [];
let hover = '';
const hitAt = (x: number, y: number) => hits.filter((h) => x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1).sort((a, b) => a.area - b.area)[0]?.id ?? '';
function draw() {
  const c = $<HTMLCanvasElement>('#box-preview');
  const dpr = Math.min(2, window.devicePixelRatio);
  const W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  c.width = W * dpr;
  c.height = H * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  const sheets = result?.sheets ?? [];
  hits = [];
  if (!sheets.length) return;
  const css = getComputedStyle(document.body);
  const col = (n: string) => css.getPropertyValue(n).trim();
  const gap = 24, pad = 56;
  const totalW = sheets.reduce((a, s) => a + s.w, 0) + gap * (sheets.length - 1);
  const maxH = Math.max(...sheets.map((s) => s.h));
  const k = Math.min((W - 2 * 24) / totalW, (H - pad - 48) / maxH);
  let x0 = (W - totalW * k) / 2;
  const y0 = pad + (H - pad - 48 - maxH * k) / 2;
  sheets.forEach((s, i) => {
    const X = (x: number) => x0 + x * k, Y = (y: number) => y0 + (s.h - y) * k;
    g.fillStyle = col('--panel');
    g.fillRect(X(0), Y(s.h), s.w * k, s.h * k);
    g.strokeStyle = col('--muted');
    g.lineWidth = 1;
    g.strokeRect(X(0) + 0.5, Y(s.h) + 0.5, s.w * k, s.h * k);
    if (sheets.length > 1) {
      g.fillStyle = col('--muted');
      g.font = '12px system-ui, sans-serif';
      g.fillText(`Platte ${i + 1}`, X(0), Y(s.h) - 6);
    }
    for (const p of s.pieces) {
      const path = (polys: (readonly (readonly number[])[])[], close = true) => {
        const pa = new Path2D();
        for (const poly of polys) {
          poly.forEach(([x, y], j) => (j ? pa.lineTo(X(x), Y(y)) : pa.moveTo(X(x), Y(y))));
          if (close) pa.closePath();
        }
        return pa;
      };
      const out = path(p.cut);
      g.fillStyle = col('--dough');
      g.fill(out, 'evenodd');
      if (p.engrave.length) {
        g.fillStyle = col('--detail');
        g.fill(path(p.engrave), 'evenodd');
      }
      g.strokeStyle = p.id && p.id === hover ? col('--accent') : col('--blade');
      g.lineWidth = p.id && p.id === hover ? 2 : 1;
      g.stroke(out);
      g.lineWidth = 1;
      if (p.id) hits.push({ id: p.id, x0: X(p.x), y0: Y(p.y + p.h), x1: X(p.x + p.w), y1: Y(p.y), area: p.w * p.h });
      if (p.lines.length) {
        g.lineWidth = 0.5;
        g.stroke(path(p.lines, false));
      }
      // name of the piece, where it fits
      g.font = '11px system-ui, sans-serif';
      const tw = g.measureText(p.name).width;
      if (tw < p.w * k - 8 && p.h * k > 18 && !p.engrave.length) {
        g.fillStyle = col('--muted');
        g.fillText(p.name, X(p.x + p.w / 2) - tw / 2, Y(p.y + p.h / 2) + 4);
      }
    }
    x0 += s.w * k + gap * 1;
  });
  drawScaleBar(g, k, W, H);
}

// ---------- side panel ----------
const SHAPES: [BoxShape, string][] = [['rect', 'Eckig'], ['round', 'Rund'], ['heart', 'Herz']];
const THICK = [3, 4, 6];
const seg = (cls: string, items: [string, string, string?][], v: string, label = '') =>
  `<span class="seg2 ${cls}" role="group"${label ? ` aria-label="${esc(label)}"` : ''}>${items.map(([k, l, off]) => `<button type="button" data-v="${k}" class="${k === v ? 'on' : ''}" ${off ? `disabled title="${esc(off)}"` : ''}>${esc(l)}</button>`).join('')}</span>`;
const num = (cls: string, label: string, value: number, min: number, max: number, step: number, unit = 'mm', title = '') =>
  `<div class="lt-row"${title ? ` title="${esc(title)}"` : ''}><span class="lbl">${label}</span><span class="num"><input type="number" class="${cls}" min="${min}" max="${max}" step="${step}" value="${Math.round(value * 100) / 100}" aria-label="${label}"><span class="unit">${unit}</span></span></div>`;
/** two numbers in one row: a × b */
const dims = (label: string, a: [string, number, string], b: [string, number, string], min: number, max: number, step: number, unit = 'mm') => {
  const inp = ([cls, v, aria]: [string, number, string]) => `<input type="number" class="${cls}" min="${min}" max="${max}" step="${step}" value="${Math.round(v * 100) / 100}" aria-label="${aria}">`;
  return `<div class="lt-row"><span class="lbl">${label}</span><span class="num dims">${inp(a)}<span class="unit">×</span>${inp(b)}${unit ? `<span class="unit">${unit}</span>` : ''}</span></div>`;
};
const sec = (head: string, body: string[]) => `<div class="ed-sec"><div class="ed-head">${head}</div>${body.join('')}</div>`;

/** what goes into an envelope or card holder (w × h, lying flat) */
const CONTENTS: Record<FlatKind, [string, string, number, number][]> = {
  envelope: [['schein', 'Geldschein', 153, 77], ['karte', 'Geschenkkarte', 85.6, 54], ['a6', 'Karte A6', 148, 105], ['dl', 'Gutschein DL', 210, 99]],
  cardholder: [['karte', 'Geschenkkarte', 85.6, 54], ['visit', 'Visitenkarte', 85, 55]],
};

/** envelope, card holder: the contents and (envelope) the closure */
function layeredSide(): string {
  const sp = state.spec;
  const list = CONTENTS[sp.kind as FlatKind];
  const preset = list.find(([, , w, d]) => w === sp.w && d === sp.d)?.[0] ?? '';
  const h = [
    `<div class="lt-row stack">${seg('bx-content grid2', list.map(([k, l]): [string, string] => [k, l]), preset, 'Inhalt')}</div>`,
    num('bx-w', 'Breite', sp.w, 20, 600, 0.1),
    num('bx-d', 'Höhe', sp.d, 20, 600, 0.1),
  ];
  if (sp.kind === 'envelope') {
    h.push(`<div class="lt-row"><span class="lbl">Verschluss</span>${seg('bx-mag', [['no', 'ohne'], ['yes', 'Magnete']], sp.magnets ? 'yes' : 'no', 'Verschluss')}</div>`);
    if (sp.magnets) h.push('<small class="hint">Magnete 6 × 3 mm</small>');
  }
  return sec('Inhalt', h);
}

/** drawer box, roll-top: outside sizes; how many drawers */
function caseSide(): string {
  const sp = state.spec;
  const h = [num('bx-w', 'Breite', sp.w, 40, 1000, 1), num('bx-d', 'Tiefe', sp.d, 40, 1000, 1), num('bx-h', 'Höhe', sp.h, 40, 1000, 1), '<small class="hint">Außenmaße</small>'];
  if (sp.kind === 'drawers') h.push(num('bx-n', 'Schubladen', sp.drawers, 1, BOX.drawer.max, 1, ''));
  return sec('Maße', h);
}

/** a box: shape and size, then lid */
function boxSide(): string {
  const sp = state.spec;
  const flex = sp.shape !== 'rect';
  const size = [
    `<div class="lt-row"><span class="lbl">Form</span>${seg('bx-shape', SHAPES, sp.shape, 'Form')}</div>`,
    num('bx-w', 'Breite', sp.w, 20, 1000, 1),
    num('bx-d', 'Tiefe', sp.d, 20, 1000, 1),
    num('bx-h', 'Höhe', sp.h, 10, 500, 1),
    `<div class="lt-row"><span class="lbl">Maße</span>${seg('bx-out', [['in', 'innen'], ['out', 'außen']], sp.outside ? 'out' : 'in', 'Maße')}</div>`,
  ];
  if (!flex && sp.lid !== 'slide') size.push(dims('Fächer', ['bx-cx', sp.cells[0], 'Fächer in der Breite'], ['bx-cy', sp.cells[1], 'Fächer in der Tiefe'], 1, 10, 1, ''));
  const rectOnly = flex ? 'Nur bei eckigen Schachteln' : undefined;
  const LIDS: [BoxLid, string, string?][] = [['none', 'ohne'], ['cap', 'Stülpdeckel'], ['hinge', 'Scharnier', rectOnly], ['slide', 'Schiebedeckel', rectOnly]];
  const lid = [`<div class="lt-row stack">${seg('bx-lid grid2', LIDS, sp.lid, 'Deckel')}</div>`];
  if (sp.lid === 'cap') lid.push(num('bx-lidh', 'Rand', sp.lidH, 5, 100, 1, 'mm', 'Wie weit der Deckel über die Schachtel reicht'));
  return sec('Maße', size) + sec('Deckel', lid);
}

/** the sheet material first: it decides the joints of everything else */
function materialSide(): string {
  const sp = state.spec;
  const flex = sp.shape !== 'rect';
  const fitIdx = BOX.fits.reduce((bi, f, i) => (Math.abs(f - sp.fit) < Math.abs(BOX.fits[bi] - sp.fit) ? i : bi), 0);
  const custom = !THICK.includes(sp.t);
  const h = [
    `<div class="lt-row"><span class="lbl">Dicke</span>${seg('bx-t', THICK.map((x): [string, string] => [String(x), `${x} mm`]), custom ? '' : String(sp.t), 'Dicke')}</div>`,
    num('bx-tn', 'gemessen', sp.t, 1, 12, 0.1, 'mm', 'Mit dem Messschieber nachmessen – Sperrholz ist oft 2,8 bis 3,2 mm'),
  ];
  if (sp.kind === 'envelope' || sp.kind === 'roll' || (sp.kind === 'box' && flex)) h.push(`<small class="hint">Biegung: nur Holz bis ${fmt(BOX.flexMaxT)} mm</small>`);
  h.push(`<div class="lt-row"><span class="lbl">Passung</span>${seg('bx-fit', BOX.fits.map((f, i): [string, string, string?] => [String(i), String(i + 1)]), String(fitIdx), 'Passung')}</div>`);
  h.push(`<small class="hint"><button type="button" class="link bx-test">Passungstest …</button></small>`);
  h.push(dims('Platte', ['bx-sw', sheet[0], 'Plattenbreite'], ['bx-sh', sheet[1], 'Plattenhöhe'], 50, 3000, 10));
  return sec('Material', h);
}

function renderSide() {
  const sp = state.spec;
  const h: string[] = [materialSide(), layered() ? layeredSide() : sp.kind === 'box' ? boxSide() : caseSide()];
  // the pieces: each one can be designed in the editor
  h.push('<div class="ed-sec"><div class="ed-head">Gestalten</div>');
  const faces = result?.faces ?? [];
  if (!faces.length) h.push('<small class="hint fixed">Sobald alles berechnet ist, stehen hier die Teile.</small>');
  else {
    h.push('<div class="bx-faces">');
    for (const f of faces) {
      const n = state.faces[f.id]?.objects.length ?? 0;
      h.push(`<a class="bx-face" href="#/schachtel/teil/${f.id}"><span>${esc(f.name)}</span><span class="meta">${n ? `${n} ${n === 1 ? 'Element' : 'Elemente'}` : ''}</span><span class="go">gestalten →</span></a>`);
    }
    h.push('</div>');
  }
  h.push('</div>');
  $('#top-title').textContent = kind();
  const side = $('#box-side');
  side.innerHTML = `<div class="lt-edit">${h.join('')}</div>`;
  wire(side);
}

function change(fn: () => void, rerender = true) {
  fn();
  save();
  if (rerender) renderSide();
  schedule();
}

function wire(side: HTMLElement) {
  const on = <T extends HTMLElement>(sel: string, ev: string, fn: (el: T) => void) => side.querySelectorAll<T>(sel).forEach((el) => el.addEventListener(ev, () => fn(el)));
  const sp = state.spec;
  on<HTMLButtonElement>('.bx-shape button', 'click', (el) => change(() => {
    sp.shape = el.dataset.v as BoxShape;
    if (sp.shape !== 'rect' && (sp.lid === 'hinge' || sp.lid === 'slide')) sp.lid = 'cap';
    if (sp.shape === 'round' && Math.abs(sp.w - sp.d) < 25) sp.d = sp.w;
  }));
  on<HTMLButtonElement>('.bx-out button', 'click', (el) => change(() => {
    const out = el.dataset.v === 'out';
    if (out === sp.outside) return;
    // keep the box the same: convert the numbers
    const k = out ? 1 : -1, [dx, dy, dz] = boxWalls(sp);
    sp.w += k * dx;
    sp.d += k * dy;
    sp.h += k * dz;
    sp.outside = out;
  }));
  /** numbers: live while typing (valid values), clamped when leaving */
  const numIn = (cls: string, set: (v: number) => void) => {
    const input = side.querySelector<HTMLInputElement>(`.${cls}`);
    if (!input) return;
    const min = Number(input.min), max = Number(input.max);
    input.addEventListener('input', () => {
      const n = Number(input.value.replace(',', '.'));
      if (input.value !== '' && Number.isFinite(n) && n >= min && n <= max) change(() => set(n), false);
    });
    input.addEventListener('change', () => {
      const n = Number(input.value.replace(',', '.'));
      change(() => set(Math.min(max, Math.max(min, Number.isFinite(n) ? n : min))));
    });
  };
  numIn('bx-w', (v) => (sp.w = v));
  numIn('bx-d', (v) => (sp.d = v));
  numIn('bx-h', (v) => (sp.h = v));
  numIn('bx-lidh', (v) => (sp.lidH = v));
  numIn('bx-cx', (v) => (sp.cells = [Math.round(v), sp.cells[1]]));
  numIn('bx-n', (v) => (sp.drawers = Math.round(v)));
  numIn('bx-cy', (v) => (sp.cells = [sp.cells[0], Math.round(v)]));
  numIn('bx-tn', (v) => (sp.t = v));
  numIn('bx-sw', (v) => ((sheet = [v, sheet[1]]), saveSheet()));
  numIn('bx-sh', (v) => ((sheet = [sheet[0], v]), saveSheet()));
  on<HTMLButtonElement>('.bx-content button', 'click', (el) => change(() => {
    const c = CONTENTS[sp.kind as FlatKind].find(([k]) => k === el.dataset.v);
    if (c) [sp.w, sp.d] = [c[2], c[3]];
  }));
  on<HTMLButtonElement>('.bx-mag button', 'click', (el) => change(() => (sp.magnets = el.dataset.v === 'yes')));
  on<HTMLButtonElement>('.bx-lid button', 'click', (el) => change(() => (sp.lid = el.dataset.v as BoxLid)));
  on<HTMLButtonElement>('.bx-t button', 'click', (el) => change(() => (sp.t = Number(el.dataset.v))));
  on<HTMLButtonElement>('.bx-fit button', 'click', (el) => change(() => (sp.fit = BOX.fits[Number(el.dataset.v)])));
  on<HTMLButtonElement>('.bx-test', 'click', () => send({ type: 'boxTest', id: 0, t: sp.t, sheet }));
}

// ---------- entry points ----------
let initialised = false;
function setMode(mode: '2d' | '3d') {
  $('#box-stage').dataset.mode = mode;
  $('#box-mode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === mode));
  $('#box-explode').hidden = mode !== '3d';
  if (mode === '2d') draw();
}

function init() {
  // Kramuri set up or removed on the start page: the send button appears or goes
  window.addEventListener(KRAMURI_CHANGED, () => updateDownloads());
  window.addEventListener(COSTS_CHANGED, () => showStatus());
  initialised = true;
  listen(onWorker);
  viewer = new Viewer($('#box-view'));
  $('#box-mode').addEventListener('click', (ev) => {
    const v = (ev.target as HTMLElement).closest('button')?.dataset.v as '2d' | '3d' | undefined;
    if (v) setMode(v);
  });
  $<HTMLInputElement>('#box-explode input').addEventListener('change', (ev) => {
    explode = (ev.target as HTMLInputElement).checked;
    schedule(0);
  });
  const canvas = $<HTMLCanvasElement>('#box-preview');
  new ResizeObserver(() => draw()).observe(canvas);
  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return hitAt(e.clientX - r.left, e.clientY - r.top);
  };
  canvas.addEventListener('pointermove', (e) => {
    const id = at(e);
    canvas.style.cursor = id ? 'pointer' : 'default';
    canvas.title = id ? `${result?.faces.find((f) => f.id === id)?.name ?? ''} gestalten` : '';
    if (id !== hover) {
      hover = id;
      draw();
    }
  });
  canvas.addEventListener('pointerleave', () => {
    hover = '';
    draw();
  });
  canvas.addEventListener('click', (e) => {
    const id = at(e);
    if (id) location.hash = `#/schachtel/teil/${id}`;
  });
  setMode('2d');
  window.addEventListener(IMAGES_CHANGED, () => {
    if ($('#box-app').hidden) return;
    renderSide();
    schedule(0);
  });
  fontsReady = Promise.all([restoreOwnFonts(), imagesReady()]);
  fontsReady
    .then(() => ensureAll())
    .then(() => {
      if (!$('#box-app').hidden) renderSide();
    });
}

/** the box page; with a template from the start page, its sizes (material, fit and sheet stay) */
export function showBox(tpl?: string) {
  if (!initialised) init();
  setImageScope('laser');
  const t = tpl && BOX_TEMPLATES[tpl as Tpl];
  if (tpl && !t) {
    location.hash = '#/';
    return;
  }
  if (t) {
    state = { spec: { ...state.spec, outside: false, kind: 'box', ...t.spec }, faces: t.faces?.() ?? {} };
    save();
    resetProjectId('schachtel');
    history.replaceState(null, '', '#/schachtel');
  }
  $('#top-title').textContent = kind();
  document.title = `${kind()} – shapesmith`;
  renderSide();
  schedule(0);
}

/** what a project file keeps */
export const boxState = (): BoxState => structuredClone(state);
export function loadBoxState(st: Parameters<typeof normalise>[0]) {
  state = normalise(st);
  save();
}
/** a piece to design in the editor (from the last build); null if there is no such piece */
export function boxFaceDesign(id: string): Design | null {
  const f = result?.faces.find((x) => x.id === id);
  if (!f) return null;
  return { ...faceDesign(state.faces[id] ?? { objects: [] }, f.name), laser: { outline: f.outline, inner: f.inner } };
}
/** the editor changed a piece: keep its objects (the box is built again when it is shown) */
export function storeBoxFace(id: string, d: Design) {
  state.faces[id] = { objects: structuredClone(d.objects) };
  save();
}
