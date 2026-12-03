import { describe, expect, it } from 'vitest';
import { PRESENT_TEXT, easeStages, presentationIssues, sidePanel, splitViewMove, theoryScene, titleScene } from '../src/present2d.js';

type Ev = Record<string, unknown>;
const texts = (events: readonly Ev[]): Ev[] => events.filter((e) => e['op'] === 'ADD' && e['kind'] === 'diagramText');
const y = (e: Ev): number => (e['geom'] as number[])[1]!;
const tick = (e: Ev): number => e['tick'] as number;
const scene = (id: string, events: Ev[], durationTicks = 100) => ({ id, durationTicks, view: [1280, 720], events });

describe('C01 presentation helpers', () => {
  it('theoryScene reveals left-aligned lines top to bottom, one after another, in large type', () => {
    const s = theoryScene('t', 'Gear ratio', ['Driver: 15 teeth', 'Driven: 45 teeth', { text: 'Ratio = 3', pause: 10 }]);
    const t = texts(s.events as Ev[]);
    expect(t).toHaveLength(4);
    for (let i = 1; i < t.length; i++) {
      expect(y(t[i]!)).toBeGreaterThan(y(t[i - 1]!));
      expect(tick(t[i]!)).toBeGreaterThan(tick(t[i - 1]!));
      expect((t[i]!['geom'] as unknown[])[3]).toBe(0);
      expect((t[i]!['style'] as { fontSize: number[] }).fontSize[1]).toBeGreaterThanOrEqual(28);
    }
    expect(tick(t[3]!) - tick(t[2]!)).toBeGreaterThan(tick(t[2]!) - tick(t[1]!));
    expect(s.durationTicks).toBeGreaterThan(tick(t[3]!));
    expect(s.events.filter((e) => e.op === 'REVEAL')).toHaveLength(4);
  });

  it('theoryScene refuses lines that would run off the board instead of shrinking them', () => {
    expect(() => theoryScene('t', 'Too much', Array.from({ length: 14 }, (_, i) => `Line ${i}`))).toThrow(/split them over two/);
  });

  it('titleScene centres a title and sits clear of the bottom of the board', () => {
    const t = texts(titleScene('x', 'How a motor drives a workstation', 'One motor').events as Ev[]);
    expect(t.every((e) => (e['geom'] as unknown[])[3] === 1 && y(e) < 720 * 0.75)).toBe(true);
    expect((t[0]!['style'] as { fontSize: number[] }).fontSize[1]).toBe(PRESENT_TEXT.title);
  });

  it('sidePanel fills the right half, reveals lines in order and hides everything at hideTick', () => {
    const p = sidePanel('p', 50, 'Try it', ['Motor at 60 rpm.', 'Gear speed = 60 ÷ 3'], { hideTick: 150 });
    const rect = p.events.find((e) => e.kind === 'rect') as Ev;
    const [x, , w] = rect['geom'] as number[];
    expect(x).toBe(640);
    expect(x! + w!).toBeGreaterThanOrEqual(1280);
    const t = texts(p.events as Ev[]);
    expect(t.every((e) => (e['geom'] as number[])[0]! > 640)).toBe(true);
    expect(p.endTick).toBeGreaterThan(50);
    const hidden = p.events.filter((e) => e.op === 'SET_VISIBLE' && e['visible'] === false).map((e) => e['id']);
    expect(new Set(hidden)).toEqual(new Set([rect['id'], ...t.map((e) => e['id'])]));
    expect(presentationIssues({ scenes: [scene('s', p.events as Ev[], 200)] })).toEqual([]);
  });

  it('splitViewMove pans sideways at the same distance, and centre returns to the original framing', () => {
    const eye: [number, number, number] = [0, 1, 4], target: [number, number, number] = [0, 1, 0];
    const left = splitViewMove(0, 10, eye, target, 40).params as number[];
    expect(left[1]).toBe(1_000_000);
    expect(left[2]).toBe(4_000_000);
    expect(left[0]).toBe(left[3]);
    expect(left[0]).toBeGreaterThan(0); // camera moves right, so the object sits in the left half
    const back = splitViewMove(0, 10, eye, target, 40, { side: 'centre' }).params as number[];
    expect(back.slice(0, 6)).toEqual([0, 1_000_000, 4_000_000, 0, 1_000_000, 0]);
  });

  it('easeStages steps the speed down in tiling stages', () => {
    const s = easeStages(80, 20, 30, 0);
    expect(s[0]!.fromTick).toBe(80);
    expect(s[s.length - 1]!.toTick).toBe(100);
    for (let i = 1; i < s.length; i++) { expect(s[i]!.fromTick).toBe(s[i - 1]!.toTick); expect(s[i]!.rpm).toBeLessThan(s[i - 1]!.rpm); }
  });
});

describe('presentationIssues', () => {
  const note = (id: string, t: number, yy: number, words = 'One motor drives gears, a belt and the press') =>
    ({ tick: t, op: 'ADD', id, kind: 'diagramText', layer: 6, geom: [60, yy, words, 0], style: { fontSize: [1, 30] } });

  it('flags a long note and a wide card along the bottom of the board', () => {
    const issues = presentationIssues({ scenes: [scene('a', [note('n', 0, 680), { tick: 0, op: 'ADD', id: 'card', kind: 'rect', geom: [40, 600, 1200, 100, 8] }])] });
    expect(issues.map((i) => i.kind).sort()).toEqual(['bottomText', 'bottomText']);
    expect(issues[0]!.message).toMatch(/scene "a" tick 0/);
  });

  it('flags part labels shown while explanation text is visible, and accepts them once the text is hidden', () => {
    const label = { tick: 40, op: 'SPATIAL_LABEL', targetId: 'gear', text: 'Gear', duration: 20 };
    const mixed = presentationIssues({ scenes: [scene('b', [note('n', 0, 100), label])] });
    expect(mixed).toHaveLength(1);
    expect(mixed[0]!.kind).toBe('mixedText');
    const apart = presentationIssues({ scenes: [scene('b', [note('n', 0, 100), { tick: 30, op: 'SET_VISIBLE', id: 'n', visible: false }, label])] });
    expect(apart).toEqual([]);
  });

  it('ignores malformed input', () => {
    expect(presentationIssues(null)).toEqual([]);
    expect(presentationIssues({ scenes: [{ events: 'x' }] })).toEqual([]);
  });
});
