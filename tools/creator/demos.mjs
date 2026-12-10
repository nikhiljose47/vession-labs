#!/usr/bin/env node
// Builds, compiles and exports the four ZIP02 demonstrations through the same recipes the Create pages use.
// Needs `npm run build`, FFmpeg, Chrome and local/creator/media/blue-water-bottle-cc0.jpg (docs/creator/assets.md).
// Run from the repository root:  node tools/creator/demos.mjs [--no-video]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const load = (f) => import(pathToFileURL(`${process.cwd()}/apps/site/${f}`).href);
const [{ sanitizeProject, estimateMs }, { buildLesson }, { SAMPLE_POPULATION }, { LAND }] = await Promise.all([load('project.mjs'), load('recipes.mjs'), load('data.mjs'), load('land.mjs')]);

const STORE = 'local/console/image-assets';
mkdirSync(STORE, { recursive: true });
mkdirSync('local/creator', { recursive: true });
mkdirSync('local/video', { recursive: true });
for (const name of readdirSync('apps/site/art')) copyFileSync(`apps/site/art/${name}`, `${STORE}/${name}`);
const bytes = readFileSync('local/creator/media/blue-water-bottle-cc0.jpg');
const sha = createHash('sha256').update(bytes).digest('hex');
writeFileSync(`${STORE}/${sha}`, bytes);
const photo = { sha, size: bytes.length, mime: 'image/jpeg', w: 960, h: 1280, credit: 'Photo: "Blue Water Bottle" by Byoung82, Wikimedia Commons, CC0' };

/** beat: [narration, headline, {back, who, prop, motion, pose, face, layout, data}] */
function project(id, templateId, themeId, title, sources, beats, extra = {}) {
  return sanitizeProject({
    id, templateId, themeId, aspect: '16:9', title, sources,
    script: beats.map((b) => `${b[0]} `).join(''),
    blocks: beats.map((b, i) => ({ id: `b${i + 1}`, text: `${b[0]} ` })),
    scenes: beats.map(([text, head, o = {}], i) => ({
      id: `sc${i + 1}`, blockIds: [`b${i + 1}`], recipeId: o.recipe ?? 'beat', durationMs: Math.max(o.ms ?? 8000, estimateMs(text)), onScreenText: head,
      layout: o.layout, data: o.data, cast: { pose: o.pose, expression: o.face }, adjust: o.adjust,
      layers: [['midground', o.back], ['subject', o.who], ['foreground', o.prop]].filter(([, v]) => v).map(([role, assetId]) => ({ role, assetId, motion: o.motion ?? 'none' })),
    })),
    ...extra,
  });
}

const A = 'person-volunteer';
const demos = {
  'zip02-library-report': project('zip02library', 'illustrated-story', 'editorial-cartoon', 'The Saturday library van', 'Fictional report written for this demonstration. No real place, person or figure.', [
    ['This is a made-up report about a town that wanted its library to travel.', 'A library that travels', { back: 'bg-street', who: A, prop: 'prop-bus', motion: 'pan', face: 'happy', pose: 'wave' }],
    ['Many readers lived far from the shelves, and the walk was long.', 'Too far to walk', { back: 'bg-street', who: A, prop: 'prop-signpost', motion: 'enter', face: 'concerned' }],
    ['A volunteer wrote the idea down and showed it to the neighbours.', 'One page, one idea', { back: 'bg-room', who: A, prop: 'prop-newspaper', motion: 'drift', face: 'thinking', pose: 'hold' }],
    ['Neighbours filled bags with books they had already finished.', 'Books from home', { back: 'bg-room', who: A, prop: 'prop-bag', motion: 'bob', face: 'happy', pose: 'point' }],
    ['The shelves were sorted by hand, one evening at a time.', 'Sorting the shelves', { back: 'bg-library', who: A, prop: 'prop-book', motion: 'pan', face: 'neutral', pose: 'point' }],
    ['The plan moved in four small steps. These dates are invented.', 'Four small steps', { data: { kind: 'timeline', title: 'Fictional plan', source: 'Invented for this demonstration', text: 'March, Idea shared\nMay, Books collected\nJuly, Van painted\nSept, First stop' } }],
    ['On the first morning, a reader asked for a story about the sea.', 'The first request', { back: 'bg-street', who: A, prop: 'prop-phone', motion: 'enter', face: 'surprised', pose: 'hold' }],
    ['Now the van stops by the school every Saturday, in this made-up town.', 'See you on Saturday', { back: 'bg-street', who: A, prop: 'prop-school', motion: 'pan', face: 'happy', pose: 'cheer' }],
  ]),
  'zip02-painted-journey': project('zip02painted', 'illustrated-story', 'painterly-storybook', 'The walk over the hills', 'An original story written for this demonstration.', [
    ['Before sunrise, the hills kept their colours to themselves.', 'Before sunrise', { back: 'bg-cloudy', who: 'hum-standing-4', motion: 'pan' }],
    ['She took the country path, because it was the longer one.', 'The longer path', { back: 'bg-paint-15', who: 'hum-standing-4', motion: 'enter', adjust: { subject: { dx: 40, scale: 90 } } }],
    ['In the forest, the only clock was the light between the trees.', 'Light between trees', { back: 'bg-paint-19', who: 'hum-standing-4', motion: 'pan', adjust: { subject: { dx: 5, scale: 125 } } }],
    ['The meadow opened wide, and she slowed without meaning to.', 'The meadow', { back: 'bg-paint-8', who: 'hum-standing-4', motion: 'drift', adjust: { subject: { dx: 22, scale: 70 } } }],
    ['At the old stones she wondered who had walked there first.', 'Who walked here first?', { back: 'bg-paint-28', who: 'hum-standing-4', motion: 'pan', adjust: { subject: { dx: 45, scale: 100 } } }],
    ['Winter had arrived early on the far side of the woods.', 'An early winter', { back: 'bg-paint-7', who: 'hum-standing-4', motion: 'enter', adjust: { subject: { dx: 2, scale: 110 } } }],
    ['From the valley she could finally see where she was going.', 'The valley', { back: 'bg-paint-30', who: 'hum-standing-4', motion: 'bob', adjust: { subject: { dx: 30, scale: 75 } } }],
    ['And the hills, at last, gave their colours back.', 'Colours returned', { back: 'bg-cloudy', who: 'hum-standing-4', motion: 'pan' }],
  ]),
  'zip02-bottle-launch': project('zip02bottle', 'product-launch', 'product-showcase', 'A blue water bottle', 'Generic product showcase. No brand and no performance claim.', [
    ['Long days away from the desk can leave you without water.', 'Away from the desk?', { recipe: 'problem', who: 'hum-standing-3', ms: 5000 }],
    ['This is a plain blue water bottle with a lid and a side handle.', 'A bottle with a handle', { recipe: 'product', who: 'photo', motion: 'enter', ms: 6000 }],
    ['Fill it before you leave, and keep it within reach.', 'Keep it within reach', { recipe: 'benefits', who: 'photo', prop: 'prop-bag', motion: 'reveal', ms: 5000 }],
    ['Take a closer look before you decide.', 'Take a closer look', { recipe: 'cta', who: 'photo', ms: 5000 }],
  ], { photo, details: { cta: 'See the bottle' } }),
  'zip02-population-lesson': project('zip02population', 'class-lesson', 'editorial-cartoon', 'Reading a population chart', 'World Bank, World Development Indicators, SP.POP.TOTL, CC BY 4.0.', [
    ['Today we read a chart about how many people live in India.', 'Reading a chart', { who: 'person-teacher', back: 'bg-room', prop: 'prop-globe', pose: 'wave', face: 'happy', ms: 6000 }],
    ['Here is the country on a world map that shows only coastlines.', 'Where is it?', { data: { kind: 'map', title: 'India (New Delhi marked)', source: 'City coordinates 28.61 N, 77.21 E', text: 'New Delhi, 28.61, 77.21' }, ms: 6000 }],
    ['Each point is one year of estimates. The axis does not start at zero.', 'Year by year', { data: SAMPLE_POPULATION, ms: 10000 }],
    ['Bars start at zero, so the same change looks much smaller.', 'Now with bars', { data: { ...SAMPLE_POPULATION, kind: 'bar', text: '2014, 1312277191\n2019, 1389030312\n2024, 1450935791' }, ms: 9000 }],
    ['Always check where an axis starts before you judge a change.', 'Check the axis', { who: 'person-teacher', back: 'bg-library', prop: 'prop-bulb', pose: 'point', face: 'thinking', ms: 6000 }],
  ]),
};

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
for (const [name, p] of Object.entries(demos)) {
  if (only && !name.includes(only)) continue;
  writeFileSync(`local/creator/${name}.project.json`, JSON.stringify(p, null, 2));
  writeFileSync(`local/creator/${name}.json`, JSON.stringify(buildLesson(p, { land: LAND }), null, 1));
  execFileSync(process.execPath, ['tools/build/dist/cli.js', 'compile', `local/creator/${name}.json`, '--out', `local/creator/${name}.ves`, '--manifest', `local/creator/${name}.manifest.json`], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (!process.argv.includes('--no-video')) execFileSync(process.execPath, ['tools/video/export.mjs', `local/creator/${name}.ves`, '--assets', STORE, '--resolution', '720p', '--fps', '30', '--subtitles', 'srt', '--overwrite', '--out', `local/video/${name}.mp4`], { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(name, 'done');
}
