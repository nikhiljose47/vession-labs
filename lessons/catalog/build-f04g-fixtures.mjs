// F04G proof productions as clearly labelled FIXTURES (no external AI ran; meta.fixture = true and brief.fixture names this
// script). Each is a normal Create project built from the reviewed A Special Delivery scenes, so it goes through the same
// lowering, typed edits and CF04 job as any project.  Usage: node lessons/catalog/build-f04g-fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { root } from './cf03-film.mjs';

const base = JSON.parse(readFileSync(root('local/cf035/project/a-special-delivery.json'), 'utf8'));
const S = Object.fromEntries(base.present.scenes.map((s) => [s.id, s]));
/** A scene from a reviewed one: new id, purpose and shots ([action, seconds] in order); camera rows are reused cyclically. */
function scene(from, id, purpose, shots, over = {}) {
  const t = structuredClone(S[from]); let at = 0;
  const cams = t.shots.map((h) => h.camera);
  t.id = id; t.purpose = purpose;
  t.shots = shots.map(([action, sec], i) => { const h = { ...structuredClone(t.shots[i % t.shots.length]), id: `sh-${id.slice(3)}-${i + 1}`, action, camera: cams[i % cams.length], start: +at.toFixed(2), end: +(at + sec).toFixed(2) }; at += sec; return h; });
  t.seconds = +at.toFixed(2); t.actionList = [...new Set(shots.map(([a]) => a))];
  return Object.assign(t, over);
}
function project(name, title, brief, scenes, extra = {}) {
  const p = structuredClone(base);
  const seconds = scenes.reduce((a, s) => a + s.seconds, 0);
  p.name = name; p.past = []; p.future = []; p.log = [{ at: new Date().toISOString(), kind: 'fixture', note: 'created by build-f04g-fixtures.mjs; no external AI' }];
  p.meta = { ...(p.meta ?? {}), fixture: true };
  Object.assign(p.present, { productionId: name, revision: 1, title, brief: { ...p.present.brief, ...brief, seconds: seconds || brief.seconds, fixture: 'build-f04g-fixtures.mjs' }, scenes, synopsis: brief.topic }, extra);
  writeFileSync(root(`local/cf035/project/${name}.json`), JSON.stringify(p, null, 1));
  console.log(name, seconds || brief.seconds, 's');
}

// 1. News: a fictional incident, reconstructed from supported actions and labelled on screen as a fictional reconstruction.
project('news-garden-lane', 'Reconstruction: fallen branch on Garden Lane', { topic: 'Fictional news reconstruction: a courier meets a fallen branch across Garden Lane, steps over it safely and completes the delivery at the street door.', genre: 'news', ending: 'The parcel is delivered', fictional: true }, [
  scene('sc-garden-walk', 'sc-approach', 'The courier walks the lane with the parcel', [['carry-parcel', 7], ['carry-parcel', 7]]),
  scene('sc-obstacle', 'sc-hazard', 'A fallen branch lies across the lane; the courier stops, looks and steps over it', [['step-over', 8], ['step-over', 8]]),
  scene('sc-street', 'sc-arrive', 'The courier reaches the street door', [['arrive', 6], ['arrive', 6]]),
  scene('sc-door', 'sc-knock', 'The courier knocks', [['knock', 4], ['knock', 4]], { actionList: ['knock'] }),
  scene('sc-handover', 'sc-handover', 'The parcel is handed over', [['hand-over', 5], ['hand-over', 5]]),
]);

// 2. Cartoon: A Special Delivery (180 s, unchanged) extended with a resolution: Priya opens the gift, Maya walks home and rests.
const ext = base.present.scenes.map((s) => structuredClone(s));
ext.push(
  scene('sc-joy', 'sc-unwrap', 'Priya opens the parcel and finds the notebook Maya made', [['joy-reaction', 6], ['look-around', 5], ['joy-reaction', 5]], { parcelOpens: 'yes' }),
  scene('sc-garden-walk', 'sc-walk-home', 'Maya walks home through the garden, empty-handed and happy', [['walk-with-notebook', 8], ['walk-with-notebook', 8]], { holds: {}, props: [] }),
  scene('sc-gift-idea', 'sc-rest', 'Back at her desk, Maya looks around and smiles with relief', [['look-around', 8], ['relief', 8]], { holds: {}, props: [] }),
);
project('special-delivery-extended', 'A Special Delivery (extended)', { topic: 'Maya makes and delivers a surprise gift to Priya; Priya opens it, and Maya walks home content.', genre: 'drama', ending: 'Maya rests at home, happy' }, ext);

// 3. Technical documentary: reuses the existing B02 compressor lesson through capability routing (no rebuild).
project('compressor-documentary', 'How a crank-driven compressor works', { topic: 'A technical documentary about a crank-driven air compressor: motor, gear reduction, crank-slider stroke and airflow.', genre: 'technical-documentary', ending: 'Summary of the energy path', seconds: 58 }, [], { reuse: { mechanism: 'compressor' } });
