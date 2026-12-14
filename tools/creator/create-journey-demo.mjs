#!/usr/bin/env node
// Proof of the unified creation journey in a real browser: one Education video made by MIXING suggestions and an AI assistant at
// different stages, then exported through the existing exporter. The "AI answers" are written by this script and pasted into the
// page exactly as a person would paste them: they are labelled fixtures, not output of a real AI assistant (NOT RUN: a real assistant).
//   node tools/creator/create-journey-demo.mjs        Writes local/creator/ux/journey.json and screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = 4394; const origin = `http://127.0.0.1:${port}`; const out = 'local/creator/ux-v21';
mkdirSync(out, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e); const q = JSON.stringify;
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(3200));
async function until(e, label, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(200); }
  await shot('journey-failure'); throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')}`);
}
const click = async (s) => { await until(`!!document.querySelector(${q(s)}) && !document.querySelector(${q(s)}).disabled`, s); await read(`document.querySelector(${q(s)}).click()`); };
const project = () => read(`(() => { const all = JSON.parse(localStorage.getItem('vession.create.projects.v1')); const id = localStorage.getItem('vession.quick.last.education'); return all[id].project; })()`);
const paste = async (n, change, prep = true) => { // prepare, take the labelled sample answer (it carries the live project id and revision), change it, paste, check
  if (prep) await click('#prepare');
  await click('#sample');
  const sample = JSON.parse(await read(`document.querySelector('#reply').value`));
  await read(`(() => { const t = document.querySelector('#reply'); t.value = ${q('__X__')}; t.dispatchEvent(new Event('input')); })()`.replace(q('__X__'), q(JSON.stringify(change(sample)))));
  await click('#check');
};
const edit = (edits) => (a) => ({ ...a, scenes: a.scenes.filter((s) => edits[s.id]).map((s) => ({ ...s, onScreenText: edits[s.id] })) });
const result = { ok: false };
try {
  await browser.start(); await browser.resize(1280, 900);
  await browser.navigate(`${origin}/`);
  await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click('a[href="/create/education"]');
  await until(`!!document.querySelector('#prepare')`, 'journey page');
  result.start = await read(`({ h1: document.querySelector('main h1')?.textContent, ideas: document.querySelectorAll('.chip').length, how: document.querySelectorAll('[name^=how]').length, details: document.querySelectorAll('details.directed').length, progress: document.querySelector('#progress')?.textContent, replyBox: !!document.querySelector('#reply') })`);
  assert.equal(result.start.h1, 'What would you like your video to teach?'); assert.equal(result.start.ideas, 3); assert.equal(result.start.how, 0); assert.equal(await read(`document.querySelectorAll('.selected').length`), 0); assert.ok((await read(`document.querySelector('#progress').textContent`)).startsWith('Step 1 of 4 · 0 of 4 accepted')); assert.equal(result.start.replyBox, false); await shot('v21-01-story-question');
  // 1 Story: AI exchange (labelled fixture reply); an invalid answer is rejected first
  await click('#idea-1-0'); await click('#prepare'); await until(`!!document.querySelector('#reply')`, 'exchange');
  await read(`(() => { const t = document.querySelector('#reply'); t.value = 'not json'; t.dispatchEvent(new Event('input')); })()`); await click('#check');
  await until(`!!document.querySelector('.note.bad')`, 'invalid rejected'); result.invalidRejected = true; await shot('v21-02-story-exchange');
  await paste(1, (a) => ({ ...a, title: 'How a bicycle works', script: 'A bicycle turns the push of your legs into motion. The pedals turn a chain. The chain turns the back wheel. The wheel pushes on the road, so the bicycle moves forward.' }), false);
  await until(`!!document.querySelector('#use-1')`, 'story result'); await shot('v21-03-story-result'); await click('#use-1');
  // 2 Appearance: local
  await until(`document.querySelector('main h1')?.textContent.startsWith('How would you like')`, 'appearance'); await shot('v21-04-appearance'); await click('#recommended-look');
  // 3 Scenes: local suggestion first
  await until(`!!document.querySelector('#suggest-scenes')`, 'scenes'); await shot('v21-05-scenes'); await click('#suggest-scenes'); await until(`!!document.querySelector('.scene-list')`, 'scene result'); await shot('v21-06-scenes-result');
  // go back and change the story by hand: the local scene plan is kept (only AI-made work is marked Needs updating, covered by assist.test.mjs)
  await click('#stage-1'); await read(`(() => { const el = document.querySelector('#say'); el.value += ' That is how a bicycle works.'; el.dispatchEvent(new Event('input')); })()`);
  await click('#use-1'); await click('#use-2'); await until(`!!document.querySelector('.scene-list')`, 'scenes kept'); result.scenesKept = (await project()).scenes.length; assert.ok(result.scenesKept >= 2);
  // mixed: now my AI assistant edits two headlines
  await click('#edit-instructions'); const first = (await project()).scenes;
  await paste(3, edit({ [first[0].id]: 'Pedals turn the chain', [first[1].id]: 'The chain turns the wheel' }));
  await until(`!!document.querySelector('#use-3')`, 'scenes AI result'); await shot('v21-08-scenes-ai-result');
  // make: through the existing exporter
  const t0 = Date.now(); await click('#use-3');
  await until(`!!document.querySelector('.made video')`, 'finished video', 600_000);
  result.video = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r)));
    return { heading: document.querySelector('main h1')?.textContent, duration: v.duration, width: v.videoWidth, height: v.videoHeight, download: !!document.querySelector('#download') }; })()`);
  result.video.seconds = Math.round((Date.now() - t0) / 1000);
  assert.equal(result.video.heading, 'You made a video!'); assert.ok(result.video.duration > 3 && result.video.download);
  const final = await project(); assert.equal(final.scenes[0].onScreenText, 'Pedals turn the chain'); assert.equal(final.scenes[1].onScreenText, 'The chain turns the wheel');
  assert.ok(final.script.includes('That is how a bicycle works.') && final.title === 'How a bicycle works');
  result.progressAfter = await read(`document.querySelector('#progress')?.textContent ?? null`); await shot('v21-09-review-video'); await click('a.btn[href*="stage=4"]'); await until(`document.querySelector('main h1')?.textContent === 'What would you like to change?'`, 'change question'); await shot('v21-10-change-question'); result.ok = true;
} catch (error) { result.error = String(error.message ?? error).slice(0, 400); }
finally { writeFileSync(`${out}/journey.json`, JSON.stringify(result, null, 2)); await browser.close().catch(() => {}); server.kill(); }
console.log(JSON.stringify(result, null, 2)); process.exitCode = result.ok ? 0 : 1;
