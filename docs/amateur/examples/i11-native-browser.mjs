// I11 native coupling (ADR 0104) in a real headless Chrome/Edge with software WebGL. Needs: npm run build, node lessons/catalog/build-coupled-world-demo.mjs,
// and `node tools/quality/serve-demo.mjs`. Screenshots go to local/i11-native/. Tolerance, fixed before the run: replayed numbers must be IDENTICAL.
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
mkdirSync('local/i11-native', { recursive: true });
const base = `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/`;
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1500); };
const shot = async (name) => { const b = await s.screenshot(); writeFileSync(`local/i11-native/${name}.png`, b); return b; };
const open = async (query) => { await s.navigate(base + query); for (let i = 0; i < 30 && !(await ev('!!window.__player')); i++) await sleep(500); await sleep(4000); };
const rect = () => ev('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})()');
const WORLD = 'window.__player.coupling.world';
const numbers = (tick, cloth) => ev(`({w: ${WORLD}.at(${tick}), v: ${cloth ? `Array.from(${WORLD}.deformation.sample(2, ${tick}).positions)` : '[]'}})`);

for (const [name, cloth] of [['coupled-ab', false], ['coupled-ac', true], ['coupled-abc', true]]) {
  await open(`?bundle=${name}&clothProfile=desktop`);
  const loads = await ev('({req: window.__loads.counters.requested, errors: window.__assetErrors, ready: !!window.__player.coupling?.world})');
  check(`${name}: built from the lesson alone`, loads.ready && loads.errors.length === 0 && loads.req.coupling === 1 && !loads.req.rigid && (!!loads.req.cloth === cloth), JSON.stringify(loads));
  const shots = {}; for (const t of [0, 30, 55]) { await seek(t); shots[t] = await shot(`${name}-t${t}`); }
  await seek(30); const first = await numbers(30, cloth);
  await seek(55); await seek(0); await seek(30); const again = await numbers(30, cloth);
  check(`${name}: tick 30 identical after seeking around`, JSON.stringify(first) === JSON.stringify(again), `${Object.keys(first.w).length} world ids, ${first.v.length / 3} vertices`);
  const d = diffFraction(shots[0], shots[30], 8, await rect());
  check(`${name}: the picture moves`, d > 0.001, `${(100 * d).toFixed(2)} %`);
  const stats = await ev(`(()=>{const c=${WORLD}.world.coordinator; c.seek(0); let t=performance.now(); c.seek(55); const cold=performance.now()-t; t=performance.now(); c.seek(55); return {checkpoints:c.checkpointCount, snapshotBytes:JSON.stringify(c.exportState()).length, seek55Ms:Math.round(cold), error:${WORLD}.error}})()`);
  check(`${name}: bounded replay`, stats.checkpoints <= 64 && stats.error === null, JSON.stringify(stats));
  if (cloth) {
    await open(`?bundle=${name}&clothProfile=desktop`);
    await seek(55); const held = await numbers(55, true);
    await seek(10); const sent = await ev('[window.__player.setClothInput(2, "pin.l.on", 0), window.__player.setClothInput(2, "col.ball.px", 1)]');
    await seek(55); const released = await numbers(55, true);
    check(`${name}: listed input accepted, unlisted refused, later cloth changes`, sent[0].ok && !sent[1].ok && JSON.stringify(held.v) !== JSON.stringify(released.v), JSON.stringify(sent));
  }
}
await open('?bundle=coupled-abc&nolive');
const fallback = await ev('({req: window.__loads.counters.requested, errors: window.__assetErrors.map((e) => e.message)})');
await seek(0); const r0 = await shot('recorded-t0'); await seek(30); const r30 = await shot('recorded-t30');
check('without coupling support: recorded motion plays and the player says so', !fallback.req.coupling && fallback.errors.some((m) => /coupled/i.test(m)) && diffFraction(r0, r30, 8, await rect()) > 0.001, JSON.stringify(fallback));
for (const [query, label] of [['', '2D lesson'], ['?bundle=coupled-ab&nolive', 'host without the module'], ['?lesson=cloth', 'scripted cloth lesson']]) {
  await open(query);
  const req = await ev('window.__loads.counters.requested');
  const fetched = await ev('performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /dist\\/coupling\\/|world\\/coupling\\.js/.test(n))');
  check(`no coupling code for ${label}`, !req.coupling && fetched.length === 0, JSON.stringify({ req, fetched }));
}
// live valve and arm release (ADR 0104 amendment): particles read the coupled handle, the hand lets go, a host sets the angle
await open('?bundle=coupled-valve');
{
  await s.evaluate(`window.__released=[];document.addEventListener('couplingrelease',(e)=>window.__released.push(e.detail))`);
  const loads = await ev('({req: window.__loads.counters.requested, errors: window.__assetErrors, ready: !!window.__player.coupling?.world, inputs: window.__player.coupledInputs()})');
  check('coupled-valve: built with live particles', loads.ready && loads.errors.length === 0 && loads.req.particles === 1 && loads.inputs.length === 1, JSON.stringify(loads));
  const frames = {};
  for (const t of [5, 18, 24, 55]) { await seek(t); frames[t] = await shot(`valve-t${t}`); }
  const info = await ev('({released: window.__released, particles: window.__player.particleInfo(), error: window.__player.coupling.world.error})');
  check('coupled-valve: one release event, particles live', info.released.length === 1 && info.particles.active > 0 && !info.error, JSON.stringify(info));
  await seek(18); await seek(55);
  const again = await shot('valve-t55-again');
  check('coupled-valve: same picture after seeking back, release not repeated', diffFraction(frames[55], again) < 0.001 && (await ev('window.__released.length')) === 1, String(diffFraction(frames[55], again)));
  await seek(0); await seek(21);
  const set = await ev("[window.__player.setCoupledInput('handle.angle', -0.5), window.__player.setCoupledInput('handle.angle', 9)]");
  await seek(55);
  const held = await shot('valve-t55-held');
  const after = await ev("window.__player.coupling.world.releasesAt(55)");
  check('coupled-valve: host holds the angle within bounds, so the hand keeps the handle', set[0].ok && !set[1].ok && after.length === 0, JSON.stringify({ set, after }));
}
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a'));
await s.close();
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((x) => !x).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
