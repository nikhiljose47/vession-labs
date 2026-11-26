import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, convertProposal, isProposal, validateSchema } from '@vession/authoring';

/**
 * The proposal-dialect import adapter (ADR 0028). It only rewrites a file into the real
 * `schemaVersion: 1` format; the schema check and the compiler still judge the result, so these
 * tests check the rewrite and then run it through them.
 */
const FILE = '../../../lessons/external-proposals/class9-circles-180s.proposal.json';
const sample = (): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(FILE, import.meta.url)), 'utf8')) as Record<string, unknown>;

/** A tiny valid proposal to mutate. */
const tiny = (): Record<string, unknown> => ({
  format: 'vession.external-source.proposal', version: 1,
  meta: { title: 'Tiny', grade: 9, subject: 'Mathematics', language: 'en', durationTicks: 100, tickMs: 100, objectives: ['See a circle'] },
  board: { w: 400, h: 500, regions: { diagram: [0, 48, 400, 255], explanation: [16, 310, 368, 180] } },
  objects: [
    { id: 'title', type: 'text', at: [200, 29], text: 'A circle' },
    { id: 'c', type: 'circle', center: [200, 177], r: 100 },
    { id: 'o', type: 'point', at: [200, 177], r: 3 },
    { id: 'lab', type: 'text', at: [200, 195], text: 'O', size: 14 },
    { id: 'e1', type: 'text', at: [200, 327], text: 'First.' },
    { id: 'e2', type: 'text', at: [200, 378], text: 'Second.' },
  ],
  events: [[0, 'S', ['title', 'e1']], [0, 'D', 'c', 10], [10, 'S', ['o', 'lab']], [50, 'S', ['e2']], [80, 'H', ['e1', 'e2']]],
});

describe('isProposal', () => {
  it('recognises the format marker only', () => {
    expect(isProposal(sample())).toBe(true);
    expect(isProposal({ schemaVersion: 1 })).toBe(false);
    expect(isProposal(null)).toBe(false);
  });
});

describe('convertProposal on the supplied Class 9 file', () => {
  const result = convertProposal(sample());
  it('converts with no errors into the real format', () => {
    expect(result.errors).toEqual([]);
    expect(validateSchema(result.source)).toEqual([]);
  });
  it('compiles with no diagnostics, the exact 180 s, and nothing past the end', () => {
    const compiled = compile(JSON.stringify(result.source));
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.lesson?.metadata.durationTicks).toBe(1800);
    for (const scene of compiled.lesson?.scenes ?? []) for (const event of scene.events) expect(event.tick).toBeLessThan(scene.durationTicks);
    expect(compiled.lesson?.metadata.requiredCapabilities).toEqual(['core2d', 'responsive']);
  });
  it('is deterministic', () => {
    expect(compile(JSON.stringify(convertProposal(sample()).source)).bytes).toEqual(compile(JSON.stringify(result.source)).bytes);
  });
  it('explains what it did', () => {
    expect(result.notes.length).toBeGreaterThan(3);
    expect(result.notes.join(' ')).toContain('180.0-second');
  });
});

describe('convertProposal behaviour', () => {
  it('shows, hides and draws by id, and merges explanation lines into one block in order', () => {
    const { source, errors } = convertProposal(tiny());
    expect(errors).toEqual([]);
    const events = source?.scenes[0]?.events ?? [];
    const at = (tick: number): unknown[] => events.filter((e) => e.tick === tick).map((e) => `${e.op}:${String(e['id'] ?? '')}`);
    expect(at(0)).toEqual(['ADD:c', 'REVEAL:c', 'ADD:flow_title', 'ADD:flow_explanation']);
    expect(at(10)).toEqual(['ADD:o', 'ADD:lab']);
    const explain = events.filter((e) => e['id'] === 'flow_explanation');
    expect(explain.map((e) => e.op)).toEqual(['ADD', 'SET_TEXT', 'SET_VISIBLE']);
    expect(explain[0]?.['geom']).toEqual([2, 0, 'First.']);
    expect(explain[1]?.['text']).toBe('First. Second.');
    expect(explain[2]).toMatchObject({ tick: 80, visible: false });
  });
  it('keeps precision by scaling and fills the diagram view, offset to the diagram region', () => {
    const { source } = convertProposal(tiny());
    const circle = source?.scenes[0]?.events.find((e) => e['id'] === 'c');
    expect(circle?.['geom']).toEqual([2000, 1290, 1000]);
    expect(source?.scenes[0]?.view).toEqual([4000, 2630]);
  });
  it('raises small diagram labels to a readable size and says so', () => {
    const { source, notes } = convertProposal(tiny());
    expect(source?.scenes[0]?.events.find((e) => e['id'] === 'lab')?.['style']).toMatchObject({ fontSize: [1, 160] });
    expect(notes.join(' ')).toContain('raised to 16');
  });
  it('sorts out-of-order events but keeps equal ticks in listed order, and says so', () => {
    const value = tiny();
    (value['events'] as unknown[]).unshift([60, 'S', ['o']]);
    const { source, notes } = convertProposal(value);
    expect(notes.join(' ')).toContain('sorted by tick');
    const ticks = (source?.scenes[0]?.events ?? []).map((e) => e.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
  });
});

describe('convertProposal refuses rather than guesses', () => {
  const change = (patch: (v: Record<string, unknown>) => void): string => {
    const value = tiny();
    patch(value);
    const result = convertProposal(value);
    expect(result.source).toBeNull();
    return result.errors.join(' | ');
  };
  it('rejects other formats and versions', () => {
    expect(convertProposal({ format: 'other' }).source).toBeNull();
    expect(change((v) => { v['version'] = 2; })).toContain('version');
  });
  it('rejects an unsupported object type, event alias and unknown id', () => {
    expect(change((v) => { (v['objects'] as unknown[]).push({ id: 'x', type: 'spiral' }); })).toContain('not supported');
    expect(change((v) => { (v['events'] as unknown[]).push([5, 'Z', ['c']]); })).toContain('unknown alias');
    expect(change((v) => { (v['events'] as unknown[]).push([5, 'S', ['nope']]); })).toContain('unknown object');
  });
  it('rejects duplicate and invalid ids', () => {
    expect(change((v) => { (v['objects'] as unknown[]).push({ id: 'c', type: 'circle', center: [1, 1], r: 1 }); })).toContain('used twice');
    expect(change((v) => { (v['objects'] as unknown[]).push({ id: '../x', type: 'circle', center: [1, 1], r: 1 }); })).toContain('slug');
  });
  it('rejects timing it cannot honour', () => {
    expect(change((v) => { (v['meta'] as Record<string, unknown>)['tickMs'] = 50; })).toContain('tickMs');
    expect(change((v) => { (v['meta'] as Record<string, unknown>)['durationTicks'] = 40; })).toContain('durationTicks');
    expect(change((v) => { (v['events'] as unknown[]).push([20, 'D', 'c', 500]); })).toContain('after meta.durationTicks');
  });
  it('rejects sections whose shape the proposal never defined', () => {
    expect(change((v) => { v['questions'] = [{ q: 1 }]; })).toContain('questions');
    expect(change((v) => { v['interactions'] = [{ drag: 'c' }]; })).toContain('interactions');
    expect(change((v) => { v['narration'] = { mode: 'tts' }; })).toContain('narration');
  });
  it('never throws on hostile input', () => {
    for (const bad of [null, 5, 'x', [], { format: 'vession.external-source.proposal' }, { ...tiny(), objects: 'no' }, { ...tiny(), events: [[0]] }, { ...tiny(), board: null }]) {
      expect(() => convertProposal(bad)).not.toThrow();
      expect(convertProposal(bad).source).toBeNull();
    }
  });
});
