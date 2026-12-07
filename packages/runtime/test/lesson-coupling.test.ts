import { expect, it } from 'vitest';
import { SpatialGenerator, SpatialTrackOp } from '@vession/protocol';
import type { SpatialObjectState, SpatialState } from '../src/state.js';
import { LessonCoupling, eulerTenths, parseCouplingAsset } from '../src/coupling/index.js';
import { quatFromEulerTenths } from '../src/spatial/math.js';
import { LiveParticleRegistry } from '../src/particles/registry.js';
import { parseParticlesSpec } from '../src/particles/spec.js';

const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const declaration = (extra: object = {}): object => ({
  format: 'vession.coupling1', version: 1,
  rigid: { bodies: [{ id: 'block', mode: 'kinematic', shape: { kind: 'box', half: [0.1, 0.1, 0.1] }, position: [0, 1, 0] }] },
  events: [{ tick: 1, values: { 'block.px': 0.1 } }, { tick: 2, values: { 'block.px': 0.2 } }],
  bind: [{ object: 0, id: 'block' }], ...extra,
});
const object = (id: number, over: Partial<SpatialObjectState> = {}): SpatialObjectState => ({ id, generator: SpatialGenerator.BOX, generatorVersion: 1, params: [1, 1, 1], parent: 0, order: id, position: [0, 0, 0], rotationTenths: [0, 0, 0], scale: [1000, 1000, 1000], visible: true, ...over });
const scene = (objects: SpatialObjectState[]): SpatialState => ({ camera: null, labels: [], objects: new Map(objects.map((o) => [o.id, o])), tracks: [{ targetId: 1, op: SpatialTrackOp.MOVE, startTick: 0, durationTicks: 5, params: [0, 0, 0] }, { targetId: 2, op: SpatialTrackOp.MOVE, startTick: 0, durationTicks: 5, params: [0, 0, 0] }] });

it('refuses a malformed declaration and a bind to nothing', () => {
  expect(() => parseCouplingAsset(encode(declaration({ bind: [] })))).toThrow(/bind needs/);
  expect(() => parseCouplingAsset(encode(declaration({ bind: [{ object: 0, id: 'block' }, { object: 0, id: 'block' }] })))).toThrow(/unique/);
  expect(() => new LessonCoupling(parseCouplingAsset(encode(declaration({ url: 'x' }))), { durationTicks: 10 })).toThrow(/unknown key/);
  expect(() => new LessonCoupling(parseCouplingAsset(encode(declaration({ bind: [{ object: 0, id: 'ghost' }] }))), { durationTicks: 10 })).toThrow(/no adapter writes/);
});

it('is the only writer of a bound object, leaves the others alone and replays exactly', () => {
  const live = new LessonCoupling(parseCouplingAsset(encode(declaration())), { durationTicks: 10 });
  const authored = scene([object(1), object(2)]);
  const posed = live.apply(authored, 2);
  expect(posed.objects.get(1)!.position[0]).toBeCloseTo(0.2e6, 0);
  expect(posed.objects.get(2)).toBe(authored.objects.get(2));
  expect(posed.tracks.map((t) => t.targetId)).toEqual([2]);
  expect(authored.objects.get(1)!.position).toEqual([0, 0, 0]);
  expect(live.apply(authored, 1.5).objects.get(1)!.position[0]).toBeCloseTo(0.15e6, 0);
  live.apply(authored, 10);
  expect(live.apply(authored, 2).objects.get(1)!.position).toEqual(posed.objects.get(1)!.position);
});

it('refuses a bound child', () => {
  const asset = parseCouplingAsset(encode(declaration()));
  expect(() => new LessonCoupling(asset, { durationTicks: 10 }).apply(scene([object(1, { parent: 2 })]), 0)).toThrow(/root/);
});

it('drives a live emitter riding a coupled object, the same after seeking back', () => {
  const world = new LessonCoupling(parseCouplingAsset(encode(declaration())), { durationTicks: 10 });
  const anchor = object(2, { generator: SpatialGenerator.MODEL, generatorVersion: 4, params: [7, 1, 1], parent: 1 });
  const authored: SpatialState = { camera: null, labels: [], tracks: [], objects: new Map([[1, object(1)], [2, anchor]]) };
  const particles = new LiveParticleRegistry();
  particles.bind(7, parseParticlesSpec(encode({ format: 'vession.particles1', emitters: [{ id: 'jet', effect: 'spray', seed: 4 }] })));
  const draw = (tick: number): number[] => {
    const posed = world.apply(authored, tick);
    particles.setScene(posed, 1, tick, (t) => world.posesAt(posed, t));
    return particles.groupsAt(tick)[0]!.particles.map((p) => p.position[1]);
  };
  const early = draw(4);
  draw(9);
  expect(draw(4)).toEqual(early);
  // the block sits at y = 1 m only in the coupled world; the authored object is at the origin
  expect(Math.max(...early)).toBeGreaterThan(0.9);
});

/** One right arm with the demo figure's shoulder position and segment lengths. */
const RIG = { id: 'h', revision: 1, representation: 'rigid-links', requiredRoles: [], bones: [
  { id: 'chest', pos: [-0.2, 1.47, 0] },
  { id: 'upperArmR', parent: 'chest', pos: [0, 0, 0], limit: { kind: 'ball', maxAngle: 2.6 } },
  { id: 'forearmR', parent: 'upperArmR', pos: [-0.28, 0, 0], limit: { kind: 'hinge', axis: [0, 1, 0], min: 0, max: 2.5 } },
], effectors: [{ id: 'gripR', bone: 'forearmR', offset: [-0.34, 0, 0], kind: 'grip' }] };
const valve = (arm: object = { onUnreachable: 'release' }, inputs: object[] = [{ key: 'handle.angle', min: -0.5, max: 2.6 }]): object => ({
  format: 'vession.coupling1', version: 1,
  rigid: { bodies: [], hinges: [{ id: 'handle', shape: { kind: 'box', half: [0.04, 0.04, 0.04] }, mass: 0.5, pivot: [-0.12, 1.1, 0.62], axis: [0, 1, 0], offset: [-0.18, 0, -0.27], limits: [-0.5, 2.6] }] },
  articulated: { rig: RIG, arms: [{ upper: 'upperArmR', lower: 'forearmR', effector: 'gripR', pole: [-0.4, -1, -0.2], flex: [0, 2.5], follow: 'handle', ...arm }] },
  inputs, bind: [{ object: 0, id: 'handle', rotate: true }, { object: 1, id: 'h.gripR' }],
});
const make = (d: object): LessonCoupling => new LessonCoupling(parseCouplingAsset(encode(d)), { durationTicks: 60 });
const hand = (w: LessonCoupling, tick: number): number[] => [...w.apply(scene([object(1), object(2)]), tick).objects.get(2)!.position];

it('takes only declared, bounded inputs', () => {
  expect(() => make(valve({}, [{ key: 'handle.torque', min: 0, max: 1 }]))).toThrow(/only a hinge angle/);
  expect(() => make(valve({}, [{ key: 'handle.angle', min: -1, max: 1 }]))).toThrow(/inside/);
  const w = make(valve());
  expect(w.inputs()).toEqual([{ key: 'handle.angle', min: -0.5, max: 2.6 }]);
  expect(w.input('handle.angle', 3).ok).toBe(false);
  expect(w.input('handle.px', 0).ok).toBe(false);
});

it('releases an unreachable arm once, recovers it to rest, never re-grips and replays exactly', () => {
  const w = make(valve());
  hand(w, 5);
  expect(w.input('handle.angle', 2.2)).toEqual({ ok: true });
  const late = hand(w, 55);
  const [release] = w.releasesAt(55);
  expect(release!.effector).toBe('gripR');
  expect(w.releasesAt(release!.tick - 1)).toEqual([]);
  const at = release!.tick;
  const step = (a: number[], b: number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
  for (let t = at - 1; t < at + 12; t++) expect(step(hand(w, t), hand(w, t + 1))).toBeLessThan(0.15e6); // no jump
  expect(hand(w, 55)).toEqual(late);
  // turning the handle back does not make the hand grip again
  hand(w, 40);
  expect(w.input('handle.angle', 0)).toEqual({ ok: true });
  expect(hand(w, 58)).toEqual(late);
  expect(w.error).toBeNull();
  // without the release policy the same turn stops the world, as before
  const stop = make(valve({}));
  stop.input('handle.angle', 2.2);
  hand(stop, 5);
  stop.input('handle.angle', 2.2);
  hand(stop, 55);
  expect(stop.error).toMatch(/cannot reach/);
});

it('turns a quaternion back into the lesson angles', () => {
  const q = quatFromEulerTenths([300, -450, 1200]);
  const back = eulerTenths({ qx: q[0], qy: q[1], qz: q[2], qw: q[3] });
  [300, -450, 1200].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6));
});
