// Transforming several objects at once (selection, group): pure functions of the editor model.
import { describe, expect, it } from 'vitest';
import { canStretch, rotateObjects, scaleObjects, type DesignObj } from '../src/core/design';

const text = (x: number, y: number, size = 10): DesignObj => ({ id: 't', type: 'text', text: 'Anna', font: 'pacifico', spacing: 0, align: 'center', size, x, y, rot: 0, fit: true });
const rect = (x: number, y: number, rot = 0): DesignObj => ({ id: 's', type: 'shape', shape: 'rect', w: 40, h: 20, x, y, rot, op: 'add' });
const hole = (x: number, y: number): DesignObj => ({ id: 'h', type: 'shape', shape: 'ellipse', w: 6, h: 6, x, y, rot: 0, op: 'cut', side: 'left' });
const ring = (x: number, y: number): DesignObj => ({ id: 'r', type: 'ring', d: 6, x, y, rot: 0, side: 'left' });
const contour = (): DesignObj => ({ id: 'c', type: 'shape', shape: 'contour', auto: true, w: 1, h: 1, x: 0, y: 0, rot: 0, op: 'add' });
const run = (objs: DesignObj[], f: (o: DesignObj[], orig: DesignObj[]) => void) => {
  const orig = structuredClone(objs);
  f(objs, orig);
  return objs;
};

describe('transforming a selection', () => {
  it('scales text size and positions about the anchor; holes and rings only move', () => {
    const [t, h, r] = run([text(10, 0), hole(-20, 0), ring(-30, 0)], (o, q) => scaleObjects(o, q, 0, 0, 2, 2));
    expect(t).toMatchObject({ x: 20, y: 0, size: 20, fit: false });
    expect(h).toMatchObject({ x: -40, w: 6, h: 6, side: undefined });
    expect(r).toMatchObject({ x: -60, d: 6, side: undefined });
  });
  it('stretches straight shapes in their own axes (turned by 90°: swapped)', () => {
    const [a, b] = run([rect(0, 0), rect(0, 0, 90)], (o, q) => scaleObjects(o, q, 0, 0, 2, 1));
    expect(a).toMatchObject({ w: 80, h: 20 });
    expect(b).toMatchObject({ w: 40, h: 40 });
  });
  it('leaves what follows the content alone', () => {
    const [c] = run([contour()], (o, q) => scaleObjects(o, q, 5, 5, 3, 3));
    expect(c).toMatchObject({ x: 0, y: 0, w: 1, auto: true });
  });
  it('stretching only for straight shapes (and holes, rings, contour)', () => {
    expect(canStretch([rect(0, 0), rect(5, 5, 270), hole(0, 0), ring(0, 0), contour()])).toBe(true);
    expect(canStretch([rect(0, 0), text(0, 0)])).toBe(false);
    expect(canStretch([rect(0, 0, 30)])).toBe(false);
  });
  it('rotates positions about the centre and turns the objects, not holes and rings', () => {
    const [t, h] = run([text(10, 0), hole(0, 10)], (o, q) => rotateObjects(o, q, 0, 0, 90));
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(10);
    expect(t.rot).toBe(90);
    expect(h.x).toBeCloseTo(-10);
    expect(h.rot).toBe(0);
    const [u] = run([rect(0, 0, 170)], (o, q) => rotateObjects(o, q, 0, 0, 30));
    expect(u.rot).toBe(-160);
  });
});
