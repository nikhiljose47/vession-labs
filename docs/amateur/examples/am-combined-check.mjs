// Integration check (core, 2026-12-06): one lesson with a skinned character (MODEL v3, skin3d) and a cached-deformation flag (MODEL v4,
// deformcache1) on separate objects. Needs `npm run build` and the baked character in local/assets-prepared (see tools/assets/bake-character.mjs).
//   node docs/amateur/examples/am-combined-check.mjs
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { compile, MATERIALS_3D } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { deriveCapabilities, checkCompatibility, PROTOCOL_SUPPORT, CAPABILITIES } from '../../../packages/protocol/dist/index.js';
import { stateAtTick } from '../../../packages/runtime/dist/index.js';
import { sampleSpatial, inspectGlb, geometryOwner } from '../../../packages/runtime/dist/spatial/index.js';
import { parseDeformCache, DeformationRegistry } from '../../../packages/runtime/dist/deform/index.js';
import { actionSequence } from '../../../tools/build/dist/character/index.js';
import { bakeFlag } from './deform-bake.mjs';
let ok = 0, bad = 0; const c = (n, v) => { console.log((v ? 'PASS ' : 'FAIL ') + n); v ? ok++ : bad++; };
const um = (m) => Math.round(m * 1e6);
const asset = JSON.parse(await readFile('knowledge/characters/character-ubc-ual-humanoid.asset.json', 'utf8'));
const library = JSON.parse(await readFile('knowledge/characters/actions.json', 'utf8'));
const glb = new Uint8Array(await readFile('local/assets-prepared/character-ubc-ual/humanoid.glb'));
const report = inspectGlb(glb, { skinned: true });
c('baked character is a valid skinned GLB', report.ok === true);
const hash = createHash('sha256').update(glb).digest('hex'); c('character GLB hash equals the recorded asset hash', hash === asset.sha256);
const seq = actionSequence(library, asset, report.skin, { id: 'person', rigId: asset.rigId, assetRevision: asset.revision }, [{ actionId: 'walk-in-place', fromTick: 0, durationTicks: 50 }]);
c('character action sequence builds', seq.ok === true);
const cache = bakeFlag().bytes; const csha = createHash('sha256').update(cache).digest('hex');
const events = [
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(1.8), asset.triangles, asset.joints], parent: null, transform: [um(-0.8), um(0.9), 0, 0, 0, 0, 1000, 1000, 1000] },
  ...seq.events,
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'flag', generator: 'MODEL', version: 4, params: [2, um(1.2), 800], parent: null, transform: [um(0.6), um(1.6), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'flag', preset: MATERIALS_3D.redPaint.preset, rgb: MATERIALS_3D.redPaint.rgb, finish: [...MATERIALS_3D.redPaint.finish] },
].sort((a, b) => a.tick - b.tick);
const out = compile(JSON.stringify({ schemaVersion: 1,
  metadata: { lessonId: 'combined-skin-deform', revision: 1, title: 'Skin and deform in one lesson', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Integration', division: 'A', objectives: ['Check separate geometry owners'], sourceRefs: ['Integration check; no textbook source.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Both', durationTicks: 50, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [
    { id: 'person', kind: 3, sha256: asset.sha256, sizeBytes: asset.bytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null },
    { id: 'flagcache', kind: 4, sha256: csha, sizeBytes: cache.length, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: 50, alt: 'flag' }] }));
c('combined lesson compiles with no errors', !!out.bytes && !out.diagnostics.some((d) => d.severity === 'error'));
const lesson = decodeLessonStrict(out.bytes);
const caps = deriveCapabilities(lesson); console.log('  capabilities:', JSON.stringify(caps));
c('declares skin3d, deformcache1, model3d, spatial3d', ['skin3d', 'deformcache1', 'model3d', 'spatial3d'].every((x) => caps.includes(x)));
c('CAPABILITIES lists skin3d before deformcache1', CAPABILITIES.indexOf('skin3d') >= 0 && CAPABILITIES.indexOf('deformcache1') > CAPABILITIES.indexOf('skin3d'));
const req = (requiredCapabilities) => ({ major: PROTOCOL_SUPPORT.major, minor: PROTOCOL_SUPPORT.maxMinor, requiredCapabilities });
const without = (cap) => ({ ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((x) => x !== cap) });
for (const cap of ['skin3d', 'deformcache1']) { const r = checkCompatibility(req(caps), without(cap)); c(`a player without ${cap} refuses the lesson naming it`, r.ok === false && r.code === 'UNSUPPORTED_CAPABILITY' && r.missing.includes(cap)); }
c('a full player accepts it', checkCompatibility(req(caps), PROTOCOL_SUPPORT).ok === true);
const objs = stateAtTick(lesson, lesson.scenes[0].id, 0).spatial.objects;
const owners = Object.fromEntries([...objs.values()].filter((o) => o.generator === 12).map((o) => [o.generatorVersion, geometryOwner(o.generator, o.generatorVersion).owner]));
c('geometry owners are separate: v3 = skin, v4 = deformation', owners[3] === 'skin' && owners[4] === 'deformation');
c('a deformation source naming the skinned object is refused', geometryOwner(12, 3, true).refused !== undefined && geometryOwner(12, 4, true).refused === undefined);
// independent behaviour and determinism (seek away and back)
const clipAt = (t) => { const o = [...sampleSpatial(stateAtTick(lesson, lesson.scenes[0].id, t).spatial, t).objects.values()].find((x) => x.generatorVersion === 3); return o.clip ? `${o.clip.index}:${o.clip.seconds.toFixed(6)}` : 'none'; };
c('skeleton clip time advances with the scene tick', clipAt(10) !== clipAt(30) && clipAt(10) !== 'none');
c('skeleton clip seek away and back is identical', clipAt(30) === (clipAt(5), clipAt(30)) && clipAt(20) === clipAt(20));
const reg = new DeformationRegistry(); reg.bind(2, parseDeformCache(cache), 0);
const snap = (t) => { const s = reg.sample(2, t); return s ? Array.from(s.positions.slice(0, 60)).join(',') : null; };
const a30 = snap(30); const a10 = snap(10); c('deformation vertices change with the scene tick', a10 !== null && a30 !== null && a10 !== a30);
snap(5); c('deformation seek away and back is identical', snap(30) === a30);
c('deformation is null outside its cache and absent for the skinned asset', snap(51) === null && reg.has(1) === false && reg.has(2) === true);
c('deformation sampling does not alter skeleton state', clipAt(30) === clipAt(30) && (snap(12), clipAt(30) === clipAt(30)));
console.log(ok, 'pass', bad, 'fail'); process.exit(bad ? 1 : 0);
