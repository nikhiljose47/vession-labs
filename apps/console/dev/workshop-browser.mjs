// Workshop V1 browser walkthrough (dev tool; needs a running Console with a test store, e.g.
//   VESSION_CONSOLE_PORT=4185 VESSION_INTEL_DIR=local/workshop-test node apps/console/server.mjs
// then: node apps/console/dev/workshop-browser.mjs [port]). Real Chrome/Edge via CDP; screenshots to local/workshop-proof/ui-*.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';

const port = process.argv[2] ?? '4185', OUT = 'local/workshop-proof';
mkdirSync(OUT, { recursive: true });
const b = new BrowserSession(findBrowser(), { gpu: true, commandTimeoutMs: 60000 });
await b.start();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => writeFileSync(`${OUT}/ui-${name}.png`, await b.screenshot(2400));
const ev = (js) => b.evaluate(`(async()=>{${js}})()`);
const as = async (who, hash) => { await ev(`localStorage.setItem('ws-identity','${who}'); location.hash='${hash}'; location.reload(); return 1;`); await wait(2500); };
const results = {};
await b.resize(1280, 900);
await b.navigate(`http://127.0.0.1:${port}/intelligence?cat=environment`); await wait(2000);
results.legacyRedirect = await ev(`return location.pathname + location.search + location.hash`);
await as('anna', '#explore'); await shot('explore-anna');
results.explore = await ev(`return [...document.querySelectorAll('section.card h3')].map(x=>x.textContent)`);
await as('anna', '#component/environment'); await shot('component');
results.component = await ev(`return {title:document.querySelector('main h2')?.textContent, improve:!![...document.querySelectorAll('button')].find(x=>x.textContent==='Improve'), video:!!document.querySelector('main video')}`);
await as('anna', '#work'); await shot('mywork-anna');
results.annaWork = await ev(`return [...document.querySelectorAll('main table a')].map(a=>a.textContent.slice(0,60))`);
results.annaReviewNav = await ev(`return document.getElementById('nav-review').hidden`);
await as('anna', '#review');
results.annaReviewDenied = await ev(`return document.querySelector('main').textContent.slice(0,80)`);
await as('rita', '#review'); await shot('review-rita');
results.ritaQueue = await ev(`return [...document.querySelectorAll('main table a')].map(a=>a.textContent.slice(0,60))`);
const first = await ev(`return document.querySelector('main table a')?.getAttribute('href')`);
if (first) { await ev(`location.hash=${JSON.stringify(first)};return 1`); await wait(3000); await shot('record-rita'); results.recordVideos = await ev(`return [...document.querySelectorAll('main video')].map(v=>v.getAttribute('src'))`); results.reviewButtons = await ev(`return [...document.querySelectorAll('main button')].map(x=>x.textContent)`); }
await as('kai', '#library'); await shot('library-kai');
results.library = await ev(`return [...document.querySelectorAll('main table')].map(t=>t.rows.length)`);
await b.resize(390, 844); await as('anna', '#component/environment'); await shot('component-mobile');
results.mobileOverflow = await ev(`return document.documentElement.scrollWidth > innerWidth`);
await as('anna', '#improve/environment'); await shot('improve-step');
results.improveSteps = await ev(`return [...document.querySelectorAll('.steps li')].map(x=>x.textContent)`);
results.errors = b.drainErrors();
console.log(JSON.stringify(results, null, 1));
await b.close();
