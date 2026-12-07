// AM07 focused checks. Run after `npm run build` and build-media-lesson.mjs:  node docs/amateur/examples/am07-check.mjs
import { readFileSync } from 'node:fs';
import { mediaEmitter, assertMediaBudget, MEDIA_LIMITS } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { stateAtTick } from '../../../packages/runtime/dist/index.js';
import { spatialParticlesAt } from '../../../packages/runtime/dist/spatial/index.js';
let ok = 0, bad = 0; const c = (n, v) => { console.log((v ? 'PASS ' : 'FAIL ') + n); v ? ok++ : bad++; };
const thr = (f) => { try { f(); return false; } catch { return true; } };
const lesson = decodeLessonStrict(new Uint8Array(readFileSync('local/media-demo.ves')));
const count = (g) => g.reduce((a, x) => a + (x.positions?.length ?? x.count ?? 0) / (x.positions ? 3 : 1), 0);
const peek = (t, o) => { const st = stateAtTick(lesson, lesson.scenes[1].id, Math.floor(t)); return spatialParticlesAt(st.spatial, t, o); };
const sample = peek(40); console.log('  group shape keys:', Object.keys(sample[0] ?? {}).join(','));
const n = (g) => g.reduce((a, x) => a + (x.positions ? x.positions.length / 3 : x.particles ? x.particles.length : 0), 0);
for (const [si, name] of [[0, 'air'], [1, 'water+steam']]) {
  const peakAt = (t) => { const st = stateAtTick(lesson, lesson.scenes[si].id, Math.floor(t)); return n(spatialParticlesAt(st.spatial, t)); };
  const counts = [0, 10, 30, 50, 79].map(peakAt); console.log(`  ${name}: live particles at ticks 0/10/30/50/79 =`, counts.join('/'));
  c(`${name}: bounded (<= ${MEDIA_LIMITS.perScene}) and emitting`, counts.every((x) => x <= MEDIA_LIMITS.perScene) && Math.max(...counts) > 10);
  const stA = stateAtTick(lesson, lesson.scenes[si].id, 33); const j1 = JSON.stringify(spatialParticlesAt(stA.spatial, 33.5));
  spatialParticlesAt(stateAtTick(lesson, lesson.scenes[si].id, 79).spatial, 79); spatialParticlesAt(stateAtTick(lesson, lesson.scenes[si].id, 0).spatial, 0);
  const j2 = JSON.stringify(spatialParticlesAt(stateAtTick(lesson, lesson.scenes[si].id, 33).spatial, 33.5));
  c(`${name}: same tick after seek forward/back/restart is identical`, j1 === j2);
  const st = stateAtTick(lesson, lesson.scenes[si].id, 50); const full = n(spatialParticlesAt(st.spatial, 50)), low = n(spatialParticlesAt(st.spatial, 50, { density: 0.5 }));
  c(`${name}: low-quality tier thins (${full} -> ${low}) without changing the timing`, low < full && low >= Math.floor(full / 2) - 2);
  const reduced = n(spatialParticlesAt(st.spatial, 50, { reducedMotion: true })); c(`${name}: reduced motion draws none`, reduced === 0);
  const t0 = performance.now(); for (let i = 0; i < 300; i++) spatialParticlesAt(st.spatial, 20 + (i % 50) / 2); console.log(`  ${name}: ${((performance.now() - t0) / 300).toFixed(3)} ms per frame sampling (node, this machine; not a device measurement)`);
}
const base = { version: 1, kind: 'water', anchor: null, offset: [0, 1, 0], direction: [0, -1, 0], speed: 1, ratePerSecond: 50, lifetime: 1, tick: 0, duration: 50, seed: 5, emitter: 1 };
c('valid recipe builds with an approximation label', mediaEmitter(base).approximation.includes('approximation') || mediaEmitter(base).approximation.includes('Illustration'));
for (const [name, o] of [['bad version', { version: 2 }], ['unknown kind', { kind: 'lava' }], ['seed out of range', { seed: 5000 }], ['seed fraction', { seed: 1.5 }], ['too many per emitter', { ratePerSecond: 500 }], ['zero direction', { direction: [0, 0, 0] }], ['NaN offset', { offset: [NaN, 0, 0] }], ['bad emitter id', { emitter: 13 }], ['lifetime too long', { lifetime: 11 }], ['zero duration', { duration: 0 }], ['speed too high', { speed: 99 }]]) c(`reject: ${name}`, thr(() => mediaEmitter({ ...base, ...o })));
c('reject: scene over the mobile tier', thr(() => assertMediaBudget([mediaEmitter({ ...base, ratePerSecond: 190, emitter: 1 }), mediaEmitter({ ...base, ratePerSecond: 190, emitter: 2 }), mediaEmitter({ ...base, ratePerSecond: 190, emitter: 3 })], 'mobile')));
c('reject: duplicate emitter ids', thr(() => assertMediaBudget([mediaEmitter(base), mediaEmitter(base)])));
console.log(ok, 'pass', bad, 'fail'); process.exit(bad ? 1 : 0);
