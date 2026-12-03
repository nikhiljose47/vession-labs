/**
 * Authoring-only scene composition for Pure 3D (B02-EXTENDED E01, E04, E07): placement helpers, environment presets and
 * lighting presets. Everything lowers to ordinary `schemaVersion: 1` spatial events (SPATIAL_OBJECT, SPATIAL_MATERIAL,
 * SPATIAL_ENVIRONMENT), so nothing here is a new opcode, generator, capability or scene graph.
 *
 * Units: metres and degrees in, wire units out. World is right-handed and Y-up; the floor or ground top is y = 0.
 * Environment objects are decoration: their ids carry the preset's prefix (default `env-`) and are listed by layer, so a
 * lesson can switch a layer off and never confuses them with its instructional objects. Variation is seeded, so the same
 * options always give the same scene.
 */

import { MATERIALS_3D, type MaterialRecipe, type Recipe3dEvent, type Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const tenths = (d: number): number => Math.round(d * 10);
const DEG = Math.PI / 180;

/** Most copies one placement helper makes. */
export const PLACEMENT_LIMIT = 64;

function finite(name: string, v: number): number {
  if (!Number.isFinite(v)) throw new RangeError(`${name} must be a finite number, got ${v}`);
  return v;
}
function bounded(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${v}`);
  return v;
}
function vec(name: string, v: Vec3m): Vec3m {
  v.forEach((c, i) => finite(`${name}[${i}]`, c));
  return v;
}

/* ------------------------------------------------------------------ placement */

/** A position with a heading (degrees about +Y, 0 = facing +X, counter-clockwise seen from above). */
export interface Placed3d { at: Vec3m; headingDeg: number }

/** Deterministic numbers in [0, 1) from a seed (mulberry32). The same seed always gives the same sequence. */
export function seededRandom(seed: number): () => number {
  let a = Math.trunc(finite('seed', seed)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` positions from `from`, `spacing` metres apart along `direction` (normalised here). */
export function repeatSpaced(from: Vec3m, direction: Vec3m, spacing: number, count: number): Vec3m[] {
  vec('start point', from);
  const n = Math.hypot(...vec('direction', direction));
  if (n === 0) throw new RangeError('direction must not be zero');
  bounded('spacing', spacing, 0.001, 100);
  if (!Number.isInteger(count) || count < 1 || count > PLACEMENT_LIMIT) throw new RangeError(`count must be a whole number 1..${PLACEMENT_LIMIT}, got ${count}`);
  return Array.from({ length: count }, (_, i) => from.map((c, k) => c + (direction[k]! / n) * spacing * i) as unknown as Vec3m);
}

/** Sit an object of `height` on a surface whose top is at `surfaceY`: its centre goes half its height above. */
export function onSurface(at: Vec3m, surfaceY: number, height: number): Vec3m {
  vec('at', at);
  return [at[0], finite('surfaceY', surfaceY) + bounded('height', height, 0, 100) / 2, at[2]];
}

/** A point `offset` metres from `anchor`, with the offset turned by `yawDeg` about +Y (the anchor's heading). */
export function relativeTo(anchor: Vec3m, offset: Vec3m, yawDeg = 0): Vec3m {
  vec('anchor', anchor); vec('offset', offset); finite('yawDeg', yawDeg);
  const c = Math.cos(yawDeg * DEG), s = Math.sin(yawDeg * DEG);
  return [anchor[0] + c * offset[0] + s * offset[2], anchor[1] + offset[1], anchor[2] - s * offset[0] + c * offset[2]];
}

/**
 * A polyline on the ground (y ignored) measured by arc length. `pointAt(s)` clamps to the ends; `lateral` metres to the
 * left of travel. Up to 32 points; consecutive points must differ.
 */
export interface GroundPath {
  length: number;
  pointAt(distance: number, lateral?: number): Placed3d;
}

export function groundPath(points: readonly Vec3m[]): GroundPath {
  if (points.length < 2 || points.length > 32) throw new RangeError('a path needs 2..32 points');
  points.forEach((p, i) => vec(`points[${i}]`, p));
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![2] - points[i - 1]![2]);
    if (d === 0) throw new RangeError(`path points ${i - 1} and ${i} are the same place`);
    lengths.push(d);
    total += d;
  }
  return {
    length: total,
    pointAt(distance, lateral = 0) {
      let s = Math.min(total, Math.max(0, finite('distance', distance)));
      let i = 0;
      while (i < lengths.length - 1 && s > lengths[i]!) { s -= lengths[i]!; i++; }
      const a = points[i]!, b = points[i + 1]!, f = s / lengths[i]!;
      const dx = (b[0] - a[0]) / lengths[i]!, dz = (b[2] - a[2]) / lengths[i]!;
      // Left of travel is the direction turned +90 degrees about +Y: (dz, -dx).
      return { at: [a[0] + (b[0] - a[0]) * f + dz * lateral, 0, a[2] + (b[2] - a[2]) * f - dx * lateral], headingDeg: Math.atan2(-dz, dx) / DEG };
    },
  };
}

/** Positions every `spacing` metres along a path, starting `start` metres in, `lateral` metres to the left. */
export function alongPath(path: GroundPath, spacing: number, { start = 0, lateral = 0, max = PLACEMENT_LIMIT } = {}): Placed3d[] {
  bounded('spacing', spacing, 0.05, 1000);
  const count = Math.floor((path.length - start) / spacing) + 1;
  if (count < 1) return [];
  if (count > Math.min(max, PLACEMENT_LIMIT)) throw new RangeError(`${count} copies along the path is more than ${Math.min(max, PLACEMENT_LIMIT)}; widen the spacing`);
  return Array.from({ length: count }, (_, i) => path.pointAt(start + i * spacing, lateral));
}

/* ------------------------------------------------------------------ environments */

export const ENVIRONMENT_PRESETS = ['teachingStage', 'workspace', 'testTrack'] as const;
export type EnvironmentPreset = (typeof ENVIRONMENT_PRESETS)[number];
export const ENVIRONMENT_LAYERS = ['ground', 'markings', 'structure', 'props'] as const;
export type EnvironmentLayer = (typeof ENVIRONMENT_LAYERS)[number];

export interface EnvironmentOptions {
  /** Object id prefix, so two kits or a kit and the lesson never collide. Default `env-`. */
  prefix?: string;
  /** Floor or ground extent in metres, [width along X, depth along Z]. Workspace 4..14 x 4..12; test track 10..120 x 6..40. */
  extent?: readonly [number, number];
  /** Where the preset's own origin sits in the world. */
  origin?: Vec3m;
  /** Seed for prop variation. */
  seed?: number;
  /** Layers to leave out, e.g. `{ props: false }`. All are on by default. */
  layers?: Partial<Record<EnvironmentLayer, boolean>>;
  /** Decorative prop density 0..1 (default 0.6). Never changes the ground, markings or the stage. */
  density?: number;
  /** `contextual` (default) uses realistic colours; `technical` uses neutral greys for monochrome illustration. */
  style?: 'contextual' | 'technical';
  /** Workspace only: centre of the plinth the instructional object stands on, relative to the origin (default [0, 0, 0.4]). */
  stage?: Vec3m;
  /** Test track only: the centre line on the ground, relative to the origin (default a straight line along X). */
  path?: readonly Vec3m[];
}

export interface EnvironmentBuild {
  events: Recipe3dEvent[];
  /** Object ids by layer. Every one is decoration. */
  layers: Record<EnvironmentLayer, string[]>;
  /** Named world points for placing the lesson's own objects (`stage` is the top centre of the plinth, and so on). */
  anchors: Record<string, Vec3m>;
  /** Test track only: the centre line in world coordinates. */
  path?: GroundPath;
  /** Estimated triangles the kit adds to the scene budget (12,000 per scene for the vector renderer). */
  triangles: number;
}

/** Most triangles a preset may spend, leaving most of the scene budget for the lesson's own objects. */
export const ENVIRONMENT_TRIANGLE_BUDGET = 4000;

/**
 * A reusable surrounding for a Pure 3D scene.
 *
 *  - `teachingStage`: nothing at all, the default white board with black drawing (anchor `stage` at the origin).
 *  - `workspace`: a technical workshop bay: floor, walkway markings round a machine plinth, back and side walls, steel
 *    columns, a bench with a tool rack, shelving with seeded crates. Anchors `stage`, `bench`, `wall`.
 *  - `testTrack`: a vehicle test strip: grass, asphalt along a path, shoulders, edge lines, centre dashes, distance posts
 *    every 10 m and seeded cones. Anchors `start`, `end`, `centre`; `path` gives the centre line for vehicle motion.
 */
export function environmentPreset(preset: EnvironmentPreset, o: EnvironmentOptions = {}): EnvironmentBuild {
  if (!ENVIRONMENT_PRESETS.includes(preset)) throw new RangeError(`unknown environment preset "${String(preset)}"; use ${ENVIRONMENT_PRESETS.join(', ')}`);
  const prefix = o.prefix ?? 'env-';
  if (!/^[a-z][a-z0-9-]{0,20}$/.test(prefix)) throw new RangeError('prefix must be a lower-case slug of up to 21 characters');
  const origin = vec('origin', o.origin ?? [0, 0, 0]);
  const density = bounded('density', o.density ?? 0.6, 0, 1);
  const technical = (o.style ?? 'contextual') === 'technical';
  const on = (layer: EnvironmentLayer): boolean => o.layers?.[layer] !== false;
  const random = seededRandom(o.seed ?? 1);
  const build: EnvironmentBuild = { events: [], layers: { ground: [], markings: [], structure: [], props: [] }, anchors: {}, triangles: 0 };
  const world = (p: Vec3m): Vec3m => [p[0] + origin[0], p[1] + origin[1], p[2] + origin[2]];
  let count = 0;
  const grey = (m: MaterialRecipe, rgb: number): MaterialRecipe => (technical ? { ...m, preset: 'MATTE', rgb, finish: [850, 0, m.finish[2]] } : m);
  const add = (layer: EnvironmentLayer, generator: string, params: number[], at: Vec3m, material: MaterialRecipe, rotate: Vec3m = [0, 0, 0], triangles = 12): string => {
    const id = `${prefix}${layer}-${++count}`;
    build.events.push({
      tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null,
      transform: [...world(at).map(um), ...rotate.map(tenths), 1000, 1000, 1000],
    });
    build.events.push({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: material.preset, rgb: material.rgb, finish: [...material.finish] });
    build.layers[layer].push(id);
    build.triangles += triangles;
    return id;
  };
  const box = (layer: EnvironmentLayer, size: Vec3m, at: Vec3m, material: MaterialRecipe, yawDeg = 0): string =>
    add(layer, 'BOX', size.map((v) => um(bounded('size', v, 0.001, 50))), at, material, [0, yawDeg, 0]);
  const tube = (layer: EnvironmentLayer, r: number, h: number, at: Vec3m, material: MaterialRecipe, rotate: Vec3m = [0, 0, 0], sides = 16): string =>
    add(layer, 'CYLINDER', [um(r), um(h), sides], at, material, rotate, 4 * sides - 4);
  const mat = (preset: MaterialRecipe['preset'], rgb: number, rough: number, metal = 0, opacity = 1000): MaterialRecipe => ({ preset, rgb, finish: [rough, metal, opacity] });

  if (preset === 'teachingStage') {
    build.anchors['stage'] = world([0, 0, 0]);
    return build;
  }

  if (preset === 'workspace') {
    const [w, d] = o.extent ?? [8, 6];
    bounded('extent width', w, 4, 14); bounded('extent depth', d, 4, 12);
    const stage = vec('stage', o.stage ?? [0, 0, 0.4]);
    const concrete = grey(mat('MATTE', 0x9c9a95, 880), 0xe4e4e4);
    const wall = grey(mat('MATTE', 0xd9d6cf, 900), 0xf2f2f2);
    const steel = grey(mat('METAL', 0x5b6673, 380, 850), 0x9a9a9a);
    const safety = grey(mat('PAINT', 0xe8b400, 420, 0), 0x777777);
    const wood = grey(mat('MATTE', 0x9a6b3f, 700), 0xcfcfcf);
    const crate = grey(mat('MATTE', 0xb48a57, 760), 0xd8d8d8);
    const plinth = grey(mat('PAINT', 0x3a4048, 520, 100), 0xbdbdbd);
    if (on('ground')) box('ground', [w, 0.1, d], [0, -0.05, 0], concrete);
    // The plinth carries the instructional object; it is structure, never a prop, so density cannot remove it.
    const plinthSize: Vec3m = [1.9, 0.12, 1.25];
    if (on('structure')) box('structure', plinthSize, onSurface(stage, 0, plinthSize[1]), plinth);
    build.anchors['stage'] = world([stage[0], plinthSize[1], stage[2]]);
    if (on('markings')) {
      // A yellow walkway frame 0.4 m clear of the plinth: four strips, two along X and two along Z.
      const fx = plinthSize[0] / 2 + 0.4, fz = plinthSize[2] / 2 + 0.4;
      for (const s of [-1, 1]) {
        box('markings', [2 * fx + 0.08, 0.004, 0.08], [stage[0], 0.002, stage[2] + s * fz], safety);
        box('markings', [0.08, 0.004, 2 * fz], [stage[0] + s * fx, 0.002, stage[2]], safety);
      }
    }
    if (on('structure')) {
      box('structure', [w, 3, 0.12], [0, 1.5, -d / 2], wall);
      box('structure', [0.12, 3, d], [-w / 2, 1.5, 0], wall);
      for (const at of repeatSpaced([-w / 2 + 0.25, 1.5, -d / 2 + 0.2], [1, 0, 0], (w - 0.5) / 2, 3)) box('structure', [0.22, 3, 0.22], at, steel);
      box('structure', [w, 0.25, 0.22], [0, 2.9, -d / 2 + 0.2], steel);
    }
    const benchAt: Vec3m = [-w / 2 + 1.3, 0, -d / 2 + 0.6];
    build.anchors['bench'] = world([benchAt[0], 0.92, benchAt[2]]);
    build.anchors['wall'] = world([0, 1.6, -d / 2 + 0.06]);
    if (on('props')) {
      box('props', [1.8, 0.06, 0.7], [benchAt[0], 0.89, benchAt[2]], wood);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('props', [0.06, 0.86, 0.06], [benchAt[0] + sx * 0.82, 0.43, benchAt[2] + sz * 0.28], steel);
      // A tool rack: one board and evenly spaced tools of one shared material.
      box('props', [1.6, 0.8, 0.03], [benchAt[0], 1.65, -d / 2 + 0.08], wood);
      const tools = Math.max(2, Math.round(3 + 4 * density));
      for (const [i, at] of repeatSpaced([benchAt[0] - 0.65, 1.62, -d / 2 + 0.12], [1, 0, 0], 1.3 / (tools - 1), tools).entries()) {
        box('props', [0.05, 0.3 + 0.12 * (i % 3), 0.03], at, steel);
      }
      // Shelving at the right with seeded crates; how many depends on density.
      const shelfX = w / 2 - 0.8;
      for (const y of [0.05, 0.85, 1.65]) box('props', [1.2, 0.05, 0.5], [shelfX, y, -d / 2 + 0.4], steel);
      for (const x of [shelfX - 0.58, shelfX + 0.58]) box('props', [0.05, 1.7, 0.5], [x, 0.85, -d / 2 + 0.4], steel);
      const crates = Math.round(6 * density);
      for (let i = 0; i < crates; i++) {
        const shelf = i % 3, slot = Math.floor(i / 3);
        const size = 0.28 + 0.1 * random();
        box('props', [size, size * 0.8, 0.36], [shelfX - 0.3 + slot * 0.55 + (random() - 0.5) * 0.08, [0.075, 0.875, 1.675][shelf]! + size * 0.4, -d / 2 + 0.4], crate, (random() - 0.5) * 16);
      }
      // A fire extinguisher by the wall, as any real bay has.
      tube('props', 0.08, 0.55, [-w / 2 + 0.3, 0.3, 0.4], grey(mat('PAINT', 0xc4241f, 300, 200), 0x8a8a8a));
    }
  } else {
    const [length, width] = o.extent ?? [60, 14];
    bounded('extent length', length, 10, 120); bounded('extent width', width, 6, 40);
    const line = (o.path ?? [[-length / 2 + 2, 0, 0], [length / 2 - 2, 0, 0]]).map((p) => world(p));
    const path = groundPath(line);
    build.path = path;
    const lane = 3.5, shoulder = 1.2;
    const grass = grey(mat('MATTE', 0x6f8f4e, 950), 0xeeeeee);
    const asphalt = grey(mat('MATTE', 0x3b3d40, 900), 0xbdbdbd);
    const gravel = grey(mat('MATTE', 0x8b8478, 950), 0xd6d6d6);
    const paint = grey(mat('PAINT', 0xf4f4f0, 600, 0), 0x333333);
    const orange = grey(mat('PAINT', 0xf26b1d, 450, 0), 0x666666);
    // A box is at most 50 m on a side, so the grass is laid in equal tiles of at most 40 m.
    const tiles = Math.ceil(length / 40);
    if (on('ground')) for (let i = 0; i < tiles; i++) box('ground', [length / tiles + 0.02, 0.1, width], [-length / 2 + (i + 0.5) * (length / tiles), -0.06, 0], grass);
    // Straight runs between path points, each a box turned to the run's heading; the joints overlap slightly. Runs
    // longer than 40 m are cut into equal pieces for the same 50 m limit.
    const legs = line.slice(1).flatMap((b, i) => {
      const a = line[i]!, pieces = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 40);
      const at = (k: number): Vec3m => [a[0] + ((b[0] - a[0]) * k) / pieces, 0, a[2] + ((b[2] - a[2]) * k) / pieces];
      return Array.from({ length: pieces }, (_, k) => ({ a: at(k), b: at(k + 1) }));
    });
    if (legs.length * 6 * 12 + 600 > ENVIRONMENT_TRIANGLE_BUDGET) throw new RangeError('the path has too many points for the triangle budget; use fewer');
    for (const { a, b } of legs) {
      const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const heading = Math.atan2(-(b[2] - a[2]), b[0] - a[0]) / DEG;
      const mid: Vec3m = [(a[0] + b[0]) / 2 - origin[0], 0, (a[2] + b[2]) / 2 - origin[2]];
      const lateral = (m: number): Vec3m => relativeTo(mid, [0, 0, -m], heading);
      if (on('ground')) {
        box('ground', [run + 0.4, 0.02, 2 * lane], [mid[0], 0.01, mid[2]], asphalt, heading);
        for (const s of [-1, 1]) { const p = lateral(s * (lane + shoulder / 2)); box('ground', [run + 0.4, 0.015, shoulder], [p[0], 0.0075, p[2]], gravel, heading); }
      }
      if (on('markings')) for (const s of [-1, 1]) { const p = lateral(s * (lane - 0.15)); box('markings', [run, 0.004, 0.12], [p[0], 0.022, p[2]], paint, heading); }
    }
    const local = (p: Vec3m): Vec3m => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
    if (on('markings')) {
      for (const { at, headingDeg } of alongPath(path, 6, { start: 1.5 })) { const p = local(at); box('markings', [3, 0.004, 0.12], [p[0], 0.022, p[2]], paint, headingDeg); }
    }
    if (on('props')) {
      for (const { at, headingDeg } of alongPath(path, 10, { lateral: -(lane + shoulder + 0.4) })) {
        const p = local(at);
        box('props', [0.1, 1, 0.1], [p[0], 0.5, p[2]], paint, headingDeg);
        box('props', [0.12, 0.2, 0.12], [p[0], 0.85, p[2]], orange, headingDeg);
      }
      const cones = Math.round(12 * density);
      for (let i = 0; i < cones; i++) {
        const { at } = path.pointAt(random() * path.length, (random() < 0.5 ? -1 : 1) * (lane + 0.3 + 0.4 * random()));
        const p = local(at);
        tube('props', 0.14, 0.45, [p[0], 0.225, p[2]], orange, [0, 0, 0], 10);
      }
    }
    build.anchors['start'] = path.pointAt(0).at;
    build.anchors['end'] = path.pointAt(path.length).at;
    build.anchors['centre'] = path.pointAt(path.length / 2).at;
  }
  if (build.triangles > ENVIRONMENT_TRIANGLE_BUDGET) throw new RangeError(`the ${preset} kit would add ${build.triangles} triangles, over ${ENVIRONMENT_TRIANGLE_BUDGET}; lower density or extent`);
  return build;
}

/* ------------------------------------------------------------------ lighting */

export const LIGHTING_PRESETS = ['whiteStudio', 'technicalCutaway', 'contextualWorkspace', 'outdoorDaylight'] as const;
export type LightingPreset = (typeof LIGHTING_PRESETS)[number];

export interface LightingBuild {
  /** Events for the scene: none for the white board looks, one SPATIAL_ENVIRONMENT for contextual ones. */
  events: Recipe3dEvent[];
  /** The GPU host's lighting option (`withLighting(...)` in `@vession/gpu3d`); the lesson cannot choose it. */
  hostLighting: 'studio' | 'technical';
  /** What the preset needs from the scene. */
  note: string;
}

/**
 * Bounded lighting looks built only from existing mechanisms. `whiteStudio` and `technicalCutaway` keep the white board
 * and the GPU adapter's soft contact shadow on the floor plane; the contextual presets declare a SPATIAL_ENVIRONMENT, which
 * replaces the floor shadow catcher, so the scene must bring its own ground (a workspace or test-track kit). Shadows come
 * from real geometry, so an airborne object never shows a false contact shadow. The vector renderer always keeps white.
 */
export function lightingPreset(preset: LightingPreset, { exposure = 1 }: { exposure?: number } = {}): LightingBuild {
  const permille = Math.round(bounded('exposure', exposure, 0.1, 4) * 1000);
  switch (preset) {
    case 'whiteStudio': return { events: [], hostLighting: 'studio', note: 'White board, soft key light and a contact shadow under the object.' };
    case 'technicalCutaway': return { events: [], hostLighting: 'technical', note: 'White board, flatter even light for cut sections and labels.' };
    case 'contextualWorkspace': return { events: [{ tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'INDOOR', sky: null, settings: [permille, 0] }], hostLighting: 'studio', note: 'Indoor ambience; bring a floor (workspace kit).' };
    case 'outdoorDaylight': return { events: [{ tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'DAYLIGHT', sky: null, settings: [permille, 0] }], hostLighting: 'studio', note: 'Sun, sky gradient and distance haze; bring ground (test-track kit).' };
    default: throw new RangeError(`unknown lighting preset "${String(preset)}"; use ${LIGHTING_PRESETS.join(', ')}`);
  }
}

/** Material recipes for instructional parts, re-exported here so scene code needs one import. */
export const SCENE_MATERIALS = MATERIALS_3D;
