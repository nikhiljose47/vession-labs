// Pack 02B integrated short film: an approved dressed character walks in at its MEASURED natural gait speed (tools/assets/gait-measure.mjs),
// stops, plays its authored Interact clip while an articulated external toolbox opens, then the camera moves around the external flanged spacer (a symmetric part: spinning it shows nothing).
// Existing path only: pinned assets -> composeProduction -> compile -> MP4. Unapproved candidates make it a private PREVIEW (named so).
// Usage: node tools/assets/integrated-film.mjs [--final]   Env as in articulation-demo.mjs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { listExternalAssets } from './external-library.mjs';
import { resolveProductionAssets } from './external-production.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'pack02b', 'film'), ASSETS = join(ROOT, 'local', '3d-ecosystem', 'assets');
const preset = process.argv.includes('--final') ? 'final' : 'preview';
const um = (v) => Math.round(v * 1_000_000), NATURAL = 0.79; // m/s, measured on Walk_Loop of character-ubc-male-dressed r1
mkdirSync(OUT, { recursive: true });
const listing = await listExternalAssets();
const pick = (id) => listing.filter((a) => a.assetId === id).sort((x, y) => y.revision - x.revision).find((a) => id !== 'object-flanged-spacer-m10' || a.selectable);
const actor = listing.find((a) => a.assetId === 'character-ubc-male-dressed' && a.selectable), box = pick('object-metal-toolbox'), spacer = pick('object-flanged-spacer-m10');
if (actor) actor.joints ??= 65; // the character manifest has no compatibility.joints; 65 = UBC skeleton (MOTION-COMPAT.json, checked by the GLB inspector at render)
if (!actor || !box || !spacer) { console.log('missing asset in catalog', !!actor, !!box, !!spacer); process.exit(1); }
const pins = [['actor', actor], ['box', box], ['spacer', spacer]].map(([id, a]) => ({ id, assetId: a.assetId, revision: a.revision, sha256: a.sha256 }));
const r = await resolveProductionAssets({ production: 1, id: 'pack02b-film', revision: 1, title: 'Workshop: walk, open, inspect', output: { aspect: '16:9' }, externalPins: pins,
  facts: [{ text: 'Pack 02B integrated proof.', source: 'Pack 02B asset manifests and rights records for the pinned assets' }], worlds: [{ id: 'stage', mode: '3d', events: [], motion: [] }], scenes: [] }, { assetsDir: ASSETS, allowCandidate: true });
if (!r.ok) { for (const d of r.diagnostics) console.log(`REFUSED ${d.code}: ${d.message}`); process.exit(1); }
const idx = (id) => r.production.assets.findIndex((x) => x.id === id) + 1;
const size = (a) => a.bounds.max.map((v, k) => v - a.bounds.min[k]);
const model = (id, a, at, yawDeg = 0) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: a.joints ? 3 : 2, params: a.joints ? [idx(id), um(Math.max(...size(a))), a.triangles, a.joints] : [idx(id), um(Math.max(...size(a))), a.triangles], parent: null, transform: [um(at[0]), um((a.bounds.min[1] + a.bounds.max[1]) / 2), um(at[1]), 0, yawDeg * 10, 0, 1000, 1000, 1000] });
const x0 = -3.0, x1 = -0.75, walkTicks = Math.round(((x1 - x0) / NATURAL) * 10); // 29 ticks
const T = { walk: 5, idle1: 5 + walkTicks, interact: 5 + walkTicks + 6, idle2: 5 + walkTicks + 6 + 20 };
const events = [
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: [um(10), um(0.02), um(8)], parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xc9ccd2, finish: [850, 0, 1000] },
  model('actor', actor, [x0, 0], 90), model('box', box, [0, 0]), model('spacer', spacer, [0.75, 0.3]),
];
const clip = (id, tick, duration, index, mode) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'CLIP', duration, params: [index, 1000, mode, 0] });
// clip order of the dressed male: 0 Idle_Loop, 1 Walk_Loop, 2 Jog_Fwd_Loop, 3 Interact (read with gltf-transform). Toolbox: 0 open_lid, 1 close_lid.
const motion = [
  clip('actor', 0, 5, 0, 1), clip('actor', T.walk, walkTicks, 1, 1), clip('actor', T.idle1, 6, 0, 1), clip('actor', T.interact, 20, 3, 0), clip('actor', T.idle2, 60, 0, 1),
  { tick: T.walk, op: 'SPATIAL_TRACK', id: 'actor', track: 'MOVE', duration: walkTicks, params: [um(x1), um((actor.bounds.min[1] + actor.bounds.max[1]) / 2), 0] },
  clip('box', T.interact + 4, 14, 0, 0),
];
const shots = [
  { id: 'walk-in', source: [0, T.idle1 + 4], camera: { eye: [-1.2, 1.45, 4.3], target: [-1.3, 0.9, 0], fov: 38 } },
  { id: 'open-box', source: [T.idle1 + 4, 100], camera: { eye: [0.35, 1.2, 2.3], target: [-0.35, 0.65, 0], fov: 36 } },
  { id: 'spacer-closeup', source: [100, 140], camera: { eye: [0.87, 0.03, 0.32], target: [0.75, 0.008, 0.3], fov: 30, to: { eye: [0.77, 0.1, 0.41], target: [0.75, 0.008, 0.3], fov: 30 } } },
];
const production = { ...r.production, worlds: [{ id: 'stage', mode: '3d', events, motion }], scenes: [{ id: 's1', worldId: 'stage', purpose: 'workshop', shots }] };
const tag = r.preview ? 'PREVIEW-unapproved' : 'approved';
const made = composeProduction(production);
if (!made.ok) { for (const d of made.diagnostics) console.log(d.code, d.message); process.exit(1); }
const name = `film-${tag}`;
writeFileSync(join(OUT, `${name}.production.json`), JSON.stringify(production, null, 1));
writeFileSync(join(OUT, `${name}.json`), JSON.stringify(made.lesson));
writeFileSync(join(OUT, `${name}.pins.json`), JSON.stringify({ tag, preset, naturalWalkSpeedMps: NATURAL, walkTicks, pins: r.externalManifest }, null, 1));
execFileSync('node', [join(ROOT, 'tools/build/dist/cli.js'), 'compile', join(OUT, `${name}.json`), '--out', join(OUT, `${name}.ves`), '--manifest', join(OUT, `${name}.manifest.json`)], { stdio: 'inherit' });
execFileSync('node', [join(ROOT, 'tools/video/export.mjs'), join(OUT, `${name}.ves`), '--assets', ASSETS, '--preset', preset, '--no-questions', '--no-demos', '--workers', '1', '--overwrite', '--out', join(OUT, `${name}.mp4`)], { stdio: 'inherit' });
console.log(`done ${name}.mp4`, JSON.stringify(r.externalManifest.map((p) => `${p.assetId}@r${p.revision}:${p.state}`)));
