// One reply with six scenes, one for each layout, as an AI would send it (ids, beats and narration; no tutor, title or timing).
// Checked by hand: every tank holds 40 L and is drawn to litres / 40; V = 20 + 5t gives 35 at t = 3; V = 20 - 5t gives 5 at t = 3 and 0 at t = 4.
import { sceneRegions } from '../teacher.mjs';

const INK = '#17283B', BLUE = '#175B9C', RED = '#A62C32', WATER = '#A9CBE8', DEEP = '#7FB0DA', PINK = '#EEC4C6', MUTE = '#4A5A6A', AMBER = '#F5C65A', GREEN = '#176447';
const L = Math.round;

/** Shapes are drawn in the box of the design picture and then fitted, by one factor, into the canvas the layout gives. */
function pen([x0, y0, x1, y1], c) {
  const k = Math.min(c.w / (x1 - x0), c.h / (y1 - y0)), ox = c.x + (c.w - k * (x1 - x0)) / 2, oy = c.y + (c.h - k * (y1 - y0)) / 2, X = (v) => L(ox + (v - x0) * k), Y = (v) => L(oy + (v - y0) * k), S = (v) => Math.max(1, L(v * k));
  const shapes = [], words = []; let n = 0;
  const put = (list, kind, layer, geom, style) => list.push({ op: 'ADD', id: `o${++n}`, kind, layer, geom, style });
  const rect = (x, y, w, h, fill, color = fill, width = 1, r = 0, layer = 3) => put(shapes, 'rect', layer, [X(x), Y(y), S(w), S(h), r], { fill, color, width });
  const line = (x1, y1, x2, y2, color = INK, width = 3, layer = 6, dash = null) => put(shapes, 'line', layer, [X(x1), Y(y1), X(x2), Y(y2)], { color, width, ...(dash ? { dash } : {}) });
  const arrow = (x1, y1, x2, y2, color = INK) => put(shapes, 'arrow', 6, [X(x1), Y(y1), X(x2), Y(y2), 14], { color, width: 4 });
  const ring = (x, y, r, fill, color, width, layer = 5) => put(shapes, 'circle', layer, [X(x), Y(y), S(r)], { fill, color, width });
  const text = (x, y, s, size, color = INK, bold = false, anchor = 0) => put(words, 'diagramText', 30, [X(x), Y(y), s, anchor], { color, fontSize: [1, S(size)], extended: { fontWeight: bold ? 700 : 400 } });
  const tank = (x, y, w, h, litres, fill) => { rect(x, y + h - (h * litres) / 40, w, (h * litres) / 40, fill); rect(x, y, w, h, null, INK, 4, 4, 8); };
  return { shapes, words, rect, line, arrow, ring, text, tank, level: (y, h, litres) => y + h - (h * litres) / 40 };
}

const SCENES = [
  ['big-picture', 'A tank that keeps filling', [380, 125, 1260, 675], 'Water runs into this tank at a steady rate. Watch where the water starts.', (p) => {
    p.tank(400, 210, 480, 460, 20, WATER); p.rect(560, 128, 200, 26, '#5B6B7B', INK, 3, 6, 9); p.rect(722, 150, 38, 34, '#5B6B7B', INK, 3, 4, 9); p.rect(733, 185, 16, 255, WATER, WATER, 1, 0, 2);
    p.arrow(980, 168, 776, 168, BLUE); p.line(380, 440, 982, 440, INK, 3, 9, [10, 7]); p.text(994, 178, '5 L every minute', 32, BLUE, true); p.text(994, 451, 'starts at 20 L', 32, INK, true);
  }],
  ['split-board', 'The picture and the rule', [285, 150, 1235, 665], 'The rule has two parts. One part is the water at the start, and the other is the water added.', (p) => {
    p.rect(290, p.level(170, 440, 35), 300, 165, WATER); p.rect(290, 390, 300, 220, DEEP); p.rect(290, 170, 300, 440, null, INK, 4, 4, 8); p.line(700, 150, 700, 660, '#C9D5E0', 3); p.rect(770, 312, 8, 62, DEEP); p.rect(770, 402, 8, 62, WATER);
    p.text(440, 512, '20 L at the start', 30, INK, true, 1); p.text(440, 319, '5 L × 3 minutes', 30, INK, true, 1); p.text(440, 656, 't = 3 minutes', 30, MUTE, false, 1);
    p.text(770, 250, 'V = 20 + 5t', 64, INK, true); p.text(798, 354, '20 is the water at the start', 30); p.text(798, 444, '5t is the water added', 30); p.text(770, 560, 'V = 20 + 5 × 3 = 35 L', 40, BLUE, true);
  }],
  ['step-ladder', 'When does it hold 35 litres?', [90, 150, 1110, 650], 'We know the volume and want the time. Undo each operation in turn.', (p) => {
    [['20 + 5t = 35', 'Put 35 in place of V'], ['5t = 15', 'Take 20 from both sides'], ['t = 3', 'Divide both sides by 5']].forEach(([m, why], i) => {
      const y = 215 + i * 125; p.ring(120, y - 16, 28, i === 2 ? BLUE : '#FFFFFF', BLUE, 4); if (i) p.line(120, y - 109, 120, y - 46, BLUE, 4, 4);
      p.text(120, y - 5, String(i + 1), 30, i === 2 ? '#FFFFFF' : BLUE, true, 1); p.text(190, y, m, 54, i === 2 ? BLUE : INK, true); p.text(700, y - 2, why, 32, MUTE);
    });
    p.rect(190, 560, 900, 88, '#DDF7E7', GREEN, 2, 12); p.text(220, 616, 'Check: 20 + 5 × 3 = 35. It holds 35 L after 3 minutes.', 32, GREEN, true);
  }],
  ['before-after', 'One fills, one empties', [120, 140, 1190, 645], 'Both tanks start with twenty litres. Compare them after three minutes.', (p) => {
    for (const [x, to, soft, strong, title] of [[150, 35, WATER, BLUE, 'Filling: V = 20 + 5t'], [690, 5, PINK, RED, 'Emptying: V = 20 − 5t']]) {
      p.tank(x, 210, 190, 340, 20, soft); p.tank(x + 280, 210, 190, 340, to, soft); p.arrow(x + 208, 460, x + 262, 460, strong); p.text(x + 235, 176, title, 36, strong, true, 1);
      p.text(x + 95, 594, '20 L', 34, INK, true, 1); p.text(x + 375, 594, `${to} L`, 34, strong, true, 1); p.text(x + 95, 634, 'start', 28, MUTE, false, 1); p.text(x + 375, 634, 'after 3 min', 28, MUTE, false, 1);
    }
    p.line(125, 380, 1185, 380, INK, 2, 12, [8, 8]);
  }],
  ['zoom-in', 'Look closely at one minute', [60, 120, 1165, 660], 'Take one minute of the graph and make it larger. The slope stays the same.', (p) => {
    const X = (t) => 110 + t * 88, Y = (v) => 600 - v * 10.5, P = (t, v) => [890 + (t - 1.5) * 264, 390 - (v - 27.5) * 31.5], a = P(1, 25), b = P(2, 30), c = P(0.75, 23.75), d = P(2.25, 31.25);
    p.arrow(110, 600, 520, 600); p.arrow(110, 600, 110, 150); p.line(X(0), Y(20), X(4), Y(40), BLUE, 6); p.ring(X(1.5), Y(27.5), 64, null, AMBER, 6, 12); p.ring(890, 390, 265, '#FFFFFF', AMBER, 8, 2);
    p.line(...c, ...d, BLUE, 8); p.line(...a, b[0], a[1], INK, 4, 6, [10, 7]); p.line(b[0], a[1], ...b, BLUE, 6);
    for (const t of [1, 2, 3]) p.text(X(t), 640, String(t), 26, INK, false, 1); for (const v of [20, 40]) p.text(94, Y(v) + 9, String(v), 26, INK, false, 2); p.text(512, 642, 't (min)', 26, MUTE, false, 1); p.text(126, 168, 'V (L)', 26, MUTE);
    p.text((a[0] + b[0]) / 2, a[1] + 42, '1 minute', 30, INK, true, 1); p.text(b[0] + 16, (a[1] + b[1]) / 2 + 10, '+5 L', 34, BLUE, true);
  }],
  ['discovery', 'When will the tank be empty?', [215, 165, 1235, 620], 'This tank loses five litres every minute. Before you look, decide when it will be empty.', (p) => {
    p.tank(300, 170, 230, 400, 20, PINK); for (const i of [0, 1, 2]) p.rect(700, 250 + i * 92, 440, 74, i === 1 ? '#DDF7E7' : '#FFFFFF', i === 1 ? GREEN : '#6B7F93', i === 1 ? 5 : 3, 14, 4);
    p.text(415, 612, '20 L, losing 5 L each minute', 30, INK, false, 1); p.text(700, 210, 'What do you think?', 38, INK, true); ['3 minutes', '4 minutes ✓', '5 minutes'].forEach((s, i) => p.text(730, 299 + i * 92, s, 34, i === 1 ? GREEN : INK, true)); p.text(700, 590, '20 − 5 × 4 = 0, so it is empty.', 34, GREEN, true);
  }],
];

export function sixLayouts({ requestId, character = 'teacher', subtitles = false, view = [1280, 720], layoutOf = (id) => id } = {}) {
  const narration = [], teaching = [];
  const scenes = SCENES.map(([layout, title, box, cue, draw], i) => {
    const p = pen(box, sceneRegions(view[0], view[1], character, layout, subtitles).content); draw(p);
    const id = `s${i + 1}`, ids = (list) => list.map((e) => e.id), beat = (bid, from, mode, more) => ({ id: bid, fromTick: from, toTick: from + 100, mode, cueIndex: null, newIds: [], readingIds: [], contextIds: [], focusIds: [], pose: 'explaining', ...more });
    narration.push({ id: `${id}-n1`, scene: id, startTick: 0, durationTicks: 60, text: cue, audio: null, offsetTicks: 0 });
    const named = layoutOf(layout);
    teaching.push({ sceneIndex: i, ...(named === undefined ? {} : { layout: named }), beats: [beat('say', 0, 'coach', { cueIndex: 0, newIds: ids(p.shapes) }), beat('read', 100, 'board', { newIds: ids(p.words), readingIds: ids(p.words), pose: 'pointing' })] });
    return { id, title, durationTicks: 200, view: [...view], events: [...p.shapes.map((e) => ({ tick: 0, ...e })), ...p.words.map((e) => ({ tick: 100, ...e }))] };
  });
  return { coachContractVersion: 2, requestId, teaching, lesson: { schemaVersion: 1,
    metadata: { lessonId: 'six-layouts', revision: 1, title: 'Linear growth and decay', locale: 'en-IN', classLevel: 9, subject: 'Mathematics', chapter: 'Linear polynomials', division: '', objectives: ['Read a linear rule as a start and a steady change'], sourceRefs: ['teacher-material'], layout: 0 },
    main: scenes.map((s) => s.id), scenes, narration } };
}
