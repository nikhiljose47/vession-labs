// Pack 03B trusted Blender worker (experimental, opt-in). Renders a Vession render snapshot (vession.render-snapshot v1, from
// tools/assets/render-snapshot.mjs) with the CHECKED-IN importer tools/assets/blender/import_snapshot.py. No generic shell, no user/AI
// Python, no URLs: fixed argument array, --factory-startup, --disable-autoexec, offline. Frames go to a staging dir; the MP4 is
// encoded by ffmpeg from the PNGs and moved into place atomically, so a failed job never replaces an earlier result.
// Usage: node tools/assets/blender-render.mjs --snapshot f.json --assets dir --out dir --name n [--engine EEVEE|CYCLES] [--width 1280 --height 720 --fps 30]
//        [--look studio|indoor] [--surfaces dir] [--frames 0,15] (stills) [--samples 32] [--exposure 0] [--allow-unapproved]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const LIMITS = { maxWidth: 1920, maxHeight: 1920, maxFrames: 900, maxSeconds: 1800, maxSamples: 256, fpsMin: 12, fpsMax: 60 };
const BLENDERS = [process.env.VESSION_BLENDER, 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe', 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe'].filter(Boolean);
export const findBlender = () => BLENDERS.find((p) => existsSync(p)) ?? null;
const inside = (root, p) => { const r = relative(resolve(root), resolve(p)); return r !== '' && !r.startsWith('..') && !r.includes(':'); };

export function validateJob(o) {
  const errs = [];
  if (!existsSync(o.snapshot)) errs.push('snapshot file missing');
  let snap = null;
  try { snap = JSON.parse(readFileSync(o.snapshot, 'utf8')); } catch { errs.push('snapshot is not valid JSON'); }
  if (snap && (snap.schema !== 'vession.render-snapshot' || snap.version !== 1)) errs.push('snapshot schema/version is not vession.render-snapshot v1');
  if (snap && !snap.frames?.length) errs.push('snapshot has no frames');
  if (!(o.width >= 64 && o.width <= LIMITS.maxWidth && o.height >= 64 && o.height <= LIMITS.maxHeight)) errs.push(`size must be 64..${LIMITS.maxWidth} x 64..${LIMITS.maxHeight}`);
  if (!(o.fps >= LIMITS.fpsMin && o.fps <= LIMITS.fpsMax)) errs.push(`fps must be ${LIMITS.fpsMin}..${LIMITS.fpsMax}`);
  if (!(o.samples >= 1 && o.samples <= LIMITS.maxSamples)) errs.push(`samples must be 1..${LIMITS.maxSamples}`);
  if (!['EEVEE', 'CYCLES'].includes(o.engine)) errs.push('engine must be EEVEE or CYCLES');
  if (!['studio', 'indoor'].includes(o.look)) errs.push('look must be studio or indoor');
  if (!/^[a-z0-9][a-z0-9._-]{0,60}$/i.test(o.name)) errs.push('name must be a plain file name');
  if (snap) {
    const secs = (snap.source?.scenes ?? []).reduce((s, x) => s + x.durationTicks, 0) / 10, n = Math.round(secs * o.fps);
    if (!o.frames && n > LIMITS.maxFrames) errs.push(`${n} frames exceeds the limit ${LIMITS.maxFrames}`);
    o.count = o.frames ? o.frames.length : n;
    for (const a of snap.assets ?? []) { if (!a.resolved?.digestVerified) errs.push(`asset ${a.index} has no verified digest`); if (a.sha256 && !/^[0-9a-f]{64}$/.test(a.sha256)) errs.push(`asset ${a.index} digest is malformed`); else if (a.sha256 && !inside(o.assets, join(o.assets, a.sha256))) errs.push('asset path escapes the assets folder'); if (a.sha256 && !existsSync(join(o.assets, a.sha256))) errs.push(`asset file ${a.sha256.slice(0, 8)} missing`); if (!o.allowUnapproved && a.pinned?.state !== 'approved') errs.push(`asset ${a.index} is not approved (${a.pinned?.state ?? 'no pin'})`); }
  }
  return { errs, snap };
}

export async function runBlenderRender(o, onProgress = () => {}) {
  o = { engine: 'EEVEE', width: 1280, height: 720, fps: 30, look: 'studio', samples: 32, exposure: -0.3, keyEnergy: 12, hdriStrength: 0.3, ...o };
  const { errs, snap } = validateJob(o);
  if (errs.length) return { ok: false, stage: 'validate', errors: errs };
  const blender = findBlender();
  if (!blender) return { ok: false, stage: 'tool', errors: ['Blender not found (set VESSION_BLENDER to blender.exe)'] };
  const out = resolve(o.out), stage = join(out, `.staging-${o.name}-${process.pid}`);
  mkdirSync(stage, { recursive: true });
  if (o.surfaces) o.surfaces = resolve(o.surfaces);
  const surf = o.surfaces && existsSync(join(o.surfaces, 'surfaces.json')) ? JSON.parse(readFileSync(join(o.surfaces, 'surfaces.json'), 'utf8')) : null;
  const m = surf?.surfaces?.metal;
  const sizeM = Math.max(0.05, ...snap.frames[0].objects.filter((x) => x.generator === 12).map((x) => (x.params[1] ?? 1e6) / 1e6));
  const spec = { snapshot: snap, outDir: join(stage, 'png'), assetsDir: resolve(o.assets), width: o.width, height: o.height, fps: o.fps, engine: o.engine, samples: o.samples, look: o.look, exposure: o.exposure, frames: o.frames ?? null, allowUnapproved: !!o.allowUnapproved, sceneSizeM: Math.min(sizeM * 3, 6), keyEnergy: o.keyEnergy ?? 300,
    hdri: surf?.hdr ? join(o.surfaces, surf.hdr) : null, hdriStrength: o.hdriStrength ?? 1, surfaces: m ? { metres: m.metres, normal: m.normal && join(o.surfaces, m.normal), arm: m.roughness && join(o.surfaces, m.roughness) } : null };
  const specFile = join(stage, 'job.json'); writeFileSync(specFile, JSON.stringify(spec));
  const args = ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '3', '--python', join(HERE, 'blender', 'import_snapshot.py'), '--', specFile];
  const t0 = Date.now(); let log = '', done = 0, failMsg = null;
  const code = await new Promise((res) => {
    const p = spawn(blender, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA } });
    const timer = setTimeout(() => { failMsg = 'time limit'; p.kill(); }, LIMITS.maxSeconds * 1000);
    o.signal?.addEventListener('abort', () => { failMsg = 'cancelled'; p.kill(); });
    const eat = (d) => { const s = d.toString(); log += s; for (const l of s.split('\n')) { const mm = /^VESSION_FRAME (\d+) (\d+)/.exec(l); if (mm) { done++; onProgress({ stage: 'render', done, total: o.count }); } const f = /^VESSION_FAIL (.*)/.exec(l); if (f) failMsg = f[1]; } };
    p.stdout.on('data', eat); p.stderr.on('data', eat); p.on('close', (c) => { clearTimeout(timer); res(c); });
  });
  const renderSec = (Date.now() - t0) / 1000;
  const pngs = existsSync(join(stage, 'png')) ? readdirSync(join(stage, 'png')).filter((f) => f.endsWith('.png')).sort() : [];
  if (code !== 0 || failMsg || pngs.length !== o.count) { writeFileSync(join(stage, 'blender.log'), log); const keep = join(out, `${o.name}.FAILED.log`); mkdirSync(out, { recursive: true }); renameSync(join(stage, 'blender.log'), keep); rmSync(stage, { recursive: true, force: true }); return { ok: false, stage: 'render', errors: [failMsg ?? `Blender exited ${code}; ${pngs.length}/${o.count} frames`], log: keep }; }
  const worker = JSON.parse(readFileSync(join(stage, 'png', 'worker.json'), 'utf8'));
  const res = { ok: true, blender: worker.blender, engine: worker.engine, frames: pngs.length, renderSeconds: +renderSec.toFixed(1), settings: { width: o.width, height: o.height, fps: o.fps, samples: o.samples, look: o.look, exposure: o.exposure, hdri: !!spec.hdri, metalMaps: !!spec.surfaces }, fit: worker.fit, files: [] };
  if (o.frames && !o.video) { for (const f of pngs) { const dst = join(out, `${o.name}-${f}`); renameSync(join(stage, 'png', f), dst); res.files.push(dst); } }
  else {
    onProgress({ stage: 'encode', done: 0, total: 1 });
    execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-framerate', String(o.fps), '-start_number', String(o.frames ? o.frames[0] : 0), '-i', join(stage, 'png', 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'medium', '-movflags', '+faststart', join(stage, `${o.name}.mp4`)], { stdio: 'inherit' });
    const dst = join(out, `${o.name}.mp4`); renameSync(join(stage, `${o.name}.mp4`), dst); res.files.push(dst);
    renameSync(join(stage, 'png', `f${String(o.frames ? o.frames[0] : 0).padStart(5, '0')}.png`), join(out, `${o.name}-first.png`)); res.files.push(join(out, `${o.name}-first.png`));
  }
  writeFileSync(join(out, `${o.name}.render.json`), JSON.stringify({ ...res, snapshotSha: snap.source?.sha256, backend: 'blender' }, null, 1));
  rmSync(stage, { recursive: true, force: true });
  return res;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), g = (n, d) => { const i = a.indexOf(`--${n}`); return i < 0 ? d : a[i + 1]; };
  const o = { snapshot: g('snapshot'), assets: g('assets'), out: g('out'), name: g('name', 'render'), engine: g('engine', 'EEVEE'), width: +g('width', 1280), height: +g('height', 720), fps: +g('fps', 30), look: g('look', 'studio'), samples: +g('samples', 32), exposure: +g('exposure', -0.3), keyEnergy: +g('key', 12), hdriStrength: +g('hdri-strength', 0.3), surfaces: g('surfaces'), allowUnapproved: a.includes('--allow-unapproved'), frames: g('frames') ? g('frames').split(',').map(Number) : null, video: g('range') !== undefined };
  if (g('range')) { const [x, y] = g('range').split(',').map(Number); o.frames = Array.from({ length: Math.max(0, Math.round((y - x) * o.fps)) }, (_, i) => Math.round(x * o.fps) + i); }
  if (!o.snapshot || !o.assets || !o.out) { console.log('usage: blender-render.mjs --snapshot f --assets dir --out dir [--name n] [--engine EEVEE|CYCLES] [--frames 0,15]'); process.exit(1); }
  const r = await runBlenderRender(o, (p) => process.stdout.write(`\r${p.stage} ${p.done}/${p.total}   `));
  console.log('\n' + JSON.stringify(r, null, 1)); process.exit(r.ok ? 0 : 2);
}
