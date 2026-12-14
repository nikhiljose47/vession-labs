#!/usr/bin/env node
/* global fetch */
// Browser walkthrough of ALL FOUR Create stages with answers from a real external AI assistant (the `claude` command-line tool, called as a person would paste
// from any assistant; it is NOT part of Vession and nothing here ships). Each stage: Prepare AI instructions -> Copy -> ask the assistant -> paste -> automatic check.
//   node tools/creator/ai-journey-demo.mjs [3d|2d ...]      writes local/creator/ai-journey/*.png and record.json (and the exported videos' names)
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = Number(process.env.DEMO_PORT ?? 4398), origin = `http://127.0.0.1:${port}`, out = 'local/creator/ai-journey';
mkdirSync(out, { recursive: true });
const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ['3d', '2d']);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const q = JSON.stringify, read = (e) => browser.evaluate(e);
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(4000));
const record = existsSync(`${out}/record.json`) ? JSON.parse(readFileSync(`${out}/record.json`, 'utf8')) : {};
const save = () => writeFileSync(`${out}/record.json`, JSON.stringify(record, null, 1));
async function until(e, label, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(250); }
  await shot(`failure-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`);
  throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')} | page: ${await read(`document.querySelector('main')?.innerText.slice(0, 700)`)}`);
}
const click = async (s, t) => { await until(`!!document.querySelector(${q(s)}) && !document.querySelector(${q(s)}).disabled`, s, t); await read(`document.querySelector(${q(s)}).click()`); };
const put = async (s, v) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(v)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`); };
const choose = async (s, v) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(v)}; t.dispatchEvent(new Event('change')); })()`); };
const askAI = (prompt) => { const r = spawnSync('claude', ['-p', '--tools', '', '--no-session-persistence', '--output-format', 'text'], { input: prompt, encoding: 'utf8', maxBuffer: 5e7, timeout: 600_000 }); if (!r.stdout?.trim()) throw new Error(`the AI assistant returned nothing: ${String(r.stderr).slice(0, 200)}`); return r.stdout; };
/** One stage: prepare, copy, ask the assistant, paste. A refused answer gets one correction round (the copyable correction request), as a person would. */
async function stage(label, rec) {
  await read(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }`);
  await click('#prepare'); await until(`!!document.querySelector('#reply')`, `${label} panel`); await click('#copy');
  const prompt = await read('window.__copied'); const t0 = Date.now(); let reply = askAI(prompt);
  rec[label] = { promptChars: prompt.length, aiSeconds: Math.round((Date.now() - t0) / 1000), replyChars: reply.length, corrections: 0 };
  await put('#reply', reply);
  for (let round = 0; round < 2; round++) {
    const state = await until(`!!document.querySelector('.story-ok') || !!document.querySelector('.ai-panel .note.bad') || /Step [2-4] of 4/.test(document.body.innerText) && !document.querySelector('#reply')`, `${label} result`, 60_000).then(() => read(`!!document.querySelector('.ai-panel .note.bad') ? 'bad' : 'ok'`));
    if (state === 'ok') return;
    rec[label].problems = (rec[label].problems ?? []).concat(await read(`document.querySelector('.ai-panel .note.bad').innerText`));
    await click('#copy-fix'); const fix = await read('window.__copied'); rec[label].corrections++; reply = askAI(fix); await put('#reply', reply);
  }
  await until(`!document.querySelector('.ai-panel .note.bad')`, `${label} still refused`, 30_000);
}
async function start(purpose, idea, seconds, fictional) {
  await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click(`a[href="/create/${purpose}"]`); await until(`!!document.querySelector('#idea')`, 'question');
  await put('#idea', idea); await choose('#length', String(seconds)); await read(`document.querySelectorAll('input[name=kind]')[${fictional ? 0 : 1}].click()`);
}
const waitEnd = async (label) => { await until(`/Step \\d of 4/.test(document.body.innerText)`, label); };

try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* not up yet */ } await delay(500); }
  await browser.start(); await browser.resize(1280, 900);
  if (want.has('3d')) {
    const rec = record.scene3d = {};
    await start('storytelling', 'A courier delivers a parcel to a customer at a country road. The customer thanks her and takes it inside.', 30, true);
    await shot('3d-1-question'); await stage('stage1-story', rec); await waitEnd('3d stage 2'); await shot('3d-2-route');
    await click('input[name=route][value=object3d]'); await until(`!!document.querySelector('#prepare')`, '3d design'); await shot('3d-3-design-question');
    await stage('stage2-assets', rec); await until(`!!document.querySelector('#prepare') && /scene/i.test(document.querySelector('main').innerText)`, '3d scenes'); await shot('3d-4-scenes-question');
    rec.design = await read(`(() => { const j = JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.storytelling'))); return j.design; })()`);
    await click('#prepare'); await until(`!!document.querySelector('#reply')`, 'plan panel'); await click('#copy');
    const planPrompt = await read('window.__copied'); let reply = askAI(planPrompt); rec['stage3-scenes'] = { promptChars: planPrompt.length, replyChars: reply.length, corrections: 0 };
    await put('#reply', reply);
    for (let round = 0; round < 2; round++) {
      await until(`!!document.querySelector('.ai-panel .note.bad') || !!document.querySelector('#export') || !!document.querySelector('.story-ok')`, 'plan result', 120_000);
      if (!(await read(`!!document.querySelector('.ai-panel .note.bad')`))) break;
      rec['stage3-scenes'].problems = (rec['stage3-scenes'].problems ?? []).concat(await read(`document.querySelector('.ai-panel .note.bad').innerText`));
      await click('#copy-fix'); reply = askAI(await read('window.__copied')); rec['stage3-scenes'].corrections++; await put('#reply', reply);
    }
    await until(`!!document.querySelector('.player-host') && !!document.querySelector('#export')`, '3d review', 300_000); await delay(5000); await shot('3d-5-review');
    rec.plan = await read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.storytelling'))).plan`);
    await click('#export'); await until(`document.querySelector('main').innerText.includes('Your video is ready')`, '3d export', 1_200_000); await shot('3d-6-exported');
    rec.exported = await read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.storytelling'))).exported`); save();
  }
  if (want.has('2d')) {
    const rec = record.scene2d = {};
    await start('education', 'Explain to 10-year-olds how a seed becomes a plant: it needs water, light and soil.', 60, false);
    await stage('stage1-story', rec); await waitEnd('2d stage 2'); await shot('2d-2-route');
    await click('input[name=route][value=native2d]'); await click('#use-2d'); await until(`!!document.querySelector('#prepare')`, '2d look'); await shot('2d-3-look-question');
    await stage('stage2-look', rec); await until(`!!document.querySelector('#prepare')`, '2d scenes'); await shot('2d-4-scenes-question');
    await stage('stage3-scenes', rec);
    await until(`!!document.querySelector('.made video')`, '2d video', 900_000); await shot('2d-5-video');
    rec.video = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r))); return { duration: v.duration, width: v.videoWidth, height: v.videoHeight, src: v.currentSrc.slice(-120) }; })()`); save();
  }
  record.ok = true;
} catch (e) { record.error = String(e.message).slice(0, 1500); console.error(record.error); } finally { save(); console.log(JSON.stringify(record, null, 1).slice(0, 4000)); await browser.close?.().catch(() => {}); server.kill(); process.exit(record.error ? 1 : 0); }
