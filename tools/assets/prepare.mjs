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

/** A wheel modelled already steered wobbles when spun about a straight axle: turn it about its own centre until it is
 * narrowest across the car (X). Returns the degrees applied. */
function straighten(part) {
  const scene = part.getRoot().listScenes()[0];
  const { min, max } = getBounds(scene);
  const [cx, cz] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const points = [];
  scene.traverse((node) => {
    const m = node.getWorldMatrix();
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      const position = p.getAttribute('POSITION');
      for (let i = 0, v = []; i < position.getCount(); i++) {
        position.getElement(i, v);
        points.push([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]);
      }
    }
  });
  const width = (a) => {
    let low = Infinity, high = -Infinity;
    for (const [x, z] of points) { const turned = x * Math.cos(a) + z * Math.sin(a); low = Math.min(low, turned); high = Math.max(high, turned); }
    return high - low;
  };
  let best = 0;
  for (let step = -450; step <= 450; step++) if (width((step / 10) * Math.PI / 180) < width(best)) best = (step / 10) * Math.PI / 180;
  const [cos, sin] = [Math.cos(best), Math.sin(best)];
  const turn = part.createNode('straighten').setRotation([0, Math.sin(best / 2), 0, Math.cos(best / 2)])
    .setTranslation([cx - cos * cx - sin * cz, 0, cz + sin * cx - cos * cz]);
  for (const child of scene.listChildren()) turn.addChild(child);
  scene.addChild(turn);
  return Math.round((best * 1800) / Math.PI) / 10;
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
  if (part.straighten) console.log(name.padEnd(14), `straightened by ${straighten(copy)} degrees`);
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
