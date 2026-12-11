// CF02 assets (owner-approved list, 2026-12-11). Downloads each item once into its own folder under local/cf02/assets-src/
// (git-ignored, untrusted data), packs glTF into GLB, writes the surface profile for `video --surfaces` and records provenance.
//   node lessons/catalog/build-cf02-assets.mjs
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../../local/cf02/', import.meta.url));
const src = join(root, 'assets-src'), surfaces = join(root, 'surfaces'), assets = join(root, 'assets');
for (const d of [src, surfaces, assets]) await mkdir(d, { recursive: true });
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const get = async (url, file, md5) => {
  if (!existsSync(file)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' }, signal: AbortSignal.timeout(600_000) });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    if (md5 && createHash('md5').update(bytes).digest('hex') !== md5) throw new Error(`${url}: checksum mismatch`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  return readFile(file);
};
const provenance = [];
const record = (name, page, url, bytes, creator) => provenance.push({ name, page, url, creator, bytes: bytes.length, sha256: sha(bytes), licence: 'CC0 1.0', fetched: '2026-12-11' });
const haven = async (id) => {
  const read = async (kind) => JSON.parse(await get(`https://api.polyhaven.com/${kind}/${id}`, join(src, id, `${kind}.json`)));
  return { files: await read('files'), by: Object.keys((await read('info')).authors).join(', '), page: `https://polyhaven.com/a/${id}` };
};

for (const [id, name] of [['art_studio', 'window.hdr'], ['university_workshop', 'environment.hdr']]) {
  const { files, by, page } = await haven(id);
  const hdr = files.hdri['2k'].hdr;
  const bytes = await get(hdr.url, join(src, id, `${id}_2k.hdr`), hdr.md5);
  record(`${id} 2k HDR`, page, hdr.url, bytes, by);
  await copyFile(join(src, id, `${id}_2k.hdr`), join(surfaces, name));
}

// Floor and wall are the new room slots; the other surfaces stay as CF01 delivered them.
const profile = JSON.parse(await readFile(new URL('../../local/cf01/surfaces/surfaces.json', import.meta.url), 'utf8'));
for (const maps of Object.values(profile.surfaces)) for (const [map, file] of Object.entries(maps)) if (map !== 'metres') await copyFile(new URL(`../../local/cf01/surfaces/${file}`, import.meta.url), join(surfaces, file));
for (const [id, slot, metres] of [['concrete_floor_painted', 'floor', 2], ['concrete_wall_001', 'wall', 2], ['painted_plaster_wall', 'plaster', 2]]) {
  const { files, by, page } = await haven(id);
  const entry = { metres };
  for (const [map, key] of [['color', 'Diffuse'], ['normal', 'nor_gl'], ['roughness', 'Rough']]) {
    const file = files[key]['2k'].jpg;
    const from = join(src, id, `${id}_${map}.jpg`);
    record(`${id} ${key} 2k`, page, file.url, await get(file.url, from, file.md5), by);
    entry[map] = `${slot}-${map}.jpg`;
    await copyFile(from, join(surfaces, entry[map]));
  }
  if (slot !== 'plaster') profile.surfaces[slot] = entry;
}
// A window: warm daylight from the upper left, soft-edged.
profile.key = { direction: [-0.75, 0.62, 0.35], intensity: 3.2, color: '#ffe9cc', softness: 5, fill: 0.55 };
await writeFile(join(surfaces, 'surfaces.json'), JSON.stringify(profile, null, 1));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const models = {};
const pack = async (id, file) => {
  const document = await io.read(file);
  // The renderer draws no skinned static props: the vise's jaws rest in their bind pose (identity node transforms).
  for (const node of document.getRoot().listNodes()) if (node.getSkin()) {
    node.setSkin(null);
    for (const primitive of node.getMesh().listPrimitives()) for (const name of ['JOINTS_0', 'WEIGHTS_0']) primitive.setAttribute(name, null);
  }
  for (const skin of document.getRoot().listSkins()) skin.dispose();
  const glb = await io.writeBinary(document);
  const hash = sha(glb);
  await writeFile(join(assets, hash), glb);
  await writeFile(join(assets, `${id}.glb`), glb);
  const triangles = document.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  models[id] = { sha256: hash, sizeBytes: glb.length, triangles };
};
for (const id of ['wooden_table_02', 'drawer_cabinet', 'bench_vice_01', 'desk_lamp_arm_01']) {
  const { files, by, page } = await haven(id);
  const gltf = files.gltf['2k'].gltf;
  const main = join(src, id, 'model', `${id}.gltf`);
  record(`${id} 2k glTF`, page, gltf.url, await get(gltf.url, main, gltf.md5), by);
  for (const [path, file] of Object.entries(gltf.include)) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('unexpected file path');
    record(`${id} ${path}`, page, file.url, await get(file.url, join(src, id, 'model', path), file.md5), by);
  }
  await pack(id, main);
}
for (const [id, slug] of [['sedan_car', 'sedan-car-42109739'], ['road_motorcycle', 'road-motorcycle-f2519759']]) {
  const url = `https://www.innerscene.com/api/library/${slug}/download`;
  const file = join(src, id, `${id}.glb`);
  record(`${id} GLB`, `https://www.innerscene.com/tools/library/3d-parts/${slug}`, url, await get(url, file), 'Innerscene');
  await pack(id, file);
}
// Street and illustrated-room sources: kept as glTF for assembly in Blender (props at 1K, surfaces at 2K).
export const STREET = ['modular_urban_apartments_facade', 'street_lamp_01', 'fire_hydrant', 'painted_wooden_bench', 'planter_box_01', 'water_manhole_cover', 'metal_trash_can', 'utility_box_01', 'exterior_aircon_unit', 'shrub_01', 'potted_plant_04'];
export const ROOM = ['SchoolDesk_01', 'SchoolChair_01', 'steel_frame_shelves_01', 'book_encyclopedia_set_01', 'decorative_book_set_01',  'fancy_picture_frame_01', 'hanging_picture_frame_02', 'alarm_clock_01', 'ceramic_vase_01',  'ArmChair_01'];
for (const id of [...STREET, ...ROOM]) {
  const { files, by, page } = await haven(id);
  const gltf = files.gltf?.['1k']?.gltf;
  if (!gltf) { console.warn('no 1k glTF, skipped:', id); continue; }
  record(`${id} 1k glTF`, page, gltf.url, await get(gltf.url, join(src, id, 'model', `${id}.gltf`), gltf.md5), by);
  for (const [path, file] of Object.entries(gltf.include)) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('unexpected file path');
    record(`${id} ${path}`, page, file.url, await get(file.url, join(src, id, 'model', path), file.md5), by);
  }
}
for (const [id, maps] of [['asphalt_02', ['Diffuse', 'nor_gl', 'Rough']], ['concrete_pavement', ['Diffuse', 'nor_gl', 'Rough']]]) {
  const { files, by, page } = await haven(id);
  for (const key of maps) { const file = files[key]['2k'].jpg; record(`${id} ${key} 2k`, page, file.url, await get(file.url, join(src, id, `${key}.jpg`), file.md5), by); }
}
{
  const { files, by, page } = await haven('kloofendal_48d_partly_cloudy_puresky');
  const hdr = files.hdri['2k'].hdr;
  record('street sky 2k HDR', page, hdr.url, await get(hdr.url, join(src, 'sky', 'sky.hdr'), hdr.md5), by);
}
// Maya: VRoid Studio's alpha sample "Sendagaya Shino", released CC0 (stated in the file's own VRM metadata).
{
  const url = 'https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/beta/Sendagaya_Shino.vrm';
  record('Sendagaya Shino VRM (Maya)', 'https://opengameart.org/content/vroid-studio-cc0-models', url, await get(url, join(src, 'maya', 'Sendagaya_Shino.vrm')), 'VRoid Project (pixiv)');
}
// The walk Maya borrows: itch.io has no stable file link, so it is fetched by hand (free) and unpacked here.
{
  const file = join(src, 'quaternius_anim', 'ual', 'UAL1_Standard.glb');
  const page = 'https://quaternius.itch.io/universal-animation-library';
  if (!existsSync(file)) throw new Error(`download the free Standard pack from ${page} and put UAL1_Standard.glb at ${file}`);
  record('Universal Animation Library, Standard (Maya walk)', page, 'manual download', await readFile(file), 'Quaternius');
}
await writeFile(join(root, 'models.json'), JSON.stringify(models, null, 1));
await writeFile(fileURLToPath(new URL('../../docs/creator/cf02-assets.json', import.meta.url)), JSON.stringify(provenance, null, 1) + '\n');
console.log(models);
