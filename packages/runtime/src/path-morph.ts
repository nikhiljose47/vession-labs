/**
 * H6 — Compatible path morph and multi-segment flow.
 *
 * Today's `MORPH` opcode requires identical topology (same command sequence, point
 * count, closure flag, sector flag). This module gives lesson authoring the tools
 * to build a topologically-compatible morph between TWO VISUALLY DIFFERENT paths,
 * by resampling each into a polyline of N points along arc length. The result is
 * a pair of matching polylines the existing wire-compatible MORPH can interpolate
 * between — a heart-at-systole and heart-at-diastole, a lung at full exhale and
 * full inhale, a diaphragm at rest and at compression — all without changing the
 * wire or widening the validator.
 *
 * Multi-segment flow: `flowAlongChain` evenly spaces N particles along a chain of
 * connected polylines, at a given phase. Continuity across segment joints is
 * handled by treating the chain as a single arc-length line. Used today by
 * `PATH_FOLLOW` on a per-path basis; this module lets a lesson flow dots along a
 * chain (a loop of bloodstream, several joined tracks) without adding a new op.
 *
 * Non-goals:
 *   - No new opcode. No change to the wire. The outputs here are ordinary
 *     polylines the existing MORPH / PATH_FOLLOW machinery consumes.
 *   - Not a full SVG path parser. Supports the commands the wire itself does
 *     (M, L, Q, C, Z — ADR 0005 §4).
 *   - No non-linear interpolation. If a lesson wants eased morphing, it rides on
 *     the existing ANIMATE easing; this module is pure geometry.
 */

export const MIN_POLYLINE_POINTS = 4;
export const MAX_POLYLINE_POINTS = 1024;
export const MAX_PATH_COMMANDS = 1024;
export const MAX_FLOW_SEGMENTS = 128;
export const MAX_FLOW_POINTS = 8192;

import { arcPoints } from './arc.js';

export class PathMorphError extends Error {
  constructor(message: string) { super(message); this.name = 'PathMorphError'; }
}

export interface Point { x: number; y: number }

function validatePoint(p: Point): void {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1e9 || Math.abs(p.y) > 1e9) throw new PathMorphError('coordinates must be finite within ±1e9');
}
const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** A path command on the wire: `[kind, ...coords]`. Kind: 0 M, 1 L, 2 Q, 3 C, 4 Z, 5 A (arc: rx ry rotation large sweep x y). */
export type PathCommand = [number, ...number[]];

/* ------------------------------------------------- Bézier length and sampling */

const lerp = (a: number, b: number, t: number): number => t === 0 ? a : t === 1 ? b : a * (1 - t) + b * t;

/** Evaluate a quadratic Bézier at t∈[0,1]. */
function quadAt(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y };
}

/** Evaluate a cubic Bézier at t∈[0,1]. */
function cubicAt(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Uniform-parameter samples per Bézier segment: 32 is enough for smooth teaching curves. */
const BEZIER_SAMPLES = 32;

/** Return polyline samples of a quadratic/cubic Bézier, used both for length and sampling. */
function quadSamples(p0: Point, p1: Point, p2: Point): Point[] {
  return Array.from({ length: BEZIER_SAMPLES + 1 }, (_, i) => quadAt(p0, p1, p2, i / BEZIER_SAMPLES));
}
function cubicSamples(p0: Point, p1: Point, p2: Point, p3: Point): Point[] {
  return Array.from({ length: BEZIER_SAMPLES + 1 }, (_, i) => cubicAt(p0, p1, p2, p3, i / BEZIER_SAMPLES));
}

/* --------------------------------------- flatten a path to arc-length samples */

/** Flatten a path (list of commands) into a dense polyline + cumulative arc length. */
export function flattenPath(commands: readonly PathCommand[]): { points: Point[]; cumulative: number[] } {
  if (!Array.isArray(commands) || commands.length === 0) throw new PathMorphError('path has no commands');
  if (commands.length > MAX_PATH_COMMANDS) throw new PathMorphError('too many path commands');
  if (!Array.isArray(commands[0]) || commands[0][0] !== 0) throw new PathMorphError('path must start with a Move (command 0)');
  const points: Point[] = [];
  const cumulative: number[] = [0];
  let current: Point = { x: 0, y: 0 };
  let moveStart: Point = { x: 0, y: 0 };

  const emit = (p: Point) => {
    if (points.length === 0 || points[points.length - 1]!.x !== p.x || points[points.length - 1]!.y !== p.y) {
      if (points.length > 0) {
        const prev = points[points.length - 1]!;
        cumulative.push(cumulative[cumulative.length - 1]! + Math.hypot(p.x - prev.x, p.y - prev.y));
      }
      points.push(p);
    }
  };

  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i]!;
    if (!Array.isArray(cmd)) throw new PathMorphError('path command must be an array');
    const kind = cmd[0];
    const coords = cmd.slice(1);
    const arities = [2, 2, 4, 6, 0, 7];
    if (!Number.isInteger(kind) || kind < 0 || kind > 5) throw new PathMorphError(`unknown path command ${kind}`);
    if (coords.length !== arities[kind]) throw new PathMorphError(`command ${kind} has invalid coordinate count`);
    if (kind !== 5) for (let j = 0; j < coords.length; j += 2) validatePoint({ x: coords[j]!, y: coords[j + 1]! });
    if (kind === 0 && i > 0) throw new PathMorphError('multiple subpaths are unsupported; do not invent connecting lines');
    if (i > 0 && commands[i - 1]![0] === 4) throw new PathMorphError('commands after Close are unsupported');
    if (kind === 0) {
      if (coords.length < 2) throw new PathMorphError(`Move command ${i} needs x y`);
      current = { x: coords[0]!, y: coords[1]! };
      moveStart = current;
      emit(current);
    } else if (kind === 1) {
      if (coords.length < 2) throw new PathMorphError(`Line command ${i} needs x y`);
      current = { x: coords[0]!, y: coords[1]! };
      emit(current);
    } else if (kind === 2) {
      if (coords.length < 4) throw new PathMorphError(`Quadratic command ${i} needs 2 control pairs`);
      const p1 = { x: coords[0]!, y: coords[1]! };
      const p2 = { x: coords[2]!, y: coords[3]! };
      const sampled = quadSamples(current, p1, p2);
      for (let j = 1; j < sampled.length; j++) emit(sampled[j]!);
      current = p2;
    } else if (kind === 3) {
      if (coords.length < 6) throw new PathMorphError(`Cubic command ${i} needs 3 control pairs`);
      const p1 = { x: coords[0]!, y: coords[1]! };
      const p2 = { x: coords[2]!, y: coords[3]! };
      const p3 = { x: coords[4]!, y: coords[5]! };
      const sampled = cubicSamples(current, p1, p2, p3);
      for (let j = 1; j < sampled.length; j++) emit(sampled[j]!);
      current = p3;
    } else if (kind === 5) {
      const end: [number, number] = [coords[5]!, coords[6]!];
      validatePoint({ x: end[0], y: end[1] });
      for (const q of arcPoints([current.x, current.y], coords[0]!, coords[1]!, coords[2]!, coords[3] === 1, coords[4] === 1, end, BEZIER_SAMPLES)) emit({ x: q[0], y: q[1] });
      current = { x: end[0], y: end[1] };
    } else if (kind === 4) {
      // Close: line back to the most recent Move.
      emit(moveStart);
      current = moveStart;
    } else {
      throw new PathMorphError(`unknown path command ${kind} at index ${i}`);
    }
  }
  return { points, cumulative };
}

/** Length of a flattened path. */
export const pathLength = (commands: readonly PathCommand[]): number => {
  const { cumulative } = flattenPath(commands);
  return cumulative[cumulative.length - 1] ?? 0;
};

/* ----------------------------------- resample to a polyline of N points */

/**
 * Resample a path into exactly `n` points evenly spaced by arc length. Used to
 * build a MORPH-compatible pair from two visually different shapes: resample
 * both to the same `n`, then the existing wire MORPH interpolates between them.
 */
export function pathToPolyline(commands: readonly PathCommand[], n: number): Point[] {
  if (!Number.isInteger(n) || n < MIN_POLYLINE_POINTS || n > MAX_POLYLINE_POINTS) {
    throw new PathMorphError(`polyline point count must be an integer in [${MIN_POLYLINE_POINTS}, ${MAX_POLYLINE_POINTS}]`);
  }
  const { points, cumulative } = flattenPath(commands);
  const total = cumulative[cumulative.length - 1] ?? 0;
  if (total === 0) throw new PathMorphError('path has zero length');
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * total;
    out.push(pointAtDistance(points, cumulative, s));
  }
  return out;
}

/** Sample the flattened polyline at an arbitrary arc-length distance s. */
function pointAtDistance(points: Point[], cumulative: number[], s: number): Point {
  const total = cumulative[cumulative.length - 1] ?? 0;
  const target = Math.max(0, Math.min(total, s));
  // Binary search for the segment containing `target`.
  let lo = 0, hi = cumulative.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid]! <= target) lo = mid; else hi = mid;
  }
  const segLen = cumulative[hi]! - cumulative[lo]!;
  const t = segLen === 0 ? 0 : (target - cumulative[lo]!) / segLen;
  const a = points[lo]!, b = points[hi]!;
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/* -------------------------------------------- morph between two polylines */

/**
 * Linear per-point interpolation between two polylines of identical length.
 * Caller ensures both come from `pathToPolyline(..., n)` with the same `n`.
 */
export function morphPolylines(a: readonly Point[], b: readonly Point[], t: number): Point[] {
  if (a.length !== b.length) throw new PathMorphError(`morph requires equal point counts, got ${a.length} and ${b.length}`);
  if (a.length < MIN_POLYLINE_POINTS || a.length > MAX_POLYLINE_POINTS) throw new PathMorphError('morph point count is out of bounds');
  for (const p of [...a, ...b]) validatePoint(p);
  if (samePoint(a[0]!, a[a.length - 1]!) !== samePoint(b[0]!, b[b.length - 1]!)) throw new PathMorphError('morph requires matching open/closed topology');
  if (!Number.isFinite(t)) throw new PathMorphError('t must be finite');
  const clamped = Math.max(0, Math.min(1, t));
  return a.map((p, i) => ({ x: lerp(p.x, b[i]!.x, clamped), y: lerp(p.y, b[i]!.y, clamped) }));
}

/* --------------------------------- multi-segment flow along a polyline chain */

/** A single segment of a flow chain, as returned by `pathToPolyline`. */
export type FlowSegment = readonly Point[];

export interface FlowChain {
  segments: readonly FlowSegment[];
  /** True if the chain closes (end of last segment → start of first). */
  loop: boolean;
}

/**
 * Evenly distribute `count` dots along a chain of connected polylines at the given
 * `phase` (0..1; wraps). Returns each dot's position. Continuity across segment
 * joints is handled by treating the chain as a single arc-length line:
 * `total_length = Σ segment_lengths`, and dot `k` sits at
 * `((k / count + phase) mod 1) * total_length` into that virtual line.
 *
 * Open chain vs loop: an open chain's dots travelling past the end wrap to the
 * start (so phase 1.0 == phase 0.0). A loop chain is identical except the
 * endpoints are explicitly joined by the last segment implying the first.
 */
export function flowAlongChain(chain: FlowChain, count: number, phase = 0): Point[] {
  if (!Number.isInteger(count) || count <= 0 || count > MAX_POLYLINE_POINTS) throw new PathMorphError('dot count must be a positive integer at most 1024');
  if (chain.segments.length === 0) throw new PathMorphError('chain has no segments');
  if (chain.segments.length > MAX_FLOW_SEGMENTS || chain.segments.reduce((n, seg) => n + seg.length, 0) > MAX_FLOW_POINTS) throw new PathMorphError('flow chain exceeds work budget');
  if (typeof chain.loop !== 'boolean') throw new PathMorphError('loop must be boolean');
  for (let i = 0; i < chain.segments.length; i++) {
    const seg = chain.segments[i]!;
    if (seg.length < 2 || seg.length > MAX_POLYLINE_POINTS) throw new PathMorphError('each segment needs 2..1024 points');
    for (const p of seg) validatePoint(p);
    if (i > 0) {
      const prev = chain.segments[i - 1]!;
      if (!samePoint(prev[prev.length - 1]!, seg[0]!)) throw new PathMorphError('flow chain segments must be connected');
    }
  }
  const first = chain.segments[0]!, last = chain.segments[chain.segments.length - 1]!;
  if (chain.loop && !samePoint(first[0]!, last[last.length - 1]!)) throw new PathMorphError('loop chain must close explicitly');
  if (!Number.isFinite(phase)) throw new PathMorphError('phase must be finite');

  // Build cumulative-length table for the virtual chain line.
  const cumPerSeg: number[][] = [];
  const segLengths: number[] = [];
  let total = 0;
  for (const seg of chain.segments) {
    const cum = [0];
    for (let i = 1; i < seg.length; i++) {
      cum.push(cum[i - 1]! + Math.hypot(seg[i]!.x - seg[i - 1]!.x, seg[i]!.y - seg[i - 1]!.y));
    }
    if (cum[cum.length - 1] === 0) throw new PathMorphError('chain segment has zero total length');
    cumPerSeg.push(cum);
    segLengths.push(cum[cum.length - 1]!);
    total += cum[cum.length - 1]!;
  }
  if (total === 0) throw new PathMorphError('chain has zero total length');

  const wrap = (p: number): number => {
    const r = p % 1;
    return r < 0 ? r + 1 : r;
  };
  const phaseWrapped = wrap(phase);

  const dots: Point[] = [];
  for (let k = 0; k < count; k++) {
    const t = wrap(k / count + phaseWrapped);
    let distance = t * total;
    // Advance across segments.
    let segIndex = 0;
    while (segIndex < chain.segments.length - 1 && distance > segLengths[segIndex]!) {
      distance -= segLengths[segIndex]!;
      segIndex++;
    }
    // Sample within the chosen segment.
    const seg = chain.segments[segIndex]!;
    const cum = cumPerSeg[segIndex]!;
    dots.push(pointAtDistance([...seg], cum, Math.min(distance, segLengths[segIndex]!)));
  }
  // The flow is cyclic by construction; the loop flag does not change positions
  // for a chain whose segments already tile a closed curve. It carries the
  // author's intent so a downstream tool (e.g. a visual arrow renderer) knows
  // to draw a direction tick at the join.
  return dots;
}
