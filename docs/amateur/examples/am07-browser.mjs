// AM07 browser demonstration (headless Chrome/Edge, software WebGL). Needs npm run demo on 4173 and build-media-lesson.mjs.  -> local/am07/*.png
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
import { mkdirSync, writeFileSync } from 'node:fs'; import { diffFraction } from './png-diff.mjs';
mkdirSync('local/am07', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await s.navigate('http://127.0.0.1:4173/?lesson=media'); await sleep(4000);
const rect = JSON.parse(await s.evaluate(`(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return JSON.stringify({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)})})()`));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1500); };
const shot = async (n) => { const b = await s.screenshot(); writeFileSync(`local/am07/${n}.png`, b); return b; };
const p = (x) => (100 * x).toFixed(2) + ' %'; const A = {};
for (const [n, v] of [['air-t10', 10], ['air-t40', 40], ['air-t70', 70]]) { await seek(v); A[n] = await shot(n); }
await seek(40); const again = await shot('air-t40-again'); await seek(0); await seek(40); const again2 = await shot('air-t40-after-restart');
console.log('air: t10/t40', p(diffFraction(A['air-t10'], A['air-t40'], 8, rect)), ' same tick after seeking:', p(diffFraction(A['air-t40'], again, 8, rect)), ' after restart:', p(diffFraction(A['air-t40'], again2, 8, rect)));
await seek(120); await shot('water-t40'); await seek(145); await shot('water-t65');
console.log('errors', JSON.stringify(s.drainErrors?.() ?? 'n/a')); await s.close();
