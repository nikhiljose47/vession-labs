// CF01 realism benchmark assets (owner-approved CC0, 2026-12-11). Downloads exactly these once into local/cf01/ (git-ignored),
// writes the surface profile for `video --surfaces`, packs the two reference drills into GLB, and records provenance.
//   node lessons/catalog/build-cf01-assets.mjs
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';

const root = fileURLToPath(new URL('../../local/cf01/', import.meta.url));
const src = join(root, 'assets-src'), surfaces = join(root, 'surfaces'), assets = join(root, 'assets');
for (const d of [src, surfaces, assets]) await mkdir(d, { recursive: true });
const get = async (url, file) => {
  if (!existsSync(file)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(await r.arrayBuffer()));
  }
  return readFile(file);
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const provenance = [];
const record = (name, page, url, bytes) => provenance.push({ name, page, url, bytes: bytes.length, sha256: sha(bytes), licence: 'CC0 1.0' });
const files = async (id) => JSON.parse(await get(`https://api.polyhaven.com/files/${id}`, join(src, `${id}.json`)));

const hdr = (await files('university_workshop')).hdri['2k'].hdr;
const hdrBytes = await get(hdr.url, join(surfaces, 'environment.hdr'));
record('university_workshop 2k HDR', 'https://polyhaven.com/a/university_workshop', hdr.url, hdrBytes);

const profile = { hdr: 'environment.hdr', surfaces: {} };
const SETS = [['metal', 'Metal032', 0.4], ['paint', 'PaintedMetal001', 1.2], ['rubber', 'Rubber001', 0.3], ['wood', 'Wood027', 0.9]];
for (const [name, id, metres] of SETS) {
  const url = `https://ambientcg.com/get?file=${id}_2K-JPG.zip`;
  const zip = await get(url, join(src, `${id}.zip`));
  record(`${id} 2K-JPG`, `https://ambientcg.com/view?id=${id}`, url, zip);
  // Every map is kept as delivered (displacement and the DirectX normal too); the profile names those the renderer uses.
  execFileSync('unzip', ['-o', '-q', join(src, `${id}.zip`), '-d', join(src, id)]);
  const entry = { metres };
  for (const [map, suffix] of [['color', 'Color'], ['normal', 'NormalGL'], ['roughness', 'Roughness'], ['metalness', 'Metalness']]) {
    const from = join(src, id, `${id}_2K-JPG_${suffix}.jpg`);
    if (!existsSync(from)) continue;
    entry[map] = `${name}-${map}.jpg`;
    await copyFile(from, join(surfaces, entry[map]));
  }
  profile.surfaces[name] = entry;
}
await writeFile(join(surfaces, 'surfaces.json'), JSON.stringify(profile, null, 1));

const models = {};
for (const [id, res] of [['vintage_hand_drill', '2k'], ['Drill_01', '2k']]) {
  const gltf = (await files(id)).gltf[res].gltf;
  const dir = join(src, `${id}-${res}`);
  const main = join(dir, `${id}.gltf`);
  record(`${id} ${res} glTF`, `https://polyhaven.com/a/${id}`, gltf.url, await get(gltf.url, main));
  for (const [path, file] of Object.entries(gltf.include)) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('unexpected file path');
    record(`${id} ${path}`, `https://polyhaven.com/a/${id}`, file.url, await get(file.url, join(dir, path)));
  }
  const document = await new NodeIO().read(main);
  const glb = await new NodeIO().writeBinary(document);
  const hash = sha(glb);
  await writeFile(join(assets, hash), glb);
  const triangles = document.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  models[id] = { sha256: hash, sizeBytes: glb.length, triangles };
}
await writeFile(join(root, 'models.json'), JSON.stringify(models, null, 1));
await writeFile(fileURLToPath(new URL('../../docs/creator/cf01-assets.json', import.meta.url)), JSON.stringify(provenance, null, 1) + '\n');
console.log(models);
