// I11 coupled demo in a real headless Chrome/Edge (software WebGL). Needs: npm run build, build-i11-lesson.mjs, demo on 4173.  -> screenshots in local/i11/
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
mkdirSync('local/i11', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(2500); };
const shot = async (name) => { const b = await s.screenshot(); writeFileSync(`local/i11/${name}.png`, b); return b; };
await s.navigate(`http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/?lesson=coupled&clothProfile=desktop`); await sleep(2000); for (let i = 0; i < 20 && !(await ev('!!window.__loads')); i++) await sleep(1000);
await sleep(6000); for (const t of [0, 20, 30, 55]) await seek(t);
const loads = await ev('({req: window.__loads.counters.requested, msg: document.getElementById("message").textContent})');
check('cloth and world each requested once, deformation never', loads.req.cloth === 1 && loads.req.rigid === 1 && !loads.req.deformation, JSON.stringify(loads));
const verts = () => ev('Array.from(window.__player.deformSource.sample(1, 30).positions)');
const shots = {}; let first; for (const t of [0, 20, 30, 55]) { await seek(t); shots[t] = await shot(`t${t}`); if (t === 30) first = await verts(); }
await seek(30); const again = await shot('t30-again'); const second = await verts();
check('vertices handed to the renderer at tick 30 are identical after seeking around', first.length === 768 && first.every((v, i) => v === second[i]), `${first.length / 3} vertices`);
const rect = await ev('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})()');
const d = (a, b) => diffFraction(a, b, 8, rect); const pct = (x) => (100 * x).toFixed(2) + ' %';
// pixels are reported, not gated: floor edges the cloth never covers also differ between visits (software-WebGL renderer noise)
console.log(`INFO  pixel difference, tick 30 first vs second visit: ${pct(d(shots[30], again))}`);
check('different ticks differ', d(shots[0], shots[30]) > 0.01, pct(d(shots[0], shots[30])));
await seek(10);
const r = await ev('[window.__player.setClothInput(1, "pin.l.on", 0), window.__player.setClothInput(1, "col.ball.px", 1)]');
check('listed input accepted, unlisted refused', r[0].ok === true && r[1].ok === false, JSON.stringify(r));
await seek(55); const released = await shot('t55-released');
check('releasing a hand changes the later frame', d(shots[55], released) > 0.003, pct(d(shots[55], released)));
await s.navigate(`http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/?lesson=cloth`); await sleep(5000);
const other = await ev('window.__loads.counters.requested');
check('another lesson does not load the world module', !other.rigid, JSON.stringify(other));
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a'));
await s.close();
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((x) => !x).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
