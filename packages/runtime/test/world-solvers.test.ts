import { describe, expect, it } from 'vitest';
import { rigidAdapter, validateRigidConfig, type RigidConfig } from '../src/world/rigid.js';
import { clothAdapter, validateClothConfig, type ClothConfig } from '../src/world/cloth.js';

const DT = 1 / 60;

describe('I04 bounded rigid solver', () => {
  const run = (config: RigidConfig, steps: number) => {
    const a = rigidAdapter(config); a.prepare(10); a.initialize({});
    for (let i = 0; i < steps; i++) a.step!(DT, {});
    return a;
  };
  it('matches free fall and rests a dropped block on the floor with one contact', () => {
    const fall = run({ bodies: [{ id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.5 }, position: [0, 10, 0] }] }, 60);
    expect(fall.evaluateAt(0).ball!.py).toBeCloseTo(10 - 9.81 / 2, 5);
    const drop = run({ bodies: [{ id: 'floor', mode: 'static', shape: { kind: 'box', half: [5, 0.5, 5] }, position: [0, -0.5, 0] },
      { id: 'block', mode: 'dynamic', mass: 1, shape: { kind: 'box', half: [0.25, 0.25, 0.25] }, position: [0, 2, 0], restitution: 0 }] }, 180);
    expect(drop.evaluateAt(0).block!.py).toBeCloseTo(0.25, 5);
    expect(drop.events().filter((e) => e.type === 'contact-begin')).toHaveLength(1);
  });
  it('refuses an invalid body before allocation', () => {
    expect(validateRigidConfig({ bodies: [{ id: 'bad', mode: 'dynamic', mass: -1, shape: { kind: 'sphere', radius: 0.5 }, position: [0, 0, 0] }] })).not.toEqual([]);
  });
});

describe('I09 bounded cloth', () => {
  const config: ClothConfig = { meshId: 'cloth.test', nx: 6, ny: 6, width: 1, depth: 1, origin: [-0.5, 1, -0.5], substeps: 4, iterations: 4, pins: [{ id: 'l', u: 0, v: 0 }, { id: 'r', u: 1, v: 0 }] };
  const run = () => {
    const a = clothAdapter(config); a.prepare(1000); a.initialize({});
    for (let i = 0; i < 120; i++) a.step!(DT, { 'pin.l.px': -0.4, 'pin.l.py': 1, 'pin.l.pz': -0.5 });
    return a;
  };
  it('brings a pinned corner to its target, sags, stays finite and replays exactly', () => {
    const a = run(), b = run();
    const p = a.sample().positions;
    expect(p[0]).toBeCloseTo(-0.4, 5);
    expect(p[1]).toBeCloseTo(1, 5);
    expect(p.every(Number.isFinite)).toBe(true);
    expect(p[p.length - 2]!).toBeLessThan(0.9); // the free far corner has fallen below the 1 m rest plane
    expect(Array.from(b.sample().positions)).toEqual(Array.from(p));
  });
  it('refuses a grid over budget before allocation', () => {
    expect(validateClothConfig({ ...config, nx: 100 })).not.toEqual([]);
    expect(() => clothAdapter({ ...config, nx: 100 })).toThrow(/rejected/);
  });
});
