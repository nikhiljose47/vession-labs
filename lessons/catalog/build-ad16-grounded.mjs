// Grounded prompt-to-playback demonstration (AD14, AD16; experimental). The real path: knowledge records -> rights-gated retrieval -> scoped
// prompt -> a pasted reply -> the real validator, route profile and compiler -> a playable bundle. No provider API is called.
// The records are SYNTHETIC, approved by scripted roles inside a throwaway store; they are not real or owner-approved knowledge. The reply was
// written once by a coding agent from the printed prompt (copy-paste path), not by an integrated provider. Not reviewed by a person.
//   npm run build && node lessons/catalog/build-ad16-grounded.mjs      (writes local/audio/export/ad16-grounded and local/ad16-grounded/)
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile } from '../../packages/authoring/dist/index.js';
import { IntelService } from '../../tools/build/dist/foundation/service.js';
import { IntelligenceStore } from '../../tools/build/dist/foundation/store.js';
import { groundedReply } from './ad16-grounded-reply.mjs';

export const REQUEST = 'Show a spur gear pair turning in 3D and explain why the larger gear turns more slowly and the other way.';
const base = (r) => ({ revision: 1, schemaVersion: 1, aliases: [], domain: 'mechanisms', language: 'en', provenanceRefs: ['original-work'], reviewState: 'draft', authorId: 'alice', reviewerIds: [], createdAt: '2026-12-07T00:00:00.000Z', factStatus: 'physical-fact', capabilities: ['primitive3d'], relations: [], parts: [], params: [], tags: ['synthetic-demo', 'gear'], ...r });
const records = [
  base({ recordId: 'demo-gear-driver', kind: 'object', parts: [{ partId: 'axle', role: 'axle' }], name: 'Spur gear driver (18 teeth)', body: { summary: 'Small driving spur gear. Pitch radius = module x teeth / 2.' }, params: [{ name: 'teeth', value: 18, unit: 'unitless' }, { name: 'module', value: 10, unit: 'mm' }] }),
  base({ recordId: 'demo-gear-driven', kind: 'object', parts: [{ partId: 'axle', role: 'axle' }], name: 'Spur gear driven (54 teeth)', body: { summary: 'Large driven spur gear on a parallel shaft; same module as the driver so the teeth mesh.' }, params: [{ name: 'teeth', value: 54, unit: 'unitless' }, { name: 'module', value: 10, unit: 'mm' }] }),
  base({ recordId: 'demo-gear-mesh', kind: 'interaction', name: 'Spur gear pair mesh 54:18', body: { causalEffect: 'meshed external spur gears turn in opposite senses; speed is in the inverse ratio of tooth counts', direction: 'reversed' }, params: [{ name: 'ratio', value: 3, unit: 'unitless' }], relations: [{ type: 'actsOn', targetId: 'demo-gear-driver', targetRevision: 1 }, { type: 'actsOn', targetId: 'demo-gear-driven', targetRevision: 1 }] }),
];

const dir = mkdtempSync(join(tmpdir(), 'vession-ad16g-'));
const store = new IntelligenceStore(join(dir, 'intelligence.json'));
const alice = { id: 'alice', roles: ['contributor'] }, bob = { id: 'bob', roles: ['reviewer'] }, pat = { id: 'pat', roles: ['publisher'] };
for (const [i, r] of records.entries()) {
  const key = `${r.recordId}@1`;
  store.createDraft(alice, r, `ad16g-${i}`);
  store.transition(alice, key, 'submitted', 'demo', 1); store.transition(bob, key, 'in_review', 'demo', 2); store.transition(bob, key, 'changes_requested', 'add rights', 3);
  store.updateDraft(alice, key, {}, 4, { creator: 'in-house', license: 'original', permittedUses: ['reference', 'external-provider'], evidence: 'authored for this demonstration', providers: ['manual-copy'] });
  store.transition(alice, key, 'submitted', 'demo', 5); store.transition(bob, key, 'in_review', 'demo', 6); store.transition(bob, key, 'approved', 'synthetic demo', 7); store.transition(pat, key, 'published', 'synthetic demo', 8);
}
const post = async (service, path, body) => {
  const reply = await service.handleRequest('POST', path, new URLSearchParams(), body, { 'x-dev-actor': 'demo:owner' });
  if (reply.status !== 200) throw new Error(`${path}: ${reply.status} ${reply.body.error}`);
  return reply.body;
};
const failures = [];
const check = (name, ok, value) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${value ?? ''}`); if (!ok) failures.push(name); };
// Outside a temporary proof store synthetic records never ground a request.
const production = await post(new IntelService(dir), '/generate', { text: REQUEST, mode: '3d' });
check('synthetic records are refused by default', production.included.length === 0, `${production.included.length} records`);
const service = new IntelService(dir, { allowSynthetic: true });
const built = await post(service, '/generate', { text: REQUEST, mode: '3d' });
check('retrieved records are in the prompt', built.included.length === 3 && built.prompt.includes('"value":54'), built.included.map((r) => r.recordId).join(', '));
const checked = await post(service, '/generate/import', { text: REQUEST, mode: '3d', promptSha256: built.promptSha256, response: JSON.stringify(groundedReply) });
check('the pasted reply compiles inside the routed profile', checked.ok, checked.ok ? `${checked.profile}, ${checked.canonicalBytes} B` : checked.diagnostics.join(' | '));

const out = 'local/ad16-grounded';
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/request.txt`, `${REQUEST}\n`);
writeFileSync(`${out}/prompt.txt`, `${built.prompt}\n`);
if (checked.ok) {
  const result = compile(JSON.stringify(checked.source));
  check('the bundle is the validated bytes', createHash('sha256').update(result.bytes).digest('hex') === checked.sha256, checked.sha256.slice(0, 12));
  const bundle = 'local/audio/export/ad16-grounded';
  rmSync(bundle, { recursive: true, force: true }); mkdirSync(`${bundle}/assets`, { recursive: true });
  writeFileSync(`${bundle}/lesson.ves`, result.bytes);
  writeFileSync(`${bundle}/manifest.json`, JSON.stringify({ assets: [] }));
  writeFileSync(`${out}/report.json`, `${JSON.stringify({ records: 'SYNTHETIC', reply: 'written by a coding agent from the prompt; no provider API', included: built.included, promptSha256: built.promptSha256, profile: checked.profile, capabilities: checked.capabilities, lessonBytes: result.bytes.length }, null, 2)}\n`);
}
rmSync(dir, { recursive: true, force: true });
process.exitCode = failures.length ? 1 : 0;
