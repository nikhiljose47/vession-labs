// AD05 demo: the male, female and original robot playing the same walk and reach from one lesson clock, into local/character-family-demo.
//   node tools/assets/build-character-family.mjs <dir>   (once)  then  npm run build && node lessons/catalog/build-character-family-demo.mjs
//   npm run vession -- compile local/character-family-demo/character-family-demo.json --out local/character-family-demo/lesson.ves
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { actionSequence, variantActions } from '../../tools/build/dist/character/index.js';

const OUT = 'local/character-family-demo';
const um = (v) => Math.round(v * 1_000_000);
await mkdir(`${OUT}/assets`, { recursive: true });
const library = JSON.parse(await readFile('knowledge/characters/actions.json', 'utf8'));
const cast = [['male', 'character-ubc-male-dressed', -1.5, 'Male: library motion'], ['female', 'character-ubc-female-dressed', 0, 'Female: retargeted'], ['robot', 'character-vession-robot', 1.5, 'Robot: same roles']];

const objects = [], tracks = [], assets = [];
for (const [index, [id, assetId, x, label]] of cast.entries()) {
  const asset = JSON.parse(await readFile(`knowledge/characters/${assetId}.asset.json`, 'utf8'));
  const report = inspectGlb(new Uint8Array(await readFile(asset.file)), { skinned: true });
  if (!report.ok) throw new Error(`${assetId}: ${report.problem}`);
  await copyFile(asset.file, `${OUT}/assets/${asset.sha256}`);
  const actions = assetId === 'character-ubc-ual-humanoid' ? library : variantActions(library, { ...asset, clips: report.skin.clips.map((c) => c.name) });
  const sequence = actionSequence(actions, asset, report.skin, { id, rigId: asset.rigId, assetRevision: asset.revision }, [
    { actionId: 'idle', fromTick: 0, durationTicks: 20 }, { actionId: 'walk-in-place', fromTick: 20, durationTicks: 50 }, { actionId: 'reach-gesture', fromTick: 70, durationTicks: 20 },
  ]);
  if (!sequence.ok) throw new Error(sequence.diagnostics.map((d) => `${d.code}: ${d.message}`).join('\n'));
  objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 3, params: [index + 1, um(asset.fitMetres), asset.triangles, asset.joints], parent: null, transform: [um(x), um(asset.fitMetres / 2), 0, 0, 0, 0, 1000, 1000, 1000] });
  tracks.push(...sequence.events, { tick: 0, op: 'SPATIAL_LABEL', id, text: label, duration: 90 });
  assets.push({ id, kind: 3, sha256: asset.sha256, sizeBytes: asset.bytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null });
}
const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [um(1.2), um(1.4), um(5)], lookAt: [0, um(0.9), 0], lens: 400 },
  { tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'STUDIO', sky: null, settings: [850, 0] },
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: [um(8), um(0.02), um(6)], parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xcfd6df, finish: [0, 800, 1000] },
  ...objects, ...tracks,
];
const lesson = {
  schemaVersion: 1,
  metadata: { lessonId: 'character-family-demo', revision: 1, title: 'One motion, three bodies', locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A',
    objectives: ['See one idle, walk and reach motion play on two human bodies and a robot'],
    sourceRefs: ['Universal Base Characters, Modular Character Outfits - Fantasy and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Original robot generated in this repository.', 'Technical demonstration; retargeting is unreviewed.'], layout: 0 },
  main: ['stage'],
  scenes: [{ id: 'stage', title: 'One motion, three bodies', durationTicks: 90, view: [1280, 720], events: events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]) }],
  questions: [], simulations: [], narration: [], assets,
};
await writeFile(`${OUT}/character-family-demo.json`, JSON.stringify(lesson) + '\n');
console.log('ok');
