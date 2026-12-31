// The plain look (look/1) and the reply as one file.
import { describe, expect, it } from 'vitest';
import { FLOW_VERSION } from '../coach-flow.mjs';
import { ASPECTS, LOOK_VERSION, coachLayout, prepareCoachLesson, teacherExample } from '../teacher.mjs';
import { askForFile, deliverAsFile, replyFileName } from '../teacher-config.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';
import { resolve } from 'node:path';

const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
describe('the plain look', () => {
  it('keeps the teaching canvas and keeps every region apart and on the board', () => {
    for (const [w, h] of Object.values(ASPECTS)) for (const who of ['teacher', 'none']) {
      const old = coachLayout(w, h, who), l = coachLayout(w, h, who, LOOK_VERSION); expect(l.content).toEqual(old.content);
      const all = [l.title, l.content, l.bubble, ...(l.char ? [{ x: l.char.x, y: l.char.base - l.char.h, w: l.char.w, h: l.char.h }] : [])];
      all.forEach((a, i) => { expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h).toBe(true); all.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)); });
    }
    expect(coachLayout(1280, 720, 'teacher', LOOK_VERSION).char.h).toBeLessThan(coachLayout(1280, 720).char.h);
  });
  it('changes only what Vession adds: the drawing, the words and the timing are the same', () => {
    for (const format of ['problem', 'concept', 'chapter']) {
      const make = (look) => prepareCoachLesson(teacherExample(format, { requestId: 'rq-t' }), { requestId: 'rq-t', style: 'coloured', flow: FLOW_VERSION, look }), a = make(null), b = make(LOOK_VERSION); expect(b.errors).toEqual([]);
      const own = (r) => r.lesson.scenes.map((s) => [s.id, s.durationTicks, s.events.filter((e) => !String(e.id ?? '').startsWith('vc-'))]); expect(own(b)).toEqual(own(a)); expect(b.lesson.narration).toEqual(a.lesson.narration);
      const wide = (r) => r.lesson.scenes.flatMap((s) => s.events).filter((e) => e.id === 'vc-banner' && e.op === 'ADD' && e.geom[2] > 100).length; expect(wide(a)).toBeGreaterThan(0); expect(wide(b)).toBe(0);
    }
  });
});
describe('the reply as one file', () => {
  const root = resolve('.'), brief = { chapter: 'x', grade: 'y', objectives: 'z', coach: true, feedback: 'Reply in the chat as plain JSON text. Do NOT create a PDF, file, document, canvas, artifact or attachment. Reply with ONE complete JSON object only.' };
  it('asks for a download last, and no line still forbids a file', () => {
    const name = replyFileName('rq-1'), { text } = buildAuthoringPrompt(root, { ...brief, replyFile: name }); expect(name).toBe('vession-rq-1.json');
    expect(text).toContain('ONE downloadable file named "vession-rq-1.json"'); expect(text).not.toMatch(/Reply in the chat as plain JSON|never a PDF, file|Do NOT create a PDF, file/); expect(text.trimEnd().split('\n').at(-1)).toMatch(/one single/);
    expect(buildAuthoringPrompt(root, brief).text).toMatch(/Reply in the chat as plain JSON/); expect(buildAuthoringPrompt(root, { ...brief, replyFile: '../x.json' }).text).not.toMatch(/HOW TO HAND/);
    expect(deliverAsFile('a', name)).toMatch(/HOW TO HAND IT OVER/); expect(askForFile('send it as plain JSON text in the chat (one JSON object only). Keep', name)).toMatch(/file named "vession-rq-1.json".*Keep/);
  });
});
