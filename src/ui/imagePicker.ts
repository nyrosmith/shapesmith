// Image picker shared by the tools: examples, own images (removable), optionally "load image …".
// Shows the edited previews; the owner re-renders it on "images:changed".
import { addImageFile, imageList, isEdited, removeImage, showThumb, type ImageEntry } from './images';

export interface PickerOptions {
  selected?: string;
  /** list = rows in a drop-down, grid = tiles on a start screen */
  layout: 'list' | 'grid';
  /** offer "Bild laden …" at the end */
  upload?: boolean;
  /** only these images (e.g. shapes that leave room for text) */
  filter?: (e: ImageEntry) => boolean;
  onPick(e: ImageEntry): void;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function renderImagePicker(host: HTMLElement, opt: PickerOptions) {
  host.classList.add('imgpicker', opt.layout);
  host.innerHTML = '';
  const list = () => imageList().filter((e) => !opt.filter || opt.filter(e));
  // compact: icons only (many small symbols in the drop-down list)
  const section = (title: string, entries: ImageEntry[], removable: boolean, compact = false) => {
    if (!entries.length) return;
    const h = document.createElement('h4');
    h.textContent = title;
    host.appendChild(h);
    const box = document.createElement('div');
    box.className = `ip-items${compact ? ' compact' : ''}`;
    for (const e of entries) {
      const item = document.createElement('div');
      item.className = 'ip-item';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ip-pick${e.id === opt.selected ? ' on' : ''}`;
      b.title = e.name;
      if (e.id === opt.selected) b.setAttribute('aria-current', 'true');
      b.innerHTML = `<img alt=""><span class="ip-name">${esc(e.name)}</span>${isEdited(e.id) ? '<span class="ip-edited" title="Mit Bearbeitung (gilt überall, wo das Bild verwendet wird)">bearbeitet</span>' : ''}`;
      showThumb(b.querySelector('img')!, e.id);
      b.addEventListener('click', () => opt.onPick(e));
      item.appendChild(b);
      if (removable) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'ip-del';
        x.title = `„${e.name}“ aus „Eigene Bilder“ entfernen`;
        x.setAttribute('aria-label', x.title);
        x.textContent = '×';
        x.addEventListener('click', async () => {
          if (!confirm(`„${e.name}“ aus „Eigene Bilder“ entfernen?`)) return;
          await removeImage(e.id); // announces the change; the owner re-renders
        });
        item.appendChild(x);
      }
      box.appendChild(item);
    }
    host.appendChild(box);
  };
  // in the drop-down (key rings, image next to a text) the symbols come first
  if (opt.layout === 'list') section('Symbole', list().filter((e) => e.symbol), false, true);
  section('Beispiele', list().filter((e) => !e.own && !e.symbol), false);
  if (opt.layout !== 'list') section('Symbole', list().filter((e) => e.symbol), false);
  section('Eigene Bilder', list().filter((e) => e.own), true);
  if (opt.upload) {
    const up = document.createElement('label');
    up.className = 'ip-load';
    up.tabIndex = 0;
    up.innerHTML = '<span>Bild laden …</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden>';
    const input = up.querySelector('input')!;
    up.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        opt.onPick(await addImageFile(file));
      } catch {
        up.querySelector('span')!.textContent = 'Die Datei ist kein lesbares Bild – andere wählen …';
      }
    });
    host.appendChild(up);
  }
}
