// I11 native coupling (ADR 0104, experimental). Three real .ves lessons whose coupled world is declared by the lesson itself (asset kind 8): no demo script.
//   A+B   a carried block (rigid) and the hand that follows it
//   A+C   a ball (rigid) rolling into a cloth hung from two rigid posts
//   A+B+C two moving handles (rigid), arms that follow them, a towel pinned to the hands and pushed by a rolling ball
//   valve  a turned handle (hinge), the hand that lets go of it, and live particles reading both (ADR 0104 amendment)
// The MOVE tracks are the recorded alternative, sampled from the same world: a host without `loadCoupling` plays them (the cloth is then not shown).
//   npm run build && node lessons/catalog/build-coupled-world-demo.mjs   then: npm run demo -> ?bundle=coupled-ab | coupled-ac | coupled-abc
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, sampledTrack, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { createCouplingWorld } from '../../packages/runtime/dist/world/index.js';
import { parseParticlesSpec } from '../../packages/runtime/dist/particles/index.js';
import { parseCouplingAsset } from '../../packages/runtime/dist/coupling/index.js';
import * as C from '../../packages/runtime/dist/cloth/index.js';
import { humanoidRig } from '../../tools/build/dist/character/rigs.js';

const D = 60;
const um = (v) => Math.round(v * 1e6);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const encode = (v) => new TextEncoder().encode(JSON.stringify(v));
const lift = (tick) => 0.18 * Math.sin(Math.min(1, Math.max(0, (tick - 15) / 30)) * Math.PI);
const keysFor = (bodies) => Array.from({ length: D }, (_, i) => ({ tick: i + 1, values: Object.fromEntries(bodies.flatMap(([id, at]) => at(i + 1).map((v, k) => [`${id}.${['px', 'py', 'pz'][k]}`, v]))) }));
const arm = (s, sx, follow, offset) => ({ upper: `upperArm${s}`, lower: `forearm${s}`, effector: `grip${s}`, pole: [sx * 0.4, -1, -0.2], flex: [0, 2.5], follow, ...(offset ? { offset } : {}) });
const box = (id, mode, position, half, extra = {}) => ({ id, mode, shape: { kind: 'box', half }, position, ...extra });
const ball = { id: 'ball', mode: 'dynamic', shape: { kind: 'sphere', radius: 0.15 }, mass: 1, position: [0, 0.7, 1.2], velocity: [0, 0, -0.6], friction: 0.02 };
const shelf = box('shelf', 'static', [0, 0.5, 0.7], [0.5, 0.05, 0.9], { friction: 0.02 });
const towel = (follows) => ({
  format: 'vession.cloth1', version: 1, meshId: 'cloth.towel', width: 0.7, depth: 0.7, origin: [-0.35, 1.3, 0.35], material: 'cotton', thickness: 0.01, coupling: 'world',
  pins: [{ id: 'r', u: 0, v: 0, follow: follows[0] }, { id: 'l', u: 1, v: 0, follow: follows[1] }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'ball', kind: 'sphere', center: [0, 0.7, 1.2], radius: 0.15, follow: 'ball' }],
  durationTicks: D, tracks: [], interactive: [{ key: 'pin.l.on', min: 0, max: 1 }, { key: 'pin.r.on', min: 0, max: 1 }],
});
const rig = humanoidRig({ id: 'h' });
const BODY = [['floor', 'BOX', [2.4, 0.02, 3], [0, -0.01, 0.5]]];
const FIGURE = [['torso', 'BOX', [0.34, 0.55, 0.18], [0, 1.22, -0.04]]];
const joint = (name, id, r = 0.04) => [name, 'SPHERE', [r], [0, 1, 0], id];
const JOINTS = [joint('head', 'h.head', 0.11), joint('shoulderL', 'h.upperArmL'), joint('shoulderR', 'h.upperArmR'), joint('elbowL', 'h.forearmL'), joint('elbowR', 'h.forearmR'), joint('handL', 'h.gripL'), joint('handR', 'h.gripR')];

const LESSONS = {
  // live valve: the student (or the authored event) turns the handle; the spray follows it, a wisp rides it, and the hand lets go when out of reach
  'coupled-valve': {
    title: 'A hand turns a valve and lets go', parts: 'A+B',
    spec: {
      rigid: { bodies: [], hinges: [{ id: 'handle', shape: { kind: 'box', half: [0.04, 0.04, 0.04] }, mass: 0.5, pivot: [-0.12, 1.1, 0.62], axis: [0, 1, 0], offset: [-0.18, 0, -0.27], limits: [-0.5, 2.6], angle: -0.5 }] },
      articulated: { rig, arms: [{ ...arm('R', -1, 'handle', [0, -0.05, 0]), onUnreachable: 'release', recoverTicks: 8 }] },
      events: [{ tick: 1, values: { 'handle.angle': -0.5 } }, { tick: 20, values: { 'handle.angle': 1.8 } }],
      inputs: [{ key: 'handle.angle', min: -0.5, max: 2.6 }],
    },
    shown: [...BODY, ...FIGURE, ['stem', 'BOX', [0.05, 1.1, 0.05], [-0.12, 0.55, 0.62]], ['pipe', 'BOX', [0.5, 0.05, 0.05], [0.4, 1.0, 0.62]], ['handle', 'BOX', [0.09, 0.09, 0.09], [-0.3, 1.1, 0.35], 'handle'], ...JOINTS],
    rotate: 'handle',
    particles: (handle) => [
      { at: [0.66, 1.0, 0.62], emitters: [{ id: 'jet', effect: 'spray', seed: 7, direction: [0.3, 1, 0], opening: { valve: { objects: [handle], fullAngleDeg: 120 } } }] },
      { at: [0, 0.06, 0], parent: 'handle', emitters: [{ id: 'wisp', effect: 'smoke', seed: 3, rate: 20 }] },
    ],
  },
  'coupled-ab': {
    title: 'A hand follows a carried block', parts: 'A+B',
    spec: {
      rigid: { bodies: [box('block', 'kinematic', [-0.3, 1.1, 0.35], [0.06, 0.06, 0.06])] },
      articulated: { rig, arms: [arm('R', -1, 'block', [0, -0.07, 0])] },
      events: keysFor([['block', (t) => [-0.3 + 0.12 * (lift(t) / 0.18), 1.1 + lift(t), 0.35]]]),
    },
    shown: [...BODY, ...FIGURE, ['block', 'BOX', [0.12, 0.12, 0.12], [-0.3, 1.1, 0.35], 'block'], ...JOINTS],
  },
  'coupled-ac': {
    title: 'A rolling ball pushes a hanging cloth', parts: 'A+C',
    spec: { rigid: { bodies: [shelf, ball, box('postR', 'kinematic', [-0.35, 1.3, 0.35], [0.02, 0.02, 0.02], { mask: 0 }), box('postL', 'kinematic', [0.35, 1.3, 0.35], [0.02, 0.02, 0.02], { mask: 0 })] } },
    cloth: towel(['postR', 'postL']),
    shown: [...BODY, ['shelf', 'BOX', [1, 0.1, 1.8], [0, 0.5, 0.7]], ['ball', 'SPHERE', [0.15], [0, 0.7, 1.2], 'ball'], ['postR', 'SPHERE', [0.03], [-0.35, 1.3, 0.35]], ['postL', 'SPHERE', [0.03], [0.35, 1.3, 0.35]]],
  },
  'coupled-abc': {
    title: 'Handles, hands, towel and ball', parts: 'A+B+C',
    spec: {
      rigid: { bodies: [shelf, ball, box('handleR', 'kinematic', [-0.35, 1.3, 0.35], [0.03, 0.03, 0.03], { mask: 0 }), box('handleL', 'kinematic', [0.35, 1.3, 0.35], [0.03, 0.03, 0.03], { mask: 0 })] },
      articulated: { rig, arms: [arm('L', 1, 'handleL'), arm('R', -1, 'handleR')] },
      events: keysFor([['handleR', (t) => [-0.35, 1.3 - lift(t), 0.35]], ['handleL', (t) => [0.35, 1.3 - lift(t), 0.35]]]),
    },
    cloth: towel(['h.gripR', 'h.gripL']),
    shown: [...BODY, ...FIGURE, ['shelf', 'BOX', [1, 0.1, 1.8], [0, 0.5, 0.7]], ['ball', 'SPHERE', [0.15], [0, 0.7, 1.2], 'ball'], ...JOINTS],
  },
};

for (const [name, L] of Object.entries(LESSONS)) {
  const files = []; const assets = [];
  const asset = (id, kind, bytes, mime, alt, durationTicks = D) => { files.push(bytes); assets.push({ id, kind, sha256: sha(bytes), sizeBytes: bytes.length, mime, width: 0, height: 0, durationTicks, alt }); return files.length; };
  const bind = L.shown.flatMap((s, i) => (s[4] ? [{ object: i, id: s[4], ...(s[4] === L.rotate ? { rotate: true } : {}) }] : []));
  const clouds = (L.particles?.(L.shown.findIndex((s) => s[0] === L.rotate)) ?? []).map(({ at, parent, emitters }, i) => {
    const bytes = encode({ format: 'vession.particles1', emitters }); parseParticlesSpec(bytes);
    return { at, parent, no: asset(`cloud${i}`, 7, bytes, 'application/vnd.vession.particles1+json', null, 0) };
  });
  const declaration = encode({ format: 'vession.coupling1', version: 1, ...L.spec, bind });
  const couplingNo = asset('world', 8, declaration, 'application/vnd.vession.coupling1+json', `${L.parts} coupled world`);
  const clothBytes = L.cloth ? encode(L.cloth) : null;
  const clothNo = clothBytes ? asset('towel', 5, clothBytes, 'application/vnd.vession.cloth1+json', L.cloth.meshId) : 0;

  // the recorded alternative: the same declaration, run here without the cloth (cloth never writes back to A or B)
  const parsed = parseCouplingAsset(declaration);
  const world = createCouplingWorld(parsed.spec);
  const states = []; for (let t = 0; t <= D; t++) states.push(world.sync(t));
  world.dispose();
  if (clothBytes) C.parseClothSpec(clothBytes);
  const pos = (id, t) => [states[t][id].px, states[t][id].py, states[t][id].pz];

  const events = [viewCamera('CLOSE_UP', [0, 0.95, 0.5], 1.4), ...lightingPreset('whiteStudio').events];
  const material = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
  const add = (id, generator, version, params, at, m) => events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent: null, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] }, material(id, m));
  for (const [id, generator, size, at, worldId] of L.shown) {
    add(id, generator, 1, generator === 'BOX' ? size.map(um) : [um(size[0]), 24], worldId ? pos(worldId, 0) : at, worldId === 'ball' || worldId === 'block' ? MATERIALS_3D.redPaint : MATERIALS_3D.steel);
  }
  add('anchor', 'MODEL', 4, [couplingNo, um(0.01), 1], [0, 0, 0], MATERIALS_3D.steel);
  for (const [i, c] of clouds.entries()) events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: `cloud${i}`, generator: 'MODEL', version: 4, params: [c.no, um(0.002), 4], parent: c.parent ?? null, transform: [...c.at.map(um), 0, 0, 0, 1000, 1000, 1000] });
  if (clothNo) add('towel', 'MODEL', 4, [clothNo, um(0.7), 450], [0, 0, 0], MATERIALS_3D.redPaint);
  for (const [id, , , , worldId] of L.shown) if (worldId) events.push(...sampledTrack({ id, track: 'MOVE', fromTick: 0, toTick: D, step: 2, sample: (s) => pos(worldId, Math.round(s * 10)) }));
  events.sort((a, b) => a.tick - b.tick);

  const lesson = {
    schemaVersion: 1,
    metadata: { lessonId: `${name}-demo`, revision: 1, title: L.title, locale: 'en-IN', classLevel: 9, division: 'A', subject: 'Pure 3D lesson', chapter: 'Coupling', objectives: [`Watch a one-way ${L.parts} coupling`], sourceRefs: ['Development demonstration'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: L.title, durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [], assets,
  };
  const out = compile(JSON.stringify(lesson));
  if (!out.bytes) throw new Error(`${name}: ${JSON.stringify(out.diagnostics.slice(0, 3))}`);
  const dir = `local/audio/export/${name}`;
  await mkdir(`${dir}/assets`, { recursive: true });
  await writeFile(`${dir}/lesson.ves`, out.bytes);
  for (const bytes of files) await writeFile(`${dir}/assets/${sha(bytes)}`, bytes);
  await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: files.map((b, i) => ({ id: i + 1, sha256: sha(b), sizeBytes: b.length })) }));
  const plan = planRuntime(await decodeLessonStrict(out.bytes));
  console.log(`${name}: ${out.bytes.length} B lesson, declaration ${declaration.length} B, modules ${plan.modules.join(',')}`);
}
