import { describe, expect, it } from 'vitest';
import { IDENTITY, WorldCoordinator, WorldGraph } from '../src/world/coordinator.js';
import { stateDigest } from '../src/world/intent.js';
import { rigidAdapter, validateRigidConfig, type RigidBodySpec, type RigidConfig, type RigidSolver } from '../src/world/rigid.js';

// ADR 0105. Expected values are closed-form mechanics; tolerances were fixed before the first run.
const DT = 1 / 60, G = 9.81;
const make = (c: RigidConfig): RigidSolver => { const a = rigidAdapter(c); a.prepare(100); a.initialize({}); return a; };
const run = (a: RigidSolver, n: number, input: Record<string, number> = {}): void => { for (let i = 0; i < n; i++) a.step(DT, input); };
const floor: RigidBodySpec = { id: 'floor', mode: 'static', shape: { kind: 'box', half: [20, 0.5, 20] }, position: [0, -0.5, 0] };
const cube = (id: string, y: number, o: Partial<RigidBodySpec> = {}): RigidBodySpec => ({ id, mode: 'dynamic', mass: 1, shape: { kind: 'box', half: [0.25, 0.25, 0.25] }, position: [0, y, 0], ...o });
const ball = (o: Partial<RigidBodySpec> = {}): RigidBodySpec => ({ id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.2 }, position: [0, 0.2, 0], ...o });

describe('I04 rotation: free motion', () => {
  it('turns a body by torque / inertia and keeps angular momentum when asymmetric', () => {
    const a = make({ rotation: true, gravity: [0, 0, 0], bodies: [cube('c', 0)] });
    run(a, 60, { 'c.ty': 0.5 });
    expect(a.motion!('c').angularVelocity[1]).toBeCloseTo(0.5 / ((1 / 3) * (0.0625 * 2)), 6);

    const half: [number, number, number] = [0.4, 0.2, 0.1];
    const b = make({ rotation: true, gravity: [0, 0, 0], bodies: [{ id: 't', mode: 'dynamic', mass: 3, shape: { kind: 'box', half }, position: [0, 0, 0], angularVelocity: [3, 4, 5] }] });
    const I = [half[1] ** 2 + half[2] ** 2, half[0] ** 2 + half[2] ** 2, half[0] ** 2 + half[1] ** 2];
    const L = (): number[] => {
      const { qx, qy, qz, qw } = b.evaluateAt(0).t!; const w = b.motion!('t').angularVelocity;
      const rot = (v: number[], s: number): number[] => {
        const [x, y, z] = [qx * s, qy * s, qz * s]; const [a0, a1, a2] = v as [number, number, number];
        const t = [2 * (y * a2 - z * a1), 2 * (z * a0 - x * a2), 2 * (x * a1 - y * a0)];
        return [a0 + qw * t[0]! + y * t[2]! - z * t[1]!, a1 + qw * t[1]! + z * t[0]! - x * t[2]!, a2 + qw * t[2]! + x * t[1]! - y * t[0]!];
      };
      return rot(rot(w, -1).map((v, i) => v * I[i]!), 1);
    };
    const before = L(); run(b, 300); const after = L();
    expect(Math.hypot(...after.map((v, i) => v - before[i]!)) / Math.hypot(...before)).toBeLessThan(1e-9);
  });

  it('splits an off-centre impulse into linear and angular velocity', () => {
    const a = make({ rotation: true, gravity: [0, 0, 0], bodies: [cube('c', 0)] });
    a.step(DT, { 'c.ix': 2, 'c.ay': 0.25 });
    expect(a.motion!('c').velocity[0]).toBeCloseTo(2, 9);
    expect(a.motion!('c').angularVelocity[2]).toBeCloseTo((-0.25 * 2) / (1 / 24), 6);
  });
});

describe('I04 rotation: contact', () => {
  it('turns a sliding sphere into rolling at 5/7 of its starting speed', () => {
    const a = make({ rotation: true, bodies: [floor, ball({ velocity: [3, 0, 0] })] });
    run(a, 120);
    const m = a.motion!('ball');
    expect(Math.abs(m.velocity[0] - (3 * 5) / 7)).toBeLessThan(0.03);
    expect(Math.abs(m.velocity[0] + m.angularVelocity[2] * 0.2)).toBeLessThan(0.01); // no slip
  });

  it('rolls a sphere down a ramp at (5/7) g sin(theta)', () => {
    const th = 0.2; const n = [Math.sin(th), Math.cos(th)] as const;
    const ramp: RigidBodySpec = { id: 'ramp', mode: 'static', shape: { kind: 'box', half: [10, 0.5, 2] }, position: [-0.5 * n[0], -0.5 * n[1], 0], orientation: [0, 0, -Math.sin(th / 2), Math.cos(th / 2)] };
    const a = make({ rotation: true, bodies: [ramp, ball({ position: [0.2 * n[0], 0.2 * n[1], 0] })] });
    run(a, 60);
    const v = Math.hypot(...a.motion!('ball').velocity);
    expect(Math.abs(v / ((5 / 7) * G * Math.sin(th)) - 1)).toBeLessThan(0.02);
  });

  it('stops a sliding box in v^2 / (2 mu g) and bounces with the stated restitution', () => {
    const a = make({ rotation: true, bodies: [floor, cube('c', 0.25, { velocity: [3, 0, 0] })] });
    run(a, 120);
    expect(Math.abs(a.evaluateAt(0).c!.px / (9 / (2 * 0.5 * G)) - 1)).toBeLessThan(0.05);
    const b = make({ rotation: true, bodies: [floor, ball({ position: [0, 2.2, 0], restitution: 0.8 })] });
    let top = 0, bounced = false;
    for (let i = 0; i < 120; i++) { b.step(DT, {}); if (b.motion!('ball').velocity[1] > 0) bounced = true; if (bounced) top = Math.max(top, b.evaluateAt(0).ball!.py - 0.2); }
    expect(Math.abs(top / (0.64 * 2) - 1)).toBeLessThan(0.08);
  });

  it('holds a stack of five boxes for ten seconds', () => {
    const a = make({ rotation: true, bodies: [floor, ...[0, 1, 2, 3, 4].map((i) => cube(`c${i}`, 0.25 + 0.5 * i))] });
    run(a, 600);
    for (let i = 0; i < 5; i++) {
      const t = a.evaluateAt(0)[`c${i}`]!;
      expect(Math.hypot(t.px, t.pz)).toBeLessThan(0.01);
      expect(Math.abs(t.py - (0.25 + 0.5 * i))).toBeLessThan(0.01);
      expect(Math.hypot(...a.motion!(`c${i}`).velocity)).toBeLessThan(0.01);
    }
  });

  it('settles a tilted box flat on a face without sinking', () => {
    const q = [Math.sin(0.25), 0, Math.sin(0.15), 0]; q[3] = Math.sqrt(1 - q[0]! ** 2 - q[2]! ** 2);
    const a = make({ rotation: true, bodies: [floor, cube('c', 1.5, { orientation: q as [number, number, number, number] })] });
    run(a, 600);
    expect(Math.abs(a.evaluateAt(0).c!.py - 0.25)).toBeLessThan(0.003);
    expect(Math.hypot(...a.motion!('c').angularVelocity)).toBeLessThan(0.02);
    expect(a.stats().maxPenetration).toBeLessThan(0.05);
  });

  it('spins a box struck off centre', () => {
    const a = make({ rotation: true, gravity: [0, 0, 0], bodies: [cube('c', 0), ball({ position: [-2, 0.2, 0], velocity: [5, 0, 0] })] });
    run(a, 60);
    expect(a.motion!('c').angularVelocity[2]).toBeLessThan(-1);
    expect(a.motion!('c').velocity[0] + a.motion!('ball').velocity[0]).toBeCloseTo(5, 6); // equal masses: momentum kept
  });
});

const arm = (o: Partial<RigidBodySpec> = {}): RigidBodySpec => ({ id: 'arm', mode: 'dynamic', mass: 2, shape: { kind: 'box', half: [0.5, 0.05, 0.05] }, position: [0.5, 2, 0], ...o });

describe('I04 rotation: joints', () => {
  it('swings a hinged bar with the compound-pendulum period', () => {
    const start = 0.1; // rad away from hanging straight down
    const th = -Math.PI / 2 + start;
    const a = make({ rotation: true, bodies: [arm({ position: [0.5 * Math.cos(th), 2 + 0.5 * Math.sin(th), 0], orientation: [0, 0, Math.sin(th / 2), Math.cos(th / 2)] })], joints: [{ id: 'h', kind: 'hinge', b: 'arm', anchor: [0, 2, 0], axis: [0, 0, 1] }] });
    const I = (2 / 3) * (0.25 + 0.0025) + 2 * 0.25;
    const period = 2 * Math.PI * Math.sqrt(I / (2 * G * 0.5));
    let last = a.evaluateAt(0).arm!.px; const crossings: number[] = [];
    for (let i = 1; i <= 600; i++) { a.step(DT, {}); const x = a.evaluateAt(0).arm!.px; if (last > 0 && x <= 0) crossings.push((i - 1 + last / (last - x)) * DT); last = x; }
    const measured = (crossings[crossings.length - 1]! - crossings[0]!) / (crossings.length - 1);
    expect(Math.abs(measured / period - 1)).toBeLessThan(0.01);
    expect(a.joints!()[0]!.error).toBeLessThan(0.002);
  });

  it('stops at a limit and drives a motor', () => {
    const limited = make({ rotation: true, bodies: [arm()], joints: [{ id: 'h', kind: 'hinge', b: 'arm', anchor: [0, 2, 0], axis: [0, 0, 1], limits: [-0.5, 0.5] }] });
    run(limited, 180);
    expect(Math.abs(limited.joints!()[0]!.position + 0.5)).toBeLessThan(0.01);
    const driven = make({ rotation: true, gravity: [0, 0, 0], bodies: [arm()], joints: [{ id: 'h', kind: 'hinge', b: 'arm', anchor: [0, 2, 0], axis: [0, 0, 1], motor: { speed: 1, maxForce: 100 } }] });
    run(driven, 60);
    expect(Math.abs(driven.joints!()[0]!.position - 1)).toBeLessThan(0.02);
  });

  it('keeps a slider on its axis and a fixed joint rigid', () => {
    const s = make({ rotation: true, bodies: [arm({ position: [0, 5, 0] })], joints: [{ id: 's', kind: 'slider', b: 'arm', anchor: [0, 5, 0], axis: [1, -1, 0], limits: [0, 2] }] });
    run(s, 30);
    const j = s.joints!()[0]!;
    expect(Math.abs(j.position / (0.5 * G * Math.SQRT1_2 * 0.25) - 1)).toBeLessThan(0.05);
    expect(j.error).toBeLessThan(0.002);
    expect(j.angleError).toBeLessThan(0.002);
    const f = make({ rotation: true, bodies: [arm()], joints: [{ id: 'f', kind: 'fixed', b: 'arm', anchor: [0, 2, 0] }] });
    run(f, 300);
    expect(f.joints!()[0]!.error).toBeLessThan(0.002);
    expect(f.joints!()[0]!.angleError).toBeLessThan(0.01);
  });
});

describe('I04 rotation: replay, holding and refusal', () => {
  const scene: RigidConfig = {
    rotation: true,
    bodies: [floor, cube('a', 1, { orientation: [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)] }), cube('b', 2, { position: [0.2, 2, 0.1] }), arm({ position: [0.5, 1.2, 0] })],
    joints: [{ id: 'h', kind: 'hinge', b: 'arm', anchor: [0, 1.2, 0], axis: [0, 0, 1], limits: [-1, 1] }],
  };
  it('restores a snapshot taken mid-collision and continues identically', () => {
    const a = make(scene), b = make(scene);
    run(a, 180); run(b, 45);
    const mid = b.snapshot(); run(b, 90); b.restore(mid); run(b, 135);
    expect(b.evaluateAt(0)).toEqual(a.evaluateAt(0));
    expect(b.events()).toEqual(a.events());
    expect(JSON.stringify(mid).length).toBeLessThan(20_000);
  });

  it('seeks to the same state through the world coordinator', () => {
    const coordinator = (): WorldCoordinator => {
      const a = rigidAdapter(scene); a.prepare(100);
      const ids = ['a', 'arm', 'b'];
      const c = new WorldCoordinator({ adapters: [a], graph: WorldGraph.from(ids.map((id) => ({ id, kind: 'object' as const, local: IDENTITY }))), ownership: ids.map((id) => [id, 'pose', 'rigid.inhouse'] as const), stepsPerTick: 6, lessonTicksPerSecond: 10 });
      c.start();
      return c;
    };
    const straight = coordinator(); const digests = [stateDigest(straight.committed)];
    for (let t = 1; t <= 30; t++) digests.push(stateDigest(straight.advance(t)));
    const other = coordinator();
    for (const t of [30, 4, 17, 0, 29]) expect(stateDigest(other.seek(t))).toBe(digests[t]);
  });

  it('turns a held body to its target and lets go with that spin', () => {
    const a = make({ rotation: true, gravity: [0, 0, 0], bodies: [cube('c', 0)] });
    for (let i = 1; i <= 30; i++) a.step(DT, { 'c.hold': 1, 'c.px': 0, 'c.py': 0, 'c.pz': 0, 'c.qx': 0, 'c.qy': Math.sin(i * DT), 'c.qz': 0, 'c.qw': Math.cos(i * DT) });
    expect(a.evaluateAt(0).c!.qy).toBeCloseTo(Math.sin(30 * DT), 9);
    a.step(DT, {});
    expect(a.motion!('c').angularVelocity[1]).toBeCloseTo(2, 6);
  });

  it('picks an oriented box where it is turned', () => {
    const a = make({ rotation: true, bodies: [{ id: 'plank', mode: 'static', shape: { kind: 'box', half: [1, 0.05, 0.05] }, position: [0, 0, 0], orientation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] }] });
    expect(a.pick([5, 0.8, 0], [-1, 0, 0])?.id).toBe('plank');
    expect(a.pick([0.8, 5, 0], [0, -1, 0])).toBeNull();
  });

  it('refuses rotation fields without rotation, and unsupported joints', () => {
    expect(validateRigidConfig({ bodies: [cube('c', 0, { angularVelocity: [1, 0, 0] })] })).not.toEqual([]);
    expect(validateRigidConfig({ rotation: true, bodies: [], hinges: [{ id: 'h', shape: { kind: 'box', half: [1, 1, 1] }, mass: 1, pivot: [0, 0, 0], axis: [0, 1, 0], offset: [1, 0, 0], limits: [0, 1] }] })).not.toEqual([]);
    expect(validateRigidConfig({ rotation: true, bodies: [floor], joints: [{ id: 'j', kind: 'hinge', b: 'floor', anchor: [0, 0, 0], axis: [0, 1, 0] }] })).not.toEqual([]);
    expect(validateRigidConfig({ rotation: true, bodies: [cube('c', 0)], joints: [{ id: 'j', kind: 'ball' as 'hinge', b: 'c', anchor: [0, 0, 0] }] })).not.toEqual([]);
  });
});
