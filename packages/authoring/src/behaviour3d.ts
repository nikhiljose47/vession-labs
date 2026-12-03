/**
 * Authoring-only behaviour bindings for Pure 3D (B02-EXTENDED E02, E03, E05, E11). A behaviour is an analytic function of
 * scene time, lowered here to existing SPATIAL_TRACK keys (SPIN, MOVE, ROTATE, SHOW, HIDE) and SPATIAL_EMIT events. The
 * runtime evaluates those from the scene clock alone (no integration, no frame counting), so seek, pause, replay and
 * reduced motion behave exactly as for any other track. No opcode, generator or capability is added.
 *
 * Evaluation order is the runtime's: parents before children (a child key is in its parent's frame), rotations before
 * spins, then anchors, labels and particles from the posed objects. Between keys MOVE and ROTATE are linear, so a key step
 * is a chord of the true curve: `keyStep` trades accuracy for the 512-tracks-per-scene budget, and every recipe reports
 * its worst chord error. Mechanisms are ideal kinematic drawings: no friction, inertia, load, compliance or collision.
 */

import { Assembly, MATERIALS_3D, type MaterialRecipe, type Recipe3d, type Recipe3dEvent, type Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const um3 = (v: Vec3m): number[] => v.map(um);
const DEG = Math.PI / 180;
const TICK_SECONDS = 0.1;

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`);
  return v;
}
function whole(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isInteger(v)) throw new RangeError(`${name} must be a whole number, got ${v}`);
  return bounded(name, v, lo, hi);
}
const frac = (v: number): number => v - Math.floor(v);

/** Tracks one scene may hold (protocol SPATIAL_LIMITS.maxTracksPerScene); recipes keep a margin below it by default. */
export const SCENE_TRACK_LIMIT = 512;

/* ------------------------------------------------------------------ generic binding */

export interface SampledTrackOptions {
  id: string;
  track: 'MOVE' | 'ROTATE';
  fromTick: number;
  toTick: number;
  /** Ticks between keys (default 1). */
  step?: number;
  /** Position in metres (MOVE, parent frame) or Euler angles in degrees (ROTATE) at a scene time in seconds. */
  sample: (seconds: number) => Vec3m;
}

/**
 * Key a MOVE or ROTATE track from any bounded function of time. Rotations must be continuous (unwrapped): the runtime
 * interpolates Euler angles linearly, so a jump from 179 to -179 degrees would spin the long way round, and is refused.
 */
export function sampledTrack(o: SampledTrackOptions): Recipe3dEvent[] {
  const step = whole('step', o.step ?? 1, 1, 50);
  whole('fromTick', o.fromTick, 0, 100_000);
  whole('toTick', o.toTick, o.fromTick + 1, 100_000);
  const events: Recipe3dEvent[] = [];
  let previous = o.sample(o.fromTick * TICK_SECONDS);
  for (let tick = o.fromTick; tick < o.toTick; tick += step) {
    const duration = Math.min(step, o.toTick - tick);
    const value = o.sample((tick + duration) * TICK_SECONDS);
    value.forEach((v, i) => {
      if (!Number.isFinite(v)) throw new RangeError(`${o.id}: the ${o.track} sample at tick ${tick + duration} is not finite`);
      if (o.track === 'ROTATE' && Math.abs(v - previous[i]!) > 120) throw new RangeError(`${o.id}: the rotation jumps ${Math.abs(v - previous[i]!).toFixed(0)} degrees in one key; unwrap the angle or shorten the step`);
    });
    previous = value;
    events.push({ tick, op: 'SPATIAL_TRACK', id: o.id, track: o.track, duration, params: o.track === 'MOVE' ? um3(value) : value.map((d) => Math.round(d * 10)) });
  }
  return events;
}

/** Count SPATIAL_TRACK events, to check a scene against `SCENE_TRACK_LIMIT` before compiling. */
export const countTracks = (events: readonly Recipe3dEvent[]): number => events.filter((e) => e.op === 'SPATIAL_TRACK').length;

/* ------------------------------------------------------------------ gears */

/**
 * Initial rotation (degrees) the driven gear needs so its teeth sit in the driver's gaps. Both GEAR outlines have a tooth
 * on their own +x axis; `directionDeg` points from the driver's centre to the driven gear's. With the speeds in the exact
 * ratio (driven = -driver x z1 / z2) the tooth phases stay complementary for ever, so one phase at the start suffices.
 */
export function meshPhaseDeg(driverTeeth: number, drivenTeeth: number, directionDeg: number, driverPhaseDeg = 0): number {
  const p1 = 360 / driverTeeth, p2 = 360 / drivenTeeth;
  const f1 = frac((directionDeg - driverPhaseDeg) / p1);
  const f2 = frac(0.5 - f1);
  return ((directionDeg + 180 - p2 * f2) % 360 + 360) % 360;
}

/** Driven milli-RPM for a driver milli-RPM, refusing a ratio that is not a whole milli-RPM (it would drift out of mesh). */
function drivenMilliRpm(driverMilli: number, driverTeeth: number, drivenTeeth: number): number {
  const exact = (-driverMilli * driverTeeth) / drivenTeeth;
  if (!Number.isInteger(exact)) throw new RangeError(`${driverMilli / 1000} rpm x ${driverTeeth}/${drivenTeeth} is not a whole milli-rpm; choose a speed the ratio divides exactly`);
  return exact;
}

export interface GearPairOptions {
  id?: string;
  /** [driver, driven] tooth counts, 6..80 each. */
  teeth: readonly [number, number];
  /** Module in metres (pitch diameter / teeth), 0.001..0.2. Both gears share it, or they cannot mesh. */
  module: number;
  /** Face width in metres. */
  depth?: number;
  /** Driver centre; the gears lie in the XY plane and turn about Z. */
  at?: Vec3m;
  /** From the driver's centre to the driven gear's, degrees in the XY plane (0 = +X). */
  directionDeg?: number;
  parent?: string | null;
  materials?: readonly [MaterialRecipe, MaterialRecipe];
}

export interface GearPair extends Recipe3d {
  /** The groups to spin (about local Z) and the gear objects inside them. */
  driver: string;
  driven: string;
  /** Pitch-circle centre distance, m x (z1 + z2) / 2, in metres. */
  centreDistance: number;
  /** Driven turns per driver turn: -z1 / z2 (negative: external gears turn opposite ways). */
  ratio: number;
  /** SPIN tracks for both gears from one driver speed, the driven speed derived exactly. */
  spin(tick: number, duration: number, driverRpm: number): Recipe3dEvent[];
}

/** Two meshing external spur gears with correct centre distance, starting phase and speed ratio. */
export function gearPair(o: GearPairOptions): GearPair {
  const [z1, z2] = [whole('driver teeth', o.teeth[0], 6, 80), whole('driven teeth', o.teeth[1], 6, 80)];
  const m = bounded('module', o.module, 0.001, 0.2);
  const depth = bounded('depth', o.depth ?? m * 3, 0.001, 2);
  const alpha = bounded('directionDeg', o.directionDeg ?? 0, -360, 360);
  const centre = (m * (z1 + z2)) / 2;
  const a = new Assembly(o.id ?? 'gears');
  const at = o.at ?? [0, 0, 0];
  const [m1, m2] = o.materials ?? [MATERIALS_3D.steel, MATERIALS_3D.darkSteel];
  const driver = a.add('driver', 'driver_spin', 'GROUP', [], o.parent ?? null, { at });
  a.add('driver', 'driver_gear', 'GEAR', [z1, um(m), um(depth)], driver, {}, m1);
  const drivenAt: Vec3m = [at[0] + centre * Math.cos(alpha * DEG), at[1] + centre * Math.sin(alpha * DEG), at[2]];
  const driven = a.add('driven', 'driven_spin', 'GROUP', [], o.parent ?? null, { at: drivenAt, rotate: [0, 0, meshPhaseDeg(z1, z2, alpha)] });
  a.add('driven', 'driven_gear', 'GEAR', [z2, um(m), um(depth)], driven, {}, m2);
  return {
    ...a.done(), driver, driven, centreDistance: centre, ratio: -z1 / z2,
    spin(tick, duration, driverRpm) {
      const milli = Math.round(bounded('driverRpm', driverRpm, -3000, 3000) * 1000);
      return [
        { tick, op: 'SPATIAL_TRACK', id: driver, track: 'SPIN', duration, params: [0, 0, 1000, milli] },
        { tick, op: 'SPATIAL_TRACK', id: driven, track: 'SPIN', duration, params: [0, 0, 1000, drivenMilliRpm(milli, z1, z2)] },
      ];
    },
  };
}

/* ------------------------------------------------------------------ crank-slider machine */

export interface CrankSliderOptions {
  id?: string;
  /** Where the machine's bed stands (its underside); y up. Use a workspace kit's `stage` anchor. */
  at?: Vec3m;
  /** Crank radius r in metres, 0.04..0.3. The stroke is 2r. */
  crankRadius?: number;
  /** Connecting-rod length L in metres; at least 2.5 r, so the rod angle stays below about 24 degrees. */
  rodLength?: number;
  /** Height of the crankshaft above the bed's underside, metres. */
  shaftHeight?: number;
  /** Motor pinion and crank gear; the crank gear shares the crankshaft. Null for a crank with no gear stage. */
  gear?: { pinionTeeth: number; gearTeeth: number; module: number } | null;
  /** Crank angle at tick 0, degrees counter-clockwise seen from +Z (0 = crank pin towards the cylinder: top dead centre). */
  phaseDeg?: number;
}

export interface RunSegment {
  fromTick: number;
  toTick: number;
  /** Crank speed, positive (counter-clockwise seen from +Z), 0.5..120 rpm. */
  rpm: number;
}

export interface StrokeWindow {
  /** `intake`: piston moving away from the head (cylinder volume growing); `discharge`: moving towards it. */
  kind: 'intake' | 'discharge';
  tick: number;
  duration: number;
  /** Mean piston speed in the window, m/s (a full half-turn moves the piston exactly one stroke). */
  meanSpeed: number;
}

export interface MachineRun {
  events: Recipe3dEvent[];
  strokes: StrokeWindow[];
  /** Largest gap, in metres, between the keyed piston and the exact curve, from the chord of one key step. */
  chordError: number;
  /** Crank angle (degrees, unwrapped) at a scene tick, exactly as the runtime evaluates the crank's ROTATE segments. */
  crankAngleDeg(tick: number): number;
  /** Signed piston velocity along +X in m/s at a scene tick (negative while it moves away from the head). */
  pistonVelocity(tick: number): number;
}

export interface CrankSliderMachine extends Recipe3d {
  /** Named points in world metres: `intake` (above the filter), `outlet` (beside the delivery pipe), `head`, `crank`, `pinion`. */
  anchors: Record<string, Vec3m>;
  /** The machine root, to attach emitters (offsets in its frame). */
  root: string;
  /** Points in the root's frame, for emitter offsets. */
  local: Record<string, Vec3m>;
  stroke: number;
  /** Crank turns per motor turn (negative: opposite sense), or null without a gear stage. */
  gearRatio: number | null;
  /** Piston position along the cylinder axis (metres from the crank centre) at a crank angle. */
  pistonAt(thetaDeg: number): number;
  /** Key the crank, motor, piston and rod for these running segments. */
  run(segments: readonly RunSegment[], options?: { keyStep?: number; trackBudget?: number }): MachineRun;
}

/**
 * A single-acting reciprocating air compressor drawn as an ideal in-line crank-slider: motor, pinion and crank gear,
 * crankshaft with crank disc and pin, connecting rod, piston in a see-through cylinder, finned head, intake filter, delivery
 * pipe and receiver tank. The piston follows the exact slider equation x = r cos(theta) + sqrt(L^2 - r^2 sin^2(theta)); the
 * rod is hinged at the wrist pin and turned by -asin(r sin(theta) / L), so its far end lands on the crank pin. Valve timing
 * is simplified (air in on the whole outward stroke, out on the whole return stroke).
 */
export function crankSliderMachine(o: CrankSliderOptions = {}): CrankSliderMachine {
  const r = bounded('crankRadius', o.crankRadius ?? 0.12, 0.04, 0.3);
  const L = bounded('rodLength', o.rodLength ?? 0.45, 2.5 * r, 2);
  const h = bounded('shaftHeight', o.shaftHeight ?? 0.75, 3.4 * r, 2);
  const phase0 = bounded('phaseDeg', o.phaseDeg ?? 0, -3600, 3600);
  const gear = o.gear === undefined ? { pinionTeeth: 12, gearTeeth: 36, module: 0.01 } : o.gear;
  const at = o.at ?? [0, 0, 0];
  const a = new Assembly(o.id ?? 'machine');
  const M = MATERIALS_3D;
  const castIron: MaterialRecipe = { preset: 'PAINT', rgb: 0x2f5d50, finish: [420, 150, 1000] };
  const brass: MaterialRecipe = { preset: 'METAL', rgb: 0xc9a24a, finish: [320, 1000, 1000] };
  const piston: MaterialRecipe = { preset: 'METAL', rgb: 0xd9dde2, finish: [260, 1000, 1000] };
  const clearGlass: MaterialRecipe = { preset: 'GLASS', rgb: 0xcfe8ff, finish: [60, 0, 320] };
  const zc = 0.075; // the plane of the rod, piston and cylinder axis
  const x = (thetaDeg: number): number => { const t = thetaDeg * DEG; return r * Math.cos(t) + Math.sqrt(L * L - r * r * Math.sin(t) ** 2); };
  const rodDeg = (thetaDeg: number): number => 180 - Math.asin((r * Math.sin(thetaDeg * DEG)) / L) / DEG;
  const lie: Vec3m = [0, 0, 90]; // a CYLINDER is built about Y; this lays it along X
  const face: Vec3m = [90, 0, 0]; // ... and this along Z
  const tube = (part: string, name: string, radius: number, length: number, parent: string, pose: { at?: Vec3m; rotate?: Vec3m }, material: MaterialRecipe, sides = 32): string =>
    a.add(part, name, 'CYLINDER', [um(radius), um(length), sides], parent, pose, material);

  const root = a.add('machine', 'root', 'GROUP', [], null, { at });
  const xHead = L + r + 0.06 + 0.17; // cylinder end beyond the piston's outer travel
  const xOpen = L - r - 0.08;
  a.add('bed', 'bed', 'BOX', um3([xHead + 0.55, 0.08, 0.92]), root, { at: [(xHead - 0.45) / 2, 0.04, -0.2] }, castIron);
  // Crankshaft bearing pedestal between the gear and the crank.
  a.add('frame', 'pedestal', 'BOX', um3([0.14, h - 0.08, 0.08]), root, { at: [0, 0.08 + (h - 0.08) / 2 - 0.03, -0.085] }, castIron);
  tube('frame', 'bearing', 0.055, 0.1, root, { at: [0, h, -0.085], rotate: face }, castIron);

  // The crank group turns; everything on the crankshaft is its child.
  const crank = a.add('crank', 'crank_spin', 'GROUP', [], root, { at: [0, h, 0], rotate: [0, 0, phase0] });
  tube('crank', 'crank_disc', r + 0.045, 0.04, crank, { at: [0, 0, 0.02], rotate: face }, M.steel);
  a.add('crank', 'crank_web', 'BOX', um3([r + 0.02, 0.05, 0.008]), crank, { at: [r / 2, 0, 0.044] }, M.redPaint);
  tube('crankPin', 'crank_pin', 0.022, 0.07, crank, { at: [r, 0, 0.065], rotate: face }, brass, 20);
  tube('shaft', 'shaft', 0.025, 0.34, crank, { at: [0, 0, -0.12], rotate: face }, M.darkSteel, 20);
  let pinion: string | null = null, gearRatio: number | null = null, pinionTeeth = 0, gearTeeth = 0;
  const gearZ = -0.22;
  if (gear) {
    pinionTeeth = whole('pinionTeeth', gear.pinionTeeth, 6, 80);
    gearTeeth = whole('gearTeeth', gear.gearTeeth, 6, 80);
    const m = bounded('module', gear.module, 0.002, 0.05);
    const centre = (m * (pinionTeeth + gearTeeth)) / 2;
    if (m * (gearTeeth + 2) / 2 > h - 0.1) throw new RangeError('the crank gear would hit the bed; use a smaller module or fewer teeth');
    gearRatio = -pinionTeeth / gearTeeth;
    // The crank gear is the reference: a tooth on +x turned by the crank phase. The pinion sits at -X (180 degrees).
    a.add('gear', 'crank_gear', 'GEAR', [gearTeeth, um(m), um(0.03)], crank, { at: [0, 0, gearZ] }, M.darkSteel);
    pinion = a.add('pinion', 'pinion_spin', 'GROUP', [], root, { at: [-centre, h, gearZ], rotate: [0, 0, meshPhaseDeg(gearTeeth, pinionTeeth, 180, phase0)] });
    a.add('pinion', 'pinion_gear', 'GEAR', [pinionTeeth, um(m), um(0.03)], pinion, {}, brass);
    tube('motor', 'motor_shaft', 0.015, 0.14, root, { at: [-centre, h, gearZ - 0.08], rotate: face }, M.steel, 16);
    tube('motor', 'motor', 0.11, 0.3, root, { at: [-centre, h, gearZ - 0.3], rotate: face }, M.bluePaint);
    for (const z of [gearZ - 0.4, gearZ - 0.2]) tube('motor', `motor_fin_${z < gearZ - 0.3 ? 'a' : 'b'}`, 0.118, 0.015, root, { at: [-centre, h, z], rotate: face }, M.darkSteel);
    a.add('motor', 'motor_stand', 'BOX', um3([0.18, h - 0.11 - 0.08, 0.2]), root, { at: [-centre, 0.08 + (h - 0.19) / 2, gearZ - 0.3] }, castIron);
  }

  // Piston: the group sits on the wrist pin and is keyed along X; the rod hangs from it.
  const pistonGroup = a.add('piston', 'piston_slide', 'GROUP', [], root, { at: [x(phase0), h, zc] });
  tube('piston', 'piston', 0.094, 0.12, pistonGroup, { at: [0.02, 0, 0], rotate: lie }, piston);
  for (const dx of [0.055, 0.07]) tube('piston', `ring_${dx === 0.055 ? 'a' : 'b'}`, 0.096, 0.006, pistonGroup, { at: [dx, 0, 0], rotate: lie }, M.darkSteel);
  tube('piston', 'wrist_pin', 0.016, 0.16, pistonGroup, { rotate: face }, brass, 16);
  const rod = a.add('rod', 'rod_swing', 'GROUP', [], pistonGroup, { rotate: [0, 0, rodDeg(phase0)] });
  a.add('rod', 'rod', 'BOX', um3([L, 0.034, 0.024]), rod, { at: [L / 2, 0, 0] }, M.steel);
  tube('rod', 'rod_small_end', 0.028, 0.03, rod, { rotate: face }, M.steel, 20);
  tube('rod', 'rod_big_end', 0.04, 0.03, rod, { at: [L, 0, 0], rotate: face }, M.steel, 20);

  // Cylinder, finned head, supports, intake and delivery to the receiver.
  const bore = xHead - xOpen;
  tube('cylinder', 'cylinder', 0.104, bore, root, { at: [xOpen + bore / 2, h, zc], rotate: lie }, clearGlass, 40);
  tube('cylinderHead', 'head', 0.12, 0.05, root, { at: [xHead + 0.025, h, zc], rotate: lie }, M.titanium);
  for (const [i, fx] of [0.06, 0.08, 0.1].entries()) tube('cylinderHead', `head_fin_${i + 1}`, 0.14, 0.008, root, { at: [xHead + fx, h, zc], rotate: lie }, M.titanium);
  for (const [i, sx] of [xOpen + 0.06, xHead - 0.08].entries()) a.add('frame', `cylinder_support_${i + 1}`, 'BOX', um3([0.07, h - 0.104 - 0.08, 0.12]), root, { at: [sx, 0.08 + (h - 0.184) / 2, zc] }, castIron);
  const intakeX = xHead + 0.03;
  tube('intake', 'intake_pipe', 0.024, 0.2, root, { at: [intakeX, h + 0.2, zc] }, M.steel, 16);
  tube('intake', 'intake_filter', 0.065, 0.09, root, { at: [intakeX, h + 0.33, zc] }, M.rubber, 24);
  const tankY = 0.08 + 0.17, tankZ = -0.36;
  const outletX = xHead + 0.03;
  a.add('outlet', 'delivery_pipe', 'TUBE', [um(0.022), 12, 3, ...um3([outletX, h - 0.12, zc]), ...um3([outletX, tankY + 0.05, zc]), ...um3([outletX, tankY + 0.05, tankZ + 0.12])], root, {}, M.steel);
  tube('tank', 'receiver_tank', 0.17, 0.75, root, { at: [xHead - 0.3, tankY, tankZ], rotate: lie }, { preset: 'PAINT', rgb: 0xc4241f, finish: [260, 250, 1000] });
  tube('tank', 'gauge', 0.045, 0.02, root, { at: [xHead - 0.3, tankY + 0.18, tankZ + 0.06], rotate: [-60, 0, 0] }, M.steel, 20);

  const local: Record<string, Vec3m> = {
    intake: [intakeX, h + 0.55, zc], outlet: [outletX, h - 0.16, zc + 0.05], head: [xHead + 0.05, h, zc], crank: [0, h, 0.05],
    pinion: [gear ? -(gear.module * (pinionTeeth + gearTeeth)) / 2 : 0, h, gearZ],
  };
  const anchors = Object.fromEntries(Object.entries(local).map(([k, p]) => [k, [p[0] + at[0], p[1] + at[1], p[2] + at[2]] as Vec3m]));

  const run = (segments: readonly RunSegment[], options: { keyStep?: number; trackBudget?: number } = {}): MachineRun => {
    const step = whole('keyStep', options.keyStep ?? 1, 1, 10);
    const budget = whole('trackBudget', options.trackBudget ?? 440, 1, SCENE_TRACK_LIMIT);
    let last = -1;
    const segs = segments.map((s, i) => {
      whole(`segments[${i}].fromTick`, s.fromTick, last < 0 ? 0 : last, 100_000);
      whole(`segments[${i}].toTick`, s.toTick, s.fromTick + 1, 100_000);
      bounded(`segments[${i}].rpm`, s.rpm, 0.5, 120);
      last = s.toTick;
      return { ...s, milli: Math.round(s.rpm * 1000) };
    });
    // Crank angle: milli-rpm x 6 degrees per rpm-second x elapsed seconds, clamped to each segment (what the keys encode).
    const theta = (tick: number): number => segs.reduce((sum, s) => sum + (s.milli / 1000) * 6 * Math.min(Math.max(tick - s.fromTick, 0), s.toTick - s.fromTick) * TICK_SECONDS, phase0);
    const omegaDeg = (tick: number): number => { const s = segs.find((q) => tick >= q.fromTick && tick < q.toTick); return s ? (s.milli / 1000) * 6 : 0; };
    const velocity = (tick: number): number => {
      const t = theta(tick) * DEG;
      const dxdt = -r * Math.sin(t) - (r * r * Math.sin(t) * Math.cos(t)) / Math.sqrt(L * L - r * r * Math.sin(t) ** 2);
      return dxdt * omegaDeg(tick) * DEG;
    };
    const keys = segs.reduce((n, s) => n + Math.ceil((s.toTick - s.fromTick) / step), 0);
    const tracks = 2 * keys + segs.length * (gear ? 2 : 1);
    if (tracks > budget) throw new RangeError(`the run needs ${tracks} tracks, over the budget of ${budget}; raise keyStep or shorten the run`);
    const events: Recipe3dEvent[] = [];
    let chordError = 0;
    // A scene allows one SPIN per object, so each constant-speed segment is one absolute ROTATE about Z instead: linear in
    // angle over the segment, which is exactly a constant spin, and any number of speed changes fit.
    const pinionStart = pinion ? meshPhaseDeg(gearTeeth, pinionTeeth, 180, phase0) : 0;
    const pinionDeg = (tick: number): number => pinionStart + (theta(tick) - phase0) * (-gearTeeth / pinionTeeth);
    for (const s of segs) {
      const duration = s.toTick - s.fromTick;
      if (pinion) drivenMilliRpm(s.milli, gearTeeth, pinionTeeth); // refuses a speed the ratio does not divide exactly
      events.push({ tick: s.fromTick, op: 'SPATIAL_TRACK', id: crank, track: 'ROTATE', duration, params: [0, 0, Math.round(theta(s.toTick) * 10)] });
      if (pinion) events.push({ tick: s.fromTick, op: 'SPATIAL_TRACK', id: pinion, track: 'ROTATE', duration, params: [0, 0, Math.round(pinionDeg(s.toTick) * 10)] });
      events.push(...sampledTrack({ id: pistonGroup, track: 'MOVE', fromTick: s.fromTick, toTick: s.toTick, step, sample: (sec) => [x(theta(sec / TICK_SECONDS)), h, zc] }));
      events.push(...sampledTrack({ id: rod, track: 'ROTATE', fromTick: s.fromTick, toTick: s.toTick, step, sample: (sec) => [0, 0, rodDeg(theta(sec / TICK_SECONDS))] }));
      // Worst chord error: the curve's mid-key point against the straight key line.
      for (let k = s.fromTick; k < s.toTick; k += step) {
        const e = Math.min(k + step, s.toTick);
        const mid = (k + e) / 2;
        chordError = Math.max(chordError, Math.abs(x(theta(mid)) - (x(theta(k)) + x(theta(e))) / 2));
      }
    }
    // Stroke windows: crossings of whole half-turns (dead centres), found on a 0.05-tick grid and rounded to ticks.
    const strokes: StrokeWindow[] = [];
    for (const s of segs) {
      let start = s.fromTick;
      let half = Math.floor(theta(start) / 180);
      const samples = (s.toTick - s.fromTick) * 20;
      for (let i = 1; i <= samples; i++) {
        const t = s.fromTick + i / 20;
        const now = Math.floor(theta(t) / 180);
        if (now === half && i < samples) continue;
        const from = Math.round(start), end = Math.round(t);
        if (end > from) {
          const dx = Math.abs(x(theta(end)) - x(theta(from)));
          strokes.push({ kind: ((half % 2) + 2) % 2 === 0 ? 'intake' : 'discharge', tick: from, duration: end - from, meanSpeed: dx / ((end - from) * TICK_SECONDS) });
        }
        start = t; half = now;
      }
    }
    // A speed change mid-stroke splits a window in two; join touching windows of one kind back together.
    const joined: StrokeWindow[] = [];
    for (const w of strokes) {
      const prev = joined[joined.length - 1];
      if (prev && prev.kind === w.kind && prev.tick + prev.duration === w.tick) {
        const end = w.tick + w.duration;
        prev.duration = end - prev.tick;
        prev.meanSpeed = Math.abs(x(theta(end)) - x(theta(prev.tick))) / (prev.duration * TICK_SECONDS);
      } else joined.push({ ...w });
    }
    return { events, strokes: joined, chordError, crankAngleDeg: theta, pistonVelocity: velocity };
  };

  return { ...a.done(), anchors, root, local, stroke: 2 * r, gearRatio, pistonAt: x, run };
}

/* ------------------------------------------------------------------ effects */

export interface FlowWindow { tick: number; duration: number; /** 0..1; scales emission rate and speed. */ strength: number }

export interface CoupledEmitOptions {
  particle: 'SMOKE' | 'DUST' | 'SPARKS' | 'EXHAUST' | 'AIRFLOW' | 'FLUID';
  /** Object the emitter rides (offset in its frame), or null for the world. */
  follow: string | null;
  offset: Vec3m;
  /** World-frame velocity in m/s at strength 1. */
  velocity: Vec3m;
  /** Particles per second at strength 1 (at most 2000). */
  ratePerSecond: number;
  /** Seconds each particle lives, 0.1..10. */
  lifetime: number;
  spreadDeg?: number;
  /** m/s^2, positive pulls down, negative lifts (warm smoke). */
  gravity?: number;
  /** Start and end diameter in metres. */
  size: readonly [number, number];
  /** Start and end opacity 0..1. */
  opacity: readonly [number, number];
  rgb: number;
  seed?: number;
  /** First emitter id; one id per window. A scene allows 12 emitters. */
  firstEmitter: number;
  /** Windows weaker than this emit nothing (default 0.05). */
  minStrength?: number;
}

/**
 * One SPATIAL_EMIT per window, its rate and velocity scaled by the window's strength, so the effect visibly follows a
 * driving quantity (piston speed, vehicle speed) the author computed. Illustrative only: these are not flow rates.
 */
export function coupledEmitters(windows: readonly FlowWindow[], o: CoupledEmitOptions): Recipe3dEvent[] {
  const life = Math.round(bounded('lifetime', o.lifetime, 0.1, 10) * 10);
  bounded('ratePerSecond', o.ratePerSecond, 0.1, 2000);
  const events: Recipe3dEvent[] = [];
  let id = whole('firstEmitter', o.firstEmitter, 1, 1000);
  for (const w of windows) {
    const k = bounded('strength', w.strength, 0, 1);
    if (k < (o.minStrength ?? 0.05) || w.duration < 1) continue;
    const perTick = (o.ratePerSecond * k) / 10;
    events.push({
      tick: w.tick, op: 'SPATIAL_EMIT', emitter: id, particle: o.particle, follow: o.follow, duration: w.duration, seed: (o.seed ?? 7) * 1000 + id,
      motion: [Math.max(1, Math.round(perTick * 1000)), life, Math.min(200, Math.ceil(perTick * life) + 2), Math.round(bounded('spreadDeg', o.spreadDeg ?? 8, 0, 90) * 10), um(o.gravity ?? 0)],
      offset: um3(o.offset), velocity: um3(o.velocity.map((v) => v * k) as unknown as Vec3m),
      appearance: [um(bounded('size', o.size[0], 0.001, 5)), um(bounded('size', o.size[1], 0, 5)), Math.round(o.opacity[0] * 1000), Math.round(o.opacity[1] * 1000), o.rgb],
    });
    id++;
  }
  if (id - o.firstEmitter > 12) throw new RangeError(`${id - o.firstEmitter} emitters, more than the 12 a scene allows; merge windows`);
  return events;
}

/**
 * A flat arrow (EXTRUDE) pointing along `directionDeg` in the XY plane: the stable, renderer-independent sign of a flow
 * direction. It stays when particles are thinned, switched off by reduced motion or not drawn by the vector renderer.
 */
export function flowArrow(id: string, o: { parent: string | null; at: Vec3m; directionDeg: number; length?: number; width?: number; material?: MaterialRecipe }): Recipe3dEvent[] {
  const l = bounded('length', o.length ?? 0.22, 0.02, 10), w = bounded('width', o.width ?? l * 0.45, 0.01, 10);
  const head = Math.min(l * 0.45, w * 1.1);
  const pts: [number, number][] = [[-l / 2, -w / 4], [l / 2 - head, -w / 4], [l / 2 - head, -w / 2], [l / 2, 0], [l / 2 - head, w / 2], [l / 2 - head, w / 4], [-l / 2, w / 4]];
  const material = o.material ?? { preset: 'EMISSIVE', rgb: 0x1f7ae0, finish: [600, 0, 1000] };
  return [
    { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'EXTRUDE', version: 1, params: [um(0.012), pts.length, ...pts.flatMap(([px, py]) => [um(px), um(py)])], parent: o.parent,
      transform: [...um3(o.at), 0, 0, Math.round(o.directionDeg * 10), 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: material.preset, rgb: material.rgb, finish: [...material.finish] },
  ];
}

/** Hide an object at the start and show it only during the windows (SHOW/HIDE instants). */
export function showDuring(id: string, given: readonly { tick: number; duration: number }[], sceneTicks: number): Recipe3dEvent[] {
  // Touching or overlapping windows merge first: a HIDE and a SHOW on one tick would be two instants for one object.
  const windows: { tick: number; duration: number }[] = [];
  for (const w of [...given].filter((q) => q.duration > 0).sort((p, q) => p.tick - q.tick)) {
    const prev = windows[windows.length - 1];
    if (prev && w.tick <= prev.tick + prev.duration) prev.duration = Math.max(prev.duration, w.tick + w.duration - prev.tick);
    else windows.push({ tick: w.tick, duration: w.duration });
  }
  // One SHOW or HIDE per object per tick: a window from tick 0 needs no initial HIDE.
  const events: Recipe3dEvent[] = windows.some((w) => w.tick === 0) ? [] : [{ tick: 0, op: 'SPATIAL_TRACK', id, track: 'HIDE', duration: 0, params: [] }];
  for (const w of windows) {
    events.push({ tick: w.tick, op: 'SPATIAL_TRACK', id, track: 'SHOW', duration: 0, params: [] });
    if (w.tick + w.duration < sceneTicks) events.push({ tick: w.tick + w.duration, op: 'SPATIAL_TRACK', id, track: 'HIDE', duration: 0, params: [] });
  }
  return events;
}
