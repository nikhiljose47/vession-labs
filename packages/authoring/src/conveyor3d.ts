/**
 * AD04 — conveyor with a swinging diverter that sorts items (authoring only, experimental, ADR 0118). Analytic: no solver, opcode or capability.
 * Belt speed is roller radius x roller angular speed. Items ride without slipping; a diverted item keeps the belt's forward speed and slides sideways
 * along the arm face. It is a kinematic picture of sorting, not a model of friction, impact or jamming. Frame: +y up, belt travels +x, the bin is at +z.
 */
import { Assembly, MATERIALS_3D, type Recipe3d, type Recipe3dEvent, type Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const um3 = (v: Vec3m): number[] => v.map(um);
const TICK = 0.1;
const ITEM = 0.12;
const ARM = 0.04;
const BELT_Y = 0.8;

export interface ConveyorOptions {
  id?: string;
  motorRpm?: number; /** motor turns per roller turn */ reduction?: number; rollerRadius?: number; length?: number; width?: number;
  diverterDeg?: number; transitionS?: number;
  /** in arrival order: true goes to the side bin */ items?: readonly boolean[]; /** seconds between items */ spacingS?: number;
}
export interface ConveyorRecipe extends Recipe3d {
  beltSpeed: number; rollerRpm: number; durationTicks: number;
  /** item object ids with their final position, and the arm moves as [start tick, degrees] */ items: { id: string; divert: boolean; end: Vec3m }[]; gate: [number, number][];
  anchors: Record<string, Vec3m>;
}

const range = (name: string, v: number, lo: number, hi: number): number => { if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`); return v; };

export function conveyorDiverter(o: ConveyorOptions = {}): ConveyorRecipe {
  const motorRpm = range('motorRpm', o.motorRpm ?? 120, 1, 600), reduction = range('reduction', o.reduction ?? 2, 1, 20);
  const radius = range('rollerRadius', o.rollerRadius ?? 0.08, 0.03, 0.3), length = range('length', o.length ?? 3, 2, 8), width = range('width', o.width ?? 0.6, 0.3, 1.5);
  const angle = range('diverterDeg', o.diverterDeg ?? 45, 20, 45), transition = Math.round(range('transitionS', o.transitionS ?? 0.5, 0.1, 3) / TICK);
  const spacing = range('spacingS', o.spacingS ?? 2.8, 0.5, 20);
  const list = o.items ?? [true, false, true];
  if (!list.length || list.length > 6) throw new RangeError('1..6 items');
  const rollerRpm = motorRpm / reduction;
  const v = (rollerRpm / 60) * 2 * Math.PI * radius;
  const tan = Math.tan((angle * Math.PI) / 180), sin = Math.sin((angle * Math.PI) / 180);
  const pivotX = length / 2 - 0.6, armLength = width / sin;
  // The item centre runs along a line offset from the arm face by half the item plus half the arm.
  const meetX = pivotX - width / 2 / tan - (ITEM / 2 + ARM / 2) / sin;
  const armStartX = pivotX - width / tan;
  const x0 = (i: number): number => -0.3 - i * v * spacing;
  const durationTicks = Math.min(600, Math.ceil((length / 2 + 0.2 - x0(list.length - 1)) / v / TICK));

  const a = new Assembly(o.id ?? 'conveyor');
  const M = MATERIALS_3D;
  const root = a.add('frame', 'root', 'GROUP', [], null);
  const feed = Math.max(0, -x0(list.length - 1) - length / 2 + 0.3);
  a.add('belt', 'belt', 'BOX', um3([length, 0.02, width]), root, { at: [0, BELT_Y - 0.01, 0] }, M.rubber);
  if (feed > 0) a.add('infeed', 'infeed', 'BOX', um3([feed, 0.02, width]), root, { at: [-length / 2 - feed / 2, BELT_Y - 0.011, 0] }, M.darkSteel);
  a.add('outfeed', 'outfeed', 'BOX', um3([0.7, 0.02, width]), root, { at: [length / 2 + 0.35, BELT_Y - 0.011, 0] }, M.steel);
  a.add('bin', 'bin', 'BOX', um3([0.8, 0.02, 0.65]), root, { at: [meetX + 0.6, BELT_Y - 0.012, width / 2 + 0.325] }, M.bluePaint);
  for (const [i, x] of [-length / 2 + 0.1, length / 2 - 0.1].entries()) for (const [j, z] of [-width / 2 + 0.03, width / 2 - 0.03].entries()) a.add('frame', `leg_${i}${j}`, 'BOX', um3([0.06, BELT_Y - 0.2, 0.04]), root, { at: [x, (BELT_Y - 0.2) / 2, z] }, M.darkSteel);
  const spinning: [string, number][] = [];
  for (const [i, x] of [-length / 2, length / 2].entries()) {
    const roller = a.add('rollers', `roller_${i}`, 'GROUP', [], root, { at: [x, BELT_Y - radius - 0.02, 0] });
    a.add('rollers', `drum_${i}`, 'CYLINDER', [um(radius), um(width + 0.06), 24], roller, { rotate: [90, 0, 0] }, M.steel);
    a.add('rollers', `mark_${i}`, 'BOX', um3([radius * 1.7, 0.016, 0.016]), roller, { at: [0, 0, width / 2 + 0.04] }, M.redPaint);
    spinning.push([roller, rollerRpm]);
  }
  const motor = a.add('motor', 'motor_shaft', 'GROUP', [], root, { at: [-length / 2, BELT_Y - radius - 0.02, -width / 2 - 0.12] });
  a.add('motor', 'motor_wheel', 'CYLINDER', [um(radius * 0.5), um(0.05), 24], motor, { rotate: [90, 0, 0] }, M.titanium);
  a.add('motor', 'motor_mark', 'BOX', um3([radius * 0.85, 0.014, 0.06]), motor, {}, M.redPaint);
  spinning.push([motor, motorRpm]);
  const gate = a.add('diverter', 'gate', 'GROUP', [], root, { at: [pivotX, BELT_Y + 0.05, width / 2], rotate: [0, list[0] ? -angle : 0, 0] });
  a.add('diverter', 'arm', 'BOX', um3([armLength, 0.08, ARM]), gate, { at: [-armLength / 2, 0, 0] }, M.redPaint);
  a.add('diverter', 'pivot', 'CYLINDER', [um(0.035), um(0.14), 16], gate, {}, M.darkSteel);

  const events: Recipe3dEvent[] = [];
  const track = (tick: number, duration: number, id: string, kind: 'MOVE' | 'ROTATE' | 'SPIN', params: number[]): void => {
    if (tick < durationTicks) events.push({ tick, op: 'SPATIAL_TRACK', id, track: kind, duration, params });
  };
  for (const [id, rpm] of spinning) track(0, durationTicks, id, 'SPIN', [0, 0, 1000, -Math.round(rpm * 1000)]);

  // Gate: switch only while no item is alongside the arm; refuse a spacing that leaves no room for the swing.
  const moves: [number, number][] = [];
  for (let i = 1; i < list.length; i++) {
    if (list[i] === list[i - 1]) continue;
    const clear = Math.ceil((pivotX + ITEM / 2 - x0(i - 1)) / v / TICK);
    const arrive = Math.floor((armStartX - ITEM / 2 - x0(i)) / v / TICK);
    if (clear + transition > arrive) throw new RangeError(`items ${i - 1} and ${i} are too close for the diverter to switch; increase spacingS`);
    const to = list[i] ? angle : 0;
    track(clear, transition, gate, 'ROTATE', [0, -Math.round(to * 10), 0]);
    moves.push([clear, to]);
  }

  let passed = 0, diverted = 0;
  const items = list.map((divert, i) => {
    const y = BELT_Y + ITEM / 2;
    const id = a.add('items', `item_${i}`, 'BOX', um3([ITEM, ITEM, ITEM]), root, { at: [x0(i), y, 0] }, divert ? M.redPaint : M.bluePaint);
    // Stop positions are staggered so finished items do not overlap.
    const endZ = width / 2 + 0.45 - 0.18 * (divert ? diverted++ : 0);
    const end: Vec3m = divert ? [meetX + endZ / tan, y, endZ] : [length / 2 + 0.55 - 0.18 * passed++, y, 0];
    const path: Vec3m[] = divert ? [[x0(i), y, 0], [meetX, y, 0], end] : [[x0(i), y, 0], end];
    let from = 0;
    for (let k = 1; k < path.length; k++) {
      const to = Math.round((path[k]![0] - x0(i)) / v / TICK);
      const stop = Math.min(to, durationTicks);
      const f = (stop - from) / (to - from);
      track(from, stop - from, id, 'MOVE', um3(path[k - 1]!.map((p, n) => p + (path[k]![n]! - p) * f) as unknown as Vec3m));
      from = to;
    }
    return { id, divert, end };
  });

  return {
    events: [...a.events, ...events.sort((p, q) => (p as { tick: number }).tick - (q as { tick: number }).tick)], parts: a.parts,
    beltSpeed: v, rollerRpm, durationTicks, items, gate: moves,
    anchors: { gatePivot: [pivotX, BELT_Y + 0.05, width / 2], infeed: [-length / 2, BELT_Y, 0], outfeed: [length / 2, BELT_Y, 0], bin: [meetX + 0.6, BELT_Y, width / 2 + 0.33] },
  };
}
