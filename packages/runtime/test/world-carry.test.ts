import { expect, it } from 'vitest';
import { rigidAdapter, type RigidConfig } from '../src/world/rigid.js';
import { anchorFrame } from '../src/world/interact.js';

const DT = 1 / 60;
const world: RigidConfig = { bodies: [
  { id: 'floor', mode: 'static', shape: { kind: 'box', half: [2, 0.1, 2] }, position: [0, -0.1, 0] },
  { id: 'block', mode: 'dynamic', mass: 1, shape: { kind: 'box', half: [0.1, 0.1, 0.1] }, position: [0, 0.1, 0] },
] };
const make = (): ReturnType<typeof rigidAdapter> => { const a = rigidAdapter(world); a.prepare(10); a.initialize({}); return a; };
const carry = (x: number, y: number): Record<string, number> => ({ 'block.hold': 1, 'block.px': x, 'block.py': y, 'block.pz': 0 });

it('moves a held body with its target, then lets it fall with the carry velocity', () => {
  const a = make();
  for (let i = 1; i <= 60; i++) a.step!(DT, carry(i * DT, 0.1 + i * DT));
  expect(a.evaluateAt(0).block!.px).toBeCloseTo(1, 9);
  expect(a.evaluateAt(0).block!.py).toBeCloseTo(1.1, 9); // gravity does not act while held
  a.step!(DT, {});
  expect(a.evaluateAt(0).block!.px).toBeCloseTo(1 + DT, 9); // keeps 1 m/s sideways after release
  for (let i = 0; i < 240; i++) a.step!(DT, {});
  expect(a.evaluateAt(0).block!.py).toBeCloseTo(0.1, 3);
});

it('keeps the held state across a snapshot and refuses a target faster than maxSpeed', () => {
  const a = make();
  for (let i = 1; i <= 10; i++) a.step!(DT, carry(0, 0.1 + i * 0.01));
  const snapshot = a.snapshot!();
  a.step!(DT, {});
  const released = a.evaluateAt(0).block!.py;
  a.restore!(snapshot);
  a.step!(DT, {});
  expect(a.evaluateAt(0).block!.py).toBe(released);
  expect(() => a.step!(DT, carry(100, 0.1))).toThrow(/maxSpeed/);
});

it('follows a path anchor linearly and holds its ends', () => {
  const anchor = { kind: 'path' as const, rot: [0, 0, 0, 1] as [number, number, number, number], keys: [[10, [0, 0, 0]], [20, [1, 2, 3]]] as [number, [number, number, number]][] };
  expect(anchorFrame(anchor, 0).pos).toEqual([0, 0, 0]);
  expect(anchorFrame(anchor, 15).pos).toEqual([0.5, 1, 1.5]);
  expect(anchorFrame(anchor, 99).pos).toEqual([1, 2, 3]);
});
