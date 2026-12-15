// Sequence-wise film runner (experimental). A long film is a list of SEQUENCES, each its own compiled lesson (.ves) rendered by an existing
// exporter (tools/video/export.mjs or tools/assets/blender-export.mjs) as its own job. This runner adds only what a long film needs:
//   * state on disk (local/film/<filmId>/state.json): each sequence is pending | rendering | done | failed, bound to the digest of what it
//     was rendered from, so a stopped or crashed run RESUMES and a changed sequence alone is rendered again;
//   * redo: named sequences are rendered again without touching the others;
//   * checks that make the parts one film: same size / frame rate / codec for every part, same asset digest for the same asset id,
//     and the story's exit state of one sequence equal to the entry state of the next (warnings, never silent);
//   * assembly: video joined without re-encoding; audio of every part cut to its exact video length, joined as PCM and encoded once,
//     so sound stays on its picture across joins; the result is measured against the sum of its parts.
// Usage: node tools/film/film-run.mjs <local/film/<filmId>/spec.json> [--assemble-only]      (spec is written by apps/console/server.mjs)
// Progress lines on stdout: "sequence i/N ...", "progress P%". Writing `cancel` to stdin stops cleanly (resume later).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALLOWED = ['tools/video/export.mjs', 'tools/assets/blender-export.mjs'].map((p) => resolve(ROOT, p));
const FFMPEG = process.env.VESSION_FFMPEG || process.env.FFMPEG || 'ffmpeg', FFPROBE = process.env.VESSION_FFPROBE || FFMPEG.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') || 'ffprobe';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fileSha = (f) => sha(readFileSync(f));
const atomicJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.tmp`, JSON.stringify(v, null, 1)); renameSync(`${f}.tmp`, f); };

export function probe(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,duration,nb_frames:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed for ${file}: ${(r.stderr || r.error?.message || '').slice(0, 200)}`);
  const j = JSON.parse(r.stdout), v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error(`${file} has no video stream`);
  const [n, d] = v.r_frame_rate.split('/').map(Number);
  return { width: v.width, height: v.height, fps: +(n / (d || 1)).toFixed(3), codec: v.codec_name, pixFmt: v.pix_fmt, seconds: Number(v.duration ?? j.format.duration), frames: v.nb_frames ? Number(v.nb_frames) : null, audio: a ? { codec: a.codec_name } : null };
}

/** Cross-sequence continuity: facts the parts must share. Returns { errors, warnings }; errors stop assembly, warnings are shown. */
export function continuity(spec, state) {
  const errors = [], warnings = [], seqs = spec.sequences, probes = seqs.map((s) => state.sequences[s.id]?.probe).filter(Boolean);
  if (probes.length > 1) {
    const k = (p) => `${p.width}x${p.height}@${p.fps} ${p.codec} ${p.pixFmt}`, first = k(probes[0]);
    for (const [i, s] of seqs.entries()) { const p = state.sequences[s.id]?.probe; if (p && k(p) !== first) errors.push(`${s.id} is ${k(p)} but the film is ${first}; render it again with the film's settings.`); if (!p && state.sequences[s.id]?.state === 'done') errors.push(`${s.id} has no measurement`); void i; }
  }
  const seen = {}; // same asset id (a character, an object) must be the same bytes in every sequence it appears in: identity across sequences
  for (const s of seqs) for (const [id, h] of Object.entries(s.assets ?? {})) { if (seen[id] && seen[id].sha !== h) errors.push(`asset ${id} differs between ${seen[id].seq} and ${s.id}: the same character or object must be the same file.`); seen[id] ??= { sha: h, seq: s.id }; }
  const looks = new Set(seqs.map((s) => s.look).filter(Boolean)); if (looks.size > 1) warnings.push(`lighting/look differs between sequences (${[...looks].join(', ')})`);
  for (let i = 1; i < seqs.length; i++) { // object states: what the story says is true at the end of one sequence and the start of the next
    const out = seqs[i - 1].carry?.exit, inn = seqs[i].carry?.enter; if (!out || !inn) continue;
    for (const key of Object.keys(inn)) if (key in out && out[key] !== inn[key]) warnings.push(`${seqs[i - 1].id} ends with ${key}=${out[key]} but ${seqs[i].id} starts with ${key}=${inn[key]}`);
  }
  return { errors, warnings };
}

const filmDir = (spec) => join(ROOT, 'local', 'film', spec.filmId);
const stateFile = (spec) => join(filmDir(spec), 'state.json');
export function loadState(spec) {
  try { const s = JSON.parse(readFileSync(stateFile(spec), 'utf8')); if (s.schema === 'vession.film-state' && s.filmId === spec.filmId) return s; } catch { /* first run */ }
  return { schema: 'vession.film-state', version: 1, filmId: spec.filmId, title: spec.title, sequences: {}, assembled: null, warnings: [] };
}
/** The identity of what a sequence is rendered from: its lesson bytes and the exact job arguments (not the output path). */
export const inputKey = (seq) => sha(JSON.stringify([seq.inputSha256, seq.args.map((a) => String(a))])).slice(0, 24);

export function validateSpec(spec) {
  const bad = [];
  if (spec?.schema !== 'vession.film-spec' || spec.version !== 1) bad.push('not a film spec');
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(spec?.filmId ?? '')) bad.push('bad film id');
  if (!Array.isArray(spec?.sequences) || !spec.sequences.length || spec.sequences.length > 200) bad.push('1-200 sequences required');
  const ids = new Set();
  for (const s of spec?.sequences ?? []) {
    if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(s.id ?? '') || ids.has(s.id)) bad.push(`bad or repeated sequence id ${s.id}`); ids.add(s.id);
    if (!ALLOWED.includes(resolve(String(s.args?.[0] ?? '')))) bad.push(`${s.id}: exporter not allowed`);
    if (!/^[0-9a-f]{64}$/.test(s.inputSha256 ?? '')) bad.push(`${s.id}: lesson digest missing`);
    if (!(s.seconds > 0)) bad.push(`${s.id}: seconds missing`);
  }
  if (!/^local\/video\/[A-Za-z0-9_-]{1,120}\.mp4$/.test(spec?.out ?? '')) bad.push('output must be local/video/<name>.mp4');
  return bad;
}

export async function runFilm(spec, { assembleOnly = false, log = (s) => console.log(s), onChildInput = null } = {}) {
  const bad = validateSpec(spec); if (bad.length) return { ok: false, errors: bad };
  const state = loadState(spec), dir = filmDir(spec), seqDir = join(dir, 'seq'); mkdirSync(seqDir, { recursive: true });
  const redo = new Set(spec.redo ?? []), total = spec.sequences.reduce((n, s) => n + s.seconds, 0), save = () => { state.updatedAt = new Date().toISOString(); atomicJson(stateFile(spec), state); };
  let cancelled = false, child = null;
  if (onChildInput) onChildInput(() => { cancelled = true; try { child?.stdin.write('cancel\n'); } catch { /* ended */ } });
  const reusable = (s) => { const r = state.sequences[s.id]; return r?.state === 'done' && r.key === inputKey(s) && !redo.has(s.id) && existsSync(r.file) && statSync(r.file).size === r.bytes; };
  let doneSeconds = 0;
  for (const s of spec.sequences) if (reusable(s)) doneSeconds += s.seconds;
  log(`film ${spec.filmId}: ${spec.sequences.length} sequences, ${Math.round(total)} s; ${spec.sequences.filter(reusable).length} already done and kept`);
  log(`progress ${Math.floor((100 * doneSeconds) / total)}%`);
  if (!assembleOnly) for (const [i, s] of spec.sequences.entries()) {
    if (cancelled) break;
    if (reusable(s)) { log(`sequence ${i + 1}/${spec.sequences.length} ${s.label ?? s.id}: kept (unchanged)`); continue; }
    const key = inputKey(s), out = join(seqDir, `${s.id}-${key.slice(0, 10)}.mp4`), part = join(seqDir, `${s.id}-${key.slice(0, 10)}.part.mp4`); // the exporter wants an .mp4 name; renamed to `out` only when complete
    rmSync(part, { force: true });
    const rec = state.sequences[s.id] = { id: s.id, state: 'rendering', key, startedAt: new Date().toISOString(), attempts: (state.sequences[s.id]?.attempts ?? 0) + 1 }; save();
    log(`sequence ${i + 1}/${spec.sequences.length} ${s.label ?? s.id}: rendering ${Math.round(s.seconds)} s`);
    const t0 = Date.now(); let tail = '';
    const code = await new Promise((res) => {
      child = spawn(process.execPath, [...s.args, '--out', part.split('\\').join('/'),...(s.args.includes('--stdin-cancel') ? [] : ['--stdin-cancel'])], { cwd: ROOT, windowsHide: true, env: process.env });
      child.stdin.on('error', () => {});
      const eat = (d) => { const t = d.toString(); tail = (tail + t).slice(-1500); for (const m of t.matchAll(/progress\s+(\d+)%/g)) log(`progress ${Math.min(99, Math.floor((100 * (doneSeconds + (s.seconds * Number(m[1])) / 100)) / total))}%`); };
      child.stdout.on('data', eat); child.stderr.on('data', eat); child.on('error', () => res(2)); child.on('close', (c) => res(c ?? 1));
    });
    child = null;
    const made = existsSync(part) ? part : null;
    if (code !== 0 || !made || statSync(made).size < 1000) {
      rmSync(part, { force: true }); Object.assign(rec, { state: cancelled ? 'pending' : 'failed', error: cancelled ? 'stopped by you; it will start again from the beginning of this sequence' : (tail.split('\n').map((l) => l.trim()).filter((l) => l && !/^progress/.test(l)).pop() ?? `exporter exited ${code}`).slice(0, 300), exitCode: code }); save();
      if (cancelled) break;
      log(`sequence ${s.id} FAILED: ${rec.error}`); continue;
    }
    renameSync(made, out);
    let pr; try { pr = probe(out); } catch (e) { Object.assign(rec, { state: 'failed', error: e.message }); save(); continue; }
    if (Math.abs(pr.seconds - s.seconds) > Math.max(1, s.seconds * 0.02)) log(`warning: ${s.id} is ${pr.seconds.toFixed(2)} s, planned ${s.seconds} s`);
    Object.assign(rec, { state: 'done', file: out, bytes: statSync(out).size, sha256: fileSha(out), probe: pr, seconds: pr.seconds, renderSeconds: +((Date.now() - t0) / 1000).toFixed(1), finishedAt: new Date().toISOString(), error: null }); save();
    doneSeconds += s.seconds; log(`progress ${Math.floor((100 * doneSeconds) / total)}%`);
  }
  state.warnings = []; const c = continuity(spec, state); state.warnings = c.warnings; save();
  const notDone = spec.sequences.filter((s) => state.sequences[s.id]?.state !== 'done');
  if (cancelled) return { ok: false, paused: true, errors: ['Stopped. Finished sequences are kept; start again to continue.'], state };
  if (notDone.length) return { ok: false, errors: notDone.map((s) => `${s.id}: ${state.sequences[s.id]?.error ?? 'not rendered'}`), state };
  if (c.errors.length) return { ok: false, errors: c.errors, state };
  return assemble(spec, state, save, log);
}

export function assemble(spec, state, save, log) {
  const dir = filmDir(spec), files = spec.sequences.map((s) => state.sequences[s.id]);
  const withAudio = files.filter((f) => f.probe.audio).length;
  const out = resolve(ROOT, spec.out), part = `${out}.partial`; mkdirSync(dirname(out), { recursive: true });
  const fwd = (p) => p.split('\\').join('/'), concat = join(dir, 'concat.txt');
  log('assembling: joining the sequences');
  writeFileSync(concat, files.map((f) => `file '${fwd(f.file)}'`).join('\n'));
  const args = ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', concat];
  if (withAudio) {
    // every part's sound, cut or padded to the exact length of its own picture, joined as PCM, encoded once: no gap or drift at a join
    const wavs = files.map((f, i) => { const w = join(dir, `a${i}.wav`), r = spawnSync(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-i', f.file, '-vn', '-map', '0:a:0?', '-af', `aresample=48000,apad=whole_dur=${f.probe.seconds.toFixed(6)}`, '-t', f.probe.seconds.toFixed(6), '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', w], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`audio of ${f.id} failed: ${r.stderr.slice(0, 200)}`); return w; });
    const lst = join(dir, 'audio.txt'); writeFileSync(lst, wavs.map((w) => `file '${fwd(w)}'`).join('\n'));
    const joined = join(dir, 'audio.wav'), r = spawnSync(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c:a', 'pcm_s16le', joined], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`audio join failed: ${r.stderr.slice(0, 200)}`);
    args.push('-i', joined, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
    // no -shortest: the sound is already padded to the exact length of the parts, and -shortest clipped the last picture frame of the film
    for (const w of wavs) rmSync(w, { force: true });
  } else args.push('-c:v', 'copy');
  args.push('-movflags', '+faststart', '-f', 'mp4', part);
  const j = spawnSync(FFMPEG, args, { encoding: 'utf8' });
  if (j.status !== 0 || !existsSync(part)) { rmSync(part, { force: true }); return { ok: false, errors: [`join failed: ${(j.stderr || j.error?.message || '').slice(0, 300)}`], state }; }
  const pr = probe(part), want = files.reduce((n, f) => n + f.probe.seconds, 0), tol = 2 / (files[0].probe.fps || 30);
  if (Math.abs(pr.seconds - want) > tol + 0.05) { rmSync(part, { force: true }); return { ok: false, errors: [`the joined film is ${pr.seconds.toFixed(2)} s but its parts add up to ${want.toFixed(2)} s`], state }; }
  const wantFrames = files.every((f) => f.probe.frames != null) ? files.reduce((n, f) => n + f.probe.frames, 0) : null;
  if (wantFrames != null && pr.frames != null && pr.frames !== wantFrames) { rmSync(part, { force: true }); return { ok: false, errors: [`the joined film has ${pr.frames} frames but its parts have ${wantFrames}: a join must never drop or add a frame`], state }; }
  renameSync(part, out); for (const t of ['concat.txt', 'audio.txt', 'audio.wav']) rmSync(join(dir, t), { force: true });
  state.assembled = { file: spec.out, bytes: statSync(out).size, sha256: fileSha(out), seconds: pr.seconds, partsSeconds: want, audio: !!pr.audio, audioParts: withAudio, probe: pr, at: new Date().toISOString() }; save();
  log(`progress 100%`); log(`DONE ${spec.out} - ${pr.seconds.toFixed(2)} s, ${spec.sequences.length} sequences, ${pr.audio ? `sound from ${withAudio} sequences` : 'no sound track'}`);
  return { ok: true, state };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [specArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const specPath = resolve(specArg ?? '');
  if (!specArg || !specPath.startsWith(resolve(ROOT, 'local', 'film')) || !existsSync(specPath)) { console.log('FILM REFUSED: a spec under local/film is required'); process.exit(1); }
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  let stop = () => {}; process.stdin.on('data', (d) => { if (String(d).includes('cancel')) stop(); }); process.stdin.on('end', () => {});
  const r = await runFilm(spec, { assembleOnly: process.argv.includes('--assemble-only'), onChildInput: (fn) => { stop = fn; } });
  if (!r.ok) { console.log(`FILM ${r.paused ? 'PAUSED' : 'FAILED'}: ${r.errors.join(' | ')}`); process.exit(r.paused ? 3 : 2); }
  process.exit(0);
}
