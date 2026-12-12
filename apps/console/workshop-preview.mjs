// Workshop V1 preview job (child process; run from the repository root: node apps/console/workshop-preview.mjs <job-dir>).
// Takes ONE production copy, renders a 3-5 s window through the existing CF04 clip job twice: as stored (baseline) and with the
// candidate's typed values pinned on the chosen scenes through a throw-away profile store (candidate). Writes before/after mp4 + png,
// a pixel diff and a manifest bound to the production revision, the parameters and both job keys. It never writes the production,
// the real profile store, or any approval; the same job serves the contributor and the reviewer.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { clone, defaultInventory } from '../../lessons/catalog/cf035-core.mjs';
import { draftProfile, pinProfile } from '../../lessons/catalog/cf035-profiles.mjs';
import { lowerProduction } from '../../lessons/catalog/cf04-lower.mjs';
import { ensureCourtyardVariant } from '../../lessons/catalog/cf035-compile.mjs';
import { bindLive, jobFor, startJob } from '../../lessons/catalog/cf04-job.mjs';

const dir = process.argv[2];
const req = JSON.parse(readFileSync(join(dir, 'request.json'), 'utf8'));
const status = (o) => writeFileSync(join(dir, 'status.json'), JSON.stringify({ ...o, at: new Date().toISOString() }));
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const inv = defaultInventory(existsSync('local/cf035/inventory.json') ? JSON.parse(readFileSync('local/cf035/inventory.json', 'utf8')) : {});

async function run(d, name, clip, tag) {
  const yardScene = d.scenes.find((s) => s.world === 'courtyard' && s.profile && Object.keys(s.worldParams ?? {}).length);
  if (yardScene) { const v = ensureCourtyardVariant(yardScene); if (!v.ok) throw new Error(`${tag}: ${v.reason}`); }
  const s = startJob({ name, present: d }, 'clip', inv, clip);
  if (!s.ok) throw new Error(`${tag}: ${(s.reasons ?? [s.reason]).join('; ')}`);
  bindLive(name, () => d.revision);
  for (;;) {
    const j = jobFor(name);
    status({ stage: `${tag}: ${j?.stage ?? 'starting'}`, running: true });
    if (j && !j.running) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  const jd = `local/cf04/jobs/${name}/${s.jobId}`;
  if (!existsSync(`${jd}/clip.mp4`)) throw new Error(`${tag}: ${jobFor(name)?.error ?? 'no clip was produced'}`);
  copyFileSync(`${jd}/clip.mp4`, join(dir, `${tag}.mp4`));
  spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', '1.5', '-i', join(dir, `${tag}.mp4`), '-frames:v', '1', join(dir, `${tag}.png`)]);
  return { jobId: s.jobId, bakeKey: s.bakeKey, cacheHit: s.cacheHit, mp4: sha(join(dir, `${tag}.mp4`)) };
}
async function diff(a, b) {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  if (x.info.width !== y.info.width || x.info.height !== y.info.height) return { comparable: false };
  let sum = 0, changed = 0; const n = x.data.length / 3;
  for (let i = 0; i < x.data.length; i += 3) { const d = (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2])) / 3; sum += d; if (d > 12) changed++; }
  return { comparable: true, meanAbsDiff: +(sum / n).toFixed(2), changedPixelsPct: +(100 * changed / n).toFixed(2), size: [x.info.width, x.info.height] };
}

let tmp;
try {
  status({ stage: 'validate', running: true });
  const base = JSON.parse(readFileSync(`local/cf035/project/${req.project}.json`, 'utf8')).present;
  tmp = mkdtempSync(join(tmpdir(), 'ws-preview-'));
  const kind = req.kind ?? 'environment';
  const dr = draftProfile(tmp, { id: 'ws-candidate', kind, applies: req.world ? { world: req.world } : {}, params: req.params, note: 'Workshop preview candidate', provenance: 'workshop preview' });
  if (!dr.ok) throw new Error(dr.reason);
  const pin = pinProfile(tmp, clone(base), { id: 'ws-candidate', version: 1, sceneIds: req.scenes });
  if (!pin.ok) throw new Error(pin.reason);
  const low = lowerProduction(clone(base), inv);
  if (!low.ok) throw new Error(low.reasons.join('; '));
  const world = base.scenes.find((s) => s.id === req.scenes[0])?.world;
  const w = low.spec.worlds.find((x) => x.id === world);
  if (!w) throw new Error(`no ${world} segment in the lowered film`);
  const clip = { from: +(w.t0 + 1).toFixed(2), to: +Math.min(w.t1, w.t0 + 5).toFixed(2) };
  if (clip.to - clip.from < 3) throw new Error('the scene segment is shorter than a 3 s preview');
  const name = `ws-${req.project}`.slice(0, 38);
  const before = await run(clone(base), name, clip, 'before');
  const after = await run(pin.next, name, clip, 'after');
  const manifest = {
    kind: 'workshop-preview', at: new Date().toISOString(), record: req.key ?? null, project: req.project, productionRevision: base.revision,
    productionDigest: createHash('sha256').update(JSON.stringify(base)).digest('hex'), scenes: req.scenes, world, clip, params: req.params,
    changes: pin.changes, jobs: { before, after }, diff: await diff(join(dir, 'before.png'), join(dir, 'after.png')),
    path: 'CF04 clip job (lessons/catalog/cf04-job.mjs): lower -> bake -> compose -> compile -> render', limits: 'Pixel difference shows that output changed, not that it is better; a person judges quality.',
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  status({ stage: 'done', running: false, ok: true });
  process.exitCode = 0;
} catch (e) {
  status({ stage: 'failed', running: false, ok: false, error: String(e.message ?? e).slice(0, 600) });
  process.exitCode = 1;
} finally { if (tmp) rmSync(tmp, { recursive: true, force: true }); }
