#!/usr/bin/env node
// The ZIP03 demonstration, driven through the real Create pages in Chrome or Edge: a creator story saved as a template
// with a channel kit, shared, imported into a clean browser store and reused for a new story; a product launch with a
// photo; a lesson with a sourced chart. Exports one MP4 for each. Needs `npm run build`, FFmpeg and
// local/creator/media/blue-water-bottle-cc0.jpg (docs/creator/assets.md).   node tools/creator/reuse-demo.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = 4391;
const origin = `http://127.0.0.1:${port}`;
const out = 'local/creator/reuse';
mkdirSync(out, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e);
const q = JSON.stringify;
async function until(e, label, timeout = 120_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(200); }
  writeFileSync(`${out}/failure.png`, await browser.screenshot(3200));
  throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')}`);
}
const click = async (s) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`document.querySelector(${q(s)}).click()`); };
const clickText = async (t) => { await until(`[...document.querySelectorAll('button,a')].some((b) => b.textContent.trim() === ${q(t)})`, t); await read(`[...document.querySelectorAll('button,a')].find((b) => b.textContent.trim() === ${q(t)}).click()`); };
const set = async (s, v, event = 'input') => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const el = document.querySelector(${q(s)}); el.value = ${q(v)}; el.dispatchEvent(new Event(${q(event)}, { bubbles: true })); })()`); };
const files = async (selector, path) => {
  const { root } = await browser.send('DOM.getDocument');
  const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  await browser.send('DOM.setFileInputFiles', { nodeId, files: [resolve(path)] });
};
const open = async () => read(`[...document.querySelectorAll('details')].forEach((d) => { d.open = true; })`);
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(3200));
const cardsDrawn = (n) => until(`document.querySelectorAll('.cards .still svg').length >= ${n}`, 'sample pictures on cards');
const project = () => read(`(() => { const all = JSON.parse(localStorage.getItem('vession.create.projects.v1')); return all[new URLSearchParams(location.search).get('id')].project; })()`);
const timings = {};
const timed = async (name, work) => { const start = Date.now(); await work(); timings[name] = `${((Date.now() - start) / 1000).toFixed(1)} s`; };

async function start(purpose, goal, script, sources) {
  await browser.navigate(`${origin}/create/video`);
  await click(`input[name=purpose][value=${purpose}]`);
  await click(`input[name=goal][value=${goal}]`);
  await set('#script', script);
  if (sources) { await open(); await set('#sources', sources); }
  await clickText('Choose a look');
}

async function exportVideo(name) {
  await clickText('Get video');
  await set('#quality', '720p', 'change');
  await click('#export');
  await until(`!!document.querySelector('#download')`, `export of ${name}`, 600_000);
  const file = await read(`JSON.parse(sessionStorage.getItem('vession.create.exports.v1'))[new URLSearchParams(location.search).get('id')].file`);
  timings[`${name} file`] = `local/video/${file}`;
}

async function plan() {
  await clickText('Make scene plan');
  await until(`document.body.textContent.includes('Pictures are real frames')`, 'scene pictures');
  await clickText('Preview & edit');
  await until(`document.body.textContent.includes('Preview is up to date.')`, 'preview');
}

try {
  await browser.start();
  await browser.resize(1280, 900);
  await delay(1500);

  // A: creator story, a channel kit, saved and shared.
  await start('creator', 'illustrated-story', 'A made-up gardener opened the old iron gate early, long before the rest of the street was awake. The path through the forest was quiet, and the morning light came slowly down between the tall trees. A folded letter waited by the old wooden bench, held down by a single smooth stone from the river. She read it twice, put it carefully in her pocket, and walked home smiling at nobody in particular.');
  await timed('first sample pictures', () => cardsDrawn(2));
  await click('#use-story-painted');
  await open();
  await set('#kit-name', 'Sample channel');
  await set('#kit-accent', '#8a3ffc', 'change');
  await set('#kit-cta', 'Read the next one');
  // A user's own logo goes through the same trusted upload as any picture.
  writeFileSync(`${out}/logo.png`, Buffer.from((await read(`(() => { const c = document.createElement('canvas'); c.width = 240; c.height = 80; const g = c.getContext('2d'); g.fillStyle = '#B4532A'; g.fillRect(0, 0, 240, 80); g.fillStyle = '#FFFFFF'; g.font = 'bold 40px sans-serif'; g.fillText('SAMPLE', 40, 54); return c.toDataURL('image/png'); })()`)).split(',')[1], 'base64'));
  await files('#kit-logo', `${out}/logo.png`);
  await set('#kit-credit', 'Fictional logo made for this test');
  await click('#kit-save');
  await until(`document.body.textContent.includes('Using “Painted journey”') || !!document.querySelector('#kit-pick option:checked[value^=k]')`, 'kit');
  await cardsDrawn(2);
  await shot('1-look-cards');
  await timed('creator first preview', plan);
  await open();
  await set('#template-name', 'Painted walk');
  await click('#template-save');
  await until(`document.body.textContent.includes('Saved “Painted walk”')`, 'template saved');
  const shared = await read(`(async () => {
    const { exportTemplate, templateStore } = await import('/apps/site/kits.mjs');
    return (await exportTemplate(templateStore(localStorage).list()[0])).text;
  })()`);
  writeFileSync(`${out}/painted-walk.vession-template.json`, shared);
  for (const secret of ['gardener', 'letter', 'Sample channel', 'Read the next one']) assert.ok(!shared.includes(secret), `the shared file contains "${secret}"`);

  // Recipient: a clean browser store, import, a different story, one prop and one movement changed.
  await read('localStorage.clear(); sessionStorage.clear()');
  await browser.navigate(`${origin}/create/video`);
  const bad = `${out}/tampered.json`;
  writeFileSync(bad, shared.replace('Painted walk', 'Painted wall'));
  await until(`!!document.querySelector('#template-file')`, 'import control');
  await files('#template-file', bad);
  await until(`document.body.textContent.includes('Nothing was imported.')`, 'tampered file refused');
  await files('#template-file', `${out}/painted-walk.vession-template.json`);
  await click('#import-save');
  await until(`!!document.querySelector('[id^=start-]')`, 'imported template');
  await shot('2-imported');
  await click('[id^=start-]');
  await set('#script', 'A made-up postman crossed the cold hills at dawn with one last parcel in a worn canvas bag on his shoulder. The village below was still asleep, and only the smoke from a single chimney moved above the roofs. He left the parcel on a wooden bench by the well, where its owner could not possibly miss it. Then the church bell rang seven times, and the first door on the street slowly opened.');
  await clickText('Choose a look');
  await timed('creator repeat preview', plan);
  const before = (await project()).scenes;
  await click('#pick-sc2');
  await open();
  await set('#p-foreground', 'prop-mailbox', 'change');
  await set('#motion', 'enter', 'change');
  const after = (await project()).scenes;
  assert.deepEqual(after.filter((s) => s.id !== 'sc2'), before.filter((s) => s.id !== 'sc2'), 'another scene changed');
  assert.ok(after[1].layers.some((l) => l.assetId === 'prop-mailbox'));
  await clickText('Refresh preview');
  await until(`document.body.textContent.includes('Preview is up to date.')`, 'edited preview');
  await shot('3-reused-editor');
  await exportVideo('creator');

  // B: business, a product photo that stays in the project, the same "product hero" and enter movement.
  await start('business', 'product-launch', 'Long days away from your desk can easily leave you without a drink of water when you need one most. This is a plain blue bottle with a fitted lid and a solid handle on one side for carrying. Fill it before you leave in the morning and keep it somewhere you can reach without stopping your work. Take a closer look at its shape and size before you decide whether it suits your own day.');
  await click('#use-launch-clean');
  await plan();
  await open();
  await files('#photo-file', 'local/creator/media/blue-water-bottle-cc0.jpg');
  await set('#photo-credit', 'Byoung82, Wikimedia Commons, CC0');
  await click('#photo-rights');
  await clickText('Add picture');
  await until(`document.body.textContent.includes('Picture added (')`, 'photo');
  for (const id of ['sc2', 'sc3', 'sc4']) { await click(`#pick-${id}`); await open(); await set('#p-subject', 'photo', 'change'); }
  await clickText('Refresh preview');
  await until(`document.body.textContent.includes('Preview is up to date.')`, 'photo preview');
  await open();
  await set('#template-name', 'Bottle launch');
  await click('#template-save');
  await until(`document.body.textContent.includes('Saved “Bottle launch”')`, 'launch template');
  assert.ok(!(await read(`localStorage.getItem('vession.create.templates.v1')`)).includes('photo'), 'a template kept the photo');
  await shot('4-launch');
  await exportVideo('business');

  // C: education, a sourced chart, the shared close-up and title-card blocks; then 9:16 diagnostics.
  await start('education', 'data-explainer', 'Today we are going to read one chart together and ask what it can and cannot tell us about change. Each point on the line is a yearly estimate of the total number of people living in India. Notice that the upright axis does not start at zero, so a modest rise can look very steep indeed. Always check where an axis starts and where the data came from before you judge how big a change is.');
  await click('#use-data-lesson');
  await plan();
  await click('#pick-sc2');
  await open();
  await clickText('Use sample: India population (World Bank)');
  await until(`document.querySelector('#data-kind')?.value === 'line'`, 'chart');
  await clickText('Refresh preview');
  await until(`document.body.textContent.includes('Preview is up to date.')`, 'chart preview');
  await shot('5-lesson');
  await exportVideo('education');
  const id = await read(`new URLSearchParams(location.search).get('id')`);
  await browser.navigate(`${origin}/create/video?id=${id}&step=2`);
  await click('input[name=aspect][value="9:16"]');
  await cardsDrawn(1);
  await browser.resize(390, 844);
  await delay(600);
  await shot('6-phone');
  assert.ok(await read('document.documentElement.scrollWidth <= 392'), 'page overflows at phone width');

  assert.deepEqual(browser.drainErrors(), []);
  writeFileSync(`${out}/result.json`, JSON.stringify(timings, null, 2));
  console.log(timings);
  console.log(`PASS reuse walk; screenshots and files in ${out}/`);
} finally {
  await browser.close();
  server.kill();
}
