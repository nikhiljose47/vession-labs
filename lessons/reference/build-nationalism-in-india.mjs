// H-F lesson: "Nationalism in India" as an interactive map and timeline (about 12 minutes).
//   node lessons/reference/build-nationalism-in-india.mjs    (needs `npm run build` and local/maps/india-simplified.json)
// Plain schemaVersion 1. The outline comes from the Survey of India file simplified by india-map-prep.mjs;
// no boundary is drawn by hand or by a model. Every dated or descriptive statement below is one that was
// read in the CBSE 2026-27 syllabus text or in the chapter text on the SATHEE page; anything else is marked pending.
// UNREVIEWED: no subject expert has reviewed this lesson, and it was never watched on a device.
import { existsSync, readFileSync } from 'node:fs';
import { add_, text, caption, setCaption, reveal, lesson, write } from './lib.mjs';

const MAP_FILE = 'local/maps/india-simplified.json';
if (!existsSync(MAP_FILE)) throw new Error(`${MAP_FILE} is missing: run lessons/reference/india-map-prep.mjs first`);
const map = JSON.parse(readFileSync(MAP_FILE, 'utf8'));
const PL = map.places;
const VIEW = map.view;

/* ---- the event list. n is the badge number on the map and in the timeline ---- */
const EVENTS = [
  { n: 1, key: 'Champaran', label: 'Champaran', when: '1917', y: 70 },
  { n: 2, key: 'Kheda', label: 'Kheda', when: '1918', y: 104 },
  { n: 3, key: 'Ahmedabad', label: 'Ahmedabad', when: '1918', y: 148 },
  { n: 4, key: 'Amritsar', label: 'Jallianwala Bagh', when: '1919', y: 192 },
  { n: 5, key: 'Calcutta', label: 'Calcutta', when: 'Sep 1920', y: 236 },
  { n: 6, key: 'Nagpur', label: 'Nagpur', when: 'Dec 1920', y: 270 },
  { n: 7, key: 'Madras', label: 'Madras', when: '1927', y: 365 },
  { n: 8, key: 'Dandi', label: 'Dandi March', when: '1930', y: 440 },
];
const ev8 = (n) => EVENTS[n - 1];
const AX = 490; // timeline axis x
const BADGE = { fontSize: [1, 30] };
const SMALL = { fontSize: [1, 28] };

/* ---- drawing helpers ---- */
const mainland = () => {
  const cmds = [];
  for (const part of map.parts) {
    part.forEach(([x, y], i) => cmds.push([i === 0 ? 0 : 1, x, y]));
    cmds.push([4]);
  }
  return cmds;
};
const drawMap = (ev, t, mode = null) => {
  ev.push(add_(t, 'india', 'path', [mainland()], { color: 'black', width: 2, extended: { alt: 'Outline of India from the Survey of India outline file; official depiction, simplified for display' } }));
  if (mode !== null) ev.push(reveal(t, 'india', mode.duration, 0));
};
const marker = (ev, t, e, shown = true) => {
  const [x, y] = PL[e.key];
  ev.push(add_(t, `m${e.n}`, 'circle', [x, y, 17], { color: 'blue', fill: 'white', width: 3, extended: { alt: `${e.label}, event ${e.n}` } }));
  ev.push(text(t, `mt${e.n}`, x, y + 10, String(e.n), 1, BADGE));
  if (!shown) ev.push({ tick: t, op: 'SET_VISIBLE', id: `m${e.n}`, visible: false });
};
const timelineAxis = (ev, t) => {
  ev.push(add_(t, 'axis1', 'line', [AX, 50, AX, 300], { color: 'black', width: 3 }));
  ev.push(add_(t, 'axis2', 'line', [AX, 328, AX, 470], { color: 'black', width: 3 }));
  ev.push(text(t, 'brk', AX, 322, '~', 1, SMALL));
  ev.push(text(t, 'note', AX + 22, 520, 'Axis broken; not to scale.', 0, { fontSize: [1, 28] }));
};
const timelineRow = (ev, t, e) => {
  ev.push(add_(t, `d${e.n}`, 'circle', [AX, e.y - 9, 8], { color: 'black', fill: 'white', width: 3 }));
  ev.push(text(t, `r${e.n}`, AX + 22, e.y, `${e.n}  ${e.label}, ${e.when}`, 0, { fontSize: [1, 30] }));
};
const pulse = (ev, t, n) => { ev.push({ tick: t, op: 'HIGHLIGHT', id: `m${n}`, color: 'red', width: 6, duration: 40 }); ev.push({ tick: t, op: 'HIGHLIGHT', id: `d${n}`, color: 'red', width: 6, duration: 40 }); };
const steps = (ev, start, gap, texts) => texts.forEach((s, i) => ev.push(i === 0 ? caption(start, 'explain', s) : setCaption(start + i * gap, 'explain', s)));
const scene = (id, title, ticks, ev) => ({ id, title, durationTicks: ticks, view: VIEW, events: ev });
const heading = (ev, s) => ev.push(add_(0, 'heading', 'reflowText', [1, 0, s]));
const fullBoard = (ev, upTo) => { for (const e of EVENTS.slice(0, upTo)) { marker(ev, 0, e); timelineRow(ev, 0, e); } timelineAxis(ev, 0); };

/* ---- inset: the same outline at larger scale in a square window (no camera zoom, so nothing spills onto the text) ---- */
const IX = 472, IY = 60;
const insetBase = (ev, t, name) => {
  const ins = map.insets[name], [x0, y0, x1, y1] = ins.window;
  ev.push(add_(t, 'win', 'rect', [x0, y0, x1 - x0, y1 - y0, 0], { color: 'blue', width: 2, dash: [6, 4], extended: { alt: 'The window shown enlarged on the right' } }));
  ev.push(add_(t, 'frame', 'rect', [IX, IY, ins.size, ins.size, 0], { color: 'black', width: 2 }));
  ins.parts.forEach((part, i) => ev.push(add_(t, `ic${i}`, 'path', [part.map(([x, y], k) => [k === 0 ? 0 : 1, IX + x, IY + y])], { color: 'black', width: 2, extended: { alt: 'Enlarged outline from the Survey of India file' } })));
  ev.push(text(t, 'icap', IX, IY + ins.size + 34, 'Enlarged window', 0, { fontSize: [1, 28] }));
  return ins;
};
const insetPt = (ins, [mx, my]) => [IX + Math.round((mx - ins.window[0]) * ins.f), IY + Math.round((my - ins.window[1]) * ins.f)];
const insetMarker = (ev, t, ins, id, e, label, dy = 0) => {
  const [x, y] = insetPt(ins, PL[e.key]);
  ev.push(add_(t, `${id}`, 'circle', [x, y, 13], { color: 'blue', fill: 'white', width: 3, extended: { alt: `${e.label}, event ${e.n}` } }));
  ev.push(text(t, `${id}n`, x, y + 8, String(e.n), 1, { fontSize: [1, 26] }));
  ev.push(text(t, `${id}l`, x + 22, y + 9 + dy, label, 0, { fontSize: [1, 28] }));
  return [x, y];
};

const scenes = [];

/* 1. Outline and plan (600 ticks) */
{
  const ev = []; heading(ev, 'Nationalism in India: a map and a timeline');
  drawMap(ev, 0, { duration: 120 });
  ev.push(text(150, 'src', 20, 536, 'Survey of India outline, simplified. Not to scale.', 0, { fontSize: [1, 28] }));
  steps(ev, 0, 100, [
    'This is the outline of India. Watch it being drawn: the coast, the borders and the islands.',
    'In this chapter on nationalism, many important events happened in particular places. We will place eight of them on this map.',
    'Each event gets a number. We will find it on the map, find it on a timeline, and then compare events.',
    'Your syllabus map-work list names these places: three satyagrahas, Jallianwala Bagh, the Congress sessions of 1920 and 1927, and the Dandi March.',
    'We will go by year, from the earliest to the Dandi March in 1930. Events within the same year are not ordered by date. Then you will answer six questions.',
  ]);
  scenes.push(scene('s1', 'The outline of India', 600, ev));
}

/* 2. The timeline (900 ticks) */
{
  const ev = []; heading(ev, 'The events by year');
  drawMap(ev, 0); timelineAxis(ev, 0);
  ev.push(reveal(0, 'axis1', 40, 0));
  steps(ev, 0, 100, [
    'First the timeline. Time runs from the top to the bottom. The earliest event is at the top.',
    'Event 1 is Champaran, in Bihar, in 1917. The chapter text says Gandhi went there to inspire peasants to struggle against the oppressive plantation system.',
    'Events 2 and 3 are in Gujarat: Kheda and the cotton mill workers of Ahmedabad, both in 1918. These three are the satyagraha movements.',
    'Event 4 is Jallianwala Bagh in 1919, at Amritsar. It followed a hartal against the Rowlatt Act in April 1919.',
    'Events 5 and 6 are two Congress sessions in 1920: Calcutta in September and Nagpur in December.',
    'Events 7 and 8 come later. The Madras session of Congress in 1927, and the Dandi March in 1930.',
    'Kheda is dated 1918 here, following the Gandhi Heritage Portal chronology. Some textbook reproductions give 1917; check the edition used in your classroom.',
    'Look at the gap after 1920. Seven years pass before event 7, and the break in the axis shows it.',
  ]);
  EVENTS.forEach((e, i) => { const t = 120 + i * 95; timelineRow(ev, t, e); ev.push({ tick: t, op: 'HIGHLIGHT', id: `d${e.n}`, color: 'red', width: 6, duration: 30 }); });
  scenes.push(scene('s2', 'A timeline', 900, ev));
}

/* 3. Markers on the map, synchronised with the timeline (1100 ticks) */
{
  const ev = []; heading(ev, 'Each event has a place');
  drawMap(ev, 0); timelineAxis(ev, 0); EVENTS.forEach((e) => timelineRow(ev, 0, e));
  const merged = [2, 3];
  steps(ev, 0, 120, [
    'Now the same events on the map. Event 1: Champaran, in the north-east, in Bihar. Find the highlighted row and the numbered marker together.',
    'Events 2 and 3 are so close in Gujarat that the markers would overlap, so we draw them as a pair and zoom in later.',
    'Event 4, Jallianwala Bagh, is in Amritsar, in the far north-west.',
    'Events 5 and 6: Calcutta in the east, and Nagpur, near the centre of India.',
    'Event 7: Madras, on the south-eastern coast. Event 8: Dandi, on the coast of Gujarat, on the west.',
    'Marker positions come from latitude and longitude. A marker is a place, not an exact building.',
    'Notice how the events spread over the whole country. A movement that is national happens in many places.',
  ]);
  const at = { 1: 60, 2: 280, 4: 480, 5: 640, 6: 700, 7: 780, 8: 860 };
  for (const e of EVENTS) {
    if (merged.includes(e.n)) continue;
    marker(ev, at[e.n], e); ev.push(reveal(at[e.n], `m${e.n}`, 12, 2)); pulse(ev, at[e.n] + 20, e.n);
  }
  // Gujarat pair: one marker for events 2 and 3
  const [gx, gy] = PL.Ahmedabad;
  ev.push(add_(280, 'mG', 'circle', [gx, gy, 18], { color: 'blue', fill: 'white', width: 3, extended: { alt: 'Gujarat: Kheda (event 2) and Ahmedabad (event 3)' } }));
  ev.push(text(280, 'mGt', gx, gy + 9, '2·3', 1, { fontSize: [1, 26] }));
  ev.push({ tick: 300, op: 'HIGHLIGHT', id: 'mG', color: 'red', width: 6, duration: 40 }); ev.push({ tick: 300, op: 'HIGHLIGHT', id: 'd2', color: 'red', width: 6, duration: 40 }); ev.push({ tick: 340, op: 'HIGHLIGHT', id: 'd3', color: 'red', width: 6, duration: 40 });
  scenes.push(scene('s3', 'Markers on the map', 1100, ev));
}

/* 4. Gujarat inset and three satyagrahas compared (1100 ticks) */
{
  const ev = []; heading(ev, 'Three satyagrahas, compared');
  drawMap(ev, 0);
  marker(ev, 0, ev8(1));
  ev.push(add_(0, 'mG', 'circle', [PL.Ahmedabad[0], PL.Ahmedabad[1], 18], { color: 'blue', fill: 'white', width: 3 }));
  ev.push(text(0, 'mGt', PL.Ahmedabad[0], PL.Ahmedabad[1] + 9, '2·3', 1, { fontSize: [1, 26] }));
  steps(ev, 0, 150, [
    'Three satyagraha movements are on your list: Champaran, Kheda and Ahmedabad. First tap the Champaran marker. It is the one in Bihar.',
    'Champaran, Bihar: the chapter text says Gandhi went to inspire the peasants to struggle against the oppressive plantation system.',
    'Now look closer at Gujarat. Kheda and Ahmedabad are close together at this map scale, so an enlarged window opens on the right.',
    'Kheda district, Gujarat: peasants affected by crop failure and a plague epidemic could not pay the revenue. They demanded that revenue collection be relaxed.',
    'Ahmedabad: Gandhi went to organise a satyagraha among cotton mill workers, in 1918.',
    'Compare. Champaran and Kheda: peasants, and a burden on the land. Ahmedabad: workers in cotton mills, a town. Who took part differs, and so does the place.',
    'The same three movements, across two states, Bihar and Gujarat.',
  ]);
  ev.push(reveal(0, 'm1', 8, 2));
  ev.push({ tick: 40, op: 'INTERACT', interaction: 1, mode: 1, object: 'm1', target: null, prompt: 'Tap the marker for the satyagraha in Bihar.', flags: 0, snap: 0, bounds: [],
    success: 'Yes: event 1, Champaran, in Bihar.', retry: 'Look for the marker in the north-east of the map, in Bihar.' });
  const T = 330;
  const ins = insetBase(ev, T, 'gujarat');
  insetMarker(ev, T + 40, ins, 'zK', ev8(2), 'Kheda', 10);
  insetMarker(ev, T + 40, ins, 'zA', ev8(3), 'Ahmedabad', -14);
  for (const id of ['win', 'frame', 'icap', 'zK', 'zKn', 'zKl', 'zA', 'zAn', 'zAl']) ev.push(reveal(T + 40, id, 12, 2));
  ev.push({ tick: T + 140, op: 'HIGHLIGHT', id: 'zK', color: 'red', width: 5, duration: 60 });
  ev.push({ tick: T + 290, op: 'HIGHLIGHT', id: 'zA', color: 'red', width: 5, duration: 60 });
  scenes.push(scene('s4', 'Satyagrahas', 1100, ev));
}

/* 5. Jallianwala Bagh (800 ticks) */
{
  const ev = []; heading(ev, '1919: Jallianwala Bagh');
  drawMap(ev, 0); marker(ev, 0, ev8(4));
  steps(ev, 0, 130, [
    'Event 4. Jallianwala Bagh is in Amritsar, in the north-west, close to the border on this map.',
    'In April 1919 there was a Gandhian hartal against the Rowlatt Act. The Jallianwala Bagh massacre also took place in April 1919.',
    'An enlarged window opens on the right, so the place is easy to see.',
    'In time order it comes after the events of 1918, and in the same year as the Rowlatt hartal.',
    'Two pieces of information for this event: where (Amritsar, in the Punjab region) and when (April 1919).',
  ]);
  ev.push({ tick: 130, op: 'HIGHLIGHT', id: 'm4', color: 'red', width: 6, duration: 60 });
  const ins = insetBase(ev, 270, 'punjab');
  insetMarker(ev, 300, ins, 'zJ', ev8(4), 'Amritsar', 0);
  for (const id of ['win', 'frame', 'icap', 'zJ', 'zJn', 'zJl']) ev.push(reveal(300, id, 12, 2));
  ev.push({ tick: 380, op: 'HIGHLIGHT', id: 'zJ', color: 'red', width: 5, duration: 60 });
  scenes.push(scene('s5', 'Jallianwala Bagh', 800, ev));
}

/* 6. Congress sessions (900 ticks) */
{
  const ev = []; heading(ev, '1920 and 1927: Congress sessions');
  drawMap(ev, 0); timelineAxis(ev, 0);
  for (const n of [5, 6, 7]) { marker(ev, 0, ev8(n)); timelineRow(ev, 0, ev8(n)); }
  steps(ev, 0, 150, [
    'Events 5, 6 and 7 are Congress sessions: Calcutta and Nagpur in 1920, and Madras in 1927.',
    'At the Calcutta session in September 1920, the text says Gandhi convinced others of the need to start a non-cooperation movement, in support of Khilafat and for swaraj.',
    'The Nagpur session was held in December 1920, three months later. The chapter text we read does not describe it, so this lesson says only when and where.',
    'At Madras in December 1927, Congress adopted complete national independence as its goal. Jawaharlal Nehru moved the resolution.',
    'Now a quick check. Tap the marker for the session held in Calcutta.',
    'Order again: Calcutta, September 1920. Nagpur, December 1920. Madras, 1927. East, centre, south.',
  ]);
  ev.push({ tick: 700, op: 'INTERACT', interaction: 2, mode: 1, object: 'm5', target: null, prompt: 'Tap the marker for the Calcutta session.', flags: 0, snap: 0, bounds: [],
    success: 'Yes: event 5, Calcutta, in the east, September 1920.', retry: 'Calcutta is on the eastern side of the map. Look for the marker there.' });
  for (const n of [5, 6, 7]) { ev.push({ tick: 150 + (n - 5) * 150, op: 'HIGHLIGHT', id: `m${n}`, color: 'red', width: 6, duration: 50 }); ev.push({ tick: 150 + (n - 5) * 150, op: 'HIGHLIGHT', id: `d${n}`, color: 'red', width: 6, duration: 50 }); }
  scenes.push(scene('s6', 'Congress sessions', 900, ev));
}

/* 7. Dandi March (1000 ticks) */
{
  const ev = []; heading(ev, '1930: the Salt March to Dandi');
  drawMap(ev, 0); marker(ev, 0, ev8(8));
  steps(ev, 0, 140, [
    'Event 8: the Dandi March of 1930, also called the salt march.',
    'Gandhi started with 78 of his trusted volunteers. The march began at his ashram in Sabarmati, near Ahmedabad.',
    'It ended at Dandi, a coastal town in Gujarat. They walked for 24 days, about 10 miles a day: 24 times 10 is 240 miles.',
    'The chapter text says the march was over 240 miles. On the map, the straight line is only about 230 kilometres, or 145 miles, so the real route was longer than a straight line.',
    'Thousands came to hear Gandhi wherever he stopped. On 6 April he reached Dandi and ceremonially broke the salt law by making salt.',
    'This event is on the west coast, a long way from Amritsar, Calcutta and Madras. The movement spread far.',
  ]);
  const ins = insetBase(ev, 140, 'gujarat');
  const s = insetMarker(ev, 170, ins, 'zs', { key: 'Sabarmati', n: 'S', label: 'Sabarmati' }, 'Sabarmati', 0);
  const d = insetMarker(ev, 170, ins, 'zd', ev8(8), 'Dandi', 0);
  for (const id of ['win', 'frame', 'icap', 'zs', 'zsn', 'zsl', 'zd', 'zdn', 'zdl']) ev.push(reveal(170, id, 12, 2));
  ev.push(add_(420, 'route', 'line', [s[0], s[1] + 13, d[0], d[1] - 13], { color: 'blue', width: 3, dash: [8, 6], extended: { alt: 'Straight line from Sabarmati to Dandi, schematic, not the walked route' } }));
  ev.push(reveal(420, 'route', 160, 0));
  ev.push(text(600, 'rl', s[0] + 40, Math.round((s[1] + d[1]) / 2), 'straight line,', 0, { fontSize: [1, 28] }));
  ev.push(text(600, 'rl2', s[0] + 40, Math.round((s[1] + d[1]) / 2) + 28, 'not the route', 0, { fontSize: [1, 28] }));
  ev.push({ tick: 880, op: 'HIGHLIGHT', id: 'm8', color: 'red', width: 6, duration: 60 });
  scenes.push(scene('s7', 'Dandi March', 1000, ev));
}

/* 8. Revision questions (1100 ticks) */
const q = (id, kind, prompt, options, correct, explanation, concept) => ({ id, kind, prompt, options, correct, concept, explanation });
const questions = [
  q('q-first', 1, 'Which of these events came first?', ['Jallianwala Bagh', 'The Calcutta session', 'The Madras session', 'The Dandi March'], 0,
    'Jallianwala Bagh was in 1919. The Calcutta session was in September 1920, the Madras session in 1927 and the Dandi March in 1930.', 'chronology'),
  q('q-where', 1, 'In which city is Jallianwala Bagh?', ['Nagpur', 'Amritsar', 'Calcutta', 'Ahmedabad'], 1,
    'Jallianwala Bagh is in Amritsar, in the north-west. Nagpur and Calcutta were Congress sessions in 1920; Ahmedabad was the mill workers’ satyagraha.', 'place'),
  q('q-days', 3, 'The marchers walked 24 days at about 10 miles a day. About how many miles did they walk?', [], [240000, 15000],
    '24 days × 10 miles a day = 240 miles, which matches the chapter text: over 240 miles from Sabarmati to Dandi.', 'dandi'),
  q('q-mill', 1, 'Whom did Gandhi organise in the 1918 satyagraha at Ahmedabad?', ['Peasants of Champaran', 'Cotton mill workers', 'Volunteers on the salt march', 'Members of the Nagpur session'], 1,
    'In Ahmedabad Gandhi organised cotton mill workers. The peasants of Champaran and Kheda were different movements.', 'satyagraha'),
  q('q-1920', 1, 'Which Congress session of 1920 was held in September?', ['Nagpur', 'Madras', 'Calcutta', 'Lahore'], 2,
    'The Calcutta session was in September 1920. The Nagpur session followed in December 1920. Madras was in 1927.', 'chronology'),
  q('q-gujarat', 2, 'Which of these places are in Gujarat? Choose all that apply.', ['Kheda', 'Champaran', 'Dandi', 'Amritsar'], [0, 2],
    'Kheda district and the coastal town of Dandi are in Gujarat. Champaran is in Bihar and Amritsar is in the north-west.', 'place'),
];
{
  const ev = []; heading(ev, 'Revision: map and timeline');
  drawMap(ev, 0); fullBoard(ev, 0);
  for (const e of EVENTS) { if (e.n === 2 || e.n === 3) continue; marker(ev, 0, e); }
  ev.push(add_(0, 'mG', 'circle', [PL.Ahmedabad[0], PL.Ahmedabad[1], 18], { color: 'blue', fill: 'white', width: 3 }));
  ev.push(text(0, 'mGt', PL.Ahmedabad[0], PL.Ahmedabad[1] + 9, '2·3', 1, { fontSize: [1, 26] }));
  EVENTS.forEach((e) => timelineRow(ev, 0, e));
  steps(ev, 0, 150, [
    'Revision. The full map and timeline are on the board. Use them to answer.',
    'Six questions follow, one at a time. Read the explanation after each answer, even when you are right.',
    'Remember the numbered places: 1 Champaran, 2 Kheda, 3 Ahmedabad, 4 Jallianwala Bagh, 5 Calcutta, 6 Nagpur, 7 Madras, 8 Dandi. Within a year, the numbers do not imply date order.',
    'If a date in your textbook differs, check its edition and discuss the difference with your teacher.',
  ]);
  questions.forEach((x, i) => ev.push({ tick: 450 + i * 100, op: 'QUESTION_SHOW', question: x.id, policy: 0 }));
  scenes.push(scene('s8', 'Revision', 1100, ev));
}

const total = scenes.reduce((n, s) => n + s.durationTicks, 0);
if (total < 6000 || total > 9000) throw new Error(`lesson is ${total} ticks; expected 10 to 15 minutes (6000 to 9000)`);

const source = lesson({
  id: 'nationalism-in-india-map-timeline', title: 'Nationalism in India: a map and a timeline', subject: 'Social Science (History)', chapter: 'Nationalism in India', classLevel: 10,
  objectives: ['Place the chapter’s map-work events on an outline map of India', 'Put the events in order of time and say which came first', 'Compare the three satyagraha movements by place and by who took part', 'Describe the Dandi March: where, how far, how long and when it ended'],
  sourceRefs: [
    'CBSE Social Science (087) Class X syllabus 2026-27, History chapter 2 Nationalism in India and its map-work list (note: the map-work heading in that file reads 2025-26).',
    'Chapter text of India and the Contemporary World II, chapter 2, as reproduced on the SATHEE page; the printed NCERT edition was not reached, so edition and dates are unverified.',
    'Outline: Survey of India Outline_of_India shapefile, simplified; official depiction; licence not confirmed. Places projected from latitude and longitude.',
    'Kheda chronology, February to June 1918: https://dr.gandhiheritageportal.org/kheda-satyagraha',
    'Madras resolution, 27 December 1927: https://nehruarchive.in/documents/the-resolution-on-independence-27-december-1927-7y7pv',
    'UNREVIEWED: no subject expert has reviewed this lesson. The printed textbook edition remains unverified; the syllabus map-work heading reads 2025-26 in the file for 2026-27.'],
  scenes, questions,
});
console.log('wrote', write('local/lessons/nationalism-in-india.json', source));
console.log(`scenes ${scenes.length}, ticks ${total} (${(total / 600).toFixed(1)} min), questions ${questions.length}, events ${scenes.reduce((n, s) => n + s.events.length, 0)}`);
