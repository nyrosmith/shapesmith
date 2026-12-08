// "Bild bearbeiten": overlay over the main area of a tool. Rotate, crop, remove colours, invert –
// non-destructive, stored per image and applied everywhere the image is used.
// Interaction on the image: click = remove / bring back the colour under the pointer,
// drag = crop (handles resize, dragging inside the frame moves it).
import { labToRgb } from '../core/color';
import { colorAt, emptyEdit, invert, isIdentity, pickColor, removeColors, rotate, type ImageColors, type ImageEdit } from '../core/imageEdit';
import { downscale, type RasterImage } from '../core/trace';
import { baseRaster, colorsFor, getEdit, imageEntry, setEdit } from './images';

type Rect = [number, number, number, number]; // normalised x, y, w, h
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Drag =
  | { kind: 'press'; x: number; y: number; nx: number; ny: number } // not decided yet: click or drag
  | { kind: 'new'; ax: number; ay: number }
  | { kind: 'move'; nx: number; ny: number; start: Rect }
  | { kind: 'resize'; h: Handle; start: Rect };

const MIN_CROP = 0.04;
const HINT = 'Klicken: Farbe entfernen · Ziehen: zuschneiden';
const CURSOR: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
const css = (lab: number[]) => `rgb(${labToRgb(lab).join(',')})`;

class ImageEditor {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private id = '';
  private colors: ImageColors | null = null;
  private edit!: ImageEdit;
  private stored!: string; // edit when opened, to tell whether something changed
  private preview: RasterImage | null = null; // original, downscaled for the screen
  private rotated: RasterImage | null = null; // preview rotated (colours untouched, for picking)
  private shown: HTMLCanvasElement = document.createElement('canvas'); // rotated + colours + invert
  private view = { k: 1, ox: 0, oy: 0, w: 0, h: 0 };
  private drag: Drag | null = null;
  private hover = -2;
  private opener: HTMLElement | null = null;
  private frame = 0;
  private side: HTMLElement | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'image-editor';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Bild bearbeiten');
    this.root.innerHTML = `
      <div class="ie-bar">
        <strong>Bild bearbeiten</strong><span class="ie-name"></span>
        <span class="ie-spacer"></span>
        <button type="button" data-a="reset" class="link">Alles zurücksetzen</button>
        <button type="button" data-a="cancel">Abbrechen</button>
        <button type="button" data-a="apply" class="primary">Übernehmen</button>
      </div>
      <div class="ie-tools">
        <span class="ie-group" role="group" aria-label="Drehen">
          <button type="button" data-a="ccw" title="90° gegen den Uhrzeigersinn">↺ 90°</button>
          <button type="button" data-a="cw" title="90° im Uhrzeigersinn">↻ 90°</button>
          <label class="ie-angle" title="Feindrehung, z. B. um ein schief fotografiertes Logo gerade zu stellen">Winkel
            <input type="range" min="-45" max="45" step="0.5" aria-label="Winkel">
            <span class="num"><input type="number" min="-45" max="45" step="0.5" aria-label="Winkel in Grad"><span class="unit">°</span></span></label>
        </span>
        <label class="field-check ie-invert"><input type="checkbox" data-a="invert"><span>Invertieren</span></label>
        <button type="button" data-a="uncrop" class="ie-uncrop" disabled>Zuschnitt aufheben</button>
      </div>
      <div class="ie-canvas"><canvas></canvas><div class="ie-loading" hidden>lade …</div></div>
      <div class="ie-colors">
        <span class="ie-label">Farben</span>
        <div class="ie-chips"></div>
        <small class="ie-hint">${HINT}</small>
      </div>`;
    this.canvas = this.root.querySelector('canvas')!;
    this.canvas.style.touchAction = 'none';
    this.root.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
      if (a && a !== 'invert') this.action(a);
    });
    this.q<HTMLInputElement>('[data-a="invert"]').addEventListener('change', (e) => {
      this.edit.invert = (e.target as HTMLInputElement).checked;
      this.update(false);
    });
    const range = this.q<HTMLInputElement>('.ie-angle input[type="range"]');
    const num = this.q<HTMLInputElement>('.ie-angle input[type="number"]');
    range.addEventListener('input', () => this.setAngle(Number(range.value)));
    num.addEventListener('change', () => {
      const v = Number(num.value);
      this.setAngle(Number.isFinite(v) ? Math.max(-45, Math.min(45, v)) : this.edit.angle);
    });
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerup', (e) => this.up(e));
    this.canvas.addEventListener('pointercancel', () => (this.drag = null));
    this.canvas.addEventListener('pointerleave', () => this.setHover(-2));
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        this.close();
      }
    }, true);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  private q<T extends HTMLElement>(sel: string) {
    return this.root.querySelector(sel) as T;
  }

  get isOpen() {
    return !this.root.hidden;
  }

  async open(host: HTMLElement, id: string) {
    const entry = imageEntry(id);
    if (!entry) return;
    this.opener = document.activeElement as HTMLElement | null;
    host.appendChild(this.root);
    this.root.hidden = false;
    // the rest of the tool waits while the editor is open
    this.side = host.closest('.tool')?.querySelector<HTMLElement>('.side') ?? null;
    if (this.side) this.side.inert = true;
    this.id = id;
    this.q('.ie-name').textContent = entry.name;
    this.q('.ie-loading').hidden = false;
    this.preview = null;
    this.draw();
    const [b, colors] = await Promise.all([baseRaster(id), colorsFor(id)]);
    if (!b || !colors || this.id !== id || this.root.hidden) return;
    this.colors = colors;
    this.preview = downscale(b, 900);
    const e = getEdit(id);
    this.edit = e ? structuredClone(e) : emptyEdit(colors);
    this.stored = JSON.stringify(this.edit);
    this.q('.ie-loading').hidden = true;
    this.update(true);
    this.q<HTMLButtonElement>('[data-a="apply"]').focus();
  }

  close() {
    this.root.hidden = true;
    this.drag = null;
    this.preview = this.rotated = null;
    if (this.side) this.side.inert = false;
    // the button that opened the editor may have been re-rendered meanwhile
    const again = [...document.querySelectorAll<HTMLElement>('#edit-image, .lt-part.on .lt-imgedit')].find((b) => b.offsetParent);
    (this.opener?.isConnected ? this.opener : again)?.focus();
  }

  private action(a: string) {
    if (!this.preview) {
      if (a === 'cancel') this.close();
      return;
    }
    const e = this.edit;
    switch (a) {
      case 'cw':
      case 'ccw': {
        const cw = a === 'cw';
        e.quarter = (e.quarter + (cw ? 1 : 3)) % 4;
        // the crop frame turns with the image
        if (e.crop) {
          const [x, y, w, h] = e.crop;
          e.crop = cw ? [1 - (y + h), x, h, w] : [y, 1 - (x + w), h, w];
        }
        this.update(true);
        break;
      }
      case 'uncrop':
        e.crop = null;
        this.update(false);
        break;
      case 'reset':
        this.edit = emptyEdit(this.colors!);
        this.update(true);
        break;
      case 'cancel':
        this.close();
        break;
      case 'apply':
        if (JSON.stringify(this.edit) !== this.stored) setEdit(this.id, isIdentity(this.edit) ? null : this.edit);
        this.close();
        break;
    }
  }

  private setAngle(v: number) {
    if (!this.preview) return;
    this.edit.angle = Math.round(v * 2) / 2;
    this.update(true);
  }

  /** recompute the shown image; `geometry`: rotation changed as well */
  private update(geometry: boolean) {
    if (!this.preview) return;
    const e = this.edit;
    if (geometry || !this.rotated) this.rotated = rotate(this.preview, e.quarter, e.angle, labToRgb(e.background));
    let r = removeColors(this.rotated, e, true);
    if (e.invert) r = invert(r);
    this.shown.width = r.width;
    this.shown.height = r.height;
    this.shown.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
    this.syncControls();
    this.draw();
  }

  private syncControls() {
    const e = this.edit;
    this.q<HTMLInputElement>('.ie-angle input[type="range"]').value = String(e.angle);
    this.q<HTMLInputElement>('.ie-angle input[type="number"]').value = String(e.angle);
    this.q<HTMLInputElement>('[data-a="invert"]').checked = e.invert;
    this.q<HTMLButtonElement>('.ie-uncrop').disabled = !e.crop;
    this.q<HTMLButtonElement>('[data-a="reset"]').disabled = isIdentity(e);
    const chips = this.q('.ie-chips');
    chips.innerHTML = '';
    const bg = document.createElement('span');
    bg.className = 'ie-chip bg';
    bg.title = 'Hintergrund – bleibt immer';
    bg.innerHTML = `<span class="sw" style="background:${css(e.background)}"></span>Hintergrund`;
    chips.appendChild(bg);
    e.palette.forEach((c, i) => {
      const off = e.removed.includes(i);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ie-chip${off ? ' off' : ''}${this.hover === i ? ' hover' : ''}`;
      b.dataset.i = String(i);
      b.setAttribute('aria-pressed', String(off));
      b.title = off ? 'Entfernt – klicken zum Zurückholen' : 'Klicken zum Entfernen';
      b.innerHTML = `<span class="sw" style="background:${css(c)}"></span>${off ? 'entfernt' : `Farbe ${i + 1}`}`;
      b.addEventListener('click', () => this.toggle(i));
      chips.appendChild(b);
    });
    if (!e.palette.length) chips.insertAdjacentHTML('beforeend', '<small class="ie-none">Keine Farben erkannt</small>');
  }

  private toggle(i: number) {
    const e = this.edit;
    e.removed = e.removed.includes(i) ? e.removed.filter((x) => x !== i) : [...e.removed, i];
    // keep at least one colour, otherwise nothing is left of the motif
    if (e.removed.length >= e.palette.length && e.palette.length) {
      e.removed = e.removed.filter((x) => x !== i);
      this.flash('Mindestens eine Farbe muss bleiben.');
      return;
    }
    this.update(false);
  }

  private flash(text: string) {
    const h = this.q('.ie-hint');
    h.textContent = text;
    h.classList.add('warn');
    setTimeout(() => {
      h.textContent = HINT;
      h.classList.remove('warn');
    }, 2500);
  }

  // ---------- drawing ----------
  private draw() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.paint());
  }

  private paint() {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);
    if (!this.rotated) return;
    const iw = this.shown.width, ih = this.shown.height;
    const k = Math.min((W - 48) / iw, (H - 48) / ih);
    const w = iw * k, h = ih * k;
    this.view = { k, ox: (W - w) / 2, oy: (H - h) / 2, w, h };
    const { ox, oy } = this.view;
    // checkerboard = removed (transparent)
    g.save();
    g.beginPath();
    g.rect(ox, oy, w, h);
    g.clip();
    const s = 8;
    for (let y = 0; y * s < h; y++)
      for (let x = 0; x * s < w; x++) {
        g.fillStyle = (x + y) % 2 ? '#d9d4cc' : '#f4f1ec';
        g.fillRect(ox + x * s, oy + y * s, s, s);
      }
    g.restore();
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.shown, ox, oy, w, h);
    // crop: dim outside, frame with handles
    const [cx, cy, cw, ch] = this.cropPx();
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.rect(ox, oy, w, h);
    g.rect(cx, cy, cw, ch);
    g.fill('evenodd');
    const accent = getComputedStyle(document.body).getPropertyValue('--accent') || '#c2621b';
    g.strokeStyle = this.edit.crop ? accent : 'rgba(127,127,127,0.8)';
    g.lineWidth = 1.5;
    g.setLineDash(this.edit.crop ? [] : [5, 4]);
    g.strokeRect(cx, cy, cw, ch);
    g.setLineDash([]);
    g.fillStyle = accent;
    for (const [, hx, hy] of this.handles()) g.fillRect(hx - 4, hy - 4, 8, 8);
  }

  private cropPx(): [number, number, number, number] {
    const { ox, oy, w, h } = this.view;
    const [x, y, cw, ch] = this.edit.crop ?? [0, 0, 1, 1];
    return [ox + x * w, oy + y * h, cw * w, ch * h];
  }

  private handles(): [Handle, number, number][] {
    const [x, y, w, h] = this.cropPx();
    return [
      ['nw', x, y], ['n', x + w / 2, y], ['ne', x + w, y], ['e', x + w, y + h / 2],
      ['se', x + w, y + h], ['s', x + w / 2, y + h], ['sw', x, y + h], ['w', x, y + h / 2],
    ];
  }

  // ---------- pointer ----------
  private local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const { ox, oy, w, h } = this.view;
    return { x, y, nx: (x - ox) / w, ny: (y - oy) / h };
  }

  private handleAt(x: number, y: number): Handle | null {
    for (const [hd, hx, hy] of this.handles()) if (Math.abs(x - hx) <= 9 && Math.abs(y - hy) <= 9) return hd;
    return null;
  }

  private colorIndexAt(nx: number, ny: number): number {
    if (!this.rotated || nx < 0 || ny < 0 || nx > 1 || ny > 1) return -2;
    return pickColor(colorAt(this.rotated, nx * this.rotated.width, ny * this.rotated.height), this.edit);
  }

  private setHover(i: number) {
    if (i === this.hover) return;
    this.hover = i;
    this.root.querySelectorAll<HTMLElement>('.ie-chip[data-i]').forEach((b) => b.classList.toggle('hover', Number(b.dataset.i) === i));
  }

  private down(e: PointerEvent) {
    if (!this.rotated) return;
    const p = this.local(e);
    const hd = this.handleAt(p.x, p.y);
    if (hd) this.drag = { kind: 'resize', h: hd, start: [...(this.edit.crop ?? [0, 0, 1, 1])] as Rect };
    else if (p.nx >= 0 && p.ny >= 0 && p.nx <= 1 && p.ny <= 1) this.drag = { kind: 'press', ...p };
    else return;
    this.canvas.setPointerCapture(e.pointerId);
  }

  private move(e: PointerEvent) {
    if (!this.rotated) return;
    const p = this.local(e);
    const d = this.drag;
    if (!d) {
      const hd = this.handleAt(p.x, p.y);
      const inside = p.nx >= 0 && p.ny >= 0 && p.nx <= 1 && p.ny <= 1;
      this.canvas.style.cursor = hd ? CURSOR[hd] : inside ? 'crosshair' : 'default';
      this.setHover(hd ? -2 : this.colorIndexAt(p.nx, p.ny));
      return;
    }
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    if (d.kind === 'press') {
      if (Math.hypot(p.x - d.x, p.y - d.y) < 5) return;
      const c = this.edit.crop;
      const inCrop = c && d.nx >= c[0] && d.nx <= c[0] + c[2] && d.ny >= c[1] && d.ny <= c[1] + c[3];
      this.drag = inCrop ? { kind: 'move', nx: d.nx, ny: d.ny, start: [...c] as Rect } : { kind: 'new', ax: clamp(d.nx), ay: clamp(d.ny) };
      this.setHover(-2);
      this.move(e);
      return;
    }
    let r: Rect;
    if (d.kind === 'new') {
      const bx = clamp(p.nx), by = clamp(p.ny);
      r = [Math.min(d.ax, bx), Math.min(d.ay, by), Math.abs(bx - d.ax), Math.abs(by - d.ay)];
    } else if (d.kind === 'move') {
      const [x, y, w, h] = d.start;
      r = [Math.min(1 - w, Math.max(0, x + p.nx - d.nx)), Math.min(1 - h, Math.max(0, y + p.ny - d.ny)), w, h];
    } else {
      let [x0, y0, x1, y1] = [d.start[0], d.start[1], d.start[0] + d.start[2], d.start[1] + d.start[3]];
      if (d.h.includes('w')) x0 = Math.min(clamp(p.nx), x1 - MIN_CROP);
      if (d.h.includes('e')) x1 = Math.max(clamp(p.nx), x0 + MIN_CROP);
      if (d.h.includes('n')) y0 = Math.min(clamp(p.ny), y1 - MIN_CROP);
      if (d.h.includes('s')) y1 = Math.max(clamp(p.ny), y0 + MIN_CROP);
      r = [x0, y0, x1 - x0, y1 - y0];
    }
    this.edit.crop = r;
    this.q<HTMLButtonElement>('.ie-uncrop').disabled = false;
    this.draw();
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'press') {
      // a click: remove / bring back the colour under the pointer
      const i = this.colorIndexAt(d.nx, d.ny);
      if (i === -1) this.flash('Das ist der Hintergrund – er bleibt immer.');
      else if (i >= 0) {
        if (i === this.edit.palette.length) this.edit.palette.push(colorAt(this.rotated!, d.nx * this.rotated!.width, d.ny * this.rotated!.height));
        this.toggle(i);
      }
      return;
    }
    // a crop too small to be meant (or the whole image) = no crop
    const c = this.edit.crop;
    if (c && (c[2] < MIN_CROP || c[3] < MIN_CROP)) this.edit.crop = d.kind === 'new' ? null : c;
    if (this.edit.crop && this.edit.crop[0] <= 0.001 && this.edit.crop[1] <= 0.001 && this.edit.crop[2] >= 0.999 && this.edit.crop[3] >= 0.999) this.edit.crop = null;
    this.update(false);
    this.move(e);
  }
}

let editor: ImageEditor | null = null;

/** opens the editor for an image over `host` (the main area of the current tool) */
export function openImageEditor(host: HTMLElement, id: string) {
  editor ??= new ImageEditor();
  void editor.open(host, id);
}

export const imageEditorOpen = () => !!editor?.isOpen;
