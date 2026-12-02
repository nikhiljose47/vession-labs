import type { CborValue } from '../cbor.js';
import { LIMITS } from '../limits.js';
import { type Ctx, isArr, isInt } from './context.js';

/**
 * Operand count per expression op (spec 02 section 3): 0 constant, 1 variable, 2-5 arithmetic,
 * 6 sqrt, 7 sin, 8 cos, 9 min, 10 max, 11 abs; 12 scene time and 13 modulo were added by ADR 0036; 14 exp, 15 ln, 16 log10 by ADR 0048.
 */
export const EXPR_ARITY: Readonly<Record<number, number>> = {
  0: 1, 1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1, 9: 2, 10: 2, 11: 1, 12: 0, 13: 2,
  14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 2,
};

/** Scientific ops added by ADR 0048 (capability `expr2`): e^x, natural log, base-10 log. */
export const EXPR_EXP = 14;
export const EXPR_LN = 15;
export const EXPR_LOG10 = 16;
/** Inverse trig (result in degrees, milli) and power; also capability `expr2`. */
export const EXPR_ASIN = 17;
export const EXPR_ACOS = 18;
export const EXPR_ATAN = 19;
export const EXPR_POW = 20;
/** Largest EXP operand in milli (x = 20); e^20 * 1000 is still a safe integer (ADR 0048 section 5). */
export const EXPR_EXP_MAX_MILLI = 20_000;

/** True when an expression uses any ADR 0048 scientific op, which requires capability `expr2`. */
export function usesScientificOps(expr: CborValue): boolean {
  return isArr(expr) && ((isInt(expr[0]) && expr[0] >= EXPR_EXP && expr[0] <= EXPR_POW) || expr.some((node) => usesScientificOps(node)));
}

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
    if (op >= EXPR_EXP && op <= EXPR_POW) {
      // A literal operand outside the function's domain can never evaluate (ADR 0048 section 6).
      const operand = e[1];
      if (isArr(operand) && operand[0] === 0 && isInt(operand[1])) {
        if (op === EXPR_EXP && operand[1] > EXPR_EXP_MAX_MILLI) ctx.err('SCHEMA_INVALID', `${p}/1`, `exp operand must be at most ${EXPR_EXP_MAX_MILLI} milli (20)`);
        if ((op === EXPR_LN || op === EXPR_LOG10) && operand[1] < 1) ctx.err('SCHEMA_INVALID', `${p}/1`, 'log operand must be at least 1 milli (positive)');
        if ((op === EXPR_ASIN || op === EXPR_ACOS) && (operand[1] < -1000 || operand[1] > 1000)) ctx.err('SCHEMA_INVALID', `${p}/1`, 'asin/acos operand must be within -1000..1000 milli (-1..1)');
        if (op === EXPR_POW && operand[1] < 0) ctx.err('SCHEMA_INVALID', `${p}/1`, 'pow base must not be negative');
      }
    }
    for (let i = 1; i <= arity; i++) walk(e[i]!, `${p}/${i}`, depth + 1);
  };

  walk(expr, path, 1);
}
