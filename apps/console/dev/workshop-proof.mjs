// Workshop V1 reuse proof (dev tool; run from the repository root: node apps/console/dev/workshop-proof.mjs <profile> <version> <projectA> <projectB>).
// Production A keeps its legacy pin (f04f-garden v1), then opts in to the Workshop-approved profile and later rolls back; production B selects the
// approved profile fresh. Uses the same functions Create's profile-pin/unpin routes use and the CF04 clip job for renders. Works on copies in
// memory: it never writes a production file. Writes local/workshop-proof/evidence.json and before/after clips.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { clone, defaultInventory } from '../../../lessons/catalog/cf035-core.mjs';
import { getProfile, pinProfile } from '../../../lessons/catalog/cf035-profiles.mjs';
import { compileNative } from '../../../lessons/catalog/cf035-compile.mjs';
import { lowerProduction } from '../../../lessons/catalog/cf04-lower.mjs';
import { ensureCourtyardVariant } from '../../../lessons/catalog/cf035-compile.mjs';
import { bindLive, jobFor, startJob } from '../../../lessons/catalog/cf04-job.mjs';

const R = process.cwd(), OUT = 'local/workshop-proof', [profile, version, A, B] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const inv = defaultInventory(existsSync('local/cf035/inventory.json') ? JSON.parse(readFileSync('local/cf035/inventory.json', 'utf8')) : {});
const load = (id) => { const d = JSON.parse(readFileSync(`local/cf035/project/${id}.json`, 'utf8')).present; d.profiles = {}; for (const s of d.scenes) { delete s.profile; delete s.worldParams; } return d; };
const yard = (d) => d.scenes.filter((s) => s.world === 'courtyard').map((s) => s.id);
const unpin = (d, id) => { const n = clone(d); delete n.profiles[id]; for (const s of n.scenes) if (s.profile?.id === id || s.worldParams) { delete s.profile; delete s.worldParams; } return n; }; // Create's profile-unpin
const pin = (d, id, v) => { const r = pinProfile(R, clone(d), { id, version: Number(v), sceneIds: yard(d) }); if (!r.ok) throw new Error(r.reason); return r.next; };
const keys = (d) => { const l = lowerProduction(clone(d), inv); if (!l.ok) throw new Error(l.reasons.join('; ')); const w = l.spec.worlds.find((x) => x.id === 'courtyard'); return { specKey: l.specKey, bakeKey: l.bakeKey, variant: w?.variant ?? null, clip: { from: +(w.t0 + 1).toFixed(2), to: +Math.min(w.t1, w.t0 + 5).toFixed(2) }, worldParams: d.scenes.find((s) => s.world === 'courtyard')?.worldParams ?? null }; };
async function clip(d, name, c, tag) {
  const yardScene = d.scenes.find((s) => s.world === 'courtyard' && s.profile && Object.keys(s.worldParams ?? {}).length);
  if (yardScene) { const v = ensureCourtyardVariant(yardScene); if (!v.ok) throw new Error(`${tag}: ${v.reason}`); }
  const s = startJob({ name, present: d }, 'clip', inv, c); if (!s.ok) throw new Error(`${tag}: ${(s.reasons ?? []).join('; ')}`);
  bindLive(name, () => d.revision);
  for (;;) { const j = jobFor(name); if (j && !j.running) break; await new Promise((r) => setTimeout(r, 2000)); }
  const src = `local/cf04/jobs/${name}/${s.jobId}/clip.mp4`; if (!existsSync(src)) throw new Error(`${tag}: ${jobFor(name)?.error}`);
  copyFileSync(src, `${OUT}/${tag}.mp4`); spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', '1.5', '-i', `${OUT}/${tag}.mp4`, '-frames:v', '1', `${OUT}/${tag}.png`]);
  return { jobId: s.jobId, sha256: createHash('sha256').update(readFileSync(`${OUT}/${tag}.mp4`)).digest('hex') };
}
async function diff(a, b) {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(`${OUT}/${f}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  let sum = 0, changed = 0; const n = x.data.length / 3;
  for (let i = 0; i < x.data.length; i += 3) { const d = (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2])) / 3; sum += d; if (d > 12) changed++; }
  return { meanAbsDiff: +(sum / n).toFixed(2), changedPixelsPct: +(100 * changed / n).toFixed(2) };
}

const v = getProfile(R, profile)?.versions.find((x) => x.version === Number(version));
if (!v || v.review !== 'approved' || !v.source) throw new Error('the profile version must be an approved Workshop projection');
const ev = { at: new Date().toISOString(), profile: { id: profile, version: v.version, source: v.source, params: v.params, label: 'TEST STORE approval (mechanical, engineering proof); not an owner approval' } };

// A: legacy pin -> opt-in upgrade (legacy pin kept, approved profile added) -> rollback (unpin, re-pin legacy)
const a0 = pin(load(A), 'f04f-garden', 1), a1 = pin(a0, profile, v.version), a2 = pin(unpin(a1, profile), 'f04f-garden', 1);
const ka0 = keys(a0), ka1 = keys(a1), ka2 = keys(a2);
ev.A = { production: A, legacy: ka0, upgraded: ka1, rolledBack: ka2, rollbackReproducesLegacy: ka2.specKey === ka0.specKey && ka2.bakeKey === ka0.bakeKey,
  unrelatedScenesUnchanged: JSON.stringify(a1.scenes.filter((s) => s.world !== 'courtyard')) === JSON.stringify(a0.scenes.filter((s) => s.world !== 'courtyard')) };
ev.A.before = await clip(a0, `wsp-${A}`.slice(0, 38), ka0.clip, 'A-before'); ev.A.after = await clip(a1, `wsp-${A}`.slice(0, 38), ka1.clip, 'A-after'); ev.A.diff = await diff('A-before', 'A-after');
// B: an independent production selects the approved profile fresh, built by Create's native compile (cf035-compile) and the video exporter
const b0 = load(B), b1 = pin(b0, profile, v.version), name = `c35-${B}`.slice(0, 36), npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
async function native(d, tag) {
  const c = await compileNative(clone(d), inv); if (!c.ok) throw new Error(`${tag}: ${JSON.stringify(c.reasons)}`);
  const ves = `${OUT}/${tag}.ves`; copyFileSync(`local/cf03/film/${name}-16x9.ves`, ves);
  const dir = JSON.parse(readFileSync(`local/cf03/film/${name}.direction.json`, 'utf8')), s = dir.scenes.find((x) => x.world === 'yard'), from = +(s.origin + 1).toFixed(2), to = +(s.origin + 4).toFixed(2);
  const surfaces = c.variants?.yard ? `local/cf03/garden-${c.variants.yard}` : 'local/cf03/garden';
  const r = spawnSync(npm, ['run', '-s', 'video', '--', ves, '--assets', 'local/cf03/assets', '--surfaces', surfaces, '--aspect', '16:9', '--renderer', 'gpu', '--no-captions', '--no-normalize', '--resolution', '720p', '--fps', '30', '--from', String(from), '--to', String(to), '--overwrite', '--out', `${OUT}/${tag}.mp4`], { encoding: 'utf8', shell: true });
  if (r.status !== 0) throw new Error(`${tag} render: ${(r.stdout + r.stderr).slice(-300)}`);
  spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', '1.5', '-i', `${OUT}/${tag}.mp4`, '-frames:v', '1', `${OUT}/${tag}.png`]);
  return { ves: createHash('sha256').update(readFileSync(ves)).digest('hex'), variant: c.variants?.yard ?? null, window: [from, to] };
}
ev.B = { production: B, path: 'Create native compile (cf035-compile) + video exporter, 720p', before: await native(b0, 'B-before'), after: await native(b1, 'B-after') };
ev.B.diff = await diff('B-before', 'B-after');
writeFileSync(`${OUT}/evidence.json`, JSON.stringify(ev, null, 1));
console.log(JSON.stringify({ A: { rollback: ev.A.rollbackReproducesLegacy, unrelated: ev.A.unrelatedScenesUnchanged, diff: ev.A.diff, variants: [ka0.variant, ka1.variant] }, B: { diff: ev.B.diff, variants: [ev.B.before.variant, ev.B.after.variant] } }));
process.exit(0);
