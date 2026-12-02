import type { IrSimulation } from './ir.js';
import { BindableProperty as P, SimTemplate } from './objects.js';

export function isContactMotion(template: number): boolean {
  return template === SimTemplate.BRAKING || template === SimTemplate.BOUNCING_BALL;
}

/** ADR 0047. Fixed parameters, template-specific units; no solver in protocol. */
export function contactParameters(sim: IrSimulation): number[] {
  if (!isContactMotion(sim.templateId)) throw new Error('Unknown contact motion template');
  const braking = sim.templateId === SimTemplate.BRAKING;
  const name = braking ? 'Braking' : 'Bounce';
  const ranges = braking ? [[-100, 100], [1, 20000], [0, 0], [0, 0]]
    : [[0, 10000], [-100, 100], [0, 20000], [0, 1000]];
  ranges.push([1, 10000], [1, 1000], [-30000000, 30000000], [-30000000, 30000000]);
  if (sim.variables.length !== 8) throw new Error(`${name} requires exactly eight fixed parameters (ADR 0047)`);
  const values = ranges.map((range, i) => {
    const min = range[0]!, max = range[1]!;
    const v = sim.variables.find((item) => item.varId === i + 1);
    if (!v || !Number.isSafeInteger(v.initialMilli) || v.initialMilli < min || v.initialMilli > max
      || v.minMilli !== v.initialMilli || v.maxMilli !== v.initialMilli || v.stepMilli !== 1) {
      throw new Error(`${name} parameter ${i + 1} must be a fixed integer in ${min}..${max}, step 1`);
    }
    return v.initialMilli;
  });
  const [a, b, g, , t, scale, ox, oy] = values as [number, number, number, number, number, number, number, number];
  const u = Math.min(t, Math.abs(a) / (b / 1e6));
  const distance = braking ? Math.abs(a) * u - b / 1e6 * u * u / 2 : a + Math.abs(b) * t + g / 1e6 * t * t / 2;
  if (Math.abs(ox) / 1000 + (braking ? scale * distance / 1000 : 0) > 30000
    || Math.abs(oy) / 1000 + (braking ? 0 : scale * distance / 1000) > 30000) {
    throw new Error(`${name} envelope exceeds 30000 board units; reduce origin, duration, speed or scale`);
  }
  const x = sim.bindings.find((item) => item.propertyId === P.X), y = sim.bindings.find((item) => item.propertyId === P.Y);
  if (sim.bindings.length !== 2 || !x || !y || x.objectId !== y.objectId
    || !Array.isArray(x.expr) || x.expr.length !== 2 || x.expr[0] !== 1 || x.expr[1] !== 7
    || !Array.isArray(y.expr) || y.expr.length !== 2 || y.expr[0] !== 1 || y.expr[1] !== 8) {
    throw new Error(`${name} needs one target with X expression [1,7] and Y expression [1,8]`);
  }
  return values;
}
