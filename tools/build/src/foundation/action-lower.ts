/** I08 — lower an EXECUTED loose-object plan (carry/place, push, pull) to the canonical schemaVersion 1 source and compile it with the one compiler.
 *  Motion is baked into existing tracks and a skinned CLIP, so playback needs no planner or solver; the action plan is checked by the compile gate and
 *  is not encoded. No new opcode. Development tooling. */
import { createHash } from 'node:crypto';
import { MATERIALS_3D, bakeTracks, compile, lightingPreset } from '@vession/authoring';
import { bakeInteraction } from '@vession/runtime/world';
import { humanoidRig } from '../character/rigs.js';
import { rigToGlb } from '../character/glb.js';
import { BLOCK_SCENE, ROBOT_BASE, WALK_TERRAIN, humanBase, robotBase, robotSpec, type Execution } from './action-exec.js';
import { bakeWalk } from '@vession/runtime/world';
import type { PlanRequest } from './action-planner.js';

export interface LoweredLesson { source: object; bytes: Uint8Array; asset: { sha256: string; bytes: Uint8Array } }
const um = (v: number): number => Math.round(v * 1e6), um3 = (v: readonly number[]): number[] => v.map(um);

export async function lowerManipulation(run: Execution, req: PlanRequest, o: { lessonId: string; title: string; captions: readonly string[] }): Promise<LoweredLesson> {
  if (!run.ok || !(run.walk || (run.carry && run.interaction))) throw new Error('only a successfully executed walk, carry, push or pull plan can be lowered');
  const END = run.endTick, B = BLOCK_SCENE, robot = run.actorKind === 'robot', spec = robot ? robotSpec() : humanoidRig({ id: 'human' }), { rig, base } = robot ? robotBase() : humanBase();
  const clip = run.walk ? bakeWalk(rig, run.walk) : bakeInteraction(rig, run.interaction as NonNullable<Execution['interaction']>, base, { fromTick: 0, toTick: END, step: 1 });
  const glb = await rigToGlb(spec, { clip, clipName: run.walk ? 'walk' : (run.interaction?.id ?? 'move') });
  const sha256 = createHash('sha256').update(glb.bytes).digest('hex');
  const size = glb.box.max.map((v, i) => v - (glb.box.min[i] as number)), centre = glb.box.min.map((v, i) => (v + (glb.box.max[i] as number)) / 2);
  // playback drops a model's root translation (ADR 0081): body travel and the robot's standing place go into the object itself
  const place = centre.map((v, i) => v + (robot ? (ROBOT_BASE[i] as number) : 0));
  const frames = run.walk
    ? (clip.root as number[][]).slice(0, END).map((r) => ({ person: { px: (place[0] as number) + (r[0] as number), py: (place[1] as number) + (r[1] as number), pz: (place[2] as number) + (r[2] as number), qx: 0, qy: 0, qz: 0, qw: 1 } }))
    : (run.carry as NonNullable<Execution['carry']>).frames.slice(0, END);
  const moving = run.walk ? 'person' : 'block';
  const baked = bakeTracks({ frames: frames as Parameters<typeof bakeTracks>[0]['frames'], objects: { [moving]: moving }, positionTolerance: 0.001 });
  const first = (frames[0] as Record<string, { px: number; py: number; pz: number }>)[moving] as { px: number; py: number; pz: number };
  const solid = (id: string, dims: number[], at: number[], m: (typeof MATERIALS_3D)[keyof typeof MATERIALS_3D]): object[] => [
    { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um3(dims), parent: null, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] },
  ];
  // one caption per planned action, over that action's executed window
  const captions = run.actions.flatMap((a, i) => (o.captions[i] ? [{ tick: a.window[0], op: 'SPATIAL_LABEL', id: 'person', text: o.captions[i], duration: a.window[1] - a.window[0] }] : []));
  const events = ([
    { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(run.walk ? [3.4, 1.6, 0.9] : [-0.5, 1.55, 1.8]), lookAt: um3(run.walk ? [0, 0.8, 0.8] : [-0.2, 1.2, 0.35]), lens: run.walk ? 400 : 450 },
    ...lightingPreset('whiteStudio').events,
    ...solid('floor', [3, 0.02, 5], [0, -0.01, 0.8], MATERIALS_3D.steel),
    // the ramp is drawn as narrow slabs following the same height profile the feet were planted on
    ...(run.walk ? Array.from({ length: 16 }, (_, i) => { const z = 0.4 + 0.1 * i, [a, b] = WALK_TERRAIN as [[number, number], [number, number]]; const h = Math.min(b[1], b[1] * (z + 0.05 - a[0]) / (b[0] - a[0])); return solid(`ramp${i}`, [0.8, h, 0.1], [0, h / 2, z + 0.05], MATERIALS_3D.rubber); }).flat() : [
    ...(robot ? solid('pedestal', [0.16, B.tableTop, 0.16], [ROBOT_BASE[0], B.tableTop / 2, ROBOT_BASE[2]], MATERIALS_3D.rubber) : []),
    ...solid('table', [0.6, 0.04, 0.3], [-0.15, B.tableTop - 0.02, 0.42], MATERIALS_3D.rubber),
    ...solid('leg', [0.05, B.tableTop - 0.04, 0.05], [-0.15, (B.tableTop - 0.04) / 2, 0.52], MATERIALS_3D.rubber),
    ...solid('block', [2 * B.half, 2 * B.half, 2 * B.half], [first.px, first.py, first.pz], MATERIALS_3D.redPaint),
    ]),
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(Math.max(...size)), glb.triangles, glb.joints], parent: null, transform: [...um3(run.walk ? [first.px, first.py, first.pz] : place), 0, 0, 0, 1000, 1000, 1000] },
    ...baked.events,
    { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, 1000, 0, 0] },
    ...captions,
  ] as { tick: number }[]).map((e, i) => [e, i] as const).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
  const used = new Set(run.actions.flatMap((a) => a.participants.map((p) => p.ref.entityId)));
  const source = {
    schemaVersion: 1, metadata: { lessonId: o.lessonId, revision: 1, title: o.title, locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Semantic actions', division: 'A',
      objectives: [o.title], sourceRefs: ['Original schematic figure; recorded from local solvers; a visual approximation.'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: o.title.slice(0, 60), durationTicks: END, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
    assets: [{ id: 'person', kind: 3, sha256, sizeBytes: glb.bytes.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }],
    actionPlan: { contract: 1, maxTick: END, entities: req.scene.entities.filter((e) => used.has(e.id)).map((e) => ({ id: e.id, parts: e.anchors, owners: e.owners })), actions: run.actions },
  };
  const out = compile(JSON.stringify(source));
  if (!out.bytes) throw new Error(`${o.lessonId}: ${out.diagnostics.filter((d) => d.severity === 'error').slice(0, 3).map((d) => d.message).join('; ')}`);
  return { source, bytes: out.bytes, asset: { sha256, bytes: glb.bytes } };
}
