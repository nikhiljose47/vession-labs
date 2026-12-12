// CF04 job runner (child process, started only by cf04-job.mjs with a job directory it created). Fixed stages, fixed arguments:
//   bake (cached) -> compose -> compile -> [export]. Reads <job>/job.json written by trusted code; writes <job>/status.json after every stage.
// Usage: node cf04-run.mjs <jobDir> <preview|export>
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { bake } from './cf035-motion.mjs';
import { composeBaked, compileLesson, renderRange } from './cf035-assemble.mjs';
import { composeProduction } from '../../apps/site/production.mjs';
import { root } from './cf03-film.mjs';

const [jobArg, mode] = process.argv.slice(2);
const jobDir = resolve(jobArg);
if (!jobDir.startsWith(resolve(root('local/cf04/jobs')))) throw new Error('job directory outside local/cf04/jobs');
const job = JSON.parse(readFileSync(join(jobDir, 'job.json'), 'utf8'));
const fwd = (p) => p.split(String.fromCharCode(92)).join('/');
const rel = (p) => fwd(p).replace(fwd(resolve(root('.'))) + '/', '');
const status = (stage, extra = {}) => writeFileSync(join(jobDir, 'status.json'), JSON.stringify({ stage, at: new Date().toISOString(), mode, ...extra }));
try {
  const { spec } = job, cache = root(`local/cf04/cache/${job.bakeKey}`);
  const plan = structuredClone(spec.plan);
  for (const a of Object.values(plan.actors)) a.rig = root(`local/cf03/assets/${a.rigSha}`);
  let baked;
  if (existsSync(join(cache, 'objects.json'))) { status('bake', { cached: true }); baked = JSON.parse(await readFile(join(cache, 'objects.json'), 'utf8')); }
  else {
    status('bake', { cached: false, frames: Math.round(plan.seconds * 30) + 1 });
    const r = await bake(plan);
    mkdirSync(`${cache}.tmp`, { recursive: true });
    for (const [id, g] of Object.entries(r.glbs)) await writeFile(join(`${cache}.tmp`, `${id}.glb`), g);
    baked = { fps: r.fps, starts: Object.fromEntries(Object.entries(r.actors).map(([k, a]) => [k, a.clipStarts])), objects: Object.fromEntries(Object.entries(r.objects).map(([k, o]) => [k, { id: o.id, box: o.box, poses: o.poses.map((p) => ({ p: p.p.map((v) => +v.toFixed(4)), yaw: +p.yaw.toFixed(4) })) }])), metrics: r.metrics, baker: job.baker };
    await writeFile(join(`${cache}.tmp`, 'objects.json'), JSON.stringify(baked));
    renameSync(`${cache}.tmp`, cache);
  }
  status('compose');
  const glbs = Object.fromEntries(await Promise.all(Object.keys(spec.actors).map(async (k) => [k, await readFile(join(cache, `${k}.glb`))])));
  const made = await composeBaked({ id: spec.id, title: spec.title, bake: { glbs, objects: baked.objects, fps: baked.fps, starts: baked.starts }, actors: spec.actors, objects: spec.objects, worlds: spec.worlds, scenes: spec.scenes.map((s) => ({ id: s.id, world: s.world, shots: s.shots.map(([id, t0, t1, camera]) => ({ id, t0, t1, camera })) })) });
  for (const w of spec.worlds) for (const [actor, at] of Object.entries(w.show ?? {})) {
    const world = made.production.worlds.find((x) => x.id === w.key);
    world.motion.unshift({ tick: 0, op: 'SPATIAL_TRACK', id: actor, track: 'HIDE', duration: 0, params: [] }, { tick: Math.round((at - w.t0) * 10), op: 'SPATIAL_TRACK', id: actor, track: 'SHOW', duration: 0, params: [] });
  }
  const again = composeProduction(made.production);
  if (!again.ok) throw new Error(JSON.stringify(again.diagnostics).slice(0, 800));
  status('compile');
  const base = rel(join(jobDir, 'film'));
  await writeFile(root(`${base}.json`), JSON.stringify(again.lesson));
  await writeFile(root(`${base}.production.json`), JSON.stringify(made.production));
  compileLesson(base);
  if (mode === 'preview') { status('preview-ready', { film: base, metrics: baked.metrics, done: true }); process.exit(0); }
  status('export', { film: base });
  const out = join(jobDir, 'video.tmp.mp4');
  const r = renderRange(base, rel(out), { from: 0, to: spec.seconds, surfaces: 'local/cf02/surfaces' });
  if (!r.ok || !existsSync(out)) throw new Error(`export failed: ${r.log}`);
  renameSync(out, join(jobDir, 'video.mp4'));
  status('finished', { film: base, video: 'video.mp4', done: true, metrics: baked.metrics });
} catch (e) { status('failed', { error: String(e.message ?? e).slice(0, 700), done: true }); process.exit(1); }
