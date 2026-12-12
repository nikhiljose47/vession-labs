// F04F production B proof through the real CF04 job pipeline (dev tool, run from the repository root:
// node apps/console/dev/f04f-gift-proof.mjs [production-id]). Loads the-gift-run (an 8-scene room/courtyard/street film, independent of
// the notebook fixture used for production A), runs a CF04 clip job over its courtyard segment WITHOUT the profile, then with the DRAFT
// f04f-garden pinned on its courtyard scenes, and measures the frame difference. Approves nothing; writes local/f04f/proof/gift-*.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { clone, defaultInventory } from '../../../lessons/catalog/cf035-core.mjs';
import { getProfile, pinProfile } from '../../../lessons/catalog/cf035-profiles.mjs';
import { lowerProduction } from '../../../lessons/catalog/cf04-lower.mjs';
import { bindLive, jobFor, startJob } from '../../../lessons/catalog/cf04-job.mjs';

const R = process.cwd(), OUT = 'local/f04f/proof', id = process.argv[2] ?? 'the-gift-run';
mkdirSync(OUT, { recursive: true });
const src = [`local/cf035/project/${id}.json`, `../vession-labs/local/cf035/project/${id}.json`].find(existsSync);
if (!src) throw new Error(`production ${id} not found`);
const inv = defaultInventory(existsSync('local/cf035/inventory.json') ? JSON.parse(readFileSync('local/cf035/inventory.json', 'utf8')) : {});
const base = JSON.parse(readFileSync(src, 'utf8')).present;
for (const s of base.scenes) { delete s.profile; delete s.worldParams; }
base.profiles = {};
const yardScenes = base.scenes.filter((s) => s.world === 'courtyard').map((s) => s.id);
const prof = getProfile(R, 'f04f-garden'), version = prof.versions[0].version;
const low = lowerProduction(clone(base), inv);
if (!low.ok) throw new Error(low.reasons.join('; '));
const w = low.spec.worlds.find((x) => x.id === 'courtyard');
const clip = { from: +(w.t0 + 1).toFixed(2), to: +Math.min(w.t1, w.t0 + 7).toFixed(2) };

async function run(d, tag) {
  bindLive(id, () => d.revision);
  const s = startJob({ name: id, present: d }, 'clip', inv, clip);
  if (!s.ok) throw new Error(`${tag}: ${s.reasons.join('; ')}`);
  for (;;) { const j = jobFor(id); if (j && !j.running) break; await new Promise((r) => setTimeout(r, 2000)); }
  const j = jobFor(id), dir = `local/cf04/jobs/${id}/${s.jobId}`;
  if (!existsSync(`${dir}/clip.mp4`)) throw new Error(`${tag}: ${JSON.stringify(j).slice(0, 400)}`);
  const mp4 = `${OUT}/gift-${tag}.mp4`, png = `${OUT}/gift-${tag}.png`;
  copyFileSync(`${dir}/clip.mp4`, mp4);
  spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', '2', '-i', mp4, '-frames:v', '1', png]);
  return { jobId: s.jobId, png };
}
async function diff(a, b) {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  let sum = 0, changed = 0; const n = x.data.length / 3;
  for (let i = 0; i < x.data.length; i += 3) { const d = (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2])) / 3; sum += d; if (d > 12) changed++; }
  return { meanAbsDiff: +(sum / n).toFixed(2), changedPixelsPct: +(100 * changed / n).toFixed(2) };
}
const before = await run(clone(base), 'before');
const pin = pinProfile(R, clone(base), { id: 'f04f-garden', version, sceneIds: yardScenes });
if (!pin.ok) throw new Error(pin.reason);
const pinnedLow = lowerProduction(clone(pin.next), inv);
const after = await run(pin.next, 'after');
const rec = { at: new Date().toISOString(), production: id, path: 'CF04 job (clip)', scenes: base.scenes.map((s) => `${s.id}:${s.world}`), courtyardScenes: yardScenes, clip,
  profile: { id: 'f04f-garden', version, review: prof.versions[0].review }, variant: pinnedLow.ok ? pinnedLow.spec.worlds.find((x) => x.id === 'courtyard')?.variant ?? null : null,
  jobs: { before: before.jobId, after: after.jobId }, diff: await diff(before.png, after.png) };
const evPath = `${OUT}/evidence.json`, ev = existsSync(evPath) ? JSON.parse(readFileSync(evPath, 'utf8')) : { productions: {} };
ev.productions[id] = rec; writeFileSync(evPath, JSON.stringify(ev, null, 1));
console.log(JSON.stringify(rec));
process.exit(0);
