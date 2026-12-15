#!/usr/bin/env node
// Verifies Create's Animated diagrams route end to end in a real browser (CDP): the linear-programming problem and a circle-chord lesson,
// planned from the live AI instructions, a WRONG answer refused by computation, then exported; frames are cut from the MP4 for viewing.
// The pasted AI answers are FIXTURES written here, not a real assistant. Usage: node tools/creator/math-verify.mjs [lp|circle ...]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = Number(process.env.DEMO_PORT ?? 4397), origin = `http://127.0.0.1:${port}`, out = 'local/creator/math-verify';
mkdirSync(out, { recursive: true });
const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ['lp', 'circle']);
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

async function finishExport(label, purpose) {
  await until(`!!document.querySelector('#export')`, 'review', 300_000); await delay(3500); await shot(`${label}-5-review`);
  await click('#export'); record[label].progressSeen = []; await until(`(() => { const e = document.querySelector('.export-progress'); window.__p = window.__p || []; if (e) window.__p.push(e.querySelector('progress').value + '|' + e.innerText.trim().slice(0, 40)); return false; })() || document.querySelector('main').innerText.includes('Your video is ready') || !!document.querySelector('.note.bad')`, 'export', 1_800_000); record[label].progressSeen = [...new Set(await read('window.__p'))].slice(0, 30); await until(`document.querySelector('main').innerText.includes('Your video is ready') || !!document.querySelector('.note.bad')`, 'export', 1_800_000);
  const j = await jr(purpose); record[label].exported = j.exported; record[label].error = await read(`document.querySelector('.note.bad')?.textContent ?? null`); save(); await shot(`${label}-6-exported`);
}



const STORY = (title, logline, objective, script, purposes) => ({ title, logline, objective, synopsis: `${purposes.length} short teaching steps on one canvas.`, script, characters: [], locations: [{ id: 'board', name: 'Teaching board', description: 'a plain page for diagrams' }], beats: [], claims: [{ text: objective, source: 'the person’s idea', status: 'sourced' }],
  sequences: [{ id: 'seq-main', goal: title, scenes: purposes.map((purpose, i) => ({ id: `sc-${i + 1}`, purpose, seconds: 30 / purposes.length, location: 'board', participants: [], events: ['the diagram is shown'], narration: purpose, caption: purpose, propsNeeded: [], actionsNeeded: [], entry: {}, exit: {}, continuity: ['same board'] })) }] });
const stageOf = (recipeId, params, stages) => ({ title: params.title, mode: '2d', aspect: '16:9', scenes: stages.map((st, i) => { const fr = 900 / stages.length; return { id: `sc-${i + 1}`, start: i * fr, end: (i + 1) * fr, objects: [], recipes: [R('m', recipeId, { ...Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'claimLast')), stage: st, ...(st === 'optimum' && params.claimLast ? { claim: params.claimLast } : {}) })] }; }) });
const frames = (file, label, times) => { const ff = process.env.FFMPEG ?? 'ffmpeg'; return times.map((t) => { const out = `${out_}/${label}-${String(t).padStart(2, '0')}s.png`; const r = spawnSync(ff, ['-y', '-ss', String(t), '-i', `local/video/${file}`, '-frames:v', '1', out], { stdio: 'ignore' }); return r.status === 0 ? out : null; }); };
const out_ = out;

async function run(label, purpose, idea, story, recipeId, params, stages, mustHave) {
  const rec = record[label] = {};
  await start(purpose, idea, 30, false);
  await pasteStory(() => story);
  await click('input[name=route][value=native25d]'); await until(`!!document.querySelector('#shape-set')`, 'scene design');
  await read(`document.querySelector('input[name=plan-mode][value="2d"]').click()`); await delay(300);
  rec.step3Question = await read(`document.querySelector('.stepper, .progress, main')?.innerText.slice(0, 400) ?? ''`);
  await click('#use-scene'); await until(`!!document.querySelector('#reply')`, 'plan exchange');
  rec.step3Heading = await read(`[...document.querySelectorAll('h1,h2,summary')].map((e) => e.textContent).join(' | ').slice(0, 300)`);
  const prompt = await copyPrompt(); rec.promptListsRecipe = new RegExp(`"recipeId":"${recipeId}"`).test(prompt); rec.promptTeachingRule = /persistent canvas/.test(prompt);
  rec.promptChars = prompt.length;
  // a wrong answer is refused by computation, not trusted
  if (mustHave.wrongClaim) {
    await type('#reply', planReply(prompt, stageOf(recipeId, { ...params, claimLast: mustHave.wrongClaim }, stages)));
    await until(`/computed optimum|differs/.test(document.body.innerText)`, 'wrong claim refused', 30_000); rec.wrongClaimRefused = true; rec.refusalText = await read(`document.querySelector('[role=alert], .note.bad, .diag')?.innerText.slice(0, 400) ?? document.body.innerText.slice(0, 400)`);
  }
  await type('#reply', planReply(prompt, stageOf(recipeId, params, stages)));
  await until(`/Your teaching steps|Make my preview|Saved/.test(document.body.innerText)`, 'plan accepted', 60_000);
  rec.stepHeading = await read(`document.querySelector('#stage-h')?.textContent ?? ''`); await shot(`${label}-plan`);
  await click('#use-scene-plan', 300_000); await finishExport(label, purpose);
  const ex = record[label].exported; rec.frames = ex?.file ? frames(ex.file, label, [2, 8, 14, 20, 26, 29]) : [];
  save();
}
try {
  await browser.start(); await browser.resize(1280, 900);
  if (want.has('lp')) {
    const params = { title: 'Minimise Z = -3x + 4y', xMax: 9, yMax: 7, constraints: [{ a: 1, b: 2, op: '<=', c: 8 }, { a: 3, b: 2, op: '<=', c: 12 }, { a: 1, b: 0, op: '>=', c: 0 }, { a: 0, b: 1, op: '>=', c: 0 }], objective: { a: -3, b: 4, goal: 'min' }, claimLast: { z: -12, x: 4, y: 0 } };
    await run('lp', 'education', 'Solve this linear programming problem by the graphical method. Minimise Z = -3x + 4y subject to x + 2y <= 8, 3x + 2y <= 12, x >= 0, y >= 0. Show the feasible region, the corner points, the value of Z at each and the minimum.',
      STORY('Minimise Z = -3x + 4y', 'A graphical solution of a linear programming problem.', 'Students can find the minimum of Z = -3x + 4y by checking the corner points of the feasible region.', 'We minimise Z equals minus three x plus four y. The constraints are x plus two y at most eight, three x plus two y at most twelve, and x and y not negative. Draw the lines, shade the feasible region, find the corner points and compare Z at each one.',
        ['Draw the axes', 'Draw the constraint lines', 'Shade the feasible region', 'Mark the corner points', 'Evaluate Z at each corner', 'State the minimum']),
      'math-plane', params, ['axes', 'lines', 'region', 'corners', 'values', 'optimum'], { wrongClaim: { z: -6, x: 2, y: 3 } });
  }
  if (want.has('circle')) {
    await run('circle', 'education', 'Explain a chord of a circle: radius 5 cm and chord 8 cm. Show the perpendicular from the centre and find its length with Pythagoras.',
      STORY('A chord and the centre', 'The perpendicular from the centre bisects a chord.', 'Students can find the distance from the centre to a chord of length 8 cm in a circle of radius 5 cm.', 'A circle has radius five centimetres. A chord AB is eight centimetres long. The perpendicular from the centre O meets AB at M and bisects it, so AM is four. In the right triangle OMA, OM squared is twenty-five minus sixteen, which is nine, so OM is three centimetres.',
        ['Draw the circle and its radius', 'Draw the chord AB', 'Drop the perpendicular OM', 'Form the right triangle OMA', 'Find OM by Pythagoras']),
      'circle-geometry', { radius: 5, chord: 8, unit: 'cm', title: 'A chord and the centre' }, ['circle', 'chord', 'perpendicular', 'triangle', 'result'], {});
  }
  save();
} catch (e) { record.error = String(e.message).slice(0, 800); save(); console.error(e.message); process.exitCode = 1; }
finally { await browser.close().catch(() => {}); server?.kill(); }
