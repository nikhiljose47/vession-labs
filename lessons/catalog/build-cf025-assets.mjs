// CF02.5 F025F/F025H assets into local/cf025t (git-ignored): downloads, splits each vehicle into drawable parts, bends the
// rail piece along the demo track, builds the airfield, and lays the clean concrete floor over the CF02 surfaces.
//   node lessons/catalog/build-cf02-assets.mjs && node lessons/catalog/build-cf025-assets.mjs
// Sources and licences are recorded in docs/creator/cf025-transport-assets.json.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { Document, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cloneDocument, dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { unzipSync } from 'fflate';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { roadPoint } from '../../tools/assets/road-path.mjs';
import { hillHeight, stationTrack } from './transport-motion.mjs';

const OUT = 'local/cf025t';
for (const dir of ['source', 'assets', 'surfaces', 'surfaces-day']) await mkdir(`${OUT}/${dir}`, { recursive: true });
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const records = [];

async function source(file, url, page, licence, credit) {
  const to = `${OUT}/source/${file}`;
  if (!existsSync(to)) {
    const reply = await fetch(url);
    if (!reply.ok) throw new Error(`${reply.status} ${url}`);
    await writeFile(to, new Uint8Array(await reply.arrayBuffer()));
  }
  const bytes = new Uint8Array(await readFile(to));
  records.push({ file, url, page, licence, credit, sha256: sha(bytes), sizeBytes: bytes.length });
  return bytes;
}

const vinish = (kind, id, title) => source(`${id}.glb`,
  kind === 'trains' ? `https://vinish-models.pages.dev/trains/${id}.glb` : `https://models.vinish.dev/aircraft/${id}.glb`,
  `https://vinish.dev/free-3d-models/${kind}`, 'CC-BY-4.0', `"${title}" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0`);
await vinish('trains', 'electric-locomotive', 'Electric Locomotive');
await vinish('trains', 'passenger-coach', 'Passenger Coach');
await vinish('trains', 'railway-track', 'Railway Track');
await vinish('aircraft', 'light-plane', 'Light Plane');
const concrete = unzipSync(await source('concrete006.zip', 'https://ambientcg.com/get?file=Concrete006_2K-JPG.zip',
  'https://ambientcg.com/view?id=Concrete006', 'CC0-1.0', 'ambientCG Concrete006'));

// Real grass: a photoscanned lawn for the ground, and Poly Haven's scanned clumps (real blades) along the verges.
const lawn = unzipSync(await source('grass004.zip', 'https://ambientcg.com/get?file=Grass004_2K-JPG.zip', 'https://ambientcg.com/view?id=Grass004', 'CC0-1.0', 'ambientCG Grass004'));
const PH = 'https://dl.polyhaven.org/file/ph-assets/Models';
await mkdir(`${OUT}/source/grass/textures`, { recursive: true });
for (const [file, url] of [['grass.gltf', 'gltf/1k/grass_medium_01/grass_medium_01_1k.gltf'], ['grass_medium_01.bin', 'gltf/8k/grass_medium_01/grass_medium_01.bin'],
  ...['diff', 'nor_gl', 'arm'].map((m) => [`textures/grass_medium_01_${m}_1k.jpg`, `jpg/1k/grass_medium_01/grass_medium_01_${m}_1k.jpg`])]) {
  await source(`grass/${file}`, `${PH}/${url}`, 'https://polyhaven.com/a/grass_medium_01', 'CC0-1.0', 'Poly Haven grass_medium_01');
}
const jpeg = async (bytes, size) => new Uint8Array(await sharp(bytes).resize(size, size).jpeg({ quality: 85 }).toBuffer());
const lawnImage = await jpeg(lawn['Grass004_2K-JPG_Color.jpg'], 1024);
const bladeImage = await jpeg(await readFile(`${OUT}/source/grass/textures/grass_medium_01_diff_1k.jpg`), 512);
const clumps = (await io.read(`${OUT}/source/grass/grass.gltf`)).getRoot().listMeshes().map((m) => m.listPrimitives()[0])
  .filter((p) => p.getIndices().getCount() / 3 <= 900 && p.getAttribute('POSITION').getMax([])[1] > 0.07);

// ---- workshop floor: the CF02 profile with an even, sealed concrete ----
const profile = JSON.parse(await readFile('local/cf02/surfaces/surfaces.json', 'utf8'));
await cp('local/cf02/surfaces', `${OUT}/surfaces`, { recursive: true });
profile.surfaces.floor = { metres: 2 };
for (const [map, name] of [['color', 'Color'], ['normal', 'NormalGL'], ['roughness', 'Roughness']]) {
  const file = `floor006-${map}.jpg`;
  await sharp(concrete[`Concrete006_2K-JPG_${name}.jpg`]).jpeg({ quality: 90 }).toFile(`${OUT}/surfaces/${file}`);
  profile.surfaces.floor[map] = file;
}
await writeFile(`${OUT}/surfaces/surfaces.json`, JSON.stringify(profile, null, 1));
// Outdoors: the CC0 sky already fetched for the street, with a late-morning sun that throws visible shadows.
await cp('local/cf02/sky/environment.hdr', `${OUT}/surfaces-day/environment.hdr`);
await writeFile(`${OUT}/surfaces-day/surfaces.json`, JSON.stringify({ hdr: 'environment.hdr', surfaces: {}, key: { direction: [-0.55, 0.72, 0.42], intensity: 3, color: '#fff1da', softness: 3, fill: 0.7 } }, null, 1));

// ---- vehicles: one GLB per part that has to move on its own ----
// Counted per node, as the renderer draws them: dedup lets several nodes share one mesh.
const triangles = (document) => document.getRoot().listNodes().flatMap((n) => n.getMesh()?.listPrimitives() ?? [])
  .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);

async function store(document) {
  const glb = await io.writeBinary(document);
  const hash = sha(glb);
  await writeFile(`${OUT}/assets/${hash}`, glb);
  const { min, max } = getBounds(document.getRoot().listScenes()[0]);
  return { sha256: hash, sizeBytes: glb.length, triangles: triangles(document), centre: min.map((v, i) => (v + max[i]) / 2), fit: Math.max(...max.map((v, i) => v - min[i])), min, max };
}

async function textures(document) {
  for (const texture of document.getRoot().listTextures()) {
    const image = texture.getImage();
    const { width } = await sharp(image).metadata();
    if (width > 1024) texture.setImage(new Uint8Array(await sharp(image).resize(1024, 1024, { fit: 'inside' }).toBuffer()));
  }
}

/** `parts` maps a part name to the node whose mesh (with its non-part descendants) it takes. */
async function split(file, parts, ratio = 1) {
  const whole = await io.read(`${OUT}/source/${file}`);
  await textures(whole);
  if (ratio < 1) {
    await MeshoptSimplifier.ready;
    await whole.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.002 }));
  }
  const roots = new Set(Object.values(parts));
  const made = {};
  for (const [name, node] of Object.entries(parts)) {
    const copy = cloneDocument(whole);
    for (const n of copy.getRoot().listNodes()) {
      let owner = n;
      while (owner && !roots.has(owner.getName())) owner = owner.getParentNode?.() ?? null;
      if (owner?.getName() !== node) n.setMesh(null);
    }
    await copy.transform(prune(), dedup());
    made[name] = await store(copy);
  }
  return made;
}

const railParts = {
  body: 'Body', bogieFront: 'Bogie_Front', bogieRear: 'Bogie_Rear',
  front1: 'Bogie_Front_Wheelset_1', front2: 'Bogie_Front_Wheelset_2', rear1: 'Bogie_Rear_Wheelset_1', rear2: 'Bogie_Rear_Wheelset_2',
};
const vehicles = {
  loco: await split('electric-locomotive.glb', railParts, 0.6),
  coach: await split('passenger-coach.glb', railParts, 0.5),
  plane: await split('light-plane.glb', { body: 'Light_Plane', propeller: 'Propeller', noseGear: 'Nose_Gear', noseWheel: 'Wheel_Nose', wheelL: 'Wheel_L', wheelR: 'Wheel_R' }),
};

// ---- scenery meshes written by hand: flat slabs with metre-scaled texture coordinates ----
function scenery() {
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene();
  const maps = {};
  const material = (name, rgb, roughness, map) => {
    const m = document.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(roughness).setMetallicFactor(0);
    if (map) m.setBaseColorTexture(maps[map] ??= document.createTexture(map).setImage(map === 'concrete' ? concreteSmall : lawnImage).setMimeType('image/jpeg'));
    return m;
  };
  const mesh = (name, mat, positions, normals, uvs) => {
    const accessor = (type, array) => document.createAccessor().setType(type).setArray(new Float32Array(array)).setBuffer(buffer);
    const primitive = document.createPrimitive().setAttribute('POSITION', accessor('VEC3', positions)).setAttribute('NORMAL', accessor('VEC3', normals)).setMaterial(mat);
    if (uvs) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', uvs));
    scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
  };
  /** A flat rectangle facing up. */
  const slab = (name, mat, [x0, x1], [z0, z1], y) => {
    const c = [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]];
    mesh(name, mat, c.flatMap(([x, z]) => [x, y, z]), c.flatMap(() => [0, 1, 0]), c.flatMap(([x, z]) => [x / 4, z / 4]));
  };
  /** `count` clumps merged into one mesh; `spot(random, i)` gives each one's [x, y, z] on the ground. Seeded, so repeatable. */
  const tufts = (count, spot) => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const out = { p: [], n: [], t: [], i: [] };
    for (let i = 0; i < count; i++) {
      const clump = clumps[Math.floor(random() * clumps.length)];
      const [x, y, z] = spot(random, i), yaw = random() * Math.PI * 2, size = 1.1 + random() * 0.9;
      const cos = Math.cos(yaw), sin = Math.sin(yaw), base = out.p.length / 3;
      const position = clump.getAttribute('POSITION'), normal = clump.getAttribute('NORMAL'), uv = clump.getAttribute('TEXCOORD_0');
      for (let v = 0; v < position.getCount(); v++) {
        const [px, py, pz] = position.getElement(v, []), [nx, ny, nz] = normal.getElement(v, []);
        out.p.push(x + size * (px * cos + pz * sin), y + size * py, z + size * (pz * cos - px * sin));
        out.n.push(nx * cos + nz * sin, ny, nz * cos - nx * sin);
        out.t.push(...uv.getElement(v, []));
      }
      for (const index of clump.getIndices().getArray()) out.i.push(base + index);
    }
    const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const mat = document.createMaterial('blades').setRoughnessFactor(0.95).setMetallicFactor(0).setDoubleSided(true)
      .setBaseColorTexture(document.createTexture('blades').setImage(bladeImage).setMimeType('image/jpeg'));
    const primitive = document.createPrimitive().setAttribute('POSITION', accessor('VEC3', new Float32Array(out.p))).setAttribute('NORMAL', accessor('VEC3', new Float32Array(out.n)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(out.t))).setIndices(accessor('SCALAR', new Uint32Array(out.i))).setMaterial(mat);
    scene.addChild(document.createNode('tufts').setMesh(document.createMesh('tufts').addPrimitive(primitive)));
  };
  return { document, buffer, scene, material, mesh, slab, tufts };
}
const concreteSmall = new Uint8Array(await sharp(concrete['Concrete006_2K-JPG_Color.jpg']).resize(1024, 1024).jpeg({ quality: 85 }).toBuffer());

// The airfield: grass, a departure runway at x = -120, an arrival runway at x = +120, and their markings.
const field = scenery();
{
  const grass = field.material('grass', [1, 1, 1], 0.95, 'lawn'), paved = field.material('runway', [0.55, 0.55, 0.57], 0.85, 'concrete');
  const white = field.material('paint', [0.8, 0.8, 0.78], 0.7), yellow = field.material('taxi', [0.8, 0.55, 0.05], 0.7);
  field.slab('grass', grass, [-200, 200], [-200, 200], -0.05);
  for (const x of [-120, 120]) {
    field.slab('runway', paved, [x - 11, x + 11], [-196, 80], 0);
    for (let z = -190; z < 70; z += 16) field.slab('centre', white, [x - 0.25, x + 0.25], [z, z + 8], 0.012);
    for (const side of [-10, 10]) field.slab('edge', white, [x + side - 0.2, x + side + 0.2], [-196, 80], 0.012);
    for (let i = -4; i <= 4; i += 2) field.slab('threshold', white, [x + i - 0.5, x + i + 0.5], [-194, -184], 0.012);
  }
  field.slab('taxiway', yellow, [-120.15, -119.85], [-196, -170], 0.014);
}
field.tufts(260, (r, i) => [-120 + (i % 2 ? 1 : -1) * (11.4 + r() * 3), -0.05, -196 + r() * 150]);
const airfield = await store(field.document);

// The railway: the 6 m piece's rails and sleepers repeated and bent along the track over a textured ballast bed, on grass, with a station platform.
const track = stationTrack();
let railway;
{
  const piece = await io.read(`${OUT}/source/railway-track.glb`);
  // Loose stones and rail clips do not simplify; the bed below carries the stones' own texture instead.
  const stones = piece.getRoot().listMaterials().find((m) => m.getName() === 'Ballast').getBaseColorTexture();
  const stonesImage = new Uint8Array(await sharp(stones.getImage()).resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer());
  for (const mesh of piece.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (['Spring', 'Rubber', 'Ballast'].includes(p.getMaterial().getName())) p.dispose();
  }
  await textures(piece);
  await MeshoptSimplifier.ready;
  await piece.transform(prune(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.01 }));
  const rail = scenery();
  const count = Math.floor((track.length - 10) / 6);
  for (const source of piece.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const from = source.getMaterial();
    const mat = rail.document.createMaterial(from.getName()).setBaseColorFactor(from.getBaseColorFactor()).setRoughnessFactor(from.getRoughnessFactor()).setMetallicFactor(from.getMetallicFactor());
    const colour = from.getBaseColorTexture();
    if (colour) mat.setBaseColorTexture(rail.document.createTexture().setImage(colour.getImage()).setMimeType(colour.getMimeType()));
    const position = source.getAttribute('POSITION'), normal = source.getAttribute('NORMAL'), uv = source.getAttribute('TEXCOORD_0');
    const indices = source.getIndices();
    const out = { p: [], n: [], t: [] };
    for (let k = 0; k < count; k++) for (let i = 0; i < (indices?.getCount() ?? position.getCount()); i++) {
      const v = indices ? indices.getScalar(i) : i;
      const [x, y, z] = position.getElement(v, []), [nx, ny, nz] = normal.getElement(v, []);
      const s = k * 6 + 3 + z, here = track.at(s), ahead = track.at(s + 0.5), back = track.at(s - 0.5);
      const h = Math.atan2(ahead[0] - back[0], ahead[2] - back[2]), cos = Math.cos(h), sin = Math.sin(h);
      out.p.push(here[0] + x * cos, here[1] + y, here[2] - x * sin);
      out.n.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      if (uv) out.t.push(...uv.getElement(v, []));
    }
    rail.mesh(from.getName(), mat, out.p, out.n, uv ? out.t : null);
  }
  {
    const bed = rail.material('ballast', [0.75, 0.72, 0.68], 0.95);
    bed.setBaseColorTexture(rail.document.createTexture('ballast').setImage(stonesImage).setMimeType('image/jpeg'));
    const section = [[-2.1, 0], [-1.5, 0.22], [1.5, 0.22], [2.1, 0]], out = { p: [], n: [], t: [] };
    const point = (s, [x, y]) => {
      const here = track.at(s), ahead = track.at(s + 0.5), back = track.at(s - 0.5);
      const h = Math.atan2(ahead[0] - back[0], ahead[2] - back[2]);
      return [here[0] + x * Math.cos(h), y, here[2] - x * Math.sin(h)];
    };
    for (let s = 0; s < count * 6; s += 2) for (let i = 0; i + 1 < section.length; i++) {
      const c = [[s, i], [s + 2, i], [s + 2, i + 1], [s, i], [s + 2, i + 1], [s, i + 1]];
      for (const [d, k] of c) { out.p.push(...point(d, section[k])); out.n.push(0, 1, 0); out.t.push(section[k][0] / 3, d / 3); }
    }
    rail.mesh('ballast', bed, out.p, out.n, out.t);
  }
  const grass = rail.material('grass', [1, 1, 1], 0.95, 'lawn'), paved = rail.material('platform', [0.7, 0.7, 0.72], 0.85, 'concrete');
  const white = rail.material('edge', [0.85, 0.7, 0.1], 0.7);
  rail.slab('grass', grass, [-100, 100], [-100, 100], -0.05);
  rail.slab('platform', paved, [2.3, 8], [-75, -5], 1.1);
  rail.slab('platform-edge', white, [2.3, 2.7], [-75, -5], 1.11);
  for (const [x, z0, z1] of [[2.3, -75, -5]]) {
    // The platform face towards the track.
    const c = [[z0, 0], [z1, 0], [z1, 1.1], [z0, 0], [z1, 1.1], [z0, 1.1]];
    rail.mesh('platform-face', paved, c.flatMap(([z, y]) => [x, y, z]), c.flatMap(() => [-1, 0, 0]), c.flatMap(([z, y]) => [z / 4, y / 4]));
  }
  rail.tufts(420, (r) => {
    const s = r() * 130, here = track.at(s), ahead = track.at(s + 0.5);
    const h = Math.atan2(ahead[0] - here[0], ahead[2] - here[2]), off = -(2.3 + r() * 3);
    return [here[0] + off * Math.cos(h), -0.05, here[2] - off * Math.sin(h)];
  });
  railway = await store(rail.document);
}

// The hill road: ribbons following the shared S bend and crest, in the road textures already prepared (Poly Haven, CC0).
let hillRoad;
{
  const road = scenery();
  const textured = async (name, file, rough) => {
    const image = new Uint8Array(await sharp(`local/assets-prepared/road/${file}`).resize(1024, 1024).jpeg({ quality: 85 }).toBuffer());
    return road.material(name, [1, 1, 1], rough).setBaseColorTexture(road.document.createTexture(name).setImage(image).setMimeType('image/jpeg'));
  };
  const asphalt = await textured('asphalt', 'asphalt_01_diff.jpg', 0.9), grass = road.material('verge', [1, 1, 1], 0.95, 'lawn');
  const white = road.material('line', [0.8, 0.8, 0.78], 0.7);
  const ribbon = (name, material, a, b, lift, dash = 0) => {
    const out = { p: [], n: [], t: [] };
    for (let z = -95; z < 95; z += 1) {
      if (dash && Math.floor(z / dash) % 2) continue;
      for (const [zz, off] of [[z, a], [z + 1, a], [z + 1, b], [z, a], [z + 1, b], [z, b]]) {
        const { x, heading } = roadPoint(zz), slope = (hillHeight(zz + 0.1) - hillHeight(zz - 0.1)) / 0.2, l = Math.hypot(1, slope);
        const at = zz - Math.sin(heading) * off;
        out.p.push(x + Math.cos(heading) * off, hillHeight(at) + lift, at);
        out.n.push(0, 1 / l, -slope / l);
        out.t.push(off / 4, zz / 4);
      }
    }
    road.mesh(name, material, out.p, out.n, out.t);
  };
  // The ground is a straight grid, not a ribbon: a wide strip along a bend would fold across the road.
  {
    const out = { p: [], n: [], t: [] };
    for (let z = -98; z < 98; z += 1) for (const [x, zz] of [[-70, z], [-70, z + 1], [80, z + 1], [-70, z], [80, z + 1], [80, z]]) {
      const slope = (hillHeight(zz + 0.1) - hillHeight(zz - 0.1)) / 0.2, l = Math.hypot(1, slope);
      out.p.push(x, hillHeight(zz) - 0.03, zz); out.n.push(0, 1 / l, -slope / l); out.t.push(x / 4, zz / 4);
    }
    road.mesh('verge', grass, out.p, out.n, out.t);
  }
  ribbon('road', asphalt, -4.2, 4.2, 0);
  for (const side of [-3.8, 3.8]) ribbon('edge', white, side - 0.08, side + 0.08, 0.006);
  ribbon('centre', white, -0.08, 0.08, 0.006, 3);
  road.tufts(520, (r, i) => {
    const z = -90 + r() * 150, off = (i % 2 ? 1 : -1) * (4.4 + r() * r() * 4), { x, heading } = roadPoint(z), zz = z - Math.sin(heading) * off;
    return [x + Math.cos(heading) * off, hillHeight(zz) - 0.03, zz];
  });
  hillRoad = await store(road.document);
}

// The car: the prepared CarConcept parts (CC BY 4.0), copied beside the other assets.
const car = JSON.parse(await readFile('local/assets-prepared/car-concept/parts.json', 'utf8'));
for (const part of Object.values(car.parts)) await cp(`local/assets-prepared/car-concept/${part.file}`, `${OUT}/assets/${part.sha256}`);

await writeFile(`${OUT}/parts.json`, JSON.stringify({ vehicles, airfield, railway, hillRoad, car }, null, 1));
await writeFile('docs/creator/cf025-transport-assets.json', JSON.stringify({
  note: 'Downloaded at the owner\'s direction (2026-12-11). Modified at build time: split into moving parts, simplified, textures resized, track piece bent. CC BY assets need the credit line wherever shown.',
  assets: records,
}, null, 1) + '\n');
for (const [name, parts] of Object.entries(vehicles)) console.log(name, Object.values(parts).reduce((n, p) => n + p.triangles, 0), 'triangles');
console.log('airfield', airfield.triangles, 'railway', railway.triangles, `${(railway.sizeBytes / 1e6).toFixed(1)} MB`);
