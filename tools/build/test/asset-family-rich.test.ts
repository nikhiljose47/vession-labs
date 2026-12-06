import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BlobStore } from '../src/foundation/assets.js';
import { AssetFamilies, MOBILE_MODEL_BYTES, buildRecipeGlb, summarizeGlb, type CubeFamilySpec, type GearFamilySpec } from '../src/foundation/asset-family.js';
import { cubeSemantics, cubieId } from '../src/foundation/asset-family-rich.js';

const cube: CubeFamilySpec = { id: 'cube', kind: 'cube', size: 0.057 };
const gears: GearFamilySpec = { id: 'gears', kind: 'gear', module: 0.004, thickness: 0.006, gears: [{ id: 'g20', teeth: 20, x: 0, y: 0 }, { id: 'g12', teeth: 12, x: 0.064, y: 0 }] };
const rights = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'commercial-playback', 'redistribution'] as never, evidence: 'procedural geometry computed in-repo' };

/** Parse one named part out of a recipe GLB: positions and 16-bit indices. */
function part(glb: Uint8Array, name: string): { pos: Float32Array; idx: Uint16Array } {
  const dv = new DataView(glb.buffer, glb.byteOffset), jl = dv.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jl))) as { nodes: { name: string; mesh?: number }[]; meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[]; accessors: { bufferView: number }[]; bufferViews: { byteOffset: number; byteLength: number }[] };
  const node = j.nodes.find((n) => n.name === `part:${name}`)!, p = j.meshes[node.mesh!]!.primitives[0]!;
  const bin = new Uint8Array(glb.subarray(28 + jl)), pv = j.bufferViews[j.accessors[p.attributes.POSITION]!.bufferView]!, iv = j.bufferViews[j.accessors[p.indices]!.bufferView]!;
  return { pos: new Float32Array(bin.buffer.slice(pv.byteOffset, pv.byteOffset + pv.byteLength)), idx: new Uint16Array(bin.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength)) };
}
/** Closed (every directed edge has exactly one reverse) and outward-oriented (positive signed volume). */
function closedAndOutward(m: { pos: Float32Array; idx: Uint16Array }): { open: number; volume: number } {
  const edges = new Map<string, number>(); let volume = 0;
  const P = (i: number): number[] => [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!];
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t]!, m.idx[t + 1]!, m.idx[t + 2]!], A = P(a), B = P(b), C = P(c);
    const u = B.map((v, i) => v - A[i]!), w = C.map((v, i) => v - A[i]!), n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    volume += (A[0]! * n[0]! + A[1]! * n[1]! + A[2]! * n[2]!) / 6;
    for (const [x, y] of [[a, b], [b, c], [c, a]] as const) edges.set(`${x}>${y}`, (edges.get(`${x}>${y}`) ?? 0) + 1);
  }
  let open = 0; for (const [k, n] of edges) { const [x, y] = k.split('>'); if (n !== 1 || edges.get(`${y}>${x}`) !== 1) open++; }
  return { open, volume };
}

describe('AM08 rich cube and gear families', () => {
  it('cube: 26 cubies and 54 stickers, ids follow the authoring convention, 6 face actions', () => {
    const s = cubeSemantics();
    expect(s.parts.filter((p) => !p.includes('_'))).toHaveLength(26);
    expect(s.parts.filter((p) => p.includes('_'))).toHaveLength(54);
    expect(cubieId([-1, 0, 1])).toBe('cmzp');
    expect(s.parts).toContain('cppp_U'); expect(s.parts).not.toContain('czzz');
    expect([...s.actions].sort()).toEqual(['turn-B', 'turn-D', 'turn-F', 'turn-L', 'turn-R', 'turn-U']);
  });
  it.each([['cube', cube], ['gears', gears]] as const)('%s: both tiers share the exact semantic surface; only detail differs', (_n, spec) => {
    const hi = summarizeGlb(buildRecipeGlb(spec, 'high')), lo = summarizeGlb(buildRecipeGlb(spec, 'low'));
    expect([lo.parts, lo.anchors, lo.actions]).toEqual([hi.parts, hi.anchors, hi.actions]);
    expect(lo.triangles).toBeLessThan(hi.triangles); expect(lo.bytes).toBeLessThan(hi.bytes);
  });
  it('cube triangle budget is exact: 26 cubies x (44 or 12) + 54 stickers x 2', () => {
    expect(summarizeGlb(buildRecipeGlb(cube, 'high')).triangles).toBe(26 * 44 + 54 * 2);
    expect(summarizeGlb(buildRecipeGlb(cube, 'low')).triangles).toBe(26 * 12 + 54 * 2);
  });
  it('meshes are watertight and outward-facing (positive volume), box volume matches the analytic value', () => {
    const lo = closedAndOutward(part(buildRecipeGlb(cube, 'low'), 'cmmm')), hi = closedAndOutward(part(buildRecipeGlb(cube, 'high'), 'cmmm'));
    const h = (0.057 / 3 / 2) * 0.96;
    expect(lo.open).toBe(0); expect(hi.open).toBe(0);
    expect(Math.abs(lo.volume / (2 * h) ** 3 - 1)).toBeLessThan(1e-5); // float32 vertices
    expect(hi.volume).toBeGreaterThan(0); expect(hi.volume).toBeLessThan(lo.volume);
    for (const t of ['high', 'low'] as const) for (const id of ['g20', 'g20-hub']) { const r = closedAndOutward(part(buildRecipeGlb(gears, t), id)); expect(r.open).toBe(0); expect(r.volume).toBeGreaterThan(0); }
  });
  it('rejects invalid recipes', () => {
    expect(() => buildRecipeGlb({ ...cube, size: 5 }, 'high')).toThrow();
    expect(() => buildRecipeGlb({ ...gears, gears: [{ id: 'a', teeth: 3, x: 0, y: 0 }] }, 'high')).toThrow();
    expect(() => buildRecipeGlb({ ...gears, gears: [gears.gears[0]!, gears.gears[0]!] }, 'high')).toThrow();
  });
  it('compiler-side selection: explicit 2D never receives a model; required actions are never dropped; mobile prefers the lower tier', () => {
    const dir = mkdtempSync(join(tmpdir(), 'am08-rich-')), fam = new AssetFamilies(new BlobStore(join(dir, 'blobs')), dir);
    fam.create('cube', { rights, source: 'procedural' }); fam.addRecipe('cube', cube);
    for (const v of fam.get('cube').model!.variants) fam.approve(v.digest);
    const two = fam.selectForScene('cube', { mode: '2d' });
    expect(two.kind).toBe('placeholder'); expect(two.digest).toBeUndefined();
    const desk = fam.selectForScene('cube', { mode: '3d', requiredInteractions: ['turn-U'] });
    expect([desk.kind, desk.tier, desk.requiredInteractionsKept]).toEqual(['model', 'high', ['turn-U']]);
    const mob = fam.selectForScene('cube', { mode: '3d', device: 'mobile', requiredInteractions: ['turn-U'] });
    expect([mob.kind, mob.tier]).toEqual(['model', 'low']); expect(mob.bytes).toBeLessThanOrEqual(MOBILE_MODEL_BYTES);
    expect(() => fam.selectForScene('cube', { mode: '3d', requiredInteractions: ['turn-X'] })).toThrow(/essential/);
    expect(fam.selectForScene('cube', { mode: '3d', requiredParts: ['czzz'], essential: false }).kind).toBe('placeholder');
  });
});
