/* global fetch */
// Authoring-time asset preparation (never shipped): download a licensed GLB, remove marks that are not licensed,
// split it into separately movable parts and record where each part sits, its hash and its attribution.
//   node tools/assets/prepare.mjs tools/assets/recipes/car-concept.json
// Output goes to local/assets-prepared/<id>/ (git-ignored): one GLB per part and parts.json.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsVariants } from '@gltf-transform/extensions';
import { cloneDocument, dedup, prune } from '@gltf-transform/functions';
import sharp from 'sharp';
import { countPrimitives, mergeByMaterial } from './merge.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const recipe = JSON.parse(await readFile(process.argv[2], 'utf8'));
const out = `local/assets-prepared/${recipe.id}`;
await mkdir(out, { recursive: true });

const source = `${out}/source.glb`;
if (!existsSync(source)) {
  const reply = await fetch(recipe.source.url);
  if (!reply.ok) throw new Error(`download failed: HTTP ${reply.status}`);
  await writeFile(source, Buffer.from(await reply.arrayBuffer()));
}
const hash = sha256(await readFile(source));
if (hash !== recipe.source.sha256) throw new Error(`source hash ${hash} does not match the recipe`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(source);
document.createExtension(KHRMaterialsVariants).dispose();

// Replace unlicensed artwork by texture index.
const textures = document.getRoot().listTextures();
for (const swap of recipe.replaceTextures ?? []) {
  const texture = textures[swap.index];
  const [width, height] = texture.getSize();
  let image;
  if (swap.text) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#101418"/>`
      + `<text x="50%" y="68%" font-family="Arial" font-weight="bold" font-size="${Math.round(height * 0.5)}" fill="#ffffff" text-anchor="middle">${swap.text.replace(/[<&>]/g, '')}</text></svg>`;
    image = sharp(Buffer.from(svg));
  } else {
    image = sharp({ create: { width, height, channels: 3, background: swap.fill } });
  }
  texture.setImage(await image.png().toBuffer()).setMimeType('image/png');
}
for (const node of document.getRoot().listNodes()) {
  if ((recipe.removeNodes ?? []).includes(node.getName())) node.dispose();
}

const parts = {};
for (const [name, part] of Object.entries(recipe.parts)) {
  const copy = cloneDocument(document);
  const include = part.include ? new RegExp(part.include) : null;
  const exclude = part.exclude ? new RegExp(part.exclude) : null;
  // A mesh stays when its own node, or the nearest named ancestor, matches. Transforms of ancestors are kept.
  for (const node of copy.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    let label = node.getName();
    for (let up = node; !label && up; up = up.getParentNode()) label = up.getName();
    if ((include && !include.test(label)) || exclude?.test(label)) node.setMesh(null);
  }
  await copy.transform(prune(), dedup());
  const before = countPrimitives(copy);
  await mergeByMaterial(copy);
  const bytes = await io.writeBinary(copy);
  const { min, max } = getBounds(copy.getRoot().listScenes()[0]);
  let triangles = 0;
  for (const node of copy.getRoot().listNodes()) {
    for (const p of node.getMesh()?.listPrimitives() ?? []) triangles += (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3;
  }
  await writeFile(`${out}/${name}.glb`, bytes);
  const round = (v) => Math.round(v * 1e4) / 1e4;
  parts[name] = {
    file: `${name}.glb`, bytes: bytes.byteLength, sha256: sha256(bytes), triangles: Math.ceil(triangles),
    centre: min.map((v, i) => round((v + max[i]) / 2)), fit: round(Math.max(...max.map((v, i) => v - min[i]))), min: min.map(round), max: max.map(round),
  };
  console.log(name.padEnd(14), `${(bytes.byteLength / 1e6).toFixed(2)} MB`, `${parts[name].triangles} triangles`, `meshes ${before} -> ${countPrimitives(copy)}`);
}
await writeFile(`${out}/parts.json`, JSON.stringify({ id: recipe.id, attribution: recipe.attribution, parts }, null, 2) + '\n');
