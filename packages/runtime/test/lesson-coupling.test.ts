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

it('turns a quaternion back into the lesson angles', () => {
  const q = quatFromEulerTenths([300, -450, 1200]);
  const back = eulerTenths({ qx: q[0], qy: q[1], qz: q[2], qw: q[3] });
  [300, -450, 1200].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6));
});
