#!/usr/bin/env node
/**
 * Generates a SYNTHETIC full-length (9,000-tick) lesson for
 * size and timing measurement only (spec 08 section 3; spec 09 section 5 "stress"). It is not
 * the representative teaching lesson — that is roadmap task C07, which needs educator review.
 *
 * Deterministic: no randomness, so the output is byte-identical on every run. Content is
 * realistic in shape (titles, captions, chords, labels, readouts, questions) and its maths is
 * correct, but captions come from a small set of templates, so text repeats more than real
 * prose would; compression ratios on this fixture are therefore optimistic.
 *
 *   node tools/quality/gen-bench-fixture.mjs <new-file-under-local-lessons>
 */
import { realpathSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../local/lessons/', import.meta.url));
if (!process.argv[2]) throw new Error('provide a new output file under local/lessons');
const OUT = resolve(process.argv[2]);
const rel = relative(root, OUT);
if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || resolve(root, rel) !== OUT) throw new Error('output must be under local/lessons');
const realRoot = realpathSync(root);
const realParent = realpathSync(dirname(OUT));
const realRel = relative(realRoot, realParent);
if (realRel === '..' || realRel.startsWith(`..${sep}`) || resolve(realRoot, realRel) !== realParent) throw new Error('output directory must resolve under local/lessons');

const TOPICS = [
  'Circles and their centre', 'Radius and diameter', 'Chords', 'Arcs', 'Sectors',
  'Segments', 'Angles at the centre', 'Chord distance', 'A worked problem', 'Review',
];
const COLOURS = ['blue', 'red', 'green', 'orange', 'purple', 'teal'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUV';
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const one = (x) => x.toFixed(1);

const CAPTIONS = [
  (c) => `Chord ${c.label} lies ${c.d} units from the centre O of a circle of radius ${c.r}.`,
  (c) => `The perpendicular from O to ${c.label} meets it at its midpoint M.`,
  (c) => `In right triangle OMA, OA = ${c.r} and OM = ${c.d}, so AM = √(${c.r}² − ${c.d}²) ≈ ${one(c.half)}.`,
  (c) => `So the whole chord ${c.label} is about ${one(c.len)} units long.`,
  (c) => `Moving the chord closer to the centre makes it longer; ${c.label} is ${c.d} units away.`,
  (c) => `A diameter is the chord through O; here it would be ${2 * c.r} units long.`,
  (c) => `Every chord of this circle is at most ${2 * c.r} units long, so ${one(c.len)} fits.`,
  (c) => `Check: ${one(c.half)}² + ${c.d}² ≈ ${one(c.half ** 2 + c.d ** 2)}, which is ${c.r}² = ${c.r ** 2}.`,
];

function scene(s) {
  const topic = TOPICS[s];
  const r = 150 + ((s * 7) % 60);
  const events = [
    { tick: 0, op: 'ADD', id: 'heading', kind: 'reflowText', geom: [1, 0, `Part ${s + 1}: ${topic}`] },
    { tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [500, 350, r] },
    { tick: 0, op: 'REVEAL', id: 'c', duration: 15, mode: 0 },
    { tick: 10, op: 'ADD', id: 'caption', kind: 'reflowText', geom: [2, 0, `We study ${topic.toLowerCase()} on a circle of radius ${r}.`] },
  ];
  for (let k = 0; k < 8; k++) {
    const base = 40 + k * 100;
    const y = Math.round(350 - r + 25 + (k * (2 * r - 50)) / 7);
    const d = Math.abs(350 - y);
    const half = Math.sqrt(r * r - d * d);
    const len = 2 * half;
    const label = `${LETTERS[2 * k]}${LETTERS[2 * k + 1]}`;
    const c = { r, d, half, len, label };
    const x1 = Math.round(500 - half);
    const x2 = Math.round(500 + half);
    events.push(
      { tick: base, op: 'ADD', id: `ch${k}`, kind: 'line', geom: [x1, y, x2, y], style: { color: COLOURS[k % COLOURS.length], width: 3 } },
      { tick: base, op: 'REVEAL', id: `ch${k}`, duration: 10, mode: 0 },
      { tick: base, op: 'ADD', id: `lb${k}`, kind: 'diagramText', geom: [500, y - 15, label, 1] },
      { tick: base, op: 'ANCHOR', id: `lb${k}`, property: 1, anchor: [`ch${k}`, 4, 0, 0, -15] },
      { tick: base + 20, op: 'SET_TEXT', id: 'caption', text: CAPTIONS[(s + k) % CAPTIONS.length](c) },
      { tick: base + 30, op: 'HIGHLIGHT', id: `ch${k}`, color: 'orange', width: 5, duration: 15 },
    );
    if (k % 3 === 2) {
      events.push({ tick: base + 40, op: 'ADD', id: `len${k}`, kind: 'numericLabel', geom: [760, 120 + k * 40, Math.round(len * 10) * 100, 1, `${label} = `, ' units'] });
    }
    if (k >= 2 && k % 2 === 0) events.push({ tick: base + 50, op: 'SET_VISIBLE', id: `ch${k - 2}`, visible: false });
  }
  events.push(
    { tick: 860, op: 'QUESTION_SHOW', question: `q${s + 1}`, policy: 0 },
    { tick: 880, op: 'CHECKPOINT', concept: slug(topic) },
  );
  return { id: `part-${s + 1}`, title: topic, durationTicks: 900, view: [1000, 750], events };
}

function question(s) {
  const r = 150 + ((s * 7) % 60);
  const d = 30 + s * 9;
  const len = 2 * Math.sqrt(r * r - d * d);
  const correctIndex = s % 4;
  const distractors = [len + 20, len - 25, 2 * r];
  const options = [];
  for (let i = 0, j = 0; i < 4; i++) options.push(one(i === correctIndex ? len : distractors[j++]));
  return {
    id: `q${s + 1}`, kind: 1,
    prompt: `A chord is ${d} units from the centre of a circle of radius ${r}. About how long is it?`,
    options, correct: correctIndex,
    explanation: `Half the chord is √(${r}² − ${d}²) ≈ ${one(len / 2)}, so the chord is about ${one(len)} units.`,
    concept: slug(TOPICS[s]),
  };
}

const lesson = {
  $schema: '../../packages/authoring/schema/lesson.schema.json',
  schemaVersion: 1,
  metadata: {
    lessonId: 'bench-15min', revision: 1,
    title: 'Synthetic 15-minute size benchmark (not a teaching lesson)',
    locale: 'en-IN', classLevel: 9, subject: 'Mathematics', chapter: 'Circles', division: 'Benchmark',
    objectives: ['Measure payload size and compile/decode time for a full-length lesson'],
    sourceRefs: ['Generated by tools/quality/gen-bench-fixture.mjs; not an educational source'],
    layout: 0,
  },
  main: TOPICS.map((_, s) => `part-${s + 1}`),
  scenes: TOPICS.map((_, s) => scene(s)),
  questions: TOPICS.map((_, s) => question(s)),
};

writeFileSync(OUT, `${JSON.stringify(lesson, null, 2)}\n`, { flag: 'wx' });
const events = lesson.scenes.reduce((n, sc) => n + sc.events.length, 0);
console.log(`wrote ${OUT}: ${lesson.scenes.length} scenes, ${events} authored events, ${lesson.questions.length} questions, 9000 ticks`);
