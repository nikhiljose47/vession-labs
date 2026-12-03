/**
 * A02: authoring-time 2D drawing recipes. Pure functions that return ordinary `schemaVersion: 1`
 * ADD events; nothing here adds a field, an opcode or runtime behaviour, and a style profile is
 * resolved to ordinary style values before the lesson exists.
 *
 * Usage:
 *
 *   const d = draw2d('technical');
 *   const events = [
 *     ...d.card('piston', { x: 40, y: 40, w: 220, h: 90 }, { title: 'Piston', body: ['Area 2 cm²'] }),
 *     ...d.flowArrow('flow', [[270, 85], [400, 85]], { tick: 10 }),
 *   ];
 *
 * Ids are the caller's prefix plus a fixed suffix, so output is deterministic. Text width is an
 * estimate (the compiler has no font metrics): wrapping throws rather than dropping text, and the
 * result still has to be watched in a browser.
 */
import type { SourceEvent, SourceExtendedStyle, SourceStyle } from './source.js';

export const STYLE_PROFILE_NAMES = ['whiteboard', 'technical', 'illustrated', 'hybrid'] as const;
export type StyleProfileName = (typeof STYLE_PROFILE_NAMES)[number];

export interface StyleProfile {
  ink: string;
  accent: string;
  surface: string;
  /** Second gradient colour of a surface; null keeps fills flat. */
  surfaceTo: string | null;
  shade: string;
  strokeWidth: number;
  shadow: boolean;
  hatch: boolean;
}

const BASE: StyleProfile = {
  ink: '#000000', accent: '#000000', surface: '#FFFFFF', surfaceTo: null, shade: '#9E9E9E',
  strokeWidth: 2, shadow: false, hatch: false,
};

export const STYLE_PROFILES: Readonly<Record<StyleProfileName, StyleProfile>> = {
  whiteboard: BASE,
  technical: { ...BASE, surface: '#F2F2F2', hatch: true },
  illustrated: { ...BASE, accent: '#0057B8', surface: '#FFFFFF', surfaceTo: '#C9DDF5', shadow: true },
  hybrid: { ...BASE, accent: '#007C83' },
};

export type Point = readonly [number, number];
export interface Box { x: number; y: number; w: number; h: number }
export interface DrawOptions {
  tick?: number;
  layer?: number;
  /** Merged over the profile's style, so an authored colour always wins. */
  style?: SourceStyle;
}

export const TEXT_SIZES = { title: 26, subtitle: 20, body: 17, caption: 14, footnote: 12 } as const;
export type TextRole = keyof typeof TEXT_SIZES;

const MAX_HATCH_LINES = 200;
const MAX_ROWS = 12;
const MAX_COLUMNS = 6;
const GLYPH_WIDTH = 0.56; // average advance as a fraction of the size; an estimate

const r = Math.round;

/** Estimated width of one line of diagram text. */
export function estimateTextWidth(text: string, size: number): number {
  return Math.ceil([...text].length * size * GLYPH_WIDTH);
}

/** Greedy word wrap. Throws when a word or the line budget does not fit: text is never dropped. */
export function wrapText(text: string, size: number, maxWidth: number, maxLines = 8): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (estimateTextWidth(word, size) > maxWidth) throw new RangeError(`"${word}" is wider than ${maxWidth}`);
    const next = line ? `${line} ${word}` : word;
    if (estimateTextWidth(next, size) <= maxWidth) { line = next; continue; }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) throw new RangeError(`text needs ${lines.length} lines, only ${maxLines} allowed: "${text}"`);
  return lines;
}

/** Path commands for a rounded rectangle (quadratic corners). */
export function roundedRectPath({ x, y, w, h }: Box, radius: number): number[][] {
  const k = r(Math.max(0, Math.min(radius, w / 2, h / 2)));
  const [l, t, rt, b] = [r(x), r(y), r(x + w), r(y + h)];
  return [
    [0, l + k, t], [1, rt - k, t], [2, rt, t, rt, t + k], [1, rt, b - k], [2, rt, b, rt - k, b],
    [1, l + k, b], [2, l, b, l, b - k], [1, l, t + k], [2, l, t, l + k, t], [4],
  ];
}

/** A smooth cubic curve through the points (Catmull-Rom), as path commands. */
export function smoothPath(points: readonly Point[]): number[][] {
  if (points.length < 2) throw new RangeError('a curve needs at least two points');
  const at = (i: number): Point => points[Math.max(0, Math.min(points.length - 1, i))]!;
  const out: number[][] = [[0, r(at(0)[0]), r(at(0)[1])]];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([
      3,
      r(p1[0] + (p2[0] - p0[0]) / 6), r(p1[1] + (p2[1] - p0[1]) / 6),
      r(p2[0] - (p3[0] - p1[0]) / 6), r(p2[1] - (p3[1] - p1[1]) / 6),
      r(p2[0]), r(p2[1]),
    ]);
  }
  return out;
}

/** A callout bubble whose pointer leaves the bottom edge towards `tip`. */
export function calloutPath({ x, y, w, h }: Box, tip: Point): number[][] {
  const [l, t, rt, b] = [r(x), r(y), r(x + w), r(y + h)];
  const mid = r(Math.max(l + 14, Math.min(rt - 14, tip[0])));
  return [[0, l, t], [1, rt, t], [1, rt, b], [1, mid + 10, b], [1, r(tip[0]), r(tip[1])], [1, mid - 10, b], [1, l, b], [4]];
}

/** 45-degree hatch lines cut to a rectangle, as one compound path. */
export function hatchPath({ x, y, w, h }: Box, spacing = 10): number[][] {
  if (spacing < 3 || (w + h) / spacing > MAX_HATCH_LINES) throw new RangeError('hatch spacing is too fine for this box');
  const out: number[][] = [];
  for (let d = spacing; d < w + h; d += spacing) {
    // The line (x + u, y + h - v) with u - v = d - h, cut to the box.
    const u0 = Math.max(0, d - h);
    const u1 = Math.min(w, d);
    out.push([0, r(x + u0), r(y + h - (u0 - d + h))], [1, r(x + u1), r(y + h - (u1 - d + h))]);
  }
  return out;
}

export interface CardContent { title: string; body?: readonly string[] }
export interface TableSpec { columns: readonly number[]; rows: readonly (readonly string[])[]; rowHeight?: number; size?: number }

// The helper set is the return type; spelling it out as an interface would only repeat it.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function draw2d(profileName: StyleProfileName = 'whiteboard') {
  const p = STYLE_PROFILES[profileName];

  const add = (id: string, kind: string, geom: unknown[], o: DrawOptions, base: SourceStyle, layer: number): SourceEvent => {
    const extended: SourceExtendedStyle = { ...base.extended, ...o.style?.extended };
    const style: SourceStyle = { ...base, ...o.style };
    if (Object.keys(extended).length) style.extended = extended;
    return { tick: o.tick ?? 0, op: 'ADD', id, kind, layer: o.layer ?? layer, geom, style };
  };

  const stroke = (extra: SourceStyle = {}): SourceStyle => ({
    color: p.ink, width: p.strokeWidth, ...extra, extended: { lineCap: 1, lineJoin: 1, ...extra.extended },
  });

  const surface = (): SourceStyle => stroke({
    fill: p.surface,
    ...(p.surfaceTo ? { extended: { gradient: 1, gradientColor: parseInt(p.surfaceTo.slice(1), 16), gradientAngle: 900 } } : {}),
  });

  const text = (id: string, at: Point, value: string, role: TextRole = 'body', o: DrawOptions & { anchor?: 0 | 1 | 2 } = {}): SourceEvent =>
    add(id, 'diagramText', [r(at[0]), r(at[1]), value, o.anchor ?? 0], o, {
      color: p.ink, fontSize: [1, TEXT_SIZES[role]],
      ...(role === 'title' || role === 'subtitle' ? { extended: { fontWeight: 700 } } : {}),
    }, 30);

  const path = (id: string, commands: number[][], o: DrawOptions = {}): SourceEvent =>
    add(id, 'path', [commands], o, stroke(), 10);

  /** Wrapped lines of text; `at` is the first baseline. Ids are `<id>-1`, `<id>-2`, ... */
  const paragraph = (id: string, at: Point, value: string, width: number, role: TextRole = 'body', o: DrawOptions = {}): SourceEvent[] => {
    const size = TEXT_SIZES[role];
    return wrapText(value, size, width).map((line, i) => text(`${id}-${i + 1}`, [at[0], at[1] + i * r(size * 1.35)], line, role, o));
  };

  /** A rounded panel, with an offset shadow when the profile has one. */
  const panel = (id: string, box: Box, o: DrawOptions = {}): SourceEvent[] => [
    ...(p.shadow
      ? [add(`${id}-shadow`, 'path', [roundedRectPath({ ...box, x: box.x + 5, y: box.y + 6 }, 10)], { tick: o.tick ?? 0 },
          { color: p.shade, fill: p.shade, width: 1, opacity: 350 }, (o.layer ?? 5) - 1)]
      : []),
    add(`${id}-panel`, 'path', [roundedRectPath(box, 10)], o, surface(), 5),
  ];

  /** Technical card: panel, title and wrapped body lines. Throws when the content is taller than the box. */
  const card = (id: string, box: Box, content: CardContent, o: DrawOptions = {}): SourceEvent[] => {
    const tick = o.tick ?? 0;
    const events = [...panel(id, box, o)];
    let baseline = box.y + 26;
    events.push(text(`${id}-title`, [box.x + 12, baseline], content.title, 'subtitle', { tick }));
    (content.body ?? []).forEach((line, i) => {
      for (const [j, part] of wrapText(line, TEXT_SIZES.body, box.w - 24).entries()) {
        baseline += 23;
        events.push(text(`${id}-body-${i + 1}-${j + 1}`, [box.x + 12, baseline], part, 'body', { tick }));
      }
    });
    if (baseline > box.y + box.h - 6) throw new RangeError(`card "${id}" content is taller than its box`);
    return events;
  };

  /** A number in a disc, with an optional leader line to the part it names. */
  const numberedCallout = (id: string, at: Point, n: number, o: DrawOptions & { target?: Point } = {}): SourceEvent[] => {
    const tick = o.tick ?? 0;
    return [
      ...(o.target ? [add(`${id}-leader`, 'line', [r(at[0]), r(at[1]), r(o.target[0]), r(o.target[1])], { tick }, stroke({ width: 1 }), 20),
        add(`${id}-dot`, 'circle', [r(o.target[0]), r(o.target[1]), 3], { tick }, stroke({ fill: p.ink }), 21)] : []),
      add(`${id}-disc`, 'circle', [r(at[0]), r(at[1]), 12], o, stroke({ fill: '#FFFFFF', color: p.accent }), 25),
      text(`${id}-number`, [at[0], at[1] + 5], String(n), 'caption', { tick, anchor: 1 }),
    ];
  };

  /** A dashed polyline with an arrow head on the last segment. */
  const flowArrow = (id: string, points: readonly Point[], o: DrawOptions = {}): SourceEvent[] => {
    if (points.length < 2) throw new RangeError('a flow arrow needs at least two points');
    const [from, to] = [points[points.length - 2]!, points[points.length - 1]!];
    const head = add(`${id}-head`, 'arrow', [r(from[0]), r(from[1]), r(to[0]), r(to[1]), 14], o, stroke({ color: p.accent, width: 3 }), 15);
    if (points.length === 2) return [head];
    const shaft = points.slice(0, -1).map(([x, y], i) => [i === 0 ? 0 : 1, r(x), r(y)]);
    return [add(`${id}-shaft`, 'path', [shaft], o, stroke({ color: p.accent, width: 3, dash: [10, 6] }), 15), head];
  };

  /** A measurement line with end ticks and a centred label. Horizontal or vertical only. */
  const dimension = (id: string, a: Point, b: Point, label: string, o: DrawOptions = {}): SourceEvent[] => {
    const horizontal = a[1] === b[1];
    if (!horizontal && a[0] !== b[0]) throw new RangeError('a dimension is horizontal or vertical');
    const [dx, dy] = horizontal ? [0, 6] : [6, 0];
    const commands = [
      [0, r(a[0]), r(a[1])], [1, r(b[0]), r(b[1])],
      [0, r(a[0] - dx), r(a[1] - dy)], [1, r(a[0] + dx), r(a[1] + dy)],
      [0, r(b[0] - dx), r(b[1] - dy)], [1, r(b[0] + dx), r(b[1] + dy)],
    ];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return [
      add(`${id}-line`, 'path', [commands], o, stroke({ width: 1 }), 18),
      text(`${id}-label`, horizontal ? [mid[0], mid[1] - 8] : [mid[0] + 10, mid[1] + 5], label, 'caption',
        { tick: o.tick ?? 0, anchor: horizontal ? 1 : 0 }),
    ];
  };

  /** A ruled table; row 0 is the header. Throws when a cell does not fit its column. */
  const table = (id: string, at: Point, spec: TableSpec, o: DrawOptions = {}): SourceEvent[] => {
    const { columns, rows } = spec;
    const size = spec.size ?? TEXT_SIZES.body;
    const rowHeight = spec.rowHeight ?? r(size * 1.9);
    if (!rows.length || rows.length > MAX_ROWS || !columns.length || columns.length > MAX_COLUMNS) throw new RangeError('table size is out of bounds');
    const width = columns.reduce((sum, c) => sum + c, 0);
    const height = rows.length * rowHeight;
    const tick = o.tick ?? 0;
    const events: SourceEvent[] = [add(`${id}-head-fill`, 'rect', [r(at[0]), r(at[1]), r(width), rowHeight, 0], o,
      { color: p.surfaceTo ?? '#EDEDED', fill: p.surfaceTo ?? '#EDEDED', width: 1 }, 4)];
    const rules: number[][] = [];
    for (let i = 0; i <= rows.length; i++) rules.push([0, r(at[0]), r(at[1] + i * rowHeight)], [1, r(at[0] + width), r(at[1] + i * rowHeight)]);
    let x = at[0];
    for (const column of [...columns, 0]) {
      rules.push([0, r(x), r(at[1])], [1, r(x), r(at[1] + height)]);
      x += column;
    }
    events.push(add(`${id}-rules`, 'path', [rules], { tick }, stroke({ width: 1 }), 6));
    rows.forEach((row, i) => {
      if (row.length !== columns.length) throw new RangeError(`table "${id}" row ${i + 1} has the wrong number of cells`);
      let left = at[0];
      row.forEach((cell, j) => {
        if (estimateTextWidth(cell, size) > columns[j]! - 12) throw new RangeError(`table "${id}" cell "${cell}" does not fit its column`);
        events.push(add(`${id}-r${i + 1}c${j + 1}`, 'diagramText', [r(left + 8), r(at[1] + i * rowHeight + rowHeight / 2 + size / 3), cell, 0], { tick },
          { color: p.ink, fontSize: [1, size], ...(i === 0 ? { extended: { fontWeight: 700 } } : {}) }, 30));
        left += columns[j]!;
      });
    });
    return events;
  };

  /** Numbered equation or derivation lines in plain text. For typeset maths use `formula` or `DERIVATION`. */
  const steps = (id: string, at: Point, lines: readonly string[], o: DrawOptions = {}): SourceEvent[] =>
    lines.map((line, i) => text(`${id}-${i + 1}`, [at[0], at[1] + i * 28], `${i + 1}.  ${line}`, 'body', o));

  const caption = (id: string, at: Point, figure: number, value: string, o: DrawOptions = {}): SourceEvent =>
    text(id, at, `Figure ${figure}. ${value}`, 'caption', { ...o, anchor: 1 });

  const highlight = (id: string, box: Box, o: DrawOptions = {}): SourceEvent =>
    add(id, 'path', [roundedRectPath(box, 8)], o, { color: p.accent, width: 3, dash: [6, 4] }, 28);

  /** Hatched (technical) or flat-shaded section of a cut part. */
  const cutaway = (id: string, box: Box, o: DrawOptions = {}): SourceEvent[] => {
    const rect = [r(box.x), r(box.y), r(box.w), r(box.h), 0];
    if (!p.hatch) return [add(`${id}-section`, 'rect', rect, o, stroke({ fill: p.shade }), 8)];
    return [
      add(`${id}-section`, 'rect', rect, o, stroke({ fill: '#FFFFFF' }), 8),
      add(`${id}-hatch`, 'path', [hatchPath(box)], { tick: o.tick ?? 0 }, { color: p.shade, width: 1 }, (o.layer ?? 8) + 1),
    ];
  };

  /** Put every event of a group on one layer offset, keeping their relative draw order. */
  const layerGroup = (offset: number, events: readonly SourceEvent[]): SourceEvent[] =>
    events.map((e) => (typeof e['layer'] === 'number' ? { ...e, layer: e['layer'] + offset } : e));

  return { profile: p, add, text, paragraph, path, panel, card, numberedCallout, flowArrow, dimension, table, steps, caption, highlight, cutaway, layerGroup };
}
