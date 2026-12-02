import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, firstDifference, optimize, semanticTimeline } from '@vession/authoring';
import { decodeLessonStrict, encodeLesson } from '@vession/codec';
import { ObjectType as T, Op, validateLesson, type IrEvent, type IrLesson } from '@vession/protocol';
import { circle, createRng, ev, featuresLesson, line, oneScene, randomValidLesson, readGolden } from '@vession/test-fixtures';

const starterText = readFileSync(fileURLToPath(new URL('../../../lessons/templates/concept-demonstration.json', import.meta.url)), 'utf8');
const equivalent = (a: IrLesson, b: IrLesson) => firstDifference(semanticTimeline(a), semanticTimeline(b)) === -1;
const clean = (l: IrLesson) => validateLesson(l); // errors and warnings both
const withEvents = (events: IrEvent[]) => oneScene(events);

describe('the equivalence check is not vacuous: it catches unsafe changes', () => {
  const base = () => withEvents([
    circle(0, 1), line(0, 2),
    ev(5, Op.SET_GEOM, [1, [500, 350, 100]]),
    ev(5, Op.ANIMATE, [2, 4, 500, 10, 0]),
    ev(9, Op.SET_VISIBLE, [1, false]),
  ]);
  const mutate = (f: (l: IrLesson) => void) => { const l = structuredClone(base()); f(l); return l; };
  const events = (l: IrLesson) => l.scenes[0]!.events;

  it('detects a changed geometry value', () => {
    expect(equivalent(base(), mutate((l) => { (events(l)[3]!.fields[1] as number[])[2] = 101; }))).toBe(false);
  });
  it('detects removing an assignment that was visible at an earlier tick', () => {
    expect(equivalent(base(), mutate((l) => { events(l).splice(3, 1); }))).toBe(false);
  });
  it('detects a changed style, including a default made explicit to a different value', () => {
    expect(equivalent(base(), mutate((l) => { events(l)[1] = { ...events(l)[1]!, styleFlags: 0x04, fields: [1, T.CIRCLE, 0, 0, [500, 350, 200], [3]] }; }))).toBe(false);
  });
  it('detects a changed non-state event', () => {
    expect(equivalent(base(), mutate((l) => { events(l)[4]!.fields[3] = 11; }))).toBe(false);
  });
  it('detects changed text, but not renumbered string ids', () => {
    const text = withEvents([ev(0, Op.ADD, [1, T.DIAGRAM_TEXT, 0, 0, [0, 0, 1, 0], []], 0)]);
    const retitled = structuredClone(text);
    retitled.strings[1] = 'changed';
    expect(equivalent(text, retitled)).toBe(false);
    const renumbered = structuredClone(text);
    renumbered.strings = ['hello', 'Title'];
    renumbered.scenes[0]!.events[0]!.fields[0] = 1;
    (renumbered.scenes[0]!.events[1]!.fields[4] as number[])[2] = 0;
    expect(equivalent(text, renumbered)).toBe(true);
  });
  it('treats palette black and custom #000000 as the same colour', () => {
    const a = withEvents([ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [0]], 0x01)]);
    const b = withEvents([ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [Uint8Array.of(0, 0, 0)]], 0x01)]);
    expect(equivalent(a, b)).toBe(true);
  });
});

describe('rule 1: explicit defaults on ADD are dropped', () => {
  it('drops every default property and keeps the rest', () => {
    const allDefaults = [Uint8Array.of(0, 0, 0), null, 2, 1000, 0, [], [0, 0], new Map([[1, 400]])];
    const l = withEvents([
      ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], allDefaults], 0xff),
      ev(0, Op.ADD, [2, T.CIRCLE, 0, 0, [1, 1, 1], [2, 3]], 0x05), // blue, width 3: not defaults
    ]);
    const { lesson, report } = optimize(l);
    const [, a, b] = lesson.scenes[0]!.events;
    expect(a).toMatchObject({ styleFlags: 0, fields: [1, T.CIRCLE, 0, 0, [1, 1, 1], []] });
    expect(b).toMatchObject({ styleFlags: 0x05, fields: [2, T.CIRCLE, 0, 0, [1, 1, 1], [2, 3]] });
    expect(report.styleValuesDropped).toBe(8);
    expect(encodeLesson(lesson).length).toBeLessThan(encodeLesson(l).length);
  });

  it('keeps a black fill, which is not the default (transparent)', () => {
    const l = withEvents([ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [0]], 0x02)]);
    expect(optimize(l).lesson.scenes[0]!.events[1]!.styleFlags).toBe(0x02);
  });

  it('keeps extended alt text while dropping a default font weight', () => {
    const l = withEvents([ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [new Map([[1, 400], [3, 1]])]], 0x80)]);
    const out = optimize(l).lesson.scenes[0]!.events[1]!;
    expect([...(out.fields[5] as [Map<number, number>])[0].entries()]).toEqual([[3, 1]]);
  });

  it('never touches PATCH_STYLE, where an explicit value means "set" rather than "default"', () => {
    const l = withEvents([circle(0, 1), ev(1, Op.PATCH_STYLE, [1, [2]], 0x04)]);
    expect(optimize(l).lesson.scenes[0]!.events[2]).toMatchObject({ styleFlags: 0x04, fields: [1, [2]] });
  });
});

describe('rule 2: superseded same-tick assignments are removed', () => {
  const count = (l: IrLesson, op: number) => l.scenes[0]!.events.filter((e) => e.opcode === op).length;

  it('removes an assignment replaced later in the same tick, across unrelated events', () => {
    const l = withEvents([circle(0, 1), circle(0, 2),
      ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(5, Op.SET_GEOM, [2, [2, 2, 20]]), ev(5, Op.SET_GEOM, [1, [3, 3, 30]])]);
    const { lesson, report } = optimize(l);
    expect(count(lesson, Op.SET_GEOM)).toBe(2);
    expect(report.eventsRemoved).toBe(1);
    expect(lesson.scenes[0]!.events.find((e) => e.opcode === Op.SET_GEOM && e.fields[0] === 1)!.fields[1]).toEqual([3, 3, 30]);
  });

  it.each([
    ['a different tick (the earlier value was on screen)', [ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(6, Op.SET_GEOM, [1, [3, 3, 30]])]],
    ['an ANIMATE that samples start values', [ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(5, Op.ANIMATE, [1, 4, 0, 5, 0]), ev(5, Op.SET_GEOM, [1, [3, 3, 30]])]],
    ['an ANCHOR that reads geometry', [ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(5, Op.ANCHOR, [2, 1, [1, 1, 0, 0, 0]]), ev(5, Op.SET_GEOM, [1, [3, 3, 30]])]],
    ['another event naming the object', [ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(5, Op.SET_VISIBLE, [1, true]), ev(5, Op.SET_GEOM, [1, [3, 3, 30]])]],
  ])('keeps both assignments across %s', (_why, events) => {
    const l = withEvents([circle(0, 1), circle(0, 2), ...(events as IrEvent[])]);
    expect(count(optimize(l).lesson, Op.SET_GEOM)).toBe(2);
  });

  it('folds two PATCH_STYLEs, keeping later values and explicit resets', () => {
    const l = withEvents([circle(0, 1), ev(5, Op.PATCH_STYLE, [1, [2, 3]], 0x05), ev(5, Op.PATCH_STYLE, [1, [null, 900]], 0x0c)]);
    const { lesson, report } = optimize(l);
    const patches = lesson.scenes[0]!.events.filter((e) => e.opcode === Op.PATCH_STYLE);
    expect(patches).toEqual([{ tick: 5, opcode: Op.PATCH_STYLE, styleFlags: 0x0d, fields: [1, [2, null, 900]] }]);
    expect(report.patchesMerged).toBe(1);
  });

  it('does not fold PATCH_STYLEs that both set extended (the spec leaves that merge undefined)', () => {
    const ext = (m: [number, number][]) => [new Map(m)];
    const l = withEvents([circle(0, 1), ev(5, Op.PATCH_STYLE, [1, ext([[1, 700]])], 0x80), ev(5, Op.PATCH_STYLE, [1, ext([[4, 1]])], 0x80)]);
    expect(count(optimize(l).lesson, Op.PATCH_STYLE)).toBe(2);
  });

  it('removes a superseded SET_TEXT, drops its now-unused string and renumbers the rest', () => {
    const l = withEvents([ev(0, Op.ADD, [1, T.REFLOW_TEXT, 0, 0, [2, 0, 1], []], 0), ev(5, Op.SET_TEXT, [1, 2]), ev(5, Op.SET_TEXT, [1, 3])]);
    l.strings = ['Title', 'first', 'never shown', 'final'];
    const { lesson, report } = optimize(l);
    expect(lesson.strings).toEqual(['Title', 'first', 'final']);
    expect(report.stringsRemoved).toBe(1);
    expect(lesson.scenes[0]!.events.find((e) => e.opcode === Op.SET_TEXT)!.fields).toEqual([1, 2]);
    expect(clean(lesson)).toEqual([]);
  });
});

describe('optimizing real lessons', () => {
  it('keeps the features golden valid, equivalent and decodable', () => {
    const { lesson } = optimize(featuresLesson());
    expect(clean(lesson)).toEqual([]);
    expect(decodeLessonStrict(encodeLesson(lesson))).toEqual(lesson);
    expect(equivalent(featuresLesson(), lesson)).toBe(true);
  });

  it('is idempotent', () => {
    const once = optimize(decodeLessonStrict(readGolden('features'))).lesson;
    expect(encodeLesson(optimize(once).lesson)).toEqual(encodeLesson(once));
  });

  it('is opt-in: a plain compile is unchanged, and compile reports savings when asked', () => {
    const plain = compile(starterText);
    const optimized = compile(starterText, { optimize: true });
    expect(plain.optimization).toBeUndefined();
    expect(optimized.diagnostics).toEqual([]);
    expect(optimized.optimization).toMatchObject({ bytesBefore: plain.bytes!.length, bytesAfter: optimized.bytes!.length });
    expect(optimized.bytes!.length).toBeLessThanOrEqual(plain.bytes!.length);
  });
});

describe('property: optimization preserves meaning on 300 generated lessons with injected redundancy', () => {
  it('stays valid, equivalent, no larger, and idempotent', () => {
    let totalSaved = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = createRng(seed);
      const l = randomValidLesson(rng);
      // Inject redundancy the optimizer may remove: an earlier same-tick SET_GEOM before each SET_GEOM,
      // and explicit default styles on some ADDs.
      for (const scene of l.scenes) {
        const out: IrEvent[] = [];
        for (const e of scene.events) {
          if (e.opcode === Op.SET_GEOM && rng.chance(0.7)) out.push({ ...e, fields: [e.fields[0]!, structuredClone(e.fields[1]!)] });
          if (e.opcode === Op.ADD && e.styleFlags === 0 && rng.chance(0.5)) { out.push({ ...e, styleFlags: 0x0c, fields: [...e.fields.slice(0, 5), [2, 1000]] }); continue; }
          out.push(e);
        }
        scene.events = out;
      }
      expect(validateLesson(l).filter((d) => d.severity === 'error'), `seed ${seed}`).toEqual([]);
      const { lesson } = optimize(l);
      expect(validateLesson(lesson).filter((d) => d.severity === 'error'), `seed ${seed}`).toEqual([]);
      expect(equivalent(l, lesson), `seed ${seed}`).toBe(true);
      const before = encodeLesson(l).length;
      const after = encodeLesson(lesson).length;
      expect(after, `seed ${seed}`).toBeLessThanOrEqual(before);
      totalSaved += before - after;
      expect(encodeLesson(optimize(lesson).lesson), `seed ${seed}`).toEqual(encodeLesson(lesson));
    }
    expect(totalSaved).toBeGreaterThan(0);
  });
});
