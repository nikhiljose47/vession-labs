// I10 live particles in a real headless Chrome/Edge (software WebGL). Needs: npm run build, build-live-particles-demo.mjs, demo server (VESSION_DEMO_PORT).
//   node docs/amateur/examples/i10-particles-browser.mjs   -> screenshots in local/i10/
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
const root = `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}/`;
mkdirSync('local/i10', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 820);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1500); };
const shot = async (name) => { const b = await s.screenshot(); writeFileSync(`local/i10/${name}.png`, b); return b; };
const open = async (query) => { await s.navigate(root + query); await sleep(2000); for (let i = 0; i < 30 && !(await ev('!!window.__player')); i++) await sleep(1000); await sleep(5000); };
const rectOf = () => ev('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})()');
const active = () => ev('window.__player.particleInfo()?.active ?? -1');

await open('?bundle=live-particles');
const loads = await ev('({req: window.__loads.counters.requested, errors: window.__assetErrors, info: window.__player.particleInfo()})');
check('particle module requested once', loads.req.particles === 1, JSON.stringify(loads.req));
check('four declarations bound, no asset errors', loads.info?.emitters === 4 && loads.errors.length === 0, JSON.stringify([loads.info, loads.errors]));
// a fixed 3D detail setting: at "High" the renderer changes particle density with speed, which is not playback state
await s.evaluate(`(()=>{const q=[...document.querySelectorAll("select")].find((x)=>[...x.options].some((o)=>o.textContent==="High"));q.value=[...q.options].find((o)=>o.textContent!=="High").value;q.dispatchEvent(new Event("change",{bubbles:true}));})()`);
for (const t of [0, 30, 60, 115]) await seek(t);
await sleep(8000); // let the adaptive resolution settle
const state = () => s.evaluate('JSON.stringify(window.__player.particles.groupsAt(60, { density: 0.5 }))');
const at = {}, count = {};
for (const t of [0, 30, 60, 115]) { await seek(t); at[t] = await shot(`t${t}`); count[t] = await active(); }
const rect = await rectOf(); const pct = (a, b) => diffFraction(a, b, 8, rect);
await seek(60); const pair = await shot('t60-pair'); const pairState = await state(); await seek(30); await seek(60); const again = await shot('t60-again'); const againCount = await active();
check('same tick after seeking around is identical', pct(pair, again) < 0.0005 && againCount === count[60] && pairState === await state(), `${(100 * pct(pair, again)).toFixed(3)} %, counts ${count[60]}/${againCount}`);
check('valve turns add particles', count[115] > count[60] && count[60] > count[30], JSON.stringify(count));
// student control: refused when unknown, accepted when listed, discarded by seeking back
await seek(110);
const base = await active();
const refused = await ev('window.__player.setParticleInput(3, "smoke", 0)');
const accepted = await ev('window.__player.setParticleInput(2, "spray", 0)');
check('only interactive emitters accept input', refused.ok === false && accepted.ok === true, JSON.stringify([refused.reason, accepted]));
await seek(125); const closed = await active(); await shot('valve-closed');
await seek(100); await seek(125); const restored = await active();
check('closing the spray removes it; seeking back discards the input', closed < restored - 50, JSON.stringify({ base, closed, restored }));
// adaptive quality may have lowered the resolution since the first capture, so compare two captures taken together
await seek(0); const first = await shot('t0-before'); await seek(60); await seek(0); const back = await shot('t0-again');
check('restart returns to the first frame', pct(first, back) < 0.0005, `${(100 * pct(first, back)).toFixed(3)} %`);
check('no page errors', (s.drainErrors?.() ?? []).length === 0);

await open('?bundle=particles-recorded');
await seek(30); await shot('jet-live');
check('jet plays live', (await active()) > 0);
await open('?bundle=particles-recorded&nolive');
await seek(30); await shot('jet-recorded');
const rec = await ev('({req: window.__loads.counters.requested, errors: window.__assetErrors.map((e) => e.message), info: window.__player.particleInfo()})');
check('without the live module the recording is shown and announced', !rec.req.particles && rec.info === null && rec.errors.some((m) => /recording/.test(m)), JSON.stringify(rec));

// isolation: an ordinary 2D lesson and an unrelated 3D lesson
await open('');
const two = await ev('({req: window.__loads.counters.requested, mods: window.__loads.plan.modules})');
check('2D lesson loads no particle module', !two.req.particles && !two.mods.includes('particles'), JSON.stringify(two));
await s.close();
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
