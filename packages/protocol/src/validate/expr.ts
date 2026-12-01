import type { CborValue } from '../cbor.js';
import { LIMITS } from '../limits.js';
import { type Ctx, isArr, isInt } from './context.js';

/**
 * Operand count per expression op (spec 02 section 3): 0 constant, 1 variable, 2-5 arithmetic,
 * 6 sqrt, 7 sin, 8 cos, 9 min, 10 max, 11 abs; 12 scene time and 13 modulo were added by ADR 0036.
 */
export const EXPR_ARITY: Readonly<Record<number, number>> = {
  0: 1, 1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1, 9: 2, 10: 2, 11: 1, 12: 0, 13: 2,
};

/** Op 12 reads scene-local playback time. It is accepted only where a clock exists (ADR 0036). */
export const EXPR_SCENE_TIME = 12;

/**
 * Validate a bounded expression AST: known ops, exact arity, integer constants, known variables,
 * depth and node caps. `allowTime` is true only for a simulation binding, which is the one context
 * the runtime evaluates against a scene clock; a graph plot expression has none (ADR 0036).
 */
export function checkExpr(ctx: Ctx, expr: CborValue, vars: ReadonlySet<number>, path: string, allowTime = false): void {
  const state = { nodes: 0, reported: false };

  const walk = (e: CborValue, p: string, depth: number): void => {
    if (depth > LIMITS.maxExprDepth) return ctx.err('LIMIT_EXCEEDED', p, 'expression too deep');
    if (++state.nodes > LIMITS.maxExprNodes) {
      if (!state.reported) ctx.err('LIMIT_EXCEEDED', p, 'too many expression nodes');
      state.reported = true;
      return;
    }
    if (!isArr(e) || !isInt(e[0])) return ctx.err('SCHEMA_INVALID', p, 'expression must be [op,...]');
    const op = e[0];
    const arity = EXPR_ARITY[op];
    if (arity === undefined) return ctx.err('SCHEMA_INVALID', p, `unknown expression op ${op}`);
    if (e.length !== arity + 1) return ctx.err('SCHEMA_INVALID', p, `op ${op} needs ${arity} operand(s)`);
    if (op === 0) {
      if (!isInt(e[1])) ctx.err('SCHEMA_INVALID', `${p}/1`, 'constant must be integer milli');
      return;
    }
    if (op === EXPR_SCENE_TIME && !allowTime) {
      return ctx.err('SCHEMA_INVALID', p, 'scene time is only available in a simulation binding');
    }
    if (op === 1) {
      if (!isInt(e[1]) || !vars.has(e[1])) ctx.err('REFERENCE_INVALID', `${p}/1`, 'unknown variable id');
      return;
    }
    for (let i = 1; i <= arity; i++) walk(e[i]!, `${p}/${i}`, depth + 1);
  };

  walk(expr, path, 1);
}
