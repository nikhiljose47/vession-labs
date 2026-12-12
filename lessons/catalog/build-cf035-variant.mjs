// CF03.5 clothed character variant: copy an approved rig and change only materials (colour, and which hair parts are kept), so every clip
// of the base rig plays unchanged on the variant. Same skeleton, same body and face (a recolour variant, not a new person model).
//   node lessons/catalog/build-cf035-variant.mjs <base-sha256> <variant.json>
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const [baseSha, specFile] = process.argv.slice(2);
if (!/^[0-9a-f]{64}$/.test(baseSha ?? '')) throw new Error('base must be a sha256 in local/cf03/assets');
const spec = JSON.parse(await readFile(root(specFile), 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(new Uint8Array(await readFile(root(`local/cf03/assets/${baseSha}`))));
const changed = [];
for (const m of doc.getRoot().listMaterials()) {
  for (const rule of spec.materials) {
    if (!new RegExp(rule.match).test(m.getName())) continue;
    if (rule.color) { m.setBaseColorFactor(rule.color); if (rule.dropTexture) m.setBaseColorTexture(null); }
    if (rule.roughness !== undefined) m.setRoughnessFactor(rule.roughness);
    changed.push(`${m.getName()} -> ${rule.label ?? rule.match}`);
  }
}
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) if (spec.hideMaterials?.some((r) => new RegExp(r).test(p.getMaterial()?.getName() ?? ''))) { mesh.removePrimitive(p); p.dispose(); changed.push(`hid ${p.getMaterial()?.getName()}`); }
const glb = await io.writeBinary(doc);
const report = inspectGlb(glb, { skinned: true, textured: true });
if (!report.ok) throw new Error(`variant: ${report.problem}`);
const sha256 = createHash('sha256').update(glb).digest('hex');
await writeFile(root(`local/cf03/assets/${sha256}`), glb);
const meta = { id: spec.id, baseSha256: baseSha, sha256, sizeBytes: glb.length, rig: 'same skeleton and clips as the base (animation-compatible)', wardrobe: spec.wardrobe, hair: spec.hair, kind: 'recolour variant: same body and face as the base', changed, license: 'derived from the CC0 base character; changes are original' };
await writeFile(root(`local/cf035/assets/${spec.id}.json`), JSON.stringify(meta, null, 1));
console.log(spec.id, sha256.slice(0, 12), changed.length, 'changes');
