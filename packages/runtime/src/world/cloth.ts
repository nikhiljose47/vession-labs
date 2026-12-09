/** I09 — bounded in-house cloth adapter (experimental). A deterministic fixed-step `DeformableAdapter` behind the F04/F05 world contract:
 *  no clock, no RAF, no DOM, no dependency; reached only through `@vession/runtime/world`, never the runtime barrel.
 *
 *  Declared validity (do not exceed): a rectangular grid of point masses (<= 32 x 32) with structural, shear and optional skip-one bending
 *  distance constraints; pins (kinematic anchors); static planes and spheres/capsules that may be moved by the host. NOT arbitrary soft tissue,
 *  no tearing, no volumetric FEM, no self-collision (deferred: it needs a proven spatial index), no cloth-to-collider reaction (no C->A impulses).
 *  Not a material measurement: presets are illustrative. Units: SI (m, kg, s); +y up.
 *
 *  Integrator: XPBD with small steps. One coordinator step (dt) = `substeps` equal substeps of h = dt/substeps. Per substep: pin/collider targets are
 *  interpolated linearly across the step; free nodes get v += g h, v *= max(0, 1 - damping h), speed clamp, x* = x + h v; then `iterations`
 *  Gauss-Seidel passes over constraints in fixed index order. Distance constraint C = |xi - xj| - L0 with compliance alpha (m/N):
 *  alpha~ = alpha / h^2 (dt^2 scaling), d lambda = (-C - alpha~ lambda) / (wi + wj + alpha~), lambda is zeroed at the start of EVERY substep
 *  (so it is never part of a snapshot). Collisions are then projected in stable order (collider id, node index) with position-level Coulomb friction
 *  on the motion relative to the collider; velocities are (x - x_prev) / h. */
import { WORLD_CONVENTION, IDENTITY, rotate } from './coordinator.js';
import { ADAPTER_INTERFACE_VERSION, MAX_COORD, AdapterUnavailable, type AdapterSnapshot, type ConstraintIntent, type DeformableAdapter, type FamilyDescriptor, type FrameOutput, type QualityRequest, type WorldState } from './contract.js';
import { encodeDeformCache, type DeformCache, type DeformHeader, VDC_LIMITS } from '../deform/format.js';

export const CLOTH_SOLVER_VERSION = 2; // 2: the stretch safeguard aims inside the cap (ADR 0124)
/** Budgets chosen for the Intermediate demo (24 x 24 = 576 nodes). They are bounds, not a device guarantee: measure per device. */
export const CLOTH_LIMITS = { maxGrid: 32, maxNodes: 1024, maxConstraints: 8192, maxColliders: 16, maxPins: 64, maxSubsteps: 8, maxIterations: 16, maxSpeed: 50 } as const;
type V3 = [number, number, number];
const ID_RE = /^[\w-]{1,40}$/;
const MESH_RE = /^[\w.@:-]{1,80}$/;

/** compliance in m/N (inverse edge stiffness), density in kg/m2, damping in 1/s, friction is dimensionless. Illustrative values, not measured fabrics. */
export interface ClothMaterial { density: number; stretchCompliance: number; bendCompliance: number; damping: number; friction: number }
export const CLOTH_MATERIALS: Readonly<Record<string, ClothMaterial>> = {
  cotton: { density: 0.15, stretchCompliance: 2e-5, bendCompliance: 2e-3, damping: 0.8, friction: 0.6 },
  silk: { density: 0.05, stretchCompliance: 1e-5, bendCompliance: 8e-3, damping: 0.4, friction: 0.3 },
  canvas: { density: 0.4, stretchCompliance: 5e-6, bendCompliance: 5e-4, damping: 1.2, friction: 0.7 },
  // AD09 (KAI starting values): visual tuning, not measured material properties.
  'elastic-fabric': { density: 0.25, stretchCompliance: 5e-4, bendCompliance: 5e-3, damping: 1.5, friction: 0.45 },
  rubber: { density: 1.2, stretchCompliance: 2e-4, bendCompliance: 2e-3, damping: 2.5, friction: 0.8 },
};
/** Presets only a version 2 spec may name. */
export const CLOTH_V2_MATERIALS: readonly string[] = ['elastic-fabric', 'rubber'];
/** Hard cap on edge length / rest length per preset (version 2 specs). A solver safeguard, not a material limit. */
export const CLOTH_STRETCH_CAPS: Readonly<Record<string, number>> = { cotton: 1.1, silk: 1.12, canvas: 1.05, 'elastic-fabric': 1.5, rubber: 1.8 };
/** Penetration target in metres: 5 mm at metre scale, proportionally less for a sheet smaller than 1 m. */
export const clothPenetrationTolerance = (width: number, depth: number): number => 0.005 * Math.min(1, Math.max(width, depth));
const CAP_PASSES = 8, CAP_EXTRA_ROUNDS = 30;
export interface ClothPinSpec {
  /** canonical short id; the world id is `${meshId}:${id}` */ id: string;
  /** rest-state location on the grid, 0..1 along width (u) and depth (v); snaps to the nearest node, so every quality variant keeps the same anchor */ u: number; v: number;
  /** canonical id of the A/B entity whose committed pose drives this pin (informational unless `coupling: 'world'`: then the coordinator supplies it as step input `<follow>.px|py|pz|qx|qy|qz|qw` and the pin goes to that pose plus `followOffset`, given in the followed frame; otherwise the host passes `pin.<id>.px|py|pz`) */ follow?: string; followOffset?: V3; pinned?: boolean;
}
export type ClothCollider =
  | { id: string; kind: 'plane'; point: V3; normal: V3; friction?: number }
  | { id: string; kind: 'sphere'; center: V3; radius: number; friction?: number; follow?: string; followOffset?: V3 }
  | { id: string; kind: 'capsule'; a: V3; b: V3; radius: number; friction?: number; follow?: string; followOffset?: V3 };
export interface ClothConfig {
  meshId: string; nx: number; ny: number; width: number; depth: number;
  /** world position of node (0,0); u runs along +x, v along +z, rest plane is horizontal */ origin: V3;
  material?: string | ClothMaterial; thickness?: number; pins?: ClothPinSpec[]; colliders?: ClothCollider[];
  gravity?: V3; fixedDt?: number; substeps?: number; iterations?: number; maxSpeed?: number; bending?: boolean;
  /** m/s a pin or movable collider may travel toward its commanded target (default 4): neither teleports, so grabbing a far target, re-pinning or a student moving the bar cannot snap the sheet in one step */ maxPinSpeed?: number;
  /** I11: 'world' = pins and movable colliders with a `follow` id are driven by committed poses from other adapters (translation only: a followed collider keeps its authored orientation); a missing pose stops the step with a diagnostic. Default 'scripted'. */
  coupling?: 'scripted' | 'world';
  /** Hard limit on structural and shear edge length / rest length (1.01..2). Absent: no limit, as before. */ maxStretch?: number;
}
export interface ClothStats { steps: number; /** deepest free node centre left inside a collider surface at the end of the last step (m) */ maxPenetration: number; /** max |edge length / rest length - 1| over structural edges now */ maxStretch: number; maxSpeed: number; /** max edge length / rest length - 1, counting only edges that are longer than rest */ maxElongation: number }
export interface ClothPinProxy { id: string; worldId: string; node: number; pinned: boolean; follow?: string; position: V3; target: V3 }
export interface ClothColliderProxy { id: string; kind: ClothCollider['kind']; mode: 'static' | 'movable'; point?: V3; normal?: V3; center?: V3; a?: V3; b?: V3; radius?: number }
export type ClothAdapter = DeformableAdapter & {
  sample(): { positions: Float32Array; normals: Float32Array };
  readonly indices: Uint16Array; readonly vertexCount: number; readonly meshId: string;
  /** Canonical ids this cloth reads from other adapters (pins and movable colliders with `follow`), sorted and unique. */ follows(): string[];
  stats(): ClothStats; pins(): ClothPinProxy[]; colliderProxies(): ClothColliderProxy[]; topologyDigest(): string;
};

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const fin3 = (v: readonly number[] | undefined): v is V3 => v !== undefined && v.length === 3 && v.every(fin) && v.every((x) => Math.abs(x) <= MAX_COORD);
const len3 = (v: V3): number => Math.hypot(v[0], v[1], v[2]);

/** Every problem with a configuration, found BEFORE anything is allocated. */
export function validateClothConfig(c: ClothConfig): string[] {
  const e: string[] = [];
  if (!MESH_RE.test(c.meshId)) e.push('bad meshId');
  const gridOk = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 2 && n <= CLOTH_LIMITS.maxGrid;
  if (!gridOk(c.nx) || !gridOk(c.ny)) return [...e, `nx and ny must be integers in 2..${CLOTH_LIMITS.maxGrid}`];
  if (c.nx * c.ny > CLOTH_LIMITS.maxNodes) return [...e, `more than ${CLOTH_LIMITS.maxNodes} nodes`];
  const nCons = (c.nx - 1) * c.ny + c.nx * (c.ny - 1) + 2 * (c.nx - 1) * (c.ny - 1) + (c.bending === false ? 0 : (c.nx - 2 > 0 ? (c.nx - 2) * c.ny : 0) + (c.ny - 2 > 0 ? c.nx * (c.ny - 2) : 0));
  if (nCons > CLOTH_LIMITS.maxConstraints) e.push(`more than ${CLOTH_LIMITS.maxConstraints} constraints`);
  if (!fin(c.width) || !fin(c.depth) || c.width <= 0 || c.depth <= 0 || c.width > 100 || c.depth > 100) e.push('width and depth must be finite and in (0, 100]');
  else if (Math.min(c.width / (c.nx - 1), c.depth / (c.ny - 1)) < 1e-4) e.push('degenerate cell size (< 0.1 mm)');
  if (!fin3(c.origin)) e.push('origin must be three finite numbers');
  if (c.gravity !== undefined && !fin3(c.gravity)) e.push('gravity must be three finite numbers');
  if (c.fixedDt !== undefined && !(fin(c.fixedDt) && c.fixedDt > 1e-4 && c.fixedDt <= 0.1)) e.push('fixedDt must be in (1e-4, 0.1]');
  if (c.substeps !== undefined && !(Number.isInteger(c.substeps) && c.substeps >= 1 && c.substeps <= CLOTH_LIMITS.maxSubsteps)) e.push(`substeps must be an integer in 1..${CLOTH_LIMITS.maxSubsteps}`);
  if (c.iterations !== undefined && !(Number.isInteger(c.iterations) && c.iterations >= 1 && c.iterations <= CLOTH_LIMITS.maxIterations)) e.push(`iterations must be an integer in 1..${CLOTH_LIMITS.maxIterations}`);
  if (c.maxSpeed !== undefined && !(fin(c.maxSpeed) && c.maxSpeed > 0 && c.maxSpeed <= CLOTH_LIMITS.maxSpeed)) e.push(`maxSpeed must be in (0, ${CLOTH_LIMITS.maxSpeed}]`);
  if (c.maxPinSpeed !== undefined && !(fin(c.maxPinSpeed) && c.maxPinSpeed > 0 && c.maxPinSpeed <= 50)) e.push('maxPinSpeed must be in (0, 50] m/s');
  if (c.coupling !== undefined && c.coupling !== 'scripted' && c.coupling !== 'world') e.push("coupling must be 'scripted' or 'world'");
  if (c.thickness !== undefined && !(fin(c.thickness) && c.thickness >= 0 && c.thickness <= 0.1)) e.push('thickness must be in 0..0.1 m');
  if (c.maxStretch !== undefined && !(fin(c.maxStretch) && c.maxStretch >= 1.01 && c.maxStretch <= 2)) e.push('maxStretch must be in 1.01..2');
  const m = typeof c.material === 'string' ? CLOTH_MATERIALS[c.material] : c.material ?? CLOTH_MATERIALS['cotton'];
  if (!m) e.push(`unknown material ${String(c.material).slice(0, 20)}`);
  else {
    if (!fin(m.density) || m.density <= 0 || m.density > 100) e.push('material density must be in (0, 100] kg/m2');
    if (!fin(m.stretchCompliance) || m.stretchCompliance < 0 || m.stretchCompliance > 1) e.push('stretchCompliance must be in 0..1 m/N');
    if (!fin(m.bendCompliance) || m.bendCompliance < 0 || m.bendCompliance > 10) e.push('bendCompliance must be in 0..10 m/N');
    if (!fin(m.damping) || m.damping < 0 || m.damping > 100) e.push('damping must be in 0..100 1/s');
    if (!fin(m.friction) || m.friction < 0 || m.friction > 5) e.push('friction must be in 0..5');
  }
  const pins = c.pins ?? []; const ids = new Set<string>(); const nodes = new Set<number>();
  if (pins.length > CLOTH_LIMITS.maxPins) e.push(`more than ${CLOTH_LIMITS.maxPins} pins`);
  for (const p of pins) {
    if (!ID_RE.test(p.id)) e.push(`bad pin id ${String(p.id).slice(0, 20)}`); else if (ids.has(p.id)) e.push(`duplicate id ${p.id}`); ids.add(p.id);
    if (!fin(p.u) || !fin(p.v) || p.u < 0 || p.u > 1 || p.v < 0 || p.v > 1) e.push(`${p.id}: u and v must be in 0..1`);
    else { const n = Math.round(p.v * (c.ny - 1)) * c.nx + Math.round(p.u * (c.nx - 1)); if (nodes.has(n)) e.push(`${p.id}: two pins snap to the same node`); nodes.add(n); }
    if (p.follow !== undefined && !MESH_RE.test(p.follow)) e.push(`${p.id}: bad follow id`);
    if (p.followOffset !== undefined && !fin3(p.followOffset)) e.push(`${p.id}: followOffset must be three finite numbers`);
  }
  const cols = c.colliders ?? [];
  if (cols.length > CLOTH_LIMITS.maxColliders) e.push(`more than ${CLOTH_LIMITS.maxColliders} colliders`);
  for (const k of cols) {
    if (!ID_RE.test(k.id)) e.push(`bad collider id ${String(k.id).slice(0, 20)}`); else if (ids.has(k.id)) e.push(`duplicate id ${k.id}`); ids.add(k.id);
    if (k.friction !== undefined && !(fin(k.friction) && k.friction >= 0 && k.friction <= 5)) e.push(`${k.id}: friction must be in 0..5`);
    const kf = k as { follow?: string; followOffset?: V3 };
    if (kf.follow !== undefined && (k.kind === 'plane' || !MESH_RE.test(kf.follow))) e.push(`${k.id}: follow needs a sphere or capsule and a canonical id`);
    if (kf.followOffset !== undefined && !fin3(kf.followOffset)) e.push(`${k.id}: followOffset must be three finite numbers`);
    if (k.kind === 'plane') { if (!fin3(k.point) || !fin3(k.normal) || len3(k.normal) < 1e-9) e.push(`${k.id}: plane needs a finite point and a non-zero normal`); }
    else if (k.kind === 'sphere') { if (!fin3(k.center) || !fin(k.radius) || k.radius <= 0 || k.radius > 1000) e.push(`${k.id}: sphere needs a finite centre and radius in (0, 1000]`); }
    else if (k.kind === 'capsule') { if (!fin3(k.a) || !fin3(k.b) || !fin(k.radius) || k.radius <= 0 || k.radius > 1000) e.push(`${k.id}: capsule needs finite endpoints and radius in (0, 1000]`); }
    else e.push(`${(k as { id: string }).id}: unsupported collider kind`);
  }
  return e;
}

/** FNV-1a over the triangle list: a cheap, synchronous topology digest (identifies a mesh layout, not a security hash). */
export function topologyDigest(indices: Uint16Array): string {
  let h = 0x811c9dc5; for (let i = 0; i < indices.length; i++) { h ^= indices[i]!; h = Math.imul(h, 0x01000193) >>> 0; h ^= indices.length; }
  return h.toString(16).padStart(8, '0');
}
export function clothNormalsInto(p: Float32Array, idx: Uint16Array, nr: Float32Array): void {
  nr.fill(0);
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t]! * 3, j = idx[t + 1]! * 3, k = idx[t + 2]! * 3;
    const ux = p[j]! - p[i]!, uy = p[j + 1]! - p[i + 1]!, uz = p[j + 2]! - p[i + 2]!, vx = p[k]! - p[i]!, vy = p[k + 1]! - p[i + 1]!, vz = p[k + 2]! - p[i + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [i, j, k]) { nr[o]! += nx; nr[o + 1]! += ny; nr[o + 2]! += nz; }
  }
  for (let o = 0; o < nr.length; o += 3) { const l = Math.hypot(nr[o]!, nr[o + 1]!, nr[o + 2]!) || 1; nr[o]! /= l; nr[o + 1]! /= l; nr[o + 2]! /= l; }
}

interface Col { spec: ClothCollider; fric: number; /** reference point (sphere centre, capsule midpoint) now / at last step end / initial */ c: V3; c0: V3; cInit: V3; /** capsule endpoints relative to the reference point */ ra: V3; rb: V3; movable: boolean; n: V3 }
interface Pin { spec: ClothPinSpec; node: number; on: boolean; target: V3; rest: V3; initialOn: boolean }

export function clothAdapter(config: ClothConfig): ClothAdapter {
  const problems = validateClothConfig(config); // budgets and validity first: nothing is allocated on failure
  if (problems.length) throw new Error(`cloth config rejected: ${problems.slice(0, 4).join('; ')}`);
  const { nx, ny, meshId } = config; const N = nx * ny; const dt = config.fixedDt ?? 1 / 60; const sub = config.substeps ?? 4; const iters = config.iterations ?? 1; const h = dt / sub;
  const maxSpeed = config.maxSpeed ?? 20; const thick = config.thickness ?? 0.01; const g: V3 = [...(config.gravity ?? WORLD_CONVENTION.gravity)] as V3;
  const mat: ClothMaterial = typeof config.material === 'object' ? config.material : CLOTH_MATERIALS[config.material ?? 'cotton'] as ClothMaterial;
  const coupled = config.coupling === 'world'; const bend = config.bending !== false; const pinStep = (config.maxPinSpeed ?? 4) * dt;
  // rest state: positions, topology (two triangles per cell, fixed diagonal), masses from triangle areas
  const rest = new Float64Array(N * 3); const dx = config.width / (nx - 1), dz = config.depth / (ny - 1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const n = (j * nx + i) * 3; rest[n] = config.origin[0] + i * dx; rest[n + 1] = config.origin[1]; rest[n + 2] = config.origin[2] + j * dz; }
  const indices = new Uint16Array((nx - 1) * (ny - 1) * 6); let q = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; indices.set([a, c, b, b, c, d], q); q += 6; }
  const mass = new Float64Array(N);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3];
    const ux = rest[b]! - rest[a]!, uy = rest[b + 1]! - rest[a + 1]!, uz = rest[b + 2]! - rest[a + 2]!, vx = rest[c]! - rest[a]!, vy = rest[c + 1]! - rest[a + 1]!, vz = rest[c + 2]! - rest[a + 2]!;
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); if (!(area > 0)) throw new Error('cloth config rejected: degenerate triangle');
    for (const o of [a, b, c]) mass[o / 3]! += (mat.density * area) / 3;
  }
  const invM = new Float64Array(N); for (let k = 0; k < N; k++) invM[k] = 1 / mass[k]!;
  // constraints: structural, shear, then skip-one bending, each in fixed index order
  const ca: number[] = [], cb: number[] = [], cl: number[] = [], cal: number[] = []; let nStruct = 0;
  const addC = (a: number, b: number, alpha: number): void => { ca.push(a); cb.push(b); cl.push(Math.hypot(rest[a * 3]! - rest[b * 3]!, rest[a * 3 + 1]! - rest[b * 3 + 1]!, rest[a * 3 + 2]! - rest[b * 3 + 2]!)); cal.push(alpha); };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * nx + i; if (i < nx - 1) addC(a, a + 1, mat.stretchCompliance); if (j < ny - 1) addC(a, a + nx, mat.stretchCompliance); }
  nStruct = ca.length;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; addC(a, a + nx + 1, mat.stretchCompliance); addC(a + 1, a + nx, mat.stretchCompliance); }
  const nStretch = ca.length; const cap = config.maxStretch ?? 0;
  // ADR 0124: the safeguard aims a little inside the declared cap, so what the final collision projection adds still ends at or under it.
  const aim = cap ? 1 + (cap - 1) * 0.95 : 0;
  if (bend) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * nx + i; if (i < nx - 2) addC(a, a + 2, mat.bendCompliance); if (j < ny - 2) addC(a, a + 2 * nx, mat.bendCompliance); }
  const nC = ca.length; const A = Uint16Array.from(ca), B = Uint16Array.from(cb), L = Float64Array.from(cl), AL = Float64Array.from(cal);
  const lam = new Float64Array(nC);
  const pins: Pin[] = [...(config.pins ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => {
    const node = Math.round(s.v * (ny - 1)) * nx + Math.round(s.u * (nx - 1)); const r: V3 = [rest[node * 3]!, rest[node * 3 + 1]!, rest[node * 3 + 2]!];
    return { spec: s, node, on: s.pinned !== false, target: [...r] as V3, rest: r, initialOn: s.pinned !== false };
  });
  const pinNode = new Int32Array(N).fill(-1); pins.forEach((p, i) => { pinNode[p.node] = i; });
  const cols: Col[] = [...(config.colliders ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => {
    let c: V3 = [0, 0, 0], ra: V3 = [0, 0, 0], rb: V3 = [0, 0, 0], n: V3 = [0, 1, 0];
    if (s.kind === 'sphere') c = [...s.center] as V3;
    else if (s.kind === 'capsule') { c = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2]; ra = [s.a[0] - c[0], s.a[1] - c[1], s.a[2] - c[2]]; rb = [s.b[0] - c[0], s.b[1] - c[1], s.b[2] - c[2]]; }
    else { const l = len3(s.normal); n = [s.normal[0] / l, s.normal[1] / l, s.normal[2] / l]; c = [...s.point] as V3; }
    return { spec: s, fric: s.friction ?? mat.friction, c, c0: [...c] as V3, cInit: [...c] as V3, ra, rb, movable: s.kind !== 'plane', n };
  });
  const validKeys = new Set<string>(); for (const p of pins) for (const s of ['on', 'px', 'py', 'pz']) validKeys.add(`pin.${p.spec.id}.${s}`); for (const k of cols) if (k.movable) for (const s of ['px', 'py', 'pz']) validKeys.add(`col.${k.spec.id}.${s}`);

  const x = new Float64Array(N * 3), v = new Float64Array(N * 3), prev = new Float64Array(N * 3);
  const outP = new Float32Array(N * 3), outN = new Float32Array(N * 3);
  let stepNo = 0, maxPen = 0, lastMaxSpeed = 0, ready = false; const digest = topologyDigest(indices);
  const reset = (): void => {
    x.set(rest); v.fill(0); prev.set(rest); stepNo = 0; maxPen = 0; lastMaxSpeed = 0;
    for (const p of pins) { p.on = p.initialOn; p.target = [...p.rest] as V3; }
    for (const k of cols) { k.c = [...k.cInit] as V3; k.c0 = [...k.cInit] as V3; }
  };
  const pinPos = (p: Pin): V3 => [x[p.node * 3]!, x[p.node * 3 + 1]!, x[p.node * 3 + 2]!];

  /** Push node `n` out of collider `k` (collider displacement this substep `cd`); returns penetration depth before projection. */
  const collide = (k: Col, n: number, cd: V3, dry = false): number => {
    const o = n * 3; const px = x[o]!, py = x[o + 1]!, pz = x[o + 2]!; let nxv: number, nyv: number, nzv: number, dist: number, R: number;
    const s = k.spec;
    if (s.kind === 'plane') { nxv = k.n[0]; nyv = k.n[1]; nzv = k.n[2]; dist = (px - k.c[0]) * nxv + (py - k.c[1]) * nyv + (pz - k.c[2]) * nzv; R = 0; }
    else {
      let cx = k.c[0], cy = k.c[1], cz = k.c[2];
      if (s.kind === 'capsule') {
        const ax = k.c[0] + k.ra[0], ay = k.c[1] + k.ra[1], az = k.c[2] + k.ra[2]; const ex = k.rb[0] - k.ra[0], ey = k.rb[1] - k.ra[1], ez = k.rb[2] - k.ra[2]; const e2 = ex * ex + ey * ey + ez * ez;
        const t = e2 > 1e-18 ? Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey + (pz - az) * ez) / e2)) : 0; cx = ax + ex * t; cy = ay + ey * t; cz = az + ez * t;
      }
      const dxv = px - cx, dyv = py - cy, dzv = pz - cz; dist = Math.hypot(dxv, dyv, dzv); R = s.radius;
      if (dist > 1e-9) { nxv = dxv / dist; nyv = dyv / dist; nzv = dzv / dist; } else { nxv = 0; nyv = 1; nzv = 0; }
    }
    const want = R + thick; if (dist >= want) return 0;
    const depth = want - dist; const pen = Math.max(0, R - dist); if (dry) return pen;
    // normal projection, then friction on the motion relative to the collider (position-level Coulomb: tangential slip reduced by mu * depth)
    x[o] = px + nxv * depth; x[o + 1] = py + nyv * depth; x[o + 2] = pz + nzv * depth;
    const rx = x[o]! - prev[o]! - cd[0], ry = x[o + 1]! - prev[o + 1]! - cd[1], rz = x[o + 2]! - prev[o + 2]! - cd[2]; const rn = rx * nxv + ry * nyv + rz * nzv;
    const tx = rx - rn * nxv, ty = ry - rn * nyv, tz = rz - rn * nzv; const tl = Math.hypot(tx, ty, tz);
    if (tl > 1e-12) { const keep = Math.max(0, tl - k.fric * depth) / tl; x[o]! -= tx * (1 - keep); x[o + 1]! -= ty * (1 - keep); x[o + 2]! -= tz * (1 - keep); }
    return pen;
  };

  const substep = (si: number, tgtPin: V3[], tgtCol: V3[]): void => {
    const f = (si + 1) / sub;
    // kinematic targets, linear across the step
    const cd = cols.map((k, i) => { const c = [k.c0[0] + (tgtCol[i]![0] - k.c0[0]) * f, k.c0[1] + (tgtCol[i]![1] - k.c0[1]) * f, k.c0[2] + (tgtCol[i]![2] - k.c0[2]) * f] as V3; const d: V3 = [c[0] - k.c[0], c[1] - k.c[1], c[2] - k.c[2]]; k.c = c; return d; });
    prev.set(x);
    const damp = Math.max(0, 1 - mat.damping * h);
    for (let n = 0; n < N; n++) {
      const o = n * 3; const pi = pinNode[n]!; const p = pi >= 0 ? pins[pi]! : undefined;
      if (p && p.on) { const t = tgtPin[pi]!; const a = p.target; for (let i = 0; i < 3; i++) x[o + i] = (a[i]! + ((t[i]! - a[i]!) * f)); continue; }
      let vx = (v[o]! + g[0] * h) * damp, vy = (v[o + 1]! + g[1] * h) * damp, vz = (v[o + 2]! + g[2] * h) * damp; const sp = Math.hypot(vx, vy, vz);
      if (sp > maxSpeed) { const s = maxSpeed / sp; vx *= s; vy *= s; vz *= s; }
      x[o] = x[o]! + vx * h; x[o + 1] = x[o + 1]! + vy * h; x[o + 2] = x[o + 2]! + vz * h;
    }
    lam.fill(0);
    for (let it = 0; it < iters; it++) {
      for (let c = 0; c < nC; c++) {
        const a = A[c]!, b = B[c]!; const wa = pinNode[a]! >= 0 && pins[pinNode[a]!]!.on ? 0 : invM[a]!, wb = pinNode[b]! >= 0 && pins[pinNode[b]!]!.on ? 0 : invM[b]!; const w = wa + wb; if (w === 0) continue;
        const ox = x[a * 3]! - x[b * 3]!, oy = x[a * 3 + 1]! - x[b * 3 + 1]!, oz = x[a * 3 + 2]! - x[b * 3 + 2]!; const d = Math.hypot(ox, oy, oz); if (d < 1e-12) continue;
        const at = AL[c]! / (h * h); const dl = (-(d - L[c]!) - at * lam[c]!) / (w + at); lam[c]! += dl; const s = dl / d;
        x[a * 3]! += wa * s * ox; x[a * 3 + 1]! += wa * s * oy; x[a * 3 + 2]! += wa * s * oz; x[b * 3]! -= wb * s * ox; x[b * 3 + 1]! -= wb * s * oy; x[b * 3 + 2]! -= wb * s * oz;
      }
      // collisions are projected after every constraint pass (stable order: collider id, node index), so the two systems converge together
      for (let ci = 0; ci < cols.length; ci++) for (let n = 0; n < N; n++) { const pi = pinNode[n]!; if (pi >= 0 && pins[pi]!.on) continue; collide(cols[ci]!, n, cd[ci]!, false); }
    }
    // stretch safeguard. A moving pin can cross several cells in one step, faster than edge corrections spread, so each free node is first tethered to
    // every held pin (never further than cap x its rest distance); local edges are then pulled back, both sweep directions, and collisions re-projected.
    if (cap) {
      const held = (n: number): boolean => pinNode[n]! >= 0 && pins[pinNode[n]!]!.on;
      const tether = (): void => {
        for (const p of pins) {
          if (!p.on) continue; const o = p.node * 3;
          for (let n = 0; n < N; n++) {
            if (held(n)) continue; const m = n * 3; const ox = x[m]! - x[o]!, oy = x[m + 1]! - x[o + 1]!, oz = x[m + 2]! - x[o + 2]!; const d = Math.hypot(ox, oy, oz);
            const max = aim * Math.hypot(rest[m]! - rest[o]!, rest[m + 1]! - rest[o + 1]!, rest[m + 2]! - rest[o + 2]!); if (d <= max) continue;
            const k = max / d; x[m] = x[o]! + ox * k; x[m + 1] = x[o + 1]! + oy * k; x[m + 2] = x[o + 2]! + oz * k;
          }
        }
      };
      // Cap and collisions disagree where a collider lifts a held row. They take turns, only while an edge is still over the cap, and the last
      // word is the collision projection.
      const over = (): boolean => { for (let c = 0; c < nStretch; c++) { const a = A[c]! * 3, b = B[c]! * 3; if (Math.hypot(x[a]! - x[b]!, x[a + 1]! - x[b + 1]!, x[a + 2]! - x[b + 2]!) > L[c]! * (1 + (cap - 1) * 0.98)) return true; } return false; };
      for (let round = 0; round === 0 || (round <= CAP_EXTRA_ROUNDS && over()); round++) {
      tether();
      // a pass that corrects nothing ends the sweep: later passes would see the same positions
      for (let pass = 0, moved = true; moved && pass < (round ? 2 : CAP_PASSES); pass++) { moved = false; for (let k = 0; k < nStretch; k++) {
        const c = pass % 2 ? nStretch - 1 - k : k; const a = A[c]!, b = B[c]!; const ox = x[a * 3]! - x[b * 3]!, oy = x[a * 3 + 1]! - x[b * 3 + 1]!, oz = x[a * 3 + 2]! - x[b * 3 + 2]!; const d = Math.hypot(ox, oy, oz); const max = L[c]! * aim; if (d <= max) continue;
        const wa = held(a) ? 0 : invM[a]!, wb = held(b) ? 0 : invM[b]!; const w = wa + wb; if (w === 0) continue;
        const s = (max - d) / d / w; moved = true;
        x[a * 3]! += wa * s * ox; x[a * 3 + 1]! += wa * s * oy; x[a * 3 + 2]! += wa * s * oz; x[b * 3]! -= wb * s * ox; x[b * 3 + 1]! -= wb * s * oy; x[b * 3 + 2]! -= wb * s * oz;
      } }
      for (let ci = 0; ci < cols.length; ci++) for (let n = 0; n < N; n++) { if (held(n)) continue; collide(cols[ci]!, n, cd[ci]!, false); }
      }
    }
    let ms = 0; for (let o = 0; o < N * 3; o += 3) { v[o] = (x[o]! - prev[o]!) / h; v[o + 1] = (x[o + 1]! - prev[o + 1]!) / h; v[o + 2] = (x[o + 2]! - prev[o + 2]!) / h; ms = Math.max(ms, Math.hypot(v[o]!, v[o + 1]!, v[o + 2]!)); }
    lastMaxSpeed = ms;
  };

  const descriptor: FamilyDescriptor & { family: 'deformable' } = {
    adapterId: 'cloth.inhouse', version: CLOTH_SOLVER_VERSION, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['live-vertices'],
    mode: 'fixed-step', deterministic: true, estimatedCostMs: 0.1 + (sub * iters * (nC * 0.00006 + N * (1 + cols.length) * 0.00004)), supported: true, family: 'deformable', devices: ['desktop', 'mobile'],
  };
  const step = (fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput => {
    if (!ready) throw new Error('not prepared');
    if (Math.abs(fixedDt - dt) > 1e-12) throw new Error(`step dt ${fixedDt} differs from the configured fixed step ${dt}`);
    for (const [k, val] of Object.entries(input)) { if (!fin(val)) throw new Error('non-finite input'); if ((k.startsWith('pin.') || k.startsWith('col.')) && !validKeys.has(k)) throw new Error(`unknown cloth input ${k.slice(0, 40)}`); }
    // pin on/off first: a pin that is switched on again starts from where its node is, not from a stale target
    for (const p of pins) { const on = input[`pin.${p.spec.id}.on`]; if (on !== undefined) { const nowOn = on !== 0; if (nowOn && !p.on) p.target = pinPos(p); p.on = nowOn; } }
    // sample inputs once per step; unspecified targets hold their last value
    const tgtPin = pins.map((p): V3 => { const id = p.spec.id; return [input[`pin.${id}.px`] ?? p.target[0], input[`pin.${id}.py`] ?? p.target[1], input[`pin.${id}.pz`] ?? p.target[2]]; });
    const tgtCol = cols.map((k): V3 => { if (!k.movable) return k.c; const id = k.spec.id; return [input[`col.${id}.px`] ?? k.c[0], input[`col.${id}.py`] ?? k.c[1], input[`col.${id}.pz`] ?? k.c[2]]; });
    for (const t of [...tgtPin, ...tgtCol]) if (!fin3(t)) throw new Error('pin or collider target is out of range');
    // I11: committed poses of followed entities (supplied by the coordinator) replace scripted targets. A missing pose stops the step explicitly; a detached pin needs none.
    if (coupled) {
      const pose = (id: string, off: V3 | undefined, need: boolean, who: string): V3 | undefined => {
        const x = input[`${id}.px`], y = input[`${id}.py`], z = input[`${id}.pz`];
        if (x === undefined || y === undefined || z === undefined) { if (need) throw new Error(`cloth ${who} follows '${id}' but no committed pose for it was supplied (is it written by another adapter and declared as a dependency?)`); return undefined; }
        const o = off ?? [0, 0, 0]; const r = rotate({ ...IDENTITY, px: x, py: y, pz: z, qx: input[`${id}.qx`] ?? 0, qy: input[`${id}.qy`] ?? 0, qz: input[`${id}.qz`] ?? 0, qw: input[`${id}.qw`] ?? 1 }, o);
        return [x + r[0], y + r[1], z + r[2]];
      };
      pins.forEach((p, i) => { if (p.spec.follow !== undefined) { const t = pose(p.spec.follow, p.spec.followOffset, p.on, `pin '${p.spec.id}'`); if (t) tgtPin[i] = t; } });
      cols.forEach((k, i) => { const f = k.spec as { follow?: string; followOffset?: V3 }; if (f.follow !== undefined) { const t = pose(f.follow, f.followOffset, true, `collider '${k.spec.id}'`); if (t) tgtCol[i] = t; } });
      for (const t of [...tgtPin, ...tgtCol]) if (!fin3(t)) throw new Error('followed pose is out of range');
    }
    // a pin travels toward its commanded target at no more than maxPinSpeed; `target` is where it is commanded to be now
    tgtCol.forEach((t, i) => { const a = cols[i]!.c; const d = Math.hypot(t[0] - a[0], t[1] - a[1], t[2] - a[2]); if (d > pinStep) { const k = pinStep / d; t[0] = a[0] + (t[0] - a[0]) * k; t[1] = a[1] + (t[1] - a[1]) * k; t[2] = a[2] + (t[2] - a[2]) * k; } });
    // With a length cap the held pins share one travel fraction: pins arriving separately would be further apart on the way than the cloth between
    // them may stretch. Linear motion with one fraction never exceeds the larger of the start and end separations.
    const farthest = cap ? Math.max(0, ...tgtPin.map((t, i) => (pins[i]!.on ? Math.hypot(t[0] - pins[i]!.target[0], t[1] - pins[i]!.target[1], t[2] - pins[i]!.target[2]) : 0))) : 0;
    tgtPin.forEach((t, i) => { const a = pins[i]!.target; const d = cap && pins[i]!.on ? farthest : Math.hypot(t[0] - a[0], t[1] - a[1], t[2] - a[2]); if (d > pinStep) { const k = pinStep / d;t[0] = a[0] + (t[0] - a[0]) * k; t[1] = a[1] + (t[1] - a[1]) * k; t[2] = a[2] + (t[2] - a[2]) * k; } });
    for (let i = 0; i < cols.length; i++) cols[i]!.c0 = [...cols[i]!.c] as V3;
    stepNo++;
    for (let s = 0; s < sub; s++) substep(s, tgtPin, tgtCol);
    pins.forEach((p, i) => { p.target = tgtPin[i]!; }); maxPen = 0;
    for (const k of cols) for (let n = 0; n < N; n++) { const pi = pinNode[n]!; if (!(pi >= 0 && pins[pi]!.on)) maxPen = Math.max(maxPen, collide(k, n, [0, 0, 0], true)); }
    for (let k = 0; k < N * 3; k++) if (!Number.isFinite(x[k]!) || Math.abs(x[k]!) > MAX_COORD) throw new Error('cloth state became non-finite (reduce the time step or raise substeps)');
    return { world: world(), intents: intents() };
  };
  const pinWorldId = (p: Pin): string => `${meshId}:${p.spec.id}`;
  const world = (): WorldState => { const w: WorldState = { [meshId]: { ...IDENTITY } }; for (const p of pins) { const t = pinPos(p); w[pinWorldId(p)] = { ...IDENTITY, px: t[0], py: t[1], pz: t[2] }; } return w; };
  const intents = (): ConstraintIntent[] => coupled ? [] : pins.filter((p) => p.on && p.spec.follow).map((p) => { const a = pinPos(p); return { id: `${pinWorldId(p)}:anchor`, kind: 'anchor' as const, a: pinWorldId(p), b: p.spec.follow as string, value: Math.hypot(a[0] - p.target[0], a[1] - p.target[1], a[2] - p.target[2]) }; });
  const num = (xs: unknown, n: number, what: string): number[] => { if (!Array.isArray(xs) || xs.length !== n || !xs.every(fin)) throw new Error(`snapshot ${what} is missing or malformed`); return xs as number[]; };
  const api: ClothAdapter = {
    descriptor, indices, vertexCount: N, meshId,
    prepare(budgetMs: number, signal?: AbortSignal): void { if (signal?.aborted) throw new Error('prepare aborted'); if (descriptor.estimatedCostMs > budgetMs) throw new Error('cloth adapter exceeds budget'); ready = true; },
    initialize(): void { reset(); },
    evaluateAt(): WorldState { if (!ready) throw new Error('not prepared'); return world(); },
    reset, step, intents: () => intents(),
    dispose(): void { ready = false; },
    negotiate(qr: QualityRequest): string { const r = descriptor.representations.find((s) => qr.representations.includes(s)); if (!r) throw new AdapterUnavailable('deformable', 'spatial3d', 'no shared representation'); return r; },
    sample() { for (let k = 0; k < N * 3; k++) outP[k] = x[k]!; clothNormalsInto(outP, indices, outN); return { positions: outP, normals: outN }; },
    snapshot(): AdapterSnapshot {
      const state: AdapterSnapshot['state'] = { x: Array.from(x), v: Array.from(v), pinOn: pins.map((p) => (p.on ? 1 : 0)), pinT: pins.flatMap((p) => p.target), colC: cols.flatMap((k) => k.c), maxPen, lastMaxSpeed, topo: digest };
      return { adapterId: descriptor.adapterId, version: descriptor.version, tick: stepNo, state };
    },
    restore(s: AdapterSnapshot): void {
      if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version');
      const st = s.state; if (st['topo'] !== digest) throw new Error('snapshot topology differs from this cloth');
      const nx3 = num(st['x'], N * 3, 'x'), nv = num(st['v'], N * 3, 'v'), on = num(st['pinOn'], pins.length, 'pinOn'), pt = num(st['pinT'], pins.length * 3, 'pinT'), cc = num(st['colC'], cols.length * 3, 'colC');
      if (!Number.isInteger(s.tick) || s.tick < 0) throw new Error('snapshot tick is invalid');
      x.set(nx3); v.set(nv); prev.set(nx3); pins.forEach((p, i) => { p.on = on[i] !== 0; p.target = [pt[i * 3]!, pt[i * 3 + 1]!, pt[i * 3 + 2]!]; });
      cols.forEach((k, i) => { k.c = [cc[i * 3]!, cc[i * 3 + 1]!, cc[i * 3 + 2]!]; k.c0 = [...k.c] as V3; });
      stepNo = s.tick; maxPen = fin(st['maxPen']) ? (st['maxPen'] as number) : 0; lastMaxSpeed = fin(st['lastMaxSpeed']) ? (st['lastMaxSpeed'] as number) : 0;
    },
    stats(): ClothStats { let ms = 0, long = 0; for (let c = 0; c < nStruct; c++) { const a = A[c]! * 3, b = B[c]! * 3; const e = Math.hypot(x[a]! - x[b]!, x[a + 1]! - x[b + 1]!, x[a + 2]! - x[b + 2]!) / L[c]! - 1; ms = Math.max(ms, Math.abs(e)); long = Math.max(long, e); } return { steps: stepNo, maxPenetration: maxPen, maxStretch: ms, maxSpeed: lastMaxSpeed, maxElongation: long }; },
    /** I11 pin contract: plain numbers keyed by canonical ids. A host pins/unpins with step input `pin.<id>.on` (1/0) and moves a pin with `pin.<id>.px|py|pz`. */
    pins(): ClothPinProxy[] { return pins.map((p) => ({ id: p.spec.id, worldId: pinWorldId(p), node: p.node, pinned: p.on, ...(p.spec.follow ? { follow: p.spec.follow } : {}), position: pinPos(p), target: [...p.target] as V3 })); },
    /** I11 collider proxy contract: world-space shapes a host may pick or move with step input `col.<id>.px|py|pz` (reference point: sphere centre, capsule midpoint). */
    colliderProxies(): ClothColliderProxy[] {
      return cols.map((k): ClothColliderProxy => { const s = k.spec; const m = k.movable ? 'movable' : 'static';
        if (s.kind === 'plane') return { id: s.id, kind: 'plane', mode: m, point: [...k.c] as V3, normal: [...k.n] as V3 };
        if (s.kind === 'sphere') return { id: s.id, kind: 'sphere', mode: m, center: [...k.c] as V3, radius: s.radius };
        return { id: s.id, kind: 'capsule', mode: m, a: [k.c[0] + k.ra[0], k.c[1] + k.ra[1], k.c[2] + k.ra[2]], b: [k.c[0] + k.rb[0], k.c[1] + k.rb[1], k.c[2] + k.rb[2]], radius: s.radius }; });
    },
    follows(): string[] { const f = new Set<string>(); for (const p of pins) if (p.spec.follow !== undefined) f.add(p.spec.follow); for (const k of cols) { const x = (k.spec as { follow?: string }).follow; if (x !== undefined) f.add(x); } return [...f].sort(); },
    topologyDigest: () => digest,
  };
  return api;
}

/** A cache may replace the live cloth only when the topology and mesh identity match; returns the first problem, or undefined. */
export function clothCacheMismatch(a: Pick<ClothAdapter, 'meshId' | 'vertexCount' | 'indices'>, cache: DeformCache): string | undefined {
  const h = cache.header;
  if (h.meshId !== a.meshId) return `cache is for mesh ${h.meshId}, not ${a.meshId}`;
  if (h.vertexCount !== a.vertexCount) return 'vertex count differs (topology mismatch)';
  if (h.indexCount !== a.indices.length || cache.indices.some((v, i) => v !== a.indices[i])) return 'triangle list differs (topology mismatch)';
  return undefined;
}

export interface ClothBakeOptions {
  /** seconds to bake, 0.1..10 */ seconds: number; /** cache frame rate; must divide 60 and be <= 30 (default 30) */ rateHz?: number;
  /** step input for simulation step `s` (0-based); must be the same motion the lesson will play */ inputsAt?: (step: number) => Record<string, number>;
  /** valid-input envelope recorded in the header; empty means the cache is valid only for the baked motion and rejects any live interaction */ params?: Record<string, [number, number]>;
  assetRevision?: string; material?: string;
}
/** Offline baker: runs the live solver and records VDC1 frames (frame 0 is the rest state; frame f is the state after f * 60/rate steps). Same canonical mesh id and topology as the live adapter. */
export function bakeClothCache(config: ClothConfig, o: ClothBakeOptions): Uint8Array {
  const rate = o.rateHz ?? 30; const dt = config.fixedDt ?? 1 / 60; const per = Math.round(1 / dt / rate);
  if (!Number.isInteger(rate) || rate < 1 || rate > VDC_LIMITS.rateHz || Math.abs(per * rate * dt - 1) > 1e-9) throw new RangeError('rateHz must be an integer <= 30 that divides the solver rate');
  if (!(o.seconds >= 0.1 && o.seconds <= VDC_LIMITS.maxSeconds)) throw new RangeError(`seconds must be in 0.1..${VDC_LIMITS.maxSeconds}`);
  const frames = Math.round(o.seconds * rate) + 1; const a = clothAdapter(config); a.prepare(1e6); a.initialize({});
  const n = a.vertexCount; const pos = new Float32Array(frames * n * 3);
  pos.set(a.sample().positions, 0);
  for (let f = 1; f < frames; f++) { for (let k = 0; k < per; k++) a.step!(dt, o.inputsAt?.((f - 1) * per + k) ?? {}); pos.set(a.sample().positions, f * n * 3); }
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c]!, pos[i + c]!); hi[c] = Math.max(hi[c]!, pos[i + c]!); }
  const pad = 1e-3; const m = typeof config.material === 'string' ? config.material : 'custom';
  const header: DeformHeader = {
    version: 1, meshId: config.meshId, assetRevision: o.assetRevision ?? `cloth-${a.topologyDigest()}`, vertexCount: n, indexCount: a.indices.length, frameCount: frames, sampleRateHz: rate, units: 'm',
    coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear', bounds: [lo[0] - pad, lo[1] - pad, lo[2] - pad, hi[0] + pad, hi[1] + pad, hi[2] + pad], params: o.params ?? {},
    appearance: { material: o.material ?? m }, physical: { approximate: true, note: 'bounded XPBD cloth bake (no self-collision, no tearing); a visual approximation, not a material measurement' },
    recipe: `cloth.xpbd@${CLOTH_SOLVER_VERSION} ${config.nx}x${config.ny} dt=1/${Math.round(1 / dt)} sub=${config.substeps ?? 4} it=${config.iterations ?? 1} mat=${m} topo=${a.topologyDigest()}`,
  };
  const out = encodeDeformCache(header, a.indices, pos); a.dispose(); return out;
}
