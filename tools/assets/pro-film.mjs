// Pack 03 proof production (approved assets only): "A flanged spacer on the workshop bench". Same path as Create:
// pinned external assets -> composeProduction -> compile -> .ves; then tools/assets/blender-export.mjs renders it professionally.
// Usage: node tools/assets/pro-film.mjs [--patch patch.json]   (env VESSION_INTEL_DIR=<main>/local/intelligence)
// A patch is a typed, scoped change {baseRevision, name, shots:{<id>:{camera:{eye,target,fov,to}}}, benchRoughness}. It is refused when baseRevision is not the live
// revision (stale) or when it names anything else; the original is never overwritten, so 'undo' is simply the unpatched output.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { listExternalAssets } from './external-library.mjs';
import { resolveProductionAssets } from './external-production.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'final'), ASSETS = join(ROOT, 'local', '3d-ecosystem', 'assets');
const um = (v) => Math.round(v * 1_000_000);
mkdirSync(OUT, { recursive: true });
const listing = await listExternalAssets();
const find = (id, rev) => listing.find((a) => a.assetId === id && a.revision === rev && a.selectable);
const want = { s1: find('object-flanged-spacer-m10', 1), s2: find('object-flanged-spacer-m10', 2), rod: find('object-piston-rod', 1), parcel: find('object-parcel-cardboard-small', 1), book: find('object-book-neutral-large', 1) };
for (const [k, v] of Object.entries(want)) if (!v) { console.log('missing approved asset', k); process.exit(1); }
const pins = Object.entries(want).map(([id, a]) => ({ id, assetId: a.assetId, revision: a.revision, sha256: a.sha256 }));
const r = await resolveProductionAssets({ production: 1, id: 'pro-spacer-bench', revision: 1, title: 'A flanged spacer on the workshop bench', output: { aspect: '16:9' }, externalPins: pins,
  facts: [{ text: 'Approved external assets pinned by revision and digest.', source: 'Asset manifests and rights records of the pinned assets' }], worlds: [{ id: 'stage', mode: '3d', events: [], motion: [] }], scenes: [] }, { assetsDir: ASSETS });
if (!r.ok) { for (const d of r.diagnostics) console.log(`REFUSED ${d.code}: ${d.message}`); process.exit(1); }
const idx = (id) => r.production.assets.findIndex((x) => x.id === id) + 1;
const size = (a) => a.bounds.max.map((v, k) => v - a.bounds.min[k]);
const model = (id, a, x, z, yaw = 0) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: a.joints ? 3 : 2, params: a.joints ? [idx(id), um(Math.max(...size(a))), a.triangles, a.joints] : [idx(id), um(Math.max(...size(a))), a.triangles], parent: null, transform: [um(x), um((a.bounds.min[1] + a.bounds.max[1]) / 2), um(z), 0, yaw * 10, 0, 1000, 1000, 1000] });
const events = [
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: [um(8), um(0.02), um(6)], parent: null, transform: [0, um(-0.03), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xf2f2f2, finish: [900, 0, 1000] },
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'bench', generator: 'BOX', version: 1, params: [um(1.2), um(0.02), um(0.8)], parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'bench', preset: 'METAL', rgb: 0x9ea3a8, finish: [600, 1000, 1000] },
  model('parcel', want.parcel, -0.38, -0.18, 25), model('book', want.book, -0.05, -0.2, -12), model('rod', want.rod, 0.3, -0.1), model('s1', want.s1, 0.08, 0.12, 20), model('s2', want.s2, 0.2, 0.15, -30),
];
const shots = [
  { id: 'bench', source: [0, 70], camera: { eye: [-0.2, 0.55, 1.35], target: [0, 0.08, 0], fov: 34, to: { eye: [0.35, 0.45, 1.15], target: [0.08, 0.06, 0.02], fov: 34 } } },
  { id: 'parts', source: [70, 140], camera: { eye: [0.55, 0.16, 0.55], target: [0.2, 0.04, 0.1], fov: 30, to: { eye: [0.05, 0.14, 0.5], target: [0.17, 0.04, 0.1], fov: 30 } } },
  { id: 'spacers', source: [140, 210], camera: { eye: [0.3, 0.07, 0.42], target: [0.14, 0.012, 0.135], fov: 26, to: { eye: [0.02, 0.09, 0.33], target: [0.14, 0.012, 0.135], fov: 26 } } },
];
const patchIx = process.argv.indexOf('--patch'), patch = patchIx > 0 ? JSON.parse(readFileSync(process.argv[patchIx + 1], 'utf8')) : null;
let outName = 'pro-spacer-bench';
if (patch) {
  const ALLOWED = ['baseRevision', 'name', 'shots', 'benchRoughness'];
  const bad = Object.keys(patch).filter((k) => !ALLOWED.includes(k));
  if (bad.length || patch.baseRevision !== 1 || !/^[a-z0-9-]{3,40}$/.test(patch.name ?? '')) { console.log(`PATCH REFUSED: ${bad.length ? `out-of-scope field ${bad[0]}` : 'stale base revision or bad name'}`); process.exit(2); }
  for (const [id, v] of Object.entries(patch.shots ?? {})) { const sh = shots.find((x) => x.id === id); if (!sh || Object.keys(v).some((k) => k !== 'camera')) { console.log(`PATCH REFUSED: unknown shot or field in ${id}`); process.exit(2); } sh.camera = { ...sh.camera, ...v.camera }; }
  if (patch.benchRoughness !== undefined) { if (!(patch.benchRoughness >= 100 && patch.benchRoughness <= 1000)) { console.log('PATCH REFUSED: roughness must be 100..1000'); process.exit(2); } events.find((e) => e.op === 'SPATIAL_MATERIAL' && e.id === 'bench').finish[0] = patch.benchRoughness; }
  outName = `pro-spacer-bench-${patch.name}`;
  console.log(`PATCH APPLIED: ${JSON.stringify(patch)} (affects scene(s): ${Object.keys(patch.shots ?? {}).join(', ') || 'all with the bench'}); the whole lesson is recompiled`);
}
const production = { ...r.production, worlds: [{ id: 'stage', mode: '3d', events, motion: [] }], scenes: [{ id: 's1', worldId: 'stage', purpose: 'workshop', shots }] };
const made = composeProduction(production);
if (!made.ok) { for (const d of made.diagnostics) console.log(d.code, d.message); process.exit(1); }
const name = outName;
writeFileSync(join(OUT, `${name}.json`), JSON.stringify(made.lesson));
writeFileSync(join(OUT, `${name}.pins.json`), JSON.stringify({ pins: r.externalManifest }, null, 1));
execFileSync('node', [join(ROOT, 'tools/build/dist/cli.js'), 'compile', join(OUT, `${name}.json`), '--out', join(OUT, `${name}.ves`), '--manifest', join(OUT, `${name}.manifest.json`)], { stdio: 'inherit' });
console.log('compiled', name, JSON.stringify(r.externalManifest.map((p) => `${p.assetId}@r${p.revision}:${p.state}`)));
