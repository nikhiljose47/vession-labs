import { SimTemplate, type IrSimulation, type IrSimVariable } from '@vession/protocol';

/** Geometry helpers for the built-in circle/chord and triangle templates.
 * Coordinates use the board's y-down convention. Inputs and outputs are logical units. */
interface Point { x: number; y: number }

/** Parameter roles follow declaration order. Older one-variable lessons use their authored bindings. */
export function geometryTemplateVariables(sim: IrSimulation): { first: IrSimVariable; second: IrSimVariable } | null {
  if (sim.templateId !== SimTemplate.CIRCLE_CHORD && sim.templateId !== SimTemplate.TRIANGLE_ANGLE) return null;
  const [first, second] = sim.variables;
  return first && second ? { first, second } : null;
}

export function geometryTemplateError(sim: IrSimulation, values: ReadonlyMap<number, number>): string | null {
  const roles = geometryTemplateVariables(sim);
  if (!roles) return null;
  const first = values.get(roles.first.varId) ?? roles.first.initialMilli;
  const second = values.get(roles.second.varId) ?? roles.second.initialMilli;
  if (sim.templateId === SimTemplate.CIRCLE_CHORD) {
    return first > 0 && Math.abs(second) <= 1000 ? null : 'Use a positive radius and a chord offset from −1 to 1.';
  }
  return first > 0 && second > 0 && first + second < 180000 ? null : 'Use two positive angles whose sum is less than 180°.';
}

export interface CircleChordGeometry {
  center: Point;
  radius: number;
  offset: number;
  distance: number;
  start: Point;
  end: Point;
  length: number;
}

export function circleChord(cx: number, cy: number, radius: number, fraction: number): CircleChordGeometry {
  if (![cx, cy, radius, fraction].every(Number.isFinite) || radius <= 0 || fraction < -1 || fraction > 1) {
    throw new RangeError('Circle requires a positive radius and chord fraction between -1 and 1');
  }
  const offset = radius * fraction;
  // This form avoids cancellation in r² - d² near tangency.
  const halfLength = radius * Math.sqrt(Math.max(0, (1 - fraction) * (1 + fraction)));
  const result = { center: { x: cx, y: cy }, radius, offset, distance: Math.abs(offset),
    start: { x: cx - halfLength, y: cy + offset }, end: { x: cx + halfLength, y: cy + offset }, length: 2 * halfLength };
  if (![result.start.x, result.start.y, result.end.x, result.end.y, result.length].every(Number.isFinite)) {
    throw new RangeError('Circle geometry exceeds the supported numeric range');
  }
  return result;
}

export interface TriangleGeometry { a: Point; b: Point; c: Point; angles: [number, number, number] }

/** Construct a triangle above a horizontal base; angles are degrees at A and B. */
export function triangleAngles(a: number, b: number, baseLength: number): TriangleGeometry {
  if (![a, b, baseLength].every(Number.isFinite) || a <= 0 || b <= 0 || a + b >= 180 || baseLength <= 0) {
    throw new RangeError('Triangle angles must be positive and sum to less than 180 degrees');
  }
  const c = 180 - a - b;
  const radians = Math.PI / 180;
  const sideAC = baseLength * Math.sin(b * radians) / Math.sin(c * radians);
  const result: TriangleGeometry = { a: { x: 0, y: 0 }, b: { x: baseLength, y: 0 },
    c: { x: sideAC * Math.cos(a * radians), y: -sideAC * Math.sin(a * radians) }, angles: [a, b, c] };
  if (![result.c.x, result.c.y].every(Number.isFinite)) throw new RangeError('Triangle geometry exceeds the supported numeric range');
  return result;
}
