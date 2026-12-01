// Builds four short Class 9/10 worked-problem lesson SOURCES into local/lessons/ (git-ignored, untrusted until reviewed).
// Illustrative content: no NCERT text was supplied, so nothing here claims an edition, chapter number or exercise.
// Every number is hand-checked in the comment beside it. One idea per line, revealed in order, earlier steps stay visible.
//   node lessons/catalog/build-class910-lessons.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { instantiate } from './instantiate.mjs';
import { teachingCue } from './cue.mjs';

const GAP = 36;            // ticks between steps (3.6 s of reading time for a short line)
const strip = ({ region, ...p }) => p;

function wrap(text, max) {
  const out = []; let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}

// Narrow column (width 560): on a 375 px phone the board scales to ~0.6, so 26-unit text is ~16 px.
function lesson({ id, title, classLevel, subject, chapter, objective, lines, width = 560, startY = 70, extra = () => [], extraHeight = 0, x = 30 }) {
  const events = [];
  let tick = 6;
  let y = startY;
  lines.forEach((l, i) => {
    const text = typeof l === 'string' ? l : l.text;
    const bold = typeof l === 'object' && l.bold;
    wrap(text, bold ? 34 : 38).forEach((part, j) => {
      const oid = `l${i + 1}${String.fromCharCode(97 + j)}`;
      events.push({ tick, op: 'ADD', id: oid, kind: 'diagramText', layer: 5,
        geom: [x, y, part, 0], style: { fontSize: [1, bold ? 28 : 26], extended: { fontWeight: bold ? 700 : 400 } } });
      events.push({ tick, op: 'REVEAL', id: oid, duration: 6, mode: 2 });
      y += 36;
    });
    y += 8;
    tick += GAP;
  });
  events.push(...extra());
  events.sort((a, b) => a.tick - b.tick);
  const duration = tick + 40;
  return { schemaVersion: 1,
    metadata: { lessonId: id, revision: 1, title, locale: 'en-IN', classLevel, subject, chapter, division: 'A', objectives: [objective],
      sourceRefs: ['Illustrative worked problem, original wording; no textbook source supplied. Maths hand-checked. Subject review pending.'], layout: 0 },
    main: ['s1'], scenes: [{ id: 's1', title, durationTicks: duration, view: [width, y + 20 + extraHeight], events }],
    questions: [], assets: [], simulations: [], narration: [] };
}

const entryOf = async (k) => JSON.parse(await readFile(new URL(`./${k}/entry.json`, import.meta.url), 'utf8'));
const circuit = instantiate(await entryOf('series-circuit'), { scale: 1, ox: 100, oy: 20 });
const circuitEvents = () => [
  ...circuit.parts.map((p) => ({ tick: 0, op: 'ADD', ...strip(p) })),
  { tick: 0, op: 'ADD', id: 'r-name', kind: 'diagramText', layer: 5, geom: [400, 134, 'R', 2], style: { fontSize: [1, 24] } },
  // The pointer fires while the line that names the resistor is on screen (line 4, "I = V / R", appears at tick 6 + 3*GAP).
  ...teachingCue({ id: 'cue-r', target: 'resistor', from: [520, 255], tick: 6 + 3 * GAP, revealTicks: 6, holdTicks: 40, offset: [14, 8] }),
];

const out = [
  // x^2 - 5x + 6 = (x-2)(x-3); roots 2, 3; check 4-10+6=0 and 9-15+6=0.
  lesson({ id: 'class10-maths-quadratic-worked-01', title: 'Solve x² − 5x + 6 = 0', classLevel: 10, subject: 'Mathematics', chapter: 'Quadratic equations',
    objective: 'Solve a quadratic equation by factorising and verify the roots', lines: [
      { text: 'Given: x² − 5x + 6 = 0', bold: true }, 'Find: all real x that satisfy it',
      'Idea: find two numbers with product 6, sum −5', 'They are −2 and −3 (product 6, sum −5)',
      'So (x − 2)(x − 3) = 0', 'Zero-product rule: a product is 0 only if a factor is 0',
      'x − 2 = 0 or x − 3 = 0, so x = 2 or x = 3', 'Check x = 2: 4 − 10 + 6 = 0 (true)', 'Check x = 3: 9 − 15 + 6 = 0 (true)',
      'Common mistake: dividing both sides by x loses a root', 'Try (original): x² − 7x + 12 = 0' ] }),
  // Tokens: 3 Z, -5 Z, 0.25 = 1/4, 22/7, sqrt10 irrational, 14/7 = 2, 2*pi irrational, -sqrt25 = -5, sqrt9/7 = 3/7.
  lesson({ id: 'class9-maths-number-systems-worked-01', title: 'Rational or irrational?', classLevel: 9, subject: 'Mathematics', chapter: 'Number systems',
    objective: 'Classify numbers as rational or irrational and justify each choice', lines: [
      { text: 'Rational: can be written p/q with q ≠ 0', bold: true }, '3 = 3/1  → rational',
      '−5 = −5/1  → rational', '0.25 = 1/4  → rational', '22/7  → rational (already p/q)', '14/7 = 2  → rational',
      '−√25 = −5  → rational', '√9 / 7 = 3/7  → rational', '√10  → irrational (10 is not a perfect square)',
      '2π  → irrational (2 times irrational π)', 'Rule: a decimal that neither stops nor repeats is irrational' ] }),
  // a = 2 m/s^2, t = 5 s, u = 0: v = 10 m/s, s = 0.5*2*25 = 25 m; average speed 5 m/s * 5 s = 25 m.
  lesson({ id: 'class9-science-motion-worked-01', title: 'A car speeds up from rest', classLevel: 9, subject: 'Science', chapter: 'Motion',
    objective: 'Use v = u + at and s = ut + ½at² for uniform acceleration with units', lines: [
      { text: 'Given: u = 0, a = 2 m/s², t = 5 s', bold: true }, 'Find: speed v and distance s',
      'Model: constant acceleration in a straight line', 'v = u + at = 0 + 2 × 5 = 10 m/s',
      's = ut + ½at² = 0 + ½ × 2 × 5² = 25 m', 'Check: average speed (0 + 10)/2 = 5 m/s',
      '5 m/s × 5 s = 25 m, matches s', 'Common mistake: s = v t = 50 m is wrong here',
      'Try (original): a = 3 m/s², t = 4 s, from rest' ] }),
  // V = 6 V, R = 3 ohm: I = 2 A, P = 12 W; check I*R = 6 V.
  lesson({ id: 'class10-science-electricity-worked-01', title: 'Current in a simple circuit', classLevel: 10, subject: 'Science', chapter: 'Electricity',
    objective: 'Apply Ohm’s law and P = VI to a series circuit and place the ammeter correctly', lines: [
      { text: 'Given: V = 6 V, R = 3 Ω', bold: true }, 'Find: current I and power P',
      'Concept: Ohm’s law, V = I R', 'I = V / R = 6 / 3 = 2 A', 'P = V I = 6 × 2 = 12 W',
      'Check: I R = 2 × 3 = 6 V, matches V', 'Ammeter goes in series, never in parallel',
      'Ideal model: no wire resistance', 'Try (original): V = 9 V, R = 3 Ω, I = ?' ], extra: circuitEvents, startY: 290 }),
];

await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
for (const l of out) {
  await writeFile(new URL(`../../local/lessons/${l.metadata.lessonId}.json`, import.meta.url), JSON.stringify(l, null, 2) + '\n');
  console.log(l.metadata.lessonId, l.scenes[0].durationTicks, 'ticks');
}
