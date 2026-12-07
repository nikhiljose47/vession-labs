// I16 essential playback in a real headless Chrome/Edge with software WebGL: the eight I15 bundles plus carry and wave.
// Needs: npm run build; node lessons/catalog/build-i15-showcases.mjs, build-carry-demo.mjs, build-wave-demo.mjs; `npm run demo` on 4173.
//   node docs/amateur/examples/i16-browser.mjs   -> screenshots and report.json in local/i16/
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';

mkdirSync('local/i16', { recursive: true });
const BUNDLES = ['i15-1-theorem-2d', 'i15-2-rotation-3d', 'i15-3-mechanism', 'i15-4-cube-solve', 'i15-5-valve', 'i15-6-cloth', 'i15-7-valve-spray', 'i15-8-regions', 'carry', 'wave'];
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const report = {};
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
const seek = async (fraction) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value=String(Number(r.max)*${fraction});r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(2000); };

for (const name of BUNDLES) {
  await s.navigate(`http://127.0.0.1:4173/?bundle=${name}`);
  for (let i = 0; i < 30 && !(await ev('!!window.__player')); i++) await sleep(1000);
  await sleep(5000); // the GPU adapter settles its quality over the first seconds
  const rect = await ev('(()=>{const r=document.querySelector("#player").getBoundingClientRect();return {x:Math.max(0,Math.round(r.x)),y:Math.max(0,Math.round(r.y)),w:Math.round(r.width),h:Math.min(Math.round(r.height),420)}})()');
  const shot = async (label) => { const png = await s.screenshot(); writeFileSync(`local/i16/${name}-${label}.png`, png); return png; };
  await seek(0.5); await seek(0.1); const start = await shot('start'); await seek(0.5); const mid = await shot('mid'); await seek(0.9); const end = await shot('end'); await seek(0.5); const again = await shot('mid-again');
  const state = await ev('({message: document.getElementById("message").textContent, modules: window.__loads.plan.modules, requested: window.__loads.counters.requested, js: performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => /\.m?js$/.test(p))})');
  const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
  const moved = Math.max(diffFraction(start, mid, 8, rect), diffFraction(mid, end, 8, rect)); const repeat = diffFraction(mid, again, 8, rect);
  report[name] = { modules: state.modules, requested: state.requested, scripts: state.js.length, changedFraction: moved, repeatSeekDifference: repeat, errors };
  check(`${name}: plays with no error`, errors.length === 0 && state.message.startsWith('Ready'), errors.join(' | ') || state.message);
  check(`${name}: picture changes over time and a repeated seek matches`, moved > 0.001 && repeat < 0.005, `changed ${(100 * moved).toFixed(2)} %, repeat ${(100 * repeat).toFixed(2)} %`);
  check(`${name}: only planned modules requested`, Object.keys(state.requested).every((m) => state.modules.includes(m)), JSON.stringify(state.requested));
  if (name === 'i15-1-theorem-2d') {
    const heavy = state.js.filter((p) => /three|gpu3d|\/world\/|\/spatial|\/cloth\/|\/deform\/|spatial-controls\.js/.test(p) && !/lazy-spatial-controls|lazy-three-controls|spatial-hooks|spatial-shown|protocol\/dist\/(validate\/)?spatial/.test(p));
    report[name].heavyScripts = heavy;
    check('2D lesson fetches no 3D, physics, cloth or deformation module', heavy.length === 0, heavy.join(' '));
  }
}
// Context loss: the player must fall back to the vector picture, not leave the 3D area blank.
await s.navigate('http://127.0.0.1:4173/?bundle=i15-2-rotation-3d');
for (let i = 0; i < 30 && !(await ev('!!document.querySelector(".vp-gpu-canvas")')); i++) await sleep(1000);
await sleep(4000); await seek(0.5);
const surfaces = () => ev('document.querySelectorAll("#player svg path, #player svg polygon").length');
const before = await surfaces();
await s.evaluate('document.querySelector(".vp-gpu-canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()');
await sleep(2000);
const lost = await ev('({canvas: !!document.querySelector(".vp-gpu-canvas"), errors: (window.__assetErrors ?? []).map((e) => e.message)})');
const after = await surfaces();
check('context loss falls back to the vector picture and says so', before >= 0 && after > before && !lost.canvas && lost.errors.some((m) => /context was lost/.test(m)), `vector shapes ${before} -> ${after}; ${lost.errors.join(' | ')}`);
await s.close();
writeFileSync('local/i16/report.json', JSON.stringify(report, null, 1) + '\n');
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
