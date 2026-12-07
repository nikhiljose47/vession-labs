// Integrated 3-5 minute Intermediate demonstration (I15, experimental, unreviewed). One ordinary .ves made by joining the lesson sources that the
// existing fixture builders save under local/lessons/ as extra scenes. No new motion, no engine change, no idle padding.
//   npm run build && node lessons/catalog/build-intermediate-tour.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=intermediate-tour
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { compile } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';

const OUT = 'local/audio/export/intermediate-tour';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const run = (file) => execFileSync(process.execPath, [file], { stdio: ['ignore', 'ignore', 'inherit'] });
// the showcases build runs the mechanism, human, cloth, valve-spray and region builders itself
for (const f of ['build-i15-showcases', 'build-carry-demo', 'build-towel-portable-demo', 'build-wave-demo']) run(`lessons/catalog/${f}.mjs`);

const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const store = new Map(); // sha256 -> asset bytes, from the folders the builders write
for (const dir of ['local/deform-assets', 'local/human-ops/assets', ...(await readdir('local/audio/export')).filter((d) => `local/audio/export/${d}` !== OUT).map((d) => `local/audio/export/${d}/assets`)]) {
  if (existsSync(dir)) for (const name of await readdir(dir)) store.set(name, `${dir}/${name}`);
}

// Order of play. `regions` must give its assets first: its region declaration names models by lesson asset number.
const CHAPTERS = [
  ['rotation', 'local/lessons/i15-rotation.json'], ['mechanism', 'local/lessons/mechanism-playback-demo.json'], ['cube', 'local/lessons/i15-cube-solve.json'],
  ['valve', 'local/human-ops/human-valve-baked.json'], ['carry', 'local/lessons/carry.json'], ['towel', 'local/lessons/towel-portable.json'],
  ['cloth', 'local/lessons/cloth-live-demo.json'], ['spray', 'local/lessons/valve-spray.json'], ['wave', 'local/lessons/wave.json'], ['regions', 'local/lessons/regions.json'],
];
const base = await read('lessons/reference/math-circle-chords.json');
const sources = new Map(await Promise.all(CHAPTERS.map(async ([key, path]) => [key, await read(path)])));

const assets = [], numberOf = new Map(); // sha256 -> lesson asset number (1-based position)
const take = (key, a) => {
  if (!numberOf.has(a.sha256)) { assets.push({ ...a, id: `${key}_${a.id}` }); numberOf.set(a.sha256, assets.length); }
  return numberOf.get(a.sha256);
};
if (base.assets.length) throw new Error('the 2D opening is expected to have no assets');
for (const a of sources.get('regions').assets) take('regions', a);
const scenes = [...base.scenes], main = [...base.main];
for (const [key] of CHAPTERS) {
  const source = sources.get(key);
  if (source.questions?.length || source.simulations?.length || source.narration?.length) throw new Error(`${key}: questions, simulations and narration are not merged`);
  const numbers = (source.assets ?? []).map((a) => take(key, a));
  const sceneId = (id) => `${key}-${id}`;
  for (const scene of source.scenes) {
    const events = scene.events.map((e) => {
      if (e.sceneId !== undefined || e.target?.scene !== undefined) throw new Error(`${key}: cross-scene references are not merged`);
      return e.op === 'SPATIAL_OBJECT' && e.generator === 'MODEL' ? { ...e, params: [numbers[e.params[0] - 1], ...e.params.slice(1)] } : e;
    });
    scenes.push({ ...scene, id: sceneId(scene.id), events });
  }
  main.push(...(source.main ?? []).map(sceneId));
}

const tour = {
  ...base,
  metadata: { ...base.metadata, lessonId: 'intermediate-tour', revision: 1, title: 'From a flat theorem to a connected 3D scene',
    objectives: ['Follow one idea from a diagram to turning parts, a person handling objects, and moving places'],
    sourceRefs: [...base.metadata.sourceRefs, 'Original geometry and motion; technical demonstration (I15).'] },
  main, scenes, assets,
};
const out = compile(JSON.stringify(tour));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 6)));
const lesson = decodeLessonStrict(out.bytes);
const seconds = lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10;
if (seconds < 180 || seconds > 300) throw new Error(`the tour must run 3 to 5 minutes, not ${seconds} s`);

await rm(OUT, { recursive: true, force: true }); await mkdir(`${OUT}/assets`, { recursive: true }); await mkdir('local/lessons', { recursive: true });
await writeFile('local/lessons/intermediate-tour.json', JSON.stringify(tour));
await writeFile(`${OUT}/lesson.ves`, out.bytes);
let assetBytes = 0;
for (const a of assets) {
  const bytes = await readFile(store.get(a.sha256) ?? `missing ${a.id}`);
  if (sha(bytes) !== a.sha256) throw new Error(`asset ${a.id} does not match its hash`);
  assetBytes += bytes.length;
  await writeFile(`${OUT}/assets/${a.sha256}`, bytes); await writeFile(`local/deform-assets/${a.sha256}`, bytes);
}
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: assets.map((a, i) => ({ id: i + 1, sha256: a.sha256, sizeBytes: a.sizeBytes })) }));
console.log(JSON.stringify({ seconds, scenes: lesson.scenes.length, vesBytes: out.bytes.length, vesGzipBytes: gzipSync(out.bytes).length, assets: assets.length, assetBytes, modules: planRuntime(lesson).modules }));
