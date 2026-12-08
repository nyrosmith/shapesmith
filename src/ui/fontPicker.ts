// Font list: every font shows the given sample text; installed fonts and own font files can be added.
import { addFontFile, canListInstalled, fontList, loadInstalled } from './fonts';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function fillFontList(host: HTMLElement, sample: string, selected: string, onPick: (id: string) => void) {
  host.classList.add('fontlist');
  host.innerHTML = '';
  const text = sample.trim().split('\n')[0] || 'Abc';
  let group = '';
  for (const f of fontList()) {
    if (f.group !== group) {
      group = f.group;
      const h = document.createElement('h4');
      h.textContent = group;
      host.appendChild(h);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = f.id === selected ? 'on' : '';
    b.style.fontFamily = `'${f.family}'`;
    b.innerHTML = `${esc(text)}<span class="fl-name">${esc(f.label)}</span>`;
    b.addEventListener('click', () => onPick(f.id));
    host.appendChild(b);
  }
  if (canListInstalled() && !fontList().some((f) => f.group === 'Installiert')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fl-more';
    b.textContent = 'Installierte Schriften anzeigen …';
    b.addEventListener('click', async () => {
      try {
        await loadInstalled();
      } catch {
        /* permission denied */
      }
      fillFontList(host, sample, selected, onPick);
    });
    host.appendChild(b);
  }
  const up = document.createElement('label');
  up.className = 'fl-more';
  up.style.display = 'block';
  up.style.cursor = 'pointer';
  up.innerHTML = 'Schriftdatei laden … <input type="file" accept=".ttf,.otf,.woff,.woff2" hidden>';
  up.querySelector('input')!.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const def = await addFontFile(file);
      onPick(def.id);
    } catch {
      up.firstChild!.textContent = 'Die Datei ist keine lesbare Schrift. ';
    }
  });
  host.appendChild(up);
}
