// A series: the open editor design once per name (a list typed or pasted), every part built like
// the one on screen – then all of them in one 3MF (laid out in rows on the bed) and, where the part
// can be lasered, on the laser sheets as SVG. Names that come out with a warning are listed.
import { send, listen } from '../workerClient';
import type { WorkerResponse } from '../worker';
import type { Design, TextObj } from '../core/design';
import type { TagResult } from '../core/tag';
import type { MeshData } from '../core/geometry';
import { defaultLetterParams } from '../core/lettering';
import { flatPiece, layout, toSvg, type Sheet } from '../core/box';
import { to3mfSets } from '../core/export';
import { fileSafe } from '../core/project';
import { assetsFor } from './tagEditor';
import { laserSheet } from './box';
import { workspace } from '../ui/workspace';
import { printUse, sheetPrice } from '../ui/costs';
import { zipSync, strToU8 } from 'fflate';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** mm between parts on the bed */
const GAP = 5;
/** series requests use negative ids: the editor's own build ignores them */
let nextId = -1;
const waiting = new Map<number, (msg: WorkerResponse) => void>();
let listening = false;

function build(design: Design, imageKey: (id: string) => Promise<string | null | undefined>): Promise<TagResult | string> {
  if (!listening) {
    listening = true;
    listen((msg) => {
      if ((msg.type === 'tag' || msg.type === 'lettersError') && waiting.has(msg.id)) {
        waiting.get(msg.id)!(msg);
        waiting.delete(msg.id);
      }
    });
  }
  return assetsFor(design, imageKey).then(({ assets, missing }) => {
    if (missing.length) return missing.join('; ');
    const id = nextId--;
    const ws = workspace();
    return new Promise((resolve) => {
      waiting.set(id, (msg) => resolve(msg.type === 'tag' ? msg.result : msg.type === 'lettersError' ? msg.message : 'Fehler'));
      send({ type: 'tag', id, design, assets, params: { ...defaultLetterParams, bedWidth: ws.width, bedDepth: ws.depth } }, assets.flatMap((a) => (a.raster ? [a.raster.data.buffer] : [])));
    });
  });
}

/** the parts of each name moved into rows on the bed (left to right, then the next row) */
function arrange(sets: { name: string; parts: { name: string; mesh: MeshData }[] }[], bedW: number) {
  let x = 0, y = 0, row = 0;
  for (const set of sets) {
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const p of set.parts)
      for (let i = 0; i < p.mesh.positions.length; i += 3)
        for (const k of [0, 1]) (lo[k] = Math.min(lo[k], p.mesh.positions[i + k])), (hi[k] = Math.max(hi[k], p.mesh.positions[i + k]));
    const w = hi[0] - lo[0], h = hi[1] - lo[1];
    if (x > 0 && x + w > bedW) (x = 0), (y += row + GAP), (row = 0);
    for (const p of set.parts) {
      const P = new Float32Array(p.mesh.positions);
      for (let i = 0; i < P.length; i += 3) (P[i] += x - lo[0]), (P[i + 1] -= y + hi[1]);
      p.mesh = { positions: P, indices: p.mesh.indices };
    }
    x += w + GAP;
    row = Math.max(row, h);
  }
  return y + row;
}

function download(data: Uint8Array | string, filename: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** the series dialog for the editor design; the first text (or `textId`) takes each name */
export function openBatch(design: Design, title: string, imageKey: (id: string) => Promise<string | null | undefined>, textId?: string) {
  const text = design.objects.find((o): o is TextObj => o.type === 'text' && (!textId || o.id === textId)) ?? design.objects.find((o): o is TextObj => o.type === 'text');
  if (!text) return;
  let dlg = document.querySelector<HTMLDialogElement>('#batch-dlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'batch-dlg';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => e.target === dlg && dlg!.close());
  }
  const d = dlg;
  d.innerHTML = `<div class="settings">
    <div class="settings-head"><b>Serie</b><button type="button" class="link bt-close" title="Schließen (Esc)">×</button></div>
    <div class="field"><span class="lbl">Ein Teil je Zeile – statt „${esc(text.text.split('\n')[0])}“</span>
      <textarea class="bt-names" rows="8" placeholder="Anna&#10;Ben&#10;Clara"></textarea>
      <span class="kr-actions"><button type="button" class="primary bt-go">Erzeugen</button><small class="bt-state"></small></span>
    </div>
    <div class="bt-out"></div>
  </div>`;
  const names = d.querySelector<HTMLTextAreaElement>('.bt-names')!;
  const state = d.querySelector<HTMLElement>('.bt-state')!;
  const out = d.querySelector<HTMLElement>('.bt-out')!;
  d.querySelector('.bt-close')!.addEventListener('click', () => d.close());
  let running = false;
  d.addEventListener('close', () => (running = false), { once: true });
  d.querySelector<HTMLButtonElement>('.bt-go')!.addEventListener('click', async (e) => {
    const go = e.currentTarget as HTMLButtonElement;
    const list = [...new Set(names.value.split('\n').map((x) => x.trim()).filter(Boolean))];
    if (!list.length || running) return;
    running = true;
    go.disabled = true;
    out.innerHTML = '';
    const done: { name: string; r: TagResult }[] = [];
    const notes: string[] = [];
    for (const [i, name] of list.entries()) {
      if (!running) break;
      state.textContent = `${i + 1} / ${list.length} …`;
      const one = structuredClone(design);
      const t = one.objects.find((o) => o.id === text.id) as TextObj;
      t.text = name;
      const r = await build(one, imageKey);
      if (typeof r === 'string' || !r.parts.length) notes.push(`${name}: ${typeof r === 'string' ? r : r.warnings[0] ?? 'nichts zu erzeugen'}`);
      else {
        done.push({ name, r });
        if (r.warnings.length) notes.push(`${name}: ${r.warnings[0]}`);
      }
    }
    go.disabled = false;
    running = false;
    state.textContent = `${done.length} von ${list.length} fertig`;
    if (!done.length) {
      out.innerHTML = notes.map((n) => `<p class="warn">${esc(n)}</p>`).join('');
      return;
    }
    const base = fileSafe(`${title}-serie`).slice(0, 30);
    const ws = workspace();
    const sets = done.map(({ name, r }) => ({ name, parts: r.parts.map((p) => ({ name: r.parts.length > 1 ? `${name} ${p.name}` : name, mesh: p.mesh })) }));
    const depth = arrange(sets, ws.width);
    const volume = done.reduce((a, { r }) => a + r.parts.reduce((b, p) => b + p.volume, 0), 0);
    const beds = Math.ceil(depth / ws.depth);
    const acts: string[] = [`<button type="button" class="primary bt-3mf">3MF (${done.length} Teile)</button>`];
    // laser: every part's flat outline on the sheets
    const flats = done.flatMap(({ name, r }) => (r.tag.flat?.cut.length ? [flatPiece(r.tag.flat.cut, r.tag.flat.engrave, name)] : []));
    let sheets: Sheet[] = [];
    if (flats.length === done.length) {
      const [sw, sh] = laserSheet();
      const l = layout(flats, sw, sh);
      sheets = l.sheets;
      if (l.tooBig.length) notes.push(`Größer als die Laserplatte: ${l.tooBig.join(', ')}`);
      if (sheets.length) acts.push(`<button type="button" class="bt-svg">SVG (Laser, ${sheets.length === 1 ? '1 Platte' : `${sheets.length} Platten`})</button>`);
    }
    out.innerHTML = `<p class="meta">Druck: ${printUse(volume)}${beds > 1 ? ` · braucht etwa ${beds} Druckbetten` : ''}${sheets.length ? ` · Laser: ${sheetPrice(sheets.length)}` : ''}</p>
      <div class="kr-actions">${acts.join('')}</div>${notes.map((n) => `<p class="warn">${esc(n)}</p>`).join('')}`;
    out.querySelector('.bt-3mf')!.addEventListener('click', () => download(to3mfSets(sets), `${base}.3mf`, 'model/3mf'));
    out.querySelector('.bt-svg')?.addEventListener('click', () =>
      sheets.length === 1
        ? download(toSvg(sheets[0]), `${base}.svg`, 'image/svg+xml')
        : download(zipSync(Object.fromEntries(sheets.map((s, i) => [`${base}-platte${i + 1}.svg`, strToU8(toSvg(s))]))), `${base}.zip`, 'application/zip'),
    );
  });
  d.showModal();
  names.focus();
}
