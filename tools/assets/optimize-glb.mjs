// AD13 (ADR 0113): offline meshopt compression and a low-detail variant of an approved GLB. The original is read, never changed.
//   npm run build && node tools/assets/optimize-glb.mjs <in.glb> --out <dir> --licence CC0-1.0 --source "<where from>"
// Writes <dir>/high.glb and <dir>/low.glb (both meshopt) and <dir>/manifest.json. KTX2 textures are deferred: images are copied as they are.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { getBounds, quantize, reorder, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { decodeMeshoptGlb } from '../../packages/runtime/dist/spatial/meshopt.js';

const LICENCES = ['CC0-1.0', 'CC-BY-4.0', 'MIT', 'Apache-2.0', 'original'];
const TOOLS = { meshoptimizer: '0.22.0', gltfTransform: '4' };
const LOW_RATIO = 0.25; // provisional target, not a measured device budget
const sha = (b) => createHash('sha256').update(b).digest('hex');

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

/** Names and bounds a lesson depends on: they must survive both variants. */
function facts(doc) {
  const root = doc.getRoot();
  const names = (list) => list.map((x) => x.getName()).sort();
  let triangles = 0;
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  const { min, max } = getBounds(root.getDefaultScene() ?? root.listScenes()[0]);
  return {
    triangles, min, max,
    semantics: JSON.stringify([names(root.listNodes()), names(root.listAnimations()), names(root.listMaterials()), root.listSkins().map((s) => s.listJoints().map((j) => j.getName()))]),
  };
}

/** Returns the meshopt GLB for `bytes`, after proving the player's own decoder and safety check accept it. */
export async function optimize(bytes, ratio) {
  const doc = await io.readBinary(bytes);
  const skinned = doc.getRoot().listSkins().length > 0;
  const textured = doc.getRoot().listTextures().length > 0;
  const before = facts(doc);
  if (ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }));
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
  // Quantised positions are unreadable to the vector renderer and the skin check, so only textured static models (GPU only) are quantised.
  if (textured && !skinned) await doc.transform(quantize());
  const after = facts(doc);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const out = await io.writeBinary(doc);

  if (after.semantics !== before.semantics) throw new Error('a node, joint, clip or material name changed');
  const size = Math.max(...before.max.map((v, k) => v - before.min[k]));
  if ([...after.min, ...after.max].some((v, k) => Math.abs(v - [...before.min, ...before.max][k]) > size * 0.02)) throw new Error('the bounds moved by more than 2%');
  const plain = await decodeMeshoptGlb(out, MeshoptDecoder);
  const report = inspectGlb(plain, skinned ? { skinned: true } : { textured });
  if (!report.ok) throw new Error(`the player would refuse it: ${report.problem}`);
  return { bytes: out, triangles: after.triangles, decodedBytes: plain.length, textured, skinned };
}

async function main() {
  const [input, ...rest] = process.argv.slice(2);
  const arg = (name) => rest[rest.indexOf(name) + 1];
  const out = rest.includes('--out') ? arg('--out') : null;
  const licence = rest.includes('--licence') ? arg('--licence') : null;
  const source = rest.includes('--source') ? arg('--source') : null;
  if (!input || !out || !source || !LICENCES.includes(licence)) throw new Error(`usage: <in.glb> --out <dir> --licence ${LICENCES.join('|')} --source <text>`);
  const original = await readFile(input);
  const originalTriangles = facts(await io.readBinary(original)).triangles;
  await mkdir(out, { recursive: true });
  const variants = {};
  for (const [tier, ratio] of [['high', 1], ['low', LOW_RATIO]]) {
    const started = performance.now();
    const v = await optimize(original, ratio);
    await writeFile(join(out, `${tier}.glb`), v.bytes);
    variants[tier] = { file: `${tier}.glb`, sha256: sha(v.bytes), bytes: v.bytes.length, gzipBytes: gzipSync(v.bytes).length, decodedBytes: v.decodedBytes, triangles: v.triangles, triangleRatio: +(v.triangles / originalTriangles).toFixed(3), buildMs: Math.round(performance.now() - started) };
  }
  const manifest = { format: 'vession.optimized-asset/1', licence, source, original: { file: basename(input), sha256: sha(original), bytes: original.length, gzipBytes: gzipSync(original).length, triangles: originalTriangles }, tools: TOOLS, variants };
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const row = (r) => `${r.bytes} B (gzip ${r.gzipBytes}), ${r.triangles} tri`;
  console.log(`${basename(input)}: original ${row(manifest.original)} | high ${row(variants.high)} | low ${row(variants.low)}`);
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
