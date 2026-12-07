// I11 coupled demo lesson (ADR 0091, experimental).  npm run build && node docs/amateur/examples/build-i11-lesson.mjs && npm run demo -> http://127.0.0.1:4173/?lesson=coupled
// The visible hands, elbows and ball are NOT authored: they are sampled from the same coupled world the browser runs (apps/demo/i11-scene.mjs).
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera, sampledTrack } from '../../../packages/authoring/dist/index.js';
import * as W from '../../../packages/runtime/dist/world/index.js';
import * as C from '../../../packages/runtime/dist/cloth/index.js';
import * as rigs from '../../../tools/build/dist/character/rigs.js';
import { I11_TICKS, i11World } from '../../../apps/demo/i11-scene.mjs';
const um = (m) => Math.round(m * 1e6); const D = I11_TICKS;
const spec = {
  format: 'vession.cloth1', version: 1, meshId: 'cloth.towel', width: 0.7, depth: 0.7, origin: [-0.35, 1.3, 0.35], material: 'cotton', thickness: 0.01, coupling: 'world',
  pins: [{ id: 'r', u: 0, v: 0, follow: 'h.gripR' }, { id: 'l', u: 1, v: 0, follow: 'h.gripL' }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'ball', kind: 'sphere', center: [0, 0.7, 1.2], radius: 0.15, follow: 'ball' }],
  durationTicks: D, tracks: [], interactive: [{ key: 'pin.l.on', min: 0, max: 1 }, { key: 'pin.r.on', min: 0, max: 1 }],
};
const bytes = Buffer.from(JSON.stringify(spec)); const sha256 = createHash('sha256').update(bytes).digest('hex');
const parsed = C.parseClothSpec(new Uint8Array(bytes));
const { driver } = i11World(W, C, rigs, parsed, 'desktop', 1);
const states = []; for (let t = 0; t <= D; t++) states.push(driver.sync(t));
const SHOWN = { ball: 'ball', elbowL: 'h.forearmL', elbowR: 'h.forearmR', handL: 'h.gripL', handR: 'h.gripR', shoulderL: 'h.upperArmL', shoulderR: 'h.upperArmR', head: 'h.head' };
const at = (id, t) => [states[t][id].px, states[t][id].py, states[t][id].pz];
const objects = []; const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const add = (id, generator, params, pos, m) => objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [...pos.map(um), 0, 0, 0, 1000, 1000, 1000] }, mat(id, m));
add('floor', 'BOX', [um(2.4), um(0.02), um(3)], [0, -0.01, 0.5], MATERIALS_3D.steel);
add('shelf', 'BOX', [um(1), um(0.1), um(1.8)], [0, 0.5, 0.7], MATERIALS_3D.steel);
add('torso', 'BOX', [um(0.34), um(0.55), um(0.18)], [0, 1.22, -0.04], MATERIALS_3D.steel);
for (const [name, id] of Object.entries(SHOWN)) add(name, 'SPHERE', [um(name === 'ball' ? 0.15 : name === 'head' ? 0.11 : 0.04), 24], at(id, 0), MATERIALS_3D.steel);
objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id: 'towel', generator: 'MODEL', version: 4, params: [1, um(0.7), 450], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] }, mat('towel', MATERIALS_3D.redPaint));
const moves = ['ball', 'elbowL', 'elbowR', 'handL', 'handR'].flatMap((name) => sampledTrack({ id: name, track: 'MOVE', fromTick: 0, toTick: D, step: 1, sample: (s) => at(SHOWN[name], Math.round(s * 10)) }));
const events = [viewCamera('CLOSE_UP', [0, 0.95, 0.5], 1.4), ...lightingPreset('whiteStudio').events, ...objects, ...moves].sort((x, y) => x.tick - y.tick);
const lesson = { schemaVersion: 1, metadata: { lessonId: 'cloth-coupled-demo', revision: 1, title: 'Coupled cloth: hands and ball (I11 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Coupling', division: 'A', objectives: ['Watch a towel follow two hands and drape over a sliding ball'], sourceRefs: ['Original generated rig, rigid and cloth solvers, a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Hands, towel and ball', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [{ id: 'towelspec', kind: 5, sha256, sizeBytes: bytes.length, mime: 'application/vnd.vession.cloth1+json', width: 0, height: 0, durationTicks: D, alt: 'cloth.towel' }] };
const out = compile(JSON.stringify(lesson)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir(new URL('../../../local/deform-assets/', import.meta.url), { recursive: true });
await writeFile(new URL('../../../local/cloth-coupled-demo.ves', import.meta.url), out.bytes);
await writeFile(new URL('../../../local/cloth-coupled-demo.spec.json', import.meta.url), bytes);
await writeFile(new URL(`../../../local/deform-assets/${sha256}`, import.meta.url), bytes);
await writeFile(new URL('../../../local/cloth-coupled-demo.states.json', import.meta.url), JSON.stringify(states.map((s) => Object.fromEntries(Object.values(SHOWN).map((id) => [id, [s[id].px, s[id].py, s[id].pz]])))));
driver.dispose();
console.log('wrote local/cloth-coupled-demo.ves', out.bytes.length, 'B; spec', bytes.length, 'B');
