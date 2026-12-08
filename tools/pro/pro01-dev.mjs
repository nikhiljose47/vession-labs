// Pro 0.1-dev thin slice (PA01/PA05, experimental): owner contribution -> correction -> review -> approved revision -> retrieval -> changed lesson
// -> native playback. Runs in its OWN store, local/pro01-dev/intelligence, never in the owner's local/intelligence.
//
// Labels (owner decision 2026-12-08):
//   - The reviewer and publisher identities are SYNTHETIC (`synthetic-reviewer-1`, `synthetic-publisher-1`), scripted by this file. They prove that the
//     workflow enforces separate roles; they are not an independent human review. Real independent approval is BLOCKED (no second person yet).
//   - No AI provider is called. The "generation" step is the retrieval-grounded builder: the approved record's parameters are projected into a
//     public-safe grounding file that the lesson builder reads. A provider (real or mock) is not needed for this slice.
//   - The valve record is SYNTHETIC teaching data about the workshop prop, not engineering data.
//
//   npm run build && node tools/pro/pro01-dev.mjs <quaternius dir>
//   then: npm run console -> http://127.0.0.1:4175/?bundle=pro01-dev-valve   (and ?bundle=pro01-dev-valve-before)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { IntelService } from '../build/dist/foundation/service.js';
import { RUBRIC } from '../build/dist/foundation/security.js';
import { checkCompiled, routeRequest } from '../build/dist/foundation/route.js';
import { compile } from '../../packages/authoring/dist/index.js';

const src = process.argv[2];
if (!src || src.startsWith('--')) throw new Error('usage: node tools/pro/pro01-dev.mjs <quaternius dir>');
const OUT = 'local/pro01-dev', STORE = `${OUT}/intelligence`;
rmSync(STORE, { recursive: true, force: true }); mkdirSync(STORE, { recursive: true });

const OWNER = 'owner:owner', AUTHOR = 'owner:contributor', REVIEWER = 'synthetic-reviewer-1:reviewer', PUBLISHER = 'synthetic-publisher-1:publisher';
const svc = new IntelService(STORE, { allowSynthetic: true });
const steps = [], failures = [];
const log = (step, detail) => { steps.push({ at: new Date().toISOString(), step, ...detail }); console.log(`- ${step}${detail ? ` ${JSON.stringify(detail)}` : ''}`); };
const check = (name, ok, value) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${value === undefined ? '' : `  ${typeof value === 'string' ? value : JSON.stringify(value)}`}`); if (!ok) failures.push(name); return ok; };
const call = (actor, path, body, query = '') => svc.handle(body === undefined ? 'GET' : 'POST', path, new URLSearchParams(query), body ?? {}, actor);
const must = (actor, path, body, query) => { const r = call(actor, path, body, query); if (r.status !== 200) throw new Error(`${path} ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const detail = (key) => must(OWNER, '/record', undefined, `key=${encodeURIComponent(key)}`);
const move = (actor, key, to, extra = {}) => must(actor, '/transition', { key, to, reason: `pro01-dev: ${to}`, expectedVersion: detail(key).version, ...extra });
const rights = { creator: 'Vession project (owner)', license: 'original', evidence: 'SYNTHETIC teaching record about the workshop valve prop, written for Pro 0.1-dev', permittedUses: ['reference', 'commercial-playback'], providers: [] };
const review = (key, minutes) => {
  must(AUTHOR, '/risk', { key, application: 'teaching-illustration', consequence: 'illustrative-teaching' });
  must(REVIEWER, '/risk', { key, level: 'MEDIUM', note: 'SYNTHETIC reviewer: illustrative workshop prop' });
  move(REVIEWER, key, 'in_review');
  must(REVIEWER, '/review', { key, verdict: 'approve', rubric: Object.fromEntries(RUBRIC.map((k) => [k, true])), evidenceKind: 'illustrative', note: 'SYNTHETIC reviewer (scripted); not an independent human review', minutes });
  move(REVIEWER, key, 'approved'); move(PUBLISHER, key, 'published');
};
const REQUEST = 'operate the workshop handwheel valve so the spray opens';
const retrieve = () => must(AUTHOR, '/retrieve', { text: REQUEST, mode: '3d' });
/** The public-safe projection the builder reads: the record id and revision for the private report, the parameters for the lesson. */
const ground = (key) => { const r = detail(key).record; return { source: key, params: r.params.map(({ name, value, unit }) => ({ name, value, unit })) }; };
const build = (name, grounding) => {
  const file = `${OUT}/${name}.grounding.json`; writeFileSync(file, `${JSON.stringify(grounding, null, 2)}\n`);
  const line = execFileSync(process.execPath, ['lessons/catalog/build-workshop-demo.mjs', src, '--only', 'valve', '--name', name, '--grounding', file], { encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').at(-1);
  return JSON.parse(line);
};
const sha = (b) => createHash('sha256').update(b).digest('hex');

try {
  check('nothing is retrieved before the contribution', retrieve().items.length === 0);

  // 1. the owner's contribution: a draft action record, validated server-side, then submitted
  const record = {
    recordId: 'workshop-handwheel-valve', revision: 1, schemaVersion: 1, kind: 'action', name: 'Operate the workshop handwheel valve', aliases: ['open the workshop valve', 'handwheel valve spray'],
    tags: ['synthetic-demo', 'valve', 'workshop', 'pro01-dev'], domain: 'mechanics', language: 'en', provenanceRefs: ['original-work'], reviewState: 'draft', authorId: 'owner',
    reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'illustrative', capabilities: ['skin3d', 'particles2'], relations: [], parts: [{ partId: 'handwheel', role: 'grip' }, { partId: 'outlet', role: 'emitter' }],
    params: [{ name: 'full-open-angle', value: 120, unit: 'deg' }, { name: 'turn-per-grip', value: 60, unit: 'deg' }],
    action: { actorRole: 'humanoid', targetRole: 'valve', anchorRoles: ['handwheel'], contactRoles: ['gripL', 'gripR'], durationRange: { min: 8, max: 20, unit: 's' } },
    body: { summary: 'Two hands on the rim; turn 60 degrees, regrip, turn again. Spray grows with the wheel angle and is full at the full-open angle.', precondition: 'person at the valve station, both hands free', postcondition: 'valve open; spray flowing' },
  };
  const invalid = must(AUTHOR, '/validate', { record: { ...record, params: [{ name: 'full-open-angle', value: 120, unit: 'degrees' }] } }).errors;
  check('server-side validation rejects a wrong unit with an actionable message', invalid.some((e) => e.includes('invalid unit')), invalid[0]);
  const draft = must(AUTHOR, '/draft', { record, submissionId: 'pro01-dev-valve-1' });
  must(AUTHOR, '/update', { key: draft.key, patch: {}, expectedVersion: draft.version, rights });
  move(AUTHOR, draft.key, 'submitted');
  log('owner submitted a draft', { key: draft.key });
  check('a draft or submitted record is not retrievable', retrieve().items.length === 0);
  check('the author cannot approve their own record', call('owner:reviewer', '/transition', { key: draft.key, to: 'approved', reason: 'self', expectedVersion: detail(draft.key).version }).status !== 200);

  // 2. review by a separate (SYNTHETIC) reviewer, then publication by a separate (SYNTHETIC) publisher
  review(draft.key, 4);
  log('synthetic reviewer approved, synthetic publisher published', { key: draft.key });
  const first = retrieve();
  check('the approved revision is retrieved without a rebuild', first.items[0]?.key === draft.key, first.items.map((i) => i.key));
  const before = build('pro01-dev-valve-before', ground(first.items[0].key));
  log('lesson built from revision 1', { bundle: 'pro01-dev-valve-before', openAngleDeg: before.openAngleDeg, seconds: before.seconds });

  // 3. the owner watches the lesson and records a correction; it is reviewed, then a new immutable revision carries the change
  const corr = must(AUTHOR, '/correction', { targetKey: draft.key, errorClass: 'motion', correctionKind: 'factual', failure: 'After the first 60 degree turn the spray is only at half flow, so the regrip looks like it achieves little.',
    reason: 'This prop is a quarter-turn-style outlet: it should reach full flow at 90 degrees of wheel turn, so the first turn already gives two thirds of the flow.', metric: 'spray opening fraction after the first turn: 0.50 before, 0.67 expected' });
  move(AUTHOR, corr.key, 'submitted'); review(corr.key, 3);
  log('correction submitted and approved', { key: corr.key });
  const next = must(AUTHOR, '/revise', { key: draft.key, reason: 'apply the approved correction', correctionKey: corr.key }).key;
  const d2 = detail(next);
  must(AUTHOR, '/update', { key: next, patch: { params: [{ name: 'full-open-angle', value: 90, unit: 'deg' }, { name: 'turn-per-grip', value: 60, unit: 'deg' }] }, expectedVersion: d2.version, rights });
  move(AUTHOR, next, 'submitted'); review(next, 3);
  log('revision 2 approved and published', { key: next });
  check('revision 1 is kept (superseded) for lessons that pinned it', detail(draft.key).record.reviewState === 'superseded');

  // 4. retrieval moves to the corrected revision; the lesson is rebuilt from it
  const second = retrieve();
  check('retrieval returns the corrected revision and not the old one', second.items[0]?.key === next && !second.items.some((i) => i.key === draft.key), second.items.map((i) => i.key));
  const after = build('pro01-dev-valve', ground(next));
  log('lesson built from revision 2', { bundle: 'pro01-dev-valve', openAngleDeg: after.openAngleDeg, seconds: after.seconds });

  // 5. the change is in the compiled lessons, both lessons are valid, and nothing private reaches the public bundle
  const fullAngle = (bundle) => {
    const lesson = decodeLessonStrict(readFileSync(`local/audio/export/${bundle}/lesson.ves`));
    const angles = lesson.assets.filter((a) => a.kind === 7).map((a) => JSON.parse(readFileSync(`local/audio/export/${bundle}/assets/${Buffer.from(a.sha256).toString('hex')}`, 'utf8')))
      .flatMap((s) => s.emitters).filter((e) => e.opening?.valve).map((e) => e.opening.valve.fullAngleDeg);
    return { angles, seconds: lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10 };
  };
  const a = fullAngle('pro01-dev-valve-before'), b = fullAngle('pro01-dev-valve');
  // the runtime opening is min(1, wheel turn / fullAngleDeg) (packages/runtime/src/particles/registry.ts); the authored wheel turns are 60 and 120 degrees
  const opening = (full) => [60, 120].map((t) => +Math.min(1, t / full).toFixed(3));
  check('the compiled spray follows the approved revision', a.angles[0] === 120 && b.angles[0] === 90, { before: a.angles, after: b.angles });
  check('opening after the first and second turn changes as the correction asked', JSON.stringify(opening(b.angles[0])) === '[0.667,1]', { before: opening(a.angles[0]), after: opening(b.angles[0]) });
  // scoped generation: the request routes to one profile, and the compiler-derived capability closure of the built lesson must fit inside it
  const profile = routeRequest({ text: REQUEST, mode: '3d' });
  const compiled = compile(readFileSync('local/lessons/pro01-dev-valve.json', 'utf8'));
  const route = checkCompiled(compiled.stats.capabilities, profile);
  check('the compiled closure fits the routed profile (no silent escalation)', route.ok, { profile: profile.id, closure: route.closure, outside: route.outsideProfile });
  check('a 2D request for the same text is routed to the 2D profile', routeRequest({ text: REQUEST, mode: '2d' }).id === 'basic2d');
  check('both lessons last 20 to 40 seconds', [a, b].every((x) => x.seconds >= 20 && x.seconds <= 40), [a.seconds, b.seconds]);
  const leaks = ['workshop-handwheel-valve', 'synthetic-reviewer', 'SYNTHETIC teaching record', 'quarter-turn', 'owner:'];
  const publicText = (bundle) => [`local/audio/export/${bundle}/lesson.ves`, `local/audio/export/${bundle}/manifest.json`, ...readdirSync(`local/audio/export/${bundle}/assets`).map((f) => `local/audio/export/${bundle}/assets/${f}`)]
    .map((p) => readFileSync(p).toString('latin1')).join('\n');
  const found = leaks.filter((s) => publicText('pro01-dev-valve').includes(s));
  check('no private record id, reviewer, rights text or correction text in the public bundle', found.length === 0, found);
  check('the grounding projection carries only parameters and the source key', Object.keys(JSON.parse(readFileSync(`${OUT}/pro01-dev-valve.grounding.json`, 'utf8'))).join() === 'source,params');

  // 6. dashboard figures and the blocked real-review leg
  const queue = must(REVIEWER, '/queue'), metrics = must(OWNER, '/metrics'), costs = must(OWNER, '/costs');
  log('dashboard', { reviewQueue: queue.toReview?.length ?? 0, reuse: metrics.reuse?.total ?? null, reviewerMinutes: costs.total?.minutes ?? null });
  const report = {
    labels: { reviewers: 'SYNTHETIC (scripted identities)', provider: 'none called; retrieval-grounded builder', records: 'SYNTHETIC teaching record', realIndependentApproval: 'BLOCKED: no second person has reviewed anything' },
    request: REQUEST, steps, revisions: { before: draft.key, correction: corr.key, after: next },
    lessons: { before: { bundle: 'pro01-dev-valve-before', ...before, sha256: sha(readFileSync('local/audio/export/pro01-dev-valve-before/lesson.ves')) }, after: { bundle: 'pro01-dev-valve', ...after, sha256: sha(readFileSync('local/audio/export/pro01-dev-valve/lesson.ves')) } },
    openingAfterTurns: { degrees: [60, 120], before: opening(a.angles[0]), after: opening(b.angles[0]) },
    playback: { console: 'npm run console', before: 'http://127.0.0.1:4175/?bundle=pro01-dev-valve-before', after: 'http://127.0.0.1:4175/?bundle=pro01-dev-valve' },
    failures,
  };
  writeFileSync(`${OUT}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`written: ${OUT}/report.json`);
} catch (e) {
  check('the slice ran to the end', false, e.message);
}
if (!existsSync(`${OUT}/report.json`)) console.log('no report written');
process.exitCode = failures.length ? 1 : 0;
