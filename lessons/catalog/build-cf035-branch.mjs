// CF03.5 obstacle asset: an original fallen branch (an irregular 10-sided prism, bark-brown, no third-party data).
//   node lessons/catalog/build-cf035-branch.mjs [--len 2.2] [--thick 0.11] [--id branch-m]
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const L = +arg('len', 2.2), T = +arg('thick', 0.11), ID = arg('id', 'branch-m'), N = 10;
const pos = [], nor = [], idx = [];
const ring = (z, r) => Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2, k = 1 + 0.12 * Math.sin(i * 2.3 + z * 3); return [Math.cos(a) * r * k, T / 2 + Math.sin(a) * r * k * 0.85, z]; });
const r0 = ring(-L / 2, T * 0.5), r1 = ring(L / 2, T * 0.34);
for (let i = 0; i < N; i++) {
  const j = (i + 1) % N, b = pos.length / 3;
  for (const p of [r0[i], r0[j], r1[j], r1[i]]) { pos.push(...p); const c = [p[0], p[1] - T / 2, 0], l = Math.hypot(...c) || 1; nor.push(c[0] / l, c[1] / l, 0); }
  idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
for (const [r, z, flip] of [[r0, -L / 2, true], [r1, L / 2, false]]) {
  const b = pos.length / 3; for (const p of r) { pos.push(...p); nor.push(0, 0, z < 0 ? -1 : 1); }
  for (let i = 1; i < N - 1; i++) idx.push(...(flip ? [b, b + i + 1, b + i] : [b, b + i, b + i + 1]));
}
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(ID);
const mat = doc.createMaterial('bark').setBaseColorFactor([0.30, 0.2, 0.12, 1]).setRoughnessFactor(0.95).setMetallicFactor(0);
const prim = doc.createPrimitive().setMaterial(mat)
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buf));
const node = doc.createNode(ID).setMesh(doc.createMesh(ID).addPrimitive(prim)); scene.addChild(node);
const glb = await new NodeIO().writeBinary(doc);
const report = inspectGlb(glb);
if (!report.ok) throw new Error(`branch: ${report.problem}`);
const sha256 = createHash('sha256').update(glb).digest('hex');
await mkdir(root('local/cf03/assets'), { recursive: true }); await mkdir(root('local/cf035/assets'), { recursive: true });
await writeFile(root(`local/cf03/assets/${sha256}`), glb);
const maxR = T * 0.5 * 1.12;
const meta = { id: ID, family: 'obstacle.branch', version: 1, sha256, sizeBytes: glb.length, triangles: idx.length / 3, license: 'original work for Vession (CC0 intent)', dimensionsM: { w: 2 * maxR, d: L, h: T / 2 + maxR * 0.85 }, origin: 'centre of the length, lying on the ground', collision: { type: 'box' } };
await writeFile(root(`local/cf035/assets/${ID}.json`), JSON.stringify(meta, null, 1));
console.log(ID, meta.triangles, 'triangles', JSON.stringify(meta.dimensionsM));
