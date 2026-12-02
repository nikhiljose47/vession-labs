import type { IrSimulation } from './ir.js';
import { BindableProperty as P, SimTemplate } from './objects.js';

/**
 * Bounded statics playback: a simply supported beam (ideal pin at x=0, ideal roller at x=span)
 * carrying one fixed downward point load. Fixed-slot parameters on the existing simulation
 * record; the protocol validates bounds but never solves (the runtime does, once).
 *
 * Variables (fixed: min = max = initial, step 1):
 *   1  span in millimetres, 1..100000
 *   2  load position from the pin in millimetres, 0..span
 *   3  load in newtons (downward), 1..10000000
 * Outputs (declared at 0, written only by the runtime, never authored), as milli of the displayed
 * unit, so a numeric label shows kN and kN.m:
 *   101  reaction at the pin in newtons (= milli-kN)
 *   102  reaction at the roller in newtons
 *   103  peak bending moment in N.m (= milli-kN.m)
 */
export const BeamParameter = { SPAN_MM: 1, LOAD_POSITION_MM: 2, LOAD_N: 3, REACTION_LEFT_OUT: 101, REACTION_RIGHT_OUT: 102, PEAK_MOMENT_OUT: 103 } as const;
export const BEAM_MAX_SPAN_MM = 100_000;
export const BEAM_MAX_LOAD_N = 10_000_000;
const OUTPUTS: readonly number[] = [BeamParameter.REACTION_LEFT_OUT, BeamParameter.REACTION_RIGHT_OUT, BeamParameter.PEAK_MOMENT_OUT];

export const isBeam = (template: number): boolean => template === SimTemplate.BEAM_STATICS;

export interface BeamParameters { spanMm: number; loadPositionMm: number; loadN: number; outputs: number[] }

function fixedInt(sim: IrSimulation, id: number, min: number, max: number, what: string): number {
  const v = sim.variables.find((item) => item.varId === id);
  if (!v) throw new Error(`Beam is missing ${what} (variable ${id})`);
  if (!Number.isSafeInteger(v.initialMilli) || v.initialMilli < min || v.initialMilli > max
    || v.minMilli !== v.initialMilli || v.maxMilli !== v.initialMilli || v.stepMilli !== 1) {
    throw new Error(`Beam ${what} (variable ${id}) must be a fixed integer in ${min}..${max}, step 1`);
  }
  return v.initialMilli;
}

/** Shared semantic rule: parse and bound one beam; throws a readable Error. */
export function beamParameters(sim: IrSimulation): BeamParameters {
  if (!isBeam(sim.templateId)) throw new Error('Unknown beam template');
  const spanMm = fixedInt(sim, BeamParameter.SPAN_MM, 1, BEAM_MAX_SPAN_MM, 'span in millimetres');
  const loadPositionMm = fixedInt(sim, BeamParameter.LOAD_POSITION_MM, 0, spanMm, 'load position in millimetres');
  const loadN = fixedInt(sim, BeamParameter.LOAD_N, 1, BEAM_MAX_LOAD_N, 'load in newtons');
  const outputs: number[] = [];
  for (const v of sim.variables) {
    if (v.varId === 1 || v.varId === 2 || v.varId === 3) continue;
    if (!OUTPUTS.includes(v.varId)) throw new Error(`Beam variable ${v.varId} is not a parameter or an output of this beam`);
    if (v.minMilli !== 0 || v.maxMilli !== 0 || v.initialMilli !== 0 || v.stepMilli !== 1) {
      throw new Error(`Beam output ${v.varId} must be declared fixed at 0 (min 0, max 0, step 1); the runtime fills it`);
    }
    outputs.push(v.varId);
  }
  if (sim.bindings.length < 1 || sim.bindings.length > OUTPUTS.length) throw new Error('Beam needs between one and three bindings');
  const targets = new Set<number>();
  for (const b of sim.bindings) {
    if (b.propertyId !== P.NUMERIC_VALUE_MILLI) throw new Error('Beam bindings must drive the numeric value of a numeric label (property 13)');
    const id = Array.isArray(b.expr) && b.expr.length === 2 && b.expr[0] === 1 ? b.expr[1] : undefined;
    if (typeof id !== 'number' || !outputs.includes(id)) throw new Error('Beam binding expression must be [1, outputId] for a declared output');
    if (targets.has(b.objectId)) throw new Error('Beam binds each label at most once');
    targets.add(b.objectId);
  }
  return { spanMm, loadPositionMm, loadN, outputs };
}
