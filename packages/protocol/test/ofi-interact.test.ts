import { describe, expect, it } from 'vitest';
import {
  deriveCapabilities, decodeEventPayload, encodeEventPayload, InteractionMode, Op,
  type IrEvent, type IrLesson,
} from '@vession/protocol';
import { circle, ev, errorsOf, hasError, isValid, line, oneScene } from '@vession/test-fixtures';

/**
 * H02: the INTERACT descriptor survives a byte round trip, the validator refuses malformed or
 * impossible interactions before anything executes, and a lesson without interactions is untouched.
 */

/** A valid INTERACT over object 1. `over` replaces individual wire fields by index. */
const interact = (tick: number, over: Partial<Record<number, unknown>> = {}): IrEvent => {
  const fields: unknown[] = [1, InteractionMode.TAP_SELECT, 1, 0, 0, 0, 0, [], 0, 0];
  for (const [index, value] of Object.entries(over)) fields[Number(index)] = value;
  return ev(tick, Op.INTERACT, fields as never);
};

/** One scene with the capability declared, as a compiled lesson always has it. */
const withInteraction = (events: IrEvent[]): IrLesson => {
  const l = oneScene(events);
  l.metadata.requiredCapabilities = [...l.metadata.requiredCapabilities, 'interaction'].sort();
  return l;
};

/** One scene: a circle at tick 0, then the interaction. */
const lesson = (over: Partial<Record<number, unknown>> = {}, tick = 1): IrLesson =>
  withInteraction([circle(0, 1), interact(tick, over)]);

describe('H02 INTERACT wire round trip', () => {
  it('preserves every field exactly', () => {
    const fields = [7, InteractionMode.DRAG_DROP, 3, 4, 2, 9, 25, [-10, -20, 30, 40], 5, 6];
    const decoded = decodeEventPayload(Op.INTERACT, encodeEventPayload({ opcode: Op.INTERACT, fields: fields as never }));
    expect(decoded.fields).toEqual(fields);
    expect(decoded.styleFlags).toBeUndefined();
  });

  it('refuses a payload with the wrong number of fields rather than guessing', () => {
    expect(() => encodeEventPayload({ opcode: Op.INTERACT, fields: [1, 1, 1] })).toThrow(/needs 10 fields/);
  });

  it('derives the interaction capability only when INTERACT is used', () => {
    expect(deriveCapabilities(lesson())).toContain('interaction');
    expect(deriveCapabilities(oneScene([circle(0, 1)]))).not.toContain('interaction');
  });
});

describe('H02 INTERACT validation', () => {
  it('accepts a well-formed interaction in each mode', () => {
    expect(isValid(lesson())).toBe(true);
    expect(isValid(lesson({ 1: InteractionMode.TAP_REVEAL }))).toBe(true);
    expect(isValid(lesson({ 1: InteractionMode.DRAG_MOVE, 7: [0, 0, 900, 700] }))).toBe(true);
    expect(isValid(withInteraction([circle(0, 1), circle(0, 2), interact(1, { 1: InteractionMode.DRAG_DROP, 3: 2, 6: 20 })]))).toBe(true);
  });

  it('rejects an unknown object and an unknown drop target', () => {
    expect(hasError(lesson({ 2: 99 }), /unknown object/)).toBe(true);
    expect(hasError(lesson({ 1: InteractionMode.DRAG_DROP, 3: 99 }), /DRAG_DROP needs an existing target/)).toBe(true);
  });

  it('rejects a drop target that is the dragged object itself', () => {
    expect(hasError(lesson({ 1: InteractionMode.DRAG_DROP, 3: 1 }), /must differ/)).toBe(true);
  });

  it('rejects an illegal mode and a duplicate interaction id in one scene', () => {
    expect(hasError(lesson({ 1: 9 }), /mode must be 1\.\.8/)).toBe(true);
    expect(hasError(withInteraction([circle(0, 1), interact(1), interact(2)]), /duplicate interaction id/)).toBe(true);
  });

  it('rejects non-finite, unordered or wrongly-typed bounds', () => {
    expect(hasError(lesson({ 1: InteractionMode.DRAG_MOVE, 7: [0, 0, Number.NaN, 10] }), /finite coordinates/)).toBe(true);
    expect(hasError(lesson({ 1: InteractionMode.DRAG_MOVE, 7: [100, 0, 10, 50] }), /min <= max/)).toBe(true);
    expect(hasError(lesson({ 7: 5 }), /bounds must be/)).toBe(true);
  });

  it('rejects a negative snap radius, and a snap or bounds on a mode that cannot use them', () => {
    expect(hasError(lesson({ 6: -1 }), /snap radius must be/)).toBe(true);
    expect(hasError(lesson({ 6: 10 }), /snap applies only to DRAG_DROP, CHORD_DRAG, ROTATE_SOLID and DRAG_PARAM/)).toBe(true);
    expect(hasError(lesson({ 7: [0, 0, 10, 10] }), /bounds apply only to DRAG_MOVE and DRAG_PARAM/)).toBe(true);
  });

  it('rejects an out-of-range string reference and impossible flags', () => {
    expect(hasError(lesson({ 4: 999 }), /string id 999 out of range/)).toBe(true);
    expect(hasError(lesson({ 5: 6 }), /invalid interaction flags/)).toBe(true); // axis 3 is not a value
    expect(hasError(lesson({ 5: 2 }), /axis applies only to DRAG_MOVE/)).toBe(true);
  });

  it('reports an interaction on an object that was deleted before the cue', () => {
    expect(hasError(withInteraction([circle(0, 1), ev(1, Op.DELETE, [1]), interact(2)]), /was deleted/)).toBe(true);
  });

  it('leaves a lesson with no interactions completely unaffected', () => {
    const passive = oneScene([circle(0, 1), ev(1, Op.HIGHLIGHT, [1, 0, 4, 10])]);
    expect(errorsOf(passive)).toEqual([]);
    expect(deriveCapabilities(passive)).not.toContain('interaction');
  });
});

describe('ADR 0031 built-in bindings', () => {
  const chord = (over: Partial<Record<number, unknown>> = {}): IrLesson =>
    withInteraction([circle(0, 1), line(0, 2), interact(1, { 1: InteractionMode.CHORD_DRAG, 2: 2, 3: 1, 6: 6, ...over })]);

  it('accepts a chord drag on a line with a circle target and a tolerance', () => {
    expect(isValid(chord())).toBe(true);
  });

  it('requires the chord to be a line, the target a different circle, and a tolerance above zero', () => {
    expect(hasError(chord({ 2: 1, 3: 2 }), /moves a line object/)).toBe(true);
    expect(hasError(chord({ 3: 0 }), /needs an existing target/)).toBe(true);
    expect(hasError(chord({ 3: 2 }), /must differ/)).toBe(true);
    expect(hasError(chord({ 6: 0 }), /needs a snap tolerance above 0/)).toBe(true);
  });

  it('accepts ROTATE_SOLID only on a 3D primitive and never with a target', () => {
    expect(hasError(withInteraction([circle(0, 1), interact(1, { 1: InteractionMode.ROTATE_SOLID })]), /needs a primitive3d object/)).toBe(true);
    expect(hasError(withInteraction([circle(0, 1), circle(0, 2), interact(1, { 1: InteractionMode.ROTATE_SOLID, 3: 2 })]), /only DRAG_DROP, CHORD_DRAG, PICK_FACE and DRAG_PARAM take a target/)).toBe(true);
  });
});
