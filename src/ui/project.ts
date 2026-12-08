// Saving and opening project files (core/project.ts) for the editor, the cookie cutter and the
// special templates.
import { parseProject, PROJECT_FORMAT, PROJECT_VERSION, projectFileName, remapProject, usedFonts, usedImages, type ProjectArea, type ProjectFile } from '../core/project';
import { getEdit, importImage, ownImage, setEdit, setImageScope, type ImageScope } from './images';
import { importFont, ownFont } from './fonts';
import { editorDesign, editorTemplate, loadDesign } from '../tools/tagEditor';
import { setSpecialPart, specialPart, specialRoute } from '../tools/lettering';
import { cookieState, loadCookieState } from '../tools/cookie';
import { boxState, kindLabel, loadBoxState } from '../tools/box';
import { projectId, setProjectId } from './projectId';

const toBase64 = (b: ArrayBuffer) => {
  let s = '';
  const u = new Uint8Array(b);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
/** the key of the part's id: one per area, the special templates one per route */
const idKey = (area: ProjectArea, route = specialRoute()) => (area === 'spezial' ? `spezial:${route}` : area);
const scopeOf = (area: ProjectArea): ImageScope => (area === 'ausstecher' ? 'cookie' : area === 'schachtel' ? 'laser' : 'tag');

/** the project of the area that is open; null if there is nothing to save */
export function currentProject(area: ProjectArea): ProjectFile | null {
  const p: ProjectFile = { format: PROJECT_FORMAT, version: PROJECT_VERSION, area, id: projectId(idKey(area)), name: 'projekt', saved: new Date().toISOString(), images: [], fonts: [] };
  if (area === 'editor') {
    const d = structuredClone(editorDesign());
    p.design = d;
    p.template = editorTemplate();
    const first = d.objects.find((o) => o.type === 'text' && o.text.trim());
    p.name = `${d.title ?? 'Teil'}${first && first.type === 'text' ? ` ${first.text.trim().split('\n')[0]}` : ''}`;
  } else if (area === 'spezial') {
    const part = specialPart();
    if (!part) return null;
    p.special = { route: specialRoute(), part: structuredClone(part) };
    p.name = `${part.kind === 'flex' ? 'Gelenk-Anhänger' : 'Kachel-Anhänger'} ${part.text}`;
  } else if (area === 'schachtel') {
    const b = boxState();
    p.box = b;
    const [w, d, h] = [b.spec.w, b.spec.d, b.spec.h].map((x) => Math.round(x));
    // named after the first text on it (the lid first)
    const texts = [b.faces.deckel, ...Object.values(b.faces)].flatMap((f) => f?.objects ?? []).filter((o) => o.type === 'text' && o.text.trim());
    const first = texts[0]?.type === 'text' ? texts[0].text.trim().split('\n')[0] : '';
    p.name = `${kindLabel(b.spec)} ${b.spec.kind === 'envelope' || b.spec.kind === 'cardholder' ? `${w}x${d}` : `${w}x${d}x${h}`}${first ? ` ${first}` : ''}`;
  } else {
    const c = cookieState();
    if (!c) return null;
    p.cookie = { image: c.image, params: c.params };
    p.name = `Ausstecher ${c.name}`;
  }
  // embedded: own images (and the edits of every image used), own fonts
  setImageScope(scopeOf(area));
  for (const id of usedImages(p)) {
    const own = ownImage(id);
    const edit = getEdit(id);
    if (own || edit) p.images.push({ id, name: own?.name ?? id, dataUrl: own?.dataUrl, edit });
  }
  for (const id of usedFonts(p)) {
    const f = ownFont(id);
    if (f) p.fonts.push({ id, name: f.name, data: toBase64(f.bytes) });
  }
  return p;
}

/** download the project of the area that is open */
export function saveProject(area: ProjectArea): boolean {
  const p = currentProject(area);
  if (!p) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }));
  a.download = projectFileName(p.name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

/**
 * read a project file: images and fonts are taken into the library, then the part is loaded.
 * Returns the route to show it, or why it could not be opened.
 */
export async function openProject(text: string): Promise<{ route: string; after?: () => Promise<void> } | string> {
  const p = parseProject(text);
  if (typeof p === 'string') return p;
  setImageScope(scopeOf(p.area));
  const images: Record<string, string> = {};
  for (const im of p.images) {
    const id = im.dataUrl ? await importImage(im.id, im.name, im.dataUrl) : im.id;
    if (id !== im.id) images[im.id] = id;
    if (im.edit !== undefined) setEdit(id, im.edit ?? null);
  }
  const fonts: Record<string, string> = {};
  for (const f of p.fonts) {
    try {
      const id = await importFont(f.name, fromBase64(f.data));
      if (id !== f.id) fonts[f.id] = id;
    } catch {
      /* a broken font: the text falls back to the default */
    }
  }
  remapProject(p, images, fonts);
  // the part keeps its id (Kramuri updates its design)
  const keepId = () => setProjectId(idKey(p.area, p.special?.route), p.id);
  if (p.area === 'editor') {
    loadDesign(p.design!, p.template);
    keepId();
    return { route: '#/editor' };
  }
  if (p.area === 'schachtel') {
    loadBoxState(p.box!);
    keepId();
    return { route: '#/schachtel' };
  }
  if (p.area === 'spezial') {
    setSpecialPart(p.special!.route, p.special!.part);
    keepId();
    return { route: `#/spezial/${p.special!.route}` };
  }
  // after loading: choosing the image starts a new part (and id)
  return {
    route: '#/ausstecher',
    after: async () => {
      await loadCookieState(p.cookie!);
      keepId();
    },
  };
}
