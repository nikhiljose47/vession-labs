// CF04 job manager (local authoring server only; binds 127.0.0.1 with the rest of Create). One narrow typed operation:
//   startJob(project, 'preview' | 'export')  ->  validate -> resolve -> [bake -> compose -> compile] -> preview-ready -> [export] -> finished
// It never runs AI text: the child gets a job directory this module wrote from the lowered, validated production.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lowerProduction, digest, BAKER_VERSION } from './cf04-lower.mjs';
import { root } from './cf03-film.mjs';
import { routeOf, lowerMechanism, labelFor } from './cf04-route.mjs';

const ID = /^[a-z][a-z0-9-]{0,38}$/;
const jobs = new Map(); // projectId -> { id, revision, kind, child, status, ... }
const STAGES = ['validate', 'resolve', 'bake', 'compose', 'compile', 'preview-ready', 'export', 'finished'];

export function jobFor(id) { const j = jobs.get(id); return j ? publicView(j) : null; }
function publicView(j) {
  const st = j.running ? readStatus(j) : j.final ?? readStatus(j);
  return { project: j.project, revision: j.revision, kind: j.kind, jobId: j.id, running: j.running, stage: st.stage ?? j.stage, stages: STAGES, cached: st.cached ?? null, frames: st.frames ?? null, done: !j.running, ok: j.ok ?? null, error: st.error ?? j.error ?? null, diagnostics: j.diagnostics ?? null, previewFilm: j.film ?? st.film ?? null, video: j.video ?? null, bakeKey: j.bakeKey, metrics: st.metrics ?? null, audio: st.audio ?? null, part: st.part ?? null, parts: st.parts ?? null, startedAt: j.startedAt, note: 'Stages are real; no percentage or time estimate is shown because none is measured.' };
}
const readStatus = (j) => { try { return JSON.parse(readFileSync(join(j.dir, 'status.json'), 'utf8')); } catch { return { stage: j.stage }; } };

/** `current()` returns the live project revision so a stale job can never publish over a newer project. */
export function startJob(p, kind, inv, clip = null, aspect = '16:9') {
  const d = p.present;
  if (!ID.test(p.name) || !['preview', 'export', 'clip'].includes(kind)) return { ok: false, reasons: ['bad request'] };
  const live = jobs.get(p.name);
  if (live?.running) return { ok: false, reasons: [`A ${live.kind} job is already running for revision ${live.revision} (stage: ${readStatus(live).stage}). Cancel it or wait.`] };
  // capability routing: reuse an existing mechanism lesson, or lower to the character baker
  const rt = routeOf(d);
  const low = rt.route === 'invalid' ? { ok: false, reasons: rt.reasons } : rt.route === 'mechanism' ? lowerMechanism(d, rt.id) : lowerProduction(d, inv);
  if (low.ok && rt.route === 'character') low.spec.label = labelFor(d);
  if (!low.ok) { jobs.set(p.name, { project: p.name, revision: d.revision, kind, running: false, ok: false, stage: 'validate', diagnostics: low.reasons, id: 'none', startedAt: new Date().toISOString(), dir: '' }); return { ok: false, reasons: low.reasons }; }
  if (aspect === '9:16') { low.spec.aspect = '9:16'; low.specKey = digest({ k: low.specKey, aspect }); } // portrait export of the same film
  if (kind === 'clip') {
    const a = Number(clip?.from), b = Number(clip?.to);
    if (!(a >= 0 && b <= low.seconds && b - a >= 3 && b - a <= 30)) return { ok: false, reasons: [`A clip is 3-30 s inside the film (0-${low.seconds} s).`] };
    if (low.spec.plan) low.spec.plan.only = [a, b]; low.spec.clip = [a, b]; low.bakeKey = digest({ k: low.bakeKey, only: [a, b] }); low.specKey = digest({ k: low.specKey, clip: [a, b] });
  }
  const id = `${low.specKey}-r${d.revision}`;
  const dir = root(`local/cf04/jobs/${p.name}/${id}`);
  const keep = existsSync(join(dir, kind === 'export' ? 'video.mp4' : 'film.ves')) && kind === 'preview' ? true : false;
  if (!keep) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }
  writeFileSync(join(dir, 'job.json'), JSON.stringify({ spec: low.spec, bakeKey: low.bakeKey, baker: BAKER_VERSION, revision: d.revision, project: p.name }));
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ stage: 'resolve', mode: kind }));
  const j = { project: p.name, revision: d.revision, kind, id, dir, running: true, stage: 'resolve', bakeKey: low.bakeKey, startedAt: new Date().toISOString(), lowered: { windows: low.windows, roles: low.roles, seconds: low.seconds } };
  const child = spawn(process.execPath, ['lessons/catalog/cf04-run.mjs', dir, kind], { cwd: root('.'), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (b) => { log = (log + b).slice(-4000); }); child.stderr.on('data', (b) => { log = (log + b).slice(-4000); });
  j.child = child;
  child.on('close', (code) => {
    j.running = false; const st = readStatus(j);
    if (j.cancelled) { j.ok = false; j.error = 'Cancelled. Partial output discarded; the last successful preview is kept.'; rmSync(join(dir, 'video.tmp.mp4'), { force: true }); }
    else if (code === 0 && st.done && j.revision === j.liveRevision?.()) { j.ok = true; j.film = st.film; j.video = st.video ? `/api/c04/file?project=${p.name}&job=${id}&name=${st.video}` : null; }
    else if (code === 0 && st.done) { j.ok = false; j.error = 'The project changed while this job ran; the result was not published. Run it again.'; }
    else { j.ok = false; j.error = st.error ?? `runner exited with code ${code}: ${log.slice(-300)}`; }
    j.final = { ...st, stage: j.ok ? st.stage : st.stage === 'failed' ? st.stage : 'failed', error: j.error };
  });
  jobs.set(p.name, j);
  return { ok: true, jobId: id, bakeKey: low.bakeKey, cacheHit: existsSync(root(`local/cf04/cache/${low.bakeKey}/objects.json`)) };
}
export function bindLive(projectId, fn) { const j = jobs.get(projectId); if (j) j.liveRevision = fn; }
export function cancelJob(projectId) { const j = jobs.get(projectId); if (!j?.running) return false; j.cancelled = true; j.child.kill(); return true; }
/** Safe file lookup: project and job ids are validated, the name must be a fixed output. */
export function jobFile(project, job, name) {
  if (!ID.test(project ?? '') || !/^[a-f0-9]{16}-r\d{1,6}$/.test(job ?? '') || !['video.mp4', 'clip.mp4', 'film.ves', 'film.manifest.json'].includes(name)) return null;
  const f = join(root(`local/cf04/jobs/${project}/${job}`), name);
  return existsSync(f) ? f : null;
}
