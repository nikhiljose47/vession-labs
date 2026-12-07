// Builds the I06/I07 human-interaction demos into local/human-ops (git-ignored): two lessons per task, one skinned humanoid GLB with a baked clip.
//   npm run build && node lessons/catalog/build-human-ops-demo.mjs        then:  npm run demo  ->  http://127.0.0.1:4173/human.html?lesson=human-cube
//   human-cube / human-valve           LIVE: the runtime solves the pose every tick (host onWorld -> player.setBonePose -> gpu3d); the lesson itself has no clip
//   human-cube-baked / human-valve-baked   PORTABLE (I15): the solved pose is baked into the GLB clip and played by the existing CLIP track; no solver at playback
// The human is an original schematic skinned figure (box limbs); no licensed model or motion. The cube is the existing cubeRecipe mechanism (SPIN of the top layer).
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { compile, cubeRecipe, cubeTurnSchedule, applyMoves, solvedCube, isSolved } from '../../packages/authoring/dist/index.js';
import { Rig, retarget, sampleClip, cubeTurnInteraction, valveTurnInteraction, bakeInteraction } from '../../packages/runtime/dist/world/index.js';
import { humanoidRig, idleClip } from '../../tools/build/dist/character/rigs.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';

const OUT = 'local/human-ops'; await mkdir(`${OUT}/assets`, { recursive: true });
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um);
const spec = humanoidRig({ id: 'human' }); const rig = Rig.from(spec);
const base = () => retarget(rig, rig, sampleClip(idleClip('human'), 0), 'in-place').pose;
const TURNS = [{ tick: 40, duration: 20, deg: -90 }, { tick: 120, duration: 20, deg: -90 }];
const WTURNS = [{ tick: 40, duration: 20, deg: -60 }, { tick: 120, duration: 20, deg: -60 }];
const CUBE_AT = [0, 1.2, 0.42], CUBE = 0.18, WHEEL_AT = [0, 1.25, 0.42], R = 0.13, END = 165;

// the cube starts two quarter turns from solved (U U); the person's two turns of the same layer solve it. A short prepared scramble, not a solver.
const SCRAMBLED = applyMoves(solvedCube(), ['U', 'U']);
const s0 = cubeRecipe({ id: 'cube', size: CUBE, at: CUBE_AT, variant: 'schematic', state: SCRAMBLED, turn: { move: 'U', tick: TURNS[0].tick, duration: TURNS[0].duration } });
const sched = cubeTurnSchedule(['U', 'U'], SCRAMBLED, 20, 40);
if (!sched.every((t, i) => t.tick === 40 + 20 * i) || isSolved(SCRAMBLED) || !isSolved(sched[1].after)) throw new Error('turn schedule is not what the interaction assumes');

const scenarios = {
  cube: { interaction: cubeTurnInteraction({ rig: 'human', centre: CUBE_AT, size: CUBE, turns: TURNS }), title: 'A person holds a cube and turns its top layer twice',
    objects: () => { // one SPIN per object: the second quarter turn is a second group wrapped around the turning layer (same axis, so the angles add)
      const spin = s0.events.find((e) => e.op === 'SPATIAL_TRACK' && e.track === 'SPIN'); const turn = s0.events.find((e) => e.op === 'SPATIAL_OBJECT' && e.id === s0.turned.group);
      const outer = { ...turn, id: 'cube_turn2', parent: turn.parent }; const ev = s0.events.flatMap((e) => (e === turn ? [outer, { ...turn, parent: 'cube_turn2' }] : [e]));
      return [...ev, { ...spin, id: 'cube_turn2', tick: TURNS[1].tick }]; } },
  valve: { interaction: valveTurnInteraction({ rig: 'human', centre: WHEEL_AT, radius: R, turns: WTURNS }), title: 'A person turns a hand wheel, regrips, and turns it again',
    objects: () => {
      const ev = [{ tick: 0, op: 'SPATIAL_OBJECT', id: 'wheel2', generator: 'GROUP', version: 1, params: [], parent: null, transform: [...um3(WHEEL_AT), 0, 0, 0, 1000, 1000, 1000] }, // one SPIN per object: the second turn is an outer group (same axis)
        { tick: 0, op: 'SPATIAL_OBJECT', id: 'wheel', generator: 'GROUP', version: 1, params: [], parent: 'wheel2', transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] }];
      const bead = (id, x, y, s) => ev.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um3(s), parent: 'wheel', transform: [um(x), um(y), 0, 0, 0, 0, 1000, 1000, 1000] }, { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'METAL', rgb: 0xb8c0cc, finish: [350, 900, 1000] });
      for (let k = 0; k < 12; k++) bead(`bead${k}`, R * Math.cos(k * Math.PI / 6), R * Math.sin(k * Math.PI / 6), [0.03, 0.03, 0.03]);
      bead('spokeX', 0, 0, [2 * R, 0.014, 0.014]); bead('spokeY', 0, 0, [0.014, 2 * R, 0.014]); bead('hub', 0, 0, [0.05, 0.05, 0.05]);
      ev.push({ tick: WTURNS[0].tick, op: 'SPATIAL_TRACK', id: 'wheel', track: 'SPIN', duration: 20, params: [0, 0, 1000, -5000] }, { tick: WTURNS[1].tick, op: 'SPATIAL_TRACK', id: 'wheel2', track: 'SPIN', duration: 20, params: [0, 0, 1000, -5000] });
      return ev; } },
};

const report = {};
for (const [name, sc] of Object.entries(scenarios)) {
  const clip = bakeInteraction(rig, sc.interaction, base, { fromTick: 0, toTick: END, step: 1 });
  const glb = await rigToGlb(spec, { clip, clipName: sc.interaction.id });
  const sha = createHash('sha256').update(glb.bytes).digest('hex'); await writeFile(`${OUT}/assets/${sha}`, glb.bytes);
  const [mn, mx] = [glb.box.min, glb.box.max]; const dims = mx.map((v, i) => v - mn[i]); const centre = mn.map((v, i) => (v + mx[i]) / 2); const fit = Math.max(...dims);
  for (const baked of [false, true]) {
    const events = [
      { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([1.3, 1.5, 2.3]), lookAt: um3([0, 1.1, 0.25]), lens: 400 },
      { tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'STUDIO', sky: null, settings: [850, 0] },
      { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: um3([4, 0.02, 4]), parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
      { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xcfd6df, finish: [0, 800, 1000] },
      ...sc.objects(),
      { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(fit), glb.triangles, glb.joints], parent: null, transform: [...um3(centre), 0, 0, 0, 1000, 1000, 1000] },
      ...(baked ? [{ tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, 1000, 0, 0] }] : []),
      { tick: 0, op: 'SPATIAL_LABEL', id: 'person', text: 'Approach and take hold', duration: 40 },
      { tick: 40, op: 'SPATIAL_LABEL', id: 'person', text: 'First turn', duration: 40 },
      { tick: 80, op: 'SPATIAL_LABEL', id: 'person', text: 'Release and regrip', duration: 40 },
      { tick: 120, op: 'SPATIAL_LABEL', id: 'person', text: 'Second turn, then release', duration: 45 },
    ];
    const lessonId = `human-${name}${baked ? '-baked' : ''}`;
    const src = { schemaVersion: 1, metadata: { lessonId, revision: 1, title: sc.title, locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A',
      objectives: [baked ? 'Play a pose baked from the runtime solver through the ordinary clip track' : 'See the runtime solve reach, grip and turn every tick'], sourceRefs: ['Original schematic figure and motion; technical demonstration (I06/I07); no textbook source.'], layout: 0 },
      main: ['stage'], scenes: [{ id: 'stage', title: 'Interaction', durationTicks: END + 5, view: [1280, 720], events: events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]) }],
      questions: [], simulations: [], narration: [], assets: [{ id: 'person', kind: 3, sha256: sha, sizeBytes: glb.bytes.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }] };
    const out = compile(JSON.stringify(src)); const errs = out.diagnostics.filter((d) => d.severity === 'error');
    if (!out.bytes) throw new Error(`${lessonId}: ${errs.slice(0, 3).map((d) => d.message).join('; ')}`);
    await writeFile(`${OUT}/${lessonId}.json`, JSON.stringify(src) + '\n'); await writeFile(`${OUT}/${lessonId}.ves`, out.bytes);
    report[lessonId] = { bytes: out.bytes.length, glbBytes: glb.bytes.length, triangles: glb.triangles, joints: glb.joints, keys: clip.ticks.length };
  }
}
console.log(JSON.stringify(report, null, 1));
