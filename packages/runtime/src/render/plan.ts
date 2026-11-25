import { ObjectType as T, Region, REFLOW_TYPES, rootRegion, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { solveAnchors } from '../layout/anchors.js';
import { layoutRegions, LayoutMode } from '../layout/regions.js';
import { reflowFontSizePx, colorToCss, fontFamily } from '../layout/style-css.js';
import { cameraTransform, compose, fitViewBox, type Rect, type Transform } from '../layout/viewport.js';
import { drawOrder } from '../replay.js';
import type { SceneObject, SceneState } from '../state.js';
import { elementFor, type ElementSpec } from './elements.js';

/** One drawable object, in the coordinates of its own viewport or group. */
export interface DiagramNode {
  id: number;
  type: number;
  visible: boolean;
  /** The SVG element for this object, or null for a group and for types drawn by later tasks. */
  element: ElementSpec | null;
  /** Groups only: the transform from the group's own viewBox into its parent's coordinates. */
  localTransform?: Transform;
  children: DiagramNode[];
}

/** A region that holds a fitted diagram: the board itself, or a compare panel. */
export interface DiagramViewport {
  region: number;
  rect: Rect;
  /** Logical scene coordinates to screen pixels, including any camera. */
  transform: Transform;
  nodes: DiagramNode[];
}

/** One reflowable block of HTML text or a formula. */
export interface TextBlock {
  id: number;
  region: number;
  order: number;
  kind: 'text' | 'formula';
  /** Plain text, or LaTeX for a formula, which B07 typesets. */
  content: string;
  visible: boolean;
  style: { fontSizePx: number; fontFamily: string; fontWeight: number; color: string; opacity: number };
}

/**
 * Everything needed to draw one frame: no DOM, no lesson lookups. Building it is pure, so a
 * test can assert exact geometry and a renderer stays a thin applier (spec 04 section 1:
 * "rendering adapters separated from core deterministic scene reducer").
 */
export interface RenderPlan {
  width: number;
  height: number;
  /** The scene's own title; player chrome shows it outside the board. */
  titleStringId: number | null;
  regions: Map<number, Rect>;
  /** True when the diagram and text sit in side-by-side columns. */
  wide: boolean;
  viewports: DiagramViewport[];
  text: TextBlock[];
}

export interface PlanOptions {
  /** Container size in CSS pixels. */
  width: number;
  height: number;
  /** The lesson's string table, for text content. */
  strings: readonly string[];
  /**
   * Geometry for an object before anchoring. B03 passes sampled geometry here so animation
   * and morphing feed into anchors, which are applied afterwards (spec 04 section 3).
   */
  geometryOf?: (object: SceneObject) => CborValue;
}

/** Regions that hold a fitted diagram viewport (spec 04 section 2). */
const VIEWPORT_REGIONS: readonly number[] = [Region.DIAGRAM, Region.COMPARE_LEFT, Region.COMPARE_RIGHT];

/** Which regions hold content, so empty ones take no space. */
function occupiedRegions(state: SceneState): Set<number> {
  const occupied = new Set<number>();
  for (const id of state.rootIds) {
    const o = state.objects.get(id);
    if (o) occupied.add(rootRegion(o.type, o.geom));
  }
  return occupied;
}

/** Build one object's node, recursing into groups. */
function buildNode(
  state: SceneState,
  object: SceneObject,
  geometry: (o: SceneObject) => CborValue,
  strings: readonly string[],
): DiagramNode {
  const geom = geometry(object);
  const node: DiagramNode = { id: object.id, type: object.type, visible: object.visible, element: null, children: [] };
  if (object.type === T.GROUP) {
    const [x, y, width, height, , viewW, viewH] = (Array.isArray(geom) ? geom : []) as number[];
    node.localTransform = fitViewBox(viewW ?? 1000, viewH ?? 750, { x: x ?? 0, y: y ?? 0, width: width ?? 0, height: height ?? 0 });
    node.children = drawOrder(state, object.id).map((child) => buildNode(state, child, geometry, strings));
    return node;
  }
  node.element = elementFor(object.type, geom, object.style, strings);
  return node;
}

function textBlock(object: SceneObject, geom: CborValue, strings: readonly string[]): TextBlock {
  const [region, order, stringId] = (Array.isArray(geom) ? geom : []) as number[];
  const style: ResolvedStyle = object.style;
  return {
    id: object.id,
    region: region ?? Region.CONTENT,
    order: order ?? 0,
    kind: object.type === T.FORMULA ? 'formula' : 'text',
    content: strings[stringId ?? 0] ?? '',
    visible: object.visible,
    style: {
      fontSizePx: reflowFontSizePx(style.fontSize),
      fontFamily: fontFamily(style.fontRole),
      fontWeight: style.fontWeight,
      color: colorToCss(style.color),
      opacity: style.opacity / 1000,
    },
  };
}

/**
 * Project a scene state onto a container size (spec 04 sections 1-2). Anchors are solved
 * first, then regions are laid out, then each viewport region is fitted and its objects are
 * placed. The same state and size always give the same plan.
 */
export function buildRenderPlan(state: SceneState, options: PlanOptions): RenderPlan {
  const { width, height, strings } = options;
  const base = options.geometryOf ?? ((o: SceneObject) => o.geom);
  const anchored = solveAnchors(state, base);
  const geometry = (o: SceneObject): CborValue => anchored.get(o.id) ?? base(o);

  const { regions, wide } = layoutRegions({ width, height, mode: state.layoutMode, occupied: occupiedRegions(state) });

  const viewports: DiagramViewport[] = [];
  const text: TextBlock[] = [];
  const roots = drawOrder(state, 0);

  for (const region of VIEWPORT_REGIONS) {
    const rect = regions.get(region);
    if (!rect) continue;
    const members = roots.filter((o) => !REFLOW_TYPES.includes(o.type) && rootRegion(o.type, geometry(o)) === region);
    if (members.length === 0 && region !== Region.DIAGRAM) continue;
    const camera = state.cameras.get(region);
    viewports.push({
      region,
      rect,
      transform: cameraTransform(state.view[0], state.view[1], rect, camera ? { cx: camera.cx, cy: camera.cy, zoomPermille: camera.zoomPermille } : null),
      nodes: members.map((o) => buildNode(state, o, geometry, strings)),
    });
  }

  for (const o of roots) {
    if (REFLOW_TYPES.includes(o.type)) text.push(textBlock(o, geometry(o), strings));
  }
  // Within a region: authored order first, then insertion order (spec 04 section 2).
  text.sort((a, b) => a.region - b.region || a.order - b.order || a.id - b.id);

  return { width, height, titleStringId: state.titleStringId, regions, wide, viewports, text };
}

/** The screen transform of a group's contents, for hit-testing and pointer input. */
export function nodeTransform(viewport: DiagramViewport, path: readonly number[]): Transform {
  let transform = viewport.transform;
  let nodes = viewport.nodes;
  for (const id of path) {
    const node = nodes.find((x) => x.id === id);
    if (!node) break;
    if (node.localTransform) transform = compose(transform, node.localTransform);
    nodes = node.children;
  }
  return transform;
}

export { LayoutMode };
