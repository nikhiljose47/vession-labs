#!/usr/bin/env node
// Real-browser walk of /create/video: script, painterly look, scene editor (upload, layers, parallax, thumbnails),
// reload, export and download link. Needs `npm run build` and Chrome or Edge.  node tools/quality/creator-browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = 4390;
const origin = `http://127.0.0.1:${port}`;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e);
async function until(e, label, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(200); }
  throw new Error(`Timed out waiting for ${label}`);
}
const q = JSON.stringify;
const click = (s) => read(`document.querySelector(${q(s)}).click()`);
const clickText = (t) => read(`[...document.querySelectorAll('button,a')].find((b) => b.textContent.trim() === ${q(t)}).click()`);
const set = (s, v, event = 'input') => read(`(() => { const el = document.querySelector(${q(s)}); el.value = ${q(v)}; el.dispatchEvent(new Event(${q(event)}, { bubbles: true })); })()`);
const shots = 'local/creator/browser';
mkdirSync(shots, { recursive: true });
const shot = async (name) => writeFileSync(`${shots}/${name}.png`, await browser.screenshot(2400));
const previewReady = async () => { try { await until(`[...document.querySelectorAll('[role=status]')].some((p) => p.textContent === 'Preview is up to date.')`, 'preview'); } catch (error) { await shot('failure'); console.log(await read(`[...document.querySelectorAll('[role=status]')].map((p) => p.textContent).join(' | ')`), browser.drainErrors()); throw error; } };

try {
  await browser.start();
  await browser.resize(1280, 900);
  await delay(1500);
  await browser.navigate(`${origin}/create/video`);
  await until(`!!document.querySelector('#purpose-creator, input[name=purpose]')`, 'goal screen');
  await click('input[name=purpose][value=creator]');
  await click('input[name=goal][value=illustrated-story]');
  await set('#script', 'She walked over the hills before sunrise. The forest was quiet. A blue bottle waited in her bag.');
  await clickText('Choose a look');
  await until(`!!document.querySelector('#change-look')`, 'look step');
  await click('#change-look');
  await until(`!!document.querySelector('input[value=painterly-storybook]')`, 'painterly look');
  await click('input[value=painterly-storybook]');
  await clickText('Make scene plan');
  await until(`document.body.textContent.includes('Pictures are real frames')`, 'scene pictures');
  await shot('1-plan');
  await clickText('Preview & edit');
  await previewReady();

  await read(`[...document.querySelectorAll('summary')].forEach((s) => { s.parentElement.open = true; })`);
  await until(`document.querySelectorAll('.thumbs img[src^=blob]').length > 10`, 'thumbnails');
  await set('#p-midground', 'bg-paint-15', 'change');
  await set('#motion', 'pan', 'change');
  await set('#l-subject-scale', '80', 'change');
  await set('#l-subject-dx', '10', 'change');

  const { root } = await browser.send('DOM.getDocument');
  const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#photo-file' });
  await browser.send('DOM.setFileInputFiles', { nodeId, files: [resolve('local/creator/media/blue-water-bottle-cc0.jpg')] });
  await set('#photo-credit', 'Byoung82, Wikimedia Commons, CC0');
  await click('#photo-rights');
  await clickText('Add picture');
  await until(`document.body.textContent.includes('Picture added (')`, 'upload');
  await read(`[...document.querySelectorAll('summary')].forEach((s) => { s.parentElement.open = true; })`);
  await set('#p-subject', 'photo', 'change');
  await clickText('Refresh preview');
  await previewReady();
  // Every picture inside a scene thumbnail must still load.
  await delay(1500);
  assert.equal(await read(`Promise.all([...document.querySelectorAll('.strip image')].map((i) => fetch(i.getAttribute('href')).then((r) => r.ok, () => false))).then((all) => all.length > 0 && all.every(Boolean))`), true, 'broken picture in a thumbnail');
  await shot('2-editor');

  await read('location.reload()');
  await until(`!!document.querySelector('#l-subject-scale') && document.querySelector('#p-midground').value === 'bg-paint-15'`, 'draft after reload');
  assert.equal(await read(`document.querySelector('#l-subject-scale').value`), '80');
  assert.equal(await read(`document.querySelector('#p-subject').value`), 'photo');

  await click('#pick-sc2');
  await until(`!!document.querySelector('#data-kind')`, 'second scene');
  await clickText('Use sample: India population (World Bank)');
  await until(`document.querySelector('#data-kind')?.value === 'line'`, 'sample chart');
  await clickText('Refresh preview').catch(() => {});
  await previewReady();
  await delay(1500);
  await shot('2b-chart');
  await clickText('Get video');
  await until(`!!document.querySelector('#export')`, 'export step');
  await set('#quality', '720p', 'change');
  await click('#export');
  await until(`!!document.querySelector('#download')`, 'export', 240_000);
  await shot('3-video');
  await browser.resize(390, 844);
  await delay(500);
  assert.ok(await read('document.documentElement.scrollWidth <= 392'), 'page overflows at phone width');
  assert.deepEqual(browser.drainErrors(), []);
  console.log(`PASS browser walk; screenshots in ${shots}/`);
} finally {
  await browser.close();
  server.kill();
}
