// The page of the editor (#lt-app): the editor for key rings, lettering, signs, stencils and
// stand-up signs (tagEditor.ts, a template from the start page), and the special templates
// "Kachel-Anhänger" and "Gelenk-Anhänger" with their few options. One part per run.
import { send, listen } from '../workerClient';
import type { WorkerResponse } from '../worker';
import { defaultLetterParams, FLEX, TILES, type GlyphRaster, type LetterJob, type LetterPart, type LetterResult } from '../core/lettering';
import { to3mf, toStl } from '../core/export';
import { fileSafe } from '../core/project';
import type { MeshReport } from '../core/validate';
import type { TagResult } from '../core/tag';
import { partSheet, toSvg } from '../core/box';
import { openBatch } from './batch';
import { DEFAULT_FONT, ensureAll, ensureFont, fontDef, restoreOwnFonts } from '../ui/fonts';
import { rasterizeText } from '../ui/textRaster';
import { Viewer } from '../ui/viewer';
import { KRAMURI_CHANGED, sendButton } from '../ui/kramuri';
import { imagesReady, imageVersion, rasterFor, setImageScope, IMAGES_CHANGED } from '../ui/images';
import { openImageEditor } from '../ui/imageEditor';
import { workspace, WORKSPACE_CHANGED } from '../ui/workspace';
import { COSTS_CHANGED, printUse } from '../ui/costs';
import { drawScaleBar } from '../ui/scaleBar';
import { openTestPrint } from '../ui/calibration';
import type { Design } from '../core/design';
import { draw as drawEditor, editorDesign, editorJob, editorTemplate, EDITOR_TEMPLATES, focusText, loadDesign, mountEditor, renderSide, setEditorActive, setResult as setEditorResult, startTemplate } from './tagEditor';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number, d = 1) => n.toLocaleString('de-AT', { maximumFractionDigits: d });

// ---------- kinds: the editor, or a special template ----------
type Special = 'tiles' | 'flex';
type Kind = 'editor' | Special;

interface KindDef {
  label: string;
  hint: string;
  art: string; // small drawing for the start page
  part: Omit<LetterPart, 'id'>;
}

const base = { spacing: 0, ringPos: 'left' as const, font: DEFAULT_FONT };
const SPECIALS: Record<Special, KindDef & { route: string }> = {
  tiles: {
    route: 'kachel',
    label: 'Kachel-Anhänger',
    hint: 'Buchstaben auf beweglichen Platten',
    art: `<svg viewBox="0 0 120 64">${[0, 1, 2, 3].map((i) => `<rect class="pl" x="${8 + i * 27}" y="18" width="24" height="24" rx="4"/><text class="tx" x="${20 + i * 27}" y="37" text-anchor="middle" style="font-family:'kt-luckiest';font-size:17px">${'ANNA'[i]}</text>`).join('')}</svg>`,
    part: { ...base, kind: 'tiles', text: 'Anna', font: TILES.fonts[0], sizeMode: 'height', size: 16, thickness: TILES.plate, base: 'contour', ring: true },
  },
  flex: {
    route: 'gelenk',
    label: 'Gelenk-Anhänger',
    hint: 'bewegliche Blockbuchstaben',
    art: `<svg viewBox="0 0 120 64">${[0, 1, 2, 3].map((i) => `<text class="tx" x="${22 + i * 25}" y="${44 + (i % 2) * 3}" text-anchor="middle" transform="rotate(${[-6, 4, -3, 7][i]} ${22 + i * 25} 36)" style="font-family:'kt-luckiest';font-size:30px">${'ANNA'[i]}</text>`).join('')}</svg>`,
    part: { ...base, kind: 'flex', text: 'ANNA', font: FLEX.font, sizeMode: 'height', size: FLEX.refHeight, thickness: FLEX.thickness, base: 'none', ring: true },
  },
};

const isFlex = (p: LetterPart) => p.kind === 'flex';
const isTiles = (p: LetterPart) => p.kind === 'tiles';

// ---------- state: the kind and the part of each special template (the name is shared) ----------
let kind: Kind | null = null;
const parts: Partial<Record<Special, LetterPart>> = {};
let sharedName = 'Anna';

function partOf(k: Special): LetterPart {
  const p = (parts[k] ??= { ...structuredClone(SPECIALS[k].part), id: k });
  p.text = k === 'flex' ? sharedName.toUpperCase() : sharedName;
  return p;
}
const current = (): LetterPart | null => (kind && kind !== 'editor' ? partOf(kind) : null);
/** the special part and its route (project files) */
export const specialPart = () => current();
export const specialRoute = () => (kind && kind !== 'editor' ? SPECIALS[kind].route : '');
/** a special part from a project file: shown when its route opens */
export function setSpecialPart(route: string, part: LetterPart) {
  const k = (Object.keys(SPECIALS) as Special[]).find((x) => SPECIALS[x].route === route);
  if (!k) return;
  parts[k] = { ...part, id: k };
  sharedName = part.text;
  kind = null; // the route chooses it again
}

let result: LetterResult | null = null;
let reports: MeshReport[] = [];
let viewer: Viewer;
let detailsOpen = false;

// ---------- building ----------
const rasterCache = new Map<string, GlyphRaster | null>();
let reqId = 0;
let busy = false;
let dirty = false;
let timer: number | undefined;
/** why nothing is built (no text, font or image missing) */
let skipReason = '';
const sentImages = new Map<string, string>();
let fontsReady: Promise<unknown> = Promise.resolve();
const editing = () => kind === 'editor';

function schedule(delay = 250) {
  clearTimeout(timer);
  timer = window.setTimeout(request, delay);
}

/** the image goes to the worker once per version; parts refer to it by key (null = not found) */
async function sendImage(id: string): Promise<string | null> {
  const raster = await rasterFor(id).catch(() => null);
  if (!raster) return null;
  const version = imageVersion(id);
  if (sentImages.get(id) !== version) {
    send({ type: 'letterImage', key: version, image: { ...raster, data: raster.data.slice() } });
    sentImages.set(id, version);
  }
  return version;
}

async function jobPart(part: LetterPart): Promise<LetterJob['parts'][number] | string> {
  if (!part.text.trim()) return 'kein Text';
  // one raster per letter, plus "H" for the height of the capitals
  const font = await ensureFont(part.font);
  const one = (ch: string): GlyphRaster | null => {
    const key = `${ch}\u0000${font.id}\u0000one`;
    if (!rasterCache.has(key)) rasterCache.set(key, rasterizeText(ch, font, 0));
    const r = rasterCache.get(key);
    return r ? { ...r, data: r.data.slice() } : null;
  };
  const chars = [...(isFlex(part) ? part.text.toUpperCase() : part.text)].filter((ch) => ch.trim()).map(one).filter((r) => r !== null) as GlyphRaster[];
  return { part, raster: null, chars, ref: one('H') ?? undefined };
}

async function request() {
  const part = current();
  if (!part && !editing()) return;
  if (busy) {
    dirty = true;
    return;
  }
  busy = true;
  dirty = false;
  $('#lt-busy').hidden = false;
  try {
    await fontsReady; // own fonts and images from earlier sessions must be registered first
    if (editing()) {
      const job = await editorJob();
      skipReason = job.missing.join('; ');
      const ws = workspace();
      const buffers = job.assets.flatMap((a) => (a.raster ? [a.raster.data.buffer] : []));
      send({ type: 'tag', id: ++reqId, design: job.design, assets: job.assets, params: { ...defaultLetterParams, bedWidth: ws.width, bedDepth: ws.depth } }, buffers);
      return;
    }
    const jp = await jobPart(part!);
    if (rasterCache.size > 64) rasterCache.clear();
    skipReason = typeof jp === 'string' ? jp : '';
    const ws = workspace();
    const parts = typeof jp === 'string' ? [] : [jp];
    const buffers = parts.flatMap((p) => [p.raster, ...(p.chars ?? []), p.ref].flatMap((r) => (r ? [r.data.buffer] : [])));
    send({ type: 'letters', id: ++reqId, job: { parts, params: { ...defaultLetterParams, bedWidth: ws.width, bedDepth: ws.depth } } }, buffers);
  } catch (err) {
    busy = false;
    $('#lt-busy').hidden = true;
    $('#lt-status').innerHTML = `<ul><li class="err">Text konnte nicht gezeichnet werden: ${esc((err as Error).message)}</li></ul>`;
  }
}

function onWorker(msg: WorkerResponse) {
  if (msg.type !== 'letters' && msg.type !== 'lettersError' && msg.type !== 'tag') return;
  // a series (tools/batch.ts) builds with negative ids
  if (msg.id < 0) return;
  busy = false;
  if (dirty) {
    request();
    return;
  }
  if (msg.id !== reqId) return;
  $('#lt-busy').hidden = true;
  if (msg.type === 'lettersError') {
    result = null;
    reports = [];
    $('#lt-status').innerHTML = `<ul><li class="err">Fehler bei der Berechnung: ${esc(msg.message)}</li></ul>`;
  } else {
    result = msg.result;
    reports = msg.reports;
    pendingScale = null;
    if (msg.type === 'tag') setEditorResult(editing() ? msg.result.tag : null);
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    viewer.show(result.parts, dark ? 0x5a5650 : 0xb8b0a4, result.bed, dark, msg.type === 'tag' && !!msg.result.tag.cap);
    showStatus(msg.ms);
  }
  drawPreview();
  updateDownloads();
}

// ---------- the page ----------
function render() {
  if (!kind) return;
  const app = $('#lt-app');
  app.classList.toggle('editing', editing());
  app.classList.toggle('laser', onFace());
  $('#lt-add').hidden = !editing();
  $('#top-title').textContent = onFace() ? `${faceOwner} · ${editorDesign().title}` : editing() ? editorDesign().title ?? 'Teil' : SPECIALS[kind as Special].label;
  document.title = `${$('#top-title').textContent} – shapesmith`;
  renderEditor();
}

/** the cards of the start page: the editor templates and the special templates */
export const START_CARDS = [
  ...Object.entries(EDITOR_TEMPLATES).map(([id, t]) => ({ id, group: t.group, route: `#/neu/${id}`, label: t.label, hint: t.hint, art: t.art })),
  ...(Object.keys(SPECIALS) as Special[]).map((k) => ({ id: k, group: 'anhaenger' as const, route: `#/spezial/${SPECIALS[k].route}`, label: SPECIALS[k].label, hint: SPECIALS[k].hint, art: SPECIALS[k].art })),
];

function choose(k: Kind) {
  kind = k;
  result = null;
  reports = [];
  $('#lt-status').innerHTML = '';
  $('#lt-downloads').innerHTML = '';
  render();
  drawPreview();
  schedule(0);
  if (k === 'editor') focusText();
  else {
    const t = document.querySelector<HTMLInputElement>('#lt-editor .lt-text');
    t?.focus();
    t?.select();
  }
}

function update(patch: Partial<LetterPart>, rerender = false) {
  const p = current();
  if (!p) return;
  Object.assign(p, patch);
  if (rerender) renderEditor();
  schedule();
}

const opt = (pairs: [string, string][], v: string, disabled: string[] = []) =>
  pairs.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''} ${disabled.includes(k) ? 'disabled' : ''}>${l}</option>`).join('');
const numField = (cls: string, label: string, value: number, min: number, max: number, step: number, unit = 'mm', title = '') =>
  `<div class="lt-row"${title ? ` title="${title}"` : ''}><span class="lbl">${label}</span><span class="num"><input type="number" class="${cls}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}"><span class="unit">${unit}</span></span></div>`;
const holeField = (p: LetterPart) =>
  `<span class="num lt-holewrap" title="Lochdurchmesser – 6 mm passt für Schlüsselringe, größer für einen Karabiner" ${p.ring ? '' : 'hidden'}><span class="unit">Ø</span><input type="number" class="lt-hole" min="2" max="15" step="0.5" value="${p.hole ?? defaultLetterParams.holeDiameter}" aria-label="Lochdurchmesser"><span class="unit">mm</span></span>`;
const SIZE: Record<Special, { label: string; min: number; max: number }> = {
  tiles: { label: 'Höhe', min: TILES.minSize, max: TILES.maxSize },
  flex: { label: 'Höhe', min: FLEX.minSize, max: FLEX.maxSize },
};

function renderEditor() {
  setEditorActive(editing());
  if (editing()) {
    renderSide();
    return;
  }
  const k = kind as Special;
  const p = partOf(k);
  const ed = $('#lt-editor');
  const rows: string[] = [];
  rows.push(`<input type="text" class="lt-text${isFlex(p) ? ' lt-upper' : ''}" value="${esc(p.text)}" placeholder="Name" aria-label="Text"/>`);
  if (isTiles(p)) rows.push(`<div class="lt-row"><span class="lbl">Schrift</span><select class="lt-tilefont" aria-label="Schrift">${opt(TILES.fonts.map((id) => [id, fontDef(id).label]), p.font)}</select></div>`);
  const sz = SIZE[k];
  rows.push(numField('lt-size', sz.label, p.size, sz.min, sz.max, 1));
  if (k === 'tiles') rows.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="lt-ring" ${p.ring ? 'checked' : ''}><span>Öse links</span></label>${holeField(p)}</div>`);
  else rows.push(`<div class="lt-row"><label class="field-check"><input type="checkbox" class="lt-ring" ${p.ring ? 'checked' : ''}><span>Öse am ersten Buchstaben</span></label></div>`);
  // what is fixed
  rows.push(`<small class="hint fixed">${k === 'tiles'
    ? `Platten ${fmt(TILES.plate)} mm, in einem Stück ohne Stützen gedruckt.`
    : 'In einem Stück ohne Stützen gedruckt.'}</small>`);
  ed.innerHTML = `<div class="ed-sec"><div class="ed-title">${esc(SPECIALS[k].label)}</div>${rows.join('')}</div>`;
  wire(ed, p);
}

function wire(ed: HTMLElement, p: LetterPart) {
  const on = <T extends HTMLElement>(sel: string, ev: string, fn: (el: T) => void) => {
    const el = ed.querySelector<T>(sel);
    el?.addEventListener(ev, () => fn(el));
  };
  on<HTMLInputElement>('.lt-text', 'input', (input) => {
    if (isFlex(p)) {
      // capitals only: convert while typing, keep the cursor
      const at = input.selectionStart;
      input.value = input.value.toUpperCase();
      if (at !== null) input.setSelectionRange(at, at);
    }
    sharedName = input.value;
    update({ text: input.value });
  });
  on<HTMLSelectElement>('.lt-tilefont', 'change', (el) => update({ font: el.value }));
  // numbers: live while typing (valid values only), clamped when leaving the field
  const num = (sel: string, set: (v: number) => void, get: () => number) => {
    const input = ed.querySelector<HTMLInputElement>(sel);
    if (!input) return;
    const min = Number(input.min), max = Number(input.max);
    input.addEventListener('input', () => {
      const n = Number(input.value);
      if (input.value !== '' && Number.isFinite(n) && n >= min && n <= max) set(n);
    });
    input.addEventListener('change', () => {
      const n = Number(input.value);
      const v = Number.isFinite(n) && input.value !== '' ? Math.min(max, Math.max(min, n)) : get();
      input.value = String(v);
      set(v);
    });
  };
  num('.lt-size', (v) => update({ size: v }), () => p.size);
  num('.lt-hole', (v) => update({ hole: v }), () => p.hole ?? defaultLetterParams.holeDiameter);
  on<HTMLInputElement>('.lt-ring', 'change', (el) => {
    update({ ring: el.checked });
    const hw = ed.querySelector<HTMLElement>('.lt-holewrap');
    if (hw) hw.hidden = !p.ring;
  });
}

// ---------- status, preview, downloads ----------
let lastMs = 0;
function showStatus(ms: number) {
  lastMs = ms;
  if (!result) return;
  if (onFace()) {
    // a piece of a laser box: nothing is built here, only what goes onto the piece
    const n = editorDesign().objects.length;
    const sum = n
      ? `<div class="sum ok">Bereit <span class="meta">· ${n} ${n === 1 ? 'Element' : 'Elemente'} auf dem Teil</span></div>`
      : '<div class="sum ok">Noch leer</div>';
    const warn = [...(skipReason ? [skipReason] : []), ...result.warnings].map((w) => `<li class="warn">${esc(w)}</li>`);
    $('#lt-status').innerHTML = sum + (warn.length ? `<ul>${warn.join('')}</ul>` : '') + `<ul><li class="meta">berechnet in ${ms} ms</li></ul>`;
    return;
  }
  const part = result.parts[0];
  const ok = !!part && reports.length >= result.parts.length && reports.every((x) => x.ok) && !part.loose && result.fits && !skipReason;
  // nothing built: the first reason is the headline, not repeated below
  const why = !part ? (skipReason === 'kein Text' ? 'Text eingeben' : skipReason || result.warnings[0] || 'Nichts zu erzeugen') : '';
  const sum = part
    ? `<div class="sum ${ok ? 'ok' : 'err'}">${ok ? 'Druckbereit' : 'Nicht druckbereit'} <span class="meta">· ${fmt(part.sizeMm[0])} × ${fmt(part.sizeMm[1])} mm · ${printUse(result.parts.reduce((a, x) => a + x.volume, 0))}</span></div>`
    : `<div class="sum err">${esc(why)}</div>`;
  const warn = [...(editing() && skipReason ? [skipReason] : []), ...result.warnings].filter((w) => w !== why).map((w) => `<li class="warn">${esc(w)}</li>`);
  const more: string[] = [];
  const multi = result.parts.length > 1;
  for (const [i, x] of result.parts.entries()) {
    const ri = reports[i];
    const who = multi ? `${x.name}: ` : '';
    more.push(`<li class="${ri?.ok ? 'ok' : 'err'}">${ri?.ok ? `${who || 'geprüft: '}wasserdicht, ${x.shells} Körper, ${fmt(x.volume / 1000)} cm³` : `${who}Prüfung: ${ri?.errors.join(', ')}`}</li>`);
  }
  if (multi) more.push(`<li class="meta">3MF: ein Objekt aus ${result.parts.length} Teilen – im Slicer jedem Teil seine Farbe zuweisen</li>`);
  more.push(`<li class="meta">berechnet in ${ms} ms</li>`);
  $('#lt-status').innerHTML = sum + (warn.length ? `<ul>${warn.join('')}</ul>` : '') + `<details ${detailsOpen ? 'open' : ''}><summary>Details</summary><ul>${more.join('')}</ul></details>`;
  $('#lt-status details')?.addEventListener('toggle', (e) => (detailsOpen = (e.target as HTMLDetailsElement).open));
}

let view = { k: 1, ox: 0, oy: 0 };
/** resize handles (screen px); the opposite corner stays in place */
let handles: { x: number; y: number; ax: number; ay: number; cursor: string }[] = [];
/** dragging a handle: scale shown until the new result is there */
let resize: { ax: number; ay: number; d0: number; size0: number; f: number; hx: number; hy: number } | null = null;
let pendingScale: { f: number; ax: number; ay: number } | null = null;

function drawPreview() {
  const c = $<HTMLCanvasElement>('#lt-preview');
  const dpr = Math.min(2, window.devicePixelRatio);
  const W = c.clientWidth, H = c.clientHeight;
  c.width = W * dpr;
  c.height = H * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  updateLegend();
  handles = [];
  if (editing()) {
    drawEditor();
    return;
  }
  const p = result?.parts[0];
  if (!p) return;
  const [w, h] = p.sizeMm;

  const k = Math.min((W - 60) / w, (H - 130) / h);
  view = { k, ox: W / 2 - (w / 2) * k, oy: H / 2 + (h / 2) * k };
  const X = (x: number) => view.ox + x * k;
  const Y = (y: number) => view.oy - y * k;
  const css = getComputedStyle(document.body);
  const sc = resize ?? pendingScale;
  g.save();
  if (sc) {
    g.translate(sc.ax, sc.ay);
    g.scale(sc.f, sc.f);
    g.translate(-sc.ax, -sc.ay);
  }
  const path = (polys: number[][][]) => {
    const pa = new Path2D();
    for (const poly of polys) {
      poly.forEach(([x, y], j) => (j ? pa.lineTo(X(x), Y(y)) : pa.moveTo(X(x), Y(y))));
      pa.closePath();
    }
    return pa;
  };
  const basePath = path(p.overlay.base as number[][][]);
  g.fillStyle = css.getPropertyValue('--dough');
  g.fill(basePath, 'evenodd');
  g.strokeStyle = css.getPropertyValue('--muted');
  g.lineWidth = 1;
  g.stroke(basePath);
  g.fillStyle = css.getPropertyValue('--detail');
  g.fill(path(p.overlay.text as number[][][]), 'evenodd');
  const prob = path(p.overlay.problem as number[][][]);
  g.fillStyle = css.getPropertyValue('--thin');
  g.fill(prob, 'evenodd');
  g.strokeStyle = css.getPropertyValue('--thin-edge');
  g.stroke(prob);
  g.restore();
  // frame with corner handles to resize proportionally
  const f = sc?.f ?? 1;
  const T = (x: number, y: number): [number, number] => (sc ? [sc.ax + (x - sc.ax) * f, sc.ay + (y - sc.ay) * f] : [x, y]);
  const [x0, y0] = T(X(0) - 6, Y(h) - 6);
  const [x1, y1] = T(X(w) + 6, Y(0) + 6);
  const accent = css.getPropertyValue('--accent');
  g.strokeStyle = accent;
  g.setLineDash([5, 4]);
  g.lineWidth = 1.5;
  g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.setLineDash([]);
  const corners: [number, number, number, number, string][] = [
    [x0, y0, x1, y1, 'nwse-resize'], [x1, y0, x0, y1, 'nesw-resize'],
    [x1, y1, x0, y0, 'nwse-resize'], [x0, y1, x1, y0, 'nesw-resize'],
  ];
  g.fillStyle = css.getPropertyValue('--panel');
  for (const [hx, hy, ax, ay, cursor] of corners) {
    g.fillRect(hx - 5, hy - 5, 10, 10);
    g.strokeRect(hx - 5, hy - 5, 10, 10);
    handles.push({ x: hx, y: hy, ax, ay, cursor });
  }
  if (resize) {
    const part = current()!;
    const label = `${Math.round(resize.size0 * resize.f)} mm ${part.sizeMode === 'width' ? 'breit' : 'hoch'}`;
    g.font = '600 13px system-ui, sans-serif';
    const tw = g.measureText(label).width;
    const lx = Math.min(W - tw - 16, Math.max(8, resize.hx + 12)), ly = Math.max(20, resize.hy - 12);
    g.fillStyle = accent;
    g.fillRect(lx - 6, ly - 15, tw + 12, 21);
    g.fillStyle = css.getPropertyValue('--accent-ink');
    g.fillText(label, lx, ly);
  }
  drawScaleBar(g, k, W, H);
}

/** legend: only what occurs in the current result, named for the kind */
function updateLegend() {
  const p = result?.parts[0];
  const show: Record<string, boolean> = { base: !!p?.overlay.base.length, text: !!p, problem: !!p?.overlay.problem.length };
  document.querySelectorAll<HTMLElement>('#lt-legend .lg').forEach((el) => (el.hidden = !show[el.dataset.k!]));
  const label =
    kind === 'flex' ? 'Gelenke und Öse (unter der Oberseite)'
    : kind === 'tiles' ? 'Platten, Gelenke, Öse'
    : editorDesign().cap ? 'Deckel (Kreis für Text und Logo)'
    : editorDesign().stand ? 'Fuß'
    : 'Platte, Öse (flach)';
  const el = document.querySelector('#lt-legend [data-k="base"]');
  if (el) el.lastChild!.textContent = label;
  const tx = document.querySelector('#lt-legend [data-k="text"]');
  if (tx) tx.lastChild!.textContent = kind === 'editor' && editorDesign().cap ? 'Text / Logo (eigene Farbe)' : 'Schrift / Linien';
}

function download(bytes: Uint8Array | string, filename: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fileName = (t: string) => fileSafe(t).slice(0, 30);

function updateDownloads() {
  const host = $('#lt-downloads');
  host.innerHTML = '';
  if (onFace()) {
    const back = document.createElement('button');
    back.className = 'primary';
    back.textContent = 'Fertig – zurück zum Zuschnitt';
    back.onclick = () => (location.hash = '#/schachtel');
    host.appendChild(back);
    return;
  }
  const p = result?.parts[0];
  if (!p) return;
  const title = (editing() ? editorDesign().title ?? 'teil' : SPECIALS[kind as Special].label).toLowerCase();
  const parts = result!.parts;
  // several parts (bottle cap: lid and logo): one object of parts – the slicer gives each its filament
  const multi = parts.length > 1;
  const name = multi ? fileName(title) : `${fileName(title)}-${fileName(p.name)}`;
  const main = document.createElement('button');
  main.className = 'primary';
  main.textContent = 'Herunterladen (3MF)';
  main.title = multi
    ? `Ein Objekt aus ${parts.length} Teilen (${parts.map((x) => x.name).join(', ')}) – im Slicer jedem Teil eine Farbe zuweisen`
    : 'Öffnet in PrusaSlicer, Bambu Studio, OrcaSlicer und Cura';
  const build3mf = () => (multi ? to3mf(parts.map((x) => ({ name: x.name, mesh: x.mesh })), editorDesign().title ?? 'Teil') : to3mf([{ name: p.name, mesh: p.mesh }]));
  main.onclick = () => download(build3mf(), `${name}.3mf`, 'model/3mf');
  host.appendChild(main);
  const editor = editing();
  const kindTag = editor ? (editorDesign().title ?? '').toLowerCase() : 'anhänger';
  const send = sendButton(editor ? 'editor' : 'spezial', () => ({
    files: [{ name: `${name}.3mf`, data: build3mf() as BlobPart, type: 'model/3mf' }],
    cover: viewer.snapshot(),
    tags: ['shapesmith', '3d-druck', ...(kindTag && kindTag !== 'teil' ? [kindTag] : [])],
  }));
  if (send) host.appendChild(send);
  const stl = document.createElement('div');
  stl.className = 'stl';
  stl.append('als ');
  for (const [i, x] of parts.entries()) {
    if (i) stl.append(' · ');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'link';
    b.textContent = multi ? `STL ${x.name}` : 'STL';
    b.onclick = () => download(toStl([x.mesh], x.name), multi ? `${name}-${fileName(x.name.toLowerCase())}.stl` : `${name}.stl`, 'model/stl');
    stl.appendChild(b);
  }
  // the same part lasered from sheet material: outline cut, everything on it engraved
  const flat = (result as TagResult).tag?.flat;
  if (flat?.cut.length) {
    stl.append(' · ');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'link';
    b.textContent = 'SVG (Laser)';
    b.title = 'Zum Lasern: Umriss und Löcher geschnitten (rot), alles darauf graviert (schwarz) – Einheit mm';
    b.onclick = () => download(toSvg(partSheet(flat.cut, flat.engrave, name)), `${name}.svg`, 'image/svg+xml');
    stl.appendChild(b);
  }
  // a series: the same part once per name
  if (editor && editorDesign().objects.some((o) => o.type === 'text')) {
    stl.append(' · ');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'link';
    b.textContent = 'Serie …';
    b.title = 'Dasselbe Teil für eine Liste von Namen – alle in einer Datei';
    b.onclick = () => openBatch(editorDesign(), title, sendImage);
    stl.appendChild(b);
  }
  host.appendChild(stl);
}

function setMode(mode: '2d' | '3d') {
  $('#lt-stage').dataset.mode = mode;
  $('#lt-mode')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.v === mode));
  if (mode === '2d') drawPreview();
}

// ---------- entry points ----------
let initialised = false;

function init() {
  // Kramuri set up or removed on the start page: the send button appears or goes
  window.addEventListener(KRAMURI_CHANGED, () => updateDownloads());
  initialised = true;
  listen(onWorker);
  viewer = new Viewer($('#lt-view'));
  mountEditor($<HTMLCanvasElement>('#lt-preview'), $('#lt-editor'), $('#lt-etools'), $('#lt-add'), {
    changed: (delay) => {
      if (onFace()) faceSink?.(editorDesign());
      schedule(delay ?? 250);
    },
    imageKey: sendImage,
    openImageEditor: (id) => openImageEditor($('#lt-app .main'), id),
  });
  $('#lt-test').addEventListener('click', () => openTestPrint('lines'));
  $('#lt-mode').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as '2d' | '3d' | undefined;
    if (v) setMode(v);
  });
  // drag a corner handle: resize proportionally (the opposite corner stays)
  const canvas = $<HTMLCanvasElement>('#lt-preview');
  canvas.style.touchAction = 'none';
  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const handleAt = (x: number, y: number) => handles.find((h) => Math.abs(x - h.x) <= 9 && Math.abs(y - h.y) <= 9);
  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = at(e);
    if (editing()) return;
    const h = handleAt(x, y);
    const part = current();
    if (!h || !part) return;
    // a field still being edited (e.g. the size) commits now, not later over the dragged size
    (document.activeElement as HTMLElement | null)?.blur();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pendingScale = null;
    resize = { ax: h.ax, ay: h.ay, d0: Math.hypot(h.x - h.ax, h.y - h.ay), size0: part.size, f: 1, hx: h.x, hy: h.y };
  });
  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = at(e);
    if (editing()) return;
    if (!resize) {
      canvas.style.cursor = handleAt(x, y)?.cursor ?? 'default';
      return;
    }
    const lim = SIZE[kind as Special];
    const f = Math.hypot(x - resize.ax, y - resize.ay) / Math.max(1, resize.d0);
    const size = Math.min(lim.max, Math.max(lim.min, Math.round(resize.size0 * f)));
    resize.f = size / resize.size0;
    resize.hx = x;
    resize.hy = y;
    drawPreview();
  });
  const endResize = () => {
    if (!resize) return;
    const r = resize;
    resize = null;
    const part = current();
    const size = Math.round(r.size0 * r.f);
    if (!part || size === part.size) {
      drawPreview();
      return;
    }
    pendingScale = { f: r.f, ax: r.ax, ay: r.ay };
    update({ size });
    const input = document.querySelector<HTMLInputElement>('#lt-editor .lt-size');
    if (input) input.value = String(size);
    drawPreview();
  };
  canvas.addEventListener('pointerup', endResize);
  canvas.addEventListener('pointercancel', endResize);
  new ResizeObserver(() => drawPreview()).observe(canvas);
  setMode('2d');
  window.addEventListener(COSTS_CHANGED, () => result && showStatus(lastMs));
  window.addEventListener(WORKSPACE_CHANGED, () => {
    if (!$('#lt-app').hidden && kind) schedule(0);
  });
  fontsReady = Promise.all([restoreOwnFonts(), imagesReady()]);
  // an image was edited, added or removed: the part that uses it, open pickers
  window.addEventListener(IMAGES_CHANGED, (ev) => {
    const id = (ev as CustomEvent<{ id: string }>).detail.id;
    if (!editing() || $('#lt-app').hidden) return;
    const uses = editorDesign().objects.some((o) => (o.type === 'image' || o.type === 'shape') && o.image === id);
    if (uses) {
      renderEditor();
      schedule(0);
    }
  });
  // fonts for the drawings and the font list
  fontsReady.then(() => ensureAll()).then(() => render());
}

// ---------- a piece of a laser box in the editor ----------
let faceSink: ((d: Design) => void) | null = null;
/** what it belongs to (top bar, "back to …") */
let faceOwner = 'Schachtel';
/** the design that was open in the editor before: it comes back afterwards */
let beforeFace: { design: Design; template: string } | null = null;
const onFace = () => editing() && !!editorDesign().laser;

/** design a piece (its outline in `d.laser`); every change goes to `sink` */
export function showFaceEditor(d: Design, owner: string, sink: (d: Design) => void) {
  if (!initialised) init();
  if (!editorDesign().laser) beforeFace = { design: editorDesign(), template: editorTemplate() };
  setImageScope('laser');
  loadDesign(d, editorTemplate());
  faceSink = sink;
  faceOwner = owner;
  setMode('2d');
  choose('editor');
}
/** leaving a piece: the editor's own design again (unless something else was loaded meanwhile) */
function leaveFace() {
  faceSink = null;
  if (editorDesign().laser && beforeFace) loadDesign(beforeFace.design, beforeFace.template);
  beforeFace = null;
}

/** the editor with a template from the start page (a new design unless that template is open) */
export function showEditor(template: string, fresh = false) {
  if (!initialised) init();
  leaveFace();
  if (!EDITOR_TEMPLATES[template]) {
    location.hash = '#/';
    return;
  }
  setImageScope('tag');
  if (fresh || kind !== 'editor' || editorTemplate() !== template) startTemplate(template);
  choose('editor');
}
/** the editor with a design that is already loaded (a project file) */
export function showLoadedEditor() {
  if (!initialised) init();
  leaveFace();
  setImageScope('tag');
  choose('editor');
}
/** a special template (route name: kachel, gelenk) */
export function showSpecial(route: string) {
  if (!initialised) init();
  leaveFace();
  const k = (Object.keys(SPECIALS) as Special[]).find((x) => SPECIALS[x].route === route);
  if (!k) {
    location.hash = '#/';
    return;
  }
  setImageScope('tag');
  choose(k);
}
