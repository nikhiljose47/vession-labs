import {
  SPATIAL_LIMITS, SPATIAL_RESOLUTION, SPATIAL_UNITS, SpatialGenerator, spatialGenerator, sphereRings, VessionError,
} from '@vession/protocol';
import {
  add, cross, dot, length, normalize, quatFromAxisAngle, quatFromTo, quatMul, quatRotate, scale, sub,
  type Quat, type Vec3,
} from './math.js';

/**
 * Procedural meshes for the Pure 3D generators (protocol `spatial.ts` is the registry and the budget).
 *
 * A mesh is a flat list of triangles with their normals, in metres. Everything is a pure, deterministic
 * function of the integer wire parameters: no randomness, no clock, no input from outside. The budget is
 * checked from the parameters BEFORE any array is allocated, so a hostile lesson cannot ask for more than
 * `SPATIAL_LIMITS` allows. Geometry is shared: one mesh per parameter key is built once and every object,
 * or every copy inside a RADIAL or BALL_STICK, points at the same arrays.
 */

export interface SpatialMesh {
  triangles: number;
  /** 9 floats a triangle: three vertices of x, y, z. */
  positions: Float32Array;
  /** One unit normal per vertex, laid out like `positions`. */
  normals: Float32Array;
}

/** One placed copy of a mesh inside an object, in the object's own frame. */
export interface SpatialPart {
  mesh: SpatialMesh;
  position: Vec3;
  quaternion: Quat;
  scale: Vec3;
}

export interface SpatialBuild {
  parts: SpatialPart[];
  /** Triangles counting every instance; equal to the registry's cost estimate. */
  triangles: number;
  instances: number;
}

export type SpatialMeshCache = Map<string, SpatialBuild | SpatialMesh>;

const UM = 1 / SPATIAL_UNITS.LENGTH;
const TAU = Math.PI * 2;
const ONE: Vec3 = [1, 1, 1];
const NO_TURN: Quat = [0, 0, 0, 1];

class Builder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];

  /**
   * One triangle with an outward normal per vertex. The winding is chosen to agree with those normals, so a
   * generator only has to know which way a surface faces, never the order of its vertices.
   */
  tri(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3 = na, nc: Vec3 = na): void {
    const g = cross(sub(b, a), sub(c, a));
    if (dot(g, add(add(na, nb), nc)) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...na, ...nb, ...nc);
  }

  /** A flat quad (two triangles) facing `n`. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3): void {
    this.tri(a, b, c, n);
    this.tri(a, c, d, n);
  }

  build(): SpatialMesh {
    return { triangles: this.pos.length / 9, positions: Float32Array.from(this.pos), normals: Float32Array.from(this.nor) };
  }
}

/* ----------------------------------------------------------------- primitives */

function boxMesh(w: number, h: number, d: number): SpatialMesh {
  const b = new Builder();
  const x = w / 2, y = h / 2, z = d / 2;
  const v = (sx: number, sy: number, sz: number): Vec3 => [sx * x, sy * y, sz * z];
  b.quad(v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1), [1, 0, 0]);
  b.quad(v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1), v(-1, -1, 1), [-1, 0, 0]);
  b.quad(v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1), v(-1, 1, 1), [0, 1, 0]);
  b.quad(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1), [0, -1, 0]);
  b.quad(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1), [0, 0, 1]);
  b.quad(v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1), [0, 0, -1]);
  return b.build();
}

/** A UV sphere about the origin with its poles on the y axis. */
function sphereMesh(r: number, lon: number, lat: number): SpatialMesh {
  const b = new Builder();
  const n = (i: number, j: number): Vec3 => {
    const theta = (Math.PI * i) / lat, phi = (TAU * (j % lon)) / lon;
    return [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
  };
  const p = (i: number, j: number): Vec3 => scale(n(i, j), r);
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      if (i === 0) b.tri(p(0, j), p(1, j), p(1, j + 1), n(0, j), n(1, j), n(1, j + 1));
      else if (i === lat - 1) b.tri(p(i, j), p(i + 1, j), p(i, j + 1), n(i, j), n(i + 1, j), n(i, j + 1));
      else {
        b.tri(p(i, j), p(i + 1, j), p(i + 1, j + 1), n(i, j), n(i + 1, j), n(i + 1, j + 1));
        b.tri(p(i, j), p(i + 1, j + 1), p(i, j + 1), n(i, j), n(i + 1, j + 1), n(i, j + 1));
      }
    }
  }
  return b.build();
}

/** A capped cylinder about the y axis, from y = -h/2 to y = +h/2. */
function cylinderMesh(r: number, h: number, sides: number): SpatialMesh {
  const b = new Builder();
  const ring = (k: number, y: number): Vec3 => [r * Math.cos((TAU * (k % sides)) / sides), y, r * Math.sin((TAU * (k % sides)) / sides)];
  const out = (k: number): Vec3 => [Math.cos((TAU * (k % sides)) / sides), 0, Math.sin((TAU * (k % sides)) / sides)];
  for (let k = 0; k < sides; k++) {
    const [a, c] = [ring(k, h / 2), ring(k, -h / 2)];
    const [d, e] = [ring(k + 1, h / 2), ring(k + 1, -h / 2)];
    b.tri(a, c, e, out(k), out(k), out(k + 1));
    b.tri(a, e, d, out(k), out(k + 1), out(k + 1));
  }
  // Caps are fans from the first rim vertex: sides - 2 triangles each, as the registry counts.
  for (let k = 1; k < sides - 1; k++) {
    b.tri(ring(0, h / 2), ring(k, h / 2), ring(k + 1, h / 2), [0, 1, 0]);
    b.tri(ring(0, -h / 2), ring(k, -h / 2), ring(k + 1, -h / 2), [0, -1, 0]);
  }
  return b.build();
}

/* ------------------------------------------------------------ polygon extrusion */

/**
 * Triangulate a simple polygon by ear clipping: always n - 2 triangles, as the registry's cost counts.
 * A flat vertex (three collinear points) is removed as a zero-area triangle, so the count stays n - 2
 * and the outline is unchanged.
 */
function earClip(pts: readonly (readonly [number, number])[]): [number, number, number][] {
  const n = pts.length;
  let area2 = 0;
  for (let i = 0; i < n; i++) { const [a, c] = [pts[i]!, pts[(i + 1) % n]!]; area2 += a[0] * c[1] - c[0] * a[1]; }
  const order = Array.from({ length: n }, (_, i) => (area2 >= 0 ? i : n - 1 - i)); // counter-clockwise
  const cr = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: [number, number, number][] = [];
  while (order.length > 3) {
    let at = -1;
    for (let i = 0; i < order.length && at < 0; i++) {
      const [ia, ib, ic] = [order[(i + order.length - 1) % order.length]!, order[i]!, order[(i + 1) % order.length]!];
      const [a, bb, c] = [pts[ia]!, pts[ib]!, pts[ic]!];
      const turn = cr(a, bb, c);
      if (turn < 0) continue; // reflex: never an ear
      const blocked = turn > 0 && order.some((k) => k !== ia && k !== ib && k !== ic
        && cr(a, bb, pts[k]!) >= 0 && cr(bb, c, pts[k]!) >= 0 && cr(c, a, pts[k]!) >= 0);
      if (!blocked) at = i;
    }
    // A validated simple polygon always has an ear. Should rounding ever hide it, give up one vertex anyway,
    // so the loop ends and the triangle count still matches.
    if (at < 0) at = 0;
    const [ia, ib, ic] = [order[(at + order.length - 1) % order.length]!, order[at]!, order[(at + 1) % order.length]!];
    out.push([ia, ib, ic]);
    order.splice(at, 1);
  }
  out.push([order[0]!, order[1]!, order[2]!]);
  return out;
}

/**
 * A polygon in the XY plane extruded along Z over [-depth/2, +depth/2]. `pts` and `depth` are in the same
 * unit, and `unit` converts that unit to metres (micrometres for the EXTRUDE generator, 1 for metres).
 */
function extrudeMesh(pts: readonly (readonly [number, number])[], depth: number, unit: number): SpatialMesh {
  const b = new Builder();
  const half = (depth / 2) * unit;
  const at = (i: number, z: number): Vec3 => [pts[i]![0] * unit, pts[i]![1] * unit, z];
  for (const [i, j, k] of earClip(pts)) {
    b.tri(at(i, half), at(j, half), at(k, half), [0, 0, 1]);
    b.tri(at(i, -half), at(j, -half), at(k, -half), [0, 0, -1]);
  }
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) { const [a, c] = [pts[i]!, pts[(i + 1) % pts.length]!]; area2 += a[0] * c[1] - c[0] * a[1]; }
  // Outward is to the right of a counter-clockwise edge and to the left of a clockwise one.
  const sign = area2 >= 0 ? 1 : -1;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const [ex, ey] = [pts[j]![0] - pts[i]![0], pts[j]![1] - pts[i]![1]];
    const len = Math.hypot(ex, ey) || 1; // a zero-length edge (a degenerate size) must not make a NaN normal
    b.quad(at(i, half), at(j, half), at(j, -half), at(i, -half), [(sign * ey) / len, (-sign * ex) / len, 0]);
  }
  return b.build();
}

/* ------------------------------------------------------------------- tubes */

/** A tube of radius r swept along a polyline, with a parallel-transported frame so it never twists. */
function tubeMesh(path: readonly Vec3[], r: number, sides: number): SpatialMesh {
  const b = new Builder();
  const n = path.length;
  const tangent = (i: number): Vec3 => {
    const before = i > 0 ? normalize(sub(path[i]!, path[i - 1]!)) : null;
    const after = i < n - 1 ? normalize(sub(path[i + 1]!, path[i]!)) : null;
    if (!before) return after!;
    if (!after) return before;
    const mid = normalize(add(before, after));
    return length(mid) < 1e-9 ? before : mid;
  };
  const rings: { centre: Vec3; dirs: Vec3[] }[] = [];
  let normal: Vec3 = [0, 0, 0];
  let previous: Vec3 = tangent(0);
  for (let i = 0; i < n; i++) {
    const t = tangent(i);
    if (i === 0) {
      const helper: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      normal = normalize(cross(helper, t));
    } else {
      normal = normalize(quatRotate(quatFromTo(previous, t), normal));
    }
    previous = t;
    const binormal = cross(t, normal);
    rings.push({
      centre: path[i]!,
      dirs: Array.from({ length: sides }, (_, k) => add(scale(normal, Math.cos((TAU * k) / sides)), scale(binormal, Math.sin((TAU * k) / sides)))),
    });
  }
  const pt = (i: number, k: number): Vec3 => add(rings[i]!.centre, scale(rings[i]!.dirs[k % sides]!, r));
  const dir = (i: number, k: number): Vec3 => rings[i]!.dirs[k % sides]!;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sides; k++) {
      b.tri(pt(i, k), pt(i + 1, k), pt(i + 1, k + 1), dir(i, k), dir(i + 1, k), dir(i + 1, k + 1));
      b.tri(pt(i, k), pt(i + 1, k + 1), pt(i, k + 1), dir(i, k), dir(i + 1, k + 1), dir(i, k + 1));
    }
  }
  const [first, last] = [tangent(0), tangent(n - 1)];
  for (let k = 1; k < sides - 1; k++) {
    b.tri(pt(0, 0), pt(0, k), pt(0, k + 1), scale(first, -1));
    b.tri(pt(n - 1, 0), pt(n - 1, k), pt(n - 1, k + 1), last);
  }
  return b.build();
}

/* ------------------------------------------------------------------- gears */

/** Standard full-depth spur gear: 20 degree pressure angle, addendum 1 module, dedendum 1.25 modules. */
const GEAR_PRESSURE = (20 * Math.PI) / 180;
const GEAR_ADDENDUM = 1;
const GEAR_DEDENDUM = 1.25;
/** Each tooth is this fraction of the circular pitch thinner than half, so a meshing pair has backlash. */
const GEAR_BACKLASH = 0.03;
/**
 * Below the base circle a tooth flares out to the root by this fraction of the pitch angle, as a real tooth root
 * does. It also keeps the flank off the exact radial line, where a fan from the centre would be zero-area.
 */
const GEAR_ROOT_FLARE = 0.02;
const involute = (alpha: number): number => Math.tan(alpha) - alpha;

/**
 * The outline of a spur gear in the XY plane, counter-clockwise, in metres and centred on the origin: a tooth
 * on the +x axis and `teeth` of them in all. Each flank is an involute of the base circle, sampled at
 * `SPATIAL_RESOLUTION.gearFlankPoints` radii from the root circle to the tip, with a radial line below the
 * base circle when the root lies under it. Sampling cuts inside the true curve, so a sampled tooth is never
 * thicker than the real one.
 *
 * A drawing of a gear turning, not a design tool: the root is a straight chord (no fillet) and the tip is
 * not rounded. Two gears of one module mesh at a centre distance of module x (teeth1 + teeth2) / 2, and when
 * the driven gear has an even tooth count it must also be turned half a pitch (180 / teeth degrees) about
 * its axis, because both gears have a tooth on +x.
 */
export function gearOutline(teeth: number, moduleM: number): [number, number][] {
  const rp = (moduleM * teeth) / 2;
  const rb = rp * Math.cos(GEAR_PRESSURE);
  const ra = rp + GEAR_ADDENDUM * moduleM;
  const rf = rp - GEAR_DEDENDUM * moduleM;
  // Half the angular thickness of a tooth at radius r (r >= rb): the thickness at the pitch circle, less the
  // involute's growth from the pitch circle out to r. Never allowed to reach a point, so the outline stays simple.
  const halfAt = (r: number): number => {
    const alpha = Math.acos(Math.min(1, rb / Math.max(r, rb)));
    const body = Math.max(((0.5 - GEAR_BACKLASH) * Math.PI) / teeth - (involute(alpha) - involute(GEAR_PRESSURE)), 1e-3);
    return r < rb ? body + (GEAR_ROOT_FLARE * TAU * (rb - r)) / (teeth * (rb - rf)) : body;
  };
  const n = SPATIAL_RESOLUTION.gearFlankPoints;
  const radii: number[] = [];
  if (rf < rb) {
    // Radial line from the root circle to the base circle, then the involute to the tip.
    radii.push(rf, rb);
    for (let k = 1; k < n - 2; k++) radii.push(rb + ((ra - rb) * k) / (n - 2));
    radii.push(ra);
  } else {
    for (let k = 0; k < n; k++) radii.push(rf + ((ra - rf) * k) / (n - 1));
  }
  const outline: [number, number][] = [];
  const polar = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
  for (let t = 0; t < teeth; t++) {
    const centre = (TAU * t) / teeth;
    for (const r of radii) outline.push(polar(r, centre - halfAt(r)));
    for (let k = radii.length - 1; k >= 0; k--) outline.push(polar(radii[k]!, centre + halfAt(radii[k]!)));
  }
  return outline;
}

/** A spur gear: its outline is star-shaped, so a fan from the centre triangulates it; extruded along Z. */
function gearMesh(teeth: number, moduleM: number, depthM: number): SpatialMesh {
  const b = new Builder();
  const outline = gearOutline(teeth, moduleM);
  const half = depthM / 2;
  const front = (i: number): Vec3 => [outline[i % outline.length]![0], outline[i % outline.length]![1], half];
  const back = (i: number): Vec3 => [outline[i % outline.length]![0], outline[i % outline.length]![1], -half];
  for (let i = 0; i < outline.length; i++) {
    b.tri([0, 0, half], front(i), front(i + 1), [0, 0, 1]);
    b.tri([0, 0, -half], back(i), back(i + 1), [0, 0, -1]);
    const [ex, ey] = [outline[(i + 1) % outline.length]![0] - outline[i]![0], outline[(i + 1) % outline.length]![1] - outline[i]![1]];
    const len = Math.hypot(ex, ey) || 1;
    b.quad(front(i), front(i + 1), back(i + 1), back(i), [ey / len, -ex / len, 0]); // outline runs counter-clockwise
  }
  return b.build();
}

/* ----------------------------------------------------------- the registry map */

const rotX = (a: number): Quat => quatFromAxisAngle([1, 0, 0], a);
const rotZ = (a: number): Quat => quatFromAxisAngle([0, 0, 1], a);

const single = (mesh: SpatialMesh): SpatialBuild => ({
  parts: [{ mesh, position: [0, 0, 0], quaternion: NO_TURN, scale: ONE }], triangles: mesh.triangles, instances: 1,
});

const totalOf = (parts: SpatialPart[]): SpatialBuild => ({
  parts, triangles: parts.reduce((n, part) => n + part.mesh.triangles, 0), instances: parts.length,
});

/** The ring axis and the in-plane direction a RADIAL copy sits along: x and z rings use x, a y ring uses x, an x ring uses y. */
const RADIAL_AXES: readonly { axis: Vec3; outward: Vec3 }[] = [
  { axis: [1, 0, 0], outward: [0, 1, 0] },
  { axis: [0, 1, 0], outward: [1, 0, 0] },
  { axis: [0, 0, 1], outward: [1, 0, 0] },
];

/**
 * Build the parts of one spatial object from its generator id, version and integer parameters.
 *
 * Refuses an unknown generator or version, parameters the registry rejects, and anything over budget, all
 * before allocating. `cache` shares geometry between objects with equal parameters.
 */
export function buildSpatialMesh(generator: number, version: number, params: readonly number[], cache: SpatialMeshCache = new Map()): SpatialBuild {
  const spec = spatialGenerator(generator, version);
  if (!spec) throw new VessionError('REFERENCE_INVALID', '', `unknown spatial generator ${generator} version ${version}`);
  const problem = spec.check(params);
  if (problem) throw new VessionError('SEMANTIC_INVALID', '', `${spec.name}: ${problem}`);
  const cost = spec.cost(params);
  if (cost.triangles > SPATIAL_LIMITS.maxTrianglesPerScene || cost.instances > SPATIAL_LIMITS.maxInstancesPerScene) {
    throw new VessionError('LIMIT_EXCEEDED', '', `${spec.name} needs ${cost.triangles} triangles and ${cost.instances} instances, over the scene budget`);
  }

  const key = `${generator}.${version}:${params.join(',')}`;
  const hit = cache.get(key) as SpatialBuild | undefined;
  if (hit) return hit;
  const proto = <T extends SpatialMesh>(k: string, make: () => T): T => {
    const cached = cache.get(`proto:${k}`) as T | undefined;
    if (cached) return cached;
    const made = make();
    cache.set(`proto:${k}`, made);
    return made;
  };

  const p = params;
  let build: SpatialBuild;
  switch (generator) {
    case SpatialGenerator.GROUP: case SpatialGenerator.INSTANCE: build = { parts: [], triangles: 0, instances: 0 }; break;
    case SpatialGenerator.BOX: build = single(boxMesh(p[0]! * UM, p[1]! * UM, p[2]! * UM)); break;
    case SpatialGenerator.SPHERE: build = single(sphereMesh(p[0]! * UM, p[1]!, sphereRings(p[1]!))); break;
    case SpatialGenerator.CYLINDER: build = single(cylinderMesh(p[0]! * UM, p[1]! * UM, p[2]!)); break;
    case SpatialGenerator.EXTRUDE: {
      const pts = Array.from({ length: p[1]! }, (_, i): [number, number] => [p[2 + 2 * i]!, p[3 + 2 * i]!]);
      build = single(extrudeMesh(pts, p[0]!, UM));
      break;
    }
    case SpatialGenerator.TUBE: {
      const path = Array.from({ length: p[2]! }, (_, i): Vec3 => [p[3 + 3 * i]! * UM, p[4 + 3 * i]! * UM, p[5 + 3 * i]! * UM]);
      build = single(tubeMesh(path, p[0]! * UM, p[1]!));
      break;
    }
    case SpatialGenerator.HELIX: {
      const [r, pitch, milliTurns, tube, segments] = [p[0]! * UM, p[1]! * UM, p[2]! / 1000, p[3]! * UM, p[4]!];
      const path = Array.from({ length: segments }, (_, i): Vec3 => {
        const t = (milliTurns * TAU * i) / (segments - 1);
        return [r * Math.cos(t), (pitch * t) / TAU - (pitch * milliTurns) / 2, -r * Math.sin(t)]; // -z: right-handed about +Y
      });
      build = single(tubeMesh(path, tube, SPATIAL_RESOLUTION.helixRadialSegments));
      break;
    }
    case SpatialGenerator.RADIAL: {
      const [kind, count, radius, axisIndex] = [p[0]!, p[1]!, p[2]! * UM, p[3]!];
      const inner = buildSpatialMesh(kind, 1, p.slice(4), cache).parts[0]!;
      const { axis, outward } = RADIAL_AXES[axisIndex]!;
      const parts: SpatialPart[] = [];
      for (let i = 0; i < count; i++) {
        const turn = quatFromAxisAngle(axis, (TAU * i) / count);
        parts.push({ mesh: inner.mesh, position: quatRotate(turn, scale(outward, radius)), quaternion: turn, scale: ONE });
      }
      build = totalOf(parts);
      break;
    }
    case SpatialGenerator.GEAR: build = single(gearMesh(p[0]!, p[1]! * UM, p[2]! * UM)); break;
    case SpatialGenerator.TURBINE: {
      const [blades, radius, depth] = [p[0]!, p[1]! * UM, p[2]! * UM];
      const hubR = 0.15 * radius;
      const hub = proto(`hub:${hubR}:${depth}`, () => cylinderMesh(hubR, depth, SPATIAL_RESOLUTION.turbineHubSegments));
      // Adjacent blade roots must not overlap on the hub circle, so the root is at most 90% of its arc.
      const root = Math.min(0.35 * radius, (0.9 * TAU * hubR) / blades);
      const tip = 0.6 * root;
      const blade = proto(`blade:${radius}:${depth}:${blades}`, () => extrudeMesh(
        [[hubR, -root / 2], [radius, -tip / 2], [radius, tip / 2], [hubR, root / 2]], 0.2 * depth, 1,
      ));
      // The hub is a Y-axis cylinder turned to lie along Z, the turbine's spin axis.
      const parts: SpatialPart[] = [{ mesh: hub, position: [0, 0, 0], quaternion: rotX(Math.PI / 2), scale: ONE }];
      for (let i = 0; i < blades; i++) {
        parts.push({ mesh: blade, position: [0, 0, 0], quaternion: quatMul(rotZ((TAU * i) / blades), rotX(Math.PI / 7)), scale: ONE });
      }
      build = totalOf(parts);
      break;
    }
    case SpatialGenerator.BALL_STICK: {
      const [atoms, bonds] = [p[0]!, p[1]!];
      const sphere = proto('ball', () => sphereMesh(1, SPATIAL_RESOLUTION.ballSphereLon, SPATIAL_RESOLUTION.ballSphereLat));
      const stick = proto('stick', () => cylinderMesh(1, 1, SPATIAL_RESOLUTION.ballBondSegments));
      const parts: SpatialPart[] = [];
      const at = (a: number): { pos: Vec3; r: number } => ({
        pos: [p[2 + 4 * a]! * UM, p[3 + 4 * a]! * UM, p[4 + 4 * a]! * UM], r: p[5 + 4 * a]! * UM,
      });
      for (let a = 0; a < atoms; a++) parts.push({ mesh: sphere, position: at(a).pos, quaternion: NO_TURN, scale: [at(a).r, at(a).r, at(a).r] });
      for (let k = 0; k < bonds; k++) {
        const [i, j] = [p[2 + 4 * atoms + 2 * k]!, p[3 + 4 * atoms + 2 * k]!];
        const [from, to] = [at(i), at(j)];
        const along = sub(to.pos, from.pos);
        const len = length(along);
        const radius = 0.2 * Math.min(from.r, to.r);
        parts.push({ mesh: stick, position: scale(add(from.pos, to.pos), 0.5), quaternion: quatFromTo([0, 1, 0], normalize(along)), scale: [radius, len, radius] });
      }
      build = totalOf(parts);
      break;
    }
    // The model itself is drawn by the GPU adapter; the vector renderer shows its fitted bounding cube.
    case SpatialGenerator.MODEL: build = { ...single(boxMesh(p[1]! * UM, p[1]! * UM, p[1]! * UM)), triangles: 12 }; break;
    default: throw new VessionError('REFERENCE_INVALID', '', `spatial generator ${generator} has no builder`);
  }
  cache.set(key, build);
  return build;
}
