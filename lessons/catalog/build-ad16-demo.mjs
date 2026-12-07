// AD16 demo: the three owner-chosen requests through the real route, prompt, reply check and compiler.
// The replies are LABELLED MOCKS written or reused in this repository, not model output. Uses a throwaway intelligence folder,
// so no private knowledge is read and nothing is grounded. The valve reply needs: node lessons/catalog/build-human-ops-demo.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IntelService } from '../../tools/build/dist/foundation/service.js';

const meta = (lessonId, title, subject, chapter, objective) => ({ lessonId, revision: 1, title, locale: 'en-IN', classLevel: 9, subject, chapter, division: 'A', objectives: [objective], sourceRefs: ['Mock reply authored for the AD16 demonstration; standard school material, no textbook text.'], layout: 0 });
const lesson = (metadata, durationTicks, events) => ({ schemaVersion: 1, metadata, main: ['stage'], scenes: [{ id: 'stage', title: metadata.title, durationTicks, view: [800, 580], events: [...events].sort((a, b) => a.tick - b.tick) }] });

// Rearrangement proof for legs a = 120, b = 160, hypotenuse c = 200 inside a square of side a + b = 280.
const text = (tick, id, x, y, value) => ({ tick, op: 'ADD', id, kind: 'diagramText', geom: [x, y, value, 1], style: { fontSize: [1, 26] } });
const shape = (tick, id, points, style = {}) => [{ tick, op: 'ADD', id, kind: 'polygon', geom: [points, true], style: { width: 3, ...style } }, { tick, op: 'REVEAL', id, duration: 10, mode: 0 }];
const box = (x) => [[x, 150], [x + 280, 150], [x + 280, 430], [x, 430]];
const pythagoras = lesson(meta('ad16-pythagoras', 'Pythagoras by rearrangement', 'Mathematics', 'Triangles', 'Show that a squared plus b squared equals c squared'), 240, [
  { tick: 0, op: 'ADD', id: 'say', kind: 'reflowText', geom: [2, 0, 'Two equal squares of side a + b. Here a = 3, b = 4, drawn to scale.'] },
  ...shape(0, 'left', box(60)), ...shape(0, 'right', box(460)),
  ...[[[60, 150], [180, 150], [60, 310]], [[180, 150], [340, 150], [340, 270]], [[340, 270], [340, 430], [220, 430]], [[220, 430], [60, 430], [60, 310]]].flatMap((p, i) => shape(40 + i * 6, `lt${i}`, p, { color: 'blue' })),
  ...shape(80, 'c2', [[180, 150], [340, 270], [220, 430], [60, 310]], { color: 'red', width: 5 }), text(90, 'c2t', 200, 295, 'c² = 25'),
  { tick: 80, op: 'SET_TEXT', id: 'say', text: 'Left: four copies of the triangle leave a tilted square of side c.' },
  ...[[[460, 150], [580, 150], [580, 310]], [[460, 150], [460, 310], [580, 310]], [[580, 310], [740, 310], [740, 430]], [[580, 310], [580, 430], [740, 430]]].flatMap((p, i) => shape(130 + i * 6, `rt${i}`, p, { color: 'blue' })),
  { tick: 130, op: 'SET_TEXT', id: 'say', text: 'Right: the same four triangles, rearranged in pairs.' },
  text(170, 'b2t', 660, 235, 'b² = 16'), text(170, 'a2t', 520, 375, 'a² = 9'),
  { tick: 190, op: 'SET_TEXT', id: 'say', text: 'Same big square, same four triangles, so the uncovered areas are equal: a² + b² = c², and 9 + 16 = 25.' },
]);

// Illustrative two-gear box, micrometres. Pitch radius = module * teeth / 2: 120000 and 240000, centres 360000 apart; ratio 2:1.
const object = (id, generator, params, parent, at) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, ...(parent ? { parent } : {}), transform: [...at, 0, 0, 0, 1000, 1000, 1000] });
const spin = (id, rpm) => ({ tick: 10, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: 90, params: [0, 0, 1000, rpm] });
const move = (id, to) => ({ tick: 110, op: 'SPATIAL_TRACK', id, track: 'MOVE', duration: 40, params: to });
const gearbox = lesson(meta('ad16-gearbox', 'A gear pair, turning and then exploded', 'Physics', 'Machines', 'See a two to one gear pair turn and come apart'), 220, [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [900000, 600000, 1500000], lookAt: [60000, 0, 0], lens: 400 },
  object('case', 'BOX', [800000, 600000, 20000], null, [60000, 0, -120000]),
  object('shaft1', 'GROUP', [], null, [-120000, 0, 0]), object('gear1', 'GEAR', [24, 10000, 40000], 'shaft1', [0, 0, 0]),
  object('shaft2', 'GROUP', [], null, [240000, 0, 0]), object('gear2', 'GEAR', [48, 10000, 40000], 'shaft2', [0, 0, 0]),
  object('mark', 'BOX', [30000, 30000, 20000], 'gear2', [150000, 0, 40000]),
  spin('gear1', 20000), spin('gear2', -10000),
  { tick: 0, op: 'ADD', id: 'say', kind: 'reflowText', geom: [2, 0, 'Schematic: 24 and 48 teeth, so the large gear turns half as fast, the other way.'] },
  move('shaft1', [-260000, 0, 220000]), move('shaft2', [380000, 0, 220000]), move('case', [60000, 0, -340000]),
  { tick: 110, op: 'SET_TEXT', id: 'say', text: 'Exploded view: gears and back plate pulled apart. Bearings and the full housing are not modelled.' },
]);

let valve;
try { valve = JSON.parse(readFileSync('local/human-ops/human-valve-baked.json', 'utf8')); } catch { valve = null; }

const requests = [
  ['pythagoras', 'Pythagorean theorem with animated geometric proof', '2d', pythagoras],
  ['gearbox', 'Rotating and exploded-view gearbox', '3d', gearbox],
  ['valve', 'Full-body human operating a mechanical valve', 'auto', valve],
];
const dir = mkdtempSync(join(tmpdir(), 'vession-ad16-'));
const service = new IntelService(dir);
const post = async (path, body) => {
  const reply = await service.handleRequest('POST', path, new URLSearchParams(), body, { 'x-dev-actor': 'demo:owner' });
  if (reply.status !== 200) throw new Error(`${path}: ${reply.status} ${reply.body.error}`);
  return reply.body;
};
mkdirSync('local/lessons', { recursive: true });
let failed = 0;
for (const [name, request, mode, reply] of requests) {
  if (!reply) { console.log(`${name}: NOT RUN (local/human-ops is missing)`); failed++; continue; }
  const built = await post('/generate', { text: request, mode });
  const ask = (response) => post('/generate/import', { text: request, mode, promptSha256: built.promptSha256, response, mock: true });
  const denied = await ask(JSON.stringify({ ...reply, note: 'https://example.invalid/x.js' }));
  const checked = await ask(JSON.stringify(reply));
  if (!checked.ok || denied.ok) failed++;
  else writeFileSync(`local/lessons/${checked.source.metadata.lessonId}.json`, JSON.stringify(checked.source, null, 2));
  console.log(`${name} [MOCK]: profile ${built.profile}; grounded records ${built.included.length}; invalid reply ${denied.ok ? 'ACCEPTED' : 'rejected'}; valid reply ${checked.ok ? `compiled ${checked.canonicalBytes} B [${checked.capabilities.join(', ') || 'core'}]` : `REJECTED ${checked.diagnostics.join(' | ')}`}; pair ${checked.correctionPair}`);
}
rmSync(dir, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
