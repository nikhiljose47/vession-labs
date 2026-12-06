// Bakes one skinned humanoid GLB for MODEL version 3 (AM04/AM05, ADR 0081) from two CC0 Quaternius packs the owner downloaded:
//   Universal Base Characters [Standard]  (mesh + skin)      Universal Animation Library [Standard]  (clips; same 65-joint skeleton)
// Authoring-time only. Reads local files, writes under local/assets-prepared/character-ubc-ual/ (git-ignored), fetches nothing.
//   node tools/assets/bake-character.mjs <extracted-dir>     (a folder holding Superhero_Male_FullBody.gltf/.bin, T_*.png, UAL1_Standard.glb)
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const src = process.argv[2];
if (!src) throw new Error('usage: node tools/assets/bake-character.mjs <extracted-dir>');
const OUT = 'local/assets-prepared/character-ubc-ual';
mkdirSync(OUT, { recursive: true });
const sha = (b) => createHash('sha256').update(b).digest('hex');
const KEEP = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Interact']; // idle, walk, run (jog), reach/gesture; the order is the clip index
const TEXTURE_SIDE = 1024;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(src, 'Superhero_Male_FullBody.gltf'));
const lib = await io.read(join(src, 'UAL1_Standard.glb'));
const root = doc.getRoot();

// Skeleton compatibility: same joint names in the same order, and the same rest pose within tolerance.
const skinA = root.listSkins()[0], skinB = lib.getRoot().listSkins()[0];
const namesA = skinA.listJoints().map((j) => j.getName()), namesB = skinB.listJoints().map((j) => j.getName());
if (JSON.stringify(namesA) !== JSON.stringify(namesB)) throw new Error('the animation library does not use this skeleton');
let restDiff = 0;
skinA.listJoints().forEach((a, i) => {
  const b = skinB.listJoints()[i];
  const q = a.getRotation(), r = b.getRotation();
  const sign = q.reduce((n, v, k) => n + v * r[k], 0) < 0 ? -1 : 1; // q and -q are one rotation
  for (let k = 0; k < 3; k++) restDiff = Math.max(restDiff, Math.abs(a.getTranslation()[k] - b.getTranslation()[k]));
  for (let k = 0; k < 4; k++) restDiff = Math.max(restDiff, Math.abs(q[k] - sign * r[k]));
});
const ibmA = skinA.getInverseBindMatrices().getArray(), ibmB = skinB.getInverseBindMatrices().getArray();
let ibmDiff = 0;
for (let i = 0; i < ibmA.length; i++) ibmDiff = Math.max(ibmDiff, Math.abs(ibmA[i] - ibmB[i]));

// Textures: keep the body and eye colour maps at <= 1024 px; drop normal/roughness/hair maps (flat factors instead).
const keep = new Set(['T_Superhero_Male_Dark', 'T_Eye_Brown']);
for (const material of root.listMaterials()) {
  const base = material.getBaseColorTexture();
  if (!base || !keep.has((base.getURI() || base.getName() || '').replace(/\.png$/, ''))) material.setBaseColorTexture(null);
  material.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null);
  material.setMetallicFactor(0).setRoughnessFactor(0.7);
}
for (const texture of root.listTextures()) {
  if (texture.listParents().filter((p) => p.propertyType !== 'Root').length === 0) { texture.dispose(); continue; }
  const resized = await sharp(Buffer.from(texture.getImage())).resize(TEXTURE_SIDE, TEXTURE_SIDE, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
  texture.setImage(new Uint8Array(resized)).setMimeType('image/png');
}

// Clips: copy the chosen animations onto this document's nodes by joint name.
const nodeByName = new Map(skinA.listJoints().map((j) => [j.getName(), j]));
const copied = [];
for (const name of KEEP) {
  const from = lib.getRoot().listAnimations().find((a) => a.getName() === name);
  if (!from) throw new Error(`the animation library has no clip "${name}"`);
  const to = doc.createAnimation(name);
  for (const channel of from.listChannels()) {
    const node = nodeByName.get(channel.getTargetNode().getName());
    if (!node) throw new Error(`clip ${name} animates a node that is not a joint`);
    const s = channel.getSampler();
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(s.getInput().getArray()));
    const output = doc.createAccessor().setType(s.getOutput().getType()).setArray(new Float32Array(s.getOutput().getArray()));
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation());
    to.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(channel.getTargetPath()).setSampler(sampler));
  }
  const last = Math.max(...from.listSamplers().map((s) => s.getInput().getMax([])[0]));
  copied.push({ name, seconds: +last.toFixed(4), channels: from.listChannels().length });
}

// Triangle count and the single-skin shape the loader checks.
let triangles = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
const glb = Buffer.from(await io.writeBinary(doc));
const file = 'humanoid.glb';
writeFileSync(join(OUT, file), glb);
const hash = sha(glb);
const read = (n) => sha(readFileSync(join(src, n)));
const report = {
  file, sha256: hash, bytes: glb.length, triangles, joints: namesA.length, clips: copied,
  restPose: Object.fromEntries(skinA.listJoints().map((j) => [j.getName(), { t: j.getTranslation().map((v) => +v.toFixed(6)), r: j.getRotation().map((v) => +v.toFixed(6)) }])),
  skeletonCompat: { sameJointNamesAndOrder: true, maxRestPoseDifference: restDiff, maxInverseBindDifference: ibmDiff },
  provenance: {
    sources: [
      { name: 'Universal Base Characters[Standard].zip', author: 'Quaternius', page: 'https://quaternius.itch.io/universal-base-characters', licence: 'CC0-1.0', files: { 'Superhero_Male_FullBody.gltf': read('Superhero_Male_FullBody.gltf'), 'Superhero_Male_FullBody.bin': read('Superhero_Male_FullBody.bin'), 'T_Superhero_Male_Dark.png': read('T_Superhero_Male_Dark.png'), 'T_Eye_Brown.png': read('T_Eye_Brown.png') } },
      { name: 'Universal Animation Library[Standard].zip', author: 'Quaternius', page: 'https://quaternius.itch.io/universal-animation-library', licence: 'CC0-1.0', files: { 'Unreal-Godot/UAL1_Standard.glb': read('UAL1_Standard.glb') } },
    ],
    conversion: `@gltf-transform/core ${'4.x'}: mesh and skin from the character file; clips ${KEEP.join(', ')} copied by joint name from the in-place (non root-motion) library file; body and eye colour textures resized to <= ${TEXTURE_SIDE}px PNG; normal, roughness and hair maps dropped; no vertex or weight edits.`,
  },
};
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, provenance: undefined }, null, 1));
