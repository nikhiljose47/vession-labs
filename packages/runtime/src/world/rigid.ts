/** I04 — in-house bounded rigid-body adapter (owner decision 2026-12-06: no Rapier/WASM, no new dependency). A deterministic fixed-step FamilyAdapter
 *  behind the F04/F05 world contract: no clock, no RAF, no DOM; reached only through `@vession/runtime/world`, never the runtime barrel.
 *
 *  TWO PATHS. By default (below) dynamic bodies only translate. With `rotation: true` the six-degree-of-freedom path in rigid-rotation.ts runs
 *  instead (ADR 0105); the default path's results are unchanged by it.
 *
 *  Declared validity of the default path (do not exceed): bodies are spheres or AXIS-ALIGNED boxes; dynamic bodies translate only (no contact torque, no rolling);
 *  box-box contact uses AABB overlap. A hinged or slid body is a 1-DOF constrained body and does not collide (its limits are its only contact).
 *  Holding (ADR 0101): a dynamic body given input `<id>.hold` = 1 with `<id>.px/py/pz` moves like a kinematic body for that step (it pushes, nothing pushes it);
 *  the first step without `hold` releases it and it keeps the velocity of its last held step. `hold` must be supplied on every held step.
 *  Integration is velocity Verlet (exact for constant acceleration); contacts are position correction plus sequential impulses with Coulomb friction; restitution of a pair is the larger of the two.
 *  No engineering load-rating or vehicle-safety claim. Units: SI (m, kg, s, rad); +y up. */
import { IDENTITY, WORLD_CONVENTION, rotate } from './coordinator.js';
import { rotationalRigidAdapter } from './rigid-rotation.js';
import type { Quat, RigidShape } from './rigid-geometry.js';
import { ADAPTER_INTERFACE_VERSION, MAX_COORD, type AdapterSnapshot, type FamilyDescriptor, type FrameOutput, type QualityRequest, type RigidAdapter, type Transform, type WorldState, AdapterUnavailable } from './contract.js';

export const RIGID_SOLVER_VERSION = 2;
export const RIGID_LIMITS = { maxBodies: 64, maxConstraints: 16, maxEvents: 4096, maxSubsteps: 8, maxIterations: 16 } as const;
type V3 = [number, number, number];
const ID_RE = /^[\w.@:-]{1,80}$/;

export type { Quat, RigidShape };
export type BodyMode = 'static' | 'kinematic' | 'dynamic';
export interface RigidBodySpec {
  id: string; mode: BodyMode; shape: RigidShape; position: V3; velocity?: V3;
  /** kg; required and > 0 for dynamic bodies */ mass?: number; friction?: number; restitution?: number;
  /** rotation path only: starting orientation as a unit quaternion [x, y, z, w] */ orientation?: Quat;
  /** rotation path only: rad/s, world frame */ angularVelocity?: V3;
  /** collision layer index 0..31 (default 0) */ layer?: number; /** bit mask of layers this body collides with (default all) */ mask?: number;
}
/** 1-DOF rotation about `axis` through `pivot`. The body centre sits at `offset` (world frame, axis-aligned box at angle 0). */
export interface HingeSpec {
  id: string; shape: RigidShape; mass: number; pivot: V3; axis: V3; offset: V3; limits: [number, number]; angle?: number; inertia?: number; damping?: number; limitRestitution?: number;
}
/** 1-DOF translation along `axis`; `anchor` is the body centre at s = 0. */
export interface SliderSpec { id: string; shape: RigidShape; mass: number; anchor: V3; axis: V3; limits: [number, number]; offset?: number; limitRestitution?: number }
/** Rotation path only. Joins body `b` to body `a` (omit `a` to join it to the world). `anchor` and `axis` are in the world frame at the start;
 *  the hinge angle and slider offset are zero there. `limits` are radians (inside +-pi) or metres; `motor.maxForce` is N m or N. */
export interface JointSpec {
  id: string; kind: 'fixed' | 'hinge' | 'slider'; a?: string; b: string; anchor: V3; axis?: V3; limits?: [number, number];
  motor?: { speed: number; maxForce: number }; /** let the two joined bodies collide with each other (default false) */ collide?: boolean;
}
export interface RigidConfig {
  /** enables rotation: torque, inertia, rolling, oriented boxes and joints (ADR 0105) */ rotation?: boolean;
  joints?: JointSpec[]; /** rotation path only: minimum substeps per step (default 2) and spin limit in rad/s (default 60) */ substeps?: number; maxSpin?: number;
  bodies: RigidBodySpec[]; hinges?: HingeSpec[]; sliders?: SliderSpec[]; gravity?: V3; fixedDt?: number; maxSpeed?: number; iterations?: number; restThreshold?: number;
}
export interface ContactEvent { step: number; type: 'contact-begin' | 'contact-end'; a: string; b: string; /** approach speed along the normal at first contact (begin only) */ speed: number }
export interface PickProxy { id: string; kind: 'box' | 'sphere'; center: V3; half?: V3; radius?: number; mode: BodyMode | 'hinge' | 'slider'; orientation?: Quat }
export interface RigidStats { maxPenetration: number; steps: number; events: number }
/** How far a joint is from its constraint: `position` is the hinge angle or slider offset, `error` metres, `angleError` radians. */
export interface JointState { id: string; kind: JointSpec['kind']; position: number; error: number; angleError: number }
export type RigidSolver = RigidAdapter & {
  step(fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput;
  events(): ContactEvent[]; stats(): RigidStats; pickProxies(): PickProxy[]; pick(origin: V3, dir: V3): { id: string; distance: number } | null;
  /** rotation path only */ motion?(id: string): { velocity: V3; angularVelocity: V3 };
  /** rotation path only */ joints?(): JointState[];
};

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const fin3 = (v: readonly number[] | undefined): boolean => v !== undefined && v.length === 3 && v.every(fin) && v.every((x) => Math.abs(x) <= MAX_COORD);
const len = (v: V3): number => Math.hypot(v[0], v[1], v[2]);
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const checkShape = (id: string, s: RigidShape): string[] => {
  if (s.kind === 'sphere') return fin(s.radius) && s.radius > 0 && s.radius <= 1000 ? [] : [`${id}: sphere radius must be finite and in (0, 1000]`];
  if (s.kind === 'box') return s.half && s.half.length === 3 && s.half.every((h) => fin(h) && h > 0 && h <= 1000) ? [] : [`${id}: box half extents must be finite and in (0, 1000]`];
  return [`${id}: unsupported shape (only box and sphere)`];
};
const minDim = (s: RigidShape): number => (s.kind === 'sphere' ? s.radius : Math.min(...s.half));

/** Every problem with a configuration, found BEFORE anything is allocated. */
export function validateRigidConfig(c: RigidConfig): string[] {
  const e: string[] = []; const hinges = c.hinges ?? [], sliders = c.sliders ?? [];
  if (c.bodies.length + hinges.length + sliders.length > RIGID_LIMITS.maxBodies) return [`more than ${RIGID_LIMITS.maxBodies} bodies`];
  if (hinges.length + sliders.length > RIGID_LIMITS.maxConstraints) return [`more than ${RIGID_LIMITS.maxConstraints} constraints`];
  const ids = new Set<string>(); const claim = (id: string): void => { if (!ID_RE.test(id)) e.push(`bad id ${String(id).slice(0, 20)}`); else if (ids.has(id)) e.push(`duplicate id ${id}`); ids.add(id); };
  if (c.fixedDt !== undefined && !(fin(c.fixedDt) && c.fixedDt > 1e-4 && c.fixedDt <= 0.1)) e.push('fixedDt must be in (1e-4, 0.1]');
  if (c.maxSpeed !== undefined && !(fin(c.maxSpeed) && c.maxSpeed > 0 && c.maxSpeed <= 1000)) e.push('maxSpeed must be in (0, 1000]');
  if (c.iterations !== undefined && !(Number.isInteger(c.iterations) && c.iterations >= 1 && c.iterations <= RIGID_LIMITS.maxIterations)) e.push(`iterations must be an integer in 1..${RIGID_LIMITS.maxIterations}`);
  if (c.gravity !== undefined && !fin3(c.gravity)) e.push('gravity must be three finite numbers');
  for (const b of c.bodies) {
    claim(b.id); e.push(...checkShape(b.id, b.shape));
    if (b.mode !== 'static' && b.mode !== 'kinematic' && b.mode !== 'dynamic') e.push(`${b.id}: bad mode`);
    if (!fin3(b.position)) e.push(`${b.id}: position must be finite and within ${MAX_COORD}`);
    if (b.velocity !== undefined && (!fin3(b.velocity) || len(b.velocity) > (c.maxSpeed ?? 50))) e.push(`${b.id}: velocity must be finite and within maxSpeed`);
    if (b.mode === 'dynamic' && !(fin(b.mass) && b.mass > 0 && b.mass <= 1e9)) e.push(`${b.id}: dynamic mass must be finite and > 0`);
    if (b.friction !== undefined && !(fin(b.friction) && b.friction >= 0 && b.friction <= 5)) e.push(`${b.id}: friction must be in 0..5`);
    if (b.restitution !== undefined && !(fin(b.restitution) && b.restitution >= 0 && b.restitution <= 1)) e.push(`${b.id}: restitution must be in 0..1`);
    if (b.layer !== undefined && !(Number.isInteger(b.layer) && b.layer >= 0 && b.layer <= 31)) e.push(`${b.id}: layer must be an integer 0..31`);
    if (b.mask !== undefined && !(Number.isInteger(b.mask) && b.mask >= 0 && b.mask <= 0xffffffff)) e.push(`${b.id}: mask must be a 32-bit unsigned integer`);
  }
  const axisOk = (id: string, a: V3): void => { if (!fin3(a) || len(a) < 1e-9) e.push(`${id}: axis must be finite and non-zero`); };
  const limOk = (id: string, l: readonly [number, number]): void => { if (!l || !fin(l[0]) || !fin(l[1]) || l[0] > l[1]) e.push(`${id}: limits must be finite and ordered`); };
  for (const h of hinges) {
    claim(h.id); e.push(...checkShape(h.id, h.shape)); axisOk(h.id, h.axis); limOk(h.id, h.limits);
    if (!fin(h.mass) || h.mass <= 0) e.push(`${h.id}: mass must be finite and > 0`);
    if (!fin3(h.pivot) || !fin3(h.offset)) e.push(`${h.id}: pivot and offset must be finite`);
    if (h.inertia !== undefined && !(fin(h.inertia) && h.inertia > 0)) e.push(`${h.id}: inertia must be finite and > 0`);
    if (h.damping !== undefined && !(fin(h.damping) && h.damping >= 0)) e.push(`${h.id}: damping must be >= 0`);
    if (h.limitRestitution !== undefined && !(fin(h.limitRestitution) && h.limitRestitution >= 0 && h.limitRestitution <= 1)) e.push(`${h.id}: limitRestitution must be in 0..1`);
    if (h.angle !== undefined && (!fin(h.angle) || (h.limits && (h.angle < h.limits[0] || h.angle > h.limits[1])))) e.push(`${h.id}: initial angle must lie inside its limits`);
    if (h.shape?.kind === 'box' && fin3(h.axis) && len(h.axis) > 1e-9 && fin3(h.offset) && hingeInertia(h) <= 0) e.push(`${h.id}: degenerate inertia about the axis`);
  }
  for (const s of sliders) {
    claim(s.id); e.push(...checkShape(s.id, s.shape)); axisOk(s.id, s.axis); limOk(s.id, s.limits);
    if (!fin(s.mass) || s.mass <= 0) e.push(`${s.id}: mass must be finite and > 0`);
    if (!fin3(s.anchor)) e.push(`${s.id}: anchor must be finite`);
    if (s.offset !== undefined && (!fin(s.offset) || (s.limits && (s.offset < s.limits[0] || s.offset > s.limits[1])))) e.push(`${s.id}: initial offset must lie inside its limits`);
  }
  e.push(...checkRotation(c, ids));
  return e;
}

/** Rules for the rotation path; on the default path its fields are refused rather than silently ignored. */
function checkRotation(c: RigidConfig, ids: Set<string>): string[] {
  const e: string[] = []; const joints = c.joints ?? [];
  if (c.rotation !== true) {
    if (c.rotation !== undefined && c.rotation !== false) e.push('rotation must be true or false');
    if (c.joints !== undefined || c.substeps !== undefined || c.maxSpin !== undefined || c.bodies.some((b) => b.orientation !== undefined || b.angularVelocity !== undefined)) e.push('joints, substeps, maxSpin, orientation and angularVelocity need rotation: true');
    return e;
  }
  if (c.hinges?.length || c.sliders?.length) e.push('with rotation: true use joints, not hinges or sliders');
  if (joints.length > RIGID_LIMITS.maxConstraints) return [`more than ${RIGID_LIMITS.maxConstraints} constraints`];
  if (c.substeps !== undefined && !(Number.isInteger(c.substeps) && c.substeps >= 1 && c.substeps <= RIGID_LIMITS.maxSubsteps)) e.push(`substeps must be an integer in 1..${RIGID_LIMITS.maxSubsteps}`);
  if (c.maxSpin !== undefined && !(fin(c.maxSpin) && c.maxSpin > 0 && c.maxSpin <= 200)) e.push('maxSpin must be in (0, 200]');
  for (const b of c.bodies) {
    if (b.orientation !== undefined && !(b.orientation.length === 4 && b.orientation.every(fin) && Math.abs(Math.hypot(...b.orientation) - 1) < 1e-6)) e.push(`${b.id}: orientation must be a unit quaternion`);
    if (b.angularVelocity !== undefined && (!fin3(b.angularVelocity) || len(b.angularVelocity) > (c.maxSpin ?? 60))) e.push(`${b.id}: angularVelocity must be finite and within maxSpin`);
  }
  const bodies = new Map(c.bodies.map((b) => [b.id, b]));
  for (const j of joints) {
    if (!ID_RE.test(j.id) || ids.has(j.id)) e.push(`bad or duplicate joint id ${String(j.id).slice(0, 20)}`); ids.add(j.id);
    if (j.kind !== 'fixed' && j.kind !== 'hinge' && j.kind !== 'slider') e.push(`${j.id}: unsupported joint (only fixed, hinge and slider)`);
    if (bodies.get(j.b)?.mode !== 'dynamic') e.push(`${j.id}: b must be a dynamic body`);
    if (j.a !== undefined && (!bodies.has(j.a) || j.a === j.b)) e.push(`${j.id}: a must be another body, or omitted for the world`);
    if (!fin3(j.anchor)) e.push(`${j.id}: anchor must be finite`);
    if (j.kind !== 'fixed' && (!fin3(j.axis) || len(j.axis as V3) < 1e-9)) e.push(`${j.id}: axis must be finite and non-zero`);
    if (j.limits !== undefined && !(fin(j.limits[0]) && fin(j.limits[1]) && j.limits[0] <= 0 && j.limits[1] >= 0 && (j.kind !== 'hinge' || (j.limits[0] > -3.1 && j.limits[1] < 3.1)))) e.push(`${j.id}: limits must be finite, include 0 and, for a hinge, lie inside +-3.1 rad`);
    if (j.motor !== undefined && !(fin(j.motor.speed) && fin(j.motor.maxForce) && j.motor.maxForce >= 0 && j.motor.maxForce <= 1e9)) e.push(`${j.id}: motor needs a finite speed and maxForce >= 0`);
    if (j.kind === 'fixed' && (j.limits || j.motor)) e.push(`${j.id}: a fixed joint has no limits or motor`);
  }
  return e;
}

const unit = (a: V3): V3 => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
/** Fastest a driven hinge turns, rad/s (`<id>.angle`, ADR 0104 amendment). */
const HINGE_DRIVE_RATE = 2;

/** Moment of inertia about the (unit) hinge axis through the pivot: box about its centre plus the parallel-axis term; a sphere uses 2/5 m r². */
function hingeInertia(h: HingeSpec): number {
  if (h.inertia !== undefined) return h.inertia;
  const a = unit(h.axis); const m = h.mass; let ic: number;
  if (h.shape.kind === 'sphere') ic = 0.4 * m * h.shape.radius ** 2;
  else { const [hx, hy, hz] = h.shape.half; ic = (m / 3) * (a[0] ** 2 * (hy * hy + hz * hz) + a[1] ** 2 * (hx * hx + hz * hz) + a[2] ** 2 * (hx * hx + hy * hy)); }
  const along = dot(h.offset, a); const perp2 = dot(h.offset, h.offset) - along * along;
  return ic + m * Math.max(0, perp2);
}
const axisAngleQ = (a: V3, th: number): Transform => { const s = Math.sin(th / 2); return { px: 0, py: 0, pz: 0, qx: a[0] * s, qy: a[1] * s, qz: a[2] * s, qw: Math.cos(th / 2) }; };

interface Body { spec: RigidBodySpec; inv: number; p: V3; v: V3; target: V3; layerBit: number; mask: number; fric: number; rest: number; held: boolean }
interface Hinge { spec: HingeSpec; axis: V3; I: number; th: number; w: number; rest: number }
interface Slider { spec: SliderSpec; axis: V3; s: number; v: number; rest: number }
interface Contact { nx: number; ny: number; nz: number; depth: number }

const half = (s: RigidShape): V3 => (s.kind === 'box' ? s.half : [s.radius, s.radius, s.radius]);
/** Contact normal points from A to B. Null when not overlapping. Shapes are axis-aligned. */
function contact(a: RigidShape, pa: V3, b: RigidShape, pb: V3): Contact | null {
  if (a.kind === 'sphere' && b.kind === 'sphere') {
    const d: V3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]; const dist = len(d); const r = a.radius + b.radius;
    if (dist >= r) return null;
    return dist < 1e-12 ? { nx: 0, ny: 1, nz: 0, depth: r } : { nx: d[0] / dist, ny: d[1] / dist, nz: d[2] / dist, depth: r - dist };
  }
  if (a.kind === 'box' && b.kind === 'sphere') { const c = contact(b, pb, a, pa); return c && { nx: -c.nx, ny: -c.ny, nz: -c.nz, depth: c.depth }; }
  if (a.kind === 'sphere' && b.kind === 'box') {
    const h = b.half; const q: V3 = [0, 1, 2].map((i) => Math.max(pb[i] as number - (h[i] as number), Math.min(pb[i] as number + (h[i] as number), pa[i] as number))) as V3;
    const d: V3 = [pa[0] - q[0], pa[1] - q[1], pa[2] - q[2]]; const dist = len(d);
    if (dist > 1e-12) return dist >= a.radius ? null : { nx: -d[0] / dist, ny: -d[1] / dist, nz: -d[2] / dist, depth: a.radius - dist };
    let k = 0, best = Infinity;
    for (let i = 0; i < 3; i++) { const pen = (h[i] as number) - Math.abs((pa[i] as number) - (pb[i] as number)) + a.radius; if (pen < best) { best = pen; k = i; } }
    const sgn = (pa[k] as number) >= (pb[k] as number) ? 1 : -1; const n: V3 = [0, 0, 0]; n[k] = -sgn;
    return { nx: n[0], ny: n[1], nz: n[2], depth: best };
  }
  const ha = half(a), hb = half(b); let k = 0, best = Infinity;
  for (let i = 0; i < 3; i++) { const o = (ha[i] as number) + (hb[i] as number) - Math.abs((pb[i] as number) - (pa[i] as number)); if (o <= 0) return null; if (o < best) { best = o; k = i; } }
  const n: V3 = [0, 0, 0]; n[k] = (pb[k] as number) >= (pa[k] as number) ? 1 : -1;
  return { nx: n[0], ny: n[1], nz: n[2], depth: best };
}

export function rigidAdapter(config: RigidConfig): RigidSolver {
  const problems = validateRigidConfig(config); // budgets and validity first: nothing is allocated on failure
  if (problems.length) throw new Error(`rigid config rejected: ${problems.slice(0, 4).join('; ')}`);
  const g: V3 = [...(config.gravity ?? WORLD_CONVENTION.gravity)] as V3;
  if (config.rotation) return rotationalRigidAdapter(config, g);
  const dt = config.fixedDt ?? 1 / 60; const maxSpeed = config.maxSpeed ?? 50;
  const iters = config.iterations ?? 4; const restThr = config.restThreshold ?? 0.5;
  const bodies: Body[] = [...config.bodies].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({
    spec: s, inv: s.mode === 'dynamic' ? 1 / (s.mass as number) : 0, p: [...s.position] as V3, v: [...(s.mode === 'static' ? [0, 0, 0] : (s.velocity ?? [0, 0, 0]))] as V3,
    target: [...s.position] as V3, layerBit: 2 ** (s.layer ?? 0), mask: s.mask ?? 0xffffffff, fric: s.friction ?? 0.5, rest: s.restitution ?? 0, held: false,
  }));
  const hinges: Hinge[] = [...(config.hinges ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({ spec: s, axis: unit(s.axis), I: hingeInertia(s), th: s.angle ?? 0, w: 0, rest: s.limitRestitution ?? 0 }));
  const sliders: Slider[] = [...(config.sliders ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({ spec: s, axis: unit(s.axis), s: s.offset ?? 0, v: 0, rest: s.limitRestitution ?? 0 }));
  const free = bodies.filter((b) => b.spec.mode !== 'static');
  const dyn = bodies.filter((b) => b.spec.mode === 'dynamic');
  let contacts = new Set<string>(); let log: ContactEvent[] = []; let cursor = 0; let stepNo = 0; let maxPen = 0; let ready = false; let kinV = new Map<string, V3>();

  const hingeAlpha = (h: Hinge, th: number, w: number, torque: number): number => {
    const r = rotate(axisAngleQ(h.axis, th), h.spec.offset); const F: V3 = [g[0] * h.spec.mass, g[1] * h.spec.mass, g[2] * h.spec.mass];
    return (torque + dot(h.axis, crossV(r, F)) - (h.spec.damping ?? 0) * w) / h.I;
  };
  const setHeld = (b: Body, held: boolean): void => { b.held = held; if (b.spec.mode === 'dynamic') b.inv = held ? 0 : 1 / (b.spec.mass as number); };
  const driven = (b: Body): boolean => b.held || b.spec.mode === 'kinematic';
  const reset = (): void => {
    for (const b of bodies) { b.p = [...b.spec.position] as V3; b.v = [...(b.spec.mode === 'static' ? [0, 0, 0] : (b.spec.velocity ?? [0, 0, 0]))] as V3; b.target = [...b.spec.position] as V3; setHeld(b, false); }
    for (const h of hinges) { h.th = h.spec.angle ?? 0; h.w = 0; } for (const s of sliders) { s.s = s.spec.offset ?? 0; s.v = 0; }
    contacts = new Set(); log = []; cursor = 0; stepNo = 0; maxPen = 0; kinV = new Map();
  };
  const world = (): WorldState => {
    const w: WorldState = {};
    for (const b of free) w[b.spec.id] = { ...IDENTITY, px: b.p[0], py: b.p[1], pz: b.p[2] };
    for (const h of hinges) {
      const q = axisAngleQ(h.axis, h.th); const r = rotate(q, h.spec.offset);
      w[h.spec.id] = { px: h.spec.pivot[0] + r[0], py: h.spec.pivot[1] + r[1], pz: h.spec.pivot[2] + r[2], qx: q.qx, qy: q.qy, qz: q.qz, qw: q.qw };
    }
    for (const s of sliders) w[s.spec.id] = { ...IDENTITY, px: s.spec.anchor[0] + s.axis[0] * s.s, py: s.spec.anchor[1] + s.axis[1] * s.s, pz: s.spec.anchor[2] + s.axis[2] * s.s };
    return w;
  };
  const clampSpeed = (v: V3): void => { const l = len(v); if (l > maxSpeed) { const k = maxSpeed / l; v[0] *= k; v[1] *= k; v[2] *= k; } };

  const sub = (h: number, input: Readonly<Record<string, number>>, last: boolean): void => {
    for (const b of dyn) {
      if (b.held) continue;
      const m = b.spec.mass as number; const a: V3 = [g[0] + (input[`${b.spec.id}.fx`] ?? 0) / m, g[1] + (input[`${b.spec.id}.fy`] ?? 0) / m, g[2] + (input[`${b.spec.id}.fz`] ?? 0) / m];
      for (let i = 0; i < 3; i++) { b.p[i] = (b.p[i] as number) + (b.v[i] as number) * h + 0.5 * (a[i] as number) * h * h; b.v[i] = (b.v[i] as number) + (a[i] as number) * h; }
      clampSpeed(b.v);
    }
    for (const b of bodies) if (driven(b)) { const v = kinV.get(b.spec.id) as V3; for (let i = 0; i < 3; i++) b.p[i] = last ? (b.target[i] as number) : (b.p[i] as number) + (v[i] as number) * h; b.v = [...v] as V3; }
    for (const s of sliders) {
      const a = (input[`${s.spec.id}.force`] ?? 0) / s.spec.mass + dot(g, s.axis);
      let p = s.s + s.v * h + 0.5 * a * h * h; let v = s.v + a * h; const [lo, hi] = s.spec.limits;
      if (p > hi) { p = hi; if (v > 0) v = s.rest === 0 ? 0 : -s.rest * v; } else if (p < lo) { p = lo; if (v < 0) v = s.rest === 0 ? 0 : -s.rest * v; }
      s.s = p; s.v = v;
    }
    for (const c of hinges) {
      const drive = input[`${c.spec.id}.angle`];
      if (drive !== undefined) { // a driven angle (host control): inside the limits, at a bounded rate; gravity and torque do not act
        const goal = Math.min(c.spec.limits[1], Math.max(c.spec.limits[0], drive)), step = HINGE_DRIVE_RATE * h;
        const th = c.th + Math.min(step, Math.max(-step, goal - c.th));
        c.w = (th - c.th) / h; c.th = th; continue;
      }
      const tq = input[`${c.spec.id}.torque`] ?? 0; const a0 = hingeAlpha(c, c.th, c.w, tq);
      let th = c.th + c.w * h + 0.5 * a0 * h * h; const wp = c.w + a0 * h; const a1 = hingeAlpha(c, th, wp, tq); let w = c.w + 0.5 * (a0 + a1) * h; const [lo, hi] = c.spec.limits;
      if (th > hi) { th = hi; if (w > 0) w = c.rest === 0 ? 0 : -c.rest * w; } else if (th < lo) { th = lo; if (w < 0) w = c.rest === 0 ? 0 : -c.rest * w; }
      c.th = th; c.w = w;
    }
    // contacts: pairs with at least one dynamic body, sorted by (idA, idB); fixed iteration count
    const pairs: { a: Body; b: Body; key: string; acc: number; approach: number }[] = [];
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i] as Body, b = bodies[j] as Body;
      if (a.inv === 0 && b.inv === 0) continue;
      if (!((a.layerBit & b.mask) !== 0 && (b.layerBit & a.mask) !== 0)) continue;
      pairs.push({ a, b, key: `${a.spec.id}|${b.spec.id}`, acc: 0, approach: 0 });
    }
    const now = new Set<string>();
    for (let it = 0; it < iters; it++) for (const pr of pairs) {
      const c = contact(pr.a.spec.shape, pr.a.p, pr.b.spec.shape, pr.b.p); if (!c) continue;
      const w = pr.a.inv + pr.b.inv; const n: V3 = [c.nx, c.ny, c.nz]; now.add(pr.key);
      if (it === 0) maxPen = Math.max(maxPen, c.depth);
      for (let i = 0; i < 3; i++) { pr.a.p[i] = (pr.a.p[i] as number) - (n[i] as number) * c.depth * (pr.a.inv / w); pr.b.p[i] = (pr.b.p[i] as number) + (n[i] as number) * c.depth * (pr.b.inv / w); }
      const rel: V3 = [pr.b.v[0] - pr.a.v[0], pr.b.v[1] - pr.a.v[1], pr.b.v[2] - pr.a.v[2]]; const vn = dot(rel, n);
      if (vn < 0) {
        if (it === 0) pr.approach = Math.max(pr.approach, -vn);
        const e = -vn < restThr ? 0 : Math.max(pr.a.rest, pr.b.rest); const j = (-(1 + e) * vn) / w; pr.acc += j;
        for (let i = 0; i < 3; i++) { pr.a.v[i] = (pr.a.v[i] as number) - (n[i] as number) * j * pr.a.inv; pr.b.v[i] = (pr.b.v[i] as number) + (n[i] as number) * j * pr.b.inv; }
      }
      const rel2: V3 = [pr.b.v[0] - pr.a.v[0], pr.b.v[1] - pr.a.v[1], pr.b.v[2] - pr.a.v[2]]; const vn2 = dot(rel2, n);
      const t: V3 = [rel2[0] - vn2 * n[0], rel2[1] - vn2 * n[1], rel2[2] - vn2 * n[2]]; const tl = len(t);
      if (tl > 1e-12 && pr.acc > 0) {
        const mu = Math.sqrt(pr.a.fric * pr.b.fric); const jt = Math.min(tl / w, mu * pr.acc);
        for (let i = 0; i < 3; i++) { const d = ((t[i] as number) / tl) * jt; pr.a.v[i] = (pr.a.v[i] as number) + d * pr.a.inv; pr.b.v[i] = (pr.b.v[i] as number) - d * pr.b.inv; }
      }
    }
    const keys = [...new Set([...contacts, ...now])].sort();
    for (const k of keys) {
      const was = contacts.has(k), is = now.has(k); if (was === is) continue;
      if (cursor >= RIGID_LIMITS.maxEvents) throw new Error(`contact event log exceeds ${RIGID_LIMITS.maxEvents}`);
      const [a, b] = k.split('|') as [string, string]; const pr = pairs.find((x) => x.key === k);
      const ev: ContactEvent = { step: stepNo, type: is ? 'contact-begin' : 'contact-end', a, b, speed: is ? (pr?.approach ?? 0) : 0 };
      // Replay after a seek re-derives the same events: keep the recorded ones (so a later restore to a farther checkpoint stays valid) and only
      // replace the tail if the replay genuinely differs (changed inputs).
      const old = log[cursor];
      if (old && old.step === ev.step && old.type === ev.type && old.a === ev.a && old.b === ev.b && old.speed === ev.speed) cursor++;
      else { log.length = cursor; log.push(ev); cursor++; }
    }
    contacts = now;
  };

  const descriptor: FamilyDescriptor & { family: 'rigid' } = {
    adapterId: 'rigid.inhouse', version: RIGID_SOLVER_VERSION, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['vector', 'gpu3d'],
    mode: 'fixed-step', deterministic: true, estimatedCostMs: 0.05 + 0.002 * (bodies.length + hinges.length + sliders.length) ** 2, supported: true, family: 'rigid', devices: ['desktop', 'mobile'],
  };
  const step = (fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput => {
    if (!ready) throw new Error('not prepared');
    if (Math.abs(fixedDt - dt) > 1e-12) throw new Error(`step dt ${fixedDt} differs from the configured fixed step ${dt}`);
    for (const k of Object.values(input)) if (!fin(k)) throw new Error('non-finite input');
    for (const b of dyn) {
      const hold = input[`${b.spec.id}.hold`] === 1;
      if (hold && !b.held) b.target = [...b.p] as V3;
      if (!hold && b.held) kinV.delete(b.spec.id);
      setHeld(b, hold);
    }
    for (const b of bodies) if (driven(b)) {
      const id = b.spec.id; b.target = [input[`${id}.px`] ?? b.target[0], input[`${id}.py`] ?? b.target[1], input[`${id}.pz`] ?? b.target[2]];
      if (!fin3(b.target)) throw new Error(`kinematic target for ${id} is out of range`);
      const v: V3 = [(b.target[0] - b.p[0]) / dt, (b.target[1] - b.p[1]) / dt, (b.target[2] - b.p[2]) / dt];
      if (b.held && len(v) > maxSpeed) throw new Error(`held target for ${id} moves faster than maxSpeed`);
      kinV.set(id, v);
    }
    // automatic substeps (bounded): keep per-substep travel under half the smallest dynamic dimension, so fast bodies cannot tunnel
    let vmax = 0, dmin = Infinity;
    for (const b of dyn) { vmax = Math.max(vmax, len(b.v) + len(g) * dt); dmin = Math.min(dmin, minDim(b.spec.shape)); }
    for (const v of kinV.values()) vmax = Math.max(vmax, len(v));
    for (const b of bodies) if (b.spec.mode === 'kinematic') dmin = Math.min(dmin, minDim(b.spec.shape));
    const n = Number.isFinite(dmin) ? Math.min(RIGID_LIMITS.maxSubsteps, Math.max(1, Math.ceil((vmax * dt) / (0.5 * dmin)))) : 1;
    stepNo++;
    for (let i = 0; i < n; i++) sub(dt / n, input, i === n - 1);
    const w = world();
    for (const [id, t] of Object.entries(w)) if (![t.px, t.py, t.pz, t.qx, t.qy, t.qz, t.qw].every(fin)) throw new Error(`non-finite state for ${id}`);
    return { world: w, intents: [] };
  };
  const num = (x: unknown): number[] => { if (!Array.isArray(x) || !x.every(fin)) throw new Error('snapshot has a non-numeric entry'); return x as number[]; };
  const api = {
    descriptor,
    prepare(budgetMs: number, signal?: AbortSignal): void { if (signal?.aborted) throw new Error('prepare aborted'); if (descriptor.estimatedCostMs > budgetMs) throw new Error('rigid adapter exceeds budget'); ready = true; },
    initialize(): void { reset(); },
    evaluateAt(): WorldState { return world(); },
    reset,
    dispose(): void { ready = false; contacts = new Set(); log = []; cursor = 0; },
    negotiate(q: QualityRequest): string { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('rigid', 'spatial3d', 'no shared representation'); return r; },
    step,
    snapshot(): AdapterSnapshot {
      const state: AdapterSnapshot['state'] = { contacts: [...contacts].sort().join(';'), ev: cursor, maxPen };
      for (const b of free) state[`d:${b.spec.id}`] = [...b.p, ...b.v, ...b.target, b.held ? 1 : 0];
      for (const h of hinges) state[`h:${h.spec.id}`] = [h.th, h.w]; for (const s of sliders) state[`s:${s.spec.id}`] = [s.s, s.v];
      return { adapterId: descriptor.adapterId, version: descriptor.version, tick: stepNo, state };
    },
    restore(s: AdapterSnapshot): void {
      if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version');
      const st = s.state; const ev = st['ev']; if (typeof ev !== 'number' || !Number.isInteger(ev) || ev < 0 || ev > log.length) throw new Error('snapshot event cursor is outside the recorded log');
      const next = new Map<string, number[]>();
      for (const b of free) { const v = num(st[`d:${b.spec.id}`]); if (v.length !== 10) throw new Error(`snapshot lacks ${b.spec.id}`); next.set(`d:${b.spec.id}`, v); }
      for (const h of hinges) { const v = num(st[`h:${h.spec.id}`]); if (v.length !== 2) throw new Error(`snapshot lacks ${h.spec.id}`); next.set(`h:${h.spec.id}`, v); }
      for (const c of sliders) { const v = num(st[`s:${c.spec.id}`]); if (v.length !== 2) throw new Error(`snapshot lacks ${c.spec.id}`); next.set(`s:${c.spec.id}`, v); }
      for (const b of free) { const v = next.get(`d:${b.spec.id}`) as number[]; b.p = [v[0], v[1], v[2]] as V3; b.v = [v[3], v[4], v[5]] as V3; b.target = [v[6], v[7], v[8]] as V3; setHeld(b, v[9] === 1); }
      for (const h of hinges) { const v = next.get(`h:${h.spec.id}`) as number[]; h.th = v[0] as number; h.w = v[1] as number; }
      for (const c of sliders) { const v = next.get(`s:${c.spec.id}`) as number[]; c.s = v[0] as number; c.v = v[1] as number; }
      const cs = st['contacts']; contacts = new Set(typeof cs === 'string' && cs ? cs.split(';') : []); cursor = ev; stepNo = s.tick; maxPen = fin(st['maxPen']) ? (st['maxPen'] as number) : 0;
      kinV = new Map();
    },
    intents: () => [],
    events: (): ContactEvent[] => log.slice(0, cursor).map((e) => ({ ...e })),
    stats: (): RigidStats => ({ maxPenetration: maxPen, steps: stepNo, events: cursor }),
    /** World-space collider proxies (static included) for I11 picking; plain numbers, never renderer objects. */
    pickProxies(): PickProxy[] {
      const out: PickProxy[] = []; const w = world();
      const add = (id: string, s: RigidShape, c: V3, mode: PickProxy['mode']): void => { out.push(s.kind === 'box' ? { id, kind: 'box', center: [...c] as V3, half: [...s.half] as V3, mode } : { id, kind: 'sphere', center: [...c] as V3, radius: s.radius, mode }); };
      for (const b of bodies) add(b.spec.id, b.spec.shape, b.p, b.spec.mode);
      for (const h of hinges) { const t = w[h.spec.id] as Transform; add(h.spec.id, h.spec.shape, [t.px, t.py, t.pz], 'hinge'); }
      for (const s of sliders) { const t = w[s.spec.id] as Transform; add(s.spec.id, s.spec.shape, [t.px, t.py, t.pz], 'slider'); }
      return out.sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    /** Nearest proxy hit by a ray (boxes as AABB; hinged bodies are picked by their centre box at the current angle's AABB approximation). */
    pick(origin: V3, dir: V3): { id: string; distance: number } | null {
      if (!fin3(origin) || !fin3(dir) || len(dir) < 1e-9) throw new Error('pick needs a finite origin and a non-zero direction');
      const d = unit(dir); let best: { id: string; distance: number } | null = null;
      for (const p of api.pickProxies()) {
        let t: number | null = null;
        if (p.kind === 'sphere') { const oc: V3 = [origin[0] - p.center[0], origin[1] - p.center[1], origin[2] - p.center[2]]; const b = dot(oc, d); const c = dot(oc, oc) - (p.radius as number) ** 2; const disc = b * b - c; if (disc >= 0) { const r = -b - Math.sqrt(disc); t = r >= 0 ? r : -b + Math.sqrt(disc) >= 0 ? -b + Math.sqrt(disc) : null; } }
        else { let t0 = 0, t1 = Infinity, miss = false; const h = p.half as V3; for (let i = 0; i < 3; i++) { const lo = (p.center[i] as number) - (h[i] as number), hi = (p.center[i] as number) + (h[i] as number); if (Math.abs(d[i] as number) < 1e-12) { if ((origin[i] as number) < lo || (origin[i] as number) > hi) { miss = true; break; } } else { const a = (lo - (origin[i] as number)) / (d[i] as number), b = (hi - (origin[i] as number)) / (d[i] as number); t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); } } t = !miss && t0 <= t1 ? t0 : null; }
        if (t !== null && (best === null || t < best.distance)) best = { id: p.id, distance: t };
      }
      return best;
    },
  };
  return api as RigidSolver;
}
