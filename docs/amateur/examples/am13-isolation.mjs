// AM13: (1) a pure 2D lesson never requests the GPU adapter, three.js, deform or world modules; (2) teardown of a 3D lesson disposes the adapter.
//   VESSION_DEMO_PORT=4180 node tools/quality/serve-demo.mjs   then   node docs/amateur/examples/am13-isolation.mjs [port]
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
const port = process.argv[2] ?? '4180'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const c = (n, v, d = '') => { console.log((v ? 'PASS ' : 'FAIL ') + n + (d ? ' - ' + d : '')); v ? pass++ : fail++; };
const info = `JSON.stringify({counters: window.__loads?.counters ?? null, plan: window.__loads.plan?.tiers ?? window.__loads.plan?.needs ?? null, res: performance.getEntriesByType('resource').map(e => e.name).filter(n => new RegExp('three.build|gpu3d|/three-controls[.]js|deform|.world.|SkeletonUtils|GLTFLoader').test(n)).map(n => n.split('/').slice(-3).join('/'))})`;
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
for (const [name, q] of [['2D fixture', '']]) {
  await s.navigate(`http://127.0.0.1:${port}/${q}`); await sleep(3500);
  const r = JSON.parse(await s.evaluate(info));
  const requested = Object.keys(r.counters?.requested ?? {}).length;
  c(`${name}: no optional module requested`, requested === 0 && r.res.length === 0, `requested=${JSON.stringify(r.counters.requested)} resources=${JSON.stringify(r.res)}`);
  c(`${name}: no canvas created`, (await s.evaluate('document.querySelectorAll("canvas").length')) === 0);
}
await s.navigate(`http://127.0.0.1:${port}/?lesson=combined`); await sleep(6000);
await s.evaluate(`window.__held = [...document.querySelectorAll('canvas')].map(c => ({ c, gl: c.getContext('webgl2') || c.getContext('webgl') }))`);
const before = JSON.parse(await s.evaluate(info));
c('3D lesson requests and initialises the adapter', (before.counters.requested.gpu3d ?? 0) >= 1 && (before.counters.initialized.gpu3d ?? 0) >= 1, JSON.stringify(before.counters));
await s.evaluate(`window.dispatchEvent(new Event('pagehide'))`); await sleep(1500);
const after = JSON.parse(await s.evaluate(info));
c('teardown disposes the adapter exactly once', (after.counters.disposed.gpu3d ?? 0) === 1, JSON.stringify(after.counters.disposed));
const held = JSON.parse(await s.evaluate(`JSON.stringify({ n: window.__held.length, lost: window.__held.map(h => h.gl ? h.gl.isContextLost() : 'n/a'), attached: window.__held.map(h => h.c.isConnected) })`));
c('the WebGL context is released and the canvas detached', held.n >= 1 && held.lost.every((x) => x === true) && held.attached.every((x) => x === false), JSON.stringify(held));
console.log(pass, 'pass', fail, 'fail'); await s.close(); process.exit(fail ? 1 : 0);
