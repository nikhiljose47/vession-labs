import { describe, expect, it } from 'vitest';
import { Op } from '@vession/protocol';
import { evaluateExpression, ExpressionError, sampleObject, stateAtTick } from '@vession/runtime';
import { arcPoints } from '../src/arc.js';
import { readableMath } from '../src/render/svg.js';
import { pathPolyline, samplePolyline } from '../src/path-motion.js';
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

describe('elliptical arc path command (kind 5, capability path2)', () => {
  const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
  it('a clockwise quarter circle passes through (r cos 45, r sin 45) and ends exactly on the end point', () => {
    const pts = arcPoints([100, 0], 100, 100, 0, false, true, [0, 100], 2);
    near(pts[0]![0], 100 * Math.SQRT1_2); near(pts[0]![1], 100 * Math.SQRT1_2);
    expect(pts[1]).toEqual([0, 100]);
  });
  it('the sweep flag picks the other circle, and the large-arc flag the long way round', () => {
    // From (100,0) to (0,100) with r=100 two circles fit: centres (0,0) and (100,100).
    const ccw = arcPoints([100, 0], 100, 100, 0, false, false, [0, 100], 2); // short arc about (100,100), mid at 225 degrees
    near(ccw[0]![0], 100 - 100 * Math.SQRT1_2); near(ccw[0]![1], 100 - 100 * Math.SQRT1_2);
    const big = arcPoints([100, 0], 100, 100, 0, true, true, [0, 100], 54); // 270 degrees about (100,100), 5 degrees a step
    near(Math.max(...big.map((p) => p[0])), 200, 1); // it reaches the far side of that circle, x = 200
    expect(big.at(-1)).toEqual([0, 100]);
  });
  it('radii too small to reach the end point are scaled up (SVG F.6.6) so the arc still lands on it', () => {
    const pts = arcPoints([0, 0], 10, 10, 0, false, true, [100, 0], 8);
    expect(pts.at(-1)).toEqual([100, 0]);
    near(pts[3]![0], 50); near(pts[3]![1], -50); // scaled to r = 50: a clockwise semicircle peaks 50 above the chord (y is down)
  });
  it('a path follower walks an arc by arc length: the middle of a semicircle of radius 100 is its apex', () => {
    const geom = [[[0, 100, 0], [5, 100, 100, 0, 0, 1, -100, 0]]];
    const mid = samplePolyline(pathPolyline(5, geom as never), 0.5);
    near(mid.x, 0, 1e-6); near(mid.y, 100, 1e-6);
  });
  it('degenerate arcs are safe: same end point adds nothing, a zero radius is a straight line', () => {
    expect(arcPoints([5, 5], 10, 10, 0, false, true, [5, 5], 8)).toEqual([]);
    expect(arcPoints([0, 0], 0, 10, 0, false, true, [7, 9], 8)).toEqual([[7, 9]]);
  });
});

describe('aligned derivations: accessible text', () => {
  const aligned = (rows: string[]) => `\\begin{aligned}\n${rows.join(' \\\\\n')}\n\\end{aligned}`;
  it('reads only the rows already shown, in order', () => {
    const text = readableMath(aligned(['v &= u + at', '\\phantom{t} &\\phantom{= v}']));
    expect(text).toContain('v');
    expect(text).not.toContain(';');
    expect(text).not.toContain('phantom');
  });
  it('joins several shown rows with semicolons and drops the alignment marker', () => {
    const text = readableMath(aligned(['a &= b', 'c &= d']));
    expect(text.split(';').length).toBe(2);
    expect(text).not.toContain('&');
    expect(text).not.toContain('begin');
  });
});
