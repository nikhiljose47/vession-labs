import { describe, expect, it } from 'vitest';
import { parseIntake } from '../../../tools/caretaker/dist/intake.js';
import { buildIntake, parseRef, readLessonText, reportRunId } from '../lib.mjs';

/**
 * The Vession Console takes every value from a browser, so its helpers must refuse rather than
 * repair. These tests cover the input handling that decides which file and which command a request
 * can reach. The HTTP server itself was driven end to end in a browser (see docs/external-authoring).
 */
describe('parseRef', () => {
  it('accepts the three lesson folders and maps them to a fixed path', () => {
    expect(parseRef('local/my-lesson')).toEqual({ dir: 'local', id: 'my-lesson', rel: 'local/lessons/my-lesson.json' });
    expect(parseRef('examples/a_b-1')?.rel).toBe('lessons/examples/a_b-1.json');
    expect(parseRef('fixtures/circle-starter')?.rel).toBe('lessons/fixtures/circle-starter.json');
  });
  it.each(['local/../../AGENTS', '../x', 'local/a/b', 'local/', 'local/a.json', 'other/a', 'local/a b', 'local/a;calc', '', null, 5])(
    'refuses %j', (ref) => { expect(parseRef(ref)).toBeNull(); },
  );
});

describe('readLessonText', () => {
  const lesson = { schemaVersion: 1, metadata: { lessonId: 'demo-1' }, scenes: [] };
  it('reads a plain lesson and reports its id', () => {
    const read = readLessonText(JSON.stringify(lesson));
    expect(read.id).toBe('demo-1');
    expect(read.unwrapped).toBe(false);
  });
  it('unwraps an AI reply envelope and says so', () => {
    const read = readLessonText(JSON.stringify({ plan: [], lessonSource: lesson }));
    expect(read.id).toBe('demo-1');
    expect(read.unwrapped).toBe(true);
    expect(JSON.parse(read.text)).toEqual(lesson);
  });
  it.each([
    ['', 'Paste'], ['{nope', 'valid JSON'], ['[1]', 'object'], ['null', 'object'],
    [JSON.stringify({ metadata: { lessonId: '../escape' } }), 'slug'],
    [JSON.stringify({ metadata: {} }), 'slug'],
    [JSON.stringify({ lessonSource: 'text' }), 'object'],
  ])('refuses %j', (text, why) => { expect(readLessonText(text).error).toContain(why); });
});

describe('buildIntake', () => {
  const form = {
    lessonId: 'class8-circles-01', classLevel: 8, subject: 'Mathematics', chapter: 'Circles', division: 'A', locale: 'en-IN',
    seconds: 60, assessmentCount: 3, objectives: 'Identify the centre\nExplain a chord', sourceRefs: '',
  };
  it('writes an intake the Caretaker\u2019s own parser accepts', () => {
    const built = buildIntake(form);
    expect(built.error).toBeUndefined();
    const parsed = parseIntake(built.yaml);
    expect(parsed.errors).toEqual([]);
    expect(parsed.intake).toMatchObject({ lessonId: 'class8-circles-01', classLevel: 8, maxDurationTicks: 600, assessmentCount: 3 });
    expect(parsed.intake?.objectives).toEqual(['Identify the centre', 'Explain a chord']);
    expect(parsed.intake?.sourceRefs).toEqual(['Teacher-supplied brief']);
  });
  it('cannot inject a second key or break out of a quoted value', () => {
    const built = buildIntake({ ...form, subject: 'Maths"\nlessonId: evil', chapter: 'Circles\r\nmaxDurationTicks: 9000', objectives: 'A "quoted" goal' });
    const parsed = parseIntake(built.yaml);
    expect(parsed.errors).toEqual([]);
    expect(parsed.intake?.lessonId).toBe('class8-circles-01');
    expect(parsed.intake?.maxDurationTicks).toBe(600);
    expect(parsed.intake?.objectives).toEqual(["A 'quoted' goal"]);
  });
  it.each([
    [{ lessonId: '../x' }, 'slug'], [{ classLevel: 13 }, 'Class'], [{ seconds: 5 }, 'Length'], [{ seconds: 901 }, 'Length'],
    [{ locale: 'not a tag' }, 'Language'], [{ assessmentCount: 99 }, 'Questions'], [{ subject: '' }, 'required'],
    [{ objectives: '  \n ' }, 'objective'],
  ])('refuses %j', (patch, why) => { expect(buildIntake({ ...form, ...patch }).error).toContain(why); });
  it('refuses a missing brief', () => { expect(buildIntake(null).error).toBeDefined(); });
});

describe('reportRunId', () => {
  it('reads the run folder from the Caretaker\u2019s Report line, either slash style', () => {
    expect(reportRunId('PASS x\nReport: C:\\tmp\\v\\reports\\20261126-081411-review\nDecision: OK')).toBe('20261126-081411-review');
    expect(reportRunId('Report: /home/a/reports/20261126-1-create-2\n')).toBe('20261126-1-create-2');
  });
  it('returns null for no report or an unsafe name', () => {
    expect(reportRunId('no report here')).toBeNull();
    expect(reportRunId('Report: reports/a b;c')).toBeNull();
  });
});
