// Pack the Blender-prepared CF02 GLBs for Vession and record their digests in local/cf02/packed.json.
// Illustrated models (Maya, the room) are unlit: their paint is their light. The street keeps its physical materials.
//   node lessons/catalog/build-cf02-pack.mjs maya|room|street ...
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { dedup, getBounds, prune } from '@gltf-transform/functions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const root = fileURLToPath(new URL('../../local/cf02/', import.meta.url));
const RAW = { 'maya-story': ['../cf03/story/maya-raw.glb', { skinned: true }, true], 'maya-cf03': ['../cf03/maya/maya-raw.glb', { skinned: true }, true], maya: ['maya3d/maya-raw.glb', { skinned: true }, true], 'maya-faces': ['maya-faces/maya-raw.glb', { skinned: true }, true], room: ['room/room-raw.glb', { textured: true }, true], street: ['street/street-raw.glb', { textured: true }, false] };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await mkdir(`${root}assets`, { recursive: true });
const packed = existsSync(`${root}packed.json`) ? JSON.parse(await readFile(`${root}packed.json`, 'utf8')) : {};
for (const name of process.argv.slice(2)) {
  const [file, options, unlit] = RAW[name];
  const document = await io.read(root + file);
  // Blender writes the body and the face as two animations; a lesson plays one clip.
  const [first, ...rest] = document.getRoot().listAnimations();
  for (const other of rest) {
    for (const sampler of other.listSamplers()) first.addSampler(sampler);
    for (const channel of other.listChannels()) first.addChannel(channel);
    other.dispose();
  }
  first?.setName('story');
  if (unlit) {
    const extension = document.createExtension(KHRMaterialsUnlit);
    for (const material of document.getRoot().listMaterials()) {
      // A baked or emissive picture becomes the base colour; the lighting maps have no job on an unlit surface.
      const glow = material.getEmissiveTexture();
      if (glow && !material.getBaseColorTexture()) { material.setBaseColorTexture(glow); material.setBaseColorFactor([1, 1, 1, 1]); }
      material.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]).setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null);
      for (const extra of material.listExtensions()) material.setExtension(extra.extensionName, null);
      material.setExtension('KHR_materials_unlit', extension.createUnlit());
    }
    for (const used of document.getRoot().listExtensionsUsed()) if (used.extensionName !== 'KHR_materials_unlit') used.dispose();
  }
  await document.transform(dedup(), prune());
  const glb = await io.writeBinary(document);
  const report = inspectGlb(glb, options);
  if (!report.ok) throw new Error(`${name}: ${report.problem}`);
  const sha256 = createHash('sha256').update(glb).digest('hex');
  await writeFile(`${root}assets/${sha256}`, glb);
  // Triangles as drawn (a mesh used by many nodes counts each time) and bounds as placed; a skinned mesh stays in its bind space.
  const drawn = document.getRoot().listNodes().map((node) => node.getMesh()).filter(Boolean);
  const triangles = drawn.flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  if (report.skin) {
    for (const mesh of drawn) for (const primitive of mesh.listPrimitives()) {
      const p = primitive.getAttribute('POSITION'), v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) { p.getElement(i, v); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); } }
    }
  } else ({ min, max } = getBounds(document.getRoot().listScenes()[0]));
  packed[name] = { sha256, sizeBytes: glb.length, triangles, joints: report.skin?.joints ?? 0, clips: report.skin?.clips.map((c) => `${c.name}:${c.seconds.toFixed(2)}s`) ?? [], min, max };
  console.log(name, JSON.stringify(packed[name]));
}
await writeFile(`${root}packed.json`, JSON.stringify(packed, null, 1));
