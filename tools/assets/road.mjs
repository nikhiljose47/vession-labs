/* global fetch */
// Authoring-time environment generator (never shipped): a curved road with markings, verges, hills, trees and
// roadside furniture as one textured GLB, plus a sky picture. Textures: Poly Haven (CC0), downloaded once.
//   node tools/assets/road.mjs   -> local/assets-prepared/road/{road.glb,sky.jpg,parts.json}
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { roadPoint } from './road-path.mjs';
import { countPrimitives, mergeByMaterial } from './merge.mjs';

const OUT = 'local/assets-prepared/road';
await mkdir(OUT, { recursive: true });
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function fetched(name, url) {
  const path = `${OUT}/${name}`;
  if (!existsSync(path)) {
    const reply = await fetch(url);
    if (!reply.ok) throw new Error(`download of ${name} failed: HTTP ${reply.status}`);
    await writeFile(path, Buffer.from(await reply.arrayBuffer()));
  }
  return readFile(path);
}
const texture = async (id, map) => fetched(`${id}_${map}.jpg`, `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${map}_1k.jpg`);

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('road');
const tex = async (name, id, map) => doc.createTexture(name).setMimeType('image/jpeg').setImage(await sharp(await texture(id, map)).jpeg({ quality: 82 }).toBuffer());
const surface = async (name, id, tint) => doc.createMaterial(name).setBaseColorTexture(await tex(`${name}-c`, id, 'diff')).setBaseColorFactor([...tint, 1])
  .setNormalTexture(await tex(`${name}-n`, id, 'nor_gl')).setMetallicRoughnessTexture(await tex(`${name}-r`, id, 'arm')).setMetallicFactor(0).setRoughnessFactor(1);
const linear = (hex) => [16, 8, 0].map((s) => Math.pow(((hex >> s) & 255) / 255, 2.2));
const flat = (name, hex, rough = 0.85, metal = 0) => doc.createMaterial(name).setBaseColorFactor([...linear(hex), 1]).setRoughnessFactor(rough).setMetallicFactor(metal);

function mesh(name, material, positions, indices, uvs) {
  // Smooth normals from the triangles.
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const u = [0, 1, 2].map((i) => positions[b + i] - positions[a + i]), v = [0, 1, 2].map((i) => positions[c + i] - positions[a + i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const at of [a, b, c]) for (let i = 0; i < 3; i++) normals[at + i] += n[i];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l; normals[i + 1] /= l; normals[i + 2] /= l;
  }
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', new Uint32Array(indices)))
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(positions))).setAttribute('NORMAL', accessor('VEC3', normals));
  if (uvs) prim.setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(uvs)));
  return doc.createMesh(name).addPrimitive(prim);
}
const place = (name, m, t = [0, 0, 0], yaw = 0, s = [1, 1, 1]) => {
  scene.addChild(doc.createNode(name).setMesh(m).setTranslation(t).setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]).setScale(s));
};

/** A flat band following the road from lateral offset a to b (metres, +left of travel), with tiled UVs. */
function ribbon(name, material, a, b, y, { from = -95, to = 95, step = 1, tile = 4 } = {}) {
  const p = [], uv = [], index = [];
  let n = 0;
  for (let z = from; z <= to + 1e-6; z += step, n++) {
    const { x, heading } = roadPoint(z);
    const side = [Math.cos(heading), 0, -Math.sin(heading)];
    for (const offset of [a, b]) {
      p.push(x + side[0] * offset, y, z + side[2] * offset);
      uv.push(offset / tile, z / tile);
    }
    if (n > 0) { const k = (n - 1) * 2; index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  place(name, mesh(name, material, p, index, uv));
}

const asphalt = await surface('asphalt', 'asphalt_01', [0.75, 0.75, 0.75]);
const grass = await surface('grass', 'leafy_grass', [0.55, 0.78, 0.42]);
const gravel = flat('gravel', 0x8a8273, 1);
const white = flat('paint-white', 0xe8e8e2, 0.6);
const yellow = flat('paint-yellow', 0xe0b030, 0.6);
ribbon('carriageway', asphalt, -4.2, 4.2, 0);
ribbon('verge-left', gravel, 4.2, 5.4, -0.012);
ribbon('verge-right', gravel, -5.4, -4.2, -0.012);
ribbon('edge-left', white, 3.75, 3.92, 0.006);
ribbon('edge-right', white, -3.92, -3.75, 0.006);
for (let z = -94, i = 0; z < 90; z += 7, i++) ribbon(`dash-${i}`, yellow, -0.08, 0.08, 0.007, { from: z, to: z + 3.5, step: 0.5 });

// Terrain: a grid that stays flat beside the road and rises into hills far from it.
const hill = (x, z) => {
  const away = Math.max(0, Math.abs(x - roadPoint(z).x) - 14);
  const roll = Math.sin(x * 0.045 + 1.7) * Math.cos(z * 0.037) + 0.6 * Math.sin(x * 0.11 - z * 0.08);
  return -0.05 + Math.min(1, away / 40) * (3 + 3.2 * roll) + Math.max(0, away - 55) * 0.18;
};
{
  const p = [], uv = [], index = [], N = 120, SPAN = 260;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = -SPAN / 2 + (SPAN * i) / N, z = -SPAN / 2 + (SPAN * j) / N;
      p.push(x, hill(x, z), z); uv.push(x / 5, z / 5);
      if (i < N && j < N) { const k = j * (N + 1) + i; index.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2); }
    }
  }
  place('terrain', mesh('terrain', grass, p, index, uv));
}

// A seeded generator keeps the scenery identical on every build.
let seed = 20261203;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x1_0000_0000; };

/** A lumpy crown: a subdivided icosahedron pushed in and out, so no two trees read as perfect balls. */
function blob(name, material, radius, rough) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let level = 0; level < 2; level++) {
    const mids = new Map();
    const mid = (a, b) => { const k = `${Math.min(a, b)}-${Math.max(a, b)}`; if (!mids.has(k)) { mids.set(k, v.length); v.push(v[a].map((c, i) => (c + v[b][i]) / 2)); } return mids.get(k); };
    faces = faces.flatMap(([a, b, c]) => { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  }
  const p = v.flatMap((c) => { const l = Math.hypot(...c), r = radius * (1 + (random() - 0.5) * rough); return c.map((x) => (x / l) * r); });
  return mesh(name, material, p, faces.flat());
}
function column(name, material, r0, r1, height, sides = 8) {
  const p = [], index = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2, j = (i + 1) % sides;
    p.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, height, Math.sin(a) * r1);
    index.push(i * 2, i * 2 + 1, j * 2, j * 2, i * 2 + 1, j * 2 + 1);
  }
  return mesh(name, material, p, index);
}

// Shared meshes, placed many times: one upload, many instances.
const bark = flat('bark', 0x5a3f2a, 1);
const trunk = column('trunk', bark, 0.22, 0.13, 2.4);
const crowns = [0x3f6b2a, 0x5b8233, 0x2f5a31].map((hex, i) => blob(`crown-${i}`, flat(`leaf-${i}`, hex, 0.95), 1.5, 0.42));
const pine = column('pine', flat('needle', 0x2c5233, 1), 1.4, 0.02, 3.6, 11);
let trees = 0;
for (let z = -90; z < 92 && trees < 130; z += 2.6) {
  for (const side of [1, -1]) {
    if (random() < 0.38) continue;
    const offset = side * (8.5 + random() * random() * 34);
    const x = roadPoint(z).x + offset, at = z + random() * 2, y = hill(x, at) - 0.15, s = 0.75 + random() * 0.7;
    if (random() < 0.3) {
      place(`pine-trunk-${trees}`, trunk, [x, y, at], 0, [s * 0.8, s * 0.6, s * 0.8]);
      place(`pine-${trees}`, pine, [x, y + 0.9 * s, at], random() * 6, [s, s * (1 + random() * 0.4), s]);
    } else {
      place(`trunk-${trees}`, trunk, [x, y, at], 0, [s, s, s]);
      place(`crown-${trees}`, crowns[Math.floor(random() * 3)], [x, y + 3.1 * s, at], random() * 6, [s, s * (0.85 + random() * 0.4), s]);
    }
    trees++;
  }
}
// Roadside posts, lamps and a guard rail on the outside of the bend.
const post = column('post', flat('post', 0xdcdcd6, 0.7), 0.07, 0.07, 0.9, 6);
const pole = column('pole', flat('pole', 0x6d7580, 0.4, 0.8), 0.1, 0.07, 5.5, 8);
const lamp = blob('lamp', flat('lamp', 0xfff3c4, 0.4), 0.22, 0);
for (let z = -88, i = 0; z <= 88; z += 11, i++) place(`post-${i}`, post, [roadPoint(z).x - 5.7, 0, z]);
for (let z = -70, i = 0; z <= 70; z += 28, i++) {
  place(`pole-${i}`, pole, [roadPoint(z).x + 6.3, 0, z]);
  place(`lamp-${i}`, lamp, [roadPoint(z).x + 6.3, 5.55, z]);
}
const steel = flat('rail', 0xaeb6bf, 0.35, 0.9);
ribbon('rail-top', steel, -6.35, -6.2, 0.72, { from: 0, to: 80, step: 2 });
const wall = [];
const wallIndex = [];
for (let z = 0, n = 0; z <= 80; z += 2, n++) {
  const { x, heading } = roadPoint(z);
  const sx = x - Math.cos(heading) * 6.28, sz = z + Math.sin(heading) * 6.28;
  wall.push(sx, 0.45, sz, sx, 0.74, sz);
  if (n) { const k = (n - 1) * 2; wallIndex.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k, k + 2, k + 1, k + 2, k + 3, k + 1); }
}
place('rail-face', mesh('rail-face', steel, wall, wallIndex));

const before = countPrimitives(doc);
await mergeByMaterial(doc);
console.log(`meshes ${before} -> ${countPrimitives(doc)}`);
const bytes = await new NodeIO().writeBinary(doc);
await writeFile(`${OUT}/road.glb`, bytes);
const { getBounds } = await import('@gltf-transform/core');
const { min, max } = getBounds(scene);
let triangles = 0;
for (const node of doc.getRoot().listNodes()) for (const p of node.getMesh()?.listPrimitives() ?? []) triangles += p.getIndices().getCount() / 3;

const tonemapped = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/rural_asphalt_road.jpg';
const full = existsSync(`${OUT}/sky_full.jpg`) ? await readFile(`${OUT}/sky_full.jpg`) : await fetched('sky_full.jpg', tonemapped);
const sky = await sharp(full, { limitInputPixels: false }).resize(4096, 2048).jpeg({ quality: 80 }).toBuffer();
await writeFile(`${OUT}/sky.jpg`, sky);

const round = (v) => Math.round(v * 1e4) / 1e4;
await writeFile(`${OUT}/parts.json`, JSON.stringify({
  id: 'road',
  attribution: { title: 'asphalt_01, leafy_grass, rural_asphalt_road', creator: 'Poly Haven', licence: 'CC0-1.0', licenceUrl: 'https://polyhaven.com/license', modifications: 'Resized and recompressed; scenery geometry is original.' },
  parts: { road: { file: 'road.glb', bytes: bytes.byteLength, sha256: sha256(bytes), triangles, centre: min.map((v, i) => round((v + max[i]) / 2)), fit: round(Math.max(...max.map((v, i) => v - min[i]))) } },
  sky: { file: 'sky.jpg', bytes: sky.byteLength, sha256: sha256(sky), width: 4096, height: 2048 },
}, null, 2) + '\n');
console.log(`road.glb ${(bytes.byteLength / 1e6).toFixed(1)} MB, ${triangles} triangles, ${trees} trees; sky ${(sky.byteLength / 1e6).toFixed(1)} MB`);
