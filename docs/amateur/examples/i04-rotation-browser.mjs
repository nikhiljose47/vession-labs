// Plays the rotating rigid-body bundle in a headless Chrome/Edge with software WebGL and saves one screenshot per sampled time.
// Needs: npm run build; node lessons/catalog/build-rigid-rotation-demo.mjs; `npm run demo` on 4173.
//   node docs/amateur/examples/i04-rotation-browser.mjs   -> local/i04/*.png
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, writeFileSync } from 'node:fs';
import { rigidRotationScenes } from '../../../lessons/catalog/rigid-rotation-scenes.mjs';

mkdirSync('local/i04', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 760);
const ev = async (code) => JSON.parse(await s.evaluate(`JSON.stringify(${code})`));
await s.navigate('http://127.0.0.1:4173/?bundle=rigid-rotation');
for (let i = 0; i < 30 && !(await ev('!!window.__player')); i++) await sleep(1000);
await sleep(5000);
const scenes = rigidRotationScenes(); const total = scenes.reduce((n, x) => n + x.ticks, 0);
let before = 0;
for (const scene of scenes) {
  for (const [label, f] of [['a', 0.02], ['b', 0.5], ['c', 0.97]]) {
    const fraction = (before + f * scene.ticks) / total;
    await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value=String(Number(r.max)*${fraction});r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await sleep(2000);
    writeFileSync(`local/i04/${scene.id}-${label}.png`, await s.screenshot());
  }
  before += scene.ticks;
}
const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
console.log(JSON.stringify({ message: await ev('document.getElementById("message").textContent'), seekMax: await ev('document.querySelector(".vp-seek").max'), total, errors }));
await s.close();
process.exit(errors.length ? 1 : 0);
