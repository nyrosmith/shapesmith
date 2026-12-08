// Settings rendered from a schema; shared by all tools.
export interface Field<P> {
  key: keyof P & string;
  label: string;
  type: 'range' | 'number' | 'check' | 'select';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: [string, string][];
  hint?: string;
  show?: (p: P) => boolean;
}

export interface Group<P> {
  title: string;
  show?: (p: P) => boolean;
  fields: Field<P>[];
}

export type Setter<P> = <K extends keyof P>(key: K, value: P[K], rerender: boolean) => void;

const sameValue = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : JSON.stringify(a) === JSON.stringify(b);

/**
 * Renders the groups as collapsible sections (keeping which ones are open) and marks values
 * that differ from the defaults. Returns the number of changed values.
 */
export function renderGroups<P>(host: HTMLElement, groups: Group<P>[], p: P, defaults: P, set: Setter<P>): number {
  const openState = new Map<string, boolean>();
  host.querySelectorAll('details').forEach((d) => openState.set(d.dataset.title!, d.open));
  host.innerHTML = '';
  let total = 0;
  for (const group of groups) {
    if (group.show && !group.show(p)) continue;
    const det = document.createElement('details');
    det.dataset.title = group.title;
    det.open = openState.get(group.title) ?? false;
    const body = document.createElement('div');
    body.className = 'fields';
    let changed = 0;
    for (const f of group.fields)
      if (!f.show || f.show(p)) {
        const isChanged = !sameValue(p[f.key], defaults[f.key]);
        body.appendChild(control(f, p, defaults, set, isChanged));
        if (isChanged) changed++;
      }
    total += changed;
    // a group without a title: fields directly, no collapsible section
    if (!group.title) {
      host.appendChild(body);
      continue;
    }
    det.innerHTML = `<summary>${group.title}${changed ? ` <span class="badge" title="vom Standard abweichend">${changed}</span>` : ''}</summary>`;
    det.appendChild(body);
    host.appendChild(det);
  }
  return total;
}

function control<P>(f: Field<P>, p: P, defaults: P, set: Setter<P>, isChanged: boolean): HTMLElement {
  const row = document.createElement('label');
  // label left, control right like every panel; a slider needs the whole width
  row.className = `field field-${f.type}${f.type === 'select' || f.type === 'number' ? ' inline' : ''}`;
  const val = p[f.key] as unknown;
  const unit = f.unit ? `<span class="unit">${f.unit}</span>` : '';
  const hint = f.hint ? `<small>${f.hint}</small>` : '';
  if (isChanged) row.classList.add('changed');
  if (f.type === 'check') {
    row.innerHTML = `<input type="checkbox" ${val ? 'checked' : ''}><span>${f.label}</span>${hint}`;
    row.querySelector('input')!.addEventListener('change', (e) => set(f.key, (e.target as HTMLInputElement).checked as never, true));
  } else if (f.type === 'select') {
    const opts = f.options!.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('');
    row.innerHTML = `<span class="lbl">${f.label}</span><select>${opts}</select>${hint}`;
    row.querySelector('select')!.addEventListener('change', (e) => set(f.key, (e.target as HTMLSelectElement).value as never, true));
  } else if (f.type === 'range') {
    row.innerHTML = `<span class="lbl">${f.label}<output>${val}</output>${unit}</span>
      <input type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">${hint}`;
    const input = row.querySelector('input')!;
    const out = row.querySelector('output')!;
    input.addEventListener('input', () => {
      out.textContent = input.value;
      set(f.key, Number(input.value) as never, false);
    });
    // re-render once the slider is released so the "changed" marker updates
    input.addEventListener('change', () => set(f.key, Number(input.value) as never, true));
  } else {
    row.innerHTML = `<span class="lbl">${f.label}</span>
      <span class="num"><input type="number" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">${unit}</span>${hint}`;
    const input = row.querySelector('input')!;
    input.addEventListener('change', () => {
      const n = Number(input.value);
      if (Number.isFinite(n)) set(f.key, Math.min(f.max ?? n, Math.max(f.min ?? n, n)) as never, true);
    });
  }
  if (isChanged) {
    // reset this one value; placed in the label line (or after the checkbox text)
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'reset-one';
    b.textContent = '↺';
    const d = defaults[f.key] as unknown;
    const shown =
      f.type === 'check' ? (d ? 'an' : 'aus') : f.type === 'select' ? (f.options!.find(([v]) => v === d)?.[1] ?? String(d)) : `${d}${f.unit ? ' ' + f.unit : ''}`;
    b.title = `Auf Standard zurücksetzen (${shown})`;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      set(f.key, d as never, true);
    });
    (row.querySelector('.lbl') ?? row.querySelector('span'))!.appendChild(b);
  }
  return row;
}
