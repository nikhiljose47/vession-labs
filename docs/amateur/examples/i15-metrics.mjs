// I15 per-bundle measurements in headless Chrome or Edge with software WebGL: cold load and transfer, seek latency, real playback frame gaps, replay from the
// start and teardown. The numbers describe one desktop with a software GPU, never a device. Needs the builders, then the demo server.
//   node docs/amateur/examples/i15-metrics.mjs <bundle>...      -> local/i15/metrics.json
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
const { decodeLessonStrict } = await import('../../../packages/codec/dist/index.js');
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';

const base = `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = []; let failed = 0;
for (const bundle of process.argv.slice(2)) {
  const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760); // a fresh profile per bundle keeps the load cold
  const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
  const seek = (t) => s.evaluate(`(async()=>{const a=performance.now();await window.__player.seek(${t});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-a;})()`).then(Number);
  const seconds = decodeLessonStrict(new Uint8Array(readFileSync(`local/audio/export/${bundle}/lesson.ves`))).scenes.reduce((n, x) => n + x.durationTicks, 0) / 10;
  const t0 = Date.now(); await s.navigate(`${base}/?bundle=${bundle}`);
  for (let i = 0; i < 100 && !(await ev('!!window.__player')); i++) await sleep(100);
  const coldMountMs = Date.now() - t0; await sleep(4000);
  const transferBytes = await ev('performance.getEntriesByType("resource").reduce((n, e) => n + e.transferSize, 0)');
  const rect = { x: 0, y: 0, w: 1100, h: 560 };
  const latency = []; for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) latency.push(await seek(seconds * f));
  await seek(2); await sleep(2500); const first = await s.screenshot();
  const frames = JSON.parse(await s.evaluate(`(async()=>{const d=[];window.__player.play();let last=performance.now();const end=last+5000;await new Promise(done=>{const f=(n)=>{d.push(n-last);last=n;n<end?requestAnimationFrame(f):done();};requestAnimationFrame(f);});window.__player.pause();d.sort((a,b)=>a-b);return JSON.stringify({frames:d.length,medianMs:d[d.length>>1],p95Ms:d[Math.floor(d.length*0.95)]});})()`));
  const moved = diffFraction(first, await s.screenshot(), 8, rect);
  await seek(seconds - 0.2); const replayMs = await seek(0); const restartMs = await seek(2); await sleep(2500);
  const repeat = diffFraction(first, await s.screenshot(), 8, rect);
  const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
  const heapBytes = await ev('performance.memory?.usedJSHeapSize ?? null');
  // AD20: what a cold visit actually fetched, so an optional engine that loads for a simple lesson is visible
  const modules = await ev('window.__loads?.plan.modules ?? []');
  const paths = await ev('performance.getEntriesByType("resource").map(e => new URL(e.name).pathname)');
  const fetched = [...new Set(paths.map((p) => /node_modules\/([^/]+)/.exec(p)?.[1] ?? /packages\/(gpu3d|runtime\/dist\/[a-z0-9]+)\//.exec(p)?.[1]).filter(Boolean))];
  const left = await ev('(()=>{window.__player.destroy();window.__loads?.selective.dispose();return {children:document.getElementById("player").childElementCount,canvases:document.querySelectorAll("canvas").length}})()');
  await s.close();
  latency.sort((a, b) => a - b);
  const ok = errors.length === 0 && moved > 0.001 && repeat < 0.01 && left.children === 0 && left.canvases === 0;
  if (!ok) failed++;
  const row = { bundle, ok, seconds, coldMountMs, transferBytes, seekMedianMs: Math.round(latency[2]), seekWorstMs: Math.round(latency.at(-1)), replayToStartMs: Math.round(replayMs), restartSeekMs: Math.round(restartMs), playback: frames, playbackChangedFraction: +moved.toFixed(4), repeatSeekDifference: +repeat.toFixed(4), heapBytes, errors: errors.slice(0, 3), left, modules, fetched };
  out.push(row); console.log(JSON.stringify(row));
}
mkdirSync('local/i15', { recursive: true });
writeFileSync('local/i15/metrics.json', JSON.stringify(out, null, 1) + '\n');
process.exit(failed ? 1 : 0);
