// Teacher formats and the Visual Coach: the shared prompt builder and the authoring-time injection. Fixtures only; no AI, no network, no browser.
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { ASPECTS, TEACHER_FORMATS, applyVisualCoach, boundsOf, coachLayout, findFormat, readReplyObject, teacherBrief, teacherExample, textWidth, wrapLines } from '../teacher.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';

const text = (id, x, y, t, size = 40) => ({ tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 20, geom: [x, y, t, 0], style: { color: '#111111', fontSize: [1, size] } });
const reply = (view = [1280, 720]) => ({
  schemaVersion: 1,
  metadata: { lessonId: 'vc-test', revision: 1, title: 'Solve', locale: 'en-IN', classLevel: 8, subject: 'Mathematics', chapter: 'Equations', division: '', objectives: ['x'], sourceRefs: ['fixture'], layout: 0 },
  main: ['a'],
  scenes: [{ id: 'a', title: 'Solve the equation', durationTicks: 200, view, events: [
    text('t1', 500, 300, '3x'), text('t2', 600, 300, '+ 5'),
    { tick: 40, op: 'HIGHLIGHT', id: 't2', color: '#FFCB70', width: 3, duration: 30 },
    { tick: 72, op: 'HIGHLIGHT', id: 't1', color: '#FFCB70', width: 3, duration: 30 },
  ] }],
  narration: [
    { id: 'n1', scene: 'a', startTick: 5, durationTicks: 30, text: 'Subtract 5 from both sides.', audio: null, offsetTicks: 0 },
    { id: 'n2', scene: 'a', startTick: 80, durationTicks: 30, text: 'Then divide by 3.', audio: null, offsetTicks: 0 },
  ],
});

describe('Teacher formats', () => {
  it('are the seven agreed cards with unique ids, guidance and at most three capability bullets', () => {
    expect(TEACHER_FORMATS.map((f) => f.id)).toEqual(['concept', 'problem', 'demonstration', 'story', 'practice', 'revision', 'chapter']);
    for (const f of TEACHER_FORMATS) { expect(f.steps.length).toBeGreaterThan(20); expect(f.capabilities.length).toBeLessThanOrEqual(3); }
    expect(findFormat('nope')).toBeNull();
    expect(TEACHER_FORMATS.find((f) => f.id === 'practice').interactive).toBe(true); // only Interactive practice defaults to interactive
    expect(TEACHER_FORMATS.filter((f) => f.interactive)).toHaveLength(1);
  });
});

describe('teacherBrief', () => {
  it('carries the chosen format, the original idea and the exact view; another format changes the guidance', () => {
    const a = teacherBrief({ format: 'problem', idea: 'Solve 3x + 5 = 20', aspect: 'portrait' });
    expect(a.plan).toContain('Problem solving');
    expect(a.plan).toContain('"view": [720, 1280]');
    expect(a.objectives).toBe('Solve 3x + 5 = 20');
    expect(a.plan).toContain('INTERACTIVITY: off');
    const b = teacherBrief({ format: 'practice', idea: 'x', interactive: true });
    expect(b.plan).toContain('Interactive practice');
    expect(b.plan).toContain('INTERACTIVITY: on');
    expect(b.plan).not.toBe(a.plan);
  });
  it('tells the AI not to draw the teacher and to leave NARRATE to Vession', () => {
    const p = teacherBrief({ format: 'concept', idea: 'x' }).plan;
    expect(p).toMatch(/DO NOT draw a teacher/);
    expect(p).toMatch(/every NARRATE event/);
  });
});

describe('applyVisualCoach', () => {
  it('adds the teacher, a title banner, a bubble for the first cue, SET_TEXT for later cues and one NARRATE per cue, in tick order', () => {
    const { lesson } = applyVisualCoach(reply());
    const ev = lesson.scenes[0].events;
    expect(ev.filter((e) => e.op === 'ADD' && e.id.startsWith('vc-t-')).length).toBeGreaterThan(12);
    expect(ev.some((e) => e.id === 'vc-banner')).toBe(true);
    expect(ev.find((e) => e.id === 'vc-banner-text').geom[2]).toBe('Solve the equation');
    expect(ev.find((e) => e.id === 'vc-bubble').tick).toBe(0); // the bubble is there from the first frame
    const said = ev.filter((e) => e.op === 'ADD' && /^vc-say-/.test(e.id)).map((e) => e.geom[2]).filter(Boolean).join(' '); // the cue wraps over several lines
    expect(said).toBe('Subtract 5 from both sides.');
    expect(ev.filter((e) => e.op === 'SET_TEXT' && e.tick === 80).length).toBe(coachLayout(1280, 720).bubble.lines);
    expect(ev.filter((e) => e.op === 'NARRATE').map((e) => e.cue)).toEqual(['n1', 'n2']);
    for (let i = 1; i < ev.length; i++) expect(ev[i].tick).toBeGreaterThanOrEqual(ev[i - 1].tick);
  });
  it('replaces consecutive HIGHLIGHTs with one amber marker that moves, placed on a lower layer than its target', () => {
    const { lesson } = applyVisualCoach(reply());
    const ev = lesson.scenes[0].events;
    expect(ev.some((e) => e.op === 'HIGHLIGHT')).toBe(false);
    const marks = ev.filter((e) => e.op === 'ADD' && e.id.startsWith('vc-mark-'));
    expect(marks).toHaveLength(1);
    expect(marks[0].layer).toBe(19);
    expect(marks[0].style.fill).toBe('#FFCB70');
    expect(ev.filter((e) => e.op === 'MORPH' && e.id === marks[0].id)).toHaveLength(1);
    expect(ev.at(-1).op === 'ANIMATE' || ev.some((e) => e.op === 'ANIMATE' && e.to === 0)).toBe(true); // it fades out again
  });
  it('keeps the outline HIGHLIGHT, and says so, when a target cannot be measured', () => {
    const r = reply(); r.scenes[0].events.push({ tick: 120, op: 'ADD', id: 'f', kind: 'formula', layer: 20, geom: [2, 0, 'x'], style: {} }, { tick: 130, op: 'HIGHLIGHT', id: 'f', color: '#FFCB70', width: 3, duration: 20 });
    const { lesson, notes } = applyVisualCoach(r);
    expect(lesson.scenes[0].events.some((e) => e.op === 'HIGHLIGHT' && e.id === 'f')).toBe(true);
    expect(notes.join(' ')).toMatch(/could not be measured/);
  });
  it('does not mutate its input, leaves a scene that already uses vc- ids alone, and tolerates junk', () => {
    const r = reply(), before = JSON.stringify(r);
    applyVisualCoach(r); expect(JSON.stringify(r)).toBe(before);
    const used = reply(); used.scenes[0].events.push(text('vc-mine', 1, 1, 'x'));
    expect(applyVisualCoach(used).notes.join(' ')).toMatch(/already uses ids starting with vc-/);
    expect(applyVisualCoach(null).notes.length).toBe(1);
    expect(applyVisualCoach({ scenes: 'no' }).lesson).toEqual({ scenes: 'no' });
  });
  it('uses the portrait layout when the scene view is portrait, with the teacher and bubble in the bottom band', () => {
    const { lesson } = applyVisualCoach(reply([720, 1280]), { aspect: 'portrait' });
    const bubble = lesson.scenes[0].events.find((e) => e.id === 'vc-bubble');
    const ys = bubble.geom[0].flatMap((c) => c.slice(1).filter((_, i) => i % 2 === 1));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0.7 * 1280 - 4);
    expect(Math.max(...ys)).toBeLessThanOrEqual(0.98 * 1280);
  });
  it('compiles with no diagnostics through the real compiler, wide and portrait', () => {
    for (const [view, aspect] of [[[1280, 720], 'wide'], [[720, 1280], 'portrait']]) {
      const { lesson } = applyVisualCoach(reply(view), { aspect });
      const out = compile(lesson);
      expect(out.diagnostics.filter((d) => d.severity === 'error'), JSON.stringify(out.diagnostics)).toEqual([]);
    }
  });
});

describe('regions and the Teacher prompt', () => {
  const rects = (l) => [l.title, l.bubble, l.content, { x: l.teacher.x, y: l.teacher.base - l.teacher.h, w: l.teacher.w, h: l.teacher.h }];
  const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  it('keeps title, bubble, content and teacher apart and inside the view, wide and portrait', () => {
    for (const [w, h] of [ASPECTS.wide, ASPECTS.portrait]) {
      const r = rects(coachLayout(w, h));
      r.forEach((a, i) => { expect(a.x).toBeGreaterThanOrEqual(0); expect(a.y).toBeGreaterThanOrEqual(0); expect(a.x + a.w).toBeLessThanOrEqual(w); expect(a.y + a.h).toBeLessThanOrEqual(h); r.slice(i + 1).forEach((b) => expect(hit(a, b)).toBe(false)); });
    }
  });
  it('the Teacher example compiles with no notes and stays inside the content region', () => {
    for (const aspect of ['wide', 'portrait']) {
      const ex = teacherExample(aspect), { lesson, notes } = applyVisualCoach(ex, { aspect });
      expect(notes).toEqual([]);
      expect(compile(lesson).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(ex.scenes[0].events.some((e) => e.op === 'NARRATE' || String(e.id).startsWith('vc-'))).toBe(false);
      expect(JSON.stringify(ex).length).toBeLessThan(6000);
    }
  });
  it('flags content drawn over the teacher or the title', () => {
    const r = reply(); r.scenes[0].events.push({ tick: 0, op: 'ADD', id: 'bad', kind: 'rect', layer: 5, geom: [40, 500, 120, 80, 4], style: {} });
    expect(applyVisualCoach(r).notes.join(' ')).toMatch(/bad overlaps the teacher area/);
  });
  it('Teacher mode swaps the generic example, white-board rule and NARRATE rule instead of adding to them', () => {
    const p = buildAuthoringPrompt('.', teacherBrief({ format: 'problem', idea: 'Solve 3x + 5 = 20' })).text;
    expect(p).toContain("Example native source (TEACHER");
    expect(p).not.toMatch(/Pure white board/);
    expect(p).not.toMatch(/needs a matching `NARRATE`/);
    expect(p).not.toMatch(/template-concept-demonstration/);
    expect(buildAuthoringPrompt('.', { chapter: 'x' }).text).toMatch(/Pure white board/); // other flows are unchanged
  });
});

describe('helpers', () => {
  it('estimates bounds for supported shapes only, and refuses a slanted line or a large path', () => {
    expect(boundsOf({ kind: 'rect', geom: [10, 20, 30, 40, 4] })).toEqual([10, 20, 30, 40]);
    expect(boundsOf({ kind: 'circle', geom: [100, 100, 20] })).toEqual([80, 80, 40, 40]);
    expect(boundsOf({ kind: 'line', geom: [0, 50, 200, 50] })).toEqual([0, 50, 200, 0]);
    expect(boundsOf({ kind: 'line', geom: [0, 0, 200, 150] })).toBeNull();
    expect(boundsOf({ kind: 'path', geom: [[[0, 0, 0], [1, 300, 300]]] })).toBeNull();
    expect(boundsOf({ kind: 'formula', geom: [2, 0, 'x'] })).toBeNull();
  });
  it('wraps to the width, clips with an ellipsis and reads the first JSON object of a reply', () => {
    expect(wrapLines('one two three four five six', 20, textWidth('one two', 20), 9).lines.length).toBeGreaterThan(2);
    const c = wrapLines('a b c d e f g h i j k l', 20, 40, 2); expect(c.clipped).toBe(true); expect(c.lines[1].endsWith('…')).toBe(true);
    expect(readReplyObject('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(readReplyObject('no json here')).toBeNull();
    expect(ASPECTS.portrait).toEqual([720, 1280]);
  });
});
