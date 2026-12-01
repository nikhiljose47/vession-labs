import { describe, expect, it } from 'vitest';
import { primitive3d } from '../src/render/primitive3d.js';
import type { ElementSpec } from '../src/render/elements.js';

/** Pseudo-3D solids: dashed hidden edges, depth-correct visibility and a stable, bounded element tree. */
const BOX = [0, 0, 300, 300];
const paths = (spec: ElementSpec) => (spec.children ?? []).filter((c) => c.tag === 'path');
const segments = (d: string): number => (d.match(/L/g) ?? []).length;
const dashed = (spec: ElementSpec) => paths(spec).find((p) => p.attrs['stroke-dasharray'] !== undefined);
const solidPath = (spec: ElementSpec) => paths(spec).find((p) => p.attrs['stroke-dasharray'] === undefined);

describe('cube and cuboid', () => {
  it('shows 9 edges solid and 3 dashed from the standard view (3 faces visible)', () => {
    const cube = primitive3d([...BOX, 1, [100]], [350, 250]);
    expect(segments(solidPath(cube)!.attrs['d'] as string)).toBe(9);
    expect(segments(dashed(cube)!.attrs['d'] as string)).toBe(3);
  });

  it('shows only the front square solid from the straight-on view; the other 8 edges are hidden', () => {
    const cube = primitive3d([...BOX, 1, [100]], [0, 0]);
    expect(segments(solidPath(cube)!.attrs['d'] as string)).toBe(4);
    expect(segments(dashed(cube)!.attrs['d'] as string)).toBe(8);
  });

  it('draws a cuboid from three dimensions without changing the edge count', () => {
    const box = primitive3d([...BOX, 1, [160, 80, 60]], [350, 250]);
    expect(segments(solidPath(box)!.attrs['d'] as string) + segments(dashed(box)!.attrs['d'] as string)).toBe(12);
    expect(box.attrs['aria-label']).toMatch(/Cuboid/);
  });

  it('turning by a full circle gives the same picture', () => {
    const a = JSON.stringify(primitive3d([...BOX, 1, [100]], [350, 250]));
    const b = JSON.stringify(primitive3d([...BOX, 1, [100]], [3950, 250]));
    expect(b).toBe(a);
  });
});

describe('pyramid, cylinder, cone and sphere', () => {
  it('a square pyramid has 8 edges in total', () => {
    const p = primitive3d([...BOX, 7, [120, 140]], [350, 250]);
    expect(segments(solidPath(p)!.attrs['d'] as string) + segments(dashed(p)!.attrs['d'] as string)).toBe(8);
  });

  it('a cylinder seen from above hides only the back of its lower rim', () => {
    const c = primitive3d([...BOX, 3, [60, 120]], [0, 300]);
    expect(dashed(c)).toBeDefined();
    expect(solidPath(c)).toBeDefined();
  });

  it('a cone draws its visible base arc plus two silhouette generators', () => {
    const cone = primitive3d([...BOX, 4, [60, 120]], [0, 300]);
    expect(segments(solidPath(cone)!.attrs['d'] as string)).toBeGreaterThanOrEqual(24);
  });

  it('a sphere keeps a circular outline whatever the turn, and marked points move with it', () => {
    const a = primitive3d([...BOX, 2, [100]], [0, 200]);
    const b = primitive3d([...BOX, 2, [100]], [900, 200]);
    const outline = (s: ElementSpec) => (s.children ?? []).find((c) => c.tag === 'circle' && c.attrs['fill'] === '#fff');
    expect(outline(a)!.attrs).toEqual(outline(b)!.attrs);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('leaves molecules and approved models on the original wireframe path', () => {
    const m = primitive3d([...BOX, 5, [[[0, 0, 0, 1]], []]], [0, 0]);
    expect(m.attrs['aria-label']).toMatch(/projected wireframe/);
  });

  it('is deterministic and tolerant of bad parameters', () => {
    expect(JSON.stringify(primitive3d([...BOX, 1, [100]], [10, 20]))).toBe(JSON.stringify(primitive3d([...BOX, 1, [100]], [10, 20])));
    expect(() => primitive3d([...BOX, 2, []], [0, 0])).not.toThrow();
    expect(() => primitive3d([...BOX, 3, [Number.NaN]], [0, 0])).not.toThrow();
  });
});
