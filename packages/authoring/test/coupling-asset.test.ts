import { expect, it } from 'vitest';
import { compile } from '../src/index.js';

const asset = (id: string, over: object = {}): object => ({ id, kind: 8, sha256: 'a'.repeat(64), sizeBytes: 10, mime: 'application/vnd.vession.coupling1+json', width: 0, height: 0, durationTicks: 60, alt: 'world', ...over });
const lesson = (assets: object[]): string => JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'coupling-asset', revision: 1, title: 't', locale: 'en-IN', classLevel: 9, division: 'A', subject: 's', chapter: 'c', objectives: ['o'], sourceRefs: ['r'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 's', durationTicks: 60, view: [1280, 720], events: assets.map((_, i) => ({ tick: 0, op: 'SPATIAL_OBJECT', id: 'anchor' + i, generator: 'MODEL', version: 4, params: [i + 1, 10_000, 1], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] })) }], questions: [], simulations: [], narration: [], assets,
});
const errors = (assets: object[]): string => compile(lesson(assets)).diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join('|');

it('accepts one coupling asset and refuses a second or an over-long one', () => {
  const ok = compile(lesson([asset('w')]));
  expect(ok.bytes).toBeTruthy();
  expect(errors([asset('w'), asset('x', { sha256: 'b'.repeat(64) })])).toMatch(/at most one coupling/);
  expect(errors([asset('w', { durationTicks: 101 })])).toMatch(/1\.\.100 ticks/);
});
