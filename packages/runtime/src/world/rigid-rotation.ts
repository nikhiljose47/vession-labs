/** I04 rotation (ADR 0105, experimental): the six-degree-of-freedom path of the in-house rigid adapter, selected by `rotation: true`.
 *  Same adapter contract, id and fixed host step as the translation-only path; a different snapshot version. No clock, no DOM.
 *
 *  Method: sequential impulses with warm starting, Coulomb friction (two tangent directions), split-impulse position correction (no energy
 *  added to the velocities) and angular momentum kept across free rotation. Bodies and joints are processed in id order.
 *  Declared validity: spheres and boxes; no rolling or spinning resistance, no sleeping, no continuous collision detection (only bounded
 *  automatic substeps); joint limits are inelastic; a visual approximation, not engineering analysis. */
import { ADAPTER_INTERFACE_VERSION, AdapterUnavailable, MAX_COORD, type AdapterSnapshot, type FamilyDescriptor, type FrameOutput, type QualityRequest, type Transform, type WorldState } from './contract.js';
import { add, collide, cross, dot, len, qConj, qMul, qNorm, qRot, qStep, scale, sub, tangents, unit, type Manifold, type Quat, type V3 } from './rigid-geometry.js';
import type { ContactEvent, JointSpec, PickProxy, RigidBodySpec, RigidConfig, RigidSolver } from './rigid.js';

export const RIGID_ROTATION_VERSION = 3;
const MAX_EVENTS = 4096, MAX_SUBSTEPS = 8;
const SLOP = 5e-4, BETA = 0.2;

interface Body {
  spec: RigidBodySpec; invM: number; invI: V3; p: V3; q: Quat; v: V3; w: V3; tp: V3; tq: Quat; held: boolean;
  /** position-correction velocities, discarded after each substep */ pv: V3; pw: V3; constrained: boolean; radius: number;
}
/** One scalar constraint: J = [-n, -ja, +n, +jb] over (A, B). A is null for the world. */
interface Row { a: Body | null; b: Body; n: V3; ja: V3; jb: V3; mass: number; target: number; bias: number; lo: number; hi: number; acc: number; pacc: number; friction?: { of: Row; mu: number } }
interface Joint { spec: JointSpec; a: Body | null; b: Body; la: V3; lb: V3; axisA: V3; axisB: V3; rel: Quat }

const IDENTITY_Q: Quat = [0, 0, 0, 1];
const zero = (): V3 => [0, 0, 0];
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** World inverse inertia (principal axes of the body) applied to a vector. */
const invInertia = (b: Body, x: V3, q: Quat = b.q): V3 => {
  if (b.invM === 0) return zero();
  const l = qRot(qConj(q), x);
  return qRot(q, [l[0] * b.invI[0], l[1] * b.invI[1], l[2] * b.invI[2]]);
};
const momentum = (b: Body): V3 => {
  const l = qRot(qConj(b.q), b.w);
  return qRot(b.q, [l[0] / b.invI[0], l[1] / b.invI[1], l[2] / b.invI[2]]);
};
const inverseInertiaOf = (s: RigidBodySpec): V3 => {
  if (s.mode !== 'dynamic') return zero();
  const m = s.mass as number;
  if (s.shape.kind === 'sphere') { const i = 2.5 / (m * s.shape.radius ** 2); return [i, i, i]; }
  const [x, y, z] = s.shape.half;
  return [3 / (m * (y * y + z * z)), 3 / (m * (x * x + z * z)), 3 / (m * (x * x + y * y))];
};

export function rotationalRigidAdapter(config: RigidConfig, g: V3): RigidSolver {
  const dt = config.fixedDt ?? 1 / 60; const maxSpeed = config.maxSpeed ?? 50; const maxSpin = config.maxSpin ?? 60;
  const iters = config.iterations ?? 12; const minSubsteps = config.substeps ?? 2; const restThr = config.restThreshold ?? 0.5;
  const byId = <T extends { id: string }>(x: readonly T[]): T[] => [...x].sort((a, b) => (a.id < b.id ? -1 : 1));
  const bodies: Body[] = byId(config.bodies).map((s) => ({
    spec: s, invM: s.mode === 'dynamic' ? 1 / (s.mass as number) : 0, invI: inverseInertiaOf(s),
    p: zero(), q: IDENTITY_Q, v: zero(), w: zero(), tp: zero(), tq: IDENTITY_Q, held: false, pv: zero(), pw: zero(), constrained: false,
    radius: s.shape.kind === 'sphere' ? s.shape.radius : len(s.shape.half),
  }));
  const find = new Map(bodies.map((b) => [b.spec.id, b]));
  const start = (b: Body): Quat => qNorm([...(b.spec.orientation ?? IDENTITY_Q)] as Quat);
  const joints: Joint[] = byId(config.joints ?? []).map((spec) => {
    const a = spec.a === undefined ? null : (find.get(spec.a) as Body); const b = find.get(spec.b) as Body;
    const qa = a ? start(a) : IDENTITY_Q, qb = start(b); const axis = unit([...(spec.axis ?? [0, 1, 0])] as V3);
    return {
      spec, a, b,
      la: a ? qRot(qConj(qa), sub(spec.anchor, a.spec.position)) : ([...spec.anchor] as V3), lb: qRot(qConj(qb), sub(spec.anchor, b.spec.position)),
      axisA: qRot(qConj(qa), axis), axisB: qRot(qConj(qb), axis), rel: qMul(qConj(qa), qb),
    };
  });
  const noCollide = new Set(joints.filter((j) => j.a && !j.spec.collide).flatMap((j) => [`${j.spec.a}|${j.spec.b}`, `${j.spec.b}|${j.spec.a}`]));
  const free = bodies.filter((b) => b.spec.mode !== 'static'); const dyn = bodies.filter((b) => b.spec.mode === 'dynamic');

  let contacts = new Set<string>(); let log: ContactEvent[] = []; let cursor = 0; let stepNo = 0; let maxPen = 0; let ready = false; let lastH = 0;
  /** accumulated impulses kept between substeps: contacts as [localA(3), jn, jt1, jt2] per point, joints as one value per row */
  let warm = new Map<string, number[]>();

  const driven = (b: Body): boolean => b.held || b.spec.mode === 'kinematic';
  const setHeld = (b: Body, held: boolean): void => { b.held = held; if (b.spec.mode === 'dynamic') b.invM = held ? 0 : 1 / (b.spec.mass as number); };
  const reset = (): void => {
    for (const b of bodies) {
      const moving = b.spec.mode !== 'static';
      b.p = [...b.spec.position] as V3; b.q = start(b); b.v = moving ? ([...(b.spec.velocity ?? zero())] as V3) : zero(); b.w = moving ? ([...(b.spec.angularVelocity ?? zero())] as V3) : zero();
      b.tp = [...b.spec.position] as V3; b.tq = start(b); setHeld(b, false);
    }
    contacts = new Set(); warm = new Map(); log = []; cursor = 0; stepNo = 0; maxPen = 0; lastH = 0;
  };
  reset();

  const row = (a: Body | null, b: Body, n: V3, ja: V3, jb: V3, o: Partial<Row> = {}): Row => {
    const k = (a ? a.invM * dot(n, n) + dot(ja, invInertia(a, ja)) : 0) + b.invM * dot(n, n) + dot(jb, invInertia(b, jb));
    return { a, b, n, ja, jb, mass: k > 1e-12 ? 1 / k : 0, target: 0, bias: 0, lo: -Infinity, hi: Infinity, acc: 0, pacc: 0, ...o };
  };
  const apply = (r: Row, impulse: number, pseudo: boolean): void => {
    const move = (x: Body, sign: number, j: V3): void => {
      const v = pseudo ? x.pv : x.v, w = pseudo ? x.pw : x.w; const dw = invInertia(x, j);
      for (let i = 0; i < 3; i++) { v[i] = v[i]! + sign * x.invM * r.n[i]! * impulse; w[i] = w[i]! + sign * dw[i]! * impulse; }
    };
    if (r.a) move(r.a, -1, r.ja);
    move(r.b, 1, r.jb);
  };
  const speed = (r: Row, pseudo: boolean): number => {
    let s = dot(r.n, pseudo ? r.b.pv : r.b.v) + dot(r.jb, pseudo ? r.b.pw : r.b.w);
    if (r.a) s -= dot(r.n, pseudo ? r.a.pv : r.a.v) + dot(r.ja, pseudo ? r.a.pw : r.a.w);
    return s;
  };

  /** Twist of B relative to A about the joint axis, and how far B has slid along it. */
  const measure = (j: Joint): { axis: V3; angle: number; s: number; ra: V3; rb: V3; d: V3; err: Quat } => {
    const qa = j.a ? j.a.q : IDENTITY_Q;
    const ra = j.a ? qRot(qa, j.la) : zero(), rb = qRot(j.b.q, j.lb);
    const d = sub(add(j.b.p, rb), j.a ? add(j.a.p, ra) : j.la); const axis = qRot(qa, j.axisA);
    let err = qMul(qMul(qConj(qa), j.b.q), qConj(j.rel));
    if (err[3] < 0) err = [-err[0], -err[1], -err[2], -err[3]];
    return { axis, angle: 2 * Math.atan2(dot([err[0], err[1], err[2]], j.axisA), err[3]), s: dot(d, axis), ra, rb, d, err };
  };

  const jointRows = (j: Joint, h: number, input: Readonly<Record<string, number>>, rows: Row[]): void => {
    const { a, b } = j; const m = measure(j); const kind = j.spec.kind;
    const out: Row[] = [];
    const linear = (e: V3, c: number): void => { out.push(row(a, b, e, cross(add(m.ra, m.d), e), cross(m.rb, e), { bias: (-BETA * c) / h })); };
    const angular = (e: V3, c: number): void => { out.push(row(a, b, zero(), e, e, { bias: (-BETA * c) / h })); };
    const [t1, t2] = tangents(m.axis);
    if (kind === 'slider') { linear(t1, dot(m.d, t1)); linear(t2, dot(m.d, t2)); } else for (const e of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) linear(e, dot(m.d, e));
    if (kind === 'hinge') {
      const off = cross(m.axis, qRot(b.q, j.axisB));
      angular(t1, dot(off, t1)); angular(t2, dot(off, t2));
    } else {
      const world = qRot(a ? a.q : IDENTITY_Q, [2 * m.err[0], 2 * m.err[1], 2 * m.err[2]]);
      for (const e of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) angular(e, dot(world, e));
    }
    if (kind !== 'fixed') {
      const slider = kind === 'slider'; const x = slider ? m.s : m.angle;
      const free1 = (o: Partial<Row>): Row => (slider ? row(a, b, m.axis, cross(add(m.ra, m.d), m.axis), cross(m.rb, m.axis), o) : row(a, b, zero(), m.axis, m.axis, o));
      const motor = j.spec.motor;
      if (motor) {
        const wanted = input[`${j.spec.id}.speed`] ?? motor.speed;
        out.push(free1({ target: Math.max(-(slider ? maxSpeed : maxSpin), Math.min(slider ? maxSpeed : maxSpin, wanted)), lo: -motor.maxForce * h, hi: motor.maxForce * h }));
      }
      const limits = j.spec.limits;
      if (limits) {
        // speculative: the joint may close the remaining gap in this substep but not cross the limit; past it, position correction brings it back
        out.push(free1({ lo: 0, target: x > limits[0] ? (limits[0] - x) / h : 0, bias: x < limits[0] ? (BETA * (limits[0] - x)) / h : 0 }));
        out.push(free1({ hi: 0, target: x < limits[1] ? (limits[1] - x) / h : 0, bias: x > limits[1] ? (BETA * (limits[1] - x)) / h : 0 }));
      }
    }
    for (const r of out) if (r.a) r.a.constrained = true;
    b.constrained = true;
    rows.push(...out);
  };

  const substep = (h: number, input: Readonly<Record<string, number>>, left: number): void => {
    for (const b of dyn) {
      b.constrained = false; b.pv = zero(); b.pw = zero();
      if (b.held) continue;
      const id = b.spec.id; const m = b.spec.mass as number;
      const f: V3 = [input[`${id}.fx`] ?? 0, input[`${id}.fy`] ?? 0, input[`${id}.fz`] ?? 0];
      const at: V3 = [input[`${id}.ax`] ?? 0, input[`${id}.ay`] ?? 0, input[`${id}.az`] ?? 0];
      const torque = add([input[`${id}.tx`] ?? 0, input[`${id}.ty`] ?? 0, input[`${id}.tz`] ?? 0], cross(at, f));
      b.v = add(b.v, scale(add(g, scale(f, 1 / m)), h));
      b.w = add(b.w, scale(invInertia(b, torque), h));
    }
    for (const b of bodies) if (b.spec.mode !== 'dynamic') { b.pv = zero(); b.pw = zero(); }

    const rows: Row[] = []; const warmRows: { key: string; rows: Row[] }[] = []; const manifolds: { key: string; anchors: V3[]; rows: Row[] }[] = [];
    const now = new Map<string, number>();
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i] as Body, b = bodies[j] as Body;
      if (a.invM === 0 && b.invM === 0) continue;
      const la = 2 ** (a.spec.layer ?? 0), lb = 2 ** (b.spec.layer ?? 0);
      if ((la & (b.spec.mask ?? 0xffffffff)) === 0 || (lb & (a.spec.mask ?? 0xffffffff)) === 0) continue;
      const key = `${a.spec.id}|${b.spec.id}`;
      if (noCollide.has(key) || len(sub(b.p, a.p)) > a.radius + b.radius) continue;
      const m: Manifold | null = collide({ shape: a.spec.shape, p: a.p, q: a.q }, { shape: b.spec.shape, p: b.p, q: b.q });
      if (!m) continue;
      const n = m.n; const [t1, t2] = tangents(n); const mu = Math.sqrt((a.spec.friction ?? 0.5) * (b.spec.friction ?? 0.5)); const rest = Math.max(a.spec.restitution ?? 0, b.spec.restitution ?? 0);
      const old = warm.get(key) ?? []; const taken = new Set<number>(); const entry = { key, anchors: [] as V3[], rows: [] as Row[] };
      const match = 0.2 * Math.min(a.radius, b.radius); let approach = 0;
      for (const pt of m.points) {
        const ra = sub(pt.p, a.p), rb = sub(pt.p, b.p);
        const normal = row(a, b, n, cross(ra, n), cross(rb, n), { lo: 0, bias: (BETA * Math.max(0, pt.depth - SLOP)) / h });
        const closing = -speed(normal, false);
        approach = Math.max(approach, closing);
        if (closing > restThr) normal.target = rest * closing;
        const f1 = row(a, b, t1, cross(ra, t1), cross(rb, t1), { friction: { of: normal, mu } });
        const f2 = row(a, b, t2, cross(ra, t2), cross(rb, t2), { friction: { of: normal, mu } });
        const anchor = qRot(qConj(a.q), ra);
        let best = -1, bestD = match;
        for (let k = 0; k * 6 < old.length; k++) {
          const dist = len(sub(anchor, [old[k * 6]!, old[k * 6 + 1]!, old[k * 6 + 2]!]));
          if (!taken.has(k) && dist <= bestD) { best = k; bestD = dist; }
        }
        if (best >= 0 && lastH > 0) {
          taken.add(best); const s = h / lastH;
          normal.acc = old[best * 6 + 3]! * s; f1.acc = old[best * 6 + 4]! * s; f2.acc = old[best * 6 + 5]! * s;
        }
        entry.anchors.push(anchor); entry.rows.push(normal, f1, f2); rows.push(normal, f1, f2);
        maxPen = Math.max(maxPen, pt.depth);
      }
      a.constrained = true; b.constrained = true; manifolds.push(entry); now.set(key, approach);
    }
    for (const j of joints) {
      const mine: Row[] = [];
      jointRows(j, h, input, mine);
      const old = warm.get(`#${j.spec.id}`);
      if (old && old.length === mine.length && lastH > 0) mine.forEach((r, i) => { r.acc = Math.max(r.lo, Math.min(r.hi, old[i]! * (h / lastH))); });
      warmRows.push({ key: `#${j.spec.id}`, rows: mine }); rows.push(...mine);
    }

    for (const r of rows) if (r.acc !== 0) apply(r, r.acc, false);
    for (let it = 0; it < iters; it++) {
      for (const r of rows) {
        const hi = r.friction ? r.friction.mu * r.friction.of.acc : r.hi;
        const lo = r.friction ? -hi : r.lo;
        const next = Math.max(lo, Math.min(hi, r.acc + (r.target - speed(r, false)) * r.mass));
        apply(r, next - r.acc, false); r.acc = next;
      }
      for (const r of rows) {
        if (r.friction || (r.lo === -Infinity && r.hi === Infinity ? false : r.bias === 0)) continue;
        const next = Math.max(r.lo === -Infinity ? -Infinity : 0, Math.min(r.hi === Infinity ? Infinity : 0, r.pacc + (r.bias - speed(r, true)) * r.mass));
        apply(r, next - r.pacc, true); r.pacc = next;
      }
    }

    warm = new Map();
    for (const m of manifolds) warm.set(m.key, m.anchors.flatMap((p, i) => [p[0], p[1], p[2], m.rows[i * 3]!.acc, m.rows[i * 3 + 1]!.acc, m.rows[i * 3 + 2]!.acc]));
    for (const j of warmRows) warm.set(j.key, j.rows.map((r) => r.acc));
    lastH = h;

    for (const b of free) {
      if (driven(b)) {
        // reach the target at the end of the host step; contacts and joints saw the matching velocity
        b.p = left === 0 ? ([...b.tp] as V3) : add(b.p, scale(b.v, h));
        b.q = left === 0 ? b.tq : qStep(b.q, b.w, h);
        continue;
      }
      const vl = len(b.v); if (vl > maxSpeed) b.v = scale(b.v, maxSpeed / vl);
      const wl = len(b.w); if (wl > maxSpin) b.w = scale(b.w, maxSpin / wl);
      b.p = add(b.p, scale(add(b.v, b.pv), h));
      // an untouched body follows constant acceleration exactly
      if (!b.constrained) b.p = add(b.p, scale(g, -0.5 * h * h));
      const L = momentum(b);
      const mid = invInertia(b, L, qStep(b.q, b.w, h / 2));
      b.q = qStep(b.q, add(mid, b.pw), h);
      b.w = invInertia(b, L);
    }

    const keys = [...new Set([...contacts, ...now.keys()])].sort();
    for (const k of keys) {
      const was = contacts.has(k), is = now.has(k); if (was === is) continue;
      if (cursor >= MAX_EVENTS) throw new Error(`contact event log exceeds ${MAX_EVENTS}`);
      const [a, b] = k.split('|') as [string, string];
      const ev: ContactEvent = { step: stepNo, type: is ? 'contact-begin' : 'contact-end', a, b, speed: is ? (now.get(k) as number) : 0 };
      const prior = log[cursor];
      if (prior && prior.step === ev.step && prior.type === ev.type && prior.a === ev.a && prior.b === ev.b && prior.speed === ev.speed) cursor++;
      else { log.length = cursor; log.push(ev); cursor++; }
    }
    contacts = new Set(now.keys());
  };

  const transform = (b: Body): Transform => ({ px: b.p[0], py: b.p[1], pz: b.p[2], qx: b.q[0], qy: b.q[1], qz: b.q[2], qw: b.q[3] });
  const world = (): WorldState => Object.fromEntries(free.map((b) => [b.spec.id, transform(b)]));

  const step = (fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput => {
    if (!ready) throw new Error('not prepared');
    if (Math.abs(fixedDt - dt) > 1e-12) throw new Error(`step dt ${fixedDt} differs from the configured fixed step ${dt}`);
    for (const k of Object.values(input)) if (!fin(k) || Math.abs(k) > 1e9) throw new Error('non-finite or out-of-range input');
    for (const b of dyn) {
      const hold = input[`${b.spec.id}.hold`] === 1;
      if (hold && !b.held) { b.tp = [...b.p] as V3; b.tq = b.q; }
      setHeld(b, hold);
    }
    for (const b of free) if (driven(b)) {
      const id = b.spec.id;
      b.tp = [input[`${id}.px`] ?? b.tp[0], input[`${id}.py`] ?? b.tp[1], input[`${id}.pz`] ?? b.tp[2]];
      if (b.tp.some((x) => Math.abs(x) > MAX_COORD)) throw new Error(`kinematic target for ${id} is out of range`);
      const turn = ['qx', 'qy', 'qz', 'qw'].map((c) => input[`${id}.${c}`]);
      if (turn.some((x) => x !== undefined)) {
        if (!turn.every(fin) || Math.abs(Math.hypot(...(turn as number[])) - 1) > 1e-6) throw new Error(`${id}: a target orientation needs qx, qy, qz, qw of unit length`);
        b.tq = qNorm(turn as Quat);
      }
      b.v = scale(sub(b.tp, b.p), 1 / dt);
      let d = qMul(b.tq, qConj(b.q)); if (d[3] < 0) d = [-d[0], -d[1], -d[2], -d[3]];
      const s = Math.hypot(d[0], d[1], d[2]);
      b.w = s < 1e-12 ? zero() : scale([d[0] / s, d[1] / s, d[2] / s], (2 * Math.atan2(s, d[3])) / dt);
      if (b.held && (len(b.v) > maxSpeed || len(b.w) > maxSpin)) throw new Error(`held target for ${id} moves faster than maxSpeed or maxSpin`);
    }
    for (const b of dyn) if (!b.held) {
      const id = b.spec.id;
      const j: V3 = [input[`${id}.ix`] ?? 0, input[`${id}.iy`] ?? 0, input[`${id}.iz`] ?? 0];
      const at: V3 = [input[`${id}.ax`] ?? 0, input[`${id}.ay`] ?? 0, input[`${id}.az`] ?? 0];
      b.v = add(b.v, scale(j, b.invM));
      b.w = add(b.w, invInertia(b, cross(at, j)));
    }
    // bounded substeps: keep the travel of any surface point under half the smallest moving dimension
    let vmax = 0, dmin = Infinity;
    for (const b of free) {
      vmax = Math.max(vmax, len(b.v) + len(b.w) * b.radius + (b.spec.mode === 'dynamic' ? len(g) * dt : 0));
      dmin = Math.min(dmin, b.spec.shape.kind === 'sphere' ? b.spec.shape.radius : Math.min(...b.spec.shape.half));
    }
    const n = Math.min(MAX_SUBSTEPS, Math.max(minSubsteps, Number.isFinite(dmin) ? Math.ceil((vmax * dt) / (0.5 * dmin)) : 1));
    stepNo++;
    for (let i = 0; i < n; i++) substep(dt / n, input, n - 1 - i);
    const w = world();
    for (const [id, t] of Object.entries(w)) if (!Object.values(t).every(fin) || Math.max(Math.abs(t.px), Math.abs(t.py), Math.abs(t.pz)) > MAX_COORD) throw new Error(`non-finite or out-of-range state for ${id}`);
    return { world: w, intents: [] };
  };

  const descriptor: FamilyDescriptor & { family: 'rigid' } = {
    adapterId: 'rigid.inhouse', version: RIGID_ROTATION_VERSION, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['vector', 'gpu3d'],
    mode: 'fixed-step', deterministic: true, estimatedCostMs: 0.1 + 0.002 * (bodies.length + joints.length) ** 2, supported: true, family: 'rigid', devices: ['desktop', 'mobile'],
  };
  const numbers = (x: unknown, what: string): number[] => { if (!Array.isArray(x) || !x.every(fin)) throw new Error(`snapshot lacks ${what}`); return x as number[]; };
  const api: RigidSolver = {
    descriptor,
    prepare(budgetMs: number, signal?: AbortSignal): void { if (signal?.aborted) throw new Error('prepare aborted'); if (descriptor.estimatedCostMs > budgetMs) throw new Error('rigid adapter exceeds budget'); ready = true; },
    initialize(): void { reset(); },
    evaluateAt: () => world(),
    reset,
    dispose(): void { ready = false; contacts = new Set(); warm = new Map(); log = []; cursor = 0; },
    negotiate(q: QualityRequest): string { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('rigid', 'spatial3d', 'no shared representation'); return r; },
    step,
    snapshot(): AdapterSnapshot {
      const state: AdapterSnapshot['state'] = { contacts: [...contacts].sort().join(';'), ev: cursor, maxPen, lastH, warm: [...warm.keys()].join(';') };
      for (const b of free) state[`d:${b.spec.id}`] = [...b.p, ...b.q, ...b.v, ...b.w, ...b.tp, ...b.tq, b.held ? 1 : 0];
      for (const [k, v] of warm) state[`w:${k}`] = [...v];
      return { adapterId: descriptor.adapterId, version: descriptor.version, tick: stepNo, state };
    },
    restore(s: AdapterSnapshot): void {
      if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version');
      const st = s.state; const ev = st['ev']; if (typeof ev !== 'number' || !Number.isInteger(ev) || ev < 0 || ev > log.length) throw new Error('snapshot event cursor is outside the recorded log');
      const list = (x: unknown): string[] => (typeof x === 'string' && x ? x.split(';') : []);
      const states = free.map((b) => { const v = numbers(st[`d:${b.spec.id}`], b.spec.id); if (v.length !== 21) throw new Error(`snapshot lacks ${b.spec.id}`); return v; });
      const kept = new Map<string, number[]>(); for (const k of list(st['warm'])) kept.set(k, [...numbers(st[`w:${k}`], k)]);
      free.forEach((b, i) => {
        const v = states[i]!; const three = (o: number): V3 => [v[o]!, v[o + 1]!, v[o + 2]!]; const four = (o: number): Quat => [v[o]!, v[o + 1]!, v[o + 2]!, v[o + 3]!];
        b.p = three(0); b.q = four(3); b.v = three(7); b.w = three(10); b.tp = three(13); b.tq = four(16); setHeld(b, v[20] === 1);
      });
      warm = kept; contacts = new Set(list(st['contacts'])); cursor = ev; stepNo = s.tick;
      maxPen = fin(st['maxPen']) ? (st['maxPen'] as number) : 0; lastH = fin(st['lastH']) ? (st['lastH'] as number) : 0;
    },
    intents: () => [],
    events: () => log.slice(0, cursor).map((e) => ({ ...e })),
    stats: () => ({ maxPenetration: maxPen, steps: stepNo, events: cursor }),
    motion(id) {
      const b = find.get(id);
      if (!b) throw new Error(`unknown body ${id.slice(0, 40)}`);
      return { velocity: [...b.v] as V3, angularVelocity: [...b.w] as V3 };
    },
    joints: () => joints.map((j) => {
      const m = measure(j); const kind = j.spec.kind;
      const gap = kind === 'slider' ? len(sub(m.d, scale(m.axis, m.s))) : len(m.d);
      const tilt = kind === 'hinge' ? Math.asin(Math.min(1, len(cross(m.axis, qRot(j.b.q, j.axisB))))) : 2 * Math.asin(Math.min(1, Math.hypot(m.err[0], m.err[1], m.err[2])));
      return { id: j.spec.id, kind, position: kind === 'slider' ? m.s : kind === 'hinge' ? m.angle : 0, error: gap, angleError: tilt };
    }),
    pickProxies: (): PickProxy[] => bodies.map((b) => {
      const s = b.spec.shape; const base = { id: b.spec.id, center: [...b.p] as V3, mode: b.spec.mode };
      return s.kind === 'box' ? { ...base, kind: 'box' as const, half: [...s.half] as V3, orientation: [...b.q] as Quat } : { ...base, kind: 'sphere' as const, radius: s.radius };
    }),
    pick(origin, dir) {
      if (![origin, dir].every((v) => v.length === 3 && v.every(fin)) || len(dir) < 1e-9) throw new Error('pick needs a finite origin and a non-zero direction');
      const d = unit(dir); let best: { id: string; distance: number } | null = null;
      for (const b of bodies) {
        let t: number | null = null; const s = b.spec.shape;
        if (s.kind === 'sphere') {
          const oc = sub(origin, b.p); const along = dot(oc, d); const disc = along * along - (dot(oc, oc) - s.radius ** 2);
          if (disc >= 0) t = [-along - Math.sqrt(disc), -along + Math.sqrt(disc)].find((x) => x >= 0) ?? null;
        } else {
          const o = qRot(qConj(b.q), sub(origin, b.p)), r = qRot(qConj(b.q), d); let t0 = 0, t1 = Infinity;
          for (let i = 0; i < 3; i++) {
            const h = s.half[i]!;
            if (Math.abs(r[i]!) < 1e-12) { if (Math.abs(o[i]!) > h) t1 = -1; continue; }
            const a = (-h - o[i]!) / r[i]!, c = (h - o[i]!) / r[i]!;
            t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
          }
          t = t0 <= t1 ? t0 : null;
        }
        if (t !== null && (best === null || t < best.distance)) best = { id: b.spec.id, distance: t };
      }
      return best;
    },
  };
  return api;
}
