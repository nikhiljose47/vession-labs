import type { CborValue } from '@vession/protocol';

/** A domain or overflow error from a bounded, protocol-defined expression. */
export class ExpressionError extends Error {
  constructor(message: string) { super(message); this.name = 'ExpressionError'; }
}

/** AST op that reads scene-local playback time; only valid inside a simulation binding (ADR 0036). */
export const EXPR_SCENE_TIME = 12;
/** AST op for a non-negative remainder, so a sawtooth needs no loop construct (ADR 0036). */
export const EXPR_MOD = 13;

/**
 * True when an expression reads scene time anywhere. A binding for which this holds is evaluated
 * in the derived sampling pass, never written into persistent scene state (ADR 0036 section 3).
 */
export function readsSceneTime(expression: CborValue): boolean {
  if (!Array.isArray(expression)) return false;
  if (expression[0] === EXPR_SCENE_TIME) return true;
  return expression.some((node) => readsSceneTime(node));
}

/**
 * Evaluate protocol AST ops 0-13. Constants/variables use milli units; trig input is degrees.
 * `timeMilli` is scene-local playback time in milli ticks; leaving it undefined makes op 12 an
 * error, so a time-dependent expression can never be evaluated in a context that has no clock.
 */
export function evaluateExpression(expression: CborValue, variables: ReadonlyMap<number, number>, timeMilli?: number): number {
  let nodes = 0;
  const visit = (node: CborValue, depth: number): number => {
    if (depth > 16 || ++nodes > 128 || !Array.isArray(node) || typeof node[0] !== 'number') {
      throw new ExpressionError('Expression exceeds the supported structure limits');
    }
    const op = node[0];
    const arg = (i: number): number => {
      if (i >= node.length) throw new ExpressionError('Expression has a missing operand');
      return visit(node[i]!, depth + 1);
    };
    let result: number;
    switch (op) {
      case 0:
        if (node.length !== 2 || typeof node[1] !== 'number' || !Number.isSafeInteger(node[1])) throw new ExpressionError('Invalid expression constant');
        result = node[1]; break;
      case 1: {
        if (node.length !== 2 || typeof node[1] !== 'number' || !Number.isSafeInteger(node[1])) throw new ExpressionError('Invalid variable reference');
        const value = variables.get(node[1]);
        if (value === undefined) throw new ExpressionError(`Variable ${node[1]} is unavailable`);
        result = value; break;
      }
      case 2: result = arg(1) + arg(2); break;
      case 3: result = arg(1) - arg(2); break;
      case 4: result = arg(1) * arg(2) / 1000; break;
      case 5: { const numerator = arg(1), denominator = arg(2); if (denominator === 0) throw new ExpressionError('Division by zero'); result = numerator * 1000 / denominator; break; }
      case 6: { const value = arg(1); if (value < 0) throw new ExpressionError('Square root requires a nonnegative value'); result = Math.sqrt(value / 1000) * 1000; break; }
      case 7: result = Math.sin(arg(1) / 1000 * Math.PI / 180) * 1000; break;
      case 8: result = Math.cos(arg(1) / 1000 * Math.PI / 180) * 1000; break;
      case 9: result = Math.min(arg(1), arg(2)); break;
      case 10: result = Math.max(arg(1), arg(2)); break;
      case 11: result = Math.abs(arg(1)); break;
      case EXPR_SCENE_TIME:
        if (node.length !== 1) throw new ExpressionError('Scene time takes no operands');
        if (timeMilli === undefined) throw new ExpressionError('Scene time is not available in this expression');
        result = timeMilli; break;
      case EXPR_MOD: {
        const value = arg(1), period = arg(2);
        if (period <= 0) throw new ExpressionError('Modulo requires a positive divisor');
        result = ((value % period) + period) % period; break;
      }
      default: throw new ExpressionError(`Unknown expression operation ${op}`);
    }
    if (!Number.isFinite(result) || Math.abs(result) > Number.MAX_SAFE_INTEGER) throw new ExpressionError('Expression result is outside the safe numeric range');
    return result;
  };
  const result = visit(expression, 1);
  const quantized = Math.round(result);
  if (!Number.isSafeInteger(quantized)) throw new ExpressionError('Expression result cannot be represented safely');
  return quantized;
}
