#!/usr/bin/env node
/**
 * Writes the project's own sample model: a piston with its connecting rod, as a binary glTF 2.0 (GLB) file with plain
 * PBR material factors (no textures, no extensions, no animation). The geometry is generated here from first principles,
 * so the file is original to this repository and carries the licence recorded in assets/models/CATALOG.json (CC0-1.0).
 *
 * Usage: node tools/quality/make-sample-glb.mjs [outDir]   (default: assets/models)
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'assets/models';
const TAU = Math.PI * 2;

/** A triangle soup builder: flat arrays of positions, normals and 32-bit indices. */
class Soup {
  p = []; n = []; i = [];
  vert(x, y, z, nx, ny, nz) { this.p.push(x, y, z); this.n.push(nx, ny, nz); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  /** A capped cylinder about the Y axis from y0 to y1, radius r, with `seg` sides; centred at (cx, cz). */
  cylinder(cx, cz, r, y0, y1, seg) {
    for (let k = 0; k < seg; k++) {
      const a0 = (TAU * k) / seg, a1 = (TAU * (k + 1)) / seg;
      const [c0, s0, c1, s1] = [Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)];
      const v = [
        this.vert(cx + r * c0, y0, cz + r * s0, c0, 0, s0), this.vert(cx + r * c1, y0, cz + r * s1, c1, 0, s1),
        this.vert(cx + r * c1, y1, cz + r * s1, c1, 0, s1), this.vert(cx + r * c0, y1, cz + r * s0, c0, 0, s0),
      ];
      this.tri(v[0], v[2], v[1]); this.tri(v[0], v[3], v[2]);
      const top = [this.vert(cx, y1, cz, 0, 1, 0), this.vert(cx + r * c0, y1, cz + r * s0, 0, 1, 0), this.vert(cx + r * c1, y1, cz + r * s1, 0, 1, 0)];
      this.tri(top[0], top[2], top[1]);
      const bot = [this.vert(cx, y0, cz, 0, -1, 0), this.vert(cx + r * c0, y0, cz + r * s0, 0, -1, 0), this.vert(cx + r * c1, y0, cz + r * s1, 0, -1, 0)];
      this.tri(bot[0], bot[1], bot[2]);
    }
  }
  /** A capped cylinder about the Z axis from z0 to z1, radius r, centred at (cx, cy). */
  cylinderZ(cx, cy, r, z0, z1, seg) {
    for (let k = 0; k < seg; k++) {
      const a0 = (TAU * k) / seg, a1 = (TAU * (k + 1)) / seg;
      const [c0, s0, c1, s1] = [Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)];
      const v = [
        this.vert(cx + r * c0, cy + r * s0, z0, c0, s0, 0), this.vert(cx + r * c1, cy + r * s1, z0, c1, s1, 0),
        this.vert(cx + r * c1, cy + r * s1, z1, c1, s1, 0), this.vert(cx + r * c0, cy + r * s0, z1, c0, s0, 0),
      ];
      this.tri(v[0], v[1], v[2]); this.tri(v[0], v[2], v[3]);
      const front = [this.vert(cx, cy, z1, 0, 0, 1), this.vert(cx + r * c0, cy + r * s0, z1, 0, 0, 1), this.vert(cx + r * c1, cy + r * s1, z1, 0, 0, 1)];
      this.tri(front[0], front[1], front[2]);
      const back = [this.vert(cx, cy, z0, 0, 0, -1), this.vert(cx + r * c0, cy + r * s0, z0, 0, 0, -1), this.vert(cx + r * c1, cy + r * s1, z0, 0, 0, -1)];
      this.tri(back[0], back[2], back[1]);
    }
  }
  /** An axis-aligned box. */
  box(x0, y0, z0, x1, y1, z1) {
    const f = (nx, ny, nz, pts) => { const v = pts.map(([x, y, z]) => this.vert(x, y, z, nx, ny, nz)); this.tri(v[0], v[1], v[2]); this.tri(v[0], v[2], v[3]); };
    f(0, 0, 1, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    f(0, 0, -1, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    f(1, 0, 0, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    f(-1, 0, 0, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    f(0, 1, 0, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    f(0, -1, 0, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  }
}

// Piston crown and skirt (Y up), two rings, a gudgeon pin along Z, a slim rod and the big end. Metres, about 0.30 m tall.
const piston = new Soup(); piston.cylinder(0, 0, 0.045, 0.2, 0.28, 40);
const rings = new Soup(); rings.cylinder(0, 0, 0.0475, 0.262, 0.268, 40); rings.cylinder(0, 0, 0.0475, 0.246, 0.252, 40);
const pin = new Soup(); pin.cylinderZ(0, 0.225, 0.011, -0.04, 0.04, 24);
const rod = new Soup(); rod.box(-0.012, 0.03, -0.007, 0.012, 0.225, 0.007);
const bigEnd = new Soup(); bigEnd.cylinderZ(0, 0.03, 0.03, -0.022, 0.022, 32);

const parts = [
  { name: 'piston', soup: piston, color: [0.78, 0.8, 0.84, 1], metallic: 1.0, rough: 0.28 },
  { name: 'rings', soup: rings, color: [0.35, 0.37, 0.4, 1], metallic: 1.0, rough: 0.4 },
  { name: 'pin', soup: pin, color: [0.9, 0.9, 0.92, 1], metallic: 1.0, rough: 0.2 },
  { name: 'rod', soup: rod, color: [0.62, 0.64, 0.68, 1], metallic: 1.0, rough: 0.35 },
  { name: 'bigend', soup: bigEnd, color: [0.7, 0.5, 0.2, 1], metallic: 0.9, rough: 0.3 },
];

// ---- assemble the glTF JSON and binary chunk (float32 positions/normals, uint32 indices, 4-byte aligned)
const chunks = [], views = [], accessors = [], meshes = [], materials = [], nodes = [];
let offset = 0, triangles = 0;
const push = (buf, target) => {
  const bytes = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  chunks.push(bytes);
  views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
  offset += bytes.length;
  return views.length - 1;
};
for (const [index, part] of parts.entries()) {
  const pos = new Float32Array(part.soup.p), nor = new Float32Array(part.soup.n), idx = new Uint32Array(part.soup.i);
  triangles += idx.length / 3;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < pos.length; k += 3) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], pos[k + a]); max[a] = Math.max(max[a], pos[k + a]); }
  const vp = push(pos, 34962), vn = push(nor, 34962), vi = push(idx, 34963);
  accessors.push({ bufferView: vp, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
  accessors.push({ bufferView: vn, componentType: 5126, count: nor.length / 3, type: 'VEC3' });
  accessors.push({ bufferView: vi, componentType: 5125, count: idx.length, type: 'SCALAR' });
  materials.push({ name: part.name, pbrMetallicRoughness: { baseColorFactor: part.color, metallicFactor: part.metallic, roughnessFactor: part.rough } });
  meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: index * 3, NORMAL: index * 3 + 1 }, indices: index * 3 + 2, material: index, mode: 4 }] });
  nodes.push({ name: part.name, mesh: index });
}
const json = {
  asset: { version: '2.0', generator: 'vession make-sample-glb.mjs (original geometry)' },
  scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews: views,
  buffers: [{ byteLength: offset }],
};
const pad = (buf, byte) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, byte)]);
const jsonChunk = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
const binChunk = pad(Buffer.concat(chunks), 0);
const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(total, 8);
const head = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
const glb = Buffer.concat([header, head(jsonChunk.length, 0x4e4f534a), jsonChunk, head(binChunk.length, 0x004e4942), binChunk]);

mkdirSync(outDir, { recursive: true });
const sha = createHash('sha256').update(glb).digest('hex');
writeFileSync(join(outDir, 'piston-rod.glb'), glb);
console.log(JSON.stringify({ file: join(outDir, 'piston-rod.glb'), bytes: glb.length, sha256: sha, triangles }));
