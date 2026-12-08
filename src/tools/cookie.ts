// Tool: cookie cutter and stamp from an image.
import { send, listen } from '../workerClient';
import type { WorkerResponse } from '../worker';
import type { BuildResult, Resolved } from '../core/geometry';
import { defaultParams, type ObjectType, type Params } from '../core/params';
import { to3mf, toStl } from '../core/export';
import type { MeshReport } from '../core/validate';
import { schema, USER_KEYS } from '../ui/schema';
import { workspace, WORKSPACE_CHANGED } from '../ui/workspace';
import { COSTS_CHANGED, printUse } from '../ui/costs';
import { renderGroups } from '../ui/controls';
import { textMotif } from '../ui/samples';
import { addImage, addImageFile, imageEntry, imagesReady, isEdited, rasterFor, showThumb, IMAGES_CHANGED } from '../ui/images';
import { renderImagePicker } from '../ui/imagePicker';
import { imageEditorOpen, openImageEditor } from '../ui/imageEditor';
import { Viewer } from '../ui/viewer';
import { KRAMURI_CHANGED, sendButton } from '../ui/kramuri';
import { resetProjectId } from '../ui/projectId';
import { openTestPrint } from '../ui/calibration';
import { drawScaleBar } from '../ui/scaleBar';
import { BarEditor } from '../ui/barEditor';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const STORE_KEY = 'shapesmith.params.v5'; // only the user's choices (USER_KEYS) are stored

let params: Params = loadParams();
let hasImage = false;
let motifName = 'motiv';
/** id of the open motif in the image library */
let currentId: string | null = null;
let result: BuildResult | null = null;
let viewer: Viewer;
let barEditor: BarEditor;

/** the user's choices on top of the defaults */
function loadParams(): Params {
  const p: Params = { ...defaultParams };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    for (const k of USER_KEYS) if (k in stored) (p as unknown as Record<string, unknown>)[k] = stored[k];
  } catch {
    /* storage unavailable */
  }
  return p;
}
function saveParams() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(USER_KEYS.map((k) => [k, params[k]]))));
  } catch {
    /* ignore */
  }
}

// ---------- worker ----------
let busy = false;
let dirty = false;
let reqId = 0;
let builtFor = ''; // work area of the last build

function request() {
  if (!hasImage) return;
  if (busy) {
    dirty = true; // build again with the newest settings once the current run is done
    return;
  }
  busy = true;
  dirty = false;
  $('#busy').hidden = false;
  const ws = workspace();
  builtFor = `${ws.width}x${ws.depth}`;
  send({ type: 'build', id: ++reqId, params: { ...params, bedWidth: ws.width, bedDepth: ws.depth } });
}

function onWorker(msg: WorkerResponse) {
  if (msg.type !== 'result' && msg.type !== 'error') return;
  busy = false;
  if (dirty) {
    request();
    return; // a newer result is on its way
  }
  $('#busy').hidden = true;
  if (msg.type === 'error') {
    result = null;
    showStatus([], [msg.user ? msg.message : `Fehler bei der Berechnung: ${msg.message}`], []);
  } else {
    result = msg.result;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    viewer.show(result.parts, dark ? 0x5a5650 : 0xb8b0a4, result.layout.bed, dark);
    showStatus(
      result.parts.map((p, i) => ({ name: p.name, report: msg.reports[i] })),
      result.warnings,
      [describeAuto(result.resolved), ...result.info],
      msg.ms,
    );
  }
  drawPreview();
  updateDownloads();
  $('#edit-bars').hidden = !result?.barsEditable;
  $('#dough-hint').textContent = depthHint();
  sizeHint();
  if (barEditor.isOpen) {
    if (result?.barsEditable) barEditor.sync();
    else barEditor.close();
  }
}

let timer: number | undefined;
function schedule(delay = 200) {
  clearTimeout(timer);
  timer = window.setTimeout(request, delay);
}

// ---------- settings ----------
function renderControls() {
  // settings are stored: show how many fine-tuning values differ from the defaults
  const changedTotal = renderGroups($('#controls'), schema, params, defaultParams, set);
  // basics
  $('#type')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.v === params.objectType));
  $<HTMLInputElement>('#size').value = String(params.size);
  $<HTMLInputElement>('#dough').value = String(params.doughThickness);
  const badge = $('#changed-count');
  badge.hidden = changedTotal === 0;
  badge.textContent = `${changedTotal} geändert`;
  // a stamp on its own only needs its relief depth; with a cutter the dough thickness decides
  const stampOnly = params.objectType === 'stamp';
  $('#dough-field').hidden = stampOnly;
  $('#relief-field').hidden = !stampOnly;
  $<HTMLInputElement>('#relief').value = String(params.stampRelief);
  $('#relief-hint').textContent = reliefHint();
}

/** dough the stamp suits: at least 1.5 mm left under the deepest point of the relief */
function reliefHint(): string {
  const t = Math.ceil((params.stampRelief + 1.5) * 2) / 2;
  return `Passt für Teig ab ${t.toLocaleString('de-AT')} mm.`;
}

/** The start screen (choose a file, an example or a text) – also used to change the motif. */
function showStart(open: boolean) {
  if (!open && !hasImage) return;
  // without a motif the settings have nothing to act on: start screen only
  $('#app').classList.toggle('empty', !hasImage);
  $('#start').hidden = !open;
  $('#start-close').hidden = !hasImage;
}

function set<K extends keyof Params>(key: K, value: Params[K], rerenderControls: boolean) {
  params = { ...params, [key]: value };
  saveParams();
  if (rerenderControls) renderControls();
  schedule();
}

// ---------- image input ----------
/** opens an image of the library (with its edit) */
async function useImage(id: string, rebuild = false) {
  // the open image chosen again on the start screen: just go back to it
  if (id === currentId && !rebuild) {
    showStart(false);
    return;
  }
  const entry = imageEntry(id);
  let raster;
  try {
    raster = await rasterFor(id);
  } catch {
    raster = null;
  }
  if (!entry || !raster) {
    startError('Das Bild konnte nicht gelesen werden.');
    return;
  }
  // the worker gets a copy; the library keeps its raster
  const data = raster.data.slice();
  send({ type: 'image', image: { width: raster.width, height: raster.height, data } }, [data.buffer]);
  const sameImage = id === currentId;
  // another image is another part (Kramuri: another design)
  if (!sameImage) resetProjectId('ausstecher');
  $('#start-error').hidden = true;
  hasImage = true;
  currentId = id;
  motifName = entry.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'motiv';
  // bars drawn by hand belong to the old image (or the old crop / rotation)
  if (!params.autoBars) {
    params = { ...params, autoBars: true, bars: [] };
    saveParams();
    renderControls();
  }
  barEditor?.close();
  updateSource();
  $('#source').hidden = false;
  $('#bar').hidden = false;
  if (!sameImage) showStart(false);
  renderStartImages();
  schedule(0);
}

function updateSource() {
  const known = !!imageEntry(currentId ?? undefined);
  // removed from the library: the open motif (and its preview) stays
  if (known) showThumb($<HTMLImageElement>('#thumb'), currentId!);
  $('#edit-image').hidden = !known;
  $('#source-note').hidden = !known || !isEdited(currentId!);
}

async function loadFile(file: File) {
  try {
    const e = await addImageFile(file);
    await useImage(e.id);
  } catch {
    startError('Die Datei konnte nicht als Bild gelesen werden.');
  }
}

/** a problem with the chosen image: shown on the start screen (opened if needed) */
function startError(text: string) {
  $('#start-error').textContent = text;
  $('#start-error').hidden = false;
  showStart(true);
}

function renderStartImages() {
  renderImagePicker($('#start-images'), { layout: 'grid', selected: currentId ?? undefined, onPick: (e) => void useImage(e.id) });
}

// ---------- status ----------
/** Recommended minimum size under the size field, with a button to apply it. */
function sizeHint() {
  const el = $('#size-hint');
  el.className = 'hint';
  el.innerHTML = '';
  if (!result) return;
  const r = result.recommended;
  if (r.by === 'none') {
    el.textContent = 'Jede übliche Größe geht.';
    return;
  }
  const reason = r.by === 'outline' ? 'schmale Stellen im Umriss' : 'feine Details';
  if (r.tooFine) {
    el.className = 'hint warn';
    el.textContent = `Sehr feines Motiv – auch bei ${r.size} mm gehen ${reason === 'feine Details' ? 'Details' : 'schmale Stellen'} verloren.`;
    return;
  }
  if (params.size >= r.size) {
    el.textContent = `Empfohlen ab ${r.size} mm (${reason}).`;
    return;
  }
  el.className = 'hint warn';
  el.innerHTML = `Empfohlen ab ${r.size} mm (${reason}). `;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link inline';
  b.textContent = `Auf ${r.size} mm setzen`;
  b.onclick = () => set('size', r.size, true);
  el.appendChild(b);
}

function depthHint(): string {
  if (!result) return '';
  const r = result.resolved;
  const fmt = (n: number) => n.toLocaleString('de-AT', { maximumFractionDigits: 1 });
  const parts: string[] = [];
  if (result.barsEditable) parts.push(`Prägung drückt ${fmt(r.impression)} mm tief`);
  if (params.objectType !== 'cutter') parts.push(`Stempel prägt ${fmt(r.stampRelief)} mm tief`);
  if (params.objectType !== 'stamp' && result.cutterHeight > defaultParams.bladeHeight) parts.push(`Ausstecher ${fmt(result.cutterHeight)} mm hoch`);
  return parts.join(' · ');
}

function describeAuto(r: Resolved): string {
  const fmt = (n: number, d = 2) => n.toLocaleString('de-AT', { maximumFractionDigits: d });
  const kind = {
    lines: 'Strichzeichnung – Linien werden als Prägung übernommen',
    edges: 'Flächiges Motiv – Kanten werden als Prägung nachgezeichnet',
    none: 'Silhouette – nur der Umriss wird ausgestochen',
  }[r.interior];
  const parts = [kind];
  if (params.outlineShape === 'auto' && r.outlineShape === 'hull')
    parts.push('mehrteiliges Motiv – gemeinsamer Umriss');
  if (r.inverted && params.autoInvert) parts.push('helles Motiv auf dunklem Grund erkannt');
  if (params.autoCloseGaps && r.closeGaps > 0) parts.push(`Lücken bis ${fmt(r.closeGaps * 2, 1)} mm geschlossen`);
  if (r.thickened) parts.push(`dünne Linien auf ${fmt(params.minWall)} mm verstärkt`);
  return `Erkannt: ${parts.join(' · ')}`;
}

let detailsOpen = false;
/** the size recommendation is shown at the size field, not again in the status */
const isSizeWarning = (w: string) => /empfohlen|sehr fein/.test(w);

let lastStatus: Parameters<typeof showStatus> | null = null;
function showStatus(reports: { name: string; report: MeshReport }[], warnings: string[], info: string[], ms?: number) {
  lastStatus = [reports, warnings, info, ms];
  const fmt = (n: number, d = 1) => n.toLocaleString('de-AT', { maximumFractionDigits: d, minimumFractionDigits: d });
  const label = (name: string) => (name === 'ausstecher' ? 'Ausstecher' : 'Stempel');
  const failed = reports.filter((r) => !r.report.ok);
  const use = reports.length && !failed.length ? ` · ${printUse(reports.reduce((a, r) => a + r.report.volume, 0))}` : '';
  const size = result ? `${fmt(result.sizeMm[0])} × ${fmt(result.sizeMm[1])} mm${use}` : '';
  let sum = '';
  // a part larger than the work area can't be printed; a set that only fits part by part can
  const tooBig = !!result && !result.layout.eachFits;
  if (reports.length && !failed.length && !tooBig) sum = `<div class="sum ok">Druckbereit <span class="meta">· ${size}</span></div>`;
  else if (failed.length || tooBig) sum = `<div class="sum err">Nicht druckbereit <span class="meta">· ${size}</span></div>`;
  const errs = failed.map(({ name, report: r }) => `<li class="err"><b>${label(name)}</b>: ${r.errors.join(', ')}</li>`);
  const warn = warnings.filter((w) => !isSizeWarning(w)).map((w) => `<li class="warn">${w}</li>`);
  const more = [
    ...reports
      .filter((r) => r.report.ok)
      .map(({ name, report: r }) => `<li class="ok"><b>${label(name)}</b> geprüft: wasserdicht, mannigfaltig, ${r.shells} Körper, ${fmt(r.volume / 1000)} cm³</li>`),
    ...info.map((w) => `<li class="info">${w}</li>`),
    ...(ms !== undefined ? [`<li class="meta">berechnet in ${ms} ms</li>`] : []),
  ];
  const list = [...errs, ...warn];
  $('#status').innerHTML =
    sum +
    (list.length ? `<ul>${list.join('')}</ul>` : '') +
    (more.length ? `<details ${detailsOpen ? 'open' : ''}><summary>Details</summary><ul>${more.join('')}</ul></details>` : '');
  $('#status details')?.addEventListener('toggle', (e) => (detailsOpen = (e.target as HTMLDetailsElement).open));
}

// ---------- 2D preview ----------
function drawPreview() {
  const c = $<HTMLCanvasElement>('#preview');
  const dpr = Math.min(2, window.devicePixelRatio);
  const W = c.clientWidth,
    H = c.clientHeight;
  c.width = W * dpr;
  c.height = H * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  updateLegend();
  if (!result) return;
  const all = result.overlay.outline.flat();
  if (!all.length) return;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const [x, y] of all) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  // room for the toolbar above and the legend below
  const k = Math.min((W - 60) / (maxX - minX), (H - 130) / (maxY - minY));
  const ox = W / 2 - ((minX + maxX) / 2) * k,
    oy = H / 2 + ((minY + maxY) / 2) * k;
  const path = (polys: number[][][]) => {
    const p = new Path2D();
    for (const poly of polys) {
      poly.forEach(([x, y], i) => (i ? p.lineTo(ox + x * k, oy - y * k) : p.moveTo(ox + x * k, oy - y * k)));
      p.closePath();
    }
    return p;
  };
  const css = getComputedStyle(document.body);
  const outline = path(result.overlay.outline as number[][][]);
  g.fillStyle = css.getPropertyValue('--dough');
  g.fill(outline, 'evenodd');
  g.strokeStyle = css.getPropertyValue('--blade');
  g.lineWidth = 2;
  g.stroke(outline);
  g.fillStyle = css.getPropertyValue('--detail');
  g.fill(path(result.overlay.details as number[][][]), 'evenodd');
  // bars are stored mirrored like the solid; show them in image orientation
  const bars = (result.overlay.bars as number[][][]).map((poly) => poly.map(([x, y]) => [params.mirror ? -x : x, y]));
  g.fillStyle = css.getPropertyValue('--bar');
  g.fill(path(bars), 'evenodd');
  // detail adjustments for baking: added filling (violet, hatched), removed details (red dashed)
  g.fillStyle = hatch(g, css.getPropertyValue('--merged'));
  g.fill(path(result.overlay.merged as number[][][]), 'evenodd');
  g.strokeStyle = css.getPropertyValue('--thin');
  g.lineWidth = 1.2;
  g.setLineDash([3, 2]);
  g.stroke(path(result.overlay.dropped as number[][][]));
  g.setLineDash([]);
  // problems: red with a dark edge, so they stand out even on small spots
  const problems = path([...(result.overlay.thin as number[][][]), ...(result.overlay.loose as number[][][])]);
  g.fillStyle = css.getPropertyValue('--thin');
  g.fill(problems, 'evenodd');
  g.strokeStyle = css.getPropertyValue('--thin-edge');
  g.lineWidth = 1;
  g.stroke(problems);
  drawScaleBar(g, k, W, H);
}

/** diagonal hatching in the given colour */
function hatch(g: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  const t = document.createElement('canvas');
  t.width = t.height = 6;
  const h = t.getContext('2d')!;
  h.strokeStyle = color;
  h.lineWidth = 2;
  h.beginPath();
  h.moveTo(-1, 7);
  h.lineTo(7, -1);
  h.moveTo(-1, 1);
  h.lineTo(1, -1);
  h.moveTo(5, 7);
  h.lineTo(7, 5);
  h.stroke();
  return g.createPattern(t, 'repeat') ?? color;
}

/** legend: only what occurs in the current result */
function updateLegend() {
  const o = result?.overlay;
  const has = (a?: unknown[]) => !!a && a.length > 0;
  const show: Record<string, boolean> = {
    blade: !!o,
    detail: has(o?.details),
    bar: has(o?.bars),
    merged: has(o?.merged),
    thin: has(o?.thin) || has(o?.loose) || has(o?.dropped),
  };
  document.querySelectorAll<HTMLElement>('#legend .lg').forEach((el) => (el.hidden = !show[el.dataset.k!]));
}

// ---------- view mode ----------
const VIEW_KEY = 'shapesmith.view';
function setViewMode(mode: 'keks' | '3d') {
  $('#stage').dataset.mode = mode;
  $('#view-mode')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.v === mode));
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch {
    /* ignore */
  }
  if (mode === 'keks') drawPreview();
}

// ---------- downloads ----------
function download(bytes: Uint8Array, filename: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function updateDownloads() {
  const host = $('#downloads');
  host.innerHTML = '';
  if (!result || !result.parts.length) return;
  const base = `${motifName}-${Math.round(params.size)}mm`;
  const main = document.createElement('button');
  main.className = 'primary';
  main.textContent = 'Herunterladen (3MF)';
  main.title = 'Alle Teile in einer Datei – öffnet in PrusaSlicer, Bambu Studio, OrcaSlicer und Cura';
  main.onclick = () => download(to3mf(result!.parts), `${base}.3mf`, 'model/3mf');
  host.appendChild(main);
  const send = sendButton('ausstecher', () =>
    result ? { files: [{ name: `${base}.3mf`, data: to3mf(result.parts) as BlobPart, type: 'model/3mf' }], cover: viewer.snapshot(), tags: ['shapesmith', '3d-druck', 'ausstecher'] } : null,
  );
  if (send) host.appendChild(send);
  // single parts as STL: secondary, as small links
  const stl = document.createElement('div');
  stl.className = 'stl';
  stl.append(result.parts.length > 1 ? 'einzeln als STL: ' : 'als ');
  result.parts.forEach((part, i) => {
    if (i) stl.append(' · ');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'link';
    b.textContent = result!.parts.length > 1 ? (part.name === 'ausstecher' ? 'Ausstecher' : 'Stempel') : 'STL';
    b.onclick = () => download(toStl([part.mesh], base), `${base}-${part.name}.stl`, 'model/stl');
    stl.appendChild(b);
  });
  host.appendChild(stl);
}

// ---------- wiring ----------
/** shown again (route): build again if the work area changed meanwhile */
/** start with an image of the library (e.g. from a template on the start page) */
export async function openCookieImage(id: string) {
  await useImage(id);
}

/** what a project file keeps: the image and the settings */
export function cookieState(): { image: string; name: string; params: Params } | null {
  return currentId ? { image: currentId, name: motifName, params: structuredClone(params) } : null;
}
/** open a saved cutter: the image, then its settings (bars drawn by hand belong to it) */
export async function loadCookieState(st: { image: string; params: Partial<Params> }) {
  await useImage(st.image, true);
  params = { ...params, ...st.params };
  saveParams();
  renderControls();
  schedule(0);
}

export function showCookie() {
  renderStartImages();
  const ws = workspace();
  if (hasImage && builtFor && builtFor !== `${ws.width}x${ws.depth}`) schedule(0);
}

export function initCookie() {
  // Kramuri set up or removed on the start page: the send button appears or goes
  window.addEventListener(KRAMURI_CHANGED, () => updateDownloads());
  $('#test-print').addEventListener('click', () => openTestPrint('stamp'));
  window.addEventListener(WORKSPACE_CHANGED, () => {
    if (!$('#app').hidden) schedule(0);
  });
  window.addEventListener(COSTS_CHANGED, () => lastStatus && showStatus(...lastStatus));
  listen(onWorker);
  renderControls();
  viewer = new Viewer($('#view'));
  barEditor = new BarEditor({
    params: () => params,
    result: () => result,
    change: (bars) => {
      params = bars
        ? {
            ...params,
            autoBars: false,
            bars: bars.map((b) => ({
              x1: b.x1 / params.size,
              y1: b.y1 / params.size,
              x2: b.x2 / params.size,
              y2: b.y2 / params.size,
              w: b.w,
            })),
          }
        : { ...params, autoBars: true, bars: [] };
      saveParams();
      renderControls();
      schedule(0);
    },
  });
  $('#main').appendChild(barEditor.element);
  $('#edit-bars').addEventListener('click', () => barEditor.open());

  $<HTMLInputElement>('#file').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) loadFile(f);
  });
  $('#type').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as ObjectType | undefined;
    if (v) set('objectType', v, true);
  });
  $<HTMLInputElement>('#size').addEventListener('change', (e) => {
    const n = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(n) && n >= 10 && n <= 300) set('size', n, false);
  });
  $<HTMLInputElement>('#dough').addEventListener('change', (e) => {
    const n = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(n) && n >= 2 && n <= 12) set('doughThickness', n, false);
  });
  $<HTMLInputElement>('#relief').addEventListener('change', (e) => {
    const n = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(n)) set('stampRelief', Math.min(3, Math.max(1, n)), true);
  });
  $('#change-image').addEventListener('click', () => showStart(true));
  $('#view-mode').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as 'keks' | '3d' | undefined;
    if (v) setViewMode(v);
  });
  let mode: 'keks' | '3d' = 'keks';
  try {
    if (localStorage.getItem(VIEW_KEY) === '3d') mode = '3d';
  } catch {
    /* ignore */
  }
  setViewMode(mode);
  $('#start-close').addEventListener('click', () => showStart(false));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#app').hidden && !$('#start').hidden) showStart(false);
  });
  // examples and own images; the text motif and dropped / pasted files go into the library as well
  renderStartImages();
  void imagesReady().then(renderStartImages);
  window.addEventListener(IMAGES_CHANGED, (ev) => {
    // the other tools have their own libraries
    if ($('#app').hidden) return;
    const id = (ev as CustomEvent<{ id: string }>).detail.id;
    renderStartImages();
    if (id !== currentId) return;
    if (imageEntry(id)) void useImage(id, true); // edited: build again
    else updateSource(); // removed from the library: the open motif stays, but can't be edited
  });
  $('#edit-image').addEventListener('click', () => currentId && openImageEditor($('#main'), currentId));
  $('#text-go').addEventListener('click', async () => {
    const text = $<HTMLTextAreaElement>('#text').value.trim();
    if (!text) return;
    const c = textMotif(text, $<HTMLSelectElement>('#font').value, $<HTMLInputElement>('#text-outline').checked);
    const e = await addImage(`Text „${text.slice(0, 24)}“`, c.toDataURL());
    await useImage(e.id);
  });
  $('#reset').addEventListener('click', () => {
    // only the design choices; type, size and dough stay
    const keys = schema.flatMap((g) => g.fields.map((f) => f.key));
    params = { ...params, ...Object.fromEntries(keys.map((k) => [k, defaultParams[k]])) };
    saveParams();
    renderControls();
    schedule(0);
  });

  window.addEventListener('paste', (e) => {
    if ($('#app').hidden || imageEditorOpen()) return; // another tool or the image editor is open
    const f = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
    if (f) loadFile(f);
  });
  const drop = $('#app');
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (imageEditorOpen()) return;
    drop.classList.add('dragging');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('dragging');
    if (imageEditorOpen()) return;
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });
  new ResizeObserver(() => drawPreview()).observe($('#preview'));
  // always start empty: the start screen asks for a motif
  showStart(true);
}

