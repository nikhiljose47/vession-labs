// Pack 01 proof: a production that pins an external 3D asset resolves through IntelService state, composes, and compiles.
// Usage: node tools/assets/external-proof.mjs <assetId> <revision> <sha256> [--preview]
// Output (git-ignored): local/3d-ecosystem/pack01/proof.production.json, proof.json (lesson), assets/<sha256>, proof.external.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeProduction, validateProduction } from '../../apps/site/production.mjs';
import { resolveProductionAssets } from './external-production.mjs';

const OUT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'local', '3d-ecosystem', 'pack01');
const [assetId, revision, sha256] = process.argv.slice(2);
const preview = process.argv.includes('--preview');
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => d * 10), 1000, 1000, 1000];
const height = 1.865; // robot record fitMetres; a real picker would read the manifest bounds
const production = {
  production: 1, id: 'pack01-proof', revision: 1, title: 'External 3D asset proof', output: { aspect: '16:9' },
  externalPins: [{ id: 'actor', assetId, revision: Number(revision), sha256 }],
  facts: [{ text: 'Proof scene.', source: 'Pack 01 integration proof; asset rights per its catalog manifest' }],
  worlds: [{ id: 'stage', mode: '3d', events: [
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: um([6, 0.1, 6]), parent: null, transform: place([0, -0.05, 0]) },
    { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0x9a9c98, finish: [850, 0, 1000] },
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'actor', generator: 'MODEL', version: 3, params: [1, um([height])[0], 276, 22], parent: null, transform: place([0, height / 2, 0]) },
  ], motion: [{ tick: 0, op: 'SPATIAL_TRACK', id: 'actor', track: 'CLIP', duration: 40, params: [0, 1000, 1, 0] }] }],
  scenes: [{ id: 's1', worldId: 'stage', purpose: 'proof', shots: [{ id: 'wide', source: [0, 40], camera: { eye: [2.6, 1.5, 3.2], target: [0, 0.95, 0], fov: 38 } }] }],
};
const before = validateProduction(production);
console.log('unresolved pin blocks compile:', before.diagnostics.map((d) => d.code).join(','));
const r = await resolveProductionAssets(production, { assetsDir: join(OUT, 'assets'), allowCandidate: preview });
if (!r.ok) { for (const d of r.diagnostics) console.log(`REFUSED ${d.code}: ${d.message}`); process.exit(1); }
const made = composeProduction(r.production);
if (!made.ok) { console.log(made.diagnostics); process.exit(1); }
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'proof.production.json'), JSON.stringify(r.production, null, 1));
writeFileSync(join(OUT, 'proof.json'), JSON.stringify(made.lesson));
writeFileSync(join(OUT, 'proof.external.json'), JSON.stringify({ preview: r.preview, pins: r.externalManifest }, null, 1));
console.log(`composed ${made.lesson.scenes.length} scene(s); pins:`, JSON.stringify(r.externalManifest), r.preview ? '(PRIVATE PREVIEW: unapproved candidate)' : '');
