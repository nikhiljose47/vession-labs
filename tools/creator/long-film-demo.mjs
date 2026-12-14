#!/usr/bin/env node
// Real-browser proof of a long (default 15 minute) native 2D film made in parts behind the ordinary Create flow:
//   idea -> Vession's own sample outline and per-part suggestions (labelled: NOT an AI answer) -> route "Illustrated 2D" -> "Make the whole film"
//   -> look -> scenes -> "Make my video" starts the sequence film. This script then only WATCHES /api/film-status; the server job renders.
//   DEMO_PORT=4397 DEMO_EXTERNAL=1 node tools/creator/long-film-demo.mjs [minutes]       (start `node apps/console/server.mjs` with VESSION_CONSOLE_PORT first)
import { mkdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const minutes = Number(process.argv[2] ?? 15), port = Number(process.env.DEMO_PORT ?? 4397), origin = `http://127.0.0.1:${port}`, out = 'local/creator/longfilm';
mkdirSync(out, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms)), browser = new BrowserSession(findBrowser()), q = JSON.stringify;
const read = (e) => browser.evaluate(e), shot = async (n) => writeFileSync(`${out}/${n}.png`, await browser.screenshot(4000));
async function until(e, label, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(300); }
  await shot(`failure-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`);
  throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')} | page: ${await read(`document.querySelector('main')?.innerText.slice(0, 500)`).catch(() => '?')}`);
}
const click = async (s, t) => { await until(`!!document.querySelector(${q(s)}) && !document.querySelector(${q(s)}).disabled`, s, t); await read(`document.querySelector(${q(s)}).click()`); };
const type = async (s, text) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(text)}; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); })()`); };
const choose = async (s, v) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(v)}; t.dispatchEvent(new Event('change')); })()`); };
const apiGet = (p) => read(`fetch(${q(p)}, { headers: { 'x-console-token': document.querySelector('meta[name="vession-api-token"]').content } }).then((r) => r.json())`);
const log = [];
// FIXTURE replies written by this script (never an AI's): a 15-minute story outline and its per-sequence words, in the checked reply format.
const PLACES = ['harbour', 'market', 'workshop', 'hill', 'school', 'river'];
const PEOPLE = { anu: 'Anu, a girl of twelve with a red scarf', ravi: 'Ravi, her grandfather, white beard, slow and kind', mira: 'Mira, a mechanic in blue overalls', teacher: 'Mr Das, the science teacher, round glasses' };
const sentence = (i) => ['Anu checks the notebook again and counts the parts.', 'Ravi points to the clouds and tells her to wait for the wind.', 'Mira tightens the last bolt and wipes her hands.', 'The village children gather and whisper about the rocket.', 'A gust lifts the paper wings and everyone holds their breath.', 'Mr Das asks why the bottle needs water as well as air.', 'Anu explains that the water pushes down and the rocket goes up.'][i % 7];
const wordsOf = (n, seed) => { const w = []; for (let i = 0; w.length < n; i++) w.push(...sentence(seed + i).split(' ')); return w.slice(0, n).join(' ').replace(/[^.]$/, (c) => c + '.'); };
const nScenes = Math.round((minutes * 60) / 30), perSeq = 5;
const seqs = Array.from({ length: Math.ceil(nScenes / perSeq) }, (_, k) => ({ id: 'seq-' + (k + 1), scenes: Array.from({ length: Math.min(perSeq, nScenes - k * perSeq) }, (_, j) => k * perSeq + j) }));
const envOf = async () => { const prompt = await read("document.querySelector('pre.out').textContent"); return JSON.parse(prompt.slice(prompt.indexOf('REPLY SHAPE:') + 12).trim().split('\nOWNER NOTES')[0]); };
const outline = (env) => ({ ...env, proposals: [{ title: 'The Paper Rocket of Kallur', logline: 'A girl and her grandfather build a water rocket for the village fair.', objective: 'Show patience, teamwork and why a water rocket flies.', synopsis: 'Anu wants to win the fair. With Ravi, Mira and her teacher she learns, fails and finally launches.', script: 'A treatment: Anu plans, builds, fails, learns and launches; the detailed words come in the parts.',
  characters: Object.entries(PEOPLE).map(([id, identity]) => ({ id, name: identity.split(',')[0], role: identity.split(', ').slice(1).join(', '), identity })), locations: PLACES.map((id) => ({ id, name: 'The ' + id, description: 'the village ' + id })), beats: ['plan', 'build', 'fail', 'learn', 'launch'], claims: [],
  sequences: seqs.map((q, k) => ({ id: q.id, goal: 'Part ' + (k + 1) + ' of the journey to the launch', transition: k ? 'cut to the next morning' : '', scenes: q.scenes.map((n) => ({ id: 'sc-' + (n + 1), purpose: 'Step ' + (n + 1) + ': ' + sentence(n).replace('.', ''), seconds: 30, location: PLACES[n % PLACES.length], participants: n % 3 ? ['anu', 'ravi'] : ['anu', 'mira'] })) })) }] });
const part = (env) => { const q = seqs.find((x) => x.id === env.targetIds[0]); return { ...env, proposals: [{ sequence: { id: q.id, transition: q.id === 'seq-1' ? '' : 'The next morning.', scenes: q.scenes.map((n) => ({ id: 'sc-' + (n + 1), events: [sentence(n), sentence(n + 1)], narration: wordsOf(69, n), caption: sentence(n).split(' ').slice(0, 6).join(' '), entry: { notebook: 'held by anu' }, exit: { notebook: 'held by anu', rocket: n % 2 ? 'built' : 'in parts' }, continuity: ['Anu wears the red scarf', 'the notebook stays with Anu'] })) } }] }; };
try {
  await browser.start(); await browser.resize(1280, 900);
  await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click('a[href="/create/storytelling"]'); await until(`!!document.querySelector('#idea')`, 'story question');
  await type('#idea', 'A girl in a fishing village builds a water rocket with her grandfather, fails twice, learns why it needs water as well as air, and launches it at the village fair.');
  await choose('#length', 'other'); await type('#length-other', String(minutes * 60));
  await read(`document.querySelectorAll('input[name=kind]')[0].click()`);
  await click('#prepare'); await until(`!!document.querySelector('#reply')`, 'exchange'); await type('#reply', JSON.stringify(outline(await envOf())));
  await click('#check'); await until(`!!document.querySelector('#accept')`, 'checked'); await click('#accept');
  // one part per sequence: Vession's own suggestion for each (not an AI answer)
  for (let i = 0; i < 40; i++) {
    await until(`!!document.querySelector('#part-local') || !!document.querySelector('#use-1')`, 'part or story result', 60_000);
    if (!(await read(`!!document.querySelector('#part-local')`))) break;
    await click('#part-ai'); await until(`!!document.querySelector('#reply')`, 'part exchange'); await type('#reply', JSON.stringify(part(await envOf())));
    await click('#check'); await until(`!!document.querySelector('#accept')`, 'part checked'); await click('#accept'); log.push('part ' + (i + 1) + ' accepted'); await delay(800);
  }
  await shot('1-story'); await click('#use-1');
  await until(`!!document.querySelector('input[name=route][value=native2d]')`, 'routes'); await click('input[name=route][value=native2d]');
  await until(`!!document.querySelector('#make-film')`, 'make-film button'); await shot('2-route'); await click('#make-film');
  await until(`!!document.querySelector('#recommended-look') || !!document.querySelector('#use-2')`, '2d look'); if (await read(`!!document.querySelector('#recommended-look')`)) await click('#recommended-look');
  await until(`!!document.querySelector('#use-3')`, 'scenes'); await shot('3-scenes'); await click('#use-3');
  await until(`location.pathname.startsWith('/create/video') && !!document.querySelector('.film-parts')`, 'film page', 60_000);
  await until(`document.querySelector('.film-parts li') !== null || !!document.querySelector('progress:not([hidden])')`, 'film started', 600_000);
  await shot('4-film-started');
  const id = await read(`new URLSearchParams(location.search).get('id')`);
  writeFileSync(`${out}/started.json`, JSON.stringify({ at: new Date().toISOString(), projectId: id, log }, null, 1));
  console.log('FILM STARTED', JSON.stringify({ projectId: id, parts: await read(`document.querySelectorAll('.film-parts li').length`) }));
  // keep the page open a little so its own progress can be seen, then leave: the job runs on the server
  await delay(20_000); await shot('5-film-progress');
  console.log(await read(`document.querySelector('main').innerText.slice(0, 900)`));
} catch (e) { console.log('FAILED', String(e.stack ?? e).slice(0, 1500)); process.exitCode = 1; }
finally { await browser.close().catch(() => {}); }
void apiGet;
