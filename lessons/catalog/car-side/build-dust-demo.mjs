// Builds the ADR 0038 acceptance demo for the bounded particle layer: the car-side entry rolling
// on a dirt road, raising dust ONLY while its wheels turn.
//
//   node lessons/catalog/car-side/build-dust-demo.mjs
//
// Writes, all under the git-ignored local/ folder:
//   local/lessons/class9-motion-car-dust-demo.json  the authoring source (no EMIT; see below)
//   local/lessons/class9-motion-car-dust-demo.ves   the compiled lesson WITH the dust emitters
//   local/lessons/class9-motion-car-dust-demo.html  a frame strip, for watching it without a server
//
// Why the two-stage build: `EMIT` (0x21) exists in the protocol, the validator and the runtime,
// but `packages/authoring` has no source key for it yet, and that package was outside this
// change's file boundary (five sessions shared one checkout). So the car itself goes through the
// ONE real compiler exactly as `build-car-demo.mjs` does, and this script then splices the EMIT
// events into the compiled IR and re-encodes with the ONE real encoder. Nothing here is a second
// compiler: no geometry, style, string or id assignment is computed here. Adding
// `EMIT` to `packages/authoring/src/{schema,fields,lower}.ts` makes this splice unnecessary.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { compile } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict, encodeLesson } from '../../../packages/codec/dist/index.js';
import { Op } from '../../../packages/protocol/dist/index.js';
import { buildRenderPlan, stateAtTick } from '../../../packages/runtime/dist/index.js';
import { instantiate } from '../instantiate.mjs';

const entry = JSON.parse(await readFile(new URL('./entry.json', import.meta.url), 'utf8'));

const OX = 40, OY = 120, GROUND = OY + 150, DIST = 300, RADIUS = 30;
const ROLL_START = 20, ROLL_TICKS = 50, DURATION = 140;
const tenths = Math.round((DIST / RADIUS) * (1800 / Math.PI)); // radians -> tenths of a degree
const { parts } = instantiate(entry, { ox: OX, oy: OY });
const strip = ({ region, ...p }) => p; // the schema has no `region` field

const events = [
  // A dirt road: a wide sand-coloured band under the wheels, so the dust has a surface to be from.
  { tick: 0, op: 'ADD', id: 'road', kind: 'rect', geom: [10, GROUND, 680, 26, 0], layer: -1,
    style: { fill: '#C8A165', color: '#8A6A3A', width: 1 } },
  { tick: 0, op: 'ADD', id: 'ground', kind: 'line', geom: [10, GROUND, 690, GROUND], layer: 0, style: { width: 3 } },
  ...parts.map((p) => ({ tick: 0, op: 'ADD', ...strip(p) })),
  { tick: 0, op: 'ADD', id: 'note', kind: 'reflowText', geom: [2, 0, 'The car stands still on a dirt road. Nothing is thrown up.'] },
  { tick: ROLL_START, op: 'SET_TEXT', id: 'note',
    text: 'It drives 300 units. Each wheel turns distance / radius = 300 / 30 = 10 radians, and the turning wheels throw loose dirt up behind them.' },
  ...parts.map((p) => ({ tick: ROLL_START, op: 'ANIMATE', id: p.id, property: 1, to: [DIST, 0], duration: ROLL_TICKS, easing: 0 })),
  ...parts.filter((p) => p.id.endsWith('-spokes')).map((p) => ({ tick: ROLL_START, op: 'ANIMATE', id: p.id, property: 2, to: tenths, duration: ROLL_TICKS, easing: 0 })),
  { tick: ROLL_START + ROLL_TICKS + 12, op: 'SET_TEXT', id: 'note',
    text: 'The car stops. The last of the dust settles: no wheel is turning, so nothing more is thrown up.' },
];
events.sort((a, b) => a.tick - b.tick);

const source = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'class9-motion-car-dust-demo', revision: 1, title: 'Rolling wheels on a dirt road (demo)',
    locale: 'en-IN', classLevel: 9, subject: 'Science', chapter: 'Motion', division: 'A',
    objectives: ['Relate the turning of a wheel to the distance a car moves (angle = distance / radius)'],
    sourceRefs: ['Illustrative demo built from the car-side catalog entry; no supplied textbook source. Original schematic; subject review pending.'],
    layout: 0,
  },
  main: ['s1'],
  scenes: [{ id: 's1', title: 'Rolling wheels on a dirt road', durationTicks: DURATION, view: [700, 420], events }],
  questions: [], assets: [], simulations: [], narration: [],
};

const out = new URL('../../../local/lessons/', import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL('class9-motion-car-dust-demo.json', out), JSON.stringify(source, null, 2) + '\n');

const compiled = compile(source);
const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
if (errors.length > 0) {
  console.error(errors.map((d) => `${d.code} ${d.path}: ${d.message}`).join('\n'));
  process.exit(1);
}
const baselineBytes = compiled.bytes.length;

/*
 * Object ids are assigned per scene by ADD order from 1 (ADR 0005), so the slug -> id map is
 * read straight off this script's own event list rather than guessed.
 */
const idOf = new Map(events.filter((e) => e.op === 'ADD').map((e, i) => [e.id, i + 1]));

/** One dust emitter behind a wheel: parameters only, no particle data (ADR 0038). */
const dust = (emitterId, wheelSlug, seed) => ({
  tick: ROLL_START,
  opcode: Op.EMIT,
  fields: [
    emitterId,
    1,                       // ParticleKind.DUST
    idOf.get(wheelSlug),     // the emitter rides on the wheel hub
    ROLL_TICKS,              // emits for exactly as long as the wheels turn
    seed,
    2600,                    // 2.6 particles a tick
    12,                      // each lives 12 ticks (1.2 s)
    32,                      // never more than 32 alive from this emitter
    [2050, 420, 3200, 900],  // up and back behind the car; 42 degrees of spread; gravity pulls it down
    [2600, 9000, 620, 0, Uint8Array.from([0xc8, 0xa1, 0x65])], // grows and fades, in the road's own sand colour
  ],
});

const ir = decodeLessonStrict(compiled.bytes);
const scene = ir.scenes[0];
const emits = [dust(1, 'wheel-rear-hub', 20260038), dust(2, 'wheel-front-hub', 20260039)];
// After the ANIMATE events of the same tick, so each emitter snapshots a wheel already in motion.
const at = scene.events.findLastIndex((e) => e.tick === ROLL_START) + 1;
scene.events.splice(at, 0, ...emits);
ir.metadata.requiredCapabilities = [...new Set([...ir.metadata.requiredCapabilities, 'environment'])].sort();

const bytes = encodeLesson(ir, { validate: true });
await writeFile(new URL('class9-motion-car-dust-demo.ves', out), bytes);

// A frame strip, so the demo can be watched without the player: the same render plan the
// player draws, serialised as plain SVG. No DOM, no script, no authored string becomes markup.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const toSvg = (spec) => `<${spec.tag} ${Object.entries(spec.attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>`
  + `${spec.text === undefined ? '' : esc(spec.text)}${(spec.children ?? []).map(toSvg).join('')}</${spec.tag}>`;
const nodeSvg = (node) => node.localTransform
  ? `<g transform="matrix(${node.localTransform.scale} 0 0 ${node.localTransform.scale} ${node.localTransform.x} ${node.localTransform.y})">${node.children.map(nodeSvg).join('')}</g>`
  : node.element
    ? (node.motionTransform
      ? `<g transform="matrix(${node.motionTransform.scale} 0 0 ${node.motionTransform.scale} ${node.motionTransform.x} ${node.motionTransform.y})${node.motionRotation ? ` rotate(${node.motionRotation.tenths / 10} ${node.motionRotation.cx} ${node.motionRotation.cy})` : ''}">${toSvg(node.element)}</g>`
      : toSvg(node.element))
    : '';

const frames = [10, 24, 34, 46, 58, 70, 74, 78, 86];
const strips = frames.map((tick) => {
  const state = stateAtTick(ir, scene.id, tick);
  const plan = buildRenderPlan(state, { width: 700, height: 300, strings: ir.strings });
  const viewport = plan.viewports[0];
  const body = viewport.nodes.map(nodeSvg).join('');
  const particles = viewport.nodes.filter((n) => n.id >= 1_000_000)
    .reduce((n, node) => n + (node.element?.children?.length ?? 0), 0);
  return `<figure><figcaption>tick ${tick} — ${particles} particles</figcaption>`
    + `<svg viewBox="0 0 700 300" width="1050" height="450" xmlns="http://www.w3.org/2000/svg">`
    + `<g transform="matrix(${viewport.transform.scale} 0 0 ${viewport.transform.scale} ${viewport.transform.x} ${viewport.transform.y})">${body}</g>`
    + `</svg></figure>`;
}).join('\n');

await writeFile(new URL('class9-motion-car-dust-demo.html', out),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Car-side dust demo</title>`
  + `<style>body{font:14px system-ui;background:#fff;color:#111;margin:16px}figure{margin:0 0 12px}`
  + `figcaption{font-weight:600;margin-bottom:4px}svg{border:1px solid #ddd;background:#fff}</style></head>`
  + `<body><h1>ADR 0038 — dust only while the wheels move</h1>\n${strips}\n</body></html>\n`);

console.log(`baseline ${baselineBytes} bytes -> with two dust emitters ${bytes.length} bytes `
  + `(+${bytes.length - baselineBytes} for 2 EMIT events and the extra capability string)`);
console.log('wrote local/lessons/class9-motion-car-dust-demo.{json,ves,html}');
