import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlan, validateCurriculum } from '../src/factory/curriculum.js';
import { LOCK_FILE, lockJob } from '../src/factory/job.js';
import type { Topic } from '../src/factory/types.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'vession-identity-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const curriculum = (topics: Topic[], more = {}) => ({ version: 1, board: 'CBSE', syllabusEdition: '2026-27', classLevel: 9, subject: 'mathematics', language: 'en-IN', chapters: [{ id: 'circles', title: 'Circles', topics }], ...more });
const plan = (topics: Topic[], more = {}) => buildPlan(validateCurriculum(curriculum(topics, more), dir), 'job', 'jobs/a', 'output', dir, 'x').lessons;

describe('planned identity', () => {
  it('keeps the original position-based ids and folders when no permanent id is given', () => {
    const [a, b] = plan([{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }]);
    expect([a!.lessonId, a!.conceptId, a!.outputDir, 'variant' in a!]).toEqual(['cbse-c09-mathematics-circles-01', 'cbse-c09-mathematics-circles-01', 'output/cbse-2026-27/class-09/mathematics/circles/01-one/en-IN/v1', false]);
    expect(b!.lessonId).toBe('cbse-c09-mathematics-circles-02');
  });
  it('takes id, concept and folder from the permanent id, whatever the order, with one lesson per variant and locale', () => {
    const one = { id: 'one', title: 'One', permanentId: 'tabcdef123' }, two = { id: 'two', title: 'Two', permanentId: 'txyz789abc', variant: 'v2' };
    const key = (l: ReturnType<typeof plan>) => l.map((x) => [x.lessonId, x.conceptId, x.variant, x.outputDir]).sort();
    expect(key(plan([one, two]))).toEqual(key(plan([{ ...two, title: 'Renamed' }, one])));
    const many = plan([one, { ...one, id: 'one-b', variant: 'v2' }], { locales: ['en-IN', 'hi-IN'] });
    expect(many.map((l) => l.lessonId)).toEqual(['tabcdef123-v1-en-in', 'tabcdef123-v1-hi-in', 'tabcdef123-v2-en-in', 'tabcdef123-v2-hi-in']);
    expect(new Set(many.map((l) => l.outputDir)).size).toBe(4); expect(many[0]!.outputDir.split('/').length).toBe(8);
  });
  it('refuses a repeated identity, a bad id, a variant without an id, and sessions under one id', () => {
    const t = { id: 'one', title: 'One', permanentId: 'tabcdef123' };
    expect(() => plan([t, { ...t, id: 'two' }])).toThrow(/duplicate permanent identity/);
    expect(() => plan([{ ...t, permanentId: 'Bad id' }])).toThrow(/permanentId must be/);
    expect(() => plan([{ id: 'one', title: 'One', variant: 'v2' }])).toThrow(/needs permanentId/);
    expect(() => plan([{ ...t, sessions: [{ id: 's', title: 'S' }] }])).toThrow(/cannot be combined/);
  });
  it('accepts the audience codes of ADR 0145 and still refuses other levels', () => {
    expect(plan([{ id: 'one', title: 'One' }], { classLevel: 102 })[0]!.outputDir).toContain('/class-102/');
    for (const classLevel of [0, 21, 99, 500]) expect(() => plan([{ id: 'one', title: 'One' }], { classLevel })).toThrow(/classLevel/);
  });
});

describe('job lock', () => {
  it('lets one live holder in, frees on release, and replaces a lock left by a dead process', () => {
    const free = lockJob(dir); expect(() => lockJob(dir)).toThrow(/already running/); free(); expect(existsSync(join(dir, LOCK_FILE))).toBe(false);
    writeFileSync(join(dir, LOCK_FILE), JSON.stringify({ pid: 2 ** 30 })); lockJob(dir)(); writeFileSync(join(dir, LOCK_FILE), '{'); lockJob(dir)();
  });
});
