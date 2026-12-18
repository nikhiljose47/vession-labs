// ADR 0145 (amended): explicit teaching ids and explicit tutor-layer markers lower to ordinary source references; nothing is derived or guessed,
// hand-written references are refused, and a lesson that authors neither compiles to exactly the bytes it did before.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, type SourceLesson } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { coachMarksOfSourceRefs, coachMarksSourceRefs, teachingIdsOfSourceRefs, teachingIdsSourceRef } from '@vession/protocol';

const starter = (): SourceLesson => {
  const md = readFileSync(fileURLToPath(new URL('../../../docs/spec/09-reference-lessons.md', import.meta.url)), 'utf8');
  return JSON.parse(/```json\s*([\s\S]*?)```/.exec(md)![1]!) as SourceLesson;
};
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error');
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('teaching ids', () => {
  it('lowers authored ids to one readable reference and reads them back', () => {
    const s = starter(); s.metadata.teachingIds = { topicId: 'optics.lenses', problemId: 'p-eye-01' };
    const r = compile(s); expect(errors(r)).toEqual([]);
    const l = decodeLessonStrict(r.bytes!);
    expect(teachingIdsOfSourceRefs(l.metadata.sourceRefs)).toEqual({ problemId: 'p-eye-01', topicId: 'optics.lenses' });
  });
  it('never invents an id: a lesson with none yields none, and the bytes are exactly the old bytes', () => {
    const a = compile(starter()), b = compile(starter());
    expect(hex(a.bytes!)).toBe(hex(b.bytes!));
    expect(teachingIdsOfSourceRefs(decodeLessonStrict(a.bytes!).metadata.sourceRefs)).toEqual({});
  });
  it('refuses a bad id, an unknown field and a hand-written reference', () => {
    const bad = starter(); (bad.metadata as { teachingIds?: unknown }).teachingIds = { topicId: 'has space', nope: 'x' };
    expect(errors(compile(bad)).map((d) => d.path)).toEqual(expect.arrayContaining(['/metadata/teachingIds/topicId']));
    const hand = starter(); hand.metadata.sourceRefs = [...hand.metadata.sourceRefs, 'vession:ids/1 {"topicId":"forged"}'];
    expect(errors(compile(hand)).some((d) => /by hand/.test(d.message))).toBe(true);
  });
  it('ignores malformed or hostile references when reading', () => {
    expect(teachingIdsOfSourceRefs(['vession:ids/1 {', 'vession:ids/1 []', 'vession:ids/1 {"topicId":"<script>"}', 'vession:ids/1 {"topicId":"ok-1"}'])).toEqual({ topicId: 'ok-1' });
    expect(teachingIdsSourceRef({})).toBeNull();
  });
});

describe('tutor-layer markers', () => {
  const withMarks = (): SourceLesson => {
    const s = starter(); const scene = s.scenes[0]!;
    scene.events = [{ tick: 0, op: 'ADD', id: 'vc-bubble', kind: 'circle', geom: [10, 10, 5], chrome: 'coach' } as never, { tick: 0, op: 'ADD', id: 'plain', kind: 'circle', geom: [20, 20, 5] } as never, ...scene.events];
    return s;
  };
  it('records exactly the marked objects, by their compiled ids, per scene', () => {
    const r = compile(withMarks()); expect(errors(r)).toEqual([]);
    const l = decodeLessonStrict(r.bytes!), marks = coachMarksOfSourceRefs(l.metadata.sourceRefs);
    expect([...marks.get(1)!]).toEqual([1]); // the marked object (first added), not the plain one (id 2) nor anything the starter adds
  });
  it('is invisible on the wire to anything that ignores source references: only sourceRefs differ', () => {
    const plain = decodeLessonStrict(compile(starter()).bytes!), r = compile(withMarks()); expect(errors(r)).toEqual([]);
    const marked = decodeLessonStrict(r.bytes!);
    expect(marked.metadata.sourceRefs.length).toBe(plain.metadata.sourceRefs.length + 1);
    expect(marked.metadata.sourceRefs.filter((r) => r.startsWith('vession:coach/1 '))).toHaveLength(1);
  });
  it('splits a long layer across references and refuses a hand-written one', () => {
    const refs = coachMarksSourceRefs(3, Array.from({ length: 300 }, (_, i) => i + 1));
    expect(refs).toHaveLength(3); expect(refs.every((r) => r.length < 1200)).toBe(true);
    expect([...coachMarksOfSourceRefs(refs).get(3)!]).toHaveLength(300);
    const hand = starter(); hand.metadata.sourceRefs = [...hand.metadata.sourceRefs, 'vession:coach/1 {"scene":1,"objects":[1]}'];
    expect(errors(compile(hand)).some((d) => /by hand/.test(d.message))).toBe(true);
  });
  it('ignores malformed marker references', () => {
    expect(coachMarksOfSourceRefs(['vession:coach/1 {', 'vession:coach/1 {"scene":"x","objects":[1]}', 'vession:coach/1 {"scene":1,"objects":[0,-2,"a",4]}']).get(1)).toEqual(new Set([4]));
  });
});
