// I15 end to end: contribution -> review -> approval -> publication -> retrieval -> generation -> compilation -> browser playback, then a correction
// and a revocation. TEMPORARY store, synthetic records, never local/intelligence. NO AI MODEL IS CALLED: a deterministic stand-in author reads the
// approved record out of the real scoped prompt and writes a lesson from it, so what is proved is the data path, not generation quality.
//   npm run build; node tools/quality/serve-demo.mjs (4173); node docs/amateur/examples/i15-pipeline.mjs
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { diffFraction } from './png-diff.mjs';
const { IntelService } = await import('../../../tools/build/dist/foundation/service.js');
const { validateModelResponse } = await import('../../../tools/build/dist/foundation/generation.js');
const { routeRequest } = await import('../../../tools/build/dist/foundation/route.js');
const { RUBRIC } = await import('../../../tools/build/dist/foundation/security.js');
const { decodeLessonStrict } = await import('../../../packages/codec/dist/index.js');
const { stateAtTick } = await import('../../../packages/runtime/dist/index.js');
const { sampleSpatial, worldMatrices } = await import('../../../packages/runtime/dist/spatial/index.js');

const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${ok ? '' : detail}`); };
const svc = new IntelService(mkdtempSync(join(tmpdir(), 'vession-i15-')));
const call = async (who, method, path, body) => svc.handleRequest(method, path.split('?')[0], new URLSearchParams(path.split('?')[1] ?? ''), body, { 'x-dev-actor': who });
const must = async (who, method, path, body) => { const r = await call(who, method, path, body); if (r.status !== 200) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const AUTHOR = 'alice:contributor', REVIEWER = 'bob:reviewer', PUBLISHER = 'carol:publisher';
const ID = 'demo-hand-wheel', MARKER = 'PRIVATE-EVIDENCE-MARKER';
const rights = { creator: 'alice', license: 'authored for this check', permittedUses: ['reference', 'commercial-playback', 'redistribution', 'external-provider'], evidence: MARKER, providers: ['manual-copy', 'mock'] };
const version = async (key) => (await must(REVIEWER, 'GET', `/record?key=${key}`)).version;
const move = async (who, key, to, reason) => must(who, 'POST', '/transition', { key, to, reason, expectedVersion: await version(key) });
async function reviewAndPublish(key) {
  await move(AUTHOR, key, 'submitted', 'ready');
  await move(REVIEWER, key, 'in_review', 'taking it');
  await must(REVIEWER, 'POST', '/risk', { key, level: 'STANDARD', note: 'synthetic teaching record' });
  await must(REVIEWER, 'POST', '/review', { key, verdict: 'approve', rubric: Object.fromEntries(RUBRIC.map((k) => [k, true])), evidenceKind: 'illustrative', note: 'meets the rubric for a synthetic record', minutes: 3 });
  await move(REVIEWER, key, 'approved', 'approved');
}

const TEXT = 'show which way the demo hand wheel turns to close', PROFILE = routeRequest({ text: TEXT, mode: '3d' });
const prompt = () => must(AUTHOR, 'POST', '/generate', { text: TEXT, mode: '3d' });
const recordsIn = (p) => [...p.matchAll(/<untrusted-record>\n([\s\S]*?)\n<\/untrusted-record>/g)].map((m) => JSON.parse(m[1]));
/** The stand-in author. Everything it knows about the wheel comes from the prompt; an unknown value is refused, never guessed. */
function standInAuthor(promptText) {
  const rec = recordsIn(promptText).find((r) => r.recordId === ID);
  if (!rec) return JSON.stringify({ unsupported: 'no approved record about this wheel' });
  const closes = rec.body.closes;
  if (closes !== 'clockwise' && closes !== 'anticlockwise') return JSON.stringify({ unsupported: 'closing direction not stated' });
  const um = (v) => v.map((x) => Math.round(x * 1e6));
  const box = (id, size, at, rgb, parent = null) => [
    { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent, transform: [...um(at), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish: [0, 800, 1000] }];
  // seen from +z, a clockwise turn is a negative rotation about +z; 5000 = 5 rpm = 120 degrees in 4 s
  const events = [
    { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um([0, 0.15, 1.4]), lookAt: [0, 0, 0], lens: 450 },
    ...box('wheel', [0.6, 0.07, 0.07], [0, 0, 0], 0x555f6b), ...box('cross', [0.07, 0.6, 0.07], [0, 0, 0], 0x555f6b, 'wheel'), ...box('mark', [0.13, 0.13, 0.1], [0.3, 0, 0], 0xc4241f, 'wheel'),
    { tick: 0, op: 'SPATIAL_LABEL', id: 'wheel', text: `Turning ${closes} closes this wheel`, duration: 60 },
    { tick: 10, op: 'SPATIAL_TRACK', id: 'wheel', track: 'SPIN', duration: 40, params: [0, 0, 1000, closes === 'clockwise' ? -5000 : 5000] },
  ];
  return JSON.stringify({ schemaVersion: 1, metadata: { lessonId: 'pipeline-wheel', revision: rec.revision, title: 'Closing a hand wheel', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Pipeline check', division: 'A', objectives: ['See the closing direction'], sourceRefs: ['Synthetic record authored for the I15 pipeline check.'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Closing direction', durationTicks: 60, view: [1280, 720], events }], questions: [], simulations: [], narration: [], assets: [] });
}
/** Signed turn of the red mark about +z between the start and end of the spin, read from the decoded lesson (negative = clockwise on screen). */
function turnDegrees(bytes) {
  const lesson = decodeLessonStrict(bytes);
  const at = (t) => { const m = worldMatrices(sampleSpatial(stateAtTick(lesson, lesson.scenes[0].id, t).spatial, t)).get(3); return Math.atan2(m[13], m[12]) * 180 / Math.PI; };
  let total = 0; for (let t = 11; t <= 50; t++) { let d = at(t) - at(t - 1); if (d > 180) d -= 360; if (d < -180) d += 360; total += d; }
  return total;
}
async function generate(label) {
  const p = await prompt();
  const reply = standInAuthor(p.prompt);
  const run = await must(AUTHOR, 'POST', '/generate/run', { text: TEXT, mode: '3d', confirmProvider: true, useMock: true, mockReply: reply });
  const imported = await must(AUTHOR, 'POST', '/generate/import', { text: TEXT, mode: '3d', response: reply });
  const local = validateModelResponse(reply, PROFILE);
  if (!run.ok || run.live || !imported.ok || !local.bytes || createHash('sha256').update(local.bytes).digest('hex') !== imported.sha256) throw new Error(`${label}: ${JSON.stringify([run, imported, local.diagnostics])}`);
  const dir = `local/audio/export/pipeline-${label}`; mkdirSync(`${dir}/assets`, { recursive: true });
  writeFileSync(`${dir}/lesson.ves`, local.bytes); writeFileSync(`${dir}/manifest.json`, '{"assets":[]}');
  return { bytes: local.bytes, included: p.included, run };
}

// contribution and the gates
const record = { recordId: ID, revision: 1, schemaVersion: 1, kind: 'object', name: 'Demo hand wheel', aliases: ['hand wheel'], tags: ['wheel'], domain: 'engineering', language: 'en', provenanceRefs: ['authored for this check'], reviewState: 'draft', authorId: 'alice', reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'illustrative', capabilities: ['spatial3d', 'primitive3d'], relations: [], parts: [{ partId: 'rim', role: 'graspSurface' }], params: [], body: { summary: 'A made-up hand wheel for a check.', closes: 'clockwise' } };
const draft = await must(AUTHOR, 'POST', '/draft', { record, submissionId: 'i15-pipeline-1' });
await must(AUTHOR, 'POST', '/update', { key: draft.key, patch: {}, rights, expectedVersion: draft.version });
await must(AUTHOR, 'POST', '/risk', { key: draft.key, application: 'teaching-illustration', consequence: 'illustrative-teaching' });
check('before publication nothing about the wheel reaches the prompt', (await prompt()).included.length === 0);
await reviewAndPublish(draft.key);
const self = await call('alice:reviewer,publisher', 'POST', '/transition', { key: draft.key, to: 'published', reason: 'own', expectedVersion: await version(draft.key) });
check('the author cannot publish their own record', self.status === 403, `${self.status} ${JSON.stringify(self.body)}`);
await move(PUBLISHER, draft.key, 'published', 'publish');

const first = await generate('r1');
check('the published revision is retrieved, generated from and compiled', first.included.some((i) => i.recordId === ID && i.revision === 1), JSON.stringify(first.included));
check('the compiled turn is clockwise, as the record says', Math.abs(turnDegrees(first.bytes) + 120) < 1, `${turnDegrees(first.bytes)}`);
const text = Buffer.from(first.bytes).toString('latin1');
check('the lesson carries no record id, rights evidence or author name', ![ID, MARKER, 'alice', 'authored for this check'].some((x) => text.includes(x)));

// browser playback of exactly those bytes
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('local/i15', { recursive: true });
await s.navigate(`http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/?bundle=pipeline-r1`);
for (let i = 0; i < 60 && !(await s.evaluate('!!window.__player')); i++) await sleep(300);
await sleep(4000);
const shot = async (t) => { await s.evaluate(`window.__player.seek(${t})`); await sleep(2000); const png = await s.screenshot(); writeFileSync(`local/i15/pipeline-${t}s.png`, png); return png; };
const a = await shot(0.5), b = await shot(3);
const message = await s.evaluate('document.getElementById("message").textContent');
const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
check('the generated lesson plays in the browser and moves', message.startsWith('Ready') && errors.length === 0 && diffFraction(a, b, 8, { x: 0, y: 0, w: 1100, h: 800 }) > 0.001, `${message} ${errors.join(' | ')}`);
await s.close();

// a correction becomes a new revision, which changes later output only
const corr = await must(AUTHOR, 'POST', '/correction', { targetKey: draft.key, errorClass: 'motion', failure: 'turned the wrong way', reason: 'this wheel closes anticlockwise', correctionKind: 'factual' });
const next = await must(AUTHOR, 'POST', '/revise', { key: draft.key, reason: 'apply the correction', correctionKey: corr.key });
const key2 = next.key ?? `${ID}@2`;
await must(AUTHOR, 'POST', '/update', { key: key2, patch: { body: { ...record.body, closes: 'anticlockwise' } }, rights, expectedVersion: await version(key2) });
await must(AUTHOR, 'POST', '/risk', { key: key2, application: 'teaching-illustration', consequence: 'illustrative-teaching' });
await reviewAndPublish(key2);
await move(PUBLISHER, key2, 'published', 'publish correction');
const second = await generate('r2');
console.log('included after correction:', JSON.stringify(second.included.map((i) => `${i.recordId}@${i.revision}`)));
check('the corrected revision changes the next generation to anticlockwise', Math.abs(turnDegrees(second.bytes) - 120) < 1 && second.included.some((i) => i.recordId === ID && i.revision === 2), `${turnDegrees(second.bytes)} ${JSON.stringify(second.included)}`);
check('the lesson compiled before the correction is unchanged', Math.abs(turnDegrees(first.bytes) + 120) < 1);

await move(PUBLISHER, key2, 'revoked', 'withdrawn');
const after = await prompt();
console.log('included after revoking revision 2:', JSON.stringify(after.included.map((i) => `${i.recordId}@${i.revision}`)));
check('a revoked revision no longer reaches the prompt', !after.included.some((i) => i.recordId === ID && i.revision === 2), JSON.stringify(after.included));

console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
