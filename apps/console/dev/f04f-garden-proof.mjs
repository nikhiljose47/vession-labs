// F04F two-production garden improvement proof (dev tool, run from the repository root: node apps/console/dev/f04f-garden-proof.mjs).
// Takes two independent production copies (local/cf035/project/f04f-proof-a|b), compiles each WITHOUT the profile (baseline), pins one DRAFT candidate
// profile on every courtyard scene, compiles again (candidate), renders the same 2 s window of the same scene from both, and writes measured
// differences to local/f04f/proof/evidence.json. It approves nothing and publishes nothing. Needs local/cf03 (assets, sources), ffmpeg and a GPU-capable Chrome.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { clone, defaultInventory } from '../../../lessons/catalog/cf035-core.mjs';
import { compileNative } from '../../../lessons/catalog/cf035-compile.mjs';
import { attachEvidence, draftProfile, getProfile, pinProfile } from '../../../lessons/catalog/cf035-profiles.mjs';

const R = process.cwd(), OUT = 'local/f04f/proof', npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
mkdirSync(OUT, { recursive: true });
const PARAMS = { pathReadability: 0.9, vegetationDensity: 0.65, vegetationIrregularity: 0.6, shadowSoftness: 0.7, keyLightIntensity: 2.8 };
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const inv = defaultInventory(existsSync('local/cf035/inventory.json') ? JSON.parse(readFileSync('local/cf035/inventory.json', 'utf8')) : {});
/** The production as if no reusable profile were ever pinned: the original courtyard. */
const load = (id) => {
  const d = JSON.parse(readFileSync(`local/cf035/project/${id}.json`, 'utf8')).present;
  d.profiles = {};
  for (const s of d.scenes) { delete s.profile; delete s.worldParams; }
  return d;
};

let prof = getProfile(R, 'f04f-garden');
if (!prof) { const r = draftProfile(R, { id: 'f04f-garden', kind: 'environment', applies: { world: 'courtyard' }, params: PARAMS, note: 'F04F proof candidate: path readability, planting, soft shadows, stronger key light', provenance: 'F04F garden proof' }); if (!r.ok) throw new Error(r.reason); prof = r.profile; }
const version = prof.versions.at(-1).version;

function render(ves, surfaces, out, from, to) {
  const r = spawnSync(npm, ['run', '-s', 'video', '--', ves, '--assets', 'local/cf03/assets', '--surfaces', surfaces, '--aspect', '16:9', '--renderer', 'gpu', '--no-captions', '--no-normalize', '--resolution', '1080p', '--fps', '30', '--from', String(from), '--to', String(to), '--overwrite', '--out', out], { encoding: 'utf8', shell: true });
  if (r.status !== 0 || !existsSync(out)) throw new Error(`render failed: ${(r.stdout + r.stderr).slice(-400)}`);
  const png = out.replace('.mp4', '.png');
  spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', '1', '-i', out, '-frames:v', '1', png]);
  return png;
}
async function diff(a, b) {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  let sum = 0, changed = 0; const n = x.data.length / 3;
  for (let i = 0; i < x.data.length; i += 3) { const d = (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2])) / 3; sum += d; if (d > 12) changed++; }
  return { meanAbsDiff: +(sum / n).toFixed(2), changedPixelsPct: +(100 * changed / n).toFixed(2), size: [x.info.width, x.info.height] };
}
const windowOf = (name) => {
  const dir = JSON.parse(readFileSync(`local/cf03/film/${name}.direction.json`, 'utf8'));
  const s = dir.scenes.find((x) => x.world === 'yard');
  return { scene: s.id, from: +(s.origin + 1).toFixed(2), to: +(s.origin + 3).toFixed(2), variants: dir.variants ?? null };
};

const prior = existsSync(`${OUT}/evidence.json`) ? JSON.parse(readFileSync(`${OUT}/evidence.json`, 'utf8')) : { productions: {} };
const evidence = { at: new Date().toISOString(), profile: { id: 'f04f-garden', version, params: PARAMS, review: prof.versions.at(-1).review }, productions: prior.productions };
for (const id of process.argv.length > 2 ? process.argv.slice(2) : ['f04f-proof-a', 'f04f-proof-b']) {
  const base = load(id), name = `c35-${id}`.slice(0, 36), rec = { courtyardScenes: base.scenes.filter((s) => s.world === 'courtyard').map((s) => s.id) };
  let c = await compileNative(clone(base), inv);
  if (!c.ok) throw new Error(`${id} baseline compile: ${JSON.stringify(c.reasons)}`);
  const bves = `${OUT}/${id}-baseline.ves`; copyFileSync(`local/cf03/film/${name}-16x9.ves`, bves);
  rec.baseline = { ves: sha(bves), window: windowOf(name) };
  const pin = pinProfile(R, clone(base), { id: 'f04f-garden', version, sceneIds: rec.courtyardScenes });
  if (!pin.ok) throw new Error(`${id} pin: ${pin.reason}`);
  c = await compileNative(pin.next, inv);
  if (!c.ok) throw new Error(`${id} candidate compile: ${JSON.stringify(c.reasons)}`);
  const cves = `${OUT}/${id}-candidate.ves`; copyFileSync(`local/cf03/film/${name}-16x9.ves`, cves);
  rec.candidate = { ves: sha(cves), window: windowOf(name), variants: c.variants };
  // the same compile again without the profile must reproduce the baseline byte for byte
  c = await compileNative(clone(base), inv);
  const again = `${OUT}/${id}-baseline-again.ves`; copyFileSync(`local/cf03/film/${name}-16x9.ves`, again);
  rec.baselineReproduced = sha(again) === rec.baseline.ves;
  const w = rec.baseline.window;
  rec.compareWindow = { scene: w.scene, from: w.from, to: w.to };
  const before = render(bves, 'local/cf03/garden', `${OUT}/${id}-before.mp4`, w.from, w.to);
  const after = render(cves, `local/cf03/garden-${rec.candidate.variants.yard}`, `${OUT}/${id}-after.mp4`, w.from, w.to);
  rec.diff = await diff(before, after);
  evidence.productions[id] = rec;
  console.log(id, JSON.stringify(rec.diff), 'baseline reproduced:', rec.baselineReproduced);
}
const files = Object.keys(evidence.productions).flatMap((id) => [`${id}-before.png`, `${id}-after.png`, `${id}-before.mp4`, `${id}-after.mp4`]);
attachEvidence(R, 'f04f-garden', version, { kind: 'render-pair', text: `two productions, 2 s window each; see ${OUT}/evidence.json`, files });
writeFileSync(`${OUT}/evidence.json`, JSON.stringify(evidence, null, 1));
console.log('evidence written', `${OUT}/evidence.json`);
