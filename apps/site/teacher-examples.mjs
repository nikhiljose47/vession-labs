// One compact example envelope per Teacher format, shown to the AI in the generated prompt (only the selected one) and used as engineering fixtures.
// Pure functions. They are written with the same helpers a reply would need, laid out inside the real teaching canvas of the request, and are
// compiled before being relied on (see the proof script). An example is engineering evidence, not proof that an AI follows it well.
// Source ticks only show ordering: Vession replaces them with reading-aware timing.

const L = Math.round;
const INK = '#17283B', NAVY = '#114C80', BLUE = '#175B9C', GREEN = '#176447', RED = '#A62C32';

function kit(c, portrait) {
  const fx = (f) => L(c.x + f * c.w), fy = (f) => L(c.y + f * c.h);
  const eq = portrait ? 48 : 52, lab = portrait ? 32 : 30;
  const T = (id, x, y, text, size = eq, color = NAVY, anchor = 0) => ({ op: 'ADD', id, kind: 'diagramText', layer: 20, geom: [L(x), L(y), text, anchor], style: { color, fontSize: [1, size], extended: { fontWeight: 700 } } });
  const circle = (id, x, y, r, fill = null, color = BLUE, width = 4) => ({ op: 'ADD', id, kind: 'circle', layer: 5, geom: [L(x), L(y), L(r)], style: { fill, color, width } });
  const ellipse = (id, x, y, rx, ry, fill = null, color = BLUE, width = 3) => ({ op: 'ADD', id, kind: 'ellipse', layer: 5, geom: [L(x), L(y), L(rx), L(ry)], style: { fill, color, width } });
  const rect = (id, x, y, w, h, fill = null, color = BLUE, width = 3, r = 6) => ({ op: 'ADD', id, kind: 'rect', layer: 5, geom: [L(x), L(y), L(w), L(h), r], style: { fill, color, width } });
  const line = (id, x1, y1, x2, y2, color = INK, width = 4) => ({ op: 'ADD', id, kind: 'line', layer: 6, geom: [L(x1), L(y1), L(x2), L(y2)], style: { color, width } });
  const arrow = (id, x1, y1, x2, y2, color = BLUE, width = 5) => ({ op: 'ADD', id, kind: 'arrow', layer: 6, geom: [L(x1), L(y1), L(x2), L(y2), 16], style: { color, width } });
  // pieces laid out left to right and centred in the canvas; each piece is its own object so it can be marked alone
  const row = (key, y, pieces, color = NAVY, size = eq, gap = 22) => {
    const widths = pieces.map((p) => Math.ceil(String(p).length * size * 0.6)), total = widths.reduce((a, b) => a + b, 0) + gap * (pieces.length - 1);
    let x = c.x + (c.w - total) / 2; return pieces.map((p, i) => { const e = T(`${key}-${i}`, x, y, p, size, color); x += widths[i] + gap; return e; });
  };
  return { fx, fy, T, circle, ellipse, rect, line, arrow, row, eq, lab };
}

/** Build the envelope. Each beat: { id, mode, cue?, pose, events: [ADD/other events with optional `t` offset], reading?, context?, focus? }. */
function envelope({ requestId, view, meta, scenes, questions = [], simulations = [] }) {
  const narration = [], teaching = [];
  const out = scenes.map((s) => {
    const events = [], beats = []; let cues = 0;
    s.beats.forEach((b, i) => {
      const from = i * 100, to = from + 100, evs = (b.events ?? []).map(({ t = 0, ...e }) => ({ tick: from + t, ...e }));
      events.push(...evs);
      let cueIndex = null;
      if (b.mode === 'coach') { cueIndex = cues++; narration.push({ id: `${s.id}-n${cueIndex + 1}`, scene: s.id, startTick: from, durationTicks: 60, text: b.cue, audio: null, offsetTicks: 0 }); }
      beats.push({ id: b.id, fromTick: from, toTick: to, mode: b.mode, cueIndex, newIds: evs.filter((e) => e.op === 'ADD').map((e) => e.id), readingIds: b.reading ?? [], contextIds: b.context ?? [], focusIds: b.focus ?? [], pose: b.pose ?? 'explaining' });
    });
    teaching.push({ sceneIndex: teaching.length, beats });
    return { id: s.id, title: s.title, durationTicks: s.beats.length * 100, view, events };
  });
  return { coachContractVersion: 2, requestId,
    lesson: { schemaVersion: 1, metadata: { lessonId: meta.id, revision: 1, title: meta.title, locale: 'en-IN', classLevel: meta.classLevel ?? 8, subject: meta.subject, chapter: meta.chapter, division: '', objectives: [meta.objective], sourceRefs: ['Vession Teacher example'], layout: 0 },
      main: out.map((s) => s.id), scenes: out, narration, ...(questions.length ? { questions } : {}), ...(simulations.length ? { simulations } : {}) },
    teaching };
}

/** A hands-on step: the video waits until the learner has acted on the object, or skips. */
const act = (o) => ({ op: 'INTERACT', interaction: 1, mode: 1, target: null, flags: 1, snap: 0, bounds: [], ...o });
const when = (on, ...beats) => (on ? beats : []);

/** A spring drawn as one path: the same points at any length, so MORPH can stretch it. */
const coil = (x, y, length, half) => [[0, L(x), L(y)], ...Array.from({ length: 13 }, (_, i) => [1, L(x + (i === 0 || i === 12 ? 0 : i % 2 ? half : -half)), L(y + (length * (i + 1)) / 14)]), [1, L(x), L(y + length)]];

const practiceR = (k) => L(Math.min(k.fx(1) - k.fx(0), k.fy(1) - k.fy(0)) * 0.28);

const BUILDERS = {
  // Quick Experiment. Spring of stiffness 20 N/m: 1 N stretches it 1/20 = 0.05 m = 5 cm and 2 N stretches it 10 cm. Drawn to one scale (natural length 15 cm).
  experiment: (k, c, portrait) => {
    const cm = (c.h * 0.6) / 25, x = k.fx(portrait ? 0.24 : 0.26), top = k.fy(0.06), rest = 15 * cm, half = L(c.w * 0.035), bw = L(c.w * 0.13), bh = L(c.h * 0.12), tx = k.fx(portrait ? 0.46 : 0.5), sz = portrait ? 34 : 36;
    const spring = (id) => ({ op: 'ADD', id, kind: 'path', layer: 6, geom: [coil(x, top, rest, half)], style: { fill: null, color: BLUE, width: 5 } }), stretch = (id, by) => ({ op: 'MORPH', id, geom: [coil(x, top, rest + by * cm, half)], duration: 20, easing: 3 });
    const support = (id) => k.line(id, x - c.w * 0.12, top, x + c.w * 0.12, top, INK, 10), mark = (id) => k.line(id, x + c.w * 0.09, top + rest, x + c.w * 0.17, top + rest, INK, 3);
    const weight = (id, y = top + rest) => k.rect(id, x - bw / 2, y, bw, bh, NAVY, INK, 3), drop = (id, by) => ({ op: 'ANIMATE', id, property: 1, to: [0, L(by * cm)], duration: 20, easing: 3 });
    const label = (id, y, text, color = NAVY) => k.T(id, tx, y, text, sz, color);
    return { meta: { id: 'example-spring-experiment', title: 'Does double the weight double the stretch?', subject: 'Physics', chapter: 'Forces', classLevel: 9, objective: 'See that the stretch of a spring is proportional to the force' },
      scenes: [{ id: 'ask', title: 'A spring and a question', beats: [
        { id: 'question', mode: 'coach', pose: 'questioning', cue: 'A weight stretches a spring. If the weight is doubled, is the stretch doubled too? By the end you will be able to answer and say why.', events: [support('a-top'), spring('a-spring')] },
        { id: 'parts', mode: 'board', pose: 'pointing', focus: ['a-spring'], reading: ['a-t0', 'a-t1', 'a-t2'], events: [mark('a-mark'), label('a-t0', k.fy(0.2), 'fixed support'), label('a-t1', k.fy(0.36), 'spring: 20 N/m'), label('a-t2', k.fy(0.52), 'mark: 0 cm stretch')] },
        { id: 'predict', mode: 'coach', pose: 'thinking', cue: 'Make your prediction before we try it. We will hang one newton and then two newtons on this same spring.', context: ['a-t1'], events: [] },
      ] }, { id: 'do', title: 'One newton, then two', beats: [
        { id: 'ready', mode: 'coach', cue: 'You have a prediction, so now we test it. First hang the one newton weight and watch how far its top moves below the mark.', events: [support('b-top'), spring('b-spring'), mark('b-mark'), weight('b-w')] },
        { id: 'first', mode: 'observe', pose: 'pointing', focus: ['b-w'], events: [stretch('b-spring', 5), drop('b-w', 5)] },
        { id: 'read1', mode: 'board', reading: ['b-r1'], events: [label('b-r1', k.fy(0.3), '1 N → 5 cm')] },
        { id: 'change', mode: 'coach', cue: 'Now add a second weight of one newton, which makes two newtons. The spring and the mark stay the same, so only the weight has changed.', context: ['b-r1'], events: [weight('b-w2', top + rest + 5 * cm + bh)] },
        { id: 'second', mode: 'observe', pose: 'pointing', focus: ['b-w'], events: [stretch('b-spring', 10), drop('b-w', 10), drop('b-w2', 5)] },
        { id: 'read2', mode: 'board', reading: ['b-r2', 'b-note'], context: ['b-r1'], events: [label('b-r2', k.fy(0.46), '2 N → 10 cm', GREEN), label('b-note', k.fy(0.62), '(calculated)', INK)] },
        { id: 'seen', mode: 'coach', pose: 'thinking', cue: 'The stretch went from five to ten centimetres, so it doubled. We have seen it happen, but not yet why.', context: ['b-r1', 'b-r2', 'b-note'], events: [] },
      ] }, { id: 'why', title: 'Why the stretch doubled', beats: [
        { id: 'law', mode: 'board', reading: ['c-l0', 'c-l1'], events: [k.T('c-l0', k.fx(0.06), k.fy(0.18), 'stretch = force ÷ stiffness', sz), k.T('c-l1', k.fx(0.06), k.fy(0.34), 'stiffness = 20 N/m', sz)] },
        { id: 'reason', mode: 'coach', cue: 'The stretch depends on the force and the stiffness. The spring is the same, so its stiffness is the same, and only the force changes the stretch.', context: ['c-l0', 'c-l1'], events: [] },
        { id: 'numbers', mode: 'board', reading: ['c-n1', 'c-n2'], context: ['c-l0', 'c-l1'], events: [k.T('c-n1', k.fx(0.06), k.fy(0.54), '1 ÷ 20 = 0.05 m = 5 cm', sz), k.T('c-n2', k.fx(0.06), k.fy(0.7), '2 ÷ 20 = 0.10 m = 10 cm', sz, GREEN)] },
        { id: 'answer', mode: 'coach', pose: 'celebrating', cue: 'So yes: double the weight gives double the stretch. This is true only while the spring can still return to its first length.', context: ['c-l0', 'c-l1', 'c-n1', 'c-n2'], events: [] },
      ] }] };
  },
  concept: (k, c, portrait, interactive) => {
    const cx = k.fx(0.5), cy = k.fy(0.5), R = L(Math.min(c.w, c.h) * 0.3), pt = (a) => [cx + R * Math.cos((a * Math.PI) / 180), cy + R * Math.sin((a * Math.PI) / 180)];
    const [ax, ay] = pt(215), [bx, by] = pt(325);
    return { meta: { id: 'example-radius-chord', title: 'Radius and chord', subject: 'Mathematics', chapter: 'Circles', objective: 'Tell a radius from a chord' },
      scenes: [{ id: 'circle', title: 'Radius and chord', beats: [
        { id: 'circle', mode: 'coach', cue: 'A circle is the set of all points at the same distance from one fixed point, called the centre.', events: [k.circle('circ', cx, cy, R), k.circle('ctr', cx, cy, 7, BLUE, BLUE, 1)] },
        { id: 'radius', mode: 'observe', pose: 'pointing', focus: ['rad'], events: [k.line('rad', cx, cy, cx + R, cy, BLUE, 6)] },
        { id: 'radius-name', mode: 'board', reading: ['rad-t'], events: [k.T('rad-t', cx + R / 2, cy - 14, 'radius', k.lab + 6, BLUE, 1)] },
        { id: 'chord', mode: 'coach', cue: 'A chord joins two points on the circle. It does not have to pass through the centre.', events: [k.line('chord', ax, ay, bx, by, RED, 6)] },
        { id: 'chord-name', mode: 'board', pose: 'pointing', reading: ['chord-t'], focus: ['chord'], events: [k.T('chord-t', cx, ay - 16, 'chord', k.lab + 6, RED, 1)] },
        ...when(interactive, { id: 'try', mode: 'observe', pose: 'questioning', events: [act({ mode: 5, object: 'chord', target: 'circ', snap: 8, prompt: 'Drag the red chord up or down. Where is it longest?', success: 'Yes. It is longest when it passes through the centre.', retry: 'Not yet. Move it closer to the centre and watch its length.' })] }),
        { id: 'longest', mode: 'observe', pose: 'pointing', events: [{ op: 'MORPH', id: 'chord', geom: [cx - R, cy, cx + R, cy], duration: 25, easing: 3 }] },
        { id: 'recap', mode: 'coach', pose: 'celebrating', cue: 'So a radius starts at the centre, while a chord joins two points on the circle. The longest chord passes through the centre.', events: [] },
      ] }] };
  },
  problem: (k, c, portrait, interactive) => { const u = L(c.w * 0.07), x0 = L(c.x + (c.w - 11 * u) / 2), by = k.fy(0.1), bh = L(c.h * 0.08), names = ['b-x1', 'b-x2', 'b-3'], name = (id, x, t) => k.T(id, x, by - 12, t, k.lab, INK, 1); return { meta: { id: 'example-solve-2x-3', title: 'Solve 2x + 3 = 11', subject: 'Mathematics', chapter: 'Linear equations', objective: 'Solve a one-variable linear equation step by step' },
    scenes: [{ id: 'solve', title: 'Solve 2x + 3 = 11', beats: [
      { id: 'goal', mode: 'coach', cue: 'We want x on its own, so we undo each operation in reverse order. The bar is eleven units long: two equal parts of x, and three more.', events: [k.rect('p-x1', x0, by, 4 * u, bh, '#EAF3FB'), k.rect('p-x2', x0 + 4 * u, by, 4 * u, bh, '#EAF3FB'), k.rect('p-3', x0 + 8 * u, by, 3 * u, bh, '#F6DADB', RED)] },
      { id: 'eq1', mode: 'board', reading: ['eq1-0', 'eq1-1', 'eq1-2', ...names], events: [name('b-x1', x0 + 2 * u, 'x'), name('b-x2', x0 + 6 * u, 'x'), name('b-3', x0 + 9.5 * u, '3'), ...k.row('eq1', k.fy(0.34), ['2x', '+ 3', '= 11'])] },
      ...when(interactive, { id: 'try', mode: 'observe', pose: 'questioning', context: ['eq1-0', 'eq1-1', 'eq1-2', ...names], events: [act({ object: 'p-3', prompt: 'Tap the marked part to take away 3. What is left?', success: 'Yes. Taking away 3 leaves the two equal parts of x.', retry: 'Look for the part that is not an x.' })] }),
      { id: 'sub', mode: 'coach', pose: 'pointing', cue: 'Subtract 3 from both sides, so the equation stays balanced. Watch the bar: the part of three goes, and eight is left.', context: ['eq1-0', 'eq1-1', 'eq1-2', ...names], focus: ['eq1-1'], events: [] },
      { id: 'take', mode: 'observe', context: ['b-x1', 'b-x2', 'eq1-0', 'eq1-1', 'eq1-2'], events: [{ op: 'ANIMATE', id: 'p-3', property: 1, to: [0, L(c.h * 0.1)], duration: 15, easing: 3 }, { op: 'ANIMATE', id: 'p-3', property: 4, to: 0, duration: 20, easing: 1 }] },
      { id: 'eq2', mode: 'board', reading: ['eq2-0', 'eq2-1'], context: ['b-x1', 'b-x2'], events: k.row('eq2', k.fy(0.5), ['2x', '= 8']) },
      { id: 'div', mode: 'coach', pose: 'thinking', cue: 'Now divide both sides by 2 to get x alone.', context: ['eq2-0', 'eq2-1', 'b-x1', 'b-x2'], events: [] },
      { id: 'eq3', mode: 'board', reading: ['eq3-0', 'eq3-1'], events: k.row('eq3', k.fy(0.66), ['x', '= 4'], GREEN) },
      { id: 'check', mode: 'board', pose: 'celebrating', reading: ['chk-0', 'chk-1', 'chk-2', 'chk-3', 'chk-4', 'chk-5'], context: ['eq3-0', 'eq3-1'], events: k.row('chk', k.fy(0.86), ['Check:', '2 × 4', '+ 3', '= 8', '+ 3', '= 11'], GREEN, k.eq - 12, 14) },
    ] }] }; },
  demonstration: (k, c, portrait, interactive) => {
    // The knob runs along a track from 2 V to 12 V; the bar is the current, I = V / 2.
    const tx = k.fx(0.14), tw = 10 * L(c.w * 0.05), per = tw / 10, bar = L((c.w * 0.7) / 12), M = (v) => [0, L(v * 1000)], V = [1, 0], live = (id, y, v, d, pre, post) => ({ op: 'ADD', id, kind: 'numericLabel', layer: 20, geom: [tx, L(y), v * 1000, d, pre, post], style: { color: NAVY, fontSize: [1, k.lab + 4] } });
    const x1 = k.fx(0.14), x2 = k.fx(0.86), ty = k.fy(0.12), by = k.fy(0.5), mx = (x1 + x2) / 2, ry = k.fy(0.62), sz = portrait ? 34 : 36, rows = (key, ts) => ts.map((t, i) => k.T(`${key}-${i}`, k.fx(0.08), ry + 40 + i * 52, t, sz, i === 2 ? GREEN : NAVY));
    return { simulations: interactive ? [{ id: 'ohm-live', templateId: 5, description: 'Current for a chosen voltage at 2 ohms', variables: [[0, 'Voltage (V)', 2000, 12000, 1000, 6000]], bindings: [['knob', 1, [2, M(tx), [4, M(per), [3, V, M(2)]]]], ['i-bar', 8, [4, M(bar), V]], ['v-live', 13, V], ['i-live', 13, [5, V, M(2)]]] }] : [],
      meta: { id: 'example-ohms-law', title: 'Ohm’s law', subject: 'Physics', chapter: 'Electricity', classLevel: 10, objective: 'See that current is proportional to voltage at fixed resistance' },
      scenes: [{ id: 'ohm', title: 'Ohm’s law', beats: [
        { id: 'intro', mode: 'coach', cue: 'Ohm’s law links voltage, current and resistance in a simple circuit. Let us build one.', events: [] },
        { id: 'circuit', mode: 'observe', pose: 'pointing', focus: ['res'], events: [k.line('w-tl', x1, ty, mx - 60, ty), k.line('w-tr', mx + 60, ty, x2, ty), k.line('w-r', x2, ty, x2, by), k.line('w-b', x1, by, x2, by), k.line('w-lt', x1, ty, x1, (ty + by) / 2 - 36), k.line('w-lb', x1, (ty + by) / 2 + 36, x1, by),
          k.rect('bat', x1 - 22, (ty + by) / 2 - 36, 44, 72, '#DDF7E7', GREEN), k.rect('res', mx - 60, ty - 20, 120, 40, '#EAF3FB', BLUE)] },
        { id: 'law', mode: 'board', reading: ['law-0', 'law-1', 'law-2', 'law-3', 'law-4'], events: k.row('law', k.fy(0.7), ['V', '=', 'I', '×', 'R'], NAVY, k.eq + 4) },
        { id: 'case1', mode: 'board', pose: 'pointing', focus: ['c1-2'], reading: ['c1-0', 'c1-1', 'c1-2'], events: rows('c1', ['V = 6 V', 'R = 2 Ω', 'I = 6 ÷ 2 = 3 A']) },
        { id: 'double', mode: 'coach', pose: 'thinking', cue: 'Now double the voltage and keep the resistance the same.', events: [] },
        { id: 'case2', mode: 'board', focus: ['c2-2'], reading: ['c2-0', 'c2-1', 'c2-2'], events: rows('c2', ['V = 12 V', 'R = 2 Ω', 'I = 12 ÷ 2 = 6 A']) },
        ...when(interactive, { id: 'try', mode: 'observe', pose: 'questioning', context: ['v-live', 'i-live'], events: [live('v-live', ry + 34, 6, 0, 'V = ', ' V'), k.line('track', tx, ry + 74, tx + tw, ry + 74, INK, 6), { ...k.circle('knob', tx + 4 * per, ry + 74, 20, BLUE, NAVY), layer: 8 }, live('i-live', ry + 134, 3, 1, 'I = ', ' A'), k.rect('i-bar', tx, ry + 152, 6 * bar, 28, GREEN, GREEN, 1, 0),
          { op: 'SIM_START', sim: 'ohm-live', policy: 2 }, act({ mode: 8, object: 'knob', target: 'ohm-live', flags: 3, bounds: [tx, ry + 34, tx + tw, ry + 114], prompt: 'Drag the knob to change the voltage. What happens to the current?', success: 'The current follows the voltage: it is always half of it here.', retry: 'Drag the round knob left or right.' })] }),
        { id: 'conclude', mode: 'coach', pose: 'celebrating', cue: 'The current doubled from 3 amperes to 6 amperes. So with a fixed resistance, the current is proportional to the voltage.', events: interactive ? [{ op: 'SIM_END', sim: 'ohm-live', reset: false }] : [] },
      ] }] };
  },
  story: (k) => {
    const sx = k.fx(0.14), sy = k.fy(0.16), px = k.fx(0.3), py = k.fy(0.86), cxx = k.fx(0.72), cyy = k.fy(0.18);
    return { meta: { id: 'example-water-cycle-story', title: 'Asha and the puddle', subject: 'Science', chapter: 'Water cycle', objective: 'Describe evaporation, condensation and precipitation' },
      scenes: [{ id: 'story', title: 'Asha and the puddle', beats: [
        { id: 'puddle', mode: 'coach', cue: 'Meet Asha. After the rain, a puddle sits in the sunshine near her school.', events: [k.circle('sun', sx, sy, 46, '#F5C65A', '#D9A33D'), k.ellipse('pud', px, py, 110, 20, '#BFE3F8', BLUE)] },
        { id: 'vapour', mode: 'coach', pose: 'pointing', cue: 'Hours later the puddle is smaller. The Sun’s heat turned some water into invisible vapour that rose into the air.', focus: ['vap'], events: [{ op: 'MORPH', id: 'pud', geom: [px, py, 60, 12], duration: 25, easing: 3 }, k.arrow('vap', px, py - 30, px, k.fy(0.42))] },
        { id: 'evap', mode: 'board', pose: 'pointing', reading: ['evap-t'], focus: ['vap'], events: [k.T('evap-t', px + 20, k.fy(0.6), 'Evaporation', k.lab + 6, BLUE)] },
        { id: 'cloud', mode: 'coach', cue: 'High in the cold air the vapour cooled and gathered into a cloud.', events: [k.ellipse('cl1', cxx, cyy, 90, 38, '#EEF4FA', BLUE), k.ellipse('cl2', cxx + 70, cyy + 12, 66, 30, '#EEF4FA', BLUE)] },
        { id: 'cond', mode: 'board', reading: ['cond-t'], focus: ['cl1'], events: [k.T('cond-t', cxx, cyy + 78, 'Condensation', k.lab + 6, BLUE, 1)] },
        { id: 'rain', mode: 'coach', cue: 'When the cloud became heavy, the water fell as rain and filled the puddle again.', events: [{ op: 'MORPH', id: 'pud', geom: [px, py, 110, 20], duration: 25, easing: 3 }, k.arrow('rn1', cxx - 30, cyy + 50, cxx - 30, k.fy(0.78), BLUE, 4), k.arrow('rn2', cxx + 40, cyy + 50, cxx + 40, k.fy(0.78), BLUE, 4)] },
        { id: 'prec', mode: 'board', reading: ['prec-t'], events: [k.T('prec-t', cxx, k.fy(0.62), 'Precipitation', k.lab + 6, BLUE, 1)] },
        { id: 'cycle', mode: 'coach', pose: 'celebrating', cue: 'The same water moves in a cycle: evaporation, condensation and precipitation. That is the water cycle.', events: [] },
      ] }] };
  },
  practice: (k, c, portrait, interactive) => ({ meta: { id: 'example-diameter-practice', title: 'Practice: diameter', subject: 'Mathematics', chapter: 'Circles', objective: 'Find the diameter from the radius' },
    questions: [{ id: 'q-diameter', kind: 1, prompt: 'A circle has radius 5 cm. What is its diameter?', options: ['5 cm', '10 cm', '15 cm'], correct: 1, explanation: 'The diameter passes through the centre, so it is two radii long: 2 × 5 cm = 10 cm.', concept: 'diameter' }],
    scenes: [{ id: 'practice', title: 'Practice: diameter', beats: [
      { id: 'intro', mode: 'coach', pose: 'questioning', cue: 'Let us practise. Look at the circle, think about it, and then choose your answer.', events: [k.circle('circ', k.fx(0.5), k.fy(0.45), L(Math.min(k.fx(1) - k.fx(0), k.fy(1) - k.fy(0)) * 0.28)), k.line('rad', k.fx(0.5), k.fy(0.45), k.fx(0.5) + L(Math.min(k.fx(1) - k.fx(0), k.fy(1) - k.fy(0)) * 0.28), k.fy(0.45), BLUE, 6)] },
      { id: 'given', mode: 'board', reading: ['r-t'], events: [k.T('r-t', k.fx(0.5), k.fy(0.95), 'radius = 5 cm', k.lab + 8, BLUE, 1)] },
      ...when(interactive, { id: 'draw', mode: 'observe', pose: 'pointing', context: ['r-t'], events: [k.line('chord', k.fx(0.5) - practiceR(k) * 0.8, k.fy(0.45) - practiceR(k) * 0.6, k.fx(0.5) + practiceR(k) * 0.8, k.fy(0.45) - practiceR(k) * 0.6, RED, 6)] },
        { id: 'try', mode: 'observe', pose: 'questioning', context: ['r-t'], events: [act({ mode: 5, object: 'chord', target: 'circ', snap: 8, prompt: 'Drag the red line until it is as long as it can be.', success: 'Yes. The longest line across the circle passes through the centre.', retry: 'Not yet. Move it closer to the centre.' })] }),
      { id: 'ask', mode: 'answer', pose: 'questioning', events: [{ op: 'QUESTION_SHOW', question: 'q-diameter', policy: 1 }] },
      { id: 'explain', mode: 'coach', pose: 'celebrating', cue: 'The diameter passes through the centre, so it is two radii long: ten centimetres. Well done for thinking it through.', events: [] },
    ] }] }),
  revision: (k, c, portrait, interactive) => { const tx = k.fx(0.12), per = L(c.w * 0.15), ry = k.fy(0.42), M = (v) => [0, L(v * 1000)], V = [1, 0], along = [2, M(tx), [4, M(per), [3, V, M(1)]]], live = (id, y, v, pre, post) => ({ op: 'ADD', id, kind: 'numericLabel', layer: 20, geom: [tx, L(y), v * 1000, 0, pre, post], style: { color: NAVY, fontSize: [1, k.lab + 4] } });
    // The knob is the time, 1 h to 6 h; the car is above it, and the distance is 50 km/h times the time.
    return { simulations: interactive ? [{ id: 'car', templateId: 5, description: 'Distance for a chosen time at 50 km/h', variables: [[0, 'Time (h)', 1000, 6000, 1000, 3000]], bindings: [['knob', 1, along], ['car-dot', 1, along], ['t-live', 13, V], ['d-live', 13, [4, M(50), V]]] }] : [], meta: { id: 'example-speed-revision', title: 'Revision: speed', subject: 'Science', chapter: 'Motion', classLevel: 9, objective: 'Recall speed = distance ÷ time and use it' },
    scenes: [{ id: 'speed', title: 'Revision: speed', beats: [
      { id: 'recall', mode: 'coach', cue: 'Recall: speed tells us how far something travels in one unit of time.', events: [] },
      { id: 'formula', mode: 'board', reading: ['f-0', 'f-1', 'f-2'], events: k.row('f', k.fy(0.15), ['speed', '= distance', '÷ time']) },
      { id: 'question', mode: 'coach', pose: 'questioning', cue: 'Worked question: a car travels 150 kilometres in 3 hours. Find its speed.', events: [] },
      { id: 'given', mode: 'board', reading: ['g-0', 'g-1', 'g-2'], events: [k.T('g-0', k.fx(0.1), k.fy(0.4), 'distance = 150 km', k.lab + 8), k.T('g-1', k.fx(0.1), k.fy(0.52), 'time = 3 h', k.lab + 8), k.T('g-2', k.fx(0.1), k.fy(0.64), 'speed = 150 ÷ 3 = 50 km/h', k.lab + 8, GREEN)] },
      { id: 'check', mode: 'board', pose: 'celebrating', reading: ['ck-0'], context: ['g-2'], events: [k.T('ck-0', k.fx(0.1), k.fy(0.84), 'Check: 50 × 3 = 150 km', k.lab + 8, GREEN)] },
      ...when(interactive, { id: 'try', mode: 'observe', pose: 'questioning', context: ['t-live', 'd-live'], events: [k.line('road', tx, ry, tx + 5 * per, ry, INK, 6), k.circle('car-dot', tx + 2 * per, ry - 22, 18, RED, RED), live('t-live', ry + 70, 3, 'time = ', ' h'), k.line('track', tx, ry + 112, tx + 5 * per, ry + 112, INK, 6), { ...k.circle('knob', tx + 2 * per, ry + 112, 20, BLUE, NAVY), layer: 8 }, live('d-live', ry + 186, 150, 'distance = ', ' km'),
        { op: 'SIM_START', sim: 'car', policy: 2 }, act({ mode: 8, object: 'knob', target: 'car', flags: 3, bounds: [tx, ry + 72, tx + 5 * per, ry + 152], prompt: 'Drag the knob to change the time. How far does the car go?', success: 'Each hour adds 50 kilometres, because the speed is 50 km/h.', retry: 'Drag the round knob left or right.' })] }),
      { id: 'sum', mode: 'coach', cue: 'To find speed, divide the distance by the time. To check it, multiply the speed by the time.', events: interactive ? [{ op: 'SIM_END', sim: 'car', reset: false }] : [] },
    ] }] }; },
  chapter: (k, c, portrait, interactive) => { const nx = (v) => L(c.x + c.w * (0.1 + 0.08 * v)), ny = k.fy(0.86), end = (id, v) => k.T(id, nx(v), ny + 48, String(v), k.lab, INK, 1); return { meta: { id: 'example-linear-section', title: 'Linear equations: one section', subject: 'Mathematics', chapter: 'Linear equations', objective: 'Solve x + 5 = 9 by doing the same to both sides' },
    scenes: [{ id: 'section', title: 'Solving x + 5 = 9', beats: [
      { id: 'goal', mode: 'coach', cue: 'Which number plus 5 makes 9? By the end you will be able to find it and prove that it is right.', events: [] },
      { id: 'goal-t', mode: 'board', reading: ['gl-0', 'gl-1', 'n-0', 'n-9'], events: [k.line('axis', nx(0), ny, nx(10), ny), ...[3, 4, 5].map((v) => ({ ...k.circle(`at-${v}`, nx(v), ny, 13, '#FFFFFF'), layer: 7 })), { ...k.circle('dot', nx(9), ny, 13, RED, RED), layer: 8 }, ...k.row('gl', k.fy(0.15), ['Goal:', 'find x']), end('n-0', 0), end('n-9', 9)] },
      ...when(interactive, { id: 'try', mode: 'observe', pose: 'questioning', context: ['n-0', 'n-9'], events: [act({ mode: 3, object: 'dot', target: 'at-4', snap: 30, prompt: 'The red dot is at 9. Drag it 5 steps back.', success: 'Yes. Five steps back from 9 is 4.', retry: 'Not there. Count five steps to the left of 9.' })] }),
      { id: 'rule', mode: 'coach', cue: 'Whatever we do to one side of an equation, we must do to the other side. Taking away 5 moves the dot five steps back.', context: ['n-0', 'n-9'], events: [] },
      { id: 'back', mode: 'observe', context: ['n-0', 'n-9'], events: [{ op: 'ANIMATE', id: 'dot', property: 1, to: [nx(4) - nx(9), 0], duration: 25, easing: 3 }] },
      { id: 'step', mode: 'board', reading: ['s-0', 's-1', 's-2'], events: k.row('s', k.fy(0.36), ['x', '+ 5', '= 9']) },
      { id: 'result', mode: 'board', pose: 'pointing', reading: ['r-0', 'r-1', 'r-2'], focus: ['r-0'], events: k.row('r', k.fy(0.58), ['x', '= 9 − 5', '= 4'], GREEN) },
      { id: 'recap', mode: 'coach', pose: 'thinking', cue: 'So subtracting 5 from both sides gives x equals 4. We have a value, but we have not yet shown that it is right.', context: ['r-0', 'r-1', 'r-2'], events: [] },
    ] }, { id: 'check', title: 'Checking x = 4', beats: [
      { id: 'carried', mode: 'board', reading: ['c-0', 'c-1'], events: k.row('c', k.fy(0.2), ['x', '= 4'], GREEN) },
      { id: 'why', mode: 'coach', pose: 'pointing', cue: 'We found x equals 4 by moving numbers. To be sure, put 4 back into the equation we started with.', context: ['c-0', 'c-1'], focus: ['c-1'], events: [] },
      { id: 'test', mode: 'board', reading: ['t-0', 't-1', 't-2'], context: ['c-0', 'c-1'], events: k.row('t', k.fy(0.5), ['4', '+ 5', '= 9'], GREEN) },
      { id: 'answer', mode: 'coach', pose: 'celebrating', cue: 'Four plus five is nine, so the equation is true. You can now solve an equation like this one and prove your answer.', context: ['c-0', 'c-1', 't-0', 't-1', 't-2'], events: [] },
    ] }] }; },
};

/**
 * One compact scenario reply for the second prompt, laid out in the real canvas: the "two notebooks and a pen" idea behind Solve 2x + 3 = 11 (all
 * numbers checked: 11 - 3 = 8 and 8 / 2 = 4). It is an engineering fixture and an example of the shape, not an assistant's reply.
 */
export function scenarioExample({ content, view, portrait, requestId = 'rq-scenario-example', baseRequestId = 'rq-main-example', baseDigest = 'md-example' }) {
  const k = kit(content, portrait), nbX = [0.1, 0.3], w = L(content.w * 0.16), top = k.fy(0.12), nh = L(content.h * 0.3), amber = '#FDF1CC';
  const books = nbX.flatMap((f, i) => [k.rect(`nb${i + 1}`, k.fx(f), top, w, nh, '#EAF3FB', BLUE, 3, 8), k.line(`sp${i + 1}`, k.fx(f) + L(w * 0.18), top + 6, k.fx(f) + L(w * 0.18), top + nh - 6, NAVY, 3)]);
  const groups = nbX.map((f, i) => k.rect(`gr${i + 1}`, k.fx(f), top + nh + 14, w, L(content.h * 0.06), amber, '#D9A33D', 2, 4));
  const e = envelope({ requestId, view, meta: { id: 'example-notebooks-scenario', title: 'Notebooks and a pen', subject: 'Mathematics', chapter: 'Linear equations', objective: 'See why subtracting 3 and then dividing by 2 solves 2x + 3 = 11' },
    scenes: [{ id: 'notebooks', title: 'Notebooks and a pen', beats: [
      { id: 'objects', mode: 'observe', pose: 'pointing', focus: ['nb1'], events: [...books, k.line('pen', k.fx(0.8), top, k.fx(0.8), top + L(nh * 0.9), RED, 8)] },
      { id: 'total', mode: 'board', reading: ['tot'], events: [k.T('tot', k.fx(0.5), k.fy(0.78), 'Total: Rs 11', k.eq, NAVY, 1)] },
      { id: 'remove', mode: 'coach', pose: 'thinking', cue: 'The pen costs three rupees. Take that known price away from the total to find what the two notebooks cost together.', events: [] },
      { id: 'minus', mode: 'board', reading: ['mn'], events: [k.T('mn', k.fx(0.5), k.fy(0.78), 'Rs 11 − Rs 3 = Rs 8', k.eq, NAVY, 1)] },
      { id: 'groups', mode: 'observe', focus: ['gr1'], events: groups },
      { id: 'each', mode: 'board', pose: 'celebrating', reading: ['ea'], events: [k.T('ea', k.fx(0.5), k.fy(0.92), 'Rs 8 ÷ 2 = Rs 4 each', k.eq, GREEN, 1)] },
      { id: 'recap', mode: 'coach', cue: 'Subtract the known amount, then share the rest equally. That is exactly what the algebra does to find x.', events: [] },
    ] }] });
  return { coachScenarioVersion: 1, requestId, baseRequestId, baseDigest,
    scenarios: [{ id: 'notebooks', anchor: { sceneIndex: 0, beatId: 'sub' }, kind: 'real-world', reason: 'Shows why subtracting 3 and then dividing by 2 isolates x.', lesson: e.lesson, teaching: e.teaching }], unavailable: [] };
}

/** The compact example envelope for one format, laid out in `content` (the real teaching canvas of the request). */
export function buildExample(format, { content, view, portrait, requestId = 'rq-example', interactive = false }) {
  const k = kit(content, portrait), make = BUILDERS[format] ?? BUILDERS.concept, spec = make(k, content, portrait, interactive);
  return envelope({ requestId, view, meta: spec.meta, scenes: spec.scenes, questions: spec.questions, simulations: spec.simulations });
}
