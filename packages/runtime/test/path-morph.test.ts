/**
 * H6 acceptance tests: resample into a polyline of N points, morph two
 * topologically-different shapes through a common polyline, flow dots along
 * a chain of connected polylines with phase wrap and continuity.
 */
import { describe, it, expect } from 'vitest';
import {
  pathToPolyline, pathLength, flattenPath, morphPolylines, flowAlongChain,
  MIN_POLYLINE_POINTS, MAX_POLYLINE_POINTS,
  PathMorphError,
  type PathCommand, type Point,
} from '../src/path-morph.js';

const near = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('independent H-B path and flow references', () => {
  it('3-4-5 polyline length and exact arc-length landmarks', () => {
    const p: PathCommand[] = [[0, 0, 0], [1, 3, 0], [1, 3, 4]];
    expect(pathLength(p)).toBe(7);
    const samples = pathToPolyline(p, 8);
    expect(samples).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 },
      { x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }]);
  });
  it('quadratic length agrees with independent integral within the flattening tolerance', () => {
    // x=100t, y=200t(1-t). Integral sqrt(x'²+y'²) dt = 50sqrt5+25asinh2.
    const exact = 50 * Math.sqrt(5) + 25 * Math.asinh(2);
    const length = pathLength([[0, 0, 0], [2, 50, 100, 100, 0]]);
    expect(length).toBeLessThan(exact);
    expect(exact - length).toBeLessThan(0.05);
    const cubic = pathToPolyline([[0, 0, 0], [3, 0, 3, 3, 3, 3, 0]], 17);
    expect(cubic[8]!.x).toBeCloseTo(1.5, 10);
    expect(cubic[8]!.y).toBeCloseTo(2.25, 10);
  });
  it('morph requires matching closure, validates points, preserves exact endpoints and convex bounds', () => {
    const a = [{ x: 1e9, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    const b = [{ x: 1e-9, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(morphPolylines(a, b, 1)).toEqual(b);
    for (const t of [0, 0.01, 0.5, 0.99, 1]) {
      const out = morphPolylines(a, b, t);
      for (let i = 0; i < out.length; i++) {
        expect(out[i]!.x).toBeGreaterThanOrEqual(Math.min(a[i]!.x, b[i]!.x));
        expect(out[i]!.x).toBeLessThanOrEqual(Math.max(a[i]!.x, b[i]!.x));
      }
    }
    expect(() => morphPolylines(a, [...b.slice(0, 3), b[0]!], 0.5)).toThrow(/topology/);
    expect(() => morphPolylines([], [], 0)).toThrow(PathMorphError);
    expect(() => morphPolylines(a, [{ x: NaN, y: 0 }, ...b.slice(1)], 0)).toThrow(PathMorphError);
  });
  it('flow is continuous across a join and closed seam, with exact known spacing', () => {
    const chain = { loop: true, segments: [
      [{ x: 0, y: 0 }, { x: 3, y: 0 }], [{ x: 3, y: 0 }, { x: 3, y: 4 }],
      [{ x: 3, y: 4 }, { x: 0, y: 0 }],
    ] };
    // Perimeter=3+4+5=12. Four particles at distances 0,3,6,9.
    const dots = flowAlongChain(chain, 4);
    near(dots[1]!.x, 3); near(dots[1]!.y, 0);
    near(dots[2]!.x, 3); near(dots[2]!.y, 3);
    near(dots[3]!.x, 1.8); near(dots[3]!.y, 2.4);
    for (const phase of [0.25, 7 / 12, 1]) {
      const before = flowAlongChain(chain, 1, phase - 1e-8)[0]!;
      const after = flowAlongChain(chain, 1, phase + 1e-8)[0]!;
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(3e-7);
    }
    expect(flowAlongChain(chain, 4, -0.25)).toEqual(flowAlongChain(chain, 4, 0.75));
  });
  it('refuses malformed subpaths, disconnected/false loops and excessive work', () => {
    for (const commands of [
      [[0, 0, 0], [0, 10, 0], [1, 20, 0]],
      [[0, 0, 0], [1, 1, 2, 3]],
      [[0, 0, 0], [1, Infinity, 0]],
      [[0, 0, 0], [4], [1, 2, 0]],
    ]) expect(() => flattenPath(commands as PathCommand[])).toThrow(PathMorphError);
    const open = { loop: false, segments: [[{ x: 0, y: 0 }, { x: 1, y: 0 }]] };
    expect(() => flowAlongChain({ ...open, loop: true }, 1)).toThrow(/close/);
    expect(() => flowAlongChain({ ...open, segments: [...open.segments, [{ x: 2, y: 0 }, { x: 3, y: 0 }]] }, 1)).toThrow(/connected/);
    expect(() => flowAlongChain(open, 1e9)).toThrow(PathMorphError);
    expect(() => flattenPath(Array.from({ length: 1025 }, () => [0, 0, 0]))).toThrow(PathMorphError);
    expect(() => flowAlongChain({ ...open, segments: Array.from({ length: 129 }, () => open.segments[0]!) }, 1)).toThrow(PathMorphError);
  });
});

describe('flattenPath', () => {
  it('a square via lines has four unique corners and the expected perimeter', () => {
    const square: PathCommand[] = [
      [0, 0, 0], [1, 10, 0], [1, 10, 10], [1, 0, 10], [4],
    ];
    const { points, cumulative } = flattenPath(square);
    // M (0,0), L (10,0), L (10,10), L (0,10), Z back to (0,0) = 5 points, 4 segments.
    expect(points.length).toBe(5);
    expect(cumulative[cumulative.length - 1]).toBeCloseTo(40, 9);
  });

  it('a path must begin with Move', () => {
    expect(() => flattenPath([[1, 10, 0]])).toThrow(/Move/);
  });

  it('refuses an unknown command kind', () => {
    expect(() => flattenPath([[0, 0, 0], [7, 1, 1]])).toThrow(/unknown path command/);
  });
});

describe('pathToPolyline', () => {
  // A 20x20 square: straightforward arc-length parameterisation.
  const square: PathCommand[] = [[0, 0, 0], [1, 20, 0], [1, 20, 20], [1, 0, 20], [4]];

  it('returns exactly n points', () => {
    const poly = pathToPolyline(square, 16);
    expect(poly.length).toBe(16);
  });

  it('first and last points sit on the path endpoints', () => {
    const poly = pathToPolyline(square, 16);
    near(poly[0]!.x, 0); near(poly[0]!.y, 0);
    // The square is closed; the last sample ends back at (0, 0).
    near(poly[poly.length - 1]!.x, 0, 1e-6);
    near(poly[poly.length - 1]!.y, 0, 1e-6);
  });

  it('samples are roughly evenly spaced by arc length', () => {
    const poly = pathToPolyline(square, 16);
    const total = pathLength(square);
    const expectedStep = total / 15;
    for (let i = 1; i < poly.length; i++) {
      const d = Math.hypot(poly[i]!.x - poly[i - 1]!.x, poly[i]!.y - poly[i - 1]!.y);
      expect(d).toBeLessThan(expectedStep * 1.5);
    }
  });

  it('supports Bézier commands', () => {
    // M 0 0 Q 50 100 100 0: a quadratic arch, nonzero length, samples finite.
    const arch: PathCommand[] = [[0, 0, 0], [2, 50, 100, 100, 0]];
    const poly = pathToPolyline(arch, 32);
    expect(poly.length).toBe(32);
    for (const p of poly) { expect(Number.isFinite(p.x)).toBe(true); expect(Number.isFinite(p.y)).toBe(true); }
    near(poly[0]!.x, 0, 1e-6); near(poly[poly.length - 1]!.x, 100, 1e-6);
  });

  it('rejects out-of-range n', () => {
    expect(() => pathToPolyline(square, MIN_POLYLINE_POINTS - 1)).toThrow(/polyline point count/);
    expect(() => pathToPolyline(square, MAX_POLYLINE_POINTS + 1)).toThrow(/polyline point count/);
    expect(() => pathToPolyline(square, 10.5)).toThrow(/polyline point count/);
  });

  it('rejects a zero-length path', () => {
    const point: PathCommand[] = [[0, 0, 0], [1, 0, 0]]; // M (0,0) L (0,0) — no motion
    expect(() => pathToPolyline(point, 8)).toThrow(/zero length/);
  });
});

describe('morphPolylines — makes topologically-different shapes morphable', () => {
  // A triangle and a square: wire MORPH would refuse (different point counts and
  // commands). Resample both to 32 points, then morph.
  const triangle: PathCommand[] = [[0, 0, 0], [1, 10, 0], [1, 5, 8.66], [4]];
  const square: PathCommand[] = [[0, 0, 0], [1, 10, 0], [1, 10, 10], [1, 0, 10], [4]];
  const N = 32;
  const a = pathToPolyline(triangle, N);
  const b = pathToPolyline(square, N);

  it('t = 0 returns the source shape exactly', () => {
    const r = morphPolylines(a, b, 0);
    for (let i = 0; i < N; i++) { near(r[i]!.x, a[i]!.x); near(r[i]!.y, a[i]!.y); }
  });

  it('t = 1 returns the target shape exactly', () => {
    const r = morphPolylines(a, b, 1);
    for (let i = 0; i < N; i++) { near(r[i]!.x, b[i]!.x); near(r[i]!.y, b[i]!.y); }
  });

  it('t = 0.5 is the midpoint of the two shapes, component-wise', () => {
    const r = morphPolylines(a, b, 0.5);
    for (let i = 0; i < N; i++) {
      near(r[i]!.x, (a[i]!.x + b[i]!.x) / 2);
      near(r[i]!.y, (a[i]!.y + b[i]!.y) / 2);
    }
  });

  it('t outside [0,1] is clamped, no NaN', () => {
    const under = morphPolylines(a, b, -0.5);
    const over = morphPolylines(a, b, 1.5);
    for (let i = 0; i < N; i++) {
      near(under[i]!.x, a[i]!.x);
      near(over[i]!.x, b[i]!.x);
    }
  });

  it('mismatched point counts raise', () => {
    expect(() => morphPolylines(a, b.slice(0, 10), 0.5)).toThrow(/equal point counts/);
  });

  it('round-trip: a polyline morphed with itself at any t is itself', () => {
    const r = morphPolylines(a, a, 0.3);
    for (let i = 0; i < N; i++) { near(r[i]!.x, a[i]!.x); near(r[i]!.y, a[i]!.y); }
  });
});

describe('flowAlongChain — multi-segment flow', () => {
  // Two line segments joined end-to-end, both length 10. Total chain length = 20.
  const seg1: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
  const seg2: Point[] = [{ x: 10, y: 0 }, { x: 10, y: 10 }];
  const chain = { segments: [seg1, seg2], loop: false };

  it('one dot at phase 0 sits at the start of the first segment', () => {
    const dots = flowAlongChain(chain, 1, 0);
    expect(dots.length).toBe(1);
    near(dots[0]!.x, 0); near(dots[0]!.y, 0);
  });

  it('two dots at phase 0: one at start, one at halfway along the chain', () => {
    const dots = flowAlongChain(chain, 2, 0);
    // Halfway = 10 units in = the join between the two segments at (10, 0).
    near(dots[0]!.x, 0); near(dots[0]!.y, 0);
    near(dots[1]!.x, 10); near(dots[1]!.y, 0);
  });

  it('a dot that crosses the segment boundary lands on the second segment', () => {
    // One dot at phase 0.75 along the chain of length 20: 15 units in; first
    // segment is 10 units → 5 units up the second segment → (10, 5).
    const dots = flowAlongChain(chain, 1, 0.75);
    near(dots[0]!.x, 10); near(dots[0]!.y, 5);
  });

  it('phase wraps modulo 1 (phase 1 == phase 0, phase -0.25 == 0.75)', () => {
    const atZero = flowAlongChain(chain, 1, 0);
    const atOne = flowAlongChain(chain, 1, 1);
    const atMinusQuarter = flowAlongChain(chain, 1, -0.25);
    const atThreeQuarters = flowAlongChain(chain, 1, 0.75);
    near(atOne[0]!.x, atZero[0]!.x); near(atOne[0]!.y, atZero[0]!.y);
    near(atMinusQuarter[0]!.x, atThreeQuarters[0]!.x);
    near(atMinusQuarter[0]!.y, atThreeQuarters[0]!.y);
  });

  it('many dots are spaced evenly in arc length around the chain', () => {
    const dots = flowAlongChain(chain, 10, 0);
    // Expected step along the virtual chain line: 20 / 10 = 2 units.
    for (let i = 1; i < dots.length; i++) {
      const gap = Math.hypot(dots[i]!.x - dots[i - 1]!.x, dots[i]!.y - dots[i - 1]!.y);
      expect(gap).toBeGreaterThan(1.9);
      expect(gap).toBeLessThan(2.1);
    }
  });

  it('rejects an empty chain, non-positive count, or zero-length chain', () => {
    expect(() => flowAlongChain({ segments: [], loop: false }, 1, 0)).toThrow(/no segments/);
    expect(() => flowAlongChain(chain, 0, 0)).toThrow(/positive integer/);
    const degenerate = { segments: [[{ x: 0, y: 0 }, { x: 0, y: 0 }]], loop: false };
    expect(() => flowAlongChain(degenerate, 1, 0)).toThrow(/zero total length/);
  });

  it('a single-segment chain reduces to flow along one polyline', () => {
    const dots = flowAlongChain({ segments: [seg1], loop: false }, 3, 0);
    // Total length 10, three dots at k/3 of the way: 0, 10/3, 20/3.
    near(dots[0]!.x, 0); near(dots[0]!.y, 0);
    expect(dots[1]!.x).toBeCloseTo(10 / 3, 6);
    expect(dots[2]!.x).toBeCloseTo(20 / 3, 6);
  });
});
