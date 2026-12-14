// Pack 02B articulation film. Pins articulated external assets and plays their rigid-skinned open/close clips through the normal
// compose -> compile -> MP4 path (MODEL v3 + CLIP track, no new runtime). Unapproved candidates are used ONLY as a private preview
// (resolve with allowCandidate); the output name says so. Re-run after the owner approves them to get an approved-only render.
// Usage: node tools/assets/articulation-demo.mjs [--approved-only] [--preset preview|final]
// Env: VESSION_3D_ASSETS_REPO, VESSION_3D_STORE, VESSION_INTEL_DIR (see docs/pack02b-handoff in the asset repo).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { listExternalAssets } from './external-library.mjs';
import { resolveProductionAssets } from './external-production.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'pack02b', 'articulation');
const ASSETS = join(ROOT, 'local', '3d-ecosystem', 'assets');
const approvedOnly = process.argv.includes('--approved-only');
const preset = process.argv.includes('--final') ? 'final' : 'preview';
const um = (v) => Math.round(v * 1_000_000);
mkdirSync(OUT, { recursive: true });

const listing = await listExternalAssets();
const latest = (id) => listing.filter((a) => a.assetId === id && a.joints).sort((x, y) => y.revision - x.revision)[0];
// x, z on the floor; clips = [startTick, clipIndex]; indices follow factories/build-02b.mjs clip order (listed in each sidecar).
const SHOTS = [
  { id: 'ext-toolbox', asset: 'object-metal-toolbox', at: [-0.9, 0.3], clips: [[8, 0, 14], [35, 1, 14]], span: [0, 50] },
  { id: 'ext-laptop', asset: 'object-retro-laptop', at: [0.05, 0.3], clips: [[52, 0, 14], [74, 1, 14]], span: [50, 100] },
  { id: 'ext-parcel', asset: 'object-parcel-cardboard-small', at: [0.85, 0.3], clips: [[102, 8, 15], [124, 9, 15]], span: [100, 145] },
  { id: 'ext-book', asset: 'object-book-neutral-small', at: [1.35, 0.3], clips: [[147, 2, 15], [165, 3, 15]], span: [145, 190] },
  { id: 'ext-desk', asset: 'object-metal-office-desk', at: [0, -1.4], clips: [[194, 12, 10], [218, 13, 10]], span: [190, 240] },
];
const pins = [], motion = [], chosen = [];
for (const S of SHOTS) {
  const a = latest(S.asset);
  if (!a) { console.log(`SKIP ${S.asset}: no articulated revision in the catalog`); continue; }
  if (approvedOnly && !a.selectable) { console.log(`SKIP ${S.asset} r${a.revision}: ${a.state} (--approved-only)`); continue; }
  chosen.push({ S, a });
  pins.push({ id: S.id, assetId: a.assetId, revision: a.revision, sha256: a.sha256 });
}
if (!chosen.length) { console.log('nothing to film'); process.exit(1); }
const base = {
  production: 1, id: 'pack02b-articulation', revision: 1, title: 'Articulated external assets', output: { aspect: '16:9' }, externalPins: pins,
  facts: [{ text: 'Pack 02B articulation proof.', source: 'Pack 02B asset manifests and rights records for the pinned assets' }],
  worlds: [{ id: 'stage', mode: '3d', events: [], motion: [] }], scenes: [{ id: 's1', worldId: 'stage', purpose: 'articulation', shots: [] }],
};
const r = await resolveProductionAssets(base, { assetsDir: ASSETS, allowCandidate: !approvedOnly });
if (!r.ok) { for (const d of r.diagnostics) console.log(`REFUSED ${d.code}: ${d.message}`); process.exit(1); }
const events = [
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: [um(8), um(0.02), um(8)], parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xc9ccd2, finish: [850, 0, 1000] },
];
const shots = [];
for (const { S, a } of chosen) {
  const index = r.production.assets.findIndex((x) => x.id === S.id) + 1;
  const size = a.bounds.max.map((v, k) => v - a.bounds.min[k]), fit = Math.max(...size);
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: S.id, generator: 'MODEL', version: 3, params: [index, um(fit), a.triangles, a.joints], parent: null, transform: [um(S.at[0]), um(size[1] / 2), um(S.at[1]), 0, 0, 0, 1000, 1000, 1000] });
  for (const [tick, clip, dur] of S.clips) motion.push({ tick, op: 'SPATIAL_TRACK', id: S.id, track: 'CLIP', duration: dur, params: [clip, 1000, 0, 0] });
  const s = fit, c = [S.at[0], size[1] * 0.45, S.at[1]];
  shots.push({ id: `close-${S.id}`, source: S.span, camera: { eye: [c[0] + s * 0.55, c[1] + s * 0.6, c[2] + s * 1.5], target: c, fov: 34 } });
}
const production = { ...r.production, worlds: [{ id: 'stage', mode: '3d', events, motion }], scenes: [{ id: 's1', worldId: 'stage', purpose: 'articulation', shots }] };
const tag = chosen.every((c) => c.a.selectable) ? 'approved' : 'PREVIEW-unapproved';
const made = composeProduction(production);
if (!made.ok) { for (const d of made.diagnostics) console.log(d.code, d.message); process.exit(1); }
const name = `articulation-${tag}`;
writeFileSync(join(OUT, `${name}.production.json`), JSON.stringify(production, null, 1));
writeFileSync(join(OUT, `${name}.json`), JSON.stringify(made.lesson));
writeFileSync(join(OUT, `${name}.pins.json`), JSON.stringify({ tag, preset, pins: r.externalManifest }, null, 1));
execFileSync('node', [join(ROOT, 'tools/build/dist/cli.js'), 'compile', join(OUT, `${name}.json`), '--out', join(OUT, `${name}.ves`), '--manifest', join(OUT, `${name}.manifest.json`)], { stdio: 'inherit' });
execFileSync('node', [join(ROOT, 'tools/video/export.mjs'), join(OUT, `${name}.ves`), '--assets', ASSETS, '--preset', preset, '--no-questions', '--no-demos', '--workers', '1', '--overwrite', '--out', join(OUT, `${name}.mp4`)], { stdio: 'inherit' });
console.log(`done ${name}.mp4 pins:`, JSON.stringify(r.externalManifest.map((p) => `${p.assetId}@r${p.revision}:${p.state}`)));
