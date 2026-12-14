// Pack 02B-B3 material proof through the EXISTING renderer (gpu3d realism profile, exporter --surfaces). Approved assets only.
// Same scene, camera and light rendered twice: A) no profile, B) profile = Poly Haven studio_small_03 2k HDRI + metal_plate 1k normal and
// ARM maps (ARM is read as roughness from G and metalness from B, the glTF convention). The plate is a generated METAL slab, the only
// kind of surface the realism profile dresses; the two flanged spacers are external GLB models (r1 roughness 0.9, r2 0.35 + chamfer),
// which the profile lights through the HDRI but does not re-map. Records bytes, digests and the renderer limits it observed.
// Usage: node tools/assets/material-proof.mjs   Env as in articulation-demo.mjs. Needs the pack02a store (sources/ holds the originals).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { listExternalAssets } from './external-library.mjs';
import { resolveProductionAssets } from './external-production.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'pack02b', 'material'), ASSETS = join(ROOT, 'local', '3d-ecosystem', 'assets');
const SRC = resolve(process.env.PACK02A_SOURCES ?? join(ROOT, '..', 'vession-3d-assets-pack02a-store', 'sources'));
const PROFILE = join(OUT, 'surfaces');
const um = (v) => Math.round(v * 1_000_000), sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
mkdirSync(PROFILE, { recursive: true });
const FILES = ['studio_small_03_2k.hdr', 'metal_plate_nor_gl_1k.jpg', 'metal_plate_arm_1k.jpg'];
for (const f of FILES) { if (!existsSync(join(SRC, f))) { console.log(`missing source file ${f} in ${SRC}`); process.exit(1); } copyFileSync(join(SRC, f), join(PROFILE, f)); }
writeFileSync(join(PROFILE, 'surfaces.json'), JSON.stringify({ hdr: 'studio_small_03_2k.hdr', exposure: 1, sky: false, surfaces: { metal: { metres: 0.5, normal: 'metal_plate_nor_gl_1k.jpg', roughness: 'metal_plate_arm_1k.jpg', metalness: 'metal_plate_arm_1k.jpg' } } }, null, 1));

const listing = await listExternalAssets();
const sp = (rev) => listing.find((a) => a.assetId === 'object-flanged-spacer-m10' && a.revision === rev && a.selectable);
const [s1, s2] = [sp(1), sp(2)];
if (!s1 || !s2) { console.log('both approved spacer revisions are needed'); process.exit(1); }
const base = { production: 1, id: 'pack02b-material', revision: 1, title: 'Material proof', output: { aspect: '16:9' },
  externalPins: [{ id: 'sp1', assetId: s1.assetId, revision: 1, sha256: s1.sha256 }, { id: 'sp2', assetId: s2.assetId, revision: 2, sha256: s2.sha256 }],
  facts: [{ text: 'Pack 02B material proof.', source: 'Poly Haven CC0 metal_plate and studio_small_03; spacer manifests' }], worlds: [{ id: 'stage', mode: '3d', events: [], motion: [] }], scenes: [] };
const r = await resolveProductionAssets(base, { assetsDir: ASSETS });
if (!r.ok) { for (const d of r.diagnostics) console.log(`REFUSED ${d.code}: ${d.message}`); process.exit(1); }
const idx = (id) => r.production.assets.findIndex((x) => x.id === id) + 1;
const model = (id, a, x) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 2, params: [idx(id), um(Math.max(...a.bounds.max.map((v, k) => v - a.bounds.min[k]))), a.triangles], parent: null, transform: [um(x), um(0.007), um(0.02), 0, 0, 0, 1000, 1000, 1000] });
const events = [
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'plate', generator: 'BOX', version: 1, params: [um(0.5), um(0.01), um(0.3)], parent: null, transform: [0, um(-0.005), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'plate', preset: 'METAL', rgb: 0x9ea3a8, finish: [600, 1000, 1000] },
  model('sp1', s1, -0.07), model('sp2', s2, 0.07),
];
const production = { ...r.production, worlds: [{ id: 'stage', mode: '3d', events, motion: [] }], scenes: [{ id: 's1', worldId: 'stage', purpose: 'material', shots: [{ id: 'close', source: [0, 20], camera: { eye: [0.02, 0.2, 0.3], target: [0, 0.01, 0.02], fov: 30 } }] }] };
const made = composeProduction(production);
if (!made.ok) { for (const d of made.diagnostics) console.log(d.code, d.message); process.exit(1); }
writeFileSync(join(OUT, 'material.production.json'), JSON.stringify(production, null, 1));
writeFileSync(join(OUT, 'material.json'), JSON.stringify(made.lesson));
execFileSync('node', [join(ROOT, 'tools/build/dist/cli.js'), 'compile', join(OUT, 'material.json'), '--out', join(OUT, 'material.ves'), '--manifest', join(OUT, 'material.manifest.json')], { stdio: 'inherit' });
const record = { renderer: 'gpu3d realism profile via tools/video/export.mjs --surfaces', pins: r.externalManifest.map((p) => `${p.assetId}@r${p.revision}:${p.state}`), profileFiles: Object.fromEntries(FILES.map((f) => [f, { bytes: statSync(join(PROFILE, f)).size, sha256: sha(join(PROFILE, f)) }])), renders: {} };
for (const [name, extra] of [['A-plain', []], ['B-hdri-pbr', ['--surfaces', PROFILE]]]) {
  const out = join(OUT, `material-${name}.mp4`), t0 = Date.now();
  execFileSync('node', [join(ROOT, 'tools/video/export.mjs'), join(OUT, 'material.ves'), '--assets', ASSETS, '--preset', 'preview', '--no-questions', '--no-demos', '--workers', '1', '--overwrite', '--out', out, ...extra], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', '1.2', '-i', out, '-frames:v', '1', join(OUT, `material-${name}.png`)]);
  record.renders[name] = { video: `material-${name}.mp4`, bytes: statSync(out).size, seconds: +((Date.now() - t0) / 1000).toFixed(1), frame: `material-${name}.png` };
  console.log('rendered', name, record.renders[name].bytes, 'bytes');
}
record.limits = ['the profile dresses only generated METAL/wood/rubber/floor/wall primitives; GLB model materials are lit by the HDRI but their maps are not replaced', 'AO (red channel of ARM) has no consumer in the profile', 'a person has not judged the frames'];
writeFileSync(join(OUT, 'material-record.json'), JSON.stringify(record, null, 1));
