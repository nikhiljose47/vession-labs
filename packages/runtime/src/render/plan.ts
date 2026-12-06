import { InteractionMode, ObjectType as T, Region, REFLOW_TYPES, rootRegion, TextRole, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { solveAnchors } from '../layout/anchors.js';
import { layoutRegions, LayoutMode } from '../layout/regions.js';
import { reflowFontSizePx, colorToCss, fontFamily } from '../layout/style-css.js';
import { cameraTransform, fitViewBox, type Rect, type Transform } from '../layout/viewport.js';
import { drawOrder } from '../replay.js';
import type { CameraView, SceneObject, SceneState } from '../state.js';
import { sampleObject, revealedText, type SampledObject } from '../motion.js';
import { hookSampleSimulations as sampleSimulations } from '../simulation-hooks.js';
import { rotationPivot, pivotOverride, elementFor, type ElementSpec } from './elements.js';
import { ease, lerp, progress } from '../easing.js';
import { cameraAt } from '../reducer.js';
import { particlesAt } from '../particles.js';
import { particleNode } from './particles.js';
import { hookSpatialPlan } from './spatial-hooks.js';
import type { SpatialViewOffset } from './spatial.js';
import type { SpatialMeshCache } from '../spatial/geometry.js';
import type { GlbModel } from '../spatial/glb.js';

/** One drawable object, in the coordinates of its own viewport or group. */
export interface DiagramNode {
  id: number;
  type: number;
  visible: boolean;
  /** The SVG element for this object, or null for a group and for types drawn by later tasks. */
  element: ElementSpec | null;
  /** Groups only: the transform from the group's own viewBox into its parent's coordinates. */
  localTransform?: Transform;
  /** Per-object translation and scale, sampled at the plan's exact fractional tick. */
  motionTransform?: Transform;
  /** Group rotation, tenths of a degree, about the group's own centre in parent logical coordinates. */
  motionRotation?: { tenths: number; cx: number; cy: number };
  highlight?: { color: string; width: number } | null;
  /**
   * ADR 0044 (amended): an arbitrary clip region, resolved in the PARENT's coordinates. The renderer
   * applies it on a wrapper OUTSIDE the object's motion transform, so a clipped object can slide
   * through a fixed window. Absent for every object without a valid `clipShape`.
   */
  clip?: { id: string; shape: ElementSpec };
  /** Groups only: isolated group alpha in 0..1; absent means fully opaque. */
  opacity?: number;
  revealProgress?: number | null;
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
  /**
   * Semantic text role (ADR 0040), `TextRole.NONE` when the lesson authored none. A role, not a
   * size: the renderer resolves it against the board width through `layout/typography.ts`.
   */
  role: number;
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
  /**
   * True when this scene opted in to role-aware typography (ADR 0040) by authoring at least one
   * semantic text role. The renderer uses it for behaviour that must not reach a pre-0040 lesson.
   */
  roleAware: boolean;
  viewports: DiagramViewport[];
  text: TextBlock[];
  /** Present only in a Pure 3D scene: the labels on screen, in words, for the text-only reading panel. */
  spatialLabels?: string[];
  /** Pure 3D only: layout problems that could not be solved. */
  spatialWarnings?: string[];
}

export interface PlanOptions {
  orientationOverrides?: ReadonlyMap<number, readonly [number, number]>;
  reducedMotion?: boolean;
  /** Container size in CSS pixels. */
  width: number;
  height: number;
  /** The lesson's string table, for text content. */
  strings: readonly string[];
  /**
   * Geometry for an object before anchoring. B03 passes sampled geometry here so animation
   * and morphing feed into anchors, which are applied afterwards (spec 04 section 3).
   */
  geometryOf?: (object: SceneObject, sampled: SampledObject) => CborValue;
  /** Player-owned view overrides are kept outside semantic seek snapshots. */
  cameraOverrides?: ReadonlyMap<number, CameraView | null>;
  /** Object-id to verified, host-created image URL. Lesson data never supplies these URLs. */
  imageUrls?: ReadonlyMap<number, string>;
  /**
   * Total particles the environment layer may draw this frame, across every emitter
   * (ADR 0038). Defaults to `PARTICLE_BUDGET_DEFAULT`; a low tier passes
   * `PARTICLE_BUDGET_LOW_TIER`. Reduced motion draws none at all.
   */
  particleBudget?: number;
  /** Pure 3D only: the learner's temporary turn of the viewpoint, kept outside lesson state and seek snapshots. */
  spatialView?: SpatialViewOffset | null;
  /** Pure 3D only: decoded GLB models by asset index, for the vector picture. */
  spatialModels?: ReadonlyMap<number, GlbModel>;
  /** Pure 3D only: a GPU adapter draws the surfaces, so the plan keeps only names, labels and hit areas. */
  spatialSurfacesHidden?: boolean;
  /** Pure 3D only: built meshes shared across frames, so a spinning gear is not rebuilt sixty times a second. */
  spatialMeshes?: SpatialMeshCache;
}

/**
 * Boxes of the flat objects drawn over a Pure 3D scene, sampled at the tick being drawn so a moving object is avoided
 * where it is now. Conservative: text width is estimated, curves use their control points, rotation is ignored.
 * Equations and reflowable text live in their own region outside the diagram, so no 3D label can cover them.
 */
function overlayBoxes(state: SceneState, strings: readonly string[], samplesFor: (o: SceneObject) => SampledObject): { x0: number; y0: number; x1: number; y1: number }[] {
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const o of state.objects.values()) {
    if (!o.visible || o.parent !== 0 || rootRegion(o.type, o.geom) !== Region.DIAGRAM) continue;
    const sample = samplesFor(o);
    if (sample.opacity <= 0) continue;
    const [dx, dy] = sample.motion.translate;
    const pad = (o.style.width ?? 2) / 2 + 4;
    const add = (x0: number, y0: number, x1: number, y1: number): void => {
      boxes.push({ x0: Math.min(x0, x1) + dx - pad, y0: Math.min(y0, y1) + dy - pad, x1: Math.max(x0, x1) + dx + pad, y1: Math.max(y0, y1) + dy + pad });
    };
    // A box per piece of segment keeps a long diagonal from reserving its whole bounding rectangle.
    const trail = (points: number[][]): void => {
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1] as [number, number], [bx, by] = points[i] as [number, number];
        const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 80)));
        for (let k = 0; k < steps; k++) {
          const u = k / steps, w = (k + 1) / steps;
          add(ax + (bx - ax) * u, ay + (by - ay) * u, ax + (bx - ax) * w, ay + (by - ay) * w);
        }
      }
    };
    const g = sample.geom as number[];
    if (o.type === T.RECT || o.type === T.GROUP || o.type === T.GRAPH) add(g[0]!, g[1]!, g[0]! + g[2]!, g[1]! + g[3]!);
    else if (o.type === T.IMAGE) add(g[1]!, g[2]!, g[1]! + g[3]!, g[2]! + g[4]!);
    else if (o.type === T.CIRCLE || o.type === T.ARC) add(g[0]! - g[2]!, g[1]! - g[2]!, g[0]! + g[2]!, g[1]! + g[2]!);
    else if (o.type === T.ELLIPSE) add(g[0]! - g[2]!, g[1]! - g[3]!, g[0]! + g[2]!, g[1]! + g[3]!);
    else if (o.type === T.LINE || o.type === T.ARROW) trail([[g[0]!, g[1]!], [g[2]!, g[3]!]]);
    else if (o.type === T.POLYGON) {
      const points = (sample.geom as unknown as [number[][]])[0];
      trail([...points, points[0]!]);
    } else if (o.type === T.PATH) {
      const points: number[][] = [];
      for (const command of (sample.geom as unknown as [number[][]])[0]) {
        for (let i = 1; i + 1 < command.length; i += 2) points.push([command[i]!, command[i + 1]!]);
      }
      trail(points);
    } else if (o.type === T.DIAGRAM_TEXT) {
      const width = (strings[g[2]!] ?? '').length * 16;
      const left = g[0]! - (g[3] === 1 ? width / 2 : g[3] === 2 ? width : 0);
      add(left, g[1]! - 28, left + width, g[1]! + 8);
    }
  }
  return boxes;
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
  // A Pure 3D scene draws on the board, even when it has no 2D object at all.
  if (state.spatial && state.spatial.objects.size > 0) occupied.add(Region.DIAGRAM);
  return occupied;
}

/**
 * The pivot one object turns and scales about, in its parent's coordinates. Point-list types
 * answer for themselves (`rotationPivot`); a circle, ellipse, arc or label uses its own origin;
 * everything else, a group included, uses the centre of its x/y/width/height rectangle. The
 * same point feeds the drawn transform and, through the live DOM, hit mapping.
 */
function pivotOf(object: SceneObject, geom: CborValue): { x: number; y: number } {
  const authored = pivotOverride(object.style);
  if (authored) return authored;
  const g = Array.isArray(geom) ? geom : [];
  const at = (i: number) => typeof g[i] === 'number' ? g[i] as number : 0;
  const own = rotationPivot(object.type, geom);
  if (own) return own;
  switch (object.type) {
    case T.CIRCLE: case T.ELLIPSE: case T.ARC: case T.DIAGRAM_TEXT: case T.NUMERIC_LABEL: return { x: at(0), y: at(1) };
    case T.IMAGE: return { x: at(1) + at(3) / 2, y: at(2) + at(4) / 2 };
    default: return { x: at(0) + at(2) / 2, y: at(1) + at(3) / 2 };
  }
}

function buildNode(
  state: SceneState,
  object: SceneObject,
  geometry: (o: SceneObject) => CborValue,
  strings: readonly string[],
  imageUrls: ReadonlyMap<number, string>,
  samplesFor: (o: SceneObject) => SampledObject,
  inheritedHighlight: DiagramNode['highlight'] = null,
): DiagramNode {
  const geom = geometry(object);
  const samples = samplesFor(object);
  // A highlight on a group outlines every descendant that has no highlight of its own, so it is
  // drawn once per element and never stacked.
  const ownHighlight = samples.highlight ? { color: colorToCss(samples.highlight.color), width: samples.highlight.width } : null;
  const node: DiagramNode = { id: object.id, type: object.type, visible: object.visible, element: null, children: [], highlight: ownHighlight ?? inheritedHighlight, revealProgress: samples.revealProgress };
  const scale = samples.motion.scale / 1000;
  const pivot = pivotOf(object, geom);
  if (scale !== 1 || samples.motion.translate[0] !== 0 || samples.motion.translate[1] !== 0) {
    node.motionTransform = { scale, x: samples.motion.translate[0] + pivot.x * (1 - scale), y: samples.motion.translate[1] + pivot.y * (1 - scale) };
  }
  if (object.type === T.GROUP) {
    const turn = samples.motion.rotation ?? object.style.rotation;
    if (turn !== 0) node.motionRotation = { tenths: turn, cx: pivot.x, cy: pivot.y };
    const [x, y, width, height, , viewW, viewH] = (Array.isArray(geom) ? geom : []) as number[];
    node.localTransform = fitViewBox(viewW ?? 1000, viewH ?? 750, { x: x ?? 0, y: y ?? 0, width: width ?? 0, height: height ?? 0 });
    // Group opacity is isolated: the renderer composites the whole group as one layer, so a child's
    // own alpha multiplies with it exactly once and overlapping children do not show through.
    if (samples.opacity !== 1) node.opacity = samples.opacity;
    node.children = drawOrder(state, object.id).map((child) => buildNode(state, child, geometry, strings, imageUrls, samplesFor, node.highlight));
    // Capability clip2: a group is shown through its clip window as one unit, outside its own motion transform.
    const groupClip = clipShapeSpec(state, object, object.style.clipShape ?? 0, geometry, strings, samplesFor);
    if (groupClip) node.clip = { id: `vession-clip-${object.id}`, shape: groupClip };
    return node;
  }
  const style = { ...object.style, opacity: Math.round(samples.opacity * 1000), rotation: samples.motion.rotation ?? object.style.rotation, ...(samples.motion.color ? { color: Uint8Array.from(samples.motion.color) } : {}), ...(samples.motion.fill ? { fill: Uint8Array.from(samples.motion.fill) } : {}) };
  const element = elementFor(object.type, geom, style, strings, imageUrls.get(object.id), samples.motion.orientation);
  if (element && samples.revealProgress !== null && samples.revealProgress !== undefined) {
    element.attrs.pathLength = 1;
    element.attrs['stroke-dasharray'] = '1 1';
    element.attrs['stroke-dashoffset'] = 1 - samples.revealProgress;
    if ('fill' in element.attrs) element.attrs.fill = 'none';
  }
  if (element?.text !== undefined && samples.textRevealProgress !== null) {
    element.text = revealedText(element.text, samples.textRevealProgress);
  }
  node.element = element;
  if (element && style.gradient && style.fill !== null && (samples.revealProgress === null || samples.revealProgress === undefined)) {
    const gradientId = `vession-gradient-${object.id}`;
    const angle = (style.gradientAngle ?? 0) * Math.PI / 1800;
    const radial = style.gradient === 2;
    const gradient: ElementSpec = {
      tag: radial ? 'radialGradient' : 'linearGradient',
      attrs: radial ? { id: gradientId, cx: '50%', cy: '50%', r: '50%' }
        : { id: gradientId, x1: (1 - Math.cos(angle)) / 2, y1: (1 - Math.sin(angle)) / 2,
          x2: (1 + Math.cos(angle)) / 2, y2: (1 + Math.sin(angle)) / 2 },
      children: [
        { tag: 'stop', attrs: { offset: 0, 'stop-color': colorToCss(style.fill) } },
        { tag: 'stop', attrs: { offset: 1, 'stop-color': `#${(style.gradientColor ?? 0).toString(16).padStart(6, '0')}` } },
      ],
    };
    element.attrs.fill = `url(#${gradientId})`;
    node.element = { tag: 'g', attrs: {}, children: [{ tag: 'defs', attrs: {}, children: [gradient] }, element] };
  }
  const clipSpec = node.element ? clipShapeSpec(state, object, style.clipShape ?? 0, geometry, strings, samplesFor) : null;
  // ADR 0044: a valid clip shape wins over the rectangular inset, which is then ignored entirely.
  const insetOnly = !clipSpec && (style.clipInset ?? 0) > 0;
  if (clipSpec) node.clip = { id: `vession-clip-${object.id}`, shape: clipSpec };
  if (node.element && (insetOnly || (style.maskOpacity ?? 1000) !== 1000)) {
    const defs: ElementSpec[] = [];
    const attrs: Record<string, string | number> = {};
    if (insetOnly && style.clipInset) {
      const id = `vession-clip-${object.id}`, inset = style.clipInset / 1000;
      defs.push({ tag: 'clipPath', attrs: { id, clipPathUnits: 'objectBoundingBox' }, children: [
        { tag: 'rect', attrs: { x: inset, y: inset, width: 1 - 2 * inset, height: 1 - 2 * inset } },
      ] });
      attrs['clip-path'] = `url(#${id})`;
    }
    if ((style.maskOpacity ?? 1000) !== 1000) {
      const id = `vession-mask-${object.id}`;
      defs.push({ tag: 'mask', attrs: { id, maskUnits: 'objectBoundingBox', maskContentUnits: 'objectBoundingBox',
        x: 0, y: 0, width: 1, height: 1 }, children: [
        { tag: 'rect', attrs: { x: 0, y: 0, width: 1, height: 1, fill: '#fff', opacity: (style.maskOpacity ?? 1000) / 1000 } },
      ] });
      attrs.mask = `url(#${id})`;
    }
    node.element = { tag: 'g', attrs: {}, children: [ { tag: 'defs', attrs: {}, children: defs },
      { tag: 'g', attrs, children: [node.element] } ] };
  }
  return node;
}

/** Object types a clip shape may be; mirrors the validator (ADR 0044). */
const CLIP_SHAPE_TYPES: readonly number[] = [T.CIRCLE, T.RECT, T.ELLIPSE, T.PATH, T.POLYGON];

/**
 * The drawable region for a clipped object, or null when it is unclipped. The shape is drawn from
 * its own sampled geometry (so a morph or a simulation binding moves the window) in the same
 * parent coordinates as the clipped object. A missing, wrong-typed, itself-clipped or wrong-parent
 * target leaves the object unclipped rather than failing a frame, and the shape
 * cannot recurse.
 */
function clipShapeSpec(state: SceneState, owner: SceneObject, clipId: number, geometry: (o: SceneObject) => CborValue, strings: readonly string[], samplesFor: (o: SceneObject) => SampledObject): ElementSpec | null {
  if (clipId === 0 || clipId === owner.id) return null;
  const shape = state.objects.get(clipId);
  if (!shape || shape.parent !== owner.parent || !CLIP_SHAPE_TYPES.includes(shape.type) || (shape.style.clipShape ?? 0) !== 0) return null;
  // The window follows the shape's own sampled motion too (translate, scale and rotation), so an
  // ANIMATE on the shape moves the window; this is composed here, never applied to the owner.
  const geom = geometry(shape);
  const motion = samplesFor(shape).motion;
  const spec = elementFor(shape.type, geom, { ...shape.style, opacity: 1000, rotation: motion.rotation ?? shape.style.rotation }, strings, undefined, [0, 0]);
  if (!spec) return null;
  const scale = motion.scale / 1000;
  const [tx, ty] = motion.translate;
  let transform = spec.attrs['transform'];
  if (scale !== 1 || tx !== 0 || ty !== 0) {
    const pivot = pivotOf(shape, geom);
    const move = `matrix(${scale} 0 0 ${scale} ${tx + pivot.x * (1 - scale)} ${ty + pivot.y * (1 - scale)})`;
    transform = transform ? `${move} ${transform}` : move;
  }
  const attrs = { ...spec.attrs, fill: '#000', stroke: 'none', ...(transform ? { transform } : {}) };
  return { tag: spec.tag, attrs, ...(spec.children ? { children: spec.children } : {}) };
}

function textBlock(object: SceneObject, geom: CborValue, strings: readonly string[]): TextBlock {
  const [region, order, stringId, role] = (Array.isArray(geom) ? geom : []) as number[];
  const style: ResolvedStyle = object.style;
  return {
    id: object.id,
    region: region ?? Region.CONTENT,
    order: order ?? 0,
    kind: object.type === T.FORMULA ? 'formula' : 'text',
    role: role ?? TextRole.NONE,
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
  // Time-driven simulation output is derived once per plan and never written back (ADR 0036).
  const derivedSimulation = sampleSimulations(state, state.tick);
  const samplesFor = (o: SceneObject) => {
    const result = sampleObject(state, o, state.tick, strings, options.reducedMotion, derivedSimulation);
    const orientation = options.orientationOverrides?.get(o.id);
    if (orientation) result.motion.orientation = [...orientation];
    return result;
  };
  // The host may post-process geometry (e.g. attach a loaded model), but it always starts from this
  // plan's own sample, which already carries the derived simulation output (R01: the player used to
  // re-sample without it and silently dropped every time-driven x/y/size binding).
  const hostGeometry = options.geometryOf;
  const base = hostGeometry ? (o: SceneObject) => hostGeometry(o, samplesFor(o)) : (o: SceneObject) => samplesFor(o).geom;
  // Anchor descriptors refer to the source's displayed position in their shared parent.
  // Sampled geometry alone omits the SVG motion transform (including path following).
  const anchored = solveAnchors(state, base, (object, geom, point) => {
    const sample = samplesFor(object);
    const pivot = pivotOf(object, geom);
    const angle = (sample.motion.rotation ?? object.style.rotation) * Math.PI / 1800;
    const scale = sample.motion.scale / 1000;
    const x = point.x - pivot.x;
    const y = point.y - pivot.y;
    return {
      x: pivot.x + scale * (x * Math.cos(angle) - y * Math.sin(angle)) + sample.motion.translate[0],
      y: pivot.y + scale * (x * Math.sin(angle) + y * Math.cos(angle)) + sample.motion.translate[1],
    };
  });
  const geometry = (o: SceneObject): CborValue => anchored.get(o.id) ?? base(o);

  const roots = drawOrder(state, 0);
  // Role-aware layout is opt-in per scene: one reflow object with a non-zero role turns it on,
  // so a lesson that authors no role keeps exactly the rectangles it had before ADR 0040.
  const roleOf = (o: SceneObject): number => {
    const g = geometry(o);
    return Array.isArray(g) && typeof g[3] === 'number' ? g[3] : TextRole.NONE;
  };
  const roleAware = roots.some((o) => REFLOW_TYPES.includes(o.type) && roleOf(o) !== TextRole.NONE);
  const { regions, wide } = layoutRegions({ width, height, mode: state.layoutMode, occupied: occupiedRegions(state), roleAware });

  const viewports: DiagramViewport[] = [];
  const text: TextBlock[] = [];

  // Pure 3D (capability spatial3d) is a pure function of the scene state and this tick, like everything else here.
  const spatial = state.spatial && state.spatial.objects.size > 0
    ? hookSpatialPlan(state.spatial, {
      width: state.view[0], height: state.view[1], tick: state.tick, strings,
      ...(options.reducedMotion !== undefined ? { reducedMotion: options.reducedMotion } : {}),
      view: options.spatialView ?? null,
      avoid: overlayBoxes(state, strings, samplesFor),
      ...(options.spatialModels ? { models: options.spatialModels } : {}),
      ...(options.spatialMeshes ? { cache: options.spatialMeshes } : {}),
      ...(options.spatialSurfacesHidden ? { surfacesHidden: true } : {}),
      selectable: new Set(state.interactions.filter((i) => i.mode === InteractionMode.TAP_SELECT).map((i) => i.objectId)),
    })
    : null;

  for (const region of VIEWPORT_REGIONS) {
    const rect = regions.get(region);
    if (!rect) continue;
    const members = roots.filter((o) => !REFLOW_TYPES.includes(o.type) && rootRegion(o.type, geometry(o)) === region);
    if (members.length === 0 && region !== Region.DIAGRAM) continue;
    const authoredCamera = state.cameras.get(region);
    let camera: CameraView | null = options.reducedMotion && authoredCamera
      ? { cx: authoredCamera.cx, cy: authoredCamera.cy, zoomPermille: authoredCamera.zoomPermille }
      : cameraAt(state, region, state.tick);
    if (authoredCamera?.follow !== undefined && !options.reducedMotion) {
      // The camera eases from where it was to the followed object's live centre, then tracks it exactly.
      const target = state.objects.get(authoredCamera.follow);
      if (target) {
        const sample = samplesFor(target);
        const pivot = pivotOf(target, geometry(target));
        const p = ease(authoredCamera.easing, progress(authoredCamera.startTick, authoredCamera.durationTicks, state.tick));
        const live = { x: pivot.x + sample.motion.translate[0], y: pivot.y + sample.motion.translate[1] };
        camera = { cx: lerp(authoredCamera.from.cx, live.x, p), cy: lerp(authoredCamera.from.cy, live.y, p), zoomPermille: lerp(authoredCamera.from.zoomPermille, authoredCamera.zoomPermille, p) };
      }
    }
    const cameraOverride = options.cameraOverrides?.get(region);
    if (options.cameraOverrides?.has(region)) camera = cameraOverride
      ? cameraOverride : null;
    viewports.push({
      region,
      rect,
      transform: cameraTransform(state.view[0], state.view[1], rect, camera ? { cx: camera.cx, cy: camera.cy, zoomPermille: camera.zoomPermille } : null),
      nodes: [
        // 2D is a flat overlay, always above 3D, in both renderers (the GPU canvas sits under the SVG).
        ...(region === Region.DIAGRAM && spatial ? spatial.nodes : []),
        ...members.map((o) => buildNode(state, o, geometry, strings, options.imageUrls ?? new Map(), samplesFor)),
      ],
    });
  }

  /*
   * The environment layer (ADR 0038) is derived, never stored: `particlesAt` is a pure function
   * of the emitters in scene state and this plan's tick, so a seek draws the same specks as
   * playback. Each group is drawn on top of its anchor's own viewport.
   */
  for (const group of particlesAt(state, state.tick, { reducedMotion: options.reducedMotion, budget: options.particleBudget })) {
    const anchor = group.anchorId === 0 ? undefined : state.objects.get(group.anchorId);
    const region = anchor ? rootRegion(anchor.type, geometry(anchor)) : Region.DIAGRAM;
    const viewport = viewports.find((v) => v.region === region) ?? viewports.find((v) => v.region === Region.DIAGRAM);
    viewport?.nodes.push(particleNode(group));
  }

  for (const o of roots) {
    if (REFLOW_TYPES.includes(o.type)) {
      const block = textBlock(o, geometry(o), strings);
      const sampled = samplesFor(o);
      if (sampled.textRevealProgress !== null) block.content = revealedText(block.content, sampled.textRevealProgress);
      block.style.opacity = sampled.opacity;
      text.push(block);
    }
  }
  // Within a region: authored order first, then insertion order (spec 04 section 2).
  text.sort((a, b) => a.region - b.region || a.order - b.order || a.id - b.id);

  return { width, height, titleStringId: state.titleStringId, regions, wide, roleAware, viewports, text, ...(spatial ? { spatialLabels: spatial.labels, spatialWarnings: spatial.warnings } : {}) };
}

/*
 * `nodeTransform` was removed in R2-01. It composed only `localTransform`, so once a group
 * could move, scale and turn (ADR 0032) it silently returned the wrong screen transform for
 * anything inside one — half-correct hit mapping, and a `Transform` cannot express a rotation
 * anyway. Nothing called it. Pointer input maps through `getScreenCTM()` of the live DOM
 * instead, so drawing and picking cannot drift apart.
 */

export { LayoutMode };
