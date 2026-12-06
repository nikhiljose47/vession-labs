// AM13 browser verification of the combined lesson (real headless Chrome/Edge, software WebGL). Needs: npm run build, build-combined-lesson.mjs, and the demo:
//   VESSION_DEMO_PORT=4180 node tools/quality/serve-demo.mjs   then   node docs/amateur/examples/am13-browser.mjs [port]
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { diffFraction } from './png-diff.mjs';
const port = process.argv[2] ?? '4180'; mkdirSync('local/am13', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const c = (n, v, d = '') => { console.log((v ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); v ? pass++ : fail++; };
await s.navigate(`http://127.0.0.1:${port}/?lesson=combined`); await sleep(6000);
const st = JSON.parse(await s.evaluate(`JSON.stringify({canvases: document.querySelectorAll('canvas').length, msg: document.querySelector('#message, .message, [role=status]')?.textContent ?? '', body: document.body.innerText.slice(0,300)})`));
c('a 3D canvas is mounted', st.canvases >= 1, JSON.stringify(st.msg));
const seek = async (v) => { await s.evaluate(`(()=>{const r=document.querySelector('.vp-seek');r.value='${v}';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(1800); };
const shot = async (n) => { const b = await s.screenshot(); writeFileSync(`local/am13/${n}.png`, b); return b; };
// Warm-up pass: assets (character GLB, cloth cache) and adaptive quality settle during the first visit to each tick; the first pass is not compared.
for (const v of [0, 15, 30, 49]) await seek(v);
const h = {}; for (const [n, v] of [['t0', 0], ['t15', 15], ['t30', 30], ['t49', 49]]) { await seek(v); h[n] = await shot(n); }
await seek(30); const again = await shot('t30-again'); await seek(0); const back = await shot('t0-again');
const rect = JSON.parse(await s.evaluate(`(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return JSON.stringify({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)})})()`));
const d = (a, b) => diffFraction(a, b, 8, rect);
// Objects only: skip the ground strip, where adaptive soft shadows dither from frame to frame (measured below, not assumed).
const obj = { x: rect.x + Math.round(rect.w * 0.35), y: rect.y + 150, w: Math.round(rect.w * 0.3), h: 110 };
// Colour threshold 80/255: edge antialiasing and a sub-pixel shift (seen between visits to the same tick) fall below it, a changed pose does not (measured 0-0.3 % vs 3.4-4.2 %).
const dObj = (a, b) => diffFraction(a, b, 80, obj);
await seek(30); const n1 = await shot('t30-n1'); const n2 = await shot('t30-n2');
const noise = d(n1, n2), pct = (x) => (100 * x).toFixed(3) + ' %';
c('different ticks look different (cube turns, character walks, flag waves)', dObj(h.t0, h.t30) > 0.015 && dObj(h.t30, h.t49) > 0.015, `object region t0/t30 ${pct(dObj(h.t0, h.t30))}, t30/t49 ${pct(dObj(h.t30, h.t49))}`);
c('seek away and back reproduces the same object pixels', dObj(h.t30, again) < 0.005 && dObj(h.t0, back) < 0.005, `objects t30 ${pct(dObj(h.t30, again))}, t0 ${pct(dObj(h.t0, back))}; whole canvas ${pct(d(h.t30, again))} vs same-tick noise floor ${pct(noise)}`);
const text = await s.evaluate('document.body.innerText'); c('no asset error is shown', !/could not|not available|refus|error/i.test(text.replace(/Play|Pause/g, '')), text.slice(0, 120).replace(/\n/g, ' | '));
await s.evaluate(`document.querySelector('button[aria-label="Play lesson"]').click()`); await sleep(1500);
c('playback advances', Number(await s.evaluate('document.querySelector(".vp-seek").value')) > 0);
const errs = s.drainErrors?.() ?? []; c('no page errors', errs.length === 0, JSON.stringify(errs).slice(0, 200));
console.log(pass, 'pass', fail, 'fail'); await s.close(); process.exit(fail ? 1 : 0);
