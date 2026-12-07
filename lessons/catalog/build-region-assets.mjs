// I12 demo assets (original procedural geometry, no third-party source): road, workshop and yard. Trees, lamps and grounds are reused; round and
// detailed things have three levels of detail with the same bounds, so anchors do not move when the level changes.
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

/** A closed tapered prism about Y, flat shaded, base at `y`. `sides` divisible by 4 keeps the same X and Z extents at every level. */
function prism(sides, bottom, top, height, [x, y, z] = [0, 0, 0]) {
  const position = [], normal = [], index = [];
  const point = (i, r, h) => { const a = (i * 2 * Math.PI) / sides; return [x + r * Math.cos(a), y + h, z + r * Math.sin(a)]; };
  const face = (points) => {
    const [p, q, , s] = points, u = q.map((v, k) => v - p[k]), w = (s ?? points[2]).map((v, k) => v - p[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    const from = position.length / 3;
    for (const v of points) { position.push(...v); normal.push(...n.map((c) => c / l)); }
    for (let k = 1; k + 1 < points.length; k++) index.push(from, from + k, from + k + 1);
  };
  for (let i = 0; i < sides; i++) face(top > 0 ? [point(i, bottom, 0), point(i, top, height), point(i + 1, top, height), point(i + 1, bottom, 0)] : [point(i, bottom, 0), point(i, 0, height), point(i + 1, bottom, 0)]);
  const ring = Array.from({ length: sides }, (_, i) => i);
  if (top > 0) face([...ring].reverse().map((i) => point(i, top, height)));
  face(ring.map((i) => point(i, bottom, 0)));
  return { position, normal, index };
}
/** An axis-aligned box, base at `y`. */
function box(w, h, d, [x, y, z] = [0, 0, 0]) {
  const position = [], normal = [], index = [];
  const c = (i, j, k) => [x + (i - 0.5) * w, y + j * h, z + (k - 0.5) * d];
  for (const [n, q] of [[[1, 0, 0], [c(1, 0, 1), c(1, 0, 0), c(1, 1, 0), c(1, 1, 1)]], [[-1, 0, 0], [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)]], [[0, 1, 0], [c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0)]], [[0, -1, 0], [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)]], [[0, 0, 1], [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)]], [[0, 0, -1], [c(1, 0, 0), c(0, 0, 0), c(0, 1, 0), c(1, 1, 0)]]]) {
    const from = position.length / 3; for (const p of q) { position.push(...p); normal.push(...n); } index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  }
  return { position, normal, index };
}

/** One GLB of coloured parts `[mesh, rgb]`. `fit` and `centre` are how a lesson places it at true size. */
async function glb(name, parts) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const mesh = doc.createMesh(name);
  for (const [m, rgb] of parts) mesh.addPrimitive(doc.createPrimitive().setMaterial(doc.createMaterial().setBaseColorFactor([...rgb, 1]).setRoughnessFactor(0.8).setMetallicFactor(0))
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(m.position))).setAttribute('NORMAL', accessor('VEC3', new Float32Array(m.normal))).setIndices(accessor('SCALAR', new Uint16Array(m.index))));
  doc.createScene().addChild(doc.createNode(name).setMesh(mesh));
  const bytes = await new NodeIO().writeBinary(doc);
  const report = inspectGlb(bytes); // the player's own bounds and safety check
  if (!report.ok) throw new Error(`${name}: ${report.problem}`);
  const hash = createHash('sha256').update(bytes).digest('hex');
  await writeFile(new URL(`assets/${hash}`, OUT), bytes);
  const all = parts.flatMap(([m]) => m.position);
  const range = [0, 1, 2].map((k) => { const v = all.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)]; });
  return { hash, bytes: bytes.length, triangles: parts.reduce((s, [m]) => s + m.index.length / 3, 0), fit: Math.max(...range.map(([a, b]) => b - a)), centre: range.map(([a, b]) => (a + b) / 2) };
}
async function levels(role, parts) {
  const variants = [];
  for (const [level, sides] of [32, 12, 4].entries()) variants.push(await glb(`${role}-lod${level}`, parts(sides, level)));
  for (const v of variants) if (Math.abs(v.fit - variants[0].fit) > variants[0].fit * 0.02 || v.centre.some((c, k) => Math.abs(c - variants[0].centre[k]) > 0.05)) throw new Error(`${role}: levels of detail differ in bounds`);
  return { role, variants };
}

const white = [0.85, 0.85, 0.8], dark = [0.12, 0.12, 0.13], bark = [0.3, 0.18, 0.08], leaf = [0.12, 0.42, 0.16], brick = [0.62, 0.25, 0.18], roof = [0.2, 0.22, 0.28];
const tree = await levels('tree', (sides) => [[prism(sides, 0.25, 0.2, 1.2), bark], [prism(sides, 1.2, 0, 2.6, [0, 1.2, 0]), leaf]]);
const lamp = await levels('lamp', (sides) => [[prism(sides, 0.12, 0.08, 3.2), dark], [prism(sides, 0.35, 0.35, 0.3, [0, 3.2, 0]), [0.95, 0.8, 0.3]]]);
const workshop = await levels('building', (_, level) => [[box(9, 3.6, 4), brick], [box(9.4, 0.4, 4.4, [0, 3.6, 0]), roof],
  // doors and windows are the first detail to go
  ...(level < 2 ? [[box(2.2, 2.6, 0.1, [-2, 0, 2.05]), dark], ...[1, 2.8].map((x) => [box(1.2, 1, 0.1, [x, 1.4, 2.05]), white])] : [])]);
const crates = await levels('crates', (sides) => [[box(1.2, 1.2, 1.2), bark], [box(1, 1, 1, [1.3, 0, 0.1]), bark], [prism(sides, 0.5, 0.5, 1.3, [-1.3, 0, 0]), [0.15, 0.3, 0.6]]]);
const road = { role: 'road', variants: [await glb('road', [[box(20, 0.1, 3.2), dark], ...[-8, -4, 0, 4, 8].map((x) => [box(1.6, 0.02, 0.14, [x, 0.1, 0]), white])])] };
const ground = async (name, rgb) => ({ role: 'ground', variants: [await glb(`${name}-ground`, [[box(20, 0.1, 14), rgb]])] });

// [role asset, x offset from the region centre, z]
const grounds = [await ground('road', [0.22, 0.4, 0.2]), await ground('workshop', [0.45, 0.42, 0.38]), await ground('yard', [0.3, 0.45, 0.18])];
const plan = [
  { id: 'road', x: 0, neighbours: ['workshop'], items: [[grounds[0], 0, -2], [road, 0, 2], [tree, -6, -3], [tree, 2, -5], [tree, 7, -2], [lamp, -2, -0.2]] },
  { id: 'workshop', x: 20, neighbours: ['road', 'yard'], items: [[grounds[1], 0, -2], [road, 0, 2], [workshop, 0, -4], [lamp, -6, -0.2], [lamp, 6, -0.2]] },
  { id: 'yard', x: 40, neighbours: ['workshop'], items: [[grounds[2], 0, -2], [road, 0, 2], [crates, -3, -2], [tree, 3, -4], [tree, 7, -3], [lamp, 2, -0.2]] },
];
const regions = plan.map((r) => ({
  id: r.id, centre: [r.x, 0, 0], radius: 10, neighbours: r.neighbours,
  assets: [...new Map(r.items.map(([a], i) => [a, { role: a.role, variants: a.variants }])).values()],
  // a placement's base asset is level 0; y = 0 is the ground surface
  placements: r.items.map(([a, x, z], i) => ({ id: `${r.id}_${a.role}_${i}`, hash: a.variants[0].hash, at: [r.x + x, a.role === 'ground' ? -0.1 : 0, z] })),
}));
// Validate the manifest with the module that will consume it.
new RegionResidency(regions.map(({ placements: _, ...r }) => r), { profile: 'low-mobile', load: async () => null, release: () => {} }).dispose();
await writeFile(new URL('manifest.json', OUT), JSON.stringify({ license: 'original procedural geometry', regions }, null, 1));
console.log(`wrote local/regions: ${regions.length} regions, ${regions.flatMap((r) => r.assets.flatMap((a) => a.variants)).length} GLB variants`);
