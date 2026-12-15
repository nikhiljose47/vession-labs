#!/usr/bin/env node
// Three short acceptance videos through the NORMAL Create page in a real browser (Chrome/Edge via CDP), on the 2D / 2.5D scene-plan route:
//   pip     30 s, 16:9, layered 2.5D: a dog at a village fair (balloon stall, fruit stall, fountain square, red balloon)
//   kite    30 s, 9:16: a child carries a red kite along a country path, sees another child at a school gate and returns it
//   lever   30 s, 16:9, flat 2D: why a lever makes lifting easier (2 N at 3 m balances 6 N at 1 m)
// The "AI answers" (the story and the scene plan) are written by THIS script and pasted exactly as a person would paste them:
// they are labelled FIXTURES, never the output of a real AI assistant. The dog picture is the CC0 Openclipart bull terrier from local quarantine,
// added through the page's own "Add picture" control as a private, project-local cut-out (the rights statement is the source page's CC0 licence,
// pending the owner's confirmation); nothing is approved or promoted.
//   node tools/creator/scene-videos-demo.mjs [pip|kite|lever ...]      writes local/creator/scene-videos/*.png and record.json
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = Number(process.env.DEMO_PORT ?? 4397), origin = `http://127.0.0.1:${port}`, out = 'local/creator/scene-videos';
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
const camera = (z0, z1, end = 179) => ({ zoom: [{ frame: 0, value: z0 }, { frame: end, value: z1 }], interpolation: 'ease-in-out' });
const shift = (frames, c) => ({ ...c, zoom: c.zoom.map((k) => ({ ...k, frame: k.frame + frames })) });
const sc = (i, recipes, objects = [], extra = {}) => ({ id: `sc-${i + 1}`, start: i * 180, end: (i + 1) * 180, recipes, objects, ...extra, ...(extra.camera ? { camera: shift(i * 180, extra.camera) } : {}) });

async function finishExport(label, purpose) {
  await until(`!!document.querySelector('#export')`, 'review', 300_000); await delay(3500); await shot(`${label}-5-review`);
  await click('#export'); await until(`document.querySelector('main').innerText.includes('Your video is ready') || !!document.querySelector('.note.bad')`, 'export', 1_800_000);
  const j = await jr(purpose); record[label].exported = j.exported; record[label].error = await read(`document.querySelector('.note.bad')?.textContent ?? null`); save(); await shot(`${label}-6-exported`);
}
const dogCutout = () => { const dir = 'local/assets2d/quarantine', hit = readdirSync(dir).find((d) => d.startsWith('1d1ca48ae0b8')); return readFileSync(`${dir}/${hit}/art.png`).toString('base64'); };

try {
  await browser.start(); await browser.resize(1280, 900);

  if (want.has('pip')) {
    const rec = record.pip = {};
    await start('storytelling', 'Pip, a small white dog, arrives at a village fair, notices a red balloon at the balloon stall, stops at the fruit stall, and rests by the fountain square beside the balloon.', 30, true);
    await shot('pip-1-question');
    const ex = await pasteStory(() => ({ title: 'Pip at the village fair', logline: 'A small dog spends an afternoon at the village fair.', objective: 'A gentle picture story about a dog and a red balloon.', synopsis: 'Five short scenes, from the fair lane to the fountain square.',
      script: 'Pip arrives at the fair. A red balloon bobs at the balloon stall. Pip stops at the fruit stall. Then Pip reaches the fountain square, where the balloon is tied to a bench. Pip rests beside it.',
      characters: [{ id: 'pip', name: 'Pip', role: 'dog', identity: 'a small white dog with black ears and a black nose' }],
      locations: [{ id: 'lane', name: 'Village fair lane', description: 'a road past a balloon stall and a fruit stall, with houses and trees' }, { id: 'square', name: 'Fountain square', description: 'a stone fountain with houses, trees and a bench' }],
      beats: ['arrive', 'notice', 'stop', 'reach', 'rest'], claims: [],
      sequences: [{ id: 'seq-fair', goal: 'A day at the fair', scenes: [
        { id: 'sc-1', purpose: 'Pip arrives at the village fair', seconds: 6, location: 'lane', participants: ['pip'], events: ['Pip stands at the start of the fair lane'], narration: 'Pip arrives at the village fair.', caption: 'Pip arrives at the fair', propsNeeded: [], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same small white dog'] },
        { id: 'sc-2', purpose: 'Pip notices the red balloon at the balloon stall', seconds: 6, location: 'lane', participants: ['pip'], events: ['a red balloon is tied above the balloon stall'], narration: 'A red balloon bobs above the balloon stall.', caption: 'A red balloon', propsNeeded: ['red balloon'], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same lane'] },
        { id: 'sc-3', purpose: 'Pip stops at the fruit stall', seconds: 6, location: 'lane', participants: ['pip'], events: ['Pip stands near the fruit stall'], narration: 'Pip stops at the fruit stall.', caption: 'The fruit stall', propsNeeded: [], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same lane'] },
        { id: 'sc-4', purpose: 'Pip reaches the fountain square', seconds: 6, location: 'square', participants: ['pip'], events: ['the red balloon is tied to the bench by the fountain'], narration: 'At the fountain square the balloon is tied to a bench.', caption: 'The fountain square', propsNeeded: ['red balloon'], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same dog and balloon'] },
        { id: 'sc-5', purpose: 'Pip rests by the fountain', seconds: 6, location: 'square', participants: ['pip'], events: ['Pip sits calmly beside the bench'], narration: 'Pip rests beside the fountain.', caption: 'A calm ending', propsNeeded: ['red balloon'], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same square'] }] }] }));
    rec.stage1Fixture = ex.reply; await shot('pip-2-stage2');
    await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#pic-source')`, 'scene design'); await shot('pip-3-design-before-picture');
    rec.gapsBefore = await read(`document.querySelector('#gaps')?.innerText ?? null`);
    // the dog: a private, project-local cut-out added through the page's own control (rights from the CC0 source page; the owner still has to confirm)
    await read(`(async () => { const b = Uint8Array.from(atob(${q(dogCutout())}), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([b], 'bull-terrier.png', { type: 'image/png' })); const i = document.querySelector('input[type=file][id^="cut-"]'); i.files = dt.files; })()`);
    await click('#gaps .pic-row button, #gaps button.btn.sm:not(.link)'); await until(`!!document.querySelector('.pic-row input[type=checkbox]')`, 'cut-out added', 60_000);
    await read(`(() => { const [rights, shows] = document.querySelectorAll('.pic-row input[type=checkbox]'); rights.click(); })()`);
    await until(`!document.querySelectorAll('.pic-row input[type=checkbox]')[1].disabled`, 'rights ticked'); await read(`document.querySelectorAll('.pic-row input[type=checkbox]')[1].click()`);
    await until(`!document.querySelector('#gaps')`, 'gaps cleared'); await shot('pip-4-design-covered'); rec.coveredText = await text();
    await click('#use-scene'); await until(`!!document.querySelector('#reply')`, 'plan exchange');
    const prompt = await copyPrompt(); rec.promptChars = prompt.length; rec.promptHasHints = /PER-SCENE HINTS/.test(prompt);
    const dogId = /"assetId":"(own-[0-9a-f]{12})"/.exec(prompt)?.[1]; if (!dogId) throw new Error('the dog picture is not offered in the plan prompt');
    const pip = (x, h = 0.22) => ({ id: 'pip', type: 'image', assetId: dogId, x, y: 0.88 - h / 2, w: h * (900 / 667) * (9 / 16), h, anchor: [0.5, 0.5], depth: 0.67 });
    const house = (id, x, base, height, d, wall, roof, label) => R(id, 'building', { x, base, height, depth: d, wall, roof, ...(label ? { label } : {}) });
    const lane = (stalls) => [R('land', 'landscape', {}), R('road', 'road', { x: 0.5, base: 1.02, height: 0.5, nearWidth: 0.8, farWidth: 0.07, depth: 0.4, marks: true }), house('h1', 0.17, 0.6, 0.3, 0.23, '#E8C9A0', '#B5523B'), house('h2', 0.86, 0.6, 0.26, 0.23, '#D9E4C5', '#7A4B2A'), R('tr1', 'tree', { x: 0.04, base: 0.68, height: 0.34, depth: 0.3 }), R('tr2', 'tree', { x: 0.94, base: 0.66, height: 0.3, depth: 0.3, kind: 'pine' }), ...stalls, R('fol', 'foliage', { x: 0.03, base: 1.02, height: 0.27, depth: 0.9 }), R('fol2', 'foliage', { x: 0.98, base: 1.02, height: 0.22, depth: 0.9, leaf: '#3B8D3F' })];
    const square = () => [R('land', 'landscape', { palette: 'square' }), house('h1', 0.12, 0.6, 0.32, 0.2, '#E8C9A0', '#B5523B'), house('h2', 0.9, 0.6, 0.3, 0.2, '#F0D9B5', '#8E4B34', 'Bakery'), R('tr1', 'tree', { x: 0.27, base: 0.62, height: 0.3, depth: 0.28 }), R('tr2', 'tree', { x: 0.74, base: 0.62, height: 0.28, depth: 0.28 }),
      R('fnt', 'fountain', { x: 0.5, base: 0.7, height: 0.36, depth: 0.45 }), R('bn', 'bench', { x: 0.78, base: 0.78, height: 0.12, depth: 0.5 }), R('fol', 'foliage', { x: 0.03, base: 1.02, height: 0.27, depth: 0.9 })];
    const plan = { title: 'Pip at the village fair', mode: '2.5d', aspect: '16:9', scenes: [
      sc(0, lane([R('st1', 'stall', { x: 0.3, base: 0.64, height: 0.22, depth: 0.32, goods: 'balloons' }), R('st2', 'stall', { x: 0.72, base: 0.62, height: 0.2, depth: 0.32, goods: 'fruit' })]), [pip(0.5)], { camera: camera(1, 1.06) }),
      sc(1, lane([R('st1', 'stall', { x: 0.28, base: 0.78, height: 0.44, depth: 0.5, goods: 'balloons' }), R('bal', 'balloon', { x: 0.45, base: 0.5, height: 0.17, depth: 0.52, color: '#D62828', attach: { to: 'st1-counter', anchor: 'top', dx: 0.07, dy: -0.01 } })]), [pip(0.66)], { camera: camera(1, 1.07) }),
      sc(2, lane([R('st2', 'stall', { x: 0.3, base: 0.78, height: 0.42, depth: 0.5, goods: 'fruit' }), R('fb', 'fruit-basket', { x: 0.46, base: 0.8, height: 0.1, depth: 0.56 })]), [pip(0.64)], { camera: camera(1.06, 1) }),
      sc(3, [...square(), R('bal', 'balloon', { x: 0.7, base: 0.5, height: 0.17, depth: 0.52, color: '#D62828', attach: { to: 'bn-seat', anchor: 'top', dx: 0.02, dy: -0.01 } })], [pip(0.62)], { camera: camera(1, 1.06) }),
      sc(4, [...square(), R('bal', 'balloon', { x: 0.7, base: 0.5, height: 0.17, depth: 0.52, color: '#D62828', attach: { to: 'bn-seat', anchor: 'top', dx: 0.02, dy: -0.01 } })], [pip(0.62)], { camera: camera(1.06, 1) })] };
    rec.planFixture = true;
    await type('#reply', planReply(prompt, plan)); await until(`/Your scenes|Make my preview|Saved/.test(document.body.innerText)`, 'plan accepted', 60_000);
    await shot('pip-4b-plan'); await click('#use-scene-plan', 300_000); await finishExport('pip', 'storytelling');
  }

  if (want.has('kite')) {
    const rec = record.kite = {};
    await start('storytelling', 'A child carries a red kite along a country path, sees another child at a school gate and returns the kite that child had lost.', 30, true);
    const ex = await pasteStory(() => ({ title: 'The lost red kite', logline: 'A child finds a kite on a country path and returns it at the school gate.', objective: 'A short, kind story about returning what is not yours.', synopsis: 'Five short scenes along a country path to a school gate.',
      script: 'Mina walks along a country path carrying a red kite. She reaches the school gate. Another child, Ravi, is waiting there, looking for his kite. Mina hands it back. Ravi smiles and waves.',
      characters: [{ id: 'mina', name: 'Mina', role: 'child', identity: 'a child in a green shirt' }, { id: 'ravi', name: 'Ravi', role: 'child', identity: 'a child in a yellow shirt' }],
      locations: [{ id: 'path', name: 'Country path', description: 'a dirt path through green fields with trees' }, { id: 'gate', name: 'School gate', description: 'a school building behind an open gate, with trees' }],
      beats: ['carry', 'arrive', 'meet', 'return', 'smile'], claims: [],
      sequences: [{ id: 'seq-kite', goal: 'Return the kite', scenes: [
        { id: 'sc-1', purpose: 'Mina walks along the country path with the red kite', seconds: 6, location: 'path', participants: ['mina'], events: ['Mina walks carrying the red kite'], narration: 'Mina walks along the country path with a red kite.', caption: 'A red kite', propsNeeded: ['red kite'], actionsNeeded: ['walk'], entry: {}, exit: {}, continuity: ['same kite'] },
        { id: 'sc-2', purpose: 'Mina keeps walking toward the school', seconds: 6, location: 'path', participants: ['mina'], events: ['Mina keeps walking with the kite'], narration: 'She keeps going, the kite held high.', caption: 'Toward the school', propsNeeded: ['red kite'], actionsNeeded: ['walk'], entry: {}, exit: {}, continuity: ['same kite'] },
        { id: 'sc-3', purpose: 'Mina sees Ravi at the school gate', seconds: 6, location: 'gate', participants: ['mina', 'ravi'], events: ['Ravi stands at the school gate'], narration: 'At the school gate another child is looking around.', caption: 'At the school gate', propsNeeded: ['red kite'], actionsNeeded: ['walk'], entry: {}, exit: {}, continuity: ['same kite'] },
        { id: 'sc-4', purpose: 'Mina returns the kite to Ravi', seconds: 6, location: 'gate', participants: ['mina', 'ravi'], events: ['the kite passes from Mina to Ravi'], narration: 'It is his kite. Mina hands it back.', caption: 'The kite is returned', propsNeeded: ['red kite'], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same kite'] },
        { id: 'sc-5', purpose: 'Ravi smiles and waves', seconds: 6, location: 'gate', participants: ['mina', 'ravi'], events: ['Ravi holds the kite and waves'], narration: 'Ravi smiles and waves.', caption: 'Thank you', propsNeeded: ['red kite'], actionsNeeded: ['wave'], entry: {}, exit: {}, continuity: ['same kite'] }] }] }));
    rec.stage1Fixture = ex.reply;
    await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#shape-set')`, 'scene design');
    await read(`document.querySelector('input[name=scene-shape][value="9:16"]').click()`); await until(`document.querySelector('input[name=scene-shape][value="9:16"]').checked`, 'tall chosen');
    await read(`document.querySelector('input[name=plan-mode][value="2d"]').click()`); await delay(300);
    await shot('kite-1-design'); rec.designText = await text();
    await click('#use-scene'); await until(`!!document.querySelector('#reply')`, 'plan exchange');
    const prompt = await copyPrompt(); rec.promptChars = prompt.length; rec.promptAspect = /plan\.aspect is "9:16"/.test(prompt);
    const path = [R('land', 'landscape', {}), R('road', 'road', { x: 0.5, base: 1.02, height: 0.55, nearWidth: 0.9, farWidth: 0.1, depth: 0.4, marks: false }), R('tr1', 'tree', { x: 0.1, base: 0.5, height: 0.24, depth: 0.3 }), R('tr2', 'tree', { x: 0.9, base: 0.48, height: 0.22, depth: 0.3, kind: 'pine' })];
    const gate = [R('land', 'landscape', {}), R('sch', 'building', { x: 0.5, base: 0.5, height: 0.3, depth: 0.2, wall: '#E8C9A0', roof: '#B5523B', label: 'School' }), R('gt', 'gate', { x: 0.5, base: 0.66, height: 0.2, depth: 0.4 }), R('tr1', 'tree', { x: 0.1, base: 0.62, height: 0.26, depth: 0.3 }), R('tr2', 'tree', { x: 0.92, base: 0.62, height: 0.26, depth: 0.3 })];
    const kid = (id, from, shirt, script, extra = {}) => R(id, 'cutout-actor', { from, groundY: 0.9, height: 0.3, color: shirt, script, ...extra });
    // the kite is authored at the carrier's hand (x of the figure, hand height) and attached to that hand: it then follows the hand between the stated frames
    const kite = (id, who, x, extra = {}) => R(id, 'kite', { x: x + 0.05, base: 0.52, tie: [x, 0.77], height: 0.14, depth: 0.57, color: '#D62828', attach: { to: `${who}-handr`, anchor: 'top', ...extra.attach }, ...(extra.show ? { show: extra.show } : {}) });
    const give = 3 * 180 + 105;
    const plan = { title: 'The lost red kite', mode: '2d', aspect: '9:16', scenes: [
      sc(0, [...path, kid('mina', 0.05, '#2E8B57', [{ action: 'walk', to: 0.5, seconds: 5.5 }]), kite('kt', 'mina', 0.07)]),
      sc(1, [...path, kid('mina', 0.5, '#2E8B57', [{ action: 'walk', to: 0.93, seconds: 5.5 }]), kite('kt', 'mina', 0.52)]),
      sc(2, [...gate, kid('mina', 0.05, '#2E8B57', [{ action: 'walk', to: 0.45, seconds: 5.5 }]), kid('ravi', 0.72, '#F1C40F', [{ action: 'idle', seconds: 5.5 }]), kite('kt', 'mina', 0.07)]),
      sc(3, [...gate, kid('mina', 0.4, '#2E8B57', [{ action: 'walk', to: 0.52, seconds: 3 }, { action: 'idle', seconds: 2.5 }]), kid('ravi', 0.66, '#F1C40F', [{ action: 'idle', seconds: 5.5 }]), kite('kta', 'mina', 0.42, { show: { until: give } }), kite('ktb', 'ravi', 0.68, { show: { from: give } })]),
      sc(4, [...gate, kid('mina', 0.52, '#2E8B57', [{ action: 'idle', seconds: 5.5 }]), kid('ravi', 0.66, '#F1C40F', [{ action: 'wave', seconds: 5.5 }]), kite('kt', 'ravi', 0.68)])] };
    rec.planFixture = true;
    await type('#reply', planReply(prompt, plan)); await until(`/Your scenes|Make my preview|Saved|needs fixing/.test(document.body.innerText)`, 'plan answered', 60_000);
    await shot('kite-4b-plan'); await click('#use-scene-plan', 300_000); await finishExport('kite', 'storytelling');
  }

  if (want.has('lever')) {
    const rec = record.lever = {};
    await start('education', 'Explain to a class why a lever makes lifting easier: 2 N pushed 3 m from the fulcrum balances 6 N at 1 m, because both turning effects are 6 N·m.', 30, false);
    const ex = await pasteStory(() => ({ title: 'Why a lever helps', logline: 'A small effort far from the pivot can balance a large load close to it.', objective: 'Students can show that 2 N at 3 m balances 6 N at 1 m, because both moments are 6 N·m.', synopsis: 'Five short scenes on one lever diagram.',
      script: 'A lever turns about a fulcrum. The effort is 2 newtons at 3 metres. The load is 6 newtons at 1 metre. Both turning effects are 6 newton metres, so the lever balances.',
      characters: [], locations: [{ id: 'board', name: 'Teaching board', description: 'a plain page for diagrams' }], beats: [], claims: [{ text: 'Moment = force x distance from the fulcrum; a lever balances when the moments are equal.', source: 'the person’s idea', status: 'sourced' }],
      sequences: [{ id: 'seq-lever', goal: 'Show the balance', scenes: ['What a lever is', 'The effort side: 2 N at 3 m', 'The load side: 6 N at 1 m', 'Equal moments: 6 = 6', 'Recap'].map((purpose, i) => ({ id: `sc-${i + 1}`, purpose, seconds: 6, location: 'board', participants: [], events: ['the lever diagram is shown'], narration: purpose, caption: purpose, propsNeeded: [], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same lever'] })) }] }));
    rec.stage1Fixture = ex.reply;
    await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#shape-set')`, 'scene design');
    await read(`document.querySelector('input[name=plan-mode][value="2d"]').click()`); await delay(300);
    await shot('lever-1-design'); rec.designText = await text();
    await click('#use-scene'); await until(`!!document.querySelector('#reply')`, 'plan exchange');
    const prompt = await copyPrompt(); rec.promptChars = prompt.length;
    const lever = (title, stage) => [R('lv', 'lever', { effort: 2, effortArm: 3, load: 6, loadArm: 1, title, stage })];
    const plan = { title: 'Why a lever helps', mode: '2d', aspect: '16:9', scenes: [['What a lever is', 'setup'], ['Effort 2 N at 3 m', 'effort'], ['Load 6 N at 1 m', 'load'], ['Equal moments balance', 'balance'], ['Recap: 6 N·m = 6 N·m', 'full']].map(([t, st], i) => sc(i, lever(t, st))) };
    rec.planFixture = true;
    await type('#reply', planReply(prompt, plan)); await until(`/Your scenes|Make my preview|Saved|needs fixing/.test(document.body.innerText)`, 'plan answered', 60_000);
    await shot('lever-4b-plan'); await click('#use-scene-plan', 300_000); await finishExport('lever', 'education');
  }
  save();
} catch (e) { record.error = String(e.message).slice(0, 800); save(); console.error(e.message); process.exitCode = 1; }
finally { await browser.close().catch(() => {}); server?.kill(); }
