// Simulation template catalog (A06 v0.1). Authoring time only, never shipped.
// Emits ordinary schemaVersion 1 sources: no new opcode, solver or expression operator.
// Three kinds, never to be confused with each other:
//   fixed-playback    parameters are chosen at authoring time; the runtime's reviewed solver plays them
//   live-parameters   the learner moves bounded sliders; authored closed-form expressions recompute
//   authored-frames   numbers computed here and baked as keyframes; NOT a live simulation
// All models are idealised teaching models, not engineering-design or clinical tools.
import { authorBeam } from './statics-authoring.mjs';
import { crankSliderBindings } from '../catalog/motion.mjs';
import {
  K, V, P, add, sub, mul, div, sin, cos, max, CUSTOM_SIM_TEMPLATE,
  lesson, add_, text, caption, setCaption,
} from './lib.mjs';

export class TemplateError extends Error {
  constructor(message) { super(message); this.name = 'TemplateError'; }
}
const refuse = (message) => { throw new TemplateError(message); };

const param = (id, label, unit, min, max_, step, def) => Object.freeze({ id, label, unit, min, max: max_, step, default: def });

/** Strict: unknown, non-finite, out-of-range and off-step values are rejected, never clamped. */
export function resolveParams(templateId, given = {}, preset) {
  const template = SIM_TEMPLATES[templateId] ?? refuse(`unknown template ${templateId}`);
  if (preset !== undefined && !Object.hasOwn(template.presets, preset)) refuse(`${templateId}: unknown preset ${preset}`);
  const values = { ...(preset === undefined ? {} : template.presets[preset]), ...given };
  for (const key of Object.keys(values)) if (!template.params.some((p) => p.id === key)) refuse(`${templateId}: unknown parameter ${key}`);
  return Object.fromEntries(template.params.map((p) => {
    const value = Object.hasOwn(values, p.id) ? values[p.id] : p.default;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < p.min || value > p.max) {
      refuse(`${templateId}.${p.id} must be a number in [${p.min}, ${p.max}] ${p.unit}`);
    }
    const steps = (value - p.min) / p.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) refuse(`${templateId}.${p.id} must be on steps of ${p.step} from ${p.min}`);
    return [p.id, value];
  }));
}

/* ---------- shared builders ---------- */

const START = 20;
const line = (tick, id, x1, y1, x2, y2, width = 3) => add_(tick, id, 'line', [x1, y1, x2, y2], { width });
const circle = (tick, id, x, y, r, extra) => add_(tick, id, 'circle', [x, y, r], { width: 3, ...extra });
const polyline = (tick, id, points, closed = false) => add_(tick, id, 'polygon', [points, closed], { width: 3 });
const readout = (tick, id, x, y, milli, decimals, prefix, suffix) =>
  add_(tick, id, 'numericLabel', [x, y, Math.round(milli), decimals, prefix, suffix], { fontSize: [1, 30] });
const heading = (title) => add_(0, 'heading', 'reflowText', [1, 0, title]);
const scaleFor = (units, mm) => Math.max(1, Math.min(1000, Math.floor((units / mm) * 1000)));
const fixedVars = (names, values) => values.map((v, i) => [i + 1, names[i], v, v, 1, v]);
const range = (id, name, min, max_, step, initial) => [id, name, min * 1000, max_ * 1000, step * 1000, Math.round(initial * 1000)];

function build({ templateId, title, subject, chapter, objective, note, events, simulation, durationTicks }) {
  const source = lesson({
    id: `a06-${templateId}`,
    title, subject, chapter,
    objectives: [objective],
    sourceRefs: [`Idealised textbook model; A06 template ${templateId}. Not reviewed.`],
    scenes: [{
      id: 'main', title, durationTicks, view: [800, 590],
      events: [heading(title), caption(0, 'explain', note), ...events],
    }],
    simulations: simulation ? [simulation] : [],
  });
  return source;
}

const startSim = (sim, policy) => ({ tick: START, op: 'SIM_START', sim, policy });

/** The one-circle solver templates (6 to 10) share this record shape. */
function ballSim(id, templateId, description, values) {
  const names = ['p1', 'p2', 'p3', 'p4', 'duration ms', 'scale', 'origin x', 'origin y'];
  return {
    id, templateId, description,
    variables: fixedVars(names, values),
    bindings: [['ball', P.x, V(7)], ['ball', P.y, V(8)]],
  };
}

/* ---------- mechanics ---------- */

function projectileFlight(p, meta) {
  const T = (2 * p.vy) / 9.81;
  if (T > 10) refuse('projectile: flight time exceeds the 10 s playback limit; reduce vy');
  const R = p.vx * T;
  const H = (p.vy * p.vy) / (2 * 9.81);
  const scale = scaleFor(640, Math.max(R * 1000, H * 1000 * (640 / 330)));
  const durationMs = Math.round(T * 1000);
  const path = Array.from({ length: 31 }, (_, i) => {
    const t = (T * i) / 30;
    return [Math.round(80 + p.vx * t * scale), Math.round(480 - (p.vy * t - 4.905 * t * t) * scale)];
  });
  return build({
    ...meta, durationTicks: START + Math.ceil(durationMs / 100) + 30,
    objective: 'Relate launch velocity components to flight time, range and height',
    note: `Computed with g = 9.81 m/s2 and no air resistance: flight ${T.toFixed(2)} s, range ${R.toFixed(1)} m, height ${H.toFixed(1)} m.`,
    events: [
      line(0, 'ground', 40, 492, 760, 492),
      polyline(0, 'path', path),
      circle(0, 'ball', 80, 480, 10),
      text(0, 'launch', 400, 540, `vx = ${p.vx} m/s, vy = ${p.vy} m/s upward`),
      startSim('flight', 0),
    ],
    simulation: ballSim('flight', 6, 'Projectile without drag', [p.vx, -p.vy, 9810, 0, durationMs, scale, 80000, 480000]),
  });
}

function projectileExplorer(p, meta) {
  const g = K(9.81);
  const speed = V(1);
  const angle = V(2);
  const R = mul(div(mul(speed, speed), g), sin(mul(K(2), angle)));
  const H = div(mul(mul(speed, sin(angle)), mul(speed, sin(angle))), K(19.62));
  const PX = 7; // board units per metre; the largest range (92 m) and height (43 m) both fit.
  const x = (f) => add(K(80), mul(R, K(PX * f)));
  const y = (f) => sub(K(480), mul(H, K(PX * 4 * f * (1 - f))));
  const fractions = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const rad = (p.angle * Math.PI) / 180;
  const R0 = (p.speed ** 2 * Math.sin(2 * rad)) / 9.81;
  const H0 = (p.speed * Math.sin(rad)) ** 2 / 19.62;
  return build({
    ...meta, durationTicks: 200,
    objective: 'Predict how speed and angle change range and height',
    note: 'Move the sliders. The dots are computed points on the path (no air resistance, g = 9.81 m/s2), not a flying ball.',
    events: [
      line(0, 'ground', 40, 492, 760, 492),
      circle(0, 'origin', 80, 480, 6),
      ...fractions.map((f, i) => circle(0, `dot${i}`,
        Math.round(80 + PX * R0 * f), Math.round(480 - PX * 4 * H0 * f * (1 - f)), f === 1 ? 12 : 5)),
      readout(0, 'range-value', 80, 530, R0 * 1000, 1, 'Range = ', ' m'),
      readout(0, 'height-value', 420, 530, H0 * 1000, 1, 'Height = ', ' m'),
      startSim('explore', 2),
    ],
    simulation: {
      id: 'explore', templateId: CUSTOM_SIM_TEMPLATE, description: 'Projectile range and height',
      variables: [range(1, 'Speed (m/s)', 5, 30, 1, p.speed), range(2, 'Angle (degrees)', 15, 75, 5, p.angle)],
      bindings: [
        ...fractions.flatMap((f, i) => [[`dot${i}`, P.x, x(f)], [`dot${i}`, P.y, y(f)]]),
        ['range-value', P.value, R],
        ['height-value', P.value, H],
      ],
    },
  });
}

function springMotion(p, meta) {
  const amplitudeMm = Math.round(p.amplitude * 1000);
  const durationMs = 12000;
  const scale = scaleFor(250, amplitudeMm);
  const period = 2 * Math.PI * Math.sqrt(p.mass / p.stiffness);
  return build({
    ...meta, durationTicks: START + durationMs / 100 + 20,
    objective: 'Relate mass and stiffness to the period of oscillation',
    note: `Ideal undamped spring: period ${period.toFixed(2)} s. The spring itself is not drawn while the mass moves.`,
    events: [
      line(0, 'rail', 80, 340, 720, 340),
      line(0, 'centre', 400, 180, 400, 360, 1),
      circle(0, 'ball', 400 + Math.round((amplitudeMm * scale) / 1000), 300, 30),
      text(0, 'values', 400, 440, `m = ${p.mass} kg, k = ${p.stiffness} N/m, A = ${p.amplitude} m`),
      startSim('spring', 0),
    ],
    simulation: ballSim('spring', 8, 'Undamped spring',
      [amplitudeMm, Math.round(p.stiffness * 1000), Math.round(p.mass * 1000), 0, durationMs, scale, 400000, 300000]),
  });
}

function pendulumMotion(p, meta) {
  const lengthMm = Math.round(p.length * 1000);
  const durationMs = 12000;
  const scale = scaleFor(360, lengthMm);
  const units = (lengthMm * scale) / 1000;
  const rad = (p.angle * Math.PI) / 180;
  return build({
    ...meta, durationTicks: START + durationMs / 100 + 20,
    objective: 'Relate pendulum length to period',
    note: `Small-angle approximation (at most 15 degrees): period ${(2 * Math.PI * Math.sqrt(p.length / 9.81)).toFixed(2)} s. No rod is drawn while the bob moves.`,
    events: [
      line(0, 'support', 300, 100, 500, 100, 5),
      line(0, 'vertical', 400, 100, 400, Math.round(100 + units), 1),
      circle(0, 'ball', Math.round(400 + units * Math.sin(rad)), Math.round(100 + units * Math.cos(rad)), 22),
      text(0, 'values', 400, 540, `L = ${p.length} m, release angle = ${p.angle} degrees`),
      startSim('pendulum', 0),
    ],
    simulation: ballSim('pendulum', 9, 'Small-angle pendulum',
      [lengthMm, Math.round(p.angle * 10), 9810, 0, durationMs, scale, 400000, 100000]),
  });
}

function brakingMotion(p, meta) {
  const stopS = p.speed / p.deceleration;
  if (stopS > 10) refuse('braking: stopping time exceeds the 10 s playback limit');
  const distance = (p.speed * p.speed) / (2 * p.deceleration);
  const scale = scaleFor(620, distance * 1000);
  const durationMs = Math.round(stopS * 1000);
  const stopX = Math.round(80 + distance * scale);
  return build({
    ...meta, durationTicks: START + Math.ceil(durationMs / 100) + 30,
    objective: 'Find stopping time and distance under constant deceleration',
    note: `Constant deceleration: stops after ${stopS.toFixed(2)} s and ${distance.toFixed(1)} m. The circle stands for the vehicle.`,
    events: [
      line(0, 'road', 40, 322, 760, 322),
      line(0, 'stop', stopX, 260, stopX, 340, 2),
      circle(0, 'ball', 80, 300, 20),
      text(0, 'values', 400, 420, `u = ${p.speed} m/s, a = ${p.deceleration} m/s2 opposing`),
      startSim('braking', 0),
    ],
    simulation: ballSim('braking', 7, 'Braking at constant deceleration',
      [p.speed, Math.round(p.deceleration * 1000), 0, 0, durationMs, scale, 80000, 300000]),
  });
}

function bounceMotion(p, meta) {
  const heightMm = Math.round(p.height * 1000);
  const scale = scaleFor(360, heightMm);
  // The validator bounds the free-fall envelope (height + g t^2 / 2) to 30000 board units.
  const reachMm = (30000 * 1000) / scale - heightMm;
  const durationMs = Math.min(8000, Math.floor(Math.sqrt((2 * reachMm) / 9810) * 10) * 100);
  return build({
    ...meta, durationTicks: START + durationMs / 100 + 20,
    objective: 'See how restitution reduces successive bounce heights',
    note: 'Point-mass bounce with g = 9.81 m/s2: no drag, spin or deformation.',
    events: [
      line(0, 'floor', 200, 512, 600, 512, 5),
      circle(0, 'ball', 400, Math.round(500 - (heightMm * scale) / 1000), 12),
      text(0, 'values', 400, 555, `drop height = ${p.height} m, e = ${p.restitution}`),
      startSim('bounce', 0),
    ],
    simulation: ballSim('bounce', 10, 'Bouncing ball',
      [heightMm, 0, 9810, Math.round(p.restitution * 1000), durationMs, scale, 400000, 500000]),
  });
}

function crankSlider(p, meta) {
  const periodTicks = Math.round(p.period * 10);
  const cx = 220;
  const cy = 300;
  return build({
    ...meta, durationTicks: 300,
    objective: 'Relate crank rotation to slider travel',
    note: `In-line crank-slider, exact kinematics. Stroke = ${2 * p.radius} units. The connecting rod is not drawn.`,
    events: [
      circle(0, 'crank-circle', cx, cy, p.radius),
      line(0, 'axis', cx, cy, 720, cy, 1),
      circle(0, 'pin', cx + p.radius, cy, 10),
      add_(0, 'slider', 'rect', [cx + p.radius + p.rod - 30, cy - 25, 60, 50, 0], { width: 3 }),
      startSim('crank', 0),
    ],
    simulation: {
      id: 'crank', templateId: CUSTOM_SIM_TEMPLATE, description: 'Crank-slider kinematics',
      variables: [range(1, 'Unused', 0, 1, 1, 0)],
      bindings: crankSliderBindings({ pin: 'pin', slider: 'slider', cx, cy, radius: p.radius, rodLength: p.rod, periodTicks, startTick: START, sliderHalfWidth: 30 }),
    },
  });
}

/* ---------- electrical ---------- */

function dcCircuit(parallel) {
  return (p, meta) => {
    const volts = Math.round(p.voltage * 1000);
    const resistor = (k, a, b, ohms) => [[10 * k + 1, a], [10 * k + 2, b], [10 * k + 3, ohms]]
      .map(([id, v]) => [id, `resistor ${k} field ${id % 10}`, v, v, 1, v]);
    const outputs = parallel
      ? [[111, 'I1 = ', ' mA'], [112, 'I2 = ', ' mA'], [120, 'Source current = ', ' mA']]
      : [[101, 'Source node = ', ' V'], [102, 'Voltage across R2 = ', ' V'], [120, 'Current = ', ' mA']];
    const wires = parallel
      ? [[160, 120, 640, 120], [160, 340, 640, 340], [160, 120, 160, 340], [400, 120, 400, 340], [640, 120, 640, 340]]
      : [[160, 120, 640, 120], [160, 340, 640, 340], [160, 120, 160, 340], [640, 120, 640, 340]];
    const boxes = parallel
      ? [[375, 190, 50, 80, 0], [615, 190, 50, 80, 0]]
      : [[330, 95, 140, 50, 0], [615, 160, 50, 140, 0]];
    return build({
      ...meta, durationTicks: 120,
      objective: parallel ? 'Find branch currents in a parallel circuit' : 'Find current and voltage in a series circuit',
      note: 'Ideal source, ideal wires, linear resistors. Values are solved by the runtime circuit solver.',
      events: [
        ...wires.map((w, i) => line(0, `wire${i}`, ...w)),
        circle(0, 'source', 160, 230, 36, { fill: 'white' }),
        text(0, 'source-text', 90, 240, `${p.voltage} V`),
        ...boxes.map((b, i) => add_(0, `r${i + 1}`, 'rect', b, { width: 3, fill: 'white' })),
        text(0, 'r-values', 400, 70, `R1 = ${p.r1} ohm, R2 = ${p.r2} ohm`),
        ...outputs.map(([, prefix, suffix], i) => readout(0, `out${i}`, 200, 410 + 55 * i, 0, 3, prefix, suffix)),
        startSim('circuit', 0),
      ],
      simulation: {
        id: 'circuit', templateId: 15, description: 'DC resistor circuit',
        variables: [
          [1, 'source mV', volts, volts, 1, volts],
          ...resistor(1, 1, parallel ? 0 : 2, p.r1),
          ...resistor(2, parallel ? 1 : 2, 0, p.r2),
          ...outputs.map(([id]) => [id, `output ${id}`, 0, 0, 1, 0]),
        ],
        bindings: outputs.map(([id], i) => [`out${i}`, P.value, V(id)]),
      },
    });
  };
}

function rcCharging(p, meta) {
  // tau (s) = R (kohm) x C (uF) / 1000. One tick is 0.1 s; scene time [12] reads in ticks.
  const t = div(max(K(0), sub([12], K(START))), K(10));
  const tau = div(mul(V(2), V(3)), K(1000));
  const decay = [14, sub(K(0), div(t, tau))];
  const vc = mul(V(1), sub(K(1), decay));
  const height = mul(vc, K(12));
  return build({
    ...meta, durationTicks: 300,
    objective: 'See the capacitor voltage rise and the current fall with time constant RC',
    note: 'Ideal RC charging from zero, v = V(1 - e^(-t/RC)), to 0.001 precision. Moving a slider pauses time and recomputes this instant.',
    events: [
      line(0, 'base', 100, 480, 300, 480),
      add_(0, 'bar', 'rect', [160, 479, 80, 1, 0], { width: 3 }),
      text(0, 'bar-label', 200, 530, 'Capacitor voltage'),
      readout(0, 'vc-value', 380, 250, 0, 2, 'v = ', ' V'),
      readout(0, 'i-value', 380, 320, (p.voltage / p.resistance) * 1000, 2, 'i = ', ' mA'),
      readout(0, 'tau-value', 380, 390, p.resistance * p.capacitance, 2, 'RC = ', ' s'),
      startSim('rc', 2),
    ],
    simulation: {
      id: 'rc', templateId: CUSTOM_SIM_TEMPLATE, description: 'RC charging',
      variables: [
        range(1, 'Source (V)', 1, 24, 1, p.voltage),
        range(2, 'Resistance (kohm)', 1, 20, 1, p.resistance),
        range(3, 'Capacitance (uF)', 100, 1000, 100, p.capacitance),
      ],
      bindings: [
        ['bar', P.y, sub(K(480), height)],
        ['bar', P.height, height],
        ['vc-value', P.value, vc],
        ['i-value', P.value, mul(div(V(1), V(2)), decay)],
        ['tau-value', P.value, tau],
      ],
    },
  });
}

/* ---------- statics ---------- */

function beam(p, meta) {
  if (p.position > p.span) refuse('beam: load position must lie on the span');
  const solved = authorBeam({ spanM: p.span, supports: 'end-pin-roller', pointLoads: [{ xM: p.position, downKn: p.load }] });
  const loadX = Math.round(100 + (600 * p.position) / p.span);
  // Re-map the helper's graphs (zero at y = 300, half-height 130) into two smaller bands.
  const band = (points, zero) => points.map(([x, y]) => [x, Math.round(zero + (y - 300) * 0.5)]);
  return build({
    ...meta, durationTicks: 240,
    objective: 'Find reactions, shear force and bending moment for one point load',
    note: 'Rigid, weightless beam on an ideal pin and roller with one downward load. Not a design check.',
    events: [
      line(0, 'beam', 100, 120, 700, 120, 8),
      polyline(0, 'pin', [[100, 124], [80, 156], [120, 156]], true),
      circle(0, 'roller', 700, 140, 16),
      add_(0, 'load', 'arrow', [loadX, 50, loadX, 114, 12], { width: 5 }),
      text(0, 'load-text', loadX, 40, `${p.load} kN at ${p.position} m`),
      readout(30, 'ra', 60, 200, solved.reactionLeftKn * 1000, 2, 'RA = ', ' kN'),
      readout(30, 'rb', 520, 200, solved.reactionRightKn * 1000, 2, 'RB = ', ' kN'),
      setCaption(80, 'explain', 'Shear force: it jumps by the load where the load acts.'),
      line(80, 'v-zero', 100, 300, 700, 300, 1),
      polyline(80, 'shear', band(solved.shearGraph.points, 300)),
      text(80, 'v-label', 400, 245, 'Shear force'),
      setCaption(140, 'explain', `Bending moment peaks at ${solved.peakMoment.knM.toFixed(2)} kN m under the load.`),
      line(140, 'm-zero', 100, 490, 700, 490, 1),
      polyline(140, 'moment', band(solved.momentGraph.points, 490)),
      text(140, 'm-label', 400, 540, 'Bending moment (positive drawn upward)'),
    ],
  });
}

/* ---------- science ---------- */

/** Bounded explicit 1D diffusion, closed ends. Returns one snapshot per frame. */
export function diffusionFrames({ cells, rate, stepsPerFrame, frames }) {
  if (!(rate > 0 && rate <= 0.5) || cells * stepsPerFrame * frames > 100_000) refuse('diffusion: unstable or over the step budget');
  let c = Array.from({ length: cells }, (_, i) => (i < cells / 4 ? 1 : 0));
  const out = [c];
  for (let f = 1; f < frames; f++) {
    for (let s = 0; s < stepsPerFrame; s++) {
      c = c.map((v, i) => v + rate * ((c[i - 1] ?? v) - 2 * v + (c[i + 1] ?? v)));
    }
    out.push(c);
  }
  return out;
}

function diffusion(p, meta) {
  const cells = 16;
  const frames = diffusionFrames({ cells, rate: p.rate, stepsPerFrame: 4, frames: 20 });
  const geom = (value, i) => {
    const h = Math.max(1, Math.round(value * 320));
    return [80 + i * 40, 450 - h, 34, h, 0];
  };
  return build({
    ...meta, durationTicks: 20 + frames.length * 10,
    objective: 'See concentration even out while the total amount stays the same',
    note: 'Illustrative 1D model with closed ends and arbitrary units. Pre-computed frames, not a live or biological simulation.',
    events: [
      line(0, 'base', 70, 452, 730, 452),
      ...frames[0].map((v, i) => add_(0, `c${i}`, 'rect', geom(v, i), { width: 2 })),
      text(0, 'x-label', 400, 500, 'Position across the container'),
      text(0, 'y-label', 400, 80, 'Bar height = concentration'),
      ...frames.slice(1).flatMap((frame, f) => frame.map((v, i) => ({ tick: 20 + f * 10, op: 'SET_GEOM', id: `c${i}`, geom: geom(v, i) }))),
    ],
  });
}

/* ---------- catalog ---------- */

const template = (domain, title, kind, params, make, extra = {}) =>
  Object.freeze({ domain, title, kind, params: Object.freeze(params), presets: Object.freeze(extra.presets ?? {}), edit: kind === 'live-parameters' ? 'learner edits update the current state; seek and restart restore authored values' : 'authoring time only; change the parameter and rebuild', make });

export const SIM_TEMPLATES = Object.freeze({
  'projectile-flight': template('mechanics', 'Projectile flight', 'fixed-playback',
    [param('vx', 'Horizontal velocity', 'm/s', 1, 60, 1, 10), param('vy', 'Upward velocity', 'm/s', 1, 49, 1, 14)], projectileFlight,
    { presets: { 'short-high': { vx: 5, vy: 20 }, 'long-low': { vx: 25, vy: 8 } } }),
  'projectile-explorer': template('mechanics', 'Projectile range and height', 'live-parameters',
    [param('speed', 'Launch speed', 'm/s', 5, 30, 1, 20), param('angle', 'Launch angle', 'degree', 15, 75, 5, 45)], projectileExplorer,
    { presets: { low: { angle: 30 }, high: { angle: 60 } } }),
  spring: template('mechanics', 'Mass on a spring', 'fixed-playback',
    [param('mass', 'Mass', 'kg', 0.1, 10, 0.1, 1), param('stiffness', 'Stiffness', 'N/m', 1, 200, 1, 10), param('amplitude', 'Amplitude', 'm', 0.1, 2, 0.1, 0.5)], springMotion),
  pendulum: template('mechanics', 'Small-angle pendulum', 'fixed-playback',
    [param('length', 'Length', 'm', 0.2, 5, 0.1, 1), param('angle', 'Release angle', 'degree', 1, 15, 1, 12)], pendulumMotion),
  braking: template('mechanics', 'Braking distance', 'fixed-playback',
    [param('speed', 'Initial speed', 'm/s', 1, 40, 1, 20), param('deceleration', 'Deceleration', 'm/s2', 1, 10, 0.5, 5)], brakingMotion),
  bounce: template('mechanics', 'Bouncing ball', 'fixed-playback',
    [param('height', 'Drop height', 'm', 0.5, 5, 0.5, 2), param('restitution', 'Restitution', 'ratio', 0, 1, 0.05, 0.7)], bounceMotion),
  'crank-slider': template('mechanics', 'Crank and slider', 'fixed-playback',
    [param('radius', 'Crank radius', 'board unit', 30, 120, 5, 80), param('rod', 'Rod length', 'board unit', 150, 300, 10, 240), param('period', 'Period', 's', 1, 10, 0.5, 4)], crankSlider),
  'dc-series': template('electrical', 'Series resistor circuit', 'fixed-playback',
    [param('voltage', 'Source voltage', 'V', 1, 100, 1, 10), param('r1', 'R1', 'ohm', 1, 10000, 1, 100), param('r2', 'R2', 'ohm', 1, 10000, 1, 200)], dcCircuit(false)),
  'dc-parallel': template('electrical', 'Parallel resistor circuit', 'fixed-playback',
    [param('voltage', 'Source voltage', 'V', 1, 100, 1, 12), param('r1', 'R1', 'ohm', 1, 10000, 1, 100), param('r2', 'R2', 'ohm', 1, 10000, 1, 300)], dcCircuit(true)),
  'rc-charging': template('electrical', 'RC charging', 'live-parameters',
    [param('voltage', 'Source voltage', 'V', 1, 24, 1, 12), param('resistance', 'Resistance', 'kohm', 1, 20, 1, 10), param('capacitance', 'Capacitance', 'uF', 100, 1000, 100, 500)], rcCharging,
    { presets: { fast: { resistance: 2, capacitance: 200 }, slow: { resistance: 20, capacitance: 500 } } }),
  beam: template('statics', 'Simply supported beam', 'authored-frames',
    [param('span', 'Span', 'm', 1, 20, 0.5, 8), param('load', 'Point load', 'kN', 1, 100, 1, 12), param('position', 'Load position from A', 'm', 0, 20, 0.5, 2)], beam),
  diffusion: template('science', 'Diffusion in a container', 'authored-frames',
    [param('rate', 'Mixing per step', 'ratio', 0.05, 0.45, 0.05, 0.25)], diffusion),
});

/** Parameter metadata for hosts and authoring tools, without the builder functions. */
export const describeTemplates = () => Object.entries(SIM_TEMPLATES)
  .map(([id, { make: _make, ...rest }]) => ({ id, ...rest }));

export function buildSimulationLesson(templateId, { params, preset } = {}) {
  const values = resolveParams(templateId, params, preset);
  const { make, title, domain } = SIM_TEMPLATES[templateId];
  const subject = { mechanics: 'Physics', electrical: 'Electrical', statics: 'Civil engineering', science: 'Science' }[domain];
  return make(values, { templateId, title, subject, chapter: title });
}
