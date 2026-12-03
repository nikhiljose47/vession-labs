import { describe, expect, it } from 'vitest';
import {
  decodeCbor, encodeCbor, LIMITS, ObjectType as T, Op, styleToWire, validateLesson,
  type CborValue, type IrEvent, type IrLesson,
} from '../src/index.js';
import { circle, ev, errorsOf, group, hasError, isValid, lessonOf, oneScene, warningsOf } from '@vession/test-fixtures';

/**
 * Findings from the independent review of A01–A04, each reproduced as a failing test
 * before the fix. Timing tests are regression guards with generous bounds, not benchmarks:
 * before the fixes each of these inputs took several seconds.
 */
const TIME_BOUND_MS = 1500;

function timed<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
}

const mainScene = (events: IrEvent[], extra: Partial<IrLesson> = {}, durationTicks = 9000): IrLesson =>
  lessonOf([{ id: 1, durationTicks, events: [ev(0, Op.SCENE_INIT, [0, 0, 1000, 750]), ...events] }], extra);

describe('validator cost is bounded on adversarial but small inputs', () => {
  it('#1 narration: thousands of valid NARRATE/STOP pairs validate in linear time', () => {
    const narration: IrLesson['narration'] = [];
    const events: IrEvent[] = [];
    for (let t = 0; t < 8999; t++) {
      narration.push({ cueId: t + 1, sceneId: 1, startTick: t, durationTicks: 1, textStringId: 1, audioAssetId: null, offsetTicks: 0 });
      events.push(ev(t, Op.NARRATE, [t + 1]), ev(t, Op.STOP_NARRATION, []));
    }
    const { value, ms } = timed(() => errorsOf(mainScene(events, { narration })));
    expect(value).toEqual([]);
    expect(ms).toBeLessThan(TIME_BOUND_MS); // #1b below is the sharper quadratic detector
  });

  it('#1b narration: a flood of invalid cues is still checked quickly', () => {
    const narration = Array.from({ length: 40_000 }, (_, i) => (
      { cueId: i + 1, sceneId: 1, startTick: 0, durationTicks: 1, textStringId: 1, audioAssetId: null, offsetTicks: 0 }));
    const events = Array.from({ length: 9000 }, () => ev(1, Op.STOP_NARRATION, []));
    const { ms } = timed(() => validateLesson(mainScene(events, { narration })));
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });

  it('#2 anchors: the reviewer\'s input — re-targeting a 2,000-long chain end — is valid and fast', () => {
    const events: IrEvent[] = [];
    for (let id = 1; id <= 2000; id++) events.push(circle(0, id));
    for (let id = 2; id <= 2000; id++) events.push(ev(1, Op.ANCHOR, [id, 1, [id - 1, 1, 0, 0, 0]]));
    for (let k = 0; k < 20_000; k++) events.push(ev(2, Op.ANCHOR, [2000, 1, [k % 2 === 0 ? 1998 : 1999, 1, 0, 0, 0]]));
    const { value, ms } = timed(() => errorsOf(mainScene(events)));
    expect(value).toEqual([]); // a legal lesson must not be rejected by the budget
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });

  it('#2b anchors: a deliberately tangled graph hits the work budget instead of running long', () => {
    // Two 1,000-long chains. Repeatedly re-anchoring chain B's base (which has dependents)
    // onto alternating nodes high in chain A forces a long cycle search every time.
    const events: IrEvent[] = [];
    for (let id = 1; id <= 2000; id++) events.push(circle(0, id));
    for (let id = 2; id <= 1000; id++) events.push(ev(1, Op.ANCHOR, [id, 1, [id - 1, 1, 0, 0, 0]]));
    for (let id = 1002; id <= 2000; id++) events.push(ev(1, Op.ANCHOR, [id, 1, [id - 1, 1, 0, 0, 0]]));
    for (let k = 0; k < 20_000; k++) events.push(ev(2, Op.ANCHOR, [1001, 1, [k % 2 === 0 ? 999 : 1000, 1, 0, 0, 0]]));
    const { value, ms } = timed(() => errorsOf(mainScene(events)));
    expect(value.length).toBeGreaterThan(0);
    expect(value.every((d) => d.code === 'LIMIT_EXCEEDED')).toBe(true);
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });

  it('#2c anchors: self-anchoring is still a cycle', () => {
    expect(hasError(oneScene([circle(0, 1), ev(1, Op.ANCHOR, [1, 1, [1, 1, 0, 0, 0]])]), /anchor cycle/)).toBe(true);
  });

  it('#3a CLEAR does not rescan roots it does not remove', () => {
    const events: IrEvent[] = [];
    for (let id = 1; id <= 1999; id++) events.push(ev(0, Op.ADD, [id, T.REFLOW_TEXT, 0, 0, [1, id, 1], []], 0));
    for (let k = 0; k < 40_000; k++) events.push(ev(1, Op.CLEAR, [1]));
    const { value, ms } = timed(() => errorsOf(mainScene(events)));
    expect(value).toEqual([]);
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });

  it('#3b REPARENT of a wide group is bounded', () => {
    const events: IrEvent[] = [group(0, 1), group(0, 2)];
    for (let id = 3; id <= 2000; id++) events.push(circle(0, id, 2));
    for (let k = 0; k < 40_000; k++) events.push(ev(1, Op.REPARENT, [2, k % 2 === 0 ? 1 : 0, 0]));
    const { value, ms } = timed(() => errorsOf(mainScene(events)));
    expect(value.every((d) => d.code === 'LIMIT_EXCEEDED')).toBe(true);
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });

  it('#3c BRANCH does not rescan its target scene on every event', () => {
    const mainEvents: IrEvent[] = [ev(0, Op.SCENE_INIT, [0, 0, 1000, 750])];
    for (let k = 0; k < 12_000; k++) mainEvents.push(ev(1, Op.QUESTION_SHOW, [1, 1]), ev(1, Op.BRANCH, [1, 2, 1]));
    const branchEvents: IrEvent[] = [ev(0, Op.SCENE_INIT, [0, 0, 1000, 750])];
    for (let k = 0; k < 24_000; k++) branchEvents.push(ev(1, Op.LAYOUT, [0]));
    const l = lessonOf([{ id: 1, durationTicks: 100, events: mainEvents }, { id: 2, durationTicks: 100, events: branchEvents }]);
    l.questions = [{ id: 1, kind: 1, promptStringId: 0, optionStringIds: [0, 1], correct: 0, explanationStringId: 1, conceptStringId: 0 }];
    l.metadata.requiredCapabilities = ['assessment', 'branches', 'core2d', 'responsive'];
    const { value, ms } = timed(() => errorsOf(l));
    expect(value).toEqual([]);
    expect(ms).toBeLessThan(TIME_BOUND_MS);
  });
});

describe('references and semantics', () => {
  it('#4 rejects a dangling extended altStringId, and counts a valid one as used', () => {
    const add = (alt: number) => ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [100, 100, 50], [new Map([[3, alt]])]], 0x80);
    expect(hasError(oneScene([add(999)]), /string id 999/)).toBe(true);
    expect(hasError(oneScene([circle(0, 1), ev(1, Op.PATCH_STYLE, [1, [new Map([[3, 999]])]], 0x80)]), /string id 999/)).toBe(true);
    expect(warningsOf(oneScene([add(1)])).some((d) => d.path === '/strings/1')).toBe(false);
  });

  it('#5 allows restarting a simulation within the one scene that activates it', () => {
    const l = oneScene([circle(0, 1), ev(1, Op.SIM_START, [1, 0]), ev(2, Op.SIM_END, [1, false]), ev(3, Op.SIM_START, [1, 0])]);
    l.simulations = [{
      id: 1, templateId: 1, descriptionStringId: 0,
      variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 10, stepMilli: 1, initialMilli: 0 }],
      bindings: [{ objectId: 1, propertyId: 3, expr: [1, 1] }],
    }];
    l.metadata.requiredCapabilities = ['core2d', 'responsive', 'simulations'];
    expect(errorsOf(l)).toEqual([]);
  });

  it('#6 checks the step grid exactly, even at the edge of the safe-integer range', () => {
    const l = oneScene([circle(0, 1), ev(1, Op.SIM_START, [1, 0])]);
    const max = Number.MAX_SAFE_INTEGER;
    l.simulations = [{
      id: 1, templateId: 1, descriptionStringId: 0,
      variables: [{ varId: 1, nameStringId: 1, minMilli: -max, maxMilli: max, stepMilli: 2, initialMilli: max - 1 }],
      bindings: [{ objectId: 1, propertyId: 3, expr: [1, 1] }],
    }];
    l.metadata.requiredCapabilities = ['core2d', 'responsive', 'simulations'];
    expect(hasError(l, /grid/)).toBe(true);
  });

  it('#7 rejects lone UTF-16 surrogates instead of silently replacing them', () => {
    expect(() => encodeCbor('\uD800')).toThrow(/surrogate/);
    const l = oneScene([]);
    l.strings = ['Title', 'bad \uDC00 text'];
    expect(hasError(l, /surrogate/)).toBe(true);
    expect(() => encodeCbor('pair 😀 ok')).not.toThrow();
  });

  it('#8 allows at most 32 levels of CBOR nesting, counting the empty innermost container', () => {
    // n nested arrays, the innermost empty: the reviewer's exact shape.
    const arrays = (n: number): CborValue => (n === 1 ? [] : [arrays(n - 1)]);
    expect(() => encodeCbor(arrays(32))).not.toThrow();
    expect(() => encodeCbor(arrays(33))).toThrow(/nesting/);
    const bytes = (n: number) => Uint8Array.from([...new Array<number>(n - 1).fill(0x81), 0x80]);
    expect(() => decodeCbor(bytes(32))).not.toThrow();
    expect(() => decodeCbor(bytes(33))).toThrow(/nesting/);
  });

  it('#9 rejects narration cues listed out of order', () => {
    const l = oneScene([ev(0, Op.NARRATE, [2]), ev(5, Op.NARRATE, [1])]);
    l.narration = [
      { cueId: 1, sceneId: 1, startTick: 5, durationTicks: 2, textStringId: 1, audioAssetId: null, offsetTicks: 0 },
      { cueId: 2, sceneId: 1, startTick: 0, durationTicks: 2, textStringId: 1, audioAssetId: null, offsetTicks: 0 },
    ];
    expect(hasError(l, /out of order/)).toBe(true);
  });

  it('#10 rejects a second STOP_NARRATION after the cue was already stopped', () => {
    const l = oneScene([ev(1, Op.NARRATE, [1]), ev(2, Op.STOP_NARRATION, []), ev(3, Op.STOP_NARRATION, [])]);
    l.narration = [{ cueId: 1, sceneId: 1, startTick: 1, durationTicks: 10, textStringId: 1, audioAssetId: null, offsetTicks: 0 }];
    expect(hasError(l, /no active cue/)).toBe(true);
  });

  it('#11 bounds camera centres and anchor offsets to the coordinate range', () => {
    expect(hasError(oneScene([ev(0, Op.CAMERA, [0, 1e12, -1e12, 1000, 0, 0])]), /coordinate|centre/)).toBe(true);
    expect(hasError(oneScene([circle(0, 1), circle(0, 2), ev(1, Op.ANCHOR, [2, 1, [1, 1, 0, 1e12, 0]])]), /offset/)).toBe(true);
  });

  it('#12 refuses to build extended styles from inherited object keys', () => {
    expect(() => styleToWire({ extended: new Map([['toString' as unknown as number, 5]]) }, false)).toThrow();
  });
});

describe('judgment calls from the review', () => {
  it('uses decimal megabytes, as the spec does for "100 KB = 100,000 bytes"', () => {
    expect(LIMITS.maxImageBytes).toBe(5_000_000);
    expect(LIMITS.maxAudioBytes).toBe(10_000_000);
    expect(LIMITS.maxModelBytes).toBe(20_000_000); // raised by ADR 0068
    expect(LIMITS.maxTotalAssetBytes).toBe(60_000_000);
  });

  it('accepts zero-duration ANIMATE, REVEAL and MORPH (only HIGHLIGHT requires >0)', () => {
    const l = oneScene([circle(0, 1), ev(1, Op.ANIMATE, [1, 4, 500, 0, 0]), ev(1, Op.REVEAL, [1, 0, 2]), ev(1, Op.MORPH, [1, [10, 10, 10], 0, 0])]);
    l.metadata.requiredCapabilities = ['core2d', 'morph', 'responsive'];
    expect(errorsOf(l)).toEqual([]);
  });

  it('counts path points per coordinate pair, so cubic curves count three', () => {
    const cubic = Array.from({ length: 4095 }, () => [3, 1, 1, 2, 2, 3, 3]);
    const events = Array.from({ length: 9 }, (_, i) => ev(0, Op.ADD, [i + 1, T.PATH, 0, 0, [[[0, 0, 0], ...cubic]], []], 0));
    // 9 paths x 4,095 cubic segments x 3 points = 110,565 points > 100,000
    expect(hasError(mainScene(events), /total points/)).toBe(true);
  });

  it('never reports a validator crash for these inputs', () => {
    expect(validateLesson(oneScene([])).some((d) => /validator failed/.test(d.message))).toBe(false);
    expect(isValid(oneScene([]))).toBe(true);
  });
});
