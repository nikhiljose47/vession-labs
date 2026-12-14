#!/usr/bin/env node
/* global structuredClone */
// Proof of the ONE Create journey in a real browser (Chrome/Edge via CDP), from the normal nine-purpose page:
//   2d       Education: idea -> structured story (labelled FIXTURE reply) -> Illustrated 2D -> look -> scenes -> real MP4 (native)
//   object   Product demo: idea -> story -> 3D object route -> approved pinned spacer -> shots -> preview -> camera edit + undo
//            -> native MP4 -> professional (Blender) MP4 of the eligible subset
//   rocket   Storytelling: a 600 s village-and-rocket request; shows what each route can and cannot do; nothing is made
//   ui       invalid reply refusal, reload/resume, stale export refusal, 360 px, 200 % zoom (640 css px), keyboard focus
// "AI answers" are written by THIS script and pasted as a person would: labelled FIXTURES, never output of a real AI assistant.
//   node tools/creator/unified-journey-demo.mjs [2d|object|rocket|ui ...]      writes local/creator/unified/*.png and record.json
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = Number(process.env.DEMO_PORT ?? 4396); const origin = `http://127.0.0.1:${port}`; const out = 'local/creator/unified';
mkdirSync(out, { recursive: true });
const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ['2d', 'object', 'rocket', 'ui']);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = process.env.DEMO_EXTERNAL ? null : spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e); const q = JSON.stringify;
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(4000));
async function until(e, label, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(250); }
  await shot(`failure-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`); throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')} | page: ${await read(`document.querySelector('main')?.innerText.slice(0, 600)`).catch(() => '')}`);
}
const click = async (s, timeout) => { await until(`!!document.querySelector(${q(s)}) && !document.querySelector(${q(s)}).disabled`, s, timeout); await read(`document.querySelector(${q(s)}).click()`); };
const type = async (s, text) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(text)}; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); })()`); };
const choose = async (s, value) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`(() => { const t = document.querySelector(${q(s)}); t.value = ${q(value)}; t.dispatchEvent(new Event('change')); })()`); };
const text = () => read(`document.querySelector('main')?.innerText ?? ''`);
const apiGet = (path) => read(`fetch(${q(path)}, { headers: { 'x-console-token': document.querySelector('meta[name="vession-api-token"]').content } }).then((r) => r.json())`);
const record = existsSync(`${out}/record.json`) ? JSON.parse(readFileSync(`${out}/record.json`, 'utf8')) : {};
const saveRecord = () => writeFileSync(`${out}/record.json`, JSON.stringify(record, null, 1));

/** The structured Stage 1 reply a person would paste: built here from the live prompt's envelope (FIXTURE, written by this script). */
async function pasteStory(build) {
  await click('#prepare');
  await until(`!!document.querySelector('#reply')`, 'exchange');
  const prompt = await read(`document.querySelector('pre.out').textContent`);
  const env = JSON.parse(prompt.slice(prompt.indexOf('REPLY SHAPE:') + 12).trim().split('\nOWNER NOTES')[0]);
  const reply = { ...env, proposals: [build()] };
  await type('#reply', JSON.stringify(reply));
  await click('#check');
  return { prompt, reply };
}
async function start(purpose, idea, seconds, opts = {}) {
  await browser.navigate(`${origin}/`);
  await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
  await click(`a[href="/create/${purpose}"]`);
  await until(`!!document.querySelector('#idea')`, 'story question');
  await type('#idea', idea);
  if (![30, 60, 120, 300, 600].includes(seconds)) { await choose('#length', 'other'); await type('#length-other', String(seconds)); } else await choose('#length', String(seconds));
  if (opts.fictional !== undefined) await read(`document.querySelectorAll('input[name=kind]')[${opts.fictional ? 0 : 1}].click()`);
}

const result = {};
try {
  await browser.start(); await browser.resize(1280, 900);

  if (want.has('2d')) {
    const r = result.native2d = {};
    await start('education', 'Explain to 10-year-olds how a seed becomes a plant: it needs water, light and soil.', 60, { fictional: false });
    await shot('2d-1-question');
    const ex = await pasteStory(() => ({ title: 'From seed to plant', logline: 'A seed wakes up and grows into a plant when it gets water, light and good soil.', objective: 'Children can name the three things a seed needs to grow.', synopsis: 'Three short scenes follow one seed from soil to leaf.', script: 'A seed sleeps in the soil. When rain soaks the soil, the seed swells and a tiny root pushes down. A green shoot climbs toward the light. Its first leaves open and catch the sunlight. Water, light and good soil: that is what a seed needs to grow.',
      characters: [], locations: [{ id: 'garden-bed', name: 'A garden bed', description: 'dark soil in sunlight' }], beats: ['seed sleeps', 'water wakes it', 'light helps it grow'], claims: [{ text: 'A seed needs water, light and soil to grow.', source: 'the person’s idea', status: 'needs-verification' }],
      sequences: [{ id: 'seq-grow', goal: 'Show the three needs', scenes: [
        { id: 'sc-sleep', purpose: 'A seed rests in the soil', seconds: 18, location: 'garden-bed', events: ['a seed lies in dark soil'], narration: 'A seed sleeps in the soil. When rain soaks the soil, the seed swells and a tiny root pushes down.', caption: 'Water wakes the seed', entry: { seed: 'dry' }, exit: { seed: 'sprouting' } },
        { id: 'sc-shoot', purpose: 'The shoot grows toward the light', seconds: 22, location: 'garden-bed', events: ['a shoot rises', 'two leaves open'], narration: 'A green shoot climbs toward the light. Its first leaves open and catch the sunlight.', caption: 'Light helps it grow', entry: { seed: 'sprouting' }, exit: { plant: 'two leaves' } },
        { id: 'sc-sum', purpose: 'Name the three needs', seconds: 20, location: 'garden-bed', events: ['water, sun and soil appear side by side'], narration: 'Water, light and good soil: that is what a seed needs to grow.', caption: 'Water, light and soil' }] }] }));
    r.stage1Prompt = ex.prompt.slice(0, 1500); r.stage1Reply = ex.reply;
    await until(`!!document.querySelector('#accept')`, 'story preview'); await shot('2d-2-checked'); await click('#accept');
    await until(`!!document.querySelector('#use-1')`, 'story result'); await shot('2d-3-story');
    r.story = await text();
    await click('#use-1');
    await until(`!!document.querySelector('input[name=route][value=native2d]')`, 'routes'); await shot('2d-4-routes');
    r.routes = await read(`[...document.querySelectorAll('input[name=route]')].map((i) => ({ value: i.value, disabled: i.disabled, label: i.closest('label').innerText }))`);
    await click('input[name=route][value=native2d]');
    await click('#use-2d');
    await until(`!!document.querySelector('#change-route')`, '2d look'); await shot('2d-5-look');
    r.project = await read(`(() => { const all = JSON.parse(localStorage.getItem('vession.create.projects.v1')); const id = localStorage.getItem('vession.quick.last.education'); return all[id].project; })()`);
    const proj = () => read(`(() => { const all = JSON.parse(localStorage.getItem('vession.create.projects.v1')); const id = localStorage.getItem('vession.quick.last.education'); return all[id].project; })()`);
    record.native2d = { storyId: JSON.parse(await read(`localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.education'))`)).storyId, derived: r.project.scenes.map((s) => ({ id: s.id, ms: s.durationMs, text: s.onScreenText, recipe: s.recipeId })), script: r.project.script };
    // Stage 2 (2D look, existing) -> Stage 3 opens on the story's scenes
    await click('#recommended-look');
    await until(`!!document.querySelector('.scene-list') && !document.querySelector('#suggest-scenes')`, '2d scenes'); await shot('2d-6-scenes');
    // a 2D change through the existing scene exchange (FIXTURE reply): headline of scene 1 only
    await click('#edit-instructions'); await click('#prepare'); await click('#sample');
    const sample = JSON.parse(await read(`document.querySelector('#reply').value`));
    sample.scenes = sample.scenes.filter((x) => x.id === 'sc1').map((x) => ({ ...x, onScreenText: 'Rain wakes the seed' }));
    await type('#reply', JSON.stringify(sample)); await click('#check'); await click('#use-3');
    await until(`location.pathname.startsWith('/create/video')`, 'video page', 30_000).catch(() => {});
    const before = await proj();
    // upstream change: edit the words of story scene 3 only, then re-derive
    await browser.navigate(`${origin}/create/education?id=${before.id}&stage=1`);
    await until(`!!document.querySelector('#use-1')`, 'story again');
    await read(`document.querySelectorAll('details')[1] && [...document.querySelectorAll('details')].forEach((d) => d.open = true)`);
    await type('#say-sc-sum', 'Water, light and good soil: give a seed all three and it grows.');
    await until(`document.querySelector('#say-sc-sum').value.includes('all three') && !document.querySelector('[role=status]')?.textContent.includes('Working')`, 'edit saved');
    await delay(1500); await click('#use-1');
    await until(`!!document.querySelector('#use-2d')`, 'needs re-derive'); await shot('2d-7-rederive');
    await click('#use-2d'); await until(`!!document.querySelector('#change-route')`, 'rederived');
    const after = await proj();
    record.native2d.isolation = { beforeStory: before.scenes.map((x) => [x.id, x.onScreenText]), afterStory: after.scenes.map((x) => [x.id, x.onScreenText]), kept: JSON.parse(await read(`localStorage.getItem('vession.journey.v1.${before.id}')`)).derived.kept };
    // make the video with the existing exporter
    await click('#use-2'); await until(`!!document.querySelector('#use-3')`, 'scenes 2'); await shot('2d-7b-scenes-after');
    const t0 = Date.now(); await click('#use-3');
    await until(`!!document.querySelector('.made video')`, 'finished 2d video', 900_000);
    record.native2d.video = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r))); return { duration: v.duration, width: v.videoWidth, height: v.videoHeight }; })()`);
    record.native2d.video.wallSeconds = Math.round((Date.now() - t0) / 1000);
    record.native2d.files = await apiGet('/api/runs').catch(() => null) && null;
    await shot('2d-8-video');
    saveRecord();
  }

  if (want.has('object')) {
    result.object = {}; const rec = record.object = {};
    await start('industrial', 'Show our M10 flanged spacer to a new technician: what it is, where the flange sits and why the bore matters.', 26, { fictional: false });
    const ex = await pasteStory(() => ({ title: 'The M10 flanged spacer', logline: 'A close look at one small part: its flange and its bore.', objective: 'A new technician can recognise the spacer and name its flange and bore.', synopsis: 'Three short shots of the part.', script: 'This is an M10 flanged spacer. The wide flange is the part that rests against the surface. The bore in the middle lets an M10 bolt pass through.',
      characters: [], locations: [{ id: 'bench', name: 'Inspection bench', description: 'plain grey surface' }], beats: [], claims: [{ text: 'The bore lets an M10 bolt pass through.', source: 'asset name object-flanged-spacer-m10', status: 'needs-verification' }],
      sequences: [{ id: 'seq-part', goal: 'Recognise the part', scenes: [
        { id: 'sc-intro', purpose: 'Introduce the spacer', seconds: 8, location: 'bench', events: ['the spacer stands on the bench'], narration: 'This is an M10 flanged spacer.', caption: 'The M10 flanged spacer' },
        { id: 'sc-flange', purpose: 'Show the flange', seconds: 10, location: 'bench', events: ['the camera looks at the flange'], narration: 'The wide flange is the part that rests against the surface.', caption: 'The flange rests on the surface' },
        { id: 'sc-bore', purpose: 'Show the bore', seconds: 8, location: 'bench', events: ['the camera looks down the bore'], narration: 'The bore in the middle lets an M10 bolt pass through.', caption: 'The bore takes an M10 bolt' }] }] }));
    rec.stage1Reply = ex.reply;
    await click('#accept'); await click('#use-1');
    await click('input[name=route][value=object3d]');
    await until(`!!document.querySelector('#asset')`, 'object design');
    rec.assets = await read(`[...document.querySelectorAll('#asset option')].map((o) => o.value)`);
    await choose('#asset', 'object-flanged-spacer-m10@1');
    await click('#accept-silent'); await shot('obj-1-design'); await click('#use-2');
    await click('#suggest-shots'); await until(`!!document.querySelector('#view-0')`, 'shot plan'); await shot('obj-2-plan');
    await choose('#move-1', 'orbit');
    await click('#use-3');
    await until(`!!document.querySelector('.player-host') && !!document.querySelector('#export')`, 'object review', 300_000);
    await delay(4000); await shot('obj-3-review');
    const jr = () => read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.industrial')))`);
    let j = await jr(); rec.built1 = { ref: j.built.ref, seconds: j.built.seconds, plan: j.plan.scenes, pins: j.built.production.externalPins };
    // direct edit: move the camera closer on scene 1, then undo it
    await click('#closer-0'); await until(`!!document.querySelector('#export') && !document.querySelector('main').innerText.includes('Working')`, 'rebuilt', 300_000);
    j = await jr(); rec.afterEdit = { ref: j.built.ref, view0: j.plan.scenes[0].view, others: j.plan.scenes.slice(1) };
    await delay(3000); await shot('obj-4-closer');
    await click('#undo'); await until(`!!document.querySelector('#export') && !document.querySelector('main').innerText.includes('Working')`, 'undone', 300_000);
    j = await jr(); rec.afterUndo = { ref: j.built.ref, view0: j.plan.scenes[0].view };
    // Standard export
    await click('#export'); await until(`document.querySelector('main').innerText.includes('Your video is ready')`, 'standard export', 900_000);
    j = await jr(); rec.standard = j.exported; await shot('obj-5-exported');
    // professional export: refused while captions would be dropped; then accepted without captions
    await read(`document.querySelectorAll('details.adv').forEach((d) => d.open = true)`);
    rec.proBefore = await read(`[...document.querySelectorAll('details.adv li')].map((l) => l.textContent)`);
    await click('#no-captions-ok'); await read(`document.querySelectorAll('details.adv').forEach((d) => d.open = true)`);
    await click('#export-pro'); await until(`document.querySelector('main').innerText.includes('ready (Professional)') || !!document.querySelector('.note.bad')`, 'pro export', 1_800_000);
    j = await jr(); rec.professional = j.exported; rec.proError = await read(`document.querySelector('.note.bad')?.textContent ?? null`); await shot('obj-6-pro');
    // stale export refusal: change a shot after export -> the file is no longer offered as current
    await read(`document.querySelectorAll('details.adv').forEach((d) => d.open = true)`);
    await click('#closer-2'); await until(`!!document.querySelector('#export') && !document.querySelector('main').innerText.includes('Working')`, 'rebuilt 2', 300_000);
    rec.staleShown = await read(`document.querySelector('main').innerText.includes('out of date') && !document.querySelector('#download')`); await shot('obj-7-stale');
    saveRecord();
  }

  if (want.has('rocket')) {
    const r = result.rocket = {};
    await start('storytelling', 'In a small village, a girl and her grandfather build a toy rocket from scrap. After two failed tries in the paddy field, it finally flies at the village fair while the whole village cheers. A friendly robot helps carry the parts.', 600, { fictional: true });
    await pasteStory(() => ({ title: 'The village rocket', logline: 'A girl and her grandfather build a rocket from scrap and learn that failing is part of flying.', objective: 'A warm story about persistence and family.', synopsis: 'Ten scenes across the village, the field and the fair.', script: 'Anu loved watching the sky.',
      characters: [{ id: 'anu', name: 'Anu', role: 'girl, inventor', identity: 'ten years old, red scarf, curious' }, { id: 'thatha', name: 'Thatha', role: 'grandfather', identity: 'white beard, walking stick, patient' }, { id: 'bolt', name: 'Bolt', role: 'robot helper', identity: 'small round robot with one blue eye' }],
      locations: [{ id: 'workshop', name: 'Thatha’s workshop', description: 'shed full of scrap' }, { id: 'paddy', name: 'Paddy field', description: 'flooded green field' }, { id: 'fair', name: 'Village fair', description: 'stalls, lights, crowd' }, { id: 'lane', name: 'Village lane', description: 'mud lane between houses' }],
      beats: ['dream', 'build', 'fail', 'fail', 'fly'],
      sequences: [{ id: 'seq-build', goal: 'Anu and Thatha build the rocket', scenes: Array.from({ length: 4 }, (_, i) => ({ id: `sc-b${i + 1}`, purpose: ['Anu watches the sky', 'Bolt carries scrap down the lane', 'They weld the rocket body', 'They paint it red'][i], seconds: 60, location: ['lane', 'lane', 'workshop', 'workshop'][i], participants: [['anu'], ['bolt', 'anu'], ['anu', 'thatha'], ['anu', 'thatha', 'bolt']][i], events: ['…'], narration: 'Anu dreamed of the stars.' })) },
        { id: 'seq-test', goal: 'Two failed launches', transition: 'Next morning in the field', scenes: Array.from({ length: 3 }, (_, i) => ({ id: `sc-t${i + 1}`, purpose: ['First launch fizzles', 'Second launch tips over', 'They fix the fins'][i], seconds: 60, location: 'paddy', participants: ['anu', 'thatha'], events: ['rocket launch attempt'], narration: 'It did not fly, yet.' })) },
        { id: 'seq-fair', goal: 'The rocket flies at the fair', transition: 'The evening of the fair', scenes: Array.from({ length: 3 }, (_, i) => ({ id: `sc-f${i + 1}`, purpose: ['The crowd gathers', 'Liftoff', 'Everyone cheers'][i], seconds: 60, location: 'fair', participants: ['anu', 'thatha', 'bolt'], events: ['rocket liftoff'], narration: 'And then, it flew.' })) }] }));
    await until(`!!document.querySelector('#accept')`, 'rocket preview'); await shot('rocket-1-checked'); await click('#accept');
    await until(`!!document.querySelector('#use-1')`, 'rocket story'); await shot('rocket-2-story');
    r.story = (await text()).slice(0, 1500);
    await click('#use-1');
    await until(`!!document.querySelector('input[name=route][value=native2d]')`, 'rocket routes'); await shot('rocket-3-routes');
    r.routes = await read(`[...document.querySelectorAll('input[name=route]')].map((i) => ({ value: i.value, disabled: i.disabled, label: i.closest('label').innerText }))`);
    await click('input[name=route][value=native2d]');
    await until(`!!document.querySelector('#accept-part') || document.querySelector('main').innerText.includes('at most')`, 'rocket 2d limit'); await shot('rocket-4-2d-limit');
    r.native2d = (await text()).slice(0, 1200);
    r.state = await apiGet(`/api/c35/state?id=${encodeURIComponent(await read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.storytelling'))).storyId`))}`);
    record.rocket = { requested: r.state.requestedSeconds, planned: r.state.seconds, scenes: r.state.scenes.length, locations: Object.keys(r.state.bible.locations), characters: Object.keys(r.state.bible.characters), routes: r.routes, execution: r.state.execution, made: 'nothing (no part accepted by the script)' };
    saveRecord();
  }
  if (want.has('character')) {
    const r = result.character = record.character = {};
    await start('storytelling', 'Maya packs a birthday present for her friend Priya, carries it through the garden and hands it over at her door.', 44, { fictional: true });
    const ex = await pasteStory(() => ({ title: 'The birthday parcel', logline: 'Maya packs a present and carries it across town to surprise her friend Priya.', objective: 'A small kindness, shown without words.',
      synopsis: 'Maya packs a parcel in her room, carries it through the garden and hands it to Priya at her door.', script: 'Maya packs the parcel. She carries it through the garden. Priya opens her door and is delighted.',
      characters: [{ id: 'maya', name: 'Maya', role: 'a student who gives the present', identity: 'dark hair, school clothes' }, { id: 'priya', name: 'Priya', role: 'her friend', identity: 'hair in buns' }],
      locations: [{ id: 'home', name: 'Maya\u2019s room', description: 'a desk by the window' }, { id: 'garden', name: 'The garden path', description: 'a path between trees' }, { id: 'street', name: 'Priya\u2019s street', description: 'a front door on a quiet street' }],
      beats: ['pack', 'carry', 'give'], sequences: [{ id: 'seq-gift', goal: 'Deliver the present', scenes: [
        { id: 'sc-pack', purpose: 'Maya packs the parcel', seconds: 16, location: 'home', participants: ['maya'], events: ['Maya looks for tape', 'she packs the parcel'], narration: '', caption: '' },
        { id: 'sc-walk', purpose: 'Maya carries the parcel through the garden', seconds: 12, location: 'garden', participants: ['maya'], events: ['Maya walks the path holding the parcel'], narration: '', caption: '' },
        { id: 'sc-give', purpose: 'Maya knocks and hands the parcel to Priya', seconds: 16, location: 'street', participants: ['maya', 'priya'], events: ['Maya knocks', 'Priya takes the parcel', 'Priya is delighted'], narration: '', caption: '' }] }] }));
    r.stage1Reply = ex.reply;
    await until(`!!document.querySelector('#accept')`, 'char story preview'); await click('#accept');
    await until(`!!document.querySelector('#use-1')`, 'char story'); await shot('char-1-story'); await click('#use-1');
    await until(`!!document.querySelector('input[name=route][value=character3d]') && !document.querySelector('input[name=route][value=character3d]').disabled`, 'character route enabled');
    r.routeLabel = await read(`document.querySelector('input[name=route][value=character3d]').closest('label').innerText`);
    await click('input[name=route][value=character3d]'); await shot('char-2-route');
    const stage = async (n, proposals) => {
      await click('#prepare'); await until(`!!document.querySelector('#reply')`, `stage ${n} exchange`);
      const prompt = await read(`document.querySelector('pre.out').textContent`);
      const env = JSON.parse(prompt.slice(prompt.indexOf('REPLY SHAPE:') + 12).trim().split('\nOWNER NOTES')[0]);
      const reply = { ...env, proposals }; await type('#reply', JSON.stringify(reply)); await click('#check');
      await until(`!!document.querySelector('#accept') || !!document.querySelector('.note.bad')`, `stage ${n} check`);
      if (await read(`!!document.querySelector('.note.bad')`)) throw new Error(`stage ${n} refused: ${await read(`[...document.querySelectorAll('main li')].map((l) => l.textContent).join(' | ')`)}`);
      await shot(`char-${n + 1}-checked`); await click('#accept'); r[`stage${n}Reply`] = reply;
    };
    await stage(2, [
      { sceneId: 'sc-pack', world: 'room', cast: ['maya'], props: ['parcel'], actions: ['search', 'pack-parcel', 'turn-and-leave'], wardrobe: {}, holds: {}, look: 'warm-illustrated', ambience: 'room tone', unmet: [] },
      { sceneId: 'sc-walk', world: 'courtyard', cast: ['maya'], props: ['parcel'], actions: ['carry-parcel'], wardrobe: {}, holds: { parcel: 'maya' }, look: 'daylight', ambience: 'garden birds', unmet: [] },
      { sceneId: 'sc-give', world: 'street', cast: ['maya', 'priya'], props: ['parcel'], actions: ['knock', 'hand-over', 'joy-reaction'], wardrobe: {}, holds: { parcel: 'maya' }, look: 'daylight', ambience: 'street', unmet: [] }]);
    const sh = (id, purpose, subject, framing, action, side, move, a, b, cast) => ({ id, purpose, subject, framing, action, camera: { side, move }, start: a, end: b, cast, props: ['parcel'] });
    await stage(3, [
      { sceneId: 'sc-pack', shots: [sh('sh-room', 'establishing', 'maya', 'wide', 'search', 'three-quarter', 'static', 0, 5, ['maya']), sh('sh-pack', 'action', 'parcel', 'medium', 'pack-parcel', 'front', 'push-in', 5, 9, ['maya']), sh('sh-leave', 'transition', 'maya', 'wide', 'turn-and-leave', 'side', 'static', 9, 16, ['maya'])] },
      { sceneId: 'sc-walk', shots: [sh('sh-path', 'transition', 'maya', 'wide', 'carry-parcel', 'side', 'track', 0, 12, ['maya'])] },
      { sceneId: 'sc-give', shots: [sh('sh-door', 'establishing', 'maya', 'wide', 'knock', 'three-quarter', 'static', 0, 6, ['maya']), sh('sh-hand', 'action', 'parcel', 'medium', 'hand-over', 'side', 'static', 6, 11, ['maya', 'priya']), sh('sh-joy', 'payoff', 'priya', 'medium', 'joy-reaction', 'front', 'push-in', 11, 16, ['priya'])] }]);
    await until(`!!document.querySelector('#export')`, 'character review'); await shot('char-5-review');
    const t0 = Date.now(); await click('#export');
    await until(`(document.querySelector('main').innerText.includes('Stage: done') || !!document.querySelector('main video') || !!document.querySelector('.note.bad'))`, 'character video', 3_600_000);
    r.seconds = Math.round((Date.now() - t0) / 1000); r.status = await read(`document.querySelector('main').innerText.slice(0, 800)`);
    r.job = await apiGet(`/api/c04/status?id=${encodeURIComponent(await read(`JSON.parse(localStorage.getItem('vession.journey.v1.' + localStorage.getItem('vession.quick.last.storytelling')) ?? '{}').storyId ?? ''`))}`);
    await shot('char-6-video'); saveRecord();
    if (!r.job?.ok || !r.job?.video) throw new Error(`character video not made: ${JSON.stringify(r.job?.diagnostics ?? r.job?.error)}`);
  }
  if (want.has('long15')) {
    // a 15-minute story plan through the journey: outline, then one part per sequence (five by the assistant exchange, one by Vession's suggestion),
    // the honest route limits, and a representative section made through the explicit 2D "first part" offer. Replies are FIXTURES.
    const r = record.long15 = {};
    await start('storytelling', 'A girl in a fishing village builds a water rocket with her grandfather for the fair.', 900, { fictional: true });
    const PL = ['harbour', 'market', 'workshop', 'hill', 'school', 'river'];
    const line = (i) => ['Anu checks the notebook again and counts the parts.', 'Ravi points to the clouds and says to wait for the wind.', 'Mira tightens the last bolt and wipes her hands.', 'The village children gather and whisper about the rocket.', 'A gust lifts the paper wings and everyone holds their breath.', 'Mr Das asks why the bottle needs water as well as air.'][i % 6];
    const ex = await pasteStory(() => ({ title: 'The Paper Rocket of Kallur', logline: 'A girl and her grandfather build a water rocket for the village fair.', objective: 'Patience, teamwork and why a water rocket flies.',
      synopsis: 'Anu plans, builds, fails, learns and launches.', script: 'A treatment: Anu plans, builds, fails, learns and launches; the scene words come in the parts.',
      characters: [{ id: 'anu', name: 'Anu', role: 'a girl of twelve', identity: 'red scarf, quick, curious' }, { id: 'ravi', name: 'Ravi', role: 'her grandfather', identity: 'white beard, slow and kind' }, { id: 'mira', name: 'Mira', role: 'a mechanic', identity: 'blue overalls' }],
      locations: PL.map((id) => ({ id, name: `The ${id}`, description: `the village ${id}` })), beats: ['plan', 'build', 'fail', 'learn', 'launch'], claims: [],
      sequences: Array.from({ length: 6 }, (_, k) => ({ id: `seq-${k + 1}`, goal: ['The idea', 'Gathering parts', 'The first build', 'The failure', 'Learning why', 'The launch'][k], transition: k ? 'cut' : '',
        scenes: Array.from({ length: 5 }, (_, j) => { const n = k * 5 + j; return { id: `sc-${n + 1}`, purpose: line(n).replace('.', ''), seconds: 30, location: PL[n % 6], participants: n % 2 ? ['anu', 'ravi'] : ['anu', 'mira'] }; }) })) }));
    r.outlinePromptMentionsParts = ex.prompt.includes('PLANNED IN PARTS'); r.promptHasLimits = ex.prompt.includes('FIELD LIMITS');
    await until(`!!document.querySelector('#accept')`, 'outline preview'); await click('#accept');
    await until(`!!document.querySelector('#part-ai')`, 'parts panel'); await shot('long-1-outline');
    r.parts = [];
    for (let k = 0; k < 6; k++) {
      if (k === 3) { await click('#part-local'); await until(`document.querySelector('main').innerText.includes('${k + 1} of 6 have their words')`, 'local part'); r.parts.push('suggestion'); continue; }
      await click('#part-ai'); await until(`!!document.querySelector('#reply')`, `part ${k + 1} exchange`);
      const prompt = await read(`document.querySelector('pre.out').textContent`);
      const shape = JSON.parse(prompt.slice(prompt.indexOf('REPLY SHAPE:') + 12));
      const seq = shape.proposals[0].sequence;
      seq.scenes = seq.scenes.map((x, j) => ({ id: x.id, events: [line(k * 5 + j)], narration: `${line(k * 5 + j)} ${line(k * 5 + j + 1)} ${line(k * 5 + j + 2)}`.repeat(3).trim(), caption: line(k * 5 + j).slice(0, 40), entry: { notebook: 'held by anu' }, exit: { notebook: 'held by anu' }, continuity: ['Anu wears the red scarf'] }));
      if (k === 1) { // one over-long field first: refused exactly, correction offered, earlier parts kept
        const bad = structuredClone(shape); bad.proposals[0].sequence = structuredClone(seq); bad.proposals[0].sequence.scenes[0].narration = 'word '.repeat(700);
        await type('#reply', JSON.stringify(bad)); await click('#check'); await until(`!!document.querySelector('.note.bad')`, 'part refused');
        r.refused = await read(`[...document.querySelectorAll('details[open] li')].map((l) => l.textContent)`); r.correctionOffered = await read(`!!document.querySelector('#copy-fix')`); await shot('long-2-refused');
      }
      await type('#reply', JSON.stringify(shape)); await click('#check'); await until(`!!document.querySelector('#accept')`, `part ${k + 1} ok`); await click('#accept');
      await until(`document.querySelector('main').innerText.includes('${k + 1} of 6 have their words') || document.querySelector('main').innerText.includes('All 6 parts')`, `part ${k + 1} kept`); r.parts.push('assistant');
    }
    await shot('long-3-parts-done'); r.story = (await text()).slice(0, 900);
    await click('#use-1'); await until(`!!document.querySelector('input[name=route]')`, 'long routes'); await shot('long-4-routes');
    r.routes = await read(`[...document.querySelectorAll('input[name=route]')].map((i) => ({ value: i.value, disabled: i.disabled, label: i.closest('label').innerText.split(String.fromCharCode(10)).slice(0, 2).join(' | ') }))`);
    await click('input[name=route][value=native2d]'); await until(`!!document.querySelector('#accept-part')`, 'shorter part offer');
    r.offer = await read(`document.querySelector('main .note.warn').innerText`);
    await click('#accept-part'); await until(`!!document.querySelector('#change-route')`, 'part derived'); await shot('long-5-part');
    await click('#recommended-look'); await until(`!!document.querySelector('.scene-list')`, 'part scenes');
    await click('#use-3'); const t0 = Date.now();
    await until(`!!document.querySelector('.made video')`, 'part video', 1_800_000);
    r.video = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r))); return { duration: v.duration, width: v.videoWidth, height: v.videoHeight }; })()`);
    r.wallSeconds = Math.round((Date.now() - t0) / 1000); await shot('long-6-video'); saveRecord();
  }
  if (want.has('ui')) {
    const r = record.ui = {};
    await start('science', 'Explain why the sky looks blue during the day and red at sunset.', 30, { fictional: false });
    await click('#prepare'); await until(`!!document.querySelector('#reply')`, 'ui exchange');
    await type('#reply', 'not json at all'); await click('#check');
    await until(`!!document.querySelector('.note.bad')`, 'invalid refused'); r.invalidRefused = await read(`document.querySelector('.note.bad').textContent`); await shot('ui-1-invalid');
    const wrong = JSON.parse((await read(`document.querySelector('pre.out').textContent`)).split('REPLY SHAPE:')[1]); wrong.stage = 3; wrong.proposals = [{ title: 'x' }];
    await type('#reply', JSON.stringify(wrong)); await click('#check'); await until(`document.querySelectorAll('details[open] li').length > 0`, 'wrong stage refused');
    r.wrongStageRefused = await read(`[...document.querySelectorAll('details[open] li')].map((l) => l.textContent)`);
    await click('#back'); await click('#local-outline'); await until(`!!document.querySelector('#use-1')`, 'local outline');
    r.localOutline = (await text()).slice(0, 600);
    // reload resumes the same accepted story
    await click('#use-1'); await until(`!!document.querySelector('input[name=route]')`, 'ui routes');
    const id = await read(`localStorage.getItem('vession.quick.last.science')`);
    await browser.navigate(`${origin}/create/science`); await until(`!!document.querySelector('#use-1') || !!document.querySelector('input[name=route]')`, 'resumed', 30_000);
    r.resumed = { sameDraft: (await read(`localStorage.getItem('vession.quick.last.science')`)) === id, page: (await text()).slice(0, 300) };
    // asset choices: only approved, compatible objects
    const caps = await apiGet('/api/c35/capabilities');
    r.assetChoices = caps.routes.object3d.assets.map((a) => `${a.assetId}@${a.revision}`);
    // layouts: 360 px, 200 % zoom (640 css px at 1280), keyboard reach of the main controls
    for (const [w, h, name] of [[360, 800, 'ui-2-360'], [640, 450, 'ui-3-zoom200']]) {
      await browser.resize(w, h); await browser.navigate(`${origin}/create/science`); await until(`!!document.querySelector('main h1')`, name); await delay(500);
      r[name] = await read(`({ overflow: document.documentElement.scrollWidth > innerWidth + 1, scrollWidth: document.documentElement.scrollWidth, width: innerWidth })`); await shot(name);
    }
    await browser.resize(1280, 900); await browser.navigate(`${origin}/create/science`); await until(`!!document.querySelector('main h1')`, 'kbd');
    r.keyboard = await read(`(() => { const f = [...document.querySelectorAll('main button:not([disabled]), main input:not([disabled]), main select, main textarea, main a[href], main summary')]; return { focusable: f.length, unlabelled: f.filter((e) => ['INPUT','SELECT','TEXTAREA'].includes(e.tagName) && e.type !== 'radio' && e.type !== 'checkbox' && !e.getAttribute('aria-label') && !(e.id && document.querySelector('label[for=' + JSON.stringify(e.id) + ']')) && !e.closest('label')).map((e) => e.id || e.tagName) }; })()`);
    saveRecord();
  }
  result.ok = true;
} catch (e) { result.error = String(e.stack ?? e).slice(0, 1500); }
finally { writeFileSync(`${out}/last-run.json`, JSON.stringify(result, null, 1)); await browser.close().catch(() => {}); server?.kill(); }
console.log(JSON.stringify(result, (k, v) => (typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}…` : v), 1).slice(0, 6000));
process.exit(result.ok ? 0 : 1);
