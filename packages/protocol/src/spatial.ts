/**
 * Pure 3D ("spatial") wire constants and generator specifications.
 *
 * A spatial scene is declared by four additive opcodes (`SPATIAL_CAMERA`, `SPATIAL_OBJECT`,
 * `SPATIAL_TRACK`, `SPATIAL_LABEL`) and gated by the capability `spatial3d`. Nothing here is a
 * mesh: the wire carries a generator id, its version and a short positional parameter list. The
 * runtime expands that locally from a known, versioned function, so a lesson can never smuggle in
 * vertices, code or a URL.
 *
 * Units on the wire are all integers, like everything else in this format:
 *   - lengths in micrometres (a millimetre grid would silently change a gear's module);
 *   - angles in tenths of a degree (as ROTATION_TENTHS and the orientation pair already do);
 *   - spin rate in milli-RPM; scale in permille; axis vectors in milli-units (direction only);
 *   - time in ticks of 100 ms, like every other event.
 * The world is right-handed and Y-up. The authoring adapter converts from metres, degrees, RPM and
 * seconds exactly once, and the runtime converts to metres and radians exactly once.
 */

export const SpatialProjection = { PERSPECTIVE: 0, ORTHOGRAPHIC: 1 } as const;

/**
 * `SPATIAL_TRACK` operations. SHOW and HIDE are instants (duration 0). ORBIT and CAMERA_MOVE move the camera (target 0). CAMERA_FOCUS aims the camera at the
 * object it targets (capability `camera3d`). LABEL_PLACE, an instant, pins that object's labels (`label3d`).
 * CUT slices that object with an animated plane (`cutaway3d`).
 * CRANK moves a slider or swings a connecting rod exactly as an in-line crank-slider driven by a crank angle that runs
 * linearly from one value to another over the track (`linkage3d`, ADR 0069).
 * CLIP plays one authored clip of a skinned model (`MODEL` version 3, capability `skin3d`) by absolute time: the pose is a pure
 * function of the scene tick, so seeking and restarting need no state (ADR 0081).
 */
export const SpatialTrackOp = { SPIN: 1, MOVE: 2, ORBIT: 3, SHOW: 4, HIDE: 5, CAMERA_MOVE: 6, CAMERA_FOCUS: 7, LABEL_PLACE: 8, CUT: 9, ROTATE: 10, CRANK: 11, CLIP: 12 } as const;

/** `CLIP` modes: hold the last pose when the clip ends, or loop. */
export const SpatialClipMode = { HOLD: 0, LOOP: 1 } as const;

/** `CRANK` roles: 0 moves the target along the axis (the slider), 1 turns it about the axis (the connecting rod). */
export const SpatialCrankRole = { SLIDER: 0, ROD: 1 } as const;

/** `SPATIAL_ENVIRONMENT` presets: sky, sun and fog the GPU adapter draws. The SVG renderer keeps the white board. */
export const SpatialEnvironment = { STUDIO: 1, DAYLIGHT: 2, OVERCAST: 3, SUNSET: 4, INDOOR: 5 } as const;
export const SPATIAL_ENVIRONMENT_NAMES = ['STUDIO', 'DAYLIGHT', 'OVERCAST', 'SUNSET', 'INDOOR'] as const;
/** `SPATIAL_EMIT` kinds. All are illustrative effects, not fluid simulation. */
export const SpatialParticle = { SMOKE: 1, DUST: 2, SPARKS: 3, EXHAUST: 4, AIRFLOW: 5, FLUID: 6 } as const;
export const SPATIAL_PARTICLE_NAMES = ['SMOKE', 'DUST', 'SPARKS', 'EXHAUST', 'AIRFLOW', 'FLUID'] as const;
export const SPATIAL_PARTICLE_LIMITS = { emittersPerScene: 12, particlesPerEmitter: 200, particlesPerScene: 1200, lifetimeTicks: 100, rateMilli: 200_000 } as const;

export const SpatialGenerator = {
  GROUP: 1, BOX: 2, SPHERE: 3, CYLINDER: 4, EXTRUDE: 5, TUBE: 6, HELIX: 7,
  RADIAL: 8, GEAR: 9, TURBINE: 10, BALL_STICK: 11, MODEL: 12, INSTANCE: 13,
} as const;

/**
 * `SPATIAL_MATERIAL` presets. The GPU adapter turns a preset plus the finish numbers into a physically based material;
 * the SVG renderer ignores colour and finish (opacity excepted) and keeps its fixed tints.
 */
export const SpatialMaterial = { MATTE: 1, PLASTIC: 2, METAL: 3, PAINT: 4, GLASS: 5, EMISSIVE: 6 } as const;
export const SPATIAL_MATERIAL_NAMES = ['MATTE', 'PLASTIC', 'METAL', 'PAINT', 'GLASS', 'EMISSIVE'] as const;

/** Source-level names, in id order; index + 1 is the generator id. */
export const SPATIAL_GENERATOR_NAMES = [
  'GROUP', 'BOX', 'SPHERE', 'CYLINDER', 'EXTRUDE', 'TUBE', 'HELIX', 'RADIAL', 'GEAR', 'TURBINE', 'BALL_STICK', 'MODEL', 'INSTANCE',
] as const;

export const SPATIAL_UNITS = {
  /** Micrometres in a metre. */
  LENGTH: 1_000_000,
  /** Tenths of a degree in a degree. */
  ANGLE: 10,
  /** Milli-RPM in an RPM. */
  RPM: 1000,
  /** Permille scale of 1.0. */
  SCALE: 1000,
  /** Axis vectors are direction only; the unit axis along one coordinate is this long. */
  AXIS: 1000,
} as const;

/**
 * Rejection thresholds for the validator and, independently, for the decoder's expansion step.
 * Conservative prototype values (tighten, never loosen, without an ADR). Lengths are micrometres.
 */
export const SPATIAL_LIMITS = {
  maxObjectsPerScene: 256,
  maxObjectsTotal: 2048,
  maxTracksPerScene: 512,
  maxLabelsPerScene: 128,
  maxLabelChars: 256,
  maxHierarchyDepth: 8,
  /** Mesh instances one scene may expand to (a RADIAL of 64 counts as 64). */
  maxInstancesPerScene: 2048,
  /**
   * Estimated triangles one scene may draw, counting every instance. The board draws each visible triangle as an SVG
   * polygon (ADR 0039: no WebGL), so this bounds the work and the DOM of one frame. Measured in Node, building one frame
   * costs about 1.6 ms per 1,000 triangles, so 12,000 is about 20 ms before the browser draws anything. Device and DOM
   * cost are NOT measured; raise this only with a measurement.
   */
  maxTrianglesPerScene: 12_000,
  /** Joints in one skinned model (`MODEL` version 3). A skeleton is never truncated to fit. */
  maxSkinJoints: 128,
  /** Aggregate skeleton budget of one scene: skinned objects and their joints summed. Each object owns a bone texture. */
  maxSkinnedObjectsPerScene: 8,
  maxSkinJointsPerScene: 256,
  /** Clips a skinned model may carry, and the largest clip start offset (ms) and speed (milli-x). */
  maxClipsPerModel: 64,
  maxClipOffsetMs: 600_000,
  maxClipSpeedMilli: 4000,
  /** Declared triangles of `MODEL` version 2 objects in one scene. Only the GPU adapter draws them (ADR 0068). */
  maxGpuModelTriangles: 500_000,
  /** Position and camera coordinates: +/-100 m. */
  coord: 100_000_000,
  /** Any size or radius: more than 0 and at most 50 m. */
  size: 50_000_000,
  /** Reach of any object from the world origin after parent transforms: 1 km. */
  worldExtent: 1_000_000_000,
  scaleMin: 10,
  scaleMax: 10_000,
  /** Camera field of view 15..90 degrees, in tenths. */
  fovMin: 150,
  fovMax: 900,
  /** Orthographic span 0.1..100 m. */
  spanMin: 100_000,
  spanMax: 100_000_000,
  /** Spin rate +/-3000 RPM, in milli-RPM. */
  rpm: 3_000_000,
  /** Largest orbit in one track: 3600 degrees, in tenths. */
  orbitTenths: 36_000,
  /** Rotation of an object's baseline pose: +/-3600 degrees, in tenths. */
  rotationTenths: 36_000,
} as const;

/** Camera used when a scene declares none: eye (5, 4, 8) m, target the origin, 45 degrees, span 8 m. */
export const SPATIAL_DEFAULT_CAMERA = {
  projection: SpatialProjection.PERSPECTIVE,
  eye: [5_000_000, 4_000_000, 8_000_000],
  target: [0, 0, 0],
  fovTenths: 450,
  spanUm: 8_000_000,
} as const;

/** Mesh resolutions that are fixed by a generator, shared so the cost estimate and the builder agree. */
export const SPATIAL_RESOLUTION = {
  turbineHubSegments: 24,
  helixRadialSegments: 8,
  ballSphereLon: 12,
  ballSphereLat: 6,
  ballBondSegments: 8,
  /** Points sampled along each flank of a gear tooth, root to tip. */
  gearFlankPoints: 4,
} as const;

export interface GeneratorCost {
  /** Declared triangles only the GPU adapter draws (`MODEL` version 2). */
  gpuTriangles?: number; triangles: number; instances: number }

export interface GeneratorSpec {
  readonly id: number;
  readonly name: string;
  readonly version: number;
  /** Named parts the generator builds; documentation today (VSI/1 cannot target a child yet). */
  readonly children: readonly string[];
  /** A problem with the positional integer parameters, or null when they are valid. */
  check(p: readonly number[]): string | null;
  /** Upper bound on the work, from validated parameters only, before anything is allocated. */
  cost(p: readonly number[]): GeneratorCost;
  /** Upper bound on how far any part reaches from the object's own origin, in micrometres. */
  radius(p: readonly number[]): number;
}

const L = SPATIAL_LIMITS;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const inRange = (v: unknown, lo: number, hi: number): v is number => isInt(v) && v >= lo && v <= hi;
const size = (v: unknown): v is number => inRange(v, 1, L.size);

/** Triangles of a UV sphere with `lon` segments round and `lat` rings pole to pole. */
export const sphereTriangles = (lon: number, lat: number): number => 2 * lon * (lat - 1);
/** Triangles of a capped cylinder with `s` sides. */
export const cylinderTriangles = (s: number): number => 4 * s - 4;
/** Ring count of a sphere given its longitude segments. */
export const sphereRings = (segments: number): number => Math.max(2, Math.ceil(segments / 2));

const exact = (n: number, p: readonly number[]): string | null => (p.length === n ? null : `needs exactly ${n} values, got ${p.length}`);

/** `[x, y]` pairs of a simple polygon, exact in integers: no self-crossing, no repeated vertex, non-zero area. */
export function simplePolygonProblem(points: readonly (readonly [number, number])[]): string | null {
  const n = points.length;
  if (n < 3) return 'a polygon needs at least 3 points';
  const pt = (i: number): readonly [number, number] => points[((i % n) + n) % n]!;
  let maxAbs = 0;
  for (const [x, y] of points) maxAbs = Math.max(maxAbs, Math.abs(x), Math.abs(y));
  // Orientation sign, exact. Up to 2e7 a cross product stays under 2^53, so plain doubles are exact; beyond
  // that (coordinates reach 5e7, products 1e16) BigInt keeps it exact. Edge cases are never decided by rounding.
  const wide = maxAbs > 20_000_000;
  const cross = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number | bigint =>
    wide
      ? BigInt(b[0] - a[0]) * BigInt(c[1] - a[1]) - BigInt(b[1] - a[1]) * BigInt(c[0] - a[0])
      : (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const sign = (v: number | bigint): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const onSegment = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): boolean =>
    Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
  const intersect = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]): boolean => {
    const d1 = sign(cross(a, b, c)), d2 = sign(cross(a, b, d)), d3 = sign(cross(c, d, a)), d4 = sign(cross(c, d, b));
    // A proper crossing, or any endpoint of one segment lying on the other (touching also breaks "simple").
    if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    return (d1 === 0 && onSegment(a, b, c)) || (d2 === 0 && onSegment(a, b, d)) || (d3 === 0 && onSegment(c, d, a)) || (d4 === 0 && onSegment(c, d, b));
  };
  for (let i = 0; i < n; i++) {
    if (pt(i)[0] === pt(i + 1)[0] && pt(i)[1] === pt(i + 1)[1]) return `points ${i} and ${(i + 1) % n} are the same point`;
  }
  let area2 = 0n;
  for (let i = 0; i < n; i++) area2 += BigInt(pt(i)[0]) * BigInt(pt(i + 1)[1]) - BigInt(pt(i + 1)[0]) * BigInt(pt(i)[1]);
  if (area2 === 0n) return 'the polygon has no area';
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) {
        // Neighbouring edges share exactly one endpoint; folding straight back on themselves overlaps.
        const [a, b, c] = j === i + 1 ? [pt(i), pt(j), pt(j + 1)] : [pt(j), pt(i), pt(i + 1)];
        if (sign(cross(a, b, c)) === 0 && ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0)) return `the edges at point ${j === i + 1 ? j : i} fold back on themselves`;
        continue;
      }
      if (intersect(pt(i), pt(i + 1), pt(j), pt(j + 1))) return `edges ${i} and ${j} cross`;
    }
  }
  return null;
}

const dist = (x: number, y: number, z: number): number => Math.ceil(Math.sqrt(x * x + y * y + z * z));

function pairs(p: readonly number[], from: number, count: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) out.push([p[from + 2 * i]!, p[from + 2 * i + 1]!]);
  return out;
}

const BOX_SPEC: GeneratorSpec = {
  id: SpatialGenerator.BOX, name: 'BOX', version: 1, children: [],
  check: (p) => exact(3, p) ?? (p.every(size) ? null : 'width, height and depth must be 1..50 m (in micrometres)'),
  cost: () => ({ triangles: 12, instances: 1 }),
  radius: (p) => dist(p[0]! / 2, p[1]! / 2, p[2]! / 2),
};

const SPHERE_SPEC: GeneratorSpec = {
  id: SpatialGenerator.SPHERE, name: 'SPHERE', version: 1, children: [],
  check: (p) => exact(2, p) ?? (!size(p[0]) ? 'radius must be 1..50 m' : !inRange(p[1], 3, 128) ? 'segments must be 3..128' : null),
  cost: (p) => ({ triangles: sphereTriangles(p[1]!, sphereRings(p[1]!)), instances: 1 }),
  radius: (p) => p[0]!,
};

const CYLINDER_SPEC: GeneratorSpec = {
  id: SpatialGenerator.CYLINDER, name: 'CYLINDER', version: 1, children: [],
  check: (p) => exact(3, p) ?? (!size(p[0]) ? 'radius must be 1..50 m' : !size(p[1]) ? 'height must be 1..50 m' : !inRange(p[2], 3, 128) ? 'segments must be 3..128' : null),
  cost: (p) => ({ triangles: cylinderTriangles(p[2]!), instances: 1 }),
  radius: (p) => dist(p[0]!, p[1]! / 2, 0),
};

/** `[depth, n, x0, y0, ...]`: a simple closed polygon in the XY plane, extruded along Z about the origin. */
const EXTRUDE_SPEC: GeneratorSpec = {
  id: SpatialGenerator.EXTRUDE, name: 'EXTRUDE', version: 1, children: [],
  check(p) {
    if (!size(p[0])) return 'depth must be 1..50 m';
    const n = p[1];
    if (!inRange(n, 3, 128)) return 'a polygon has 3..128 points';
    if (p.length !== 2 + 2 * n) return `needs ${2 + 2 * n} values for ${n} points, got ${p.length}`;
    for (let i = 2; i < p.length; i++) if (!inRange(p[i], -L.size, L.size)) return 'point coordinates must be within 50 m';
    return simplePolygonProblem(pairs(p, 2, n));
  },
  cost: (p) => ({ triangles: 2 * (p[1]! - 2) + 2 * p[1]!, instances: 1 }),
  radius: (p) => {
    let r = 0;
    for (const [x, y] of pairs(p, 2, p[1]!)) r = Math.max(r, dist(x, y, p[0]! / 2));
    return r;
  },
};

/** `[radius, radialSegments, n, x0, y0, z0, ...]`: a tube swept along a polyline. */
const TUBE_SPEC: GeneratorSpec = {
  id: SpatialGenerator.TUBE, name: 'TUBE', version: 1, children: [],
  check(p) {
    if (!size(p[0])) return 'radius must be 1..50 m';
    if (!inRange(p[1], 3, 128)) return 'radial segments must be 3..128';
    const n = p[2];
    if (!inRange(n, 2, 128)) return 'a tube needs 2..128 points';
    if (p.length !== 3 + 3 * n) return `needs ${3 + 3 * n} values for ${n} points, got ${p.length}`;
    for (let i = 3; i < p.length; i++) if (!inRange(p[i], -L.size, L.size)) return 'point coordinates must be within 50 m';
    for (let i = 1; i < n; i++) {
      const o = 3 + 3 * i;
      if (p[o] === p[o - 3] && p[o + 1] === p[o - 2] && p[o + 2] === p[o - 1]) return `points ${i - 1} and ${i} are the same point (a zero-length span)`;
    }
    for (let i = 1; i < n - 1; i++) {
      const o = 3 + 3 * i;
      const ax = p[o]! - p[o - 3]!, ay = p[o + 1]! - p[o - 2]!, az = p[o + 2]! - p[o - 1]!;
      const bx = p[o + 3]! - p[o]!, by = p[o + 4]! - p[o + 1]!, bz = p[o + 5]! - p[o + 2]!;
      // Doubling straight back has no direction to sweep along.
      if (ax * by - ay * bx === 0 && ay * bz - az * by === 0 && az * bx - ax * bz === 0 && ax * bx + ay * by + az * bz < 0) return `the tube doubles back on itself at point ${i}`;
    }
    return null;
  },
  cost: (p) => ({ triangles: 2 * p[1]! * (p[2]! - 1) + 2 * (p[1]! - 2), instances: 1 }),
  radius: (p) => {
    let r = 0;
    for (let i = 0; i < p[2]!; i++) r = Math.max(r, dist(p[3 + 3 * i]!, p[4 + 3 * i]!, p[5 + 3 * i]!));
    return r + p[0]!;
  },
};

/** `[radius, pitch, milliTurns, tubeRadius, segments]`: a helix about the Y axis, analytic and bounded. */
const HELIX_SPEC: GeneratorSpec = {
  id: SpatialGenerator.HELIX, name: 'HELIX', version: 1, children: [],
  check: (p) => exact(5, p)
    ?? (!size(p[0]) ? 'radius must be 1..50 m' : !size(p[1]) ? 'pitch must be 1..50 m' : !inRange(p[2], 1000, 20_000) ? 'turns must be 1..20 (in thousandths)'
      : !size(p[3]) ? 'tube radius must be 1..50 m' : !inRange(p[4], 8, 512) ? 'segments must be 8..512' : null),
  cost: (p) => ({ triangles: 2 * SPATIAL_RESOLUTION.helixRadialSegments * (p[4]! - 1) + 2 * (SPATIAL_RESOLUTION.helixRadialSegments - 2), instances: 1 }),
  radius: (p) => dist(p[0]! + p[3]!, (p[1]! * p[2]!) / 2000 + p[3]!, 0),
};

const RADIAL_KINDS: readonly number[] = [SpatialGenerator.BOX, SpatialGenerator.SPHERE, SpatialGenerator.CYLINDER];

/** `[kind, count, radius, axis, ...kindParams]`: `count` shared-geometry copies spaced round an axis (0 x, 1 y, 2 z). */
const RADIAL_SPEC: GeneratorSpec = {
  id: SpatialGenerator.RADIAL, name: 'RADIAL', version: 1, children: [],
  check(p) {
    const kind = p[0];
    if (!isInt(kind) || !RADIAL_KINDS.includes(kind)) return 'kind must be BOX, SPHERE or CYLINDER (no nesting)';
    if (!inRange(p[1], 1, 64)) return 'count must be 1..64';
    if (!inRange(p[2], 0, L.size)) return 'radius must be 0..50 m';
    if (!inRange(p[3], 0, 2)) return 'axis must be 0 (x), 1 (y) or 2 (z)';
    return SPATIAL_GENERATORS[kind]!.check(p.slice(4));
  },
  cost(p) {
    const proto = SPATIAL_GENERATORS[p[0]!]!.cost(p.slice(4));
    return { triangles: p[1]! * proto.triangles, instances: p[1]! };
  },
  radius: (p) => p[2]! + SPATIAL_GENERATORS[p[0]!]!.radius(p.slice(4)),
};

/**
 * `[teeth, module, depth]`: a spur gear with a sampled 20 degree involute profile in the XY plane, extruded along Z.
 * Pitch radius is module x teeth / 2, so two gears of one module mesh at a centre distance of module x (teeth1 + teeth2) / 2.
 * It is a drawing of a gear turning, not a design tool: see `docs/external-authoring/vsi1-reference.md` for what was checked.
 */
const GEAR_SPEC: GeneratorSpec = {
  id: SpatialGenerator.GEAR, name: 'GEAR', version: 1, children: [],
  check: (p) => exact(3, p)
    ?? (!inRange(p[0], 6, 80) ? 'teeth must be 6..80' : !size(p[1]) ? 'module must be 1..50 m' : !size(p[2]) ? 'depth must be 1..50 m'
      : p[1]! * (p[0]! + 2) / 2 > L.size ? 'the outer radius (module x (teeth + 2) / 2) must be within 50 m' : null),
  // Two flanks a tooth, each GEAR_FLANK points: an outline of 2 x flank x teeth points, and 4 triangles per outline point
  // (a fan triangle on each face and a two-triangle side quad).
  cost: (p) => ({ triangles: 4 * 2 * SPATIAL_RESOLUTION.gearFlankPoints * p[0]!, instances: 1 }),
  radius: (p) => dist((p[1]! * (p[0]! + 2)) / 2, p[2]! / 2, 0),
};

/** `[blades, radius, depth]`: a hub and `blades` tapered, pitched blades. A stylised rotor, not aerodynamics. */
const TURBINE_SPEC: GeneratorSpec = {
  id: SpatialGenerator.TURBINE, name: 'TURBINE', version: 1, children: ['rotor'],
  check: (p) => exact(3, p) ?? (!inRange(p[0], 1, 64) ? 'blades must be 1..64' : !size(p[1]) ? 'radius must be 1..50 m' : !size(p[2]) ? 'depth must be 1..50 m' : null),
  cost: (p) => ({
    triangles: cylinderTriangles(SPATIAL_RESOLUTION.turbineHubSegments) + 12 * p[0]!,
    instances: 1 + p[0]!,
  }),
  // Blades are pitched, so at the tip they stand a little proud of the hub's depth: allow a twentieth of the radius.
  radius: (p) => dist(p[1]!, p[2]! / 2 + p[1]! / 20, 0),
};

/** `[atoms, bonds, (x, y, z, r) per atom, (i, j) per bond]`: spheres and bonds from explicit coordinates. */
const BALL_STICK_SPEC: GeneratorSpec = {
  id: SpatialGenerator.BALL_STICK, name: 'BALL_STICK', version: 1, children: [],
  check(p) {
    const atoms = p[0], bonds = p[1];
    if (!inRange(atoms, 1, 64)) return 'atoms must be 1..64';
    if (!inRange(bonds, 0, 128)) return 'bonds must be 0..128';
    if (p.length !== 2 + 4 * atoms + 2 * bonds) return `needs ${2 + 4 * atoms + 2 * bonds} values for ${atoms} atoms and ${bonds} bonds, got ${p.length}`;
    for (let a = 0; a < atoms; a++) {
      const o = 2 + 4 * a;
      if (!inRange(p[o], -L.size, L.size) || !inRange(p[o + 1], -L.size, L.size) || !inRange(p[o + 2], -L.size, L.size)) return `atom ${a} must lie within 50 m`;
      if (!size(p[o + 3])) return `atom ${a} radius must be 1..50 m`;
    }
    const seen = new Set<number>();
    for (let b = 0; b < bonds; b++) {
      const i = p[2 + 4 * atoms + 2 * b]!, j = p[3 + 4 * atoms + 2 * b]!;
      if (!inRange(i, 0, atoms - 1) || !inRange(j, 0, atoms - 1)) return `bond ${b} names an atom that does not exist`;
      if (i === j) return `bond ${b} joins an atom to itself`;
      const key = Math.min(i, j) * 1000 + Math.max(i, j);
      if (seen.has(key)) return `bond ${b} repeats an earlier bond`;
      seen.add(key);
      const ax = p[2 + 4 * i]!, ay = p[3 + 4 * i]!, az = p[4 + 4 * i]!, bx = p[2 + 4 * j]!, by = p[3 + 4 * j]!, bz = p[4 + 4 * j]!;
      if (ax === bx && ay === by && az === bz) return `bond ${b} joins two atoms at the same place`;
    }
    return null;
  },
  cost: (p) => ({
    triangles: p[0]! * sphereTriangles(SPATIAL_RESOLUTION.ballSphereLon, SPATIAL_RESOLUTION.ballSphereLat) + p[1]! * cylinderTriangles(SPATIAL_RESOLUTION.ballBondSegments),
    instances: p[0]! + p[1]!,
  }),
  radius: (p) => {
    let r = 0;
    for (let a = 0; a < p[0]!; a++) r = Math.max(r, dist(p[2 + 4 * a]!, p[3 + 4 * a]!, p[4 + 4 * a]!) + p[5 + 4 * a]!);
    return r;
  },
};

const GROUP_SPEC: GeneratorSpec = {
  id: SpatialGenerator.GROUP, name: 'GROUP', version: 1, children: [],
  check: (p) => exact(0, p),
  cost: () => ({ triangles: 0, instances: 0 }),
  radius: () => 0,
};

/**
 * `[assetIndex, fitUm, triangles]`: a bounded GLB/glTF model from the lesson's asset table (kind MODEL). The model is scaled
 * uniformly so its largest dimension is `fitUm` and centred on the object's origin. `triangles` is the author's declared
 * count: it is the budget charged here, and the GPU adapter refuses a file with more. Only the GPU adapter draws it;
 * the SVG renderer shows a fitted box. The asset itself is checked by the validator (kind, hash, size) and by the loader.
 */
const MODEL_SPEC: GeneratorSpec = {
  id: SpatialGenerator.MODEL, name: 'MODEL', version: 1, children: [],
  check: (p) => exact(3, p) ?? (!inRange(p[0], 1, 128) ? 'asset must be a model asset index' : !size(p[1]) ? 'fit must be 1..50 m' : !inRange(p[2], 1, L.maxTrianglesPerScene) ? `triangles must be 1..${L.maxTrianglesPerScene}` : null),
  cost: (p) => ({ triangles: p[2]!, instances: 1 }),
  radius: (p) => p[1]!,
};

/**
 * `[index]`: one copy inside a parent RADIAL, as a target for focus, labels and highlight (capability `instance3d`).
 * It owns no mesh: its pose is that copy's pose, so it moves and spins with the ring.
 */
const INSTANCE_SPEC: GeneratorSpec = {
  id: SpatialGenerator.INSTANCE, name: 'INSTANCE', version: 1, children: [],
  check: (p) => exact(1, p) ?? (inRange(p[0], 0, 63) ? null : 'index must be 0..63'),
  cost: () => ({ triangles: 0, instances: 0 }),
  radius: () => 0,
};

/**
 * `MODEL` version 2 (capability `model3dpbr`, ADR 0068): the same parameters, but the GLB may carry embedded textures and be
 * up to 20 MB. Its triangles are charged to the GPU model budget, because the SVG renderer only ever draws a fitted box.
 */
const MODEL_PBR_SPEC: GeneratorSpec = {
  id: SpatialGenerator.MODEL, name: 'MODEL', version: 2, children: [],
  check: (p) => exact(3, p) ?? (!inRange(p[0], 1, 128) ? 'asset must be a model asset index' : !inRange(p[1], 1, 400_000_000) ? 'fit must be up to 400 m' : !inRange(p[2], 1, L.maxGpuModelTriangles) ? `triangles must be 1..${L.maxGpuModelTriangles}` : null),
  cost: (p) => ({ triangles: 12, instances: 1, gpuTriangles: p[2]! }),
  radius: (p) => p[1]!,
};

/**
 * `MODEL` version 3 (capability `skin3d`, ADR 0081): `[assetIndex, fitUm, triangles, joints]`. A GLB with one skin of at
 * most 128 joints, up to four influences per vertex, embedded textures and animation clips. `joints` is the declared
 * skeleton size; the loader refuses a file with a different count. Only the GPU adapter skins it; the vector board
 * shows a fitted box. Triangles are charged to the GPU model budget.
 */
const MODEL_SKINNED_SPEC: GeneratorSpec = {
  id: SpatialGenerator.MODEL, name: 'MODEL', version: 3, children: [],
  check: (p) => exact(4, p) ?? (!inRange(p[0], 1, 128) ? 'asset must be a model asset index' : !inRange(p[1], 1, 400_000_000) ? 'fit must be up to 400 m' : !inRange(p[2], 1, L.maxGpuModelTriangles) ? `triangles must be 1..${L.maxGpuModelTriangles}` : !inRange(p[3], 1, L.maxSkinJoints) ? `joints must be 1..${L.maxSkinJoints}` : null),
  cost: (p) => ({ triangles: 12, instances: 1, gpuTriangles: p[2]! }),
  radius: (p) => p[1]!,
};

/**
 * `MODEL` version 4 (capability `deformcache1`, ADR 0080): `[assetIndex, fitUm, triangles]` where the asset is a cached-deformation file
 * (kind DEFORM). The SVG renderer draws a fitted box; only the GPU adapter draws the deforming surface. Triangles are charged to the GPU budget.
 */
const MODEL_DEFORM_SPEC: GeneratorSpec = {
  id: SpatialGenerator.MODEL, name: 'MODEL', version: 4, children: [],
  check: (p) => exact(3, p) ?? (!inRange(p[0], 1, 128) ? 'asset must be a deformation cache asset index' : !size(p[1]) ? 'fit must be 1..50 m' : !inRange(p[2], 1, 4000) ? 'triangles must be 1..4000' : null),
  cost: (p) => ({ triangles: 12, instances: 1, gpuTriangles: p[2]! }),
  radius: (p) => p[1]!,
};

/** The registry. A generator is identified by (id, version); an unknown pair is refused, never guessed. */
export const SPATIAL_GENERATORS: Readonly<Record<number, GeneratorSpec>> = {
  [SpatialGenerator.GROUP]: GROUP_SPEC, [SpatialGenerator.BOX]: BOX_SPEC, [SpatialGenerator.SPHERE]: SPHERE_SPEC,
  [SpatialGenerator.CYLINDER]: CYLINDER_SPEC, [SpatialGenerator.EXTRUDE]: EXTRUDE_SPEC, [SpatialGenerator.TUBE]: TUBE_SPEC,
  [SpatialGenerator.HELIX]: HELIX_SPEC, [SpatialGenerator.RADIAL]: RADIAL_SPEC, [SpatialGenerator.GEAR]: GEAR_SPEC,
  [SpatialGenerator.TURBINE]: TURBINE_SPEC, [SpatialGenerator.BALL_STICK]: BALL_STICK_SPEC,
  [SpatialGenerator.MODEL]: MODEL_SPEC, [SpatialGenerator.INSTANCE]: INSTANCE_SPEC,
};

/** Look a generator up by id and version, or return undefined. */
export function spatialGenerator(id: unknown, version: unknown): GeneratorSpec | undefined {
  const spec = isInt(id) ? SPATIAL_GENERATORS[id] : undefined;
  if (spec?.id === SpatialGenerator.MODEL && version === MODEL_PBR_SPEC.version) return MODEL_PBR_SPEC;
  if (spec?.id === SpatialGenerator.MODEL && version === MODEL_SKINNED_SPEC.version) return MODEL_SKINNED_SPEC;
  if (spec?.id === SpatialGenerator.MODEL && version === MODEL_DEFORM_SPEC.version) return MODEL_DEFORM_SPEC;
  return spec !== undefined && spec.version === version ? spec : undefined;
}

/** The ordered positional parameter shapes of `SPATIAL_TRACK`, per operation. */
export const SPATIAL_TRACK_PARAMS: Readonly<Record<number, number>> = {
  [SpatialTrackOp.CAMERA_MOVE]: 7, [SpatialTrackOp.CAMERA_FOCUS]: 9,
  [SpatialTrackOp.LABEL_PLACE]: 5, [SpatialTrackOp.CUT]: 5, [SpatialTrackOp.ROTATE]: 3, [SpatialTrackOp.CRANK]: 8, [SpatialTrackOp.CLIP]: 4,
  [SpatialTrackOp.SPIN]: 4, [SpatialTrackOp.MOVE]: 3, [SpatialTrackOp.ORBIT]: 4, [SpatialTrackOp.SHOW]: 0, [SpatialTrackOp.HIDE]: 0,
};
