import { describe, expect, it } from 'vitest';
import { parseIntake } from '../../../tools/caretaker/dist/intake.js';
import { audioPaths, buildIntake, parseNarrationScript, parseRef, readLessonText, reportRunId } from '../lib.mjs';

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
  it('maps a sample to its folder and keeps shipped audio beside it', () => {
    const ref = parseRef('samples/my-sample');
    expect(ref).toEqual({ dir: 'samples', id: 'my-sample', rel: 'samples/my-sample/lesson.json' });
    expect(audioPaths(ref)).toMatchObject({ sample: true, work: 'local/console/audio-my-sample', bundle: 'samples/my-sample/audio', exportOut: 'samples/my-sample', exportFolder: 'audio', script: 'samples/my-sample/narration.txt' });
    expect(audioPaths(parseRef('local/a'))).toMatchObject({ sample: false, bundle: 'local/console/audio-a/bundle/lesson', exportOut: 'local/console/audio-a/bundle', exportFolder: 'lesson', script: null, sampleBinding: null });
    expect(parseRef('samples/a/b')).toBeNull();
    expect(parseRef('samples/..')).toBeNull();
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
    ['', 'Choose a file'], ['{nope', 'not valid JSON'], ['[1]', 'object'], ['null', 'object'],
    [JSON.stringify({ schemaVersion: 1, metadata: { lessonId: '../escape' } }), 'slug'],
    [JSON.stringify({ schemaVersion: 1, metadata: {} }), 'slug'],
    [JSON.stringify({ lessonSource: 'text' }), 'object'],
  ])('refuses %j', (text, why) => { expect(readLessonText(text).error).toContain(why); });

  it('says what it does recognise when a file is something else, and names the keys it found', () => {
    const error = readLessonText(JSON.stringify({ hello: 1, items: [] })).error;
    expect(error).toContain('schemaVersion');
    expect(error).toContain('vession.external-source.proposal');
    expect(error).toContain('hello, items');
  });

  describe('the proposal format', () => {
    const proposal = { format: 'vession.external-source.proposal', version: 1 };
    const converted = { schemaVersion: 1, metadata: { lessonId: 'from-proposal' }, scenes: [] };
    it('is converted by the injected converter and reported as converted, with its notes', () => {
      const read = readLessonText(JSON.stringify(proposal), () => ({ source: converted, notes: ['did a thing'], errors: [] }));
      expect(read).toMatchObject({ id: 'from-proposal', converted: true, unwrapped: false, notes: ['did a thing'] });
      expect(JSON.parse(read.text)).toEqual(converted);
    });
    it('lists every conversion problem as a plain bullet list', () => {
      const error = readLessonText(JSON.stringify(proposal), () => ({ source: null, notes: [], errors: ['objects[1] is wrong', 'events[2] is wrong'] })).error;
      expect(error).toContain('could not be converted');
      expect(error).toContain('- objects[1] is wrong\n- events[2] is wrong');
    });
    it('is refused, not guessed at, when no converter is available', () => {
      expect(readLessonText(JSON.stringify(proposal)).error).toContain('cannot convert');
    });
    it('still checks the id of the converted lesson', () => {
      const error = readLessonText(JSON.stringify(proposal), () => ({ source: { schemaVersion: 1, metadata: { lessonId: '../x' } }, notes: [], errors: [] })).error;
      expect(error).toContain('slug');
    });
  });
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
    [{ lessonId: '../x' }, 'slug'], [{ classLevel: 13 }, 'Class'], [{ seconds: 5 }, 'Length'], [{ seconds: 1501 }, 'Length'],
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

describe('parseNarrationScript', () => {
  const scenes = [{ id: 'a', durationTicks: 180 }, { id: 'b', durationTicks: 100 }];
  it('reads timed text lines by scene number or id', () => {
    const r = parseNarrationScript('Scene 1\n0-5.5: First line.\n5.5-11: Second line.\n## b\n0 - 4 | Third.', scenes);
    expect(r.error).toBeUndefined();
    expect(r.scenes).toEqual([
      { sceneId: 'a', cues: [{ fromTick: 0, toTick: 55, text: 'First line.' }, { fromTick: 55, toTick: 110, text: 'Second line.' }] },
      { sceneId: 'b', cues: [{ fromTick: 0, toTick: 40, text: 'Third.' }] },
    ]);
  });
  it('makes one whole-scene cue from untimed lines', () => {
    const r = parseNarrationScript('Scene 2\nHello there.\nSecond sentence.', scenes);
    expect(r.scenes[0].cues).toEqual([{ fromTick: 0, toTick: 100, text: 'Hello there. Second sentence.' }]);
  });
  it('reads JSON', () => {
    const r = parseNarrationScript('{"scenes":[{"scene":1,"cues":[{"start":1,"end":2,"text":"Hi"}]}]}', scenes);
    expect(r.scenes[0].cues[0]).toEqual({ fromTick: 10, toTick: 20, text: 'Hi' });
  });
  it('refuses unknown scenes, overruns, bad times and empty input with a plain reason', () => {
    expect(parseNarrationScript('Scene 9\n0-1: x', scenes).error).toContain('unknown scene');
    expect(parseNarrationScript('Scene 2\n0-11: x', scenes).error).toContain('only 10s');
    expect(parseNarrationScript('Scene 1\n5-3: x', scenes).error).toContain('after the start');
    expect(parseNarrationScript('0-1: x', scenes).error).toContain('scene heading');
    expect(parseNarrationScript('  ', scenes).error).toContain('empty');
    expect(parseNarrationScript('{"scenes":[{"scene":1,"cues":[{"start":"a","end":2,"text":"x"}]}]}', scenes).error).toContain('numbers');
  });
});
