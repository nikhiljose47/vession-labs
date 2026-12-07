import { describe, expect, it } from 'vitest';
import { SpatialGenerator as G, spatialGenerator } from '@vession/protocol';
import { buildSpatialMesh } from '@vession/runtime/spatial';

const U = 1_000_000;
const samples: [string, number, number[]][] = [
  ['group', G.GROUP, []], ['box', G.BOX, [U, U, U]], ['sphere', G.SPHERE, [U, 24]],
  ['cylinder', G.CYLINDER, [U, U, 16]], ['extrude', G.EXTRUDE, [200000, 4, 0, 0, U, 0, U, U, 0, U]],
  ['tube', G.TUBE, [50000, 8, 3, 0, 0, 0, U, 0, 0, U, U, 0]],
  ['helix', G.HELIX, [500000, 200000, 3000, 30000, 96]],
  ['radial', G.RADIAL, [G.BOX, 6, 800000, 2, 100000, 100000, 100000]],
  ['gear', G.GEAR, [12, 50000, 120000]], ['turbine', G.TURBINE, [5, U, 300000]],
  ['ball and stick', G.BALL_STICK, [2, 1, 0, 0, 0, 60000, 200000, 0, 0, 30000, 0, 1]],
];

describe('bounded spatial generators', () => {
  it.each(samples)('%s builds finite deterministic meshes with the declared cost', (_name, kind, params) => {
    const spec = spatialGenerator(kind, 1)!;
    expect(spec.check(params)).toBeNull();
    const first = buildSpatialMesh(kind, 1, params);
    const second = buildSpatialMesh(kind, 1, params);
    expect(first.triangles).toBe(spec.cost(params).triangles);
    expect(first.instances).toBe(spec.cost(params).instances);
    expect(first.parts.length).toBe(second.parts.length);
    const checkedMeshes = new Set<unknown>();
    for (let i = 0; i < first.parts.length; i++) {
      const mesh = first.parts[i]!.mesh;
      expect([...mesh.positions].every(Number.isFinite)).toBe(true);
      expect([...mesh.normals].every(Number.isFinite)).toBe(true);
      expect(mesh.positions).toEqual(second.parts[i]!.mesh.positions);
      if (checkedMeshes.has(mesh)) continue;
      checkedMeshes.add(mesh);
      for (let n = 0; n < mesh.normals.length; n += 3) {
        expect(Math.hypot(mesh.normals[n]!, mesh.normals[n + 1]!, mesh.normals[n + 2]!)).toBeCloseTo(1, 4);
      }
      const edges = new Map<string, number>();
      const key = (v: number[]): string => v.map(x => Math.round(x * 100000)).join(',');
      for (let t = 0; t < mesh.triangles; t++) {
        const vertex = (k: number): number[] => [mesh.positions[9 * t + 3 * k]!, mesh.positions[9 * t + 3 * k + 1]!, mesh.positions[9 * t + 3 * k + 2]!];
        const a = vertex(0), b = vertex(1), c = vertex(2);
        const ab = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
        const ac = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
        const normal = [ab[1]! * ac[2]! - ab[2]! * ac[1]!, ab[2]! * ac[0]! - ab[0]! * ac[2]!, ab[0]! * ac[1]! - ab[1]! * ac[0]!];
        if (Math.hypot(...normal) > 1e-12) {
          const dot = normal.reduce((sum, value, axis) => sum + value * (mesh.normals[9 * t + axis]! + mesh.normals[9 * t + 3 + axis]! + mesh.normals[9 * t + 6 + axis]!), 0);
          expect(dot).toBeGreaterThan(0);
        }
        const vertices = [a, b, c];
        for (let k = 0; k < 3; k++) {
          const edge = `${key(vertices[k]!)}>${key(vertices[(k + 1) % 3]!)}`;
          edges.set(edge, (edges.get(edge) ?? 0) + 1);
        }
      }
      for (const [edge, count] of edges) {
        const [a, b] = edge.split('>');
        if (a !== b) { expect(count).toBe(1); expect(edges.get(`${b}>${a}`)).toBe(1); }
      }
    }
  });

  it('refuses a mesh exceeding the scene triangle budget before allocation', () => {
    expect(() => buildSpatialMesh(G.SPHERE, 1, [U, 128])).toThrow(/over the scene budget/);
  });
  it('reuses a cached build for identical bounded parameters', () => {
    const cache = new Map();
    expect(buildSpatialMesh(G.GEAR, 1, [12, 50000, 120000], cache)).toBe(buildSpatialMesh(G.GEAR, 1, [12, 50000, 120000], cache));
  });
});
