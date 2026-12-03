/**
 * Reusable machine fragments for semantic mechanisms (B02-ADVANCED 03-05). Each fragment contributes bodies and
 * relations to one `mechanism()` graph, then draws bounded procedural geometry inside those bodies. Compose fragments
 * with `composeMechanism`; one master driver then moves every part.
 *
 * Families: `motorGearbox` (motor, pinion, gear, output shaft, see-through cover), `beltDrive` (two pulleys and a belt),
 * `beltConveyor` (driven head roller, idler tail roller, carrier with workpieces that enter and leave at declared points)
 * and `crankPress` (a crank-slider ram: crank, connecting rod, guided ram and stamp). All are ideal kinematic drawings:
 * no slip, belt stretch, backlash, load, torque or power are modelled.
 */

import { SPATIAL_GENERATORS, SPATIAL_GENERATOR_NAMES } from '@vession/protocol';
import { Assembly, type MaterialRecipe, type Recipe3dEvent, type Vec3m } from './recipes3d.js';
import { mechanism, type BodySpec, type Mechanism, type MechanismRun, type MechanismSpec, type RelationSpec } from './mechanism3d.js';
import { showDuring } from './behaviour3d.js';
import { AXIS_Z, DETAIL_MATERIALS as DM, boltCircle, boltRect, chamferedBox, flangedPulley, hexBolt, motorFrame, roundedBox, steelSection } from './detail3d.js';

/** How much technical detail a fragment draws. `basic` is the original B02 drawing (unchanged output); `high` adds C02 detail. */
export type MachineDetail = 'basic' | 'high';

const um = (m: number): number => Math.round(m * 1_000_000);
const um3 = (v: Vec3m): number[] => v.map(um);
const FACE: Vec3m = [90, 0, 0]; // a CYLINDER is built about Y; this turns its axis onto Z

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${String(v)}`);
  return v;
}
function whole(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isInteger(v)) throw new RangeError(`${name} must be a whole number, got ${String(v)}`);
  return bounded(name, v, lo, hi);
}

/**
 * A small technical palette. The GPU adapter renders the presets physically; the vector renderer keeps its plain line
 * tints (glass stays see-through there too), so meaning never depends on colour.
 */
export const TECH_MATERIALS = {
  paintedMetal: { preset: 'PAINT', rgb: 0x35566e, finish: [380, 350, 1000] },
  machineGreen: { preset: 'PAINT', rgb: 0x2f5d50, finish: [420, 200, 1000] },
  brushedMetal: { preset: 'METAL', rgb: 0xbfc6cc, finish: [340, 1000, 1000] },
  darkMetal: { preset: 'METAL', rgb: 0x5c646d, finish: [420, 1000, 1000] },
  brass: { preset: 'METAL', rgb: 0xc9a24a, finish: [320, 1000, 1000] },
  darkRubber: { preset: 'MATTE', rgb: 0x1d1f22, finish: [920, 0, 1000] },
  inspectionCover: { preset: 'GLASS', rgb: 0xd5ecff, finish: [60, 0, 300] },
  matteCasing: { preset: 'MATTE', rgb: 0x9aa3ab, finish: [780, 0, 1000] },
  safetyYellow: { preset: 'PAINT', rgb: 0xe8b400, finish: [420, 0, 1000] },
  markerRed: { preset: 'PAINT', rgb: 0xc4241f, finish: [300, 100, 1000] },
  workpiece: { preset: 'PAINT', rgb: 0xd9822b, finish: [520, 150, 1000] },
  lampGreen: { preset: 'EMISSIVE', rgb: 0x2fd65a, finish: [600, 0, 1000] },
  lampRed: { preset: 'EMISSIVE', rgb: 0xe0362c, finish: [600, 0, 1000] },
} as const satisfies Record<string, MaterialRecipe>;
const T = TECH_MATERIALS;

/** What one fragment adds to a mechanism, and how it draws itself once the bodies exist. */
export interface MechanismFragment {
  bodies: BodySpec[];
  relations: RelationSpec[];
  /** Draw geometry inside the bodies. `a` names objects `<mechanism>_g_<name>`. */
  draw(m: Mechanism, a: Assembly): void;
  /** Named points: a body plus an offset in its frame, for labels, camera framing and emitters. */
  anchors: Record<string, { body: string; offset: Vec3m }>;
  /** Estimated triangles (vector renderer budget: 12,000 per scene, the environment included). */
  triangles: number;
}

export interface ComposedMechanism extends Mechanism {
  /** Bodies, then every fragment's geometry. */
  events: Recipe3dEvent[];
  /** Geometry object ids by fragment part name. */
  parts: Record<string, string[]>;
  anchors: Record<string, { id: string; offset: Vec3m }>;
  triangles: number;
  /** Triangles the drawn geometry can expand to, counted from the events with the generators' own cost bounds. */
  drawnTriangles: number;
}

/** Join fragments into one validated mechanism with one driver, then draw them. */
export function composeMechanism(o: Omit<MechanismSpec, 'bodies' | 'relations'> & { fragments: readonly MechanismFragment[]; relations?: readonly RelationSpec[] }): ComposedMechanism {
  const m = mechanism({ ...o, bodies: o.fragments.flatMap((f) => f.bodies), relations: [...o.fragments.flatMap((f) => f.relations), ...(o.relations ?? [])] });
  const a = new Assembly(`${o.id}_g`);
  for (const f of o.fragments) f.draw(m, a);
  const anchors: ComposedMechanism['anchors'] = {};
  for (const f of o.fragments) for (const [k, v] of Object.entries(f.anchors)) {
    if (anchors[k]) throw new RangeError(`anchor "${k}" is declared by two fragments`);
    anchors[k] = { id: m.ids[v.body]!, offset: v.offset };
  }
  return { ...m, events: [...m.events, ...a.events], parts: a.parts, anchors, triangles: o.fragments.reduce((n, f) => n + f.triangles, 0), drawnTriangles: eventTriangles(a.events) };
}

/** Upper bound on the triangles a list of SPATIAL_OBJECT events expands to (the validator's own estimate). */
export function eventTriangles(events: readonly Recipe3dEvent[]): number {
  let n = 0;
  for (const e of events) {
    if (e.op !== 'SPATIAL_OBJECT' || typeof e['generator'] !== 'string') continue;
    const id = (SPATIAL_GENERATOR_NAMES as readonly string[]).indexOf(e['generator']) + 1;
    const spec = SPATIAL_GENERATORS[id];
    if (spec && e['generator'] !== 'GROUP' && e['generator'] !== 'INSTANCE' && Array.isArray(e['params']) && spec.check(e['params'] as number[]) === null) n += spec.cost(e['params'] as number[]).triangles;
  }
  return n;
}

const tube = (a: Assembly, part: string, name: string, r: number, len: number, parent: string, at: Vec3m, material: MaterialRecipe, sides = 24, rotate: Vec3m = FACE): string =>
  a.add(part, name, 'CYLINDER', [um(r), um(len), sides], parent, { at, rotate }, material);
const box = (a: Assembly, part: string, name: string, size: Vec3m, parent: string, at: Vec3m, material: MaterialRecipe): string =>
  a.add(part, name, 'BOX', um3(size), parent, { at }, material);
const cylTris = (s: number): number => 4 * s - 4;

/* ------------------------------------------------------------------ motor and gearbox */

export interface MotorGearboxOptions {
  /** Body id prefix (slug). */
  prefix: string;
  /** Motor shaft centre in the gear plane, mechanism root frame (y up; the root is the floor or plinth top). */
  at: Vec3m;
  pinionTeeth?: number;
  gearTeeth?: number;
  /** Gear module in metres. */
  module?: number;
  /** Driver phase of the motor, degrees. */
  phaseDeg?: number;
  /** Gear angle at tick 0 when carrying a run over from an earlier scene; it must mesh with the pinion. */
  gearPhaseDeg?: number;
  detail?: MachineDetail;
}

/**
 * Motor (the driver candidate, body `<prefix>_motor`, with a cooling fan on its shaft), pinion, gear (`<prefix>_gear`)
 * and output shaft (`<prefix>_out`, coaxial with the gear, sticking out of the cover along +z), inside a gearbox with a
 * see-through inspection cover (`<prefix>_cover`, a fixed body: move it with a MOVE track for an exploded view).
 */
export function motorGearbox(o: MotorGearboxOptions): MechanismFragment & { centreDistance: number; ratio: number; ids: { motor: string; gear: string; out: string; cover: string } } {
  const p = o.prefix;
  const z1 = whole('pinionTeeth', o.pinionTeeth ?? 15, 6, 80), z2 = whole('gearTeeth', o.gearTeeth ?? 45, 6, 80);
  const m = bounded('module', o.module ?? 0.008, 0.002, 0.03);
  const c = (m * (z1 + z2)) / 2;
  const [x, y, z] = o.at;
  if (y - m * (Math.max(z1, z2) + 2) / 2 < 0.12) throw new RangeError('motorGearbox: the gears would reach the floor; raise "at"');
  const rGear = (m * (z2 + 2)) / 2, rPin = (m * (z1 + 2)) / 2;
  const half = { w: c / 2 + Math.max(rGear, rPin) + 0.04, h: Math.max(rGear, rPin) + 0.04 };
  const ids = { motor: `${p}_motor`, gear: `${p}_gear`, out: `${p}_out`, cover: `${p}_cover` };
  const casing = `${p}_case`;
  return {
    centreDistance: c, ratio: -z1 / z2, ids,
    bodies: [
      { id: ids.motor, kind: 'revolute', at: [x, y, z], phaseDeg: o.phaseDeg ?? 0 },
      { id: ids.gear, kind: 'revolute', at: [x + c, y, z], ...(o.gearPhaseDeg !== undefined ? { phaseDeg: o.gearPhaseDeg } : {}) },
      { id: ids.out, kind: 'revolute', at: [x + c, y, z] },
      { id: casing, at: [x + c / 2, y, z] },
      { id: ids.cover, at: [x + c / 2, y, z + 0.05] },
    ],
    relations: [{ kind: 'gear', from: ids.motor, to: ids.gear, teeth: [z1, z2], module: m }, { kind: 'coaxial', from: ids.gear, to: ids.out }],
    anchors: {
      motor: { body: casing, offset: [-c / 2, 0, -0.3] }, pinion: { body: ids.motor, offset: [0, 0, 0.02] }, gear: { body: ids.gear, offset: [0, 0, 0.02] },
      fan: { body: casing, offset: [-c / 2, 0, -0.52] }, outShaft: { body: ids.out, offset: [0, 0, 0.12] }, cover: { body: ids.cover, offset: [0, 0, 0] },
    },
    triangles: 8 * 4 * (z1 + z2) + 9 * cylTris(24) + 14 * 12 + 6 * 12,
    draw(mech, a) {
      const id = (b: string): string => mech.ids[b]!;
      // Turning parts: each draws inside its own body, so the pose of every tooth comes from the graph.
      a.add(p, `${p}_pinion`, 'GEAR', [z1, um(m), um(0.03)], id(ids.motor), {}, T.brass);
      tube(a, p, `${p}_motor_shaft`, 0.012, 0.56, id(ids.motor), [0, 0, -0.27], T.brushedMetal, 16);
      a.add(p, `${p}_fan`, 'RADIAL', [2 /* BOX */, 5, um(0.05), 2 /* z */, um(0.07), um(0.022), um(0.008)], id(ids.motor), { at: [0, 0, -0.53] }, T.matteCasing);
      box(a, p, `${p}_pinion_mark`, [0.012, m * z1 * 0.3, 0.004], id(ids.motor), [0, m * z1 * 0.22, 0.017], T.markerRed);
      a.add(p, `${p}_gear_wheel`, 'GEAR', [z2, um(m), um(0.03)], id(ids.gear), {}, T.darkMetal);
      box(a, p, `${p}_gear_mark`, [0.014, m * z2 * 0.3, 0.004], id(ids.gear), [0, m * z2 * 0.25, 0.017], T.markerRed);
      tube(a, p, `${p}_gear_hub`, 0.03, 0.05, id(ids.gear), [0, 0, 0], T.brushedMetal, 24);
      tube(a, p, `${p}_out_shaft`, 0.015, 0.34, id(ids.out), [0, 0, 0.16], T.brushedMetal, 16);
      const k = id(casing);
      if (o.detail === 'high') { drawMotorGearboxHigh(a, p, { k, motor: id(ids.motor), cover: id(ids.cover), c, y, half }); return; }
      // Fixed casing: motor can with fins, gearbox back plate and frame, pedestals to the floor.
      tube(a, p, `${p}_motor_can`, 0.1, 0.3, k, [-c / 2, 0, -0.3], T.paintedMetal, 32);
      for (const [i, dz] of [-0.4, -0.2].entries()) tube(a, p, `${p}_motor_fin_${i + 1}`, 0.108, 0.014, k, [-c / 2, 0, dz], T.darkMetal, 32);
      tube(a, p, `${p}_motor_endcap`, 0.07, 0.02, k, [-c / 2, 0, -0.46], T.darkMetal, 24);
      box(a, p, `${p}_motor_foot`, [0.2, y - 0.1, 0.24], k, [-c / 2, -(y + 0.1) / 2, -0.3], T.machineGreen);
      box(a, p, `${p}_back_plate`, [2 * half.w, 2 * half.h, 0.02], k, [0, 0, -0.035], T.machineGreen);
      for (const s of [-1, 1]) {
        box(a, p, `${p}_rail_${s < 0 ? 'bottom' : 'top'}`, [2 * half.w, 0.02, 0.09], k, [0, s * half.h, 0.01], T.machineGreen);
        box(a, p, `${p}_rail_${s < 0 ? 'left' : 'right'}`, [0.02, 2 * half.h, 0.09], k, [s * half.w, 0, 0.01], T.machineGreen);
      }
      box(a, p, `${p}_pedestal`, [2 * half.w * 0.7, y - half.h, 0.16], k, [0, -(y + half.h) / 2, 0], T.machineGreen);
      tube(a, p, `${p}_bearing`, 0.03, 0.03, k, [c / 2, 0, -0.06], T.darkMetal, 20);
      box(a, `${p}_cover`, `${p}_cover_glass`, [2 * half.w - 0.02, 2 * half.h - 0.02, 0.008], id(ids.cover), [0, 0, 0], T.inspectionCover);
    },
  };
}

/**
 * C02 detail for the motor and gearbox casing: a ribbed TEFC motor frame with end bells, terminal box, see-through fan
 * cowl and bolted foot; a jaw coupling on the motor shaft; a rounded gearbox housing whose inspection cover is held by
 * bolts (they move with the cover in an exploded view); bearings and a bolted output bearing cap; a bolted pedestal.
 */
function drawMotorGearboxHigh(a: Assembly, p: string, g: { k: string; motor: string; cover: string; c: number; y: number; half: { w: number; h: number } }): void {
  const { k, c, y, half } = g;
  const mx = -c / 2;
  // Turning: a jaw coupling between the motor and the gearbox (two hubs and the rubber spider between them).
  tube(a, p, `${p}_coupling_a`, 0.03, 0.022, g.motor, [0, 0, -0.108], DM.brushedSteel, 24);
  tube(a, p, `${p}_coupling_spider`, 0.026, 0.008, g.motor, [0, 0, -0.093], DM.beltRubber, 16);
  tube(a, p, `${p}_coupling_b`, 0.03, 0.022, g.motor, [0, 0, -0.078], DM.brushedSteel, 24);
  // Fixed: motor frame, its pedestal to the floor.
  motorFrame(a, p, `${p}_motor`, k, [mx, 0, -0.3], { radius: 0.1, length: 0.3, footDrop: 0.109, fanAt: -0.52 });
  roundedBox(a, p, `${p}_motor_pedestal`, [0.2, y - 0.118, 0.24], k, [mx, -(y + 0.118) / 2, -0.3], DM.frameGrey, { radius: 0.02, axis: 'x' });
  // Gearbox housing: rounded back plate and a frame round the gears.
  roundedBox(a, p, `${p}_back_plate`, [2 * half.w, 2 * half.h, 0.02], k, [0, 0, -0.035], DM.housingPaint, { radius: 0.05, segments: 4 });
  for (const s of [-1, 1]) {
    box(a, p, `${p}_rail_${s < 0 ? 'bottom' : 'top'}`, [2 * half.w - 0.04, 0.02, 0.09], k, [0, s * half.h, 0.01], DM.housingPaint);
    box(a, p, `${p}_rail_${s < 0 ? 'left' : 'right'}`, [0.02, 2 * half.h - 0.04, 0.09], k, [s * half.w, 0, 0.01], DM.housingPaint);
    for (const t of [-1, 1]) chamferedBox(a, p, `${p}_corner_${s < 0 ? 'l' : 'r'}${t < 0 ? 'b' : 't'}`, [0.05, 0.05, 0.09], k, [s * (half.w - 0.015), t * (half.h - 0.015), 0.01], DM.housingPaint, { chamfer: 0.014 });
  }
  tube(a, p, `${p}_bearing`, 0.034, 0.03, k, [c / 2, 0, -0.06], DM.castIron, 24);
  tube(a, p, `${p}_bearing_in`, 0.034, 0.03, k, [-c / 2, 0, -0.06], DM.castIron, 24);
  // Cover bolts and the output bearing cap belong to the cover body: they hold it and leave with it in an exploded view.
  for (const [i, [bx, by]] of ([[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]] as const).entries()) {
    hexBolt(a, `${p}_cover`, `${p}_cover_bolt_${i + 1}`, g.cover, [bx * (half.w - 0.015), by * (half.h - 0.015), 0.008], { size: 0.009, axis: 'z' });
  }
  a.add(`${p}_cover`, `${p}_out_cap`, 'CYLINDER', [um(0.042), um(0.024), 28], g.cover, { at: [c / 2, 0, 0.016], rotate: AXIS_Z }, DM.castIron);
  boltCircle(a, `${p}_cover`, `${p}_out_cap_bolts`, g.cover, [c / 2, 0, 0.03], { count: 4, radius: 0.031, size: 0.0055, axis: 'z', startDeg: 45 });
  // Pedestal to the floor, on a bolted base plate.
  roundedBox(a, p, `${p}_pedestal`, [2 * half.w * 0.7, y - half.h - 0.016, 0.16], k, [0, -(y + half.h + 0.016) / 2, 0], DM.housingPaint, { radius: 0.02, axis: 'x' });
  roundedBox(a, p, `${p}_base_plate`, [2 * half.w * 0.85, 0.016, 0.26], k, [0, -y + 0.008, 0], DM.castIron, { radius: 0.006, axis: 'x' });
  boltRect(a, p, `${p}_base_bolts`, k, [0, -y + 0.022, 0], half.w * 0.72, 0.1, { size: 0.011 });
}

/* ------------------------------------------------------------------ belt drive */

export interface BeltDriveOptions {
  /** Unique name (slug) for the geometry. */
  name: string;
  from: string;
  to: string;
  /** Pulley pitch diameters, metres. The ratio is d1 / d2. */
  diameters: readonly [number, number];
  /** Belt plane along z in the mechanism root frame (both bodies turn about z). */
  z: number;
  crossed?: false;
  detail?: MachineDetail;
  /** With `high` detail: a see-through guard round the belt and pulleys. */
  guard?: boolean;
}

/**
 * Pulleys on two revolute bodies and an open belt round them, drawn static (it does not slip or stretch; the pulleys'
 * spokes show the turning). The relation is the belt ratio; both bodies must turn about z and share a parent.
 */
export function beltDrive(o: BeltDriveOptions): MechanismFragment {
  const [d1, d2] = [bounded('d1', o.diameters[0], 0.02, 2), bounded('d2', o.diameters[1], 0.02, 2)];
  return {
    bodies: [], relations: [{ kind: 'belt', from: o.from, to: o.to, diameters: [d1, d2] }], anchors: {},
    triangles: 2 * (cylTris(32) + 2 * 12) + 2 * 6 * 70,
    draw(m, a) {
      const c1 = m.restPosition(o.from), c2 = m.restPosition(o.to);
      if (o.detail === 'high') { drawBeltDriveHigh(m, a, o, d1, d2, c1, c2); return; }
      for (const [i, [body, d, c]] of ([[o.from, d1, c1], [o.to, d2, c2]] as const).entries()) {
        const dz = o.z - c[2];
        // A shaft stub from the body's own plane out to the belt plane.
        if (Math.abs(dz) > 0.02) tube(a, o.name, `${o.name}_stub_${i + 1}`, 0.013, Math.abs(dz), m.ids[body]!, [0, 0, dz / 2], T.brushedMetal, 16);
        tube(a, o.name, `${o.name}_pulley_${i + 1}`, d / 2, 0.035, m.ids[body]!, [0, 0, dz], T.brushedMetal, 32);
        box(a, o.name, `${o.name}_spoke_${i + 1}a`, [d * 0.9, d * 0.12, 0.045], m.ids[body]!, [0, 0, dz], T.darkMetal);
        box(a, o.name, `${o.name}_spoke_${i + 1}b`, [d * 0.12, d * 0.9, 0.045], m.ids[body]!, [0, 0, dz], T.darkMetal);
      }
      const t = 0.007; // belt half-thickness: it lies on the pulley rims
      const loop = openBeltLoop([c1[0], c1[1]], d1 / 2 + t, [c2[0], c2[1]], d2 / 2 + t, 60).map(([x, y]) => [x, y, o.z] as Vec3m);
      a.add(o.name, `${o.name}_belt`, 'TUBE', [um(t), 6, loop.length, ...loop.flatMap(um3)], m.ids['root']!, {}, T.darkRubber);
    },
  };
}

/** C02 belt drive: flanged pulleys with hubs and lightening holes, a lighter four-sided belt and an optional clear guard. */
function drawBeltDriveHigh(m: Mechanism, a: Assembly, o: BeltDriveOptions, d1: number, d2: number, c1: Vec3m, c2: Vec3m): void {
  for (const [i, [body, d, c]] of ([[o.from, d1, c1], [o.to, d2, c2]] as const).entries()) {
    const dz = o.z - c[2];
    if (Math.abs(dz) > 0.02) tube(a, o.name, `${o.name}_stub_${i + 1}`, 0.013, Math.abs(dz) + 0.02, m.ids[body]!, [0, 0, dz / 2], DM.brushedSteel, 16);
    flangedPulley(a, o.name, `${o.name}_pulley_${i + 1}`, m.ids[body]!, d, dz);
  }
  const t = 0.007;
  const loop = openBeltLoop([c1[0], c1[1]], d1 / 2 + t, [c2[0], c2[1]], d2 / 2 + t, 40).map(([x, y]) => [x, y, o.z] as Vec3m);
  a.add(o.name, `${o.name}_belt`, 'TUBE', [um(t), 4, loop.length, ...loop.flatMap(um3)], m.ids['root']!, {}, DM.beltRubber);
  if (o.guard) {
    const r = Math.max(d1, d2) / 2 + 0.05;
    const x0 = Math.min(c1[0] - d1 / 2, c2[0] - d2 / 2) - 0.05, x1 = Math.max(c1[0] + d1 / 2, c2[0] + d2 / 2) + 0.05;
    const y0 = Math.min(c1[1] - d1 / 2, c2[1] - d2 / 2) - 0.05, y1 = Math.max(c1[1] + d1 / 2, c2[1] + d2 / 2) + 0.05;
    // A slim clear guard: the belt and pulleys stay visible through it on both renderers.
    roundedBox(a, `${o.name}_guard`, `${o.name}_guard`, [x1 - x0, y1 - y0, 0.07], m.ids['root']!, [(x0 + x1) / 2, (y0 + y1) / 2, o.z], DM.guardClear, { radius: r * 0.9, segments: 4 });
  }
}

/** Points round an open belt on two circles in a plane: the far arc of each pulley and the two straight spans, closed. */
export function openBeltLoop(c1: readonly [number, number], r1: number, c2: readonly [number, number], r2: number, points = 60): [number, number][] {
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1], d = Math.hypot(dx, dy);
  if (d <= Math.abs(r1 - r2) || d <= (r1 + r2) / 2) throw new RangeError('openBeltLoop: the pulleys are too close for an open belt');
  const phi = Math.atan2(dy, dx), alpha = Math.acos((r1 - r2) / d);
  const n1 = Math.max(4, Math.round((points * (2 * Math.PI - 2 * alpha)) / (2 * Math.PI))), n2 = Math.max(4, points - n1);
  const out: [number, number][] = [];
  for (let i = 0; i <= n1; i++) { const t = phi + alpha + ((2 * Math.PI - 2 * alpha) * i) / n1; out.push([c1[0] + r1 * Math.cos(t), c1[1] + r1 * Math.sin(t)]); }
  for (let i = 0; i <= n2; i++) { const t = phi - alpha + (2 * alpha * i) / n2; out.push([c2[0] + r2 * Math.cos(t), c2[1] + r2 * Math.sin(t)]); }
  out.push(out[0]!);
  return out;
}

/* ------------------------------------------------------------------ belt conveyor */

export interface BeltConveyorOptions {
  prefix: string;
  /** Head (driven) roller centre, mechanism root frame. The belt runs along +x from the head to the tail. */
  head: Vec3m;
  /** Head-to-tail roller centre distance, metres. */
  length: number;
  /** Belt width along z. */
  width?: number;
  rollerRadius?: number;
  /** Workpieces: spacing along the belt and box size. */
  items?: { spacing: number; size: Vec3m };
  /** Where a workpiece appears and leaves, metres from the head roller along the belt. */
  entry?: number;
  exit?: number;
  /** Carrier travel already done before this scene (for continuity across scenes), metres. */
  startTravel?: number;
  /** Phases of the head and tail rollers at tick 0 (belt-coupled bodies carry their own phase between scenes). */
  rollerPhaseDeg?: number;
  tailPhaseDeg?: number;
  detail?: MachineDetail;
}

export interface BeltConveyorFragment extends MechanismFragment {
  ids: { roller: string; tail: string; carrier: string };
  /** Number of workpiece objects. */
  itemCount: number;
  /** SHOW/HIDE windows for every workpiece from a run: each is visible only between entry and exit. */
  itemEvents(m: Mechanism, run: MechanismRun, sceneTicks: number): Recipe3dEvent[];
  /** Position of workpiece `i` along the belt (metres from the head roller) at a tick. */
  itemX(run: MechanismRun, i: number, tick: number): number;
  /** Belt travel towards the tail since tick 0, metres. */
  forward(run: MechanismRun, tick: number): number;
  /** Workpiece spacing on the belt, metres. */
  spacing: number;
}

/**
 * A belt conveyor: driven head roller (`<prefix>_roller`), idler tail roller (`<prefix>_tail`, coupled 1:1 by the belt)
 * and a carrier (`<prefix>_carrier`, a slider) that carries the workpieces along the top run. Belt speed is the roller's
 * surface speed, v = omega x r (no slip; belt thickness neglected). The head roller must turn clockwise seen from +z (a
 * negative angle) to move the top run towards the tail; `itemEvents` refuses a run that moves it backwards.
 */
export function beltConveyor(o: BeltConveyorOptions): BeltConveyorFragment {
  const p = o.prefix;
  const L = bounded('length', o.length, 0.5, 8), W = bounded('width', o.width ?? 0.42, 0.1, 2), R = bounded('rollerRadius', o.rollerRadius ?? 0.06, 0.02, 0.3);
  const spacing = bounded('items.spacing', o.items?.spacing ?? 0.4, 0.05, 4);
  const size = o.items?.size ?? [0.14, 0.1, 0.16];
  const entry = bounded('entry', o.entry ?? 0.15, 0, L), exit = bounded('exit', o.exit ?? L - 0.05, entry + 0.05, L + R);
  const start = bounded('startTravel', o.startTravel ?? 0, 0, 1000) % spacing;
  const [hx, hy, hz] = o.head;
  const top = hy + R;
  // Item i sits at entry - i x spacing on the carrier; the visible band holds about (exit - entry) / spacing of them.
  const ahead = Math.ceil((exit - entry) / spacing) + 1, behind = 48 - ahead;
  const itemCount = ahead + behind;
  const offsetOf = (i: number): number => entry + (ahead - 1 - i) * spacing;
  const ids = { roller: `${p}_roller`, tail: `${p}_tail`, carrier: `${p}_carrier` };
  const legsH = hy - R - 0.02;
  if (legsH < 0.05) throw new RangeError('beltConveyor: the head is too low for legs; raise it');
  // The carrier's direction is -x, so its travel is negative while the belt carries work towards the tail.
  const forward = (run: MechanismRun, tick: number): number => -run.valueAt(ids.carrier, tick);
  const itemX = (run: MechanismRun, i: number, tick: number): number => start + offsetOf(i) + forward(run, tick);
  return {
    ids, itemCount,
    bodies: [
      { id: ids.roller, kind: 'revolute', at: [hx, hy, hz], phaseDeg: o.rollerPhaseDeg ?? 0 },
      { id: ids.tail, kind: 'revolute', at: [hx + L, hy, hz], phaseDeg: o.tailPhaseDeg ?? 0 },
      { id: ids.carrier, kind: 'slider', direction: [-1, 0, 0], at: [hx + start, top + 0.006, hz] },
      { id: `${p}_frame`, at: [hx, hy, hz] },
    ],
    relations: [
      { kind: 'belt', from: ids.roller, to: ids.tail, diameters: [2 * R, 2 * R] },
      // The carrier moves along -x for a positive roller angle, so a clockwise roller sends it towards the tail.
      { kind: 'rack', from: ids.roller, to: ids.carrier, radius: R },
    ],
    anchors: {
      headRoller: { body: ids.roller, offset: [0, 0, 0] }, tailRoller: { body: ids.tail, offset: [0, 0, 0] },
      beltTop: { body: `${p}_frame`, offset: [L / 2, R + 0.01, 0] }, entry: { body: `${p}_frame`, offset: [entry, R + 0.15, 0] }, exit: { body: `${p}_frame`, offset: [exit, R, 0] },
    },
    triangles: 2 * cylTris(32) + 2 * 12 + 14 * 12 + itemCount * 12,
    draw(m, a) {
      const f = m.ids[`${p}_frame`]!;
      if (o.detail === 'high') { drawConveyorHigh(m, a, { p, f, ids, L, W, R, hy, legsH, entry, size, itemCount, offsetOf }); return; }
      for (const [body, name] of [[ids.roller, 'head'], [ids.tail, 'tail']] as const) {
        tube(a, p, `${p}_${name}_roller`, R, W + 0.02, m.ids[body]!, [0, 0, 0], T.brushedMetal, 32);
        box(a, p, `${p}_${name}_mark`, [R * 1.4, 0.012, 0.006], m.ids[body]!, [R * 0.3, 0, W / 2 + 0.014], T.markerRed);
      }
      box(a, p, `${p}_belt_top`, [L, 0.012, W], f, [L / 2, R, 0], T.darkRubber);
      box(a, p, `${p}_belt_return`, [L, 0.012, W], f, [L / 2, -R, 0], T.darkRubber);
      for (const s of [-1, 1]) {
        box(a, p, `${p}_side_${s < 0 ? 'back' : 'front'}`, [L + 2 * R + 0.06, 0.07, 0.02], f, [L / 2, R - 0.02, s * (W / 2 + 0.03)], T.paintedMetal);
        for (const [i, lx] of [0.05, L - 0.05].entries()) box(a, p, `${p}_leg_${s < 0 ? 'b' : 'f'}${i + 1}`, [0.05, legsH, 0.05], f, [lx, -R - 0.02 - legsH / 2, s * (W / 2 + 0.03)], T.paintedMetal);
      }
      // Feeder chute over the entry and a bin past the exit: workpieces appear and leave inside them.
      const chuteH = 0.16;
      box(a, p, `${p}_chute_back`, [0.025, chuteH, W * 0.8], f, [entry - size[0] / 2 - 0.03, R + 0.02 + chuteH / 2 + size[1] * 0.4, 0], T.safetyYellow);
      box(a, p, `${p}_chute_front`, [0.025, chuteH, W * 0.8], f, [entry + size[0] / 2 + 0.03, R + 0.02 + chuteH / 2 + size[1] * 0.4, 0], T.safetyYellow);
      const binX = L + R + 0.2, binH = Math.max(0.15, hy - 0.05);
      box(a, p, `${p}_bin_floor`, [0.34, 0.02, W], f, [binX, -hy + 0.01, 0], T.machineGreen);
      for (const s of [-1, 1]) box(a, p, `${p}_bin_wall_${s < 0 ? 'near' : 'far'}`, [0.02, binH, W], f, [binX + s * 0.17, -hy + binH / 2, 0], T.machineGreen);
      for (const s of [-1, 1]) box(a, p, `${p}_bin_side_${s < 0 ? 'back' : 'front'}`, [0.34, binH, 0.02], f, [binX, -hy + binH / 2, s * W / 2], T.machineGreen);
      const c = m.ids[ids.carrier]!;
      for (let i = 0; i < itemCount; i++) box(a, `${p}_items`, `${p}_item_${i + 1}`, size, c, [offsetOf(i), size[1] / 2, 0], T.workpiece);
    },
    itemX, forward, spacing,
    itemEvents(m, run, sceneTicks) {
      whole('sceneTicks', sceneTicks, 1, 100_000);
      if (forward(run, sceneTicks) < -1e-9) throw new RangeError('beltConveyor: the belt runs backwards (the head roller turns anticlockwise); reverse the drive or the driver speed');
      const total = forward(run, sceneTicks);
      if (start + offsetOf(itemCount - 1) + total > entry) throw new RangeError(`beltConveyor: the belt travels ${total.toFixed(2)} m, more than the ${itemCount} workpieces cover; split the run into scenes`);
      const events: Recipe3dEvent[] = [];
      for (let i = 0; i < itemCount; i++) {
        const windows: { tick: number; duration: number }[] = [];
        let open = -1;
        for (let t = 0; t <= sceneTicks; t++) {
          const x = itemX(run, i, t), inside = x >= entry - 1e-9 && x <= exit;
          if (inside && open < 0) open = t;
          if ((!inside || t === sceneTicks) && open >= 0) { const end = inside ? sceneTicks : t; if (end > open) windows.push({ tick: open, duration: end - open }); open = -1; }
        }
        const id = `${m.ids['root']!.replace(/_root$/, '')}_g_${p}_item_${i + 1}`;
        events.push(...(windows.length > 0 ? showDuring(id, windows, sceneTicks) : [{ tick: 0, op: 'SPATIAL_TRACK', id, track: 'HIDE', duration: 0, params: [] }]));
      }
      return events;
    },
  };
}

/**
 * C02 conveyor: channel-section side frames (opening inwards), rollers on through shafts in four-bolt flange bearings,
 * box-section legs on bolted foot plates with cross braces, the same chute, bin and workpieces as the basic drawing.
 */
function drawConveyorHigh(m: Mechanism, a: Assembly, g: { p: string; f: string; ids: { roller: string; tail: string; carrier: string }; L: number; W: number; R: number; hy: number; legsH: number; entry: number; size: Vec3m; itemCount: number; offsetOf: (i: number) => number }): void {
  const { p, f, ids, L, W, R, hy, legsH, entry, size } = g;
  const side = W / 2 + 0.03, flangeZ = side + 0.016, bossZ = side + 0.032;
  for (const [body, name, x] of [[ids.roller, 'head', 0], [ids.tail, 'tail', L]] as const) {
    tube(a, p, `${p}_${name}_roller`, R, W + 0.02, m.ids[body]!, [0, 0, 0], DM.brushedSteel, 32);
    tube(a, p, `${p}_${name}_shaft`, 0.012, 2 * (bossZ + 0.012), m.ids[body]!, [0, 0, 0], DM.bearingSteel, 16);
    box(a, p, `${p}_${name}_mark`, [R * 1.4, 0.012, 0.006], m.ids[body]!, [R * 0.3, 0, W / 2 + 0.014], T.markerRed);
    for (const s of [-1, 1]) {
      const tag = `${name}_${s < 0 ? 'b' : 'f'}`;
      chamferedBox(a, p, `${p}_${tag}_flange`, [0.072, 0.072, 0.012], f, [x, 0, s * flangeZ], DM.castIron, { chamfer: 0.012 });
      a.add(p, `${p}_${tag}_boss`, 'CYLINDER', [um(0.024), um(0.02), 24], f, { at: [x, 0, s * bossZ], rotate: AXIS_Z }, DM.castIron);
      boltCircle(a, p, `${p}_${tag}_bolts`, f, [x, 0, s * (flangeZ + 0.007)], { count: 4, radius: 0.036, size: 0.006, axis: 'z', startDeg: 45 });
    }
  }
  box(a, p, `${p}_belt_top`, [L, 0.012, W], f, [L / 2, R, 0], DM.beltRubber);
  box(a, p, `${p}_belt_return`, [L, 0.012, W], f, [L / 2, -R, 0], DM.beltRubber);
  const footY = -hy + 0.006;
  for (const s of [-1, 1]) {
    steelSection(a, p, `${p}_side_${s < 0 ? 'back' : 'front'}`, 'C', L + 2 * R + 0.06, 0.02, 0.09, f, [L / 2, R - 0.025, s * side], DM.frameGrey, { axis: 'x', thickness: 0.005, open: s < 0 ? -1 : 1 });
    for (const [i, lx] of [0.05, L - 0.05].entries()) {
      const tag = `${s < 0 ? 'b' : 'f'}${i + 1}`;
      steelSection(a, p, `${p}_leg_${tag}`, 'box', legsH, 0.05, 0.05, f, [lx, -R - 0.02 - legsH / 2, s * side], DM.frameGrey, { axis: 'y', thickness: 0.006 });
      chamferedBox(a, p, `${p}_foot_${tag}`, [0.09, 0.012, 0.09], f, [lx, footY, s * side], DM.castIron, { chamfer: 0.014, axis: 'y' });
    }
    // Longitudinal stretcher low between the legs of one side.
    steelSection(a, p, `${p}_stretcher_${s < 0 ? 'b' : 'f'}`, 'box', L - 0.15, 0.03, 0.03, f, [L / 2, -hy + 0.16, s * side], DM.frameGrey, { axis: 'x', thickness: 0.004 });
  }
  for (const [i, lx] of [0.05, L - 0.05].entries()) steelSection(a, p, `${p}_brace_${i + 1}`, 'box', 2 * side - 0.05, 0.03, 0.03, f, [lx, -hy + 0.16, 0], DM.frameGrey, { axis: 'z', thickness: 0.004 });
  // Feeder chute over the entry and a bin past the exit, as in the basic drawing.
  const chuteH = 0.16;
  box(a, p, `${p}_chute_back`, [0.025, chuteH, W * 0.8], f, [entry - size[0] / 2 - 0.03, R + 0.02 + chuteH / 2 + size[1] * 0.4, 0], DM.safetyYellow);
  box(a, p, `${p}_chute_front`, [0.025, chuteH, W * 0.8], f, [entry + size[0] / 2 + 0.03, R + 0.02 + chuteH / 2 + size[1] * 0.4, 0], DM.safetyYellow);
  const binX = L + R + 0.2, binH = Math.max(0.15, hy - 0.05);
  box(a, p, `${p}_bin_floor`, [0.34, 0.02, W], f, [binX, -hy + 0.01, 0], DM.housingPaint);
  for (const s of [-1, 1]) box(a, p, `${p}_bin_wall_${s < 0 ? 'near' : 'far'}`, [0.02, binH, W], f, [binX + s * 0.17, -hy + binH / 2, 0], DM.housingPaint);
  for (const s of [-1, 1]) box(a, p, `${p}_bin_side_${s < 0 ? 'back' : 'front'}`, [0.34, binH, 0.02], f, [binX, -hy + binH / 2, s * W / 2], DM.housingPaint);
  const c = m.ids[ids.carrier]!;
  for (let i = 0; i < g.itemCount; i++) box(a, `${p}_items`, `${p}_item_${i + 1}`, size, c, [g.offsetOf(i), size[1] / 2, 0], T.workpiece);
}

/* ------------------------------------------------------------------ crank press */

export interface CrankPressOptions {
  prefix: string;
  /** Crank centre, mechanism root frame. The ram moves straight down below it. */
  at: Vec3m;
  radius?: number;
  rodLength?: number;
  /** Crank angle at tick 0 (degrees, about z). 0 puts the crank pin straight down at the ram's lowest point. */
  phaseDeg?: number;
  /** Height of the gantry feet below the crank centre (to the floor), metres. */
  gantryDrop: number;
  /** Clear width between the gantry posts along z. */
  span?: number;
  detail?: MachineDetail;
}

/**
 * A crank press: crank (`<prefix>_crank`, revolute about z, driven by a relation the caller adds), ram
 * (`<prefix>_ram`, a slider moving along -y) and connecting rod (`<prefix>_link`), all through the exact in-line
 * crank-slider relation, plus a gantry and guides. The stamp's lowest point is `stampLow` below the crank centre.
 */
export function crankPress(o: CrankPressOptions): MechanismFragment & { ids: { crank: string; ram: string; link: string }; stampLow: number; stroke: number } {
  const p = o.prefix;
  const r = bounded('radius', o.radius ?? 0.04, 0.01, 0.3), L = bounded('rodLength', o.rodLength ?? 0.16, r * 1.5, 2);
  const span = bounded('span', o.span ?? 0.5, 0.2, 3);
  const drop = bounded('gantryDrop', o.gantryDrop, L + r + 0.3, 5);
  const ids = { crank: `${p}_crank`, ram: `${p}_ram`, link: `${p}_link` };
  const stamp = { stem: 0.15, plate: 0.025 };
  const stampLow = L + r + stamp.stem + stamp.plate;
  const [x, y, z] = o.at;
  return {
    ids, stampLow, stroke: 2 * r,
    bodies: [
      { id: ids.crank, kind: 'revolute', at: [x, y, z], phaseDeg: (o.phaseDeg ?? 0) - 90 },
      { id: ids.ram, kind: 'slider', direction: [0, -1, 0] },
      { id: ids.link, kind: 'rod', parent: ids.ram },
      { id: `${p}_gantry`, at: [x, y, z] },
    ],
    relations: [{ kind: 'crankSlider', crank: ids.crank, slider: ids.ram, rod: ids.link, radius: r, rodLength: L }],
    anchors: { crank: { body: ids.crank, offset: [0, 0, 0.03] }, ram: { body: ids.ram, offset: [0, -stamp.stem, 0] }, rod: { body: ids.link, offset: [L / 2, 0, 0.03] } },
    triangles: 4 * cylTris(24) + 12 * 12,
    draw(m, a) {
      const c = m.ids[ids.crank]!, ram = m.ids[ids.ram]!, link = m.ids[ids.link]!, g = m.ids[`${p}_gantry`]!;
      if (o.detail === 'high') { drawPressHigh(a, p, { c, ram, link, g, r, L, span, drop, stamp }); return; }
      tube(a, p, `${p}_crank_disc`, r + 0.03, 0.02, c, [0, 0, -0.02], T.brushedMetal, 32);
      tube(a, p, `${p}_crank_pin`, 0.011, 0.06, c, [r, 0, 0.015], T.brass, 16);
      box(a, p, `${p}_crank_mark`, [r + 0.02, 0.012, 0.004], c, [(r + 0.02) / 2, 0, -0.008], T.markerRed);
      box(a, p, `${p}_rod`, [L, 0.024, 0.014], link, [L / 2, 0, 0.03], T.brushedMetal);
      tube(a, p, `${p}_wrist_pin`, 0.011, 0.06, ram, [0, 0, 0.015], T.brass, 16);
      box(a, p, `${p}_ram_stem`, [0.045, stamp.stem, 0.045], ram, [0, -stamp.stem / 2, 0], T.brushedMetal);
      box(a, p, `${p}_stamp`, [0.12, stamp.plate, 0.12], ram, [0, -stamp.stem - stamp.plate / 2, 0], T.markerRed);
      // Gantry: posts either side of the belt, a crossbeam carrying the crank bearing, and two guide bars for the ram.
      for (const s of [-1, 1]) box(a, p, `${p}_post_${s < 0 ? 'back' : 'front'}`, [0.06, drop + 0.1, 0.06], g, [0, -drop / 2 + 0.05, s * span / 2], T.safetyYellow);
      box(a, p, `${p}_beam`, [0.1, 0.08, span + 0.06], g, [0, 0.1, 0], T.safetyYellow);
      box(a, p, `${p}_bearing_block`, [0.08, 0.12, 0.06], g, [0, 0.05, -0.06], T.paintedMetal);
      const guideTop = -(L - r) + 0.02, guideLen = 0.14;
      for (const s of [-1, 1]) box(a, p, `${p}_guide_${s < 0 ? 'left' : 'right'}`, [0.015, guideLen, 0.04], g, [s * 0.035, guideTop - guideLen / 2 - 0.06, 0], T.darkMetal);
    },
  };
}

/**
 * C02 press: I-section posts on bolted base plates and an I-section crossbeam, a bolted bearing block, a crank disc
 * with hub, a connecting rod with big and small end eyes, a rounded ram, a punch holder and the red punch face.
 * Every moving part keeps the body and extent of the basic drawing, so the stamp's lowest point is unchanged.
 */
function drawPressHigh(a: Assembly, p: string, q: { c: string; ram: string; link: string; g: string; r: number; L: number; span: number; drop: number; stamp: { stem: number; plate: number } }): void {
  const { c, ram, link, g, r, L, span, drop, stamp } = q;
  tube(a, p, `${p}_crank_disc`, r + 0.03, 0.02, c, [0, 0, -0.02], DM.brushedSteel, 32);
  tube(a, p, `${p}_crank_hub`, 0.022, 0.05, c, [0, 0, -0.045], DM.blackOxide, 20);
  tube(a, p, `${p}_crank_pin`, 0.011, 0.06, c, [r, 0, 0.015], T.brass, 16);
  box(a, p, `${p}_crank_mark`, [r + 0.02, 0.012, 0.004], c, [(r + 0.02) / 2, 0, -0.008], T.markerRed);
  roundedBox(a, p, `${p}_rod`, [L, 0.024, 0.014], link, [L / 2, 0, 0.03], DM.brushedSteel, { radius: 0.008 });
  tube(a, p, `${p}_rod_big_end`, 0.02, 0.016, link, [L, 0, 0.03], DM.brushedSteel, 20);
  tube(a, p, `${p}_rod_small_end`, 0.017, 0.016, link, [0, 0, 0.03], DM.brushedSteel, 20);
  tube(a, p, `${p}_wrist_pin`, 0.011, 0.06, ram, [0, 0, 0.015], T.brass, 16);
  roundedBox(a, p, `${p}_ram_stem`, [0.045, stamp.stem, 0.045], ram, [0, -stamp.stem / 2, 0], DM.brushedSteel, { radius: 0.008, axis: 'y' });
  roundedBox(a, p, `${p}_punch_holder`, [0.12, 0.012, 0.12], ram, [0, -stamp.stem - 0.006, 0], DM.castIron, { radius: 0.012, axis: 'y' });
  roundedBox(a, p, `${p}_stamp`, [0.11, stamp.plate - 0.012, 0.11], ram, [0, -stamp.stem - 0.012 - (stamp.plate - 0.012) / 2, 0], DM.toolRed, { radius: 0.01, axis: 'y' });
  for (const s of [-1, 1]) {
    const z = s * span / 2;
    steelSection(a, p, `${p}_post_${s < 0 ? 'back' : 'front'}`, 'I', drop + 0.1, 0.06, 0.06, g, [0, -drop / 2 + 0.05, z], DM.safetyYellow, { axis: 'y', thickness: 0.008 });
    roundedBox(a, p, `${p}_post_plate_${s < 0 ? 'back' : 'front'}`, [0.14, 0.014, 0.12], g, [0, -drop + 0.007, z], DM.castIron, { radius: 0.01, axis: 'y' });
    boltRect(a, p, `${p}_post_bolts_${s < 0 ? 'back' : 'front'}`, g, [0, -drop + 0.02, z], 0.05, 0.042, { size: 0.008 });
  }
  steelSection(a, p, `${p}_beam`, 'I', span + 0.06, 0.1, 0.08, g, [0, 0.1, 0], DM.safetyYellow, { axis: 'z', thickness: 0.01 });
  roundedBox(a, p, `${p}_bearing_block`, [0.08, 0.12, 0.06], g, [0, 0.05, -0.06], DM.castIron, { radius: 0.012 });
  boltCircle(a, p, `${p}_bearing_bolts`, g, [0, 0.05, -0.028], { count: 4, radius: 0.04, size: 0.006, axis: 'z', startDeg: 45 });
  const guideTop = -(L - r) + 0.02, guideLen = 0.14;
  for (const s of [-1, 1]) box(a, p, `${p}_guide_${s < 0 ? 'left' : 'right'}`, [0.015, guideLen, 0.04], g, [s * 0.035, guideTop - guideLen / 2 - 0.06, 0], DM.blackOxide);
}

/* ------------------------------------------------------------------ indicators */

/**
 * A two-colour status lamp on a post: green while the windows run, red otherwise (SHOW/HIDE only, no colour animation,
 * so the vector renderer, which ignores colour, still shows the lamp switching).
 */
export function statusLamp(id: string, parent: string | null, at: Vec3m, running: readonly { tick: number; duration: number }[], sceneTicks: number): Recipe3dEvent[] {
  const a = new Assembly(id);
  const post = a.add('lamp', 'post', 'CYLINDER', [um(0.012), um(0.3), 12], parent, { at: [at[0], at[1] - 0.15, at[2]] }, T.darkMetal);
  void post;
  const green = a.add('lamp', 'green', 'SPHERE', [um(0.035), 16], parent, { at: [at[0], at[1] + 0.03, at[2]] }, T.lampGreen);
  const red = a.add('lamp', 'red', 'SPHERE', [um(0.035), 16], parent, { at: [at[0], at[1] + 0.03, at[2]] }, T.lampRed);
  const stopped: { tick: number; duration: number }[] = [];
  let cursor = 0;
  for (const w of [...running].sort((p, q) => p.tick - q.tick)) {
    if (w.tick > cursor) stopped.push({ tick: cursor, duration: w.tick - cursor });
    cursor = Math.max(cursor, w.tick + w.duration);
  }
  if (cursor < sceneTicks) stopped.push({ tick: cursor, duration: sceneTicks - cursor });
  return [...a.events, ...showDuring(green, running, sceneTicks), ...showDuring(red, stopped, sceneTicks)];
}
