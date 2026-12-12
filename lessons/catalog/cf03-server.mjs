// CF03 review server (local only, 127.0.0.1): serves local/cf03 (review page, media, prompts), a native preview of the compiled
// lesson in the real Vession player, and the small JSON API behind the direction panel. No AI service is called; no network use.
//   node lessons/catalog/cf03-server.mjs [port]      then open http://127.0.0.1:4180/
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { extname, join, resolve, sep } from 'node:path';
import { buildFilm, filmTime, root, totalSeconds } from './cf03-film.mjs';
import { handleCreate } from './cf035-create.mjs';
import { buildPrompt, checkReply, commit, coverage, openProject, parseInstruction, proposeEdit, redo, saveProject, undo } from './cf03-direct.mjs';

const PORT = Number(process.argv[2] ?? 4180);
const SITE = resolve(root('local/cf03'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ves': 'application/octet-stream', '.zip': 'application/zip', '.wasm': 'application/wasm', '.hdr': 'application/octet-stream' };
const NAME = 'story';
let project = openProject(NAME);
let exportState = { running: false, text: 'No export started from this page.' };

function send(res, code, type, body) { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); }
const json = (res, code, v) => send(res, code, 'application/json', JSON.stringify(v));
const readBody = (req) => new Promise((ok, fail) => { const c = []; let n = 0; req.on('data', (b) => { n += b.length; if (n > 64_000) { fail(new Error('too large')); req.destroy(); } else c.push(b); }); req.on('end', () => ok(Buffer.concat(c).toString())); });

async function rebuild() {
  await buildFilm(project.present, 'local/cf03/film', NAME);
  for (const tag of ['16x9', '9x16']) {
    const l = `local/cf03/film/${NAME}-${tag}`;
    const r = spawnSync('node', ['tools/build/dist/cli.js', 'compile', `${l}.json`, '--out', `${l}.ves`, '--manifest', `${l}.manifest.json`], { cwd: root('.'), encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`compile failed: ${(r.stdout + r.stderr).slice(-600)}`);
  }
}
function state() {
  const d = project.present;
  const packed = JSON.parse(readFileSync(root('local/cf02/packed.json'), 'utf8')), yard = JSON.parse(readFileSync(root('local/cf03/yard.json'), 'utf8'));
  return {
    title: d.title, revision: d.revision, seconds: totalSeconds(d), goal: d.goal, resolution: d.resolution, holds: d.holds ?? [], canUndo: project.past.length > 0, canRedo: project.future.length > 0,
    scenes: d.scenes.map((s) => ({ id: s.id, world: s.world, purpose: s.purpose, shots: s.shots.map((h) => ({ id: h.id, framing: h.framing, subject: h.subject, phase: h.phase, start: +filmTime(d, h.source[0]).toFixed(2), end: +filmTime(d, h.source[1]).toFixed(2), purpose: h.purpose })) })),
    cues: d.sound.cues.map((c) => ({ id: c.id, at: +filmTime(d, c.at).toFixed(2), action: c.action })), coverage: coverage(d, packed, yard), log: project.log.slice(-8),
  };
}

const importMap = () => {
  const h = readFileSync(root('tools/video/page.mjs'), 'utf8');
  const i = h.indexOf('<script type="importmap">');
  return h.slice(i, h.indexOf('</script>', i) + 9);
};
function nativePage(film, profile) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CF03 native preview</title>
<style>body{margin:0;font:16px/1.4 system-ui,sans-serif;background:#111;color:#eee}header{padding:8px 16px;background:#1b1b1b;display:flex;gap:16px;align-items:center;flex-wrap:wrap}a{color:#9cf}#player{max-width:1280px;margin:0 auto}#msg{padding:8px 16px;color:#fc9}.vession-player{background:#fff;color:#111}</style>
${importMap()}
<header><b>Native preview</b> (the Vession player, drawn live; not the MP4) <a href="/">Back to review</a> <a href="?film=${film}&profile=garden">garden look</a> <a href="?film=${film}&profile=flat">flat (painted) look</a> <span id="state"></span></header><div id="msg"></div><div id="player"></div>
<script type="module">
import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer, prepareLesson } from '@vession/player';
const msg = document.getElementById('msg');
window.addEventListener('error', (e) => { msg.textContent = 'Error: ' + e.message; });
window.addEventListener('unhandledrejection', (e) => { msg.textContent = 'Error: ' + e.reason; });
const film = ${JSON.stringify(film)}, profile = ${JSON.stringify(profile)};
const bytes = new Uint8Array(await (await fetch('/film/' + film + '.ves?' + Date.now())).arrayBuffer());
const lesson = decodeLessonStrict(bytes);
await prepareLesson(lesson);
const asset = async (id) => { const r = await fetch('/asset/' + film + '/' + id); if (!r.ok) throw new Error('missing asset ' + id); return new Uint8Array(await r.arrayBuffer()); };
const loadGpu = async () => {
  const mod = await import('@vession/gpu3d');
  const realism = await mod.loadRealism(async (file) => { const r = await fetch('/surfaces/' + profile + '/' + file); if (!r.ok) throw new Error('missing surface file ' + file); return r.arrayBuffer(); });
  class Native { constructor(host, options) { return new mod.GpuSpatialRenderer(host, { ...options, maxPixelRatio: 1.5, lighting: 'studio', realism }); } }
  return { gpuAvailable: mod.gpuAvailable, GpuSpatialRenderer: Native };
};
const host = document.getElementById('player');
host.addEventListener('error', (e) => { msg.textContent = e.detail?.message ?? 'player error'; });
host.addEventListener('asseterror', (e) => { msg.textContent = e.detail?.message ?? 'asset error'; });
const player = mountPlayer(host, lesson, { reducedMotion: false, resolveImageAsset: asset, resolveModelAsset: asset, resolveAudioAsset: asset, loadGpu,
  loadDeform: () => import('@vession/runtime/deform'), loadCloth: () => import('@vession/runtime/cloth'), loadParticles: () => import('@vession/runtime/particles'), loadCoupling: () => import('@vession/runtime/coupling') });
window.__cf03 = player;
document.getElementById('state').textContent = lesson.scenes.length + ' native scenes, ' + lesson.assets.length + ' assets';
</script>`;
}

const SURF = new Proxy({ garden: 'local/cf03/garden', flat: 'local/cf02/flat', street: 'local/cf02/surfaces' }, { get: (t, k) => t[k] ?? (/^garden-[a-z0-9]{1,30}$/.test(String(k)) ? `local/cf03/${String(k)}` : undefined) });
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = decodeURIComponent(url.pathname);
    if (p === '/create' || p === '/create/' || p.startsWith('/api/c35/') || p.startsWith('/api/c04/')) { if (await handleCreate(req, res, url, { json, send, readBody })) return; }
    if (req.method === 'POST' || p.startsWith('/api/')) {
      if (req.method === 'GET' && p === '/api/state') return json(res, 200, state());
      if (req.method === 'GET' && p === '/api/export') return json(res, 200, exportState);
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
      let body = {};
      try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return json(res, 400, { error: 'bad json' }); }
      const d = project.present;
      if (p === '/api/prompt') {
        if (!['A', 'B'].includes(body.stage)) return json(res, 400, { error: 'stage must be A or B' });
        const ids = Array.isArray(body.scenes) ? body.scenes : body.scene ? [body.scene] : [];
        if (body.stage === 'B' && (!ids.length || ids.some((x) => !d.scenes.some((s) => s.id === x)))) return json(res, 400, { error: 'choose one or more existing scenes' });
        return json(res, 200, { text: buildPrompt(d, { stage: body.stage, sceneIds: ids, notes: body.notes }), revision: d.revision, targetIds: body.stage === 'A' ? d.scenes.map((s) => s.id) : ids });
      }
      if (p === '/api/check' || p === '/api/apply') {
        const r = checkReply(d, body.text, { stage: body.stage, targetIds: body.targetIds });
        if (!r.ok || p === '/api/check') return json(res, 200, { ok: r.ok, diagnostics: r.diagnostics, preview: r.preview ?? null });
        project = commit(project, r.next, `external reply (stage ${r.stage})`);
        saveProject(project); await rebuild();
        return json(res, 200, { ok: true, applied: true, preview: r.preview, state: state() });
      }
      if (p === '/api/edit' || p === '/api/edit/apply') {
        const parsed = body.edit ? { ok: true, edit: body.edit } : parseInstruction(d, body.instruction);
        if (!parsed.ok) return json(res, 200, { ok: false, reason: parsed.reason });
        const e = proposeEdit(d, parsed.edit);
        if (!e.ok) return json(res, 200, { ok: false, reason: e.reason });
        if (p === '/api/edit') return json(res, 200, { ok: true, edit: parsed.edit, notes: e.notes, consequences: e.consequences, untouched: e.untouched });
        project = commit(project, e.next, `${parsed.edit.type}: ${body.instruction ?? ''}`.slice(0, 200));
        saveProject(project); await rebuild();
        return json(res, 200, { ok: true, applied: true, notes: e.notes, consequences: e.consequences, state: state() });
      }
      if (p === '/api/undo' || p === '/api/redo') { project = p === '/api/undo' ? undo(project) : redo(project); saveProject(project); await rebuild(); return json(res, 200, { ok: true, state: state() }); }
      if (p === '/api/reopen') { project = openProject(NAME); await rebuild(); return json(res, 200, { ok: true, state: state() }); }
      if (p === '/api/export') {
        if (exportState.running) return json(res, 200, { ok: false, reason: 'An export is already running.' });
        exportState = { running: true, text: 'Exporting 1080p (this takes several minutes)…' };
        const c = spawn('node', ['lessons/catalog/cf03-export.mjs', NAME, `local/cf03/film/${NAME}.direction.json`, body.tag === '9x16' ? '9x16' : '16x9'], { cwd: root('.') });
        let log = ''; c.stdout.on('data', (b) => { log += b; }); c.stderr.on('data', (b) => { log += b; });
        c.on('close', (code) => { exportState = { running: false, text: code === 0 ? `Done.\n${log.slice(-600)}` : `Failed (exit ${code}).\n${log.slice(-800)}` }; });
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'unknown endpoint' });
    }
    if (p === '/native.html') return send(res, 200, MIME['.html'], nativePage(/^[a-z0-9-]{1,40}$/.test(url.searchParams.get('film') ?? '') ? url.searchParams.get('film') : 'story-16x9', SURF[url.searchParams.get('profile') ?? 'garden'] ? url.searchParams.get('profile') ?? 'garden' : 'garden'));
    const a = /^\/asset\/([a-z0-9-]{1,40})\/(\d+)$/.exec(p);
    if (a) {
      const m = JSON.parse(readFileSync(root(`local/cf03/film/${a[1]}.manifest.json`), 'utf8'));
      const e = m.assets.find((x) => x.id === Number(a[2]));
      const f = e && root(`local/cf03/assets/${e.sha256}`);
      return f && /^[0-9a-f]{64}$/.test(e.sha256) && existsSync(f) ? send(res, 200, 'application/octet-stream', readFileSync(f)) : send(res, 404, 'text/plain', 'no');
    }
    const sf = /^\/surfaces\/(garden(?:-[a-z0-9]{1,30})?|flat|street)\/([A-Za-z0-9_-]{1,60}\.(?:json|hdr|jpg|png))$/.exec(p);
    if (sf) { const f = join(root(SURF[sf[1]]), sf[2]); return existsSync(f) ? send(res, 200, 'application/octet-stream', readFileSync(f)) : send(res, 404, 'text/plain', 'no'); }
    if (/^\/(packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js|node_modules\/(katex\/dist\/katex\.mjs|@dimforge\/rapier3d-deterministic-compat\/dist\/rapier\.mjs|meshoptimizer\/meshopt_decoder\.module\.js|three\/(build|examples\/jsm)\/[A-Za-z0-9_./-]+\.(js|wasm)))$/.test(p)) {
      const f = resolve(root('.'), p.slice(1));
      if (!f.startsWith(resolve(root('.')) + sep) || !existsSync(f)) return send(res, 404, 'text/plain', 'no');
      res.writeHead(200, { 'Content-Type': p.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
      return createReadStream(f).pipe(res);
    }
    // the review site: only files under local/cf03, never the hashed asset folder listing or sources
    const rel = p === '/' ? 'index.html' : p.slice(1);
    if (/^(src|assets|maya|story|project)\//.test(rel) || rel.includes('..')) return send(res, 404, 'text/plain', 'no');
    const f = resolve(SITE, rel);
    if (!f.startsWith(SITE + sep) || !existsSync(f) || !statSync(f).isFile()) return send(res, 404, 'text/plain', 'not found');
    const size = statSync(f).size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    const type = MIME[extname(f)] ?? 'application/octet-stream';
    if (range) {
      const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      return createReadStream(f, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    createReadStream(f).pipe(res);
  } catch (e) { json(res, 500, { error: String(e?.message ?? e).slice(0, 400) }); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`CF03 review: http://127.0.0.1:${PORT}/`));
