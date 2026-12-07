// I15 integrated showcases (experimental, unreviewed). Builds the eight fixtures as ordinary .ves bundles under local/audio/export/i15-*,
// checks the compiled bytes, and writes local/i15/report.json plus the scoped copy-paste prompt. No provider call, no engine change.
//   npm run build && node lessons/catalog/build-i15-showcases.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=i15-4-cube-solve
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto'; import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { compile, cubeRecipe, solvedCube, applyMoves, isSolved, lightingPreset, MATERIALS_3D } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime, stateAtTick } from '../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../packages/runtime/dist/spatial/index.js';
import { Rig, retarget, sampleClip, bakeInteraction, evaluateInteraction, qaxisAngle, INTERACTION_CONTRACT_VERSION } from '../../packages/runtime/dist/world/index.js';
import { humanoidRig, idleClip } from '../../tools/build/dist/character/rigs.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';
import { MockProvider, buildScopedPrompt, runGeneration } from '../../tools/build/dist/foundation/generation.js';
import { profileById, routeRequest } from '../../tools/build/dist/foundation/route.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um);
const run = (file) => execFileSync(process.execPath, [file], { stdio: ['ignore', 'ignore', 'inherit'] });
const byTick = (events) => events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
const solid = (id, generator, params, at, material, parent = null) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params: um3(params), parent, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] },
  ...(material ? [{ tick: 0, op: 'SPATIAL_MATERIAL', id, ...material }] : []),
];
const lessonOf = (lessonId, title, objective, events, ticks, assets = []) => ({
  schemaVersion: 1,
  metadata: { lessonId, revision: 1, title, locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Showcase', division: 'A', objectives: [objective], sourceRefs: ['Original geometry and motion; technical demonstration (I15).'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title, durationTicks: ticks, view: [1280, 720], events: byTick(events) }], questions: [], simulations: [], narration: [], assets,
});
const compiled = (source) => {
  const out = compile(JSON.stringify(source));
  if (!out.bytes) throw new Error(`${source.metadata?.lessonId}: ${JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4))}`);
  mkdirSync('local/lessons', { recursive: true }); writeFileSync(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
  return out.bytes;
};

const report = {};
/** Write one `?bundle=` folder. `assets` are the asset bytes in lesson asset-id order. */
async function bundle(name, bytes, assets, notes) {
  const dir = `local/audio/export/${name}`;
  await rm(dir, { recursive: true, force: true }); await mkdir(`${dir}/assets`, { recursive: true });
  await writeFile(`${dir}/lesson.ves`, bytes);
  for (const a of assets) await writeFile(`${dir}/assets/${sha(a)}`, a);
  await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: assets.map((a, i) => ({ id: i + 1, sha256: sha(a), sizeBytes: a.length })) }));
  // the cloth and deform hosts resolve by hash from local/deform-assets
  await mkdir('local/deform-assets', { recursive: true });
  for (const a of assets) await writeFile(`local/deform-assets/${sha(a)}`, a);
  const lesson = decodeLessonStrict(bytes); const plan = planRuntime(lesson);
  report[name] = { vesBytes: bytes.length, vesGzipBytes: gzipSync(bytes).length, assetBytes: assets.reduce((n, a) => n + a.length, 0), audioBytes: 0,
    scenes: lesson.scenes.length, seconds: lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10, modules: plan.modules, ...notes };
}
const fromExport = async (folder) => {
  const dir = `local/audio/export/${folder}`; const manifest = JSON.parse(await readFile(`${dir}/manifest.json`, 'utf8'));
  return [new Uint8Array(await readFile(`${dir}/lesson.ves`)), await Promise.all([...manifest.assets].sort((a, b) => a.id - b.id).map((a) => readFile(`${dir}/assets/${a.sha256}`)))];
};
await mkdir('local/i15', { recursive: true }); await mkdir('local/lessons', { recursive: true }); await mkdir('local/deform-assets', { recursive: true });

// 1. legacy 2D theorem: the existing reference lesson, unchanged.
await bundle('i15-1-theorem-2d', compiled(JSON.parse(await readFile('lessons/reference/math-circle-chords.json', 'utf8'))), [], { source: 'lessons/reference/math-circle-chords.json' });

// 2. basic 3D rotation: one solid with a marked corner, one SPIN.
const rotation = lessonOf('i15-rotation', 'A cuboid turning about its vertical axis', 'See depth as a solid turns', [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([0.9, 0.7, 1.2]), lookAt: [0, 0, 0], lens: 450 }, ...lightingPreset('whiteStudio').events,
  ...solid('block', 'BOX', [0.5, 0.3, 0.35], [0, 0, 0], MATERIALS_3D.redPaint),
  ...solid('mark', 'BOX', [0.09, 0.09, 0.09], [0.25, 0.15, 0.175], MATERIALS_3D.rubber, 'block'),
  { tick: 0, op: 'SPATIAL_TRACK', id: 'block', track: 'SPIN', duration: 300, params: [0, 1000, 0, 2000] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'block', text: 'Follow the dark corner', duration: 150 },
  { tick: 150, op: 'SPATIAL_LABEL', id: 'block', text: 'It passes behind and returns', duration: 150 },
], 300);
await bundle('i15-2-rotation-3d', compiled(rotation), [], { criticalTicks: [0, 150, 299], postcondition: 'one full turn in 30 s' });

// 3. connected mechanism: existing builder (cube turns and a 15:45 gear pair).
run('lessons/catalog/build-mechanism-playback-demo.mjs');
await bundle('i15-3-mechanism', compiled(JSON.parse(await readFile('local/lessons/mechanism-playback-demo.json', 'utf8'))), [], { postcondition: 'gear ratio 15:45' });

// 4. full-body human solves a prepared two-face scramble: R U, undone by U' R'. Not a solver.
{
  const CUBE = 0.18, AT = [0, 1.2, 0.42], h = CUBE / 2, pitch = CUBE / 3, END = 200;
  const T1 = { tick: 46, duration: 20 }, T2 = { tick: 128, duration: 20 }; // U' then R', both +90 degrees about +y / +x
  const s0 = applyMoves(solvedCube(), 'R U'), s1 = applyMoves(s0, "U'"), s2 = applyMoves(s1, "R'");
  if (isSolved(s0) || isSolved(s1) || !isSolved(s2)) throw new Error('scramble/solution state check failed');

  const ID = [0, 0, 0, 1];
  const task = (id, side, part, role, [start, align, contact, attach, release, end]) => ({
    id, effector: `grip${side}`, arm: { upper: `upperArm${side}`, lower: `forearm${side}`, hand: `hand${side}` }, object: 'cube', part, role,
    times: { start, align, contact, attach, release, end }, standoff: [0, 0.05, -0.1], gripQ: qaxisAngle([0, 1, 0], side === 'L' ? -Math.PI / 2 : Math.PI / 2),
    tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.5], pole: [0, -1, -0.3], grip: 1 });
  const role = (kind, side) => ({ role: kind, finger: kind === 'hold-base' ? 'power' : 'rim', bones: { fingers: `fingers${side}`, thumb: `thumb${side}` } });
  const orbit = (axis, offset, turn) => ({ kind: 'orbit', centre: AT, axis, offset, restRot: ID, keys: [[turn.tick, 0], [turn.tick + turn.duration, 90]], followRot: false });
  // +x (the cube's R face) is on the person's left. The hand-over at tick 98 keeps one hand supporting the cube throughout.
  const interaction = {
    version: INTERACTION_CONTRACT_VERSION, id: 'human-cube-solve', rig: 'human', outcome: "left hand holds while right turns U'; hands swap; right holds while left turns R'",
    objects: { cube: {
      baseL: { kind: 'fixed', pos: [AT[0] + h + 0.015, AT[1] - 0.03, AT[2]], rot: ID },
      topSide: orbit([0, 1, 0], [-(h + 0.015), pitch / 2, 0], T1),
      baseR: { kind: 'fixed', pos: [AT[0] - h - 0.015, AT[1] - 0.03, AT[2]], rot: ID },
      rightLayer: orbit([1, 0, 0], [pitch, 0, -(h + 0.015)], T2),
    } },
    tasks: [
      task('hold1', 'L', 'baseL', 'primary', [0, 10, 18, 26, 98, 105]),
      task('turnU', 'R', 'topSide', 'secondary', [8, 20, 28, 38, 72, 80]),
      task('hold2', 'R', 'baseR', 'primary', [80, 86, 90, 98, 164, 180]),
      task('turnR', 'L', 'rightLayer', 'secondary', [105, 112, 115, 122, 154, 170]),
    ],
    roles: { hold1: role('hold-base', 'L'), turnU: role('turn-face', 'R'), hold2: role('hold-base', 'R'), turnR: role('turn-face', 'L') },
  };
  const spec = humanoidRig({ id: 'human' }); const rig = Rig.from(spec);
  const base = () => retarget(rig, rig, sampleClip(idleClip('human'), 0), 'in-place').pose;

  // Every contact and attached tick must be solved within tolerance; a failure stops the build rather than showing a floating hand.
  let worst = 0, supported = 0;
  for (let t = 0; t <= END; t++) {
    const reports = evaluateInteraction(rig, interaction, base, t).reports;
    for (const r of reports) {
      if (r.phase === 'failed' || r.phase === 'released-unreachable') throw new Error(`tick ${t} ${r.task}: ${r.reason}`);
      if (r.phase === 'attached') { if (!r.withinTolerance) throw new Error(`tick ${t} ${r.task}: ${r.error} m from contact`); worst = Math.max(worst, r.error); }
    }
    if (t >= 26 && t < 164) { if (!reports.some((r) => r.task.startsWith('hold') && r.phase === 'attached')) throw new Error(`tick ${t}: nothing holds the cube`); supported++; }
  }

  // One SPIN per object, so the layers are nested groups: U' turns gU/gUR, then R' turns gR and everything under it.
  const picture = cubeRecipe({ id: 'cube', size: CUBE, at: AT, variant: 'rich', state: s0 });
  const group = (id, parent) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'GROUP', version: 1, params: [], parent, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] });
  const root = picture.events.find((e) => e.op === 'SPATIAL_OBJECT' && e.parent === null).id;
  const parentOf = new Map(s0.cubies.map((c) => {
    const u = c.pos[1] === 1, r = s1.cubies.find((d) => d.id === c.id).pos[0] === 1;
    return [`cube_${c.id}`, u && r ? 'cube_gUR' : u ? 'cube_gU' : r ? 'cube_gR' : root];
  }));
  const cubeEvents = picture.events.flatMap((e) => {
    if (e.op !== 'SPATIAL_OBJECT') return [e];
    if (e.id === root) return [e, group('cube_gU', root), group('cube_gR', root), group('cube_gUR', 'cube_gR')];
    return [parentOf.has(e.id) ? { ...e, parent: parentOf.get(e.id) } : e];
  });
  const spin = (id, axis, turn) => ({ tick: turn.tick, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: turn.duration, params: [...axis, 90 * 5000 / (3 * turn.duration)] });

  const clip = bakeInteraction(rig, interaction, base, { fromTick: 0, toTick: END, step: 1 });
  const glb = await rigToGlb(spec, { clip, clipName: interaction.id });
  const [mn, mx] = [glb.box.min, glb.box.max]; const fit = Math.max(...mx.map((v, i) => v - mn[i])); const centre = mn.map((v, i) => (v + mx[i]) / 2);
  // Whole body (head to feet) while taking hold and once solved; close on the hands and cube for the two turns.
  const WIDE = [[1.9, 1.5, 3.1], [0, 0.98, 0.2]], CLOSE = [[0.75, 1.62, 1.35], [0, 1.17, 0.3]];
  const glide = (tick, duration, [eye, lookAt]) => ({ tick, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration, params: [...um3(eye), ...um3(lookAt), 450] });
  const events = [
    { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(WIDE[0]), lookAt: um3(WIDE[1]), lens: 450 }, glide(30, 12, CLOSE), glide(164, 14, WIDE),
    ...lightingPreset('whiteStudio').events,
    ...solid('floor', 'BOX', [4, 0.02, 4], [0, -0.01, 0], { preset: 'MATTE', rgb: 0xcfd6df, finish: [900, 0, 1000] }),
    ...solid('stand', 'BOX', [0.04, AT[1] - h, 0.04], [AT[0], (AT[1] - h) / 2, AT[2]], MATERIALS_3D.rubber),
    ...cubeEvents, spin('cube_gU', [0, 1000, 0], T1), spin('cube_gUR', [0, 1000, 0], T1), spin('cube_gR', [1000, 0, 0], T2),
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(fit), glb.triangles, glb.joints], parent: null, transform: [...um3(centre), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, 1000, 0, 0] },
    ...[[0, 40, 'Scrambled by R then U. Take hold'], [40, 40, "Turn the top layer: U'"], [80, 42, 'Swap hands, never letting go with both'], [122, 40, "Turn the right layer: R'"], [162, 48, 'Solved']]
      .map(([tick, duration, text]) => ({ tick, op: 'SPATIAL_LABEL', id: 'person', text, duration })),
  ];
  const asset = { id: 'person', kind: 3, sha256: sha(glb.bytes), sizeBytes: glb.bytes.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null };
  const bytes = compiled(lessonOf('i15-cube-solve', "Undoing R U with U' R'", 'Undo two cube turns in reverse order', events, END + 10, [asset]));

  // Solved predicate on the COMPILED lesson: every sticker colour must end on the face it has in a solved cube.
  const decoded = decodeLessonStrict(bytes);
  const order = events.slice().sort((a, b) => a.tick - b.tick).filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  const world = worldMatrices(sampleSpatial(stateAtTick(decoded, decoded.scenes[0].id, END).spatial, END));
  let stickers = 0;
  for (const c of solvedCube().cubies) for (const k of c.stickers) {
    const m = world.get(order.indexOf(`cube_${k.id}`) + 1);
    const offset = [m[12] - AT[0], m[13] - AT[1], m[14] - AT[2]];
    // cubie and sticker ids are home-based, so a solved cube puts every id at its own home
    const want = c.home.map((v, i) => v * pitch + k.normal[i] * pitch * 0.49);
    if (offset.some((v, i) => Math.abs(v - want[i]) > pitch * 0.1)) throw new Error(`sticker ${k.id} is not home: ${offset} vs ${want}`);
    stickers++;
  }
  await bundle('i15-4-cube-solve', bytes, [glb.bytes], { criticalTicks: [0, 40, 56, 98, 138, 200], postcondition: `solved: ${stickers}/54 stickers home in the decoded lesson`,
    worstContactErrorM: worst, supportedTicks: supported, limits: 'schematic box-limbed figure; grip is an authored finger preset on a point, no finger collision' });
}

// 5. articulated alternative: existing baked valve interaction.
run('lessons/catalog/build-human-ops-demo.mjs');
{
  const source = JSON.parse(await readFile('local/human-ops/human-valve-baked.json', 'utf8'));
  await bundle('i15-5-valve', compiled(source), [await readFile(`local/human-ops/assets/${source.assets[0].sha256}`)], { source: 'build-human-ops-demo.mjs' });
}

// 6. live cloth with moving pins and a bar collider: existing builder. It plays at ?bundle=i15-6-cloth; the student buttons are only at ?lesson=cloth.
run('docs/amateur/examples/build-cloth-lesson.mjs');
await bundle('i15-6-cloth', new Uint8Array(await readFile('local/cloth-live-demo.ves')), [await readFile('local/cloth-live-demo.spec.json')], { limits: 'bounded visual cloth approximation' });

// 7. combined: existing valve + spray. 8. regions: existing builders.
run('lessons/catalog/build-valve-spray-demo.mjs');
await bundle('i15-7-valve-spray', ...await fromExport('valve-spray'), { limits: 'particle illustration, not a fluid simulation' });
run('lessons/catalog/build-region-assets.mjs'); run('lessons/catalog/build-region-lesson.mjs');
await bundle('i15-8-regions', ...await fromExport('regions'), { limits: 'three small regions, not an open world' });

// Scoped copy-paste prompt for the external route (no provider is called).
const text = 'A 30 second Pure 3D lesson for class 9: a cuboid turning about its vertical axis, with two short captions.';
const prompt = buildScopedPrompt({ text, mode: '3d' }, routeRequest({ text, mode: '3d' }), []);
await writeFile('local/i15/kai-prompt.txt', prompt.prompt);
// Integrated route with the labelled MOCK provider: it returns the authored rotation lesson, which must pass the same strict validator. Not generation.
const route = routeRequest({ text, mode: '3d' });
const mock = await runGeneration({ prompt, profile: profileById(route.id), provider: new MockProvider([JSON.stringify(rotation)]), authorized: true,
  policy: { retentionDays: 1, limits: { maxPromptBytes: 200_000, maxResponseBytes: 1_000_000, maxOutputTokens: 8000, timeoutMs: 30_000, maxRequestsPerHour: 100, maxConcurrent: 1, maxRepairs: 0 } } });
if (!mock.ok || mock.live) throw new Error(`mock provider route failed: ${mock.error ?? mock.validation.diagnostics.join('; ')}`);
await writeFile('local/i15/report.json', JSON.stringify({ fixtures: report, prompt: { sha256: prompt.promptSha256, profile: prompt.profile, bytes: prompt.bytes }, mockProvider: { ok: mock.ok, live: mock.live, capabilities: mock.validation.capabilities, note: 'contract check only; no model was called' } }, null, 1) + '\n');
console.log(JSON.stringify(report));
