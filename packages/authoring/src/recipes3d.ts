/**
 * Authoring-only 3D recipes. Each lowers to ordinary `schemaVersion: 1` spatial events, so it adds no opcode, generator or
 * capability. Inputs are in metres and degrees; the output is in wire units. The models are simplified teaching drawings,
 * not engineering geometry. Names returned in `parts` are authoring metadata: they are the object ids to label or move.
 */

import type { SPATIAL_MATERIAL_PRESETS } from './fields.js';

export type Vec3m = readonly [number, number, number];
export type Recipe3dEvent = Record<string, unknown> & { tick: number; op: string };
export interface Recipe3d {
  events: Recipe3dEvent[];
  /** Part name to the object ids that make it up. The first id is the one to label. */
  parts: Record<string, string[]>;
}

type Preset = (typeof SPATIAL_MATERIAL_PRESETS)[number];
export interface MaterialRecipe { preset: Preset; rgb: number; finish: [number, number, number] }

/** `finish` is `[roughness, metalness, opacity]` in permille. Only the GPU adapter shows colour and finish. */
export const MATERIALS_3D = {
  rubber: { preset: 'MATTE', rgb: 0x1b1d21, finish: [900, 0, 1000] },
  matte: { preset: 'MATTE', rgb: 0xaab2bd, finish: [800, 0, 1000] },
  steel: { preset: 'METAL', rgb: 0xc7d0d8, finish: [300, 1000, 1000] },
  darkSteel: { preset: 'METAL', rgb: 0x6f7883, finish: [420, 1000, 1000] },
  titanium: { preset: 'METAL', rgb: 0xa9a8a3, finish: [360, 900, 1000] },
  hotAlloy: { preset: 'METAL', rgb: 0xb8743f, finish: [380, 900, 1000] },
  redPaint: { preset: 'PAINT', rgb: 0xc4241f, finish: [250, 300, 1000] },
  bluePaint: { preset: 'PAINT', rgb: 0x1f5fb0, finish: [250, 300, 1000] },
  glass: { preset: 'GLASS', rgb: 0x2a4a66, finish: [80, 0, 500] },
  flame: { preset: 'EMISSIVE', rgb: 0xff8a1f, finish: [600, 0, 1000] },
} as const satisfies Record<string, MaterialRecipe>;

const um = (m: number): number => Math.round(m * 1_000_000);
const tenths = (d: number): number => Math.round(d * 10);
const um3 = (v: Vec3m): number[] => v.map(um);

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`);
  return v;
}
function whole(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isInteger(v)) throw new RangeError(`${name} must be a whole number, got ${v}`);
  return bounded(name, v, lo, hi);
}

interface Pose { at?: Vec3m; rotate?: Vec3m; scale?: Vec3m }

/** Builds one recipe's objects under an id prefix and records which ids make up each named part. */
export class Assembly {
  readonly events: Recipe3dEvent[] = [];
  readonly parts: Record<string, string[]> = {};
  constructor(private readonly prefix: string) {}

  add(part: string, name: string, generator: string, params: number[], parent: string | null, pose: Pose = {}, material?: MaterialRecipe): string {
    const id = `${this.prefix}_${name}`;
    this.events.push({
      tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent,
      transform: [...um3(pose.at ?? [0, 0, 0]), ...(pose.rotate ?? [0, 0, 0]).map(tenths), ...(pose.scale ?? [1, 1, 1]).map((s) => Math.round(s * 1000))],
    });
    if (material) this.events.push({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: material.preset, rgb: material.rgb, finish: [...material.finish] });
    (this.parts[part] ??= []).push(id);
    return id;
  }

  done(): Recipe3d { return { events: this.events, parts: this.parts }; }
}

export interface CarOptions {
  id?: string;
  /** Body length in metres, 2..6. */
  length?: number;
  /** Wheel radius in metres, 0.2..0.6. */
  wheelRadius?: number;
  /** Distance between axles in metres; must leave the wheels inside the body and clear of each other. */
  wheelbase?: number;
  /** Where the car stands; y = 0 is the road. */
  at?: Vec3m;
  paint?: MaterialRecipe;
}

/**
 * A road car facing +X, standing on y = 0. Named anchors: `wheelFrontLeft` and so on (spin them about local `[0, 1, 0]`,
 * negative rpm to roll towards +X), `axleFront`, `axleRear`, `body`, `cabin`.
 */
export function carRecipe(o: CarOptions = {}): Recipe3d {
  const length = bounded('length', o.length ?? 4, 2, 6);
  const r = bounded('wheelRadius', o.wheelRadius ?? 0.36, 0.2, 0.6);
  const wheelbase = bounded('wheelbase', o.wheelbase ?? length * 0.64, 2 * r + 0.1, length - 2 * r);
  const width = length * 0.44, half = length / 2;
  const a = new Assembly(o.id ?? 'car');
  const root = a.add('car', 'root', 'GROUP', [], null, { at: o.at ?? [0, 0, 0] });
  const paint = o.paint ?? MATERIALS_3D.redPaint;
  const profile = (pts: readonly (readonly [number, number])[]): number[] => pts.flatMap(([x, y]) => [um(x), um(y)]);
  const lower = [
    [-half, r * 0.7], [-half * 0.98, r * 1.9], [-half * 0.8, r * 2.2], [half * 0.45, r * 2.15], [half * 0.82, r * 1.85],
    [half * 0.98, r * 1.45], [half, r * 0.85], [half * 0.93, r * 0.65], [-half * 0.93, r * 0.55],
  ] as const;
  // The body sits between the wheels, so the tyres stay visible without cut wheel arches.
  const bodyWidth = width - 0.36 * r;
  a.add('body', 'body', 'EXTRUDE', [um(bodyWidth), lower.length, ...profile(lower)], root, {}, paint);
  const cabin = [
    [-half * 0.66, r * 2.17], [-half * 0.45, r * 3.2], [-half * 0.25, r * 3.42], [half * 0.08, r * 3.38], [half * 0.4, r * 2.18],
  ] as const;
  a.add('cabin', 'glasshouse', 'EXTRUDE', [um(bodyWidth * 0.86), cabin.length, ...profile(cabin)], root, {}, MATERIALS_3D.glass);
  a.add('cabin', 'roof', 'BOX', um3([half * 0.34, r * 0.1, bodyWidth * 0.88]), root, { at: [-half * 0.09, r * 3.45, 0] }, paint);
  for (const [end, x] of [['Front', wheelbase / 2], ['Rear', -wheelbase / 2]] as const) {
    a.add(`axle${end}`, `axle_${end.toLowerCase()}`, 'CYLINDER', [um(r * 0.12), um(width), 16], root, { at: [x, r, 0], rotate: [90, 0, 0] }, MATERIALS_3D.darkSteel);
    for (const [side, z] of [['Left', -width / 2], ['Right', width / 2]] as const) {
      const part = `wheel${end}${side}`, n = `${end.toLowerCase()}_${side.toLowerCase()}`;
      const tyre = a.add(part, `tyre_${n}`, 'CYLINDER', [um(r), um(r * 0.62), 32], root, { at: [x, r, z], rotate: [90, 0, 0] }, MATERIALS_3D.rubber);
      a.add(part, `rim_${n}`, 'CYLINDER', [um(r * 0.62), um(r * 0.64), 24], tyre, {}, MATERIALS_3D.steel);
      a.add(part, `spoke_a_${n}`, 'BOX', um3([r * 1.15, r * 0.68, r * 0.13]), tyre, {}, MATERIALS_3D.darkSteel);
      a.add(part, `spoke_b_${n}`, 'BOX', um3([r * 0.13, r * 0.68, r * 1.15]), tyre, {}, MATERIALS_3D.darkSteel);
    }
  }
  for (const [side, z] of [['left', -bodyWidth * 0.32], ['right', bodyWidth * 0.32]] as const) {
    a.add('headlamps', `headlamp_${side}`, 'SPHERE', [um(r * 0.2), 16], root, { at: [half * 0.97, r * 1.3, z], scale: [0.5, 0.7, 1.2] }, MATERIALS_3D.steel);
    a.add('tailLamps', `tail_lamp_${side}`, 'BOX', um3([0.04, r * 0.24, r * 0.55]), root, { at: [-half * 0.995, r * 1.65, z] }, MATERIALS_3D.redPaint);
  }
  return a.done();
}

export interface JetCoreOptions {
  id?: string;
  /** Overall length in metres, 2..8. */
  length?: number;
  /** Casing radius at the intake in metres, 0.5..2. */
  radius?: number;
  /** Compressor stages, 2..6. */
  compressorStages?: number;
  /** Turbine stages, 1..3. */
  turbineStages?: number;
  /** The centre of the shaft. */
  at?: Vec3m;
}

/**
 * A jet engine core along +X (air enters at -X). The casing is drawn as open rings and struts so the inside stays visible in
 * both renderers. `rotors` lists everything on the one shaft: spin each about local `[0, 0, 1]` (the shaft about
 * `[0, 1, 0]`). Parts: `intake`, `fan`, `compressor`, `combustor`, `turbine`, `shaft`, `exhaust`, `casing`.
 */
export function jetCoreRecipe(o: JetCoreOptions = {}): Recipe3d & { rotors: { id: string; axis: [number, number, number] }[] } {
  const length = bounded('length', o.length ?? 5, 2, 8);
  const R = bounded('radius', o.radius ?? 1, 0.5, 2);
  const nc = whole('compressorStages', o.compressorStages ?? 5, 2, 6);
  const nt = whole('turbineStages', o.turbineStages ?? 2, 1, 3);
  const a = new Assembly(o.id ?? 'jet');
  const root = a.add('engine', 'root', 'GROUP', [], null, { at: o.at ?? [0, 0, 0] });
  const rotors: { id: string; axis: [number, number, number] }[] = [];
  const x = (f: number): number => (f - 0.5) * length; // 0 = intake face, 1 = exhaust end
  const alongX: Vec3m = [0, 90, 0]; // a TURBINE is built about Z
  const lying: Vec3m = [0, 0, 90]; // a CYLINDER is built about Y

  const rotor = (part: string, name: string, blades: number, radius: number, f: number, depth: number, material: MaterialRecipe): void => {
    const id = a.add(part, name, 'TURBINE', [blades, um(radius), um(depth)], root, { at: [x(f), 0, 0], rotate: alongX }, material);
    rotors.push({ id, axis: [0, 0, 1] });
  };
  const ring = (part: string, name: string, f: number, radius: number, material: MaterialRecipe): void => {
    const n = 32;
    const points = Array.from({ length: n + 1 }, (_, i) => {
      const t = (2 * Math.PI * (i % n)) / n;
      return [0, um(radius * Math.cos(t)), um(radius * Math.sin(t))];
    });
    a.add(part, name, 'TUBE', [um(R * 0.035), 8, n + 1, ...points.flat()], root, { at: [x(f), 0, 0] }, material);
  };

  ring('intake', 'intake_lip', 0, R * 1.05, MATERIALS_3D.steel);
  rotor('fan', 'fan', 22, R * 0.98, 0.07, length * 0.035, MATERIALS_3D.titanium);
  a.add('fan', 'spinner', 'SPHERE', [um(R * 0.2), 24], root, { at: [x(0.045), 0, 0], scale: [1.7, 1, 1] }, MATERIALS_3D.darkSteel);
  for (let i = 0; i < nc; i++) {
    const t = i / (nc - 1);
    rotor('compressor', `compressor_${i + 1}`, 20, R * (0.8 - 0.3 * t), 0.17 + 0.27 * t, length * 0.025, MATERIALS_3D.steel);
  }
  const burnerAt = 0.57, burnerLength = length * 0.14;
  ring('combustor', 'burner_front', 0.5, R * 0.62, MATERIALS_3D.hotAlloy);
  ring('combustor', 'burner_back', 0.64, R * 0.62, MATERIALS_3D.hotAlloy);
  a.add('combustor', 'burner_cans', 'RADIAL', [4 /* CYLINDER */, 8, um(R * 0.47), 1 /* y */, um(R * 0.11), um(burnerLength), 16], root,
    { at: [x(burnerAt), 0, 0], rotate: lying }, MATERIALS_3D.hotAlloy);
  a.add('combustor', 'flame', 'RADIAL', [3 /* SPHERE */, 8, um(R * 0.47), 1, um(R * 0.07), 10], root,
    { at: [x(0.65), 0, 0], rotate: lying }, MATERIALS_3D.flame);
  for (let i = 0; i < nt; i++) {
    const t = nt === 1 ? 0 : i / (nt - 1);
    rotor('turbine', `turbine_${i + 1}`, 24, R * (0.6 + 0.14 * t), 0.72 + 0.13 * t, length * 0.032, MATERIALS_3D.hotAlloy);
  }
  const shaft = a.add('shaft', 'shaft', 'CYLINDER', [um(R * 0.1), um(length * 0.84), 24], root, { at: [x(0.49), 0, 0], rotate: lying }, MATERIALS_3D.darkSteel);
  rotors.push({ id: shaft, axis: [0, 1, 0] });
  a.add('exhaust', 'exhaust_cone', 'SPHERE', [um(R * 0.24), 24], root, { at: [x(0.92), 0, 0], scale: [2.2, 1, 1] }, MATERIALS_3D.darkSteel);
  ring('exhaust', 'nozzle', 1, R * 0.74, MATERIALS_3D.darkSteel);
  const casing = [[0.12, 1.02], [0.47, 0.78], [0.68, 0.76], [0.89, 0.88]] as const;
  casing.forEach(([f, k], i) => ring('casing', `casing_ring_${i + 1}`, f, R * k, MATERIALS_3D.matte));
  const stations = [[0, 1.05], ...casing, [1, 0.74]] as const;
  // Struts along the far side and underneath only, so none crosses in front of the rotors.
  for (const [name, dy, dz] of [['top', 1, 0], ['back', 0, -1], ['bottom', -1, 0]] as const) {
    const points = stations.flatMap(([f, k]) => [um(x(f)), um(dy * R * k), um(dz * R * k)]);
    a.add('casing', `strut_${name}`, 'TUBE', [um(R * 0.025), 6, stations.length, ...points], root, {}, MATERIALS_3D.matte);
  }
  return { ...a.done(), rotors };
}

export type View3d = 'FRONT' | 'SIDE' | 'TOP' | 'ISOMETRIC' | 'CLOSE_UP';

const VIEW_DIRECTIONS: Record<View3d, Vec3m> = {
  FRONT: [1, 0.12, 0], // the recipes face along X
  SIDE: [0, 0.12, 1],
  TOP: [0, 1, 0.001],
  ISOMETRIC: [1, 0.82, 1],
  CLOSE_UP: [0.55, 0.35, 1],
};

/**
 * The scene's one camera, framing a sphere of `radius` metres about `target`. SIDE, FRONT and TOP are orthographic so
 * sizes compare honestly; ISOMETRIC is orthographic; CLOSE_UP is a nearer perspective view.
 */
export function viewCamera(view: View3d, target: Vec3m, radius: number, margin = 1.15): Recipe3dEvent {
  bounded('radius', radius, 0.1, 40);
  bounded('margin', margin, 0.5, 4);
  const d = VIEW_DIRECTIONS[view], n = Math.hypot(...d);
  const perspective = view === 'CLOSE_UP';
  const fov = 35;
  const distance = perspective ? (radius * 0.75 * margin) / Math.sin((fov * Math.PI) / 360) : radius * 4;
  const eye = target.map((c, i) => c + (d[i]! / n) * distance) as unknown as Vec3m;
  return {
    tick: 0, op: 'SPATIAL_CAMERA', projection: perspective ? 'PERSPECTIVE' : 'ORTHOGRAPHIC', eye: um3(eye), lookAt: um3(target),
    lens: perspective ? tenths(fov) : um(2 * radius * margin),
  };
}

/**
 * Smooth camera move to a framed view (capability `camera3d`): the overview preset, or a move to any other part of the
 * scene. `projection` must be the scene camera's: only CLOSE_UP views are perspective.
 */
export function cameraMove(tick: number, duration: number, view: View3d, target: Vec3m, radius: number, projection: 'PERSPECTIVE' | 'ORTHOGRAPHIC', margin = 1.15): Recipe3dEvent {
  const framed = framing(view, radius, margin, projection);
  const eye = target.map((c, i) => c + framed.away[i]! * framed.distance) as unknown as Vec3m;
  return { tick, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration, params: [...um3(eye), ...um3(target), framed.lens] };
}

export interface FocusOptions {
  view: View3d;
  /** Radius in metres of the sphere to frame round the part. */
  radius: number;
  /** The scene camera's projection. */
  projection: 'PERSPECTIVE' | 'ORTHOGRAPHIC';
  margin?: number;
  /** Keep tracking the object while it moves, until the next camera track. */
  follow?: boolean;
  /** Point to aim at, in the object's own frame (metres); its origin by default. */
  offset?: Vec3m;
}

/** Smooth move onto one object or part (capability `camera3d`); with `follow` it is the tracking preset. */
export function cameraFocus(id: string, tick: number, duration: number, o: FocusOptions): Recipe3dEvent {
  const framed = framing(o.view, o.radius, o.margin ?? 1.15, o.projection);
  return {
    tick, op: 'SPATIAL_TRACK', id, track: 'CAMERA_FOCUS', duration,
    params: [...um3(o.offset ?? [0, 0, 0]), ...framed.away.map((v) => Math.round(v * 1000)), um(framed.distance), framed.lens, o.follow ? 1 : 0],
  };
}

function framing(view: View3d, radius: number, margin: number, projection: 'PERSPECTIVE' | 'ORTHOGRAPHIC'): { away: number[]; distance: number; lens: number } {
  bounded('radius', radius, 0.05, 40);
  bounded('margin', margin, 0.5, 4);
  const d = VIEW_DIRECTIONS[view], n = Math.hypot(...d);
  const perspective = projection === 'PERSPECTIVE';
  const fov = 35;
  return {
    away: d.map((v) => v / n),
    distance: perspective ? (radius * margin) / Math.sin((fov * Math.PI) / 360) : radius * 4,
    lens: perspective ? tenths(fov) : um(Math.max(0.1, 2 * radius * margin)),
  };
}

/**
 * Pin an object's labels at a board position (fractions 0..1) with the leader ending at `anchor`, a point in the
 * object's frame (capability `label3d`). Holds until the next placement.
 */
export function pinLabel(id: string, tick: number, at: readonly [number, number], anchor: Vec3m = [0, 0, 0], options: PinOptions = {}): Recipe3dEvent {
  const mode = (options.frame === 'WORLD' ? 1 : options.frame === 'AXIS' ? 2 : 0) + (options.autoAdjust ? 4 : 0);
  return {
    tick, op: 'SPATIAL_TRACK', id, track: 'LABEL_PLACE', duration: 0,
    params: [...at.map((v) => Math.round(bounded('position', v, 0, 1) * 1000)), ...um3(anchor), ...(mode ? [mode] : [])],
  };
}

export interface PinOptions {
  /** Where the anchor lives: the object (default), the world, or the object without its own spin (capability `anchor3d`). */
  frame?: 'OBJECT' | 'WORLD' | 'AXIS';
  /** Let the layout move this pin when it would collide. */
  autoAdjust?: boolean;
}

/** A handle on copy `index` of a RADIAL object, for focus, labels and highlight (capability `instance3d`). */
export function ringInstance(id: string, ring: string, index: number): Recipe3dEvent {
  return { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'INSTANCE', version: 1, params: [index], parent: ring, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] };
}

/**
 * Slice one object with a plane (capability `cutaway3d`): what lies beyond `offset` metres along `normal` (world) is
 * removed, easing from `from` to `to`. The cut surface is open, not capped.
 */
export function cutaway(id: string, tick: number, duration: number, normal: Vec3m, from: number, to: number): Recipe3dEvent {
  return { tick, op: 'SPATIAL_TRACK', id, track: 'CUT', duration, params: [...normal.map((v) => Math.round(v * 1000)), um(from), um(to)] };
}

/** Turn the camera about the vertical axis through its target. One per scene. */
export function orbitTrack(tick: number, duration: number, degrees: number): Recipe3dEvent {
  return { tick, op: 'SPATIAL_TRACK', id: null, track: 'ORBIT', duration, params: [0, 1000, 0, tenths(bounded('degrees', degrees, -3600, 3600))] };
}

export function spinTrack(id: string, tick: number, duration: number, axis: readonly [number, number, number], rpm: number): Recipe3dEvent {
  return { tick, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration, params: [...axis.map((v) => v * 1000), Math.round(rpm * 1000)] };
}

/** Glide an object to a new position in its parent's frame (an exploded view is one of these per part). */
export function moveTrack(id: string, tick: number, duration: number, to: Vec3m): Recipe3dEvent {
  return { tick, op: 'SPATIAL_TRACK', id, track: 'MOVE', duration, params: um3(to) };
}

export function labelPart(id: string, tick: number, duration: number, text: string): Recipe3dEvent {
  return { tick, op: 'SPATIAL_LABEL', id, text, duration };
}

export interface ModelPlacement {
  id: string;
  /** 1-based position of a kind-3 asset in the lesson's `assets` list. */
  asset: number;
  /** Largest dimension in metres. */
  fit: number;
  /** The model's triangle count, as reported by the inspector. */
  triangles: number;
  at?: Vec3m;
  rotate?: Vec3m;
  scale?: number;
  material?: MaterialRecipe;
}

/** Place a declared GLB asset. The vector fallback shows only its fitted box. */
export function modelPlacement(m: ModelPlacement): Recipe3d {
  whole('asset', m.asset, 1, 128);
  whole('triangles', m.triangles, 1, 12_000);
  const a = new Assembly(m.id);
  const s = bounded('scale', m.scale ?? 1, 0.01, 10);
  a.add('model', 'model', 'MODEL', [m.asset, um(bounded('fit', m.fit, 0.001, 50)), m.triangles], null,
    { ...(m.at ? { at: m.at } : {}), ...(m.rotate ? { rotate: m.rotate } : {}), scale: [s, s, s] }, m.material);
  return a.done();
}
