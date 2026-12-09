/**
 * AD03/AD04 rigid and vehicle adapter over Rapier (experimental, ADR 0119, 0120). The Rapier module is passed in by the caller (the authoring
 * tool or the host's player), so this package never imports it. Rapier objects never leave this file; callers see the shared FamilyAdapter
 * contract, metres, kilograms, seconds and canonical ids.
 * Frame: +y up, vehicle forward +x, its right side +z, positive steering turns left.
 * Snapshots are a deterministic rebuild from the recorded inputs (the vehicle controller is not part of Rapier's own snapshot).
 * Same build and same JavaScript engine give the same result; equality across devices is not claimed.
 */
import type RapierModule from '@dimforge/rapier3d-deterministic-compat';
import { ADAPTER_INTERFACE_VERSION, AdapterUnavailable, MAX_OBJECTS, MAX_STATE_BYTES, validateOutput,
  type AdapterSnapshot, type ConstraintIntent, type FamilyDescriptor, type FrameOutput, type RigidAdapter, type WorldState } from './contract.js';

export const RAPIER_VERSION = '0.21.0';
export const PHYSICS_DT = 1 / 60;
const MAX_STEPS = 36_000;

export type RapierApi = typeof RapierModule;

/** Accepts the imported module (or its default export) and initialises its WebAssembly once. */
export async function initRapier(mod: unknown): Promise<RapierApi> {
  const r = ((mod as { default?: unknown }).default ?? mod) as RapierApi;
  await r.init();
  return r;
}

export type Vec = readonly [number, number, number];
export type PhysicsQuat = readonly [number, number, number, number];
export type ShapeSpec = { kind: 'box'; half: Vec } | { kind: 'sphere'; radius: number } | { kind: 'capsule'; halfHeight: number; radius: number };
export interface BodySpec {
  id: string; mode: 'static' | 'kinematic' | 'dynamic'; shape: ShapeSpec; position: Vec; orientation?: PhysicsQuat;
  /** kg, dynamic bodies; inertia follows from the collider shape */ mass?: number; velocity?: Vec; angularVelocity?: Vec; friction?: number; restitution?: number;
  /** collision layer 0..15 and the layers it collides with (default all) */ layer?: number; collidesWith?: readonly number[];
  /** continuous collision detection, for small fast bodies only */ ccd?: boolean;
}
export interface PhysicsJointSpec { id: string; kind: 'fixed' | 'hinge' | 'slider'; a: string; b: string; anchorA: Vec; anchorB: Vec; axis?: Vec; limits?: readonly [number, number] }
export interface VehicleDynamics {
  id: string;
  /** pose of the ground point under the centre of mass */ start: { x: number; z: number; yawDeg?: number; /** m/s forwards, for a handover from the analytic drive */ speed?: number };
  mass: number; wheelbase: number; trackWidth: number; wheelRadius: number; wheelWidth: number; comHeight: number;
  /** physical values per wheel: N/m and N.s/m */ springRate: number; compressionDamping: number; reboundDamping: number; restLength: number; travel: number;
  friction: number; /** N, total, front wheels */ engineForce: number; /** N, total, four wheels */ brakeForce: number; maxSteerDeg: number; /** m/s, the engine cuts out above this */ speedLimit: number;
}
export interface PhysicsConfig { gravity?: Vec; bodies: readonly BodySpec[]; joints?: readonly PhysicsJointSpec[]; vehicles?: readonly VehicleDynamics[] }
export interface WheelState { name: 'fl' | 'fr' | 'rl' | 'rr'; contact: boolean; suspensionLength: number; suspensionForce: number; steerRad: number; rotationRad: number }
export interface VehicleDynamicState { speed: number; yawRad: number; position: Vec; wheels: WheelState[] }

/** Which solver a configuration needs: the in-house one stays for lightweight scenes, Rapier only for what it cannot do. */
export const needsRapier = (c: PhysicsConfig): boolean => !!c.vehicles?.length || c.bodies.some((b) => b.ccd || b.shape.kind === 'capsule' || b.layer !== undefined || b.collidesWith !== undefined);

/** Body-frame anchors for people and navigation (metres from the ground point under the centre of mass; x forward, z right). */
export const vehicleAnchors = (v: VehicleDynamics): Record<string, Vec> => {
  const half = v.trackWidth / 2;
  return {
    driverSeat: [-0.2, 0.55, -0.38], steeringWheel: [0.4, 0.95, -0.38], gripLeft: [0.4, 0.98, -0.56], gripRight: [0.4, 0.98, -0.2],
    pedalAccelerator: [0.85, 0.38, -0.28], pedalBrake: [0.85, 0.4, -0.42], doorLeft: [0, 0.85, -(half + 0.12)], doorRight: [0, 0.85, half + 0.12],
    groundLeft: [0, 0, -half], groundRight: [0, 0, half],
  };
};

const WHEELS = ['fl', 'fr', 'rl', 'rr'] as const;
const finite = (name: string, v: number, lo: number, hi: number): number => { if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`); return v; };
const vec = (v: Vec): { x: number; y: number; z: number } => ({ x: v[0], y: v[1], z: v[2] });
const rotate = (q: { x: number; y: number; z: number; w: number }, v: Vec): [number, number, number] => {
  const tx = 2 * (q.y * v[2] - q.z * v[1]), ty = 2 * (q.z * v[0] - q.x * v[2]), tz = 2 * (q.x * v[1] - q.y * v[0]);
  return [v[0] + q.w * tx + q.y * tz - q.z * ty, v[1] + q.w * ty + q.z * tx - q.x * tz, v[2] + q.w * tz + q.x * ty - q.y * tx];
};

export interface RapierAdapter extends RigidAdapter {
  step(fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput;
  /** the current body and vehicle transforms, without stepping */ state(): WorldState;
  vehicle(id: string): VehicleDynamicState;
  /** largest distance between a joint's two anchor points, metres (across the free axis for a slider) */ jointError(): number;
  /** true when any collider of `a` touches any collider of `b` */ touching(a: string, b: string): boolean;
}

/**
 * Inputs for a step, all optional and in SI units: `<body>.fx|fy|fz` force, `.tx|ty|tz` torque, `.ix|iy|iz` impulse (on every step that carries it),
 * `.px|py|pz` and `.qx|qy|qz|qw` kinematic target, `<body>.release` 1 turns a kinematic body dynamic keeping its velocity, `<body>.attach` 1 turns a
 * dynamic body kinematic at its current pose with zero velocity, `<joint>.speed` motor (rad/s or m/s), `<hinge>.angle` position target (rad), `<vehicle>.throttle` -1..1, `.brake` 0..1, `.steer` -1..1.
 */
export function rapierAdapter(R: RapierApi, config: PhysicsConfig): RapierAdapter {
  const ids = new Set<string>();
  for (const id of [...config.bodies.map((b) => b.id), ...(config.vehicles ?? []).map((v) => v.id), ...(config.joints ?? []).map((j) => j.id)]) {
    if (!/^[\w-]{1,60}$/.test(id) || ids.has(id)) throw new RangeError(`bad or repeated id ${id}`);
    ids.add(id);
  }
  if (config.bodies.length + (config.vehicles?.length ?? 0) > MAX_OBJECTS) throw new RangeError(`more than ${MAX_OBJECTS} bodies`);

  let world: InstanceType<RapierApi['World']> | null = null;
  const bodies = new Map<string, RapierModule.RigidBody>();
  const joints = new Map<string, { spec: PhysicsJointSpec; joint: RapierModule.ImpulseJoint }>();
  const cars = new Map<string, { spec: VehicleDynamics; body: RapierModule.RigidBody; control: RapierModule.DynamicRayCastVehicleController }>();
  /** run-length input history: [steps, inputs as JSON] */
  let history: [number, string][] = [];
  let steps = 0;

  const free = (): void => { world?.free(); world = null; bodies.clear(); joints.clear(); cars.clear(); history = []; steps = 0; };

  const build = (): void => {
    free();
    const w = new R.World(vec(config.gravity ?? [0, -9.81, 0]));
    world = w;
    w.timestep = PHYSICS_DT;
    w.maxCcdSubsteps = 4;
    for (const b of config.bodies) {
      const desc = b.mode === 'static' ? R.RigidBodyDesc.fixed() : b.mode === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic();
      desc.setTranslation(...(b.position as [number, number, number])).setCcdEnabled(!!b.ccd);
      const q = b.orientation ?? [0, 0, 0, 1];
      desc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
      if (b.velocity) desc.setLinvel(...(b.velocity as [number, number, number]));
      if (b.angularVelocity) desc.setAngvel(vec(b.angularVelocity));
      const body = w.createRigidBody(desc);
      const s = b.shape;
      const shape = s.kind === 'box' ? R.ColliderDesc.cuboid(...(s.half as [number, number, number])) : s.kind === 'sphere' ? R.ColliderDesc.ball(s.radius) : R.ColliderDesc.capsule(s.halfHeight, s.radius);
      // A static collider must weigh nothing: the wheel friction model reads the mass of the ground it touches.
      if (b.mode === 'static') shape.setDensity(0); else shape.setMass(finite(`${b.id}.mass`, b.mass ?? 1, 1e-3, 1e5));
      shape.setFriction(finite(`${b.id}.friction`, b.friction ?? 0.5, 0, 2)).setRestitution(finite(`${b.id}.restitution`, b.restitution ?? 0, 0, 1));
      const filter = b.collidesWith ? b.collidesWith.reduce((m, l) => m | (1 << l), 0) : 0xffff;
      shape.setCollisionGroups((((1 << finite(`${b.id}.layer`, b.layer ?? 0, 0, 15)) << 16) | filter) >>> 0);
      w.createCollider(shape, body);
      bodies.set(b.id, body);
    }
    for (const j of config.joints ?? []) {
      const a = bodies.get(j.a), b = bodies.get(j.b);
      if (!a || !b) throw new RangeError(`${j.id}: unknown body`);
      const identity = { x: 0, y: 0, z: 0, w: 1 };
      const data = j.kind === 'fixed' ? R.JointData.fixed(vec(j.anchorA), identity, vec(j.anchorB), identity)
        : j.kind === 'hinge' ? R.JointData.revolute(vec(j.anchorA), vec(j.anchorB), vec(j.axis ?? [0, 1, 0])) : R.JointData.prismatic(vec(j.anchorA), vec(j.anchorB), vec(j.axis ?? [1, 0, 0]));
      const joint = w.createImpulseJoint(data, a, b, true);
      joint.setContactsEnabled(false);
      if (j.limits && j.kind !== 'fixed') (joint as RapierModule.RevoluteImpulseJoint).setLimits(j.limits[0], j.limits[1]);
      joints.set(j.id, { spec: j, joint });
    }
    for (const v of config.vehicles ?? []) {
      finite(`${v.id}.mass`, v.mass, 50, 1e5); finite(`${v.id}.springRate`, v.springRate, 1e3, 1e6); finite(`${v.id}.maxSteerDeg`, v.maxSteerDeg, 1, 45);
      const yaw = ((v.start.yawDeg ?? 0) * Math.PI) / 180;
      const speed = v.start.speed ?? 0;
      const [length, height, width] = [v.wheelbase + 1.8, 1.45, v.trackWidth + 0.25];
      const inertia = (p: number, q: number): number => (v.mass * (p * p + q * q)) / 12; // uniform box, illustrative
      const body = w.createRigidBody(R.RigidBodyDesc.dynamic()
        .setTranslation(v.start.x, v.comHeight, v.start.z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setLinvel(speed * Math.cos(yaw), 0, -speed * Math.sin(yaw)).setCanSleep(false)
        .setAdditionalMassProperties(v.mass, { x: 0, y: 0, z: 0 }, { x: inertia(height, width), y: inertia(length, width), z: inertia(length, height) }, { x: 0, y: 0, z: 0, w: 1 }));
      // The collision hull is separate from the picture: a box from 0.3 m to 1.1 m above the ground, with no mass of its own.
      w.createCollider(R.ColliderDesc.cuboid((v.wheelbase + 2.2 * v.wheelRadius) / 2, 0.4, (v.trackWidth + v.wheelWidth) / 2).setTranslation(0, 0.7 - v.comHeight, 0).setDensity(0), body);
      const control = w.createVehicleController(body);
      control.setIndexForwardAxis = 0;
      // Ride height: the wheel centre sits one radius above ground when the spring carries a quarter of the weight.
      const sag = (v.mass * 9.81) / (4 * v.springRate);
      const hardY = v.wheelRadius + v.restLength - sag - v.comHeight;
      WHEELS.forEach((_, i) => {
        control.addWheel({ x: i < 2 ? v.wheelbase / 2 : -v.wheelbase / 2, y: hardY, z: i % 2 ? v.trackWidth / 2 : -v.trackWidth / 2 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, v.restLength, v.wheelRadius);
        // Rapier multiplies these by the chassis mass, so the coefficient is the physical value divided by the mass.
        control.setWheelSuspensionStiffness(i, v.springRate / v.mass);
        control.setWheelSuspensionCompression(i, v.compressionDamping / v.mass);
        control.setWheelSuspensionRelaxation(i, v.reboundDamping / v.mass);
        control.setWheelMaxSuspensionTravel(i, v.travel);
        control.setWheelMaxSuspensionForce(i, v.mass * 9.81 * 2);
        control.setWheelFrictionSlip(i, v.friction);
      });
      cars.set(v.id, { spec: v, body, control });
    }
  };

  const get = (input: Readonly<Record<string, number>>, key: string): number => input[key] ?? 0;
  /** Turn of body b relative to body a about the hinge axis, -pi..pi. */
  const hingeAngle = (spec: PhysicsJointSpec): number => {
    const a = bodies.get(spec.a)!.rotation(), b = bodies.get(spec.b)!.rotation(), axis = spec.axis ?? [0, 1, 0];
    const w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
    const v = [a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y, a.w * b.y + a.x * b.z - a.y * b.w - a.z * b.x, a.w * b.z - a.x * b.y + a.y * b.x - a.z * b.w];
    const along = (v[0]! * axis[0] + v[1]! * axis[1] + v[2]! * axis[2]) / Math.hypot(...axis);
    return w < 0 ? 2 * Math.atan2(-along, -w) : 2 * Math.atan2(along, w);
  };
  const advance = (input: Readonly<Record<string, number>>): void => {
    const w = world;
    if (!w) throw new Error('not initialised');
    for (const b of config.bodies) {
      const body = bodies.get(b.id)!;
      if (input[`${b.id}.release`] === 1 && body.isKinematic()) body.setBodyType(R.RigidBodyType.Dynamic, true);
      if (input[`${b.id}.attach`] === 1 && body.isDynamic()) {
        body.setLinvel({ x: 0, y: 0, z: 0 }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
      }
      if (body.isKinematic()) {
        const t = body.translation();
        if (['px', 'py', 'pz'].some((k) => `${b.id}.${k}` in input)) body.setNextKinematicTranslation({ x: input[`${b.id}.px`] ?? t.x, y: input[`${b.id}.py`] ?? t.y, z: input[`${b.id}.pz`] ?? t.z });
        if (`${b.id}.qw` in input) body.setNextKinematicRotation({ x: get(input, `${b.id}.qx`), y: get(input, `${b.id}.qy`), z: get(input, `${b.id}.qz`), w: input[`${b.id}.qw`]! });
      } else if (body.isDynamic()) {
        body.resetForces(false); body.resetTorques(false);
        const triple = (p: string): { x: number; y: number; z: number } | null => {
          const v = { x: get(input, `${b.id}.${p}x`), y: get(input, `${b.id}.${p}y`), z: get(input, `${b.id}.${p}z`) };
          return v.x || v.y || v.z ? v : null;
        };
        const f = triple('f'), t = triple('t'), i = triple('i');
        if (f) body.addForce(f, true);
        if (t) body.addTorque(t, true);
        if (i) body.applyImpulse(i, true);
      }
    }
    for (const [id, { spec, joint }] of joints) {
      const speed = input[`${id}.speed`];
      if (speed !== undefined && spec.kind !== 'fixed') (joint as RapierModule.RevoluteImpulseJoint).configureMotorVelocity(finite(`${id}.speed`, speed, -100, 100), 1e3);
      // ADR 0123: a hinge position target (radians from the aligned frames); critically damped, so a handwheel follows a hand without ringing.
      const angle = input[`${id}.angle`];
      if (angle !== undefined && spec.kind === 'hinge') {
        // The motor takes the shorter way round, which for a travel above 180 degrees points into a stop. So it is led there at most a quarter turn ahead.
        const now = hingeAngle(spec), ahead = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, finite(`${id}.angle`, angle, -Math.PI, Math.PI) - now));
        (joint as RapierModule.RevoluteImpulseJoint).configureMotorPosition(now + ahead, 1600, 80);
      }
    }
    for (const [id, { spec: v, body, control }] of cars) {
      const throttle = finite(`${id}.throttle`, get(input, `${id}.throttle`), -1, 1);
      const brake = finite(`${id}.brake`, get(input, `${id}.brake`), 0, 1);
      const steer = finite(`${id}.steer`, get(input, `${id}.steer`), -1, 1) * ((v.maxSteerDeg * Math.PI) / 180);
      const forward = rotate(body.rotation(), [1, 0, 0]);
      const lv = body.linvel();
      const speed = lv.x * forward[0] + lv.y * forward[1] + lv.z * forward[2];
      const drive = speed * Math.sign(throttle) >= v.speedLimit ? 0 : (throttle * v.engineForce) / 2;
      WHEELS.forEach((_, i) => {
        control.setWheelEngineForce(i, i < 2 && !brake ? drive : 0);
        control.setWheelBrake(i, (brake * v.brakeForce * PHYSICS_DT) / 4); // Rapier takes an impulse per step
        control.setWheelSteering(i, i < 2 ? steer : 0);
      });
      control.updateVehicle(PHYSICS_DT);
    }
    w.step();
    steps++;
  };

  const read = (): WorldState => {
    const out: WorldState = {};
    const put = (id: string, body: RapierModule.RigidBody): void => {
      const p = body.translation(), q = body.rotation(), n = Math.hypot(q.x, q.y, q.z, q.w);
      out[id] = { px: p.x, py: p.y, pz: p.z, qx: q.x / n, qy: q.y / n, qz: q.z / n, qw: q.w / n };
    };
    for (const [id, b] of bodies) put(id, b);
    for (const [id, c] of cars) put(id, c.body); // a vehicle's transform is its centre of mass
    const errors = validateOutput({ world: out, intents: [] });
    if (errors.length) throw new Error(errors.join('; '));
    return out;
  };

  const vehicle = (id: string): VehicleDynamicState => {
    const c = cars.get(id);
    if (!c) throw new RangeError(`unknown vehicle ${id}`);
    const q = c.body.rotation(), p = c.body.translation(), lv = c.body.linvel();
    const f = rotate(q, [1, 0, 0]);
    return {
      speed: lv.x * f[0] + lv.y * f[1] + lv.z * f[2], yawRad: Math.atan2(-f[2], f[0]), position: [p.x, p.y, p.z],
      wheels: WHEELS.map((name, i) => ({
        name, contact: c.control.wheelIsInContact(i), suspensionLength: c.control.wheelSuspensionLength(i) ?? c.spec.restLength,
        suspensionForce: c.control.wheelSuspensionForce(i) ?? 0, steerRad: c.control.wheelSteering(i) ?? 0, rotationRad: c.control.wheelRotation(i) ?? 0,
      })),
    };
  };

  const intents = (): ConstraintIntent[] => [...cars.keys()].flatMap((id) => vehicle(id).wheels.filter((w) => w.contact)
    .map((w): ConstraintIntent => ({ id: `${id}.${w.name}`, kind: 'contact', a: id, value: w.suspensionLength })));

  const descriptor: FamilyDescriptor & { family: 'rigid' } = {
    adapterId: 'rigid.rapier', version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['vector', 'mesh'],
    mode: 'fixed-step', deterministic: true, estimatedCostMs: 4, supported: true, family: 'rigid', devices: ['desktop'],
  };

  const record = (input: Readonly<Record<string, number>>): void => {
    if (steps >= MAX_STEPS) throw new RangeError(`more than ${MAX_STEPS} steps`);
    if (Object.values(input).some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) throw new RangeError('inputs must be finite and bounded');
    const key = JSON.stringify(input);
    const last = history[history.length - 1];
    if (last && last[1] === key) last[0]++; else history.push([1, key]);
  };

  return {
    descriptor,
    prepare() { /* initRapier() already ran */ },
    initialize() { build(); },
    step(fixedDt, input) {
      if (Math.abs(fixedDt - PHYSICS_DT) > 1e-9) throw new RangeError('this adapter steps at 1/60 s only');
      record(input); advance(input);
      return { world: read(), intents: intents() };
    },
    /** Forward only: the state after `tick` lesson ticks with no further input. Earlier ticks come from restore() or a new initialise. */
    evaluateAt(tick) {
      const target = tick * 6;
      if (target < steps) throw new RangeError('rebuild from a snapshot to go back');
      while (steps < target) { record({}); advance({}); }
      return read();
    },
    negotiate: (q) => { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('rigid', 'spatial3d', 'no shared representation'); return r; },
    snapshot(): AdapterSnapshot {
      const text = JSON.stringify(history);
      if (text.length > MAX_STATE_BYTES) throw new RangeError('input history too large to snapshot');
      return { adapterId: descriptor.adapterId, version: descriptor.version, tick: steps, state: { history: text, rapier: RAPIER_VERSION } };
    },
    restore(s) {
      if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version || s.state['rapier'] !== RAPIER_VERSION) throw new Error('snapshot is for a different adapter or Rapier version');
      const saved = JSON.parse(String(s.state['history'])) as [number, string][];
      build();
      for (const [count, key] of saved) {
        const input = JSON.parse(key) as Record<string, number>;
        for (let i = 0; i < count; i++) { record(input); advance(input); }
      }
    },
    intents,
    reset() { build(); },
    dispose() { free(); },
    vehicle,
    state: read,
    jointError() {
      let worst = 0;
      for (const { spec } of joints.values()) {
        const point = (id: string, anchor: Vec): number[] => {
          const b = bodies.get(id)!, p = b.translation(), r = rotate(b.rotation(), anchor);
          return [p.x + r[0], p.y + r[1], p.z + r[2]];
        };
        const a = point(spec.a, spec.anchorA), b = point(spec.b, spec.anchorB);
        const d: [number, number, number] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
        if (spec.kind === 'slider') {
          const axis = rotate(bodies.get(spec.a)!.rotation(), spec.axis ?? [1, 0, 0]);
          const along = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / (axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2);
          d.forEach((_, i) => { d[i as 0] -= along * axis[i as 0]; });
        }
        worst = Math.max(worst, Math.hypot(...d));
      }
      return worst;
    },
    touching(a, b) {
      const one = bodies.get(a) ?? cars.get(a)?.body, two = bodies.get(b) ?? cars.get(b)?.body;
      if (!world || !one || !two) throw new RangeError(`unknown body ${a} or ${b}`);
      let hit = false;
      world.contactPair(one.collider(0), two.collider(0), (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) <= 0.001) hit = true; });
      return hit;
    },
  };
}
