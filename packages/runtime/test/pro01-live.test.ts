// Pro 0.1: the hinge angle input and signed valve opening (ADR 0123) and the cotton stretch cap (ADR 0124).
import * as rapierModule from '@dimforge/rapier3d-deterministic-compat';
import { beforeAll, expect, it } from 'vitest';
import { parseParticlesSpec } from '../src/particles/spec.js';
import { LessonPhysics, initRapier, parsePhysicsAsset } from '../src/physics/index.js';
import { clothAdapter } from '../src/world/cloth.js';

const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const closed = -(3 * Math.PI) / 4;
const wheel = (kind: 'hinge' | 'slider'): object => ({
  format: 'vession.physics1', version: 1,
  bodies: [
    { id: 'post', mode: 'static', shape: { kind: 'sphere', radius: 0.02 }, position: [0, 1, 0], collidesWith: [] },
    { id: 'disc', mode: 'dynamic', mass: 2, shape: { kind: 'sphere', radius: 0.2 }, position: [0, 1, 0], orientation: [Math.sin(closed / 2), 0, 0, Math.cos(closed / 2)], collidesWith: [] },
  ],
  joints: [{ id: 'wheel', kind, a: 'post', b: 'disc', anchorA: [0, 0, 0], anchorB: [0, 0, 0], axis: [1, 0, 0], limits: [closed, -closed] }],
  events: [{ tick: 0, set: { 'wheel.angle': closed } }, { tick: 10, set: { 'wheel.angle': -closed } }],
  inputs: [{ key: 'wheel.angle', min: closed, max: -closed }],
  bind: [{ object: 0, id: 'disc', rotate: true }],
});

let rapier: Awaited<ReturnType<typeof initRapier>>;
beforeAll(async () => { rapier = await initRapier(rapierModule); });

it('drives a hinge to a commanded angle across 270 degrees and replays it', () => {
  const world = new LessonPhysics(parsePhysicsAsset(encode(wheel('hinge'))), rapier, { durationTicks: 60 });
  const angle = (t: number): number => { const d = world.worldAt(t)['disc']!, sign = d.qw < 0 ? -1 : 1; return 2 * Math.atan2(sign * d.qx, sign * d.qw); };
  expect(angle(10)).toBeCloseTo(closed, 2);
  const end = angle(60);
  expect(end).toBeCloseTo(-closed, 2);
  angle(0);
  expect(angle(60)).toBe(end);
  world.dispose();
});

it('offers an angle only on a hinge', () => {
  expect(() => parsePhysicsAsset(encode(wheel('slider')))).toThrow(/unknown input/);
});

it('parses a signed valve axis as a unit vector and bounds its travel', () => {
  const spec = (valve: object): Uint8Array => encode({ format: 'vession.particles1', emitters: [{ id: 'a', effect: 'spray', seed: 1, opening: { valve } }] });
  expect(parseParticlesSpec(spec({ objects: [0], fullAngleDeg: 270, axis: [0.8, 0, 0] })).emitters[0]!.opening).toEqual({ valve: { objects: [0], fullAngleDeg: 270, axis: [1, 0, 0] } });
  expect(() => parseParticlesSpec(spec({ objects: [0], fullAngleDeg: 360, axis: [1, 0, 0] }))).toThrow();
  expect(() => parseParticlesSpec(spec({ objects: [0], fullAngleDeg: 270, axis: [0.1, 0, 0] }))).toThrow(/too short/);
  expect(parseParticlesSpec(spec({ objects: [0], fullAngleDeg: 720 })).emitters).toHaveLength(1);
});

it('keeps capped cotton within 1.10 while its held edge is dragged fast', () => {
  const n = 12, dt = 1 / 60;
  const cloth = clothAdapter({ meshId: 'cap', nx: n, ny: n, width: 0.6, depth: 0.6, origin: [-0.3, 1.4, 0], material: 'cotton', maxStretch: 1.1, fixedDt: dt, substeps: 4, iterations: 4,
    pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }], colliders: [{ id: 'floor', kind: 'plane', point: [0, 0.95, 0], normal: [0, 1, 0] }] });
  cloth.prepare(1e6); cloth.initialize({});
  const rest = Float32Array.from(cloth.sample().positions);
  const length = (p: Float32Array, i: number, j: number): number => Math.hypot(p[3 * i]! - p[3 * j]!, p[3 * i + 1]! - p[3 * j + 1]!, p[3 * i + 2]! - p[3 * j + 2]!);
  let worst = 0;
  for (let s = 0; s < 150; s++) {
    const x = s < 40 ? 0 : s < 80 ? 1.2 : 0;
    cloth.step!(dt, { 'pin.a.px': -0.3 + x, 'pin.b.px': 0.3 + x });
    const p = cloth.sample().positions;
    for (let a = 0; a < n * n; a++) {
      const right = a % n < n - 1, down = a + n < n * n;
      for (const [i, j] of [...(right ? [[a, a + 1]] : []), ...(down ? [[a, a + n]] : []), ...(right && down ? [[a, a + n + 1], [a + 1, a + n]] : [])] as [number, number][]) worst = Math.max(worst, length(p, i, j) / length(rest, i, j));
    }
  }
  cloth.dispose();
  expect(worst).toBeLessThanOrEqual(1.1);
});
