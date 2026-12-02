import { describe, expect, it } from 'vitest';
import { evaluateExpression, ExpressionError } from '@vession/runtime';
import { inferExpressionUnit, type Unit } from '@vession/protocol';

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
    expect(() => evaluateExpression([99], vars)).toThrow(/Unknown/); // 14-16 are ADR 0048; 20 are ADR 0048 extensions; 99 is unknown
    // Op 12 exists since ADR 0036 but is an error wherever no scene clock was supplied.
    expect(() => evaluateExpression([12], vars)).toThrow(/Scene time is not available/);
    let deep: unknown = [0, 1];
    for (let i = 0; i < 17; i++) deep = [11, deep];
    expect(() => evaluateExpression(deep as never, vars)).toThrow(/limits/);
  });
  it('independent dimensional arithmetic round trip under milli evaluation', () => {
    // 1.5 length units / 2 ms = 0.75 length units/ms; multiplying by 2 restores 1.5.
    const units = new Map<number, Unit>([[1, 'length-mm'], [2, 'time-ms'], [3, 'velocity-mm-per-ms']]);
    const values = new Map([[1, 1500], [2, 2000]]);
    const speed = [5, [1, 1], [1, 2]];
    expect(inferExpressionUnit(speed, units)).toEqual({ ok: true, unit: 'velocity-mm-per-ms' });
    expect(evaluateExpression(speed, values)).toBe(750);
    values.set(3, 750);
    expect(inferExpressionUnit([4, [1, 3], [1, 2]], units)).toEqual({ ok: true, unit: 'length-mm' });
    expect(evaluateExpression([4, [1, 3], [1, 2]], values)).toBe(1500);
  });
  it('degree and scene-time annotations agree with the existing evaluator scales', () => {
    expect(inferExpressionUnit([7, [1, 1]], new Map([[1, 'angle-deg']]))).toEqual({ ok: true, unit: 'ratio' });
    expect(evaluateExpression([7, [1, 1]], new Map([[1, 90000]]))).toBe(1000);
    expect(inferExpressionUnit([12], new Map())).toEqual({ ok: true, unit: 'time-ticks' });
    expect(evaluateExpression([12], new Map(), 1234)).toBe(1234); //1.234 ticks=123.4 ms
    expect(() => evaluateExpression([1, 1], new Map([[1, NaN]]))).toThrow(ExpressionError);
    expect(() => evaluateExpression([2, [0, Number.MAX_SAFE_INTEGER], [0, 1]], new Map())).toThrow(ExpressionError);
  });
});
