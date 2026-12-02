/**
 * Typed numeric variables and bounded expression-DAG validation (H3).
 *
 * This module is additive, pure and wire-neutral. It defines:
 *   - a small bounded set of units used by lesson simulations and bindings
 *   - rules for combining units through the 14-op expression language
 *   - the expected expression-input unit for each bindable property, so a binding can be
 *     type-checked at authoring time
 *   - a generic bounded cycle-detection / topological sort, reusable by any dependency
 *     graph (derived variables, simulation outputs, assembly joint chains)
 *
 * Wire compatibility: nothing here touches the compiled lesson. Units live alongside
 * authoring metadata; expressions still carry the raw 14-op tree. A later change may
 * hoist a `unit` field onto IR variables via an additive extension and a new capability;
 * that decision is called out in docs/9plus/H3-typed-expressions.md and is deliberately
 * NOT taken here.
 *
 * Ops 0-13 are frozen (ADR 0005/0036); 14-16 were added additively by ADR 0048. This module reads them; it never adds, renames
 * or reorders one.
 */

import type { CborValue } from './cbor.js';
import { EXPR_ARITY } from './validate/expr.js';
import { LIMITS } from './limits.js';

/**
 * Units that may annotate a simulation variable or the result of an expression.
 *
 * The set is deliberately small. It names the quantities every authored simulation we
 * know of actually uses; anything outside this set must be modelled as DIMENSIONLESS
 * with a free-text name, so an author never silently invents a unit. A unit is a plain
 * string so the enum stays forward-compatible: adding a new one does not renumber the
 * others, and an unknown unit is reported, not silently accepted.
 */
export const UNITS = Object.freeze([
  'dimensionless',
  'length-mm',      // scene-logical length in milli units (coord * 1000)
  'angle-deg',      // signed degrees
  'angle-tenths',   // tenths of a degree, matching ROTATION_TENTHS and ANGLE_*_TENTHS
  'time-ms',        // milliseconds; this is NOT the raw SCENE_TIME unit
  'velocity-mm-per-ms',
  'acceleration-mm-per-ms2',
  'frequency-hz',
  'ratio',          // dimensionless multiplier; inference does not assert value bounds
  'count',          // integer tally, no physical unit
  'frequency-per-ms', // explicit reciprocal ms; Hz needs a scale conversion
  'time-ticks',     // SCENE_TIME: milli ticks, with one tick = 100 ms
] as const);

export type Unit = (typeof UNITS)[number];
const UNIT_SET: ReadonlySet<Unit> = new Set(UNITS);

/** Is the given string one of the declared units? */
export const isUnit = (s: unknown): s is Unit => typeof s === 'string' && UNIT_SET.has(s as Unit);

/**
 * The unit of the expression INPUT to a binding, before the existing property adapter.
 * All current properties are listed; this map does not invent a unit for unknown keys.
 * A rotation expression is in milli degrees; the adapter writes tenths of a degree.
 */
export const PROPERTY_EXPECTED_UNITS: Readonly<Record<number, Unit>> = Object.freeze({
  // Coordinate-like properties: logical length at the milli precision the wire uses.
  1: 'length-mm',   // X
  2: 'length-mm',   // Y
  3: 'length-mm',   // RADIUS
  4: 'length-mm',   // X1
  5: 'length-mm',   // Y1
  6: 'length-mm',   // X2
  7: 'length-mm',   // Y2
  8: 'length-mm',   // WIDTH
  9: 'length-mm',   // HEIGHT
  // These name target fields, but their expression INPUT is milli degrees.
  10: 'angle-deg', // ROTATION_TENTHS
  11: 'angle-deg', // ANGLE_START_TENTHS
  12: 'angle-deg', // ANGLE_SWEEP_TENTHS
  13: 'dimensionless', // NUMERIC_VALUE_MILLI (author's own quantity; label-local)
});

/**
 * Unit arithmetic: only combinations whose scales compose without an implicit conversion.
 * Add/sub need matching units; mul/div combine the represented products/quotients;
 * sqrt cannot retain a length dimension; trig and mod are described
 * in `inferExpressionUnit` directly.
 */
export function combineAdd(a: Unit, b: Unit): Unit | null {
  if (!isUnit(a) || !isUnit(b)) return null;
  if (a === b) return a;
  // Angle units compose with each other: tenths plus tenths stays tenths, deg plus deg
  // stays deg, but tenths plus deg mix representations and must be rejected.
  return null;
}

/** Combine units through multiplication: only supports simple length*time, time*length, etc. */
export function combineMul(a: Unit, b: Unit): Unit | null {
  if (!isUnit(a) || !isUnit(b)) return null;
  if (a === 'dimensionless') return b;
  if (b === 'dimensionless') return a;
  if (a === 'ratio' || b === 'ratio') return a === 'ratio' ? b : a;
  if (a === 'length-mm' && b === 'frequency-per-ms' || b === 'length-mm' && a === 'frequency-per-ms') return 'velocity-mm-per-ms';
  if (a === 'velocity-mm-per-ms' && b === 'frequency-per-ms' || b === 'velocity-mm-per-ms' && a === 'frequency-per-ms') return 'acceleration-mm-per-ms2';
  if (a === 'velocity-mm-per-ms' && b === 'time-ms' || b === 'velocity-mm-per-ms' && a === 'time-ms') return 'length-mm';
  if (a === 'acceleration-mm-per-ms2' && b === 'time-ms' || b === 'acceleration-mm-per-ms2' && a === 'time-ms') return 'velocity-mm-per-ms';
  return null;
}

/** Combine units through division. */
export function combineDiv(a: Unit, b: Unit): Unit | null {
  if (!isUnit(a) || !isUnit(b)) return null;
  if (b === 'dimensionless' || b === 'ratio') return a;
  if (a === b) return 'dimensionless';
  if (a === 'length-mm' && b === 'time-ms') return 'velocity-mm-per-ms';
  if (a === 'velocity-mm-per-ms' && b === 'time-ms') return 'acceleration-mm-per-ms2';
  if (a === 'dimensionless' && b === 'time-ms') return 'frequency-per-ms';
  return null;
}

/** The result of inferring a unit: a unit, or an error path identifying why not. */
export type UnitResult = { ok: true; unit: Unit } | { ok: false; reason: string };

/**
 * Walk a protocol expression tree and determine the unit of its result, given a unit
 * for each variable. Bounds (depth 16, 128 nodes) mirror evaluateExpression so a lesson
 * that evaluates safely also type-checks in bounded time. The traversal never allocates
 * recursively deeper than the expression itself.
 *
 * Rules per op (ADR 0005/0036):
 *   0 CONST       → dimensionless (a bare number cannot carry a unit on the wire)
 *   1 VAR id      → known declared unit; unknown variables fail
 *   2 ADD         → combineAdd(a, b)
 *   3 SUB         → combineAdd(a, b)             (same rule as add)
 *   4 MUL         → combineMul(a, b)
 *   5 DIV         → combineDiv(a, b)
 *   6 SQRT        → dimensionless/ratio only; square-root dimensions are unrepresented
 *   7 SIN         → ratio; argument must be milli degrees (or an untyped degree literal)
 *   8 COS         → ratio
 *   9 MIN         → combineAdd(a, b)             (both operands must share a unit)
 *  10 MAX         → combineAdd(a, b)
 *  11 ABS         → a
 *  12 SCENE_TIME  → time-ticks (milli ticks, not milli milliseconds)
 *  13 MOD         → combineAdd(a, b)
 */
export function inferExpressionUnit(
  expression: CborValue,
  variableUnits: ReadonlyMap<number, Unit>,
): UnitResult {
  let nodes = 0;
  const walk = (node: CborValue, depth: number): UnitResult => {
    if (depth > LIMITS.maxExprDepth || ++nodes > LIMITS.maxExprNodes || !Array.isArray(node) || typeof node[0] !== 'number') {
      return { ok: false, reason: 'expression exceeds structural limits' };
    }
    const op = node[0];
    const arity = EXPR_ARITY[op];
    if (!Number.isInteger(op) || arity === undefined || node.length !== arity + 1) return { ok: false, reason: 'unknown op or invalid expression arity' };
    const sub = (i: number): UnitResult =>
      i >= node.length ? { ok: false, reason: `op ${op} is missing operand ${i}` } : walk(node[i]!, depth + 1);
    if (op === 0) return typeof node[1] === 'number' && Number.isSafeInteger(node[1])
      ? { ok: true, unit: 'dimensionless' } : { ok: false, reason: 'constant must be a safe integer milli value' };
    if (op === 1) {
      const id = node[1];
      if (typeof id !== 'number' || !Number.isSafeInteger(id)) return { ok: false, reason: 'variable reference is malformed' };
      const unit = variableUnits.get(id);
      return isUnit(unit) ? { ok: true, unit } : { ok: false, reason: 'unknown variable or invalid declared unit' };
    }
    if (op === 12) return { ok: true, unit: 'time-ticks' };
    const a = sub(1); if (!a.ok) return a;
    if (op === 7 || op === 8) return a.unit === 'angle-deg' || a.unit === 'dimensionless'
      ? { ok: true, unit: 'ratio' } : { ok: false, reason: 'trig requires degrees; scaled angles need explicit conversion' };
    if (op === 11) return a;
    if (op >= 14 && op <= 16) {
      return a.unit === 'dimensionless' || a.unit === 'ratio'
        ? { ok: true, unit: 'dimensionless' }
        : { ok: false, reason: `${op === 14 ? 'exp' : op === 15 ? 'ln' : 'log10'} of unit "${a.unit}" is not defined` };
    }
    if (op === 6) {
      if (a.unit === 'dimensionless' || a.unit === 'ratio') return { ok: true, unit: a.unit };
      return { ok: false, reason: `sqrt of unit "${a.unit}" is not defined` };
    }
    const b = sub(2); if (!b.ok) return b;
    const combined =
      op === 2 || op === 3 || op === 9 || op === 10 || op === 13 ? combineAdd(a.unit, b.unit)
      : op === 4 ? combineMul(a.unit, b.unit)
      : op === 5 ? combineDiv(a.unit, b.unit)
      : null;
    if (combined === null) {
      const label = op === 2 ? '+' : op === 3 ? '-' : op === 4 ? '*' : op === 5 ? '/' : op === 9 ? 'min' : op === 10 ? 'max' : op === 13 ? 'mod' : `op${op}`;
      return { ok: false, reason: `unit mismatch in ${label}: ${a.unit} vs ${b.unit}` };
    }
    return { ok: true, unit: combined };
  };
  return walk(expression, 1);
}

/** The outcome of a cycle/topological-sort check. On failure, `cycle` names the offenders. */
export type DagResult<K> =
  | { ok: true; order: K[] }
  | { ok: false; cycle: K[]; reason?: string };

export const MAX_DAG_NODES = 512;

/**
 * Deterministic topological sort with cycle reporting. Works on any set of keys with a
 * dependency function; the caller decides what a node is. Charges a work budget of
 * nodes.length * (max out-degree) so a pathological input cannot hang the validator.
 *
 * Determinism: the input `nodes` order is preserved as the tie-breaker, which gives
 * identical output for identical input across runs and platforms.
 *
 * On a cycle, returns one offending cycle in the order it was walked (first node repeated
 * at the end), not the whole cyclic subgraph; that keeps the diagnostic short and the
 * work bounded.
 */
export function topologicalOrder<K>(
  nodes: readonly K[],
  dependenciesOf: (key: K) => readonly K[],
  maxEdgesPerNode = 32,
): DagResult<K> {
  if (!Array.isArray(nodes) || nodes.length > MAX_DAG_NODES || !Number.isInteger(maxEdgesPerNode) || maxEdgesPerNode < 0 || maxEdgesPerNode > 128) return { ok: false, cycle: [], reason: 'graph exceeds structural limits' };
  if (new Set(nodes).size !== nodes.length) return { ok: false, cycle: [], reason: 'duplicate graph key' };
  const UNVISITED = 0, ON_STACK = 1, DONE = 2;
  const state = new Map<K, number>();
  for (const n of nodes) state.set(n, UNVISITED);
  const order: K[] = [];
  const stack: K[] = [];

  const visit = (key: K): DagResult<K> => {
    const current = state.get(key) ?? UNVISITED;
    if (current === DONE) return { ok: true, order: [] };
    if (current === ON_STACK) {
      const idx = stack.indexOf(key);
      return { ok: false, cycle: idx >= 0 ? [...stack.slice(idx), key] : [key, key] };
    }
    state.set(key, ON_STACK);
    stack.push(key);
    let deps: readonly K[];
    try { deps = dependenciesOf(key); }
    catch { return { ok: false, cycle: [key], reason: 'dependency callback failed' }; }
    if (!Array.isArray(deps)) return { ok: false, cycle: [key], reason: 'dependencies must be an array' };
    if (deps.length > maxEdgesPerNode) {
      stack.pop(); state.set(key, UNVISITED);
      return { ok: false, cycle: [key], reason: 'too many dependencies' };
    }
    for (const dep of deps) {
      if (!state.has(dep)) return { ok: false, cycle: [key, dep], reason: 'unknown dependency' };
      const r = visit(dep);
      if (!r.ok) return r;
    }
    stack.pop();
    state.set(key, DONE);
    order.push(key);
    return { ok: true, order: [] };
  };

  for (const n of nodes) {
    if (state.get(n) === DONE) continue;
    const r = visit(n);
    if (!r.ok) return r;
  }
  return { ok: true, order };
}

/** Sanity check: declared units are distinct strings. Called at module load. */
if (new Set(UNITS).size !== UNITS.length) {
  throw new Error('internal: duplicate unit in UNITS');
}
