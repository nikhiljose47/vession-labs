#!/usr/bin/env node
// Story-plan proof for long Create productions, separate from rendering: plans 1, 5, 10 and 15 minute stories (and any length given)
// through the real Stage 1 prompt and checker (outline, then one part per sequence above 5 minutes). Replies are labelled FIXTURES
// written by this script, never AI output. Writes local/creator/plans/<minutes>min.json (the accepted plan) and summary.json.
//   node tools/creator/plan-lengths.mjs [minutes ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildStagePrompt, checkStageReply, correctionPrompt, defaultInventory, depDigest, outlineMode, partsPending, storyNotes, totalSeconds, validate } from '../../lessons/catalog/cf035-core.mjs';
import { createProject, unifiedBrief } from '../../lessons/catalog/cf035-create.mjs';

const out = 'local/creator/plans'; mkdirSync(out, { recursive: true });
const inv = defaultInventory();
const minutes = process.argv.slice(2).map(Number).filter((n) => n > 0);
const PLACES = ['harbour', 'market', 'workshop', 'hill', 'school', 'river'];
const PEOPLE = { anu: 'Anu, a girl of twelve with a red scarf', ravi: 'Ravi, her grandfather, white beard, slow and kind', mira: 'Mira, a mechanic in blue overalls', teacher: 'Mr Das, the science teacher, round glasses' };
const sentence = (i) => ['Anu checks the notebook again and counts the parts.', 'Ravi points to the clouds and tells her to wait for the wind.', 'Mira tightens the last bolt and wipes her hands.', 'The village children gather and whisper about the rocket.', 'A gust lifts the paper wings and everyone holds their breath.', 'Mr Das asks why the bottle needs water as well as air.', 'Anu explains that the water pushes down and the rocket goes up.'][i % 7];
const words = (n, seed) => { const w = []; for (let i = 0; w.length < n; i++) w.push(...sentence(seed + i).split(' ')); return w.slice(0, n).join(' ').replace(/[^.]$/, (c) => `${c}.`); };

function outlineReply(d, secs) {
  const sceneLen = 30, nScenes = Math.round(secs / sceneLen), perSeq = 5;
  const sequences = [];
  for (let k = 0; k * perSeq < nScenes; k++) sequences.push({ id: `seq-${k + 1}`, goal: `Part ${k + 1} of the journey to the launch`, transition: k ? 'cut to the next morning' : '',
    scenes: Array.from({ length: Math.min(perSeq, nScenes - k * perSeq) }, (_, j) => { const n = k * perSeq + j; return { id: `sc-${n + 1}`, purpose: `Step ${n + 1}: ${sentence(n).replace('.', '')}`, seconds: sceneLen, location: PLACES[n % PLACES.length], participants: n % 3 ? ['anu', 'ravi'] : ['anu', 'mira'] }; }) });
  return { schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 1, targetIds: [], dependencyDigest: depDigest(d, 1), proposals: [{
    title: 'The Paper Rocket of Kallur', logline: 'A girl and her grandfather build a water rocket for the village fair.', objective: 'Show patience, teamwork and why a water rocket flies.',
    synopsis: 'Anu wants to win the fair. With Ravi, Mira and her teacher she learns, fails and finally launches.', script: 'A treatment: Anu plans, builds, fails, learns and launches; the detailed words come in the parts.',
    characters: Object.entries(PEOPLE).map(([id, identity]) => ({ id, name: identity.split(',')[0], role: identity.split(', ').slice(1).join(', '), identity })),
    locations: PLACES.map((id) => ({ id, name: `The ${id}`, description: `the village ${id}` })), beats: ['plan', 'build', 'fail', 'learn', 'launch'], claims: [], sequences }] };
}
function partReply(d, seqId) {
  const q = d.sequences.find((x) => x.id === seqId);
  return { schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 1, targetIds: [seqId], dependencyDigest: depDigest(d, 1), proposals: [{ sequence: { id: seqId, transition: d.sequences[0].id === seqId ? '' : 'The next morning.',
    scenes: q.scenes.map((id, j) => { const s = d.scenes.find((x) => x.id === id); return { id, events: [sentence(j), sentence(j + 1)], narration: words(Math.round(s.seconds * 2.3), j), caption: s.purpose.slice(0, 40), entry: { notebook: 'held by anu' }, exit: { notebook: 'held by anu', rocket: j % 2 ? 'built' : 'in parts' }, continuity: ['Anu wears the red scarf', 'the notebook stays with Anu'] }; }) } }] };
}

const summary = [];
for (const m of minutes.length ? minutes : [1, 5, 10, 15]) {
  const secs = m * 60, t0 = Date.now();
  const b = unifiedBrief({ original: 'A girl in a fishing village builds a water rocket with her grandfather for the fair.', requestedSeconds: secs, purpose: 'storytelling', fictional: true });
  const p = createProject({ title: 'Rocket', brief: b.brief, mode: 'full3d' }); let d = p.present;
  const prompt = buildStagePrompt(d, inv, 1); const row = { minutes: m, requested: secs, outline: outlineMode(d), promptChars: prompt.length, promptStatesLimits: prompt.includes('FIELD LIMITS'), parts: 0, refusals: [] };
  const first = outlineReply(d, secs);
  if (!outlineMode(d)) for (const q of first.proposals[0].sequences) q.scenes.forEach((s, j) => Object.assign(s, { events: [sentence(j)], narration: words(Math.round(s.seconds * 2.3), j), caption: s.purpose.slice(0, 40), entry: { notebook: 'held by anu' }, exit: { notebook: 'held by anu' }, continuity: ['Anu wears the red scarf'] }));
  let r = checkStageReply(d, inv, JSON.stringify(first), { stage: 1 });
  if (!r.ok) { row.error = r.diagnostics.slice(0, 5); summary.push(row); continue; }
  d = r.next; row.replyBytes = [JSON.stringify(outlineReply(p.present, secs)).length];
  // a deliberately over-long field in the first part: refused with path, length and limit; nothing else changes
  if (partsPending(d).length) {
    const bad = partReply(d, partsPending(d)[0]); bad.proposals[0].sequence.scenes[0].narration = 'word '.repeat(700);
    const rb = checkStageReply(d, inv, JSON.stringify(bad), { stage: 1, sequence: partsPending(d)[0] });
    row.refusals.push(rb.diagnostics.map((x) => ({ path: x.path, code: x.code, length: x.length, limit: x.limit, message: x.message })));
    row.correctionPrompt = correctionPrompt(buildStagePrompt(d, inv, 1, { sequence: partsPending(d)[0] }), rb.diagnostics).slice(0, 400);
  }
  while (partsPending(d).length) {
    const seq = partsPending(d)[0]; const reply = JSON.stringify(partReply(d, seq)); row.replyBytes.push(reply.length);
    r = checkStageReply(d, inv, reply, { stage: 1, sequence: seq });
    if (!r.ok) { row.error = r.diagnostics.slice(0, 5); break; }
    d = r.next; row.parts++;
  }
  Object.assign(row, { planned: totalSeconds(d), scenes: d.scenes.length, sequences: d.sequences.length, scriptChars: d.script.text.length, narratedScenes: d.scenes.filter((s) => s.narration).length,
    keptRequest: d.brief.requestedSeconds === secs, notes: storyNotes(d), renderBudget: [...validate(d, inv).errors, ...validate(d, inv).warnings].filter((x) => x.code === 'BUDGET').map((x) => x.message), ms: Date.now() - t0 });
  writeFileSync(`${out}/${m}min.json`, JSON.stringify(d, null, 1)); summary.push(row);
  console.log(`${m} min: planned ${row.planned}s in ${row.scenes} scenes / ${row.sequences} sequences, parts ${row.parts}, outline ${row.outline}${row.error ? ` ERROR ${JSON.stringify(row.error)}` : ''}`);
}
writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1));
