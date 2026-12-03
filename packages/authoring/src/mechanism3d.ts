/**
 * Semantic mechanisms for Pure 3D (B02-ADVANCED 01-03). An author names bodies and the relations between them; one master
 * driver with speed stages moves everything. The graph lowers to ordinary schemaVersion 1 events:
 *
 *  - every body is a GROUP (geometry is attached inside it by the author or a recipe);
 *  - a turning body gets one absolute ROTATE per stage, a sliding body one MOVE per stage: with a constant speed in the
 *    stage both are linear in time, so the linear tracks are exact, not chords;
 *  - a crank-slider's slider and rod get one CRANK track per stage each (capability `linkage3d`, ADR 0069), which the
 *    runtime evaluates exactly from the crank angle at every frame.
 *
 * Transform hierarchy (`parent`) and motion dependency (relations) are separate: a wheel can ride on a carriage that the
 * wheel itself drives. Relations form a tree rooted at the driver, resolved in a bounded topological order. This is a
 * visual kinematics facility: no forces, torque, friction, slip, backlash, inertia or contact mechanics.
 *
 * Conventions: metres, degrees, rpm and ticks of 100 ms. Y up, right-handed. A positive angle turns counter-clockwise
 * seen from the positive end of the body's axis. Every body angle is unwrapped (it keeps counting past 360 degrees).
 */

import { type Recipe3dEvent, type Vec3m } from './recipes3d.js';
import { meshPhaseDeg, SCENE_TRACK_LIMIT } from './behaviour3d.js';

const DEG = Math.PI / 180;
const TICK_SECONDS = 0.1;
const um = (m: number): number => Math.round(m * 1_000_000);
const tenths = (d: number): number => Math.round(d * 10);

/** Bodies and relations one mechanism may hold. */
export const MECHANISM_LIMITS = { bodies: 64, relations: 64, depth: 6, stages: 32, rotateDeg: 360_000 } as const;

export type MechanismAxis = 'x' | 'y' | 'z';
export type BodyKind = 'fixed' | 'revolute' | 'slider' | 'rod';

export interface BodySpec {
  /** Slug, unique in the mechanism. The object id is `<mechanism id>_<body id>`. */
  id: string;
  /** Transform parent: another body, or null for the mechanism root. */
  parent?: string | null;
  /** Origin in the parent's frame, metres. A crank-slider's slider is placed by the relation; leave it out there. */
  at?: Vec3m;
  /** Default `fixed`. `revolute` turns about `axis`; `slider` travels along `direction`; `rod` is a crank-slider's rod. */
  kind?: BodyKind;
  /** Revolute only: the body's own turning axis (default `z`). Orient it with a parent if needed. */
  axis?: MechanismAxis;
  /** Slider only: direction of travel in the parent's frame, one of the six unit axes. */
  direction?: Vec3m;
  /** Revolute: angle at tick 0, degrees. On a gear's driven body it is computed to mesh; a given value is checked to mesh. */
  phaseDeg?: number;
}

export type RelationSpec =
  /** `to` turns with `from`, same angle plus a phase. */
  | { kind: 'coaxial'; from: string; to: string; phaseDeg?: number }
  /** External spur pair: driven angle = -driver angle x teeth[0] / teeth[1]. Both bodies turn about z with one parent. */
  | { kind: 'gear'; from: string; to: string; teeth: readonly [number, number]; module: number }
  /** Belt or chain: driven angle = driver angle x d1 / d2, opposite sense when `crossed`. No slip or stretch. */
  | { kind: 'belt'; from: string; to: string; diameters: readonly [number, number]; crossed?: boolean }
  /** Rack, roller-driven belt or rolling wheel: `to` (a slider) travels radius x angle in radians along its direction. */
  | { kind: 'rack'; from: string; to: string; radius: number }
  /** In-line crank-slider: the crank (revolute about z) drives the slider (travelling along +-x or +-y) and its rod. */
  | { kind: 'crankSlider'; crank: string; slider: string; rod: string; radius: number; rodLength: number };

export interface MechanismSpec {
  /** Lower-case slug used as the object id prefix. */
  id: string;
  /** Mechanism root origin (world, or in `parent`'s frame). */
  at?: Vec3m;
  /** Optional transform parent for the whole mechanism (an object id outside the graph). */
  parent?: string | null;
  /** Uniform placement scale of the root. Kinematic values (radii, travel) stay in the bodies' own units. */
  bodies: readonly BodySpec[];
  relations: readonly RelationSpec[];
  /** The one revolute body the speed stages drive. */
  driver: string;
}

/** A constant driver speed between two ticks. Gaps hold every part still; rpm may be 0 or negative. */
export interface SpeedStage { fromTick: number; toTick: number; rpm: number; name?: string }

export interface MechanismMarker { tick: number; name: string; kind: 'stageStart' | 'stageEnd' | 'deadCentre' }

export interface MechanismRun {
  events: Recipe3dEvent[];
  /** SPATIAL_TRACK events used (a scene allows 512). */
  tracks: number;
  /** Stage starts and ends and, for each crank-slider, every top (`tdc:<crank>`) and bottom (`bdc:<crank>`) dead centre. */
  markers: MechanismMarker[];
  /** Body angle in degrees (revolute) or travel in metres from its start (slider) at a scene tick, as the runtime shows it. */
  valueAt(body: string, tick: number): number;
  /** Driver speed (rpm) at a tick, 0 outside the stages. */
  rpmAt(tick: number): number;
  /** Windows of each stage with a 0..1 strength (|rpm| / the fastest stage), for `coupledEmitters` and `showDuring`. */
  windows: { tick: number; duration: number; strength: number; name: string }[];
}

export interface Mechanism {
  events: Recipe3dEvent[];
  /** Object id of every body. */
  ids: Record<string, string>;
  /** Bodies in motion order (the driver first). */
  order: string[];
  /** Linear factor from driver degrees to each body's degrees (revolute) or metres (rack slider). */
  factor: Record<string, number>;
  /** A body's origin in the mechanism root's frame at rest (parents' rest rotations applied). */
  restPosition(body: string): Vec3m;
  run(stages: readonly SpeedStage[], options?: { sceneTicks?: number; trackBudget?: number }): MechanismRun;
}

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${String(v)}`);
  return v;
}
function whole(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isInteger(v)) throw new RangeError(`${name} must be a whole number, got ${String(v)}`);
  return bounded(name, v, lo, hi);
}
const SLUG = /^[a-z][a-z0-9_]{0,31}$/;
const AXES: Record<MechanismAxis, number> = { x: 0, y: 1, z: 2 };

/** One of the six unit axes, or a RangeError. */
function unitAxis(name: string, v: Vec3m | undefined): Vec3m {
  if (!v || v.length !== 3 || v.filter((c) => c !== 0).length !== 1 || !v.every((c) => c === 0 || c === 1 || c === -1)) {
    throw new RangeError(`${name} must be one of the unit axes, e.g. [1, 0, 0] or [0, -1, 0]`);
  }
  return v;
}

/* Rest pose composition, the runtime's convention: q = qz qy qx, child = parent.position + parent.q (child.position). */
type Q = [number, number, number, number];
const qAxis = (axis: number, deg: number): Q => { const h = (deg * DEG) / 2; const q: Q = [0, 0, 0, Math.cos(h)]; q[axis] = Math.sin(h); return q; };
const qMul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qRot = (q: Q, v: Vec3m): Vec3m => {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};
const qEuler = (e: Vec3m): Q => qMul(qAxis(2, e[2]), qMul(qAxis(1, e[1]), qAxis(0, e[0])));

interface Body { spec: BodySpec; kind: BodyKind; at: Vec3m; rotate: Vec3m; incoming?: RelationSpec; dir?: Vec3m }

/**
 * Validate a mechanism description and build its bodies. Throws a RangeError naming the problem: a missing or duplicate
 * body, a transform or motion cycle, two relations driving one body, a body nothing drives, incompatible axes or kinds,
 * gears whose centre distance does not match their pitch circles, overlapping pulleys, or a rod not longer than its crank.
 */
export function mechanism(spec: MechanismSpec): Mechanism {
  if (!SLUG.test(spec.id)) throw new RangeError('mechanism id must be a lower-case slug (a-z, 0-9, _), up to 32 characters');
  if (spec.bodies.length < 1 || spec.bodies.length > MECHANISM_LIMITS.bodies) throw new RangeError(`a mechanism has 1..${MECHANISM_LIMITS.bodies} bodies`);
  if (spec.relations.length > MECHANISM_LIMITS.relations) throw new RangeError(`a mechanism has at most ${MECHANISM_LIMITS.relations} relations`);
  const bodies = new Map<string, Body>();
  for (const b of spec.bodies) {
    if (!SLUG.test(b.id)) throw new RangeError(`body id "${String(b.id)}" must be a lower-case slug`);
    if (bodies.has(b.id)) throw new RangeError(`body "${b.id}" is declared twice`);
    const kind = b.kind ?? 'fixed';
    if (!['fixed', 'revolute', 'slider', 'rod'].includes(kind)) throw new RangeError(`body "${b.id}": unknown kind "${kind}"`);
    const at = (b.at ?? [0, 0, 0]).map((c, i) => bounded(`body "${b.id}" at[${i}]`, c, -50, 50)) as unknown as Vec3m;
    const body: Body = { spec: b, kind, at, rotate: [0, 0, 0] };
    if (kind === 'revolute') {
      const axis = b.axis ?? 'z';
      if (!(axis in AXES)) throw new RangeError(`body "${b.id}": axis must be x, y or z`);
      const r: [number, number, number] = [0, 0, 0];
      r[AXES[axis]] = bounded(`body "${b.id}" phaseDeg`, b.phaseDeg ?? 0, -3600, 3600);
      body.rotate = r;
    }
    if (kind === 'slider') body.dir = unitAxis(`body "${b.id}" direction`, b.direction);
    bodies.set(b.id, body);
  }
  const get = (id: string, role: string): Body => {
    const b = bodies.get(id);
    if (!b) throw new RangeError(`${role} "${String(id)}" is not a body of this mechanism`);
    return b;
  };
  // Transform hierarchy: parents exist, no cycle, bounded depth.
  const depth = (b: Body, seen: Set<string> = new Set()): number => {
    const p = b.spec.parent ?? null;
    if (p === null) return 1;
    if (seen.has(b.spec.id)) throw new RangeError(`body "${b.spec.id}" is its own ancestor (a transform cycle)`);
    seen.add(b.spec.id);
    return 1 + depth(get(p, `parent of "${b.spec.id}"`), seen);
  };
  for (const b of bodies.values()) if (depth(b) > MECHANISM_LIMITS.depth) throw new RangeError(`body "${b.spec.id}" is nested deeper than ${MECHANISM_LIMITS.depth}`);

  const driver = get(spec.driver, 'driver');
  if (driver.kind !== 'revolute') throw new RangeError('the driver must be a revolute body');

  // Motion relations: exactly one incoming relation per driven body.
  const claim = (b: Body, r: RelationSpec): void => {
    if (b === driver) throw new RangeError(`the driver "${b.spec.id}" cannot also be driven by a ${r.kind} relation`);
    if (b.incoming) throw new RangeError(`body "${b.spec.id}" is driven twice (${b.incoming.kind} and ${r.kind}); give it one driver`);
    b.incoming = r;
  };
  const children = new Map<string, string[]>();
  const edge = (from: string, to: string): void => { (children.get(from) ?? children.set(from, []).get(from)!).push(to); };
  const sameParent = (a: Body, b: Body, what: string): void => {
    if ((a.spec.parent ?? null) !== (b.spec.parent ?? null)) throw new RangeError(`${what}: "${a.spec.id}" and "${b.spec.id}" must share a parent so their centres can be checked`);
  };
  const revolute = (b: Body, what: string): MechanismAxis => {
    if (b.kind !== 'revolute') throw new RangeError(`${what}: "${b.spec.id}" must be a revolute body`);
    return b.spec.axis ?? 'z';
  };
  for (const [i, r] of spec.relations.entries()) {
    const what = `relation ${i} (${String(r.kind)})`;
    switch (r.kind) {
      case 'coaxial': case 'gear': case 'belt': {
        const a = get(r.from, `${what} from`), b = get(r.to, `${what} to`);
        if (a === b) throw new RangeError(`${what} joins "${a.spec.id}" to itself`);
        const ax = revolute(a, what), bx = revolute(b, what);
        if (ax !== bx) throw new RangeError(`${what}: axes ${ax} and ${bx} differ; both bodies must turn about the same local axis`);
        if (r.kind === 'coaxial') bounded(`${what} phaseDeg`, r.phaseDeg ?? 0, -3600, 3600);
        if (r.kind === 'gear') {
          if (ax !== 'z') throw new RangeError(`${what}: gears turn about z (the GEAR outline lies in the XY plane); orient them with a parent`);
          sameParent(a, b, what);
          const [z1, z2] = [whole(`${what} driver teeth`, r.teeth[0], 6, 80), whole(`${what} driven teeth`, r.teeth[1], 6, 80)];
          const m = bounded(`${what} module`, r.module, 0.001, 0.2);
          const centre = (m * (z1 + z2)) / 2;
          const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1];
          if (Math.abs(b.at[2] - a.at[2]) > 0.0005) throw new RangeError(`${what}: the gears are ${((b.at[2] - a.at[2]) * 1000).toFixed(1)} mm apart along z; put them in one plane`);
          if (Math.abs(Math.hypot(dx, dy) - centre) > 0.0005) throw new RangeError(`${what}: centres are ${(Math.hypot(dx, dy) * 1000).toFixed(1)} mm apart; module ${m} with ${z1} and ${z2} teeth needs ${(centre * 1000).toFixed(1)} mm`);
        }
        if (r.kind === 'belt') {
          const [d1, d2] = [bounded(`${what} driver diameter`, r.diameters[0], 0.005, 5), bounded(`${what} driven diameter`, r.diameters[1], 0.005, 5)];
          sameParent(a, b, what);
          const gap = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]);
          if (gap <= (d1 + d2) / 2) throw new RangeError(`${what}: the pulleys overlap (centres ${gap.toFixed(3)} m apart)`);
        }
        claim(b, r); edge(a.spec.id, b.spec.id);
        break;
      }
      case 'rack': {
        const a = get(r.from, `${what} from`), b = get(r.to, `${what} to`);
        revolute(a, what);
        if (b.kind !== 'slider') throw new RangeError(`${what}: "${b.spec.id}" must be a slider body`);
        bounded(`${what} radius`, r.radius, 0.001, 5);
        claim(b, r); edge(a.spec.id, b.spec.id);
        break;
      }
      case 'crankSlider': {
        const c = get(r.crank, `${what} crank`), s = get(r.slider, `${what} slider`), rod = get(r.rod, `${what} rod`);
        if (revolute(c, what) !== 'z') throw new RangeError(`${what}: the crank turns about z`);
        if (s.kind !== 'slider') throw new RangeError(`${what}: "${s.spec.id}" must be a slider body`);
        if (rod.kind !== 'rod') throw new RangeError(`${what}: "${rod.spec.id}" must be a rod body`);
        if ((rod.spec.parent ?? null) !== s.spec.id) throw new RangeError(`${what}: the rod hangs from the slider's wrist pin; make "${s.spec.id}" its parent`);
        sameParent(c, s, what);
        if (s.dir![2] !== 0) throw new RangeError(`${what}: the slider must travel in the crank's plane (along +-x or +-y)`);
        if (s.spec.at) throw new RangeError(`${what}: leave the slider's "at" out; the relation places it at top dead centre`);
        const radius = bounded(`${what} radius`, r.radius, 0.001, 5);
        const rodLength = bounded(`${what} rodLength`, r.rodLength, 0.001, 10);
        if (rodLength <= radius) throw new RangeError(`${what}: the rod (${rodLength} m) must be longer than the crank radius (${radius} m), or the slider jams at quarter turn`);
        // Top dead centre: crank centre + (L + r) along the slide; the rod points back at the crank pin.
        s.at = [c.at[0] + s.dir![0] * (rodLength + radius), c.at[1] + s.dir![1] * (rodLength + radius), c.at[2]];
        rod.at = [0, 0, 0];
        rod.rotate = [0, 0, Math.atan2(s.dir![1], s.dir![0]) / DEG + 180];
        claim(s, r); claim(rod, r); edge(c.spec.id, s.spec.id); edge(c.spec.id, rod.spec.id);
        break;
      }
      default: throw new RangeError(`${what}: unknown relation kind; use coaxial, gear, belt, rack or crankSlider`);
    }
  }

  // Bounded topological order from the driver (a cycle would revisit a body: each has one incoming edge, so it cannot).
  const order: string[] = [];
  const queue = [driver.spec.id];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (order.includes(id)) throw new RangeError(`a motion cycle reaches "${id}" twice`);
    order.push(id);
    queue.push(...(children.get(id) ?? []));
  }
  for (const b of bodies.values()) {
    if (b.kind !== 'fixed' && !order.includes(b.spec.id)) {
      throw new RangeError(b.incoming ? `body "${b.spec.id}" is driven by a chain that never reaches the driver (a cycle or a second driver)` : `body "${b.spec.id}" is ${b.kind} but no relation drives it`);
    }
    if (b.kind === 'fixed' && b.incoming) throw new RangeError(`body "${b.spec.id}" is fixed; a ${b.incoming.kind} relation cannot move it`);
  }

  // Linear factors from the driver angle (degrees) and auto tooth phase for gears.
  const factor: Record<string, number> = { [driver.spec.id]: 1 };
  const offset: Record<string, number> = { [driver.spec.id]: 0 };
  const crankOf = new Map<string, Extract<RelationSpec, { kind: 'crankSlider' }>>();
  for (const id of order.slice(1)) {
    const b = bodies.get(id)!, r = b.incoming!;
    switch (r.kind) {
      case 'coaxial': factor[id] = factor[r.from]!; b.rotate = setAxis(b, rotOf(bodies.get(r.from)!) + (r.phaseDeg ?? 0)); break;
      case 'gear': {
        const a = bodies.get(r.from)!;
        factor[id] = (-factor[r.from]! * r.teeth[0]) / r.teeth[1];
        const direction = Math.atan2(b.at[1] - a.at[1], b.at[0] - a.at[0]) / DEG;
        const mesh = meshPhaseDeg(r.teeth[0], r.teeth[1], direction, rotOf(a));
        if (b.spec.phaseDeg !== undefined) {
          // A carried-over angle may differ from the computed one by whole tooth pitches only.
          const pitch = 360 / r.teeth[1], off = (((b.spec.phaseDeg - mesh) % pitch) + pitch) % pitch;
          if (Math.min(off, pitch - off) > 0.15) throw new RangeError(`gear "${id}": phaseDeg ${b.spec.phaseDeg} puts its teeth ${Math.min(off, pitch - off).toFixed(2)} degrees out of mesh`);
          b.rotate = setAxis(b, b.spec.phaseDeg);
        } else b.rotate = setAxis(b, mesh);
        break;
      }
      case 'belt': factor[id] = (factor[r.from]! * r.diameters[0] * (r.crossed ? -1 : 1)) / r.diameters[1]; break;
      case 'rack': factor[id] = factor[r.from]! * r.radius * DEG; offset[id] = 0; break;
      case 'crankSlider': crankOf.set(id, r); break;
    }
  }

  const ids: Record<string, string> = {};
  const events: Recipe3dEvent[] = [];
  const root = `${spec.id}_root`;
  const rootAt = (spec.at ?? [0, 0, 0]).map((c, i) => bounded(`at[${i}]`, c, -100, 100));
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: root, generator: 'GROUP', version: 1, params: [], parent: spec.parent ?? null, transform: [...rootAt.map(um), 0, 0, 0, 1000, 1000, 1000] });
  // Parents before children, as the compiler requires.
  const emitted = new Set<string>();
  const emit = (b: Body): void => {
    if (emitted.has(b.spec.id)) return;
    const p = b.spec.parent ?? null;
    if (p !== null) emit(bodies.get(p)!);
    emitted.add(b.spec.id);
    const id = `${spec.id}_${b.spec.id}`;
    ids[b.spec.id] = id;
    events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'GROUP', version: 1, params: [], parent: p === null ? root : `${spec.id}_${p}`, transform: [...b.at.map(um), ...b.rotate.map(tenths), 1000, 1000, 1000] });
  };
  for (const b of bodies.values()) emit(b);
  ids['root'] = root;

  const restPosition = (id: string): Vec3m => {
    const b = get(id, 'body');
    const p = b.spec.parent ?? null;
    if (p === null) return b.at;
    const parentAt = restPosition(p);
    const r = qRot(restQuat(bodies.get(p)!), b.at);
    return [parentAt[0] + r[0], parentAt[1] + r[1], parentAt[2] + r[2]];
  };
  const restQuat = (b: Body): Q => {
    const p = b.spec.parent ?? null;
    const own = qEuler(b.rotate);
    return p === null ? own : qMul(restQuat(bodies.get(p)!), own);
  };

  const run = (stages: readonly SpeedStage[], options: { sceneTicks?: number; trackBudget?: number } = {}): MechanismRun => {
    if (stages.length < 1 || stages.length > MECHANISM_LIMITS.stages) throw new RangeError(`give 1..${MECHANISM_LIMITS.stages} speed stages`);
    let last = 0;
    const segs = stages.map((s, i) => {
      whole(`stages[${i}].fromTick`, s.fromTick, last, 100_000);
      whole(`stages[${i}].toTick`, s.toTick, s.fromTick + 1, 100_000);
      bounded(`stages[${i}].rpm`, s.rpm, -600, 600);
      last = s.toTick;
      return s;
    });
    if (options.sceneTicks !== undefined && last > options.sceneTicks) throw new RangeError(`the stages run to tick ${last}, past the scene's ${options.sceneTicks}`);
    const budget = whole('trackBudget', options.trackBudget ?? SCENE_TRACK_LIMIT - 32, 1, SCENE_TRACK_LIMIT);
    // Driver angle: prefix integral of piecewise constant speed (6 degrees per rpm-second), no frame accumulation.
    const driverDeg = (tick: number): number => segs.reduce((sum, s) => sum + s.rpm * 6 * Math.min(Math.max(tick - s.fromTick, 0), s.toTick - s.fromTick) * TICK_SECONDS, 0);
    const rpmAt = (tick: number): number => segs.find((s) => tick >= s.fromTick && tick < s.toTick)?.rpm ?? 0;
    // Rounded wire values at stage boundaries, shared by every track that reads them (the crank's ROTATE and its CRANKs).
    const angleTenths = (id: string, tick: number): number => tenths(rotOf(bodies.get(id)!) + factor[id]! * driverDeg(tick));
    const valueAt = (id: string, tick: number): number => {
      const b = get(id, 'body');
      if (b.kind === 'revolute') return angleTenths(id, tick) / 10;
      if (b.kind === 'slider' && b.incoming?.kind === 'rack') return Math.round(factor[id]! * driverDeg(tick) * 1e6) / 1e6;
      if (b.kind === 'slider' && b.incoming?.kind === 'crankSlider') {
        const r = b.incoming;
        const th = crankTenths(r, tick) / 10 * DEG;
        return r.radius * Math.cos(th) + Math.sqrt(r.rodLength ** 2 - (r.radius * Math.sin(th)) ** 2) - (r.rodLength + r.radius);
      }
      return 0;
    };
    // Crank angle measured from the slide direction, in wire tenths (the crank pin sits on the crank's local +x).
    const crankTenths = (r: Extract<RelationSpec, { kind: 'crankSlider' }>, tick: number): number => {
      const s = bodies.get(r.slider)!;
      return angleTenths(r.crank, tick) - tenths(Math.atan2(s.dir![1], s.dir![0]) / DEG);
    };
    const events: Recipe3dEvent[] = [];
    const track = (tick: number, id: string, kind: string, duration: number, params: number[]): void => { events.push({ tick, op: 'SPATIAL_TRACK', id: ids[id]!, track: kind, duration, params }); };
    // A crank-slider before the first stage holds its tick-0 pose (its baseline is top dead centre, not the phase).
    const first = segs[0]!;
    const windows = first.fromTick > 0 ? [{ fromTick: 0, toTick: first.fromTick, rpm: 0 } as SpeedStage, ...segs] : segs;
    for (const s of windows) {
      const d = s.toTick - s.fromTick;
      const moving = s.rpm !== 0;
      for (const id of order) {
        const b = bodies.get(id)!;
        if (b.kind === 'revolute' && moving) {
          const end = angleTenths(id, s.toTick);
          if (Math.abs(end) > MECHANISM_LIMITS.rotateDeg * 10) throw new RangeError(`body "${id}" would turn past ${MECHANISM_LIMITS.rotateDeg} degrees; split the run into scenes`);
          const p: number[] = [0, 0, 0]; p[AXES[b.spec.axis ?? 'z']] = end;
          track(s.fromTick, id, 'ROTATE', d, p);
        } else if (b.kind === 'slider' && b.incoming?.kind === 'rack' && moving) {
          const travel = factor[id]! * driverDeg(s.toTick);
          track(s.fromTick, id, 'MOVE', d, b.at.map((c, i) => um(c + b.dir![i]! * travel)));
        } else if (b.kind === 'slider' || b.kind === 'rod') {
          const r = crankOf.get(id);
          if (!r || (!moving && s.fromTick !== 0)) continue;
          const axis = b.kind === 'slider' ? b.dir!.map((c) => c * 1000) : [0, 0, 1000];
          track(s.fromTick, id, 'CRANK', d, [...axis, b.kind === 'slider' ? 0 : 1, um(r.radius), um(r.rodLength), crankTenths(r, s.fromTick), crankTenths(r, s.toTick)]);
        }
      }
    }
    const tracks = events.length;
    if (tracks > budget) throw new RangeError(`the run needs ${tracks} tracks, over the budget of ${budget}; use fewer stages or bodies, or split the scene`);
    const markers: MechanismMarker[] = [];
    for (const [i, s] of segs.entries()) {
      markers.push({ tick: s.fromTick, name: s.name ?? `stage${i + 1}`, kind: 'stageStart' }, { tick: s.toTick, name: s.name ?? `stage${i + 1}`, kind: 'stageEnd' });
    }
    for (const r of new Set(crankOf.values())) {
      // Dead centres: whole half-turns of the crank angle, found on a tenth-of-a-tick grid inside the stages.
      for (const s of segs) {
        if (s.rpm === 0) continue;
        let half = Math.floor(crankTenths(r, s.fromTick) / 1800);
        for (let k = 1; k <= (s.toTick - s.fromTick) * 10; k++) {
          const t = s.fromTick + k / 10;
          const now = Math.floor(crankTenths(r, t) / 1800);
          if (now !== half) markers.push({ tick: Math.round(t), name: `${((Math.max(now, half) % 2) + 2) % 2 === 0 ? 'tdc' : 'bdc'}:${r.crank}`, kind: 'deadCentre' });
          half = now;
        }
      }
    }
    markers.sort((a, b) => a.tick - b.tick);
    const fastest = Math.max(...segs.map((s) => Math.abs(s.rpm)), 1e-9);
    return {
      events, tracks, markers, valueAt, rpmAt,
      windows: segs.map((s, i) => ({ tick: s.fromTick, duration: s.toTick - s.fromTick, strength: Math.abs(s.rpm) / fastest, name: s.name ?? `stage${i + 1}` })),
    };
  };

  return { events, ids, order, factor: { ...factor }, restPosition, run };
}

function rotOf(b: Body): number { return b.rotate[AXES[b.spec.axis ?? 'z']]!; }
function setAxis(b: Body, deg: number): Vec3m { const r: [number, number, number] = [0, 0, 0]; r[AXES[b.spec.axis ?? 'z']] = deg; return r; }

/**
 * Speed stages from a schedule of (tick, rpm) changes that holds each speed until the next change; the last entry ends the
 * schedule. `startRunStop(20, 120, 30)` is the common preset: still, then 30 rpm from tick 20 to 120, then still.
 */
export function speedSchedule(points: readonly { tick: number; rpm: number; name?: string }[], endTick: number): SpeedStage[] {
  const stages: SpeedStage[] = [];
  points.forEach((p, i) => {
    const to = points[i + 1]?.tick ?? endTick;
    if (to > p.tick && p.rpm !== 0) stages.push({ fromTick: p.tick, toTick: to, rpm: p.rpm, ...(p.name ? { name: p.name } : {}) });
  });
  if (stages.length === 0) throw new RangeError('the schedule never moves');
  return stages;
}
export const startRunStop = (startTick: number, stopTick: number, rpm: number): SpeedStage[] => [{ fromTick: startTick, toTick: stopTick, rpm, name: 'run' }];
