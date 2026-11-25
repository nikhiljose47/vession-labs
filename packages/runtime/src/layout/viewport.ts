import type { CameraView } from '../state.js';

/**
 * Uniform 2D transforms for mapping logical lesson coordinates onto the screen.
 *
 * Only uniform scale plus translation is ever used: x and y are never scaled separately,
 * so a circle stays a circle on every device (spec 04 section 2, and the <=1% aspect
 * tolerance in its acceptance list).
 */
export interface Transform {
  /** Uniform scale, screen pixels per logical unit. */
  scale: number;
  /** Translation in screen pixels. */
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export const IDENTITY: Transform = Object.freeze({ scale: 1, x: 0, y: 0 });

/** Map a point from logical coordinates to screen coordinates. */
export const apply = (t: Transform, p: Point): Point => ({ x: t.x + t.scale * p.x, y: t.y + t.scale * p.y });

/**
 * Map a screen point back to logical coordinates — the inverse needed for pointer input
 * and dragging (spec 04 section 2). Returns null for a degenerate transform.
 */
export function invert(t: Transform, p: Point): Point | null {
  if (!Number.isFinite(t.scale) || t.scale === 0) return null;
  return { x: (p.x - t.x) / t.scale, y: (p.y - t.y) / t.scale };
}

/** Compose two transforms: `apply(compose(outer, inner), p) === apply(outer, apply(inner, p))`. */
export const compose = (outer: Transform, inner: Transform): Transform => ({
  scale: outer.scale * inner.scale,
  x: outer.x + outer.scale * inner.x,
  y: outer.y + outer.scale * inner.y,
});

/**
 * Fit a logical viewBox into a screen rectangle: `s = min(W/viewW, H/viewH)`, then centre
 * the scaled box in the rectangle (spec 04 section 2).
 */
export function fitViewBox(viewW: number, viewH: number, rect: Rect): Transform {
  if (viewW <= 0 || viewH <= 0 || rect.width <= 0 || rect.height <= 0) return { ...IDENTITY, x: rect.x, y: rect.y };
  const scale = Math.min(rect.width / viewW, rect.height / viewH);
  return {
    scale,
    x: rect.x + (rect.width - scale * viewW) / 2,
    y: rect.y + (rect.height - scale * viewH) / 2,
  };
}

/**
 * The transform for a region's viewport under a camera (spec 02 section 6, spec 04 section 2).
 *
 * The camera is logical, never re-encoded geometry: it keeps the fitted scale and places
 * `(cx, cy)` at the centre of `rect`, magnified by the zoom. With the default camera — the
 * viewBox centre at zoom 1000 — this is exactly `fitViewBox`.
 */
export type { CameraView };

export function cameraTransform(viewW: number, viewH: number, rect: Rect, camera: CameraView | null): Transform {
  const base = fitViewBox(viewW, viewH, rect);
  if (!camera) return base;
  const scale = base.scale * (camera.zoomPermille / 1000);
  return {
    scale,
    x: rect.x + rect.width / 2 - scale * camera.cx,
    y: rect.y + rect.height / 2 - scale * camera.cy,
  };
}

/** The default camera for a viewBox: its centre, unzoomed. */
export const defaultCamera = (viewW: number, viewH: number): CameraView => ({ cx: viewW / 2, cy: viewH / 2, zoomPermille: 1000 });
