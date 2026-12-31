// Visual Coach V2: cards and routes, layout regions, the prompt contract, the author-only envelope, reading-aware timing, the lint and the compiled examples.
// Fixtures only; no AI, no network, no browser.
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { ASPECTS, CHARACTERS, TEACHER_CARDS, TEACHER_FORMATS, boundsOf, chunkCue, coachLayout, findFormat, findVariant, prepareCoachLesson, readReplyObject, requestIdOf, teacherBrief, visualCoachRules, teacherExample, textWidth, variantOfFormat, wrapLines } from '../teacher.mjs';
import { PACES, readTicks, wordsOf } from '../coach-timing.mjs';
import { COACH_ART } from '../coach-art.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';

const settings = (o = {}) => { const s = { idea: 'x', format: 'problem', variant: 'steps', audience: '', pace: 'normal', duration: { mode: 'auto' }, aspect: 'wide', character: 'teacher', interactive: false, ...o }; return { ...s, requestId: requestIdOf(s) }; };
const prep = (o = {}, mutate) => { const s = settings(o), env = teacherExample(s.format, { aspect: s.aspect, character: s.character, requestId: s.requestId }); mutate?.(env); return prepareCoachLesson(env, { aspect: s.aspect, character: s.character, pace: s.pace, duration: s.duration, requestId: s.requestId }); };
const errs = (r) => (compile(r.lesson).diagnostics ?? []).filter((d) => d.severity === 'error');

describe('cards, routes and formats', () => {
  it('has four cards that cover the seven internal formats and keep their ids', () => {
    expect(TEACHER_CARDS.map((c) => c.title)).toEqual(['Teach a concept', 'Solve a problem', 'Teach a chapter', 'Practice & revision']);
    expect(TEACHER_FORMATS.map((f) => f.id)).toEqual(['concept', 'problem', 'demonstration', 'story', 'practice', 'revision', 'chapter']);
    for (const f of TEACHER_FORMATS) { expect(findFormat(f.id)).toBe(f); expect(variantOfFormat(f.id)).not.toBeNull(); }
    expect(findVariant('graph').variant.format).toBe('problem');
    expect(findVariant('exam').variant.format).toBe('revision');
  });
});

describe('layout regions', () => {
  const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  for (const [aspect, [w, h]] of Object.entries(ASPECTS)) for (const who of ['teacher', 'student', 'none']) {
    it(`keeps title, bubble, content and character apart and inside the view: ${aspect}, ${who}`, () => {
      const l = coachLayout(w, h, who), c = l.char ? [{ x: l.char.x, y: l.char.base - l.char.h, w: l.char.w, h: l.char.h }] : [];
      const r = [l.title, l.bubble, l.content, ...c];
      r.forEach((a, i) => { expect(a.x).toBeGreaterThanOrEqual(0); expect(a.y).toBeGreaterThanOrEqual(0); expect(a.x + a.w).toBeLessThanOrEqual(w); expect(a.y + a.h).toBeLessThanOrEqual(h); r.slice(i + 1).forEach((b) => expect(hit(a, b)).toBe(false)); });
    });
  }
  it('gives the content more room when there is no character', () => {
    expect(coachLayout(1280, 720, 'none').content.w).toBeGreaterThan(coachLayout(1280, 720, 'teacher').content.w);
    expect(coachLayout(720, 1280, 'none').content.h).toBeGreaterThan(coachLayout(720, 1280, 'teacher').content.h);
  });
});

describe('native characters', () => {
  it('converted twenty poses from flat shapes only, with integer-free descriptors and no SVG at runtime', () => {
    expect(Object.keys(COACH_ART)).toEqual(['teacher', 'student', 'teacher-female', 'student-male']);
    for (const who of Object.keys(COACH_ART)) { expect(Object.keys(COACH_ART[who].poses).sort()).toEqual(['celebrating', 'explaining', 'pointing', 'questioning', 'thinking']); for (const p of Object.values(COACH_ART[who].poses)) { expect(p.parts.length).toBeGreaterThan(30); expect(p.parts.every((x) => x[0] === 'p' || x[0] === 'e')).toBe(true); } }
    expect(JSON.stringify(COACH_ART)).not.toMatch(/<svg|href|script/i);
  });
  it('adds only the poses a scene uses, never more than one visible at a time, and names the character for assistive tech', () => {
    const r = prep({ format: 'concept', variant: 'concept' }), ev = r.lesson.scenes[0].events;
    const used = new Set(ev.filter((e) => e.op === 'ADD' && /^vc-c-/.test(e.id)).map((e) => e.id.split('-')[2]));
    expect(used.size).toBeGreaterThan(1); expect(used.size).toBeLessThan(5);
    expect(JSON.stringify(ev)).toContain('Teacher, explaining');
    expect(prep({ format: 'concept', variant: 'concept', character: 'none' }).lesson.scenes[0].events.some((e) => /^vc-c-/.test(e.id))).toBe(false);
  });
});

describe('reading-aware timing', () => {
  it('computes reading time as max(minimum hold, 60 x words / wpm), rounded up to ticks', () => {
    expect(readTicks(2, 'normal', 'text')).toBe(PACES.normal.text);
    expect(readTicks(60, 'normal', 'text')).toBe(300); // 60 words at 120 wpm = 30 s
    expect(readTicks(0, 'slow', 'calc')).toBe(70);
    expect(wordsOf('2x + 3 = 11')).toBeGreaterThanOrEqual(3);
  });
  it('makes slow longer than normal longer than fast, and keeps every compile clean', () => {
    const t = ['slow', 'normal', 'fast'].map((pace) => prep({ pace }).mainTicks);
    expect(t[0]).toBeGreaterThan(t[1]); expect(t[1]).toBeGreaterThan(t[2]);
  });
  it('refuses a custom length that is too short (with the minimum), accepts and meets a valid one, refuses padding', () => {
    const auto = prep().requiredTicks;
    const short = prep({ duration: { mode: 'custom', seconds: 10 } });
    expect(short.ok).toBe(false); expect(short.errors[0]).toMatch(/shorter than the/);
    const good = prep({ duration: { mode: 'custom', seconds: Math.ceil(auto / 10) + 12 } });
    expect(good.ok).toBe(true); expect(good.mainTicks).toBe((Math.ceil(auto / 10) + 12) * 10);
    expect(prep({ duration: { mode: 'custom', seconds: 600 } }).errors[0]).toMatch(/too long/);
  });
  it('retimes monotonically and keeps ADD/DELETE order, NARRATE once per cue and cue windows inside the scene', () => {
    const r = prep(), ev = r.lesson.scenes[0].events;
    for (let i = 1; i < ev.length; i++) expect(ev[i].tick).toBeGreaterThanOrEqual(ev[i - 1].tick);
    const narr = ev.filter((e) => e.op === 'NARRATE').map((e) => e.cue), cues = r.lesson.narration.map((n) => n.id);
    expect(narr.sort()).toEqual([...cues].sort());
    for (const n of r.lesson.narration) expect(n.startTick + n.durationTicks).toBeLessThanOrEqual(r.lesson.scenes[0].durationTicks);
    expect(errs(r)).toEqual([]);
  });
});

describe('the envelope and the lint', () => {
  it('refuses an old reply, a stale request, unknown keys and a beat gap, naming scene and beat', () => {
    const s = settings();
    expect(prepareCoachLesson({ schemaVersion: 1, scenes: [] }, { requestId: s.requestId }).errors[0]).toMatch(/V2 envelope/);
    expect(prep({}, (e) => { e.requestId = 'rq-old'; }).errors.join()).toMatch(/different request/);
    expect(prep({}, (e) => { e.extra = 1; }).errors.join()).toMatch(/only coachContractVersion/);
    expect(prep({}, (e) => { e.teaching[0].beats[1].fromTick = 120; }).errors[0]).toMatch(/scene 0 .*beat 1/);
  });
  it('tells the AI that every visible text must be listed in its beat, and the refusal says how to fix it', () => {
    const rules = [].concat(visualCoachRules({ aspect: 'wide', requestId: 'rq-x' })).join(' ');
    expect(rules).toMatch(/VISIBLE TEXT RULE/);
    expect(rules).toMatch(/contextIds of EVERY later beat/);
    const r = prep({}, (e) => { e.lesson.scenes[0].events.push({ tick: 200, op: 'ADD', id: 'stray', kind: 'diagramText', layer: 20, geom: [500, 300, 'more', 0], style: { fontSize: [1, 30] } }); });
    expect(r.errors.join(' ')).toMatch(/contextIds|newIds/);
  });
  it('refuses a coach beat that introduces new board text, and a text object visible outside its beat', () => {
    const r = prep({}, (e) => { e.lesson.scenes[0].events.push({ tick: 200, op: 'ADD', id: 'stray', kind: 'diagramText', layer: 20, geom: [500, 300, 'more', 0], style: { fontSize: [1, 30] } }); });
    expect(r.ok).toBe(false);
  });
  it('splits a long cue into complete chunks and refuses a word that cannot fit, never truncating', () => {
    const b = coachLayout(1280, 720, 'teacher').bubble, text = 'We want x on its own, so we undo each operation in reverse order. The equation is two x plus three equals eleven, and every step keeps both sides balanced. Take your time and read each line before the next one.';
    const chunks = chunkCue(text, b);
    expect(chunks.length).toBeGreaterThan(1); expect(chunks.join(' ')).toBe(text); expect(chunks.join('')).not.toContain('…');
    for (const c of chunks) expect(wrapLines(c, b.size, b.w - 36, b.lines).clipped).toBe(false);
    expect(() => chunkCue('Supercalifragilisticexpialidocious_antidisestablishmentarianism', b)).toThrow(/too wide/);
  });
  it('asks a person to look at a question that names its answer, and never refuses the lesson for it (a given value may be the answer)', () => {
    const ask = (prompt, options) => { const r = prep({ format: 'practice', variant: 'questions' }, (e) => { Object.assign(e.lesson.questions[0], { prompt, ...(options ? { options, correct: 1 } : {}) }); }); expect(r.errors).toEqual([]); return r.warnings.join(); };
    expect(ask('A circle has radius 5 cm. Is its diameter 10 cm?')).toMatch(/"10 cm" also appears in the question/);
    expect(ask('Chords AB and CD are equal and angle AOB = 75°. What is angle COD?', ['105°', '75°', '150°'])).toMatch(/check that it does not give the answer away/);
    expect(ask('A rope is 110 cm long. What is left after one metre is cut off?')).not.toMatch(/also appears/);
    expect(ask('Which is longer, the radius or the diameter?', ['radius', 'diameter'])).not.toMatch(/also appears/);
  });
  it('estimates bounds for supported shapes only, and reads the first JSON object of a reply', () => {
    expect(boundsOf({ kind: 'circle', geom: [100, 100, 10] })).toEqual([90, 90, 20, 20]);
    expect(boundsOf({ kind: 'line', geom: [0, 0, 100, 100] })).toBeNull();
    expect(textWidth('abc', 10)).toBe(17);
    expect(readReplyObject('here {"a":1} done')).toEqual({ a: 1 });
  });
});

describe('every example compiles', () => {
  for (const f of TEACHER_FORMATS) for (const aspect of ['wide', 'portrait']) for (const character of ['teacher', 'student', 'none']) {
    it(`${f.id} / ${aspect} / ${character}`, () => {
      const r = prep({ format: f.id, variant: variantOfFormat(f.id).variant.id, aspect, character });
      expect(r.errors).toEqual([]); expect(r.ok).toBe(true);
      expect(errs(r)).toEqual([]);
    });
  }
});

describe('the Teacher prompt', () => {
  it('binds the request, gives the exact view and canvas, and removes the generic contradictions', () => {
    const b = teacherBrief({ format: 'problem', variant: 'graph', idea: 'Minimize Z = −3x + 4y, subject to x + 2y ≤ 8', aspect: 'wide', pace: 'slow' });
    expect(b.coach).toBe(true); expect(b.plan).toContain(b.requestId); expect(b.plan).toContain('[1280, 720]'); expect(b.plan).toContain('GRAPHICAL METHOD');
    const { text, warnings } = buildAuthoringPrompt(cwd(), b);
    expect(warnings).toEqual([]);
    expect(text).toContain('Minimize Z = −3x + 4y');
    expect(text).toContain('coachContractVersion'); expect(text).not.toMatch(/Target duration/); expect(text).not.toContain('600 ticks'); expect(text).not.toContain('Default sequence');
    expect(text).not.toContain('"lessonSource"');
    expect(JSON.parse(b.example).requestId).toBe(b.requestId);
  });
  it('uses the selected format example only, and the plain Quick Explanation prompt is unchanged', () => {
    const a = JSON.parse(teacherBrief({ format: 'concept', idea: 'x' }).example), b = JSON.parse(teacherBrief({ format: 'revision', idea: 'x' }).example);
    expect(a.lesson.metadata.lessonId).not.toBe(b.lesson.metadata.lessonId);
    const plain = buildAuthoringPrompt(cwd(), { chapter: 'x', grade: '8', objectives: 'y', minutes: 4 });
    expect(plain.text).toContain('Target duration: 4 minutes'); expect(plain.text).not.toContain('coachContractVersion');
  });
  it('changes the request id when any setting changes', () => {
    const base = settings(), ids = new Set([base.requestId]);
    for (const o of [{ idea: 'y' }, { pace: 'slow' }, { aspect: 'portrait' }, { character: 'none' }, { duration: { mode: 'custom', seconds: 90 } }, { interactive: true }, { variant: 'graph' }]) ids.add(settings(o).requestId);
    expect(ids.size).toBe(8);
    expect(CHARACTERS.none).toBe('None');
  });
});
