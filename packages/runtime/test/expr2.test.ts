import { describe, expect, it } from 'vitest';
import { evaluateExpression, ExpressionError } from '@vession/runtime';

/**
 * ADR 0048: ops 14 EXP, 15 LN, 16 LOG10. Reference values below are hand-known mathematical
 * constants (not computed with Math.exp in the test), rounded to milli. Tolerance is exact for a
 * single op whose true value is not near a half-milli boundary; compositions state their own slack.
 */
const c = (milli: number) => [0, milli];
const run = (e: unknown, vars: [number, number][] = []) => evaluateExpression(e as never, new Map(vars));

describe('ADR 0048 exp', () => {
  it.each([
    [0, 1000],            // e^0 = 1
    [1000, 2718],         // e = 2.71828
    [-1000, 368],         // 1/e = 0.367879
    [2000, 7389],         // e^2 = 7.389056
    [500, 1649],          // sqrt(e) = 1.648721
    [-5000, 7],           // e^-5 = 0.006738
    [-10_000, 0],         // 4.5e-5 underflows to 0 (defined)
    [10_000, 22_026_466], // e^10 = 22026.4658
    [20_000, 485_165_195_410], // e^20 = 485165195.4097903, the upper bound
  ])('exp(%i milli) = %i milli', (x, want) => {
    expect(run([14, c(x)])).toBe(want);
  });
  it('rejects an operand above 20 and never returns Infinity', () => {
    expect(() => run([14, c(20_001)])).toThrow(ExpressionError);
    expect(() => run([14, c(Number.MAX_SAFE_INTEGER)])).toThrow(/at most 20/);
  });
  it('underflows to zero for a very negative operand', () => {
    expect(run([14, c(-900_000_000)])).toBe(0);
  });
});

describe('ADR 0048 ln and log10', () => {
  it.each([
    [1000, 0],       // ln 1
    [2000, 693],     // ln 2 = 0.693147
    [500, -693],     // ln 0.5
    [10_000, 2303],  // ln 10 = 2.302585
    [100_000, 4605], // ln 100 = 4.60517
    [1, -6908],      // ln 0.001 = -6.907755, the smallest operand
    [2718, 1000],    // ln 2.718 = 0.999896
  ])('ln(%i milli) = %i milli', (x, want) => { expect(run([15, c(x)])).toBe(want); });
  it.each([
    [1000, 0], [10_000, 1000], [100_000, 2000], [1, -3000], [2000, 301], [500, -301], [3000, 477],
  ])('log10(%i milli) = %i milli', (x, want) => { expect(run([16, c(x)])).toBe(want); });
  it('rejects zero, negative and sub-milli operands', () => {
    for (const op of [15, 16]) {
      expect(() => run([op, c(0)])).toThrow(/positive/);
      expect(() => run([op, c(-5)])).toThrow(ExpressionError);
      expect(() => run([op, [5, c(1), c(3000)]])).toThrow(ExpressionError); // 0.333 milli rounds to 0
    }
  });
  it('quantises the operand to integer milli before evaluating (boundary)', () => {
    expect(run([15, [5, c(3), c(2000)]])).toBe(-6215); // 1.5 milli rounds to 2 milli: ln 0.002 = -6.2146
  });
});

describe('ADR 0048 compositions the lessons rely on', () => {
  it('sigmoid 1/(1+exp(-x)) at x = 2, 0 and -2', () => {
    const sigmoid = [5, c(1000), [2, c(1000), [14, [3, c(0), [1, 1]]]]];
    expect(run(sigmoid, [[1, 2000]])).toBe(881);
    expect(run(sigmoid, [[1, 0]])).toBe(500);
    expect(run(sigmoid, [[1, -2000]])).toBe(119);
  });
  it('Gaussian exp(-x^2/2) at x = 1 is 0.6065', () => {
    const gauss = [14, [3, c(0), [5, [4, [1, 1], [1, 1]], c(2000)]]];
    expect(run(gauss, [[1, 1000]])).toBe(607);
  });
  it('pH = -log10[H+] for 0.01 mol/L is 2', () => {
    expect(run([3, c(0), [16, [1, 1]]], [[1, 10]])).toBe(2000);
  });
  it('pow by composition, with the documented milli error (2^3 within 4 milli of 8: ln 2 is quantised to 0.693)', () => {
    const pow = [14, [4, c(3000), [15, c(2000)]]];
    expect(Math.abs(run(pow) - 8000)).toBeLessThanOrEqual(4);
  });
});

describe('ADR 0048 budgets and unchanged behaviour', () => {
  it('keeps the depth cap of 16', () => {
    let ok: unknown = [14, c(0)];
    for (let i = 0; i < 14; i++) ok = [11, ok];
    expect(run(ok)).toBe(1000);
    expect(() => run([11, ok])).toThrow(/limits/);
  });
  it('keeps the node cap of 128', () => {
    const leaf = [14, c(0)]; // 2 nodes
    let tree: unknown = leaf;
    for (let i = 0; i < 12; i++) tree = [10, tree, leaf]; // +3 nodes per step: 2 + 36 = 38 nodes
    expect(run(tree)).toBe(1000);
    const big = [10, [10, [10, leaf, leaf], [10, leaf, leaf]], [10, [10, leaf, leaf], [10, leaf, leaf]]]; // 7 ops + 8 leaves*2 = 23 nodes
    expect(run(big)).toBe(1000);
    // A balanced tree with more than 128 nodes but depth <= 16 must fail on nodes alone.
    const wide = (d: number): unknown => (d === 0 ? leaf : [10, wide(d - 1), wide(d - 1)]);
    expect(() => run(wide(6))).toThrow(/limits/); // 63 ops + 64 leaves * 2 = 191 nodes
  });
  it('leaves ops 0-13 untouched and rejects op 99', () => {
    expect(run([6, c(4000)])).toBe(2000);
    expect(run([13, c(-500), c(2000)])).toBe(1500);
    expect(evaluateExpression([12], new Map(), 4500)).toBe(4500);
    expect(() => run([99, c(0)])).toThrow(/Unknown/);
  });
});
