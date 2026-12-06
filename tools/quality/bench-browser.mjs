#!/usr/bin/env node
// Real-browser performance baseline for compiled lessons: load, first frame, frame pacing,
// seek latency, heap and DOM growth. Local only: serves loopback, reads the .ves files you name.
// Usage: node tools/quality/bench-browser.mjs <lesson.ves>... [--play-seconds N] [--seeks N] [--width W --height H] [--rate R]
// Headless Chromium here runs with --disable-gpu (software raster), so absolute FPS is a pessimistic
// floor, not a device figure. Use it to compare builds and to find scenes that blow the frame budget.
import { createReadStream, realpathSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { basename, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const v = Number(args[i + 1]);
  if (!Number.isFinite(v) || v <= 0) throw new Error(name + ' needs a positive number');
  args.splice(i, 2);
  return v;
};
const playSeconds = opt('--play-seconds', 10);
const seeks = opt('--seeks', 30);
const width = opt('--width', 1280);
const height = opt('--height', 800);
const rate = opt('--rate', 1);
const files = args.filter(a => !a.startsWith('--'));
if (files.length === 0) { process.stderr.write('Give at least one compiled .ves file.\n'); process.exit(2); }
const executable = findBrowser();
if (!executable) { process.stderr.write('Install Chrome or Edge, or set VESSION_BROWSER.\n'); process.exit(2); }

const lessons = new Map(files.map((f, i) => {
  const abs = realpathSync(resolve(f));
  if (relative(root, abs).startsWith('..')) throw new Error('Lesson must be inside the repository: ' + f);
  return ['/lesson-' + i + '.ves', abs];
}));

const page = `<!doctype html><meta charset="utf-8"><title>bench</title>
<script type="importmap">{"imports":{"katex":"/node_modules/katex/dist/katex.mjs",
"@vession/codec":"/packages/codec/dist/index.js","@vession/player":"/packages/player/dist/index.js",
"@vession/runtime":"/packages/runtime/dist/index.js","@vession/protocol":"/packages/protocol/dist/index.js"}}</script>
<div id="player"></div>`;

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.ves': 'application/octet-stream', '.json': 'application/json' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  if (path === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }).end(page); return; }
  let file = lessons.get(path) ?? null;
  if (!file && (path === '/node_modules/katex/dist/katex.mjs' || /^\/packages\/(protocol|codec|runtime|player)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.test(path))) {
    const abs = resolve(root, path.slice(1));
    if (!relative(root, abs).startsWith('..') && !relative(root, abs).split(sep).includes('..')) file = abs;
  }
  try {
    if (!file || !statSync(file).isFile()) throw new Error('nf');
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;

// Runs inside the page. Everything it measures is wall time from performance.now().
const measure = (url, playSeconds, seeks, rate) => `(async () => {
  const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  const raf = () => new Promise(r => requestAnimationFrame(r));
  const out = { errors: [] };
  window.addEventListener('error', e => out.errors.push(String(e.message)));
  const heap = () => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null;
  const { decodeLessonStrict } = await import('@vession/codec');
  const { mountPlayer, prepareLesson } = await import('@vession/player');
  const host = document.getElementById('player');
  host.addEventListener('error', e => out.errors.push(String(e.detail && e.detail.message)));
  const bytes = new Uint8Array(await (await fetch(${JSON.stringify(url)})).arrayBuffer());
  out.heapBeforeMb = heap();
  let t = performance.now();
  const lesson = decodeLessonStrict(bytes);
  await prepareLesson(lesson);
  out.decodeMs = +(performance.now() - t).toFixed(2);
  t = performance.now();
  const player = mountPlayer(host, lesson);
  await raf(); await raf();
  out.mountToFirstFrameMs = +(performance.now() - t).toFixed(2);
  out.domNodes = document.getElementsByTagName('*').length;
  const bar = host.querySelector('.vp-seek');
  const totalSec = bar ? Number(bar.max) / 10 : 0;
  out.lessonSeconds = totalSec;

  // Frame pacing while playing.
  if (${rate} !== 1 && player.setRate) player.setRate(${rate});
  player.play();
  const gaps = []; let last = performance.now(); const end = last + ${playSeconds} * 1000;
  while (performance.now() < end) { const n = await raf(); gaps.push(n - last); last = n; }
  player.pause();
  const g = gaps.slice(1);
  out.frames = g.length;
  out.frameMs = { p50: q(g, 0.5), p95: q(g, 0.95), p99: q(g, 0.99), max: q(g, 1) };
  out.fps = +(1000 / (g.reduce((a, b) => a + b, 0) / Math.max(1, g.length))).toFixed(1);
  out.over33ms = g.filter(x => x > 33.4).length;
  out.over50ms = g.filter(x => x > 50).length;

  // Seek latency: call to the frame after it resolves (so a redraw is included).
  const lat = []; let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < ${seeks}; i++) {
    const s = +(rnd() * Math.max(0, totalSec - 0.1)).toFixed(1);
    const a = performance.now(); await player.seek(s); await raf(); lat.push(performance.now() - a);
  }
  out.seekMs = { n: lat.length, p50: q(lat, 0.5), p95: q(lat, 0.95), max: q(lat, 1) };
  out.heapAfterMb = heap();
  out.domNodesAfter = document.getElementsByTagName('*').length;
  player.destroy();
  out.errors = out.errors.filter(Boolean);
  return JSON.stringify(out);
})()`;

const results = [];
const browser = new BrowserSession(executable);
try {
  await browser.start();
  await browser.resize(width, height);
  for (const [url, abs] of lessons) {
    await browser.navigate(origin + '/');
    const t0 = Date.now();
    await browser.evaluate('window.__bench = null; ' + measure(url, playSeconds, seeks, rate) + '.then(v => { window.__bench = v; }, e => { window.__bench = JSON.stringify({ errors: [String(e)] }); }); 0');
    const limit = Date.now() + (playSeconds + seeks * 2 + 120) * 1000;
    let raw = null;
    while (raw === null) {
      if (Date.now() > limit) throw new Error('Benchmark did not finish for ' + basename(abs));
      await new Promise(r => setTimeout(r, 1000));
      raw = await browser.evaluate('window.__bench');
    }
    const r = JSON.parse(raw);
    results.push({ lesson: basename(abs), bytes: statSync(abs).size, wallMs: Date.now() - t0, ...r });
  }
} finally {
  await browser.close();
  server.close();
}

const report = {
  note: 'Headless Chromium, software raster (--disable-gpu), loopback, no throttling. A pessimistic floor on one machine, not a device result. Touch, stylus and physical devices NOT RUN.',
  viewport: { width, height }, rate, playSeconds, seeks, results,
};
mkdirSync(resolve(root, 'reports'), { recursive: true });
const outFile = resolve(root, 'reports', 'bench-browser-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
writeFileSync(outFile, JSON.stringify(report, null, 2));
const row = (r) => [r.lesson.padEnd(34), String(r.lessonSeconds).padStart(5) + 's', ('mount ' + r.mountToFirstFrameMs + 'ms').padEnd(16),
  ('fps ' + r.fps).padEnd(9), ('p95 ' + r.frameMs.p95 + 'ms').padEnd(13), ('max ' + r.frameMs.max + 'ms').padEnd(13),
  ('>33ms ' + r.over33ms + '/' + r.frames).padEnd(14), ('seek p50/p95 ' + r.seekMs.p50 + '/' + r.seekMs.p95).padEnd(24),
  ('heap ' + r.heapBeforeMb + '->' + r.heapAfterMb + 'MB').padEnd(18), 'dom ' + r.domNodes + '->' + r.domNodesAfter,
  r.errors.length ? 'ERRORS ' + r.errors.length : ''].join('  ');
process.stdout.write(results.map(row).join('\n') + '\n\n' + report.note + '\nWritten: ' + outFile + '\n');
