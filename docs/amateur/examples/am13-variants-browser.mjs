// AM13: load the rich/low cube and gear GLB variants (build-variants-lesson.mjs) in real headless Chrome/Edge and keep a screenshot.
//   VESSION_DEMO_PORT=4180 node tools/quality/serve-demo.mjs   then   node docs/amateur/examples/am13-variants-browser.mjs [port]
// Automated checks cannot judge shape quality: a person must look at local/am13/variants.png.
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
const port = process.argv[2] ?? '4180'; mkdirSync('local/am13', { recursive: true });
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const c = (n, v, d = '') => { console.log((v ? 'PASS ' : 'FAIL ') + n + (d ? ' - ' + d : '')); v ? pass++ : fail++; };
await s.navigate(`http://127.0.0.1:${port}/?lesson=variants`); await sleep(6000);
c('a 3D canvas is mounted', Number(await s.evaluate(`document.querySelectorAll('canvas').length`)) >= 1);
const text = await s.evaluate('document.body.innerText');
c('no asset error is shown', !/could not|not available|refus|error/i.test(text.replace(/Play|Pause/g, '')), text.slice(0, 160).replace(/\n/g, ' | '));
const loads = JSON.parse(await s.evaluate(`JSON.stringify({ modules: window.__loads?.plan?.modules ?? [] })`));
c('the plan requests the GPU module for this 3D lesson', loads.modules.includes('gpu3d'), loads.modules.join(','));
writeFileSync('local/am13/variants.png', await s.screenshot());
const errs = s.drainErrors?.() ?? []; c('no page errors', errs.length === 0, JSON.stringify(errs).slice(0, 200));
console.log(pass, 'pass', fail, 'fail; screenshot local/am13/variants.png'); await s.close(); process.exit(fail ? 1 : 0);
