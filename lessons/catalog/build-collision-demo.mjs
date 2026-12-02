// Generates an unreviewed local lesson. Existing files are never overwritten.
import { mkdir, writeFile } from 'node:fs/promises';
import { collision1dEvents } from './collision.mjs';

const motion = collision1dEvents({ left: 'left', right: 'right', leftMm: 0, rightMm: 1400,
  leftRadiusMm: 200, rightRadiusMm: 200, leftMassKg: 1, rightMassKg: 1,
  leftVelocityMmPerSec: 1000, rightVelocityMmPerSec: 0, restitutionMilli: 1000,
  unitsPerMeter: 100, startTick: 20, durationTicks: 20 });
const lesson = { schemaVersion: 1,
  metadata: { lessonId: 'ideal-collision-demo', revision: 1, title: 'An ideal collision', locale: 'en-IN', classLevel: 9,
    subject: 'Science', chapter: 'Motion', division: 'A', objectives: ['Predict motion in an ideal one-dimensional collision'],
    sourceRefs: ['Illustrative ideal one-dimensional momentum and restitution model; expert review pending.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Predict and observe', durationTicks: 80, view: [700, 400], events: [
    { tick: 0, op: 'ADD', id: 'heading', kind: 'reflowText', geom: [1, 0, 'Two equal masses: the left cart moves at 1 m/s; the right cart is at rest.'] },
    { tick: 0, op: 'ADD', id: 'left', kind: 'circle', geom: [200, 220, 20], style: { fill: '#0057B8' } },
    { tick: 0, op: 'ADD', id: 'right', kind: 'circle', geom: [340, 220, 20], style: { fill: '#C62828' } },
    { tick: 0, op: 'ADD', id: 'track', kind: 'line', geom: [90, 240, 610, 240] },
    { tick: 0, op: 'ADD', id: 'note', kind: 'reflowText', geom: [2, 0, 'Ideal model: one dimension, no friction, equal masses and a perfectly elastic contact.'] },
    { tick: 5, op: 'QUESTION_SHOW', question: 'predict', policy: 0 },
    ...motion.events,
    { tick: 45, op: 'SET_TEXT', id: 'note', text: 'After contact, the first mass stops and the second moves at 1 m/s for one second; then the animation ends. Momentum and kinetic energy are conserved in the ideal collision.' },
  ] }], questions: [{ id: 'predict', kind: 1, prompt: 'After the ideal collision, what happens?',
    options: ['Both stop', 'The first stops and the second moves', 'Both move together at the original speed'], correct: 1,
    explanation: 'For equal masses in a perfectly elastic head-on collision, the velocities exchange.', concept: 'one-dimensional-collision' }],
};
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/ideal-collision-demo.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n', { flag: 'wx' });
console.log('Created local/lessons/ideal-collision-demo.json; subject and visual review are pending.');
