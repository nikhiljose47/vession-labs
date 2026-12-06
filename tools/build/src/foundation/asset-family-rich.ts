/** AM08 rich variants — original procedural GLBs for the cube and gear families. Nothing is downloaded or bundled: the geometry is computed here.
 *  Both tiers of a family expose the SAME semantic surface (`part:<id>` meshes, `anchor:<id>` and `action:<id>` nodes); only geometric detail differs. */
import { AssetError } from './assets.js';

const ID = /^[\w.@:-]{1,80}$/;
export type RichTier = 'high' | 'low';
export interface CubeFamilySpec { id: string; kind: 'cube'; /** edge length of the whole cube, metres */ size: number }
export interface GearSpec { id: string; teeth: number; /** centre in the XY plane, metres */ x: number; y: number }
export interface GearFamilySpec { id: string; kind: 'gear'; /** tooth module, metres (pitch diameter = module x teeth) */ module: number; thickness: number; gears: GearSpec[] }

type V3 = [number, number, number];
interface PartDef { name: string; pos: number[]; idx: number[]; translation?: V3; extras?: Record<string, unknown> }
interface MarkerDef { name: string; translation: V3; extras?: Record<string, unknown> }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Append a triangle wound so its normal faces away from `inside` (a point strictly inside a convex part, or the stated outward hint). */
function tri(pos: number[], idx: number[], a: number, b: number, c: number, outward: V3): void {
  const p = (i: number): V3 => [pos[i * 3] as number, pos[i * 3 + 1] as number, pos[i * 3 + 2] as number];
  const n = cross(sub(p(b), p(a)), sub(p(c), p(a)));
  if (dot(n, outward) >= 0) idx.push(a, b, c); else idx.push(a, c, b);
}

const FACES: { f: string; n: V3; u: V3; v: V3 }[] = [
  { f: 'R', n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }, { f: 'L', n: [-1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { f: 'U', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] }, { f: 'D', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { f: 'F', n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { f: 'B', n: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
];

/** Plain box (12 triangles) or chamfered box (44 triangles) centred on the origin, half-extent h, bevel b. */
function boxMesh(h: number, b: number): { pos: number[]; idx: number[] } {
  const pos: number[] = [], idx: number[] = [];
  if (b <= 0) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pos.push(sx * h, sy * h, sz * h);
    for (const fc of FACES) {
      const ids: number[] = []; for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const q: V3 = [fc.n[0] * h + fc.u[0] * su * h + fc.v[0] * sv * h, fc.n[1] * h + fc.u[1] * su * h + fc.v[1] * sv * h, fc.n[2] * h + fc.u[2] * su * h + fc.v[2] * sv * h];
        ids.push((q[0] > 0 ? 4 : 0) + (q[1] > 0 ? 2 : 0) + (q[2] > 0 ? 1 : 0));
      }
      tri(pos, idx, ids[0] as number, ids[1] as number, ids[2] as number, fc.n); tri(pos, idx, ids[0] as number, ids[2] as number, ids[3] as number, fc.n);
    }
    return { pos, idx };
  }
  const k = h - b, at = new Map<string, number>();
  FACES.forEach((fc) => { for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    at.set(`${fc.f}${su}${sv}`, pos.length / 3);
    pos.push(fc.n[0] * h + fc.u[0] * su * k + fc.v[0] * sv * k, fc.n[1] * h + fc.u[1] * su * k + fc.v[1] * sv * k, fc.n[2] * h + fc.u[2] * su * k + fc.v[2] * sv * k);
  } });
  const P = (i: number): V3 => [pos[i * 3] as number, pos[i * 3 + 1] as number, pos[i * 3 + 2] as number];
  for (const fc of FACES) {
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => at.get(`${fc.f}${su}${sv}`) as number);
    tri(pos, idx, q[0] as number, q[1] as number, q[2] as number, fc.n); tri(pos, idx, q[0] as number, q[2] as number, q[3] as number, fc.n);
  }
  // edge bevels: for each pair of non-parallel faces, a quad between the two face-edge vertex pairs along their shared edge
  const find = (t: V3): number => { for (let i = 0; i < pos.length / 3; i++) { const p = P(i); if (Math.abs(p[0] - t[0]) + Math.abs(p[1] - t[1]) + Math.abs(p[2] - t[2]) < 1e-12) return i; } throw new AssetError('recipe', 'bevel vertex missing'); };
  for (let i = 0; i < FACES.length; i++) for (let j = i + 1; j < FACES.length; j++) {
    const f1 = FACES[i] as (typeof FACES)[number], f2 = FACES[j] as (typeof FACES)[number];
    const e = cross(f1.n, f2.n); if (!e[0] && !e[1] && !e[2]) continue;
    const q = (n1: V3, n2: V3, s: number): number => find([n1[0] * h + n2[0] * k + s * e[0] * k, n1[1] * h + n2[1] * k + s * e[1] * k, n1[2] * h + n2[2] * k + s * e[2] * k]);
    const a1 = q(f1.n, f2.n, -1), a2 = q(f1.n, f2.n, 1), b1 = q(f2.n, f1.n, -1), b2 = q(f2.n, f1.n, 1);
    const out: V3 = [f1.n[0] + f2.n[0], f1.n[1] + f2.n[1], f1.n[2] + f2.n[2]];
    tri(pos, idx, a1, a2, b2, out); tri(pos, idx, a1, b2, b1, out);
  }
  // corner triangles: the three vertices (one per face) that meet at each cube corner
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const pick = (f: string, ua: number, va: number): number => at.get(`${f}${ua}${va}`) as number;
    const ids = [
      pick(sx > 0 ? 'R' : 'L', sy, sz), pick(sy > 0 ? 'U' : 'D', sx, sz), pick(sz > 0 ? 'F' : 'B', sx, sy),
    ];
    tri(pos, idx, ids[0] as number, ids[1] as number, ids[2] as number, [sx, sy, sz]);
  }
  return { pos, idx };
}

/** Extrude a star-shaped CCW outline about the origin along z (thickness t, centred): front and back fans plus side walls. */
function extrude(outline: [number, number][], t: number): { pos: number[]; idx: number[] } {
  const n = outline.length, pos: number[] = [], idx: number[] = [];
  outline.forEach(([x, y]) => pos.push(x, y, t / 2)); outline.forEach(([x, y]) => pos.push(x, y, -t / 2));
  pos.push(0, 0, t / 2, 0, 0, -t / 2); const cf = 2 * n, cb = 2 * n + 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(cf, i, j); idx.push(cb, n + j, n + i);
    idx.push(i, n + i, j); idx.push(j, n + i, n + j);
  }
  return { pos, idx };
}

/* ---------- GLB assembly ---------- */
function assemble(rootName: string, generator: string, parts: PartDef[], markers: MarkerDef[]): Uint8Array {
  const chunks: Buffer[] = [], bufferViews: unknown[] = [], accessors: unknown[] = [], meshes: unknown[] = [], nodes: Record<string, unknown>[] = [{ name: rootName, children: [] as number[] }];
  let off = 0;
  const push = (b: Buffer): number => { const pad = (4 - (b.length % 4)) % 4, at = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return at; };
  for (const p of parts) {
    if (p.pos.length / 3 > 65535) throw new AssetError('recipe', `part ${p.name} has too many vertices`);
    const pb = Buffer.alloc(p.pos.length * 4); p.pos.forEach((v, i) => pb.writeFloatLE(v, i * 4));
    const ib = Buffer.alloc(p.idx.length * 2); p.idx.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.pos.length; i++) { const a = i % 3; min[a] = Math.min(min[a] as number, p.pos[i] as number); max[a] = Math.max(max[a] as number, p.pos[i] as number); }
    const po = push(pb), io = push(ib);
    bufferViews.push({ buffer: 0, byteOffset: po, byteLength: pb.length, target: 34962 }, { buffer: 0, byteOffset: io, byteLength: ib.length, target: 34963 });
    const bv = bufferViews.length - 2;
    accessors.push({ bufferView: bv, componentType: 5126, count: p.pos.length / 3, type: 'VEC3', min, max }, { bufferView: bv + 1, componentType: 5123, count: p.idx.length, type: 'SCALAR' });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 }] });
    nodes.push({ name: `part:${p.name}`, mesh: meshes.length - 1, ...(p.translation ? { translation: p.translation } : {}), ...(p.extras ? { extras: p.extras } : {}) });
  }
  for (const m of markers) nodes.push({ name: m.name, translation: m.translation, ...(m.extras ? { extras: m.extras } : {}) });
  (nodes[0] as { children: number[] }).children = nodes.slice(1).map((_, i) => i + 1);
  const bin = Buffer.concat(chunks);
  const json = { asset: { version: '2.0', generator }, scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, accessors, bufferViews, buffers: [{ byteLength: bin.length }] };
  let j = Buffer.from(JSON.stringify(json)); if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - (j.length % 4), 32)]);
  const out = Buffer.alloc(12 + 8 + j.length + 8 + bin.length);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16); j.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); bin.copy(out, 28 + j.length);
  return out;
}

/* ---------- cube ---------- */
const sgn = (v: number): string => (v < 0 ? 'm' : v > 0 ? 'p' : 'z');
/** Same ids as `solvedCube()` in @vession/authoring (cubie `c<x><y><z>`, sticker `<cubie>_<face>`); asserted equal in the family proof. */
export const cubieId = (p: readonly number[]): string => `c${p.map(sgn).join('')}`;

export function cubeSemantics(): { parts: string[]; anchors: string[]; actions: string[] } {
  const parts: string[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (!x && !y && !z) continue;
    const id = cubieId([x, y, z]); parts.push(id);
    for (const fc of FACES) if (fc.n[0] * x + fc.n[1] * y + fc.n[2] * z === 1) parts.push(`${id}_${fc.f}`);
  }
  const names = FACES.map((f) => f.f);
  return { parts, anchors: ['core', ...names.map((f) => `face-${f}`)], actions: names.map((f) => `turn-${f}`) };
}

export function buildCubeGlb(r: CubeFamilySpec, tier: RichTier): Uint8Array {
  if (!ID.test(r.id) || !(r.size >= 0.02 && r.size <= 2)) throw new AssetError('recipe', 'invalid cube recipe');
  const c = r.size / 3, h = (c / 2) * 0.96, parts: PartDef[] = [], markers: MarkerDef[] = [];
  const body = boxMesh(h, tier === 'high' ? h * 0.18 : 0);
  const sh = h * 0.78, sticker = (fc: (typeof FACES)[number]): { pos: number[]; idx: number[] } => {
    const pos: number[] = [], idx: number[] = [], e = h * 1.002;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) pos.push(fc.n[0] * e + fc.u[0] * su * sh + fc.v[0] * sv * sh, fc.n[1] * e + fc.u[1] * su * sh + fc.v[1] * sv * sh, fc.n[2] * e + fc.u[2] * su * sh + fc.v[2] * sv * sh);
    tri(pos, idx, 0, 1, 2, fc.n); tri(pos, idx, 0, 2, 3, fc.n); return { pos, idx };
  };
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (!x && !y && !z) continue;
    const id = cubieId([x, y, z]), t: V3 = [x * c, y * c, z * c], n = [x, y, z].filter((v) => v).length;
    parts.push({ name: id, ...body, translation: t, extras: { kind: n === 3 ? 'corner' : n === 2 ? 'edge' : 'centre' } });
    for (const fc of FACES) if (fc.n[0] * x + fc.n[1] * y + fc.n[2] * z === 1) parts.push({ name: `${id}_${fc.f}`, ...sticker(fc), translation: t, extras: { homeFace: fc.f } });
  }
  markers.push({ name: 'anchor:core', translation: [0, 0, 0] });
  for (const fc of FACES) {
    markers.push({ name: `anchor:face-${fc.f}`, translation: [fc.n[0] * r.size / 2, fc.n[1] * r.size / 2, fc.n[2] * r.size / 2] });
    markers.push({ name: `action:turn-${fc.f}`, translation: [0, 0, 0], extras: { kind: 'rotate-layer', axis: fc.n, layerCubiesWhere: `position along axis = ${fc.n.reduce((a, b) => a + b, 0)}` } });
  }
  return assemble(r.id, 'vession-recipe-cube', parts, markers);
}

/* ---------- gears ---------- */
function gearOutline(teeth: number, m: number, tier: RichTier): [number, number][] {
  const r = (m * teeth) / 2, root = r - 1.25 * m, outer = r + m, mid = root + 0.4 * (outer - root), P = (Math.PI * 2) / teeth;
  const prof: [number, number][] = tier === 'high'
    ? [[root, 0], [root, 0.1], [mid, 0.22], [outer, 0.34], [outer, 0.66], [mid, 0.78], [root, 0.9]]
    : [[root, 0], [root, 0.12], [outer, 0.36], [outer, 0.64], [root, 0.88]];
  const pts: [number, number][] = [];
  for (let k = 0; k < teeth; k++) for (const [rad, f] of prof) { const a = (k + f) * P; pts.push([Math.cos(a) * rad, Math.sin(a) * rad]); }
  return pts;
}
export function gearSemantics(r: GearFamilySpec): { parts: string[]; anchors: string[]; actions: string[] } {
  return { parts: r.gears.flatMap((g) => [g.id, `${g.id}-hub`]), anchors: r.gears.flatMap((g) => [`${g.id}-axis`, `${g.id}-pitch`]), actions: r.gears.map((g) => `spin-${g.id}`) };
}
export function buildGearGlb(r: GearFamilySpec, tier: RichTier): Uint8Array {
  if (!ID.test(r.id) || !(r.module > 0) || !(r.thickness > 0) || !r.gears.length || r.gears.length > 8 || r.gears.some((g) => !ID.test(g.id) || !Number.isInteger(g.teeth) || g.teeth < 6 || g.teeth > 120)) throw new AssetError('recipe', 'invalid gear recipe');
  const ids = r.gears.map((g) => g.id); if (new Set(ids).size !== ids.length) throw new AssetError('recipe', 'duplicate gear id');
  const parts: PartDef[] = [], markers: MarkerDef[] = [], hubN = tier === 'high' ? 32 : 10;
  for (const g of r.gears) {
    const pr = (r.module * g.teeth) / 2, t: V3 = [g.x, g.y, 0];
    parts.push({ name: g.id, ...extrude(gearOutline(g.teeth, r.module, tier), r.thickness), translation: t, extras: { teeth: g.teeth, module: r.module } });
    const hub = Array.from({ length: hubN }, (_, i): [number, number] => [Math.cos((i / hubN) * Math.PI * 2) * pr * 0.2, Math.sin((i / hubN) * Math.PI * 2) * pr * 0.2]);
    parts.push({ name: `${g.id}-hub`, ...extrude(hub, r.thickness * 1.6), translation: t });
    markers.push({ name: `anchor:${g.id}-axis`, translation: t }, { name: `anchor:${g.id}-pitch`, translation: [g.x + pr, g.y, 0] });
    markers.push({ name: `action:spin-${g.id}`, translation: t, extras: { kind: 'rotate', axis: [0, 0, 1] } });
  }
  return assemble(r.id, 'vession-recipe-gear', parts, markers);
}
