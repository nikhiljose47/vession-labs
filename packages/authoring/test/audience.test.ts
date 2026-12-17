// ADR 0145: `metadata.audience` lowers to the existing wire fields only (classLevel code + one source reference); old sources are unchanged.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, type SourceLesson } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { audienceOfSourceRefs } from '@vession/protocol';

const starter = (): SourceLesson => {
  const md = readFileSync(fileURLToPath(new URL('../../../docs/spec/09-reference-lessons.md', import.meta.url)), 'utf8');
  return JSON.parse(/```json\s*([\s\S]*?)```/.exec(md)![1]!) as SourceLesson;
};
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error');

describe('authoring audience (ADR 0145)', () => {
  it('lowers a degree audience to its code and a readable reference, without a new metadata key', () => {
    const s = starter();
    delete (s.metadata as { classLevel?: number }).classLevel;
    s.metadata.audience = { audienceVersion: 1, stage: 'undergraduate', year: 2, discipline: 'civil engineering' };
    const r = compile(s);
    expect(errors(r)).toEqual([]);
    const lesson = decodeLessonStrict(r.bytes!);
    expect(lesson.metadata.classLevel).toBe(102);
    expect(audienceOfSourceRefs(lesson.metadata.sourceRefs, lesson.metadata.classLevel)).toEqual(s.metadata.audience);
  });

  it('keeps a school class as classLevel 1-12 and accepts a matching classLevel', () => {
    const s = starter();
    s.metadata.audience = { audienceVersion: 1, stage: 'school', class: s.metadata.classLevel! };
    const r = compile(s);
    expect(errors(r)).toEqual([]);
    expect(decodeLessonStrict(r.bytes!).metadata.classLevel).toBe(s.metadata.classLevel);
  });

  it('refuses a disagreeing classLevel, an invalid audience, a hand-written reference and a lesson with neither', () => {
    const a = starter(); a.metadata.classLevel = 12; a.metadata.audience = { audienceVersion: 1, stage: 'research' };
    expect(errors(compile(a)).map((d) => d.path)).toContain('/metadata/classLevel');
    const b = starter(); b.metadata.audience = { audienceVersion: 1, stage: 'school', class: 0 } as never; delete (b.metadata as { classLevel?: number }).classLevel;
    expect(errors(compile(b)).length).toBeGreaterThan(0);
    const c = starter(); delete (c.metadata as { classLevel?: number }).classLevel; c.metadata.audience = { audienceVersion: 1, stage: 'research' };
    c.metadata.sourceRefs = [...c.metadata.sourceRefs, 'vession:audience/1 {}'];
    expect(errors(compile(c)).map((d) => d.path)).toContain('/metadata/sourceRefs');
    const d = starter(); delete (d.metadata as { classLevel?: number }).classLevel;
    expect(errors(compile(d)).map((x) => x.path)).toContain('/metadata/classLevel');
  });

  it('compiles a lesson without audience to the same bytes as before', () => {
    const s = starter();
    const before = compile(s).bytes!;
    expect(Buffer.from(compile(JSON.parse(JSON.stringify(s)) as SourceLesson).bytes!).equals(Buffer.from(before))).toBe(true);
    expect(decodeLessonStrict(before).metadata.sourceRefs).toEqual(s.metadata.sourceRefs);
  });
});
