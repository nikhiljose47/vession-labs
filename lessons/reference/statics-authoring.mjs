// Authoring-time only. No expressions, simulations or solver calls enter the lesson.
import { solveBeam } from '../../packages/runtime/dist/statics.js';

export class BeamAuthoringError extends Error {
  constructor(message) { super(message); this.name = 'BeamAuthoringError'; }
}
const refuse = (message) => { throw new BeamAuthoringError(message); };
const keys = (value, allowed, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) refuse(`${label} must be an object`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) refuse(`${label}: unsupported field ${key}`);
};
const bounded = (value, min, max, label) => {
  if (!Number.isFinite(value) || value < min || value > max) refuse(`${label} must be finite in [${min}, ${max}]`);
};
const distance = (value, min, max, label) => {
  bounded(value, min, max, label);
  if (Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-8) refuse(`${label} requires millimetre precision`);
};

/**
 * Fixed model: end pin + end vertical roller, no settlement, horizontal load,
 * self-weight, material law or deflection. Downward point loads only.
 * Input metres/kN -> reviewed solver mm/N -> output kN/kN m.
 * Bounds: 0.1..50 m in mm increments; 0..8 loads, each 0.001..1000 kN.
 * Reject all other support models (including unstable ones), UDLs and uplift.
 * At most 10 moment vertices / 20 shear vertices; O(n^2), n <= 8.
 */
export function authorBeam(input) {
  keys(input, ['spanM', 'supports', 'pointLoads'], 'beam');
  if (input.supports !== 'end-pin-roller') refuse('supports must be end-pin-roller; unstable or other support models are unsupported');
  distance(input.spanM, 0.1, 50, 'spanM');
  if (!Array.isArray(input.pointLoads) || input.pointLoads.length > 8) refuse('pointLoads must be an array of at most 8 loads');
  const loads = Array.from(input.pointLoads, (load, i) => {
    keys(load, ['xM', 'downKn'], `load ${i}`);
    distance(load.xM, 0, input.spanM, `load ${i} xM`);
    bounded(load.downKn, 0.001, 1000, `load ${i} downKn (downward only)`);
    return { position: Math.round(load.xM * 1000), magnitude: load.downKn * 1000 };
  }).sort((a, b) => a.position - b.position || a.magnitude - b.magnitude);
  const lengthMm = Math.round(input.spanM * 1000);
  const solved = solveBeam({ lengthMm, pointLoads: loads, distributedLoads: [] });
  const boundaries = [...new Set([0, lengthMm, ...loads.map(p => p.position)])].sort((a, b) => a - b);
  const moment = boundaries.map(x => [x / 1000, solved.momentAt(x) / 1e6]);
  // Include the zero external sections. Never interpolate diagonally across a jump.
  // At a support, coincident applied load and reaction are one net boundary jump.
  const shear = [[0, 0], [0, solved.shearAt(0) / 1000]];
  for (const x of boundaries.slice(1, -1)) {
    const jumpN = loads.filter(p => p.position === x).reduce((sum, p) => sum + p.magnitude, 0);
    const rightN = solved.shearAt(x);
    shear.push([x / 1000, (rightN + jumpN) / 1000], [x / 1000, rightN / 1000]);
  }
  const endLoadN = loads.filter(p => p.position === lengthMm).reduce((sum, p) => sum + p.magnitude, 0);
  shear.push([input.spanM, (solved.shearAt(lengthMm) + endLoadN) / 1000], [input.spanM, 0]);
  const graph = (points) => {
    const maxAbs = Math.max(...points.map(p => Math.abs(p[1])));
    const unitsPerPixel = maxAbs === 0 ? 1 : maxAbs / 130;
    return {
      unitsPerPixel,
      // Board mapping, rounded once to nearest integer pixel (<= 0.5 px error).
      // Shared x scale: 100..700; y=300 zero; positive ordinates go up.
      points: points.map(([x, y]) => [Math.round(100 + 600 * x / input.spanM), Math.round(300 - y / unitsPerPixel)]),
    };
  };
  return {
    spanM: input.spanM,
    pointLoads: loads.map(p => ({ xM: p.position / 1000, downKn: p.magnitude / 1000 })),
    reactionLeftKn: solved.reactionLeft / 1000,
    reactionRightKn: solved.reactionRight / 1000,
    peakMoment: { xM: solved.peakMoment.xMm / 1000, knM: solved.peakMoment.value / 1e6 },
    shear, moment, shearGraph: graph(shear), momentGraph: graph(moment),
  };
}

export const BEAM_EXAMPLE = Object.freeze({
  spanM: 8, supports: 'end-pin-roller',
  pointLoads: Object.freeze([Object.freeze({ xM: 2, downKn: 12 }), Object.freeze({ xM: 6, downKn: 4 })]),
});
