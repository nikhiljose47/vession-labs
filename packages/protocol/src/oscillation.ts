import type { IrSimulation } from './ir.js';
import { BindableProperty as P, SimTemplate } from './objects.js';

export const OscillationParameter = { DURATION_MS: 5, SCALE: 6, ORIGIN_X: 7, ORIGIN_Y: 8 } as const;
export function isOscillation(template: number): boolean {
  return template === SimTemplate.SPRING_HARMONIC || template === SimTemplate.PENDULUM_SMALL_ANGLE;
}

/** ADR 0046: shared semantic checks; the protocol never runs a solver. */
export function oscillationParameters(sim: IrSimulation): number[] {
  const spring = sim.templateId === SimTemplate.SPRING_HARMONIC;
  if (!isOscillation(sim.templateId)) throw new Error('Unknown oscillation template');
  const name = spring ? 'Spring' : 'Pendulum (small-angle, at most 15 degrees)';
  const ranges = [spring ? [0, 10000] : [100, 10000], spring ? [1, 1000000] : [-150, 150],
    spring ? [100, 100000] : [1, 20000], spring ? [-3142, 3142] : [0, 0],
    [1, 60000], [1, 1000], [-30000000, 30000000], [-30000000, 30000000]];
  if (sim.variables.length !== 8) throw new Error(`${name} requires exactly eight fixed parameters (ADR 0046)`);
  const values = ranges.map((range, i) => {
    const min = range[0]!, max = range[1]!;
    const v = sim.variables.find((item) => item.varId === i + 1);
    if (!v || !Number.isSafeInteger(v.initialMilli) || v.initialMilli < min || v.initialMilli > max
      || v.minMilli !== v.initialMilli || v.maxMilli !== v.initialMilli || v.stepMilli !== 1) {
      throw new Error(`${name} parameter ${i + 1} must be a fixed integer in ${min}..${max}, step 1`);
    }
    return v.initialMilli;
  });
  const radius = values[0]!, scale = values[5]!;
  if (Math.abs(values[6]!) / 1000 + scale * radius / 1000 > 30000
    || Math.abs(values[7]!) / 1000 + (spring ? 0 : scale * radius / 1000) > 30000) {
    throw new Error(`${name} envelope exceeds 30000 board units; reduce origin, scale or amplitude/length`);
  }
  const x = sim.bindings.find((b) => b.propertyId === P.X), y = sim.bindings.find((b) => b.propertyId === P.Y);
  if (sim.bindings.length !== 2 || !x || !y || x.objectId !== y.objectId
    || !Array.isArray(x.expr) || x.expr.length !== 2 || x.expr[0] !== 1 || x.expr[1] !== 7
    || !Array.isArray(y.expr) || y.expr.length !== 2 || y.expr[0] !== 1 || y.expr[1] !== 8) {
    throw new Error(`${name} needs one target with X expression [1,7] and Y expression [1,8]`);
  }
  return values;
}
