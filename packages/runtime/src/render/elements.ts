import { ObjectType as T, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { diagramFontSize, fontFamily, paintOf } from '../layout/style-css.js';
import type { Point } from '../layout/viewport.js';
import { arcPoints } from '../arc.js';
import { evaluateExpression } from '../expr.js';
import { primitive3d } from './primitive3d.js';

/**
 * A declarative description of one SVG element: tag, attributes and optional text or
 * children. Keeping this pure data makes the whole geometry-to-SVG mapping testable without
 * a browser; `svg.ts` only turns these into DOM nodes.
 */
export interface ElementSpec {
  tag: string;
  attrs: Record<string, string | number>;
  text?: string;
  children?: ElementSpec[];
}

const n = (g: CborValue, i: number): number => (Array.isArray(g) && typeof g[i] === 'number' ? g[i] : 0);
const radians = (tenths: number): number => (tenths / 10) * (Math.PI / 180);
/** Trim float noise from computed coordinates while keeping sub-unit precision. */
const round = (v: number): number => Math.round(v * 1000) / 1000;

const TEXT_ANCHORS: readonly string[] = ['start', 'middle', 'end'];

/**
 * The rotation and scale pivot of a point-list object, in its own local coordinates.
 *
 * A line or arrow turns about its **first endpoint**, the tail. A line is a directed segment,
 * and the teaching cases are all hinged at the tail: a radius sweeping about the centre, a
 * clock hand, a ray, a vector. ADR 0032 pivoted them at the midpoint, which swung a radius off
 * its own centre and forced lessons to fake one with a one-degree sector arc; R2-01 replaces
 * that. Scaling follows the same pivot, so a radius grows outward from the centre.
 *
 * A path or polygon has no tail, so it turns about the centre of its point bounding box.
 * Before ADR 0032 both pivoted about the logical origin (0,0), which threw them off the board.
 * Null for every other type, which carries its own pivot in `elementFor`.
 */
/** The author-set pivot (R03), or null when the object type's own pivot applies. */
export function pivotOverride(style: ResolvedStyle): Point | null {
  return typeof style.pivotX === 'number' && typeof style.pivotY === 'number' ? { x: style.pivotX, y: style.pivotY } : null;
}

export function rotationPivot(type: number, geom: CborValue): Point | null {
  const g = Array.isArray(geom) ? geom : [];
  const pts: number[][] = [];
  if (type === T.LINE || type === T.ARROW) return { x: Number(g[0]) || 0, y: Number(g[1]) || 0 };
  if (type === T.POLYGON && Array.isArray(g[0])) {
    for (const q of g[0].slice(0, 4096)) if (Array.isArray(q)) pts.push([Number(q[0]) || 0, Number(q[1]) || 0]);
  } else if (type === T.PATH && Array.isArray(g[0])) {
    let cursor: [number, number] = [0, 0];
    for (const c of g[0].slice(0, 4096)) {
      if (!Array.isArray(c) || c.length < 3) continue;
      if (c[0] === 5) {
        // An arc contributes its sampled outline, so the pivot is the centre of what is drawn, not of its end points.
        const end: [number, number] = [Number(c[6]) || 0, Number(c[7]) || 0];
        for (const q of arcPoints(cursor, Number(c[1]) || 0, Number(c[2]) || 0, Number(c[3]) || 0, c[4] === 1, c[5] === 1, end, 16)) pts.push(q);
        cursor = end; continue;
      }
      for (let i = 1; i + 1 < c.length; i += 2) pts.push([Number(c[i]) || 0, Number(c[i + 1]) || 0]);
      cursor = [Number(c[c.length - 2]) || 0, Number(c[c.length - 1]) || 0];
    }
  } else return null;
  if (pts.length === 0) return { x: 0, y: 0 };
  const xs = pts.map((q) => q[0]!), ys = pts.map((q) => q[1]!);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Path commands (spec 02 section 4): 0 move, 1 line, 2 quadratic, 3 cubic, 4 close. */
const PATH_LETTERS: Readonly<Record<number, string>> = { 0: 'M', 1: 'L', 2: 'Q', 3: 'C', 4: 'Z', 5: 'A' };

export function pathData(commands: CborValue): string {
  if (!Array.isArray(commands)) return '';
  const parts: string[] = [];
  for (const c of commands) {
    if (!Array.isArray(c) || typeof c[0] !== 'number') continue;
    const letter = PATH_LETTERS[c[0]];
    if (letter === undefined) continue;
    // Arc flags (indices 4 and 5) are snapped to 0/1: a morph can interpolate them to a fraction, which SVG rejects.
    const values = c[0] === 5 ? c.map((v, i) => (i === 4 || i === 5 ? (Number(v) >= 0.5 ? 1 : 0) : v)) : c;
    parts.push(c.length > 1 ? `${letter}${values.slice(1).map((v) => round(Number(v) || 0)).join(' ')}` : letter);
  }
  return parts.join(' ');
}

/**
 * Path data for an arc or sector (spec 02 section 4, object kind 12). Angles are tenths of a
 * degree, positive clockwise in screen coordinates. A sweep of a full turn or more is drawn
 * as a closed circle, which a single SVG arc cannot express.
 */
export function arcData(cx: number, cy: number, r: number, startTenths: number, sweepTenths: number, sector: boolean): string {
  const a0 = radians(startTenths);
  const a1 = radians(startTenths + sweepTenths);
  const p0 = { x: round(cx + r * Math.cos(a0)), y: round(cy + r * Math.sin(a0)) };
  if (Math.abs(sweepTenths) >= 3600) {
    // Two half turns make a complete circle; a sector of a full turn is the same disc.
    return `M${round(cx - r)} ${round(cy)} A${r} ${r} 0 1 1 ${round(cx + r)} ${round(cy)} A${r} ${r} 0 1 1 ${round(cx - r)} ${round(cy)} Z`;
  }
  const p1 = { x: round(cx + r * Math.cos(a1)), y: round(cy + r * Math.sin(a1)) };
  const largeArc = Math.abs(sweepTenths) > 1800 ? 1 : 0;
  const sweepFlag = sweepTenths >= 0 ? 1 : 0; // screen y grows downward, so positive sweep is clockwise
  const arc = `A${r} ${r} 0 ${largeArc} ${sweepFlag} ${p1.x} ${p1.y}`;
  return sector ? `M${round(cx)} ${round(cy)} L${p0.x} ${p0.y} ${arc} Z` : `M${p0.x} ${p0.y} ${arc}`;
}

/** The three corners of an arrow head of `size`, pointing from `from` towards `to`. */
export function arrowHead(from: Point, to: Point, size: number): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return `${to.x},${to.y}`;
  const ux = dx / length;
  const uy = dy / length;
  const base = { x: to.x - ux * size, y: to.y - uy * size };
  const half = size * 0.4;
  return [
    `${round(to.x)},${round(to.y)}`,
    `${round(base.x - uy * half)},${round(base.y + ux * half)}`,
    `${round(base.x + uy * half)},${round(base.y - ux * half)}`,
  ].join(' ');
}

/**
 * Format a milli-scaled integer to `decimals` places, rounding halves away from zero.
 *
 * The arithmetic is exact and integer-only: the wire value is already a scaled integer, and
 * `toFixed` would route it through a binary float, where 67.55 is just under the half and
 * rounds down. Falls back to `toFixed` only if the scaled value leaves the safe range,
 * which the coordinate and decimal limits make unreachable for authored lessons.
 */
export function formatMilli(milli: number, decimals: number): string {
  const scale = 10 ** decimals;
  const scaled = Math.abs(milli) * scale;
  if (!Number.isSafeInteger(scaled)) return (milli / 1000).toFixed(decimals);
  const rounded = Math.floor((scaled + 500) / 1000);
  const whole = Math.floor(rounded / scale);
  const sign = milli < 0 && rounded !== 0 ? '-' : '';
  return decimals === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(rounded % scale).padStart(decimals, '0')}`;
}

/** The displayed text of a numeric label: prefix, the milli value at its decimals, suffix. */
export function numericLabelText(geom: CborValue, strings: readonly string[]): string {
  const prefix = strings[n(geom, 4)] ?? '';
  const suffix = strings[n(geom, 5)] ?? '';
  return `${prefix}${formatMilli(n(geom, 2), n(geom, 3))}${suffix}`;
}

/** Object types currently mapped to SVG. */
export const DRAWN_TYPES: readonly number[] = [
  T.CIRCLE, T.LINE, T.RECT, T.ELLIPSE, T.PATH, T.POLYGON, T.DIAGRAM_TEXT, T.ARC, T.ARROW, T.NUMERIC_LABEL,
  T.GRAPH, T.IMAGE,
];

function graphElement(geom: CborValue, style: ResolvedStyle): ElementSpec {
  const g = Array.isArray(geom) ? geom : [];
  const num = (i: number) => typeof g[i] === 'number' ? g[i] as number : 0;
  const x = num(0), y = num(1), w = num(2), h = num(3);
  const xMin = num(4) / 1000, xMax = num(5) / 1000, yMin = num(6) / 1000, yMax = num(7) / 1000;
  const children: ElementSpec[] = [
    { tag: 'rect', attrs: { x, y, width: w, height: h, fill: '#fff', stroke: '#000', 'stroke-width': 1 } },
  ];
  const mapX = (v: number) => x + (v - xMin) / (xMax - xMin) * w;
  const mapY = (v: number) => y + h - (v - yMin) / (yMax - yMin) * h;
  if (xMin <= 0 && xMax >= 0) children.push({ tag: 'line', attrs: { x1: mapX(0), y1: y, x2: mapX(0), y2: y + h, stroke: '#444', 'stroke-width': 1 } });
  if (yMin <= 0 && yMax >= 0) children.push({ tag: 'line', attrs: { x1: x, y1: mapY(0), x2: x + w, y2: mapY(0), stroke: '#444', 'stroke-width': 1 } });
  const series = Array.isArray(g[10]) ? g[10] : [];
  for (const entry of series.slice(0, 8)) {
    if (!Array.isArray(entry) || (entry[0] !== 1 && entry[0] !== 2)) continue;
    let segment: string[] = [];
    const flush = () => { if (segment.length > 1) children.push({ tag: 'polyline', attrs: { points: segment.join(' '), fill: 'none', stroke: '#000', 'stroke-width': Math.max(1, style.width) } }); segment = []; };
    const drawPoint = (xMilli: number, yMilli: number) => {
      const px = xMilli / 1000, py = yMilli / 1000;
      if (!Number.isFinite(px) || !Number.isFinite(py) || px < xMin || px > xMax || py < yMin || py > yMax) { flush(); return; }
      segment.push(`${round(mapX(px))},${round(mapY(py))}`);
    };
    if (entry[0] === 1 && Array.isArray(entry[1])) {
      const points = (entry[1] as CborValue[]).slice(0, 1024).filter(Array.isArray).map((p) => p as CborValue[]);
      for (const point of points) drawPoint(Number(point[0]), Number(point[1]));
    } else if (entry[0] === 2 && Number.isSafeInteger(num(8)) && num(8) > 0 && Array.isArray(entry[1])) {
      const expr = entry[1];
      const step = num(8);
      const rawCount = Math.floor((num(5) - num(4)) / step) + 1;
      if (rawCount > 0 && rawCount <= 1_000_000) {
        const stride = Math.max(1, Math.ceil((rawCount - 1) / 1023));
        for (let i = 0; i < rawCount; i += stride) {
          const xMilli = num(4) + i * step;
          try { drawPoint(xMilli, evaluateExpression(expr, new Map([[0, xMilli]]))); }
          catch { flush(); }
        }
        if ((rawCount - 1) % stride !== 0) {
          const xMilli = num(5);
          try { drawPoint(xMilli, evaluateExpression(expr, new Map([[0, xMilli]]))); }
          catch { flush(); }
        }
      }
    }
    flush();
  }
  return { tag: 'g', attrs: { role: 'img', 'aria-label': 'Graph. Bounded sampled series are displayed; use the accompanying lesson description for details.' }, children };
}

/**
 * The SVG element for one diagram object, in its own local coordinates. Returns null for a
 * type this task does not draw yet, and for groups, whose container `plan.ts` builds.
 */
export function elementFor(type: number, geom: CborValue, style: ResolvedStyle, strings: readonly string[], verifiedImageUrl?: string, orientation: readonly number[] = [0, 0]): ElementSpec | null {
  const centre = { x: 0, y: 0 };
  const paint = (c?: Point) => paintOf(style, pivotOverride(style) ?? c ?? null) as unknown as Record<string, string | number>;

  switch (type) {
    case T.PRIMITIVE_3D:
      // A solid reuses the lesson's own style: stroke colour and width draw its edges, and the
      // fill colour is its teaching tint. Nothing about a solid's look is a second style system.
      return primitive3d(geom, orientation, style);
    case T.GRAPH:
      return graphElement(geom, style);
    case T.IMAGE: {
      const x = n(geom, 1), y = n(geom, 2), width = n(geom, 3), height = n(geom, 4);
      const imagePaint = paintOf(style, pivotOverride(style) ?? { x: x + width / 2, y: y + height / 2 });
      const appearance = { ...(imagePaint.transform ? { transform: imagePaint.transform } : {}),
        ...(imagePaint.opacity !== undefined ? { opacity: imagePaint.opacity } : {}) };
      if (verifiedImageUrl) return { tag: 'image', attrs: { href: verifiedImageUrl, x, y, width, height, ...appearance, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Verified lesson image' } };
      return { tag: 'g', attrs: { ...appearance, role: 'img', 'aria-label': `Image asset ${n(geom, 0)} unavailable: verified asset resolver not configured` }, children: [
        { tag: 'rect', attrs: { x, y, width, height, fill: '#fff', stroke: '#555', 'stroke-dasharray': '4 3' } },
        { tag: 'text', attrs: { x: x + width / 2, y: y + height / 2, 'text-anchor': 'middle', fill: '#000', 'font-size': 20 }, text: 'Image unavailable' },
      ] };
    }
    case T.CIRCLE:
      return { tag: 'circle', attrs: { cx: n(geom, 0), cy: n(geom, 1), r: n(geom, 2), ...paint({ x: n(geom, 0), y: n(geom, 1) }) } };

    case T.ELLIPSE:
      return { tag: 'ellipse', attrs: { cx: n(geom, 0), cy: n(geom, 1), rx: n(geom, 2), ry: n(geom, 3), ...paint({ x: n(geom, 0), y: n(geom, 1) }) } };

    case T.LINE:
      return { tag: 'line', attrs: { x1: n(geom, 0), y1: n(geom, 1), x2: n(geom, 2), y2: n(geom, 3), ...paint(rotationPivot(type, geom) ?? centre), fill: 'none' } };

    case T.RECT: {
      const c = { x: n(geom, 0) + n(geom, 2) / 2, y: n(geom, 1) + n(geom, 3) / 2 };
      const attrs: Record<string, string | number> = { x: n(geom, 0), y: n(geom, 1), width: n(geom, 2), height: n(geom, 3), ...paint(c) };
      if (n(geom, 4) > 0) { attrs['rx'] = n(geom, 4); attrs['ry'] = n(geom, 4); }
      return { tag: 'rect', attrs };
    }

    case T.PATH:
      return { tag: 'path', attrs: { d: pathData(Array.isArray(geom) ? (geom[0] ?? null) : null), ...paint(rotationPivot(type, geom) ?? centre) } };

    case T.POLYGON: {
      const points = (Array.isArray(geom) && Array.isArray(geom[0]) ? geom[0] : [])
        .filter(Array.isArray).map((p) => `${Number(p[0]) || 0},${Number(p[1]) || 0}`).join(' ');
      const closed = Array.isArray(geom) && geom[1] === true;
      return { tag: closed ? 'polygon' : 'polyline', attrs: { points, ...paint(rotationPivot(type, geom) ?? centre), ...(closed ? {} : { fill: 'none' }) } };
    }

    case T.ARC: {
      const sector = Array.isArray(geom) && geom[5] === true;
      const c = { x: n(geom, 0), y: n(geom, 1) };
      return { tag: 'path', attrs: { d: arcData(n(geom, 0), n(geom, 1), n(geom, 2), n(geom, 3), n(geom, 4), sector), ...paint(c) } };
    }

    case T.ARROW: {
      const from = { x: n(geom, 0), y: n(geom, 1) };
      const to = { x: n(geom, 2), y: n(geom, 3) };
      const stroke = paint(rotationPivot(type, geom) ?? centre);
      return {
        tag: 'g',
        attrs: stroke['transform'] === undefined ? {} : { transform: stroke['transform'] },
        children: [
          { tag: 'line', attrs: { x1: from.x, y1: from.y, x2: to.x, y2: to.y, ...stroke, transform: '', fill: 'none' } },
          { tag: 'polygon', attrs: { points: arrowHead(from, to, n(geom, 4)), ...stroke, transform: '', fill: stroke['stroke']! } },
        ],
      };
    }

    case T.DIAGRAM_TEXT:
    case T.NUMERIC_LABEL: {
      const isLabel = type === T.NUMERIC_LABEL;
      const text = isLabel ? numericLabelText(geom, strings) : (strings[n(geom, 2)] ?? '');
      const anchor = isLabel ? 'start' : (TEXT_ANCHORS[n(geom, 3)] ?? 'start');
      const position = { x: n(geom, 0), y: n(geom, 1) };
      const attrs: Record<string, string | number> = {
        x: position.x, y: position.y,
        'text-anchor': anchor,
        'font-size': diagramFontSize(style.fontSize),
        'font-family': fontFamily(style.fontRole),
        'font-weight': style.fontWeight,
        // Text is painted, not stroked: the style colour is its fill.
        fill: paint()['stroke']!,
        stroke: 'none',
      };
      const opacity = paint()['opacity'];
      if (opacity !== undefined) attrs['opacity'] = opacity;
      const rotation = paintOf(style, pivotOverride(style) ?? position).transform; // R03: a label follows an authored hinge
      if (rotation) attrs['transform'] = rotation;
      return { tag: 'text', attrs, text };
    }

    default:
      return null; // group containers, and types drawn by later tasks
  }
}
