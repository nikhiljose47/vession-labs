// ADR 0145: audience descriptor validation, the documented classLevel codes and the source-reference round trip.
import { describe, expect, it } from 'vitest';
import {
  audienceLabel, audienceOfClassLevel, audienceOfSourceRefs, audienceSourceRef, checkAudience, classLevelOf, isAudience, isEngineering,
  type AudienceDescriptor,
} from '../src/audience.js';

const A = (o: Partial<AudienceDescriptor> & Pick<AudienceDescriptor, 'stage'>): AudienceDescriptor => ({ audienceVersion: 1, ...o });

describe('audience descriptor', () => {
  it('accepts each stage with its own level fields only', () => {
    expect(isAudience(A({ stage: 'school', class: 11 }))).toBe(true);
    expect(isAudience(A({ stage: 'undergraduate', year: 2, discipline: 'mechanical engineering' }))).toBe(true);
    expect(isAudience(A({ stage: 'postgraduate', semester: 3 }))).toBe(true);
    expect(isAudience(A({ stage: 'research', discipline: 'optics' }))).toBe(true);
    expect(isAudience(A({ stage: 'professional', proficiency: 'advanced' }))).toBe(true);
    expect(isAudience(A({ stage: 'school', class: 11, proficiency: 'unknown', prerequisites: ['lens formula'] }))).toBe(true);
  });

  it('refuses fake class numbers and misplaced fields', () => {
    expect(checkAudience(A({ stage: 'school', class: 13 }))[0]?.path).toBe('/audience/class');
    expect(checkAudience(A({ stage: 'undergraduate', class: 1 })).map((i) => i.path)).toContain('/audience/class');
    expect(checkAudience(A({ stage: 'school', class: 9, year: 1 })).map((i) => i.path)).toContain('/audience/year');
    expect(checkAudience(A({ stage: 'research', year: 2 })).map((i) => i.path)).toContain('/audience/year');
    expect(checkAudience(A({ stage: 'professional' })).map((i) => i.path)).toContain('/audience/proficiency');
    expect(checkAudience({ ...A({ stage: 'school', class: 2 }), grade: 2 }).map((i) => i.path)).toContain('/audience/grade');
    expect(checkAudience(A({ stage: 'undergraduate', discipline: '<b>x</b>' })).map((i) => i.path)).toContain('/audience/discipline');
    expect(checkAudience({ audienceVersion: 2, stage: 'school', class: 1 }).map((i) => i.path)).toContain('/audience/audienceVersion');
    expect(checkAudience(null)).toHaveLength(1);
  });

  it('maps to documented classLevel codes and back', () => {
    const cases: [AudienceDescriptor, number][] = [
      [A({ stage: 'school', class: 1 }), 1], [A({ stage: 'school', class: 12 }), 12],
      [A({ stage: 'undergraduate' }), 100], [A({ stage: 'undergraduate', year: 3 }), 103], [A({ stage: 'undergraduate', semester: 5 }), 103],
      [A({ stage: 'postgraduate', year: 1 }), 201], [A({ stage: 'research' }), 300],
      [A({ stage: 'professional', proficiency: 'beginner' }), 401], [A({ stage: 'professional', proficiency: 'advanced' }), 403],
    ];
    for (const [a, code] of cases) expect(classLevelOf(a)).toBe(code);
    expect(audienceOfClassLevel(11)).toEqual(A({ stage: 'school', class: 11 }));
    expect(audienceOfClassLevel(102)).toEqual(A({ stage: 'undergraduate', year: 2 }));
    expect(audienceOfClassLevel(300)).toEqual(A({ stage: 'research' }));
    expect(audienceOfClassLevel(13)).toBeNull();
    expect(audienceOfClassLevel(50)).toBeNull();
  });

  it('round-trips through one canonical source reference and ignores bad ones', () => {
    const a = A({ stage: 'undergraduate', year: 2, discipline: 'civil engineering', specialisation: 'structures' });
    const ref = audienceSourceRef(a);
    expect(ref.startsWith('vession:audience/1 {"audienceVersion":1,"stage":"undergraduate","year":2')).toBe(true);
    expect(audienceSourceRef({ discipline: 'civil engineering', stage: 'undergraduate', year: 2, audienceVersion: 1, specialisation: 'structures' })).toBe(ref);
    expect(audienceOfSourceRefs(['Teacher notes', ref], 102)).toEqual(a);
    expect(audienceOfSourceRefs(['vession:audience/1 {not json'], 9)).toEqual(A({ stage: 'school', class: 9 }));
    expect(audienceOfSourceRefs(['vession:audience/1 {"audienceVersion":1,"stage":"school","class":40}'])).toBeNull();
  });

  it('labels and detects engineering', () => {
    expect(audienceLabel(A({ stage: 'school', class: 11 }))).toBe('Class 11');
    expect(audienceLabel(A({ stage: 'undergraduate', year: 2, discipline: 'mechanical engineering' }))).toBe('Undergraduate year 2 · mechanical engineering');
    expect(isEngineering(A({ stage: 'undergraduate', discipline: 'Electrical engineering' }))).toBe(true);
    expect(isEngineering(A({ stage: 'undergraduate', discipline: 'mathematics' }))).toBe(false);
    expect(isEngineering(A({ stage: 'school', class: 10 }))).toBe(false);
  });
});
