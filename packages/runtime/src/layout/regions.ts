import { Region } from '@vession/protocol';
import type { Rect } from './viewport.js';

/** `LAYOUT` modes (spec 02 section 6). */
export const LayoutMode = { ADAPTIVE: 0, DIAGRAM_ONLY: 1, TEXT_ONLY: 2, COMPARE: 3 } as const;

/**
 * The width at which profile 0 switches from a stacked column to side-by-side columns
 * (spec 04 section 2: ">=768 CSS px and adequate space").
 */
export const WIDE_BREAKPOINT = 768;
/** Diagram/content split on wide screens, "roughly 55/45" (spec 04 section 2). */
export const DIAGRAM_FRACTION = 0.55;
/**
 * The narrowest column worth having. At the breakpoint the 55/45 split already leaves both
 * columns above this (768 px gives 422 and 330), so the breakpoint is itself the spec's
 * "adequate space" test; this constant documents the floor those numbers must keep.
 */
export const MIN_COLUMN_WIDTH = 320;
/**
 * Role-aware layout only (ADR 0040). The widest a column of running text is allowed to get
 * before it is centred inside its region: past this a line is too long to track back to the
 * next one (docs/visual/visual-layout-patterns.md). Per-block reading measures are narrower
 * still and come from `layout/typography.ts`.
 */
export const MAX_TEXT_COLUMN = 720;
/**
 * Role-aware layout only. On a narrow screen the diagram and its explanation stack, and the
 * explanation must keep enough room to be read rather than being squeezed under a diagram that
 * took a fixed share of the board.
 */
export const NARROW_DIAGRAM_FRACTION = 0.5;
export const MIN_STACKED_TEXT_HEIGHT = 180;
/** Default heights for the full-width bands, in CSS pixels. */
const TITLE_HEIGHT = 56;
const CAPTION_HEIGHT = 64;
const GUTTER = 16;

export interface LayoutInput {
  /** The host container, in CSS pixels. */
  width: number;
  height: number;
  /** The current `LAYOUT` mode. */
  mode: number;
  /** Which regions actually hold content; empty ones are given no space. */
  occupied: ReadonlySet<number>;
  /**
   * Opt in to the role-aware layout (ADR 0040). The plan sets this when the scene carries at
   * least one reflow object with a non-zero semantic role, so a lesson that authors no role —
   * every lesson written before 0040 — gets byte-for-byte the same rectangles as before.
   */
  roleAware?: boolean;
}

export interface LayoutResult {
  /** Region id -> its rectangle. A region with no content is absent. */
  regions: Map<number, Rect>;
  /** True when the diagram and the text columns are side by side. */
  wide: boolean;
}

const has = (o: ReadonlySet<number>, ...regions: number[]): boolean => regions.some((r) => o.has(r));

/**
 * Lay out the board for layout profile 0 (spec 04 section 2).
 *
 * Title and caption are full-width bands. Between them, the diagram and the text regions
 * share the middle: side by side at >=768 CSS px when both have enough room, otherwise
 * stacked with the diagram on top. Compare mode gives two panels, side by side when wide and
 * stacked when narrow. The board may grow taller than the container and the page scrolls;
 * geometry is never cropped to fit a fixed aspect ratio.
 */
export function layoutRegions(input: LayoutInput): LayoutResult {
  const { width, height, mode, occupied } = input;
  const roleAware = input.roleAware === true;
  const regions = new Map<number, Rect>();

  const compare = mode === LayoutMode.COMPARE || has(occupied, Region.COMPARE_LEFT, Region.COMPARE_RIGHT);
  const wantsDiagram = mode !== LayoutMode.TEXT_ONLY && (occupied.has(Region.DIAGRAM) || (!compare && mode !== LayoutMode.TEXT_ONLY));
  const textRegions = [Region.CONTENT, Region.EXAMPLE].filter((r) => occupied.has(r));
  const wantsText = mode !== LayoutMode.DIAGRAM_ONLY && textRegions.length > 0;

  let top = 0;
  let bottom = height;
  if (occupied.has(Region.TITLE)) {
    regions.set(Region.TITLE, { x: 0, y: 0, width, height: TITLE_HEIGHT });
    top = TITLE_HEIGHT + GUTTER;
  }
  if (occupied.has(Region.CAPTION)) {
    bottom = Math.max(top, height - CAPTION_HEIGHT);
    regions.set(Region.CAPTION, { x: 0, y: bottom, width, height: CAPTION_HEIGHT });
    bottom = Math.max(top, bottom - GUTTER);
  }
  const middle: Rect = { x: 0, y: top, width, height: Math.max(0, bottom - top) };

  if (compare) {
    const [left, right] = splitPanels(middle, width >= WIDE_BREAKPOINT);
    regions.set(Region.COMPARE_LEFT, left);
    regions.set(Region.COMPARE_RIGHT, right);
    return { regions, wide: width >= WIDE_BREAKPOINT };
  }

  if (!wantsText) {
    if (wantsDiagram) regions.set(Region.DIAGRAM, middle);
    return { regions, wide: false };
  }
  if (!wantsDiagram) {
    // Role-aware text-only: centre a bounded column rather than running text edge to edge.
    stackText(regions, roleAware ? centreColumn(middle) : middle, textRegions);
    return { regions, wide: false };
  }

  const diagramWidth = Math.round(width * DIAGRAM_FRACTION);
  const wide = width >= WIDE_BREAKPOINT;

  if (wide) {
    regions.set(Region.DIAGRAM, { x: 0, y: middle.y, width: diagramWidth - GUTTER / 2, height: middle.height });
    const column = { x: diagramWidth + GUTTER / 2, y: middle.y, width: width - diagramWidth - GUTTER / 2, height: middle.height };
    stackText(regions, roleAware ? centreColumn(column) : column, textRegions);
  } else if (roleAware) {
    // Role-aware narrow screens: diagram on top, explanation under it, and the explanation is
    // guaranteed a readable band instead of whatever a fixed 60% share happens to leave.
    const available = Math.max(0, middle.height - GUTTER);
    const diagramHeight = Math.round(Math.min(available * NARROW_DIAGRAM_FRACTION, Math.max(0, available - MIN_STACKED_TEXT_HEIGHT)));
    regions.set(Region.DIAGRAM, { x: 0, y: middle.y, width, height: diagramHeight });
    const textBand = { x: 0, y: middle.y + diagramHeight + GUTTER, width, height: Math.max(0, available - diagramHeight) };
    stackText(regions, centreColumn(textBand), textRegions);
  } else {
    const diagramHeight = Math.round(middle.height * 0.6);
    regions.set(Region.DIAGRAM, { x: 0, y: middle.y, width, height: diagramHeight });
    stackText(regions, { x: 0, y: middle.y + diagramHeight + GUTTER, width, height: Math.max(0, middle.height - diagramHeight - GUTTER) }, textRegions);
  }
  return { regions, wide };
}

/** Bound a rectangle to `MAX_TEXT_COLUMN` and centre it in its own width (role-aware only). */
function centreColumn(rect: Rect): Rect {
  if (rect.width <= MAX_TEXT_COLUMN) return rect;
  return { x: rect.x + Math.round((rect.width - MAX_TEXT_COLUMN) / 2), y: rect.y, width: MAX_TEXT_COLUMN, height: rect.height };
}

/** Share a rectangle between the text regions present, stacked top to bottom. */
function stackText(regions: Map<number, Rect>, rect: Rect, present: readonly number[]): void {
  if (present.length === 0) return;
  const each = (rect.height - GUTTER * (present.length - 1)) / present.length;
  present.forEach((region, i) => {
    regions.set(region, { x: rect.x, y: rect.y + i * (each + GUTTER), width: rect.width, height: Math.max(0, each) });
  });
}

/** Two compare panels: side by side when wide, stacked when narrow (spec 04 section 2). */
function splitPanels(rect: Rect, wide: boolean): [Rect, Rect] {
  if (wide) {
    const each = (rect.width - GUTTER) / 2;
    return [
      { x: rect.x, y: rect.y, width: each, height: rect.height },
      { x: rect.x + each + GUTTER, y: rect.y, width: each, height: rect.height },
    ];
  }
  const each = (rect.height - GUTTER) / 2;
  return [
    { x: rect.x, y: rect.y, width: rect.width, height: each },
    { x: rect.x, y: rect.y + each + GUTTER, width: rect.width, height: each },
  ];
}
