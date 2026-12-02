import type { IrSimulation } from './ir.js';
import { BindableProperty as P } from './objects.js';

/** ADR 0045. Fixed parameter slots; scales are template-specific, not generic milli. */
export const ProjectileParameter = { VX: 1, VY: 2, GRAVITY: 3, DRAG: 4, DURATION_MS: 5, SCALE: 6, ORIGIN_X: 7, ORIGIN_Y: 8 } as const;
const ranges = [[-100, 100], [-100, 100], [0, 20000], [0, 10], [1, 10000], [1, 1000], [-30000000, 30000000], [-30000000, 30000000]] as const;

/** One shared semantic rule, reused at the runtime boundary. No solver executes here. */
export function projectileParameters(sim: IrSimulation): number[] {
  if (sim.variables.length !== 8) throw new Error('Projectile requires exactly eight fixed parameters (ADR 0045)');
  const values = ranges.map(([min, max], i) => {
    const v = sim.variables.find((item) => item.varId === i + 1);
    if (!v || !Number.isSafeInteger(v.initialMilli) || v.initialMilli < min || v.initialMilli > max
      || v.minMilli !== v.initialMilli || v.maxMilli !== v.initialMilli || v.stepMilli !== 1) {
      throw new Error(`Projectile parameter ${i + 1} must be a fixed integer in ${min}..${max}, step 1`);
    }
    return v.initialMilli;
  });
  const [vx, vy, g, , t, scale, ox, oy] = values as [number, number, number, number, number, number, number, number];
  if (Math.abs(ox) / 1000 + scale / 1000 * Math.abs(vx) * t > 30000
    || Math.abs(oy) / 1000 + scale / 1000 * (Math.abs(vy) * t + g / 1e6 * t * t / 2) > 30000) {
    throw new Error('Projectile trajectory envelope exceeds 30000 board units; reduce duration, speed or scale');
  }
  const x = sim.bindings.find((b) => b.propertyId === P.X);
  const y = sim.bindings.find((b) => b.propertyId === P.Y);
  if (sim.bindings.length !== 2 || !x || !y || x.objectId !== y.objectId
    || !Array.isArray(x.expr) || x.expr.length !== 2 || x.expr[0] !== 1 || x.expr[1] !== 7
    || !Array.isArray(y.expr) || y.expr.length !== 2 || y.expr[0] !== 1 || y.expr[1] !== 8) {
    throw new Error('Projectile needs one target with X expression [1,7] and Y expression [1,8]');
  }
  return values;
}
