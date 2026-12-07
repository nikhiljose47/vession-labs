import * as rapierModule from '@dimforge/rapier3d-deterministic-compat';
import { beforeAll, expect, it } from 'vitest';
import { SpatialGenerator, SpatialTrackOp } from '@vession/protocol';
import { LessonPhysics, initRapier, parsePhysicsAsset } from '../src/physics/index.js';
import type { SpatialObjectState, SpatialState } from '../src/state.js';

const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const declaration = (extra: object = {}): object => ({
  format: 'vession.physics1', version: 1,
  bodies: [
    { id: 'floor', mode: 'static', shape: { kind: 'box', half: [5, 0.5, 5] }, position: [0, -0.5, 0] },
    { id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.1 }, position: [0, 1, 0] },
  ],
  inputs: [{ key: 'ball.fx', min: -5, max: 5 }],
  bind: [{ object: 0, id: 'ball' }], ...extra,
});
const object = (id: number): SpatialObjectState => ({ id, generator: SpatialGenerator.BOX, generatorVersion: 1, params: [1, 1, 1], parent: 0, order: id, position: [0, 0, 0], rotationTenths: [0, 0, 0], scale: [1000, 1000, 1000], visible: true });
const move = (targetId: number) => ({ targetId, op: SpatialTrackOp.MOVE, startTick: 0, durationTicks: 5, params: [0, 0, 0] });
const scene = (): SpatialState => ({ camera: null, labels: [], objects: new Map([[1, object(1)], [2, object(2)]]), tracks: [move(1), move(2)] });

let rapier: Awaited<ReturnType<typeof initRapier>>;
beforeAll(async () => { rapier = await initRapier(rapierModule); });
const world = (): LessonPhysics => new LessonPhysics(parsePhysicsAsset(encode(declaration())), rapier, { durationTicks: 20 });

it('refuses what the format does not define', () => {
  expect(() => parsePhysicsAsset(encode(declaration({ extra: 1 })))).toThrow();
  expect(() => parsePhysicsAsset(encode(declaration({ bind: [{ object: 0, id: 'nothing' }] })))).toThrow(/does not move/);
  expect(() => parsePhysicsAsset(encode(declaration({ events: [{ tick: 0, set: { 'ghost.fx': 1 } }] })))).toThrow(/unknown input/);
  expect(() => parsePhysicsAsset(encode(declaration({ inputs: [{ key: 'ball.ix', min: 0, max: 1 }] })))).toThrow(/viewer input/);
  expect(() => parsePhysicsAsset(new Uint8Array(70_000))).toThrow(/64 KiB/);
});

it('replays the same states after a backward seek', () => {
  const w = world();
  const end = w.worldAt(20), middle = w.worldAt(7);
  expect(end['ball']!.py).toBeLessThan(0.5);
  w.worldAt(0);
  expect(w.worldAt(7)).toEqual(middle);
  expect(w.worldAt(20)).toEqual(end);
  w.dispose();
});

it('a viewer input changes the future, keeps the past and is bounded', () => {
  const w = world();
  const past = w.worldAt(5), future = w.worldAt(20);
  w.apply(scene(), 5);
  expect(w.input('ball.fy', 1).ok).toBe(false);
  expect(w.input('ball.fx', 50).ok).toBe(false);
  expect(w.input('ball.fx', 5)).toEqual({ ok: true });
  expect(w.worldAt(5)).toEqual(past);
  expect(w.worldAt(20)['ball']!.px).toBeGreaterThan(future['ball']!.px);
  w.dispose();
});

it('poses only bound objects and replaces only their recorded tracks', () => {
  const w = world(), before = scene();
  const after = w.apply(before, 20);
  expect(after.objects.get(1)!.position[1]).toBeLessThan(500_000);
  expect(after.objects.get(2)!.position).toEqual([0, 0, 0]);
  expect(after.tracks.map((t) => t.targetId)).toEqual([2]);
  expect(before.tracks).toHaveLength(2);
  w.dispose();
});
