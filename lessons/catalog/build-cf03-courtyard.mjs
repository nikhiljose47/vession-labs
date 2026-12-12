// CF03 second location: a garden courtyard built from CC0 Poly Haven resources (tree_small_02, wooden_picnic_table, fern_02,
// flower_gazania, periwinkle_plant, grass_path_2, concrete_rock_path) plus the CC0 HDRI quadrangle_cloudy for light and sky.
// Real geometry and PBR maps: a grass ground, a concrete path along +X, a picnic table at the path's end, trees, ferns and flowers.
//   (sources downloaded to local/cf03/src/ph)   node lessons/catalog/build-cf03-courtyard.mjs
// Writes local/cf03/assets/<sha256> (the GLB), local/cf03/yard.json (placement facts for the Blender clip and the composer) and
// local/cf03/garden/{environment.hdr,surfaces.json} (picture profile: sky, key light).
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, mergeDocuments, prune, simplify, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { lightTree } from './cf03-tree.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const PH = root('local/cf03/src/ph/');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
await mkdir(root('local/cf03/assets'), { recursive: true });
await mkdir(root('local/cf03/garden'), { recursive: true });

// ---- layout (metres, Y up; Maya walks along +X with her feet at z = -0.5; the film clip puts her at x = 2.25 as she leaves the room) ----
// CF03.5 profile: C35_PROFILE = JSON {vegetationDensity, vegetationIrregularity, shadowSoftness, pathReadability}; C35_TAG names the variant.
// With no profile the output is the original courtyard, byte for byte.
const PROFILE = process.env.C35_PROFILE ? JSON.parse(process.env.C35_PROFILE) : null;
const TAG = PROFILE ? String(process.env.C35_TAG ?? 'variant').replace(/[^a-z0-9-]/g, '') : '';
const P = { vegetationDensity: 0.5, vegetationIrregularity: 0.15, shadowSoftness: 0.5, pathReadability: 0.5, characterClearance: 1.0, cameraSideClearance: 2.2, foregroundScaleCap: 0.75, keyLightIntensity: 2.2, ...(PROFILE ?? {}) };
// pathReadability (F04F): 0.5 is the original behaviour. Above 0.5 the concrete path is lightened against the grass, plants keep a wider margin from the
// path edge (vegetation clearance) and plants on the camera side are shortened so they do not hide the path (visibility). Below 0.5 the path is darker.
const READ = PROFILE ? P.pathReadability - 0.5 : 0;
// Constraint solver for planting: a plant may not stand inside the walking corridor (the path plus `characterClearance`), nor within
// `cameraSideClearance` of the path on the +Z side where the camera stands; plants allowed near the camera are capped in size.
const IMPROVED = PROFILE && P.vegetationDensity > 0.5;
export const YARD = { pathZ: -0.5, pathHalf: 1.0, tableEndX: 15.95, startX: -4, endX: 24 };

const doc = new Document();
const scene = doc.createScene('courtyard');
const buffer = doc.createBuffer();

const tex = async (name, file) => doc.createTexture(name).setImage(new Uint8Array(await readFile(file))).setMimeType('image/jpeg');
async function surface(name, dir, base, { tint = [1, 1, 1, 1] } = {}) {
  const m = doc.createMaterial(name).setBaseColorFactor(tint).setRoughnessFactor(1).setMetallicFactor(0);
  m.setBaseColorTexture(await tex(`${name}-diff`, `${PH}${dir}/${base}_diff_1k.jpg`));
  m.setNormalTexture(await tex(`${name}-nor`, `${PH}${dir}/${base}_nor_gl_1k.jpg`));
  const arm = await tex(`${name}-arm`, `${PH}${dir}/${base}_arm_1k.jpg`);
  m.setOcclusionTexture(arm).setMetallicRoughnessTexture(arm);
  return m;
}
/** A flat rectangle on the ground with tiled UVs (`tile` metres per texture repeat). */
function quad(name, material, x0, x1, z0, z1, y, tile) {
  const pos = new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1]);
  const uv = new Float32Array([x0 / tile, z0 / tile, x1 / tile, z0 / tile, x1 / tile, z1 / tile, x0 / tile, z1 / tile]);
  const nrm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const prim = doc.createPrimitive().setMaterial(material)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nrm).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 3, 2, 0, 2, 1])).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
const grass = await surface('grass', 'grass_path_2', 'grass_path_2', { tint: [0.62, 0.86, 0.42, 1] });
const pathTone = +(1 + READ * 0.5).toFixed(3);
const concrete = await surface('path', 'concrete_rock_path', 'concrete_rock_path', { tint: [pathTone, pathTone, pathTone, 1] });
quad('ground', grass, YARD.startX - 40, YARD.endX + 40, -45, 45, 0, 3.0);
quad('path', concrete, YARD.startX - 6, YARD.tableEndX + 0.5, YARD.pathZ - YARD.pathHalf, YARD.pathZ + YARD.pathHalf, 0.012, 2.0);

/** Bring another Poly Haven model into this document as one wrapper node with a placement. */
async function place(label, document, { at = [0, 0, 0], yaw = 0, scale = 1 }) {
  const before = new Set(doc.getRoot().listScenes());
  const map = mergeDocuments(doc, document);
  const added = doc.getRoot().listScenes().filter((s) => !before.has(s));
  const wrapper = doc.createNode(label).setTranslation(at).setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]).setScale([scale, scale, scale]);
  for (const s of added) { for (const c of s.listChildren()) { s.removeChild(c); wrapper.addChild(c); } s.dispose(); }
  scene.addChild(wrapper);
  void map;
  return wrapper;
}
const cached = new Map();
const load = async (dir, file, prep) => { const key = dir; if (!cached.has(key)) cached.set(key, prep ? await prep(`${PH}${dir}/${file}`) : await io.read(`${PH}${dir}/${file}`)); return cached.get(key); };
const copyOf = async (dir, file, prep) => { const d = await load(dir, file, prep); const c = new Document(); mergeDocuments(c, d); return c; };

// the picnic table: long axis along X, one end at the end of the path, top surface found from its own geometry
const table = await io.read(`${PH}wooden_picnic_table/wooden_picnic_table_1k.gltf`);
let tb = getBounds(table.getRoot().listScenes()[0]);
const long = tb.max[0] - tb.min[0] >= tb.max[2] - tb.min[2];
const tableYaw = long ? 0 : Math.PI / 2;
const sizeX = long ? tb.max[0] - tb.min[0] : tb.max[2] - tb.min[2];
const tableCentre = [YARD.tableEndX + sizeX / 2, 0, YARD.pathZ];
const tableNode = await place('picnic-table', table, { at: [tableCentre[0] - (long ? (tb.min[0] + tb.max[0]) / 2 : (tb.min[2] + tb.max[2]) / 2), -tb.min[1], tableCentre[2] - (long ? (tb.min[2] + tb.max[2]) / 2 : -(tb.min[0] + tb.max[0]) / 2)], yaw: tableYaw });
// top height: the highest point of the table's own geometry
let topY = 0;
for (const mesh of table.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) if (/top/i.test(p.getMaterial()?.getName() ?? '')) { const mx = p.getAttribute('POSITION').getMax([]); topY = Math.max(topY, mx[1] - tb.min[1]); }
if (!topY) topY = tb.max[1] - tb.min[1];

// trees, set back from the path so the walking shots see their trunks and canopy; one near the table for shade
const treeDoc = (await lightTree(`${PH}tree_small_02/tree_small_02_1k.gltf`, { leafTris: PROFILE ? Math.round(420000 - 300000 * Math.max(0, P.vegetationDensity - 0.5)) : 420000, grow: 2.3 }));
const trees = [[5.5, 3.4, 0.8, 1.15], [10, -5.6, 2.1, 1.35], [14, 4.0, 4.0, 1.25], [19.5, -3.8, 0.3, 1.45], [20, 3.6, 5.1, 1.2]];
for (const [i, [x, z, yaw, s]] of trees.entries()) {
  const c = new Document(); mergeDocuments(c, treeDoc);
  await place(`tree-${i}`, c, { at: [x, 0, z], yaw, scale: s });
}
// ferns, flowers and periwinkle along both edges of the path
const planted = [['fern_02', 'fern_02_1k.gltf', 0.7], ['flower_gazania', 'flower_gazania_1k.gltf', 0.9], ['periwinkle_plant', 'periwinkle_plant_1k.gltf', 1.0]];
const prep = (f) => async (file) => { const d = await io.read(file); await d.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: f, error: 0.002 }), prune()); return d; };
let k = 0;
const plantStats = { cameraSide: { n: 0, minEdge: Infinity, maxScale: 0 }, farSide: { n: 0, minEdge: Infinity, maxScale: 0 } };
const STEP = PROFILE ? 3.5 - 2 * P.vegetationDensity : 2.5, JIT = PROFILE ? P.vegetationIrregularity / 0.15 : 1;
for (let x = -2.5; x < 15; x += STEP) {
  for (const side of [-1, 1]) {
    const [dir, file, scale] = planted[(k++) % planted.length];
    const c = await copyOf(dir, file, prep(dir === 'fern_02' ? (PROFILE && P.vegetationDensity > 0.5 ? 0.5 : 1) : 0.15));
    const edge = (IMPROVED ? (side > 0 ? P.cameraSideClearance : P.characterClearance) : 0.5) + Math.max(0, READ) * 2.5 + ((k * 13) % 5) * 0.12 * JIT;
    const plantScale = scale * (0.8 + ((k * 7) % 5) * 0.12 * JIT) * (IMPROVED && side > 0 ? Math.min(1, P.foregroundScaleCap / scale) : 1) * (side > 0 ? Math.max(0.35, 1 - Math.max(0, READ) * 1.2) : Math.max(0.5, 1 - Math.max(0, READ) * 0.6));
    const st = plantStats[side > 0 ? 'cameraSide' : 'farSide']; st.n++; st.minEdge = Math.min(st.minEdge, edge); st.maxScale = Math.max(st.maxScale, plantScale);
    await place(`${dir}-${k}`, c, { at: [x + ((k * 37) % 7) * 0.1 * JIT, 0, YARD.pathZ + side * (YARD.pathHalf + edge)], yaw: (k * 1.7) % 6.28, scale: plantScale });
  }
}

await doc.transform(dedup(), prune());
// the model limit is 20 MB: ground maps stay at 1K, foliage, bark and table maps drop to 512 (JPEG)
for (const texture of doc.getRoot().listTextures()) {
  const keep = /^(grass|path)-/.test(texture.getName());
  const width = (await sharp(Buffer.from(texture.getImage())).metadata()).width;
  if (!keep && width > 512) texture.setImage(new Uint8Array(await sharp(Buffer.from(texture.getImage())).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 82 }).toBuffer())).setMimeType('image/jpeg');
}
await doc.transform(dedup(), prune(), unpartition());
const glb = await io.writeBinary(doc);
const report = inspectGlb(glb, { textured: true });
if (!report.ok) throw new Error(`courtyard: ${report.problem}`);
const sha256 = createHash('sha256').update(glb).digest('hex');
await writeFile(root(`local/cf03/assets/${sha256}`), glb);
if (!PROFILE) await writeFile(root('local/cf03/courtyard.glb'), glb);
const drawn = doc.getRoot().listNodes().map((n) => n.getMesh()).filter(Boolean);
const triangles = drawn.flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const bounds = getBounds(scene);
const round3 = (o) => Object.fromEntries(Object.entries(o).map(([a, v]) => [a, typeof v === 'number' ? +v.toFixed(3) : v]));
const yard = { sha256, sizeBytes: glb.length, triangles, plants: PROFILE ? { cameraSide: round3(plantStats.cameraSide), farSide: round3(plantStats.farSide) } : undefined, min: bounds.min, max: bounds.max, ...YARD, tableTopY: +topY.toFixed(3), tableLong: long, tableSizeX: +sizeX.toFixed(3), report: { ok: report.ok } };
await writeFile(root(PROFILE ? `local/cf03/yard-${TAG}.json` : 'local/cf03/yard.json'), JSON.stringify(yard, null, 1));

// picture profile: the CC0 "Quadrangle Cloudy" HDRI lights and surrounds the set; a soft key adds the contact shadows
const gdir = PROFILE ? `local/cf03/garden-${TAG}` : 'local/cf03/garden';
await mkdir(root(gdir), { recursive: true });
await copyFile(`${PH}quadrangle_cloudy/quadrangle_cloudy_1k.hdr`, root(`${gdir}/environment.hdr`));
await writeFile(root(`${gdir}/surfaces.json`), JSON.stringify({ hdr: 'environment.hdr', surfaces: {}, sky: true, key: { direction: [-0.5, 0.75, 0.45], intensity: PROFILE ? P.keyLightIntensity : 2.2, color: '#fff3e0', softness: PROFILE ? +(P.shadowSoftness * 10).toFixed(1) : 5, fill: 0.8 }, exposure: 1.4 }, null, 1));
console.log('courtyard', glb.length, 'bytes', triangles, 'triangles; table top', yard.tableTopY, 'long', long, 'sizeX', yard.tableSizeX);
