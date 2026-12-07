/** I11 (experimental) — a coupled world built from DATA only: rigid bodies (A), articulated arms (B) and optionally the lesson's cloth (C),
 *  in the one-way order A -> B -> C. A host writes no adapter, dependency or ownership code. A lesson carries this declaration as asset kind 8 (`../coupling`, ADR 0104). */
import { ADAPTER_INTERFACE_VERSION, AdapterUnavailable, type ArticulatedAdapter, type FamilyAdapter, type FamilyDescriptor, type Transform, type WorldState } from './contract.js';
import { IDENTITY, WorldCoordinator, WorldGraph, type Dependency, type StateField, type WriterId } from './coordinator.js';
import { LESSON_HZ, STEPS_PER_TICK } from './clock.js';
import { createCoupledWorld, type CoupledVertexSource } from './coupled-cloth.js';
import type { ClothAdapter } from './cloth.js';
import { rigidAdapter, type RigidConfig } from './rigid.js';
import { NEUTRAL, Q_IDENTITY, Rig, qslerp, type Pose, type RigSpec, type V3 } from './rig.js';
import { twoBoneIK } from './ik.js';

export interface CoupledArm {
  upper: string; lower: string; effector: string; pole: V3; flex: [number, number];
  /** Exactly one of: a keyed path in lesson ticks, or the id of a rigid body (A) whose committed position the effector follows. */
  keys?: [number, V3][]; follow?: string; offset?: V3;
  /** What an unreachable target does. `stop` (default) refuses the tick; `release` lets go for the rest of the scene and returns the arm to rest. */
  onUnreachable?: 'stop' | 'release';
  /** Lesson ticks the released arm takes to reach rest (1..50, default 10). */ recoverTicks?: number;
}
/** A value a host may set: `<hinge>.angle` (radians, inside the hinge limits) or `<kinematic body>.px|py|pz` (metres). */
export interface CouplingInput { key: string; min: number; max: number }
export interface CouplingRelease { effector: string; /** first lesson tick that shows the arm letting go */ tick: number }
export interface CouplingSpec { format: 'vession.coupling1'; version: 1; rigid?: RigidConfig; articulated?: { rig: RigSpec; arms: CoupledArm[] };
  /** Authored inputs to the rigid solver (hold a body, move its target); each stays until changed. */ events?: { tick: number; values: Record<string, number> }[];
  inputs?: CouplingInput[] }

const MAX_ARMS = 4, MAX_KEYS = 256, MAX_EVENTS = 256, MAX_INPUTS = 16, RECOVER_TICKS = 10, REACH_TOLERANCE = 1e-3;
const fin3 = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x));
const only = (o: object, keys: string[], at: string): void => { const extra = Object.keys(o).find((k) => !keys.includes(k)); if (extra !== undefined) throw new Error(`${at}: unknown key ${extra.slice(0, 40)}`); };

function pointAt(keys: [number, V3][], t: number): V3 {
  const i = keys.findIndex(([k]) => k >= t);
  if (i === 0) return keys[0]![1];
  if (i < 0) return keys[keys.length - 1]![1];
  const [t0, a] = keys[i - 1]!; const [t1, b] = keys[i]!; const u = (t - t0) / (t1 - t0);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

/** Arms solved by IK from keyed paths or from A's committed positions. An unreachable target stops the tick; nothing is clamped. */
function armsAdapter(rig: Rig, arms: CoupledArm[]): ArticulatedAdapter & { releases(): CouplingRelease[] } {
  const descriptor: FamilyDescriptor & { family: 'articulated' } = { adapterId: `articulated.${rig.id}`, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, family: 'articulated', requiredCapabilities: ['pose3d'], representations: ['vector'], mode: 'fixed-step', deterministic: true, estimatedCostMs: 1, supported: true, devices: ['desktop', 'mobile'] };
  let steps = 0; let targets: (V3 | undefined)[] = []; let released: number[] = arms.map(() => -1); // the step each arm let go, or -1
  const keyed = (a: CoupledArm, tick: number): V3 => pointAt(a.keys!, tick);
  const reach = (a: CoupledArm, from: Pose, target: V3) => twoBoneIK(rig, from, { upper: a.upper, lower: a.lower, effector: a.effector }, target, { pole: a.pole, flex: a.flex });
  const reaches = (r: { reachable: boolean; residual: number }): boolean => r.reachable && r.residual <= REACH_TOLERANCE;
  const solve = (at: (V3 | undefined)[], now: number): WorldState => {
    let pose: Pose = NEUTRAL;
    arms.forEach((a, i) => {
      if (!at[i]) return; // no target yet: the limb stays at rest
      const r = reach(a, pose, at[i]);
      if (released[i]! >= 0) {
        // smooth recovery from the last reachable pose to rest
        const u = Math.min(1, (now - released[i]!) / ((a.recoverTicks ?? RECOVER_TICKS) * STEPS_PER_TICK)), k = u * u * (3 - 2 * u);
        pose = { ...pose, rot: { ...pose.rot, [a.upper]: qslerp(r.pose.rot![a.upper]!, Q_IDENTITY, k), [a.lower]: qslerp(r.pose.rot![a.lower]!, Q_IDENTITY, k) } };
        return;
      }
      if (!reaches(r)) throw new Error(`${a.effector} cannot reach its target (${r.residual.toFixed(3)} m short)`);
      pose = r.pose;
    });
    const w = rig.world(pose); const out: WorldState = {};
    for (const id of rig.order) out[`${rig.id}.${id}`] = w.get(id) as Transform;
    for (const f of rig.spec.effectors) { const t = w.get(f.bone) as Transform; const p = rig.effectorPos(f.id, w); out[`${rig.id}.${f.id}`] = { ...t, px: p[0], py: p[1], pz: p[2] }; }
    return out;
  };
  // before the first step there is no committed A state, so a following arm has no target
  const initial = (): (V3 | undefined)[] => arms.map((a) => (a.keys ? keyed(a, 0) : undefined));
  return {
    descriptor, prepare() { /* nothing to load */ }, initialize() { steps = 0; targets = initial(); released = arms.map(() => -1); }, reset() { steps = 0; targets = initial(); released = arms.map(() => -1); }, dispose() { targets = []; },
    releases: () => arms.flatMap((a, i) => (released[i]! < 0 ? [] : [{ effector: a.effector, tick: Math.floor(released[i]! / STEPS_PER_TICK) + 1 }])),
    evaluateAt: () => solve(targets, steps),
    step(_dt, input) {
      const tick = Math.floor(steps / STEPS_PER_TICK);
      const wanted = arms.map((a): V3 => {
        if (!a.follow) return keyed(a, tick);
        const p = [input[`${a.follow}.px`], input[`${a.follow}.py`], input[`${a.follow}.pz`]];
        if (!fin3(p)) throw new Error(`${a.effector} follows ${a.follow}, which was not committed this tick`);
        const o = a.offset ?? [0, 0, 0]; return [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
      });
      const before = released.slice();
      // a released arm never grips again; it keeps the last target it reached, which its recovery starts from
      const next = arms.map((a, i): V3 | undefined => {
        if (released[i]! >= 0) return targets[i];
        if (a.onUnreachable !== 'release' || reaches(reach(a, NEUTRAL, wanted[i]!))) return wanted[i];
        released[i] = steps; return targets[i];
      });
      let world: WorldState;
      try { world = solve(next, steps + 1); } catch (e) { released = before; throw e; }
      targets = next; steps++;
      return { world, intents: [] };
    },
    negotiate: (q) => { if (!q.representations.includes('vector')) throw new AdapterUnavailable('articulated', 'pose3d', 'no shared representation'); return 'vector'; },
    snapshot: () => ({ adapterId: descriptor.adapterId, version: descriptor.version, tick: steps, state: { targets: targets.flatMap((t) => t ?? [0, 0, 0]), has: targets.map((t) => (t ? 1 : 0)), released: released.slice() } }),
    restore: (s) => {
      if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version');
      const f = s.state.targets as number[], has = s.state.has as number[]; steps = s.tick; released = (s.state.released as number[]).slice();
      targets = arms.map((_, i): V3 | undefined => (has[i] ? [f[i * 3]!, f[i * 3 + 1]!, f[i * 3 + 2]!] : undefined));
    },
  };
}

export interface CouplingWorld {
  coordinator: WorldCoordinator; dependencies: Dependency[];
  sync(tick: number): WorldState;
  deformation?: CoupledVertexSource;
  input?(key: string, value: number): { ok: true } | { ok: false; reason: string };
  /** Arms that have let go in the solver's current history. */ releases?(): CouplingRelease[];
  dispose(): void;
}
export interface CouplingCloth { adapter: ClothAdapter; asset: number; allow?: Record<string, [number, number]> }

/** The rigid keys a declaration may use. A new solver field is not part of the lesson format until it is listed here (and recorded in an ADR). */
function checkRigidKeys(c: RigidConfig): void {
  only(c, ['bodies', 'hinges', 'sliders', 'gravity', 'fixedDt', 'maxSpeed', 'iterations', 'restThreshold'], 'coupling.rigid');
  for (const b of c.bodies) only(b, ['id', 'mode', 'shape', 'position', 'velocity', 'mass', 'friction', 'restitution', 'layer', 'mask'], 'body');
  for (const h of c.hinges ?? []) only(h, ['id', 'shape', 'mass', 'pivot', 'axis', 'offset', 'limits', 'angle', 'inertia', 'damping', 'limitRestitution'], 'hinge');
  for (const x of c.sliders ?? []) only(x, ['id', 'shape', 'mass', 'anchor', 'axis', 'limits', 'offset', 'limitRestitution'], 'slider');
}

/** Validate the declaration and build the world. Anything unsupported (feedback, a missing target, an unknown key) is refused before playback. */
export function createCouplingWorld(spec: CouplingSpec, cloth?: CouplingCloth): CouplingWorld {
  only(spec, ['format', 'version', 'rigid', 'articulated', 'events', 'inputs'], 'coupling');
  if (spec.format !== 'vession.coupling1' || spec.version !== 1) throw new Error('unsupported coupling declaration');
  const writers: FamilyAdapter[] = []; const dependencies: Dependency[] = [];
  let releases = (): CouplingRelease[] => [];
  if (spec.rigid) checkRigidKeys(spec.rigid);
  const rigid = spec.rigid ? rigidAdapter(spec.rigid) : undefined;
  if (rigid) writers.push(rigid);
  if (spec.articulated) {
    only(spec.articulated, ['rig', 'arms'], 'coupling.articulated');
    const { arms } = spec.articulated; const rig = Rig.from(spec.articulated.rig);
    if (!Array.isArray(arms) || arms.length < 1 || arms.length > MAX_ARMS) throw new Error(`arms must be 1..${MAX_ARMS}`);
    const bodies = new Set([...(spec.rigid?.bodies ?? []), ...(spec.rigid?.hinges ?? []), ...(spec.rigid?.sliders ?? [])].map((b) => b.id));
    const reads = new Set<string>();
    for (const a of arms) {
      only(a, ['upper', 'lower', 'effector', 'pole', 'flex', 'keys', 'follow', 'offset', 'onUnreachable', 'recoverTicks'], 'arm');
      if (a.onUnreachable !== undefined && a.onUnreachable !== 'stop' && a.onUnreachable !== 'release') throw new Error(`${a.effector}: onUnreachable is stop or release`);
      if (a.recoverTicks !== undefined && !(Number.isInteger(a.recoverTicks) && a.recoverTicks >= 1 && a.recoverTicks <= 50 && a.onUnreachable === 'release')) throw new Error(`${a.effector}: recoverTicks is 1..50 and needs onUnreachable release`);
      if ((a.keys === undefined) === (a.follow === undefined)) throw new Error(`${a.effector}: give exactly one of keys or follow`);
      if (!fin3(a.pole) || (a.offset !== undefined && !fin3(a.offset))) throw new Error(`${a.effector}: pole and offset must be finite 3-vectors`);
      if (a.keys && (a.keys.length < 1 || a.keys.length > MAX_KEYS || a.keys.some(([t, p], i) => !Number.isInteger(t) || !fin3(p) || (i > 0 && t <= a.keys![i - 1]![0])))) throw new Error(`${a.effector}: keys must be 1..${MAX_KEYS} increasing ticks with finite points`);
      if (a.follow !== undefined) { if (!bodies.has(a.follow)) throw new Error(`${a.effector} follows '${a.follow.slice(0, 40)}', which is not a rigid body (missing target or unsupported coupling)`); reads.add(a.follow); }
    }
    const b = armsAdapter(rig, arms); writers.push(b); releases = b.releases;
    if (rigid && reads.size) dependencies.push({ from: rigid.descriptor.adapterId, to: b.descriptor.adapterId, reads: [...reads] });
  }
  if (!writers.length) throw new Error('coupling declares no rigid or articulated part');
  const events = spec.events ?? [];
  if (!Array.isArray(events) || events.length > MAX_EVENTS || (events.length && !rigid)) throw new Error(`events need a rigid part and at most ${MAX_EVENTS} entries`);
  for (const e of events) { only(e, ['tick', 'values'], 'event'); if (!Number.isInteger(e.tick) || e.tick < 1) throw new Error('an event tick must be a whole number from 1'); }
  const inputs = spec.inputs ?? [];
  if (!Array.isArray(inputs) || inputs.length > MAX_INPUTS || (inputs.length && !rigid)) throw new Error(`inputs need a rigid part and at most ${MAX_INPUTS} entries`);
  const allow: Record<string, [number, number]> = {};
  for (const i of inputs) {
    only(i, ['key', 'min', 'max'], 'input');
    const hinge = (spec.rigid!.hinges ?? []).find((h) => i.key === `${h.id}.angle`);
    const body = spec.rigid!.bodies.find((x) => x.mode === 'kinematic' && [`${x.id}.px`, `${x.id}.py`, `${x.id}.pz`].includes(i.key));
    if (!hinge && !body) throw new Error(`input ${String(i.key).slice(0, 40)}: only a hinge angle or a kinematic body position`);
    const [lo, hi] = hinge ? hinge.limits : [-100, 100];
    if (!(Number.isFinite(i.min) && Number.isFinite(i.max) && i.min < i.max && i.min >= lo && i.max <= hi)) throw new Error(`input ${i.key}: min and max must be an increasing range inside ${lo}..${hi}`);
    if (allow[i.key]) throw new Error(`input ${i.key} is listed twice`);
    allow[i.key] = [i.min, i.max];
  }
  const post = (c: WorldCoordinator): void => { for (const e of events) c.post({ tick: e.tick, type: 'input', adapterId: rigid!.descriptor.adapterId, values: e.values, origin: 'authored' }); };
  if (cloth) {
    const clash = Object.keys(allow).find((k) => cloth.allow?.[k]); if (clash) throw new Error(`input ${clash} is also a cloth input`);
    const inputTargets = Object.fromEntries(Object.keys(allow).map((k) => [k, rigid!.descriptor.adapterId]));
    const w = createCoupledWorld({ writers, cloth: cloth.adapter, asset: cloth.asset, dependencies, allow: { ...cloth.allow, ...allow }, inputTargets });
    post(w.coordinator); return { ...w, releases };
  }

  const ownership: [string, StateField, WriterId][] = []; const owner = new Set<string>();
  for (const a of writers) {
    a.prepare(1e3); a.initialize({});
    for (const id of Object.keys(a.evaluateAt(0))) { if (owner.has(id)) throw new Error(`conflicting writers for ${id}`); owner.add(id); ownership.push([id, 'pose', a.descriptor.adapterId]); }
  }
  const coordinator = new WorldCoordinator({ adapters: writers, dependencies, ownership, graph: WorldGraph.from([...owner].map((id) => ({ id, kind: 'object' as const, local: IDENTITY }))), stepsPerTick: STEPS_PER_TICK, lessonTicksPerSecond: LESSON_HZ });
  coordinator.start(); post(coordinator);
  let shown = 0;
  return {
    coordinator, dependencies, releases,
    input(key, value) {
      const r = allow[key]; if (!r) return { ok: false, reason: `the lesson does not allow input ${key.slice(0, 40)}` };
      if (!Number.isFinite(value) || value < r[0] || value > r[1]) return { ok: false, reason: `${key} must be between ${r[0]} and ${r[1]}` };
      if (coordinator.tick > shown + 1) coordinator.seek(shown);
      coordinator.post({ tick: coordinator.tick + 1, type: 'input', adapterId: rigid!.descriptor.adapterId, values: { [key]: value } });
      return { ok: true };
    },
    sync(tick) { const t = shown = Math.max(0, Math.floor(tick)); const d = t - coordinator.tick; return d === 0 ? coordinator.committed : d > 0 && d <= 8 ? coordinator.advance(t) : coordinator.seek(t); },
    dispose() { for (const a of writers) a.dispose(); },
  };
}
