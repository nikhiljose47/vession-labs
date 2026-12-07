/* global fetch */
// AD11 pipeline (offline, never shipped): download CC0 sources -> Blender props -> validated, budgeted asset manifest ->
// three templates, a demo lesson and private DRAFT intelligence records.
//   npm run build && node tools/environments/build.mjs [--profile standard|desktop-high] [--blender PATH]
//   npm run vession -- compile local/environments/standard/demo.json --out local/environments/standard/demo.ves
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { RegionResidency } from '../../packages/runtime/dist/world/index.js';
import { IntelligenceStore } from '../../tools/build/dist/foundation/store.js';
import { CAR, TEMPLATES, instantiate } from './templates.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const config = JSON.parse(await readFile('tools/environments/sources.json', 'utf8'));
const profile = arg('--profile', 'standard');
const budget = config.budgets[profile];
if (!budget) throw new Error(`unknown profile ${profile}`);
const blender = arg('--blender', process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const SRC = 'local/environments/sources', OUT = `local/environments/${profile}`;

// 1. Sources.
await mkdir(`${SRC}/hdri`, { recursive: true });
await mkdir(`${SRC}/textures`, { recursive: true });
const sources = [];
async function source(id, url, path) {
  if (!existsSync(path)) {
    const reply = await fetch(url, { headers: { 'user-agent': 'vession-asset-fetch/1.0' } });
    if (!reply.ok) throw new Error(`${url}: HTTP ${reply.status}`);
    await writeFile(path, Buffer.from(await reply.arrayBuffer()));
  }
  const bytes = await readFile(path);
  sources.push({ id, url, sha256: sha(bytes), bytes: bytes.length });
}
for (const id of config.textures) for (const map of config.maps) await source(id, `${config.base}/Textures/jpg/1k/${id}/${id}_${map}_1k.jpg`, `${SRC}/textures/${id}_${map}.jpg`);
for (const id of config.hdris) await source(id, `${config.base}/HDRIs/hdr/1k/${id}_1k.hdr`, `${SRC}/hdri/${id}.hdr`);
const downloaded = sources.reduce((n, s) => n + s.bytes, 0);
if (downloaded > config.downloadLimitBytes) throw new Error(`downloads are ${downloaded} bytes, over the ${config.downloadLimitBytes} limit`);

// 2. Texture sizes for this profile, then Blender.
await rm(OUT, { recursive: true, force: true });
for (const side of new Set([budget.textureSide, budget.propTextureSide])) {
  await mkdir(`${OUT}/textures/${side}`, { recursive: true });
  for (const id of config.textures) for (const map of config.maps) await sharp(`${SRC}/textures/${id}_${map}.jpg`).resize(side, side).jpeg({ quality: map === 'diff' ? 80 : 76 }).toFile(`${OUT}/textures/${side}/${id}_${map}.jpg`);
}
await mkdir(`${OUT}/raw`, { recursive: true });
const run = spawnSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1', '--python', 'tools/environments/props.py', '--', resolve(`${OUT}/textures`), resolve(`${SRC}/hdri`), resolve(`${OUT}/raw`)], { encoding: 'utf8', maxBuffer: 64e6, env: { ...process.env, PROP_SIDE: String(budget.propTextureSide) } });
if (run.status !== 0) throw new Error(`Blender failed:\n${(run.stdout + run.stderr).slice(-3000)}`);
const blenderVersion = /Blender (\S+)/.exec(run.stdout)?.[1] ?? 'unknown';

// 3. Intake: every output is validated by the player's own check, measured, hashed and given rights and a review state.
await mkdir(`${OUT}/assets`, { recursive: true });
const rights = (thirdParty) => ({
  creator: thirdParty ? 'Vession project (geometry) with Poly Haven maps' : 'Vession project',
  source: thirdParty ? thirdParty.map((s) => s.url) : ['tools/environments/props.py'],
  license: 'CC0-1.0', display: true, redistribution: true, training: false, externalTransfer: false,
  note: 'training and external transfer are off until the owner decides, although CC0 would permit them',
});
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const assets = [];
for (const file of (await readdir(`${OUT}/raw`)).sort()) {
  const bytes = await readFile(`${OUT}/raw/${file}`);
  const id = file.replace(/\.(glb|jpg)$/, '');
  const digest = sha(bytes);
  await writeFile(`${OUT}/assets/${digest}`, bytes);
  if (file.endsWith('.jpg')) {
    const { width, height } = await sharp(bytes).metadata();
    assets.push({ id, kind: 'sky', mime: 'image/jpeg', sha256: digest, bytes: bytes.length, width, height, triangles: 0, state: 'draft', rights: rights(sources.filter((s) => `sky-${s.id}` === id)), variant: profile });
    continue;
  }
  const report = inspectGlb(new Uint8Array(bytes), { textured: true });
  if (!report.ok) throw new Error(`${id}: ${report.problem}`);
  const doc = await io.readBinary(new Uint8Array(bytes));
  const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
  const size = max.map((v, i) => +(v - min[i]).toFixed(4));
  const triangles = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  const used = sources.filter((s) => doc.getRoot().listTextures().some((t) => t.getName().startsWith(`${s.id}_`)));
  assets.push({ id, kind: 'model', mime: 'model/gltf-binary', sha256: digest, bytes: bytes.length, triangles, size, fit: Math.max(...size), centre: max.map((v, i) => +((v + min[i]) / 2).toFixed(4)), unitScale: 'metres', anchors: { base: [0, 0, 0], top: [0, +max[1].toFixed(4), 0] }, state: 'draft', rights: rights(used.length ? used : null), variant: profile });
}
const manifest = { schema: 'vession.environment-assets/1', profile, budget, generator: `Blender ${blenderVersion}`, sources, assets };
for (const a of assets) if (a.rights.license !== 'CC0-1.0') Object.assign(a, { state: 'quarantined', quarantine: 'unknown licence' });
await writeFile(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));

// 3b. I12 level of detail: a second variant of each model with 256 px maps (same geometry, bounds and anchors).
for (const a of assets.filter((x) => x.kind === 'model')) {
  const doc = await io.readBinary(new Uint8Array(await readFile(`${OUT}/assets/${a.sha256}`)));
  if (!doc.getRoot().listTextures().length) continue;
  for (const texture of doc.getRoot().listTextures()) texture.setImage(await sharp(texture.getImage()).resize(256, 256).jpeg({ quality: 76 }).toBuffer()).setMimeType('image/jpeg');
  const low = await io.writeBinary(doc);
  const check = inspectGlb(low, { textured: true });
  if (!check.ok) throw new Error(`${a.id} low variant: ${check.problem}`);
  await writeFile(`${OUT}/assets/${sha(low)}`, low);
  a.low = { sha256: sha(low), bytes: low.length, triangles: a.triangles };
}
await writeFile(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
const regionSpecs = Object.entries(TEMPLATES).map(([name, template]) => ({
  id: name, centre: template.bounds.min.map((v, i) => (v + template.bounds.max[i]) / 2), radius: Math.hypot(...template.bounds.max.map((v, i) => v - template.bounds.min[i])) / 2,
  neighbours: Object.keys(TEMPLATES).filter((n) => n !== name),
  assets: [...new Set(template.placements.map((p) => p[1]).concat(name === 'street' ? ['car-body', 'wheel'] : []))].map((id) => {
    const a = assets.find((x) => x.id === id);
    return { role: id, variants: [a, ...(a.low ? [a.low] : [])].map((v) => ({ hash: v.sha256, bytes: v.bytes, triangles: v.triangles })) };
  }),
}));
new RegionResidency(regionSpecs, { profile: 'desktop', load: async () => null, release: () => {} }).dispose();
await writeFile(`${OUT}/regions.json`, JSON.stringify(regionSpecs, null, 1));

// 4. Templates against the budget, and one demo lesson with a scene each.
const um = (v) => Math.round(v * 1_000_000);
const lessonAssets = [], scenes = [], report = {};
for (const name of ['street', 'room', 'workshop']) {
  const built = instantiate(name, manifest, { assets: lessonAssets });
  const { cost } = built;
  report[name] = { ...cost, withinBudget: cost.triangles <= budget.triangles && cost.bytes <= budget.sceneBytes };
  if (!report[name].withinBudget) throw new Error(`${name}: ${cost.triangles} triangles and ${cost.bytes} bytes exceed the ${profile} budget`);
  await writeFile(`${OUT}/${name}.region.json`, JSON.stringify(built.region, null, 1));
  const events = [...built.events];
  const ticks = 80;
  if (built.ids.car) {
    // One lesson clock: the car's position and its wheel angle (distance over radius) come from the same keys.
    const { x, zFrom, zTo } = TEMPLATES[name].lane;
    for (let tick = 0; tick < ticks; tick += 5) {
      const s = ((tick + 5) / ticks) * (zTo - zFrom);
      events.push({ tick, op: 'SPATIAL_TRACK', id: 'car', track: 'MOVE', duration: 5, params: [um(x), 0, um(zFrom + s)] });
      for (const hub of built.ids.spins) events.push({ tick, op: 'SPATIAL_TRACK', id: hub, track: 'ROTATE', duration: 5, params: [Math.round((s / CAR.radius) * (1800 / Math.PI)), 0, 0] });
    }
    events.push({ tick: 0, op: 'SPATIAL_LABEL', id: 'car-body', text: `Car: ${((zTo - zFrom) / (ticks / 10)).toFixed(1)} m/s, wheels turn with distance`, duration: ticks });
  }
  for (const [id, text] of built.labels) events.push({ tick: 0, op: 'SPATIAL_LABEL', id, text, duration: ticks });
  scenes.push({ id: name, title: TEMPLATES[name].title, durationTicks: ticks + 10, view: [1280, 720], events: events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((p) => p[0]) });
}
await writeFile(`${OUT}/demo.json`, JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'ad11-environments-demo', revision: 1, title: 'Three reusable environments', locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Environments', division: 'A', objectives: ['Look at three reusable surroundings'], sourceRefs: ['Original geometry; textures and sky pictures from Poly Haven (CC0 1.0). Illustrative motion, not a vehicle simulation.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [], assets: lessonAssets,
}));
await writeFile(`${OUT}/budget.json`, JSON.stringify(report, null, 1));

// 5. Private DRAFT records. Review and publication are a person's.
await mkdir('local/intelligence', { recursive: true });
const store = new IntelligenceStore(arg('--store', 'local/intelligence/environment-drafts.json'));
const author = { id: 'environment-builder', roles: ['contributor'] };
const draft = (recordId, kind, name, tags, summary, digest, mediaClass, license) => {
  if (store.has(`${recordId}@1`)) return;
  const record = {
    recordId, revision: 1, schemaVersion: 1, kind, name, aliases: [], tags, domain: 'environment', language: 'en',
    provenanceRefs: [`sha256:${digest}`], reviewState: 'draft', authorId: author.id, reviewerIds: [], createdAt: new Date().toISOString(),
    factStatus: 'illustrative', capabilities: ['model3dpbr', 'env3d'], relations: [], parts: [{ partId: 'body', role: 'whole' }], params: [],
    body: { summary },
    ...(mediaClass ? { representations: [{ variantId: profile, mediaClass, assetDigest: digest, partMap: { body: 'body' } }] } : {}),
  };
  const stored = store.createDraft(author, record, `ad11-${recordId}-${digest}`);
  store.updateDraft(author, `${recordId}@1`, {}, stored.version, { creator: 'Vession project', license, permittedUses: ['reference', 'commercial-playback', 'redistribution', 'modification'], evidence: 'tools/environments/sources.json and the generated asset manifest' });
};
for (const a of assets.filter((x) => x.kind === 'model')) draft(`env-prop-${a.id}`, 'object', `Environment asset: ${a.id.replace(/-/g, ' ')}`, ['environment', ...a.id.split('-')], `${a.triangles} triangles, ${a.size.join(' x ')} m`, a.sha256, 'glb', 'CC0-1.0');
for (const [name, t] of Object.entries(TEMPLATES)) draft(`env-template-${name}`, 'environment', t.title, ['environment', 'template', name], `Reusable ${t.title.toLowerCase()} with ${t.placements.length} placements`, sha(JSON.stringify(t)), null, 'CC0-1.0');

console.log(`downloads ${(downloaded / 1e6).toFixed(1)} MB; ${assets.length} assets; ${Object.entries(report).map(([n, r]) => `${n} ${r.triangles} tri ${(r.bytes / 1e6).toFixed(2)} MB`).join('; ')}`);
