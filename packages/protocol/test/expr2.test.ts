import { describe, expect, it } from 'vitest';
import {
  deriveCapabilities, inferExpressionUnit, Op, PROTOCOL_SUPPORT, type CborValue, type IrEvent, type IrLesson,
} from '../src/index.js';
import { circle, errorsOf as errs, ev, hasError as has, oneScene as one } from '@vession/test-fixtures';

/** ADR 0048: validation, units and capability derivation for ops 14-16. */
const sim = (expr: CborValue): IrLesson['simulations'][0] => ({
  id: 1, templateId: 1, descriptionStringId: 0,
  variables: [{ varId: 1, nameStringId: 0, minMilli: 0, maxMilli: 10000, stepMilli: 100, initialMilli: 1000 }],
  bindings: [{ objectId: 1, propertyId: 3, expr }],
});
const lessonWith = (expr: CborValue, caps = ['core2d', 'expr2', 'responsive', 'simulations']) => {
  const l = one([circle(0, 1), ev(1, Op.SIM_START, [1, 0])] as IrEvent[]);
  l.simulations = [sim(expr)];
  l.metadata.requiredCapabilities = caps;
  return l;
};

describe('expression ops 14-16 validation', () => {
  it('accepts well-formed uses', () => {
    for (const e of [[14, [1, 1]], [15, [1, 1]], [16, [1, 1]], [14, [0, 20000]], [15, [0, 1]]]) {
      expect(errs(lessonWith(e as CborValue))).toEqual([]);
    }
  });
  it('rejects wrong arity and unknown ops', () => {
    expect(has(lessonWith([14, [1, 1], [1, 1]]), /operand/)).toBe(true);
    expect(has(lessonWith([14]), /operand/)).toBe(true);
    expect(has(lessonWith([99, [1, 1]]), /unknown expression op/)).toBe(true);
  });
  it('rejects constant operands outside the domain at compile time', () => {
    expect(has(lessonWith([14, [0, 20001]]), /at most 20000/)).toBe(true);
    expect(has(lessonWith([15, [0, 0]]), /positive/)).toBe(true);
    expect(has(lessonWith([16, [0, -3]]), /positive/)).toBe(true);
  });
  it('keeps the depth cap with the new ops', () => {
    let e: CborValue = [1, 1];
    for (let i = 0; i < 20; i++) e = [14, e];
    expect(has(lessonWith(e), /too deep/)).toBe(true);
  });
});

describe('capability expr2', () => {
  it('is in the protocol support set and derived from a binding', () => {
    expect(PROTOCOL_SUPPORT.capabilities).toContain('expr2');
    expect(deriveCapabilities(lessonWith([14, [1, 1]]))).toContain('expr2');
    expect(deriveCapabilities(lessonWith([16, [4, [1, 1], [1, 1]]]))).toContain('expr2');
  });
  it('is derived from a graph plot expression', () => {
    const plot = (expr: CborValue) => ev(0, Op.ADD, [1, 14, 0, 0, [0, 0, 500, 400, -3000, 3000, 0, 1000, 1000, 100, [[2, expr]]], []], 0);
    expect(deriveCapabilities(one([plot([14, [1, 0]])]))).toContain('expr2');
    expect(deriveCapabilities(one([plot([4, [1, 0], [1, 0]])]))).not.toContain('expr2');
  });
  it('is not derived by lessons that use only ops 0-13 (old lessons are unchanged)', () => {
    expect(deriveCapabilities(lessonWith([6, [11, [1, 1]]]))).not.toContain('expr2');
    expect(deriveCapabilities(lessonWith([13, [12], [0, 2000]]))).not.toContain('expr2');
  });
  it('refuses a lesson that uses the ops without declaring expr2', () => {
    expect(errs(lessonWith([14, [1, 1]], ['core2d', 'responsive', 'simulations'])).length).toBeGreaterThan(0);
  });
});

describe('unit inference for ops 14-16', () => {
  const units = new Map<number, 'dimensionless' | 'length-mm'>([[1, 'dimensionless'], [2, 'length-mm']]);
  it('accepts dimensionless operands and yields dimensionless', () => {
    for (const op of [14, 15, 16]) expect(inferExpressionUnit([op, [1, 1]], units)).toEqual({ ok: true, unit: 'dimensionless' });
  });
  it('refuses a dimensional operand', () => {
    for (const op of [14, 15, 16]) expect(inferExpressionUnit([op, [1, 2]], units)).toMatchObject({ ok: false });
  });
});
