// AM06 browser demonstration (real headless Chrome/Edge, software WebGL). Needs: npm run build, node build-flag-lesson.mjs, npm run demo (port 4173).
//   node docs/amateur/examples/am06-browser.mjs   -> screenshots in local/am06/
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
mkdirSync('local/am06', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await s.navigate('http://127.0.0.1:4173/?lesson=deform'); await sleep(4000);
const state = await s.evaluate(`JSON.stringify({gpuCanvas: document.querySelectorAll('canvas').length, note: document.body.innerText.includes('not available')})`); console.log('state', state);
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1500); };
const shot = async (name) => { const b = await s.screenshot(); writeFileSync(`local/am06/${name}.png`, b); return b; };
const h = {}; for (const [n, v] of [['t0', 0], ['t12', 12], ['t30', 30], ['t49', 49]]) { await seek(v); h[n] = await shot(n); }
void readFileSync;
await seek(30); const again = await shot('t30-again'); await seek(0); const back = await shot('t0-again');
const rect = JSON.parse(await s.evaluate(`(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return JSON.stringify({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)})})()`));
const d = (a, b) => diffFraction(a, b, 8, rect);
const pct = (x) => (100 * x).toFixed(2) + ' %';
console.log('differing pixels inside the 3D canvas, same tick after seeking around (t30 vs t30-again):', pct(d(h.t30, again)), '; t0 vs t0 after restart:', pct(d(h.t0, back)));
console.log('differing pixels between different ticks: t0/t12', pct(d(h.t0, h.t12)), ' t12/t30', pct(d(h.t12, h.t30)), ' t30/t49', pct(d(h.t30, h.t49)));
await s.evaluate(`document.querySelector('button[aria-label="Play lesson"]').click()`); await sleep(1500); await shot('playing');
console.log('slider position after 1.5 s of play (0..50)', await s.evaluate('document.querySelector(".vp-seek").value'));
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a'));
await s.close();
