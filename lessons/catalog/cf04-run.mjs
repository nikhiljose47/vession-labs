// CF04 job runner (child process, started only by cf04-job.mjs with a job directory it created). Fixed stages, fixed arguments:
//   bake (cached) -> compose -> compile -> [export]. Reads <job>/job.json written by trusted code; writes <job>/status.json after every stage.
// Usage: node cf04-run.mjs <jobDir> <preview|export>
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { bake } from './cf035-motion.mjs';
import { composeBaked, compileLesson, renderRange } from './cf035-assemble.mjs';
import { composeProduction } from '../../apps/site/production.mjs';
import { root } from './cf03-film.mjs';
import { MECHANISMS, addLabel } from './cf04-route.mjs';
import { RATE, levelTo, mix, narrationCues, sha256, wavBytes } from './cf03-soundtrack.mjs';

const FFMPEG = process.env.FFMPEG || (process.env.USERPROFILE && existsSync(`${process.env.USERPROFILE}/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe`) ? `${process.env.USERPROFILE}/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe` : 'ffmpeg');
const [jobArg, mode] = process.argv.slice(2);
const jobDir = resolve(jobArg);
if (!jobDir.startsWith(resolve(root('local/cf04/jobs')))) throw new Error('job directory outside local/cf04/jobs');
const job = JSON.parse(readFileSync(join(jobDir, 'job.json'), 'utf8'));
const fwd = (p) => p.split(String.fromCharCode(92)).join('/');
const rel = (p) => fwd(p).replace(fwd(resolve(root('.'))) + '/', '');
const status = (stage, extra = {}) => writeFileSync(join(jobDir, 'status.json'), JSON.stringify({ stage, at: new Date().toISOString(), mode, ...extra }));
try {
  const { spec } = job, cache = root(`local/cf04/cache/${job.bakeKey}`);
  let again, baked;
  if (spec.route === 'mechanism') {
    // capability routing: the existing mechanism lesson is reused unchanged (no bake, no compose); only the label and sound are added
    status('resolve', { reused: spec.mechanism });
    again = { lesson: JSON.parse(await readFile(root(`${MECHANISMS[spec.mechanism].lesson}.json`), 'utf8')) };
    baked = { events: {}, metrics: null };
  } else ({ again, baked } = await characterFilm());
  addLabel(again.lesson, spec.label);
  await finish(spec, again, baked);
} catch (e) { status('failed', { error: String(e.message ?? e).slice(0, 700), done: true }); process.exit(1); }

async function characterFilm() {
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
    baked = { fps: r.fps, starts: Object.fromEntries(Object.entries(r.actors).map(([k, a]) => [k, a.clipStarts])), objects: Object.fromEntries(Object.entries(r.objects).map(([k, o]) => [k, { id: o.id, box: o.box, poses: o.poses.map((p) => ({ p: p.p.map((v) => +v.toFixed(4)), yaw: +p.yaw.toFixed(4), ...(p.pitch ? { pitch: +p.pitch.toFixed(4) } : {}) })) }])), metrics: r.metrics, baker: job.baker, events: Object.fromEntries(Object.entries(r.actors).map(([k, a]) => [k, a.events ?? []])) };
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
  await writeFile(join(jobDir, 'film.production.json'), JSON.stringify(made.production));
  return { again, baked };
}

async function finish(spec, again, baked) {
  // recorded sound (CC0 sources already in the library), placed on baked/authored events; what has no recording yet is listed, never faked
  let audio = null;
  const snd = spec.sound, SRC = (id) => root(`local/cf03/src/fs/${id}-hq.mp3`);
  // footsteps: one recorded step per baked foot contact, by the surface of the world it falls in (room: wooden floor, garden:
  // gravel); the street has no pavement recording yet, so its steps are listed as pending, never faked with another surface
  const SURF = { room: { src: '536770', slices: [1.0, 2.1, 3.2, 4.3, 5.4, 6.5] }, courtyard: { src: '856190', slices: [0.6, 1.6, 2.6, 3.6, 4.6, 5.6] }, garden: { src: '856190', slices: [0.6, 1.6, 2.6, 3.6, 4.6, 5.6] } };
  let sounded = 0;
  if (snd) for (const [actor, evs] of Object.entries(baked.events ?? {})) for (const [i, e] of evs.entries()) {
    if (e.kind !== 'footstep') continue;
    const w = spec.worlds.find((x) => e.t >= x.t0 && e.t < x.t1 && x.actors.includes(actor)); if (!w) continue;
    const S = SURF[w.id];
    if (!S) { if (!snd.pending.some((p) => p.kind === 'steps' && p.world === w.id)) snd.pending.push({ kind: 'steps', world: w.id, need: `recorded footsteps on the ${w.id} surface (CC0)` }); continue; }
    snd.cues.push({ id: `step-${actor}-${i}`, src: S.src, from: S.slices[i % S.slices.length], len: 0.45, at: e.t, level: -24, align: 'peak' }); sounded++;
  }
  if (snd && (snd.beds.length || snd.cues.length)) {
    const m = levelTo(mix({ seconds: spec.seconds, beds: snd.beds.map((b) => ({ file: SRC(b.src), level: b.level + 33, start: b.start, end: Math.min(spec.seconds, b.end), fadeIn: b.fadeIn, fadeOut: b.fadeOut })), cues: snd.cues.map((c) => ({ id: c.id, file: SRC(c.src), from: c.from, len: c.len, at: c.at, level: c.level, align: c.align })), duck: [] }), -16);
    const les = again.lesson;
    // the mix is split at scene boundaries into parts under the format's per-asset audio cap (10 MB = about 150 s of 16-bit
    // mono at RATE); each scene's cue plays its own part from the scene's offset inside it
    let st = 0; const list = les.scenes.map((x) => { const q = { id: x.id, startTick: st, durationTicks: x.durationTicks }; st += x.durationTicks; return q; });
    const parts = []; for (const q of list) { const cur = parts.at(-1); if (cur && (q.startTick + q.durationTicks - cur.from) / 10 <= 140) cur.scenes.push(q); else parts.push({ from: q.startTick, scenes: [q] }); }
    les.narration = [];
    for (const [k, part] of parts.entries()) {
      const to = part.scenes.at(-1).startTick + part.scenes.at(-1).durationTicks, id = parts.length === 1 ? 'film-sound' : `film-sound-${k + 1}`;
      // AAC in MP4 (a player-supported type): a long film's sound stays far below the lesson's total asset budget
      const wav = wavBytes(m.samples.slice(Math.round(part.from / 10 * RATE), Math.round(to / 10 * RATE))), tmpW = join(jobDir, `${id}.wav`), tmpA = join(jobDir, `${id}.m4a`);
      await writeFile(tmpW, wav);
      const enc = spawnSync(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-i', tmpW, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', tmpA], { encoding: 'utf8' });
      if (enc.status !== 0 || !existsSync(tmpA)) throw new Error(`sound encode failed: ${(enc.stderr || '').slice(0, 200)}`);
      const aac = readFileSync(tmpA), sha = sha256(aac); rmSync(tmpW, { force: true }); rmSync(tmpA, { force: true });
      await writeFile(root(`local/cf03/assets/${sha}`), aac);
      les.assets.push({ id, kind: 2, sha256: sha, sizeBytes: aac.length, mime: 'audio/mp4', width: 0, height: 0, durationTicks: to - part.from, alt: 'Recorded ambience and handling sounds (CC0), mixed' });
      les.narration.push(...narrationCues(id, part.scenes.map((q) => ({ ...q, startTick: q.startTick - part.from }))));
    }
    les.narration = les.narration.map((c, i) => ({ ...c, id: `snd${i + 1}` }));
    les.scenes.forEach((x, i) => x.events.unshift({ tick: 0, op: 'NARRATE', cue: `snd${i + 1}` }));
    const steps = Object.values(baked.events ?? {}).flat().filter((e) => e.kind === 'footstep').length;
    audio = { beds: snd.beds.length, cues: snd.cues.length, loudnessLufs: m.loudnessLufs, peakDbfs: +(20 * Math.log10(m.peak)).toFixed(1), pending: [...new Set(snd.pending.map((p) => p.need))], footstepContacts: steps, footstepsSounded: sounded };
  }
  status('compile', { audio });
  const base = rel(join(jobDir, 'film'));
  await writeFile(root(`${base}.json`), JSON.stringify(again.lesson));
  compileLesson(base);
  if (mode === 'preview') { status('preview-ready', { film: base, metrics: baked.metrics, audio, done: true }); process.exit(0); }
  status('export', { film: base });
  const out = join(jobDir, 'video.tmp.mp4');
  // each world needs its own picture profile, so the film is rendered per world and joined (video is copied, not re-encoded)
  const PROFILE = { room: 'local/cf02/flat', courtyard: 'local/cf03/garden', street: 'local/cf02/surfaces' };
  const parts = [];
  const [c0, c1] = spec.clip ?? [0, spec.seconds];
  for (const [i, w] of spec.worlds.entries()) {
    const f0 = Math.max(w.t0, c0), f1 = Math.min(w.t1, c1, spec.seconds - 0.01); if (f1 - f0 < 0.5) continue; // the player measures the film end with float error: never ask past it
    const part = join(jobDir, `part${i}.mp4`);
    status('export', { film: base, part: i + 1, parts: spec.worlds.length });
    // only one video export runs on this machine (another job, possibly another person's, may hold the lock): wait for it instead of failing
    const LOCK = root('local/video/.export.lock');
    for (let w = 0; w < 120 && existsSync(LOCK); w++) { try { process.kill(Number(readFileSync(LOCK, 'utf8')), 0); } catch { break; } status('export', { film: base, part: i + 1, parts: spec.worlds.length, waiting: 'another video export is running' }); await new Promise((ok) => setTimeout(ok, 15000)); }
    // the lock can be taken between the check above and the exporter's start: wait and retry instead of failing
    let r; for (let k = 0; k < 120; k++) { r = renderRange(base, rel(part), { from: f0, to: f1, aspect: spec.aspect ?? '16:9', surfaces: w.surfaces ?? (w.variant ? `local/cf03/garden-${w.variant}` : PROFILE[w.id]) }); if (!/another video export is running/.test(r.log)) break; status('export', { film: base, part: i + 1, parts: spec.worlds.length, waiting: 'another video export is running' }); await new Promise((ok) => setTimeout(ok, 15000)); }
    if (!r.ok || !existsSync(part)) throw new Error(`export of ${w.id} failed: ${r.log}`);
    parts.push(part);
  }
  if (parts.length === 1) renameSync(parts[0], out);
  else {
    const list = join(jobDir, 'parts.txt');
    writeFileSync(list, parts.map((q) => `file '${q.split(String.fromCharCode(92)).join('/')}'`).join(String.fromCharCode(10)));
    const j = spawnSync(FFMPEG, ['-nostdin', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { encoding: 'utf8' });
    if (j.status !== 0 || !existsSync(out)) throw new Error(`join failed: ${(j.stderr || j.error?.message || '').slice(0, 300)}`);
    for (const q of parts) rmSync(q, { force: true });
  }
  renameSync(out, join(jobDir, spec.clip ? 'clip.mp4' : 'video.mp4'));
  status('finished', { film: base, video: spec.clip ? 'clip.mp4' : 'video.mp4', done: true, metrics: baked.metrics, audio });
}
