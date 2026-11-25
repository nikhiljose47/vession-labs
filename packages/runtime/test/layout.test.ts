import { describe, expect, it } from 'vitest';
import { AnchorKind, AnchorTarget, ObjectType as T, Op, Region } from '@vession/protocol';
import {
  anchorPoint, applyAnchor, apply, cameraTransform, compose, fitViewBox, invert, layoutRegions, LayoutMode,
  MIN_COLUMN_WIDTH, solveAnchors, stateAtTick, WIDE_BREAKPOINT,
} from '@vession/runtime';
import { circle, ev, line, oneScene } from '@vession/test-fixtures';

const board = (occupied: number[], width = 1280, height = 800, mode: number = LayoutMode.ADAPTIVE) =>
  layoutRegions({ width, height, mode, occupied: new Set(occupied) });

describe('viewport fitting', () => {
  it('fits uniformly and centres, so a circle never becomes an ellipse', () => {
    // 1000x750 into 1280x800: height binds, s = 800/750.
    const t = fitViewBox(1000, 750, { x: 0, y: 0, width: 1280, height: 800 });
    expect(t.scale).toBeCloseTo(800 / 750, 10);
    expect(t.x).toBeCloseTo((1280 - (800 / 750) * 1000) / 2, 10);
    expect(t.y).toBe(0);
    // One scale for both axes is what keeps the aspect ratio exact.
    const wide = apply(t, { x: 1000, y: 0 });
    const tall = apply(t, { x: 0, y: 750 });
    expect((wide.x - t.x) / 1000).toBeCloseTo((tall.y - t.y) / 750, 12);
  });

  it('inverts for pointer input, round-tripping any point', () => {
    const t = fitViewBox(1000, 750, { x: 40, y: 10, width: 600, height: 400 });
    for (const p of [{ x: 0, y: 0 }, { x: 500, y: 350 }, { x: 1000, y: 750 }]) {
      const back = invert(t, apply(t, p))!;
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
    expect(invert({ scale: 0, x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
  });

  it('composes nested transforms', () => {
    const outer = fitViewBox(1000, 750, { x: 0, y: 0, width: 1000, height: 750 });
    const inner = fitViewBox(100, 100, { x: 200, y: 100, width: 300, height: 300 });
    const p = { x: 50, y: 50 };
    const viaCompose = apply(compose(outer, inner), p);
    const viaSteps = apply(outer, apply(inner, p));
    expect(viaCompose.x).toBeCloseTo(viaSteps.x, 10);
    expect(viaCompose.y).toBeCloseTo(viaSteps.y, 10);
  });

  it('puts the camera centre at the middle of the rect and magnifies by its zoom', () => {
    const rect = { x: 0, y: 0, width: 1000, height: 750 };
    const plain = fitViewBox(1000, 750, rect);
    // The default camera is exactly the plain fit.
    expect(cameraTransform(1000, 750, rect, { cx: 500, cy: 375, zoomPermille: 1000 })).toEqual(plain);
    const zoomed = cameraTransform(1000, 750, rect, { cx: 700, cy: 300, zoomPermille: 2000 });
    expect(zoomed.scale).toBeCloseTo(plain.scale * 2, 10);
    const centre = apply(zoomed, { x: 700, y: 300 });
    expect(centre.x).toBeCloseTo(500, 9);
    expect(centre.y).toBeCloseTo(375, 9);
  });
});

describe('responsive regions (layout profile 0)', () => {
  it('puts diagram and text in columns on a wide screen, roughly 55/45', () => {
    const { regions, wide } = board([Region.DIAGRAM, Region.CONTENT]);
    expect(wide).toBe(true);
    const diagram = regions.get(Region.DIAGRAM)!;
    const content = regions.get(Region.CONTENT)!;
    expect(diagram.x).toBe(0);
    expect(content.x).toBeGreaterThan(diagram.x + diagram.width - 1); // no overlap
    expect(diagram.width / 1280).toBeGreaterThan(0.5);
    expect(diagram.width / 1280).toBeLessThan(0.6);
    expect(diagram.y).toBe(content.y); // side by side
  });

  it('stacks below the breakpoint, diagram first', () => {
    const { regions, wide } = board([Region.DIAGRAM, Region.CONTENT], WIDE_BREAKPOINT - 1, 800);
    expect(wide).toBe(false);
    const diagram = regions.get(Region.DIAGRAM)!;
    const content = regions.get(Region.CONTENT)!;
    expect(diagram.width).toBe(WIDE_BREAKPOINT - 1);
    expect(content.y).toBeGreaterThan(diagram.y + diagram.height - 1);
  });

  it('keeps both columns usably wide at the breakpoint itself', () => {
    const { regions, wide } = board([Region.DIAGRAM, Region.CONTENT], WIDE_BREAKPOINT, 800);
    expect(wide).toBe(true);
    expect(regions.get(Region.DIAGRAM)!.width).toBeGreaterThanOrEqual(MIN_COLUMN_WIDTH);
    expect(regions.get(Region.CONTENT)!.width).toBeGreaterThanOrEqual(MIN_COLUMN_WIDTH);
  });

  it('gives title and caption full-width bands and no space to empty regions', () => {
    const { regions } = board([Region.TITLE, Region.DIAGRAM, Region.CONTENT, Region.CAPTION]);
    expect(regions.get(Region.TITLE)).toMatchObject({ x: 0, y: 0, width: 1280 });
    expect(regions.get(Region.CAPTION)!.width).toBe(1280);
    expect(regions.get(Region.DIAGRAM)!.y).toBeGreaterThan(0);
    expect(regions.has(Region.EXAMPLE)).toBe(false);
  });

  it('splits compare panels side by side when wide and stacked when narrow', () => {
    const wide = board([Region.COMPARE_LEFT, Region.COMPARE_RIGHT]).regions;
    expect(wide.get(Region.COMPARE_LEFT)!.y).toBe(wide.get(Region.COMPARE_RIGHT)!.y);
    const narrow = board([Region.COMPARE_LEFT, Region.COMPARE_RIGHT], 400, 800).regions;
    expect(narrow.get(Region.COMPARE_RIGHT)!.y).toBeGreaterThan(narrow.get(Region.COMPARE_LEFT)!.y);
  });

  it('honours diagram-only and text-only layout modes', () => {
    expect(board([Region.DIAGRAM, Region.CONTENT], 1280, 800, LayoutMode.DIAGRAM_ONLY).regions.has(Region.CONTENT)).toBe(false);
    expect(board([Region.DIAGRAM, Region.CONTENT], 1280, 800, LayoutMode.TEXT_ONLY).regions.has(Region.DIAGRAM)).toBe(false);
  });
});

describe('anchor points', () => {
  it('finds the centre, endpoints and midpoint of a line', () => {
    const geom = [100, 200, 300, 400];
    expect(anchorPoint(T.LINE, geom, AnchorKind.START, 0)).toEqual({ x: 100, y: 200 });
    expect(anchorPoint(T.LINE, geom, AnchorKind.END, 0)).toEqual({ x: 300, y: 400 });
    expect(anchorPoint(T.LINE, geom, AnchorKind.MIDPOINT, 0)).toEqual({ x: 200, y: 300 });
  });

  it('finds a point on a circle edge, with y growing downward', () => {
    const geom = [500, 350, 200];
    expect(anchorPoint(T.CIRCLE, geom, AnchorKind.CENTER, 0)).toEqual({ x: 500, y: 350 });
    const right = anchorPoint(T.CIRCLE, geom, AnchorKind.CIRCLE_EDGE, 0)!;
    expect([right.x, right.y]).toEqual([700, 350]);
    const down = anchorPoint(T.CIRCLE, geom, AnchorKind.CIRCLE_EDGE, 900)!; // 90 degrees
    expect(down.x).toBeCloseTo(500, 9);
    expect(down.y).toBeCloseTo(550, 9); // clockwise in screen coordinates
  });
});

describe('applying anchors', () => {
  it('moves a label to the anchor point plus its offset', () => {
    const moved = applyAnchor(T.DIAGRAM_TEXT, [0, 0, 5, 1], AnchorTarget.POSITION, { x: 500, y: 230 }, 0, -25);
    expect(moved).toEqual([500, 205, 5, 1]);
  });

  it('keeps a rectangle\'s size, centring it on the anchor', () => {
    expect(applyAnchor(T.RECT, [0, 0, 100, 50, 0], AnchorTarget.POSITION, { x: 200, y: 100 }, 0, 0)).toEqual([150, 75, 100, 50, 0]);
  });

  it('translates a line rather than distorting it, and sets one endpoint when asked', () => {
    expect(applyAnchor(T.LINE, [0, 0, 100, 0], AnchorTarget.POSITION, { x: 50, y: 50 }, 0, 0)).toEqual([0, 50, 100, 50]);
    expect(applyAnchor(T.LINE, [0, 0, 100, 0], AnchorTarget.LINE_END, { x: 20, y: 30 }, 0, 0)).toEqual([0, 0, 20, 30]);
  });
});

describe('the anchor solver', () => {
  it('keeps the circle starter\'s chord label attached to the chord midpoint', () => {
    const lesson = oneScene([
      ev(0, Op.ADD, [1, T.LINE, 0, 0, [340, 230, 660, 230], []], 0),
      ev(0, Op.ADD, [2, T.DIAGRAM_TEXT, 0, 0, [0, 0, 1, 1], []], 0),
      ev(1, Op.ANCHOR, [2, AnchorTarget.POSITION, [1, AnchorKind.MIDPOINT, 0, 0, -25]]),
      ev(2, Op.SET_GEOM, [1, [300, 400, 700, 400]]), // move the chord; the label follows
    ]);
    expect(solveAnchors(stateAtTick(lesson, 1, 1)).get(2)).toEqual([500, 205, 1, 1]);
    expect(solveAnchors(stateAtTick(lesson, 1, 2)).get(2)).toEqual([500, 375, 1, 1]);
  });

  it('follows a chain of anchors in dependency order', () => {
    const lesson = oneScene([
      line(0, 1), circle(0, 2), circle(0, 3),
      ev(1, Op.ANCHOR, [2, AnchorTarget.POSITION, [1, AnchorKind.END, 0, 0, 0]]),   // 2 follows line 1's end
      ev(1, Op.ANCHOR, [3, AnchorTarget.POSITION, [2, AnchorKind.CENTER, 0, 10, 0]]), // 3 follows 2
    ]);
    const solved = solveAnchors(stateAtTick(lesson, 1, 1));
    expect(solved.get(2)).toEqual([100, 0, 200]); // line() ends at (100, 0)
    expect(solved.get(3)).toEqual([110, 0, 200]);
  });

  it('uses the geometry a caller supplies, so animation feeds into anchors', () => {
    const lesson = oneScene([
      line(0, 1), circle(0, 2),
      ev(1, Op.ANCHOR, [2, AnchorTarget.POSITION, [1, AnchorKind.END, 0, 0, 0]]),
    ]);
    const state = stateAtTick(lesson, 1, 1);
    const sampled = solveAnchors(state, (o) => (o.id === 1 ? [0, 0, 400, 200] : o.geom));
    expect(sampled.get(2)).toEqual([400, 200, 200]);
  });

  it('returns nothing when a scene has no anchors', () => {
    expect(solveAnchors(stateAtTick(oneScene([circle(0, 1)]), 1, 0)).size).toBe(0);
  });
});
