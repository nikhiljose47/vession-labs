// I15/I16 check of the integrated tour in a real headless Chrome or Edge with software WebGL: every scene, repeat seek, a stretch of real playback,
// load and seek timings, and teardown. The numbers describe this one desktop with a software GPU, never a device.
//   node lessons/catalog/build-intermediate-tour.mjs; node tools/quality/serve-demo.mjs (4173); node docs/amateur/examples/i16-tour-browser.mjs [browser.exe]
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';

const exe = process.argv[2] ?? findBrowser();
const label = /edge/i.test(exe) ? 'edge' : 'chrome';
const dir = `local/i16/tour-${label}`; mkdirSync(dir, { recursive: true });
const tour = JSON.parse(readFileSync('local/lessons/intermediate-tour.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const s = new BrowserSession(exe, { gpu: true }); await s.start(); await s.resize(1100, 760);
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const open = async () => {
  const t0 = Date.now(); await s.navigate(`http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/?bundle=intermediate-tour`);
  for (let i = 0; i < 100 && !(await ev('!!window.__player')); i++) await sleep(100);
  return Date.now() - t0;
};
const bytes = () => ev('performance.getEntriesByType("resource").reduce((n, e) => n + e.transferSize, 0)');
const seek = (t) => s.evaluate(`(async()=>{const a=performance.now();await window.__player.seek(${t});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-a;})()`);

const report = { browser: label, coldMountMs: await open() };
await sleep(5000); report.coldTransferBytes = await bytes();
const byId = new Map(tour.scenes.map((x) => [x.id, x]));
let at = 0; const starts = []; for (const id of tour.main) { starts.push([id, at, byId.get(id).durationTicks / 10]); at += byId.get(id).durationTicks / 10; }
const latency = []; const shots = new Map(); const rect = { x: 0, y: 0, w: 1100, h: 560 };
for (const [i, [id, start, length]] of starts.entries()) {
  latency.push(Number(await seek(start + length * 0.6))); await sleep(2500);
  const png = await s.screenshot(); shots.set(id, png); writeFileSync(`${dir}/${String(i + 1).padStart(2, '0')}-${id}.png`, png);
  const message = await ev('document.getElementById("message").textContent');
  if (!message.startsWith('Ready')) check(`scene ${id}`, false, message);
}
const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
check(`all ${starts.length} scenes seek and draw with no error`, errors.length === 0, errors.slice(0, 4).join(' | '));
const [id, start, length] = starts.find((x) => x[0].endsWith('-solve'));
await seek(start + length * 0.6); await sleep(2500);
const repeat = diffFraction(shots.get(id), await s.screenshot(), 8, rect);
check('a repeated seek gives the same picture', repeat < 0.005, `${(100 * repeat).toFixed(2)} % differs`);
await seek(start); const before = await s.screenshot();
const frames = JSON.parse(await s.evaluate(`(async()=>{const d=[];window.__player.play();let last=performance.now();const end=last+6000;await new Promise(done=>{const f=(n)=>{d.push(n-last);last=n;n<end?requestAnimationFrame(f):done();};requestAnimationFrame(f);});window.__player.pause();d.sort((a,b)=>a-b);return JSON.stringify({frames:d.length,medianMs:d[d.length>>1],p95Ms:d[Math.floor(d.length*0.95)]});})()`));
check('real playback advances the picture', diffFraction(before, await s.screenshot(), 8, rect) > 0.001, JSON.stringify(frames));
latency.sort((a, b) => a - b);
Object.assign(report, { scenes: starts.length, seconds: at, seekMedianMs: latency[latency.length >> 1], seekWorstMs: latency.at(-1), playback: frames, repeatSeekDifference: repeat,
  modules: await ev('window.__loads.plan.modules'), counters: await ev('window.__loads.counters'), heapBytes: await ev('performance.memory?.usedJSHeapSize ?? null'), errors });
const left = await ev('(()=>{window.__player.destroy();window.__loads.selective.dispose();const h=document.getElementById("player");return {children:h.childElementCount,canvases:document.querySelectorAll("canvas").length,counters:window.__loads.counters};})()');
report.teardown = left;
check('teardown leaves no player nodes or canvases', left.children === 0 && left.canvases === 0, JSON.stringify(left));
report.warmMountMs = await open(); await sleep(3000); report.warmTransferBytes = await bytes();
check('mounts again after teardown', (await ev('document.getElementById("message").textContent')).startsWith('Ready'));
await s.close();
writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify(report));
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
