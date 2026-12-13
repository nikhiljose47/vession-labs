#!/usr/bin/env node
// Proof of the unified creation journey in a real browser: one Education video made by MIXING suggestions and an AI assistant at
// different stages, then exported through the existing exporter. The "AI answers" are written by this script and pasted into the
// page exactly as a person would paste them: they are labelled fixtures, not output of a real AI assistant (NOT RUN: a real assistant).
//   node tools/creator/create-journey-demo.mjs        Writes local/creator/ux/journey.json and screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = 4394; const origin = `http://127.0.0.1:${port}`; const out = 'local/creator/ux';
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
const paste = async (n, change) => { // take the labelled sample answer (it carries the live project id and revision), change its content, paste, check, use
  await click(`#sample-${n}`);
  const sample = JSON.parse(await read(`document.querySelector('#reply-${n}').value`));
  await read(`document.querySelector('#reply-${n}').value = ${q(JSON.stringify(change(sample)))}`);
  await click(`#check-${n}`); await click(`#use-${n}`);
};
const edit = (edits) => (a) => ({ ...a, scenes: a.scenes.filter((s) => edits[s.id]).map((s) => ({ ...s, onScreenText: edits[s.id] })) });
const result = { ok: false };
try {
  await browser.start(); await browser.resize(1280, 900);
  await browser.navigate(`${origin}/`);
  await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click('a[href="/create/education"]');
  await until(`!!document.querySelector('#stage-1')`, 'journey page');
  result.start = await read(`({ h1: document.querySelector('main h1')?.textContent, defaultSuggest: document.querySelector('#how-suggest').checked, ai: !!document.querySelector('#how-ai'), stages: [...document.querySelectorAll('.stages button')].map((b) => b.textContent) })`);
  assert.equal(result.start.defaultSuggest, true); await shot('journey-01-start');

  // 1 Story: my AI assistant (labelled fixture reply)
  await click('#how1-ai'); await until(`!!document.querySelector('#reply-1')`, 'story AI panel');
  await paste(1, (a) => ({ ...a, title: 'How a bicycle works', script: 'A bicycle turns the push of your legs into motion. The pedals turn a chain. The chain turns the back wheel. The wheel pushes on the road, so the bicycle moves forward.' }));
  await shot('journey-02-story-ai');
  // 2 Look: Vession's suggestions
  await click('#next'); await click('#recommended-look');
  // 3 Scenes: my AI assistant (two headlines changed)
  await click('#next'); await click('#how3-ai'); await until(`!!document.querySelector('#reply-3')`, 'scenes AI panel');
  const ids = (await project()).scenes.map((s) => s.id); assert.ok(ids.length >= 2);
  const first = (await project()).scenes; await paste(3, edit({ [first[0].id]: 'Pedals turn the chain', [first[1].id]: 'The chain turns the wheel' }));
  result.afterScenes = (await project()).scenes.slice(0, 2).map((s) => s.onScreenText); assert.deepEqual(result.afterScenes, ['Pedals turn the chain', 'The chain turns the wheel']);
  // go back and change the story by hand: unaffected work is kept, the AI scene plan is marked Needs updating
  await click('#stage-1'); await read(`(() => { const el = document.querySelector('#say'); el.value += ' That is how a bicycle works.'; el.dispatchEvent(new Event('input')); })()`);
  result.badges = await read(`[...document.querySelectorAll('.stages button')].map((b) => b.textContent)`);
  assert.ok(result.badges[2].includes('Needs updating'), 'scenes should need updating'); await shot('journey-03-needs-updating');
  await click('#stage-3'); await until(`!![...document.querySelectorAll('.note.warn button')].find((b) => b.textContent === 'Keep as it is')`, 'keep button');
  result.scenesKept = (await project()).scenes.slice(0, 2).map((s) => s.onScreenText); assert.deepEqual(result.scenesKept, result.afterScenes);
  await read(`[...document.querySelectorAll('.note.warn button')].find((b) => b.textContent === 'Keep as it is').click()`);
  // 4 Review: my AI assistant improves one scene only; undo and redo
  await click('#next'); await click('#how4-ai'); await until(`!!document.querySelector('#reply-4')`, 'review AI panel');
  const second = (await project()).scenes[1].id;
  await read(`(() => { const s = document.querySelector('#review-scene'); s.value = ${q(second)}; })()`);
  await paste(4, edit({ [second]: 'The wheel moves you forward' }));
  let after = (await project()); assert.equal(after.scenes[1].onScreenText, 'The wheel moves you forward'); assert.equal(after.scenes[0].onScreenText, 'Pedals turn the chain');
  await click('#undo'); await delay(300); after = await project(); assert.equal(after.scenes[1].onScreenText, 'The chain turns the wheel');
  await click('#redo'); await delay(300); after = await project(); assert.equal(after.scenes[1].onScreenText, 'The wheel moves you forward');
  result.provenance = await read(`JSON.parse(localStorage.getItem('vession.assist.v1.' + localStorage.getItem('vession.quick.last.education'))).log.map((e) => ({ stage: e.stage, source: e.source, fields: e.fields }))`);
  await shot('journey-04-review');
  // make: through the existing exporter
  const t0 = Date.now(); await click('#make');
  await until(`!!document.querySelector('.made video')`, 'finished video', 600_000);
  result.video = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r)));
    return { heading: document.querySelector('main h1')?.textContent, duration: v.duration, width: v.videoWidth, height: v.videoHeight, download: !!document.querySelector('#download') }; })()`);
  result.video.seconds = Math.round((Date.now() - t0) / 1000);
  assert.equal(result.video.heading, 'You made a video!'); assert.ok(result.video.duration > 3 && result.video.download);
  const final = await project(); assert.equal(final.scenes[0].onScreenText, 'Pedals turn the chain'); assert.equal(final.scenes[1].onScreenText, 'The wheel moves you forward');
  assert.ok(final.script.includes('That is how a bicycle works.') && final.title === 'How a bicycle works');
  await shot('journey-05-made'); result.ok = true;
} catch (error) { result.error = String(error.message ?? error).slice(0, 400); }
finally { writeFileSync(`${out}/journey.json`, JSON.stringify(result, null, 2)); await browser.close().catch(() => {}); server.kill(); }
console.log(JSON.stringify(result, null, 2)); process.exitCode = result.ok ? 0 : 1;
