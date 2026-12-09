/** `@vession/runtime/physics` (ADR 0120, experimental, capability `physics1`). A lesson's own live rigid-body and vehicle world: parses the
 *  untrusted `vession.physics1` asset, steps the host's Rapier on the lesson's ticks and writes the result onto spatial objects.
 *  Optional, never in the runtime barrel; no clock of its own. */
import { SpatialTrackOp } from '@vession/protocol';
import type { SpatialObjectState, SpatialState } from '../state.js';
import type { Transform, WorldState } from '../world/contract.js';
import { PHYSICS_DT, initRapier, rapierAdapter, type PhysicsConfig, type RapierAdapter, type RapierApi, type VehicleDynamics } from '../world/rapier-world.js';
export { initRapier } from '../world/rapier-world.js';

export interface PhysicsInput { key: string; min: number; max: number }
export interface PhysicsBind { /** 0-based declaration position of a spatial object in the anchor's scene */ object: number; /** body or vehicle part whose pose it shows */ id: string; rotate?: boolean }
export interface PhysicsAsset { config: PhysicsConfig; events: { tick: number; set: Record<string, number> }[]; inputs: PhysicsInput[]; bind: PhysicsBind[] }

export const PHYSICS_MAX_TICKS = 600;
const MAX_BYTES = 65_536, MAX_BODIES = 48, MAX_JOINTS = 32, MAX_VEHICLES = 2, MAX_EVENTS = 256, MAX_INPUTS = 16, MAX_BINDS = 64;
const WHEELS = ['fl', 'fr', 'rl', 'rr'] as const;
/** Track ops that write a transform. For a bound object the live world is the only writer; without it these play as the recorded alternative. */
const DRIVEN: ReadonlySet<number> = new Set([SpatialTrackOp.SPIN, SpatialTrackOp.MOVE, SpatialTrackOp.ROTATE, SpatialTrackOp.CRANK]);

function bad(why: string): never { throw new Error(`physics declaration: ${why}`); }
type Obj = Record<string, unknown>;
const object = (v: unknown, keys: readonly string[], what: string): Obj => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) bad(`${what} is not an object`);
  const extra = Object.keys(v as Obj).find((k) => !keys.includes(k));
  if (extra !== undefined) bad(`${what} has unknown key '${extra.slice(0, 40)}'`);
  return v as Obj;
};
const list = (v: unknown, min: number, max: number, what: string): unknown[] => {
  if (!Array.isArray(v) || v.length < min || v.length > max) bad(`${what} needs ${min}..${max} entries`);
  return v as unknown[];
};
const num = (v: unknown, lo: number, hi: number, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) bad(`${what} must be ${lo}..${hi}`);
  return v as number;
};
const int = (v: unknown, lo: number, hi: number, what: string): number => { const n = num(v, lo, hi, what); if (!Number.isInteger(n)) bad(`${what} must be an integer`); return n; };
const vector = (v: unknown, limit: number, length: number, what: string): void => { list(v, length, length, what).forEach((n) => num(n, -limit, limit, what)); };
const name = (v: unknown, what: string): string => { if (typeof v !== 'string' || !/^[\w-]{1,60}$/.test(v)) bad(`${what} is not a valid id`); return v as string; };

const BODY_KEYS = ['id', 'mode', 'shape', 'position', 'orientation', 'mass', 'velocity', 'angularVelocity', 'friction', 'restitution', 'layer', 'collidesWith', 'ccd'];
/** [min, max] of every number a vehicle declares. */
const VEHICLE: Record<string, [number, number]> = {
  mass: [50, 1e5], wheelbase: [0.3, 10], trackWidth: [0.2, 5], wheelRadius: [0.05, 2], wheelWidth: [0.02, 1], comHeight: [0.05, 3], springRate: [1e3, 1e6],
  compressionDamping: [0, 1e5], reboundDamping: [0, 1e5], restLength: [0.02, 1], travel: [0.01, 1], friction: [0, 3], engineForce: [0, 1e5], brakeForce: [0, 1e5],
  maxSteerDeg: [1, 45], speedLimit: [0.1, 80],
};

function checkConfig(raw: Obj): PhysicsConfig {
  if (raw['gravity'] !== undefined) vector(raw['gravity'], 50, 3, 'gravity');
  const ids = new Set<string>();
  const claim = (v: unknown): string => { const id = name(v, 'id'); if (ids.has(id)) bad(`repeated id ${id}`); ids.add(id); return id; };
  const bodies = new Set<string>();
  for (const entry of list(raw['bodies'], 1, MAX_BODIES, 'bodies')) {
    const b = object(entry, BODY_KEYS, 'body');
    bodies.add(claim(b['id']));
    if (!['static', 'kinematic', 'dynamic'].includes(b['mode'] as string)) bad('body.mode');
    const shape = object(b['shape'], ['kind', 'half', 'radius', 'halfHeight'], 'shape');
    if (shape['kind'] === 'box') list(shape['half'], 3, 3, 'half').forEach((n) => num(n, 0.005, 500, 'half'));
    else if (shape['kind'] === 'sphere') num(shape['radius'], 0.005, 50, 'radius');
    else if (shape['kind'] === 'capsule') { num(shape['radius'], 0.005, 50, 'radius'); num(shape['halfHeight'], 0.005, 50, 'halfHeight'); }
    else bad('shape.kind');
    vector(b['position'], 1000, 3, 'position');
    if (b['orientation'] !== undefined) {
      vector(b['orientation'], 1, 4, 'orientation');
      if (Math.abs(Math.hypot(...(b['orientation'] as number[])) - 1) > 1e-3) bad('orientation must be a unit quaternion');
    }
    if (b['velocity'] !== undefined) vector(b['velocity'], 500, 3, 'velocity');
    if (b['angularVelocity'] !== undefined) vector(b['angularVelocity'], 500, 3, 'angularVelocity');
    if (b['mass'] !== undefined) num(b['mass'], 1e-3, 1e5, 'mass');
    if (b['friction'] !== undefined) num(b['friction'], 0, 2, 'friction');
    if (b['restitution'] !== undefined) num(b['restitution'], 0, 1, 'restitution');
    if (b['layer'] !== undefined) int(b['layer'], 0, 15, 'layer');
    if (b['collidesWith'] !== undefined) list(b['collidesWith'], 0, 16, 'collidesWith').forEach((n) => int(n, 0, 15, 'collidesWith'));
    if (b['ccd'] !== undefined && typeof b['ccd'] !== 'boolean') bad('ccd');
  }
  for (const entry of list(raw['joints'] ?? [], 0, MAX_JOINTS, 'joints')) {
    const j = object(entry, ['id', 'kind', 'a', 'b', 'anchorA', 'anchorB', 'axis', 'limits'], 'joint');
    claim(j['id']);
    if (!['fixed', 'hinge', 'slider'].includes(j['kind'] as string)) bad('joint.kind');
    if (!bodies.has(j['a'] as string) || !bodies.has(j['b'] as string) || j['a'] === j['b']) bad('a joint needs two different bodies');
    vector(j['anchorA'], 100, 3, 'anchorA'); vector(j['anchorB'], 100, 3, 'anchorB');
    if (j['axis'] !== undefined) { vector(j['axis'], 1, 3, 'axis'); if (Math.hypot(...(j['axis'] as number[])) < 0.1) bad('axis is too short'); }
    if (j['limits'] !== undefined) { vector(j['limits'], 100, 2, 'limits'); const [lo, hi] = j['limits'] as number[]; if (lo! > hi!) bad('limits are reversed'); }
  }
  for (const entry of list(raw['vehicles'] ?? [], 0, MAX_VEHICLES, 'vehicles')) {
    const v = object(entry, ['id', 'start', ...Object.keys(VEHICLE)], 'vehicle');
    claim(v['id']);
    const start = object(v['start'], ['x', 'z', 'yawDeg', 'speed'], 'start');
    num(start['x'], -1000, 1000, 'start.x'); num(start['z'], -1000, 1000, 'start.z');
    if (start['yawDeg'] !== undefined) num(start['yawDeg'], -360, 360, 'start.yawDeg');
    if (start['speed'] !== undefined) num(start['speed'], -80, 80, 'start.speed');
    for (const [key, [lo, hi]] of Object.entries(VEHICLE)) num(v[key], lo, hi, `vehicle.${key}`);
  }
  return { ...(raw['gravity'] ? { gravity: raw['gravity'] } : {}), bodies: raw['bodies'], joints: raw['joints'] ?? [], vehicles: raw['vehicles'] ?? [] } as PhysicsConfig;
}

/** The accepted range of an input key, or null when the key names nothing in this world. */
function inputRange(config: PhysicsConfig, key: string): [number, number] | null {
  const [id, field, rest] = key.split('.');
  if (rest !== undefined || !field) return null;
  if (config.vehicles?.some((v) => v.id === id)) return field === 'brake' ? [0, 1] : field === 'throttle' || field === 'steer' ? [-1, 1] : null;
  if (config.joints?.some((j) => j.id === id && j.kind !== 'fixed')) return field === 'speed' ? [-100, 100] : field === 'angle' && config.joints.some((j) => j.id === id && j.kind === 'hinge') ? [-Math.PI, Math.PI] : null;
  if (!config.bodies.some((b) => b.id === id)) return null;
  if (field === 'release' || field === 'attach') return [0, 1];
  if (/^q[xyzw]$/.test(field)) return [-1, 1];
  return /^[ftip][xyz]$/.test(field) ? [-1e5, 1e5] : null;
}

export function parsePhysicsAsset(bytes: Uint8Array): PhysicsAsset {
  if (bytes.byteLength > MAX_BYTES) bad('larger than 64 KiB');
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { bad('not valid JSON'); }
  const raw = object(parsed, ['format', 'version', 'gravity', 'bodies', 'joints', 'vehicles', 'events', 'inputs', 'bind'], 'declaration');
  if (raw['format'] !== 'vession.physics1' || raw['version'] !== 1) bad('format must be vession.physics1 version 1');
  const config = checkConfig(raw);
  const events = list(raw['events'] ?? [], 0, MAX_EVENTS, 'events').map((entry) => {
    const e = object(entry, ['tick', 'set'], 'event');
    int(e['tick'], 0, PHYSICS_MAX_TICKS, 'event.tick');
    const set = e['set'];
    if (!set || typeof set !== 'object' || Array.isArray(set)) bad('event.set');
    for (const [key, value] of Object.entries(set as Obj)) {
      const range = inputRange(config, key);
      if (!range) bad(`event names unknown input '${key.slice(0, 80)}'`);
      num(value, range[0], range[1], key);
    }
    return e as unknown as { tick: number; set: Record<string, number> };
  }).sort((a, b) => a.tick - b.tick);
  const inputs = list(raw['inputs'] ?? [], 0, MAX_INPUTS, 'inputs').map((entry) => {
    const i = object(entry, ['key', 'min', 'max'], 'input');
    const range = typeof i['key'] === 'string' ? inputRange(config, i['key']) : null;
    if (!range || /\.(?:release|attach|q[xyzw]|i[xyz])$/.test(i['key'] as string)) bad('a viewer input must be a force, torque, position, motor speed, hinge angle or driving control');
    const min = num(i['min'], range[0], range[1], 'input.min');
    num(i['max'], min, range[1], 'input.max');
    return i as unknown as PhysicsInput;
  });
  const parts = new Set<string>([...config.bodies.map((b) => b.id), ...(config.vehicles ?? []).flatMap((v) => [v.id, ...WHEELS.flatMap((w) => [`${v.id}.hub_${w}`, `${v.id}.spin_${w}`])])]);
  const seen = new Set<number>();
  const bind = list(raw['bind'], 1, MAX_BINDS, 'bind').map((entry) => {
    const b = object(entry, ['object', 'id', 'rotate'], 'bind');
    const at = int(b['object'], 0, 4095, 'bind.object');
    if (seen.has(at)) bad('bind.object must be unique');
    seen.add(at);
    if (!parts.has(b['id'] as string)) bad(`bind names '${String(b['id']).slice(0, 80)}', which this world does not move`);
    if (b['rotate'] !== undefined && typeof b['rotate'] !== 'boolean') bad('bind.rotate');
    return b as unknown as PhysicsBind;
  });
  return { config, events, inputs, bind };
}

/** Quaternion -> the lesson's angles in tenths of a degree (x first, then y, then z about fixed axes). A car heading of 90 degrees is a
 *  gimbal position, where only x - z is defined: it is put in x so a vehicle crossing it never flickers. */
function eulerTenths(q: Pick<Transform, 'qx' | 'qy' | 'qz' | 'qw'>): [number, number, number] {
  const { qx: x, qy: y, qz: z, qw: w } = q; const k = 1800 / Math.PI;
  const s = 2 * (w * y - z * x);
  if (Math.abs(s) > 0.99999) return [2 * Math.atan2(x, w) * k, Math.sign(s) * 900, 0];
  return [
    Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * k,
    Math.asin(s) * k,
    Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * k,
  ];
}

const between = (a: Transform, b: Transform, f: number): Transform => {
  const sign = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -1 : 1;
  const mix = (p: number, q: number): number => p + (q - p) * f;
  const t = { px: mix(a.px, b.px), py: mix(a.py, b.py), pz: mix(a.pz, b.pz), qx: mix(a.qx, sign * b.qx), qy: mix(a.qy, sign * b.qy), qz: mix(a.qz, sign * b.qz), qw: mix(a.qw, sign * b.qw) };
  const n = Math.hypot(t.qx, t.qy, t.qz, t.qw) || 1;
  return { ...t, qx: t.qx / n, qy: t.qy / n, qz: t.qz / n, qw: t.qw / n };
};

/** Adds a vehicle's picture parts: its root on the ground below the centre of mass, and each hub and wheel spin relative to that root. */
function vehicleParts(out: WorldState, adapter: RapierAdapter, v: VehicleDynamics): void {
  const t = out[v.id]!;
  const down = [2 * (t.qx * t.qy - t.qw * t.qz), 1 - 2 * (t.qx * t.qx + t.qz * t.qz), 2 * (t.qy * t.qz + t.qw * t.qx)].map((c) => -c * v.comHeight);
  out[v.id] = { ...t, px: t.px + down[0]!, py: t.py + down[1]!, pz: t.pz + down[2]! };
  const sag = (v.mass * 9.81) / (4 * v.springRate);
  adapter.vehicle(v.id).wheels.forEach((w, i) => {
    out[`${v.id}.hub_${w.name}`] = {
      px: i < 2 ? v.wheelbase / 2 : -v.wheelbase / 2, py: v.wheelRadius + v.restLength - sag - w.suspensionLength, pz: i % 2 ? v.trackWidth / 2 : -v.trackWidth / 2,
      qx: 0, qy: Math.sin(w.steerRad / 2), qz: 0, qw: Math.cos(w.steerRad / 2),
    };
    out[`${v.id}.spin_${w.name}`] = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: Math.sin(-w.rotationRad / 2), qw: Math.cos(-w.rotationRad / 2) };
  });
}

export type PhysicsPose = Partial<Pick<SpatialObjectState, 'position' | 'rotationTenths'>>;

export class LessonPhysics {
  private adapter: RapierAdapter | null;
  /** Every committed tick so far (at most 601), so a backward seek never re-simulates. */
  private readonly frames = new Map<number, WorldState>();
  /** The tick the solver is at, and the inputs it is holding there. */
  private at = 0;
  private held: Record<string, number> = {};
  /** The viewer's changes, each acting from its tick. */
  private viewer: { tick: number; key: string; value: number }[] = [];
  private shown = 0;
  private last: WorldState;
  error: string | null = null;
  readonly deformation = undefined;

  constructor(private readonly asset: PhysicsAsset, rapier: RapierApi, private readonly options: { durationTicks: number }) {
    this.adapter = rapierAdapter(rapier, asset.config);
    this.adapter.initialize({});
    this.last = this.read();
    this.frames.set(0, this.last);
  }

  private read(): WorldState {
    const out = this.adapter!.state();
    for (const v of this.asset.config.vehicles ?? []) vehicleParts(out, this.adapter!, v);
    return out;
  }

  private restart(): void { this.adapter!.reset(); this.at = 0; this.held = {}; }

  private stepTick(): void {
    const tick = this.at + 1;
    // Impulses act once, on the first solver step of their tick; every other value is held until changed.
    const once: Record<string, number> = {};
    for (const e of this.asset.events) if (e.tick === tick - 1) for (const [key, value] of Object.entries(e.set)) (/\.i[xyz]$/.test(key) ? once : this.held)[key] = value;
    for (const c of this.viewer) if (c.tick === tick - 1) this.held[c.key] = c.value;
    for (let i = 0; i < 6; i++) this.adapter!.step(PHYSICS_DT, i === 0 ? { ...this.held, ...once } : this.held);
    this.at = tick;
    this.frames.set(tick, this.read());
  }

  private frame(tick: number): WorldState {
    const hit = this.frames.get(tick);
    if (hit) return (this.last = hit);
    if (!this.adapter) return this.last;
    try {
      if (this.at > tick) this.restart();
      while (this.at < tick) this.stepTick();
      this.error = null;
    } catch (e) { this.error = e instanceof Error ? e.message : 'physics step refused'; }
    return (this.last = this.frames.get(tick) ?? this.last);
  }

  private clamp(tick: number): number { return Math.max(0, Math.min(this.options.durationTicks, Number.isFinite(tick) ? tick : 0)); }

  /** Every body and vehicle part at a whole tick: what a recording of this world is baked from. */
  worldAt(tick: number): WorldState { return this.frame(Math.floor(this.clamp(tick))); }

  /** Poses of the bound objects at `tick` (scene ticks), by spatial object id. */
  posesAt(spatial: SpatialState, tick: number): Map<number, PhysicsPose> {
    const t = this.clamp(tick), k = Math.floor(t + 1e-9), f = Math.max(0, t - k);
    const a = this.frame(k), b = f > 1e-9 ? this.frame(k + 1) : a;
    const ordered = [...spatial.objects.values()].sort((x, y) => x.order - y.order);
    const posed = new Map<number, PhysicsPose>();
    for (const bind of this.asset.bind) {
      const o = ordered[bind.object];
      if (!o) continue; // not declared yet at this tick
      const p = between(a[bind.id]!, b[bind.id]!, f);
      posed.set(o.id, { position: [p.px * 1e6, p.py * 1e6, p.pz * 1e6], ...(bind.rotate ? { rotationTenths: eulerTenths(p) } : {}) });
    }
    return posed;
  }

  /** The lesson's spatial state with bound objects posed by the physics world at `tick`. The input is not changed. */
  apply(spatial: SpatialState, tick: number): SpatialState {
    this.shown = Math.floor(this.clamp(tick) + 1e-9);
    const posed = this.posesAt(spatial, tick);
    return { ...spatial, objects: new Map([...spatial.objects].map(([id, o]) => [id, posed.has(id) ? { ...o, ...posed.get(id) } : o])), tracks: spatial.tracks.filter((tr) => !(posed.has(tr.targetId) && DRIVEN.has(tr.op))) };
  }

  inputs(): PhysicsInput[] { return this.asset.inputs.map((i) => ({ ...i })); }
  releasesAt(): { effector: string; tick: number }[] { return []; }

  /** A viewer value acting from the tick on screen. Earlier history is kept; later viewer changes are dropped, authored events are not. */
  input(key: string, value: number): { ok: true } | { ok: false; reason: string } {
    if (!this.adapter) return { ok: false, reason: 'the physics world has stopped' };
    const allowed = this.asset.inputs.find((i) => i.key === key);
    if (!allowed) return { ok: false, reason: 'this lesson does not allow that input' };
    if (!Number.isFinite(value) || value < allowed.min || value > allowed.max) return { ok: false, reason: `value must be ${allowed.min}..${allowed.max}` };
    const tick = Math.min(this.shown, this.options.durationTicks - 1);
    this.viewer = [...this.viewer.filter((c) => c.tick < tick || (c.tick === tick && c.key !== key)), { tick, key, value }];
    for (const t of [...this.frames.keys()]) if (t > tick) this.frames.delete(t);
    if (this.at > tick) this.restart();
    return { ok: true };
  }

  dispose(): void { this.frames.clear(); this.adapter?.dispose(); this.adapter = null; }
}

/** Convenience for hosts: initialise the Rapier module they imported and build the world. */
export async function createLessonPhysics(asset: PhysicsAsset, rapierModule: unknown, options: { durationTicks: number }): Promise<LessonPhysics> {
  return new LessonPhysics(asset, await initRapier(rapierModule), options);
}
