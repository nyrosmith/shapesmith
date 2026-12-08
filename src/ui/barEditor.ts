// Editor for the bars that hold loose imprint parts.
// Coordinates inside the editor are mm in image orientation (as seen on the cookie);
// they are stored in the params as a fraction of the cookie size.
import type { BuildResult } from '../core/geometry';
import type { BarSeg, Params } from '../core/params';

type Drag =
  | { kind: 'new'; bar: BarSeg }
  | { kind: 'end'; bar: BarSeg; end: 1 | 2 }
  | { kind: 'move'; bar: BarSeg; lastX: number; lastY: number };

export interface BarEditorHost {
  params(): Params;
  result(): BuildResult | null;
  /** bars in mm (image orientation); null = back to automatic */
  change(bars: BarSeg[] | null): void;
}

export class BarEditor {
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private bars: BarSeg[] = [];
  private selected: BarSeg | null = null;
  private drag: Drag | null = null;
  private view = { k: 1, ox: 0, oy: 0 };

  constructor(private host: BarEditorHost) {
    this.root = document.createElement('div');
    this.root.id = 'bar-editor';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="be-bar">
        <strong>Stege bearbeiten</strong>
        <span class="be-hint">Ziehen: neuen Steg zeichnen · Steg anklicken: auswählen, Enden oder Steg verschieben · Entf: löschen</span>
        <span class="be-spacer"></span>
        <label class="be-width">Breite <input type="number" min="1" max="10" step="0.5"> mm</label>
        <button type="button" data-a="delete">Löschen</button>
        <button type="button" data-a="clear">Alle entfernen</button>
        <button type="button" data-a="auto">Automatisch</button>
        <button type="button" data-a="done" class="primary">Fertig</button>
      </div>
      <canvas></canvas>
      <div class="be-status"></div>`;
    this.canvas = this.root.querySelector('canvas')!;
    this.canvas.style.touchAction = 'none';
    this.root.querySelector('.be-bar')!.addEventListener('click', (e) => this.action((e.target as HTMLElement).dataset.a));
    this.widthInput.addEventListener('change', () => {
      const w = Number(this.widthInput.value);
      if (!(w >= 1 && w <= 10)) return;
      if (this.selected) {
        this.selected.w = w;
        this.commit();
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerup', () => this.up());
    this.canvas.addEventListener('pointercancel', () => this.up());
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        this.action('delete');
      }
      if (e.key === 'Escape') this.close();
    });
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  get element() {
    return this.root;
  }
  private get widthInput() {
    return this.root.querySelector<HTMLInputElement>('.be-width input')!;
  }

  open() {
    this.root.hidden = false;
    this.selected = null;
    this.sync();
  }
  close() {
    this.root.hidden = true;
  }
  get isOpen() {
    return !this.root.hidden;
  }

  /** Take over the bars from the latest result (auto) or the params (manual). */
  sync() {
    const p = this.host.params();
    const r = this.host.result();
    if (!this.drag) {
      const keep = this.selected ? this.bars.indexOf(this.selected) : -1;
      this.bars = p.autoBars
        ? (r?.overlay.barSegments ?? []).map((b) => ({ ...b }))
        : p.bars.map((b) => ({ x1: b.x1 * p.size, y1: b.y1 * p.size, x2: b.x2 * p.size, y2: b.y2 * p.size, w: b.w }));
      // keep the selection across rebuilds while editing own bars
      this.selected = !p.autoBars && keep >= 0 ? (this.bars[keep] ?? null) : null;
    }
    this.widthInput.value = String(this.selected?.w ?? p.barWidth);
    this.draw();
  }

  private action(a?: string) {
    if (!a) return;
    if (a === 'done') return this.close();
    if (a === 'auto') {
      this.selected = null;
      this.host.change(null);
      return;
    }
    if (a === 'clear') this.bars = [];
    if (a === 'delete' && this.selected) this.bars = this.bars.filter((b) => b !== this.selected);
    this.selected = null;
    this.commit();
  }

  private commit() {
    this.host.change(this.bars.map((b) => ({ ...b })));
    this.draw();
  }

  // ---------- geometry helpers ----------
  private toScreen(x: number, y: number): [number, number] {
    return [this.view.ox + x * this.view.k, this.view.oy - y * this.view.k];
  }
  private toWorld(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left - this.view.ox) / this.view.k, -(e.clientY - r.top - this.view.oy) / this.view.k];
  }
  private distToSeg(px: number, py: number, b: BarSeg) {
    const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - b.x1) * dx + (py - b.y1) * dy) / l2));
    return Math.hypot(px - (b.x1 + t * dx), py - (b.y1 + t * dy));
  }

  // ---------- pointer ----------
  private down(e: PointerEvent) {
    this.canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.toWorld(e);
    const tol = 10 / this.view.k; // 10 px in mm
    // endpoints first (selected bar wins), then bar bodies, else draw a new bar
    const ordered = this.selected ? [this.selected, ...this.bars.filter((b) => b !== this.selected)] : this.bars;
    for (const b of ordered) {
      if (Math.hypot(x - b.x1, y - b.y1) < tol) return this.startDrag({ kind: 'end', bar: b, end: 1 });
      if (Math.hypot(x - b.x2, y - b.y2) < tol) return this.startDrag({ kind: 'end', bar: b, end: 2 });
    }
    for (const b of ordered)
      if (this.distToSeg(x, y, b) < b.w / 2 + tol / 2) return this.startDrag({ kind: 'move', bar: b, lastX: x, lastY: y });
    const w = Number(this.widthInput.value) || this.host.params().barWidth;
    const bar = { x1: x, y1: y, x2: x, y2: y, w };
    this.bars.push(bar);
    this.startDrag({ kind: 'new', bar });
  }
  private startDrag(d: Drag) {
    this.drag = d;
    this.selected = d.bar;
    this.widthInput.value = String(d.bar.w);
    this.draw();
  }
  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d) {
      const [x, y] = this.toWorld(e);
      const hot = this.bars.some((b) => this.distToSeg(x, y, b) < b.w / 2 + 5 / this.view.k);
      this.canvas.style.cursor = hot ? 'move' : 'crosshair';
      return;
    }
    const [x, y] = this.toWorld(e);
    if (d.kind === 'new' || (d.kind === 'end' && d.end === 2)) {
      d.bar.x2 = x;
      d.bar.y2 = y;
    } else if (d.kind === 'end') {
      d.bar.x1 = x;
      d.bar.y1 = y;
    } else {
      const dx = x - d.lastX, dy = y - d.lastY;
      d.bar.x1 += dx; d.bar.x2 += dx; d.bar.y1 += dy; d.bar.y2 += dy;
      d.lastX = x;
      d.lastY = y;
    }
    this.draw();
  }
  private up() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    // a click without dragging only selects; a tiny new bar is discarded
    if (d.kind === 'new' && Math.hypot(d.bar.x2 - d.bar.x1, d.bar.y2 - d.bar.y1) < 2) {
      this.bars = this.bars.filter((b) => b !== d.bar);
      this.selected = null;
      this.draw();
      return;
    }
    this.commit();
  }

  // ---------- drawing ----------
  draw() {
    if (this.root.hidden) return;
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);
    const r = this.host.result();
    const status = this.root.querySelector('.be-status')!;
    if (!r) return;
    const pts = r.overlay.outline.flat();
    if (!pts.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const k = Math.min((W - 60) / (maxX - minX), (H - 60) / (maxY - minY));
    this.view = { k, ox: W / 2 - ((minX + maxX) / 2) * k, oy: H / 2 + ((minY + maxY) / 2) * k };

    const css = getComputedStyle(document.body);
    const path = (polys: number[][][]) => {
      const p = new Path2D();
      for (const poly of polys) {
        poly.forEach(([x, y], i) => {
          const [sx, sy] = this.toScreen(x, y);
          if (i) p.lineTo(sx, sy);
          else p.moveTo(sx, sy);
        });
        p.closePath();
      }
      return p;
    };
    const outline = path(r.overlay.outline as number[][][]);
    g.fillStyle = css.getPropertyValue('--dough');
    g.fill(outline, 'evenodd');
    g.strokeStyle = css.getPropertyValue('--blade');
    g.lineWidth = 2;
    g.stroke(outline);
    g.fillStyle = css.getPropertyValue('--detail');
    g.fill(path(r.overlay.details as number[][][]), 'evenodd');
    g.fillStyle = css.getPropertyValue('--thin');
    g.globalAlpha = 0.55;
    g.fill(path(r.overlay.loose as number[][][]), 'evenodd');
    g.globalAlpha = 1;

    for (const b of this.bars) {
      const [x1, y1] = this.toScreen(b.x1, b.y1);
      const [x2, y2] = this.toScreen(b.x2, b.y2);
      g.lineCap = 'butt';
      g.strokeStyle = css.getPropertyValue('--bar');
      g.globalAlpha = b === this.selected ? 1 : 0.8;
      g.lineWidth = Math.max(2, b.w * k);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
      g.globalAlpha = 1;
      if (b === this.selected) {
        g.fillStyle = css.getPropertyValue('--panel');
        g.strokeStyle = css.getPropertyValue('--ink');
        g.lineWidth = 1.5;
        for (const [hx, hy] of [[x1, y1], [x2, y2]]) {
          g.beginPath();
          g.arc(hx, hy, 6, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
    }
    const p = this.host.params();
    const nLoose = r.overlay.loose.length;
    status.textContent =
      (p.autoBars ? 'Automatische Stege. ' : 'Eigene Stege. ') +
      (nLoose ? `${nLoose} ${nLoose === 1 ? 'Teil ist' : 'Teile sind'} noch nicht verbunden (rot) – sie würden beim Drucken herausfallen.` : 'Alle Innenteile sind mit dem Rand verbunden.');
    status.className = `be-status ${nLoose ? 'bad' : 'good'}`;
  }
}
