// Advanced showcase proof: the real Console plays each exported bundle in headless Chrome/Edge, then seeks, plays, restarts and closes it.
// Needs: npm run build, the demonstration bundles, and `node apps/console/server.mjs` (VESSION_CONSOLE_PORT).
//   node tools/quality/ad-showcase-proof.mjs [--software] <bundle>...
// `--software` forces SwiftShader (software WebGL); without it the machine's GPU is used if the browser can reach it. The renderer string is
// printed so the two are never confused. Screenshots and results.json go to local/advanced-proof/<renderer>/. Not a device or human review.
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const software = process.argv.includes('--software');
if (software) {
  const original = cp.spawn;
  cp.spawn = (exe, args, o) => original(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o);
  syncBuiltinESMExports();
}
const { BrowserSession, findBrowser } = await import('../caretaker/dist/cdp.js');
const bundles = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const base = `http://127.0.0.1:${process.env.VESSION_CONSOLE_PORT ?? 4175}/`;
const out = `local/advanced-proof/${software ? 'software' : 'gpu'}`;
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const session = new BrowserSession(findBrowser(), { gpu: true });
await session.start();
await session.resize(1280, 860);
await session.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__events = []; window.__violations = [];
  for (const name of ['asseterror', 'error', 'coupledready']) document.addEventListener(name, (e) => window.__events.push([name, e.detail?.message ?? '', Math.round(performance.now())]), true);
  document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI));` });

const read = (code) => session.evaluate(code);
const seek = async (value) => {
  const started = Date.now();
  await read(`new Promise((done) => { const r = document.querySelector('.vp-seek'); r.value = '${value}'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); requestAnimationFrame(() => requestAnimationFrame(done)); })`);
  return Date.now() - started;
};
const click = (label) => read(`(() => { const b = [...document.querySelectorAll('#win-foot button')].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()`);

const results = [];
let renderer = '';
for (const bundle of bundles) {
  const row = { bundle };
  const started = Date.now();
  session.drainErrors();
  await session.navigate(`${base}?bundle=${bundle}`);
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) { ready = await read(`!!document.querySelector('.vp-seek')`); if (!ready) await sleep(250); }
  row.mountMs = Date.now() - started;
  if (!ready) {
    row.error = await read(`document.body.innerText.slice(0, 300)`);
    row.pageErrors = session.drainErrors();
    results.push(row); console.log(JSON.stringify(row));
    continue;
  }
  await sleep(3000);
  renderer ||= await read(`(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return g ? String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : 'no webgl'; })()`);
  const max = Number(await read(`document.querySelector('.vp-seek').max`));
  row.seekMax = max;
  row.timeLabel = await read(`document.querySelector('.vp-time')?.textContent ?? ''`);
  const seeks = [];
  for (const [i, at] of [0.04, 0.2, 0.4, 0.6, 0.8, 0.97].entries()) {
    seeks.push(await seek(Math.round(max * at)));
    await sleep(software ? 4000 : 2000);
    writeFileSync(`${out}/${bundle}-${i}.png`, await session.capture('png'));
  }
  row.seekMs = { median: seeks.sort((a, b) => a - b)[3], worst: seeks.at(-1) };
  // Play from near the start and count displayed frames for five seconds.
  await seek(Math.round(max * 0.02));
  await click('Play');
  await sleep(500);
  row.framesPerSecond = await read(`new Promise((done) => { let n = 0; const start = performance.now(); const tick = () => { n++; if (performance.now() - start < 5000) requestAnimationFrame(tick); else done(Math.round((n / (performance.now() - start)) * 10000) / 10); }; requestAnimationFrame(tick); })`);
  row.advanced = Number(await read(`document.querySelector('.vp-seek').value`)) > Math.round(max * 0.02);
  await click('Pause');
  await click('Restart');
  await sleep(500);
  row.restartValue = Number(await read(`document.querySelector('.vp-seek').value`));
  await click('Pause');
  row.liveSliders = await read(`document.querySelectorAll('.pc-live input').length`);
  row.heapMB = await read(`performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null`);
  row.modules = await read(`performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => /\\/(three\\.module|rapier\\.mjs|meshopt_decoder|basis_transcoder)|dist\\/(physics|world|coupling|cloth|particles|regions)\\/|gpu3d\\/dist\\/index/.test(p)).map((p) => p.split('/').slice(-2).join('/'))`);
  row.events = await read(`window.__events.slice(0, 12)`);
  row.violations = await read(`[...new Set(window.__violations)].slice(0, 6)`);
  // Teardown: closing the player window and unloading must raise nothing.
  await read(`document.getElementById('win-close')?.click()`);
  await sleep(500);
  row.pageErrors = session.drainErrors().slice(0, 6);
  results.push(row);
  console.log(JSON.stringify(row));
}
console.log(`renderer: ${renderer}`);
writeFileSync(`${out}/results.json`, `${JSON.stringify({ renderer, software, results }, null, 2)}\n`);
await session.close();
