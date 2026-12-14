// Pack 03E review page generator: reads the real render records and ffprobe output next to it and writes local/3d-ecosystem/final/index.html.
// It states only what the files show; ratings, listening and device checks are NOT RUN unless a person records them elsewhere.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'local', '3d-ecosystem', 'final');
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const probe = (f) => { try { const o = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,duration', '-show_entries', 'format=size', join(DIR, f)], { encoding: 'utf8' })); const s = o.streams[0]; return `${s.width}x${s.height}, ${s.r_frame_rate} fps, ${Number(s.duration).toFixed(2)} s, ${s.nb_frames} frames, ${(o.format.size / 1e6).toFixed(1)} MB`; } catch { return 'ffprobe failed'; } };
const rec = (f) => { try { return JSON.parse(readFileSync(join(DIR, f), 'utf8')); } catch { return null; } };
const videos = [
  ['pro-spacer-bench-720p.mp4', 'Professional film (Blender 5.3 EEVEE): spacers, piston, parcel and book on the workshop bench. Approved assets only.', 'approved'],
  ['pro-spacer-bench-1080p.mp4', 'Same film at 1080p.', 'approved'],
  ['pro-spacer-bench-closer-matte-720p.mp4', 'After the typed patch "closer-matte" (scene 3 camera closer, bench roughness 0.82).', 'approved'],
  ['pro-spacer-bench-portrait-720p.mp4', 'Portrait 9:16 export of the same film.', 'approved'],
  ['articulation-PREVIEW-unapproved-720p.mp4', 'Skinned actor (Interact clip) and articulated toolbox lid. PREVIEW: the toolbox is quarantined, not approved.', 'preview'],
].filter(([f]) => existsSync(join(DIR, f)));
const rows = videos.map(([f, d, k]) => { const r = rec(`${f}.json`); return `<section><h3>${esc(f)} <small>${k === 'preview' ? 'PREVIEW, unapproved assets' : 'approved assets only'}</small></h3><p>${esc(d)}</p><video controls preload="metadata" src="${esc(f)}" width="640"></video><p class="m">ffprobe: ${esc(probe(f))}${r ? `<br>Backend ${esc(r.blender)} ${esc(r.engine)}; render ${r.renderSeconds} s; samples ${r.settings.samples}; look ${esc(r.settings.look)}; exposure ${r.settings.exposure}; HDRI ${r.settings.hdri}; metal maps ${r.settings.metalMaps}; audio: ${esc(r.audio ?? 'none')}` : ''}</p></section>`; }).join('\n');
const pngs = readdirSync(DIR).filter((f) => /^(still|cmp|ba)-.*\.png$/.test(f)).sort();
const imgs = pngs.map((f) => `<figure><img src="${esc(f)}" width="480" alt="${esc(f)}"><figcaption>${esc(f)}</figcaption></figure>`).join('\n');
writeFileSync(join(DIR, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Vession Pack 03 review</title><style>body{font:15px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}figure{display:inline-block;margin:.4rem}.m{color:#444;font-size:13px}small{color:#a40}</style>
<h1>Vession Pack 03: professional rendering review</h1>
<p><b>Status:</b> engineering output, EXPERIMENTAL. Nobody has watched these videos as the owner review; ffprobe numbers below are file facts, not a quality verdict. Listening, device and rating checks: NOT RUN. All videos are silent; native 2D labels and captions are not composited by the professional backend.</p>
<h2>Videos</h2>${rows}
<h2>Frames and comparisons</h2>${imgs}
<h2>How to open</h2><p>Open this file directly (file://) or run <code>npm run console</code> and use Create, Review, Rendering: Professional.</p>`);
console.log('wrote', join(DIR, 'index.html'));
