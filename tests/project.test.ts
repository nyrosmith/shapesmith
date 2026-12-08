// Project files: what is embedded, what is checked when opening, how ids follow an import.
import { describe, expect, it } from 'vitest';
import { newProjectId, parseProject, projectFileName, remapProject, usedFonts, usedImages, PROJECT_FORMAT, PROJECT_VERSION, type ProjectFile } from '../src/core/project';
import type { Design } from '../src/core/design';
import { defaultBox } from '../src/core/box';

const design: Design = {
  title: 'Anhänger',
  frame: false,
  thickness: 3.5,
  objects: [
    { id: 't', type: 'text', text: 'Anna', font: 'own:Meine', spacing: 0, align: 'center', size: 14, x: 0, y: 0, rot: 0 },
    { id: 'i', type: 'image', image: 'img:abc', name: 'Logo', h: 20, x: 0, y: 0, rot: 0 },
    { id: 's', type: 'shape', shape: 'symbol', image: 'symbol:herz', w: 40, h: 0, x: 0, y: 0, rot: 0, op: 'add' },
  ],
};
const file = (over: Partial<ProjectFile> = {}): ProjectFile => ({ format: PROJECT_FORMAT, version: PROJECT_VERSION, area: 'editor', id: 'p1', name: 'Anhänger Anna', saved: '2026-10-10', template: 'name', design: structuredClone(design), images: [], fonts: [], ...over });

describe('project files', () => {
  it('lists the images and fonts a design uses', () => {
    expect(usedImages(file())).toEqual(['img:abc', 'symbol:herz']);
    expect(usedFonts(file())).toEqual(['own:Meine']);
  });

  it('reads a saved project back as it was', () => {
    const p = parseProject(JSON.stringify(file()));
    expect(typeof p).toBe('object');
    expect((p as ProjectFile).design).toEqual(design);
  });

  it('refuses what is not a project, newer versions and incomplete files', () => {
    expect(parseProject('kein json')).toMatch(/kein shapesmith-Projekt/);
    expect(parseProject(JSON.stringify({ format: 'other' }))).toMatch(/kein shapesmith-Projekt/);
    expect(parseProject(JSON.stringify(file({ version: PROJECT_VERSION + 1 })))).toMatch(/neueren Version/);
    expect(parseProject(JSON.stringify(file({ design: undefined })))).toMatch(/unvollständig/);
    expect(parseProject(JSON.stringify(file({ area: 'ausstecher', design: undefined })))).toMatch(/unvollständig/);
  });

  it('ids that change on import (picture already there, font registered) are followed', () => {
    const p = file();
    remapProject(p, { 'img:abc': 'img:xyz' }, { 'own:Meine': 'own:Meine 2' });
    const [t, i, s] = p.design!.objects;
    expect(t.type === 'text' && t.font).toBe('own:Meine 2');
    expect(i.type === 'image' && i.image).toBe('img:xyz');
    expect(s.type === 'shape' && s.image).toBe('symbol:herz');
  });

  it('file names', () => {
    expect(projectFileName('Anhänger Anna')).toBe('Anhaenger_Anna.shapesmith.json');
    expect(projectFileName('Zoë & Jürgen')).toBe('Zoe_Juergen.shapesmith.json');
    expect(projectFileName('  ')).toBe('projekt.shapesmith.json');
  });
  it('laser box: engraving image and font are used, ids follow, incomplete files are refused', () => {
    const box = {
      spec: { ...defaultBox, lid: 'cap' as const },
      faces: { deckel: { objects: [{ id: 't', type: 'text' as const, text: 'Lena', font: 'own:Meine', spacing: 0, align: 'center' as const, size: 8, x: 0, y: 0, rot: 0 }, { id: 'i', type: 'image' as const, image: 'img:abc', name: 'Logo', h: 20, x: 0, y: 0, rot: 0 }] } },
    };
    const p = file({ area: 'schachtel', design: undefined, template: undefined, box });
    expect(usedImages(p)).toEqual(['img:abc']);
    expect(usedFonts(p)).toEqual(['own:Meine']);
    const parsed = parseProject(JSON.stringify(p));
    expect(typeof parsed).not.toBe('string');
    remapProject(parsed as ProjectFile, { 'img:abc': 'img:new' }, { 'own:Meine': 'own:Meine2' });
    expect((parsed as ProjectFile).box!.faces!.deckel.objects).toMatchObject([{ font: 'own:Meine2' }, { image: 'img:new' }]);
    expect(parseProject(JSON.stringify({ ...p, box: undefined }))).toContain('unvollständig');
  });
});

describe('project id', () => {
  it('is a UUID, also without crypto.randomUUID (plain-http LAN host)', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(newProjectId()).toMatch(uuid);
    const orig = crypto.randomUUID;
    try {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
      const a = newProjectId();
      expect(a).toMatch(uuid);
      expect(newProjectId()).not.toBe(a);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: orig, configurable: true });
    }
  });
});
