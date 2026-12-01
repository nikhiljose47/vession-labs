import { describe, expect, it } from 'vitest';
import { evaluateExpression, ExpressionError } from '@vession/runtime';

describe('C01 bounded expression evaluation', () => {
  const vars = new Map([[1, 2500]]);
  it('evaluates fixed-point arithmetic and rounds to milli units', () => {
    expect(evaluateExpression([2, [1, 1], [0, 125]], vars)).toBe(2625);
    expect(evaluateExpression([4, [1, 1], [0, 2000]], vars)).toBe(5000);
    expect(evaluateExpression([5, [1, 1], [0, 2000]], vars)).toBe(1250);
  });
  it('evaluates square root, degree trig, min, max and abs', () => {
    expect(evaluateExpression([6, [0, 4000]], vars)).toBe(2000);
    expect(evaluateExpression([7, [0, 90000]], vars)).toBe(1000);
    expect(evaluateExpression([8, [0, 0]], vars)).toBe(1000);
    expect(evaluateExpression([9, [1, 1], [0, 3000]], vars)).toBe(2500);
    expect(evaluateExpression([10, [1, 1], [0, 3000]], vars)).toBe(3000);
    expect(evaluateExpression([11, [0, -2500]], vars)).toBe(2500);
  });
  it('rejects undefined variables, invalid domains, unknown ops and overlarge trees', () => {
    expect(() => evaluateExpression([1, 5], vars)).toThrow(ExpressionError);
    expect(() => evaluateExpression([5, [0, 1000], [0, 0]], vars)).toThrow(/zero/);
    expect(() => evaluateExpression([6, [0, -1]], vars)).toThrow(/nonnegative/);
    expect(() => evaluateExpression([14], vars)).toThrow(/Unknown/);
    // Op 12 exists since ADR 0036 but is an error wherever no scene clock was supplied.
    expect(() => evaluateExpression([12], vars)).toThrow(/Scene time is not available/);
    let deep: unknown = [0, 1];
    for (let i = 0; i < 17; i++) deep = [11, deep];
    expect(() => evaluateExpression(deep as never, vars)).toThrow(/limits/);
  });
});
