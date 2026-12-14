// Pack 03 Create "Professional Blender" export job. Started by apps/console/server.mjs (export-video, backend 'blender') exactly like the native
// exporter: .ves -> render snapshot -> trusted Blender worker -> MP4 (atomic). Opt-in; never a silent fallback for the native export.
// Approval is re-checked live against IntelService (listExternalAssets); unapproved or unresolved essentials refuse the job.
// Usage: node tools/assets/blender-export.mjs <lesson.ves> --out file.mp4 [--assets dir] [--resolution 720p|1080p] [--aspect 16:9|9:16|1:1] [--fps 30] [--look studio|indoor] [--engine EEVEE|CYCLES] [--still sec] [--range a,b] [--allow-unapproved] [--stdin-cancel]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBlenderRender } from './blender-render.mjs';
import { listExternalAssets } from './external-library.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), g = (n, d) => { const i = a.indexOf(`--${n}`); return i < 0 ? d : a[i + 1]; };
const ves = a.find((x) => !x.startsWith('--') && x.endsWith('.ves')), out = g('out');
const die = (m) => { console.log(`PROFESSIONAL EXPORT REFUSED: ${m}`); process.exit(2); };
if (!ves || !out || !existsSync(ves)) die('a compiled .ves and --out are required');
const res = g('resolution', '720p'), aspect = g('aspect', '16:9'), fps = Number(g('fps', '30'));
const short = res === '1080p' ? 1080 : 720, long = res === '1080p' ? 1920 : 1280;
const [W, H] = aspect === '9:16' ? [short, long] : aspect === '1:1' ? [short, short] : [long, short];
const assets = resolve(g('assets', join(ROOT, 'local', '3d-ecosystem', 'assets')));
const work = join(ROOT, 'local', '3d-ecosystem', 'jobs', `job-${Date.now()}`); mkdirSync(work, { recursive: true });

console.log('stage 1/3: reading the lesson and the approved asset pins');
const listing = await listExternalAssets();
const pins = { pins: listing.filter((x) => x.sha256).map((x) => ({ assetId: x.assetId, revision: x.revision, sha256: x.sha256, state: x.selectable ? 'approved' : (x.state ?? 'unapproved') })) };
writeFileSync(join(work, 'pins.json'), JSON.stringify(pins));
try { execFileSync('node', [join(ROOT, 'tools/assets/render-snapshot.mjs'), ves, join(work, 'pins.json'), '--assets', assets, '--every', '1', '--out', join(work, 'snapshot.json')], { stdio: 'pipe' }); } catch (e) { die(`could not build the render snapshot: ${String(e.stderr || e.message).slice(0, 200)}`); }
const surf = join(ROOT, 'local', '3d-ecosystem', 'pack02b', 'material', 'surfaces');
const still = g('still') === undefined ? null : Math.max(0, Number(g('still')));
const range = g('range') ? g('range').split(',').map(Number) : null; // seconds a,b: a short excerpt (e.g. an articulation close-up)
const ac = new globalThis.AbortController();
if (a.includes('--stdin-cancel')) { process.stdin.on('data', (d) => { if (String(d).includes('cancel')) ac.abort(); }); process.stdin.on('end', () => {}); }
console.log('stage 2/3: rendering with Blender (opt-in professional backend)');
let last = -1;
const r = await runBlenderRender({ snapshot: join(work, 'snapshot.json'), assets, out: work, name: 'render', engine: g('engine', 'EEVEE'), width: W, height: H, fps, look: g('look', 'studio'), samples: Number(g('samples', '32')), surfaces: existsSync(surf) ? surf : null, allowUnapproved: a.includes('--allow-unapproved'), signal: ac.signal, frames: still !== null ? [Math.round(still * fps)] : range ? Array.from({ length: Math.round((range[1] - range[0]) * fps) }, (_, i) => Math.round(range[0] * fps) + i) : null, video: !!range, ...(still === null ? {} : { samples: Number(g('samples', '24')) }) },
  (p) => { if (p.stage === 'render' && p.done !== last && (p.done % 10 === 0 || p.done === p.total)) { last = p.done; console.log(`rendered ${p.done} of ${p.total} frames`); console.log(`progress ${Math.floor((100 * p.done) / p.total)}%`); } });
if (!r.ok) { console.log(`PROFESSIONAL EXPORT FAILED at ${r.stage}: ${r.errors.join('; ')}${r.log ? ` (log: ${r.log})` : ''}. Any earlier export was kept.`); process.exit(2); }
if (still !== null) { mkdirSync(dirname(resolve(out)), { recursive: true }); renameSync(r.files[0], resolve(out)); console.log(`DONE ${out} — one frame at ${still}s, ${W}x${H}, ${r.blender} ${r.engine}, ${r.renderSeconds}s`); process.exit(0); }
console.log('stage 3/3: saving');
mkdirSync(dirname(resolve(out)), { recursive: true });
const tmp = `${resolve(out)}.partial`; renameSync(join(work, 'render.mp4'), tmp); renameSync(tmp, resolve(out));
writeFileSync(`${resolve(out)}.json`, JSON.stringify({ backend: 'blender', blender: r.blender, engine: r.engine, frames: r.frames, renderSeconds: r.renderSeconds, settings: r.settings, audio: 'none (silent: the professional backend does not mix narration yet)', overlays: 'none (native 2D labels and captions are not composited yet)' }, null, 1));
rmSync(join(work, 'render-first.png'), { force: true });
console.log(`DONE ${out} â€” ${r.frames} frames, ${W}x${H} @${fps}, ${r.blender} ${r.engine}, ${r.renderSeconds}s render, silent, no native overlays`);
