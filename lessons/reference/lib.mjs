// Shared helpers for the reference-lesson generators (authoring time only, never shipped).
// A generator computes its numbers with the tested solvers in packages/runtime, writes a plain
// `schemaVersion: 1` source, and VERIFIES that the expressions it embeds give the same numbers as
// the solver at several states. The runtime, not the lesson, does the arithmetic at playback.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { evaluateExpression } from '../../packages/runtime/dist/expr.js';

/* Expression AST builders (all operands are milli: 1000 = 1.0). */
export const K = (n) => [0, Math.round(n * 1000)];
export const V = (id) => [1, id];
export const add = (a, b) => [2, a, b];
export const sub = (a, b) => [3, a, b];
export const mul = (a, b) => [4, a, b];
export const div = (a, b) => [5, a, b];
export const sqrt = (a) => [6, a];
export const sin = (a) => [7, a];
export const cos = (a) => [8, a];
export const min = (a, b) => [9, a, b];
export const max = (a, b) => [10, a, b];
export const abs = (a) => [11, a];

/** Bindable property ids (authoring reference section 9). */
export const P = { x: 1, y: 2, radius: 3, x1: 4, y1: 5, x2: 6, y2: 7, width: 8, height: 9, rot: 10, value: 13 };

/** Evaluate an embedded expression for named variable values (in real units), returning real units. */
export function evalReal(expr, vars) {
  const map = new Map(Object.entries(vars).map(([id, v]) => [Number(id), Math.round(v * 1000)]));
  return evaluateExpression(expr, map) / 1000;
}

/** Throw when a generator's embedded expression disagrees with the solver. */
export function expectClose(label, actual, expected, tolerance) {
  if (!(Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`VERIFY FAILED ${label}: lesson expression gave ${actual}, solver gave ${expected} (tolerance ${tolerance})`);
  }
}

/** Every simulation here is a custom-binding simulation. Template 5 draws no preview widget. */
export const CUSTOM_SIM_TEMPLATE = 5;

export function lesson({ id, title, subject, chapter, classLevel = 12, objectives, sourceRefs, scenes, questions = [], simulations = [] }) {
  // Events must be ordered by tick; a stable sort keeps same-tick events in the order they were written.
  for (const scene of scenes) scene.events.sort((x, y) => x.tick - y.tick);
  return {
    schemaVersion: 1,
    metadata: { lessonId: id, revision: 1, title, locale: 'en-IN', classLevel, subject, chapter, division: 'A', objectives, sourceRefs, layout: 0 },
    main: scenes.map((s) => s.id),
    scenes, questions, assets: [], simulations, narration: [],
  };
}

export function write(path, source) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(source, null, 1)}\n`);
  return path;
}

/** Small event builders. */
export const add_ = (tick, id, kind, geom, style, extra = {}) => ({ tick, op: 'ADD', id, kind, geom, ...(style ? { style } : {}), ...extra });
/** Diagram labels are drawn at a logical size and scaled with the board, so keep them large (readable on a phone). */
export const LABEL = { fontSize: [1, 34] };
export const text = (tick, id, x, y, s, anchor = 1, style = LABEL) => add_(tick, id, 'diagramText', [x, y, s, anchor], style);
export const caption = (tick, id, s) => add_(tick, id, 'reflowText', [2, 0, s]);
export const setCaption = (tick, id, s) => ({ tick, op: 'SET_TEXT', id, text: s });
export const reveal = (tick, id, duration = 8, mode = 2) => ({ tick, op: 'REVEAL', id, duration, mode });
