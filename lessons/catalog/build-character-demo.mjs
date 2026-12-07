// Builds the AM04/AM05 character demo into local/character-demo (git-ignored): lesson source and the hashed character GLB.
//   node tools/assets/bake-character.mjs <extracted Quaternius dir>      (once; see knowledge/characters/*.asset.json)
//   npm run build && node lessons/catalog/build-character-demo.mjs
//   npm run vession -- compile local/character-demo/character-demo.json --out local/character-demo/character-demo.ves
// One full-body humanoid plays three authored actions in sequence (idle, walk in place, reach), turning to face a plain cube.
// The reach is authored movement: nothing here solves contact, IK or grip, and the walk does not move the character.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { createHash } from 'node:crypto';
import { actionSequence, variantActions } from '../../tools/build/dist/character/index.js';

const OUT = 'local/character-demo';
const UM = 1_000_000;
const um = (v) => Math.round(v * UM);
const um3 = (v) => v.map(um);
await mkdir(`${OUT}/assets`, { recursive: true });

// The family's default character (the dressed male, AD05); `--asset <assetId>` picks another variant.
const family = JSON.parse(await readFile('knowledge/characters/family-humanoid.json', 'utf8'));
const at = process.argv.indexOf('--asset'), assetId = at > 0 ? process.argv[at + 1] : family.defaultAssetId;
const asset = JSON.parse(await readFile(`knowledge/characters/${assetId}.asset.json`, 'utf8'));
const library = JSON.parse(await readFile('knowledge/characters/actions.json', 'utf8'));
const glb = await readFile(asset.file);
const report = inspectGlb(new Uint8Array(glb), { skinned: true });
if (!report.ok) throw new Error(`the baked character is not valid: ${report.problem}`);
if (asset.sha256 !== createHash('sha256').update(glb).digest('hex')) throw new Error('the baked GLB does not match the recorded asset hash');
await copyFile(asset.file, `${OUT}/assets/${asset.sha256}`);
const actions = assetId === 'character-ubc-ual-humanoid' ? library : variantActions(library, { ...asset, clips: report.skin.clips.map((c) => c.name) });

const FIT = asset.fitMetres ?? 1.8; // the model's largest dimension (its height), metres
const sequence = actionSequence(actions, asset, report.skin, { id: 'person', rigId: asset.rigId, assetRevision: asset.revision }, [
  { actionId: 'idle', fromTick: 0, durationTicks: 25 },
  { actionId: 'walk-in-place', fromTick: 25, durationTicks: 27 },
  { actionId: 'reach-gesture', fromTick: 52, durationTicks: 20 },
]);
if (!sequence.ok) throw new Error(sequence.diagnostics.map((d) => `${d.code}: ${d.message}`).join('\n'));

const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([0.5, 1.2, 3.3]), lookAt: um3([0.2, 0.95, 0]), lens: 400 },
  { tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'STUDIO', sky: null, settings: [850, 0] },
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: um3([6, 0.02, 6]), parent: null, transform: [0, um(-0.01), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'floor', preset: 'MATTE', rgb: 0xcfd6df, finish: [0, 800, 1000] },
  // The cube is scenery for the character's facing; it is not a target and nothing touches it.
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'cube', generator: 'BOX', version: 1, params: um3([0.4, 0.4, 0.4]), parent: null, transform: [um(1.1), um(0.2), um(0.2), 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'cube', preset: 'PAINT', rgb: 0xe0742b, finish: [0, 500, 1000] },
  // MODEL version 3: [asset position, fit, declared triangles, joints]; centred on its origin, so the feet land at y = 0.
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(FIT), asset.triangles, asset.joints], parent: null, transform: [0, um(FIT / 2), 0, 0, 0, 0, 1000, 1000, 1000] },
  ...sequence.events,
  // Orientation: the person turns toward the cube while reaching (an authored rotation about the vertical axis).
  { tick: 52, op: 'SPATIAL_TRACK', id: 'person', track: 'ROTATE', duration: 12, params: [0, 400, 0] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'person', text: 'Idle: breathing and a small weight shift', duration: 25 },
  { tick: 25, op: 'SPATIAL_LABEL', id: 'person', text: 'Walk in place: the body steps but does not travel', duration: 27 },
  { tick: 52, op: 'SPATIAL_LABEL', id: 'person', text: 'Reach: an authored movement, not a solved touch', duration: 20 },
];

const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'character-actions-demo', revision: 1, title: 'A character and three authored actions', locale: 'en-IN', classLevel: 9,
    subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A',
    objectives: ['See one full-body character play idle, walk-in-place and reach actions from the shared lesson clock'],
    sourceRefs: [
      'Universal Base Characters [Standard] by Quaternius (CC0 1.0), character mesh, skeleton and hair. https://quaternius.itch.io/universal-base-characters',
      ...(asset.outfit ? ['Modular Character Outfits - Fantasy [Standard] by Quaternius (CC0 1.0), clothing. https://quaternius.itch.io/modular-character-outfits-fantasy'] : []),
      'Universal Animation Library [Standard] by Quaternius (CC0 1.0), clips Idle_Loop, Walk_Loop, Interact. https://quaternius.itch.io/universal-animation-library',
      'Technical demonstration of skeletal playback (skin3d); no textbook source; subject review pending.',
    ],
    layout: 0,
  },
  main: ['stage'],
  scenes: [{ id: 'stage', title: 'Three actions', durationTicks: 90, view: [1280, 720], events: events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]) }],
  questions: [], simulations: [], narration: [],
  assets: [{ id: 'person', kind: 3, sha256: asset.sha256, sizeBytes: asset.bytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }],
};
await writeFile(`${OUT}/character-demo.json`, JSON.stringify(lesson) + '\n');
console.log(`events ${events.length}, character ${(asset.bytes / 1e6).toFixed(2)} MB, ${asset.triangles} triangles, ${asset.joints} joints`);
