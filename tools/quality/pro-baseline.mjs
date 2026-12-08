// Pro 0.1 baseline (PA01 P0): the real Console plays each bundle in headless Chrome/Edge and records what PA01 asks for.
//   per bundle: cold mount (fresh browser profile), warm mount (same session, second load), first rendered frame, seek latency (median, p95),
//   animation-frame time over a fixed playback interval (median, p95, frames over 33.3 ms), canvas size, heap and which heavy modules were fetched.
// Needs: npm run build, the bundles under local/audio/export/, and `node apps/console/server.mjs` (VESSION_CONSOLE_PORT, default 4175).
//   node tools/quality/pro-baseline.mjs [--software] [--seconds 30] [--width 1280 --height 720] <bundle>...
// The GPU string is printed and stored, so software and hardware figures are never mixed. Results: local/pro-baseline/<renderer>/results.json.
// Frame time is requestAnimationFrame spacing in the page: it includes the player's work on the main thread, not GPU completion. Not a device or human review.
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';

const software = process.argv.includes('--software');
if (software) {
  const original = cp.spawn;
  cp.spawn = (exe, args, o) => original(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o);
  syncBuiltinESMExports();
}
const opt = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const SECONDS = opt('--seconds', 30), WIDTH = opt('--width', 1280), HEIGHT = opt('--height', 720), DPR = opt('--dpr', 1);
// --shots 120,180: ticks to photograph twice (reached from the start and from near the end) and compare
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1].split(',').map(Number) : [];
const OUT = `local/pro-baseline/${software ? 'software' : 'gpu'}${process.argv.includes('--page') ? `-${process.argv[process.argv.indexOf('--page') + 1]}` : ''}`;
const bundles = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--seconds', '--width', '--height', '--dpr', '--shots', '--page'].includes(all[i - 1]));
/** Fraction of pixels whose largest channel difference exceeds 8 (of 255). */
const differ = async (a, b) => {
  const { default: sharp } = await import('sharp');
  const [x, y] = await Promise.all([a, b].map((p) => sharp(p).removeAlpha().raw().toBuffer()));
  if (x.length !== y.length) return 1;
  let n = 0; for (let i = 0; i < x.length; i += 3) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 8) n++;
  return +(n / (x.length / 3)).toFixed(5);
};
if (!bundles.length) throw new Error('usage: node tools/quality/pro-baseline.mjs [--software] [--seconds 30] <bundle>...');
const { BrowserSession, findBrowser } = await import('../caretaker/dist/cdp.js');
// --page demo: the plain player page (apps/demo via tools/quality/serve-demo.mjs, VESSION_DEMO_PORT), whose canvas fills the window; default: the Console
const DEMO = process.argv.includes('--page') && process.argv[process.argv.indexOf('--page') + 1] === 'demo';
const base = DEMO ? `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/` : `http://127.0.0.1:${process.env.VESSION_CONSOLE_PORT ?? 4175}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))].toFixed(2); };
const HEAVY = String.raw`/\/(three\.module|rapier\.mjs|meshopt_decoder|basis_transcoder)|dist\/(physics|world|coupling|cloth|particles|regions|spatial)\/|gpu3d\/dist\/index/`;

async function open() {
  const session = new BrowserSession(findBrowser(), { gpu: true });
  await session.start();
  await session.resize(WIDTH, HEIGHT, DPR);
  await session.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__events = []; window.__violations = [];
    for (const name of ['asseterror', 'error', 'coupledready']) document.addEventListener(name, (e) => window.__events.push([name, e.detail?.message ?? '', Math.round(performance.now())]), true);
    document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI));` });
  return session;
}

async function mount(session, bundle) {
  const read = (code) => session.evaluate(code);
  const started = Date.now();
  session.drainErrors();
  await session.navigate(`${base}?bundle=${bundle}`);
  let ready = false;
  for (let i = 0; i < 240 && !ready; i++) { ready = await read(`!!document.querySelector('.vp-seek')`); if (!ready) await sleep(125); }
  const mountMs = Date.now() - started;
  // first frame: the first animation frame after the player exists that shows a canvas with a non-zero size
  const firstFrameMs = ready ? Date.now() - started + Number(await read(`new Promise((done) => { const t0 = performance.now(); const f = () => { const c = document.querySelector('canvas'); if (c && c.width > 0) done(Math.round(performance.now() - t0)); else if (performance.now() - t0 > 10000) done(-1); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`)) : null;
  return { ready, mountMs, firstFrameMs };
}

async function measure(session, bundle, row) {
  const read = (code) => session.evaluate(code);
  const seek = async (value) => {
    const t = Date.now();
    await read(`new Promise((done) => { const r = document.querySelector('.vp-seek'); r.value = '${value}'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); requestAnimationFrame(() => requestAnimationFrame(done)); })`);
    return Date.now() - t;
  };
  // the player's own buttons, by accessible name ('Play lesson', 'Pause lesson', 'Restart lesson')
  const click = (label) => read(`(() => { const b = [...document.querySelectorAll('.vession-player button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent ?? '').trim().startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()`);
  await sleep(2500);
  row.renderer = await read(`(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return g ? String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : 'no webgl'; })()`);
  row.canvas = await read(`[...document.querySelectorAll('canvas')].filter((c) => c.width > 0).map((c) => c.width + 'x' + c.height)`);
  const max = Number(await read(`document.querySelector('.vp-seek').max`));
  row.seekMax = max;
  const seeks = [];
  for (const at of [0.1, 0.3, 0.5, 0.7, 0.9, 0.2, 0.6, 0.05]) { seeks.push(await seek(Math.round(max * at))); await sleep(600); }
  row.seekMs = { n: seeks.length, median: pct(seeks, 0.5), p95: pct(seeks, 0.95), worst: Math.max(...seeks) };
  // same-tick pictures reached from two different places (start, then near the end): live effects must agree after seek
  if (SHOTS.length) {
    row.shots = [];
    for (const tick of SHOTS.filter((t) => t <= max)) {
      const grab = async (from) => { await seek(from); await sleep(800); await seek(tick); await sleep(2500); return Buffer.from(await session.capture('png')); };
      const a = await grab(0), b = await grab(Math.round(max * 0.95));
      mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/${bundle}-t${tick}.png`, a);
      row.shots.push({ tick, file: `${OUT}/${bundle}-t${tick}.png`, differingPixels: await differ(a, b) });
    }
  }
  // fixed playback interval from the start; frame spacing from requestAnimationFrame
  await seek(0);
  row.playClicked = await click('Play lesson'); await sleep(300);
  // collected in the page and polled, so no single browser command outlives the CDP command timeout
  await read(`(() => { window.__frames = null; const d = []; let last = performance.now(); const end = last + ${SECONDS * 1000}; const f = (now) => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else window.__frames = d; }; requestAnimationFrame(f); return true; })()`);
  let frames = null;
  for (let i = 0; i < SECONDS + 30 && !frames; i++) { await sleep(1000); frames = await read(`window.__frames`); }
  if (!frames) throw new Error('frame sampling did not finish');
  row.playback = { seconds: SECONDS, frames: frames.length, fps: +(frames.length / SECONDS).toFixed(1), frameMs: { median: pct(frames, 0.5), p95: pct(frames, 0.95), worst: +Math.max(...frames).toFixed(1) }, over33ms: frames.filter((x) => x > 33.4).length };
  row.reachedTick = Number(await read(`document.querySelector('.vp-seek').value`));
  row.advanced = row.reachedTick > 0;
  await click('Pause lesson'); await click('Restart lesson'); await sleep(400);
  row.restartValue = Number(await read(`document.querySelector('.vp-seek').value`));
  await click('Pause lesson');
  row.heapMB = await read(`performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null`);
  row.modules = await read(`[...new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => ${HEAVY}.test(p)).map((p) => p.split('/').slice(-2).join('/')))]`);
  row.transferKB = await read(`Math.round(performance.getEntriesByType('resource').reduce((n, e) => n + (e.transferSize || 0), 0) / 1024)`);
  row.events = await read(`window.__events.slice(0, 8)`);
  row.violations = await read(`[...new Set(window.__violations)].slice(0, 6)`);
  await read(`document.getElementById('win-close')?.click()`);
  await sleep(400);
  row.pageErrors = session.drainErrors().slice(0, 6);
}

const results = [];
for (const bundle of bundles) {
  const row = { bundle };
  // cold: a fresh browser process and profile; warm: the same session loads the bundle again (HTTP and module caches populated)
  const session = await open();
  try {
    const cold = await mount(session, bundle);
    row.cold = { mountMs: cold.mountMs, firstFrameMs: cold.firstFrameMs };
    if (!cold.ready) { row.error = await session.evaluate(`document.body.innerText.slice(0, 300)`); row.pageErrors = session.drainErrors(); }
    else {
      await sleep(1500);
      const warm = await mount(session, bundle);
      row.warm = { mountMs: warm.mountMs, firstFrameMs: warm.firstFrameMs };
      await measure(session, bundle, row);
    }
  } finally { await session.close(); }
  results.push(row);
  console.log(JSON.stringify(row));
}
const renderer = results.find((r) => r.renderer)?.renderer ?? 'unknown';
const out = OUT;
mkdirSync(out, { recursive: true });
const setup = { page: DEMO ? 'demo' : 'console', date: new Date().toISOString(), node: process.version, os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model, memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), browser: findBrowser().split(/[\\/]/).pop(), renderer, software, viewport: `${WIDTH}x${HEIGHT}@${DPR}`, playbackSeconds: SECONDS };
writeFileSync(`${out}/results.json`, `${JSON.stringify({ setup, results }, null, 2)}\n`);
console.log(`renderer: ${renderer}\nwritten: ${out}/results.json`);
