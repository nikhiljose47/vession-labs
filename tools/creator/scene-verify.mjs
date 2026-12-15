#!/usr/bin/env node
// Verifies Create correction paths in a real browser (CDP): export + download, one-scene correction, picture replacement, reload.
// Pasted AI answers are FIXTURES written here, not a real assistant. Writes local/creator/scene-verify/. Usage: node tools/creator/scene-verify.mjs [lever|pictures ...]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = Number(process.env.DEMO_PORT ?? 4397), origin = `http://127.0.0.1:${port}`, out = 'local/creator/scene-verify';
mkdirSync(out, { recursive: true });
const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ['pip', 'kite', 'lever']);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = process.env.DEMO_EXTERNAL ? null : spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e), q = JSON.stringify;
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(4000));
async function until(e, label, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(250); }
  await shot(`failure-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`);
  throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')} | page: ${String(await read(`document.querySelector('main')?.innerText.slice(0, 600)`)).replace(/\n+/g, ' / ')}`);
}
const click = async (s, timeout) => { await until(`!!document.querySelector(${q(s)}) && !document.querySelector(${q(s)}).disabled`, s, timeout); await read(`document.querySelector(${q(s)}).click()`); };
const type = async (s, text) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(text)}; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); })()`); };
const choose = async (s, value) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(value)}; t.dispatchEvent(new Event('change')); })()`); };
const text = () => read(`document.querySelector('main')?.innerText ?? ''`);
const record = existsSync(`${out}/record.json`) ? JSON.parse(readFileSync(`${out}/record.json`, 'utf8')) : {};
const save = () => writeFileSync(`${out}/record.json`, JSON.stringify(record, null, 1));
const jr = (purpose) => read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.${purpose}')))`);

/** Capture the live prompt, parse its reply envelope, and paste a complete reply (a FIXTURE written here). */
async function copyPrompt() { await read(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }`); await click('#copy'); return read('window.__copied'); }
async function pasteStory(build) {
  await click('#prepare'); await until(`!!document.querySelector('#reply')`, 'ai panel');
  const prompt = await copyPrompt(), env = JSON.parse(prompt.slice(prompt.indexOf('REPLY SHAPE:') + 12).trim().split('\nOWNER NOTES')[0]);
  const reply = { ...env, proposals: [build()] }; await type('#reply', JSON.stringify(reply));
  await until(`/Step 2 of 4/.test(document.body.innerText)`, 'automatic Stage 2', 30_000); return { prompt, reply };
}
async function start(purpose, idea, seconds, fictional) {
  await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click(`a[href="/create/${purpose}"]`); await until(`!!document.querySelector('#idea')`, 'story question'); await type('#idea', idea);
  await choose('#length', String(seconds)); await read(`document.querySelectorAll('input[name=kind]')[${fictional ? 0 : 1}].click()`);
}
const envelope = (prompt) => { const i = prompt.indexOf('{"version":1'); let d = 0, j = i; for (; j < prompt.length; j++) { if (prompt[j] === '{') d++; if (prompt[j] === '}' && --d === 0) break; } return JSON.parse(prompt.slice(i, j + 1)); };
const planReply = (prompt, plan) => { const e = envelope(prompt); return JSON.stringify({ version: 1, storyId: e.storyId, revision: e.revision, plan: { id: 'plan', title: plan.title, revision: 1, mode: plan.mode, aspect: plan.aspect, fps: 30, durationFrames: plan.scenes.at(-1).end, audio: { mode: 'none' }, scenes: plan.scenes } }); };
const R = (id, recipeId, params) => ({ id, recipeId, params });
const shift = (frames, c) => ({ ...c, zoom: c.zoom.map((k) => ({ ...k, frame: k.frame + frames })) });
const sc = (i, recipes, objects = [], extra = {}) => ({ id: `sc-${i + 1}`, start: i * 180, end: (i + 1) * 180, recipes, objects, ...extra, ...(extra.camera ? { camera: shift(i * 180, extra.camera) } : {}) });

async function finishExport(label, purpose) {
  await until(`!!document.querySelector('#export')`, 'review', 300_000); await delay(3500); await shot(`${label}-5-review`);
  await click('#export'); record[label].progressSeen = []; await until(`(() => { const e = document.querySelector('.export-progress'); window.__p = window.__p || []; if (e) window.__p.push(e.querySelector('progress').value + '|' + e.innerText.trim().slice(0, 40)); return false; })() || document.querySelector('main').innerText.includes('Your video is ready') || !!document.querySelector('.note.bad')`, 'export', 1_800_000); record[label].progressSeen = [...new Set(await read('window.__p'))].slice(0, 30); await until(`document.querySelector('main').innerText.includes('Your video is ready') || !!document.querySelector('.note.bad')`, 'export', 1_800_000);
  const j = await jr(purpose); record[label].exported = j.exported; record[label].error = await read(`document.querySelector('.note.bad')?.textContent ?? null`); save(); await shot(`${label}-6-exported`);
}


const lever = (title, stage) => [R('lv', 'lever', { effort: 2, effortArm: 3, load: 6, loadArm: 1, title, stage })];
const stories = () => pasteStory(() => ({ title: 'Why a lever helps', logline: 'A small effort far from the pivot can balance a large load close to it.', objective: 'Students can show that 2 N at 3 m balances 6 N at 1 m, because both moments are 6 N·m.', synopsis: 'Five short scenes on one lever diagram.',
  script: 'A lever turns about a fulcrum. The effort is 2 newtons at 3 metres. The load is 6 newtons at 1 metre. Both turning effects are 6 newton metres, so the lever balances.',
  characters: [], locations: [{ id: 'board', name: 'Teaching board', description: 'a plain page for diagrams' }], beats: [], claims: [{ text: 'Moment = force x distance from the fulcrum; a lever balances when the moments are equal.', source: 'the person�s idea', status: 'sourced' }],
  sequences: [{ id: 'seq-lever', goal: 'Show the balance', scenes: ['What a lever is', 'The effort side: 2 N at 3 m', 'The load side: 6 N at 1 m', 'Equal moments: 6 = 6', 'Recap'].map((purpose, i) => ({ id: `sc-${i + 1}`, purpose, seconds: 6, location: 'board', participants: [], events: ['the lever diagram is shown'], narration: purpose, caption: purpose, propsNeeded: [], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same board'] })) }] }));
const png = (name) => { const dir = 'local/assets2d/quarantine', hit = readdirSync(dir).find((d) => existsSync(`${dir}/${d}/manifest.json`) && JSON.parse(readFileSync(`${dir}/${d}/manifest.json`, 'utf8')).file === name && existsSync(`${dir}/${d}/art.png`)); return readFileSync(`${dir}/${hit}/art.png`).toString('base64'); };
const upload = (sel, b64, name) => read(`(() => { const b = Uint8Array.from(atob(${q(b64)}), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([b], ${q(name)}, { type: 'image/png' })); const i = document.querySelector(${q(sel)}); i.files = dt.files; })()`);
const reload = async () => { await read('location.reload()'); await delay(1500); await until(`!!document.querySelector('main')`, 'reload'); };
const J = () => read(`(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('vession.journey.v1.')); return k ? JSON.parse(localStorage.getItem(k)) : null; })()`);

try {
  await browser.start(); await browser.resize(1280, 900);
  if (want.has('lever')) {
    const rec = record.lever = {};
    await start('education', 'Explain to a class why a lever makes lifting easier: 2 N pushed 3 m from the fulcrum balances 6 N at 1 m, because both turning effects are 6 N·m.', 30, false);
    await stories();
    await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#shape-set')`, 'scene design');
    await read(`document.querySelector('input[name=plan-mode][value="2d"]').click()`); await delay(300);
    await click('#use-scene'); await until(`!!document.querySelector('#reply')`, 'plan exchange');
    const prompt = await copyPrompt();
    const plan = { title: 'Why a lever helps', mode: '2d', aspect: '16:9', scenes: [['What a lever is', 'setup'], ['Effort 2 N at 3 m', 'effort'], ['Load 6 N at 1 m', 'load'], ['Equal moments balance', 'balance'], ['Recap: 6 N·m = 6 N·m', 'full']].map(([t, st], i) => sc(i, lever(t, st))) };
    await type('#reply', planReply(prompt, plan)); await until(`/Your scenes|Make my preview|Saved|needs fixing/.test(document.body.innerText)`, 'plan answered', 60_000);
    await click('#use-scene-plan', 300_000);
    await finishExport('lever', 'education');
    // download: the page's own button fetches the saved MP4; check the bytes really are an MP4 and the button exists
    rec.downloadButton = await read(`!!document.querySelector('#download')`);
    rec.downloadBytes = await read(`(async () => { let blob = null, name = null; const mk = URL.createObjectURL; URL.createObjectURL = (b) => { blob = b; return mk.call(URL, b); }; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { name = this.download; }; document.querySelector('#download').click(); for (let i = 0; i < 100 && !name; i++) await new Promise((r) => setTimeout(r, 100)); HTMLAnchorElement.prototype.click = click; if (!blob) return { error: 'no file produced' }; const b = new Uint8Array(await blob.arrayBuffer()); return { name, bytes: b.length, ftyp: String.fromCharCode(...b.slice(4, 8)) }; })()`);
    save();
    // one-scene correction: replace only scene 3 (a fixture reply that changes its title)
    await until(`!!document.querySelector('#improve')`, 'improve panel'); await read(`document.querySelector('#improve').open = true`);
    await click('#fix-sc-3'); await choose('#fix-choice', 'text'); await type('#fix-note', 'Say the load side as "Load 6 N at 1 m: 6 N·m".'); await click('#fix-go');
    await until(`!!document.querySelector('#reply')`, 'fix prompt'); const fp = await copyPrompt(), fe = envelope(fp);
    const fixedScene = { ...sc(2, lever('Load 6 N at 1 m = 6 N·m', 'load')) };
    await type('#reply', JSON.stringify({ version: 1, storyId: fe.storyId, revision: fe.revision, plan: { id: 'plan', title: plan.title, revision: 1, mode: '2d', aspect: '16:9', fps: 30, durationFrames: 900, audio: { mode: 'none' }, scenes: [fixedScene] } }));
    await until(`document.body.innerText.includes('other scene(s) unchanged') || !!document.querySelector('.note.bad')`, 'fix applied', 30_000);
    rec.fixText = await read(`document.querySelector('#improve p.note')?.textContent ?? document.querySelector('.note.bad')?.textContent ?? null`);
    const before = await J(); rec.fixTitles = before.plans?.p01?.plan?.scenes?.map((s) => s.recipes[0].params.title);
    await reload(); const after = await J();
    rec.reloadKeptFix = JSON.stringify(after.plans?.p01?.plan?.scenes?.map((s) => s.recipes[0].params.title)) === JSON.stringify(rec.fixTitles);
    rec.reloadKeptEarlierVideo = !!after.exported?.file; rec.pageAfterReload = (await text()).slice(0, 200).replace(/\n+/g, ' / ');
    await browser.navigate(`${origin}/create/video`); await until(`document.querySelector('main')?.innerText.length > 20`, 'my videos');
    rec.createdListed = await read(`/Your created videos/.test(document.body.innerText) && /video-plan-720p/.test(document.body.innerText)`);
    await shot('lever-my-videos');
    await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'home'); await click('a[href="/create/education"]'); await until(`!!document.querySelector('#idea')`, 'fresh story question');
    rec.freshIdea = await read(`document.querySelector('#idea').value`); rec.freshStep = await read(`/Step 1 of 4/.test(document.body.innerText)`);
    save(); await shot('lever-fix-reload');
  }
  if (want.has('pictures')) {
    const rec = record.pictures = {};
    await start('education', 'Explain to a class why a lever makes lifting easier: 2 N pushed 3 m from the fulcrum balances 6 N at 1 m, because both turning effects are 6 N�·m.', 30, false);
    await stories();
    await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#pic-source')`, 'scene design');
    await read(`document.querySelectorAll('#pic-source input[type=radio]')[1].click()`); await delay(500);
    await click('#use-scene'); await until(`!!document.querySelector('#pic-file-sc-1')`, 'picture rows');
    const thumbOf = () => read(`document.querySelector('#pic-sc-1 img')?.src?.slice(-40) ?? null`);
    await upload('#pic-file-sc-1', png('tree.png'), 'tree.png'); await click('#pic-sc-1 button.btn.sm:not(.link)'); await until(`!!document.querySelector('#pic-sc-1 img')`, 'first picture', 60_000);
    rec.first = await thumbOf(); const j1 = await J(); rec.firstPictures = (j1.pictures ?? []).map((p) => p.scene + ':' + String(p.assetId ?? p.sha ?? '').slice(0, 12));
    await upload('#pic-file-sc-1', png('bush1.png'), 'bush.png'); await until(`/Replace picture/.test(document.querySelector('#pic-sc-1').innerText)`, 'replace offered');
    await click('#pic-sc-1 button.btn.sm:not(.link)'); await delay(2500);
    const j2 = await J(); rec.secondPictures = (j2.pictures ?? []).map((p) => p.scene + ':' + String(p.assetId ?? p.sha ?? '').slice(0, 12)); rec.replaced = JSON.stringify(rec.firstPictures) !== JSON.stringify(rec.secondPictures);
    rec.rightsResetOnReplace = (j2.pictures ?? []).find((p) => p.scene === 'sc-1')?.rights === false;
    await reload(); const j3 = await J(); rec.reloadKept = JSON.stringify((j3.pictures ?? []).map((p) => p.scene + ':' + String(p.assetId ?? p.sha ?? '').slice(0, 12))) === JSON.stringify(rec.secondPictures);
    await shot('pictures-replaced-reload'); save();
  }
  save();
} catch (e) { record.error = String(e.message).slice(0, 800); save(); console.error(e.message); process.exitCode = 1; }
finally { await browser.close().catch(() => {}); server?.kill(); }
