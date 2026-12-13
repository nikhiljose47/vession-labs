// CF04 capability routing (F04G): Create decides, per production, which EXISTING Vession pipeline makes the film, instead of
// rebuilding it. Two routes are implemented:
//   character  - the CF03.5/CF04 baker (characters, environments, articulated props, recorded sound): cf04-lower.mjs
//   mechanism  - an existing Intermediate/Advanced mechanism lesson (B02 recipes: crank-slider, gears, belt, environments, lighting),
//                reused unchanged and only wrapped with the production's title label and recorded ambience
// A production chooses the mechanism route with `reuse: { mechanism: <id> }`; the id must be a row of MECHANISMS (no paths
// from lesson data). Anything else stays on the character route.
import { existsSync } from 'node:fs';
import { digest } from './cf04-lower.mjs';
import { root } from './cf03-film.mjs';

export const MECHANISMS = {
  compressor: { lesson: 'local/lessons/compressor-demo', builder: 'lessons/catalog/build-compressor-demo.mjs', origin: 'B02-EXTENDED crank-driven air compressor (crankSliderMachine, gear pair, coupledEmitters, workspace environment)', surfaces: 'local/cf02/flat', alt: 'a crank-driven air compressor in a workshop' },
  workstation: { lesson: 'local/lessons/workstation-demo', builder: 'lessons/catalog/build-workstation-demo.mjs', origin: 'B02-ADVANCED workstation (CRANK track, linkage3d, gear and belt drive, mechanism graph)', surfaces: 'local/cf02/flat', alt: 'a crank, gear and belt workstation' },
};
/** On-screen labels by genre. A news-style piece about a fictional event always carries this label in every scene. */
export const LABELS = { news: 'FICTIONAL RECONSTRUCTION - not a real event', 'technical-documentary': 'Technical documentary - ideal kinematics, illustrative airflow' };

export function routeOf(d) {
  const m = d?.reuse?.mechanism;
  if (m == null) return { route: 'character' };
  if (!Object.hasOwn(MECHANISMS, m)) return { route: 'invalid', reasons: [`reuse.mechanism "${String(m).slice(0, 40)}" is not one of: ${Object.keys(MECHANISMS).join(', ')}`] };
  return { route: 'mechanism', id: m };
}
export const labelFor = (d) => LABELS[d?.brief?.genre] ?? null;

/** Lower a mechanism production: the job reuses the existing lesson; the spec carries only fixed table values. */
export function lowerMechanism(d, id) {
  const M = MECHANISMS[id];
  if (!existsSync(root(`${M.lesson}.json`))) return { ok: false, reasons: [`the ${id} lesson has not been built here: run npm run build && node ${M.builder}`] };
  const ticks = JSON.parse(JSON.stringify(readLesson(M.lesson))).scenes.reduce((a, s) => a + s.durationTicks, 0);
  const seconds = ticks / 10;
  const spec = { id: d.productionId.slice(0, 30), title: String(d.title).slice(0, 80), route: 'mechanism', mechanism: id, seconds, label: labelFor(d), worlds: [{ key: 'mechanism', id: 'mechanism', t0: 0, t1: seconds, actors: [], surfaces: M.surfaces }], sound: { beds: [{ src: '761024', level: -27, start: 0, end: seconds, fadeIn: 1, fadeOut: 2 }], cues: [], pending: [{ kind: 'machine', need: 'recorded compressor/motor sound (CC0); none in the library, so the machine is silent under room tone' }] } };
  return { ok: true, spec, seconds, bakeKey: digest({ mechanism: id, lesson: digest(readLesson(M.lesson)) }), specKey: digest(spec), windows: [], roles: { route: 'mechanism', reused: M.origin } };
}
import { readFileSync } from 'node:fs';
const readLesson = (base) => JSON.parse(readFileSync(root(`${base}.json`), 'utf8'));

/** A label in the top-left corner of every scene (2D overlay events, as the B02 recipes draw captions). */
export function addLabel(lesson, text) {
  if (!text) return;
  for (const s of lesson.scenes) {
    const [w] = s.view ?? [1280, 720], k = w / 1280;
    s.events.unshift(
      { tick: 0, op: 'ADD', id: 'f04-label-card', kind: 'rect', geom: [Math.round(12 * k), Math.round(10 * k), Math.round(400 * k), Math.round(28 * k), 5], layer: 6, style: { fill: 'white', width: 1 } },
      { tick: 0, op: 'ADD', id: 'f04-label', kind: 'diagramText', layer: 7, geom: [Math.round(212 * k), Math.round(29 * k), text, 1], style: { fontSize: [1, Math.round(14 * k)] } },
    );
  }
}
