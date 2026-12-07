// I12 demo assets (original, procedural): three regions, each with a ground and a landmark at three levels of detail.
//   npm run build && node lessons/catalog/build-region-assets.mjs
// Writes local/regions/assets/<sha256> (GLB) and local/regions/manifest.json in the RegionSpec shape of runtime/src/world/regions.ts.
// Assets only: no lesson and no player wiring.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Document, NodeIO } from '@gltf-transform/core';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { RegionResidency } from '../../packages/runtime/dist/world/index.js';

const OUT = new URL('../../local/regions/', import.meta.url);
await mkdir(new URL('assets/', OUT), { recursive: true });

/** A closed prism with `sides` faces (4 is a box), flat shaded, base at y = 0. */
function prism(sides, radius, height) {
  const position = [], normal = [], index = [];
  const point = (i, y) => { const a = ((i + 0.5) * 2 * Math.PI) / sides; return [radius * Math.cos(a), y, radius * Math.sin(a)]; };
  const face = (points, n) => { const from = position.length / 3; for (const p of points) { position.push(...p); normal.push(...n); } for (let k = 1; k + 1 < points.length; k++) index.push(from, from + k, from + k + 1); };
  for (let i = 0; i < sides; i++) {
    const a = ((i + 1) * 2 * Math.PI) / sides;
    face([point(i, 0), point(i, height), point(i + 1, height), point(i + 1, 0)], [Math.cos(a), 0, Math.sin(a)]);
  }
  const ring = Array.from({ length: sides }, (_, i) => i);
  face([...ring].reverse().map((i) => point(i, height)), [0, 1, 0]);
  face(ring.map((i) => point(i, 0)), [0, -1, 0]);
  return { position, normal, index };
}

async function glb(name, mesh, rgb) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const material = doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(0.8).setMetallicFactor(0);
  const primitive = doc.createPrimitive().setMaterial(material)
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(mesh.position)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(mesh.normal)))
    .setIndices(accessor('SCALAR', new Uint16Array(mesh.index)));
  doc.createScene().addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
  const bytes = await new NodeIO().writeBinary(doc);
  inspectGlb(bytes); // the player's own bounds and safety check
  const hash = createHash('sha256').update(bytes).digest('hex');
  await writeFile(new URL(`assets/${hash}`, OUT), bytes);
  return { hash, bytes: bytes.length, triangles: mesh.index.length / 3 };
}

const plan = [
  { id: 'road', x: 0, neighbours: ['workshop'], ground: [0.25, 0.25, 0.28], landmark: [0.9, 0.7, 0.1], height: 3 },
  { id: 'workshop', x: 20, neighbours: ['road', 'yard'], ground: [0.45, 0.35, 0.25], landmark: [0.7, 0.2, 0.15], height: 4 },
  { id: 'yard', x: 40, neighbours: ['workshop'], ground: [0.2, 0.45, 0.2], landmark: [0.2, 0.35, 0.7], height: 2 },
];
const regions = [];
for (const r of plan) {
  const ground = await glb(`${r.id}-ground`, prism(4, 12, 0.2), r.ground);
  const variants = [];
  for (const [level, sides] of [64, 16, 6].entries()) variants.push(await glb(`${r.id}-landmark-lod${level}`, prism(sides, 1.5, r.height), r.landmark));
  regions.push({ id: r.id, centre: [r.x, 0, 0], radius: 10, neighbours: r.neighbours, assets: [{ role: 'ground', variants: [ground] }, { role: 'landmark', variants }] });
}
// Validate the manifest with the module that will consume it.
new RegionResidency(regions, { profile: 'low-mobile', load: async () => null, release: () => {} }).dispose();
await writeFile(new URL('manifest.json', OUT), JSON.stringify({ license: 'original procedural geometry', regions }, null, 1));
console.log(`wrote local/regions: ${regions.length} regions, ${regions.flatMap((r) => r.assets.flatMap((a) => a.variants)).length} GLB variants`);
