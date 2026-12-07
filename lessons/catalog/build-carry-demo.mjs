// Carry and release (ADR 0101, experimental): the rigid solver holds a block on an authored path while a person's hand follows it, then lets it go and
// the block drops onto the table. Both are recorded into constructs a .ves already has (MOVE/ROTATE tracks and a skinned CLIP): no solver at playback.
//   npm run build && node lessons/catalog/build-carry-demo.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=carry
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, bakeTracks, compile, lightingPreset } from '../../packages/authoring/dist/index.js';
import { Rig, retarget, sampleClip, bakeInteraction, carryObject, qaxisAngle } from '../../packages/runtime/dist/world/index.js';
import { humanoidRig, idleClip } from '../../tools/build/dist/character/rigs.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';

const OUT = 'local/audio/export/carry';
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const H = 0.04, TOP = 1.08, END = 100;
const FROM = [-0.26, TOP + H, 0.4], TO = [-0.05, TOP + H, 0.42];

export const SPEC = {
  body: 'block', endTick: END, gripOffset: [-(H + 0.012), 0, 0], gripRot: qaxisAngle([0, 1, 0], Math.PI / 2),
  world: { bodies: [
    { id: 'table', mode: 'static', shape: { kind: 'box', half: [0.3, 0.02, 0.15] }, position: [-0.15, TOP - 0.02, 0.42] },
    { id: 'block', mode: 'dynamic', mass: 0.3, shape: { kind: 'box', half: [H, H, H] }, position: FROM },
  ] },
  task: { id: 'carry', effector: 'gripR', arm: { upper: 'upperArmR', lower: 'forearmR', hand: 'handR' }, object: 'block', part: 'grip', role: 'primary',
    times: { start: 0, align: 12, contact: 18, attach: 26, release: 70, end: 85 }, standoff: [0, 0.05, -0.1], tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.5], pole: [0, -1, -0.3], grip: 1 },
  role: { role: 'custom', finger: 'rim', bones: { fingers: 'fingersR', thumb: 'thumbR' } },
  // up, across, and let go 3 cm above the table so the release is visible as a drop
  path: [[26, FROM], [40, [FROM[0], FROM[1] + 0.1, FROM[2]]], [58, [TO[0], TO[1] + 0.1, TO[2]]], [70, [TO[0], TO[1] + 0.03, TO[2]]]],
};

const spec = humanoidRig({ id: 'human' }); const rig = Rig.from(spec);
const base = () => retarget(rig, rig, sampleClip(idleClip('human'), 0), 'in-place').pose;
const run = carryObject(rig, base, SPEC);
const rest = run.frames[END].block;
if (Math.hypot(rest.px - TO[0], rest.py - TO[1], rest.pz - TO[2]) > 0.002) throw new Error(`the released block did not come to rest on the table: ${rest.px},${rest.py},${rest.pz}`);

const baked = bakeTracks({ frames: run.frames.slice(0, END), objects: { block: 'block' }, positionTolerance: 0.001 });
const clip = bakeInteraction(rig, run.interaction, base, { fromTick: 0, toTick: END, step: 1 });
const glb = await rigToGlb(spec, { clip, clipName: run.interaction.id });
const [mn, mx] = [glb.box.min, glb.box.max]; const fit = Math.max(...mx.map((v, i) => v - mn[i])); const centre = mn.map((v, i) => (v + mx[i]) / 2);
const solid = (id, params, at, material) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um3(params), parent: null, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: material.preset, rgb: material.rgb, finish: [...material.finish] },
];
const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([-0.7, 1.55, 1.5]), lookAt: um3([-0.15, 1.15, 0.3]), lens: 450 },
  ...lightingPreset('whiteStudio').events,
  ...solid('floor', [3, 0.02, 3], [0, -0.01, 0.3], MATERIALS_3D.steel),
  ...solid('table', [0.6, 0.04, 0.3], [-0.15, TOP - 0.02, 0.42], MATERIALS_3D.rubber),
  ...solid('leg', [0.05, TOP - 0.04, 0.05], [-0.15, (TOP - 0.04) / 2, 0.52], MATERIALS_3D.rubber),
  ...solid('block', [2 * H, 2 * H, 2 * H], FROM, MATERIALS_3D.redPaint),
  ...baked.events,
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(fit), glb.triangles, glb.joints], parent: null, transform: [...um3(centre), 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, 1000, 0, 0] },
  ...[[0, 26, 'Reach for the block'], [26, 44, 'Lift and carry it'], [70, 30, 'Let go: it drops to the table']].map(([tick, duration, text]) => ({ tick, op: 'SPATIAL_LABEL', id: 'person', text, duration })),
].map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);

const source = { schemaVersion: 1, metadata: { lessonId: 'carry', revision: 1, title: 'A person carries a block and lets it go', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Coupling', division: 'A',
  objectives: ['See that the block moves with the hand while held and falls when released'], sourceRefs: ['Original schematic figure; recorded from local solvers; a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Pick up, carry, release', durationTicks: END, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [{ id: 'person', kind: 3, sha256: sha(glb.bytes), sizeBytes: glb.bytes.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }] };
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
await mkdir('local/lessons', { recursive: true }); await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
await writeFile(`${OUT}/assets/${sha(glb.bytes)}`, glb.bytes);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: [{ id: 1, sha256: sha(glb.bytes), sizeBytes: glb.bytes.length }] }));
console.log(JSON.stringify({ lessonBytes: out.bytes.length, glbBytes: glb.bytes.length, tracks: baked.tracks, worstGripErrorM: run.worstGripError, events: run.events.map((e) => `${e.type}@step ${e.step}`) }));
