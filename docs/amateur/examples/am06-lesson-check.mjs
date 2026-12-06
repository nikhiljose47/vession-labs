// AM06 canonical-reference checks: compile, encode, decode, capability, and rejection of bad bindings.  node docs/amateur/examples/am06-lesson-check.mjs
import { createHash } from 'node:crypto';
import { compile, MATERIALS_3D } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { bakeFlag } from './deform-bake.mjs';
let ok = 0, bad = 0; const c = (n, v) => { console.log((v ? 'PASS ' : 'FAIL ') + n); v ? ok++ : bad++; };
const cache = bakeFlag().bytes; const sha = createHash('sha256').update(cache).digest('hex'); const um = (m) => Math.round(m * 1e6);
const build = ({ asset = {}, params = [1, um(1.2), 800], version = 4 } = {}) => compile(JSON.stringify({ schemaVersion: 1,
  metadata: { lessonId: 'd', revision: 1, title: 'D', locale: 'en-IN', classLevel: 9, subject: 'T', chapter: 'T', division: 'A', objectives: ['T'], sourceRefs: ['T'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [1280, 720], events: [
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'flag', generator: 'MODEL', version, params, parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id: 'flag', preset: MATERIALS_3D.redPaint.preset, rgb: MATERIALS_3D.redPaint.rgb, finish: [...MATERIALS_3D.redPaint.finish] }] }],
  questions: [], simulations: [], narration: [],
  assets: [{ id: 'c', kind: 4, sha256: sha, sizeBytes: cache.length, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: 50, alt: 'flag', ...asset }] }));
const good = build(); c('compiles with no errors', !!good.bytes && !good.diagnostics.some((d) => d.severity === 'error'));
const lesson = decodeLessonStrict(good.bytes); c('decodes; asset kind 4, digest and size round-trip', lesson.assets[0].kind === 4 && lesson.assets[0].sizeBytes === cache.length && Buffer.from(lesson.assets[0].sha256).toString('hex') === sha);
import { deriveCapabilities } from '../../../packages/protocol/dist/index.js';
const manifestCaps = deriveCapabilities(lesson);
console.log('  capabilities:', JSON.stringify(manifestCaps)); c('declares deformcache1 (and spatial3d)', manifestCaps?.includes('deformcache1') && manifestCaps.includes('spatial3d'));
c('mesh id travels as asset alt', lesson.strings[lesson.assets[0].altStringId] === 'flag');
const rejects = { 'asset of wrong kind (MODEL v4 -> kind 3)': build({ asset: { kind: 3, durationTicks: 0, alt: null } }), 'MODEL v1 pointing at a cache': build({ version: 1 }), 'MODEL v3 (reserved for skinned models) pointing at a cache': build({ version: 3 }), 'missing mesh id': build({ asset: { alt: null } }),
  'cache longer than 10 s': build({ asset: { durationTicks: 101 } }), 'non-zero width': build({ asset: { width: 5 } }), 'size over 4 MiB': build({ asset: { sizeBytes: 5_000_000 } }), 'triangles over 4000': build({ params: [1, um(1.2), 4001] }), 'asset index out of range': build({ params: [9, um(1.2), 800] }), 'bad digest': build({ asset: { sha256: 'zz' } }) };
for (const [n, r] of Object.entries(rejects)) c(`rejected: ${n}`, !r.bytes || r.diagnostics.some((d) => d.severity === 'error'));
console.log(ok, 'pass', bad, 'fail'); process.exit(bad ? 1 : 0);
