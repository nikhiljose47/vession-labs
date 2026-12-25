// ADR 0148: optional question details lower to one `vession:question/1` source reference per question. A question without them changes no byte.
import { compile, type SourceLesson } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { QUESTION_REF_PREFIX, questionDetailsOfSourceRefs, questionSourceRef } from '@vession/protocol';
import { describe, expect, it } from 'vitest';

type Question = NonNullable<SourceLesson['questions']>[number];
const lesson = (extra: Partial<Question> = {}, count = 1): SourceLesson => ({
  schemaVersion: 1,
  metadata: { lessonId: 'question-details', revision: 1, title: 'T', locale: 'en-IN', classLevel: 10, subject: 'Mathematics', chapter: 'C', division: 'A', objectives: ['o'], sourceRefs: ['test'], layout: 0 },
  main: ['s1'],
  scenes: [
    { id: 's1', title: 'S', durationTicks: 100, view: [600, 360], events: [{ tick: 20, op: 'QUESTION_SHOW', question: 'q1', policy: 1 }] },
  ],
  questions: Array.from({ length: count }, (_, i) => ({ id: `q${i + 1}`, kind: 1, prompt: 'Area for r = 7?', options: ['154', '44'], correct: 0, explanation: 'πr² = 22/7 × 49 = 154.', concept: 'circle-area', ...extra })),
} as unknown as SourceLesson);
const errors = (s: SourceLesson) => compile(s).diagnostics.filter((d) => d.severity === 'error');
const full: Partial<Question> = {
  optionFeedback: [null, 'That is 2πr, the circumference.'], hints: ['Square units.'], difficulty: 'easy', questionId: 'q.area-1', conceptId: 'circle.area', reviewAt: { scene: 's1', tick: 5 },
};

describe('question details', () => {
  it('round-trips every field through the compiled lesson', () => {
    expect(errors(lesson(full))).toEqual([]);
    const refs = decodeLessonStrict(compile(lesson(full)).bytes!).metadata.sourceRefs;
    expect(questionDetailsOfSourceRefs(refs).get(1)).toEqual({
      why: [null, 'That is 2πr, the circumference.'], hints: ['Square units.'], level: 'easy', id: 'q.area-1', concept: 'circle.area', at: { sceneId: 1, tick: 5 },
    });
  });

  it('a question without details adds no reference, and details change nothing but sourceRefs', () => {
    const plain = decodeLessonStrict(compile(lesson()).bytes!), detailed = decodeLessonStrict(compile(lesson(full)).bytes!);
    expect(plain.metadata.sourceRefs).toEqual(['test']);
    expect({ ...detailed, metadata: { ...detailed.metadata, sourceRefs: [] } }).toEqual({ ...plain, metadata: { ...plain.metadata, sourceRefs: [] } });
  });

  it('carries the longest allowed details on 200 questions', () => {
    const big: Partial<Question> = { options: ['1', '2', '3', '4', '5', '6'], optionFeedback: [null, ...Array<string>(5).fill('क'.repeat(400))], hints: Array<string>(3).fill('ख'.repeat(300)) };
    expect(errors(lesson(big, 200))).toEqual([]);
    expect(questionDetailsOfSourceRefs(decodeLessonStrict(compile(lesson(big, 200)).bytes!).metadata.sourceRefs).size).toBe(200);
  });

  it.each<[string, Partial<Question>, string]>([
    ['a missing entry', { optionFeedback: [null] }, 'optionFeedback'],
    ['a reason on the right option', { optionFeedback: ['no', 'x'] }, 'optionFeedback/0'],
    ['no reason on a wrong option', { optionFeedback: [null, null] }, 'optionFeedback/1'],
    ['option reasons on a numeric question', { kind: 3, options: [], correct: [154000, 0], optionFeedback: [] }, 'optionFeedback'],
    ['a blank hint', { hints: [' '] }, 'hints/0'],
    ['a malformed id', { questionId: 'has space' }, 'questionId'],
    ['a scene that is not on the main playlist', { reviewAt: { scene: 'nope', tick: 0 } }, 'reviewAt/scene'],
    ['a tick after the scene', { reviewAt: { scene: 's1', tick: 100 } }, 'reviewAt/tick'],
  ])('refuses %s', (_name, extra, path) => {
    expect(errors(lesson(extra)).map((d) => d.path)).toContain(`/questions/0/${path}`);
  });

  it('refuses a hand-written reference', () => {
    const s = lesson();
    s.metadata.sourceRefs.push(`${QUESTION_REF_PREFIX}{"q":1,"level":"easy"}`);
    expect(errors(s).some((d) => /by hand/.test(d.message))).toBe(true);
  });

  it('drops each malformed part on its own and never throws', () => {
    const read = (json: string) => questionDetailsOfSourceRefs([QUESTION_REF_PREFIX + json]);
    for (const bad of ['{', 'null', '[]', '{"q":0}', '{"q":"1"}']) expect(read(bad).size).toBe(0);
    expect(read('{"q":1,"level":"brutal","why":[5],"hints":["ok"],"at":[0,-1],"id":"<b>"}').get(1)).toEqual({ hints: ['ok'] });
    expect(questionSourceRef(1, {})).toBeNull();
  });
});
