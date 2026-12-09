// PA05 Data focused proof (experimental). Runs ONLY in local/pro05-synthetic/intelligence, a store marked SYNTHETIC; the owner's
// local/intelligence is never opened. Reviewer and publisher identities are scripted, so every approval here is SIMULATED, not real.
//
//   npm run build && node tools/pro/pro05-data-proof.mjs
//   view it: VESSION_INTEL_DIR=local/pro05-synthetic/intelligence VESSION_CONSOLE_PORT=4205 npm run console
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { IntelService } from '../build/dist/foundation/service.js';
import { backupStore, restoreStore } from '../build/dist/foundation/daily.js';
import { RUBRIC } from '../build/dist/foundation/security.js';

const OUT = 'local/pro05-synthetic', STORE = `${OUT}/intelligence`;
rmSync(OUT, { recursive: true, force: true }); mkdirSync(STORE, { recursive: true });
writeFileSync(`${STORE}/SYNTHETIC`, 'Synthetic demo store. Not real data; approvals here are simulated.\n');
const ownerStamp = () => (existsSync('local/intelligence') ? statSync('local/intelligence').mtimeMs : null);
const before = ownerStamp();

const svc = new IntelService(STORE);
const OWNER = 'owner:owner,contributor', REVIEWER = 'synthetic-reviewer:reviewer', PUBLISHER = 'synthetic-publisher:publisher';
let failed = 0;
const check = (name, ok, value) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${value === undefined ? '' : `  ${JSON.stringify(value).slice(0, 220)}`}`); };
const call = (actor, path, body, query = '') => svc.handle(body === undefined ? 'GET' : 'POST', path, new URLSearchParams(query), body ?? {}, actor);
const must = (actor, path, body, query) => { const r = call(actor, path, body, query); if (r.status !== 200) throw new Error(`${path} ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const detail = (key) => must(OWNER, '/record', undefined, `key=${encodeURIComponent(key)}`);
const move = (actor, key, to) => call(actor, '/transition', { key, to, reason: `proof: ${to}`, expectedVersion: detail(key).version });
const rights = { creator: 'synthetic', license: 'synthetic fixture', evidence: 'SYNTHETIC fixture written by pro05-data-proof', permittedUses: ['reference', 'commercial-playback', 'training'] };
const update = (key, patch) => must(OWNER, '/update', { key, patch, expectedVersion: detail(key).version, rights });
const approve = (key) => {
  must(OWNER, '/risk', { key, application: 'teaching-illustration', consequence: 'illustrative-teaching' });
  move(REVIEWER, key, 'in_review');
  must(REVIEWER, '/risk', { key, level: 'STANDARD', note: 'SIMULATED reviewer' });
  must(REVIEWER, '/review', { key, verdict: 'approve', rubric: Object.fromEntries(RUBRIC.map((k) => [k, true])), evidenceKind: 'illustrative', note: 'SIMULATED review, not a real second person' });
  for (const [who, to] of [[REVIEWER, 'approved'], [PUBLISHER, 'published']]) { const r = move(who, key, to); if (r.status !== 200) throw new Error(`${to} ${key}: ${r.body.error}`); }
};

let home = must(OWNER, '/home');
check('empty store: next contribution is a starter family', home.next.do === 'starter' && home.families.length === 5, home.next.text);
const [object, action] = must(OWNER, '/starter-family', { family: 'valve' }).keys;
check('starter drafts are labelled synthetic', detail(object).record.tags.includes('synthetic-demo'));
const early = move(OWNER, action, 'submitted');
check('incomplete family record is refused with how to fix it', early.status === 400 && early.body.fixes?.length > 0, early.body.fixes);
update(object, { body: { summary: 'Synthetic handwheel valve on a pipe.' } });
update(action, { body: { precondition: 'operator stands at the valve', postcondition: 'valve is open by 120 degrees' } });
for (const k of [object, action]) { const r = move(OWNER, k, 'submitted'); check(`submitted ${k}`, r.status === 200, r.body.error); }
check('the author cannot review their own record', move('owner:reviewer', object, 'in_review').status === 403);
const miss = must(OWNER, '/measure');
check('unapproved records are not retrieved', miss.relevant === 0);
approve(object); approve(action);
const hit = must(OWNER, '/measure');
check('after approval the valve prompt retrieves the valve family', hit.results[0].relevant && hit.results[0].provenanceCovered, hit.results[0].selected);

const corr = must(OWNER, '/correction', { targetKey: action, errorClass: 'motion', before: 'opens by 120 degrees', after: 'opens by 270 degrees', failure: 'wheel stops too early', reason: 'full open is 270 degrees on this prop' });
const sent = move(OWNER, corr.key, 'submitted');
check('before/after correction submitted', sent.status === 200, sent.body.error);
check('the dashboard lists it as awaiting review', must(OWNER, '/home').corrections.some((c) => c.key === corr.key));
approve(corr.key);
const noted = must(OWNER, '/retrieve', { text: 'open the handwheel valve in the workshop', mode: '3d' });
check('the approved correction travels with retrieval', noted.corrections.some((c) => c.key === corr.key), noted.corrections.map((c) => c.reason));

const revised = must(OWNER, '/revise', { key: action, reason: 'apply approved correction', correctionKey: corr.key });
update(revised.key, { body: { ...detail(revised.key).record.body, postcondition: 'valve is open by 270 degrees' } });
move(OWNER, revised.key, 'submitted'); approve(revised.key);
const later = must(OWNER, '/retrieve', { text: 'open the handwheel valve in the workshop', mode: '3d' });
check('later retrieval uses revision 2 with the changed instruction', later.items.some((i) => i.key === revised.key) && !later.items.some((i) => i.key === action), later.items.map((i) => i.key));
check('revision 1 stays identifiable as superseded', detail(action).record.reviewState === 'superseded');

const snap = must(OWNER, '/dataset/snapshot');
check('synthetic records are never exported as training data', snap.records.length === 0 && snap.synthetic === true && snap.manifest.excluded.synthetic > 0, snap.manifest.excluded);
const backup = backupStore(STORE, `${OUT}/backups`, new Date().toISOString());
const restored = restoreStore(backup.path, `${OUT}/restored`, new Date().toISOString());
check('backup restores with matching checksums', restored.files === backup.files && new IntelService(`${OUT}/restored`).handle('GET', '/record', new URLSearchParams({ key: revised.key }), {}, OWNER).status === 200, restored.files);
check("the owner's store was not touched", ownerStamp() === before);
const measure = must(OWNER, '/measure');
writeFileSync(`${OUT}/measure.json`, JSON.stringify({ beforeApproval: miss, after: measure }, null, 1));
console.log(`\nrelevant ${miss.relevant} -> ${measure.relevant} of ${measure.of}; ${failed ? `${failed} FAILED` : 'all passed'} (approvals SIMULATED, no provider)`);
process.exit(failed ? 1 : 0);
