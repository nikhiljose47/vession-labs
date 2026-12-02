import { describe, expect, it } from 'vitest';
import { Op } from '@vession/protocol';
import { evaluateExpression, ExpressionError, sampleObject, stateAtTick } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

const run = (e: unknown) => evaluateExpression(e as never, new Map());
const c = (milli: number) => [0, milli];

describe('operators 17-20 (asin, acos, atan, pow)', () => {
  it.each([
    [17, 500, 30_000], [17, 1000, 90_000], [18, 500, 60_000], [18, -1000, 180_000], [19, 1000, 45_000],
  ])('op %i of %i milli = %i milli degrees', (op, x, want) => { expect(run([op, c(x)])).toBe(want); });
  it('pow 2^3 = 8 and 4^0.5 = 2', () => {
    expect(run([20, c(2000), c(3000)])).toBe(8000);
    expect(run([20, c(4000), c(500)])).toBe(2000);
  });
  it('refuses out-of-domain operands', () => {
    expect(() => run([17, c(1001)])).toThrow(ExpressionError);
    expect(() => run([18, c(-1001)])).toThrow(ExpressionError);
    expect(() => run([20, c(-1000), c(2000)])).toThrow(ExpressionError);
    expect(() => run([20, c(0), c(0)])).toThrow(ExpressionError);
  });
});

describe('colour and fill-colour tween (properties 6 and 7)', () => {
  const build = (property: number, to: number | number[]) => oneScene([circle(0, 1), ev(0, Op.ANIMATE, [1, property, to, 10, 0])]);
  const rgbAt = (lesson: ReturnType<typeof build>, tick: number, key: 'color' | 'fill') => {
    const state = stateAtTick(lesson, 1, tick);
    return sampleObject(state, state.objects.get(1)!, tick, lesson.strings).motion[key];
  };
  it('interpolates stroke colour from the palette to an RGB target, exactly at the midpoint', () => {
    const lesson = build(6, [255, 255, 255]);          // black stroke -> white
    expect(rgbAt(lesson, 5, 'color')).toEqual([128, 128, 128]); // 127.5 rounds up
    expect(rgbAt(lesson, 10, 'color')).toEqual([255, 255, 255]);
  });
  it('accepts a palette index target (3 = red C62828)', () => {
    expect(rgbAt(build(6, 3), 10, 'color')).toEqual([0xc6, 0x28, 0x28]);
  });
  it('fill tween ends on the target; a shape with no fill takes it at once', () => {
    expect(rgbAt(build(7, [0, 128, 0]), 10, 'fill')).toEqual([0, 128, 0]);
    expect(rgbAt(build(7, [0, 128, 0]), 0, 'fill')).toEqual([0, 128, 0]); // circle(0,1) has no fill
  });
});
