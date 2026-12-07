/**
 * I05 — bounded low-speed vehicle family (authoring only; no opcode, generator or capability, ADR 0088).
 *
 * MODEL (declared validity, do not exceed): a kinematic bicycle on a flat ground plane, rolling without slip. The rear axle follows a
 * circular arc whose curvature is tan(steer) / wheelbase; speed is piecewise linear in time (constant acceleration or braking per
 * segment). Wheel angles are travelled distance / radius, with the true per-wheel path (inner wheel shorter) and Ackermann front
 * steer angles. It is NOT a tyre, traction, suspension, load-transfer or crash model: nothing here says a real car could do this.
 * Valid for speed <= VEHICLE_LIMITS.maxSpeed (8 m/s, about 29 km/h) and |steer| <= 40 degrees. Closed form: pose is a pure function of the tick.
 *
 * Frame: +y up, ground y = 0, forward at yaw 0 is +x, positive yaw turns left (toward -z), the vehicle's right side is +z.
 * PICTURE: MOVE and ROTATE are linear between keys, so a key is a chord of the true curve; `keyStep` trades accuracy for the 512-track
 * scene budget and the recipe reports its worst chord error. Wheels spin with ROTATE (a scene allows one SPIN per object).
 */
import { Assembly, MATERIALS_3D, type MaterialRecipe, type Recipe3d, type Recipe3dEvent, type Vec3m } from './recipes3d.js';
import { SCENE_TRACK_LIMIT } from './behaviour3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const um3 = (v: Vec3m): number[] => v.map(um);
const DEG = 180 / Math.PI;
const TICK_SECONDS = 0.1;

export const VEHICLE_LIMITS = { wheelbase: [1.5, 5], trackWidth: [0.8, 2.5], wheelRadius: [0.2, 0.6], maxSteerDeg: 40, maxSpeed: 8, maxAccel: 4, maxBrake: 8, maxTicks: 6000 } as const;

export interface VehicleSpec {
  /** metres between axles */ wheelbase: number; /** metres between the left and right wheel centres */ trackWidth: number; wheelRadius: number;
  /** steering limit in degrees at the (virtual) centre wheel, default 30 */ maxSteerDeg?: number;
}
export interface DriveSegment { fromTick: number; toTick: number; /** m/s^2; negative brakes */ accel: number; /** degrees, positive turns left */ steerDeg: number }
export interface DrivePlan { /** body centre at tick 0 */ start: readonly [number, number]; yawDeg?: number; speed?: number; segments: readonly DriveSegment[] }
export type WheelName = 'fl' | 'fr' | 'rl' | 'rr';
export interface VehicleState {
  tick: number; /** distance travelled by the rear-axle midpoint, m */ distance: number; speed: number; yawDeg: number; /** body centre (x, z) */ body: [number, number]; rear: [number, number];
  /** Ackermann steer angles of the front wheels, degrees (left, right) */ steerDeg: { fl: number; fr: number };
  /** accumulated roll angle per wheel, degrees, positive = rolling forward */ rollDeg: Record<WheelName, number>;
}

const range = (name: string, v: number, lo: number, hi: number): number => { if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`); return v; };
export function checkVehicleSpec(s: VehicleSpec): Required<VehicleSpec> {
  range('wheelbase', s.wheelbase, ...VEHICLE_LIMITS.wheelbase); range('trackWidth', s.trackWidth, ...VEHICLE_LIMITS.trackWidth); range('wheelRadius', s.wheelRadius, ...VEHICLE_LIMITS.wheelRadius);
  const maxSteerDeg = range('maxSteerDeg', s.maxSteerDeg ?? 30, 1, VEHICLE_LIMITS.maxSteerDeg);
  if (s.wheelbase < 2 * s.wheelRadius + 0.1) throw new RangeError('wheels would overlap: wheelbase must exceed 2 x wheelRadius + 0.1');
  return { ...s, maxSteerDeg };
}

interface Seg { from: number; to: number; a: number; k: number; v0: number; s0: number; psi0: number; x0: number; z0: number; roll0: Record<WheelName, number> }
/** Per-wheel distance factors for curvature k (rear-axle path = 1): see the module comment. Left wheels are at -z. */
const factors = (k: number, L: number, t: number): Record<WheelName, number> => ({
  rl: 1 - (k * t) / 2, rr: 1 + (k * t) / 2, fl: Math.hypot(1 - (k * t) / 2, k * L), fr: Math.hypot(1 + (k * t) / 2, k * L),
});
const advance = (g: Seg, tau: number): { s: number; v: number; psi: number; x: number; z: number } => {
  const v = g.v0 + g.a * tau, ds = g.v0 * tau + 0.5 * g.a * tau * tau, psi = g.psi0 + g.k * ds;
  if (Math.abs(g.k) < 1e-12) return { s: g.s0 + ds, v, psi, x: g.x0 + ds * Math.cos(g.psi0), z: g.z0 - ds * Math.sin(g.psi0) };
  return { s: g.s0 + ds, v, psi, x: g.x0 + (Math.sin(psi) - Math.sin(g.psi0)) / g.k, z: g.z0 + (Math.cos(psi) - Math.cos(g.psi0)) / g.k };
};

export interface Vehicle { spec: Required<VehicleSpec>; endTick: number; /** `leftLimit`: at a segment boundary use the segment that ENDS there (steering is a step between segments) */ at(tick: number, leftLimit?: boolean): VehicleState; /** body-frame point to world at a tick (x, y, z in metres) */ toWorld(tick: number, local: Vec3m): [number, number, number] }

/** Validate the plan (contiguous from tick 0, bounded speed, never reverses) and build the closed-form model. */
export function vehicleModel(specIn: VehicleSpec, plan: DrivePlan): Vehicle {
  const spec = checkVehicleSpec(specIn); const L = spec.wheelbase, t = spec.trackWidth, r = spec.wheelRadius;
  const yaw0 = (plan.yawDeg ?? 0) / DEG; let v = range('start speed', plan.speed ?? 0, 0, VEHICLE_LIMITS.maxSpeed);
  const rear0: [number, number] = [plan.start[0] - (L / 2) * Math.cos(yaw0), plan.start[1] + (L / 2) * Math.sin(yaw0)];
  if (!plan.segments.length) throw new RangeError('a drive plan needs at least one segment');
  const segs: Seg[] = []; let cursor = 0; let s = 0; let psi = yaw0; let x = rear0[0], z = rear0[1]; let roll: Record<WheelName, number> = { fl: 0, fr: 0, rl: 0, rr: 0 };
  for (const d of plan.segments) {
    if (!Number.isInteger(d.fromTick) || !Number.isInteger(d.toTick) || d.fromTick !== cursor || d.toTick <= d.fromTick) throw new RangeError(`segment ${d.fromTick}-${d.toTick}: segments must be contiguous whole ticks starting at 0`);
    if (d.toTick > VEHICLE_LIMITS.maxTicks) throw new RangeError(`plan longer than ${VEHICLE_LIMITS.maxTicks} ticks`);
    range('accel', d.accel, -VEHICLE_LIMITS.maxBrake, VEHICLE_LIMITS.maxAccel); range('steerDeg', d.steerDeg, -spec.maxSteerDeg, spec.maxSteerDeg);
    const k = Math.tan(d.steerDeg / DEG) / L; const g: Seg = { from: d.fromTick, to: d.toTick, a: d.accel, k, v0: v, s0: s, psi0: psi, x0: x, z0: z, roll0: roll };
    const end = advance(g, (d.toTick - d.fromTick) * TICK_SECONDS);
    if (end.v < -1e-9) throw new RangeError(`segment ${d.fromTick}-${d.toTick}: braking would reverse the vehicle (speed ${end.v.toFixed(2)} m/s); end the segment at standstill`);
    if (end.v > VEHICLE_LIMITS.maxSpeed + 1e-9) throw new RangeError(`segment ${d.fromTick}-${d.toTick}: speed ${end.v.toFixed(2)} m/s exceeds the model's ${VEHICLE_LIMITS.maxSpeed} m/s validity`);
    const f = factors(k, L, t); const ds = end.s - s;
    roll = { fl: roll.fl + (ds * f.fl) / r, fr: roll.fr + (ds * f.fr) / r, rl: roll.rl + (ds * f.rl) / r, rr: roll.rr + (ds * f.rr) / r };
    segs.push(g); cursor = d.toTick; v = Math.max(0, end.v); s = end.s; psi = end.psi; x = end.x; z = end.z;
  }
  const last = segs[segs.length - 1] as Seg;
  const at = (tick: number, leftLimit = false): VehicleState => {
    if (!Number.isFinite(tick) || tick < 0) throw new RangeError('tick must be a finite non-negative number');
    const g = (leftLimit ? segs.find((q) => tick <= q.to) : segs.find((q) => tick < q.to)) ?? last; const tt = Math.min(tick, last.to);
    const e = advance(g, (tt - g.from) * TICK_SECONDS); const ds = e.s - g.s0; const f = factors(g.k, L, t);
    const steer = (side: -1 | 1): number => Math.atan2(g.k * L, 1 + side * (g.k * t) / 2) * DEG; // left wheel = -1 (inner for a left turn)
    return {
      tick, distance: e.s, speed: Math.max(0, e.v), yawDeg: e.psi * DEG, rear: [e.x, e.z], body: [e.x + (L / 2) * Math.cos(e.psi), e.z - (L / 2) * Math.sin(e.psi)],
      steerDeg: { fl: steer(-1), fr: steer(1) },
      rollDeg: { fl: (g.roll0.fl + (ds * f.fl) / r) * DEG, fr: (g.roll0.fr + (ds * f.fr) / r) * DEG, rl: (g.roll0.rl + (ds * f.rl) / r) * DEG, rr: (g.roll0.rr + (ds * f.rr) / r) * DEG },
    };
  };
  const toWorld = (tick: number, p: Vec3m): [number, number, number] => {
    const st = at(tick); const a = st.yawDeg / DEG;
    return [st.body[0] + p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], st.body[1] - p[0] * Math.sin(a) + p[2] * Math.cos(a)];
  };
  return { spec, endTick: last.to, at, toWorld };
}

/** Distance needed to stop from speed v at deceleration a (m/s^2, > 0). Independent closed form v^2 / 2a for checks and authoring. */
export const stoppingDistance = (v: number, a: number): number => (v * v) / (2 * range('deceleration', a, 1e-3, VEHICLE_LIMITS.maxBrake));

/* ------------------------------------------------------------------ picture + anchors */
export interface VehicleOptions { id?: string; detail?: 'basic' | 'high'; paint?: MaterialRecipe; /** cap on ticks between keys (default: chosen per segment from the tolerances) */ keyStep?: number; positionTolM?: number; rollTolDeg?: number;
  /** model ticks [from, to] this scene covers (default the whole plan). Scene tick = model tick - from; the objects start in the model's pose at `from`, so a long drive is split across scenes at the 512-track budget. */ window?: readonly [number, number] }
/** Semantic anchors for the articulated team (B): positions in the body frame (metres), riding GROUP objects with no geometry. */
export interface VehicleAnchor { object: string; local: Vec3m; role: 'driver-seat' | 'steering-wheel' | 'door-left' | 'door-right' | 'ground-left' | 'ground-right' }
export interface VehicleRecipe extends Recipe3d {
  vehicle: Vehicle; root: string; anchors: Record<string, VehicleAnchor>; wheels: Record<WheelName, { steer?: string; spin: string }>;
  tracks: number; /** worst distance (m) between a MOVE chord and the true path, and worst angle (deg) a key can be off */ chordErrorM: number; wheelKeyErrorDeg: number;
  /** collision proxy for a ground-contact solver: a box (half extents, metres) under the body, not the wheels */ groundProxy: { half: [number, number, number]; centre: [number, number, number] };
  approximation: string;
}

/** The vehicle picture plus its drive keys. Low/high tiers share every id and anchor; only extra rim detail differs. */
export function vehicleRecipe(specIn: VehicleSpec, plan: DrivePlan, o: VehicleOptions = {}): VehicleRecipe {
  const vehicle = vehicleModel(specIn, plan); const { wheelbase: L, trackWidth: t, wheelRadius: r } = vehicle.spec;
  const id = o.id ?? 'veh'; const a = new Assembly(id); const paint = o.paint ?? MATERIALS_3D.redPaint; const high = (o.detail ?? 'basic') === 'high';
  const [w0, w1] = o.window ?? [0, vehicle.endTick];
  if (!Number.isInteger(w0) || !Number.isInteger(w1) || w0 < 0 || w1 <= w0 || w1 > vehicle.endTick) throw new RangeError(`window must be whole ticks 0 <= from < to <= ${vehicle.endTick}`);
  const start = vehicle.at(w0);
  const rollBase = Object.fromEntries((['fl', 'fr', 'rl', 'rr'] as const).map((n) => [n, 360 * Math.floor(start.rollDeg[n] / 360)])) as Record<WheelName, number>; // keeps every ROTATE inside the +-3600 degree limit
  const root = a.add('vehicle', 'root', 'GROUP', [], null, { at: [start.body[0], 0, start.body[1]], rotate: [0, start.yawDeg, 0] });
  const bodyLen = L + 2.2 * r, bodyW = t - 0.5 * r, bodyH = 0.9 * r;
  a.add('body', 'body', 'BOX', um3([bodyLen, bodyH, bodyW]), root, { at: [0, r + bodyH / 2 + 0.05 * r, 0] }, paint);
  a.add('cabin', 'cabin', 'BOX', um3([bodyLen * 0.5, 0.8 * r, bodyW * 0.9]), root, { at: [-bodyLen * 0.08, r + bodyH + 0.45 * r, 0] }, MATERIALS_3D.glass);
  const wheels = {} as VehicleRecipe['wheels'];
  for (const [name, x, z, front] of [['fl', L / 2, -t / 2, true], ['fr', L / 2, t / 2, true], ['rl', -L / 2, -t / 2, false], ['rr', -L / 2, t / 2, false]] as const) {
    const hub = a.add('wheels', `wheel_${name}`, 'GROUP', [], root, { at: [x, r, z], rotate: [0, front ? start.steerDeg[name as 'fl' | 'fr'] : 0, 0] });
    const spin = a.add('wheels', `wheel_${name}_spin`, 'GROUP', [], hub, { rotate: [0, 0, -(start.rollDeg[name] - rollBase[name])] });
    const tyre = a.add('wheels', `tyre_${name}`, 'CYLINDER', [um(r), um(r * 0.6), 28], spin, { rotate: [90, 0, 0] }, MATERIALS_3D.rubber);
    a.add('wheels', `spoke_${name}`, 'BOX', um3([r * 1.5, r * 0.62, r * 0.14]), tyre, {}, MATERIALS_3D.darkSteel);
    if (high) { a.add('wheels', `spoke2_${name}`, 'BOX', um3([r * 0.14, r * 0.62, r * 1.5]), tyre, {}, MATERIALS_3D.darkSteel); a.add('wheels', `rim_${name}`, 'CYLINDER', [um(r * 0.62), um(r * 0.64), 24], tyre, {}, MATERIALS_3D.steel); }
    wheels[name] = { spin, ...(front ? { steer: hub } : {}) };
  }
  const anchorOf = (role: VehicleAnchor['role'], name: string, local: Vec3m): [string, VehicleAnchor] => [name, { object: a.add('anchors', `anchor_${name}`, 'GROUP', [], root, { at: local }), local, role }];
  const anchors = Object.fromEntries([
    anchorOf('driver-seat', 'driverSeat', [-bodyLen * 0.1, r + bodyH + 0.1 * r, -bodyW * 0.22]),
    anchorOf('steering-wheel', 'steeringWheel', [bodyLen * 0.06, r + bodyH + 0.3 * r, -bodyW * 0.22]),
    anchorOf('door-left', 'doorLeft', [-bodyLen * 0.08, r + bodyH * 0.8, -bodyW / 2]),
    anchorOf('door-right', 'doorRight', [-bodyLen * 0.08, r + bodyH * 0.8, bodyW / 2]),
    anchorOf('ground-left', 'groundLeft', [0, 0, -t / 2]), anchorOf('ground-right', 'groundRight', [0, 0, t / 2]),
  ]);
  // keys: one MOVE + one yaw ROTATE for the body, one roll ROTATE per wheel, one steer ROTATE per front hub (8 tracks per key).
  // Keys are chosen PER SEGMENT: the longest whole-tick step whose chord error stays inside the tolerances (a constant-speed straight needs one key).
  const posTol = o.positionTolM ?? 0.005, rollTol = o.rollTolDeg ?? 0.5; const perKey = 8;
  if (!(posTol > 0) || !(rollTol > 0)) throw new RangeError('tolerances must be positive');
  const errOf = (from: number, to: number, step: number): { pos: number; roll: number } => {
    let pos = 0, roll = 0;
    for (let tick = from; tick < to; tick += step) {
      const d = Math.min(step, to - tick); const a0 = vehicle.at(tick), a1 = vehicle.at(tick + d);
      for (let q = 1; q < 8; q++) {
        const u = q / 8; const m = vehicle.at(tick + u * d);
        pos = Math.max(pos, Math.hypot(m.body[0] - (a0.body[0] + (a1.body[0] - a0.body[0]) * u), m.body[1] - (a0.body[1] + (a1.body[1] - a0.body[1]) * u)));
        for (const w of ['fl', 'fr', 'rl', 'rr'] as const) roll = Math.max(roll, Math.abs(m.rollDeg[w] - (a0.rollDeg[w] + (a1.rollDeg[w] - a0.rollDeg[w]) * u)));
      }
    }
    return { pos, roll };
  };
  const bounds: number[] = [w0]; for (const d of plan.segments) if (d.toTick > w0 && d.toTick < w1) bounds.push(d.toTick); bounds.push(w1);
  const keyList: { tick: number; d: number }[] = []; let chord = 0, rollErr = 0;
  for (let i = 0; i + 1 < bounds.length; i++) {
    const from = bounds[i] as number, to = bounds[i + 1] as number; let step = o.keyStep ?? (to - from);
    for (; step > 1; step--) { const e = errOf(from, to, step); if (e.pos <= posTol && e.roll <= rollTol) break; }
    const e = errOf(from, to, step); chord = Math.max(chord, e.pos); rollErr = Math.max(rollErr, e.roll);
    const si = plan.segments.findIndex((d) => d.fromTick <= from && from < d.toTick); const prevSeg = plan.segments[si - 1];
    const changes = i > 0 && prevSeg !== undefined && prevSeg.steerDeg !== plan.segments[si]!.steerDeg; // steering is a step between segments: ramp it over ONE tick, not a whole key
    let tick = from; if (changes && to - from > 1) { keyList.push({ tick, d: 1 }); tick += 1; }
    for (; tick < to; tick += step) keyList.push({ tick, d: Math.min(step, to - tick) });
  }
  const tracks = keyList.length * perKey;
  if ((['fl', 'fr', 'rl', 'rr'] as const).some((n) => Math.abs(vehicle.at(w1).rollDeg[n] - rollBase[n]) > 3500)) throw new RangeError('a wheel turns more than 3500 degrees in this window (scene limit 3600); use a shorter window');
  if (tracks > SCENE_TRACK_LIMIT - 8) throw new RangeError(`${tracks} tracks exceed the scene budget; loosen positionTolM/rollTolDeg or shorten the plan`);
  const events: Recipe3dEvent[] = [...a.events];
  const track = (tick: number, duration: number, obj: string, kind: 'MOVE' | 'ROTATE', params: number[]): void => { events.push({ tick, op: 'SPATIAL_TRACK', id: obj, track: kind, duration, params }); };
  for (const { tick, d } of keyList) {
    const s1 = vehicle.at(tick + d, true);
    track(tick - w0, d, root, 'MOVE', um3([s1.body[0], 0, s1.body[1]]));
    track(tick - w0, d, root, 'ROTATE', [0, Math.round(s1.yawDeg * 10), 0]);
    for (const w of ['fl', 'fr', 'rl', 'rr'] as const) track(tick - w0, d, wheels[w].spin, 'ROTATE', [0, 0, Math.round(-(s1.rollDeg[w] - rollBase[w]) * 10)]);
    track(tick - w0, d, wheels.fl.steer as string, 'ROTATE', [0, Math.round(s1.steerDeg.fl * 10), 0]);
    track(tick - w0, d, wheels.fr.steer as string, 'ROTATE', [0, Math.round(s1.steerDeg.fr * 10), 0]);
  }
  const approximation = `kinematic bicycle, rolling without slip, flat ground; ${keyList.length} keys are chords (worst position error ${chord.toFixed(4)} m, worst wheel-angle error ${rollErr.toFixed(2)} deg); no traction, suspension or crash behaviour`;
  return {
    events, parts: a.parts, vehicle, root, anchors, wheels, tracks, chordErrorM: chord, wheelKeyErrorDeg: rollErr, approximation,
    groundProxy: { half: [bodyLen / 2, (bodyH + 0.1 * r) / 2, bodyW / 2], centre: [0, r + (bodyH + 0.1 * r) / 2, 0] },
  };
}
