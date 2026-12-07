// I09 live-cloth browser demonstration (real headless Chrome/Edge, software WebGL). Needs: npm run build, build-cloth-lesson.mjs, build-flag-lesson.mjs, demo on 4173.
//   node docs/amateur/examples/i09-cloth-browser.mjs   -> screenshots in local/i09/
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
// Software WebGL (SwiftShader) for machines with no usable GPU in headless mode: extra flags are appended to the review browser's launch only in this script.
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
mkdirSync('local/i09', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1800); };
const shot = async (name) => { const b = await s.screenshot(); writeFileSync(`local/i09/${name}.png`, b); return b; };

// ---- live cloth lesson ----
await s.navigate('http://127.0.0.1:4173/?lesson=cloth&clothProfile=desktop'); await sleep(2000); for (let i = 0; i < 20 && !(await ev('!!window.__loads')); i++) await sleep(1000);
const loads = await ev('({req: window.__loads.counters.requested, init: window.__loads.counters.initialized, mods: window.__loads.plan.modules, canvases: document.querySelectorAll("canvas").length, msg: document.getElementById("message").textContent})');
console.log('loads', JSON.stringify(loads));
check('cloth module requested once, deformation module never', loads.req.cloth === 1 && !loads.req.deformation, JSON.stringify(loads.req));
const info = await ev('window.__player.clothInfo(1)'); check('live cloth is bound with the pinned profile', info && info.profile === 'desktop' && info.resolution === 16, JSON.stringify(info));
// warm-up: the GPU renderer's adaptive quality settles over its first seconds (first-frame shadow/AA differences are not solver state), so capture after it
// a fixed 3D detail setting: at "High" the renderer changes resolution with speed, which is not playback state
await s.evaluate(`(()=>{const q=[...document.querySelectorAll("select")].find((x)=>[...x.options].some((o)=>o.textContent==="High"));q.value=[...q.options].find((o)=>o.textContent!=="High").value;q.dispatchEvent(new Event("change",{bubbles:true}));})()`);
await sleep(5000); for (const t of [0, 20, 40, 70, 90]) await seek(t);
await sleep(8000); // let the adaptive resolution settle
// The renderer lowers its resolution on a slow machine. Frames are only comparable at one resolution, so retake the set if it changes.
const width = () => s.evaluate('document.querySelector("canvas").width');
let shots, again, back, steady = false;
for (let attempt = 0; attempt < 4 && !steady; attempt++) {
  const at = await width(); shots = {}; const widths = [];
  for (const t of [0, 20, 40, 70, 90]) { await seek(t); shots[t] = await shot(`t${t}`); widths.push(await width()); }
  await seek(40); again = await shot('t40-again'); widths.push(await width()); await seek(0); back = await shot('t0-again'); widths.push(await width());
  steady = widths.every((w) => w === at);
}
check('captures were taken at one render resolution', steady, '');
const rect = await ev('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})()');
const d = (a, b) => diffFraction(a, b, 8, rect); const pct = (x) => (100 * x).toFixed(2) + ' %';
check('same tick after seeking around is identical', d(shots[40], again) < 0.0005, `t40 vs t40-again ${pct(d(shots[40], again))}`);
check('restart returns to the first frame', d(shots[0], back) < 0.0005, `t0 vs t0-after-restart ${pct(d(shots[0], back))}`);
check('different ticks differ (the cloth moves)', d(shots[0], shots[20]) > 0.01 && d(shots[20], shots[70]) > 0.01, `t0/t20 ${pct(d(shots[0], shots[20]))}, t20/t70 ${pct(d(shots[20], shots[70]))}`);
// student input: refused/accepted
await seek(10);
const ok1 = await ev('window.__player.setClothInput(1, "pin.l.on", 0)'); const bad1 = await ev('window.__player.setClothInput(1, "pin.l.pz", 0.5)');
check('listed input accepted, unlisted refused', ok1.ok === true && bad1.ok === false, JSON.stringify([ok1, bad1.reason]));
await s.evaluate(`document.querySelector('button[aria-label="Play lesson"]').click()`); await sleep(3000);
const ov = await ev('window.__player.clothInfo(1)'); check('student input is held while playing', ov.overrides.includes('pin.l.on'), JSON.stringify(ov.overrides));
await shot('student-release');
await s.evaluate(`[...document.querySelectorAll('button')].find((b)=>b.textContent==='Bar forward').click()`); await sleep(300);
console.log('status', await s.evaluate('document.getElementById("cloth-status").textContent'));
await seek(5); const cleared = await ev('window.__player.clothInfo(1)'); check('seeking back discards student input', cleared.overrides.length === 0, JSON.stringify(cleared.overrides));
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a'));

// ---- cached cloth: must not activate the live solver and must refuse live manipulation ----
await s.navigate('http://127.0.0.1:4173/?lesson=deform'); await sleep(5000);
const c = await ev('({req: window.__loads.counters.requested, mods: window.__loads.plan.modules, r: window.__player.setClothInput(1, "pin.l.on", 0), info: window.__player.clothInfo(1)})');
check('cached lesson: live-cloth module never requested', !c.req.cloth && !c.mods.includes('cloth'), JSON.stringify(c.req));
check('cached lesson: live manipulation refused with a reason', c.r.ok === false && /cached|recording/.test(c.r.reason) && c.info === null, JSON.stringify(c.r));
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a'));
await s.close();
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
