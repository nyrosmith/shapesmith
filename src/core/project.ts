// Project files (<name>.shapesmith.json): a part saved to be changed later.
// Own images and own fonts are embedded, so the file is complete on its own; examples, symbols and
// the embedded fonts are referenced by their id. Pure data – reading and writing the parts of the
// app is done by the caller (src/ui/project.ts).
import type { Design, DesignObj } from './design';
import type { ImageEdit } from './imageEdit';
import type { LetterPart } from './lettering';
import type { Params } from './params';
import type { BoxSpec } from './box';

export const PROJECT_FORMAT = 'shapesmith';
export const PROJECT_VERSION = 1;

export interface ProjectImage {
  id: string;
  name: string;
  /** own images only: the picture itself */
  dataUrl?: string;
  /** cropped, turned, colours removed … (also for examples) */
  edit?: ImageEdit | null;
}
export interface ProjectFont {
  id: string;
  name: string;
  /** the font file, base64 */
  data: string;
}

export type ProjectArea = 'editor' | 'ausstecher' | 'spezial' | 'schachtel';
export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: number;
  area: ProjectArea;
  /** stable id of the part across saves: Kramuri updates the same design */
  id: string;
  /** what it is called (file name, title) */
  name: string;
  saved: string; // ISO date
  /** editor: the template it started from and the design */
  template?: string;
  design?: Design;
  /** special template: its route (kachel, gelenk) and part */
  special?: { route: string; part: LetterPart };
  /** cookie cutter: the image and the settings */
  cookie?: { image: string; params: Partial<Params> };
  /** laser box: the box and the design of each piece */
  box?: { spec: BoxSpec; faces: Record<string, { objects: DesignObj[] }> };
  images: ProjectImage[];
  fonts: ProjectFont[];
}

/** a new project id; crypto.randomUUID exists only in secure contexts (not on a plain-http LAN host) */
export function newProjectId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** the editor objects of a project: the design, or the designs of the box pieces */
const objectsOf = (p: Pick<ProjectFile, 'design' | 'box'>): DesignObj[] => [...(p.design?.objects ?? []), ...Object.values(p.box?.faces ?? {}).flatMap((f) => f.objects)];

/** the ids of the images a project uses */
export function usedImages(p: Pick<ProjectFile, 'design' | 'special' | 'cookie' | 'box'>): string[] {
  const ids = new Set<string>();
  for (const o of objectsOf(p)) if ((o.type === 'image' || o.type === 'shape') && o.image) ids.add(o.image);
  if (p.special?.part.image) ids.add(p.special.part.image);
  if (p.cookie?.image) ids.add(p.cookie.image);
  return [...ids];
}
/** the ids of the fonts a project uses */
export function usedFonts(p: Pick<ProjectFile, 'design' | 'special' | 'box'>): string[] {
  const ids = new Set<string>();
  for (const o of objectsOf(p)) if (o.type === 'text') ids.add(o.font);
  if (p.special) ids.add(p.special.part.font);
  return [...ids];
}

/** a file that was read: a project, or why not */
export function parseProject(text: string): ProjectFile | string {
  let p: ProjectFile;
  try {
    p = JSON.parse(text);
  } catch {
    return 'Die Datei ist kein shapesmith-Projekt (kein gültiges JSON).';
  }
  if (!p || p.format !== PROJECT_FORMAT) return 'Die Datei ist kein shapesmith-Projekt.';
  if (typeof p.version !== 'number' || p.version > PROJECT_VERSION) return 'Das Projekt stammt aus einer neueren Version von shapesmith.';
  if (typeof p.id !== 'string' || !p.id) return 'Das Projekt ist unvollständig (keine Kennung).';
  if (p.area === 'editor' && !Array.isArray(p.design?.objects)) return 'Das Projekt ist unvollständig (kein Entwurf).';
  if (p.area === 'ausstecher' && !p.cookie?.image) return 'Das Projekt ist unvollständig (kein Bild).';
  if (p.area === 'spezial' && !p.special?.part) return 'Das Projekt ist unvollständig.';
  if (p.area === 'schachtel' && !p.box?.spec) return 'Das Projekt ist unvollständig (keine Schachtel).';
  if (!['editor', 'ausstecher', 'spezial', 'schachtel'].includes(p.area)) return 'Unbekannter Bereich im Projekt.';
  p.images ??= [];
  p.fonts ??= [];
  return p;
}

/** image and font ids changed on import (the same picture already there, an id taken): follow them */
export function remapProject(p: ProjectFile, images: Record<string, string>, fonts: Record<string, string>) {
  const im = (id: string | undefined) => (id && images[id]) || id;
  const fo = (id: string) => fonts[id] ?? id;
  for (const o of p.design?.objects ?? []) {
    if (o.type === 'text') o.font = fo(o.font);
    if ((o.type === 'image' || o.type === 'shape') && o.image) o.image = im(o.image);
  }
  if (p.special) {
    p.special.part.font = fo(p.special.part.font);
    p.special.part.image = im(p.special.part.image);
  }
  if (p.cookie) p.cookie.image = im(p.cookie.image)!;
  for (const o of Object.values(p.box?.faces ?? {}).flatMap((f) => f.objects)) {
    if (o.type === 'text') o.font = fo(o.font);
    if ((o.type === 'image' || o.type === 'shape') && o.image) o.image = im(o.image);
  }
}

/** a name as a file name: ASCII only (ä → ae …), anything else becomes "_" */
export const fileSafe = (name: string, fallback = 'teil') =>
  name
    .trim()
    .replace(/[äöüÄÖÜß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' })[c]!)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || fallback;
/** file name for a project */
export const projectFileName = (name: string) => `${fileSafe(name, 'projekt')}.shapesmith.json`;
