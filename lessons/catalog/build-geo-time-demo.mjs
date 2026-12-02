// Writes two FICTIONAL demo lessons (ADR 0048) to local/lessons/ (untrusted, git-ignored).
//   node lessons/catalog/build-geo-time-demo.mjs
// All names, dates and shapes are invented. They are not history or geography.
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildGeoTimeLesson } from './geo-time.mjs';

export const FICTIONAL_SOURCE = { id: 'invented', kind: 'fictional', citation: 'Invented by the tool author for testing; no real events or places.', license: 'CC0-1.0 (invented data)' };
const head = { classLevel: 8, subject: 'Tool test (not curriculum)', objectives: ['Read dates, ranges and uncertainty on a timeline.'], fictional: true, sources: [FICTIONAL_SOURCE] };

export const timeline = {
  ...head, kind: 'timeline', id: 'geo-time-fictional-timeline', title: 'Kingdom of Zorland (invented)', chapter: 'Test data',
  axis: { start: { year: 1000, era: 'CE' }, end: { year: 1400, era: 'CE' } },
  events: [
    { id: 'founding', label: 'Zorland founded', start: { year: 1050, era: 'CE' }, startUncertaintyYears: 20, source: 'invented', note: 'Invented date, uncertain by about 20 years.' },
    { id: 'long-reign', label: 'Reign of Queen Mira', start: { year: 1120, era: 'CE' }, end: { year: 1175, era: 'CE' }, source: 'invented' },
    { id: 'drought', label: 'Great dry years', start: { year: 1210, era: 'CE' }, end: { year: 1240, era: 'CE' }, startUncertaintyYears: 10, endUncertaintyYears: 15, source: 'invented' },
    { id: 'canal', label: 'Canal opened', start: { year: 1300, era: 'CE' }, source: 'invented' },
  ],
};

export const map = {
  ...head, kind: 'schematic-map', id: 'geo-time-fictional-map', title: 'Islands of Zorland (invented)', chapter: 'Test data',
  projection: { name: 'schematic', toScale: false },
  boundaryPolicy: { statement: 'All shapes are invented; one frontier is marked disputed to test the policy.', source: 'invented' },
  legend: [{ category: 'north', label: 'Northern province' }, { category: 'south', label: 'Southern province' }],
  regions: [
    { id: 'north-isle', label: 'North Isle', category: 'north', source: 'invented', boundaryStatus: 'fictional', polygon: [[100, 80], [620, 60], [700, 330], [350, 420], [120, 300]] },
    { id: 'south-isle', label: 'South Isle', category: 'south', source: 'invented', boundaryStatus: 'disputed', disputeNote: 'Invented: Zorland and Velmark both claim this northern coast; the line shown is the invented source’s.', polygon: [[200, 520], [700, 500], [880, 760], [480, 940], [160, 780]] },
  ],
};

if (process.argv[1]?.endsWith('build-geo-time-demo.mjs')) {
  mkdirSync('local/lessons', { recursive: true });
  for (const ds of [timeline, map]) {
    const { source, report } = buildGeoTimeLesson(ds);
    writeFileSync(`local/lessons/${ds.id}.json`, `${JSON.stringify(source, null, 1)}\n`);
    process.stdout.write(`${ds.id}: ${JSON.stringify(report)}\n`);
  }
}
