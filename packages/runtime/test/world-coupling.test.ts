import { expect, it } from 'vitest';
import { ADAPTER_INTERFACE_VERSION, type FamilyAdapter } from '../src/world/contract.js';
import { IDENTITY, WorldCoordinator, WorldGraph, type CoordinatorConfig, type WorldEvent } from '../src/world/coordinator.js';
import { createCouplingWorld, type CouplingSpec } from '../src/world/coupling.js';
import { clothAdapter, type ClothConfig } from '../src/world/cloth.js';

/** A stateful test adapter: each step adds the input `v` to a position, so any change of history shows in the state. */
function counter(id = 'rigid.counter', node = 'body', active: (steps: number) => boolean = () => true): FamilyAdapter {
  let x = 0; let n = 0;
  const world = () => (active(n) ? { [node]: { ...IDENTITY, px: x } } : {});
  return {
    descriptor: { adapterId: id, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, family: 'rigid', requiredCapabilities: [], representations: ['vector'], mode: 'fixed-step', deterministic: true, estimatedCostMs: 0, supported: true, devices: ['desktop'] },
    prepare() {}, initialize() { x = 0; n = 0; }, reset() { x = 0; n = 0; }, dispose() {}, negotiate: () => 'vector',
    evaluateAt: world,
    step: (_dt, input) => { n++; x += input.v ?? 0; return { world: world(), intents: [] }; },
    snapshot: () => ({ adapterId: id, version: 1, tick: n, state: { x } }),
    restore: (s) => { n = s.tick; x = s.state.x as number; },
  };
}
const make = (extra: Partial<CoordinatorConfig> = {}): WorldCoordinator => {
  const c = new WorldCoordinator({ adapters: [counter()], graph: WorldGraph.from([{ id: 'body', kind: 'object', local: IDENTITY }]), ownership: [['body', 'pose', 'rigid.counter']], ticksPerSecond: 10, maxReplayTicks: 1000, ...extra });
  c.start(); return c;
};
const run = (c: WorldCoordinator, to: number): number => { while (c.tick < to) c.advance(Math.min(to, c.tick + 8)); return c.committed.body!.px; };
const input = (tick: number, v: number, origin?: 'authored'): WorldEvent => ({ tick, type: 'input', adapterId: 'rigid.counter', values: { v }, ...(origin ? { origin } : {}) });

it('keeps history on a seek and forks it only when a new user input is accepted', () => {
  const c = make();
  c.post(input(5, 1)); c.post(input(20, 3));
  c.post(input(25, 0, 'authored'));
  const end = run(c, 30);
  c.seek(10); expect(run(c, 30)).toBe(end); // seeking alone changes nothing
  c.seek(10); c.post(input(12, 2));
  // old user input at 20 is gone, the authored event at 25 still applies
  const expected = (11 - 4) * 1 + (25 - 12) * 2;
  expect(run(c, 30)).toBe(expected);
  c.seek(0); expect(run(c, 30)).toBe(expected);
});

it('orders one tick as authored then user, and keeps two inputs of the same branch', () => {
  const c = make();
  c.post(input(2, 7)); c.post(input(2, 1, 'authored'));
  expect(run(c, 2)).toBe(7);
  c.post(input(3, 4)); c.post(input(3, 5));
  expect(c.advance(3).body!.px).toBe(12);
});

it('accepts a snapshot after later inputs and rejects one whose past differs', () => {
  const c = make(); c.post(input(2, 1)); run(c, 10);
  const snap = c.exportState();
  c.post(input(15, 2)); expect(() => c.restore(snap)).not.toThrow();
  const other = make(); other.post(input(2, 9)); run(other, 10);
  expect(() => other.restore(snap)).toThrow(/event history differs/);
});

it('bounds checkpoints, keeps tick 0 and still reconstructs any tick', () => {
  const c = make({ maxCheckpoints: 4, maxReplayTicks: 60 }); c.post(input(1, 1)); run(c, 200);
  expect(c.checkpointCount).toBe(4);
  expect(c.seek(0).body!.px).toBe(0);
  expect(run(c, 40)).toBe(40);
});

it('hands ownership over once, checkpoints there, and replays it', () => {
  const a = counter('rigid.a', 'body', (n) => n < 5); const b = counter('rigid.b', 'body', (n) => n >= 5);
  const c = new WorldCoordinator({ adapters: [a, b], graph: WorldGraph.from([{ id: 'body', kind: 'object', local: IDENTITY }]), ownership: [['body', 'pose', 'rigid.a']], ticksPerSecond: 100 });
  c.start(); c.post({ tick: 4, type: 'transfer', id: 'body', field: 'pose', from: 'rigid.a', to: 'rigid.b' });
  c.advance(8);
  expect(c.ownerOf('body', 'pose')).toBe('rigid.b');
  expect(c.checkpointCount).toBe(2);
  c.seek(2); expect(c.ownerOf('body', 'pose')).toBe('rigid.a');
  c.seek(8); expect(c.ownerOf('body', 'pose')).toBe('rigid.b');
});

const arm: CouplingSpec['articulated'] = {
  rig: { id: 'r', revision: 1, bones: [
    { id: 'upper', pos: [0, 1, 0], limit: { kind: 'ball', maxAngle: 3.1 } },
    { id: 'lower', parent: 'upper', pos: [0.4, 0, 0], limit: { kind: 'ball', maxAngle: 3.1 } },
  ], effectors: [{ id: 'grip', bone: 'lower', offset: [0.4, 0, 0], kind: 'grip' }] },
  arms: [{ upper: 'upper', lower: 'lower', effector: 'grip', pole: [0, -1, 0], flex: [0, 2.9], follow: 'ball' }],
};
const rigid: CouplingSpec['rigid'] = { gravity: [0, 0, 0], bodies: [{ id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.05 }, position: [0.3, 0.8, 0.2], velocity: [0.1, 0, 0] }] };
const sheet = (): ClothConfig => ({ meshId: 'sheet', coupling: 'world', nx: 4, ny: 4, width: 0.3, depth: 0.3, origin: [0.2, 0.8, 0.1], pins: [{ id: 'hand', u: 0, v: 0, follow: 'r.grip' }, { id: 'ball', u: 1, v: 0, follow: 'ball' }] });

it('builds A+B and A+B+C from data alone and replays them exactly', () => {
  const ab = createCouplingWorld({ format: 'vession.coupling1', version: 1, rigid, articulated: arm });
  const first = ab.sync(8);
  expect(first['r.grip']!.px).toBeCloseTo(first.ball!.px, 3);
  ab.sync(30); expect(ab.sync(8)).toEqual(first);

  const abc = createCouplingWorld({ format: 'vession.coupling1', version: 1, rigid, articulated: arm }, { adapter: clothAdapter(sheet()), asset: 1 });
  abc.sync(6); const verts = Array.from(abc.deformation!.sample(1, 6)!.positions);
  abc.sync(20); expect(Array.from(abc.deformation!.sample(1, 6)!.positions)).toEqual(verts);
  expect(abc.dependencies.map((d) => d.to)).toEqual(['articulated.r', expect.any(String), expect.any(String)]);
});

it('refuses a missing target and an unknown key', () => {
  expect(() => createCouplingWorld({ format: 'vession.coupling1', version: 1, articulated: arm })).toThrow(/not a rigid body/);
  expect(() => createCouplingWorld({ format: 'vession.coupling1', version: 1, rigid, script: 'x' } as never)).toThrow(/unknown key/);
  expect(() => createCouplingWorld({ format: 'vession.coupling1', version: 1, rigid: { ...rigid!, bodies: [{ ...rigid!.bodies[0]!, spin: 1 } as never] } })).toThrow(/unknown key spin/);
});
