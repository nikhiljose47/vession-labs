// Pack the Blender-prepared launch models for Vession and record their digests in local/f9/parts.json.
//   blender -b --factory-startup -P lessons/catalog/f9-rocket-blender.py -- local/f9 && node lessons/catalog/build-f9-pack.mjs
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, prune } from '@gltf-transform/functions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const root = fileURLToPath(new URL('../../local/f9/', import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await mkdir(`${root}assets`, { recursive: true });
const parts = {};
for (const name of ['rocket', 'tower', 'pad']) {
  const document = await io.read(`${root}${name}-raw.glb`);
  await document.transform(dedup(), prune());
  const glb = await io.writeBinary(document);
  const report = inspectGlb(glb, { textured: true });
  if (!report.ok) throw new Error(`${name}: ${report.problem}`);
  const sha256 = createHash('sha256').update(glb).digest('hex');
  await writeFile(`${root}assets/${sha256}`, glb);
  const nodes = document.getRoot().listNodes().map((n) => n.getMesh()).filter(Boolean);
  const triangles = nodes.flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  const { min, max } = getBounds(document.getRoot().listScenes()[0]);
  const fit = Math.max(...max.map((v, i) => v - min[i]));
  const centre = min.map((v, i) => (v + max[i]) / 2);
  parts[name] = { sha256, sizeBytes: glb.length, triangles, min, max, fit, centre };
  console.log(name, JSON.stringify({ sizeBytes: glb.length, triangles, min: min.map((v) => +v.toFixed(2)), max: max.map((v) => +v.toFixed(2)), fit: +fit.toFixed(2) }));
}
await writeFile(`${root}parts.json`, JSON.stringify(parts, null, 1));
