// Pack 01 demonstration, run AFTER the owner approves versions in Workshop > 3D Assets.
// Pins version 1 of a family into a 3D production, exports a short MP4 through the normal compile + video path, upgrades the pin
// to the latest approved compatible version, exports again with the same camera, then rolls back and proves the production is
// byte-identical to the first. Refuses (and says which version is unapproved) if approval has not happened.
// Usage: node tools/assets/external-demo.mjs [assetId=object-flanged-spacer-m10] [seconds=4]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { listExternalAssets, readManifests } from './external-library.mjs';
import { changePinRevision, pinApprovedAsset } from './external-production.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'pack01', 'demo');
const ASSETS = join(ROOT, 'local', '3d-ecosystem', 'assets');
const assetId = process.argv[2] ?? 'object-flanged-spacer-m10';
const seconds = Number(process.argv[3] ?? 4);
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
mkdirSync(OUT, { recursive: true });

const listing = await listExternalAssets();
const versions = listing.filter((a) => a.assetId === assetId).sort((x, y) => x.revision - y.revision);
if (!versions.length) { console.log(`unknown family ${assetId}`); process.exit(1); }
const waiting = versions.filter((v) => !v.selectable);
if (waiting.length) console.log(`NOT APPROVED yet: ${waiting.map((v) => `version ${v.revision} (${v.state})`).join(', ')}`);
const first = versions[0], last = versions.at(-1);
if (!first.selectable) { console.log('Approve version 1 in Workshop > 3D Assets, then run this again.'); process.exit(1); }

const fit = first.fitMetres ?? Math.max(...first.bounds.max.map((v, i) => v - first.bounds.min[i]));
const d = Math.max(fit * 3.2, 0.1);
const base = {
  production: 1, id: 'pack01-demo', revision: 1, title: `${assetId} pinned version demo`, output: { aspect: '16:9' },
  facts: [{ text: 'Pack 01 demonstration.', source: 'Pack 01 catalog manifest and rights record for the pinned asset' }],
  worlds: [{ id: 'stage', mode: '3d', events: [
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: um([d * 4, 0.01, d * 4]), parent: null, transform: [...um([0, -0.005, 0]), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xb9bdc4, finish: [850, 0, 1000] },
  ], motion: [] }],
  scenes: [{ id: 's1', worldId: 'stage', purpose: 'pinned version', shots: [{ id: 'close', source: [0, seconds * 10], camera: { eye: [d * 0.9, fit * 1.1, d], target: [0, fit * 0.4, 0], fov: 35 } }] }],
};
const opts = { assetsDir: ASSETS, listing };
const manifests = readManifests().map((x) => x.manifest);

const render = (production, name) => {
  const made = composeProduction(production);
  if (!made.ok) throw new Error(made.diagnostics.map((x) => x.message).join(' '));
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(made.lesson));
  writeFileSync(join(OUT, `${name}.production.json`), JSON.stringify(production, null, 1));
  execFileSync('node', [join(ROOT, 'tools/build/dist/cli.js'), 'compile', join(OUT, `${name}.json`), '--out', join(OUT, `${name}.ves`), '--manifest', join(OUT, `${name}.manifest.json`)], { stdio: 'ignore' });
  execFileSync('node', [join(ROOT, 'tools/video/export.mjs'), join(OUT, `${name}.ves`), '--assets', ASSETS, '--preset', 'preview', '--no-questions', '--no-demos', '--workers', '1', '--overwrite', '--out', join(OUT, `${name}.mp4`)], { stdio: 'inherit' });
  console.log(`exported ${name}.mp4`);
};

const pinned = await pinApprovedAsset(base, { assetId, revision: first.revision, sha256: first.sha256 }, opts);
if (!pinned.ok) { console.log(pinned.diagnostics.map((x) => x.message).join(' ')); process.exit(1); }
render(pinned.production, `v${first.revision}`);
const record = { assetId, pinnedFirst: pinned.production.externalPins[0], manifest: pinned.externalManifest };

if (last.revision !== first.revision && last.selectable) {
  const up = await changePinRevision(pinned.production, 'ext-1', last.revision, { ...opts, manifests });
  if (!up.ok) console.log(`upgrade refused: ${up.diagnostics.map((x) => x.message).join(' ')}`);
  else {
    render(up.production, `v${last.revision}`);
    const back = await changePinRevision(up.production, 'ext-1', up.previous.revision, { ...opts, manifests });
    record.upgraded = up.production.externalPins[0];
    record.rolledBack = back.production.externalPins[0];
    record.rollbackIdentical = JSON.stringify(back.production) === JSON.stringify(pinned.production);
    console.log(`rollback restores the original production exactly: ${record.rollbackIdentical}`);
  }
} else console.log(last.revision === first.revision ? 'only one version exists' : `version ${last.revision} is ${last.state}: upgrade demonstration NOT RUN until it is approved.`);
writeFileSync(join(OUT, 'demo-record.json'), JSON.stringify(record, null, 1));
